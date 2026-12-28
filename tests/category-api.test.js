import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { resolveCategories } from '../src/core/category.js';
import { NOT_LOGGED_IN_MESSAGE, confirmRegistration, requestCode } from '../src/server/auth.js';
import { DATABASE_MESSAGES, DatabaseError, closeDatabase, exec, getDatabase } from '../src/server/db.js';
import { addCategory, changeCategory, removeCategory } from '../src/server/categories.js';
import { TEST_PASSWORD, signIn } from './helpers/account.js';
import { prepare } from './helpers/sql.js';

// tests/category-api.test.js, paket 5-delen: (KA1)-(KA7) i ARKITEKTUR.md del 13,
// spec delsteg 1.

const NU = '2026-11-24T10:00:00.000Z';
const IP = '198.51.100.7';
const EPOST = 'anna@example.se';
const ANNAN_EPOST = 'berit@example.se';
const MANAD = '2026-11';

const UNPARSABLE = 'Kunde inte tolka anropet.';
const FEL_METOD = 'Metoden stöds inte.';

const NY_KATEGORI = Object.freeze({ name: '  Gym  ', type: 'variable', icon: 'ticket', color: 'teal' });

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
    return this.headers?.['Set-Cookie'] ?? null;
  }
}

function makeRequest(method, body, { cookie } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {};
  if (typeof cookie === 'string') {
    req.headers.cookie = cookie;
  }
  req.socket = { remoteAddress: IP };
  setImmediate(() => {
    if (typeof body === 'string') {
      req.emit('data', Buffer.from(body, 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

async function apiDatabase(t) {
  const { handleApiRequest } = await import('../src/server/api.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-kategori-'));
  const tidigare = process.env.HEMOCHEKONOMI_DB_FILE;
  process.env.HEMOCHEKONOMI_DB_FILE = path.join(dir, 'databas');
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    if (tidigare === undefined) {
      delete process.env.HEMOCHEKONOMI_DB_FILE;
    } else {
      process.env.HEMOCHEKONOMI_DB_FILE = tidigare;
    }
    await fs.rm(dir, { recursive: true, force: true });
  });
  return {
    db: getDatabase(),
    async call(method, pathname, { body, rawBody, cookie } = {}) {
      const res = new MockResponse();
      const text = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
      const handled = await handleApiRequest(makeRequest(method, text, { cookie }), res, pathname, NU);
      return { handled, res };
    }
  };
}

async function loggaIn(email = EPOST) {
  return (await signIn(getDatabase(), { email, now: NU })).cookie;
}

async function userId(db, email) {
  return (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(email)).id;
}

async function antal(db, tabell) {
  return (await prepare(db, `SELECT COUNT(*) AS antal FROM ${tabell}`).get()).antal;
}

test('(KA1) GET /api/kategorier ger standardlistans 26 kategorier för ett nytt konto, och 401 utan session', async (t) => {
  const { call } = await apiDatabase(t);
  const cookie = await loggaIn();

  const { handled, res } = await call('GET', '/api/kategorier', { cookie });
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
  const categories = resolveCategories([], []);
  const usage = Object.fromEntries(categories.map((kategori) => [kategori.key, { posts: 0, budgetMonths: [] }]));
  assert.deepEqual(res.body, { categories, usage });
  assert.equal(res.body.categories.length, 26);

  const utan = await call('GET', '/api/kategorier');
  assert.equal(utan.res.statusCode, 401);
  assert.deepEqual(utan.res.body, { error: NOT_LOGGED_IN_MESSAGE });
  const postUtan = await call('POST', '/api/kategorier', { body: NY_KATEGORI });
  assert.equal(postUtan.res.statusCode, 401);

  for (const method of ['PUT', 'DELETE', 'PATCH', 'HEAD']) {
    const fel = await call(method, '/api/kategorier', { cookie });
    assert.equal(fel.res.statusCode, 405, method);
    assert.deepEqual(fel.res.body, { error: FEL_METOD }, method);
  }
});

test('(KA1) GET /api/kategorier ger 500 med lagringens text när listan inte går att läsa', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  await exec(db, 'DROP TABLE category_settings');
  const { res } = await call('GET', '/api/kategorier', { cookie });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: DATABASE_MESSAGES.readFailed });
});

test('(KA2) POST /api/kategorier ger 201 med den sammanslagna kategorin, och den finns i GET', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();

  const { res } = await call('POST', '/api/kategorier', { cookie, body: NY_KATEGORI });
  assert.equal(res.statusCode, 201, res.text);
  const { category } = res.body;
  assert.equal(typeof category.key, 'string');
  assert.deepEqual(category, {
    key: category.key,
    type: 'variable',
    name: 'Gym',
    icon: 'ticket',
    color: 'teal',
    standard: false,
    reserve: false,
    hidden: false
  });

  const rader = await prepare(db, 'SELECT id, user_id, type, name, icon, color, hidden, created_at FROM categories').all();
  assert.deepEqual(rader, [{
    id: category.key,
    user_id: await userId(db, EPOST),
    type: 'variable',
    name: 'Gym',
    icon: 'ticket',
    color: 'teal',
    hidden: 0,
    created_at: NU
  }]);

  const lista = (await call('GET', '/api/kategorier', { cookie })).res.body.categories;
  assert.equal(lista.length, 27);
  const index = lista.findIndex((kategori) => kategori.key === category.key);
  assert.deepEqual(lista[index], category);
  // Egna kategorier står efter typens standardkategorier och före reserven.
  assert.equal(lista[index - 1].key, 'children');
  assert.equal(lista[index + 1].key, 'other_variable');
});

test('(KA2) varje fältfel ger 400 med fieldErrors ordagrant, och ingen rad skrivs', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();

  const fall = [
    [{ ...NY_KATEGORI, name: '   ' }, [{ field: 'name', message: 'Kategorin måste ha ett namn.' }]],
    [{ ...NY_KATEGORI, name: 'a'.repeat(41) }, [{ field: 'name', message: 'Kategorins namn får vara högst 40 tecken.' }]],
    [{ ...NY_KATEGORI, type: 'expense' }, [{ field: 'type', message: 'Välj en typ: inkomst, fast kostnad, rörlig utgift eller sparande.' }]],
    [{ ...NY_KATEGORI, icon: 'gym' }, [{ field: 'icon', message: 'Välj en ikon i listan.' }]],
    [{ ...NY_KATEGORI, color: 'red' }, [{ field: 'color', message: 'Välj en färg i listan.' }]],
    [{}, [
      { field: 'name', message: 'Kategorin måste ha ett namn.' },
      { field: 'type', message: 'Välj en typ: inkomst, fast kostnad, rörlig utgift eller sparande.' },
      { field: 'icon', message: 'Välj en ikon i listan.' },
      { field: 'color', message: 'Välj en färg i listan.' }
    ]],
    [null, [
      { field: 'name', message: 'Kategorin måste ha ett namn.' },
      { field: 'type', message: 'Välj en typ: inkomst, fast kostnad, rörlig utgift eller sparande.' },
      { field: 'icon', message: 'Välj en ikon i listan.' },
      { field: 'color', message: 'Välj en färg i listan.' }
    ]]
  ];
  for (const [body, fieldErrors] of fall) {
    const { res } = await call('POST', '/api/kategorier', { cookie, body });
    assert.equal(res.statusCode, 400, JSON.stringify(body));
    assert.deepEqual(res.body, { error: fieldErrors[0].message, fieldErrors }, JSON.stringify(body));
  }

  for (const rawBody of ['{', 'inte json', '']) {
    const { res } = await call('POST', '/api/kategorier', { cookie, rawBody });
    assert.equal(res.statusCode, 400, rawBody);
    assert.deepEqual(res.body, { error: UNPARSABLE }, rawBody);
  }
  assert.equal(await antal(db, 'categories'), 0);
});

