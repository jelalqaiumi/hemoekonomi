import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { daysBetween, monthOfIsoDate, nowIso, shiftMonth } from '../core/dates.js';
import { isEmptyMonth, reminderText, reportText } from '../core/mail-text.js';
import { lockMailRequests, shiftIso } from './auth.js';
import { readContracts } from './contracts.js';
import { DatabaseError, readRows, transaction, write } from './db.js';
import { logError } from './log.js';
import { sendReminderMail, sendReportMail } from './mail.js';
import { readMonth } from './months.js';
import { publicBaseUrl } from './public-url.js';
import { collectReminders } from './reminders.js';

// Dagens utskick av påminnelser och månadsrapporter (ARKITEKTUR.md, "Etapp 5.7").
// Ingenting i src anropar runDailyMailings: vad som startar den avgörs i 5.8.
//
// Ett mejl bokförs innan det skickas, så ett avbrott ger hellre ett uteblivet mejl än två.

const DAY_MS = 24 * 60 * 60 * 1000;

// Taken lämnar plats åt kontonas koder, som aldrig stoppas av dem.
export const MAILINGS_PER_DAY = 40;
export const ALL_MAIL_PER_DAY = 60;
export const MAILINGS_PER_MONTH = 1200;
export const MAILING_PAUSE_MS = 250;

const MAILING_MONTH_DAYS = 31;
const MAILINGS_RETENTION_DAYS = 400;
const BINDING_NOTICE_DAYS = 30;
const REPORT_LAST_DAY = 7;

const SENDS_SINCE = '(SELECT COUNT(*) FROM mail_sends WHERE created_at > ?)';
// Bytet av adress skickar två mejl per begäran.
const CODES_SINCE = `(SELECT COUNT(*) FROM login_codes WHERE created_at > ?)
  + (SELECT COALESCE(SUM(CASE WHEN purpose = 'email' THEN 2 ELSE 1 END), 0) FROM mail_requests WHERE created_at > ?)`;
const ALL_MAIL_CHECK = Object.freeze({ limit: ALL_MAIL_PER_DAY, days: 1, count: `${SENDS_SINCE} + ${CODES_SINCE}`, windows: 3 });
const LIMIT_CHECKS = Object.freeze([
  { limit: MAILINGS_PER_DAY, days: 1, count: SENDS_SINCE, windows: 1 },
  ALL_MAIL_CHECK,
  { limit: MAILINGS_PER_MONTH, days: MAILING_MONTH_DAYS, count: SENDS_SINCE, windows: 1 }
]);

const SQL_CLEAN_SENDS = 'DELETE FROM mail_sends WHERE created_at < ?';
const SQL_CLEAN_MAILINGS = 'DELETE FROM mailings WHERE created_at < ?';

const SQL_RESERVE = `
INSERT INTO mailings (user_id, item_key, created_at)
VALUES (?, ?, ?)
    ON CONFLICT DO NOTHING
RETURNING item_key`;
const SQL_RELEASE = 'DELETE FROM mailings WHERE user_id = ? AND item_key = ?';
const SQL_COUNT_SEND = 'INSERT INTO mail_sends (id, created_at) VALUES (?, ?)';
const SQL_MAILED = 'UPDATE mail_settings SET last_mailed_at = ? WHERE user_id = ?';

// setting är alltid en konstant här i filen.
const accountsSql = (setting) => `
SELECT user_id
  FROM mail_settings
 WHERE ${setting} = 1
 ORDER BY last_mailed_at NULLS FIRST, user_id`;
const recipientSql = (setting) => `
SELECT u.email, s.unsubscribe_key
  FROM mail_settings s
  JOIN users u ON u.id = s.user_id
 WHERE s.user_id = ?
   AND s.${setting} = 1`;

const LIMIT_REACHED = Symbol('limit reached');

async function isReached(db, { limit, days, count, windows }, now) {
  const [{ antal }] = await readRows(db, `SELECT ${count} AS antal`, Array(windows).fill(shiftIso(now, -days * DAY_MS)));
  return antal >= limit;
}

// Taket som nyhetsbrevet delar med utskicken. Anropas efter lockMailRequests.
export async function isAllMailLimitReached(db, now) {
  return isReached(db, ALL_MAIL_CHECK, now);
}

async function isLimitReached(db, now) {
  for (const check of LIMIT_CHECKS) {
    if (await isReached(db, check, now)) {
      return true;
    }
  }
  return false;
}

// Bokför mejlet. Svaret är mottagaren och de nycklar som inte har mejlats förut, null
// när inget ska skickas, eller LIMIT_REACHED. Valet och adressen läses här, så att den
// som just har stängt av eller bytt adress får rätt behandling.
async function reserve(db, { userId, setting, keys, clock }) {
  return transaction(db, async () => {
    await lockMailRequests(db);
    // Mejlets egen tid: en körning kan vänta på låset och passera midnatt.
    const now = clock();
    if (await isLimitReached(db, now)) {
      return LIMIT_REACHED;
    }
    const [recipient] = await readRows(db, recipientSql(setting), [userId]);
    if (recipient === undefined) {
      return null;
    }
    const reserved = [];
    for (const key of keys) {
      const rows = await readRows(db, SQL_RESERVE, [userId, key, now]);
      reserved.push(...rows.map((row) => row.item_key));
    }
    if (reserved.length === 0) {
      return null;
    }
    await write(db, SQL_COUNT_SEND, [crypto.randomUUID(), now]);
    return { email: recipient.email, unsubscribeKey: recipient.unsubscribe_key, keys: reserved };
  });
}

async function release(db, { userId, keys }) {
  await transaction(db, async () => {
    for (const key of keys) {
      await write(db, SQL_RELEASE, [userId, key]);
    }
  });
}

