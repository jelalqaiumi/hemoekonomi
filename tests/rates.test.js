import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { CURRENCIES } from '../src/core/exchange.js';
import { handleApiRequest } from '../src/server/api.js';
import {
  DATABASE_MESSAGES,
  DatabaseError,
  MIGRATION_STEPS,
  SCHEMA_VERSION,
  closeDatabase,
  getDatabase,
  openDatabase,
  readRows,
  write
} from '../src/server/db.js';
import { EXCHANGE_RATES_STEP } from '../src/server/migration-exchange-rates.js';
import {
  CLOCK_MARGIN_MS,
  RATES_MAX_BYTES,
  RATES_TIMEOUT_MS,
  RATES_URL,
  RETRY_PAUSE_MS,
  SQL_CLAIM_ATTEMPT,
  fetchRiksbankRates,
  parseRiksbankRates,
  readExchangeRates
} from '../src/server/rates.js';

// ARKITEKTUR.md del 16 A, paket 3: (B1)-(B7). (B8) står i tests/ownership.test.js.
// Inget test når Riksbanken: globalThis.fetch är alltid utbytt.
globalThis.fetch = async () => {
  throw new Error('testet får inte anropa fetch');
};

const IDAG = '2026-12-28';
const NU = '2026-12-28T10:00:00.000Z';
const TILL_VERSION_5 = Object.freeze(MIGRATION_STEPS.slice(0, 3));
const TYST = Object.freeze({ log: () => {}, today: IDAG, now: NU });

const USD = Object.freeze({ currency: 'USD', rateE5: 1051086, date: '2026-12-23' });
const EUR = Object.freeze({ currency: 'EUR', rateE5: 1095000, date: '2026-12-23' });
const NYA = Object.freeze([USD, EUR]);
const GAMLA = Object.freeze([
  Object.freeze({ currency: 'USD', rateE5: 1040000, date: '2026-12-21' }),
  Object.freeze({ currency: 'EUR', rateE5: 1090000, date: '2026-12-21' })
]);

function klockan(tid, dag = IDAG) {
  return `${dag}T${tid}Z`;
}

async function nyKatalog(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-kurs-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'databas');
}

async function medDatabas(target, options, work) {
  const db = await openDatabase(target, { ...TYST, ...options });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

async function minne(t) {
  const db = await openDatabase(':memory:', TYST);
  t.after(() => db.close());
  return db;
}

async function cachen(db) {
  return readRows(db, 'SELECT rates, fetched_at, attempted_at FROM exchange_rate_cache');
}

async function sättCache(db, { rates = GAMLA, fetchedAt = '2026-12-27T10:00:00.000Z', attemptedAt = fetchedAt } = {}) {
  await write(db, 'DELETE FROM exchange_rate_cache');
  await write(db, 'INSERT INTO exchange_rate_cache (id, rates, fetched_at, attempted_at) VALUES (1, ?, ?, ?)', [
    typeof rates === 'string' ? rates : JSON.stringify(rates), fetchedAt, attemptedAt
  ]);
}

// En räknad fetchRates som svarar svar, eller det svar() ger.
function räknad(svar = { rates: NYA }) {
  const dagar = [];
  const fetchRates = async (today) => {
    dagar.push(today);
    return typeof svar === 'function' ? svar() : svar;
  };
  return { dagar, fetchRates };
}

// En hämtning som väntar tills testet släpper den, också om testet faller.
function hållen(t, svar = { rates: NYA }) {
  let släpp;
  let startade;
  const släppt = new Promise((resolve) => {
    släpp = resolve;
  });
  const startad = new Promise((resolve) => {
    startade = resolve;
  });
  t.after(släpp);
  return {
    släpp,
    startad,
    ...räknad(async () => {
      startade();
      await släppt;
      return svar;
    })
  };
}

// Databasen med en räkning av frågorna. Den första läsningen av cachen kan
// hållas innan den körs (hållFråga) eller innan svaret lämnas ut (hållLäsning).
function omslag(riktig, { hållFråga = null, hållLäsning = null } = {}) {
  const frågor = [];
  return {
    frågor,
    run: async (sql, params) => {
      frågor.push(sql);
      if (hållFråga !== null && frågor.length === 1) {
        await hållFråga;
      }
      const svar = await riktig.run(sql, params);
      if (hållLäsning !== null && frågor.length === 1) {
        await hållLäsning;
      }
      return svar;
    }
  };
}

function löfte(t) {
  let släpp;
  const släppt = new Promise((resolve) => {
    släpp = resolve;
  });
  t.after(släpp);
  return { släpp, släppt };
}

function loggen(t) {
  const rader = [];
  t.mock.method(console, 'error', (...delar) => rader.push(delar.join(' ')));
  return rader;
}

// (B1)

async function tabeller(db) {
  const rader = await readRows(
    db,
    'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name'
  );
  return rader.map((rad) => rad.table_name);
}

async function schemat(db) {
  return {
    version: await readRows(db, 'SELECT version FROM schema_version'),
    kolumner: await readRows(
      db,
      `SELECT table_name, column_name, data_type, collation_name, is_nullable, column_default
         FROM information_schema.columns WHERE table_schema = current_schema()
        ORDER BY table_name, column_name`
    ),
    villkor: await readRows(
      db,
      `SELECT conrelid::regclass::text AS tabell, conname, contype::text AS slag, pg_get_constraintdef(oid) AS villkor
         FROM pg_constraint WHERE connamespace = current_schema()::regnamespace
        ORDER BY 1, 2`
    ),
    index: await readRows(db, 'SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() ORDER BY indexname')
  };
}

test('(B1) en ny databas och databaser i version 2 och 5 får samma schema, också efter en öppning till', async (t) => {
  const facit = await medDatabas(await nyKatalog(t), {}, schemat);
  assert.deepEqual(facit.version, [{ version: SCHEMA_VERSION }]);
  assert.deepEqual(
    facit.kolumner.filter((k) => k.table_name === 'exchange_rate_cache').map((k) => [k.column_name, k.data_type, k.collation_name, k.is_nullable]),
    [
      ['attempted_at', 'text', 'C', 'NO'],
      ['fetched_at', 'text', 'C', 'YES'],
      ['id', 'smallint', null, 'NO'],
      ['rates', 'text', null, 'YES']
    ]
  );
  assert.deepEqual(
    facit.villkor.filter((v) => v.tabell === 'exchange_rate_cache' && v.slag !== 'n').map((v) => v.villkor).sort(),
    ['CHECK (((rates IS NULL) = (fetched_at IS NULL)))', 'CHECK ((id = 1))', 'PRIMARY KEY (id)']
  );
  for (const [version, steps] of [[2, []], [5, TILL_VERSION_5]]) {
    const target = await nyKatalog(t);
    await medDatabas(target, { steps }, async (db) => {
      assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version }]);
      assert.equal((await tabeller(db)).includes('exchange_rate_cache'), false);
    });
    assert.deepEqual(await medDatabas(target, {}, schemat), facit, `från version ${version}`);
    assert.deepEqual(await medDatabas(target, {}, schemat), facit, `från version ${version}, en andra öppning`);
  }
});

