import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deleteAccount, requestDeleteCode } from '../src/server/account.js';
import { closeDatabase, getDatabase, write } from '../src/server/db.js';
import { REVIEWS_REREAD_MS, REVIEWS_SHOWN, publishedReviews, readPublished, refreshPublished, scheduleReread } from '../src/server/reviews.js';
import { start } from '../src/server/server.js';
import { TEST_PASSWORD } from './helpers/account.js';
import { useLog } from './helpers/innehall.js';
import { insertUser } from './helpers/sql.js';
import { LIST, NOW, OWNER, REVIEW, draft, minutes, openReviews, setOwner, useOwner } from './helpers/reviews.js';

// (RE7) ARKITEKTUR.md, "Recensioner", "Listan i minnet".

const HOST = '127.0.0.1';
const names = () => publishedReviews().map(({ name }) => name);

// En databas som ger svaren i den ordning testet bestämmer.
function heldDatabase() {
  const waiting = [];
  return {
    waiting,
    db: { run: (sql, params) => new Promise((resolve, reject) => { waiting.push({ sql, params, give: (rows) => resolve({ rows }), fail: reject }); }) }
  };
}
const fixed = (rows) => ({ run: async () => ({ rows }) });
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

// PGlite kör en transaktion i taget, så låsen syns bara i satserna och deras ordning.
test('sparningen, borttagningen och avgörandet låser users först, och avgörandet låser recensionen före ändringen', async (t) => {
  const api = await openReviews(t);
  const real = await api.db;
  const begin = real.engine.transaction.bind(real.engine);
  let statements = [];
  t.mock.method(real.engine, 'transaction', (work) => begin((query) => work((sql, params) => {
    statements.push([sql.trim(), params]);
    return query(sql, params);
  })));
  const lock = 'SELECT email FROM users WHERE id = $1 FOR UPDATE';
  const change = (start) => statements.findIndex(([sql]) => sql.startsWith(start));
  await api.save('anna');
  assert.deepEqual(statements[0], [lock, [api.accounts.anna.id]]);
  assert.equal(change('INSERT INTO reviews') > 0, true);

  statements = [];
  await api.judge('anna', 'approved');
  assert.deepEqual(statements[0], [lock, [api.accounts.agaren.id]]);
  const read = statements.findIndex(([sql]) => sql === 'SELECT user_id FROM reviews WHERE id = $1 FOR UPDATE');
  assert.equal(read > 0 && read < change('UPDATE reviews'), true, 'recensionen läses utan lås eller efter ändringen');
  assert.deepEqual(statements[read][1], [await api.idOf('anna')]);

  statements = [];
  await api.ok(204, 'anna', 'DELETE', REVIEW);
  assert.deepEqual(statements[0], [lock, [api.accounts.anna.id]]);
  assert.equal(change('DELETE FROM reviews') > 0, true);
});

test('(RE7) högst tolv, senast godkända först och sedan id, oberoende av stjärnorna, och bara de tre fälten', async (t) => {
  const { db } = await openReviews(t, ['agaren']);
  assert.deepEqual([REVIEWS_SHOWN, REVIEWS_REREAD_MS], [12, 180000]);
  const add = async (n, status, decided, stars) => {
    await insertUser(db, `k-${n}`, `k-${n}@example.se`, NOW);
    await write(
      db,
      'INSERT INTO reviews (user_id, id, stars, name, body, status, created_at, updated_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [`k-${n}`, `r-${n}`, stars, `Namn ${n}`, `Recension ${n}`, status, minutes(-n), minutes(-n), decided]
    );
  };
  // Nummer 20 till 33 med högre nummer senare godkända, och 34 och 35 samtidigt sist.
  for (let n = 20; n < 34; n += 1) {
    await add(n, 'approved', minutes(n), (n % 5) + 1);
  }
  await add(35, 'approved', minutes(60), 1);
  await add(34, 'approved', minutes(60), 5);
  await add(36, 'waiting', null, 5);
  await add(37, 'denied', minutes(90), 1);
  const expected = [34, 35, 33, 32, 31, 30, 29, 28, 27, 26, 25, 24];
  const rows = await readPublished(db);
  assert.deepEqual(rows.map(({ name }) => name), expected.map((n) => `Namn ${n}`));
  assert.deepEqual(rows[0], { stars: 5, name: 'Namn 34', body: 'Recension 34' });
  await write(db, 'UPDATE reviews SET stars = 6 - stars');
  assert.deepEqual((await readPublished(db)).map(({ name }) => name), expected.map((n) => `Namn ${n}`));
  // Alla godkända samtidigt: då avgör id:t, här i omvänd ordning mot raderna.
  await write(db, "UPDATE reviews SET id = 'x-' || (99 - substr(id, 3)::int), decided_at = ? WHERE status = 'approved'", [NOW]);
  assert.deepEqual((await readPublished(db)).map(({ name }) => name), [35, 34, 33, 32, 31, 30, 29, 28, 27, 26, 25, 24].map((n) => `Namn ${n}`));
});

