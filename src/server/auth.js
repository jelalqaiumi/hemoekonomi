import crypto from 'node:crypto';
import net from 'node:net';
import { promisify } from 'node:util';

import { isValidIsoDate, monthOfIsoDate } from '../core/dates.js';
import { readRows, transaction, write } from './db.js';
import { isProduction } from './env.js';
import { sendAccountExistsMail, sendCodeMail, sendResetMail } from './mail.js';
import { closeSharing } from './partner-access.js';

const scrypt = promisify(crypto.scrypt);

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SCRYPT_KEYLEN = 64;
export const SALT_BYTES = 16;
export const TOKEN_BYTES = 32;

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES_PER_EMAIL = 10;
export const LOGIN_MAX_FAILURES_PER_IP = 50;

export const RESET_TTL_MS = 60 * 60 * 1000;
export const RESET_LIMITS = Object.freeze({ emailAndIpHour: 3, emailAndIpDay: 6, emailHour: 6, ipHour: 10, ipDay: 20 });

// Koden för ett nytt konto (ARKITEKTUR.md del 14, "Servern: auth.js").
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
// Ett fast tal, bara för det rådgivande låset i issueCode.
const CODE_LOCK_KEY = 1405;
// Detsamma för mail_requests.
const MAIL_LOCK_KEY = 1406;
// Detsamma för räkningen av misslyckade lösenord i login_attempts.
const ATTEMPT_LOCK_KEY = 1407;
// Ingen giltig adress, så den kan inte vara någons.
export const FORGOTTEN_EMAIL = 'borttagen';
export const MAIL_REQUEST_RETENTION_MS = 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const MS_PER_SECOND = 1000;

// 1 är det första värdet i X-Forwarded-For, sista:n nummer n från slutet.
const TRUST_PROXY_PATTERN = /^(?:1|sista:([1-5]))$/;

export const AUTH_MESSAGES = Object.freeze({
  invalidEmail: 'Ange en giltig e-postadress.',
  passwordMissing: 'Ange ett lösenord.',
  passwordTooShort: `Lösenordet måste vara minst ${PASSWORD_MIN_LENGTH} tecken.`,
  passwordTooLong: `Lösenordet får vara högst ${PASSWORD_MAX_LENGTH} tecken.`,
  wrongCredentials: 'Fel e-postadress eller lösenord.',
  tooManyLoginAttempts: 'För många misslyckade inloggningar. Vänta en kvart och försök igen.',
  tooManyResets: 'För många begäranden om nytt lösenord. Försök igen om en stund.',
  invalidResetLink: 'Länken är ogiltig eller har gått ut. Begär en ny länk.',
  wrongPassword: 'Lösenordet stämmer inte.',
  codeFormat: 'Koden består av sex siffror.',
  codeWrong: 'Fel kod. Kontrollera koden i mejlet och försök igen.',
  codeExpired: 'Koden har gått ut. Klicka på Skicka ny kod.',
  codeExhausted: 'För många felaktiga försök. Klicka på Skicka ny kod och använd den nya koden.',
  codeGone: 'Koden gäller inte längre. Skapa kontot igen, eller logga in om du redan har ett.',
  tooManyCodes: 'För många koder har skickats. Vänta en stund och försök igen.',
  mailSendFailed: 'Det gick inte att skicka mejlet. Försök igen om en stund.',
  sameEmail: 'Det är redan din adress.',
  tooManyPasswords: 'För många felaktiga lösenord. Vänta en kvart och försök igen.',
  accountCodeExpired: 'Tiden har gått ut. Klicka på Börja om.',
  accountCodeExhausted: 'För många felaktiga försök. Klicka på Börja om.',
  accountCodeGone: 'Koden gäller inte längre. Börja om.',
  accountMailFailed: 'Det gick inte att skicka mejlet. Försök igen om en stund. Har du fått en kod gäller den inte.'
});

export const NOT_LOGGED_IN_MESSAGE = 'Du är inte inloggad.';

export const SESSION_COOKIE_NAME = 'hemochekonomi_session';

export const UNKNOWN_IP = 'okänd';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const EMAIL_MAX_LENGTH = 254;