test('(B1) cachen har högst en rad, och rates och fetched_at finns eller saknas tillsammans', async (t) => {
  const db = await minne(t);
  const lägg = (id, rates, fetchedAt) => write(db, 'INSERT INTO exchange_rate_cache (id, rates, fetched_at, attempted_at) VALUES (?, ?, ?, ?)', [id, rates, fetchedAt, NU]);
  for (const [namn, ...rad] of [['id 2', 2, null, null], ['bara rates', 1, '[]', null], ['bara fetched_at', 1, null, NU]]) {
    const fel = await lägg(...rad).then(() => null, (error) => error);
    assert.equal(fel?.message, DATABASE_MESSAGES.constraintFailed, namn);
  }
  await lägg(1, '[]', NU);
  assert.equal((await cachen(db)).length, 1);
});

test('(B1) steget är exakt en SQL-sats', async () => {
  const satser = [];
  await EXCHANGE_RATES_STEP.up(async (sql) => {
    satser.push(sql);
  });
  assert.equal(satser.length, 1);
  assert.match(satser[0], /^\s*CREATE TABLE exchange_rate_cache \(/);
  assert.equal(satser[0].includes(';'), false);
});

// Minst en rad i varje tabell i version 5. Raderna skrivs i version 4, vars
// schema är fryst, och tabellen från steg 5 fylls efter sina egna kolumner, så
// att testet inte beror på vad steg 5 gör.
async function version5MedData(t) {
  const target = await nyKatalog(t);
  await medDatabas(target, { steps: MIGRATION_STEPS.slice(0, 2) }, async (db) => {
    const lägg = (tabell, rad) => {
      const namn = Object.keys(rad);
      return write(db, `INSERT INTO ${tabell} (${namn.join()}) VALUES (${namn.map(() => '?').join()})`, Object.values(rad));
    };
    const user = { user_id: 'u', created_at: NU };
    const post = { ...user, kind: 'expense', name: 'Hyra', amount_ore: 100, category: 'housing' };
    await lägg('users', { id: 'u', email: 'anna@example.se', password_hash: 'h', password_salt: 's', created_at: NU });
    await lägg('login_attempts', { id: 'x', email: 'anna@example.se', request_ip: 'ip', created_at: NU, succeeded: 1 });
    await lägg('password_resets', { id: 'x', ...user, token_hash: 'h', expires_at: NU, request_ip: 'ip' });
    await lägg('sessions', { id: 'x', ...user, token_hash: 'h', expires_at: '2027-01-20T10:00:00.000Z' });
    await lägg('goal_counting_start', { ...user, from_month: '2026-10' });
    await lägg('templates', { id: 'te', ...post, series_id: 'te', interval: 'monthly', start_date: '2026-10-25', from_month: '2026-10' });
    await lägg('month_items', { id: 'mi', ...post, month: '2026-12', note: 'åäö' });
    await lägg('overrides', { id: 'x', ...user, template_id: 'te', month: '2026-11', amount_ore: 200 });
    await lägg('budgets', { id: 'x', ...user, month: '2026-12', category: 'groceries', amount_ore: 300 });
    await lägg('bills', { id: 'x', ...user, name: 'El', amount_ore: 100, due_date: '2026-10-01', anchor_date: '2026-10-01' });
    await lägg('bill_payments', { id: 'x', ...user, series_id: 'te', month: '2026-10', paid_at: NU });
    await lägg('goals', { id: 'go', ...user, name: 'Resa', target_ore: 5000 });
    await lägg('goal_deposits', { id: 'x', ...user, goal_id: 'go', amount_ore: 100, made_on: '2026-12-20' });
    await lägg('categories', { id: 'x', ...user, type: 'fixed', name: 'Gym', icon: 'bolt', color: 'blue' });
    await lägg('category_settings', { id: 'x', ...user, category_key: 'electricity', hidden: 0, name: 'Ström' });
    await lägg('migration_log', { id: 'x', ...user, version: 3, table_name: 'budgets', from_value: 'food', to_value: 'groceries', row_count: 1 });
    await lägg('account_notices', { id: 'x', ...user, kind: 'other_budget_moved', month: '2026-12' });
    await lägg('saving_overlap_dismissals', { id: 'x', ...user, post_key: 'item:mi', goal_id: 'go' });
  });
  const före = await medDatabas(target, { steps: TILL_VERSION_5 }, async (db) => {
    const kolumner = await readRows(
      db,
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'login_codes'"
    );
    await write(
      db,
      `INSERT INTO login_codes (${kolumner.map((k) => k.column_name).join()}) VALUES (${kolumner.map(() => '?').join()})`,
      kolumner.map((k) => (k.data_type === 'text' ? 'x' : 0))
    );
    return allaRader(db, (await tabeller(db)).filter((tabell) => tabell !== 'schema_version'));
  });
  for (const [tabell, rader] of Object.entries(före)) {
    assert.notEqual(rader.length, 0, `${tabell} saknar data`);
  }
  return { target, före };
}

async function allaRader(db, namn) {
  const data = {};
  for (const tabell of namn) {
    data[tabell] = await readRows(db, `SELECT * FROM ${tabell}`);
  }
  return data;
}

test('(B1) data i varje tabell i version 5 är oförändrad efter steg 6', async (t) => {
  const { target, före } = await version5MedData(t);
  await medDatabas(target, {}, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: SCHEMA_VERSION }]);
    // Steg 9 lägger till bindningstiden i mallarna.
    const templates = före.templates.map((rad) => ({ ...rad, binding_until: null }));
    assert.deepEqual(await allaRader(db, Object.keys(före)), { ...före, templates });
    assert.deepEqual(await cachen(db), []);
  });
});