test('(RE7) listan är ändrad innan svaret skickas: godkänd, ändrad, borttagen, nekad, Ångra och kontots borttagning', async (t) => {
  const { db, begin, save, idOf, judge, accounts } = await openReviews(t);
  await refreshPublished(db);
  // Listan i den stund svaret skickas.
  const shown = async (name, method, path, body) => {
    let atEnd = null;
    const call = begin(name, method, path, { body, onEnd: () => { atEnd = names(); } });
    const { statusCode } = await call.finish();
    return [statusCode, atEnd];
  };
  const status = async (value) => shown('agaren', 'PUT', `${LIST}/${await idOf('anna')}`, { status: value });
  await save('anna');
  await save('berit');
  assert.deepEqual(names(), []);
  assert.deepEqual(await status('approved'), [204, ['anna']]);
  assert.deepEqual(publishedReviews(), [{ stars: 4, name: 'anna', body: 'Recension av anna' }]);
  assert.deepEqual(await shown('anna', 'PUT', REVIEW, draft('anna')), [200, ['anna']], 'samma innehåll');
  assert.deepEqual(await shown('anna', 'PUT', REVIEW, { ...draft('anna'), stars: 1 }), [200, []]);
  assert.deepEqual(await status('approved'), [204, ['anna']]);
  assert.deepEqual(await status('waiting'), [204, []]);
  assert.deepEqual(await status('approved'), [204, ['anna']]);
  assert.deepEqual(await status('denied'), [204, []]);
  assert.deepEqual(await status('approved'), [204, ['anna']]);
  assert.deepEqual(await shown('anna', 'DELETE', REVIEW), [204, []]);

  await judge('berit', 'approved');
  assert.deepEqual(names(), ['berit']);
  const { token } = await requestDeleteCode(db, {
    userId: accounts.berit.id, sessionToken: accounts.berit.token, password: TEST_PASSWORD, ip: '10.0.0.1', now: NOW, makeCode: () => '123456', send: async () => 'sent'
  });
  assert.deepEqual(await shown('berit', 'DELETE', '/api/mig', { token, code: '654321' }), [400, ['berit']]);
  assert.deepEqual(await shown('berit', 'DELETE', '/api/mig', { token, code: '123456' }), [204, []]);
});

test('(RE7) försvinner svaret på COMMIT är listan ändå ny innan 500 skickas', async (t) => {
  const { db, begin, save, judge, rows, idOf, accounts } = await openReviews(t);
  useLog(t);
  const { engine } = await db;
  const real = engine.transaction;
  const lost = async (name, method, path, body) => {
    engine.transaction = async (...args) => {
      await real.apply(engine, args);
      throw Object.assign(new Error('anslutningen bröts'), { code: 'ECONNRESET' });
    };
    let atEnd = null;
    try {
      const { statusCode } = await begin(name, method, path, { body, onEnd: () => { atEnd = names(); } }).finish();
      return [statusCode, atEnd];
    } finally {
      engine.transaction = real;
    }
  };
  const approved = async () => {
    await save('anna');
    await judge('anna', 'approved');
    assert.deepEqual(names(), ['anna']);
  };
  await approved();
  assert.deepEqual(await lost('anna', 'PUT', REVIEW, { ...draft('anna'), stars: 2 }), [500, []]);
  assert.equal((await rows())[0].stars, 2);
  assert.deepEqual(await lost('agaren', 'PUT', `${LIST}/${await idOf('anna')}`, { status: 'approved' }), [500, ['anna']]);
  assert.deepEqual(await lost('anna', 'DELETE', REVIEW), [500, []]);
  assert.deepEqual(await rows(), []);

  await approved();
  const { token } = await requestDeleteCode(db, {
    userId: accounts.anna.id, sessionToken: accounts.anna.token, password: TEST_PASSWORD, ip: '10.0.0.1', now: NOW, makeCode: () => '123456', send: async () => 'sent'
  });
  assert.deepEqual(await lost('anna', 'DELETE', '/api/mig', { token, code: '123456' }), [500, []]);
  assert.deepEqual(await rows(), []);
  assert.equal((await deleteAccount(db, { userId: accounts.anna.id, sessionToken: accounts.anna.token, token, code: '123456', now: NOW })).status, 401);
});