test('(KA3) konto B:s egna kategori syns inte för konto A, och A kan inte använda dess nyckel', async (t) => {
  const { db, call } = await apiDatabase(t);
  const annas = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);

  const beritsKategori = (await call('POST', '/api/kategorier', { cookie: berits, body: NY_KATEGORI })).res.body.category;
  const annasLista = (await call('GET', '/api/kategorier', { cookie: annas })).res.body.categories;
  assert.equal(annasLista.length, 26);
  assert.equal(annasLista.some((kategori) => kategori.key === beritsKategori.key), false);

  const post = await call('POST', `/api/manad/${MANAD}`, {
    cookie: annas,
    body: { kind: 'expense', name: 'Gymkort', amountSek: '450', category: beritsKategori.key }
  });
  assert.equal(post.res.statusCode, 400);
  assert.deepEqual(post.res.body, {
    error: 'Välj en giltig kategori.',
    fieldErrors: [{ field: 'category', message: 'Välj en giltig kategori.' }]
  });
  const mall = await call('POST', `/api/mallar/${MANAD}`, {
    cookie: annas,
    body: { kind: 'expense', name: 'Gymkort', amountSek: '450', category: beritsKategori.key, interval: 'monthly' }
  });
  assert.equal(mall.res.statusCode, 400);
  const tak = await call('PUT', `/api/budget/${MANAD}`, { cookie: annas, body: { category: beritsKategori.key, amountSek: '500' } });
  assert.equal(tak.res.statusCode, 400);
  assert.equal(tak.res.body.error, 'Välj en giltig kategori.');
  assert.equal(await antal(db, 'month_items'), 0);
  assert.equal(await antal(db, 'templates'), 0);
  assert.equal(await antal(db, 'budgets'), 0);

  // Berit själv kan använda den.
  const egen = await call('POST', `/api/manad/${MANAD}`, {
    cookie: berits,
    body: { kind: 'expense', name: 'Gymkort', amountSek: '450', category: beritsKategori.key }
  });
  assert.equal(egen.res.statusCode, 201, egen.res.text);
});

test('(KA4) två samtidiga POST ger två kategorier, 20 omgångar', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  for (let omgang = 0; omgang < 20; omgang += 1) {
    const [a, b] = await Promise.all([
      call('POST', '/api/kategorier', { cookie, body: { ...NY_KATEGORI, name: `A ${omgang}` } }),
      call('POST', '/api/kategorier', { cookie, body: { ...NY_KATEGORI, name: `B ${omgang}` } })
    ]);
    assert.equal(a.res.statusCode, 201, `omgång ${omgang}: ${a.res.text}`);
    assert.equal(b.res.statusCode, 201, `omgång ${omgang}: ${b.res.text}`);
    assert.notEqual(a.res.body.category.key, b.res.body.category.key);
    assert.equal(await antal(db, 'categories'), 2 * (omgang + 1), `omgång ${omgang}`);
  }
  const lista = (await call('GET', '/api/kategorier', { cookie })).res.body.categories;
  assert.equal(lista.length, 26 + 40);
});

test('(KA5) kategorin prövas mot postens slag och mot taket, och en dold kategori godtas', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();

  const inkomst = await call('POST', `/api/manad/${MANAD}`, {
    cookie,
    body: { kind: 'income', name: 'Elräkning', amountSek: '900', category: 'electricity' }
  });
  assert.equal(inkomst.res.statusCode, 400);
  assert.deepEqual(inkomst.res.body, {
    error: 'Kategorin passar inte för den här sortens post.',
    fieldErrors: [{ field: 'category', message: 'Kategorin passar inte för den här sortens post.' }]
  });

  const sparmal = await call('POST', `/api/mallar/${MANAD}`, {
    cookie,
    body: { kind: 'saving', name: 'Resa', amountSek: '500', category: 'goals', interval: 'monthly' }
  });
  assert.equal(sparmal.res.statusCode, 400);
  assert.equal(sparmal.res.body.error, 'Sparande till ett sparmål läggs in som en insättning på sparmålet.');

  const tak = await call('PUT', `/api/budget/${MANAD}`, { cookie, body: { category: 'salary', amountSek: '500' } });
  assert.equal(tak.res.statusCode, 400);
  assert.deepEqual(tak.res.body, {
    error: 'Budgettak kan bara sättas på en utgiftskategori.',
    fieldErrors: [{ field: 'category', message: 'Budgettak kan bara sättas på en utgiftskategori.' }]
  });

  // Ändringsvägarna prövar samma regel.
  const skapad = (await call('POST', `/api/manad/${MANAD}`, {
    cookie,
    body: { kind: 'expense', name: 'El', amountSek: '900', category: 'electricity' }
  })).res.body.item;
  const ändrad = await call('PUT', `/api/poster/${skapad.id}`, {
    cookie,
    body: { kind: 'income', name: 'El', amountSek: '900', category: 'electricity' }
  });
  assert.equal(ändrad.res.statusCode, 400);
  assert.equal(ändrad.res.body.error, 'Kategorin passar inte för den här sortens post.');

  const dold = (await call('POST', '/api/kategorier', { cookie, body: NY_KATEGORI })).res.body.category;
  await prepare(db, 'UPDATE categories SET hidden = 1 WHERE id = ?').run(dold.key);
  const iDold = await call('POST', `/api/manad/${MANAD}`, {
    cookie,
    body: { kind: 'expense', name: 'Gymkort', amountSek: '450', category: dold.key }
  });
  assert.equal(iDold.res.statusCode, 201, iDold.res.text);
  assert.equal(iDold.res.body.item.category, dold.key);
});

// En kod för EPOST, med tokenet och koden som användaren har fått.
async function begärKod(db) {
  let kod = null;
  const { token } = await requestCode(db, {
    email: EPOST,
    password: TEST_PASSWORD,
    now: NU,
    send: async (_, skickad) => {
      kod = skickad;
      return 'sent';
    }
  });
  return { token, code: kod };
}

test('(KA6) det nya kontot får startmånaden ur det inskickade today, i samma transaktion som kontot', async (t) => {
  const { db } = await apiDatabase(t);
  const svar = await confirmRegistration(db, { ...(await begärKod(db)), now: NU, today: '2026-03-31' });
  assert.equal(svar.status, 204);
  assert.deepEqual(
    await prepare(db, 'SELECT from_month, created_at FROM goal_counting_start WHERE user_id = ?').all(await userId(db, EPOST)),
    [{ from_month: '2026-03', created_at: NU }]
  );
});

test('(KA6) confirmRegistration med ett ogiltigt today kastar spärrens text och skriver inget konto', async (t) => {
  const { db } = await apiDatabase(t);
  const uppgifter = await begärKod(db);
  const fall = [['2026-02-30', '"2026-02-30"'], [undefined, '"undefined"'], ['2026-03', '"2026-03"'], [null, '"null"']];
  for (const [today, visat] of fall) {
    await assert.rejects(
      () => confirmRegistration(db, { ...uppgifter, now: NU, today }),
      { name: 'RangeError', message: `confirmRegistration kräver today på formen ÅÅÅÅ-MM-DD, fick ${visat}.` },
      String(today)
    );
  }
  // Utan nyckeln today finns inget förval: spärren slår till med samma text.
  await assert.rejects(
    () => confirmRegistration(db, { ...uppgifter, now: NU }),
    { name: 'RangeError', message: 'confirmRegistration kräver today på formen ÅÅÅÅ-MM-DD, fick "undefined".' }
  );
  assert.equal(await antal(db, 'users'), 0);
  assert.equal(await antal(db, 'goal_counting_start'), 0);
});

test('(KA6) ett nytt konto genom API:t ger 204 och skriver raden i goal_counting_start', async (t) => {
  const { db, call } = await apiDatabase(t);
  for (const namn of ['RESEND_API_KEY', 'RESEND_FROM', 'NODE_ENV']) {
    const tidigare = process.env[namn];
    delete process.env[namn];
    t.after(() => {
      if (tidigare !== undefined) {
        process.env[namn] = tidigare;
      }
    });
  }
  const rader = [];
  const log = t.mock.method(console, 'log', (...delar) => rader.push(delar.join(' ')));
  const begäran = await call('POST', '/api/auth/registrera', { body: { email: EPOST, password: TEST_PASSWORD } });
  log.mock.restore();
  assert.equal(begäran.res.statusCode, 202, begäran.res.text);
  const inledning = `Kod för nytt konto till ${EPOST}: `;
  const code = rader.find((rad) => rad.startsWith(inledning)).slice(inledning.length);
  const { res } = await call('POST', '/api/auth/bekrafta', { body: { token: begäran.res.body.token, code } });
  assert.equal(res.statusCode, 204, res.text);
  const startrader = await prepare(db, 'SELECT from_month, created_at FROM goal_counting_start WHERE user_id = ?').all(await userId(db, EPOST));
  assert.equal(startrader.length, 1);
  // Månaden kommer ur todayIso() i api.js; testet läser ingen klocka och kräver formen.
  assert.match(startrader[0].from_month, /^[0-9]{4}-[0-9]{2}$/);
  assert.equal(startrader[0].created_at, NU);
});

test('(KA6) ett konto utan startmånad ger 500 med texten countingStartMissing på GET /api/manad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  assert.equal((await call('GET', `/api/manad/${MANAD}`, { cookie })).res.statusCode, 200);
  await prepare(db, 'DELETE FROM goal_counting_start WHERE user_id = ?').run(await userId(db, EPOST));
  const { res } = await call('GET', `/api/manad/${MANAD}`, { cookie });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Sparmålen kunde inte räknas in i månaden. Kontakta den som driftar appen.' });
});

