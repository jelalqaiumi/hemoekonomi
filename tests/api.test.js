import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { NOT_LOGGED_IN_MESSAGE, SESSION_COOKIE_NAME } from '../src/server/auth.js';
import { DATABASE_MESSAGES, closeDatabase, exec, getDatabase } from '../src/server/db.js';
import { addMonthItem } from '../src/server/months.js';
import { signIn } from './helpers/account.js';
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

function makeRequest(method, body, { cookie, host } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {};
  if (typeof cookie === 'string') {
    req.headers.cookie = cookie;
  }
  if (typeof host === 'string') {
    req.headers.host = host;
  }
  req.socket = { remoteAddress: IP };
  setImmediate(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

// Hela filen kör utan nyckel och utanför drift; ett test som sätter något av
// värdena får dem återställda här.
const MILJO = ['HEMOCHEKONOMI_DB_FILE', 'APP_URL', 'RESEND_API_KEY', 'RESEND_FROM', 'NODE_ENV'];

async function riggning(t) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const tidigare = MILJO.map((name) => [name, process.env[name]]);
  for (const name of MILJO) {
    delete process.env[name];
  }
  process.env.HEMOCHEKONOMI_DB_FILE = ':memory:';
  await closeDatabase();
  t.after(async () => {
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
    async call(method, pathname, { body, cookie, host } = {}) {
      const res = new MockResponse();
      const handled = await handleApiRequest(makeRequest(method, body, { cookie, host }), res, pathname, NU);
      return { handled, res };
    }
  };
}

async function registrera(email = EPOST) {
  return (await signIn(getDatabase(), { email, now: NU })).cookie;
}

const KOD_VAG = '/api/auth/kod';
const LOGGA_IN = '/api/auth/logga-in';
const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/;

function fältfel(field, message) {
  return { error: message, fieldErrors: [{ field, message }] };
}

// Begär en kod genom vägen och läser den ur terminalraden, som utanför drift.
async function begärKod(t, call, email = EPOST) {
  const rader = [];
  const log = t.mock.method(console, 'log', (...delar) => rader.push(delar.join(' ')));
  const { res } = await call('POST', KOD_VAG, { body: { email } });
  log.mock.restore();
  assert.equal(res.statusCode, 202, res.text);
  const inledning = `Inloggningskod till ${EPOST}: `;
  const koder = rader.filter((rad) => rad.startsWith(inledning));
  assert.equal(koder.length, 1, rader.join('\n'));
  return { res, token: res.body.token, code: koder[0].slice(inledning.length) };
}

test('(LC9) hela vägen: 202 utan cookie, 204 med cookie, och GET /api/mig svarar med adressen', async (t) => {
  const { call } = await riggning(t);
  const { res: begäran, token, code } = await begärKod(t, call, ' Anna@Example.se');
  assert.deepEqual(begäran.body, { token });
  assert.match(token, TOKEN_FORM);
  assert.match(code, /^[0-9]{6}$/);
  assert.equal(begäran.headers['Set-Cookie'], undefined);
  assert.equal(begäran.text.includes(code), false);

  const { res } = await call('POST', LOGGA_IN, { body: { token, code } });
  assert.equal(res.statusCode, 204, res.text);
  assert.equal(res.text, '');
  assert.match(res.headers['Set-Cookie'], new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9_-]{43}; HttpOnly; Path=/; SameSite=Lax`));
  const mig = await call('GET', '/api/mig', { cookie: res.cookie });
  assert.equal(mig.res.statusCode, 200);
  assert.deepEqual(mig.res.body, { email: EPOST });
  assert.equal((await call('GET', '/api/mig', { cookie: `${SESSION_COOKIE_NAME}=${token}` })).res.statusCode, 401);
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
  assert.equal((await call('POST', LOGGA_IN, { body: { token, code } })).res.statusCode, 204);
  t.mock.timers.reset();
  assert.deepEqual(await prepare(db, 'SELECT from_month, created_at FROM goal_counting_start').all(), [{ from_month: '2031-05', created_at: NU }]);
});

test('(LC9) kod: 400 med fältet email, 429 och 502', async (t) => {
  const { call } = await riggning(t);
  const fel = await call('POST', KOD_VAG, { body: { email: 'x' } });
  assert.equal(fel.res.statusCode, 400);
  assert.deepEqual(fel.res.body, fältfel('email', 'Ange en giltig e-postadress.'));

  // I drift utan nyckel går inget mejl iväg.
  process.env.NODE_ENV = 'production';
  const logg = [];
  const error = t.mock.method(console, 'error', (...delar) => logg.push(delar.join(' ')));
  const utan = await call('POST', KOD_VAG, { body: { email: EPOST } });
  error.mock.restore();
  delete process.env.NODE_ENV;
  assert.equal(utan.res.statusCode, 502);
  assert.deepEqual(utan.res.body, { error: 'Det gick inte att skicka mejlet. Försök igen om en stund.' });
  assert.deepEqual(logg, ['Mejlet med koden skickades inte: RESEND_API_KEY saknas.']);

  for (let i = 0; i < 5; i += 1) {
    await begärKod(t, call);
  }
  const nekad = await call('POST', KOD_VAG, { body: { email: EPOST } });
  assert.equal(nekad.res.statusCode, 429);
  assert.deepEqual(nekad.res.body, { error: 'För många koder har skickats. Vänta en stund och försök igen.' });
});

test('(LC9) kod: 202 med uncertain när Resend inte svarar', async (t) => {
  const { call } = await riggning(t);
  process.env.RESEND_API_KEY = 're_prov';
  process.env.RESEND_FROM = 'noreply@exempel.test';
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });
  const logg = [];
  t.mock.method(console, 'error', (...delar) => logg.push(delar.join(' ')));
  const { res } = await call('POST', KOD_VAG, { body: { email: EPOST } });
  assert.equal(res.statusCode, 202);
  assert.deepEqual(Object.keys(res.body), ['token', 'uncertain']);
  assert.match(res.body.token, TOKEN_FORM);
  assert.equal(res.body.uncertain, true);
  assert.equal(res.headers['Set-Cookie'], undefined);
  assert.equal(logg.length, 1);
});

test('(LC9) logga-in: 400 med fältet code, och 410 utan fält och utan cookie', async (t) => {
  const { call } = await riggning(t);
  const { token, code } = await begärKod(t, call);
  const annan = code === '000000' ? '000001' : '000000';
  for (const [prövad, text] of [['12', 'Koden består av sex siffror.'], [annan, 'Fel kod. Kontrollera koden i mejlet och försök igen.']]) {
    const { res } = await call('POST', LOGGA_IN, { body: { token, code: prövad } });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, fältfel('code', text));
    assert.equal(res.headers['Set-Cookie'], undefined);
  }
  assert.equal((await call('POST', LOGGA_IN, { body: { token, code } })).res.statusCode, 204);
  const { res } = await call('POST', LOGGA_IN, { body: { token, code } });
  assert.equal(res.statusCode, 410);
  assert.deepEqual(res.body, { error: 'Koden gäller inte längre. Skriv din e-postadress för att få en ny.' });
  assert.equal(res.headers['Set-Cookie'], undefined);
});

test('(LC9) båda vägarna ger 500 när login_codes är borta', async (t) => {
  const { db, call } = await riggning(t);
  await exec(db, 'DROP TABLE login_codes');
  for (const [väg, body, text] of [
    [KOD_VAG, { email: EPOST }, DATABASE_MESSAGES.writeFailed],
    [LOGGA_IN, { token: 'x', code: '123456' }, DATABASE_MESSAGES.readFailed]
  ]) {
    const { res } = await call('POST', väg, { body });
    assert.equal(res.statusCode, 500, väg);
    assert.deepEqual(res.body, { error: text }, väg);
  }
});

test('kontots vägar ger 400 för en kropp som inte är JSON eller inte är ett objekt', async (t) => {
  const { call } = await riggning(t);
  const cookie = await registrera();
  for (const [method, väg] of [['POST', KOD_VAG], ['POST', LOGGA_IN], ['DELETE', '/api/mig']]) {
    for (const body of ['{trasig', 'null', '"text"', '42', '[]']) {
      const { res } = await call(method, väg, { body, cookie });
      assert.equal(res.statusCode, 400, `${väg} ${body}`);
      assert.deepEqual(res.body, { error: OTOLKBART }, `${väg} ${body}`);
    }
  }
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
  assert.deepEqual(data.month_items.map((r) => [r.name, r.amount_ore]), [['Mat', 320000]]);
  for (const nyckel of ['templates', 'overrides', 'budgets', 'bills', 'goals', 'goal_deposits']) {
    assert.deepEqual(data[nyckel], [], nyckel);
  }
  assert.equal(/password|token|salt|hash/i.test(res.text), false, res.text);
  assert.equal(res.text.includes('Hemligt'), false);
  assert.equal((await call('GET', '/api/mig/export')).res.statusCode, 401);
  void annans;
});

test('(RS16) exporten har räkningskolumnerna i templates och month_items och tabellen bill_payments', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  const anna = (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(EPOST)).id;
  await prepare(db, `INSERT INTO templates
      (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, created_at,
       is_bill, remind_days, bill_reference)
      VALUES ('t-el', ?, 's-el', 'expense', 'El', 85000, 'electricity', 'monthly', '2026-10-15', '2026-10', ?, 1, 5, 'OCR 1')`).run(anna, NU);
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
    is_bill: 1, remind_days: 5, bill_reference: 'OCR 1'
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

test('DELETE /api/mig kräver kontots e-postadress och tar sedan bort kontot', async (t) => {
  const { db, call } = await riggning(t);
  const cookie = await registrera();
  let { res } = await call('DELETE', '/api/mig', { cookie, body: { email: 'berit@example.se' } });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Adressen stämmer inte med kontots e-postadress.' });
  ({ res } = await call('DELETE', '/api/mig', { cookie, body: { email: ' ANNA@example.se' } }));
  assert.equal(res.statusCode, 204);
  assert.match(res.headers['Set-Cookie'], /Max-Age=0/);
  assert.equal((await prepare(db, 'SELECT COUNT(*) AS antal FROM users').get()).antal, 0);
  assert.equal((await call('GET', '/api/mig', { cookie })).res.statusCode, 401);
  assert.equal((await call('DELETE', '/api/mig', { body: { email: EPOST } })).res.statusCode, 401);
});

test('kontots vägar ger 405 för fel metod, och de borttagna vägarna finns inte', async (t) => {
  const { call } = await riggning(t);
  for (const [method, väg] of [
    ['GET', '/api/auth/kod'], ['PUT', '/api/auth/kod'], ['GET', '/api/auth/logga-in'], ['GET', '/api/auth/logga-ut'],
    ['POST', '/api/mig'],
    ['PUT', '/api/mig'], ['POST', '/api/mig/export']
  ]) {
    const { res } = await call(method, väg);
    assert.equal(res.statusCode, 405, `${method} ${väg}`);
    assert.deepEqual(res.body, { error: METOD }, `${method} ${väg}`);
  }
  for (const väg of [
    '/api/auth/registrera', '/api/auth/glomt-losenord', '/api/auth/nytt-losenord',
    '/api/plan', '/api/entries', '/api/entries/x'
  ]) {
    for (const method of ['GET', 'POST']) {
      const { res } = await call(method, väg);
      assert.equal(res.statusCode, 404, `${method} ${väg}`);
      assert.deepEqual(res.body, { error: OKAND }, `${method} ${väg}`);
    }
  }
});

test('en sökväg utanför /api hanteras inte', async (t) => {
  const { call } = await riggning(t);
  assert.equal((await call('GET', '/app')).handled, false);
  assert.equal((await call('GET', '/apix')).handled, false);
});
