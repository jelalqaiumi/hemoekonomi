import crypto from 'node:crypto';

import { isValidIsoDate, monthOfIsoDate } from '../core/dates.js';
import { readRows, transaction, write } from './db.js';
import { isProduction } from './env.js';
import { sendCodeMail } from './mail.js';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const TOKEN_BYTES = 32;

// Engångskoden (ARKITEKTUR.md del 14, "Inloggningen i auth.js").
export const CODE_TTL_MS = 15 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_RETENTION_MS = 24 * 60 * 60 * 1000;
export const CODE_LIMITS = Object.freeze({
  emailAndIpHour: 5, emailAndIpDay: 10, emailHour: 10, emailDay: 30, ipHour: 20, ipDay: 40
});

const CODE_LENGTH = 6;
const CODE_PATTERN = /^[0-9]{6}$/;
const CODE_INPUT_MAX_LENGTH = 50;
const TOKEN_INPUT_MAX_LENGTH = 200;
// Ett fast tal, bara för det rådgivande låset i requestCode.
const CODE_LOCK_KEY = 1405;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const MS_PER_SECOND = 1000;

export const AUTH_MESSAGES = Object.freeze({
  invalidEmail: 'Ange en giltig e-postadress.',
  codeFormat: 'Koden består av sex siffror.',
  codeWrong: 'Fel kod. Kontrollera koden i mejlet och försök igen.',
  codeExpired: 'Koden har gått ut. Klicka på Skicka ny kod.',
  codeExhausted: 'För många felaktiga försök. Klicka på Skicka ny kod och använd den nya koden.',
  codeGone: 'Koden gäller inte längre. Skriv din e-postadress för att få en ny.',
  tooManyCodes: 'För många koder har skickats. Vänta en stund och försök igen.',
  mailSendFailed: 'Det gick inte att skicka mejlet. Försök igen om en stund.',
  wrongEmail: 'Adressen stämmer inte med kontots e-postadress.'
});

export const NOT_LOGGED_IN_MESSAGE = 'Du är inte inloggad.';

export const SESSION_COOKIE_NAME = 'hemochekonomi_session';

export const UNKNOWN_IP = 'okänd';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const EMAIL_MAX_LENGTH = 254;

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().toLowerCase();
}

export function isValidEmail(email) {
  return typeof email === 'string' && email.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(email);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString('base64url');
}

