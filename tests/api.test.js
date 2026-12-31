import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';

import { deleteAccount, requestDeleteCode } from '../src/server/account.js';
import { AUTH_MESSAGES, NOT_LOGGED_IN_MESSAGE, SESSION_COOKIE_NAME } from '../src/server/auth.js';
import { backgroundIdle } from '../src/server/background.js';
import { DATABASE_MESSAGES, closeDatabase, exec, getDatabase, readRows, write } from '../src/server/db.js';
import { addMonthItem } from '../src/server/months.js';
import { createServer } from '../src/server/server.js';
import { visits } from '../src/server/visits.js';
import { TEST_PASSWORD, sessionFor, signIn } from './helpers/account.js';
import { prepare } from './helpers/sql.js';

const NU = '2026-10-17T10:00:00.000Z';
const IP = '198.51.100.7';
const EPOST = 'anna@example.se';
const OKAND = 'Okänd adress.';
const METOD = 'Metoden stöds inte.';
const OTOLKBART = 'Kunde inte tolka anropet.';

class MockResponse {
  constructor() {
    this.statusCode = null;
    this.headers = null;
    this.chunks = [];
  }

  writeHead(statusCode, headers) {
    this.statusCode = statusCode;
    this.headers = headers ?? null;
    return this;
  }

  end(chunk) {
    if (chunk !== undefined) {
      this.chunks.push(chunk);
    }
  }

  get text() {
    return this.chunks.join('');
  }

  get body() {
    return JSON.parse(this.text);
  }

  get cookie() {
    const header = this.headers?.['Set-Cookie'];
    return typeof header === 'string' ? header.split(';')[0] : null;
  }
}

function makeRequest(method, body, { cookie, account, host, length, saveId, authorization } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {};
  if (typeof cookie === 'string') {
    req.headers.cookie = cookie;
  }
  if (typeof account === 'string') {
    req.headers['x-account'] = account;
  }
  if (typeof host === 'string') {
    req.headers.host = host;
  }
  if (typeof saveId === 'string') {
    req.headers['x-save-id'] = saveId;
  }
  if (typeof authorization === 'string') {
    req.headers.authorization = authorization;
  }
  if (length !== undefined) {
    req.headers['content-length'] = String(length);
  }
  req.pause = () => {
    req.paused = true;
  };
  req.socket = { remoteAddress: IP };
  setImmediate(() => {
    if (Array.isArray(body)) {
      for (const chunk of body) {
        req.emit('data', chunk);
      }
    } else if (body !== undefined) {
      req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

// Hela filen kör utan nyckel och utanför drift; ett test som sätter något av
// värdena får dem återställda här.
const MILJO = ['HEMOCHEKONOMI_DB_FILE', 'APP_URL', 'RESEND_API_KEY', 'RESEND_FROM', 'NODE_ENV', 'MAILING_JOB_KEY', 'REVIEW_OWNER_EMAIL'];

async function riggning(t) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const tidigare = MILJO.map((name) => [name, process.env[name]]);
  for (const name of MILJO) {
    delete process.env[name];
  }
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.after(async () => {
    await backgroundIdle();
    await closeDatabase();
    for (const [name, värde] of tidigare) {
      if (värde === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = värde;
      }
    }
  });
  return {
    db: getDatabase(),
    async call(method, pathname, { body, cookie, account, host, length, saveId, authorization, now = NU } = {}) {
      const res = new MockResponse();
      const req = makeRequest(method, body, { cookie, account, host, length, saveId, authorization });
      const handled = await handleApiRequest(req, res, pathname, now);
      return { handled, res, req };
    }
  };
}

// Hängningsspärren för ett svar som felaktigt väntar på ett hållet mejl.
const RESPONSE_TIMEOUT_MS = 30000;

async function inomTidsgränsen(anrop) {
  let tidsgräns;
  const svar = await Promise.race([
    anrop,
    new Promise((resolve) => {
      tidsgräns = setTimeout(resolve, RESPONSE_TIMEOUT_MS, null);
    })
  ]);
  clearTimeout(tidsgräns);
  return svar;
}

// En fetch där Resend inte svarar förrän släpp() anropas.
function hållMejlen(t) {
  const skickade = [];
  let släpp;
  const hållet = new Promise((resolve) => {
    släpp = resolve;
  });
  const första = new Promise((resolve) => {
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      skickade.push(JSON.parse(init.body));
      resolve();
      await hållet;
      return new Response('{}', { status: 200 });
    });
  });
  return { skickade, släpp, första };
}

async function registrera(email = EPOST) {
  return (await signIn(getDatabase(), { email, now: NU })).cookie;
}

// Kontots id, som sidan får av GET /api/mig och skickar i X-Account.
async function idFör(email = EPOST) {
  const [rad] = await readRows(getDatabase(), 'SELECT id FROM users WHERE email = ?', [email]);
  return rad.id;
}

const LOSENORD = TEST_PASSWORD;
const REGISTRERA = '/api/auth/registrera';
const NY_KOD = '/api/auth/ny-kod';
const BEKRAFTA = '/api/auth/bekrafta';
const LOGGA_IN = '/api/auth/logga-in';
const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/;

function fältfel(field, message) {
  return { error: message, fieldErrors: [{ field, message }] };
}

// Gör anropet och ger raderna som skrevs i terminalen under tiden.
async function medTerminal(t, anrop) {
  const rader = [];
  const log = t.mock.method(console, 'log', (...delar) => rader.push(delar.join(' ')));
  const { res } = await anrop();
  log.mock.restore();
  return { res, rader };
}

function läsKod({ res, rader }) {
  assert.equal(res.statusCode, 202, res.text);
  const inledning = `Kod för nytt konto till ${EPOST}: `;
  const koder = rader.filter((rad) => rad.startsWith(inledning));
  assert.equal(koder.length, 1, rader.join('\n'));
  return { res, token: res.body.token, code: koder[0].slice(inledning.length) };
}

// Begär en kod genom vägen och läser den ur terminalraden, som utanför drift.
async function begärKod(t, call, email = EPOST) {
  return läsKod(await medTerminal(t, () => call('POST', REGISTRERA, { body: { email, password: LOSENORD } })));
}

test('(LC9) hela vägen: koden ur terminalen skapar kontot, och därefter räcker lösenordet', async (t) => {
  const { call } = await riggning(t);
  const { res: begäran, token, code } = await begärKod(t, call, ' Anna@Example.se');
  assert.deepEqual(begäran.body, { token });
  assert.match(token, TOKEN_FORM);
  assert.match(code, /^[0-9]{6}$/);
  assert.equal(begäran.headers['Set-Cookie'], undefined);
  assert.equal(begäran.text.includes(code), false);

  const { res } = await call('POST', BEKRAFTA, { body: { token, code } });
  assert.equal(res.statusCode, 204, res.text);
  assert.equal(res.text, '');
  assert.match(res.headers['Set-Cookie'], new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9_-]{43}; HttpOnly; Path=/; SameSite=Lax`));
  const mig = await call('GET', '/api/mig', { cookie: res.cookie });
  assert.equal(mig.res.statusCode, 200);
  assert.deepEqual(mig.res.body, { email: EPOST, id: await idFör(), mailings: false });
  assert.equal((await call('GET', '/api/mig', { cookie: `${SESSION_COOKIE_NAME}=${token}` })).res.statusCode, 401);

  assert.equal((await call('POST', '/api/auth/logga-ut', { cookie: res.cookie })).res.statusCode, 204);
  const igen = await call('POST', LOGGA_IN, { body: { email: EPOST, password: LOSENORD } });
  assert.equal(igen.res.statusCode, 204);
  assert.deepEqual((await call('GET', '/api/mig', { cookie: igen.res.cookie })).res.body, { email: EPOST, id: await idFör(), mailings: false });
});

// ARKITEKTUR.md, "Paket 7.4".
test('(BS7) ett skapat konto räknas en gång, men inte en fel kod eller en inloggning', async (t) => {
  const { db, call } = await riggning(t);
  // Konton som andra testfall har skapat kan vänta i räknaren.
  await visits.flush();
  await exec(db, 'DELETE FROM visit_counts');
  const statistik = async () => {
    await visits.flush();
    return readRows(db, 'SELECT item, total FROM visit_counts');
  };
  const { token, code } = await begärKod(t, call);
  const fel = await call('POST', BEKRAFTA, { body: { token, code: code === '000000' ? '000001' : '000000' } });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(await statistik(), []);
  assert.equal((await call('POST', BEKRAFTA, { body: { token, code } })).res.statusCode, 204);
  assert.equal((await call('POST', BEKRAFTA, { body: { token, code } })).res.statusCode, 410);
  assert.equal((await call('POST', LOGGA_IN, { body: { email: EPOST, password: LOSENORD } })).res.statusCode, 204);
  assert.deepEqual(await statistik(), [{ item: 'konto skapat', total: 1 }]);
});

test('(LC9) ny-kod: ett nytt token och en ny kod till samma adress, som skapar kontot', async (t) => {
  const { db, call } = await riggning(t);
  const första = await begärKod(t, call);
  const andra = läsKod(await medTerminal(t, () => call('POST', NY_KOD, { body: { token: första.token } })));
  assert.deepEqual(andra.res.body, { token: andra.token });
  assert.notEqual(andra.token, första.token);
  assert.equal(andra.res.headers['Set-Cookie'], undefined);
  assert.deepEqual(await prepare(db, 'SELECT email, request_ip FROM login_codes').all(), [{ email: EPOST, request_ip: IP }, { email: EPOST, request_ip: IP }]);
  const { res } = await call('POST', BEKRAFTA, { body: { token: andra.token, code: andra.code } });
  assert.equal(res.statusCode, 204);
  const gammalt = await call('POST', NY_KOD, { body: { token: andra.token } });
  assert.equal(gammalt.res.statusCode, 410);
  assert.deepEqual(gammalt.res.body, { error: 'Koden gäller inte längre. Skapa kontot igen, eller logga in om du redan har ett.' });
});

test('(LC9) en adress med ett konto får samma svar, och länken i mejlet går till appens inloggning', async (t) => {
  const { call } = await riggning(t);
  await registrera();
  const första = await medTerminal(t, () => call('POST', REGISTRERA, { body: { email: EPOST, password: LOSENORD }, host: '127.0.0.1:3000' }));
  const andra = await medTerminal(t, () => call('POST', NY_KOD, { body: { token: första.res.body.token }, host: '127.0.0.1:3000' }));
  for (const { res, rader } of [första, andra]) {
    assert.equal(res.statusCode, 202, res.text);
    assert.deepEqual(Object.keys(res.body), ['token']);
    assert.deepEqual(rader, [`Adressen ${EPOST} har redan ett konto. Logga in: http://127.0.0.1:3000/app`]);
  }
});

