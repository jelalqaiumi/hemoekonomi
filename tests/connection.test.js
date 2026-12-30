import assert from 'node:assert/strict';
import { test } from 'node:test';

import pg from 'pg';

import {
  CONNECTION_TIMEOUT_MS,
  DATABASE_MESSAGES,
  DatabaseError,
  QUERY_TIMEOUT_MS,
  STEP_QUERY_TIMEOUT_MS,
  openDatabase,
  readRows,
  transaction,
  write
} from '../src/server/db.js';
import { startWire } from './helpers/wire.js';

// (AN1)-(AN6) ARKITEKTUR.md, "Etapp 1: brutna anslutningar". Ett 'error' utan lyssnare
// blir ett ohanterat undantag, som node:test räknar som ett fel i testet.

const RESPONSE_TIMEOUT_MS = 30000;
const POOL_SIZE = 5;
const realSetTimeout = setTimeout;
const realClearTimeout = clearTimeout;

// Ett prov som hänger faller i stället för att vänta.
function guarded(promise, name) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve, reject) => { timer = realSetTimeout(() => reject(new Error(`${name} hängde`)), RESPONSE_TIMEOUT_MS); })
  ]).finally(() => realClearTimeout(timer));
}

async function open(t) {
  const clients = new Set();
  const { connect } = pg.Client.prototype;
  t.mock.method(pg.Client.prototype, 'connect', function track(...args) {
    clients.add(this);
    return connect.apply(this, args);
  });
  const wire = await startWire(t);
  const db = await openDatabase(wire.url, { log: () => {} });
  t.after(() => db.close());
  await write(db, 'CREATE TABLE prov (id TEXT PRIMARY KEY, del INTEGER NOT NULL)');
  return {
    ...wire,
    db,
    clients,
    rows: async () => (await guarded(readRows(db, 'SELECT id FROM prov ORDER BY id'), 'läsningen')).map(({ id }) => id)
  };
}

