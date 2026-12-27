import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';

import {
  NOT_LOGGED_IN_MESSAGE,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  authenticate,
  clearedSessionCookie,
  clientIp,
  deleteAccount,
  generateCode,
  isValidEmail,
  logIn,
  logOut,
  normalizeEmail,
  readSessionToken,
  requestCode,
  requireSession,
  sessionCookie
} from '../src/server/auth.js';
import { MEMORY_PATH, exec, openDatabase } from '../src/server/db.js';
import { addMonthItem, readMonth } from '../src/server/months.js';
import { signIn } from './helpers/account.js';
import { prepare } from './helpers/sql.js';

const NU = '2026-10-17T10:00:00.000Z';
const EPOST = 'anna@example.se';
const IP = '198.51.100.7';
// Inloggningens dag, i en annan månad än NU: logIn kräver today.
const IDAG = '2026-11-24';

function plus(iso, ms) {
  return new Date(Date.parse(iso) + ms).toISOString();
}

async function nyDatabas(t) {
  const db = await openDatabase(MEMORY_PATH);
  t.after(() => db.close());
  return db;
}

function konto(db, { email = EPOST } = {}) {
  return signIn(db, { email, now: NU, today: IDAG });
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

const KOD = '012345';
const ANNAN_IP = '198.51.100.8';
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
  return requestCode(db, { email: EPOST, ip: IP, now: NU, makeCode: () => code, send: async () => 'sent', ...val });
}

async function begärToken(db, val) {
  const svar = await begär(db, val);
  assert.equal(svar.status, 202, JSON.stringify(svar));
  return svar.token;
}

function prova(db, token, code = KOD, extra = {}) {
  return logIn(db, { token, code, now: NU, today: IDAG, ...extra });
}

const GONE = { status: 410, message: 'Koden gäller inte längre. Skriv din e-postadress för att få en ny.' };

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
// (LC1) requestCode
// ---------------------------------------------------------------------------

test('(LC1) requestCode ger 202 med ett token, skapar inget konto och sparar varken token eller kod', async (t) => {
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
  // Id:t är slumpat och skulle kunna innehålla sex siffror i följd av en slump.
  const { id: _id, ...resten } = rad;
  for (const [kolumn, värde] of Object.entries(resten)) {
    assert.equal(String(värde).includes(svar.token), false, kolumn);
    assert.equal(String(värde) === KOD, false, kolumn);
  }
  // Varken koden ensam eller tokenet ensamt ger den sparade hashen.
  const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
  assert.equal(rad.code_hash, sha(`${svar.token}:${KOD}`));
  assert.equal(rad.token_hash, sha(svar.token));
});

test('(LC1) svaret har samma form med och utan konto, och users läses inte', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const med = await begär(db);
  const utan = await begär(db, { email: 'ingen@example.se' });
  assert.deepEqual(Object.keys(med), Object.keys(utan));
  assert.equal(med.status, utan.status);
  await exec(db, 'ALTER TABLE users RENAME TO users_bort');
  assert.equal((await begär(db)).status, 202);
});

test('(LC1) en ogiltig adress ger 400 med fältet, inget mejl och ingen rad', async (t) => {
  const db = await nyDatabas(t);
  const låda = brevlåda();
  for (const email of ['inte-en-adress', '', undefined, 42]) {
    assert.deepEqual(await begär(db, { email, send: låda.send }), {
      status: 400, message: 'Ange en giltig e-postadress.', field: 'email'
    }, String(email));
  }
  assert.deepEqual(låda.brev, []);
  assert.equal(await antal(db, 'login_codes'), 0);
});

// ---------------------------------------------------------------------------
// (LC2) logIn för en ny och en befintlig adress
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
  assert.equal((await rader(db, 'users'))[0].created_at, NU);
});

