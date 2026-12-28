import assert from 'node:assert/strict';
import { createHook } from 'node:async_hooks';
import crypto from 'node:crypto';
import { test } from 'node:test';

import {
  AUTH_MESSAGES,
  LOGIN_MAX_FAILURES_PER_EMAIL,
  LOGIN_WINDOW_MS,
  NOT_LOGGED_IN_MESSAGE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RESET_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  authenticate,
  checkPassword,
  clearedSessionCookie,
  clientIp,
  confirmRegistration,
  generateCode,
  isValidEmail,
  logIn,
  logOut,
  normalizeEmail,
  readSessionToken,
  requestCode,
  requestPasswordReset,
  requireSession,
  resendCode,
  resetPassword,
  sessionCookie
} from '../src/server/auth.js';
import { MEMORY_PATH, openDatabase } from '../src/server/db.js';
import { addMonthItem, readMonth } from '../src/server/months.js';
import { signIn } from './helpers/account.js';
import { prepare } from './helpers/sql.js';

const NU = '2026-10-17T10:00:00.000Z';
const EPOST = 'anna@example.se';
const LOSENORD = 'ett långt lösenord';
const IP = '198.51.100.7';
// Dagen då kontot skapas, i en annan månad än NU: confirmRegistration kräver today.
const IDAG = '2026-11-24';

function plus(iso, ms) {
  return new Date(Date.parse(iso) + ms).toISOString();
}

async function nyDatabas(t) {
  const db = await openDatabase(MEMORY_PATH);
  t.after(() => db.close());
  return db;
}

function konto(db, { email = EPOST, password = LOSENORD } = {}) {
  return signIn(db, { email, password, now: NU, today: IDAG });
}

function länklåda() {
  const brev = [];
  return {
    brev,
    send: async (to, link) => {
      brev.push({ to, link });
      return 'sent';
    },
    token() {
      return new URL(brev.at(-1).link).searchParams.get('aterstall');
    }
  };
}

test('normalizeEmail trimmar och gör om till gemener, och allt som inte är en sträng blir tomt', () => {
  assert.equal(normalizeEmail('  Anna@Example.SE '), 'anna@example.se');
  for (const value of [undefined, null, 42, {}, [], 1n]) {
    assert.equal(normalizeEmail(value), '');
  }
});

test('isValidEmail godtar en vanlig adress och avvisar resten', () => {
  assert.equal(isValidEmail('anna@example.se'), true);
  assert.equal(isValidEmail('a.b+c@sub.example.co.uk'), true);
  for (const value of ['', 'anna', 'anna@', '@example.se', 'anna@example', 'an na@example.se', 'anna@ex ample.se', `${'a'.repeat(250)}@x.se`, null, 1]) {
    assert.equal(isValidEmail(value), false, String(value));
  }
});

test('checkPassword: saknat, för kort, för långt och precis på gränserna', () => {
  assert.equal(checkPassword(undefined), AUTH_MESSAGES.passwordMissing);
  assert.equal(checkPassword(''), AUTH_MESSAGES.passwordMissing);
  assert.equal(checkPassword(12345678901), AUTH_MESSAGES.passwordMissing);
  assert.equal(checkPassword('a'.repeat(PASSWORD_MIN_LENGTH - 1)), AUTH_MESSAGES.passwordTooShort);
  assert.equal(checkPassword('a'.repeat(PASSWORD_MIN_LENGTH)), null);
  assert.equal(checkPassword('a'.repeat(PASSWORD_MAX_LENGTH)), null);
  assert.equal(checkPassword('a'.repeat(PASSWORD_MAX_LENGTH + 1)), AUTH_MESSAGES.passwordTooLong);
});

test('checkPassword räknar tecken och inte kodenheter (LARDOMAR.md 2026-08-18)', () => {
  assert.equal(checkPassword('\u{1F600}'.repeat(PASSWORD_MIN_LENGTH)), null);
  assert.equal(checkPassword('\u{1F600}'.repeat(PASSWORD_MIN_LENGTH - 1)), AUTH_MESSAGES.passwordTooShort);
  assert.equal(checkPassword('\u{1F600}'.repeat(PASSWORD_MAX_LENGTH)), null);
});

test('checkPassword avvisar ett mycket långt lösenord utan att räkna det (LARDOMAR.md 2026-08-23)', () => {
  const start = process.hrtime.bigint();
  assert.equal(checkPassword('a'.repeat(5_000_000)), AUTH_MESSAGES.passwordTooLong);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 500, `${ms} ms`);
});

test('meddelandena om lösenordets längd namnger gränserna', () => {
  assert.equal(AUTH_MESSAGES.passwordTooShort, 'Lösenordet måste vara minst 10 tecken.');
  assert.equal(AUTH_MESSAGES.passwordTooLong, 'Lösenordet får vara högst 200 tecken.');
});

test('ett nytt konto får en session, och lösenordet lagras aldrig lösenordet i klartext', async (t) => {
  const db = await nyDatabas(t);
  const { token } = await konto(db, { email: '  Anna@Example.se ' });
  const rad = await prepare(db, 'SELECT email, password_hash, password_salt FROM users').get();
  assert.equal(rad.email, EPOST);
  assert.notEqual(rad.password_hash, LOSENORD);
  assert.match(rad.password_hash, /^[0-9a-f]{128}$/);
  assert.match(rad.password_salt, /^[0-9a-f]{32}$/);
  assert.equal(JSON.stringify(rad).includes(LOSENORD), false);
  const session = await authenticate(db, { token, now: NU });
  assert.deepEqual(Object.keys(session).sort(), ['email', 'userId']);
  assert.equal(session.email, EPOST);
});

test('två konton med samma lösenord får olika salt och olika hash', async (t) => {
  const db = await nyDatabas(t);
  await konto(db, { email: 'a@example.se' });
  await konto(db, { email: 'b@example.se' });
  const rader = await prepare(db, 'SELECT password_hash, password_salt FROM users').all();
  assert.notEqual(rader[0].password_salt, rader[1].password_salt);
  assert.notEqual(rader[0].password_hash, rader[1].password_hash);
});

test('logIn med rätt lösenord ger 204 och en session som fungerar', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const result = await logIn(db, { email: ' ANNA@example.se', password: LOSENORD, ip: IP, now: NU });
  assert.equal(result.status, 204);
  assert.equal((await authenticate(db, { token: result.token, now: NU })).email, EPOST);
});

test('logIn ger samma svar för fel lösenord och för en adress utan konto', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const fel = await logIn(db, { email: EPOST, password: 'fel lösenord här', ip: IP, now: NU });
  const okänd = await logIn(db, { email: 'berit@example.se', password: LOSENORD, ip: IP, now: NU });
  assert.deepEqual(fel, { status: 401, message: AUTH_MESSAGES.wrongCredentials });
  assert.deepEqual(okänd, { status: 401, message: AUTH_MESSAGES.wrongCredentials });
  assert.equal(AUTH_MESSAGES.wrongCredentials, 'Fel e-postadress eller lösenord.');
});

test('logIn avvisar en ogiltig adress och ett tomt lösenord med 400', async (t) => {
  const db = await nyDatabas(t);
  assert.deepEqual(await logIn(db, { email: 'x', password: LOSENORD, now: NU }), { status: 400, message: AUTH_MESSAGES.invalidEmail });
  assert.deepEqual(await logIn(db, { email: EPOST, password: '', now: NU }), { status: 400, message: AUTH_MESSAGES.passwordMissing });
  assert.deepEqual(await logIn(db, { email: EPOST, now: NU }), { status: 400, message: AUTH_MESSAGES.passwordMissing });
});

test('efter för många misslyckade försök spärras adressen, också för rätt lösenord', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  for (let i = 0; i < LOGIN_MAX_FAILURES_PER_EMAIL; i += 1) {
    assert.equal((await logIn(db, { email: EPOST, password: 'fel lösenord nr ' + i, ip: `10.0.0.${i}`, now: NU })).status, 401);
  }
  assert.deepEqual(await logIn(db, { email: EPOST, password: LOSENORD, ip: '10.9.9.9', now: NU }), {
    status: 429, message: AUTH_MESSAGES.tooManyLoginAttempts
  });
  const senare = plus(NU, LOGIN_WINDOW_MS + 1000);
  assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: '10.9.9.9', now: senare })).status, 204);
});

test('ett lyckat försök räknas inte mot spärren', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  for (let i = 0; i < LOGIN_MAX_FAILURES_PER_EMAIL + 3; i += 1) {
    assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 204);
  }
});

test('inloggningsförsök äldre än 30 dagar rensas', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  await logIn(db, { email: EPOST, password: 'fel lösenord igen', ip: IP, now: NU });
  const långtSenare = plus(NU, 31 * 24 * 60 * 60 * 1000);
  await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: långtSenare });
  const rader = await prepare(db, 'SELECT created_at FROM login_attempts').all();
  assert.deepEqual(rader.map((r) => r.created_at), [långtSenare]);
});