const insertRow = (db, id) => write(db, 'INSERT INTO prov (id, del) VALUES (?, 1)', [id]);
const insertPair = (db, id) => transaction(db, async () => {
  await insertRow(db, `${id}-a`);
  await insertRow(db, `${id}-b`);
});
const saveFailed = (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.writeFailed;

const waitFor = async (isDone, name) => {
  const wait = async () => {
    while (!isDone()) {
      await new Promise((resolve) => { realSetTimeout(resolve, 5); });
    }
  };
  await guarded(wait(), name);
};

test('(AN1) ett brott var som helst ger det vanliga felet, inget halvt skrivet, och nästa anrop går igenom', async (t) => {
  const { db, control, counts, clients, rows } = await open(t);
  const expected = [];
  let round = 0;
  for (let i = 0; i < 4; i += 1) {
    for (const [name, text, run, saved] of [
      ['cutBefore', 'BEGIN', insertPair, []],
      ['cutBefore', '-b', insertPair, []],
      ['cutAfter', '-b', insertPair, []],
      ['cutBefore', 'COMMIT', insertPair, []],
      // Databasen hann spara men svaret kom aldrig. Användaren får ändå felet.
      ['cutAfter', 'COMMIT', insertPair, ['a', 'b']],
      ['cutBefore', 'INSERT', insertRow, []],
      ['cutAfter', 'INSERT', insertRow, ['']]
    ]) {
      round += 1;
      const id = `r${String(round).padStart(2, '0')}`;
      control[name] = text;
      await assert.rejects(() => guarded(run(db, id), id), saveFailed, `${name} ${text}`);
      control[name] = null;
      expected.push(...saved.map((part) => (part === '' ? id : `${id}-${part}`)));
      await guarded(insertPair(db, `${id}x`), `${id}x`);
      expected.push(`${id}x-a`, `${id}x-b`);
      assert.deepEqual(await rows(), [...expected].sort(), `${name} ${text}`);
      assert.equal(counts.open <= POOL_SIZE, true, `${counts.open} anslutningar`);
    }
  }
  assert.equal(counts.open <= 1, true, 'en bruten anslutning ligger kvar');
  assert.equal(clients.size > round / 2, true, 'inga nya anslutningar öppnades');
  for (const client of clients) {
    assert.equal(client.listenerCount('error') <= 3, true, `${client.listenerCount('error')} lyssnare`);
  }
});

test('(AN2) lyssnarna växer inte när samma anslutning lånas ut många gånger', async (t) => {
  const { db, clients, counts } = await open(t);
  await insertPair(db, 'start');
  const [client] = [...clients].slice(-1);
  const { opened } = counts;
  const before = client.listenerCount('error');
  for (let i = 0; i < 20; i += 1) {
    await insertPair(db, `n${i}`);
  }
  assert.deepEqual([client.listenerCount('error'), counts.opened], [before, opened]);
});

test('(AN2) ett nej från databasen rullas tillbaka och behåller anslutningen', async (t) => {
  const { db, counts, rows } = await open(t);
  await insertPair(db, 'a');
  const { opened } = counts;
  await assert.rejects(() => transaction(db, async () => {
    await insertRow(db, 'b');
    await insertRow(db, 'a-a');
  }), (error) => error.message === DATABASE_MESSAGES.constraintFailed);
  await insertRow(db, 'c');
  assert.deepEqual([await rows(), counts.opened], [['a-a', 'a-b', 'c'], opened]);
});

test('(AN2) avslutar databasen anslutningen under ROLLBACK används den inte igen', async (t) => {
  const { db, control, counts } = await open(t);
  await insertPair(db, 'a');
  const { opened } = counts;
  control.fatal = 'ROLLBACK';
  await assert.rejects(() => transaction(db, () => insertRow(db, 'a-a')), (error) => error.message === DATABASE_MESSAGES.constraintFailed);
  control.fatal = null;
  assert.equal((await guarded(readRows(db, 'SELECT id FROM prov'), 'nästa läsning')).length, 2);
  assert.equal(counts.opened, opened + 1);
});

test('(AN3) en fråga som aldrig besvaras ger felet efter tidsgränsen, och anslutningen används inte igen', async (t) => {
  assert.equal(QUERY_TIMEOUT_MS, 20000);
  const { db, control, counts, rows } = await open(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const expected = [];
  const refused = () => transaction(db, async () => { throw new DatabaseError(DATABASE_MESSAGES.writeFailed); });
  for (const [text, run] of [['BEGIN', insertPair], ['-b', insertPair], ['COMMIT', insertPair], ['ROLLBACK', refused], ['INSERT', insertRow]]) {
    const hung = counts.hung;
    control.hang = text;
    let isSettled = false;
    const failing = run(db, `h${hung}`).finally(() => { isSettled = true; });
    failing.catch(() => {});
    await waitFor(() => counts.hung === hung + 1, text);
    control.hang = null;
    t.mock.timers.tick(QUERY_TIMEOUT_MS - 1);
    await new Promise((resolve) => { realSetTimeout(resolve, 20); });
    assert.equal(isSettled, false, `${text}: för tidigt`);
    t.mock.timers.tick(1);
    await assert.rejects(() => guarded(failing, text), saveFailed, text);
    await guarded(insertRow(db, `e${hung}`), `efter ${text}`);
    expected.push(`e${hung}`);
    assert.deepEqual(await rows(), expected, text);
  }
});

test('(AN4) är alla anslutningar upptagna ger nästa anrop felet, och poolen låses inte för alltid', async (t) => {
  assert.equal(CONNECTION_TIMEOUT_MS, 15000);
  const { db, control, counts, rows } = await open(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  control.hang = 'BEGIN';
  const hanging = Array.from({ length: POOL_SIZE }, (_, i) => insertPair(db, `h${i}`));
  hanging.forEach((promise) => promise.catch(() => {}));
  await waitFor(() => counts.hung >= 1 && counts.open === POOL_SIZE, 'fem anslutningar');
  const sixth = readRows(db, 'SELECT id FROM prov');
  sixth.catch(() => {});
  await new Promise((resolve) => { realSetTimeout(resolve, 20); });
  t.mock.timers.tick(CONNECTION_TIMEOUT_MS);
  await assert.rejects(() => guarded(sixth, 'det sjätte anropet'), (error) => error.message === DATABASE_MESSAGES.readFailed);
  t.mock.timers.tick(QUERY_TIMEOUT_MS - CONNECTION_TIMEOUT_MS);
  for (const promise of hanging) {
    await assert.rejects(() => guarded(promise, 'ett av de fem'), saveFailed);
  }
  control.hang = null;
  await guarded(insertPair(db, 'efter'), 'efteråt');
  assert.deepEqual(await rows(), ['efter-a', 'efter-b']);
});

test('(AN6) schemat får ta lika lång tid som ett steg', async (t) => {
  const { url, control, counts } = await startWire(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  control.hold = 'CREATE TABLE IF NOT EXISTS users';
  let isSettled = false;
  const opening = openDatabase(url, { steps: [], log: () => {} }).finally(() => { isSettled = true; });
  opening.catch(() => {});
  await waitFor(() => counts.held === 1, 'schemat');
  control.hold = null;
  t.mock.timers.tick(STEP_QUERY_TIMEOUT_MS - 1);
  await new Promise((resolve) => { realSetTimeout(resolve, 20); });
  assert.equal(isSettled, false, 'schemat bröts för tidigt');
  control.release();
  const db = await guarded(opening, 'öppningen');
  await db.close();
});

test('(AN5) sväljer koden ett avbrott i transaktionen skickas ändå inget mer, och inget sparas', async (t) => {
  const { db, control, counts, rows } = await open(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  control.hang = '-b';
  const failing = transaction(db, async () => {
    await insertRow(db, 'x-a');
    await insertRow(db, 'x-b').catch(() => {});
    return 'klart';
  });
  failing.catch(() => {});
  await waitFor(() => counts.hung === 1, 'frågan');
  t.mock.timers.tick(QUERY_TIMEOUT_MS);
  await assert.rejects(() => guarded(failing, 'transaktionen'), saveFailed);
  assert.deepEqual(await rows(), []);
});

test('(AN6) en sats i ett migreringssteg får ta längre tid än 20 sekunder, men väntar inte för alltid', async (t) => {
  assert.equal(STEP_QUERY_TIMEOUT_MS, 600000);
  const { url, control, counts } = await startWire(t);
  const options = { log: () => {}, steps: [{ version: 3, up: (query) => query('CREATE TABLE steget (id TEXT)') }] };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  control.hang = 'steget';
  let isSettled = false;
  const opening = openDatabase(url, options).finally(() => { isSettled = true; });
  opening.catch(() => {});
  await waitFor(() => counts.hung === 1, 'steget');
  t.mock.timers.tick(STEP_QUERY_TIMEOUT_MS - 1);
  await new Promise((resolve) => { realSetTimeout(resolve, 20); });
  assert.equal(isSettled, false, 'steget bröts för tidigt');
  t.mock.timers.tick(1);
  await assert.rejects(() => guarded(opening, 'öppningen'), (error) => error.message === DATABASE_MESSAGES.openFailed);

  control.hang = null;
  const db = await guarded(openDatabase(url, options), 'nästa öppning');
  t.after(() => db.close());
  assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: 3 }]);
  assert.deepEqual(await readRows(db, 'SELECT id FROM steget'), []);
});