test('(LC2) ett befintligt konto får en session till, med samma userId och orörd startmånad', async (t) => {
  const db = await nyDatabas(t);
  const { token: första } = await konto(db);
  const före = await rader(db, 'goal_counting_start');
  const { userId } = await authenticate(db, { token: första, now: NU });
  const svar = await prova(db, await begärToken(db, { email: 'Anna@EXAMPLE.se' }), KOD, { today: '2027-03-01' });
  assert.equal(svar.status, 204);
  assert.equal((await authenticate(db, { token: svar.token, now: NU })).userId, userId);
  assert.equal(await antal(db, 'users'), 1);
  assert.deepEqual(await rader(db, 'goal_counting_start'), före);
  // Den första sessionen gäller fortfarande.
  assert.equal((await authenticate(db, { token: första, now: NU })).userId, userId);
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

test('(LC3) samma kod på två rader ger olika code_hash och loggar in på den egna adressen', async (t) => {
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

test('(LC6) två parallella inloggningar med samma token och kod ger 204 och 410 och en session', async (t) => {
  const db = await nyDatabas(t);
  const token = await begärToken(db);
  const svar = await Promise.all([prova(db, token), prova(db, token)]);
  assert.deepEqual(svar.map((s) => s.status), [204, 410]);
  assert.deepEqual(svar[1], GONE);
  assert.equal(await antal(db, 'sessions'), 1);
  assert.equal(await antal(db, 'users'), 1);
});

test('(LC6) två koder för samma nya adress parallellt ger ett konto och två sessioner', async (t) => {
  const db = await nyDatabas(t);
  const a = await begärToken(db, { code: '111111' });
  const b = await begärToken(db, { code: '222222' });
  const svar = await Promise.all([prova(db, a, '111111'), prova(db, b, '222222')]);
  assert.deepEqual(svar.map((s) => s.status), [204, 204]);
  assert.equal(await antal(db, 'users'), 1);
  assert.equal(await antal(db, 'goal_counting_start'), 1);
  assert.equal(await antal(db, 'sessions'), 2);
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

test('(LC6) tas kontot bort innan users läses blir svaret 410, och hela transaktionen rullas tillbaka', async (t) => {
  const db = await nyDatabas(t);
  await konto(db);
  const token = await begärToken(db);
  const före = [await rader(db, 'users'), await rader(db, 'sessions'), await rader(db, 'goal_counting_start')];
  // PGlite kör en transaktion i taget, så borttagningen läggs in här, mellan
  // INSERT ... ON CONFLICT och läsningen av kontots id.
  let borttagningar = 0;
  const mellan = {
    transaction: (work) => db.transaction(work),
    run: async (sql, params) => {
      if (sql === 'SELECT id FROM users WHERE email = ?') {
        borttagningar += 1;
        await db.run('DELETE FROM users WHERE email = ?', params);
      }
      return db.run(sql, params);
    }
  };
  assert.deepEqual(await prova(mellan, token), GONE);
  assert.equal(borttagningar, 1);
  assert.deepEqual([await rader(db, 'users'), await rader(db, 'sessions'), await rader(db, 'goal_counting_start')], före);
  const oanvänd = (await rader(db, 'login_codes')).find((rad) => rad.used_at === null);
  assert.equal(oanvänd?.attempts, 1);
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

test('(LC7) ett osäkert utskick ger 202 med uncertain, räknas mot taket, och koden loggar in', async (t) => {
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

test('(LC7) låset är den första satsen i transaktionen, och send anropas efter COMMIT', async () => {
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
      return { rows: [{ antal: 0 }], rowCount: 1 };
    }
  };
  const svar = await begär(inspelare, {
    send: async () => {
      händelser.push('send');
      return 'sent';
    }
  });
  assert.equal(svar.status, 202);
  assert.deepEqual(händelser.slice(0, 2), ['BEGIN', ['SELECT pg_advisory_xact_lock(?)', [1405]]], 'låset först');
  assert.deepEqual(händelser.slice(-2), ['COMMIT', 'send'], 'send efter COMMIT');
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

test('(LC8) deleteAccount kräver kontots adress och tar bort kontot, dess rader och adressens koder', async (t) => {
  const db = await nyDatabas(t);
  const { token } = await konto(db);
  const { userId } = await authenticate(db, { token, now: NU });
  await addMonthItem(userId, '2026-10', { kind: 'expense', name: 'Mat', amountOre: 1000, category: 'food' }, { db, now: NU });
  const { token: annans } = await konto(db, { email: 'berit@example.se' });
  await fyll(db, [{ email: 'berit@example.se' }, {}]);

  const fel = { status: 400, message: 'Adressen stämmer inte med kontots e-postadress.' };
  for (const email of ['berit@example.se', '', undefined, null, 42]) {
    assert.deepEqual(await deleteAccount(db, { userId, email }), fel, String(email));
  }
  assert.equal((await readMonth(userId, '2026-10', { db })).items.length, 1);

  assert.deepEqual(await deleteAccount(db, { userId, email: '  ANNA@Example.se ' }), { status: 204 });
  for (const tabell of ['users', 'sessions', 'month_items', 'goal_counting_start', 'login_codes']) {
    assert.equal((await rader(db, tabell)).some((r) => r.user_id === userId || r.id === userId || r.email === EPOST), false, tabell);
  }
  assert.equal(await authenticate(db, { token, now: NU }), null);
  assert.equal((await authenticate(db, { token: annans, now: NU })).email, 'berit@example.se');
  // Berits två koder: den hon loggade in med och den nya.
  assert.equal(await antal(db, 'login_codes'), 2);
});

test('(LC8) deleteAccount för en användare som inte finns ger 401', async (t) => {
  const db = await nyDatabas(t);
  assert.deepEqual(await deleteAccount(db, { userId: 'finns-inte', email: EPOST }), { status: 401, message: NOT_LOGGED_IN_MESSAGE });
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

test('clientIp läser X-Forwarded-For bara när TRUST_PROXY=1', () => {
  const req = { headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }, socket: { remoteAddress: '10.0.0.1' } };
  const tidigare = process.env.TRUST_PROXY;
  try {
    delete process.env.TRUST_PROXY;
    assert.equal(clientIp(req), '10.0.0.1');
    process.env.TRUST_PROXY = '1';
    assert.equal(clientIp(req), '203.0.113.5');
    assert.equal(clientIp({ headers: {}, socket: {} }), 'okänd');
  } finally {
    if (tidigare === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = tidigare;
    }
  }
});