test('(B1) kastar steget står version 5 kvar utan tabellen', async (t) => {
  const target = await nyKatalog(t);
  await medDatabas(target, { steps: TILL_VERSION_5 }, async () => {});
  const avbrott = new Error('steg 6 avbröts');
  const trasigt = Object.freeze({
    version: 6,
    up: async (query, context) => {
      await EXCHANGE_RATES_STEP.up(query, context);
      throw avbrott;
    }
  });
  const fel = await openDatabase(target, { ...TYST, steps: [...TILL_VERSION_5, trasigt] }).then(
    (db) => db.close().then(() => null),
    (error) => error
  );
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.cause, avbrott);
  await medDatabas(target, { steps: TILL_VERSION_5 }, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: 5 }]);
    assert.equal((await tabeller(db)).includes('exchange_rate_cache'), false);
  });
});

// (B2)

function serie(code, value = 10.5, date = '2026-12-23') {
  return { seriesId: `SEK${code}PMI`, date, value };
}

const LEVANDE = Object.freeze(CURRENCIES.map(({ code }, i) => serie(code, i + 1.25)));

function utan(code) {
  return LEVANDE.filter((rad) => rad.seriesId !== `SEK${code}PMI`);
}

// Kursen för PLN när raderna för PLN byts mot dessa.
function pln(...rader) {
  return parseRiksbankRates([...utan('PLN'), ...rader], IDAG).find((rate) => rate.currency === 'PLN');
}

test('(B2) varje levande serie blir en kurs i valutornas ordning, och nedlagda och okända serier räknas inte', () => {
  const body = [
    { seriesId: 'SEKATSPMI', date: '2002-02-28', value: 0.6652 },
    { seriesId: 'SEKETT', date: '2026-12-23', value: 1 },
    { seriesId: 'SEKUSD', date: '2026-12-24', value: 9 },
    { seriesId: 'sekusdpmi', date: '2026-12-24', value: 9 },
    { seriesId: 'SEKBRLPMI', date: '2026-12-23', value: 1.9 },
    null, 'SEKUSDPMI', 42, [], {},
    ...[...LEVANDE].reverse()
  ];
  assert.deepEqual(
    parseRiksbankRates(body, IDAG),
    CURRENCIES.map(({ code }, i) => ({ currency: code, rateE5: i * 100000 + 125000, date: '2026-12-23' }))
  );
});