test('(RE7) ett databasfel ger en tom lista, en rad i loggen och inget kast', async (t) => {
  const log = useLog(t);
  await refreshPublished(fixed([{ stars: 5, name: 'Siv', body: 'Bra och lätt' }]));
  assert.deepEqual(names(), ['Siv']);
  await refreshPublished({ run: async () => { throw new Error('hemlig text'); } });
  assert.deepEqual(names(), []);
  await refreshPublished(fixed([{ stars: 5, name: 'Siv', body: 'Bra och lätt' }]));
  await refreshPublished(Promise.reject(new Error('databasen öppnas inte')));
  assert.deepEqual(names(), []);
  assert.equal(log.length > 0, true);
  for (const row of log) {
    assert.match(row, /^Fel: recensioner \(DatabaseError/);
  }
});

test('(RE7) ett äldre svar som kommer sist skrivs inte, vare sig rader eller fel', async (t) => {
  useLog(t);
  const { db, waiting } = heldDatabase();
  const row = (name) => ({ stars: 5, name, body: 'Bra och lätt' });
  const first = refreshPublished(db);
  const second = refreshPublished(db);
  const third = refreshPublished(db);
  await settle();
  assert.equal(waiting.length, 3);
  waiting[1].give([row('andra')]);
  await second;
  assert.deepEqual(names(), ['andra']);
  waiting[0].give([row('första')]);
  await first;
  assert.deepEqual(names(), ['andra']);
  waiting[2].give([row('tredje')]);
  await third;
  assert.deepEqual(names(), ['tredje']);

  const failing = refreshPublished(db);
  const newest = refreshPublished(db);
  await settle();
  waiting[4].give([row('nyast')]);
  await newest;
  waiting[3].fail(new Error('avbrott'));
  await failing;
  assert.deepEqual(names(), ['nyast']);
});

test('(RE7) frågan har ägarens normaliserade adress, eller en tom sträng', async (t) => {
  useOwner(t, `  ${OWNER.toUpperCase()} `);
  const { db, waiting } = heldDatabase();
  for (const [value, expected] of [[`  ${OWNER.toUpperCase()} `, OWNER], [undefined, ''], ['  ', '']]) {
    setOwner(value);
    void readPublished(db);
    await settle();
    assert.deepEqual(waiting.at(-1).params, [expected]);
  }
});

function useServerEnv(t) {
  const saved = Object.fromEntries(['HOST', 'PORT', 'APP_URL', 'NODE_ENV', 'TRUST_PROXY', 'MAILING_JOB_KEY'].map((name) => [name, process.env[name]]));
  for (const name of Object.keys(saved)) {
    delete process.env[name];
  }
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value !== undefined) {
        process.env[name] = value;
      }
    }
  });
}

const closeServer = (server) => new Promise((resolve) => { server.close(resolve); });

test('(RE7) en ändring förbi processen syns efter en start, efter ägarens lista och efter tre minuter, men inte före, och aldrig av ett besök', async (t) => {
  const { db, insert, list, ok } = await openReviews(t, ['anna', 'berit', 'agaren']);
  useServerEnv(t);
  await refreshPublished(fixed([]));
  await insert('anna');
  assert.deepEqual(names(), []);

  const timers = [];
  const cleared = [];
  let unrefs = 0;
  const server = await start(0, HOST, {
    setTimer: (work, delay) => {
      const timer = { work, delay, unref: () => { unrefs += 1; } };
      timers.push({ timer, wasListed: names() });
      return timer;
    },
    clearTimer: (timer) => cleared.push(timer)
  });
  t.after(() => closeServer(server));
  assert.deepEqual(names(), ['anna'], 'läst före listen');
  assert.deepEqual([timers.length, timers[0].timer.delay, unrefs, timers[0].wasListed], [1, 180000, 1, ['anna']]);

  await insert('berit', 'approved', minutes(1));
  assert.equal((await fetch(`http://${HOST}:${server.address().port}/`)).status, 200);
  await ok(200, 'anna', 'GET', REVIEW);
  await ok(200, 'anna', 'GET', '/api/mig');
  assert.deepEqual(names(), ['anna'], 'före de tre minuterna');
  await timers[0].timer.work();
  assert.deepEqual(names(), ['berit', 'anna']);
  assert.equal(timers.length, 1, 'en gång');

  await write(db, "UPDATE reviews SET status = 'denied' WHERE name = 'anna'");
  assert.deepEqual(names(), ['berit', 'anna']);
  await list();
  assert.deepEqual(names(), ['berit']);

  assert.deepEqual(cleared, []);
  await closeServer(server);
  assert.deepEqual(cleared, [timers[0].timer]);
});

test('(RE7) förvalet är den riktiga timern: den läser databasen en gång efter tre minuter och går att stänga av', async (t) => {
  await openReviews(t, ['anna']);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let opened = 0;
  const openDatabase = () => {
    opened += 1;
    return getDatabase();
  };
  const stop = scheduleReread({ openDatabase });
  t.mock.timers.tick(REVIEWS_REREAD_MS - 1);
  assert.equal(opened, 0);
  t.mock.timers.tick(1);
  assert.equal(opened, 1);
  t.mock.timers.tick(10 * REVIEWS_REREAD_MS);
  assert.equal(opened, 1);
  stop();
  const stopSecond = scheduleReread({ openDatabase });
  stopSecond();
  t.mock.timers.tick(REVIEWS_REREAD_MS);
  assert.equal(opened, 1);
  t.mock.timers.reset();
  await closeDatabase();
});
