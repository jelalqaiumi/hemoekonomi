import crypto from 'node:crypto';

import { readRows, write } from './db.js';
import { shiftIso } from './time.js';

// Alla tak för antalet mejl (ARKITEKTUR.md, "Mejltaken tillsammans"). Varje mejl som
// skickas, eller kan ha skickats, har en rad i mail_sends. Allt här anropas i transaktionen
// som bokför mejlet, efter lockMailRequests.
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_DAYS = 31;

// Resends gratisnivå. forMailings och forCodes är delarna som ingen annan sort får använda.
export const MAIL_WINDOWS = Object.freeze([
  Object.freeze({ days: 1, total: 100, forMailings: 20, forCodes: 40 }),
  Object.freeze({ days: MONTH_DAYS, total: 3000, forMailings: 20 * MONTH_DAYS, forCodes: 40 * MONTH_DAYS })
]);

// Tak för en enda sort, i samma ordning som fönstren.
export const KIND_LIMITS = Object.freeze({
  mailing: Object.freeze([40, 1200]),
  invite: Object.freeze([30]),
  newsletter: Object.freeze([20])
});

// En ensam IP-adress får inte orsaka fler mejl än så på ett dygn, alla sorter tillsammans.
export const MAILS_PER_IP_DAY = 20;

const SQL_COUNT = 'SELECT kind, COUNT(*) AS antal FROM mail_sends WHERE created_at > ? GROUP BY kind';
const SQL_CLEAN = 'DELETE FROM mail_sends WHERE created_at < ?';
const SQL_BOOK = 'INSERT INTO mail_sends (id, kind, created_at) VALUES (?, ?, ?)';
const SQL_RELEASE = 'DELETE FROM mail_sends WHERE id = ?';
// Begäranden och inte mejl: om räkningen berodde på mejlen skulle den avslöja vilka
// adresser som har ett konto. Bytet av adress ger högst tre mejl.
const SQL_COUNT_IP = `
SELECT (SELECT COUNT(*) FROM login_codes WHERE request_ip = ? AND created_at >= ?)
     + (SELECT COALESCE(SUM(CASE WHEN purpose = 'email' THEN 3 ELSE 1 END), 0) FROM mail_requests WHERE request_ip = ? AND created_at >= ?) AS antal`;

// counts är antalet mejl per sort i fönstret: code, mailing, invite och newsletter.
export function hasRoom({ total, forMailings, forCodes }, counts, kind, count) {
  const { code = 0, mailing = 0, invite = 0, newsletter = 0 } = { ...counts, [kind]: (counts[kind] ?? 0) + count };
  const others = invite + newsletter;
  return code + mailing + others <= total
    && (kind === 'mailing' || code + others <= total - forMailings)
    && (kind === 'code' || mailing + others <= total - forCodes)
    && (kind === 'code' || kind === 'mailing' || others <= total - forMailings - forCodes);
}

export async function isMailFull(db, { kind, count = 1, now }) {
  for (const [index, window] of MAIL_WINDOWS.entries()) {
    const rows = await readRows(db, SQL_COUNT, [shiftIso(now, -window.days * DAY_MS)]);
    const counts = Object.fromEntries(rows.map((row) => [row.kind, row.antal]));
    if (!hasRoom(window, counts, kind, count) || (counts[kind] ?? 0) + count > (KIND_LIMITS[kind]?.[index] ?? Infinity)) {
      return true;
    }
  }
  return false;
}

// Bokför mejlen innan de skickas. Svaret är radernas id.
export async function bookMails(db, { kind, count = 1, now }) {
  await write(db, SQL_CLEAN, [shiftIso(now, -MONTH_DAYS * DAY_MS)]);
  const ids = Array.from({ length: count }, () => crypto.randomUUID());
  for (const id of ids) {
    await write(db, SQL_BOOK, [id, kind, now]);
  }
  return ids;
}

// Mejl som säkert inte skickades räknas inte.
export async function releaseMails(db, ids) {
  for (const id of ids) {
    await write(db, SQL_RELEASE, [id]);
  }
}

// purpose är ändamålet i mail_requests, eller null för en kod för ett nytt konto.
export async function isIpFull(db, { ip, purpose = null, now }) {
  const since = shiftIso(now, -DAY_MS);
  const [{ antal }] = await readRows(db, SQL_COUNT_IP, [ip, since, ip, since]);
  return antal + (purpose === 'email' ? 3 : 1) > MAILS_PER_IP_DAY;
}

const LOG_PAUSE_MS = 60 * 60 * 1000;
const lastRows = new Map();

// För mejlen efter svaret, där användaren inte kan få veta det. En rad per sort och timme,
// eftersom vägarna inte kräver inloggning.
export function logMailFull(sort, { now }) {
  const time = Date.parse(now);
  const last = lastRows.get(sort);
  if (last !== undefined && Math.abs(time - last.time) < LOG_PAUSE_MS) {
    last.heldBack += 1;
    return;
  }
  const held = last?.heldBack ?? 0;
  lastRows.set(sort, { time, heldBack: 0 });
  console.error(`Mejlet skickades inte: taket för antalet mejl är nått (${sort}).${held > 0 ? ` ${held} till sedan förra raden.` : ''}`);
}