// Prövas när en adress saknar konto, så att svaret tar lika lång tid som annars.
const DUMMY_ACCOUNT = Object.freeze({
  password_hash: crypto.randomBytes(SCRYPT_KEYLEN).toString('hex'),
  password_salt: crypto.randomBytes(SALT_BYTES).toString('hex')
});

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.trim().toLowerCase();
}

export function isValidEmail(email) {
  return typeof email === 'string' && email.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(email);
}

export function checkPassword(password) {
  if (typeof password !== 'string' || password === '') {
    return AUTH_MESSAGES.passwordMissing;
  }
  if (password.length > 2 * PASSWORD_MAX_LENGTH) {
    return AUTH_MESSAGES.passwordTooLong;
  }
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return AUTH_MESSAGES.passwordTooShort;
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return AUTH_MESSAGES.passwordTooLong;
  }
  return null;
}

async function hashPassword(password, saltHex) {
  const key = await scrypt(password.normalize('NFC'), Buffer.from(saltHex, 'hex'), SCRYPT_KEYLEN);
  return key.toString('hex');
}

export async function passwordMatches(password, row) {
  const stored = Buffer.from(row.password_hash, 'hex');
  if (stored.length !== SCRYPT_KEYLEN) {
    return false;
  }
  const candidate = Buffer.from(await hashPassword(password, row.password_salt), 'hex');
  return crypto.timingSafeEqual(stored, candidate);
}