test('(KA7) exporten har varje ny tabell och kolumnen source', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  await call('POST', '/api/kategorier', { cookie, body: NY_KATEGORI });
  await call('POST', `/api/manad/${MANAD}`, { cookie, body: { kind: 'expense', name: 'Mat', amountSek: '100', category: 'groceries' } });
  await prepare(db, "INSERT INTO category_settings (id, user_id, category_key, hidden, name, icon, color, created_at) VALUES ('cs', ?, 'housing', 1, 'Hyra', NULL, NULL, ?)").run(anna, NU);
  await prepare(db, "INSERT INTO migration_log (id, user_id, version, table_name, kind, from_value, to_value, row_count, created_at) VALUES ('ml', ?, 3, 'budgets', NULL, 'other', 'other_variable', 1, ?)").run(anna, NU);
  await prepare(db, "INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at) VALUES ('an', ?, 'other_budget_moved', '2026-11', NULL, ?)").run(anna, NU);
  await prepare(db, "INSERT INTO goals (id, user_id, name, target_ore, target_date, created_at) VALUES ('go', ?, 'Resa', 100000, NULL, ?)").run(anna, NU);
  await prepare(db, "INSERT INTO saving_overlap_dismissals (id, user_id, post_key, goal_id, created_at) VALUES ('sd', ?, 'item:x', 'go', ?)").run(anna, NU);

  const { res } = await call('GET', '/api/mig/export', { cookie });
  assert.equal(res.statusCode, 200, res.text);
  const data = res.body;
  assert.deepEqual(Object.keys(data.month_items[0]), ['id', 'month', 'kind', 'name', 'amount_ore', 'category', 'occurred_on', 'note', 'created_at', 'source', 'is_bill', 'remind_days', 'bill_reference', 'original_due_on']);
  assert.equal(data.month_items[0].source, 'manual');
  assert.deepEqual(data.categories.map((rad) => Object.keys(rad)), [['id', 'type', 'name', 'icon', 'color', 'hidden', 'created_at']]);
  assert.deepEqual(data.category_settings, [{ category_key: 'housing', hidden: 1, name: 'Hyra', icon: null, color: null, created_at: NU }]);
  assert.deepEqual(data.migration_log, [{ version: 3, table_name: 'budgets', kind: null, from_value: 'other', to_value: 'other_variable', row_count: 1, created_at: NU }]);
  assert.deepEqual(data.account_notices, [{ kind: 'other_budget_moved', month: '2026-11', shown_at: null, created_at: NU }]);
  assert.equal(data.goal_counting_start.length, 1);
  assert.deepEqual(Object.keys(data.goal_counting_start[0]), ['from_month', 'created_at']);
  assert.equal(data.goal_counting_start[0].created_at, NU);
  assert.deepEqual(data.saving_overlap_dismissals, [{ post_key: 'item:x', goal_id: 'go', created_at: NU }]);
});

test('(KA3) konto B:s inställningar påverkar inte konto A:s lista', async (t) => {
  const { db, call } = await apiDatabase(t);
  const annas = await loggaIn();
  await loggaIn(ANNAN_EPOST);
  await prepare(db, "INSERT INTO category_settings (id, user_id, category_key, hidden, name, icon, color, created_at) VALUES ('cs-b', ?, 'housing', 1, 'Beritshyra', 'bolt', 'green', ?)").run(await userId(db, ANNAN_EPOST), NU);
  const lista = (await call('GET', '/api/kategorier', { cookie: annas })).res.body.categories;
  assert.deepEqual(lista, resolveCategories([], []));
});

test('POST /api/kategorier ger 500 med lagringens text när skrivningen misslyckas', async (t) => {
  // Fäller borttagningen av try/catch runt addCategory i handleCreateCategory
  // (LARDOMAR.md 2026-11-25). Vägen läser listan i transaktionen före
  // skrivningen, så fall 1 fäller INSERT med en spärr och fall 2 läsningen.
  // Varje fall är ett eget deltest med en egen databas.
  await t.test('POST /api/kategorier ger 500: skrivningen misslyckas', async (t2) => {
    const { db, call } = await apiDatabase(t2);
    const cookie = await loggaIn();
    await exec(db, 'ALTER TABLE categories ADD CONSTRAINT prov_spärr CHECK (name IS NULL)');
    const { res } = await call('POST', '/api/kategorier', { cookie, body: NY_KATEGORI });
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { error: DATABASE_MESSAGES.constraintFailed });
    assert.equal(await antal(db, 'categories'), 0);
  });
  await t.test('POST /api/kategorier ger 500: läsningen i transaktionen misslyckas', async (t2) => {
    const { db, call } = await apiDatabase(t2);
    const cookie = await loggaIn();
    await exec(db, 'DROP TABLE category_settings');
    const { res } = await call('POST', '/api/kategorier', { cookie, body: NY_KATEGORI });
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { error: DATABASE_MESSAGES.readFailed });
  });
});

test('vägarna som validerar en kategori ger 500 när kategorilistan inte går att läsa, och skriver inget', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const post = (await call('POST', `/api/manad/${MANAD}`, { cookie, body: { kind: 'expense', name: 'Mat', amountSek: '100', category: 'groceries' } })).res.body.item;
  const mall = (await call('POST', `/api/mallar/${MANAD}`, { cookie, body: { kind: 'expense', name: 'Hyra', amountSek: '100', category: 'housing', interval: 'monthly' } })).res.body.template;
  const före = [await antal(db, 'month_items'), await antal(db, 'templates'), await antal(db, 'budgets')];
  await exec(db, 'DROP TABLE category_settings');
  const anrop = [
    ['POST', `/api/manad/${MANAD}`, { kind: 'expense', name: 'Mat', amountSek: '100', category: 'groceries' }],
    ['PUT', `/api/poster/${post.id}`, { kind: 'expense', name: 'Mat', amountSek: '200', category: 'groceries' }],
    ['POST', `/api/mallar/${MANAD}`, { kind: 'expense', name: 'Hyra', amountSek: '100', category: 'housing', interval: 'monthly' }],
    ['PUT', `/api/mallar/${mall.seriesId}/${MANAD}`, { kind: 'expense', name: 'Hyra', amountSek: '200', category: 'housing', interval: 'monthly' }],
    ['PUT', `/api/budget/${MANAD}`, { category: 'housing', amountSek: '100' }],
    ['GET', `/api/rapport/${MANAD}/3/csv`, undefined]
  ];
  for (const [method, vag, body] of anrop) {
    const { res } = await call(method, vag, { cookie, body });
    assert.equal(res.statusCode, 500, `${method} ${vag}`);
    assert.deepEqual(res.body, { error: DATABASE_MESSAGES.readFailed }, `${method} ${vag}`);
  }
  assert.deepEqual([await antal(db, 'month_items'), await antal(db, 'templates'), await antal(db, 'budgets')], före);
});

test('GET /api/kategorier läser kontots inställningar och egna kategorier, också dolda', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  await prepare(db, "INSERT INTO category_settings (id, user_id, category_key, hidden, name, icon, color, created_at) VALUES ('cs-1', ?, 'housing', 1, 'Hyra', 'bolt', NULL, ?)").run(anna, NU);
  await prepare(db, "INSERT INTO categories (id, user_id, type, name, icon, color, hidden, created_at) VALUES ('egen-1', ?, 'fixed', 'Gym', 'ticket', 'teal', 1, ?)").run(anna, NU);
  const lista = (await call('GET', '/api/kategorier', { cookie })).res.body.categories;
  assert.deepEqual(lista, resolveCategories(
    [{ key: 'housing', hidden: true, name: 'Hyra', icon: 'bolt', color: null }],
    [{ id: 'egen-1', type: 'fixed', name: 'Gym', icon: 'ticket', color: 'teal', hidden: true }]
  ));
  assert.equal(lista.find((kategori) => kategori.key === 'housing').hidden, true);
  assert.equal(lista.find((kategori) => kategori.key === 'egen-1').hidden, true);
});

// tests/category-api.test.js, paket 7-delen: (KI1)-(KI11) och (KI14)-(KI18) i
// ARKITEKTUR.md del 13, spec delsteg 1.

const IDAG = '2026-11-20';
const GYM = Object.freeze({ name: 'Gym', type: 'variable', icon: 'ticket', color: 'teal' });
const ÄNDRA_FORM = 'Ange vad som ska ändras: namn, ikon, färg eller om kategorin är dold.';
const VÄLJ_MÅL = 'Välj vart posterna ska flyttas.';
const FINNS_INTE = 'Kategorin finns inte.';
const STANDARD_BORT = 'Standardkategorier kan inte tas bort, bara döljas.';
const VARKEN_BORT_ELLER_DOLD = 'Den här kategorin kan varken tas bort eller döljas.';