export function generateCode() {
  return String(crypto.randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
}

// Koden sparas bara tillsammans med tokenet i klartext, så den som läser
// databasen kan inte pröva fram den.
function hashCode(token, code) {
  return hashToken(`${token}:${code}`);
}

function shiftIso(now, ms) {
  const base = Date.parse(now);
  if (!Number.isFinite(base)) {
    throw new RangeError(`auth kräver en tidsstämpel på formen ÅÅÅÅ-MM-DDTHH:MM:SS.sssZ, fick "${String(now)}".`);
  }
  return new Date(base + ms).toISOString();
}

async function findUserById(db, userId) {
  const rows = await readRows(
    db,
    'SELECT id, email FROM users WHERE id = ?',
    [userId]
  );
  return rows.length === 0 ? null : rows[0];
}

async function createSession(db, userId, now, makeId, makeToken) {
  const token = makeToken();
  await write(
    db,
    `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, NULL)`,
    [makeId(), userId, hashToken(token), now, shiftIso(now, SESSION_TTL_MS)]
  );
  return token;
}

// Taken för begäranden om kod. Värdena till sql fylls på i ordningen [email, ip].
const CODE_LIMIT_CHECKS = Object.freeze([
  { limit: CODE_LIMITS.emailAndIpHour, window: HOUR_MS, sql: 'email = ? AND request_ip = ?', values: (email, ip) => [email, ip] },
  { limit: CODE_LIMITS.emailAndIpDay, window: DAY_MS, sql: 'email = ? AND request_ip = ?', values: (email, ip) => [email, ip] },
  { limit: CODE_LIMITS.emailHour, window: HOUR_MS, sql: 'email = ?', values: (email) => [email] },
  { limit: CODE_LIMITS.emailDay, window: DAY_MS, sql: 'email = ?', values: (email) => [email] },
  { limit: CODE_LIMITS.ipHour, window: HOUR_MS, sql: 'request_ip = ?', values: (email, ip) => [ip] },
  { limit: CODE_LIMITS.ipDay, window: DAY_MS, sql: 'request_ip = ?', values: (email, ip) => [ip] }
]);

async function codeLimitReached(db, email, ip, now) {
  for (const { limit, window, sql, values } of CODE_LIMIT_CHECKS) {
    const rows = await readRows(
      db,
      `SELECT COUNT(*) AS antal FROM login_codes WHERE ${sql} AND created_at >= ?`,
      [...values(email, ip), shiftIso(now, -window)]
    );
    if (rows[0].antal >= limit) {
      return true;
    }
  }
  return false;
}

// Läser aldrig users, så varken svaret eller svarstiden avslöjar om adressen
// har ett konto.
export async function requestCode(db, {
  email: rawEmail,
  ip = UNKNOWN_IP,
  now,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  makeCode = generateCode,
  send = sendCodeMail
}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { status: 400, message: AUTH_MESSAGES.invalidEmail, field: 'email' };
  }
  const id = makeId();
  const token = makeToken();
  const code = makeCode();
  const accepted = await transaction(db, async () => {
    // Låset är första satsen: begäranden räknas en i taget, och räkningen ser
    // varje rad som föregående begäran skrev. Det släpps när transaktionen är slut.
    await readRows(db, 'SELECT pg_advisory_xact_lock(?)', [CODE_LOCK_KEY]);
    await write(db, 'DELETE FROM login_codes WHERE created_at < ?', [shiftIso(now, -CODE_RETENTION_MS)]);
    if (await codeLimitReached(db, email, ip, now)) {
      return false;
    }
    await write(
      db,
      `INSERT INTO login_codes (id, token_hash, email, request_ip, code_hash, attempts, created_at, expires_at, used_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
      [id, hashToken(token), email, ip, hashCode(token, code), now, shiftIso(now, CODE_TTL_MS)]
    );
    return true;
  });
  if (!accepted) {
    return { status: 429, message: AUTH_MESSAGES.tooManyCodes };
  }

  const outcome = await send(email, code);
  if (outcome === 'failed') {
    await write(db, 'DELETE FROM login_codes WHERE id = ?', [id]);
    return { status: 502, message: AUTH_MESSAGES.mailSendFailed };
  }
  if (outcome === 'unknown') {
    return { status: 202, token, uncertain: true };
  }
  return { status: 202, token };
}

function codeError(message) {
  return { status: 400, message, field: 'code' };
}

const CODE_GONE = Object.freeze({ status: 410, message: AUTH_MESSAGES.codeGone });

// Kastas i transaktionen i logIn när kontot togs bort samtidigt, så att
// ingenting av den sparas. Når aldrig anroparen.
const ACCOUNT_GONE = new Error('kontot togs bort under inloggningen');

function normalizeCode(raw) {
  if (typeof raw !== 'string' || raw.length > CODE_INPUT_MAX_LENGTH) {
    return null;
  }
  const code = raw.replace(/\s/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}

export async function logIn(db, {
  token,
  code: rawCode,
  now,
  today,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken
}) {
  // today krävs och har inget förval: api.js skickar todayIso(), det enda
  // stället där det nya kontots klocka läses.
  if (!isValidIsoDate(today)) {
    throw new RangeError(`logIn kräver today på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".`);
  }
  if (typeof token !== 'string' || token === '' || token.length > TOKEN_INPUT_MAX_LENGTH) {
    return CODE_GONE;
  }
  const code = normalizeCode(rawCode);
  if (code === null) {
    return codeError(AUTH_MESSAGES.codeFormat);
  }

  const tokenHash = hashToken(token);
  // Försöket räknas innan koden jämförs och utanför varje transaktion, så att
  // parallella anrop aldrig prövar fler koder än taket.
  const counted = await readRows(
    db,
    `UPDATE login_codes SET attempts = attempts + 1
      WHERE token_hash = ? AND attempts < ? AND expires_at > ? AND used_at IS NULL
      RETURNING id, email, code_hash, attempts`,
    [tokenHash, CODE_MAX_ATTEMPTS, now]
  );
  if (counted.length === 0) {
    const rows = await readRows(db, 'SELECT expires_at, used_at FROM login_codes WHERE token_hash = ?', [tokenHash]);
    if (rows.length === 0 || rows[0].used_at !== null) {
      return CODE_GONE;
    }
    return codeError(rows[0].expires_at <= now ? AUTH_MESSAGES.codeExpired : AUTH_MESSAGES.codeExhausted);
  }

  const row = counted[0];
  if (!crypto.timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(hashCode(token, code), 'hex'))) {
    return codeError(row.attempts >= CODE_MAX_ATTEMPTS ? AUTH_MESSAGES.codeExhausted : AUTH_MESSAGES.codeWrong);
  }

  return transaction(db, async () => {
    const used = await write(db, 'UPDATE login_codes SET used_at = ? WHERE id = ? AND used_at IS NULL', [now, row.id]);
    if (used.changes === 0) {
      return CODE_GONE;
    }
    const newUserId = makeId();
    const created = await write(
      db,
      'INSERT INTO users (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING',
      [newUserId, row.email, now]
    );
    if (created.changes > 0) {
      await write(
        db,
        'INSERT INTO goal_counting_start (user_id, from_month, created_at) VALUES (?, ?, ?)',
        [newUserId, monthOfIsoDate(today), now]
      );
    }
    const users = await readRows(db, 'SELECT id FROM users WHERE email = ?', [row.email]);
    if (users.length === 0) {
      throw ACCOUNT_GONE;
    }
    return { status: 204, token: await createSession(db, users[0].id, now, makeId, makeToken) };
  }).catch((error) => {
    if (error === ACCOUNT_GONE) {
      return CODE_GONE;
    }
    throw error;
  });
}

export async function deleteAccount(db, { userId, email }) {
  const user = await findUserById(db, userId);
  if (user === null) {
    return { status: 401, message: NOT_LOGGED_IN_MESSAGE };
  }
  if (normalizeEmail(email) !== user.email) {
    return { status: 400, message: AUTH_MESSAGES.wrongEmail };
  }
  await transaction(db, async () => {
    await write(db, 'DELETE FROM login_codes WHERE email = ?', [user.email]);
    await write(db, 'DELETE FROM users WHERE id = ?', [userId]);
  });
  return { status: 204 };
}

export async function authenticate(db, { token, now }) {
  if (typeof token !== 'string' || token === '' || token.length > 200) {
    return null;
  }
  const rows = await readRows(
    db,
    'SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?',
    [hashToken(token)]
  );
  if (rows.length === 0) {
    return null;
  }
  const session = rows[0];
  if (session.revoked_at !== null || session.expires_at <= now) {
    return null;
  }
  const user = await findUserById(db, session.user_id);
  if (user === null) {
    return null;
  }
  return { userId: user.id, email: user.email };
}

export async function logOut(db, { token, now }) {
  const session = await authenticate(db, { token, now });
  if (session === null) {
    return;
  }
  await write(
    db,
    'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND token_hash = ?',
    [now, session.userId, hashToken(token)]
  );
}

export async function requireSession(db, { token, now }) {
  const session = await authenticate(db, { token, now });
  if (session === null) {
    return { unauthorized: true, message: NOT_LOGGED_IN_MESSAGE };
  }
  return { session };
}

export function clientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const header = req?.headers?.['x-forwarded-for'];
    if (typeof header === 'string' && header.trim() !== '') {
      return header.split(',')[0].trim();
    }
  }
  const remote = req?.socket?.remoteAddress;
  return typeof remote === 'string' && remote !== '' ? remote : UNKNOWN_IP;
}

export function sessionCookie(token) {
  return cookieHeader(token, SESSION_TTL_MS / MS_PER_SECOND);
}

export function clearedSessionCookie() {
  return cookieHeader('', 0);
}

function cookieHeader(value, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${value}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isProduction()) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function readSessionToken(req) {
  const header = req?.headers?.cookie;
  if (typeof header !== 'string') {
    return null;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}