test('(LC9) registrera och ny-kod ger 500 när servern saknar sin adress, för varje adress', async (t) => {
  const { db, call } = await riggning(t);
  await registrera();
  process.env.NODE_ENV = 'production';
  for (const [väg, body] of [
    [REGISTRERA, { email: EPOST, password: LOSENORD }],
    [REGISTRERA, { email: 'ingen@example.se', password: LOSENORD }],
    [NY_KOD, { token: 'okänt' }]
  ]) {
    const { res } = await call('POST', väg, { body, host: 'ond.example' });
    assert.equal(res.statusCode, 500, väg);
    assert.deepEqual(res.body, { error: 'Servern saknar sin adress (APP_URL). Kontakta den som driftar appen.' }, väg);
  }
  // Bara raden från registreringen ovan.
  assert.equal((await prepare(db, 'SELECT id FROM login_codes').all()).length, 1);
});

test('(LC9) begäran sparas med anropets IP-adress', async (t) => {
  const { db, call } = await riggning(t);
  await begärKod(t, call);
  assert.deepEqual(await prepare(db, 'SELECT email, request_ip FROM login_codes').all(), [{ email: EPOST, request_ip: IP }]);
});

test('(LC9) startmånaden kommer ur todayIso() och inte ur anropets tidpunkt', async (t) => {
  const { db, call } = await riggning(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2031-05-15T12:00:00.000Z') });
  const { token, code } = await begärKod(t, call);
  assert.equal((await call('POST', BEKRAFTA, { body: { token, code } })).res.statusCode, 204);
  t.mock.timers.reset();
  assert.deepEqual(await prepare(db, 'SELECT from_month, created_at FROM goal_counting_start').all(), [{ from_month: '2031-05', created_at: NU }]);
});

test('(LC9) registrera och ny-kod: 400 med sitt fält, 429 och 502', async (t) => {
  const { call } = await riggning(t);
  const fel = await call('POST', REGISTRERA, { body: { email: 'x', password: LOSENORD } });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(fel.res.body, fältfel('email', 'Ange en giltig e-postadress.'));

  const kort = await call('POST', REGISTRERA, { body: { email: EPOST, password: 'kort' } });
  assert.equal(kort.res.statusCode, 400);
  assert.deepEqual(kort.res.body, fältfel('password', 'Lösenordet måste vara minst 10 tecken.'));

  const { token } = await begärKod(t, call);

  // I drift utan nyckel går inget mejl iväg.
  process.env.NODE_ENV = 'production';
  process.env.APP_URL = 'https://exempel.test';
  const logg = [];
  const error = t.mock.method(console, 'error', (...delar) => logg.push(delar.join(' ')));
  const utan = [
    await call('POST', REGISTRERA, { body: { email: EPOST, password: LOSENORD } }),
    await call('POST', NY_KOD, { body: { token } })
  ];
  error.mock.restore();
  delete process.env.NODE_ENV;
  for (const { res } of utan) {
    assert.equal(res.statusCode, 502);
    assert.deepEqual(res.body, { error: 'Det gick inte att skicka mejlet. Försök igen om en stund.' });
  }
  assert.deepEqual(logg, Array(2).fill('Mejlet skickades inte: RESEND_API_KEY saknas.'));

  for (let i = 0; i < 4; i += 1) {
    await begärKod(t, call);
  }
  for (const [väg, body] of [[REGISTRERA, { email: EPOST, password: LOSENORD }], [NY_KOD, { token }]]) {
    const { res } = await call('POST', väg, { body });
    assert.equal(res.statusCode, 429, väg);
    assert.deepEqual(res.body, { error: 'För många koder har skickats. Vänta en stund och försök igen.' }, väg);
  }
});

test('(LC9) registrera och ny-kod: 202 med uncertain när Resend inte svarar', async (t) => {
  const { call } = await riggning(t);
  process.env.RESEND_API_KEY = 're_prov';
  process.env.RESEND_FROM = 'noreply@exempel.test';
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });
  const logg = [];
  t.mock.method(console, 'error', (...delar) => logg.push(delar.join(' ')));
  const första = await call('POST', REGISTRERA, { body: { email: EPOST, password: LOSENORD } });
  const andra = await call('POST', NY_KOD, { body: { token: första.res.body.token } });
  for (const { res } of [första, andra]) {
    assert.equal(res.statusCode, 202);
    assert.deepEqual(Object.keys(res.body), ['token', 'uncertain']);
    assert.match(res.body.token, TOKEN_FORM);
    assert.equal(res.body.uncertain, true);
    assert.equal(res.headers['Set-Cookie'], undefined);
  }
  assert.deepEqual(logg, Array(2).fill('Oklart om mejlet skickades: inget svar från Resend (TypeError).'));
});

test('(LC9) bekrafta: 400 med fältet code, och 410 utan fält och utan cookie', async (t) => {
  const { call } = await riggning(t);
  const { token, code } = await begärKod(t, call);
  const annan = code === '000000' ? '000001' : '000000';
  for (const [prövad, text] of [['12', 'Koden består av sex siffror.'], [annan, 'Fel kod. Kontrollera koden i mejlet och försök igen.']]) {
    const { res } = await call('POST', BEKRAFTA, { body: { token, code: prövad } });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, fältfel('code', text));
    assert.equal(res.headers['Set-Cookie'], undefined);
  }
  assert.equal((await call('POST', BEKRAFTA, { body: { token, code } })).res.statusCode, 204);
  const { res } = await call('POST', BEKRAFTA, { body: { token, code } });
  assert.equal(res.statusCode, 410);
  assert.deepEqual(res.body, { error: 'Koden gäller inte längre. Skapa kontot igen, eller logga in om du redan har ett.' });
  assert.equal(res.headers['Set-Cookie'], undefined);
});

test('(LC9) de tre vägarna ger 500 när login_codes är borta', async (t) => {
  const { db, call } = await riggning(t);
  await exec(db, 'DROP TABLE login_codes');
  for (const [väg, body, text] of [
    [REGISTRERA, { email: EPOST, password: LOSENORD }, DATABASE_MESSAGES.writeFailed],
    [NY_KOD, { token: 'x' }, DATABASE_MESSAGES.readFailed],
    [BEKRAFTA, { token: 'x', code: '123456' }, DATABASE_MESSAGES.readFailed]
  ]) {
    const { res } = await call('POST', väg, { body });
    assert.equal(res.statusCode, 500, väg);
    assert.deepEqual(res.body, { error: text }, väg);
  }
});

test('kontots vägar ger 400 för en kropp som inte är JSON eller inte är ett objekt', async (t) => {
  const { call } = await riggning(t);
  const cookie = await registrera();
  const account = await idFör();
  for (const [method, väg] of [
    ['POST', REGISTRERA], ['POST', NY_KOD], ['POST', BEKRAFTA], ['POST', LOGGA_IN],
    ['POST', '/api/auth/glomt-losenord'], ['POST', '/api/auth/nytt-losenord'], ['DELETE', '/api/mig'],
    ['POST', '/api/mig/radera-kod'], ['POST', '/api/mig/epost-kod'], ['PUT', '/api/mig/epost']
  ]) {
    for (const body of ['{trasig', 'null', '"text"', '42', '[]']) {
      const { res } = await call(method, väg, { body, cookie, account });
      assert.equal(res.statusCode, 400, `${väg} ${body}`);
      assert.deepEqual(res.body, { error: OTOLKBART }, `${väg} ${body}`);
    }
  }
});

test('POST /api/auth/logga-in: 204 med cookie, 401 vid fel lösenord', async (t) => {
  const { call } = await riggning(t);
  await registrera();
  let { res } = await call('POST', '/api/auth/logga-in', { body: { email: EPOST, password: 'fel lösenord här' } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: AUTH_MESSAGES.wrongCredentials });
  ({ res } = await call('POST', '/api/auth/logga-in', { body: { email: EPOST, password: LOSENORD } }));
  assert.equal(res.statusCode, 204);
  assert.equal(res.text, '');
  assert.notEqual(res.cookie, null);
  assert.equal((await call('GET', '/api/mig', { cookie: res.cookie })).res.statusCode, 200);
});

test('POST /api/auth/logga-ut återkallar sessionen och tömmer cookien', async (t) => {
  const { call } = await riggning(t);
  const cookie = await registrera();
  const { res } = await call('POST', '/api/auth/logga-ut', { cookie });
  assert.equal(res.statusCode, 204);
  assert.match(res.headers['Set-Cookie'], /Max-Age=0/);
  const mig = await call('GET', '/api/mig', { cookie });
  assert.equal(mig.res.statusCode, 401);
  assert.deepEqual(mig.res.body, { error: NOT_LOGGED_IN_MESSAGE });
});

async function medLoggad(fn) {
  const rader = [];
  const original = console.log;
  console.log = (...args) => rader.push(args.join(' '));
  try {
    await fn();
  } finally {
    console.log = original;
  }
  return rader;
}

test('glömt lösenord och nytt lösenord hela vägen, med länken till appens adress', async (t) => {
  const { call } = await riggning(t);
  const gammal = await registrera();
  let svar;
  const rader = await medLoggad(async () => {
    svar = await call('POST', '/api/auth/glomt-losenord', { body: { email: EPOST }, host: '127.0.0.1:3000' });
    await backgroundIdle();
  });
  assert.equal(svar.res.statusCode, 202);
  const rad = rader.find((r) => r.startsWith(`Länk för nytt lösenord till ${EPOST}: `));
  assert.ok(rad, rader.join('\n'));
  const länk = new URL(rad.split(': ')[1]);
  assert.equal(länk.origin, 'http://127.0.0.1:3000');
  assert.equal(länk.pathname, '/app');
  const token = länk.searchParams.get('aterstall');

  const nytt = 'ett nytt långt lösenord';
  const { res } = await call('POST', '/api/auth/nytt-losenord', { body: { token, password: nytt } });
  assert.equal(res.statusCode, 204);
  assert.equal((await call('GET', '/api/mig', { cookie: res.cookie })).res.statusCode, 200);
  assert.equal((await call('GET', '/api/mig', { cookie: gammal })).res.statusCode, 401);

  const igen = await call('POST', '/api/auth/nytt-losenord', { body: { token, password: nytt } });
  assert.equal(igen.res.statusCode, 400);
  assert.deepEqual(igen.res.body, { error: AUTH_MESSAGES.invalidResetLink, fieldErrors: [{ field: 'token', message: AUTH_MESSAGES.invalidResetLink }] });
});

test('glömt lösenord svarar 202 för en adress utan konto och skriver ingen länk', async (t) => {
  const { call } = await riggning(t);
  let svar;
  const rader = await medLoggad(async () => {
    svar = await call('POST', '/api/auth/glomt-losenord', { body: { email: 'ingen@example.se' } });
    await backgroundIdle();
  });
  assert.equal(svar.res.statusCode, 202);
  assert.equal(rader.some((r) => r.includes('Länk för nytt lösenord')), false);
});

