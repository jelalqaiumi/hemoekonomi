import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { nowIso } from '../src/core/dates.js';
import { MEMORY_PATH, MIGRATION_STEPS, exec, openDatabase, readRows, transaction, write } from '../src/server/db.js';
import { VISIT_COUNTS_STEP } from '../src/server/migration-visit-counts.js';
import { FLUSH_FIRST_MS, FLUSH_GAP_MS, FLUSH_IDLE_MS, FLUSH_MAX_MS, KEPT_MONTHS, MAX_PER_MINUTE, createVisitCounter } from '../src/server/visits.js';
import { QUIET, allRows, fillEveryTable, insert, newTarget, schema, stepsUpTo, version, withDatabase } from './helpers/migration.js';
import { useLog } from './helpers/innehall.js';

// ARKITEKTUR.md, "Paket 7.4: besöksstatistik utan kakor".

const BEFORE = VISIT_COUNTS_STEP.version - 1;
const OPENED = Object.freeze({ 'sec-fetch-dest': 'document' });
// Uppmätt i Chrome när sw.js skickar en sidvisning vidare.
const THROUGH_WORKER = Object.freeze({ 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'navigate' });
const MINUTE = 60000;

test('(BS1) steget skapar tabellen från versionen före, och rör inget annat', async (t) => {
  const target = await newTarget(t);
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, fillEveryTable);
  const before = await withDatabase(target, stepsUpTo(BEFORE), fillEveryTable);
  assert.equal(Object.hasOwn(before, 'visit_counts'), false);
  const steps = stepsUpTo(VISIT_COUNTS_STEP.version);
  const upgraded = await withDatabase(target, steps, async (db) => {
    assert.deepEqual(await version(db), [{ version: VISIT_COUNTS_STEP.version }]);
    assert.deepEqual(await allRows(db, Object.keys(before)), before);
    assert.deepEqual(await readRows(db, 'SELECT * FROM visit_counts'), []);
    return schema(db);
  });
  assert.deepEqual(await withDatabase(await newTarget(t), steps, schema), upgraded);
  assert.deepEqual(upgraded.columns.filter((c) => c.table_name === 'visit_counts').map((c) => [c.column_name, c.data_type, c.collation_name, c.is_nullable].join(' ')), [
    'day text C NO', 'item text  NO', 'total integer  NO'
  ]);
  await withDatabase(MEMORY_PATH, steps, async (db) => {
    const add = (row) => insert(db, 'visit_counts', { day: '2026-12-30', item: 'sida /', total: 1, ...row });
    await add({});
    for (const [row, code] of [[{ item: 'b', total: 0 }, '23514'], [{ item: 'b', total: -1 }, '23514'], [{ day: '2026-12-3' }, '23514'], [{ day: '' }, '23514'], [{}, '23505']]) {
      await assert.rejects(() => add(row), (error) => error.cause.code === code, JSON.stringify(row));
    }
  });
});

// En räknare med egen klocka och egna timrar.
function riggad({ openDatabase: open = async () => { throw new Error('databasen ska inte röras'); }, start = '2026-12-28T10:00:00.000Z' } = {}) {
  let time = Date.parse(start);
  let timer = null;
  let opened = 0;
  let unrefs = 0;
  const counter = createVisitCounter({
    now: () => nowIso(new Date(time)),
    openDatabase: () => {
      opened += 1;
      return open();
    },
    setTimer: (work, delay) => {
      assert.equal(timer, null, 'två timrar samtidigt');
      timer = { work, at: time + delay, unref: () => { unrefs += 1; } };
      return timer;
    },
    clearTimer: (old) => {
      if (old === timer) {
        timer = null;
      }
    }
  });
  return {
    counter,
    view: (pathname = '/', headers = OPENED, method = 'GET') => counter.countPage({ method, headers }, pathname),
    get opened() { return opened; },
    get unrefs() { return unrefs; },
    // Millisekunder kvar till nästa skrivning, eller null utan timer.
    get left() { return timer === null ? null : timer.at - time; },
    move: (ms) => { time += ms; },
    // Går fram till timern och kör den.
    async fire() {
      time = timer.at;
      const { work } = timer;
      timer = null;
      await work();
    }
  };
}

async function medDatabas(t) {
  const db = await openDatabase(MEMORY_PATH, { ...QUIET, steps: MIGRATION_STEPS });
  t.after(() => db.close());
  return { db, rows: async () => (await readRows(db, 'SELECT day, item, total FROM visit_counts ORDER BY day, item')).map(({ day, item, total }) => [day, item, total]) };
}