async function egen(call, cookie, fields = {}) {
  const { res } = await call('POST', '/api/kategorier', { cookie, body: { ...GYM, ...fields } });
  assert.equal(res.statusCode, 201, res.text);
  return res.body.category.key;
}

async function enPost(call, cookie, month, category, amountSek = '100', kind = 'expense') {
  const { res } = await call('POST', `/api/manad/${month}`, { cookie, body: { kind, name: `Post ${category}`, amountSek, category } });
  assert.equal(res.statusCode, 201, res.text);
  return res.body.item;
}

async function enMall(call, cookie, month, category, amountSek = '200', kind = 'expense') {
  const { res } = await call('POST', `/api/mallar/${month}`, {
    cookie,
    body: { kind, name: `Mall ${category}`, amountSek, category, interval: 'monthly' }
  });
  assert.equal(res.statusCode, 201, res.text);
  return res.body.template;
}

async function ettTak(call, cookie, month, category, amountSek) {
  const { res } = await call('PUT', `/api/budget/${month}`, { cookie, body: { category, amountSek } });
  assert.equal(res.statusCode < 300, true, res.text);
}

const TABELLER = Object.freeze(['month_items', 'templates', 'budgets', 'categories', 'category_settings']);

async function allaRader(db) {
  const ut = {};
  for (const tabell of TABELLER) {
    ut[tabell] = await prepare(db, `SELECT * FROM ${tabell} ORDER BY id`).all();
  }
  return ut;
}

async function inställning(db, key) {
  return await prepare(db, 'SELECT id, category_key, hidden, name, icon, color, created_at FROM category_settings WHERE category_key = ?').get(key);
}

async function tak(db, userId) {
  return await prepare(db, 'SELECT month, category, amount_ore FROM budgets WHERE user_id = ? ORDER BY month, category').all(userId);
}

test('(KI1) PUT byter namn, ikon och färg på en standardkategori och en egen, och nyckeln är oförändrad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  const elPost = await enPost(call, cookie, MANAD, 'electricity');
  const gymPost = await enPost(call, cookie, MANAD, gym);

  const el = await call('PUT', '/api/kategorier/electricity', { cookie, body: { name: 'Elen', icon: 'house', color: 'blue' } });
  assert.equal(el.res.statusCode, 200, el.res.text);
  assert.deepEqual(el.res.body, {
    category: { key: 'electricity', type: 'fixed', name: 'Elen', icon: 'house', color: 'blue', standard: true, reserve: false, hidden: false }
  });
  const rad = await inställning(db, 'electricity');
  assert.deepEqual({ ...rad, id: undefined }, {
    id: undefined, category_key: 'electricity', hidden: 0, name: 'Elen', icon: 'house', color: 'blue', created_at: NU
  });

  const egenSvar = await call('PUT', `/api/kategorier/${gym}`, { cookie, body: { name: 'Träning', icon: 'bolt', color: 'amber' } });
  assert.equal(egenSvar.res.statusCode, 200, egenSvar.res.text);
  assert.deepEqual(egenSvar.res.body, {
    category: { key: gym, type: 'variable', name: 'Träning', icon: 'bolt', color: 'amber', standard: false, reserve: false, hidden: false }
  });
  assert.deepEqual(await prepare(db, 'SELECT id, name, icon, color, hidden FROM categories').all(), [
    { id: gym, name: 'Träning', icon: 'bolt', color: 'amber', hidden: 0 }
  ]);

  const poster = await prepare(db, 'SELECT id, category FROM month_items ORDER BY category').all();
  assert.deepEqual(poster, [
    { id: gymPost.id, category: gym },
    { id: elPost.id, category: 'electricity' }
  ].sort((a, b) => (a.category < b.category ? -1 : 1)));
});

test('(KI2) PUT med standardvärdet sparar NULL för namn, ikon och färg var för sig', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();

  const fall = [
    [{ name: 'El' }, 'name', null],
    [{ name: '  El  ' }, 'name', null],
    [{ name: 'Elen' }, 'name', 'Elen'],
    [{ icon: 'bolt' }, 'icon', null],
    [{ icon: 'house' }, 'icon', 'house'],
    [{ color: 'amber' }, 'color', null],
    [{ color: 'blue' }, 'color', 'blue']
  ];
  for (const [body, kolumn, väntat] of fall) {
    const { res } = await call('PUT', '/api/kategorier/electricity', { cookie, body });
    assert.equal(res.statusCode, 200, `${JSON.stringify(body)}: ${res.text}`);
    assert.equal((await inställning(db, 'electricity'))[kolumn], väntat, JSON.stringify(body));
  }
  // Med standardvärdet visas standardvärdet.
  await call('PUT', '/api/kategorier/electricity', { cookie, body: { name: 'El', icon: 'bolt', color: 'amber' } });
  assert.deepEqual(
    { ...(await inställning(db, 'electricity')), id: undefined, created_at: undefined },
    { id: undefined, category_key: 'electricity', hidden: 0, name: null, icon: null, color: null, created_at: undefined }
  );
});

test('(KI14) en ändring rör bara sina egna kolumner, och id och created_at står kvar', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  const { handleApiRequest } = await import('../src/server/api.js');
  const SENARE = '2026-11-25T08:00:00.000Z';
  async function putSenare(pathname, body) {
    const res = new MockResponse();
    await handleApiRequest(makeRequest('PUT', JSON.stringify(body), { cookie }), res, pathname, SENARE);
    return res;
  }

  assert.equal((await call('PUT', '/api/kategorier/electricity', { cookie, body: { name: 'Elen' } })).res.statusCode, 200);
  const första = await inställning(db, 'electricity');
  assert.equal((await putSenare('/api/kategorier/electricity', { hidden: true })).statusCode, 200);
  assert.deepEqual(await inställning(db, 'electricity'), {
    id: första.id, category_key: 'electricity', hidden: 1, name: 'Elen', icon: null, color: null, created_at: NU
  });

  assert.equal((await call('PUT', `/api/kategorier/${gym}`, { cookie, body: { name: 'Träning' } })).res.statusCode, 200);
  assert.equal((await putSenare(`/api/kategorier/${gym}`, { hidden: true })).statusCode, 200);
  assert.deepEqual(await prepare(db, 'SELECT id, type, name, icon, color, hidden, created_at FROM categories').all(), [
    { id: gym, type: 'variable', name: 'Träning', icon: 'ticket', color: 'teal', hidden: 1, created_at: NU }
  ]);
});

test('(KI3) en dold kategori räknas som förut i månaden, taket, rapporten och CSV:n', async (t) => {
  const { call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  const månader = ['2026-09', '2026-10', '2026-11'];
  for (const month of månader) {
    await enPost(call, cookie, month, 'groceries', '150');
    await enPost(call, cookie, month, gym, '250');
    await ettTak(call, cookie, month, 'groceries', '500');
    await ettTak(call, cookie, month, gym, '400');
  }

  async function läge() {
    const ut = [];
    for (const month of månader) {
      const manad = (await call('GET', `/api/manad/${month}`, { cookie })).res;
      assert.equal(manad.statusCode, 200, manad.text);
      ut.push({ month, items: manad.body.items, totals: manad.body.totals, budgets: manad.body.budgets });
    }
    const rapport = (await call('GET', '/api/rapport/2026-11/3', { cookie })).res;
    assert.equal(rapport.statusCode, 200, rapport.text);
    const csv = (await call('GET', '/api/rapport/2026-11/3/csv', { cookie })).res;
    assert.equal(csv.statusCode, 200, csv.text);
    return { ut, rapport: rapport.body, csv: csv.text };
  }

  const före = await läge();
  for (const månad of före.ut) {
    assert.deepEqual(månad.items.map((item) => item.category).sort(), [gym, 'groceries'].sort(), månad.month);
    assert.deepEqual(månad.budgets.map((line) => line.category), ['groceries', gym], månad.month);
  }
  assert.deepEqual(före.rapport.rows.map((row) => row.category).filter((key) => key === gym || key === 'groceries'), ['groceries', gym]);
  assert.equal(före.csv.includes('Gym'), true);
  assert.equal(före.csv.includes('Mat & dagligvaror'), true);

  for (const key of ['groceries', gym]) {
    const { res } = await call('PUT', `/api/kategorier/${key}`, { cookie, body: { hidden: true } });
    assert.equal(res.statusCode, 200, res.text);
    assert.equal(res.body.category.hidden, true);
  }
  assert.deepEqual(await läge(), före);

  for (const key of ['groceries', gym]) {
    const { res } = await call('PUT', `/api/kategorier/${key}`, { cookie, body: { hidden: false } });
    assert.equal(res.statusCode, 200, res.text);
    assert.equal(res.body.category.hidden, false);
  }
  assert.deepEqual(await läge(), före);
});

test('(KI4) en reservkategori kan inte döljas, och en standardkategori kan inte tas bort', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  await enPost(call, cookie, MANAD, 'electricity');
  const före = await allaRader(db);

  const dölj = await call('PUT', '/api/kategorier/other_variable', { cookie, body: { hidden: true } });
  assert.equal(dölj.res.statusCode, 400);
  const RESERV = 'Den här kategorin används när ingen annan passar och kan inte döljas.';
  assert.deepEqual(dölj.res.body, { error: RESERV, fieldErrors: [{ field: 'hidden', message: RESERV }] });

  for (const key of ['other_variable', 'electricity']) {
    const väntat = key === 'other_variable' ? VARKEN_BORT_ELLER_DOLD : STANDARD_BORT;
    const { res } = await call('DELETE', `/api/kategorier/${key}`, { cookie, body: { target: 'other_fixed' } });
    assert.equal(res.statusCode, 400, key);
    assert.deepEqual(res.body, { error: väntat }, key);
    const utan = await call('DELETE', `/api/kategorier/${key}`, { cookie, body: {} });
    assert.equal(utan.res.statusCode, 400, key);
    assert.deepEqual(utan.res.body, { error: väntat }, key);
  }
  assert.deepEqual(await allaRader(db), före);
});

