import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { resolveCategories } from '../src/core/category.js';
import { NOT_LOGGED_IN_MESSAGE, register } from '../src/server/auth.js';
import { DATABASE_MESSAGES, closeDatabase, exec, getDatabase } from '../src/server/db.js';
import { prepare } from './helpers/sql.js';

// tests/category-api.test.js, paket 5-delen: (KA1)-(KA7) i ARKITEKTUR.md del 13,
// spec delsteg 1.

const NU = '2026-11-24T10:00:00.000Z';
const IP = '198.51.100.7';
const EPOST = 'anna@example.se';
const ANNAN_EPOST = 'berit@example.se';
const LOSENORD = 'ett-langt-losenord';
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

async function loggaIn(call, email = EPOST) {
  const { res } = await call('POST', '/api/auth/registrera', { body: { email, password: LOSENORD } });
  assert.equal(res.statusCode, 201, res.text);
  return res.cookie;
}

async function userId(db, email) {
  return (await prepare(db, 'SELECT id FROM users WHERE email = ?').get(email)).id;
}

async function antal(db, tabell) {
  return (await prepare(db, `SELECT COUNT(*) AS antal FROM ${tabell}`).get()).antal;
}

test('(KA1) GET /api/kategorier ger standardlistans 26 kategorier för ett nytt konto, och 401 utan session', async (t) => {
  const { call } = await apiDatabase(t);
  const cookie = await loggaIn(call);

  const { handled, res } = await call('GET', '/api/kategorier', { cookie });
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { categories: resolveCategories([], []) });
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
  const cookie = await loggaIn(call);
  await exec(db, 'DROP TABLE category_settings');
  const { res } = await call('GET', '/api/kategorier', { cookie });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: DATABASE_MESSAGES.readFailed });
});

test('(KA2) POST /api/kategorier ger 201 med den sammanslagna kategorin, och den finns i GET', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);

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
  const cookie = await loggaIn(call);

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
  const annas = await loggaIn(call);
  const berits = await loggaIn(call, ANNAN_EPOST);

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
  const cookie = await loggaIn(call);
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
  const cookie = await loggaIn(call);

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

test('(KA6) registreringen skriver startmånaden ur det inskickade today, i samma transaktion som kontot', async (t) => {
  const { db } = await apiDatabase(t);
  const svar = await register(db, { email: EPOST, password: LOSENORD, now: NU, today: '2026-03-31' });
  assert.equal(svar.status, 201);
  assert.deepEqual(
    await prepare(db, 'SELECT from_month, created_at FROM goal_counting_start WHERE user_id = ?').all(await userId(db, EPOST)),
    [{ from_month: '2026-03', created_at: NU }]
  );
});

test('(KA6) register med ett ogiltigt today kastar spärrens text och skriver inget konto', async (t) => {
  const { db } = await apiDatabase(t);
  const fall = [['2026-02-30', '"2026-02-30"'], [undefined, '"undefined"'], ['2026-03', '"2026-03"'], [null, '"null"']];
  for (const [today, visat] of fall) {
    await assert.rejects(
      () => register(db, { email: EPOST, password: LOSENORD, now: NU, today }),
      { name: 'RangeError', message: `register kräver today på formen ÅÅÅÅ-MM-DD, fick ${visat}.` },
      String(today)
    );
  }
  // Utan nyckeln today finns inget förval: spärren slår till med samma text.
  await assert.rejects(
    () => register(db, { email: EPOST, password: LOSENORD, now: NU }),
    { name: 'RangeError', message: 'register kräver today på formen ÅÅÅÅ-MM-DD, fick "undefined".' }
  );
  assert.equal(await antal(db, 'users'), 0);
  assert.equal(await antal(db, 'goal_counting_start'), 0);
});

test('(KA6) en registrering via API:t ger 201 och skriver raden i goal_counting_start', async (t) => {
  const { db, call } = await apiDatabase(t);
  const { res } = await call('POST', '/api/auth/registrera', { body: { email: EPOST, password: LOSENORD } });
  assert.equal(res.statusCode, 201, res.text);
  const rader = await prepare(db, 'SELECT from_month, created_at FROM goal_counting_start WHERE user_id = ?').all(await userId(db, EPOST));
  assert.equal(rader.length, 1);
  // Månaden kommer ur todayIso() i api.js; testet läser ingen klocka och kräver formen.
  assert.match(rader[0].from_month, /^[0-9]{4}-[0-9]{2}$/);
  assert.equal(rader[0].created_at, NU);
});

test('(KA6) ett konto utan startmånad ger 500 med texten countingStartMissing på GET /api/manad', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  assert.equal((await call('GET', `/api/manad/${MANAD}`, { cookie })).res.statusCode, 200);
  await prepare(db, 'DELETE FROM goal_counting_start WHERE user_id = ?').run(await userId(db, EPOST));
  const { res } = await call('GET', `/api/manad/${MANAD}`, { cookie });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Sparmålen kunde inte räknas in i månaden. Kontakta den som driftar appen.' });
});

test('(KA7) exporten har varje ny tabell och kolumnen source', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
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
  assert.deepEqual(Object.keys(data.month_items[0]), ['id', 'month', 'kind', 'name', 'amount_ore', 'category', 'occurred_on', 'note', 'created_at', 'source']);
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
  const annas = await loggaIn(call);
  await loggaIn(call, ANNAN_EPOST);
  await prepare(db, "INSERT INTO category_settings (id, user_id, category_key, hidden, name, icon, color, created_at) VALUES ('cs-b', ?, 'housing', 1, 'Beritshyra', 'bolt', 'green', ?)").run(await userId(db, ANNAN_EPOST), NU);
  const lista = (await call('GET', '/api/kategorier', { cookie: annas })).res.body.categories;
  assert.deepEqual(lista, resolveCategories([], []));
});

test('POST /api/kategorier ger 500 med lagringens text när skrivningen misslyckas', async (t) => {
  // Fäller borttagningen av try/catch runt addCategory i handleCreateCategory
  // (LARDOMAR.md 2026-11-25). Vägen läser inte listan före skrivningen, så det
  // är INSERT som misslyckas.
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
  await exec(db, 'DROP TABLE categories');
  const { res } = await call('POST', '/api/kategorier', { cookie, body: NY_KATEGORI });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: DATABASE_MESSAGES.writeFailed });
});

test('vägarna som validerar en kategori ger 500 när kategorilistan inte går att läsa, och skriver inget', async (t) => {
  const { db, call } = await apiDatabase(t);
  const cookie = await loggaIn(call);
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
  const cookie = await loggaIn(call);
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