export function hashToken(token) {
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

export function shiftIso(now, ms) {
  const base = Date.parse(now);
  if (!Number.isFinite(base)) {
    throw new RangeError(`auth kräver en tidsstämpel på formen ÅÅÅÅ-MM-DDTHH:MM:SS.sssZ, fick "${String(now)}".`);
  }
  return new Date(base + ms).toISOString();
}

export async function findUserByEmail(db, email) {
  const rows = await readRows(
    db,
    'SELECT id, email, password_hash, password_salt FROM users WHERE email = ?',
    [email]
  );
  return rows.length === 0 ? null : rows[0];
}

export async function findUserById(db, userId) {
  const rows = await readRows(
    db,
    'SELECT id, email, password_hash, password_salt FROM users WHERE id = ?',
    [userId]
  );
  return rows.length === 0 ? null : rows[0];
}

export async function createSession(db, userId, now, makeId, makeToken) {
  const token = makeToken();
  await write(
    db,
    `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, NULL)`,
    [makeId(), userId, hashToken(token), now, shiftIso(now, SESSION_TTL_MS)]
  );
  return token;
}

export const ATTEMPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// Taken för begäranden om kod och om nytt lösenord. from är alltid en konstant här i
// koden; keys är namnen på de värden villkoret tar, i ordning.
const CODE_LIMIT_CHECKS = Object.freeze([
  { limit: CODE_LIMITS.emailAndIpHour, window: HOUR_MS, from: 'login_codes WHERE email = ? AND request_ip = ?', keys: ['email', 'ip'] },
  { limit: CODE_LIMITS.emailAndIpDay, window: DAY_MS, from: 'login_codes WHERE email = ? AND request_ip = ?', keys: ['email', 'ip'] },
  { limit: CODE_LIMITS.emailHour, window: HOUR_MS, from: 'login_codes WHERE email = ?', keys: ['email'] },
  { limit: CODE_LIMITS.emailDay, window: DAY_MS, from: 'login_codes WHERE email = ?', keys: ['email'] },
  { limit: CODE_LIMITS.ipHour, window: HOUR_MS, from: 'login_codes WHERE request_ip = ?', keys: ['ip'] },
  { limit: CODE_LIMITS.ipDay, window: DAY_MS, from: 'login_codes WHERE request_ip = ?', keys: ['ip'] }
]);

const RESET_REQUESTS = "mail_requests WHERE purpose = 'reset'";
const RESET_LIMIT_CHECKS = Object.freeze([
  { limit: RESET_LIMITS.emailAndIpHour, window: HOUR_MS, from: `${RESET_REQUESTS} AND email = ? AND request_ip = ?`, keys: ['email', 'ip'] },
  { limit: RESET_LIMITS.emailAndIpDay, window: DAY_MS, from: `${RESET_REQUESTS} AND email = ? AND request_ip = ?`, keys: ['email', 'ip'] },
  { limit: RESET_LIMITS.emailHour, window: HOUR_MS, from: `${RESET_REQUESTS} AND email = ?`, keys: ['email'] },
  { limit: RESET_LIMITS.ipHour, window: HOUR_MS, from: `${RESET_REQUESTS} AND request_ip = ?`, keys: ['ip'] },
  { limit: RESET_LIMITS.ipDay, window: DAY_MS, from: `${RESET_REQUESTS} AND request_ip = ?`, keys: ['ip'] }
]);

const ATTEMPT_LIMIT_CHECKS = Object.freeze([
  { limit: LOGIN_MAX_FAILURES_PER_EMAIL, window: LOGIN_WINDOW_MS, from: 'login_attempts WHERE email = ? AND succeeded = 0', keys: ['email'] },
  { limit: LOGIN_MAX_FAILURES_PER_IP, window: LOGIN_WINDOW_MS, from: 'login_attempts WHERE request_ip = ? AND succeeded = 0', keys: ['ip'] }
]);

async function limitReached(db, checks, subject, now) {
  for (const { limit, window, from, keys } of checks) {
    const rows = await readRows(
      db,
      `SELECT COUNT(*) AS antal FROM ${from} AND created_at >= ?`,
      [...keys.map((key) => subject[key]), shiftIso(now, -window)]
    );
    if (rows[0].antal >= limit) {
      return true;
    }
  }
  return false;
}

// Räknar ett försök med ett lösenord som ett fel, innan lösenordet prövas, så att
// samtidiga försök ser varandra. Svaret är radens id, eller null när ett tak är nått.
// Den som sedan ser att lösenordet var rätt märker eller tar bort raden.
export async function reserveAttempt(db, { email, ip, now, makeId }) {
  const id = makeId();
  const reserved = await transaction(db, async () => {
    await readRows(db, 'SELECT pg_advisory_xact_lock(?)', [ATTEMPT_LOCK_KEY]);
    if (await limitReached(db, ATTEMPT_LIMIT_CHECKS, { email, ip }, now)) {
      return false;
    }
    await write(
      db,
      'INSERT INTO login_attempts (id, email, request_ip, created_at, succeeded) VALUES (?, ?, ?, ?, 0)',
      [id, email, ip, now]
    );
    return true;
  });
  if (!reserved) {
    return null;
  }
  const cutoff = shiftIso(now, -ATTEMPT_RETENTION_MS);
  await write(db, 'DELETE FROM login_attempts WHERE created_at < ?', [cutoff]);
  await write(db, 'DELETE FROM password_resets WHERE created_at < ?', [cutoff]);
  return id;
}

// Räknar ett mejl mot taken i checks och sparar det. Anropas i en transaktion efter
// lockMailRequests. Falskt när ett tak är nått, och då sparas ingen rad.
export async function cleanMailRequests(db, now) {
  await write(db, 'DELETE FROM mail_requests WHERE created_at < ?', [shiftIso(now, -MAIL_REQUEST_RETENTION_MS)]);
}

export async function reserveMail(db, { id, purpose, accountRef, email, ip, now, checks }) {
  await cleanMailRequests(db, now);
  if (await limitReached(db, checks, { email, ip, accountRef }, now)) {
    return false;
  }
  await write(
    db,
    'INSERT INTO mail_requests (id, purpose, account_ref, email, request_ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, purpose, accountRef, email, ip, now]
  );
  return true;
}

// Tar bort en adress som ett konto lämnar, i anroparens transaktion och alltid före
// det som ändrar eller tar bort raden i users: bekräftelsen av en registreringskod
// låser i den ordningen. Raderna i login_codes och mail_requests står kvar utan
// adress tills de rensas, så att taken per IP-adress inte nollställs.
export async function forgetAddress(db, { email }) {
  await write(db, 'DELETE FROM login_attempts WHERE email = ?', [email]);
  await write(
    db,
    `UPDATE login_codes SET email = ?, password_hash = '', password_salt = '', used_at = COALESCE(used_at, created_at)
      WHERE email = ?`,
    [FORGOTTEN_EMAIL, email]
  );
  await write(db, "UPDATE mail_requests SET email = ? WHERE email = ? AND purpose IN ('reset', 'delete')", [FORGOTTEN_EMAIL, email]);
}

// Första satsen i varje transaktion som räknar i mail_requests, så att varje
// räkning ser de rader som den förra skrev.
export async function lockMailRequests(db) {
  await readRows(db, 'SELECT pg_advisory_xact_lock(?)', [MAIL_LOCK_KEY]);
}

// Sparar en kodrad och mejlar koden. Stegen är desamma för en adress med och
// utan konto; bara mejlet skiljer dem åt.
async function issueCode(db, { email, hash, salt, ip, now, appUrl, makeId, makeToken, makeCode, send, sendExists }) {
  const id = makeId();
  const token = makeToken();
  const code = makeCode();
  const accepted = await transaction(db, async () => {
    // Låset är första satsen: begäranden räknas en i taget, och räkningen ser
    // varje rad som föregående begäran skrev. Det släpps när transaktionen är slut.
    await readRows(db, 'SELECT pg_advisory_xact_lock(?)', [CODE_LOCK_KEY]);
    await write(db, 'DELETE FROM login_codes WHERE created_at < ?', [shiftIso(now, -CODE_RETENTION_MS)]);
    if (await limitReached(db, CODE_LIMIT_CHECKS, { email, ip }, now)) {
      return false;
    }
    await write(
      db,
      `INSERT INTO login_codes (id, token_hash, email, request_ip, code_hash, password_hash, password_salt, attempts, created_at, expires_at, used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL)`,
      [id, hashToken(token), email, ip, hashCode(token, code), hash, salt, now, shiftIso(now, CODE_TTL_MS)]
    );
    return true;
  });
  if (!accepted) {
    return { status: 429, message: AUTH_MESSAGES.tooManyCodes };
  }

  const user = await findUserByEmail(db, email);
  const outcome = user === null ? await send(email, code) : await sendExists(email, `${appUrl}/app`);
  if (outcome === 'failed') {
    await write(db, 'DELETE FROM login_codes WHERE id = ?', [id]);
    return { status: 502, message: AUTH_MESSAGES.mailSendFailed };
  }
  if (outcome === 'unknown') {
    return { status: 202, token, uncertain: true };
  }
  return { status: 202, token };
}

export async function requestCode(db, {
  email: rawEmail,
  password,
  ip = UNKNOWN_IP,
  now,
  appUrl,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  makeCode = generateCode,
  makeSalt = () => crypto.randomBytes(SALT_BYTES).toString('hex'),
  send = sendCodeMail,
  sendExists = sendAccountExistsMail
}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { status: 400, message: AUTH_MESSAGES.invalidEmail, field: 'email' };
  }
  const passwordError = checkPassword(password);
  if (passwordError !== null) {
    return { status: 400, message: passwordError, field: 'password' };
  }
  // Hashas alltid, också när adressen har ett konto, så att svarstiden inte
  // avslöjar det.
  const salt = makeSalt();
  const hash = await hashPassword(password, salt);
  return issueCode(db, { email, hash, salt, ip, now, appUrl, makeId, makeToken, makeCode, send, sendExists });
}