test('i drift används APP_URL och aldrig anropets Host, och utan APP_URL blir det 500', async (t) => {
  const { db, call } = await riggning(t);
  await registrera();
  const tidigare = process.env.NODE_ENV;
  t.after(() => {
    if (tidigare === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = tidigare;
    }
  });
  process.env.NODE_ENV = 'production';
  const utan = await call('POST', '/api/auth/glomt-losenord', { body: { email: EPOST }, host: 'ond.example' });
  assert.equal(utan.res.statusCode, 500);
  assert.equal(utan.res.body.error.includes('APP_URL'), true);

  process.env.APP_URL = 'https://exempel.test/';
  const tidigareNyckel = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  t.after(() => {
    if (tidigareNyckel !== undefined) {
      process.env.RESEND_API_KEY = tidigareNyckel;
    }
  });
  // Utan nyckel misslyckas mejlet. Det syns i loggen och inte i svaret.
  const loggade = [];
  t.mock.method(console, 'error', (rad) => loggade.push(rad));
  const med = await call('POST', '/api/auth/glomt-losenord', { body: { email: EPOST }, host: 'ond.example' });
  assert.equal(med.res.statusCode, 202);
  assert.equal(med.res.text, '');
  await backgroundIdle();
  assert.deepEqual(loggade, ['Mejlet skickades inte: RESEND_API_KEY saknas.']);
  assert.deepEqual(await readRows(db, 'SELECT * FROM password_resets'), []);

  Object.assign(process.env, { RESEND_API_KEY: 're_prov', RESEND_FROM: 'prov@example.se' });
  const mejl = hållMejlen(t);
  // (GL3) Svaret kommer medan mejlet hålls.
  const svar = await inomTidsgränsen(call('POST', '/api/auth/glomt-losenord', { body: { email: EPOST }, host: 'ond.example' }));
  await Promise.race([mejl.första, backgroundIdle()]);
  mejl.släpp();
  assert.equal(svar?.res.statusCode, 202, 'svaret väntade på mejlet');
  assert.equal(mejl.skickade.length, 1);
  assert.match(mejl.skickade[0].text, /\nhttps:\/\/exempel\.test\/app\?aterstall=/);
});

test('GET /api/mig/export ger alla användarens uppgifter som en fil, utan lösenord eller token', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const annans = await registrera('berit@example.se');
  const anna = (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(EPOST)).id;
  const berit = (await prepare(db, 'SELECT id FROM users WHERE email = ?').get('berit@example.se')).id;
  await addMonthItem(anna, '2026-10', { kind: 'expense', name: 'Mat', amountOre: 320000, category: 'food' }, { db, now: NU });
  await addMonthItem(berit, '2026-10', { kind: 'expense', name: 'Hemligt', amountOre: 1, category: 'other' }, { db, now: NU });

  const { res } = await call('GET', '/api/mig/export', { cookie });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Content-Disposition'], 'attachment; filename="hem-och-ekonomi.json"');
  const data = res.body;
  assert.equal(data.email, EPOST);
  assert.deepEqual(data.account, { created_at: NU });
  assert.deepEqual(data.month_items.map((r) => [r.name, r.amount_ore]), [['Mat', 320000]]);
  for (const nyckel of ['templates', 'overrides', 'budgets', 'bills', 'goals', 'goal_deposits']) {
    assert.deepEqual(data[nyckel], [], nyckel);
  }
  assert.equal(/password|token|salt|hash/i.test(res.text), false, res.text);
  assert.equal(res.text.includes('Hemligt'), false);
  assert.equal((await call('GET', '/api/mig/export')).res.statusCode, 401);
  void annans;
});

test('(UT11) valen av mejl: av från början, sparas exakt, och bara två booleska fält godtas', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const annans = await registrera('berit@example.se');
  const läs = async (kaka) => (await call('GET', '/api/mig/utskick', { cookie: kaka })).res.body;
  const AV = { reminders: false, monthlyReport: false, delayed: false };
  assert.deepEqual(await läs(cookie), AV);
  for (const val of [[true, false], [false, true], [true, true]]) {
    const body = { reminders: val[0], monthlyReport: val[1] };
    const { res } = await call('PUT', '/api/mig/utskick', { cookie, body });
    assert.deepEqual([res.statusCode, res.body], [200, { ...body, delayed: false }]);
    assert.deepEqual(await läs(cookie), { ...body, delayed: false });
  }
  const före = await readRows(db, 'SELECT * FROM mail_settings');
  for (const body of [undefined, '{trasig', 'null', '[]', {}, { reminders: true }, { monthlyReport: true }, { reminders: 1, monthlyReport: true },
    { reminders: true, monthlyReport: 'true' }, { reminders: true, monthlyReport: null }, { reminders: true, monthlyReport: true, extra: true }]) {
    const { res } = await call('PUT', '/api/mig/utskick', { cookie, body });
    assert.deepEqual([res.statusCode, res.body], [400, { error: OTOLKBART }], JSON.stringify(body));
  }
  assert.deepEqual(await readRows(db, 'SELECT * FROM mail_settings'), före);
  assert.match(före[0].unsubscribe_key, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(await läs(annans), AV);
  for (const [method, väg] of [['POST', '/api/mig/utskick'], ['DELETE', '/api/mig/utskick'], ['GET', '/api/avregistrera/x'], ['HEAD', '/api/avregistrera/x'], ['PUT', '/api/avregistrera/x']]) {
    const { res } = await call(method, väg, { cookie });
    assert.deepEqual([res.statusCode, res.body], [405, { error: METOD }], `${method} ${väg}`);
  }
  assert.equal((await call('POST', '/api/avregistrera/')).res.statusCode, 404);
});

test('(UT11) stopplänken stänger av båda för sitt konto utan inloggning, och varje okänd nyckel ger samma 404', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const annans = await registrera('berit@example.se');
  const båda = { reminders: true, monthlyReport: true };
  for (const kaka of [cookie, annans]) {
    await call('PUT', '/api/mig/utskick', { cookie: kaka, body: båda });
  }
  const anna = await idFör();
  const [{ unsubscribe_key: nyckel }] = await readRows(db, 'SELECT unsubscribe_key FROM mail_settings WHERE user_id = ?', [anna]);
  const läs = async (kaka) => (await call('GET', '/api/mig/utskick', { cookie: kaka })).res.body;
  // Mejlprogram öppnar länkar i förväg.
  await call('GET', `/api/avregistrera/${nyckel}`, { cookie: annans });
  const på = { ...båda, delayed: false };
  assert.deepEqual([await läs(cookie), await läs(annans)], [på, på]);

  const svar = [];
  // Berits kaka spelar ingen roll, och kroppen läses inte.
  for (const [väg, val] of [
    ['/api/avregistrera/okand', {}],
    [`/api/avregistrera/${nyckel.slice(0, -1)}`, {}],
    ['/api/avregistrera/..%2Fmig', { cookie }],
    [`/api/avregistrera/${nyckel}`, { cookie: annans, account: 'fel konto', body: 'List-Unsubscribe=One-Click', length: 1e9 }],
    [`/api/avregistrera/${nyckel}`, {}]
  ]) {
    const { res } = await call('POST', väg, val);
    svar.push([res.statusCode, res.headers, res.text]);
    assert.deepEqual(await läs(annans), på, väg);
    assert.deepEqual(await läs(cookie), svar.length <= 3 ? på : { reminders: false, monthlyReport: false, delayed: false }, väg);
  }
  assert.deepEqual(svar.slice(1, 3), [svar[0], svar[0]]);
  assert.deepEqual([svar[0][0], JSON.parse(svar[0][2])], [404, { error: 'Länken är inte hel. Öppna den från mejlet igen, eller stäng av mejlen under Mitt konto.' }]);
  assert.deepEqual(svar.slice(3), Array(2).fill([204, null, '']));
  assert.deepEqual(await läs(cookie), { reminders: false, monthlyReport: false, delayed: false });

  // Nyckeln är densamma när mejlen slås på igen, så länken i ett gammalt mejl gäller fortfarande.
  await call('PUT', '/api/mig/utskick', { cookie, body: båda });
  assert.deepEqual(await readRows(db, 'SELECT unsubscribe_key FROM mail_settings WHERE user_id = ?', [anna]), [{ unsubscribe_key: nyckel }]);
});

test('(UT11) exporten har valen av mejl och vad som har mejlats, utan nyckeln', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const annans = await registrera('berit@example.se');
  await call('PUT', '/api/mig/utskick', { cookie, body: { reminders: true, monthlyReport: false } });
  await call('PUT', '/api/mig/utskick', { cookie: annans, body: { reminders: false, monthlyReport: true } });
  for (const [epost, nyckel] of [[EPOST, 'report:2026-09'], ['berit@example.se', 'report:2026-08']]) {
    await prepare(db, 'INSERT INTO mailings (user_id, item_key, created_at) SELECT id, ?, ? FROM users WHERE email = ?').run(nyckel, NU, epost);
  }
  const { res } = await call('GET', '/api/mig/export', { cookie });
  assert.deepEqual(res.body.mail_settings, [{ reminders: 1, monthly_report: 0 }]);
  assert.deepEqual(res.body.mailings, [{ item_key: 'report:2026-09', created_at: NU }]);
});

test('(GU13) exporten har kontots egna gemensamma utgifter av båda slagen, också avslutade, och inget om partnern', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  await registrera('berit@example.se');
  const id = Object.fromEntries((await readRows(db, 'SELECT id, email FROM users')).map((rad) => [rad.email, rad.id]));
  const [anna, berit] = [id[EPOST], id['berit@example.se']];
  await prepare(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, created_at) VALUES (?, ?, ?, ?)').run(anna, berit, 'lista-2', NU);
  const rad = (konto, partner, entryId, linkId, mine, namn, skapad) => prepare(db, `
    INSERT INTO shared_entries (user_id, partner_id, entry_id, link_id, mine, kind, name, amount_ore, partner_share_ore, spent_on, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1000, 1000, '2026-10-02', ?)`).run(konto, partner, entryId, linkId, mine, namn === null ? 'payment' : 'expense', namn, skapad);
  await rad(anna, berit, 'e-1', 'lista-1', 1, 'Gammal hyra', '2026-10-01T10:00:00.000Z');
  await rad(anna, berit, 'e-2', 'lista-2', 0, null, NU);
  await rad(berit, anna, 'e-2', 'lista-2', 1, null, NU);
  await rad(berit, null, 'e-9', 'lista-9', 1, 'Berits andra lista', NU);
  const { res } = await call('GET', '/api/mig/export', { cookie });
  const gemensamt = { amount_ore: 1000, partner_share_ore: 1000, spent_on: '2026-10-02' };
  assert.deepEqual(res.body.shared_entries, [
    { link_id: 'lista-1', mine: 1, kind: 'expense', name: 'Gammal hyra', ...gemensamt, created_at: '2026-10-01T10:00:00.000Z' },
    { link_id: 'lista-2', mine: 0, kind: 'payment', name: null, ...gemensamt, created_at: NU }
  ]);
  assert.equal(res.text.includes(berit) || res.text.toLowerCase().includes('berit'), false);
});