test('(KI5) en egen kategori med poster kräver ett giltigt mål, rad 1 till 6, och rör ingen rad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);
  const beritsKategori = await egen(call, berits);
  const gym = await egen(call, cookie);
  const spar = await egen(call, cookie, { name: 'Resekassa', type: 'savings', icon: 'piggy-bank' });
  const bara = await egen(call, cookie, { name: 'Bara mall' });
  await enPost(call, cookie, MANAD, gym);
  await enPost(call, cookie, MANAD, spar, '100', 'saving');
  await enMall(call, cookie, MANAD, bara);
  assert.equal((await call('PUT', '/api/kategorier/groceries', { cookie, body: { hidden: true } })).res.statusCode, 200);
  const före = await allaRader(db);

  const fall = [
    [gym, {}, VÄLJ_MÅL],
    [gym, { target: null }, VÄLJ_MÅL],
    [gym, { target: '' }, VÄLJ_MÅL],
    [bara, {}, VÄLJ_MÅL],
    [gym, { target: beritsKategori }, 'Välj en kategori att flytta till.'],
    [gym, { target: 42 }, 'Välj en kategori att flytta till.'],
    // Ett mål som inte är en sträng låses inte (det kan inte vara en rad i
    // categories) och ger rad 2, inte ett databasfel.
    [gym, { target: true }, 'Välj en kategori att flytta till.'],
    [gym, { target: {} }, 'Välj en kategori att flytta till.'],
    [gym, { target: [] }, 'Välj en kategori att flytta till.'],
    [gym, { target: gym }, 'Välj en annan kategori än den som tas bort.'],
    [gym, { target: 'electricity' }, 'Posterna kan bara flyttas till en kategori av samma typ.'],
    [spar, { target: 'goals' }, 'Poster kan inte flyttas till Sparmål.'],
    [gym, { target: 'groceries' }, 'Posterna kan inte flyttas till en dold kategori.']
  ];
  for (const [key, body, message] of fall) {
    const { res } = await call('DELETE', `/api/kategorier/${key}`, { cookie, body });
    assert.equal(res.statusCode, 400, `${key} ${JSON.stringify(body)}: ${res.text}`);
    assert.deepEqual(res.body, { error: message, fieldErrors: [{ field: 'target', message }] }, `${key} ${JSON.stringify(body)}`);
  }
  assert.deepEqual(await allaRader(db), före);
});

test('(KI6) DELETE med mål flyttar varje post och mallversion, och summorna är oförändrade', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  await enPost(call, cookie, '2026-10', gym, '120');
  await enPost(call, cookie, '2026-11', gym, '130');
  const mall = await enMall(call, cookie, '2026-10', gym, '300');
  const ändrad = await call('PUT', `/api/mallar/${mall.seriesId}/2026-12`, {
    cookie,
    body: { kind: 'expense', name: 'Mall', amountSek: '350', category: gym, interval: 'monthly' }
  });
  assert.equal(ändrad.res.statusCode, 200, ändrad.res.text);
  assert.equal(await antal(db, 'templates'), 2);

  async function summor() {
    const ut = [];
    for (const month of ['2026-10', '2026-11', '2026-12']) {
      const { body } = (await call('GET', `/api/manad/${month}`, { cookie })).res;
      ut.push({ month, antal: body.items.length, totals: body.totals });
    }
    return ut;
  }
  const före = await summor();

  const { res } = await call('DELETE', `/api/kategorier/${gym}`, { cookie, body: { target: 'other_variable' } });
  assert.equal(res.statusCode, 200, res.text);
  assert.deepEqual(res.body, { budgetNotice: null });
  assert.deepEqual(await prepare(db, 'SELECT DISTINCT category FROM month_items').all(), [{ category: 'other_variable' }]);
  assert.deepEqual(await prepare(db, 'SELECT DISTINCT category FROM templates').all(), [{ category: 'other_variable' }]);
  assert.equal(await antal(db, 'month_items'), 2);
  assert.equal(await antal(db, 'categories'), 0);
  const lista = (await call('GET', '/api/kategorier', { cookie })).res.body.categories;
  assert.equal(lista.some((kategori) => kategori.key === gym), false);
  assert.deepEqual(await summor(), före);
});

test('(KI6) ett fel i sista steget rullar tillbaka hela borttagningen och ger 500', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  await enPost(call, cookie, '2026-10', gym);
  await enMall(call, cookie, '2026-10', gym);
  await ettTak(call, cookie, '2026-10', gym, '400');
  await ettTak(call, cookie, '2026-11', gym, '400');
  await ettTak(call, cookie, '2026-11', 'other_variable', '900');
  await exec(db, 'CREATE TABLE prov_spärr (id TEXT REFERENCES categories(id))');
  await prepare(db, 'INSERT INTO prov_spärr VALUES (?)').run(gym);
  const före = await allaRader(db);

  const { res } = await call('DELETE', `/api/kategorier/${gym}`, { cookie, body: { target: 'other_variable' } });
  assert.equal(res.statusCode, 500, res.text);
  assert.deepEqual(res.body, { error: DATABASE_MESSAGES.constraintFailed });
  assert.deepEqual(await allaRader(db), före);
});

test('(KI7) taken flyttas där målet saknar tak och tas bort där målet har ett', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  const gym = await egen(call, cookie);
  await enPost(call, cookie, '2026-10', gym);
  await ettTak(call, cookie, '2026-10', gym, '400');
  await ettTak(call, cookie, '2026-12', gym, '450');
  await ettTak(call, cookie, '2026-12', 'other_variable', '900');

  const svar = await removeCategory(anna, gym, 'other_variable', IDAG, { db });
  assert.deepEqual(svar, { status: 'removed', budgetNotice: null });
  assert.deepEqual(await tak(db, anna), [
    { month: '2026-10', category: 'other_variable', amount_ore: 40000 },
    { month: '2026-12', category: 'other_variable', amount_ore: 90000 }
  ]);
});

test('(KI7) ett tak utan poster kräver mål, och en kategori utan poster och tak tas bort utan mål', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const medTak = await egen(call, cookie, { name: 'Med tak' });
  await ettTak(call, cookie, '2026-10', medTak, '400');
  const före = await allaRader(db);
  const krav = await call('DELETE', `/api/kategorier/${medTak}`, { cookie, body: {} });
  assert.equal(krav.res.statusCode, 400, krav.res.text);
  assert.deepEqual(krav.res.body, { error: VÄLJ_MÅL, fieldErrors: [{ field: 'target', message: VÄLJ_MÅL }] });
  assert.deepEqual(await allaRader(db), före);

  for (const body of [{}, { target: 'finns-inte' }]) {
    const tom = await egen(call, cookie, { name: 'Tom' });
    const { res } = await call('DELETE', `/api/kategorier/${tom}`, { cookie, body });
    assert.equal(res.statusCode, 200, `${JSON.stringify(body)}: ${res.text}`);
    assert.deepEqual(res.body, { budgetNotice: null });
    assert.equal((await prepare(db, 'SELECT COUNT(*) AS antal FROM categories WHERE id = ?').get(tom)).antal, 0);
  }
});