test('authenticate: ett okänt, tomt, utgånget eller återkallat token ger null', async (t) => {
  const db = await nyDatabas(t);
  const { token } = await konto(db);
  for (const value of [undefined, null, '', 'skräp', 42, 'x'.repeat(500)]) {
    assert.equal(await authenticate(db, { token: value, now: NU }), null, String(value));
  }
  assert.notEqual(await authenticate(db, { token, now: plus(NU, SESSION_TTL_MS - 1) }), null);
  assert.equal(await authenticate(db, { token, now: plus(NU, SESSION_TTL_MS) }), null);
  await logOut(db, { token, now: NU });
  assert.equal(await authenticate(db, { token, now: NU }), null);
});

test('requireSession ger texten för den som inte är inloggad', async (t) => {
  const db = await nyDatabas(t);
  assert.deepEqual(await requireSession(db, { token: 'nej', now: NU }), { unauthorized: true, message: NOT_LOGGED_IN_MESSAGE });
});

test('logOut med ett okänt token gör ingenting', async (t) => {
  const db = await nyDatabas(t);
  const { token } = await konto(db);
  await logOut(db, { token: 'okänt', now: NU });
  assert.notEqual(await authenticate(db, { token, now: NU }), null);
});

test('resetPassword byter lösenordet, återkallar alla sessioner och loggar in', async (t) => {
  const db = await nyDatabas(t);
  const { token: gammalSession } = await konto(db);
  const låda = await länkTill(db);
  const nytt = 'ett helt nytt lösenord';
  const result = await resetPassword(db, { token: låda.token(), password: nytt, now: NU });
  assert.equal(result.status, 204);
  assert.equal((await authenticate(db, { token: result.token, now: NU })).email, EPOST);
  assert.equal(await authenticate(db, { token: gammalSession, now: NU }), null);
  assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 401);
  assert.equal((await logIn(db, { email: EPOST, password: nytt, ip: IP, now: NU })).status, 204);
});

test('resetPassword: länken går att använda en gång, går ut efter en timme, och ett okänt token avvisas', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const fel = { status: 400, message: AUTH_MESSAGES.invalidResetLink, field: 'token' };

  const token = (await länkTill(db)).token();
  assert.equal((await resetPassword(db, { token, password: 'nytt lösenord ett', now: NU })).status, 204);
  assert.deepEqual(await resetPassword(db, { token, password: 'nytt lösenord två', now: NU }), fel);

  const utgången = (await länkTill(db)).token();
  assert.deepEqual(await resetPassword(db, { token: utgången, password: 'nytt lösenord tre', now: plus(NU, RESET_TTL_MS) }), fel);

  for (const value of [undefined, '', 'okänt-token', 'x'.repeat(500)]) {
    assert.deepEqual(await resetPassword(db, { token: value, password: 'nytt lösenord fyra', now: NU }), fel, String(value));
  }
});

test('resetPassword avvisar ett för kort lösenord och förbrukar inte länken', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const låda = await länkTill(db);
  assert.deepEqual(await resetPassword(db, { token: låda.token(), password: 'kort', now: NU }), {
    status: 400, message: AUTH_MESSAGES.passwordTooShort, field: 'password'
  });
  assert.equal((await resetPassword(db, { token: låda.token(), password: 'nu ett långt', now: NU })).status, 204);
});

// (KO8) ARKITEKTUR.md, "Etapp 1", "logIn". Bytet görs mellan prövningen av lösenordet
// och transaktionen som skapar sessionen.
for (const [vad, sql] of [['lösenordet', "UPDATE users SET password_hash = 'ny'"], ['adressen', "UPDATE users SET email = 'ny@example.se'"]]) {
  test(`(KO8) byts ${vad} medan inloggningen pågår ger den 401 och ingen session`, async (t) => {
    const db = await nyDatabas(t);
    await konto(db);
    const före = await antal(db, 'sessions');
    const mellan = {
      run: (...delar) => db.run(...delar),
      transaction: async (work) => {
        await db.run(sql, []);
        return db.transaction(work);
      }
    };
    assert.deepEqual(await logIn(mellan, { email: EPOST, password: LOSENORD, ip: IP, now: NU }), { status: 401, message: AUTH_MESSAGES.wrongCredentials });
    assert.equal(await antal(db, 'sessions'), före);
  });
}

test('(KO8) inloggningen låser kontot före sessionen, i samma transaktion', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const spelare = inspelad(db);
  assert.equal((await logIn(spelare.db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 204);
  const satser = spelare.satser.map(([sql]) => sql);
  // Den första transaktionen räknar försöket.
  const start = satser.lastIndexOf('BEGIN');
  assert.equal(satser[start + 1], 'SELECT id FROM users WHERE id = ? AND email = ? AND password_hash = ? FOR UPDATE');
  assert.match(satser[start + 2], /^INSERT INTO sessions/);
  assert.equal(satser[start + 3], 'UPDATE login_attempts SET succeeded = 1 WHERE id = ?');
  assert.equal(satser[start + 4], 'COMMIT');
});

// (FF1) ARKITEKTUR.md, "Etapp 1", "Tio fel lösenord, också samtidigt".
const FEL_LÖSENORD = 'fel lösenord här';

function svarsstatus(svar) {
  return svar.map(({ status }) => status).sort();
}

function flera(antalAnrop, anrop) {
  return Promise.all(Array.from({ length: antalAnrop }, (_, i) => anrop(i)));
}

for (const [vad, adress] of [['ett konto', EPOST], ['en adress utan konto', 'ingen@example.se']]) {
  test(`(FF1) trettio fel samtidigt mot ${vad}: tio prövas och tjugo nekas`, async (t) => {
    const db = await nyDatabas(t);
    await konto(db);
    const svar = await flera(30, () => logIn(db, { email: adress, password: FEL_LÖSENORD, ip: IP, now: NU }));
    assert.deepEqual(svarsstatus(svar), [...Array(10).fill(401), ...Array(20).fill(429)]);
    const sparade = await prepare(db, 'SELECT email, request_ip, created_at, succeeded FROM login_attempts').all();
    assert.deepEqual(sparade, Array(10).fill({ email: adress, request_ip: IP, created_at: NU, succeeded: 0 }));
  });
}

test('(FF1) sextio fel samtidigt mot olika adresser från en IP-adress: femtio prövas', async (t) => {
  const db = await nyDatabas(t);
  const svar = await flera(60, (i) => logIn(db, { email: `x${i}@example.se`, password: FEL_LÖSENORD, ip: IP, now: NU }));
  assert.deepEqual(svarsstatus(svar), [...Array(50).fill(401), ...Array(10).fill(429)]);
  assert.equal(await antal(db, 'login_attempts'), 50);
});

test('(FF1) femtio fel från en IP-adress räknas i precis en kvart, också mot en annan adress', async (t) => {
  const db = await nyDatabas(t);
  for (let i = 0; i < 50; i += 1) {
    await prepare(db, 'INSERT INTO login_attempts (id, email, request_ip, created_at, succeeded) VALUES (?, ?, ?, ?, 0)').run(`f${i}`, `x${i}@example.se`, IP, NU);
  }
  const prova = async (now) => (await logIn(db, { email: 'ny@example.se', password: FEL_LÖSENORD, ip: IP, now })).status;
  assert.equal(await prova(plus(NU, LOGIN_WINDOW_MS)), 429);
  assert.equal(await prova(plus(NU, LOGIN_WINDOW_MS + 1)), 401);
});

test('(FF1) ett försök räknar ut lösenordets hash en gång, med och utan konto', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  let hashar = 0;
  const krok = createHook({ init: (_id, typ) => { hashar += typ === 'SCRYPTREQUEST' ? 1 : 0; } }).enable();
  t.after(() => krok.disable());
  for (const email of [EPOST, 'ingen@example.se']) {
    hashar = 0;
    assert.equal((await logIn(db, { email, password: FEL_LÖSENORD, ip: IP, now: NU })).status, 401);
    assert.equal(hashar, 1, email);
  }
});

test('(FF1) tio rätta lösenord samtidigt godtas alla, och ett elfte efteråt också', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const rätt = () => logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU });
  assert.deepEqual(svarsstatus(await flera(10, rätt)), Array(10).fill(204));
  assert.equal((await rätt()).status, 204);
  assert.deepEqual(await prepare(db, 'SELECT DISTINCT succeeded FROM login_attempts').all(), [{ succeeded: 1 }]);
});

test('(FF1) nio fel och sedan rätt lösenord godtas', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  await flera(9, () => logIn(db, { email: EPOST, password: FEL_LÖSENORD, ip: IP, now: NU }));
  assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 204);
  // De nio är fortfarande fel, så bara ett till prövas.
  const svar = await flera(2, () => logIn(db, { email: EPOST, password: FEL_LÖSENORD, ip: IP, now: NU }));
  assert.deepEqual(svarsstatus(svar), [401, 429]);
});

test('(FF1) går kontot inte att läsa räknas försöket ändå', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const trasig = {
    transaction: (work) => db.transaction(work),
    run: (sql, params) => (/FROM users WHERE email/.test(sql) ? Promise.reject(new Error('avbrott')) : db.run(sql, params))
  };
  for (let i = 0; i < 10; i += 1) {
    await assert.rejects(logIn(trasig, { email: EPOST, password: LOSENORD, ip: IP, now: NU }), /läsa dina uppgifter/);
  }
  assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 429);
});

