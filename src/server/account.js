import crypto from 'node:crypto';

import {
  AUTH_MESSAGES,
  CODE_MAX_ATTEMPTS,
  CODE_RETENTION_MS,
  CODE_TTL_MS,
  NOT_LOGGED_IN_MESSAGE,
  PASSWORD_MAX_LENGTH,
  UNKNOWN_IP,
  createSession,
  findUserByEmail,
  findUserById,
  forgetAddress,
  generateCode,
  generateToken,
  hashToken,
  isCodeToken,
  isSessionActive,
  isValidEmail,
  lockMailRequests,
  normalizeCode,
  normalizeEmail,
  passwordMatches,
  reserveAttempt,
  reserveMail,
} from './auth.js';
import { readRows, transaction, write } from './db.js';
import { forgetFormerPartner, lockWithPartners } from './shared.js';
import { bookMails, isMailFull, logMailFull, releaseMails } from './mail-limits.js';
import { sendDeleteCodeMail, sendEmailChangedMail, sendNewEmailCodeMail, sendNewEmailTakenMail, sendOldEmailCodeMail } from './mail.js';
import { forgetInvite } from './partner-access.js';
import { shiftIso } from './time.js';

// Kontots koder (ARKITEKTUR.md, "Etapp 1", "Kontots koder"): radera kontot, byta
// adress och logga ut överallt. userId och sessionToken kommer alltid ur sessionen, som prövas
// igen under låset på users: kroppen kan ha dröjt tills den återkallades.
//
// Låsordningen är mejltakens lås, sedan users med FOR UPDATE, sedan övriga rader. Bytet och
// borttagningen ändrar också rader hos partnern och tidigare partner, och låser dem samtidigt.
export const ACCOUNT_CODE_LIMITS = Object.freeze({
  userHour: 5, userDay: 10, ipHour: 10,
  newEmailAndUserHour: 3, newEmailAndUserDay: 6, newEmailAndIpHour: 3, newEmailHour: 6
});

const DELETE_PURPOSE = 'delete';
const EMAIL_PURPOSE = 'email';
// Bara i hashen för den nya adressens kod, så att de två koderna inte går att byta.
const NEW_EMAIL_PURPOSE = 'email-new';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const UNIQUE_VIOLATION = '23505';

const ACCOUNT_REQUESTS = "mail_requests WHERE purpose IN ('delete', 'email')";
const EMAIL_REQUESTS = "mail_requests WHERE purpose = 'email'";
const LIMIT_CHECKS = Object.freeze([
  { limit: ACCOUNT_CODE_LIMITS.userHour, window: HOUR_MS, from: `${ACCOUNT_REQUESTS} AND account_ref = ?`, keys: ['accountRef'] },
  { limit: ACCOUNT_CODE_LIMITS.userDay, window: DAY_MS, from: `${ACCOUNT_REQUESTS} AND account_ref = ?`, keys: ['accountRef'] },
  { limit: ACCOUNT_CODE_LIMITS.ipHour, window: HOUR_MS, from: `${ACCOUNT_REQUESTS} AND request_ip = ?`, keys: ['ip'] }
]);
const EMAIL_LIMIT_CHECKS = Object.freeze([
  ...LIMIT_CHECKS,
  { limit: ACCOUNT_CODE_LIMITS.newEmailAndUserHour, window: HOUR_MS, from: `${EMAIL_REQUESTS} AND email = ? AND account_ref = ?`, keys: ['email', 'accountRef'] },
  { limit: ACCOUNT_CODE_LIMITS.newEmailAndUserDay, window: DAY_MS, from: `${EMAIL_REQUESTS} AND email = ? AND account_ref = ?`, keys: ['email', 'accountRef'] },
  { limit: ACCOUNT_CODE_LIMITS.newEmailAndIpHour, window: HOUR_MS, from: `${EMAIL_REQUESTS} AND email = ? AND request_ip = ?`, keys: ['email', 'ip'] },
  { limit: ACCOUNT_CODE_LIMITS.newEmailHour, window: HOUR_MS, from: `${EMAIL_REQUESTS} AND email = ?`, keys: ['email'] }
]);