test('(KI8) texten om budgettaket gäller bara en konflikt i innevarande månad, med den månadens tak', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  assert.equal((await call('PUT', '/api/kategorier/other_variable', { cookie, body: { name: 'Övrigt' } })).res.statusCode, 200);

  // Konflikt i en annan månad (skriven först) och i innevarande månad, med olika tak för målet.
  const gym = await egen(call, cookie);
  await ettTak(call, cookie, '2026-12', 'other_variable', '2000');
  await ettTak(call, cookie, '2026-12', gym, '300');
  await ettTak(call, cookie, '2026-11', 'other_variable', '1500');
  await ettTak(call, cookie, '2026-11', gym, '400');
  const svar = await removeCategory(anna, gym, 'other_variable', IDAG, { db });
  assert.deepEqual(svar, {
    status: 'removed',
    budgetNotice: 'Budgettaket för Gym togs bort. Övrigt behåller sitt tak på 1\u00a0500,00\u00a0kr.'
  });

  // Konflikt bara i en annan månad: ingen text.
  // Målet har tak i innevarande månad, men den borttagna har inget där.
  const gym2 = await egen(call, cookie);
  await ettTak(call, cookie, '2026-12', gym2, '300');
  await ettTak(call, cookie, '2026-10', gym2, '250');
  assert.deepEqual(await removeCategory(anna, gym2, 'other_variable', IDAG, { db }), { status: 'removed', budgetNotice: null });
  assert.deepEqual(await tak(db, anna), [
    { month: '2026-10', category: 'other_variable', amount_ore: 25000 },
    { month: '2026-11', category: 'other_variable', amount_ore: 150000 },
    { month: '2026-12', category: 'other_variable', amount_ore: 200000 }
  ]);
});

test('(KI9) två samtidiga DELETE som flyttar till varandra, 20 omgångar', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  for (let omgång = 0; omgång < 20; omgång += 1) {
    const a = await egen(call, cookie, { name: `A ${omgång}` });
    const b = await egen(call, cookie, { name: `B ${omgång}` });
    await enPost(call, cookie, MANAD, a);
    await enPost(call, cookie, MANAD, b);
    await ettTak(call, cookie, MANAD, a, '100');
    const [ettAnrop, ettAnnat] = await Promise.all([
      call('DELETE', `/api/kategorier/${a}`, { cookie, body: { target: b } }),
      call('DELETE', `/api/kategorier/${b}`, { cookie, body: { target: a } })
    ]);
    const statusar = [ettAnrop.res.statusCode, ettAnnat.res.statusCode].sort();
    assert.deepEqual(statusar, [200, 400], `omgång ${omgång}`);
    const fel = [ettAnrop, ettAnnat].find((svar) => svar.res.statusCode === 400).res.body;
    const MÅL_BORTA = 'Välj en kategori att flytta till.';
    assert.deepEqual(fel, { error: MÅL_BORTA, fieldErrors: [{ field: 'target', message: MÅL_BORTA }] }, `omgång ${omgång}`);
    const nycklar = (await call('GET', '/api/kategorier', { cookie })).res.body.categories.map((kategori) => kategori.key);
    const använda = [
      ...(await prepare(db, 'SELECT category FROM month_items WHERE user_id = ?').all(anna)),
      ...(await prepare(db, 'SELECT category FROM budgets WHERE user_id = ?').all(anna))
    ];
    for (const { category } of använda) {
      assert.equal(nycklar.includes(category), true, `omgång ${omgång}: ${category}`);
    }
  }
});

test('(KI10) GET /api/kategorier har usage per kategori och konto, med månaderna i stigande ordning', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);
  const gym = await egen(call, cookie);
  const dold = await egen(call, cookie, { name: 'Dold' });
  assert.equal((await call('PUT', `/api/kategorier/${dold}`, { cookie, body: { hidden: true } })).res.statusCode, 200);
  const mall = await enMall(call, cookie, '2026-10', gym);
  const ändrad = await call('PUT', `/api/mallar/${mall.seriesId}/2026-12`, {
    cookie,
    body: { kind: 'expense', name: 'Mall', amountSek: '250', category: gym, interval: 'monthly' }
  });
  assert.equal(ändrad.res.statusCode, 200, ändrad.res.text);
  await enPost(call, cookie, '2026-11', gym);
  await ettTak(call, cookie, '2026-12', gym, '400');
  await ettTak(call, cookie, '2026-10', gym, '400');
  // Konto B i samma standardnyckel som konto A använder.
  await enPost(call, cookie, '2026-11', 'groceries');
  await enPost(call, berits, '2026-11', 'groceries');
  await enMall(call, berits, '2026-11', 'groceries');
  await ettTak(call, berits, '2026-11', 'groceries', '100');
  // Rader med en nyckel som inte finns i listan räknas inte.
  const anna = await userId(db, EPOST);
  await prepare(db, "INSERT INTO month_items (id, user_id, month, kind, name, amount_ore, category, created_at) VALUES ('mi-x', ?, '2026-11', 'expense', 'X', 100, 'borttagen-nyckel', ?)").run(anna, NU);
  await prepare(db, "INSERT INTO templates (id, user_id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month, created_at) VALUES ('t-x', ?, 's-x', 'expense', 'X', 100, 'borttagen-nyckel', 'monthly', '2026-11-01', '2026-11', NULL, ?)").run(anna, NU);
  await prepare(db, "INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at) VALUES ('b-x', ?, '2026-11', 'borttagen-nyckel', 100, ?)").run(anna, NU);

  const { res } = await call('GET', '/api/kategorier', { cookie });
  assert.equal(res.statusCode, 200, res.text);
  const { categories, usage } = res.body;
  assert.deepEqual(Object.keys(usage).sort(), categories.map((kategori) => kategori.key).sort());
  assert.deepEqual(usage[gym], { posts: 2, budgetMonths: ['2026-10', '2026-12'] });
  assert.deepEqual(usage.groceries, { posts: 1, budgetMonths: [] });
  assert.deepEqual(usage[dold], { posts: 0, budgetMonths: [] });
  assert.deepEqual(usage.electricity, { posts: 0, budgetMonths: [] });

  await exec(db, 'DROP TABLE budgets');
  const fel = await call('GET', '/api/kategorier', { cookie });
  assert.equal(fel.res.statusCode, 500);
  assert.deepEqual(fel.res.body, { error: DATABASE_MESSAGES.readFailed });
});

test('(KI11) PUT och DELETE på en annan användares nyckel och på finns-inte ger 404 och rör ingen rad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);
  const beritsKategori = await egen(call, berits);
  await enPost(call, berits, MANAD, beritsKategori);
  const före = await allaRader(db);
  for (const key of [beritsKategori, 'finns-inte']) {
    const put = await call('PUT', `/api/kategorier/${key}`, { cookie, body: { name: 'Stulen' } });
    assert.equal(put.res.statusCode, 404, key);
    assert.deepEqual(put.res.body, { error: FINNS_INTE }, key);
    const del = await call('DELETE', `/api/kategorier/${key}`, { cookie, body: { target: 'other_variable' } });
    assert.equal(del.res.statusCode, 404, key);
    assert.deepEqual(del.res.body, { error: FINNS_INTE }, key);
  }
  assert.deepEqual(await allaRader(db), före);
});

test('(KI15) PUT med ogiltig kropp ger 400 och rör ingen rad, och listan prövas före formen', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);
  const beritsKategori = await egen(call, berits);
  const före = await allaRader(db);

  for (const rawBody of ['{}', 'null', JSON.stringify({ name: 'El', type: 'income' })]) {
    const { res } = await call('PUT', '/api/kategorier/electricity', { cookie, rawBody });
    assert.equal(res.statusCode, 400, rawBody);
    assert.deepEqual(res.body, { error: ÄNDRA_FORM, fieldErrors: [{ field: 'change', message: ÄNDRA_FORM }] }, rawBody);
  }
  const två = await call('PUT', '/api/kategorier/electricity', { cookie, body: { name: '', color: 'rosa' } });
  assert.equal(två.res.statusCode, 400);
  assert.deepEqual(två.res.body, {
    error: 'Kategorin måste ha ett namn.',
    fieldErrors: [
      { field: 'name', message: 'Kategorin måste ha ett namn.' },
      { field: 'color', message: 'Välj en färg i listan.' }
    ]
  });
  const trasig = await call('PUT', '/api/kategorier/electricity', { cookie, rawBody: '{' });
  assert.equal(trasig.res.statusCode, 400);
  assert.deepEqual(trasig.res.body, { error: UNPARSABLE });
  const annans = await call('PUT', `/api/kategorier/${beritsKategori}`, { cookie, body: {} });
  assert.equal(annans.res.statusCode, 404);
  assert.deepEqual(annans.res.body, { error: FINNS_INTE });
  assert.deepEqual(await allaRader(db), före);
});