test('(FF1) försöket räknas i en egen transaktion med låset först, och satserna är desamma utan konto', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const spelade = [];
  for (const email of [EPOST, 'ingen@example.se']) {
    const spelare = inspelad(db);
    assert.equal((await logIn(spelare.db, { email, password: FEL_LÖSENORD, ip: IP, now: NU })).status, 401);
    spelade.push(spelare.satser.map(([sql]) => sql));
    assert.deepEqual(spelare.satser[1], ['SELECT pg_advisory_xact_lock(?)', [1407]]);
  }
  const RÄKNING = 'SELECT COUNT(*) AS antal FROM login_attempts WHERE';
  assert.deepEqual(spelade[0], [
    'BEGIN',
    'SELECT pg_advisory_xact_lock(?)',
    `${RÄKNING} email = ? AND succeeded = 0 AND created_at >= ?`,
    `${RÄKNING} request_ip = ? AND succeeded = 0 AND created_at >= ?`,
    'INSERT INTO login_attempts (id, email, request_ip, created_at, succeeded) VALUES (?, ?, ?, ?, 0)',
    'COMMIT',
    'DELETE FROM login_attempts WHERE created_at < ?',
    'DELETE FROM password_resets WHERE created_at < ?',
    'SELECT id, email, password_hash, password_salt FROM users WHERE email = ?'
  ]);
  assert.deepEqual(spelade[1], spelade[0]);
});

const KOD = '012345';
const ANNAN_IP = '198.51.100.8';
const APP = 'https://exempel.test';
const KVART = 15 * 60 * 1000;
const TIMME = 60 * 60 * 1000;
const DYGN = 24 * TIMME;

// Hängningsspärr för (LC7), se "Inget test asserterar på körtid" i ARKITEKTUR.md.
const RESPONSE_TIMEOUT_MS = 30000;

// En send som sparar breven i stället för att skicka dem.
function brevlåda(utfall = 'sent') {
  const brev = [];
  return {
    brev,
    send: async (...delar) => {
      brev.push(delar);
      return utfall;
    }
  };
}

function begär(db, { code = KOD, ...val } = {}) {
  return requestCode(db, {
    email: EPOST,
    password: LOSENORD,
    ip: IP,
    now: NU,
    appUrl: APP,
    makeCode: () => code,
    send: async () => 'sent',
    sendExists: async () => 'sent',
    ...val
  });
}

// En ny kod för raden med tokenet, som Skicka ny kod.
function begärNy(db, token, { code = KOD, ...val } = {}) {
  return resendCode(db, {
    token,
    ip: IP,
    now: NU,
    appUrl: APP,
    makeCode: () => code,
    send: async () => 'sent',
    sendExists: async () => 'sent',
    ...val
  });
}

async function begärToken(db, val) {
  const svar = await begär(db, val);
  assert.equal(svar.status, 202, JSON.stringify(svar));
  return svar.token;
}

function prova(db, token, code = KOD, extra = {}) {
  return confirmRegistration(db, { token, code, now: NU, today: IDAG, ...extra });
}

const GONE = { status: 410, message: 'Koden gäller inte längre. Skapa kontot igen, eller logga in om du redan har ett.' };

function kodfel(message) {
  return { status: 400, message, field: 'code' };
}

const FORMAT = kodfel('Koden består av sex siffror.');
const FEL_KOD = kodfel('Fel kod. Kontrollera koden i mejlet och försök igen.');
const UTGÅNGEN = kodfel('Koden har gått ut. Klicka på Skicka ny kod.');
const SLUT = kodfel('För många felaktiga försök. Klicka på Skicka ny kod och använd den nya koden.');
const FÖR_MÅNGA = { status: 429, message: 'För många koder har skickats. Vänta en stund och försök igen.' };
const INTE_SKICKAT = { status: 502, message: 'Det gick inte att skicka mejlet. Försök igen om en stund.' };

async function rader(db, tabell) {
  return prepare(db, `SELECT * FROM ${tabell}`).all();
}

async function antal(db, tabell) {
  return (await rader(db, tabell)).length;
}

// ---------------------------------------------------------------------------
// (RK1) requestCode för en ny adress
// ---------------------------------------------------------------------------

test('(RK1) requestCode ger 202 med ett token, skapar inget konto och sparar varken token, kod eller lösenord', async (t) => {
  const db = await nyDatabas(t);
  const låda = brevlåda();
  const svar = await begär(db, { email: '  Anna@Example.SE ', send: låda.send });
  assert.deepEqual(Object.keys(svar).sort(), ['status', 'token']);
  assert.equal(svar.status, 202);
  assert.match(svar.token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(låda.brev, [[EPOST, KOD]]);
  assert.equal(await antal(db, 'users'), 0);
  assert.equal(await antal(db, 'sessions'), 0);
  const [rad] = await rader(db, 'login_codes');
  assert.equal(rad.email, EPOST);
  assert.equal(rad.request_ip, IP);
  assert.equal(rad.attempts, 0);
  assert.equal(rad.used_at, null);
  assert.equal(rad.created_at, NU);
  assert.equal(rad.expires_at, plus(NU, KVART));
  assert.match(rad.password_hash, /^[0-9a-f]{128}$/);
  assert.match(rad.password_salt, /^[0-9a-f]{32}$/);
  // Varken koden ensam eller tokenet ensamt ger den sparade hashen.
  const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
  assert.equal(rad.code_hash, sha(`${svar.token}:${KOD}`));
  assert.equal(rad.token_hash, sha(svar.token));
  const tabeller = await prepare(
    db,
    'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()'
  ).all();
  for (const { table_name: tabell } of tabeller) {
    for (const post of await rader(db, tabell)) {
      for (const [kolumn, värde] of Object.entries(post)) {
        assert.equal(String(värde).includes(svar.token), false, `${tabell}.${kolumn}`);
        assert.equal(String(värde).includes(LOSENORD), false, `${tabell}.${kolumn}`);
        assert.equal(String(värde) === KOD, false, `${tabell}.${kolumn}`);
      }
    }
  }
});

test('(RK1) en ogiltig adress eller ett ogiltigt lösenord ger 400 med sitt fält, inget mejl och ingen rad', async (t) => {
  const db = await nyDatabas(t);
  const låda = brevlåda();
  for (const email of ['inte-en-adress', '', undefined, 42]) {
    assert.deepEqual(await begär(db, { email, password: 'kort', send: låda.send }), {
      status: 400, message: 'Ange en giltig e-postadress.', field: 'email'
    }, String(email));
  }
  for (const [password, message] of [
    ['kort', 'Lösenordet måste vara minst 10 tecken.'],
    ['a'.repeat(201), 'Lösenordet får vara högst 200 tecken.'],
    ['', 'Ange ett lösenord.'],
    [undefined, 'Ange ett lösenord.']
  ]) {
    assert.deepEqual(await begär(db, { password, send: låda.send }), { status: 400, message, field: 'password' }, message);
  }
  assert.deepEqual(låda.brev, []);
  assert.equal(await antal(db, 'login_codes'), 0);
});

// ---------------------------------------------------------------------------
// (RK2) adressen har redan ett konto
// ---------------------------------------------------------------------------

test('(RK2) en adress med ett konto får samma svar som en ny, och ägaren får ett annat mejl', async (t) => {
  for (const utfall of ['sent', 'unknown', 'failed']) {
    const db = await nyDatabas(t);
    await konto(db);
    const före = await rader(db, 'users');
    const kod = brevlåda(utfall);
    const finns = brevlåda(utfall);
    let salter = 0;
    const val = {
      send: kod.send,
      sendExists: finns.send,
      makeSalt: () => {
        salter += 1;
        return 'ab'.repeat(16);
      }
    };
    const med = await begär(db, { email: ' ANNA@example.se', ...val });
    assert.equal(salter, 1, 'lösenordet hashas också för ett befintligt konto');
    assert.deepEqual([kod.brev, finns.brev], [[], [[EPOST, 'https://exempel.test/app']]], utfall);
    const rad = (await rader(db, 'login_codes')).filter((r) => r.used_at === null);
    assert.equal(rad.length, utfall === 'failed' ? 0 : 1, utfall);
    if (rad.length === 1) {
      assert.match(rad[0].password_hash, /^[0-9a-f]{128}$/);
    }

    const utan = await begär(db, { email: 'ingen@example.se', ...val });
    assert.equal(salter, 2);
    assert.deepEqual([kod.brev.length, finns.brev.length], [1, 1], utfall);
    const form = ({ token, ...resten }) => ({ ...resten, token: typeof token });
    assert.deepEqual(form(med), form(utan), utfall);
    assert.equal(med.status, utfall === 'failed' ? 502 : 202);
    assert.deepEqual(await rader(db, 'users'), före);
  }
});

test('(RK2) taket ger samma 429 med och utan konto, utan mejl', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  for (const email of [EPOST, 'ingen@example.se']) {
    await fyll(db, upprepa(5, { email }));
    const finns = brevlåda();
    await kravNekad(db, { email, sendExists: finns.send }, email);
    assert.deepEqual(finns.brev, []);
  }
});