test('(B2) datumet: i dag och 10 dagar gammalt räknas, i morgon, 11 dagar och ogiltigt gör det inte', () => {
  for (const date of [IDAG, '2026-12-18']) {
    assert.deepEqual(pln(serie('PLN', 2.5, date)), { currency: 'PLN', rateE5: 250000, date });
  }
  for (const date of ['2026-12-29', '2026-12-17', '2004-01-30', '2026-02-30', '20261223', '', null, undefined, 20261223]) {
    assert.equal(pln({ ...serie('PLN'), date }), undefined, String(date));
  }
});

test('(B2) av flera rader för samma valuta gäller den senaste som är giltig, oavsett ordning', () => {
  const rader = [serie('PLN', 2.1, '2026-12-22'), serie('PLN', 2.3, '2026-12-23'), serie('PLN', 2.2, '2026-12-21'), serie('PLN', 2.4, '2026-12-29'), serie('PLN', 0, '2026-12-24')];
  for (const ordning of [rader, [...rader].reverse()]) {
    assert.deepEqual(pln(...ordning), { currency: 'PLN', rateE5: 230000, date: '2026-12-23' });
  }
});

test('(B2) av två giltiga rader med samma datum gäller den första', () => {
  const [a, b] = [serie('PLN', 2.1), serie('PLN', 2.2)];
  assert.equal(pln(a, b).rateE5, 210000);
  assert.equal(pln(b, a).rateE5, 220000);
});

test('(B2) saknas USD eller EUR är svaret ogiltigt, och saknas en annan valuta utelämnas den', () => {
  for (const code of ['USD', 'EUR']) {
    assert.equal(parseRiksbankRates(utan(code), IDAG), null, code);
    assert.equal(parseRiksbankRates([...utan(code), serie(code, 10.5, '2026-12-17')], IDAG), null, `${code} för gammal`);
  }
  assert.deepEqual(
    parseRiksbankRates(utan('PLN'), IDAG).map((rate) => rate.currency),
    CURRENCIES.map(({ code }) => code).filter((code) => code !== 'PLN')
  );
});

test('(B2) ett värde som inte är en kurs räknas inte, och ett svar som inte är en lista är ogiltigt', () => {
  for (const value of ['2.5', null, undefined, 0, -2.5, 2.500001, true, {}]) {
    assert.equal(pln({ ...serie('PLN'), value }), undefined, String(value));
  }
  for (const body of [null, undefined, {}, { ...LEVANDE }, 'x', 42, []]) {
    assert.equal(parseRiksbankRates(body, IDAG), null, String(body));
  }
});

// (B3)

function svara(status, body) {
  return async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

const HEMLIGT = 'hemlig text ur felet';
const NAMNGIVET = Object.assign(new TypeError(HEMLIGT), { cause: { code: 'ENOTFOUND' } });

// Raderna i tabellen över reason som fetchRiksbankRates ger.
const MISSLYCKANDEN = Object.freeze([
  ['fetch avvisas med en kod', async () => { throw NAMNGIVET; }, 'inget svar från Riksbanken (ENOTFOUND).'],
  ['fetch avvisas utan kod', async () => { throw new TypeError(HEMLIGT); }, 'inget svar från Riksbanken (TypeError).'],
  ['tidsgränsen före status', async () => { throw new DOMException(HEMLIGT, 'TimeoutError'); }, 'inget svar från Riksbanken (TimeoutError).'],
  ['ett namn som inte får loggas', async () => { throw Object.assign(new Error(HEMLIGT), { name: HEMLIGT }); }, 'inget svar från Riksbanken (okänt fel).'],
  ['status 500', svara(500, LEVANDE), 'Riksbanken svarade 500.'],
  ['status 429', svara(429, LEVANDE), 'Riksbanken svarade 429.'],
  ['status 201', svara(201, LEVANDE), 'Riksbanken svarade 201.'],
  ['status 204', async () => new Response(null, { status: 204 }), 'Riksbanken svarade 204.'],
  ['kroppen är inte JSON', svara(200, `<html>${HEMLIGT}</html>`), 'svaret gick inte att läsa.'],
  ['kroppen kommer inte fram', async () => new Response(new ReadableStream({ pull: (kö) => kö.error(new DOMException(HEMLIGT, 'TimeoutError')) })), 'svaret gick inte att läsa.'],
  ['kroppen saknas', async () => new Response(null, { status: 200 }), 'svaret gick inte att läsa.'],
  ['ingen kurs för USD', svara(200, utan('USD')), 'svaret saknar en giltig kurs för USD eller EUR.']
]);

test('(B3) anropet har adressen, Accept och en signal med tidsgränsen, och svaret tolkas', async (t) => {
  const signal = new AbortController().signal;
  const gränser = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    gränser.push(ms);
    return signal;
  });
  const anrop = [];
  t.mock.method(globalThis, 'fetch', async (...args) => {
    anrop.push(args);
    return svara(200, LEVANDE)();
  });
  assert.deepEqual(await fetchRiksbankRates(IDAG), { rates: parseRiksbankRates(LEVANDE, IDAG) });
  assert.equal(anrop.length, 1);
  const [url, init] = anrop[0];
  assert.equal(url, 'https://api.riksbank.se/swea/v1/Observations/Latest/ByGroup/130');
  assert.equal(url, RATES_URL);
  assert.deepEqual(Object.keys(init).sort(), ['headers', 'signal']);
  assert.deepEqual(init.headers, { Accept: 'application/json' });
  assert.equal(init.signal, signal);
  assert.deepEqual(gränser, [4000]);
  assert.equal(RATES_TIMEOUT_MS, 4000);
});

