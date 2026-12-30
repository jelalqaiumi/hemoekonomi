import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { PARTNER_STEP } from '../src/server/migration-partner.js';
import { NOW, QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';

// (PA1) ARKITEKTUR.md, "Etapp 6.6a", PARTNER_STEP. Stegets nummer läses ur steget.

const TABLES = Object.freeze(['partner_invites', 'partner_links']);
const VERSION = PARTNER_STEP.version;
const BEFORE = VERSION - 1;
const UP_TO_PARTNER = stepsUpTo(VERSION);

const purposes = (db) => readRows(
  db,
  `SELECT pg_get_constraintdef(oid) AS text FROM pg_constraint
    WHERE conname = 'mail_requests_purpose_check' AND connamespace = current_schema()::regnamespace`
);

test('(PA1) en tom databas och databaser i varje äldre version får samma schema, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, UP_TO_PARTNER, schema);
  assert.deepEqual(expected.version, [{ version: VERSION }]);
  assert.deepEqual(await withDatabase(target, UP_TO_PARTNER, schema), expected);
  const columns = (table) => expected.columns.filter((column) => column.table_name === table)
    .map((column) => `${column.column_name} ${column.data_type} ${column.collation_name ?? ''} ${column.is_nullable} ${column.column_default ?? ''}`);
  assert.deepEqual(TABLES.map(columns), [
    ['created_at text C NO ', 'email text  NO ', 'expires_at text C NO ', 'token_hash text  NO ', 'user_id text  NO '],
    ['created_at text C NO ', 'link_id text  NO ', 'partner_id text  NO ', 'shares smallint  NO 0', 'user_id text  NO ']
  ]);
  for (let from = 2; from <= BEFORE; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async () => {});
    assert.deepEqual(await withDatabase(older, UP_TO_PARTNER, schema), expected, `från version ${from}`);
  }
});

test('(PA1) data i varje tabell är oförändrad, och de nya tabellerna är tomma', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, stepsUpTo(BEFORE), fillEveryTable);
  assert.equal(Object.values(before).every((rows) => rows.length === 1), true);
  assert.equal(before.mail_requests.length, 1);
  await withDatabase(target, UP_TO_PARTNER, async (db) => {
    assert.deepEqual(await version(db), [{ version: VERSION }]);
    assert.deepEqual(await allRows(db, Object.keys(before)), before);
    assert.deepEqual(await allRows(db, TABLES), { partner_invites: [], partner_links: [] });
  });
});

test('(PA1) villkoren: en partner per konto, aldrig sig själv, svaret 0 eller 1, en inbjudan per konto och slaget invite', async () => {
  await withDatabase(MEMORY_PATH, UP_TO_PARTNER, async (db) => {
    for (const id of ['anna', 'berit', 'cecilia', 'doris']) {
      await insert(db, 'users', user(id));
    }
    const link = (userId, partnerId, changes) => insert(db, 'partner_links', { user_id: userId, partner_id: partnerId, link_id: 'k', created_at: NOW, ...changes });
    const invite = (changes) => insert(db, 'partner_invites', { user_id: 'anna', email: 'x@example.se', token_hash: 'a', created_at: NOW, expires_at: NOW, ...changes });
    const request = (purpose, id) => insert(db, 'mail_requests', { id, purpose, account_ref: null, email: 'x@example.se', request_ip: 'ip', created_at: NOW });
    await link('anna', 'berit');
    await link('berit', 'anna', { shares: 1 });
    assert.deepEqual(await readRows(db, 'SELECT user_id, shares FROM partner_links ORDER BY user_id'), [{ user_id: 'anna', shares: 0 }, { user_id: 'berit', shares: 1 }]);
    await invite({});
    await invite({ user_id: 'cecilia', token_hash: 'c' });
    for (const purpose of ['reset', 'delete', 'email', 'invite']) {
      await request(purpose, purpose);
    }
    for (const [name, code, attempt] of [
      ['kontot har redan en partner', '23505', () => link('anna', 'cecilia')],
      ['partnern har redan en partner', '23505', () => link('cecilia', 'anna')],
      ['sig själv', '23514', () => link('cecilia', 'cecilia')],
      ['svaret 2', '23514', () => link('cecilia', 'doris', { shares: 2 })],
      ['svaret saknas', '23502', () => link('cecilia', 'doris', { shares: null })],
      ['okänt konto', '23503', () => link('okänd', 'doris')],
      ['okänd partner', '23503', () => link('cecilia', 'okänd')],
      ['link_id saknas', '23502', () => link('cecilia', 'doris', { link_id: null })],
      ['en andra inbjudan från kontot', '23505', () => invite({ token_hash: 'b' })],
      ['samma token', '23505', () => invite({ user_id: 'doris' })],
      ['inbjudan från okänt konto', '23503', () => invite({ user_id: 'okänd', token_hash: 'o' })],
      ['slaget annat', '23514', () => request('annat', 'annat')]
    ]) {
      await assert.rejects(attempt, (error) => error.cause.code === code, name);
    }
    // En främmande nyckel i 6.6b pekar på paret.
    const unique = await readRows(
      db,
      `SELECT pg_get_constraintdef(oid) AS text FROM pg_constraint
        WHERE conrelid = 'partner_links'::regclass AND contype IN ('u', 'p') AND connamespace = current_schema()::regnamespace ORDER BY 1`
    );
    assert.deepEqual(unique.map(({ text }) => text), ['PRIMARY KEY (user_id)', 'UNIQUE (partner_id)', 'UNIQUE (user_id, partner_id)']);
  });
});

test('(PA1) raderas ett konto försvinner båda raderna i kopplingen och kontots inbjudan', async () => {
  for (const removed of ['anna', 'berit']) {
    await withDatabase(MEMORY_PATH, UP_TO_PARTNER, async (db) => {
      for (const id of ['anna', 'berit', 'cecilia']) {
        await insert(db, 'users', user(id));
        await insert(db, 'partner_invites', { user_id: id, email: 'x@example.se', token_hash: id, created_at: NOW, expires_at: NOW });
      }
      for (const [own, partner] of [['anna', 'berit'], ['berit', 'anna']]) {
        await insert(db, 'partner_links', { user_id: own, partner_id: partner, link_id: 'k', created_at: NOW });
      }
      await write(db, 'DELETE FROM users WHERE id = ?', [removed]);
      assert.deepEqual(await readRows(db, 'SELECT user_id FROM partner_links'), []);
      assert.deepEqual((await readRows(db, 'SELECT user_id FROM partner_invites ORDER BY user_id')).map((row) => row.user_id), ['anna', 'berit', 'cecilia'].filter((id) => id !== removed));
    });
  }
});

test('(PA1) kastar steget står den förra versionen kvar utan tabellerna och med det gamla villkoret', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steget avbröts');
  const broken = Object.freeze({
    version: VERSION,
    up: async (query, context) => {
      await PARTNER_STEP.up(query, context);
      throw interruption;
    }
  });
  const before = await withDatabase(target, stepsUpTo(BEFORE), purposes);
  assert.equal(before.length, 1);
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...stepsUpTo(BEFORE), broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, stepsUpTo(BEFORE), async (db) => {
    assert.deepEqual(await version(db), [{ version: BEFORE }]);
    const tables = await columnsByTable(db);
    assert.deepEqual(TABLES.filter((table) => tables.has(table)), []);
    assert.deepEqual(await purposes(db), before);
  });
});