function reminderKind({ today, baseUrl, sendReminder }) {
  return {
    setting: 'reminders',
    collect: async (db, userId) => {
      const bills = (await collectReminders(userId, today, { db })).filter(({ status }) => status === 'paminnelse');
      const bindings = (await readContracts(userId, today, { db })).filter(({ bindingUntil }) => {
        const days = bindingUntil === null ? -1 : daysBetween(today, bindingUntil);
        return days >= 0 && days <= BINDING_NOTICE_DAYS;
      });
      return new Map([
        ...bills.map((bill) => [`bill:${bill.key}:${bill.dueDate}`, { bill }]),
        ...bindings.map((binding) => [`binding:${binding.seriesId}:${binding.bindingUntil}`, { binding }])
      ]);
    },
    send: (email, unsubscribeKey, items) => sendReminder(email, {
      text: reminderText({
        bills: items.flatMap(({ bill }) => bill ?? []),
        bindings: items.flatMap(({ binding }) => binding ?? []),
        baseUrl,
        unsubscribeKey
      }),
      unsubscribeUrl: unsubscribeUrl(baseUrl, unsubscribeKey)
    })
  };
}

function reportKind({ month, baseUrl, sendReport }) {
  const earlierMonth = shiftMonth(month, -1);
  return {
    setting: 'monthly_report',
    collect: async (db, userId) => {
      const { totals } = await readMonth(userId, month, { db });
      if (isEmptyMonth(totals)) {
        return new Map();
      }
      const earlierTotals = (await readMonth(userId, earlierMonth, { db })).totals;
      return new Map([[`report:${month}`, { totals, earlierTotals }]]);
    },
    send: (email, unsubscribeKey, [{ totals, earlierTotals }]) => sendReport(email, {
      month,
      text: reportText({ month, totals, earlierMonth, earlierTotals, baseUrl, unsubscribeKey }),
      unsubscribeUrl: unsubscribeUrl(baseUrl, unsubscribeKey)
    })
  };
}

function unsubscribeUrl(baseUrl, key) {
  return `${baseUrl}/api/avregistrera/${key}`;
}

// Ett kontos mejl av ett slag. Svaret är sendMails utfall, 'skipped' eller 'stopped'.
async function mailAccount(db, kind, { userId, clock, waitForTurn }) {
  const items = await kind.collect(db, userId);
  if (items.size === 0) {
    return 'skipped';
  }
  await waitForTurn();
  const reserved = await reserve(db, { userId, setting: kind.setting, keys: [...items.keys()], clock });
  if (reserved === LIMIT_REACHED) {
    return 'stopped';
  }
  if (reserved === null) {
    return 'skipped';
  }
  const outcome = await kind.send(reserved.email, reserved.unsubscribeKey, reserved.keys.map((key) => items.get(key)));
  if (outcome === 'limited') {
    // Körningen ska sluta också när nycklarna inte går att släppa.
    try {
      await release(db, { userId, keys: reserved.keys });
    } catch (error) {
      logError('utskick', error);
    }
    return outcome;
  }
  if (outcome === 'failed') {
    await release(db, { userId, keys: reserved.keys });
  }
  // Också ett nekat mejl flyttar kontot sist i kön.
  await write(db, SQL_MAILED, [clock(), userId]);
  return outcome;
}

// Ger { sent, failed, skipped, stopped }, bara antal. stopped är true när ett tak nåddes,
// här eller hos Resend. Ett mejl med okänt utfall räknas som skickat. now är körningens
// start; varje mejl bokförs med clock.
export async function runDailyMailings(db, {
  today,
  now,
  clock = nowIso,
  sendReminder = sendReminderMail,
  sendReport = sendReportMail,
  pause = sleep
}) {
  const baseUrl = publicBaseUrl(null);
  if (baseUrl === null) {
    throw new DatabaseError('Servern saknar sin adress. Kontakta den som driftar appen.');
  }
  const reportMonth = shiftMonth(monthOfIsoDate(today), -1);
  const kinds = [reminderKind({ today, baseUrl, sendReminder })];
  if (Number(today.slice(8)) <= REPORT_LAST_DAY) {
    kinds.push(reportKind({ month: reportMonth, baseUrl, sendReport }));
  }

  await write(db, SQL_CLEAN_SENDS, [shiftIso(now, -MAILING_MONTH_DAYS * DAY_MS)]);
  await write(db, SQL_CLEAN_MAILINGS, [shiftIso(now, -MAILINGS_RETENTION_DAYS * DAY_MS)]);

  const result = { sent: 0, failed: 0, skipped: 0, stopped: false };
  // Pausen ligger före bokföringen, så att valet läses så nära utskicket som möjligt.
  let isPauseDue = false;
  const waitForTurn = async () => {
    if (isPauseDue) {
      isPauseDue = false;
      await pause(MAILING_PAUSE_MS);
    }
  };
  for (const kind of kinds) {
    for (const { user_id: userId } of await readRows(db, accountsSql(kind.setting))) {
      let outcome;
      try {
        outcome = await mailAccount(db, kind, { userId, clock, waitForTurn });
      } catch (error) {
        logError('utskick', error);
        outcome = 'failed';
      }
      if (outcome === 'skipped') {
        result.skipped += 1;
        continue;
      }
      if (outcome === 'stopped') {
        return { ...result, stopped: true };
      }
      isPauseDue = true;
      if (outcome === 'limited') {
        return { ...result, failed: result.failed + 1, stopped: true };
      }
      result[outcome === 'failed' ? 'failed' : 'sent'] += 1;
    }
  }
  return result;
}