test('(B3) varje misslyckande ger sin orsak, och loggen har bara den och aldrig felets text', async (t) => {
  for (const [namn, fetch, reason] of MISSLYCKANDEN) {
    const mock = t.mock.method(globalThis, 'fetch', fetch);
    assert.deepEqual(await fetchRiksbankRates(IDAG), { reason }, namn);

    const db = await minne(t);
    const rader = loggen(t);
    assert.deepEqual(await readExchangeRates(db, { now: NU }), [], namn);
    assert.deepEqual(rader, [`Valutakurserna hämtades inte: ${reason}`], namn);
    console.error.mock.restore();
    mock.mock.restore();
  }
});

test('(B3) kroppen läses upp till taket, och en byte till avbryter strömmen', async (t) => {
  assert.equal(RATES_MAX_BYTES, 1000000);
  const text = JSON.stringify(LEVANDE);
  let avbruten = 0;
  const kropp = (storlek) => async () => {
    const bytes = Buffer.from(text.padEnd(storlek));
    const bitar = [bytes.subarray(0, 600000), bytes.subarray(600000)];
    return new Response(new ReadableStream({
      pull(kö) {
        // Strömmen tar aldrig slut av sig själv om den är för stor.
        if (bitar.length > 0) {
          kö.enqueue(bitar.shift());
        } else if (storlek <= RATES_MAX_BYTES) {
          kö.close();
        } else {
          kö.error(new Error('läste vidare över taket'));
        }
      },
      cancel() {
        avbruten += 1;
      }
    }, { highWaterMark: 0 }));
  };
  const mock = t.mock.method(globalThis, 'fetch', kropp(RATES_MAX_BYTES));
  assert.deepEqual(await fetchRiksbankRates(IDAG), { rates: parseRiksbankRates(LEVANDE, IDAG) });
  assert.equal(avbruten, 0);
  mock.mock.mockImplementation(kropp(RATES_MAX_BYTES + 1));
  assert.deepEqual(await fetchRiksbankRates(IDAG), { reason: 'svaret gick inte att läsa.' });
  assert.equal(avbruten, 1, 'strömmen avbröts inte');
});

// Databasen där varje sats som börjar på sats kastar.
function trasigFör(riktig, sats) {
  return {
    run: async (sql, params) => {
      if (sql.trimStart().startsWith(sats)) {
        throw new Error(HEMLIGT);
      }
      return riktig.run(sql, params);
    }
  };
}

test('(B3) en cache som inte går att skriva ger en loggrad per timme, hur många anrop som än kommer', async (t) => {
  const egen = await import('../src/server/rates.js?logg');
  const riktig = await minne(t);
  await sättCache(riktig);
  const db = trasigFör(riktig, 'INSERT');
  const rader = loggen(t);
  const { dagar, fetchRates } = räknad();
  const rad = 'Valutakurserna hämtades inte: cachen gick inte att skriva.';
  for (let i = 0; i < 20; i += 1) {
    await egen.readExchangeRates(db, { now: klockan(`10:00:${String(i).padStart(2, '0')}.000`), fetchRates });
  }
  assert.deepEqual(rader, [rad], '20 anrop i följd');
  await egen.readExchangeRates(db, { now: klockan('10:59:59.999'), fetchRates });
  assert.deepEqual(rader, [rad], 'strax före en timme');
  await egen.readExchangeRates(db, { now: klockan('11:00:00.000'), fetchRates });
  assert.deepEqual(rader, [rad, rad], 'en timme senare');
  await egen.readExchangeRates(db, { now: klockan('11:00:01.000'), fetchRates });
  assert.deepEqual(rader, [rad, rad], 'strax efter den andra raden');
  assert.deepEqual(dagar, []);
});

test('(B3) går cachen inte att skriva loggas det, och svaret är det som finns', async (t) => {
  for (const [sats, hämtningar] of [['INSERT', 0], ['UPDATE', 1]]) {
    const riktig = await minne(t);
    await sättCache(riktig);
    const db = trasigFör(riktig, sats);
    // En egen modulinstans, eftersom loggraden har en gräns per process.
    const egen = await import(`../src/server/rates.js?sats=${sats}`);
    const rader = loggen(t);
    const { dagar, fetchRates } = räknad();
    assert.deepEqual(await egen.readExchangeRates(db, { now: NU, fetchRates }), GAMLA, sats);
    assert.equal(dagar.length, hämtningar, sats);
    assert.deepEqual(rader, ['Valutakurserna hämtades inte: cachen gick inte att skriva.'], sats);
    console.error.mock.restore();
  }
});