test('(BS2) bara en sida som webbläsaren öppnar räknas', () => {
  for (const [method, headers, counted] of [
    ['GET', OPENED, true], ['HEAD', OPENED, false], ['POST', OPENED, false], ['GET', {}, false],
    ['GET', { ...OPENED, 'sec-fetch-mode': 'navigate' }, true], ['GET', THROUGH_WORKER, true], ['POST', THROUGH_WORKER, false],
    ['GET', { ...THROUGH_WORKER, 'sec-purpose': 'prefetch' }, false], ['GET', { ...THROUGH_WORKER, 'sec-fetch-mode': 'cors' }, false],
    ['GET', { 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' }, false], ['GET', { 'sec-fetch-dest': 'empty' }, false], ['GET', { 'sec-fetch-dest': 'image' }, false],
    ['GET', { ...OPENED, 'sec-purpose': 'prefetch' }, false], ['GET', { ...OPENED, 'sec-purpose': 'prefetch;prerender' }, false], ['GET', { ...OPENED, 'sec-purpose': '' }, false]
  ]) {
    const rigg = riggad();
    rigg.view('/', headers, method);
    assert.equal(rigg.left !== null, counted, `${method} ${JSON.stringify(headers)}`);
  }
});

test('(BS4) första skrivningen görs 30 sekunder efter den första räkningen, sedan 10 minuter efter den senaste och senast 60 efter den första', async (t) => {
  assert.equal(FLUSH_FIRST_MS, 30000);
  assert.deepEqual([FLUSH_IDLE_MS, FLUSH_MAX_MS, FLUSH_GAP_MS], [10 * MINUTE, 60 * MINUTE, 30 * MINUTE]);
  const { db, rows } = await medDatabas(t);
  const rigg = riggad({ openDatabase: async () => db });
  assert.equal(rigg.left, null, 'ingen timer utan räkning');
  rigg.view();
  assert.deepEqual([rigg.left, rigg.unrefs], [30000, 1]);
  rigg.move(20000);
  rigg.view();
  assert.deepEqual([rigg.left, rigg.unrefs, rigg.opened], [10000, 2, 0], 'från den första räkningen');
  await rigg.fire();
  assert.deepEqual([rigg.opened, rigg.left, await rows()], [1, null, [['2026-12-28', 'sida /', 2]]]);

  // En räkning långt efter förra skrivningen väntar tio minuter från den senaste.
  rigg.move(120 * MINUTE);
  rigg.view();
  rigg.move(4 * MINUTE);
  rigg.view();
  assert.equal(rigg.left, 10 * MINUTE);
  await rigg.fire();

  // Ständig trafik, långt efter förra skrivningen: 60 minuter efter den första.
  rigg.move(120 * MINUTE);
  for (let i = 0; i < 12; i += 1) {
    rigg.view();
    assert.equal(rigg.left, Math.min(10, 60 - i * 5) * MINUTE, `${i * 5} minuter`);
    rigg.move(5 * MINUTE);
  }
  assert.deepEqual([rigg.left, rigg.opened], [0, 2]);
  await rigg.fire();
  assert.equal(rigg.opened, 3);
});

test('(BS4) det går minst 30 minuter mellan två försök, också efter ett som misslyckades', async (t) => {
  const log = useLog(t);
  const { db } = await medDatabas(t);
  let broken = false;
  const rigg = riggad({ openDatabase: async () => {
    if (broken) {
      throw new TypeError('nere');
    }
    return db;
  } });
  rigg.view();
  await rigg.fire();
  rigg.move(MINUTE);
  rigg.view();
  assert.equal(rigg.left, 29 * MINUTE, 'efter ett lyckat försök');
  broken = true;
  await rigg.fire();
  assert.deepEqual([rigg.opened, rigg.left, log.length], [2, 30 * MINUTE, 1], 'efter ett misslyckat försök');
  rigg.move(MINUTE);
  rigg.view();
  assert.equal(rigg.left, 29 * MINUTE);
  // Ställs klockan tillbaka ett dygn blir väntan ändå högst en timme.
  rigg.move(-24 * 60 * MINUTE);
  rigg.view();
  assert.equal(rigg.left, 60 * MINUTE);
});

test('(BS4) efter ett misslyckat försök räknas de 60 minuterna från den första som fortfarande väntar', async (t) => {
  useLog(t);
  const rigg = riggad();
  rigg.view();
  await rigg.fire();
  for (let i = 0; i < 11; i += 1) {
    rigg.move(5 * MINUTE);
    rigg.view();
  }
  assert.equal(rigg.left, 4.5 * MINUTE, '55,5 minuter efter den första');
});

test('(BS5) skrivningar samma dag läggs ihop, och dagen byts vid midnatt i Sverige', async (t) => {
  const { db, rows } = await medDatabas(t);
  const rigg = riggad({ openDatabase: async () => db, start: '2026-12-30T22:59:59.999Z' });
  rigg.view('/b');
  rigg.view('/a');
  rigg.view('/a');
  rigg.counter.countRegistration();
  await rigg.counter.flush();
  rigg.view('/a');
  rigg.move(1);
  rigg.view('/a');
  await rigg.counter.flush();
  assert.deepEqual(await rows(), [
    ['2026-12-30', 'konto skapat', 1], ['2026-12-30', 'sida /a', 3], ['2026-12-30', 'sida /b', 1], ['2026-12-31', 'sida /a', 1]
  ]);
  const { opened } = rigg;
  await rigg.counter.flush();
  assert.deepEqual([rigg.opened, rigg.left], [opened, null], 'utan räkningar rörs inte databasen');
});

test('(BS5) ett fel ger en loggrad, och talen kommer med nästa gång', async (t) => {
  const log = useLog(t);
  const { db, rows } = await medDatabas(t);
  const rigg = riggad({ openDatabase: async () => db });
  rigg.view('/a');
  await exec(db, 'ALTER TABLE visit_counts RENAME TO undan');
  await rigg.counter.flush();
  assert.deepEqual([log.length, log[0].slice(0, 36)], [1, 'Fel: statistik (DatabaseError, 42P01']);
  await exec(db, 'ALTER TABLE undan RENAME TO visit_counts');
  rigg.view('/a');
  assert.deepEqual(await rows(), []);
  await rigg.fire();
  assert.deepEqual(await rows(), [['2026-12-28', 'sida /a', 2]]);
});

test('(BS5) misslyckas bara rensningen sparas inget, och nästa gång kommer hela talet en gång', async (t) => {
  useLog(t);
  const { db, rows } = await medDatabas(t);
  const rigg = riggad({ openDatabase: async () => db });
  await insert(db, 'visit_counts', { day: '2020-01-01', item: 'gammal', total: 1 });
  await exec(db, 'CREATE TABLE spärr (day TEXT, item TEXT, FOREIGN KEY (day, item) REFERENCES visit_counts (day, item))');
  await write(db, "INSERT INTO spärr VALUES ('2020-01-01', 'gammal')");
  rigg.view('/a');
  rigg.view('/a');
  await rigg.counter.flush();
  assert.deepEqual(await rows(), [['2020-01-01', 'gammal', 1]]);
  await exec(db, 'DROP TABLE spärr');
  await rigg.fire();
  assert.deepEqual(await rows(), [['2026-12-28', 'sida /a', 2]]);
});

test('(BS5) raderna skrivs i ordning efter dag och sida, så att två processer inte låser varandra', async (t) => {
  const { db } = await medDatabas(t);
  const written = [];
  const recorded = {
    transaction: (work) => db.transaction(work),
    run: (sql, params) => {
      if (sql.includes('INSERT')) {
        written.push(params);
      }
      return db.run(sql, params);
    }
  };
  const rigg = riggad({ openDatabase: async () => recorded, start: '2026-12-30T23:30:00.000Z' });
  rigg.view('/b');
  rigg.view('/a');
  // Klockan ställs tillbaka över midnatt, så att den senare dagen räknas först.
  rigg.move(-60 * MINUTE);
  rigg.view('/b');
  await rigg.counter.flush();
  assert.deepEqual(written, [['2026-12-30', 'sida /b', 1, '2026-12-31', 'sida /a', 1, '2026-12-31', 'sida /b', 1]]);
});

test('(BS5) det som räknas under en skrivning tappas inte, och en andra flush väntar på den första', async (t) => {
  const { db, rows } = await medDatabas(t);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const rigg = riggad({ openDatabase: async () => {
    await held;
    return db;
  } });
  rigg.view('/a');
  const first = rigg.counter.flush();
  await Promise.resolve();
  assert.equal(rigg.opened, 1);
  rigg.view('/a');
  rigg.view('/b');
  const second = rigg.counter.flush();
  await Promise.resolve();
  assert.equal(rigg.opened, 1, 'den andra väntar');
  release();
  await second;
  await first;
  assert.deepEqual(await rows(), [['2026-12-28', 'sida /a', 2], ['2026-12-28', 'sida /b', 1]]);
});

test('(BS5) dagar som är äldre än 25 månader rensas', async (t) => {
  assert.equal(KEPT_MONTHS, 25);
  const { db, rows } = await medDatabas(t);
  for (const day of ['2024-11-27', '2024-11-28', '2024-11-29']) {
    await insert(db, 'visit_counts', { day, item: 'sida /', total: 1 });
  }
  const rigg = riggad({ openDatabase: async () => db });
  rigg.view();
  await rigg.counter.flush();
  assert.deepEqual((await rows()).map(([day]) => day), ['2024-11-28', '2024-11-29', '2026-12-28']);
});

test('(BS6) högst 120 per sida och minut räknas', async (t) => {
  assert.equal(MAX_PER_MINUTE, 120);
  const { db, rows } = await medDatabas(t);
  const rigg = riggad({ openDatabase: async () => db, start: '2026-12-28T10:00:59.999Z' });
  const many = (count, pathname) => Array.from({ length: count }, () => rigg.view(pathname));
  many(120, '/a');
  many(121, '/b');
  await rigg.counter.flush();
  assert.deepEqual(await rows(), [['2026-12-28', 'sida /a', 120], ['2026-12-28', 'sida /b', 120]]);
  many(1, '/b');
  assert.equal(rigg.left, null, 'ett anrop över gränsen startar ingen timer');
  rigg.move(1);
  many(1, '/b');
  await rigg.counter.flush();
  assert.deepEqual((await rows())[1], ['2026-12-28', 'sida /b', 121]);
});

test('(BS8) frågan i scripts/statistik.sql summerar 7, 30 och 365 dagar', async (t) => {
  const { db } = await medDatabas(t);
  const sql = await fs.readFile(new URL('../scripts/statistik.sql', import.meta.url), 'utf8');
  // now() är densamma i hela transaktionen, så midnatt kan inte komma emellan.
  const rows = await transaction(db, async () => {
    for (const [age, total] of [[0, 1000000], [6, 1], [7, 10], [29, 100], [30, 1000], [364, 10000], [365, 100000]]) {
      await write(db, `INSERT INTO visit_counts VALUES (to_char((now() AT TIME ZONE 'Europe/Stockholm') - interval '${age} days', 'YYYY-MM-DD'), 'sida /a', ?)`, [total]);
    }
    await write(db, "INSERT INTO visit_counts VALUES (to_char(now() AT TIME ZONE 'Europe/Stockholm', 'YYYY-MM-DD'), 'konto skapat', 2)");
    return readRows(db, sql);
  });
  assert.deepEqual(rows, [
    { Vad: 'sida /a', '7 dagar': 1000001, '30 dagar': 1000111, '365 dagar': 1011111 },
    { Vad: 'konto skapat', '7 dagar': 2, '30 dagar': 2, '365 dagar': 2 }
  ]);
});

test('(BS8) frågan räknar dagarna i svensk tid, också mellan midnatt i Sverige och midnatt UTC', async (t) => {
  const { db } = await medDatabas(t);
  const source = await fs.readFile(new URL('../scripts/statistik.sql', import.meta.url), 'utf8');
  assert.equal(source.split('now()').length, 4);
  // 00.30 den 31 december i Sverige.
  const sql = source.replaceAll('now()', "TIMESTAMPTZ '2026-12-30 23:30:00+00'");
  for (const [day, total] of [['2026-12-25', 1], ['2026-12-24', 10], ['2026-12-02', 100], ['2026-12-01', 1000], ['2026-01-01', 10000], ['2025-12-31', 100000]]) {
    await insert(db, 'visit_counts', { day, item: 'sida /', total });
  }
  assert.deepEqual(await readRows(db, sql), [{ Vad: 'sida /', '7 dagar': 1, '30 dagar': 111, '365 dagar': 11111 }]);
});

test('(BS9) inget om besökaren hamnar i tabellen eller loggen', async (t) => {
  const log = useLog(t);
  const { db } = await medDatabas(t);
  let broken = true;
  const rigg = riggad({ openDatabase: async () => {
    if (broken) {
      throw Object.assign(new Error('nere för anna@example.se'), { name: 'Provfel' });
    }
    return db;
  } });
  const req = {
    method: 'GET', url: '/villkor?epost=anna@example.se', socket: { remoteAddress: '198.51.100.7' },
    headers: { ...OPENED, 'user-agent': 'Hemlig/1.0', cookie: 'hemochekonomi_session=abc', referer: 'https://ond.example/', 'x-forwarded-for': '198.51.100.7' }
  };
  rigg.counter.countPage(req, '/villkor');
  await rigg.counter.flush();
  broken = false;
  await rigg.counter.flush();
  assert.deepEqual(await readRows(db, 'SELECT * FROM visit_counts'), [{ day: '2026-12-28', item: 'sida /villkor', total: 1 }]);
  assert.equal(log.length, 1);
  assert.match(log[0], /^Fel: statistik \(Provfel(, [a-z.]+:\d+)?\)\.$/);
  const source = await fs.readFile(new URL('../src/server/visits.js', import.meta.url), 'utf8');
  for (const word of ['user-agent', 'cookie', 'referer', 'clientIp', 'remoteAddress', 'forwarded', 'req.url']) {
    assert.equal(source.toLowerCase().includes(word.toLowerCase()), false, word);
  }
});
