import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, openDatabase, readRows, write } from '../src/server/db.js';
import { REVIEWS_STEP } from '../src/server/migration-reviews.js';
import { NOW, QUIET, allRows, columnsByTable, fillEveryTable, insert, newTarget, schema, stepsUpTo, user, version, withDatabase } from './helpers/migration.js';

// (RE2) ARKITEKTUR.md, "Recensioner", "Tabellen".

const VERSION = 17;
const STEPS = stepsUpTo(VERSION);
const EARLIER = stepsUpTo(VERSION - 1);

test('(RE2) en tom databas och varje tidigare version får samma schema, också efter en öppning till', async (t) => {
  assert.equal(REVIEWS_STEP.version, VERSION);
  const target = await newTarget(t);
  const expected = await withDatabase(target, STEPS, schema);
  assert.deepEqual(expected.version, [{ version: VERSION }]);
  assert.deepEqual(await withDatabase(target, STEPS, schema), expected);
  assert.deepEqual(
    expected.columns.filter((column) => column.table_name === 'reviews')
      .map((column) => `${column.column_name} ${column.data_type} ${column.collation_name ?? ''} ${column.is_nullable} ${column.column_default ?? ''}`),
    [
      'body text  NO ', 'created_at text C NO ', 'decided_at text C YES ', 'id text  NO ', 'name text  NO ', 'stars smallint  NO ', 'status text  NO ',
      'updated_at text C NO ', 'user_id text  NO '
    ]
  );
  for (let from = 2; from < VERSION; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, stepsUpTo(from), async () => {});
    assert.deepEqual(await withDatabase(older, STEPS, schema), expected, `från version ${from}`);
  }
});

test('(RE2) varje rad i varje tabell från version 16 är oförändrad, och den nya tabellen är tom', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, EARLIER, fillEveryTable);
  assert.equal(Object.hasOwn(before, 'reviews'), false);
  assert.equal(Object.values(before).every((rows) => rows.length > 0), true);
  await withDatabase(target, STEPS, async (db) => {
    assert.deepEqual(await version(db), [{ version: VERSION }]);
    assert.deepEqual(await allRows(db, Object.keys(before)), before);
    assert.deepEqual(await allRows(db, ['reviews']), { reviews: [] });
  });
});

const review = (userId, changes) => ({
  user_id: userId, id: `r-${userId}`, stars: 3, name: 'Siv', body: 'Bra och lätt', status: 'waiting', created_at: NOW, updated_at: NOW, decided_at: null, ...changes
});

test('(RE2) villkoren för en rad', async () => {
  await withDatabase(MEMORY_PATH, STEPS, async (db) => {
    const valid = [{ stars: 1 }, { stars: 5 }, { status: 'approved', decided_at: NOW }, { status: 'denied', decided_at: NOW }];
    for (const [index, changes] of valid.entries()) {
      await insert(db, 'users', user(`k-${index}`));
      await insert(db, 'reviews', review(`k-${index}`, changes));
    }
    await insert(db, 'users', user('anna'));
    const CHECK = '23514';
    for (const [name, code, changes] of [
      ['0 stjärnor', CHECK, { stars: 0 }],
      ['6 stjärnor', CHECK, { stars: 6 }],
      ['okänd status', CHECK, { status: 'annat', decided_at: NOW }],
      ['godkänd utan tid', CHECK, { status: 'approved' }],
      ['nekad utan tid', CHECK, { status: 'denied' }],
      ['väntande med tid', CHECK, { decided_at: NOW }],
      ['en andra recension från kontot', '23505', { user_id: 'k-0' }],
      ['samma id', '23505', { id: 'r-k-0' }],
      ['okänt konto', '23503', { user_id: 'okänd' }],
      ...['user_id', 'id', 'stars', 'name', 'body', 'status', 'created_at', 'updated_at'].map((column) => [`${column} saknas`, '23502', { [column]: null }])
    ]) {
      await assert.rejects(() => insert(db, 'reviews', review('anna', changes)), (error) => error.cause.code === code, name);
    }
    await write(db, "DELETE FROM users WHERE id = 'k-0'");
    assert.deepEqual((await readRows(db, 'SELECT user_id FROM reviews ORDER BY user_id')).map((row) => row.user_id), ['k-1', 'k-2', 'k-3']);
  });
});

test('(RE2) kastar steget står version 16 kvar utan tabellen', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steget avbröts');
  const broken = Object.freeze({
    version: VERSION,
    up: async (query, context) => {
      await REVIEWS_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...EARLIER, broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, EARLIER, async (db) => {
    assert.deepEqual(await version(db), [{ version: VERSION - 1 }]);
    assert.equal((await columnsByTable(db)).has('reviews'), false);
  });
});