test('exporten har den egna recensionen, utan id och utan andras', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  await registrera('berit@example.se');
  assert.deepEqual((await call('GET', '/api/mig/export', { cookie })).res.body.reviews, []);
  for (const [epost, namn, stjärnor] of [[EPOST, 'Anna', 2], ['berit@example.se', 'Berit', 5]]) {
    await prepare(db, `INSERT INTO reviews (user_id, id, stars, name, body, status, created_at, updated_at, decided_at)
      SELECT id, ?, ?, ?, ?, 'approved', ?, ?, ? FROM users WHERE email = ?`).run(`hemligt-${namn}`, stjärnor, namn, `${namn}s recension`, NU, '2026-10-18T10:00:00.000Z', '2026-10-19T10:00:00.000Z', epost);
  }
  const { res } = await call('GET', '/api/mig/export', { cookie });
  assert.deepEqual(res.body.reviews, [{
    stars: 2, name: 'Anna', body: 'Annas recension', status: 'approved', created_at: NU, updated_at: '2026-10-18T10:00:00.000Z', decided_at: '2026-10-19T10:00:00.000Z'
  }]);
  assert.equal(/hemligt|Berit/.test(res.text), false);
});

test('(PA19) exporten har den egna kopplingen och den egna inbjudan, och inget av partnerns', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  await registrera('berit@example.se');
  await registrera('cecilia@example.se');
  const id = Object.fromEntries((await readRows(db, 'SELECT id, email FROM users')).map((rad) => [rad.email, rad.id]));
  const [anna, berit, cecilia] = [EPOST, 'berit@example.se', 'cecilia@example.se'].map((epost) => id[epost]);
  for (const [konto, partner, svar, tid] of [[anna, berit, 1, NU], [berit, anna, 0, '2026-10-16T09:00:00.000Z']]) {
    await prepare(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, ?, ?)').run(konto, partner, 'kopplingens-id', svar, tid);
  }
  for (const [konto, epost] of [[anna, 'inbjuden@example.se'], [berit, 'annan@example.se'], [cecilia, 'tredje@example.se']]) {
    await prepare(db, 'INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(konto, epost, `hemlig-${epost}`, NU, '2026-10-24T10:00:00.000Z');
  }
  await addMonthItem(berit, '2026-10', { kind: 'expense', name: 'Berits hemliga', amountOre: 1, category: 'other' }, { db, now: NU });
  const { res } = await call('GET', '/api/mig/export', { cookie });
  assert.deepEqual(res.body.partner_links, [{ shares: 1, created_at: NU }]);
  assert.deepEqual(res.body.partner_invites, [{ email: 'inbjuden@example.se', created_at: NU, expires_at: '2026-10-24T10:00:00.000Z' }]);
  for (const hemligt of [berit, 'berit', 'Berit', 'kopplingens-id', 'hemlig-', 'annan@', 'tredje@']) {
    assert.equal(res.text.includes(hemligt), false, hemligt);
  }
});

test('(RS16) exporten har räkningskolumnerna i templates och month_items och tabellen bill_payments', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const anna = (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(EPOST)).id;
  await prepare(db, `INSERT INTO templates
      (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, created_at,
       is_bill, remind_days, bill_reference, binding_until)
      VALUES ('t-el', ?, 's-el', 'expense', 'El', 85000, 'electricity', 'monthly', '2026-10-15', '2026-10', ?, 1, 5, 'OCR 1', '2027-10-31')`).run(anna, NU);
  await prepare(db, `INSERT INTO month_items
      (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, is_bill, remind_days,
       bill_reference, original_due_on)
      VALUES ('m-tand', ?, '2026-10', 'expense', 'Tand', 95000, 'other_variable', ?, '2026-10-01', 1, 4, 'OCR 2', '2026-09-20')`).run(anna, NU);
  await prepare(db, `INSERT INTO bill_payments (id, user_id, series_id, month_item_id, month, paid_at, created_at)
      VALUES ('p-1', ?, 's-el', NULL, '2026-10', '2026-10-16T08:00:00.000Z', ?)`).run(anna, NU);

  const data = (await call('GET', '/api/mig/export', { cookie })).res.body;
  assert.deepEqual(data.templates, [{
    id: 't-el', series_id: 's-el', kind: 'expense', name: 'El', amount_ore: 85000, category: 'electricity',
    interval: 'monthly', start_date: '2026-10-15', from_month: '2026-10', to_month: null, created_at: NU,
    is_bill: 1, remind_days: 5, bill_reference: 'OCR 1', binding_until: '2027-10-31'
  }]);
  assert.deepEqual(data.month_items, [{
    id: 'm-tand', month: '2026-10', kind: 'expense', name: 'Tand', amount_ore: 95000, category: 'other_variable',
    occurred_on: '2026-10-01', note: null, created_at: NU, source: 'manual',
    is_bill: 1, remind_days: 4, bill_reference: 'OCR 2', original_due_on: '2026-09-20'
  }]);
  assert.deepEqual(data.bill_payments, [{
    id: 'p-1', series_id: 's-el', month_item_id: null, month: '2026-10', paid_at: '2026-10-16T08:00:00.000Z', created_at: NU
  }]);
  assert.deepEqual(data.bills, []);
});