// (B4)

test('(B4) det första anropet hämtar och sparar, och resten av dygnet svarar cachen', async (t) => {
  const db = await minne(t);
  const { dagar, fetchRates } = räknad();
  assert.deepEqual(await readExchangeRates(db, { now: NU, fetchRates }), NYA);
  assert.deepEqual(await cachen(db), [{ rates: JSON.stringify(NYA), fetched_at: NU, attempted_at: NU }]);
  for (const tid of ['10:00:00.001', '11:30:00.000', '23:59:59.999']) {
    assert.deepEqual(await readExchangeRates(db, { now: klockan(tid), fetchRates }), NYA, tid);
  }
  assert.deepEqual(dagar, [IDAG]);
  // Första ögonblicket nästa dygn, mer än en timme efter förra försöket.
  assert.deepEqual(await readExchangeRates(db, { now: klockan('00:00:00.000', '2026-12-29'), fetchRates }), NYA);
  assert.deepEqual(dagar, [IDAG, '2026-12-29']);
});

test('(B4) 20 samtidiga anrop ger en hämtning, och alla får dess svar', async (t) => {
  const db = await minne(t);
  const { dagar, fetchRates, startad, släpp } = hållen(t);
  let klara = 0;
  const svar = Array.from({ length: 20 }, async () => {
    const rates = await readExchangeRates(db, { now: NU, fetchRates });
    klara += 1;
    return rates;
  });
  await Promise.race([startad, Promise.all(svar)]);
  // Databasen kör en sats i taget: efter 50 varv är varje sats som anropen har köat klar.
  for (let i = 0; i < 50; i += 1) {
    await readRows(db, 'SELECT 1');
  }
  assert.equal(klara, 0, 'ett anrop svarade innan hämtningen var klar');
  släpp();
  for (const rates of await Promise.all(svar)) {
    assert.deepEqual(rates, NYA);
  }
  assert.deepEqual(dagar, [IDAG]);
});