test('(RK2) ett konto som finns ändras aldrig, vilken kod som än skrivs', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const före = [await rader(db, 'users'), await rader(db, 'goal_counting_start'), await antal(db, 'sessions')];
  const token = await begärToken(db, { password: 'evas eget lösenord' });
  for (const code of ['000000', '999999']) {
    assert.deepEqual(await prova(db, token, code), FEL_KOD, code);
  }
  // Koden mejlas aldrig; också den som gissar rätt får 410.
  assert.deepEqual(await prova(db, token), GONE);
  assert.deepEqual([await rader(db, 'users'), await rader(db, 'goal_counting_start'), await antal(db, 'sessions')], före);
  assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 204);
});

// ---------------------------------------------------------------------------
// (RK3) två personer begär kod för samma adress
// ---------------------------------------------------------------------------

test('(RK3) Evas och Annas koder för samma adress går inte att blanda, och kontot får lösenordet från den använda koden', async (t) => {
  const db = await nyDatabas(t);
  const evas = await begärToken(db, { password: 'evas eget lösenord', code: '111111' });
  const annas = await begärToken(db, { password: 'annas egna lösenord', code: '222222', ip: ANNAN_IP });
  assert.deepEqual(await prova(db, annas, '111111'), FEL_KOD);
  assert.deepEqual(await prova(db, evas, '222222'), FEL_KOD);
  assert.equal(await antal(db, 'users'), 0);

  const svar = await prova(db, annas, '222222');
  assert.equal(svar.status, 204);
  assert.equal((await authenticate(db, { token: svar.token, now: NU })).email, EPOST);
  const använd = (await rader(db, 'login_codes')).find((rad) => rad.used_at !== null);
  assert.deepEqual([använd.password_hash, använd.password_salt], ['', ''], 'hashen töms när koden har använts');
  const före = await rader(db, 'users');

  assert.deepEqual(await prova(db, evas, '111111'), GONE);
  assert.equal(await antal(db, 'sessions'), 1);
  assert.deepEqual(await rader(db, 'users'), före);
  assert.equal((await logIn(db, { email: EPOST, password: 'annas egna lösenord', ip: IP, now: NU })).status, 204);
  assert.equal((await logIn(db, { email: EPOST, password: 'evas eget lösenord', ip: IP, now: NU })).status, 401);
});

// ---------------------------------------------------------------------------
// (RK4) resendCode
// ---------------------------------------------------------------------------

test('(RK4) en ny kod har ett nytt token och samma lösenord, och den gamla koden gäller med sitt token', async (t) => {
  const db = await nyDatabas(t);
  const gammalt = await begärToken(db, { code: '111111' });
  const låda = brevlåda();
  const svar = await begärNy(db, gammalt, { code: '222222', send: låda.send, now: plus(NU, 1000), ip: ANNAN_IP });
  assert.deepEqual(Object.keys(svar).sort(), ['status', 'token']);
  assert.equal(svar.status, 202);
  assert.notEqual(svar.token, gammalt);
  assert.deepEqual(låda.brev, [[EPOST, '222222']]);
  const [ny, första] = (await rader(db, 'login_codes')).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  assert.equal(ny.created_at, plus(NU, 1000));
  assert.equal(ny.expires_at, plus(NU, 1000 + KVART));
  assert.equal(ny.request_ip, ANNAN_IP);
  assert.equal(ny.email, EPOST);
  assert.equal(första.attempts, 0);
  assert.equal(första.expires_at, plus(NU, KVART));

  assert.deepEqual(await prova(db, gammalt, '222222'), FEL_KOD);
  assert.deepEqual(await prova(db, svar.token, '111111'), FEL_KOD);
  assert.equal((await prova(db, svar.token, '222222')).status, 204);
  assert.equal((await logIn(db, { email: EPOST, password: LOSENORD, ip: IP, now: NU })).status, 204);
});

test('(RK4) den gamla koden skapar kontot också efter att en ny har begärts', async (t) => {
  const db = await nyDatabas(t);
  const gammalt = await begärToken(db, { code: '111111' });
  assert.equal((await begärNy(db, gammalt, { code: '222222' })).status, 202);
  assert.equal((await prova(db, gammalt, '111111')).status, 204);
});

test('(RK4) en utgången och en slutförsökt kod kan bytas', async (t) => {
  const db = await nyDatabas(t);
  const utgången = await begärToken(db);
  const senare = plus(NU, KVART);
  assert.deepEqual(await prova(db, utgången, KOD, { now: senare }), UTGÅNGEN);
  const ny = await begärNy(db, utgången, { now: senare });
  assert.equal((await prova(db, ny.token, KOD, { now: senare })).status, 204);

  const slut = await begärToken(db, { email: 'berit@example.se' });
  for (let i = 0; i < 5; i += 1) {
    await prova(db, slut, '999999');
  }
  const beritsNya = await begärNy(db, slut);
  assert.equal((await prova(db, beritsNya.token)).status, 204);
});

test('(RK4) ett använt, okänt, tomt eller för långt token ger 410 utan mejl', async (t) => {
  const db = await nyDatabas(t);
  const använt = await begärToken(db);
  await prova(db, använt);
  const låda = brevlåda();
  for (const token of [använt, 'okänt', '', undefined, null, 42, 'x'.repeat(201)]) {
    assert.deepEqual(await begärNy(db, token, { send: låda.send, sendExists: låda.send }), GONE, String(token).slice(0, 20));
  }
  assert.deepEqual(låda.brev, []);
  assert.equal(await antal(db, 'login_codes'), 1);
});

test('(RK4) taken räknar nya koder tillsammans med de första', async (t) => {
  const db = await nyDatabas(t);
  let token = await begärToken(db);
  for (let i = 0; i < 4; i += 1) {
    token = (await begärNy(db, token)).token;
  }
  assert.deepEqual(await begärNy(db, token), FÖR_MÅNGA);
  await kravNekad(db, {}, 'en ny begäran');
  assert.equal(await antal(db, 'login_codes'), 5);
});

test('(RK4) har adressen fått ett konto under tiden mejlas beskedet, och ett misslyckat utskick lämnar den gamla koden', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  assert.deepEqual(await begärNy(db, token, { send: brevlåda('failed').send }), INTE_SKICKAT);
  assert.equal(await antal(db, 'login_codes'), 1);
  assert.equal((await begärNy(db, token, { send: brevlåda('unknown').send })).uncertain, true);
  await konto(db);
  const kod = brevlåda();
  const finns = brevlåda();
  assert.equal((await begärNy(db, token, { send: kod.send, sendExists: finns.send })).status, 202);
  assert.deepEqual([kod.brev, finns.brev], [[], [[EPOST, 'https://exempel.test/app']]]);
});

// ---------------------------------------------------------------------------
// (LC2) confirmRegistration skapar kontot
// ---------------------------------------------------------------------------

test('(LC2) en ny adress får ett konto, en session och startmånaden ur today', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db, { email: ' ANNA@example.se' });
  const svar = await prova(db, token, KOD, { today: '2026-12-01' });
  assert.deepEqual(Object.keys(svar).sort(), ['status', 'token']);
  assert.equal(svar.status, 204);
  const session = await authenticate(db, { token: svar.token, now: NU });
  assert.equal(session.email, EPOST);
  assert.deepEqual(await rader(db, 'goal_counting_start'), [{ user_id: session.userId, from_month: '2026-12', created_at: NU }]);
  const [konto] = await rader(db, 'users');
  assert.equal(konto.created_at, NU);
  assert.equal(konto.email, EPOST);
});

// ---------------------------------------------------------------------------
// (LC3) koden hör till sitt token
// ---------------------------------------------------------------------------

test('(LC3) koden på en rad fungerar aldrig med en annan rads token', async (t) => {
  for (const andra of [EPOST, 'berit@example.se']) {
    const db = await nyDatabas(t);
    const a = await begärToken(db, { code: '111111' });
    const b = await begärToken(db, { email: andra, code: '222222' });
    assert.deepEqual(await prova(db, a, '222222'), FEL_KOD, andra);
    assert.deepEqual(await prova(db, b, '111111'), FEL_KOD, andra);
    assert.equal(await antal(db, 'users'), 0);
    const svar = await prova(db, b, '222222');
    assert.equal((await authenticate(db, { token: svar.token, now: NU })).email, andra);
  }
});

test('(LC3) samma kod på två rader ger olika code_hash och skapar kontot för den egna adressen', async (t) => {
  for (const andra of [EPOST, 'berit@example.se']) {
    const db = await nyDatabas(t);
    await begärToken(db);
    const b = await begärToken(db, { email: andra });
    const hashar = (await rader(db, 'login_codes')).map((rad) => rad.code_hash);
    assert.equal(hashar.length, 2);
    assert.notEqual(hashar[0], hashar[1], andra);
    const svar = await prova(db, b);
    assert.equal((await authenticate(db, { token: svar.token, now: NU })).email, andra);
    const använda = (await rader(db, 'login_codes')).filter((rad) => rad.used_at !== null);
    assert.deepEqual(använda.map((rad) => rad.email), [andra]);
  }
});