test('(KI16) DELETE med en kropp som inte är ett objekt med bara target ger 400 och rör ingen rad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  await enPost(call, cookie, MANAD, gym);
  const före = await allaRader(db);
  for (const rawBody of ['[]', 'null', '"x"', '', '{', JSON.stringify({ target: 'other_variable', extra: 1 })]) {
    const { res } = await call('DELETE', `/api/kategorier/${gym}`, { cookie, rawBody });
    assert.equal(res.statusCode, 400, JSON.stringify(rawBody));
    assert.deepEqual(res.body, { error: UNPARSABLE }, JSON.stringify(rawBody));
  }
  assert.deepEqual(await allaRader(db), före);
  const { res } = await call('DELETE', `/api/kategorier/${gym}`, { cookie, body: { target: 'other_variable' } });
  assert.equal(res.statusCode, 200, res.text);
});

test('(KI17) vägen: 401 utan session, 405 för andra metoder, och ett segment med / matchar inte', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const gym = await egen(call, cookie);
  const före = await allaRader(db);

  const put = await call('PUT', `/api/kategorier/${gym}`, { body: { name: 'Ny' } });
  assert.equal(put.res.statusCode, 401);
  assert.deepEqual(put.res.body, { error: NOT_LOGGED_IN_MESSAGE });
  const del = await call('DELETE', `/api/kategorier/${gym}`, { body: {} });
  assert.equal(del.res.statusCode, 401);
  assert.deepEqual(del.res.body, { error: NOT_LOGGED_IN_MESSAGE });

  for (const method of ['GET', 'POST', 'PATCH', 'HEAD']) {
    const { res } = await call(method, '/api/kategorier/other_variable', { cookie, body: {} });
    assert.equal(res.statusCode, 405, method);
    assert.deepEqual(res.body, { error: FEL_METOD }, method);
  }

  const okänd = await call('PUT', '/api/finnsinte', { cookie, body: { name: 'Ny' } });
  for (const pathname of [`/api/kategorier/${gym}/b`, '/api/kategorier/']) {
    const { handled, res } = await call('PUT', pathname, { cookie, body: { name: 'Ny' } });
    assert.equal(handled, okänd.handled, pathname);
    assert.equal(res.statusCode, okänd.res.statusCode, pathname);
    assert.deepEqual(res.body, okänd.res.body, pathname);
  }
  assert.deepEqual(await allaRader(db), före);
});

test('(KI18) spärren för today i removeCategory, DELETE genom HTTP-vägen och ett skrivfel i PUT', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  const gym = await egen(call, cookie);
  await enPost(call, cookie, MANAD, gym);
  const före = await allaRader(db);
  const fall = [['2026-02-30', '"2026-02-30"'], [undefined, '"undefined"'], ['2026-03', '"2026-03"'], [null, '"null"']];
  for (const [today, visat] of fall) {
    await assert.rejects(
      () => removeCategory(anna, gym, 'other_variable', today, { db }),
      { name: 'RangeError', message: `removeCategory kräver today på formen ÅÅÅÅ-MM-DD, fick ${visat}.` },
      String(today)
    );
  }
  assert.deepEqual(await allaRader(db), före);

  const oanvänd = await egen(call, cookie, { name: 'Oanvänd' });
  const { res } = await call('DELETE', `/api/kategorier/${oanvänd}`, { cookie, body: {} });
  assert.equal(res.statusCode, 200, res.text);
  assert.deepEqual(res.body, { budgetNotice: null });

  await exec(db, 'ALTER TABLE category_settings ADD CONSTRAINT prov_spärr CHECK (name IS NULL)');
  const put = await call('PUT', '/api/kategorier/electricity', { cookie, body: { name: 'Elen' } });
  assert.equal(put.res.statusCode, 500);
  assert.deepEqual(put.res.body, { error: DATABASE_MESSAGES.constraintFailed });
  assert.equal(await antal(db, 'category_settings'), 0);
});

// Granskningen av paket 7: tvåkontofallen i (KI1) och (KI7) och
// transaktionen i changeCategory i (KI18).

test('(KI1) två konton ändrar samma standardkategori, och varje konto får en egen rad med ett eget id', async (t) => {
  const { db, call } = await apiDatabase(t);
  const annas = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);
  for (const cookie of [annas, berits]) {
    const { res } = await call('PUT', '/api/kategorier/electricity', { cookie, body: { name: 'Elen' } });
    // Utan eget meddelande, så att ett fel visar jämförelsen av statuskoden.
    assert.equal(res.statusCode, 200);
  }
  const rader = await prepare(db, "SELECT id, user_id, name FROM category_settings WHERE category_key = 'electricity' ORDER BY user_id").all();
  assert.equal(rader.length, 2);
  assert.deepEqual(
    rader.map((rad) => rad.user_id).sort(),
    [await userId(db, EPOST), await userId(db, ANNAN_EPOST)].sort()
  );
  assert.notEqual(rader[0].id, rader[1].id);
  assert.equal(rader.some((rad) => rad.id === 'electricity'), false);
  assert.deepEqual(rader.map((rad) => rad.name), ['Elen', 'Elen']);
});

test('(KI7) en borttagning flyttar kontots eget tak och rör inte ett annat kontos tak på målet', async (t) => {
  const { db, call } = await apiDatabase(t);
  const annas = await loggaIn();
  const berits = await loggaIn(ANNAN_EPOST);
  const anna = await userId(db, EPOST);
  const berit = await userId(db, ANNAN_EPOST);
  const gym = await egen(call, annas);
  await ettTak(call, annas, '2026-10', gym, '400');
  await ettTak(call, berits, '2026-10', 'other_variable', '900');
  const beritsFore = await prepare(db, 'SELECT * FROM budgets WHERE user_id = ? ORDER BY id').all(berit);

  const { res } = await call('DELETE', `/api/kategorier/${gym}`, { cookie: annas, body: { target: 'other_variable' } });
  assert.equal(res.statusCode, 200, res.text);
  assert.deepEqual(res.body, { budgetNotice: null });
  assert.deepEqual(await tak(db, anna), [{ month: '2026-10', category: 'other_variable', amount_ore: 40000 }]);
  assert.deepEqual(await prepare(db, 'SELECT * FROM budgets WHERE user_id = ? ORDER BY id').all(berit), beritsFore);
});

// Den omslutande db i (KI18), enligt ARKITEKTUR.md: efter en skrivning kastar
// nästa anrop av run, och transaction går till den riktiga databasen.
function kastarEfterSkrivning(riktig) {
  let skrivit = false;
  return {
    async run(sql, params) {
      if (skrivit) {
        throw new Error('prov: läsningen efter skrivningen');
      }
      const forsta = sql.trim().split(/\s+/)[0].toUpperCase();
      if (forsta === 'INSERT' || forsta === 'UPDATE') {
        skrivit = true;
      }
      return riktig.run(sql, params);
    },
    transaction(work) {
      return riktig.transaction(work);
    }
  };
}

async function kategoriRader(db) {
  return {
    category_settings: await prepare(db, 'SELECT * FROM category_settings ORDER BY id').all(),
    categories: await prepare(db, 'SELECT * FROM categories ORDER BY id').all()
  };
}

test('(KI18) changeCategory skriver i en transaktion: ett fel efter skrivningen lämnar raderna orörda', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  const gym = await egen(call, cookie);
  const riktig = await db;
  const fore = await kategoriRader(db);
  for (const key of ['electricity', gym]) {
    await assert.rejects(
      () => changeCategory(anna, key, { name: 'Elen' }, { db: kastarEfterSkrivning(riktig), now: NU }),
      (error) => {
        assert.equal(error instanceof DatabaseError, true, String(error));
        assert.equal(error.message, DATABASE_MESSAGES.readFailed);
        return true;
      },
      key
    );
    assert.deepEqual(await kategoriRader(db), fore, key);
  }
});

// tests/category-api.test.js, paket 8-delen: (KV14), (KV17) och (KV18) i
// ARKITEKTUR.md del 13, spec delsteg 1 (beslut 45 och 46).

const SPARMAL_DOLD = 'Den här kategorin visar dina sparmål och insättningar och kan inte döljas.';
const UPPTAGET = (namn) => `Det finns redan en kategori som heter ${namn}.`;

test('(KV14) Sparmål kan inte döljas genom API:t, och ett sparat hidden = 1 läses som synlig', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const fore = await allaRader(db);
  const { res } = await call('PUT', '/api/kategorier/goals', { cookie, body: { hidden: true } });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: SPARMAL_DOLD, fieldErrors: [{ field: 'hidden', message: SPARMAL_DOLD }] });
  assert.deepEqual(await allaRader(db), fore);
  assert.equal((await call('PUT', '/api/kategorier/goals', { cookie, body: { hidden: false } })).res.statusCode, 200);

  const andra = await loggaIn(ANNAN_EPOST);
  await prepare(
    db,
    "INSERT INTO category_settings (id, user_id, category_key, hidden, name, icon, color, created_at) VALUES ('cs-mal', ?, 'goals', 1, NULL, NULL, NULL, ?)"
  ).run(await userId(db, ANNAN_EPOST), NU);
  const lista = (await call('GET', '/api/kategorier', { cookie: andra })).res;
  assert.equal(lista.statusCode, 200);
  assert.equal(lista.body.categories.find((kategori) => kategori.key === 'goals').hidden, false);
  assert.equal((await call('GET', `/api/manad/${MANAD}`, { cookie: andra })).res.statusCode, 200);
});

