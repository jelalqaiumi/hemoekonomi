import crypto from 'node:crypto';

import {
  AUTH_MESSAGES,
  FORGOTTEN_EMAIL,
  UNKNOWN_IP,
  cleanMailRequests,
  generateToken,
  hashToken,
  isValidEmail,
  lockMailRequests,
  normalizeEmail,
  reserveMail,
} from './auth.js';
import { readRows, transaction, write } from './db.js';
import { sendNewsletterConfirmMail } from './mail.js';
import { bookMails, isMailFull, logMailFull, releaseMails } from './mail-limits.js';
import { shiftIso } from './time.js';

// Anmälan till, bekräftelsen av och avslutet från nyhetsbrevet (ARKITEKTUR.md, "Etapp 8,
// paket 8.5"). Utskicket är inte byggt.
//
// NEWSLETTER_OPEN: ja öppnar allt. stangt tar inte emot nya anmälningar, men den som redan
// är med kan avsluta. Allt annat: nyhetsbrevet finns inte.
export function isNewsletterOpen(env = process.env) {
  return env.NEWSLETTER_OPEN === 'ja';
}

export function canEndNewsletter(env = process.env) {
  return isNewsletterOpen(env) || env.NEWSLETTER_OPEN === 'stangt';
}

export const NEWSLETTER_LIMITS = Object.freeze({ emailAndIpHour: 2, emailAndIpDay: 3, emailDay: 6, ipHour: 5, ipDay: 10 });

export const NEWSLETTER_MESSAGES = Object.freeze({
  tooMany: 'För många anmälningar just nu. Försök igen senare.',
  confirmGone: 'Länken gäller inte längre. Anmäl dig igen på startsidan.',
  notSubscribed: 'Länken är inte hel, eller så har du redan avslutat. Öppna länken från mejlet igen om du är osäker.'
});

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
export const CONFIRM_TTL_MS = 7 * DAY_MS;
const TOKEN_MAX_LENGTH = 200;

const REQUESTS = "mail_requests WHERE purpose = 'newsletter'";
const LIMIT_CHECKS = Object.freeze([
  { limit: NEWSLETTER_LIMITS.emailAndIpHour, window: HOUR_MS, from: `${REQUESTS} AND email = ? AND request_ip = ?`, keys: ['email', 'ip'] },
  { limit: NEWSLETTER_LIMITS.emailAndIpDay, window: DAY_MS, from: `${REQUESTS} AND email = ? AND request_ip = ?`, keys: ['email', 'ip'] },
  { limit: NEWSLETTER_LIMITS.emailDay, window: DAY_MS, from: `${REQUESTS} AND email = ?`, keys: ['email'] },
  { limit: NEWSLETTER_LIMITS.ipHour, window: HOUR_MS, from: `${REQUESTS} AND request_ip = ?`, keys: ['ip'] },
  { limit: NEWSLETTER_LIMITS.ipDay, window: DAY_MS, from: `${REQUESTS} AND request_ip = ?`, keys: ['ip'] }
]);

const SQL_CLEAN_EXPIRED = 'DELETE FROM newsletter_subscribers WHERE confirmed_at IS NULL AND confirm_expires_at <= ?';
// Ger ingen rad för en adress som redan är bekräftad.
const SQL_SUBSCRIBE = `
INSERT INTO newsletter_subscribers (id, email, confirm_token_hash, confirm_expires_at, unsubscribe_token, created_at, confirmed_at)
VALUES (?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT (email)
    DO UPDATE SET confirm_token_hash = excluded.confirm_token_hash, confirm_expires_at = excluded.confirm_expires_at
    WHERE newsletter_subscribers.confirmed_at IS NULL
RETURNING unsubscribe_token`;
const SQL_WAITING = 'SELECT confirm_token_hash, confirm_expires_at FROM newsletter_subscribers WHERE email = ? AND confirmed_at IS NULL FOR UPDATE';
// Bara om ingen annan anmälan har hunnit ge raden en ny länk.
const SQL_RESTORE = 'UPDATE newsletter_subscribers SET confirm_token_hash = ?, confirm_expires_at = ? WHERE email = ? AND confirm_token_hash = ? AND confirmed_at IS NULL';
const SQL_CONFIRM = `
UPDATE newsletter_subscribers
   SET confirmed_at = COALESCE(confirmed_at, ?)
 WHERE confirm_token_hash = ?
   AND (confirmed_at IS NOT NULL OR confirm_expires_at > ?)`;