// ---------------------------------------------------------------------------
// (LC4) försöken och kodens form
// ---------------------------------------------------------------------------

test('(LC4) fyra fel ger codeWrong, det femte codeExhausted, och rätt kod därefter nekas', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  for (let i = 1; i <= 4; i += 1) {
    assert.deepEqual(await prova(db, token, '999999'), FEL_KOD, `försök ${i}`);
  }
  assert.deepEqual(await prova(db, token, '999999'), SLUT);
  assert.deepEqual(await prova(db, token), SLUT);
  assert.equal((await rader(db, 'login_codes'))[0].attempts, 5);
  assert.equal(await antal(db, 'users'), 0);
});

test('(LC4) rätt kod på femte försöket ger 204', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  for (let i = 1; i <= 4; i += 1) {
    assert.deepEqual(await prova(db, token, '999999'), FEL_KOD, `försök ${i}`);
  }
  assert.equal((await prova(db, token)).status, 204);
});

test('(LC4) tio parallella felaktiga anrop ger fem räknade försök', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  const svar = await Promise.all(Array.from({ length: 10 }, () => prova(db, token, '999999')));
  assert.equal(svar.filter((s) => s.message === FEL_KOD.message).length, 4);
  assert.equal(svar.filter((s) => s.message === SLUT.message).length, 6);
  assert.equal((await rader(db, 'login_codes'))[0].attempts, 5);
});

test('(LC4) fel format ger codeFormat och räknas inte som försök', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  for (const code of ['12345', '1234567', 'abcdef', 12345, 123456, '', null, `${KOD}${' '.repeat(45)}`, '1'.repeat(1_000_000)]) {
    assert.deepEqual(await prova(db, token, code), FORMAT, String(code).slice(0, 20));
  }
  assert.deepEqual(await prova(db, token, KOD, { code: undefined }), FORMAT);
  assert.equal((await rader(db, 'login_codes'))[0].attempts, 0);
});

test('(LC4) blanktecken i koden godtas', async (t) => {
  for (const code of [KOD, ' 012 345 ', '012\u00a0345', `${KOD}${' '.repeat(44)}`]) {
    const db = await nyDatabas(t);
    assert.equal((await prova(db, await begärToken(db), code)).status, 204, JSON.stringify(code));
  }
});

test('(LC4) generateCode ger alltid sex siffror ur crypto.randomInt(0, 1000000)', (t) => {
  const anrop = [];
  const värden = [7, 0, 999999];
  t.mock.method(crypto, 'randomInt', (...args) => {
    anrop.push(args);
    return värden[anrop.length - 1];
  });
  assert.deepEqual([generateCode(), generateCode(), generateCode()], ['000007', '000000', '999999']);
  assert.deepEqual(anrop, [[0, 1000000], [0, 1000000], [0, 1000000]]);
});

// ---------------------------------------------------------------------------
// (LC5) giltighetstiden och okända token
// ---------------------------------------------------------------------------

test('(LC5) koden gäller till och med en millisekund före expires_at', async (t) => {
  const db = await nyDatabas(t);
  const a = await begärToken(db);
  const b = await begärToken(db);
  assert.equal((await prova(db, a, KOD, { now: plus(NU, KVART - 1) })).status, 204);
  assert.deepEqual(await prova(db, b, KOD, { now: plus(NU, KVART) }), UTGÅNGEN);
});

test('(LC5) ett okänt, tomt eller för långt token ger 410, också med fel format på koden', async (t) => {
  const db = await nyDatabas(t);
  await begärToken(db);
  for (const token of ['okänt', '', undefined, null, 42, 'x'.repeat(201), 'x'.repeat(1_000_000)]) {
    assert.deepEqual(await prova(db, token), GONE, String(token).slice(0, 20));
  }
  assert.deepEqual(await prova(db, '', 'fel'), GONE);
  // 200 tecken är ett tillåtet token, så där svarar koden för formatet.
  assert.deepEqual(await prova(db, 'x'.repeat(200), 'fel'), FORMAT);
  assert.deepEqual(await prova(db, 'x'.repeat(201), 'fel'), GONE);
});

// ---------------------------------------------------------------------------
// (LC6) koden används en gång
// ---------------------------------------------------------------------------

test('(LC6) en använd kod ger 410, med rätt kod och med fel kod, och räknas inte', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  assert.equal((await prova(db, token)).status, 204);
  assert.deepEqual(await prova(db, token), GONE);
  assert.deepEqual(await prova(db, token, '999999'), GONE);
  assert.equal((await rader(db, 'login_codes'))[0].attempts, 1);
  assert.equal(await antal(db, 'sessions'), 1);
});

test('(LC6) två parallella anrop med samma token och kod ger 204 och 410 och en session', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  const svar = await Promise.all([prova(db, token), prova(db, token)]);
  assert.deepEqual(svar.map((s) => s.status), [204, 410]);
  assert.deepEqual(svar[1], GONE);
  assert.equal(await antal(db, 'sessions'), 1);
  assert.equal(await antal(db, 'users'), 1);
});

test('(LC6) två koder för samma nya adress parallellt ger ett konto, en session och ett 410', async (t) => {
  const db = await nyDatabas(t);
  const a = await begärToken(db, { code: '111111' });
  const b = await begärToken(db, { code: '222222' });
  const svar = await Promise.all([prova(db, a, '111111'), prova(db, b, '222222')]);
  assert.deepEqual(svar.map((s) => s.status), [204, 410]);
  assert.equal(await antal(db, 'users'), 1);
  assert.equal(await antal(db, 'goal_counting_start'), 1);
  assert.equal(await antal(db, 'sessions'), 1);
});

test('(LC6) en kod som ett parallellt anrop använder före transaktionen skapar inget konto', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  const parallell = {
    run: (sql, params) => db.run(sql, params),
    transaction: async (work) => {
      // Det andra anropets konto är redan borttaget, så adressen är ledig igen.
      await db.run('UPDATE login_codes SET used_at = ?', [NU]);
      return db.transaction(work);
    }
  };
  assert.deepEqual(await prova(parallell, token), GONE);
  assert.equal(await antal(db, 'users'), 0);
  assert.equal(await antal(db, 'sessions'), 0);
});

// makeId som ger kontot ett ledigt id och sessionen ett upptaget.
async function upptagetSessionsId(db) {
  await konto(db, { email: 'berit@example.se' });
  const [{ id }] = await rader(db, 'sessions');
  const idn = ['nytt-konto', id];
  return () => idn.shift();
}

test('(LC6) ett fel när sessionen skapas rullar tillbaka allt, och koden fungerar igen', async (t) => {
  const db = await nyDatabas(t);
  const makeId = await upptagetSessionsId(db);
  const token = await begärToken(db);
  await assert.rejects(() => prova(db, token, KOD, { makeId }), { name: 'DatabaseError' });
  assert.deepEqual((await rader(db, 'users')).map((rad) => rad.email), ['berit@example.se']);
  const rad = (await rader(db, 'login_codes')).find((r) => r.email === EPOST);
  assert.equal(rad.used_at, null);
  assert.equal(rad.attempts, 1);
  assert.equal((await prova(db, token)).status, 204);
});

test('(LC6) samma fel på femte försöket: nästa anrop ger codeExhausted och inget konto', async (t) => {
  const db = await nyDatabas(t);
  const makeId = await upptagetSessionsId(db);
  const token = await begärToken(db);
  for (let i = 1; i <= 4; i += 1) {
    await prova(db, token, '999999');
  }
  await assert.rejects(() => prova(db, token, KOD, { makeId }), { name: 'DatabaseError' });
  assert.deepEqual(await prova(db, token), SLUT);
  assert.deepEqual((await rader(db, 'users')).map((rad) => rad.email), ['berit@example.se']);
});

// ---------------------------------------------------------------------------
// (LC7) taken och utfallet av utskicket
// ---------------------------------------------------------------------------

// Skickar en begäran per rad i plan och kräver att varje går igenom.
async function fyll(db, plan) {
  for (const val of plan) {
    await begärToken(db, val);
  }
}

function upprepa(n, val) {
  return Array.from({ length: n }, (_, i) => (typeof val === 'function' ? val(i) : val));
}

// Kräver att begäran nekas utan mejl och utan ny rad.
async function kravNekad(db, val, text) {
  const låda = brevlåda();
  const före = await antal(db, 'login_codes');
  assert.deepEqual(await begär(db, { ...val, send: låda.send }), FÖR_MÅNGA, text);
  assert.deepEqual(låda.brev, [], text);
  assert.equal(await antal(db, 'login_codes'), före, text);
}

test('(LC7) emailAndIpHour: fem per timme från en IP-adress till en adress', async (t) => {
  const db = await nyDatabas(t);
  await fyll(db, upprepa(5, {}));
  await kravNekad(db, {}, 'den sjätte');
  await kravNekad(db, { now: plus(NU, TIMME) }, 'precis en timme senare');
  // Varken adressen eller IP-adressen för sig är spärrad.
  await fyll(db, [{ ip: ANNAN_IP }, { email: 'berit@example.se' }]);
  await fyll(db, [{ now: plus(NU, TIMME + 1) }]);
});