// Appens egen databas i en katalog eller i minnet. Den stängs innan katalogen tas bort.
async function delad(t, { katalog = false } = {}) {
  const dir = katalog ? await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-kurs-')) : null;
  const tidigare = { DATABASE_URL: process.env.DATABASE_URL, HEMOCHEKONOMI_DB_FILE: process.env.HEMOCHEKONOMI_DB_FILE };
  delete process.env.DATABASE_URL;
  process.env.HEMOCHEKONOMI_DB_FILE = dir === null ? ':memory:' : path.join(dir, 'databas');
  await closeDatabase();
  t.after(async () => {
    await closeDatabase();
    for (const [namn, värde] of Object.entries(tidigare)) {
      if (värde === undefined) {
        delete process.env[namn];
      } else {
        process.env[namn] = värde;
      }
    }
    if (dir !== null) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
}

test('(B4) ett anrop samma dygn eller under pausen kostar en databasfråga', async (t) => {
  const riktig = await minne(t);
  const { dagar, fetchRates } = räknad();
  for (const [namn, cache] of [['samma dygn', { fetchedAt: klockan('08:00:00.000') }], ['under pausen', { attemptedAt: klockan('09:30:00.000') }]]) {
    await sättCache(riktig, cache);
    const db = omslag(riktig);
    assert.deepEqual(await readExchangeRates(db, { now: NU, fetchRates }), GAMLA, namn);
    assert.equal(db.frågor.length, 1, namn);
  }
  assert.deepEqual(dagar, []);
});

test('(B4) ett anrop som kommer medan en hämtning pågår får dess svar, också om läsningen blir klar efteråt', async (t) => {
  const riktig = await minne(t);
  await sättCache(riktig);
  const { fetchRates, startad, släpp } = hållen(t);
  const första = readExchangeRates(riktig, { now: NU, fetchRates });
  await Promise.race([startad, första]);
  const läsning = löfte(t);
  const snabbt = readExchangeRates(riktig, { now: NU, fetchRates });
  const långsamt = readExchangeRates(omslag(riktig, { hållLäsning: läsning.släppt }), { now: NU, fetchRates });
  for (let i = 0; i < 10; i += 1) {
    await readRows(riktig, 'SELECT 1');
  }
  släpp();
  assert.deepEqual(await första, NYA);
  assert.deepEqual(await snabbt, NYA, 'läsningen klar före hämtningen');
  läsning.släpp();
  assert.deepEqual(await långsamt, NYA, 'läsningen klar efter hämtningen');
});

test('(B4) ett anrop vars läsning körs efter ett annat anrops försök väntar på den hämtningen', async (t) => {
  const riktig = await minne(t);
  await sättCache(riktig);
  const { dagar, fetchRates, startad, släpp } = hållen(t);
  const fråga = löfte(t);
  const tidigt = readExchangeRates(omslag(riktig, { hållFråga: fråga.släppt }), { now: NU, fetchRates });
  const andra = readExchangeRates(riktig, { now: NU, fetchRates });
  await Promise.race([startad, andra]);
  fråga.släpp();
  for (let i = 0; i < 10; i += 1) {
    await readRows(riktig, 'SELECT 1');
  }
  släpp();
  assert.deepEqual(await tidigt, NYA);
  assert.deepEqual(await andra, NYA);
  assert.deepEqual(dagar, [IDAG]);
});

test('(B4) en omstart samma dygn hämtar inte igen', async (t) => {
  await delad(t, { katalog: true });
  const { dagar, fetchRates } = räknad();
  assert.deepEqual(await readExchangeRates(getDatabase(), { now: NU, fetchRates }), NYA);
  await closeDatabase();
  assert.deepEqual(await readExchangeRates(getDatabase(), { now: klockan('15:00:00.000'), fetchRates }), NYA);
  assert.deepEqual(dagar, [IDAG]);
});

test('(B4) satsen tar inget försök samma dygn som en lyckad hämtning, men dygnet efter', async (t) => {
  const db = await minne(t);
  const ta = async (now) => (await write(db, SQL_CLAIM_ATTEMPT, [now, now.slice(0, 10), new Date(Date.parse(now) - RETRY_PAUSE_MS).toISOString(), now])).changes;
  const fem = klockan('15:00:00.000');
  await sättCache(db, { fetchedAt: NU });
  assert.equal(await ta(fem), 0, 'samma dygn');
  await sättCache(db, { fetchedAt: '2026-12-27T23:59:59.999Z', attemptedAt: NU });
  assert.equal(await ta(fem), 1, 'dygnet före');
  assert.deepEqual(await cachen(db), [{ rates: JSON.stringify(GAMLA), fetched_at: '2026-12-27T23:59:59.999Z', attempted_at: fem }]);
});

// (B5)

test('(B5) efter ett misslyckande svaras den gamla cachen, och nästa försök görs först efter en timme', async (t) => {
  assert.equal(RETRY_PAUSE_MS, 3600000);
  for (const före of [null, GAMLA]) {
    const db = await minne(t);
    if (före !== null) {
      await sättCache(db);
    }
    loggen(t);
    const { dagar, fetchRates } = räknad({ reason: 'Riksbanken svarade 500.' });
    const kvar = async (tid, antal, försök) => {
      assert.deepEqual(await readExchangeRates(db, { now: klockan(tid), fetchRates }), före ?? [], tid);
      assert.equal(dagar.length, antal, tid);
      assert.deepEqual(await cachen(db), [{
        rates: före === null ? null : JSON.stringify(före),
        fetched_at: före === null ? null : '2026-12-27T10:00:00.000Z',
        attempted_at: klockan(försök)
      }], tid);
    };
    await kvar('10:00:00.000', 1, '10:00:00.000');
    await kvar('10:59:59.999', 1, '10:00:00.000');
    await kvar('11:00:00.000', 2, '11:00:00.000');
    // Klockan har ställts tillbaka: mer än en minut släpper fram försöket.
    assert.equal(CLOCK_MARGIN_MS, 60000);
    await kvar('10:59:00.000', 2, '11:00:00.000');
    await kvar('10:58:59.999', 3, '10:58:59.999');
    console.error.mock.restore();
  }
});

test('(B5) en fetchRates som kastar ger cachen och en loggrad, och nästa försök lyckas', async (t) => {
  const db = await minne(t);
  await sättCache(db);
  const rader = loggen(t);
  const kastar = räknad(() => {
    throw new RangeError(HEMLIGT);
  });
  assert.deepEqual(await readExchangeRates(db, { now: NU, fetchRates: kastar.fetchRates }), GAMLA);
  assert.deepEqual(rader, ['Valutakurserna hämtades inte: oväntat fel (RangeError).']);
  assert.equal(kastar.dagar.length, 1);
  const lyckas = räknad();
  assert.deepEqual(await readExchangeRates(db, { now: klockan('11:00:00.000'), fetchRates: lyckas.fetchRates }), NYA);
  assert.equal(lyckas.dagar.length, 1);
  assert.equal(rader.length, 1);
});

test('(B5) går raden inte att läsa kastas DatabaseError', async (t) => {
  const db = await minne(t);
  await write(db, 'DROP TABLE exchange_rate_cache');
  const { dagar, fetchRates } = räknad();
  const fel = await readExchangeRates(db, { now: NU, fetchRates }).then(() => null, (error) => error);
  assert.ok(fel instanceof DatabaseError, 'felet är DatabaseError');
  assert.equal(fel.message, DATABASE_MESSAGES.readFailed);
  assert.deepEqual(dagar, []);
});

// (B6)

test('(B6) av två processer mot samma databas hämtar den ena, och den andra svarar cachen', async (t) => {
  const andra = await import('../src/server/rates.js?process=2');
  assert.notEqual(andra.readExchangeRates, readExchangeRates);
  const db = await minne(t);
  await sättCache(db);
  const ett = hållen(t);
  const två = räknad();
  const första = readExchangeRates(db, { now: NU, fetchRates: ett.fetchRates });
  await Promise.race([ett.startad, första]);
  assert.deepEqual(await andra.readExchangeRates(db, { now: NU, fetchRates: två.fetchRates }), GAMLA);
  assert.deepEqual(två.dagar, [], 'den andra processen hämtade också');
  ett.släpp();
  assert.deepEqual(await första, NYA);
  assert.deepEqual(ett.dagar, [IDAG]);
  assert.deepEqual(await andra.readExchangeRates(db, { now: NU, fetchRates: två.fetchRates }), NYA);
  assert.deepEqual(två.dagar, []);
});

test('(B6) har båda processerna läst raden före försöket hämtar bara den ena, också när den andras now är 5 ms äldre', async (t) => {
  const andra = await import('../src/server/rates.js?process=3');
  const db = await minne(t);
  await sättCache(db);
  const ett = räknad();
  const två = räknad();
  await Promise.all([
    readExchangeRates(db, { now: klockan('10:00:00.005'), fetchRates: ett.fetchRates }),
    andra.readExchangeRates(db, { now: NU, fetchRates: två.fetchRates })
  ]);
  assert.deepEqual([ett.dagar, två.dagar], [[IDAG], []]);
});

test('(B6) ett 5 ms äldre anrop vars läsning blir klar efter ett snabbt 429 hämtar inte igen', async (t) => {
  const riktig = await minne(t);
  await sättCache(riktig);
  const rader = loggen(t);
  const mock = t.mock.method(globalThis, 'fetch', svara(429, ''));
  const läsning = löfte(t);
  const äldre = readExchangeRates(omslag(riktig, { hållLäsning: läsning.släppt }), { now: NU });
  assert.deepEqual(await readExchangeRates(riktig, { now: klockan('10:00:00.005') }), GAMLA);
  läsning.släpp();
  assert.deepEqual(await äldre, GAMLA);
  assert.equal(mock.mock.callCount(), 1);
  assert.deepEqual(rader, ['Valutakurserna hämtades inte: Riksbanken svarade 429.']);
});

// (B7)

async function anropa(method, now = NU) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = {};
  req.socket = { remoteAddress: '198.51.100.7' };
  const res = {
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(text) {
      this.text = text;
    }
  };
  assert.equal(await handleApiRequest(req, res, '/api/valutakurser', now), true);
  return res;
}

test('(B7) vägen svarar 200 utan inloggning med källan och kurserna, och fetch anropas en gång på två läsningar', async (t) => {
  await delad(t);
  const mock = t.mock.method(globalThis, 'fetch', svara(200, [serie('EUR', 10.95), serie('USD', 10.51086)]));
  for (let i = 0; i < 2; i += 1) {
    const res = await anropa('GET');
    assert.equal(res.status, 200);
    assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
    assert.equal(res.headers['Set-Cookie'], undefined);
    assert.deepEqual(JSON.parse(res.text), { source: 'Sveriges riksbank', rates: NYA });
  }
  assert.equal(mock.mock.callCount(), 1);
});

test('(B7) finns ingen kurs är listan tom, och andra metoder än GET ger 405 utan hämtning', async (t) => {
  await delad(t);
  loggen(t);
  const mock = t.mock.method(globalThis, 'fetch', svara(503, ''));
  for (const method of ['POST', 'HEAD', 'PATCH', 'PUT', 'DELETE']) {
    const res = await anropa(method);
    assert.equal(res.status, 405, method);
    assert.deepEqual(JSON.parse(res.text), { error: 'Metoden stöds inte.' }, method);
  }
  assert.equal(mock.mock.callCount(), 0);
  const res = await anropa('GET');
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.text), { source: 'Sveriges riksbank', rates: [] });
});

test('(B7) utan tabellen svarar vägen 500 med databasens text', async (t) => {
  await delad(t);
  await write(getDatabase(), 'DROP TABLE exchange_rate_cache');
  const res = await anropa('GET');
  assert.equal(res.status, 500);
  assert.deepEqual(JSON.parse(res.text), { error: DATABASE_MESSAGES.readFailed });
});

test('(B7) en trasig cache läses som en tom lista, och en ogiltig rad utelämnas', async (t) => {
  await delad(t);
  for (const [rates, väntat] of [
    ['{trasig', []],
    ['{"0":1}', []],
    ['null', []],
    ['"USD"', []],
    [JSON.stringify([null, { ...USD, extra: 1 }, { ...USD, currency: 'XXX' }, { ...USD, rateE5: '1' }, EUR]), [EUR]]
  ]) {
    await sättCache(getDatabase(), { rates, fetchedAt: NU });
    const res = await anropa('GET');
    assert.equal(res.status, 200, rates);
    assert.deepEqual(JSON.parse(res.text), { source: 'Sveriges riksbank', rates: väntat }, rates);
  }
});
