import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { DATABASE_MESSAGES, DatabaseError, MEMORY_PATH, MIGRATION_STEPS, SCHEMA_VERSION, openDatabase, readRows, write } from '../src/server/db.js';
import { SAVE_REQUESTS_STEP } from '../src/server/migration-save-requests.js';

// (ID1) ARKITEKTUR.md, "Etapp 5", "Migreringssteg 8".

const NOW = '2026-12-29T10:00:00.000Z';
const QUIET = Object.freeze({ log: () => undefined, today: '2026-12-29', now: NOW });
const UP_TO_7 = Object.freeze(MIGRATION_STEPS.filter((step) => step.version <= 7));
const TABLE = 'save_requests';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const SAVE_ID = '00000000-0000-4000-8000-000000000001';

async function newTarget(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-sparid-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'databas');
}

async function withDatabase(target, steps, work) {
  const db = await openDatabase(target, { ...QUIET, steps });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

const version = (db) => readRows(db, 'SELECT version FROM schema_version');

async function schema(db) {
  return {
    version: await version(db),
    columns: await readRows(
      db,
      `SELECT table_name, column_name, data_type, collation_name, is_nullable, column_default
         FROM information_schema.columns WHERE table_schema = current_schema() ORDER BY table_name, column_name`
    ),
    constraints: await readRows(
      db,
      `SELECT conrelid::regclass::text AS name, contype::text AS type, pg_get_constraintdef(oid) AS text
         FROM pg_constraint WHERE connamespace = current_schema()::regnamespace ORDER BY 1, 3`
    ),
    indexes: await readRows(db, 'SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() ORDER BY indexname')
  };
}

// Tabellerna och deras kolumner, utom schema_version. En ny tabell glöms då inte bort.
async function columnsByTable(db) {
  const tables = new Map();
  for (const { table_name: table, column_name: column } of await readRows(
    db,
    'SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema() ORDER BY table_name, column_name'
  )) {
    tables.set(table, [...(tables.get(table) ?? []), column]);
  }
  tables.delete('schema_version');
  return tables;
}

const VALUES = Object.freeze({
  user_id: 'anna', interval: 'monthly', type: 'fixed', category: 'housing', month: '2026-12', from_month: '2026-12', to_month: null,
  start_date: '2026-12-01', occurred_on: '2026-12-02', due_date: '2026-12-03', anchor_date: '2026-12-03', target_date: '2027-06-01',
  made_on: '2026-12-04', original_due_on: null, icon: 'bolt', color: 'blue', skipped: 0, hidden: 0, succeeded: 1, is_bill: 1,
  remind_days: 3, bill_reference: null, amount_ore: 100, target_ore: 1000, month_item_id: null, category_key: 'electricity',
  version: 3, attempts: 0, row_count: 1, template_id: 'templates', goal_id: 'goals', purpose: 'delete', new_email: null,
  new_code_hash: null, note: 'åäö', source: 'manual', rates: '{}', post_key: 'item:x', revoked_at: null, used_at: null, shown_at: null
});
const KINDS = Object.freeze({ account_notices: 'bills_counted', migration_log: null });

function valueFor(table, column) {
  if (column === 'id') {
    return table === 'exchange_rate_cache' ? 1 : table;
  }
  if (column === 'kind') {
    return Object.hasOwn(KINDS, table) ? KINDS[table] : 'expense';
  }
  if (Object.hasOwn(VALUES, column)) {
    return VALUES[column];
  }
  return column.endsWith('_at') ? NOW : `${table} ${column}`;
}

const insert = (db, table, row) => (
  write(db, `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row))
);

const user = (id) => ({ id, email: `${id}@example.se`, password_hash: 'h', password_salt: 's', created_at: NOW });
const saveRequest = (changes) => ({ user_id: 'anna', save_id: SAVE_ID, content_hash: 'h', row_id: 'x', created_at: NOW, ...changes });

async function allRows(db, tables) {
  const data = {};
  for (const table of tables) {
    data[table] = (await readRows(db, `SELECT * FROM ${table}`)).map((row) => JSON.stringify(row)).sort();
  }
  return data;
}

test('(ID1) en tom databas och databaser i version 2 till 7 får samma schema i den senaste versionen, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, MIGRATION_STEPS, schema);
  assert.deepEqual(expected.version, [{ version: SCHEMA_VERSION }]);
  assert.deepEqual(await withDatabase(target, MIGRATION_STEPS, schema), expected);
  assert.deepEqual(
    expected.columns.filter((c) => c.table_name === TABLE).map((c) => [c.column_name, c.data_type, c.collation_name, c.is_nullable].join(' ')),
    ['content_hash text  NO', 'created_at text C NO', 'row_id text  NO', 'save_id text  NO', 'user_id text  NO']
  );
  assert.deepEqual(expected.constraints.filter((c) => c.name === TABLE && c.type !== 'n').map((c) => c.text), [
    'CHECK ((length(save_id) = 36))', 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE', 'PRIMARY KEY (user_id, save_id)'
  ]);
  for (let from = 2; from <= 7; from += 1) {
    const older = await newTarget(t);
    await withDatabase(older, MIGRATION_STEPS.filter((step) => step.version <= from), async (db) => {
      assert.deepEqual(await version(db), [{ version: from }]);
    });
    assert.deepEqual(await withDatabase(older, MIGRATION_STEPS, schema), expected, `från version ${from}`);
  }
});

test('(ID1) version 7 med en rad i varje tabell är oförändrad i den senaste versionen', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, UP_TO_7, async (db) => {
    const tables = await columnsByTable(db);
    const first = ['users', 'templates', 'goals', 'month_items'];
    for (const table of [...first, ...[...tables.keys()].filter((name) => !first.includes(name))]) {
      const row = table === 'users' ? user('anna') : Object.fromEntries(tables.get(table).map((column) => [column, valueFor(table, column)]));
      await insert(db, table, row);
    }
    return allRows(db, tables.keys());
  });
  assert.equal(Object.keys(before).length, 22);
  for (const [table, rows] of Object.entries(before)) {
    assert.equal(rows.length, 1, table);
  }
  await withDatabase(target, MIGRATION_STEPS, async (db) => {
    assert.deepEqual(await version(db), [{ version: SCHEMA_VERSION }]);
    // Steg 9 lägger till bindningstiden i mallarna.
    const templates = before.templates.map((row) => JSON.stringify({ ...JSON.parse(row), binding_until: null }));
    assert.deepEqual(await allRows(db, Object.keys(before)), { ...before, templates });
    assert.deepEqual(await allRows(db, [TABLE]), { [TABLE]: [] });
  });
});

test('(ID1) id:t har 36 tecken, gäller per konto och försvinner med kontot', async () => {
  await withDatabase(MEMORY_PATH, MIGRATION_STEPS, async (db) => {
    await insert(db, 'users', user('anna'));
    await insert(db, 'users', user('berit'));
    for (const saveId of [SAVE_ID.slice(1), `${SAVE_ID}0`]) {
      await assert.rejects(() => insert(db, TABLE, saveRequest({ save_id: saveId })), (error) => error.cause.code === CHECK_VIOLATION, saveId);
    }
    await insert(db, TABLE, saveRequest());
    await insert(db, TABLE, saveRequest({ user_id: 'berit' }));
    await assert.rejects(() => insert(db, TABLE, saveRequest({ row_id: 'y' })), (error) => error.cause.code === UNIQUE_VIOLATION);
    await write(db, "DELETE FROM users WHERE id = 'anna'");
    assert.deepEqual(await readRows(db, 'SELECT user_id FROM save_requests'), [{ user_id: 'berit' }]);
  });
});

test('(ID1) kastar steget står version 7 kvar utan tabellen', async (t) => {
  const target = await newTarget(t);
  const interruption = new Error('steg 8 avbröts');
  const broken = Object.freeze({
    version: 8,
    up: async (query, context) => {
      await SAVE_REQUESTS_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...UP_TO_7, broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, UP_TO_7, async (db) => {
    assert.deepEqual(await version(db), [{ version: 7 }]);
    assert.equal((await columnsByTable(db)).has(TABLE), false);
  });
});