test('(LC7) emailAndIpDay: tio per dygn från en IP-adress till en adress', async (t) => {
  const db = await nyDatabas(t);
  const andra = plus(NU, 2 * TIMME);
  await fyll(db, [...upprepa(5, {}), ...upprepa(5, { now: andra })]);
  await kravNekad(db, { now: plus(NU, 4 * TIMME) }, 'den elfte');
  await kravNekad(db, { now: plus(NU, DYGN) }, 'precis ett dygn senare');
  await fyll(db, [{ ip: ANNAN_IP, now: plus(NU, 4 * TIMME) }, { email: 'berit@example.se', now: plus(NU, 4 * TIMME) }]);
  await fyll(db, [{ now: plus(NU, DYGN + 1) }]);
});

test('(LC7) emailHour: tio per timme till en adress från alla IP-adresser', async (t) => {
  const db = await nyDatabas(t);
  await fyll(db, upprepa(10, (i) => ({ ip: `10.0.0.${i}` })));
  await kravNekad(db, { ip: '10.0.0.99' }, 'den elfte');
  await kravNekad(db, { ip: '10.0.0.99', now: plus(NU, TIMME) }, 'precis en timme senare');
  await fyll(db, [{ ip: '10.0.0.99', email: 'berit@example.se' }]);
  await fyll(db, [{ ip: '10.0.0.99', now: plus(NU, TIMME + 1) }]);
});

test('(LC7) emailDay: trettio per dygn till en adress från alla IP-adresser', async (t) => {
  const db = await nyDatabas(t);
  await fyll(db, upprepa(30, (i) => ({ ip: `10.0.0.${i}`, now: plus(NU, Math.floor(i / 10) * 2 * TIMME) })));
  await kravNekad(db, { ip: '10.0.0.99', now: plus(NU, 6 * TIMME) }, 'den trettioförsta');
  await kravNekad(db, { ip: '10.0.0.99', now: plus(NU, DYGN) }, 'precis ett dygn senare');
  await fyll(db, [{ ip: '10.0.0.99', email: 'berit@example.se', now: plus(NU, 6 * TIMME) }]);
  await fyll(db, [{ ip: '10.0.0.99', now: plus(NU, DYGN + 1) }]);
});

test('(LC7) ipHour: tjugo per timme från en IP-adress till alla adresser', async (t) => {
  const db = await nyDatabas(t);
  await fyll(db, upprepa(20, (i) => ({ email: `k${i}@example.se` })));
  await kravNekad(db, { email: 'ny@example.se' }, 'den tjugoförsta');
  await kravNekad(db, { email: 'ny@example.se', now: plus(NU, TIMME) }, 'precis en timme senare');
  await fyll(db, [{ email: 'ny@example.se', ip: ANNAN_IP }]);
  await fyll(db, [{ email: 'ny@example.se', now: plus(NU, TIMME + 1) }]);
});

test('(LC7) ipDay: en IP-adress mot 41 olika adresser under ett dygn får iväg 40 mejl', async (t) => {
  const db = await nyDatabas(t);
  const låda = brevlåda();
  const status = [];
  for (let i = 0; i < 41; i += 1) {
    const now = plus(NU, i * 30 * 60 * 1000);
    status.push((await begär(db, { email: `k${i}@example.se`, now, send: låda.send })).status);
  }
  assert.deepEqual(status, [...upprepa(40, 202), 429]);
  assert.equal(låda.brev.length, 40);
  await kravNekad(db, { email: 'ny@example.se', now: plus(NU, DYGN) }, 'precis ett dygn senare');
  await fyll(db, [{ email: 'ny@example.se', ip: ANNAN_IP, now: plus(NU, 20 * TIMME) }]);
  await fyll(db, [{ email: 'ny@example.se', now: plus(NU, DYGN + 1) }]);
});

test('(LC7) 45 olika adresser från 45 olika IP-adresser spärrar inte varandra', async (t) => {
  const db = await nyDatabas(t);
  await fyll(db, upprepa(45, (i) => ({ email: `k${i}@example.se`, ip: `10.0.0.${i}` })));
});

test('(LC7) trettio parallella begäranden från en IP-adress ger exakt fem 202, och en annan IP nekas inte', async (t) => {
  const db = await nyDatabas(t);
  const låda = brevlåda();
  const anrop = upprepa(30, () => () => begär(db, { send: låda.send }));
  anrop.splice(15, 0, () => begär(db, { ip: ANNAN_IP }));
  const svar = await Promise.all(anrop.map((starta) => starta()));
  const [insprängd] = svar.splice(15, 1);
  assert.equal(insprängd.status, 202);
  assert.equal(svar.filter((s) => s.status === 202).length, 5);
  assert.equal(svar.filter((s) => s.status === 429).length, 25);
  assert.equal(låda.brev.length, 5);
  assert.equal((await begär(db, { ip: ANNAN_IP })).status, 202);
});

test('(LC7) ett misslyckat utskick ger 502, lämnar ingen rad och spärrar inte nästa', async (t) => {
  const db = await nyDatabas(t);
  const orörd = await begärToken(db, { email: 'berit@example.se' });
  const { send } = brevlåda('failed');
  for (let i = 0; i < 50; i += 1) {
    assert.deepEqual(await begär(db, { send }), INTE_SKICKAT, `utskick ${i}`);
  }
  assert.deepEqual((await rader(db, 'login_codes')).map((rad) => rad.email), ['berit@example.se']);
  assert.equal((await begär(db)).status, 202);
  assert.equal((await prova(db, orörd)).status, 204);
});

test('(LC7) ett osäkert utskick ger 202 med uncertain, räknas mot taket, och koden fungerar', async (t) => {
  const db = await nyDatabas(t);
  const { send } = brevlåda('unknown');
  const svar = await begär(db, { send });
  assert.deepEqual(svar, { status: 202, token: svar.token, uncertain: true });
  assert.equal(await antal(db, 'login_codes'), 1);
  await fyll(db, upprepa(4, {}));
  await kravNekad(db, {}, 'den sjätte, med det osäkra utskicket räknat');
  assert.equal((await prova(db, svar.token)).status, 204);
});

test('(LC7) send anropas utanför transaktionen: en annan begäran går igenom medan ett utskick väntar', async (t) => {
  const db = await nyDatabas(t);
  let släpp;
  const hållet = new Promise((resolve) => {
    släpp = () => resolve('sent');
  });
  let skickar;
  const börjat = new Promise((resolve) => {
    skickar = resolve;
  });
  const första = begär(db, {
    send: () => {
      skickar();
      return hållet;
    }
  });
  await börjat;
  let tidsgräns;
  const utfall = await Promise.race([
    begär(db, { email: 'berit@example.se' }).then((svar) => svar.status),
    new Promise((resolve) => {
      tidsgräns = setTimeout(resolve, RESPONSE_TIMEOUT_MS, 'inget svar');
    })
  ]);
  clearTimeout(tidsgräns);
  släpp();
  const förstaSvaret = await första;
  assert.equal(utfall, 202);
  assert.equal(förstaSvaret.status, 202);
});

test('(LC7) låset är den första satsen i transaktionen, lösenordet hashas före den och send anropas efter COMMIT', async () => {
  const händelser = [];
  const inspelare = {
    transaction: async (work) => {
      händelser.push('BEGIN');
      const värde = await work();
      händelser.push('COMMIT');
      return värde;
    },
    run: async (sql, params) => {
      händelser.push([sql, params]);
      return { rows: sql.includes('FROM users') ? [] : [{ antal: 0 }], rowCount: 1 };
    }
  };
  const svar = await begär(inspelare, {
    makeSalt: () => {
      händelser.push('salt');
      return 'ab'.repeat(16);
    },
    send: async () => {
      händelser.push('send');
      return 'sent';
    }
  });
  assert.equal(svar.status, 202);
  assert.deepEqual(händelser.slice(0, 3), ['salt', 'BEGIN', ['SELECT pg_advisory_xact_lock(?)', [1405]]], 'låset först');
  const slut = händelser.indexOf('COMMIT');
  assert.notEqual(slut, -1);
  assert.deepEqual(händelser.slice(slut + 2), ['send'], 'send efter COMMIT');
  assert.match(händelser[slut + 1][0], /FROM users WHERE email = \?/);
  assert.equal(händelser.some(([sql]) => sql.includes('INSERT INTO login_codes')), true);
});

// ---------------------------------------------------------------------------
// (LC8) rensningen och borttagningen av kontot
// ---------------------------------------------------------------------------

test('(LC8) en rad äldre än ett dygn rensas, och en precis på gränsen står kvar', async (t) => {
  const db = await nyDatabas(t);
  await fyll(db, [{ email: 'gammal@example.se' }, { email: 'gräns@example.se', now: plus(NU, 1) }]);
  await fyll(db, [{ email: 'ny@example.se', now: plus(NU, DYGN + 1) }]);
  assert.deepEqual((await rader(db, 'login_codes')).map((rad) => rad.email).sort(), ['gräns@example.se', 'ny@example.se']);
});

