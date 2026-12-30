import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, MIGRATION_STEPS, SCHEMA_VERSION, openDatabase, readRows, write } from '../src/server/db.js';
import { SUBSCRIPTION_CHECKS_STEP } from '../src/server/migration-subscription-checks.js';
import { NOW, QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';

// (AB2) ARKITEKTUR.md, "5.5a Abonnemang", steg 10.

const CHECK_VIOLATION = '23514';
const TABLE = 'subscription_checks';

test('(AB2) en tom databas och databaser i version 2 till 9 får samma schema i den senaste versionen, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, MIGRATION_STEPS, schema);
  assert.deepEqual(expected.version, [{ version: SCHEMA_VERSION }]);
  assert.deepEqual(await withDatabase(target, MIGRATION_STEPS, schema), expected);
  assert.deepEqual(expected.columns.filter((column) => column.table_name === TABLE).map(({ column_name: name }) => name), [
    'answered_on', 'created_at', 'series_id', 'used', 'user_id'
  ]);
  for (let from = 2; from <= 9; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async () => {});
    assert.deepEqual(await withDatabase(older, MIGRATION_STEPS, schema), expected, `från version ${from}`);
  }
});

test('(AB2) data i varje tabell i version 8 är oförändrad i den senaste versionen, och den nya tabellen är tom', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, stepsUpTo(8), fillEveryTable);
  await withDatabase(target, MIGRATION_STEPS, async (db) => {
    assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
    const templates = before.templates.map((row) => JSON.stringify({ ...JSON.parse(row), binding_until: null }));
    assert.deepEqual(await allRows(db, Object.keys(before)), { ...before, templates });
    assert.deepEqual(await readRows(db, `SELECT * FROM ${TABLE}`), []);
  });
});

test('(AB2) villkoren avvisar fel svar, fel datum, okänt konto och en andra rad, och raden följer med kontot bort', async () => {
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, async (db) => {
    await insert(db, 'users', user('anna'));
    await insert(db, 'users', user('berit'));
    const check = (changes) => insert(db, TABLE, { user_id: 'anna', series_id: 's', used: 1, answered_on: '2026-12-29', created_at: NOW, ...changes });
    await check({});
    await check({ series_id: 's-2', used: 0 });
    await check({ user_id: 'berit' });
    for (const [namn, code, changes] of [
      ['used 2', CHECK_VIOLATION, { used: 2 }],
      ['used -1', CHECK_VIOLATION, { used: -1 }],
      ['datumets form', CHECK_VIOLATION, { answered_on: '2026-12-9' }],
      ['samma serie igen', '23505', { series_id: 's' }],
      ['okänt konto', '23503', { user_id: 'cecilia' }],
      ['svar saknas', '23502', { used: null }]
    ]) {
      await assert.rejects(() => check({ series_id: 's-3', ...changes }), (error) => error.cause.code === code, namn);
    }
    await write(db, "DELETE FROM users WHERE id = 'anna'");
    assert.deepEqual(await readRows(db, `SELECT user_id, series_id FROM ${TABLE}`), [{ user_id: 'berit', series_id: 's' }]);
  });
});

test('(AB2) kastar steget står version 9 kvar utan tabellen', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steg 10 avbröts');
  const broken = Object.freeze({
    version: 10,
    up: async (query, context) => {
      await SUBSCRIPTION_CHECKS_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...stepsUpTo(9), broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, stepsUpTo(9), async (db) => {
    assert.deepEqual(await version(db), [{ version: 9 }]);
    assert.equal((await columnsByTable(db)).has(TABLE), false);
  });
});