// (MT4) ARKITEKTUR.md, "Mejltaken tillsammans", "Export och borttagning av konto".
test('(MT4) exporten har utskicken, partnern och nyhetsbrevet, borttagningen de två första, och bara kontots egna', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  await registrera('berit@example.se');
  const [anna, berit] = await Promise.all([EPOST, 'berit@example.se'].map(async (epost) => (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(epost)).id));
  const vem = [[anna, EPOST, berit], [berit, 'berit@example.se', anna]];
  for (const [id, epost, partner] of vem) {
    await prepare(db, 'INSERT INTO mail_settings (user_id, reminders, monthly_report, unsubscribe_key) VALUES (?, 1, 0, ?)').run(id, `nyckel-${id}`);
    await prepare(db, 'INSERT INTO mailings (user_id, item_key, created_at) VALUES (?, ?, ?)').run(id, `report:${epost}`, NU);
    await prepare(db, 'INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(id, `bjuden-av-${epost}`, `hemlig-${id}`, NU, NU);
    await prepare(db, 'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, 1, ?)').run(id, partner, 'hemlig-koppling', NU);
    await prepare(db, `INSERT INTO newsletter_subscribers (id, email, confirm_token_hash, confirm_expires_at, unsubscribe_token, created_at, confirmed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(`n-${id}`, epost, `hemlig-b-${id}`, NU, `hemlig-a-${id}`, NU, id === anna ? NU : null);
  }
  const { res } = await call('GET', '/api/mig/export', { cookie });
  const { mail_settings: val, mailings, partner_links: koppling, partner_invites: inbjudan, newsletter_subscribers: nyhetsbrev } = res.body;
  assert.deepEqual({ val, mailings, koppling, inbjudan, nyhetsbrev }, {
    val: [{ reminders: 1, monthly_report: 0 }],
    mailings: [{ item_key: `report:${EPOST}`, created_at: NU }],
    koppling: [{ shares: 1, created_at: NU }],
    inbjudan: [{ email: `bjuden-av-${EPOST}`, created_at: NU, expires_at: NU }],
    nyhetsbrev: [{ created_at: NU, confirmed_at: NU }]
  });
  assert.equal(/hemlig|nyckel-|berit/.test(res.text), false, res.text);

  const koder = [];
  const sessionToken = await sessionFor(db, anna, NU);
  const { token } = await requestDeleteCode(db, { userId: anna, sessionToken, password: LOSENORD, ip: 'x', now: NU, send: async (epost, kod) => { koder.push(kod); return 'sent'; } });
  assert.equal((await deleteAccount(db, { userId: anna, sessionToken, token, code: koder[0], now: NU })).status, 204);
  for (const [tabell, kolumn, kvar] of [
    ['mail_settings', 'user_id', [berit]], ['mailings', 'user_id', [berit]], ['partner_links', 'user_id', []], ['partner_invites', 'user_id', [berit]],
    ['newsletter_subscribers', 'email', [EPOST, 'berit@example.se']]
  ]) {
    assert.deepEqual((await prepare(db, `SELECT ${kolumn} AS v FROM ${tabell}`).all()).map(({ v }) => v), kvar, tabell);
  }
});

// (KO6) och (KO7) ARKITEKTUR.md, "Etapp 1", "Kontots koder".
const RADERA_KOD = '/api/mig/radera-kod';
const EPOST_KOD = '/api/mig/epost-kod';
const EPOST_VAG = '/api/mig/epost';
const NY_EPOST = 'ny@example.se';

function kodUr(rader, början) {
  const rad = rader.find((r) => r.startsWith(början));
  assert.ok(rad, rader.join('\n'));
  return rad.slice(början.length);
}

test('(KO6) radera kontot hela vägen: lösenord, kod ur mejlet och tömd kaka', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const account = await idFör();
  const fel = await call('POST', RADERA_KOD, { cookie, account, body: { password: 'fel lösenord här' } });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(fel.res.body, fältfel('password', AUTH_MESSAGES.wrongPassword));
  assert.deepEqual(await readRows(db, 'SELECT request_ip FROM login_attempts'), [{ request_ip: IP }]);

  const { res, rader } = await medTerminal(t, () => call('POST', RADERA_KOD, { cookie, account, body: { password: LOSENORD } }));
  assert.equal(res.statusCode, 202);
  assert.deepEqual(Object.keys(res.body), ['token']);
  assert.match(res.body.token, TOKEN_FORM);
  assert.equal(res.headers['Set-Cookie'], undefined);
  assert.deepEqual(await readRows(db, 'SELECT request_ip FROM mail_requests'), [{ request_ip: IP }]);
  const { token } = res.body;
  const code = kodUr(rader, `Kod för att ta bort kontot ${EPOST}: `);

  const form = await call('DELETE', '/api/mig', { cookie, account, body: { token, code: '12' } });
  assert.equal(form.res.statusCode, 400);
  assert.deepEqual(form.res.body, fältfel('code', AUTH_MESSAGES.codeFormat));
  const klar = await call('DELETE', '/api/mig', { cookie, account, body: { token, code } });
  assert.equal(klar.res.statusCode, 204);
  assert.match(klar.res.headers['Set-Cookie'], /^hemochekonomi_session=;.*Max-Age=0/);
  assert.equal((await prepare(db, 'SELECT COUNT(*) AS antal FROM users').get()).antal, 0);
  assert.equal((await call('GET', '/api/mig', { cookie })).res.statusCode, 401);
});

test('(KO6) det gamla formuläret, som bara skickar lösenordet, får 410 med en text och raderar inget', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const account = await idFör();
  const { res } = await call('DELETE', '/api/mig', { cookie, account, body: { password: LOSENORD } });
  assert.equal(res.statusCode, 410);
  assert.deepEqual(res.body, { error: AUTH_MESSAGES.accountCodeGone });
  assert.equal((await readRows(db, 'SELECT * FROM users')).length, 1);
});

test('(KO6) byta adress hela vägen, och beskedet till den gamla adressen kommer efter svaret', async (t) => {
  const { call } = await riggning(t);
  const cookie = await registrera();
  const account = await idFör();
  const annan = await registrera();
  const fel = await call('POST', EPOST_KOD, { cookie, account, body: { email: EPOST } });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(fel.res.body, fältfel('email', AUTH_MESSAGES.sameEmail));

  const { res, rader } = await medTerminal(t, () => call('POST', EPOST_KOD, { cookie, account, body: { email: NY_EPOST } }));
  assert.equal(res.statusCode, 202);
  const { token } = res.body;
  const oldCode = kodUr(rader, `Kod till den gamla adressen ${EPOST}: `);
  const newCode = kodUr(rader, `Kod till den nya adressen ${NY_EPOST}: `);

  const form = await call('PUT', EPOST_VAG, { cookie, account, body: { token, oldCode: '', newCode: 'x' } });
  assert.equal(form.res.statusCode, 400);
  assert.deepEqual(form.res.body, {
    error: AUTH_MESSAGES.codeFormat,
    fieldErrors: [{ field: 'oldCode', message: AUTH_MESSAGES.codeFormat }, { field: 'newCode', message: AUTH_MESSAGES.codeFormat }]
  });

  Object.assign(process.env, { RESEND_API_KEY: 're_prov', RESEND_FROM: 'prov@example.se' });
  const mejl = hållMejlen(t);
  const klar = await inomTidsgränsen(call('PUT', EPOST_VAG, { cookie, account, body: { token, oldCode, newCode } }));
  mejl.släpp();
  assert.equal(klar?.res.statusCode, 200, 'svaret väntade på mejlet');
  assert.deepEqual(klar.res.body, { email: NY_EPOST });
  await backgroundIdle();
  assert.deepEqual(mejl.skickade.map(({ to, subject }) => [to, subject]), [[[EPOST], 'Din e-postadress i Hem och Ekonomi har bytts']]);
  assert.equal(mejl.skickade[0].text.includes(NY_EPOST), false);

  assert.match(klar.res.headers['Set-Cookie'], /^hemochekonomi_session=[A-Za-z0-9_-]{43}; HttpOnly/);
  assert.deepEqual((await call('GET', '/api/mig', { cookie: klar.res.cookie })).res.body, { email: NY_EPOST, id: account, mailings: false });
  for (const gammal of [cookie, annan]) {
    assert.equal((await call('GET', '/api/mig', { cookie: gammal })).res.statusCode, 401);
  }
  const igen = await call('PUT', EPOST_VAG, { cookie: klar.res.cookie, account, body: { token, oldCode, newCode } });
  assert.equal(igen.res.statusCode, 410);
  assert.deepEqual(igen.res.body, { error: AUTH_MESSAGES.accountCodeGone });
});

test('(KO6) logga ut överallt återkallar varje session för kontot och tömmer kakan', async (t) => {
  const { db, call } = await riggning(t);
  const cookies = [await registrera(), await registrera()];
  const berit = await registrera('berit@example.se');
  const account = await idFör();
  // Går återkallandet inte att spara svarar servern 500, och sessionen gäller.
  t.mock.method(console, 'error', () => undefined);
  await exec(db, 'ALTER TABLE sessions ADD CONSTRAINT kvar CHECK (revoked_at IS NULL)');
  const trasig = await call('POST', '/api/mig/logga-ut-alla', { cookie: cookies[0], account });
  assert.equal(trasig.res.statusCode, 500);
  assert.deepEqual(trasig.res.body, { error: DATABASE_MESSAGES.constraintFailed });
  await exec(db, 'ALTER TABLE sessions DROP CONSTRAINT kvar');
  const { res } = await call('POST', '/api/mig/logga-ut-alla', { cookie: cookies[0], account });
  assert.equal(res.statusCode, 204);
  assert.match(res.headers['Set-Cookie'], /Max-Age=0/);
  for (const cookie of cookies) {
    assert.equal((await call('GET', '/api/mig', { cookie })).res.statusCode, 401);
  }
  assert.equal((await call('GET', '/api/mig', { cookie: berit })).res.statusCode, 200);
});

test('(KO6) utan session ger varje väg 401 innan kroppen läses', async (t) => {
  const { call } = await riggning(t);
  for (const [method, väg] of [['POST', RADERA_KOD], ['DELETE', '/api/mig'], ['POST', EPOST_KOD], ['PUT', EPOST_VAG], ['POST', '/api/mig/logga-ut-alla']]) {
    const { res } = await call(method, väg, { body: '{trasig' });
    assert.equal(res.statusCode, 401, väg);
    assert.deepEqual(res.body, { error: NOT_LOGGED_IN_MESSAGE }, väg);
  }
});

test('(KO7) exporten har kontot, sessionerna och inloggningarna, med IP-adressen bara för lyckade försök', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  await registrera('berit@example.se');
  await call('POST', LOGGA_IN, { body: { email: 'berit@example.se', password: LOSENORD } });
  await call('POST', LOGGA_IN, { body: { email: EPOST, password: 'fel lösenord här' } });
  await call('POST', LOGGA_IN, { body: { email: EPOST, password: LOSENORD }, now: '2026-10-17T10:05:00.000Z' });
  await exec(db, "UPDATE sessions SET revoked_at = '2026-10-17T10:06:00.000Z' WHERE created_at = '2026-10-17T10:05:00.000Z'");
  const { res } = await call('GET', '/api/mig/export', { cookie });
  const { account, sessions, login_attempts: försök } = res.body;
  assert.deepEqual(account, { created_at: NU });
  assert.deepEqual(sessions, [
    { created_at: NU, expires_at: '2026-11-16T10:00:00.000Z', revoked_at: null },
    { created_at: '2026-10-17T10:05:00.000Z', expires_at: '2026-11-16T10:05:00.000Z', revoked_at: '2026-10-17T10:06:00.000Z' }
  ]);
  assert.deepEqual(försök, [
    { created_at: NU, succeeded: 0, request_ip: null },
    { created_at: '2026-10-17T10:05:00.000Z', succeeded: 1, request_ip: IP }
  ]);
  assert.equal(/hash|salt|token|berit/i.test(res.text), false, res.text);
});

test('kontots vägar ger 405 för fel metod, och de borttagna vägarna finns inte', async (t) => {
  const { call } = await riggning(t);
  for (const [method, väg] of [
    ['GET', REGISTRERA], ['GET', NY_KOD], ['PUT', NY_KOD], ['GET', BEKRAFTA], ['GET', LOGGA_IN], ['GET', '/api/auth/logga-ut'],
    ['GET', '/api/auth/glomt-losenord'], ['GET', '/api/auth/nytt-losenord'],
    ['POST', '/api/mig'],
    ['PUT', '/api/mig'], ['POST', '/api/mig/export'],
    ['GET', '/api/mig/radera-kod'], ['GET', '/api/mig/epost-kod'], ['POST', '/api/mig/epost'], ['GET', '/api/mig/epost'], ['GET', '/api/mig/logga-ut-alla']
  ]) {
    const { res } = await call(method, väg);
    assert.equal(res.statusCode, 405, `${method} ${väg}`);
    assert.deepEqual(res.body, { error: METOD }, `${method} ${väg}`);
  }
  for (const väg of [
    '/api/auth/kod', '/api/plan', '/api/entries', '/api/entries/x'
  ]) {
    for (const method of ['GET', 'POST']) {
      const { res } = await call(method, väg);
      assert.equal(res.statusCode, 404, `${method} ${väg}`);
      assert.deepEqual(res.body, { error: OKAND }, `${method} ${väg}`);
    }
  }
});

// ARKITEKTUR.md, "Etapp 1", (SE1) och (FK1).
const FEL_KONTO = 'Sidan visar ett annat konto än det du är inloggad på. Inget har ändrats. Ladda om sidan.';
const UTAN_SESSION = ['handleRegister', 'handleResendCode', 'handleConfirmCode', 'handleLogin', 'handleForgotPassword', 'handleResetPassword', 'handleReadExchangeRates', 'handleLogout', 'handleUnsubscribe', 'handleSubscribe', 'handleConfirmSubscription', 'handleEndSubscription'];
const KRÄVER_KONTO = ['handleRequestDeleteCode', 'handleDeleteAccount', 'handleRequestEmailChange', 'handleChangeEmail', 'handleLogOutEverywhere',
  'handleSetSharing', 'handleRemovePartner', 'handleInvitePartner', 'handleCancelInvite', 'handleReadInvite', 'handleAnswerInvite',
  'handleCreateShared', 'handleDeleteShared', 'handleDeleteSharedList', 'handleSaveReview', 'handleRemoveReview', 'handleJudgeReview'];

function fyllVäg(mönster, delar) {
  let kvar = delar.length > 0 ? delar : [mönster.startsWith('/api/kategorier/') ? 'electricity' : '2026-11', 'groceries'];
  return mönster.replaceAll('*', () => {
    const [först, ...resten] = kvar;
    kvar = resten;
    return först;
  });
}

// Två av recensionernas vägar finns bara för ägaren, och ägaren kan inte spara en egen recension.
const BARA_ÄGAREN = ['handleReadReviewsToJudge', 'handleJudgeReview'];

function låtÄgaVägen(namn, epost) {
  if (BARA_ÄGAREN.includes(namn)) {
    process.env.REVIEW_OWNER_EMAIL = epost;
  } else {
    delete process.env.REVIEW_OWNER_EMAIL;
  }
}

const INLOGGADE = () => FELVÄGAR.filter(([namn]) => !UTAN_SESSION.includes(namn))
  .map(([namn, method, mönster, body, ...delar]) => ({ namn, method, väg: fyllVäg(mönster, delar), body }));

async function allaRader(db) {
  const tabeller = await readRows(db, 'SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename');
  const rader = {};
  for (const { tablename } of tabeller) {
    rader[tablename] = (await readRows(db, `SELECT * FROM ${tablename}`)).map((rad) => JSON.stringify(rad)).sort();
  }
  return rader;
}

test('(SE1) ett 401 rör aldrig kakan, och de tre 204 tömmer den', async (t) => {
  const { db, call } = await riggning(t);
  const återkallad = await registrera();
  await exec(db, `UPDATE sessions SET revoked_at = '${NU}'`);
  const vägar = [['GET', '/api/mig'], ['GET', '/api/kategorier'], ['POST', '/api/manad/2026-11', POST], ['PUT', EPOST_VAG, {}]];
  for (const cookie of [undefined, `${SESSION_COOKIE_NAME}=${'x'.repeat(43)}`, återkallad]) {
    for (const [method, väg, body] of vägar) {
      const { res } = await call(method, väg, { cookie, body, account: 'vem som helst' });
      assert.equal(res.statusCode, 401, väg);
      assert.deepEqual(res.body, { error: NOT_LOGGED_IN_MESSAGE }, väg);
      assert.equal('Set-Cookie' in res.headers, false, `${method} ${väg} ${cookie}`);
    }
  }
  const account = await idFör();
  // Koden begärs sist: Logga ut från alla enheter stänger en som väntar.
  const radera = async (cookie) => {
    const { res, rader } = await medTerminal(t, () => call('POST', RADERA_KOD, { cookie, account, body: { password: LOSENORD } }));
    return { token: res.body.token, code: kodUr(rader, `Kod för att ta bort kontot ${EPOST}: `) };
  };
  for (const [method, väg, kropp] of [['POST', '/api/auth/logga-ut'], ['POST', '/api/mig/logga-ut-alla'], ['DELETE', '/api/mig', radera]]) {
    const cookie = await registrera();
    const svar = await call(method, väg, { cookie, account, body: await kropp?.(cookie) });
    assert.equal(svar.res.statusCode, 204, väg);
    assert.match(svar.res.headers['Set-Cookie'], /^hemochekonomi_session=;.*Max-Age=0/, väg);
  }
});

test('(FK1) Berits kaka med Annas id ger 409 på varje inloggad väg, innan något läses, sparas eller mejlas', async (t) => {
  const { db, call } = await riggning(t);
  await registrera();
  const cookie = await registrera('berit@example.se');
  const account = await idFör();
  Object.assign(process.env, { RESEND_API_KEY: 're_prov', RESEND_FROM: 'prov@example.se' });
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 200 }));
  const före = await allaRader(db);
  assert.equal(INLOGGADE().length, FELVÄGAR.length - UTAN_SESSION.length);
  for (const { namn, method, väg, body } of INLOGGADE()) {
    låtÄgaVägen(namn, 'berit@example.se');
    for (const kropp of [body, '{trasig', [Buffer.alloc(100001, 'x')]]) {
      const { res } = await call(method, väg, { cookie, account, body: kropp });
      assert.equal(res.statusCode, 409, `${namn}: ${res.statusCode}`);
      assert.deepEqual(res.body, { error: FEL_KONTO }, namn);
      assert.equal('Set-Cookie' in res.headers, false, namn);
    }
  }
  await backgroundIdle();
  assert.deepEqual(await allaRader(db), före);
  assert.equal(fetch.mock.callCount(), 0, 'ett mejl skickades');

  const { res } = await call('POST', '/api/auth/logga-ut', { cookie, account });
  assert.equal(res.statusCode, 204);
});

test('(FK1) utan huvudet svarar bara vägarna för själva kontot och för partnern 409, och inget ändras av dem', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const före = await allaRader(db);
  const vägar = INLOGGADE();
  for (const namn of KRÄVER_KONTO) {
    const { method, väg, body } = vägar.find((rad) => rad.namn === namn);
    låtÄgaVägen(namn, EPOST);
    const { res } = await call(method, väg, { cookie, body });
    assert.equal(res.statusCode, 409, namn);
    assert.deepEqual(res.body, { error: FEL_KONTO }, namn);
  }
  assert.deepEqual(await allaRader(db), före);
  for (const { namn, method, väg, body } of vägar.filter((rad) => !KRÄVER_KONTO.includes(rad.namn))) {
    låtÄgaVägen(namn, EPOST);
    const utan = await call(method, väg, { cookie, body });
    assert.equal([200, 201, 204, 400, 404].includes(utan.res.statusCode), true, `${namn}: ${utan.res.statusCode} ${utan.res.text}`);
  }
});

test('(FK1) rätt id svarar som i dag på varje väg, också med en ny session och en ny adress', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const account = await idFör();
  await exec(db, `UPDATE users SET email = '${NY_EPOST}'`);
  assert.deepEqual((await call('GET', '/api/mig', { cookie, account })).res.body, { email: NY_EPOST, id: account, mailings: false });
  for (const { namn, method, väg, body } of INLOGGADE()) {
    // Logga ut överallt återkallar kakan, så varje väg får en egen.
    const egen = await registrera(NY_EPOST);
    låtÄgaVägen(namn, NY_EPOST);
    const { res } = await call(method, väg, { cookie: egen, account, body: namn === 'handleRequestDeleteCode' ? { password: 'fel lösenord här' } : body });
    // Ett id som inte finns betyder för ägaren att listan är gammal.
    const ärGammal = namn === 'handleJudgeReview' && res.statusCode === 409 && res.body.error !== FEL_KONTO;
    assert.equal(ärGammal || [200, 201, 202, 204, 400, 404, 410].includes(res.statusCode), true, `${namn}: ${res.statusCode} ${res.text}`);
  }
});

// ARKITEKTUR.md, "Etapp 2, paket 2.2", (E2-7).
test('(E2-7) inget svar från en inloggad väg eller valutakurserna komprimeras eller sparas', async (t) => {
  await riggning(t);
  // Servern läser den riktiga klockan, så sessionen börjar gälla nu.
  const { cookie } = await signIn(getDatabase(), { email: EPOST, now: new Date().toISOString() });
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 500 }));
  t.mock.method(console, 'error', () => {});
  const server = createServer();
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const vägar = INLOGGADE().filter(({ method }) => method === 'GET').map(({ väg }) => väg);
  assert.equal(vägar.includes('/api/mig'), true);
  process.env.REVIEW_OWNER_EMAIL = EPOST;
  for (const väg of [...vägar, '/api/valutakurser']) {
    const res = await new Promise((resolve, reject) => {
      const headers = { Cookie: cookie, 'Accept-Encoding': 'br, gzip' };
      http.get({ host: '127.0.0.1', port: server.address().port, path: väg, agent: false, headers }, (svar) => {
        svar.resume();
        svar.on('end', () => resolve(svar));
      }).on('error', reject);
    });
    assert.equal(res.statusCode, 200, väg);
    assert.deepEqual([res.headers['content-encoding'], res.headers.etag, res.headers['cache-control']], [undefined, undefined, 'no-store'], väg);
  }
});

test('(E2-7) node:zlib importeras bara i respond.js', async () => {
  const src = new URL('../src/', import.meta.url);
  const filer = (await fs.readdir(src, { recursive: true })).map((namn) => namn.replaceAll('\\', '/')).filter((namn) => namn.endsWith('.js'));
  const träffar = [];
  for (const namn of filer) {
    if (/['"](node:)?zlib['"]/.test(await fs.readFile(new URL(namn, src), 'utf8'))) {
      träffar.push(namn);
    }
  }
  assert.deepEqual(träffar, ['server/respond.js']);
});

// ARKITEKTUR.md, "Etapp 6.3", (CP3).
test('(CP3) årets poster som CSV: undantag, hoppade månader och insättningar som i appen, januari till december', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  await exec(db, "UPDATE goal_counting_start SET from_month = '2026-01'");
  const ok = async (method, väg, body) => {
    const { res } = await call(method, väg, { cookie, body });
    assert.equal([200, 201, 204].includes(res.statusCode), true, `${väg}: ${res.text}`);
    return res.text === '' ? null : res.body;
  };
  for (const [månad, name] of [['2025-12', 'Före'], ['2026-01', 'Januari'], ['2026-12', 'December'], ['2027-01', 'Efter']]) {
    await ok('POST', `/api/manad/${månad}`, { kind: 'expense', name, amountSek: 10, category: 'groceries', occurredOn: `${månad}-09` });
  }
  const { template } = await ok('POST', '/api/mallar/2026-10', { kind: 'expense', name: '=Hyra', amountSek: 5000, category: 'housing', interval: 'monthly', toMonth: '2026-12' });
  await ok('PUT', `/api/poster/${template.id}/manad/2026-11`, { amountSek: 4000.5 });
  await ok('PUT', `/api/poster/${template.id}/manad/2026-12`, { skipped: true });
  const { goal } = await ok('POST', '/api/sparmal', { name: 'Resa', targetSek: 1000, targetDate: null });
  await ok('POST', `/api/sparmal/${goal.id}/insattning`, { amountSek: 250, madeOn: '2026-11-05' });

  const hämta = async (år) => (await call('GET', `/api/mig/poster/${år}/csv`, { cookie })).res;
  const res = await hämta('2026');
  assert.equal(res.statusCode, 200);
  assert.deepEqual([res.headers['Content-Type'], res.headers['Content-Disposition']], ['text/csv; charset=utf-8', 'attachment; filename="hemochekonomi-poster-2026.csv"']);
  const RUBRIK = '\ufeffMånad;Datum;Slag;Kategori;Namn;Belopp;Återkommande;Räkning;Betald;Kommentar';
  assert.deepEqual(res.text.split('\r\n'), [
    RUBRIK,
    '2026-01;2026-01-09;Utgift;Mat & dagligvaror;Januari;10,00;Nej;Nej;;',
    "2026-10;;Utgift;Boende;'=Hyra;5000,00;Ja;Nej;;",
    "2026-11;;Utgift;Boende;'=Hyra;4000,50;Ja;Nej;;",
    '2026-11;2026-11-05;Sparande;Sparmål;Resa;250,00;Nej;Nej;;',
    '2026-12;2026-12-09;Utgift;Mat & dagligvaror;December;10,00;Nej;Nej;;',
    ''
  ]);
  for (const år of ['2000', '2024', '2100']) {
    assert.equal((await hämta(år)).text, `${RUBRIK}\r\n`, år);
  }
  for (const väg of ['1999/csv', '2101/csv', '26/csv', '2026a/csv', '02026/csv', '2026', '2026/', '2026/json', '2026/csv/', '/csv']) {
    const svar = (await call('GET', `/api/mig/poster/${väg}`, { cookie })).res;
    assert.deepEqual([svar.statusCode, svar.body], [404, { error: OKAND }], väg);
  }
  assert.equal((await call('POST', '/api/mig/poster/2026/csv', { cookie, body: {} })).res.statusCode, 405);
  assert.equal((await call('GET', '/api/mig/poster/2026/csv')).res.statusCode, 401);
});

test('en sökväg utanför /api hanteras inte', async (t) => {
  const { call } = await riggning(t);
  assert.equal((await call('GET', '/app')).handled, false);
  assert.equal((await call('GET', '/apix')).handled, false);
});

// ARKITEKTUR.md, "Etapp 1", (KS1), (LO4) och (NU1).
const FOR_STORT = 'Anropet är för stort.';
const ALLMANT = 'Ett oväntat fel inträffade. Försök igen.';
const MAX_BYTE = 100000;

// En giltig JSON-kropp på exakt size byte, utfylld med ett tecken på width byte.
function kropp(size, char = 'x', width = 1) {
  const tom = Buffer.byteLength(JSON.stringify({ email: EPOST, password: 'fel', pad: '' }));
  const rest = size - tom;
  const pad = char.repeat(Math.floor(rest / width)) + 'x'.repeat(rest % width);
  const buffer = Buffer.from(JSON.stringify({ email: EPOST, password: 'fel', pad }), 'utf8');
  assert.equal(buffer.length, size);
  return buffer;
}

test('(KS1) 100000 byte godtas och 100001 ger 413, räknat i byte och utan att något sparas eller loggas', async (t) => {
  const { db, call } = await riggning(t);
  const error = t.mock.method(console, 'error', () => {});
  for (const [char, width] of [['x', 1], ['å', 2], ['€', 3]]) {
    const { res } = await call('POST', LOGGA_IN, { body: [kropp(MAX_BYTE, char, width)] });
    assert.equal(res.statusCode, 401, char);
  }
  assert.equal((await prepare(db, 'SELECT id FROM login_attempts').all()).length, 3);

  for (const [char, width] of [['x', 1], ['å', 2], ['€', 3]]) {
    const hel = kropp(MAX_BYTE + 1, char, width);
    const { res, req } = await call('POST', LOGGA_IN, { body: [hel.subarray(0, 60000), hel.subarray(60000)] });
    assert.equal(res.statusCode, 413, char);
    assert.deepEqual(res.body, { error: FOR_STORT });
    assert.equal(res.headers.Connection, 'close');
    assert.equal(req.paused, true);
    assert.equal(req.listenerCount('data') + req.listenerCount('end'), 0, 'lyssnarna står kvar');
  }
  assert.equal((await prepare(db, 'SELECT id FROM login_attempts').all()).length, 3);
  assert.equal(error.mock.callCount(), 0);
});

test('(KS1) Content-Length över gränsen avvisas utan att kroppen läses, och på gränsen läses den', async (t) => {
  const { call } = await riggning(t);
  const { res, req } = await call('POST', LOGGA_IN, { body: { email: EPOST, password: 'fel' }, length: MAX_BYTE + 1 });
  assert.equal(res.statusCode, 413);
  assert.equal(req.listenerCount('data'), 0);
  assert.equal((await call('POST', LOGGA_IN, { body: [kropp(MAX_BYTE)], length: MAX_BYTE })).res.statusCode, 401);
});

test('(KS1) en väg som kräver inloggning svarar 401 före 413, och 413 med en session', async (t) => {
  const { call } = await riggning(t);
  const cookie = await registrera();
  const stor = [kropp(MAX_BYTE + 1)];
  assert.equal((await call('POST', '/api/kategorier', { body: stor })).res.statusCode, 401);
  assert.equal((await call('POST', '/api/kategorier', { body: stor, cookie })).res.statusCode, 413);
  assert.equal((await call('GET', '/api/mig', { cookie })).res.statusCode, 200);
});

test('(NU1) U+0000 i ett fält ger 400, inget sparas och inget loggas', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const error = t.mock.method(console, 'error', () => {});
  const post = { kind: 'expense', name: 'Mat', amountSek: '5', category: 'groceries' };
  const mall = { kind: 'expense', name: 'El', amountSek: '5', category: 'electricity', interval: 'monthly', isBill: true, dueDate: '2026-11-20', remindDays: 3 };
  const mål = { name: 'Resa', targetSek: '100', targetDate: null };
  const goal = (await call('POST', '/api/sparmal', { cookie, body: mål })).res.body.goal;
  assert.equal((await call('POST', '/api/mallar/2026-11', { cookie, body: { ...mall, billReference: '12' } })).res.statusCode, 201);
  const tabeller = ['users', 'login_attempts', 'login_codes', 'password_resets', 'month_items', 'templates', 'goals', 'categories', 'saving_overlap_dismissals'];
  const antal = async () => Promise.all(tabeller.map(async (tabell) => (await readRows(db, `SELECT * FROM ${tabell}`)).length));
  const före = await antal();
  const N = '\u0000';
  for (const [method, väg, body] of [
    ['POST', REGISTRERA, { email: `b${N}@example.se`, password: LOSENORD }],
    ['POST', REGISTRERA, { email: 'berit@example.se', password: `${LOSENORD}${N}` }],
    ['POST', LOGGA_IN, { email: `${EPOST}${N}`, password: LOSENORD }],
    ['POST', LOGGA_IN, { email: EPOST, password: `${N}${LOSENORD}` }],
    ['POST', '/api/auth/glomt-losenord', { email: `${N}${EPOST}` }],
    ['POST', '/api/auth/nytt-losenord', { token: 'x', password: `${LOSENORD}${N}` }],
    ['POST', '/api/manad/2026-11', { ...post, name: `Ma${N}t` }],
    ['POST', '/api/manad/2026-11', { ...post, note: `hej${N}` }],
    ['POST', '/api/mallar/2026-11', { ...mall, billReference: `1${N}2` }],
    ['POST', '/api/sparmal', { ...mål, name: N }],
    ['POST', '/api/kategorier', { name: `Gym${N}`, type: 'fixed', icon: 'car', color: 'blue' }],
    ['POST', '/api/sparvarning', { postKey: `item:${N}`, goalId: goal.id }],
    ['POST', '/api/sparvarning', { postKey: 'item:x', goalId: `${goal.id}${N}` }],
    ['POST', '/api/manad/2026-11', { ...post, extra: { lista: [{ djupt: N }] } }]
  ]) {
    const { res } = await call(method, väg, { cookie, body });
    assert.equal(res.statusCode, 400, `${väg} ${JSON.stringify(body)}: ${res.text}`);
    assert.deepEqual(res.body, { error: OTOLKBART }, väg);
  }
  assert.deepEqual(await antal(), före);
  assert.equal(error.mock.callCount(), 0);
});

// Varje väg med en kropp som når databasen. Alla tabeller utom users och sessions
// tas bort, så att läsningen eller skrivningen efter inloggningen misslyckas.
const POST = { kind: 'expense', name: 'Mat', amountSek: '5', category: 'groceries' };
const MALL = { ...POST, interval: 'monthly' };
const FELVÄGAR = [
  ['handleRegister', 'POST', REGISTRERA, { email: 'berit@example.se', password: LOSENORD }],
  ['handleResendCode', 'POST', NY_KOD, { token: 'x'.repeat(43) }],
  ['handleConfirmCode', 'POST', BEKRAFTA, { token: 'x'.repeat(43), code: '123456' }],
  ['handleLogin', 'POST', LOGGA_IN, { email: EPOST, password: LOSENORD }],
  ['handleForgotPassword', 'POST', '/api/auth/glomt-losenord', { email: EPOST }],
  ['handleResetPassword', 'POST', '/api/auth/nytt-losenord', { token: 'x'.repeat(43), password: LOSENORD }],
  ['handleExport', 'GET', '/api/mig/export'],
  ['handleExportItemsCsv', 'GET', '/api/mig/poster/*/csv', undefined, '2026'],
  ['handleDeleteAccount', 'DELETE', '/api/mig', { token: 'x'.repeat(43), code: '123456' }],
  ['handleRequestDeleteCode', 'POST', '/api/mig/radera-kod', { password: LOSENORD }],
  ['handleRequestEmailChange', 'POST', '/api/mig/epost-kod', { email: 'ny@example.se' }],
  ['handleChangeEmail', 'PUT', '/api/mig/epost', { token: 'x'.repeat(43), oldCode: '123456', newCode: '123456' }],
  ['handleReadMailSettings', 'GET', '/api/mig/utskick'],
  ['handleSaveMailSettings', 'PUT', '/api/mig/utskick', { reminders: true, monthlyReport: false }],
  ['handleUnsubscribe', 'POST', '/api/avregistrera/*'],
  ['handleSubscribe', 'POST', '/api/nyhetsbrev', { email: EPOST }],
  ['handleConfirmSubscription', 'POST', '/api/nyhetsbrev/bekrafta', { token: 'x'.repeat(43) }],
  ['handleEndSubscription', 'POST', '/api/nyhetsbrev/avsluta', { token: 'x'.repeat(43) }],
  ['handleReadCategories', 'GET', '/api/kategorier'],
  ['handleCreateCategory', 'POST', '/api/kategorier', { name: 'Gym', type: 'fixed', icon: 'car', color: 'blue' }],
  ['handleChangeCategory', 'PUT', '/api/kategorier/*', { name: 'Elen' }],
  ['handleRemoveCategory', 'DELETE', '/api/kategorier/*', { target: 'mobile' }],
  ['handleReadNotices', 'GET', '/api/notiser'],
  ['handleDismissSavingOverlap', 'POST', '/api/sparvarning', { postKey: 'item:x', goalId: 'y' }],
  ['handleMarkNoticeShown', 'POST', '/api/notiser/*/visad'],
  ['handleMarkOccurrencePaid', 'POST', '/api/rakningar/*/betald', undefined, 'item:x'],
  ['handleReadBills', 'GET', '/api/rakningar/*', undefined, '2026-11-20'],
  ['handleReadContracts', 'GET', '/api/avtal/*', undefined, '2026-11-20'],
  ['handleReadCalendar', 'GET', '/api/kalender/*'],
  ['handleSetUsage', 'PUT', '/api/avtal/*/anvandning', { used: true, today: '2026-11-20' }],
  ['handleCreateGoal', 'POST', '/api/sparmal', { name: 'Resa', targetSek: '100', targetDate: null }],
  ['handleCreateDeposit', 'POST', '/api/sparmal/*/insattning', { amountSek: '5', madeOn: '2026-11-20' }],
  ['handleUpdateDeposit', 'PUT', '/api/insattningar/*', { amountSek: '5', madeOn: '2026-11-20' }],
  ['handleDeleteDeposit', 'DELETE', '/api/insattningar/*'],
  ['handleReadGoals', 'GET', '/api/sparmal/*', undefined, '2026-11-20'],
  ['handleUpdateGoal', 'PUT', '/api/sparmal/*', { name: 'Resa', targetSek: '100', targetDate: null }],
  ['handleDeleteGoal', 'DELETE', '/api/sparmal/*'],
  ['handleDeleteBudget', 'DELETE', '/api/budget/*/*'],
  ['handleSetBudget', 'PUT', '/api/budget/*', { category: 'groceries', amountSek: '5' }],
  ['handleReadMonth', 'GET', '/api/manad/*'],
  ['handleCreateMonthItem', 'POST', '/api/manad/*', POST],
  ['handleImportItems', 'POST', '/api/manad/*/import', { items: [{ ...POST, occurredOn: '2026-11-20' }] }],
  ['handleReadCategoryHistory', 'GET', '/api/kategoriforslag'],
  ['handleReadOverview', 'GET', '/api/oversikt/*'],
  ['handleReadReport', 'GET', '/api/rapport/*/*', undefined, '2026-11', '12'],
  ['handleCreateTemplate', 'POST', '/api/mallar/*', MALL],
  ['handleChangeTemplate', 'PUT', '/api/mallar/*/*', MALL, 'x', '2026-11'],
  ['handleEndTemplate', 'DELETE', '/api/mallar/*/*', undefined, 'x', '2026-11'],
  ['handleSetMonthOverride', 'PUT', '/api/poster/*/manad/*', { amountSek: '5' }, 'x', '2026-11'],
  ['handleUpdateMonthItem', 'PUT', '/api/poster/*', POST],
  ['handleDeleteMonthItem', 'DELETE', '/api/poster/*'],
  ['handleReadExchangeRates', 'GET', '/api/valutakurser'],
  ['handleReadPartner', 'GET', '/api/partner'],
  ['handleSetSharing', 'PUT', '/api/partner', { linkId: 'x', shares: true }],
  ['handleRemovePartner', 'DELETE', '/api/partner', { linkId: 'x' }],
  ['handleInvitePartner', 'POST', '/api/partner/inbjudan', { email: 'partner@example.se' }],
  ['handleCancelInvite', 'DELETE', '/api/partner/inbjudan'],
  ['handleReadInvite', 'POST', '/api/partner/inbjudan/visa', { token: 'x'.repeat(43) }],
  ['handleAnswerInvite', 'POST', '/api/partner/inbjudan/svar', { token: 'x'.repeat(43), accept: true }],
  ['handleReadPartnerBudget', 'GET', '/api/partner/budget/*/*', undefined, '2026-11', '2026-11-20'],
  ['handleReadShared', 'GET', '/api/partner/gemensamt'],
  ['handleCreateShared', 'POST', '/api/partner/gemensamt', { linkId: 'x', kind: 'expense', name: 'Mat', amountSek: 10, percent: 50, spentOn: '2026-11-20' }],
  ['handleDeleteSharedList', 'DELETE', '/api/partner/gemensamt/listor/*', undefined, 'x'],
  ['handleDeleteShared', 'DELETE', '/api/partner/gemensamt/*', undefined, 'x'],
  ['handleReadReview', 'GET', '/api/recension'],
  ['handleSaveReview', 'PUT', '/api/recension', { stars: 5, name: 'Anna', body: 'En bra app' }],
  ['handleRemoveReview', 'DELETE', '/api/recension'],
  ['handleReadReviewsToJudge', 'GET', '/api/recensioner'],
  ['handleJudgeReview', 'PUT', '/api/recensioner/*', { status: 'approved' }],
  ['handleMe', 'GET', '/api/mig'],
  ['handleLogOutEverywhere', 'POST', '/api/mig/logga-ut-alla'],
  ['handleLogout', 'POST', '/api/auth/logga-ut']
];

// Hanterare med eget prov av databasfel: jobbet svarar 401 utan sin nyckel, se (SU4).
const EGNA_FELPROV = ['handleMailingJob'];

// Dessa vägar läser om startsidans recensioner före svaret, och den läsningen har en egen rad.
const OMLÄSNINGAR = ['handleDeleteAccount', 'handleChangeEmail', 'handleSaveReview', 'handleRemoveReview', 'handleReadReviewsToJudge', 'handleJudgeReview'];

test('(LO4) ett databasfel i varje hanterare ger 500 med databasens text och en rad i loggen', async (t) => {
  const källa = (await fs.readFile(new URL('../src/server/api.js', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const hanterare = [...källa.matchAll(/\{\n {6}await (handle\w+)\(/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(hanterare)].sort(), [...FELVÄGAR.map(([namn]) => namn), ...EGNA_FELPROV].sort(), 'en hanterare saknar rad i FELVÄGAR');
  assert.equal(/sendJson\(res, 500, \{ error: error\./.test(källa), false);

  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const account = await idFör();
  const tabeller = await readRows(db, "SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename NOT IN ('users', 'sessions')");
  for (const { tablename } of tabeller) {
    await exec(db, `DROP TABLE ${tablename} CASCADE`);
  }
  // En minut mellan anropen, så att loggens gräns inte håller inne någon rad.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const rader = [];
  t.mock.method(console, 'error', (rad) => rader.push(rad));
  // Stängt finns inte nyhetsbrevets vägar.
  const { NEWSLETTER_OPEN: förut } = process.env;
  process.env.NEWSLETTER_OPEN = 'ja';
  t.after(() => { if (förut === undefined) { delete process.env.NEWSLETTER_OPEN; } else { process.env.NEWSLETTER_OPEN = förut; } });
  for (const [namn, method, mönster, body, ...delar] of FELVÄGAR) {
    if (namn === 'handleMe') {
      await exec(db, 'DROP TABLE sessions CASCADE');
    }
    const väg = fyllVäg(mönster, delar);
    låtÄgaVägen(namn, EPOST);
    t.mock.timers.tick(60000);
    rader.length = 0;
    // Importen kräver id:t för sparningen.
    const saveId = namn === 'handleImportItems' ? '00000000-0000-4000-8000-000000000001' : undefined;
    const { res } = await call(method, väg, { cookie, account, body, saveId });
    assert.equal(res.statusCode, 500, `${namn}: ${res.statusCode} ${res.text}`);
    assert.equal(Object.values(DATABASE_MESSAGES).includes(res.body.error), true, `${namn}: ${res.text}`);
    const egna = rader.filter((rad) => !rad.startsWith('Fel: recensioner (DatabaseError, 42P01, reviews.js:'));
    assert.equal(rader.length - egna.length, OMLÄSNINGAR.includes(namn) ? 1 : 0, `${namn}: ${rader.join('\n')}`);
    assert.equal(egna.length, 1, `${namn}: ${rader.join('\n')}`);
    assert.equal(egna[0].startsWith(`Fel: ${method} ${mönster} (DatabaseError, 42P01, `), true, `${namn}: ${egna[0]}`);
    assert.match(egna[0], /, [a-z-]+\.js:\d+\)\.$/, namn);
  }
});

// ARKITEKTUR.md, "Paket 5.8", (SU4). Nyckeln är påhittad, och inget mejl skickas.
const JOBB = '/api/jobb/utskick';
const NYCKEL = 'Ab_-'.repeat(11);
const MED_NYCKEL = `Bearer ${NYCKEL}`;

test('(SU4) utan nyckel på servern svarar jobbets väg som en okänd adress', async (t) => {
  const { call } = await riggning(t);
  for (const värde of [undefined, '', 'för-kort']) {
    if (värde !== undefined) {
      process.env.MAILING_JOB_KEY = värde;
    }
    for (const method of ['GET', 'POST', 'PUT']) {
      const [jobb, okänd] = [(await call(method, JOBB, { authorization: `Bearer ${värde}` })).res, (await call(method, '/api/finns-inte')).res];
      assert.equal(jobb.statusCode, 404);
      assert.deepEqual([jobb.statusCode, jobb.headers, jobb.text], [okänd.statusCode, okänd.headers, okänd.text], `${method} ${värde}`);
    }
  }
});

test('(SU4) med nyckel: 405, 401 utan databasen, 204, 502 och 500, alltid utan kaka och utan nyckeln', async (t) => {
  const { call } = await riggning(t);
  process.env.MAILING_JOB_KEY = NYCKEL;
  process.env.APP_URL = 'https://exempel.test';
  const rader = [];
  for (const ström of ['log', 'error']) {
    t.mock.method(console, ström, (rad) => rader.push(rad));
  }
  const svar = [];
  const jobb = async (method, val) => {
    const { res } = await call(method, JOBB, val);
    svar.push(res);
    return res;
  };
  for (const method of ['GET', 'PUT', 'DELETE']) {
    assert.deepEqual([(await jobb(method, { authorization: MED_NYCKEL })).statusCode, svar.at(-1).body], [405, { error: 'Metoden stöds inte.' }]);
  }
  // Med databasen stängd kan inget läsas, så 401 kommer före den.
  await closeDatabase();
  process.env.HEMOCHEKONOMI_DB_FILE = 'Z:\\finns\\inte';
  for (const authorization of [undefined, 'Bearer ', `Bearer ${'x'.repeat(NYCKEL.length)}`, `bearer ${NYCKEL}`, NYCKEL]) {
    const res = await jobb('POST', { authorization });
    assert.deepEqual([res.statusCode, res.text], [401, ''], String(authorization));
  }
  assert.deepEqual(rader, []);
  await closeDatabase();
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';

  const nu = getDatabase();
  // Fel nyckel startar ingen körning.
  assert.equal((await jobb('POST', { authorization: 'Bearer fel' })).statusCode, 401);
  assert.deepEqual(await readRows(nu, 'SELECT * FROM job_runs'), []);
  const res = await jobb('POST', { authorization: MED_NYCKEL });
  assert.deepEqual([res.statusCode, res.text], [204, '']);
  assert.deepEqual(await readRows(nu, 'SELECT * FROM job_runs'), [{ name: 'mailings', finished_at: NU }]);
  const utskrivet = rader.splice(0).filter((rad) => !rad.startsWith('Migreringssteg'));
  assert.deepEqual(utskrivet, ['Utskick: 0 skickade, 0 okända, 0 nekade, 0 misslyckade, 0 hoppades över.']);

  // Mejltjänsten nekar mejlet: en misslyckad och ingen skickad ger 502, och kortet får veta det.
  const cookie = await registrera();
  await write(nu, "INSERT INTO mail_settings (user_id, reminders, monthly_report, unsubscribe_key) VALUES (?, 0, 1, 'nyckel')", [await idFör()]);
  await write(nu, "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at) VALUES ('p', ?, '2026-10', 'expense', 'Hemligt', 500, 'groceries', ?)", [await idFör(), NU]);
  process.env.RESEND_API_KEY = 're_pahittad';
  process.env.RESEND_FROM = 'noreply@example.se';
  const anrop = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    anrop.push(url);
    return new Response('{}', { status: 401 });
  });
  const senare = '2026-11-01T06:17:00.000Z';
  const trasigt = await jobb('POST', { authorization: MED_NYCKEL, now: senare });
  assert.deepEqual([trasigt.statusCode, trasigt.text, anrop.length], [502, '', 1]);
  assert.deepEqual(await readRows(nu, 'SELECT finished_at FROM job_runs'), [{ finished_at: NU }]);
  assert.equal((await call('GET', '/api/mig', { cookie, now: NU })).res.body.mailings, true);
  for (const [now, delayed] of [['2026-10-20T10:00:00.000Z', false], [senare, true]]) {
    for (const [method, body] of [['GET'], ['PUT', { reminders: false, monthlyReport: true }]]) {
      assert.deepEqual((await call(method, '/api/mig/utskick', { cookie, body, now })).res.body, { reminders: false, monthlyReport: true, delayed }, `${method} ${now}`);
    }
  }

  // Tabellen borta: körningen kastar.
  rader.length = 0;
  await exec(nu, 'DROP TABLE mail_settings CASCADE');
  const fel = await jobb('POST', { authorization: MED_NYCKEL, now: '2026-11-02T06:17:00.000Z' });
  assert.equal(fel.statusCode, 500);
  assert.equal(Object.values(DATABASE_MESSAGES).includes(fel.body.error), true);
  assert.equal(rader.length, 1);
  assert.match(rader[0], /^Fel: POST \/api\/jobb\/utskick \(DatabaseError, 42P01, [a-z-]+\.js:\d+\)\.$/);
  for (const { headers, text } of svar) {
    assert.equal(`${JSON.stringify(headers)}${text}`.includes(NYCKEL), false);
    assert.equal(headers?.['Set-Cookie'], undefined);
  }
  assert.equal(rader.join('').includes(NYCKEL), false);
});

test('(LO4) ett fel som inte är ett DatabaseError ger den allmänna texten, och värdet i det loggas inte', async (t) => {
  const { call } = await riggning(t);
  const rader = [];
  t.mock.method(console, 'error', (rad) => rader.push(rad));
  const { res } = await call('POST', LOGGA_IN, { body: { email: EPOST, password: LOSENORD }, now: 'anna@example.se' });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: ALLMANT });
  assert.equal(rader.length, 1);
  assert.match(rader[0], /^Fel: POST \/api\/auth\/logga-in \(RangeError, time\.js:\d+\)\.$/);
});