test('(KV24) en reservkategori och Sparmål kan varken tas bort eller döljas, och en annan standardkategori bara döljas', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  await enPost(call, cookie, MANAD, 'electricity');
  await enPost(call, cookie, MANAD, 'other_variable');
  const före = await allaRader(db);

  const fall = [
    ['other_income', VARKEN_BORT_ELLER_DOLD],
    ['other_fixed', VARKEN_BORT_ELLER_DOLD],
    ['other_variable', VARKEN_BORT_ELLER_DOLD],
    ['other_savings', VARKEN_BORT_ELLER_DOLD],
    ['goals', VARKEN_BORT_ELLER_DOLD],
    ['electricity', STANDARD_BORT],
    ['groceries', STANDARD_BORT]
  ];
  for (const [key, väntat] of fall) {
    for (const body of [{}, { target: 'other_fixed' }]) {
      const { res } = await call('DELETE', `/api/kategorier/${key}`, { cookie, body });
      assert.equal(res.statusCode, 400, `${key} ${JSON.stringify(body)}`);
      assert.deepEqual(res.body, { error: väntat }, `${key} ${JSON.stringify(body)}`);
    }
  }
  assert.deepEqual(await allaRader(db), före);
});

test('(KV17) POST med ett namn som en annan kategori har ger 400 med fältet name och skriver ingen rad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();

  const el = await call('POST', '/api/kategorier', { cookie, body: { ...GYM, name: ' el ', type: 'fixed' } });
  assert.equal(el.res.statusCode, 400);
  assert.deepEqual(el.res.body, { error: UPPTAGET('El'), fieldErrors: [{ field: 'name', message: UPPTAGET('El') }] });
  assert.equal(await antal(db, 'categories'), 0);

  const ovrigt = await call('POST', '/api/kategorier', { cookie, body: { ...GYM, name: 'övrigt', type: 'income' } });
  assert.equal(ovrigt.res.statusCode, 400);
  assert.equal(ovrigt.res.body.error, UPPTAGET('Övrigt'));

  const bastu = await egen(call, cookie, { name: 'Bastu' });
  assert.equal((await call('PUT', `/api/kategorier/${bastu}`, { cookie, body: { hidden: true } })).res.statusCode, 200);
  const dold = await call('POST', '/api/kategorier', { cookie, body: { ...GYM, name: 'bastu' } });
  assert.equal(dold.res.statusCode, 400);
  assert.equal(dold.res.body.error, UPPTAGET('Bastu'));
  assert.equal(await antal(db, 'categories'), 1);

  const typfel = await call('POST', '/api/kategorier', { cookie, body: { ...GYM, name: 'el', type: 'x' } });
  assert.equal(typfel.res.statusCode, 400);
  assert.deepEqual(typfel.res.body.fieldErrors.map((fel) => fel.field), ['type']);

  const berit = await loggaIn(ANNAN_EPOST);
  await egen(call, berit);
  assert.equal((await call('POST', '/api/kategorier', { cookie, body: GYM })).res.statusCode, 201);
});

test('(KV17) två samtidiga POST med samma namn ger ett 201 och ett 400, 20 omgångar', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  for (let omgang = 0; omgang < 20; omgang += 1) {
    const svar = await Promise.all([
      call('POST', '/api/kategorier', { cookie, body: { ...GYM, name: `Dubblett ${omgang}` } }),
      call('POST', '/api/kategorier', { cookie, body: { ...GYM, name: ` dubblett ${omgang} ` } })
    ]);
    const statusar = svar.map(({ res }) => res.statusCode).sort();
    assert.deepEqual(statusar, [201, 400], `omgång ${omgang}`);
    const skapad = svar.find(({ res }) => res.statusCode === 201).res.body.category;
    const avvisad = svar.find(({ res }) => res.statusCode === 400).res.body;
    assert.equal(avvisad.error, UPPTAGET(skapad.name), `omgång ${omgang}`);
    assert.equal(await antal(db, 'categories'), omgang + 1, `omgång ${omgang}`);
  }
});

test('(KV18) PUT med ett namn som en annan kategori har ger 400, och kategorins eget namn godtas', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn();
  const anna = await userId(db, EPOST);
  const gym = await egen(call, cookie);

  const fore = await allaRader(db);
  for (const [namn, upptaget] of [['gym', 'Gym'], ['internet', 'Internet']]) {
    const { res } = await call('PUT', '/api/kategorier/mobile', { cookie, body: { name: namn } });
    assert.equal(res.statusCode, 400, namn);
    assert.deepEqual(res.body, { error: UPPTAGET(upptaget), fieldErrors: [{ field: 'name', message: UPPTAGET(upptaget) }] }, namn);
  }
  assert.deepEqual(await allaRader(db), fore);

  const versaler = await call('PUT', `/api/kategorier/${gym}`, { cookie, body: { name: 'GYM' } });
  assert.equal(versaler.res.statusCode, 200);
  assert.equal(versaler.res.body.category.name, 'GYM');
  assert.equal((await call('PUT', `/api/kategorier/${gym}`, { cookie, body: { name: 'Gym', icon: 'car', color: 'blue' } })).res.statusCode, 200);

  for (const id of ['egen-dubbel-1', 'egen-dubbel-2']) {
    await prepare(
      db,
      "INSERT INTO categories (id, user_id, type, name, icon, color, hidden, created_at) VALUES (?, ?, 'fixed', 'Dubbel', 'house', 'blue', 0, ?)"
    ).run(id, anna, NU);
  }
  assert.equal((await call('PUT', '/api/kategorier/egen-dubbel-1', { cookie, body: { name: 'Dubbel', icon: 'car', color: 'blue' } })).res.statusCode, 200);
  assert.equal((await call('PUT', '/api/kategorier/egen-dubbel-2', { cookie, body: { hidden: true } })).res.statusCode, 200);

  const fargfel = await call('PUT', '/api/kategorier/mobile', { cookie, body: { name: 'el', color: 'rosa' } });
  assert.equal(fargfel.res.statusCode, 400);
  assert.deepEqual(fargfel.res.body.fieldErrors.map((fel) => fel.field), ['color']);

  const berit = await loggaIn(ANNAN_EPOST);
  const beritsGym = await egen(call, berit, { name: 'Simning' });
  assert.equal((await call('PUT', `/api/kategorier/${beritsGym}`, { cookie, body: { name: 'El' } })).res.statusCode, 404);
});

test('(KV18) två samtidiga PUT som döper om till samma namn ger ett 200 och ett 400, 20 omgångar', async (t) => {
  const { call } = await apiDatabase(t);
  const cookie = await loggaIn();
  for (let omgang = 0; omgang < 20; omgang += 1) {
    const forsta = await egen(call, cookie, { name: `X ${omgang}` });
    const andra = await egen(call, cookie, { name: `Y ${omgang}` });
    const svar = await Promise.all([
      call('PUT', `/api/kategorier/${forsta}`, { cookie, body: { name: `Namn ${omgang}` } }),
      call('PUT', `/api/kategorier/${andra}`, { cookie, body: { name: `namn ${omgang}` } })
    ]);
    assert.deepEqual(svar.map(({ res }) => res.statusCode).sort(), [200, 400], `omgång ${omgang}`);
    const bytt = svar.find(({ res }) => res.statusCode === 200).res.body.category;
    assert.equal(svar.find(({ res }) => res.statusCode === 400).res.body.error, UPPTAGET(bytt.name), `omgång ${omgang}`);
  }
});

test('(KV17) addCategory skriver i en transaktion: ett fel efter skrivningen lämnar inga rader', async (t) => {
  const { db, call } = await apiDatabase(t);
  await loggaIn();
  const anna = await userId(db, EPOST);
  const riktig = await db;
  await assert.rejects(
    () => addCategory(anna, { name: 'Gym', type: 'variable', icon: 'ticket', color: 'teal' }, { db: kastarEfterSkrivning(riktig), now: NU }),
    (error) => {
      assert.equal(error instanceof DatabaseError, true, String(error));
      assert.equal(error.message, DATABASE_MESSAGES.readFailed);
      return true;
    }
  );
  assert.equal(await antal(db, 'categories'), 0);
});