test('sessionscookien är HttpOnly och SameSite=Lax, och Secure bara i drift', () => {
  const tidigare = process.env.NODE_ENV;
  try {
    delete process.env.NODE_ENV;
    assert.equal(sessionCookie('abc'), `${SESSION_COOKIE_NAME}=abc; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`);
    assert.equal(clearedSessionCookie(), `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
    process.env.NODE_ENV = 'production';
    assert.equal(sessionCookie('abc').endsWith('; Secure'), true);
  } finally {
    if (tidigare === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = tidigare;
    }
  }
});

test('readSessionToken hittar cookien bland andra', () => {
  assert.equal(readSessionToken({ headers: { cookie: `a=1; ${SESSION_COOKIE_NAME}=tok; b=2` } }), 'tok');
  assert.equal(readSessionToken({ headers: {} }), null);
  assert.equal(readSessionToken({ headers: { cookie: 'a=1' } }), null);
});

// ---------------------------------------------------------------------------
// (GL1) och (GL2) glömt lösenord (ARKITEKTUR.md, "Etapp 1", "Glömt lösenord")
// ---------------------------------------------------------------------------

function begärLänk(db, val = {}) {
  return requestPasswordReset(db, { email: EPOST, ip: IP, now: NU, appUrl: APP, send: async () => 'sent', ...val });
}

// Hela vägen, som hanteraren gör den: svaret först, sedan finish.
async function länkTill(db, val = {}) {
  const låda = länklåda();
  const svar = await begärLänk(db, { ...val, send: låda.send });
  assert.equal(svar.status, 202, JSON.stringify(svar));
  await svar.finish();
  return låda;
}

const FÖR_MÅNGA_LÄNKAR = { status: 429, message: 'För många begäranden om nytt lösenord. Försök igen om en stund.' };
const OGILTIG_LÄNK = { status: 400, message: 'Länken är ogiltig eller har gått ut. Begär en ny länk.', field: 'token' };

// Skickar varje sats vidare till databasen och sparar den, med värdena.
function inspelad(db) {
  const satser = [];
  return {
    satser,
    db: {
      run: (sql, params) => {
        satser.push([sql.replace(/\s+/g, ' ').trim(), params]);
        return db.run(sql, params);
      },
      transaction: async (work) => {
        satser.push(['BEGIN']);
        const värde = await db.transaction(work);
        satser.push(['COMMIT']);
        return värde;
      }
    }
  };
}

test('requestPasswordReset ger 400 för en ogiltig adress och sparar inget', async (t) => {
  const db = await nyDatabas(t);
  assert.deepEqual(await begärLänk(db, { email: 'x' }), { status: 400, message: AUTH_MESSAGES.invalidEmail });
  assert.equal(await antal(db, 'mail_requests'), 0);
});

test('finish skickar en länk med ett token som bara lagras som hash', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const låda = await länkTill(db, { email: ' Anna@example.se ' });
  assert.equal(låda.brev.length, 1);
  assert.equal(låda.brev[0].to, EPOST);
  assert.match(låda.brev[0].link, /^https:\/\/exempel\.test\/app\?aterstall=[A-Za-z0-9_-]{43}$/);
  const [rad] = await rader(db, 'password_resets');
  assert.equal(rad.token_hash, crypto.createHash('sha256').update(låda.token()).digest('hex'));
  assert.deepEqual([rad.created_at, rad.expires_at, rad.used_at, rad.request_ip], [NU, plus(NU, RESET_TTL_MS), null, IP]);
});

test('(GL1) en adress med och en utan konto ger samma svar efter samma satser, och mejlet skickas först i finish', async (t) => {
  const kör = async (medKonto) => {
    const db = await nyDatabas(t);
    if (medKonto) {
      await konto(db);
    }
    const utfall = [];
    // Tre lyckade, taket, och sedan ett mejl för varje utfall från andra IP-adresser.
    const plan = [...upprepa(4, { ip: IP }), ...['sent', 'unknown', 'failed'].map((svar, i) => ({ ip: `10.0.0.${i}`, svar }))];
    for (const [i, { ip, svar = 'sent' }] of plan.entries()) {
      const spelare = inspelad(db);
      let skickade = 0;
      const { finish, ...resultat } = await begärLänk(spelare.db, {
        ip,
        makeId: () => `id-${i}-${spelare.satser.length}`,
        makeToken: () => `token-${i}`,
        send: async () => {
          skickade += 1;
          return svar;
        }
      });
      assert.equal(skickade, 0, 'mejlet skickades före svaret');
      utfall.push([resultat, typeof finish, [...spelare.satser]]);
      assert.equal(spelare.satser.some(([sql]) => /users|password_resets/.test(sql)), false, 'kontot lästes före svaret');
      await finish?.();
      assert.equal(skickade, medKonto && finish !== undefined ? 1 : 0);
    }
    return { utfall, länkar: await antal(db, 'password_resets') };
  };
  const med = await kör(true);
  const utan = await kör(false);
  assert.deepEqual(med.utfall, utan.utfall);
  assert.deepEqual(med.utfall.map(([svar]) => svar.status), [202, 202, 202, 429, 202, 202, 202]);
  assert.deepEqual([med.länkar, utan.länkar], [5, 0]);
});

test('(GL2) låset är den första satsen i transaktionen, och en nekad begäran sparas inte', async (t) => {
  const db = await nyDatabas(t);
  const spelare = inspelad(db);
  await begärLänk(spelare.db);
  assert.deepEqual(spelare.satser.slice(0, 2), [['BEGIN'], ['SELECT pg_advisory_xact_lock(?)', [1406]]]);
  await begärLänk(db);
  await begärLänk(db);
  assert.deepEqual(await begärLänk(db), FÖR_MÅNGA_LÄNKAR);
  assert.equal(await antal(db, 'mail_requests'), 3);
  const [{ id, ...rad }] = await rader(db, 'mail_requests');
  assert.equal(typeof id, 'string');
  assert.deepEqual(rad, { purpose: 'reset', account_ref: null, email: EPOST, request_ip: IP, created_at: NU });
});

// Varje tak med andra begäranden som inte når något annat tak. dröjsmål är tiden
// tills den äldsta räknade raden är precis för gammal.
const LÄNKTAK = [
  { namn: 'emailAndIpHour', plan: upprepa(3, {}), sista: {}, fönster: TIMME },
  { namn: 'emailAndIpDay', plan: upprepa(6, (i) => ({ now: plus(NU, Math.floor(i / 2) * TIMME * 2) })), sista: {}, fönster: DYGN },
  { namn: 'emailHour', plan: upprepa(6, (i) => ({ ip: `10.0.0.${i}` })), sista: {}, fönster: TIMME },
  { namn: 'ipHour', plan: upprepa(10, (i) => ({ email: `a${i}@example.se` })), sista: {}, fönster: TIMME },
  { namn: 'ipDay', plan: upprepa(20, (i) => ({ email: `a${i}@example.se`, now: plus(NU, i * TIMME / 4) })), sista: {}, fönster: DYGN }
];

for (const { namn, plan, sista, fönster } of LÄNKTAK) {
  test(`(GL2) ${namn}: taket nekar nästa begäran, och en millisekund efter fönstret går den igenom`, async (t) => {
    const db = await nyDatabas(t);
    for (const val of plan) {
      assert.equal((await begärLänk(db, val)).status, 202, JSON.stringify(val));
    }
    assert.deepEqual(await begärLänk(db, { ...sista, now: plus(NU, fönster) }), FÖR_MÅNGA_LÄNKAR);
    assert.equal((await begärLänk(db, { ...sista, now: plus(NU, fönster + 1) })).status, 202);
  });
}

test('(GL2) en IP-adress mot tre adresser fyller sitt eget tak men stänger inte ute någon annan från dem', async (t) => {
  const db = await nyDatabas(t);
  for (const email of ['a@example.se', 'b@example.se', 'c@example.se']) {
    await fyllLänkar(db, 3, { email });
  }
  assert.equal((await begärLänk(db, { email: 'a@example.se', ip: ANNAN_IP })).status, 202);
  await fyllLänkar(db, 1, { email: 'd@example.se' });
  assert.deepEqual(await begärLänk(db, { email: 'e@example.se' }), FÖR_MÅNGA_LÄNKAR);
});

async function fyllLänkar(db, n, val) {
  for (let i = 0; i < n; i += 1) {
    assert.equal((await begärLänk(db, val)).status, 202);
  }
}

test('(GL2) rader äldre än ett dygn rensas, och en precis på gränsen står kvar', async (t) => {
  const db = await nyDatabas(t);
  await begärLänk(db, { email: 'gammal@example.se' });
  await begärLänk(db, { email: 'gräns@example.se', now: plus(NU, 1) });
  await begärLänk(db, { email: 'ny@example.se', now: plus(NU, DYGN + 1) });
  assert.deepEqual((await rader(db, 'mail_requests')).map((rad) => rad.email).sort(), ['gräns@example.se', 'ny@example.se']);
});

test('(GL2) begäranden om kod för att radera kontot eller byta adress räknas inte mot taken', async (t) => {
  const db = await nyDatabas(t);
  for (let i = 0; i < 25; i += 1) {
    await prepare(db, 'INSERT INTO mail_requests (id, purpose, account_ref, email, request_ip, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(`r-${i}`, i % 2 === 0 ? 'delete' : 'email', 'u', EPOST, IP, NU);
  }
  await fyllLänkar(db, 3);
});

test('(GL2) misslyckas mejlet tas länken bort, är utfallet okänt står den kvar', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  for (const [utfall, kvar] of [['failed', 0], ['unknown', 1], ['sent', 2]]) {
    await (await begärLänk(db, { send: async () => utfall })).finish();
    assert.equal(await antal(db, 'password_resets'), kvar, utfall);
  }
  assert.equal(await antal(db, 'mail_requests'), 3, 'ett misslyckat mejl räknas');
});

test('(GL2) byts adressen innan finish körs skapas ingen länk och inget mejl skickas', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const låda = länklåda();
  const svar = await begärLänk(db, { send: låda.send });
  await prepare(db, 'UPDATE users SET email = ?').run('ny@example.se');
  await svar.finish();
  assert.deepEqual(låda.brev, []);
  assert.equal(await antal(db, 'password_resets'), 0);
});

test('(GL2) finish och resetPassword låser kontot före sina skrivningar', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const spelare = inspelad(db);
  const låda = länklåda();
  const svar = await begärLänk(spelare.db, { send: låda.send });
  spelare.satser.length = 0;
  await svar.finish();
  assert.deepEqual(spelare.satser.map(([sql]) => sql.split(' ').slice(0, 3).join(' ')), ['BEGIN', 'SELECT id FROM', 'INSERT INTO password_resets', 'COMMIT']);
  assert.deepEqual(spelare.satser[1], ['SELECT id FROM users WHERE email = ? FOR UPDATE', [EPOST]]);

  spelare.satser.length = 0;
  assert.equal((await resetPassword(spelare.db, { token: låda.token(), password: 'ett nytt lösenord', now: NU })).status, 204);
  const satser = spelare.satser.map(([sql]) => sql);
  assert.match(satser[1], /^SELECT user_id FROM password_resets WHERE token_hash = \?$/);
  assert.equal(satser[2], 'SELECT id FROM users WHERE id = ? FOR UPDATE');
  assert.match(satser[3], /^UPDATE password_resets SET used_at = \? WHERE token_hash = \?/);
});

test('(GL2) samma länk två gånger parallellt ger ett 204 och ett 400', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const token = (await länkTill(db)).token();
  const svar = await Promise.all(['lösenord nummer ett', 'lösenord nummer två'].map((password) => resetPassword(db, { token, password, now: NU })));
  assert.deepEqual(svar.map((s) => s.status).sort(), [204, 400]);
  assert.deepEqual(svar.find((s) => s.status === 400), OGILTIG_LÄNK);
});

// PGlite kör en transaktion i taget, så det parallella anropet görs här mellan
// uppslaget av länken och låset, där PostgreSQL släpper fram det.
test('(GL2) en länk som ett annat anrop använder efter uppslaget ger 400 och ändrar inget', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const token = (await länkTill(db)).token();
  let före;
  const mellan = {
    transaction: (work) => db.transaction(work),
    run: async (sql, params) => {
      const svar = await db.run(sql, params);
      if (sql.startsWith('SELECT user_id FROM password_resets')) {
        await db.run('UPDATE password_resets SET used_at = ?', [NU]);
        före = await rader(db, 'users');
      }
      return svar;
    }
  };
  assert.deepEqual(await resetPassword(mellan, { token, password: 'lösenord nummer två', now: NU }), OGILTIG_LÄNK);
  assert.deepEqual(await rader(db, 'users'), före);
});

test('(GL2) ett nytt lösenord gör kontots övriga länkar och koder ogiltiga, men inte ett annat kontos', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const { token: beritsSession } = await konto(db, { email: 'berit@example.se' });
  const första = (await länkTill(db)).token();
  const andra = (await länkTill(db)).token();
  const berits = (await länkTill(db, { email: 'berit@example.se' })).token();
  for (const { id, email } of await rader(db, 'users')) {
    await prepare(db, "INSERT INTO account_codes (id, user_id, purpose, token_hash, code_hash, created_at, expires_at) VALUES (?, ?, 'delete', ?, 'k', ?, ?)")
      .run(`kod-${email}`, id, `t-${email}`, NU, NU);
  }
  assert.equal((await resetPassword(db, { token: andra, password: 'ett nytt lösenord', now: NU })).status, 204);
  assert.deepEqual(await resetPassword(db, { token: första, password: 'ett nytt lösenord', now: NU }), OGILTIG_LÄNK);
  assert.deepEqual((await rader(db, 'account_codes')).map((rad) => [rad.id, rad.used_at]).sort(), [[`kod-${EPOST}`, NU], ['kod-berit@example.se', null]]);
  assert.notEqual(await authenticate(db, { token: beritsSession, now: NU }), null);
  assert.equal((await resetPassword(db, { token: berits, password: 'ett nytt lösenord', now: NU })).status, 204);
});

test('(GL2) fyra IP-adresser som begär länkar i två dygn kan aldrig neka ägaren utan att en länk gäller', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  let senaste = null;
  let nekad = 0;
  for (let ms = 0; ms < 2 * DYGN; ms += KVART) {
    const now = plus(NU, ms);
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4']) {
      const låda = länklåda();
      const svar = await begärLänk(db, { ip, now, send: låda.send });
      if (svar.status === 202) {
        await svar.finish();
        senaste = { token: låda.token(), now };
      }
    }
    // Ägaren prövas utan att räknas: raden tas bort igen.
    const ägaren = await begärLänk(db, { ip: '9.9.9.9', now });
    if (ägaren.status === 429) {
      nekad += 1;
      const [länk] = await prepare(db, 'SELECT id FROM password_resets WHERE used_at IS NULL AND expires_at > ?').all(now);
      assert.notEqual(länk, undefined, `ägaren nekas ${now} utan en länk som gäller`);
    } else {
      await prepare(db, 'DELETE FROM mail_requests WHERE request_ip = ?').run('9.9.9.9');
    }
  }
  assert.equal(nekad > 0, true, 'taket nåddes aldrig');
  assert.equal((await resetPassword(db, { token: senaste.token, password: 'ett nytt lösenord', now: senaste.now })).status, 204);
});

// (IP1) ARKITEKTUR.md, "Etapp 1", "Klientens IP-adress".
test('(IP1) clientIp läser X-Forwarded-For efter TRUST_PROXY, och bara en IP-adress godtas', (t) => {
  const tidigare = process.env.TRUST_PROXY;
  t.after(() => {
    delete process.env.TRUST_PROXY;
    if (tidigare !== undefined) {
      process.env.TRUST_PROXY = tidigare;
    }
  });
  const V6 = '2001:0db8:0000:0000:0000:0000:0000:0001';
  const LANGST = '0000:0000:0000:0000:0000:ffff:255.255.255.255';
  assert.equal(LANGST.length, 45);
  const tre = '203.0.113.1, 203.0.113.2 ,203.0.113.3';
  for (const [trust, header, väntat] of [
    [undefined, tre, IP], ['', tre, IP], [' ', tre, IP],
    ['1', tre, '203.0.113.1'], [' 1 ', tre, '203.0.113.1'],
    ['sista:1', tre, '203.0.113.3'], ['sista:2', tre, '203.0.113.2'], ['sista:3', tre, '203.0.113.1'],
    ['sista:4', tre, IP], ['sista:5', tre, IP], ['sista:5', `${tre},b,c`, '203.0.113.1'],
    ['1', '203.0.113.9', '203.0.113.9'], ['sista:1', '203.0.113.9', '203.0.113.9'], ['sista:2', '203.0.113.9', IP],
    ['1', V6, V6], ['1', '::1', '::1'], ['1', LANGST, LANGST], ['1', `0${LANGST}`, IP],
    ['1', 'fe80::1%x', IP], ['1', `fe80::1%${'x'.repeat(5000)}`, IP], ['sista:1', '::ffff:1.2.3.4%1', IP],
    ['1', 'skräp', IP], ['1', '', IP], ['1', ' ,203.0.113.2', IP], ['1', '203.0.113.256', IP], ['1', '203.0.113.1:80', IP],
    ['1', undefined, IP], ['1', ['203.0.113.1'], IP], ['sista:6', tre, IP], ['ja', tre, IP]
  ]) {
    delete process.env.TRUST_PROXY;
    if (trust !== undefined) {
      process.env.TRUST_PROXY = trust;
    }
    assert.equal(clientIp({ headers: { 'x-forwarded-for': header }, socket: { remoteAddress: IP } }), väntat, `${trust} ${String(header).slice(0, 60)}`);
  }
  process.env.TRUST_PROXY = '1';
  assert.equal(clientIp({ headers: {}, socket: {} }), 'okänd');
});
