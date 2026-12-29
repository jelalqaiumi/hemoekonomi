import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, MIGRATION_STEPS, openDatabase, readRows } from '../src/server/db.js';
import { BINDING_STEP } from '../src/server/migration-binding.js';
import { NOW, QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';

// (BT1) ARKITEKTUR.md, "5.4 Bindningstid och prishistorik", steg 9.

const CHECK_VIOLATION = '23514';
const UP_TO_9 = stepsUpTo(9);

test('(BT1) en tom databas och databaser i version 2 till 8 får samma schema i version 9, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, UP_TO_9, schema);
  assert.deepEqual(expected.version, [{ version: 9 }]);
  assert.deepEqual(await withDatabase(target, UP_TO_9, schema), expected);
  const [column] = expected.columns.filter((c) => c.column_name === 'binding_until');
  assert.deepEqual(column, {
    table_name: 'templates', column_name: 'binding_until', data_type: 'text', collation_name: 'C', is_nullable: 'YES', column_default: null
  });
  for (let from = 2; from <= 8; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async (db) => {
      assert.deepEqual(await version(db), [{ version: from }]);
    });
    assert.deepEqual(await withDatabase(older, UP_TO_9, schema), expected, `från version ${from}`);
  }
});

test('(BT1) version 8 med en rad i varje tabell är oförändrad i version 9, med tom bindningstid', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, stepsUpTo(8), fillEveryTable);
  assert.equal(Object.keys(before).length, 23);
  assert.deepEqual(Object.values(before).filter((rows) => rows.length !== 1), []);
  await withDatabase(target, UP_TO_9, async (db) => {
    assert.deepEqual(await version(db), [{ version: 9 }]);
    const after = await allRows(db, Object.keys(before));
    assert.deepEqual(after.templates.map((row) => JSON.parse(row).binding_until), [null]);
    after.templates = after.templates.map((row) => {
      const { binding_until: added, ...rest } = JSON.parse(row);
      return JSON.stringify(rest);
    });
    assert.deepEqual(after, before);
  });
});

test('(BT1) bara en utgift kan ha bindningstid, och bara på datumets form', async () => {
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, async (db) => {
    await insert(db, 'users', user('anna'));
    const template = (id, changes) => insert(db, 'templates', {
      id, user_id: 'anna', series_id: id, kind: 'expense', name: 'El', amount_ore: 100, category: 'electricity', interval: 'monthly',
      start_date: '2026-12-01', from_month: '2026-12', created_at: NOW, ...changes
    });
    await template('utgift', { binding_until: '2027-12-31' });
    await template('tom', { binding_until: null });
    await template('inkomst', { kind: 'income', category: 'salary', binding_until: null });
    for (const [namn, changes] of [
      ['inkomst med bindningstid', { kind: 'income', category: 'salary', binding_until: '2027-12-31' }],
      ['sparande med bindningstid', { kind: 'saving', category: 'buffer', binding_until: '2027-12-31' }],
      ['fel form', { binding_until: '2027-1-1' }],
      ['text före', { binding_until: 'x2027-12-31' }],
      ['tom text', { binding_until: '' }]
    ]) {
      await assert.rejects(() => template(namn, changes), (error) => error.cause.code === CHECK_VIOLATION, namn);
    }
    assert.equal((await readRows(db, 'SELECT id FROM templates')).length, 3);
  });
});

test('(BT1) kastar steget står version 8 kvar utan kolumnen', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steg 9 avbröts');
  const broken = Object.freeze({
    version: 9,
    up: async (query, context) => {
      await BINDING_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...stepsUpTo(8), broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, stepsUpTo(8), async (db) => {
    assert.deepEqual(await version(db), [{ version: 8 }]);
    assert.equal((await columnsByTable(db)).get('templates').includes('binding_until'), false);
  });
});