function codeError(message) {
  return { status: 400, message, field: 'code' };
}

const CODE_GONE = Object.freeze({ status: 410, message: AUTH_MESSAGES.codeGone });

export function isCodeToken(token) {
  return typeof token === 'string' && token !== '' && token.length <= TOKEN_INPUT_MAX_LENGTH;
}

export async function resendCode(db, {
  token,
  ip = UNKNOWN_IP,
  now,
  appUrl,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  makeCode = generateCode,
  send = sendCodeMail,
  sendExists = sendAccountExistsMail
}) {
  if (!isCodeToken(token)) {
    return CODE_GONE;
  }
  const rows = await readRows(
    db,
    'SELECT email, password_hash, password_salt, used_at FROM login_codes WHERE token_hash = ?',
    [hashToken(token)]
  );
  if (rows.length === 0 || rows[0].used_at !== null) {
    return CODE_GONE;
  }
  const { email, password_hash: hash, password_salt: salt } = rows[0];
  return issueCode(db, { email, hash, salt, ip, now, appUrl, makeId, makeToken, makeCode, send, sendExists });
}

export function normalizeCode(raw) {
  if (typeof raw !== 'string' || raw.length > CODE_INPUT_MAX_LENGTH) {
    return null;
  }
  const code = raw.replace(/\s/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}

export async function confirmRegistration(db, {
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
    throw new RangeError(`confirmRegistration kräver today på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".`);
  }
  if (!isCodeToken(token)) {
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
      RETURNING id, email, code_hash, password_hash, password_salt, attempts`,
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
    const used = await write(
      db,
      "UPDATE login_codes SET used_at = ?, password_hash = '', password_salt = '' WHERE id = ? AND used_at IS NULL",
      [now, row.id]
    );
    if (used.changes === 0) {
      return CODE_GONE;
    }
    const userId = makeId();
    const created = await write(
      db,
      `INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (email) DO NOTHING`,
      [userId, row.email, row.password_hash, row.password_salt, now]
    );
    if (created.changes === 0) {
      return CODE_GONE;
    }
    await write(
      db,
      'INSERT INTO goal_counting_start (user_id, from_month, created_at) VALUES (?, ?, ?)',
      [userId, monthOfIsoDate(today), now]
    );
    return { status: 204, token: await createSession(db, userId, now, makeId, makeToken) };
  });
}

export async function logIn(db, {
  email: rawEmail,
  password,
  ip = UNKNOWN_IP,
  now,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken
}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { status: 400, message: AUTH_MESSAGES.invalidEmail };
  }
  if (typeof password !== 'string' || password === '') {
    return { status: 400, message: AUTH_MESSAGES.passwordMissing };
  }
  if (password.length > 2 * PASSWORD_MAX_LENGTH) {
    return { status: 401, message: AUTH_MESSAGES.wrongCredentials };
  }

  const attemptId = await reserveAttempt(db, { email, ip, now, makeId });
  if (attemptId === null) {
    return { status: 429, message: AUTH_MESSAGES.tooManyLoginAttempts };
  }
  const user = await findUserByEmail(db, email);
  const matches = await passwordMatches(password, user ?? DUMMY_ACCOUNT);
  if (user === null || !matches) {
    return { status: 401, message: AUTH_MESSAGES.wrongCredentials };
  }
  return transaction(db, async () => {
    // Byts lösenordet eller adressen efter prövningen ovan får inloggningen ingen session.
    const rows = await readRows(
      db,
      'SELECT id FROM users WHERE id = ? AND email = ? AND password_hash = ? FOR UPDATE',
      [user.id, email, user.password_hash]
    );
    if (rows.length === 0) {
      return { status: 401, message: AUTH_MESSAGES.wrongCredentials };
    }
    const sessionToken = await createSession(db, user.id, now, makeId, makeToken);
    await write(db, 'UPDATE login_attempts SET succeeded = 1 WHERE id = ?', [attemptId]);
    return { status: 204, token: sessionToken };
  });
}

// Svaret och satserna före det är desamma för en adress med och utan konto. Allt som
// beror på kontot görs i finish, som anroparen kör efter svaret.
export async function requestPasswordReset(db, {
  email: rawEmail,
  ip = UNKNOWN_IP,
  now,
  appUrl,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  send = sendResetMail
}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { status: 400, message: AUTH_MESSAGES.invalidEmail };
  }

  const accepted = await transaction(db, async () => {
    await lockMailRequests(db);
    return reserveMail(db, { id: makeId(), purpose: 'reset', accountRef: null, email, ip, now, checks: RESET_LIMIT_CHECKS });
  });
  if (!accepted) {
    return { status: 429, message: AUTH_MESSAGES.tooManyResets };
  }

  const finish = async () => {
    const id = makeId();
    const token = makeToken();
    const created = await transaction(db, async () => {
      // Låset gör att ett samtidigt byte av adress antingen är klart, och då hittas
      // inget konto, eller väntar och sedan märker den här länken som använd.
      const users = await readRows(db, 'SELECT id FROM users WHERE email = ? FOR UPDATE', [email]);
      if (users.length === 0) {
        return false;
      }
      await write(
        db,
        `INSERT INTO password_resets (id, user_id, token_hash, created_at, expires_at, used_at, request_ip)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`,
        [id, users[0].id, hashToken(token), now, shiftIso(now, RESET_TTL_MS), ip]
      );
      return true;
    });
    if (created && await send(email, `${appUrl}/app?aterstall=${token}`) === 'failed') {
      await write(db, 'DELETE FROM password_resets WHERE id = ?', [id]);
    }
  };
  return { status: 202, finish };
}

export async function resetPassword(db, {
  token,
  password,
  now,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  makeSalt = () => crypto.randomBytes(SALT_BYTES).toString('hex')
}) {
  if (typeof token !== 'string' || token === '' || token.length > 200) {
    return { status: 400, message: AUTH_MESSAGES.invalidResetLink, field: 'token' };
  }
  const passwordError = checkPassword(password);
  if (passwordError !== null) {
    return { status: 400, message: passwordError, field: 'password' };
  }
  const salt = makeSalt();
  const hash = await hashPassword(password, salt);

  return transaction(db, async () => {
    const invalidLink = { status: 400, message: AUTH_MESSAGES.invalidResetLink, field: 'token' };
    const links = await readRows(db, 'SELECT user_id FROM password_resets WHERE token_hash = ?', [hashToken(token)]);
    if (links.length === 0) {
      return invalidLink;
    }
    const userId = links[0].user_id;
    // Kontot låses före länken, i samma ordning som överallt annars.
    if ((await readRows(db, 'SELECT id FROM users WHERE id = ? FOR UPDATE', [userId])).length === 0) {
      return invalidLink;
    }
    const used = await readRows(
      db,
      'UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING id',
      [now, hashToken(token), now]
    );
    if (used.length !== 1) {
      return invalidLink;
    }
    await write(db, 'UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId]);
    await write(db, 'UPDATE account_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [now, userId]);
    await write(db, 'UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?', [hash, salt, userId]);
    // Den som tagit över kontot kan ha kopplat sig själv, och ska inte kunna läsa vidare.
    await closeSharing(db, userId);
    await write(db, 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, userId]);
    const sessionToken = await createSession(db, userId, now, makeId, makeToken);
    return { status: 204, token: sessionToken };
  });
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

// Om sessionen fortfarande gäller. Den som skriver något efter en väntan på ett lås frågar
// igen i transaktionen, efter låset på users: då vinner ett nytt lösenord och Logga ut från
// alla enheter över ett anrop som redan hade godkänts.
export async function isSessionActive(db, { userId, sessionToken, now }) {
  const rows = await readRows(
    db,
    'SELECT id FROM sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ? FOR SHARE',
    [hashToken(sessionToken), userId, now]
  );
  return rows.length === 1;
}

function trustProxy() {
  return typeof process.env.TRUST_PROXY === 'string' ? process.env.TRUST_PROXY.trim() : '';
}

export function isTrustProxyValid() {
  return trustProxy() === '' || TRUST_PROXY_PATTERN.test(trustProxy());
}

// net.isIP godtar ett zon-id av vilken längd som helst efter %. Utan det är en
// adress högst 45 tecken.
function isIpAddress(value) {
  return typeof value === 'string' && !value.includes('%') && net.isIP(value) !== 0;
}

export function clientIp(req) {
  const trusted = TRUST_PROXY_PATTERN.exec(trustProxy());
  const header = req?.headers?.['x-forwarded-for'];
  if (trusted !== null && typeof header === 'string') {
    const values = header.split(',').map((value) => value.trim());
    const value = trusted[1] === undefined ? values[0] : values.at(-Number(trusted[1]));
    if (isIpAddress(value)) {
      return value;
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