const SQL_END = 'DELETE FROM newsletter_subscribers WHERE unsubscribe_token = ? RETURNING email';
const SQL_FORGET = "UPDATE mail_requests SET email = ? WHERE purpose = 'newsletter' AND email = ?";

function isToken(token) {
  return typeof token === 'string' && token !== '' && token.length <= TOKEN_MAX_LENGTH;
}

// Svaret { status: 202, finish } är detsamma för en ny, en väntande och en bekräftad
// adress. finish körs efter svaret, så att inte heller svarstiden skiljer dem åt.
export async function requestSubscription(db, {
  email: rawEmail,
  ip = UNKNOWN_IP,
  now,
  appUrl,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  send = sendNewsletterConfirmMail
}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { status: 400, message: AUTH_MESSAGES.invalidEmail };
  }

  const accepted = await transaction(db, async () => {
    await lockMailRequests(db);
    // Före taken: gamla uppgifter rensas också när anmälan nekas.
    await cleanMailRequests(db, now);
    await write(db, SQL_CLEAN_EXPIRED, [now]);
    if (await isMailFull(db, { kind: 'newsletter', now })) {
      return false;
    }
    return reserveMail(db, { id: makeId(), purpose: 'newsletter', accountRef: null, email, ip, now, checks: LIMIT_CHECKS });
  });
  if (!accepted) {
    return { status: 429, message: NEWSLETTER_MESSAGES.tooMany };
  }

  const finish = async () => {
    const token = makeToken();
    const tokenHash = hashToken(token);
    const { earlier, row, mails } = await transaction(db, async () => {
      await lockMailRequests(db);
      // En annan anmälan kan ha tagit den sista platsen efter svaret.
      if (await isMailFull(db, { kind: 'newsletter', now })) {
        logMailFull('nyhetsbrev', { now });
        return {};
      }
      const [waiting] = await readRows(db, SQL_WAITING, [email]);
      const [saved] = await readRows(db, SQL_SUBSCRIBE, [makeId(), email, tokenHash, shiftIso(now, CONFIRM_TTL_MS), makeToken(), now]);
      return { earlier: waiting, row: saved, mails: saved === undefined ? [] : await bookMails(db, { kind: 'newsletter', now }) };
    });
    if (row === undefined) {
      return;
    }
    // Nycklarna står efter # så att de aldrig når en logg.
    const outcome = await send(email, `${appUrl}/nyhetsbrev/bekrafta#token=${token}`, `${appUrl}/nyhetsbrev/avsluta#token=${row.unsubscribe_token}`);
    // Kom det nya mejlet säkert inte iväg gäller länken i det förra.
    if (outcome === 'failed') {
      await releaseMails(db, mails);
      if (earlier !== undefined) {
        await write(db, SQL_RESTORE, [earlier.confirm_token_hash, earlier.confirm_expires_at, email, tokenHash]);
      }
    }
  };
  return { status: 202, finish };
}

export async function confirmSubscription(db, { token, now }) {
  const { changes } = isToken(token) ? await write(db, SQL_CONFIRM, [now, hashToken(token), now]) : { changes: 0 };
  return changes === 1 ? { status: 204 } : { status: 410, message: NEWSLETTER_MESSAGES.confirmGone };
}

export async function endSubscription(db, { token, now }) {
  return transaction(db, async () => {
    const [row] = isToken(token) ? await readRows(db, SQL_END, [token]) : [];
    await write(db, SQL_CLEAN_EXPIRED, [now]);
    if (row === undefined) {
      return { status: 404, message: NEWSLETTER_MESSAGES.notSubscribed };
    }
    await write(db, SQL_FORGET, [FORGOTTEN_EMAIL, row.email]);
    return { status: 204 };
  });
}