const NOT_LOGGED_IN = Object.freeze({ status: 401, message: NOT_LOGGED_IN_MESSAGE });
const CODE_GONE = Object.freeze({ status: 410, message: AUTH_MESSAGES.accountCodeGone });

function fieldErrors(errors) {
  return { status: 400, message: errors[0].message, errors };
}

function hashAccountCode(purpose, userId, token, code) {
  return hashToken(`${purpose}:${userId}:${token}:${code}`);
}

// Beskedet till den gamla adressen efter ett byte.
export async function tellEmailChanged(db, { email, now, send = sendEmailChangedMail }) {
  const mails = await transaction(db, async () => {
    await lockMailRequests(db);
    return await isMailFull(db, { kind: 'code', now }) ? null : bookMails(db, { kind: 'code', now });
  });
  if (mails === null) {
    logMailFull('bytt adress', { now });
    return;
  }
  if (await send(email) === 'failed') {
    await releaseMails(db, mails);
  }
}

// Sparar en begäran och dess kod. user är kontot som det såg ut när begäran prövades;
// har det ändrats sedan dess nekas den.
async function issueAccountCode(db, { user, sessionToken, purpose, newEmail = null, ip, now, makeId, makeToken, makeCode, mail }) {
  const id = makeId();
  const token = makeToken();
  const code = makeCode();
  const newCode = newEmail === null ? null : makeCode();
  // Bytet av adress mejlar båda adresserna.
  const count = newEmail === null ? 1 : 2;
  let mails;
  const refused = await transaction(db, async () => {
    await lockMailRequests(db);
    const rows = await readRows(db, 'SELECT email, password_hash FROM users WHERE id = ? FOR UPDATE', [user.id]);
    if (rows.length === 0 || !(await isSessionActive(db, { userId: user.id, sessionToken, now }))) {
      return NOT_LOGGED_IN;
    }
    if (rows[0].email !== user.email || rows[0].password_hash !== user.password_hash) {
      return CODE_GONE;
    }
    await write(db, 'DELETE FROM account_codes WHERE created_at < ?', [shiftIso(now, -CODE_RETENTION_MS)]);
    const reserved = !await isMailFull(db, { kind: 'code', count, now }) && await reserveMail(db, {
      id: makeId(),
      purpose,
      accountRef: user.id,
      email: newEmail ?? user.email,
      ip,
      now,
      checks: newEmail === null ? LIMIT_CHECKS : EMAIL_LIMIT_CHECKS
    });
    if (!reserved) {
      return { status: 429, message: AUTH_MESSAGES.tooManyCodes };
    }
    await write(
      db,
      `INSERT INTO account_codes (id, user_id, purpose, token_hash, code_hash, new_email, new_code_hash, attempts, created_at, expires_at, used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
      [
        id,
        user.id,
        purpose,
        hashToken(token),
        hashAccountCode(purpose, user.id, token, code),
        newEmail,
        newCode === null ? null : hashAccountCode(NEW_EMAIL_PURPOSE, user.id, token, newCode),
        now,
        shiftIso(now, CODE_TTL_MS)
      ]
    );
    mails = await bookMails(db, { kind: 'code', count, now });
    return null;
  });
  if (refused !== null) {
    return refused;
  }

  const outcomes = await mail(code, newCode);
  if (outcomes.includes('failed')) {
    await releaseMails(db, mails.slice(0, outcomes.filter((outcome) => outcome === 'failed').length));
    await write(db, 'DELETE FROM account_codes WHERE id = ?', [id]);
    return { status: 502, message: AUTH_MESSAGES.accountMailFailed };
  }
  return outcomes.includes('unknown') ? { status: 202, token, uncertain: true } : { status: 202, token };
}

export async function requestDeleteCode(db, {
  userId,
  sessionToken,
  password,
  ip = UNKNOWN_IP,
  now,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  makeCode = generateCode,
  send = sendDeleteCodeMail
}) {
  const user = await findUserById(db, userId);
  // En utloggad ska inte kunna pröva lösenord här.
  if (user === null || !(await isSessionActive(db, { userId, sessionToken, now }))) {
    return NOT_LOGGED_IN;
  }
  const wrongPassword = fieldErrors([{ field: 'password', message: AUTH_MESSAGES.wrongPassword }]);
  if (typeof password !== 'string' || password === '' || password.length > 2 * PASSWORD_MAX_LENGTH) {
    return wrongPassword;
  }
  const attemptId = await reserveAttempt(db, { email: user.email, ip, now, makeId });
  if (attemptId === null) {
    return { status: 429, message: AUTH_MESSAGES.tooManyPasswords };
  }
  if (!(await passwordMatches(password, user))) {
    return wrongPassword;
  }
  // Lösenordet var rätt, och det var ingen inloggning som ska stå i historiken.
  await write(db, 'DELETE FROM login_attempts WHERE id = ?', [attemptId]);
  return issueAccountCode(db, {
    user,
    sessionToken,
    purpose: DELETE_PURPOSE,
    ip,
    now,
    makeId,
    makeToken,
    makeCode,
    mail: async (code) => [await send(user.email, code)]
  });
}

// Svaret och antalet mejl är desamma när den nya adressen redan har ett konto; det
// får bara den som läser mejlet till adressen veta.
export async function requestEmailChange(db, {
  userId,
  sessionToken,
  email: rawEmail,
  ip = UNKNOWN_IP,
  now,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  makeCode = generateCode,
  sendOld = sendOldEmailCodeMail,
  sendNew = sendNewEmailCodeMail,
  sendTaken = sendNewEmailTakenMail
}) {
  const user = await findUserById(db, userId);
  if (user === null) {
    return NOT_LOGGED_IN;
  }
  const newEmail = normalizeEmail(rawEmail);
  if (!isValidEmail(newEmail)) {
    return fieldErrors([{ field: 'email', message: AUTH_MESSAGES.invalidEmail }]);
  }
  if (newEmail === user.email) {
    return fieldErrors([{ field: 'email', message: AUTH_MESSAGES.sameEmail }]);
  }
  return issueAccountCode(db, {
    user,
    sessionToken,
    purpose: EMAIL_PURPOSE,
    newEmail,
    ip,
    now,
    makeId,
    makeToken,
    makeCode,
    mail: async (code, newCode) => {
      const taken = await findUserByEmail(db, newEmail) !== null;
      return Promise.all([
        sendOld(user.email, code),
        taken ? sendTaken(newEmail) : sendNew(newEmail, newCode)
      ]);
    }
  });
}

// Prövar koderna i given, en lista av { field, value, hashPurpose, column }. Svaret är
// { row } när alla stämmer, annars { refused }. Försöket räknas innan koderna jämförs och utanför
// varje transaktion, så att parallella anrop aldrig prövar fler koder än taket.
async function tryCodes(db, { userId, purpose, token, given, now }) {
  if (!isCodeToken(token)) {
    return { refused: CODE_GONE };
  }
  const codes = given.map((entry) => ({ ...entry, code: normalizeCode(entry.value) }));
  const malformed = codes.filter(({ code }) => code === null);
  if (malformed.length > 0) {
    return { refused: fieldErrors(malformed.map(({ field }) => ({ field, message: AUTH_MESSAGES.codeFormat }))) };
  }

  const binding = [hashToken(token), userId, purpose];
  const counted = await readRows(
    db,
    `UPDATE account_codes SET attempts = attempts + 1
      WHERE token_hash = ? AND user_id = ? AND purpose = ? AND attempts < ? AND expires_at > ? AND used_at IS NULL
      RETURNING id, code_hash, new_email, new_code_hash, attempts`,
    [...binding, CODE_MAX_ATTEMPTS, now]
  );
  if (counted.length === 0) {
    const rows = await readRows(
      db,
      'SELECT expires_at, used_at FROM account_codes WHERE token_hash = ? AND user_id = ? AND purpose = ?',
      binding
    );
    if (rows.length === 0 || rows[0].used_at !== null) {
      return { refused: CODE_GONE };
    }
    const message = rows[0].expires_at <= now ? AUTH_MESSAGES.accountCodeExpired : AUTH_MESSAGES.accountCodeExhausted;
    return { refused: { status: 400, message } };
  }

  const row = counted[0];
  const wrong = codes.filter(({ code, hashPurpose, column }) => !crypto.timingSafeEqual(
    Buffer.from(row[column], 'hex'),
    Buffer.from(hashAccountCode(hashPurpose, userId, token, code), 'hex')
  ));
  if (wrong.length === 0) {
    return { row };
  }
  if (row.attempts >= CODE_MAX_ATTEMPTS) {
    return { refused: { status: 400, message: AUTH_MESSAGES.accountCodeExhausted } };
  }
  return { refused: fieldErrors(wrong.map(({ field }) => ({ field, message: AUTH_MESSAGES.codeWrong }))) };
}

// Början av varje bekräftelses transaktion. Svaret är { email }, kontots adress, eller
// { refused } när sessionen har återkallats eller ett annat anrop hann använda koden.
async function claimCode(db, { userId, sessionToken, codeId, now }) {
  await lockMailRequests(db);
  const users = await lockWithPartners(db, userId);
  if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
    return { refused: NOT_LOGGED_IN };
  }
  const claimed = await write(db, 'UPDATE account_codes SET used_at = ? WHERE id = ? AND used_at IS NULL', [now, codeId]);
  return claimed.changes === 0 ? { refused: CODE_GONE } : { email: users.find(({ id }) => id === userId).email };
}

export async function deleteAccount(db, { userId, sessionToken, token, code, now }) {
  // Före koderna: den som är utloggad ska inte läsa att koden är fel, och inget försök räknas.
  if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
    return NOT_LOGGED_IN;
  }
  const { row, refused } = await tryCodes(db, {
    userId,
    purpose: DELETE_PURPOSE,
    token,
    given: [{ field: 'code', value: code, hashPurpose: DELETE_PURPOSE, column: 'code_hash' }],
    now
  });
  if (refused !== undefined) {
    return refused;
  }
  return transaction(db, async () => {
    const { email, refused: claimRefused } = await claimCode(db, { userId, sessionToken, codeId: row.id, now });
    if (claimRefused !== undefined) {
      return claimRefused;
    }
    await forgetAddress(db, { email });
    await write(db, 'UPDATE mail_requests SET account_ref = NULL WHERE account_ref = ?', [userId]);
    await write(db, 'DELETE FROM users WHERE id = ?', [userId]);
    return { status: 204 };
  });
}

class AddressTakenError extends Error {}

async function changeAddress(db, { userId, email }) {
  try {
    await write(db, 'UPDATE users SET email = ? WHERE id = ?', [email, userId]);
  } catch (error) {
    throw error?.cause?.code === UNIQUE_VIOLATION ? new AddressTakenError() : error;
  }
}

export async function confirmEmailChange(db, {
  userId,
  sessionToken,
  token,
  oldCode,
  newCode,
  now,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken
}) {
  if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
    return NOT_LOGGED_IN;
  }
  const { row, refused } = await tryCodes(db, {
    userId,
    purpose: EMAIL_PURPOSE,
    token,
    given: [
      { field: 'oldCode', value: oldCode, hashPurpose: EMAIL_PURPOSE, column: 'code_hash' },
      { field: 'newCode', value: newCode, hashPurpose: NEW_EMAIL_PURPOSE, column: 'new_code_hash' }
    ],
    now
  });
  if (refused !== undefined) {
    return refused;
  }
  const email = row.new_email;
  try {
    return await transaction(db, async () => {
      const { email: previousEmail, refused: claimRefused } = await claimCode(db, { userId, sessionToken, codeId: row.id, now });
      if (claimRefused !== undefined) {
        return claimRefused;
      }
      await forgetAddress(db, { email: previousEmail });
      await changeAddress(db, { userId, email });
      await forgetFormerPartner(db, userId);
      await write(db, 'UPDATE account_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId]);
      await write(db, 'UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId]);
      await write(db, 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, userId]);
      return { status: 200, email, previousEmail, token: await createSession(db, userId, now, makeId, makeToken) };
    });
  } catch (error) {
    // Adressen fick ett konto efter begäran. Allt är tillbakarullat.
    if (error instanceof AddressTakenError) {
      return CODE_GONE;
    }
    throw error;
  }
}

// Det som en annan session har påbörjat och som väntar på ett svar slutar också gälla.
export async function logOutEverywhere(db, { userId, now }) {
  await transaction(db, async () => {
    await readRows(db, 'SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    await write(db, 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, userId]);
    await write(db, 'UPDATE account_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId]);
    await forgetInvite(db, userId);
  });
}
