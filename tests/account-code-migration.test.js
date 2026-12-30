import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { authenticate, logIn } from '../src/server/auth.js';
import { DATABASE_MESSAGES, DatabaseError, MIGRATION_STEPS, SCHEMA_VERSION, openDatabase, readRows, write } from '../src/server/db.js';
import { ACCOUNT_CODES_STEP } from '../src/server/migration-account-codes.js';

// (MG1) ARKITEKTUR.md, "Etapp 1", "Migreringssteg 7".

const NOW = '2026-12-28T10:00:00.000Z';
const QUIET = Object.freeze({ log: () => undefined, today: '2026-12-28', now: NOW });
const UP_TO_6 = Object.freeze(MIGRATION_STEPS.filter((step) => step.version <= 6));
const PASSWORD = 'ett gammalt lösenord';
const CHECK_VIOLATION = '23514';
const NEW_TABLES = Object.freeze(['account_codes', 'mail_requests']);

async function newTarget(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-konto-'));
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

async function tableNames(db) {
  const rows = await readRows(db, 'SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY table_name');
  return rows.map((row) => row.table_name);
}

async function schema(db) {
  return {
    version: await readRows(db, 'SELECT version FROM schema_version'),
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

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

// Värden som går in i varje kolumn, när den inte har ett eget nedan.
const COLUMN_VALUES = Object.freeze({
  kind: 'expense', interval: 'monthly', type: 'fixed', category: 'housing', month: '2026-12', from_month: '2026-12', to_month: null,
  start_date: '2026-12-01', occurred_on: '2026-12-02', due_date: '2026-12-03', anchor_date: '2026-12-03', target_date: '2027-06-01',
  made_on: '2026-12-04', original_due_on: null, icon: 'bolt', color: 'blue', skipped: 0, hidden: 0, succeeded: 1, is_bill: 1,
  remind_days: 3, bill_reference: null, amount_ore: 100, target_ore: 1000, source: 'manual', month_item_id: null,
  rates: '{}', category_key: 'electricity', post_key: 'item:x', version: 3, attempts: 0, row_count: 1, series_id: 'serie',
  template_id: 'templates-anna', goal_id: 'goals-anna', revoked_at: null, used_at: null, shown_at: null, paid_at: NOW, note: 'åäö'
});

// Två konton, och en rad i varje annan tabell. Kolumnerna läses ur databasen, så
// att en ny tabell i version 2 till 6 inte glöms bort.
async function fill(db) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(PASSWORD, salt, 64).toString('hex');
  for (const name of ['anna', 'berit']) {
    await write(db, 'INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)', [
      name, `${name}@example.se`, hash, salt.toString('hex'), NOW
    ]);
  }
  const columns = await readRows(
    db,
    'SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema() ORDER BY table_name, column_name'
  );
  const tables = new Map();
  for (const { table_name: table, column_name: column } of columns) {
    tables.set(table, [...(tables.get(table) ?? []), column]);
  }
  tables.delete('users');
  tables.delete('schema_version');
  const first = ['templates', 'goals', 'month_items'];
  const order = [...first, ...[...tables.keys()].filter((table) => !first.includes(table))];
  for (const table of order) {
    const names = tables.get(table);
    const values = names.map((column) => {
      if (column === 'id') {
        return table === 'exchange_rate_cache' ? 1 : `${table}-anna`;
      }
      if (column === 'user_id') {
        return 'anna';
      }
      if (column === 'token_hash') {
        return sha(`token-${table}`);
      }
      if (column === 'expires_at') {
        return '2027-01-20T10:00:00.000Z';
      }
      if (column === 'kind' && table === 'account_notices') {
        return 'bills_counted';
      }
      if (column === 'kind' && table === 'migration_log') {
        return null;
      }
      if (Object.hasOwn(COLUMN_VALUES, column)) {
        return COLUMN_VALUES[column];
      }
      return column.endsWith('_at') ? NOW : column;
    });
    await write(db, `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, values);
  }
}

async function allRows(db, tables) {
  const data = {};
  for (const table of tables) {
    data[table] = (await readRows(db, `SELECT * FROM ${table}`)).map((row) => JSON.stringify(row)).sort();
  }
  return data;
}

test('(MG1) en tom databas och databaser i version 2 till 6 får samma schema i den senaste versionen, också efter en öppning till', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, MIGRATION_STEPS, schema);
  assert.deepEqual(expected.version, [{ version: SCHEMA_VERSION }]);
  assert.deepEqual(await withDatabase(target, MIGRATION_STEPS, schema), expected);

  const of = (list, key) => list.filter((row) => NEW_TABLES.includes(row[key]));
  assert.deepEqual(
    of(expected.columns, 'table_name').map((c) => [c.table_name, c.column_name, c.data_type, c.collation_name, c.is_nullable].join(' ')),
    [
      'account_codes attempts integer  NO', 'account_codes code_hash text  NO', 'account_codes created_at text C NO',
      'account_codes expires_at text C NO', 'account_codes id text  NO', 'account_codes new_code_hash text  YES',
      'account_codes new_email text  YES', 'account_codes purpose text  NO', 'account_codes token_hash text  NO',
      'account_codes used_at text C YES', 'account_codes user_id text  NO',
      'mail_requests account_ref text  YES', 'mail_requests created_at text C NO', 'mail_requests email text  NO',
      'mail_requests id text  NO', 'mail_requests purpose text  NO', 'mail_requests request_ip text  NO'
    ]
  );
  assert.deepEqual(
    of(expected.constraints, 'name').filter((c) => c.type === 'f').map((c) => [c.name, c.text]),
    [['account_codes', 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE']]
  );
  const indexes = expected.indexes.map((row) => row.indexdef).filter((text) => /idx_(account_codes|mail_requests)/.test(text));
  assert.deepEqual(indexes.map((text) => text.match(/ON \w+\.(.*)$/)[1]), [
    'account_codes USING btree (user_id, created_at)',
    'mail_requests USING btree (account_ref, created_at)',
    'mail_requests USING btree (email, created_at)',
    'mail_requests USING btree (request_ip, created_at)'
  ]);

  for (let version = 2; version <= 6; version += 1) {
    const older = await newTarget(t);
    await withDatabase(older, MIGRATION_STEPS.filter((step) => step.version <= version), async (db) => {
      assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version }]);
    });
    assert.deepEqual(await withDatabase(older, MIGRATION_STEPS, schema), expected, `från version ${version}`);
  }
});

test('(MG1) version 6 med data: varje rad är oförändrad, sessionen gäller och kontot loggar in', async (t) => {
  const target = await newTarget(t);
  const before = await withDatabase(target, UP_TO_6, async (db) => {
    await fill(db);
    return allRows(db, (await tableNames(db)).filter((table) => table !== 'schema_version'));
  });
  for (const [table, rows] of Object.entries(before)) {
    assert.equal(rows.length, table === 'users' ? 2 : 1, table);
  }
  await withDatabase(target, MIGRATION_STEPS, async (db) => {
    // Steg 9 lägger till bindningstiden i mallarna.
    const templates = before.templates.map((row) => JSON.stringify({ ...JSON.parse(row), binding_until: null }));
    assert.deepEqual(await allRows(db, Object.keys(before)), { ...before, templates });
    assert.deepEqual(await allRows(db, NEW_TABLES), { account_codes: [], mail_requests: [] });
    assert.deepEqual(await authenticate(db, { token: 'token-sessions', now: NOW }), { userId: 'anna', email: 'anna@example.se' });
    assert.equal((await logIn(db, { email: 'berit@example.se', password: PASSWORD, now: NOW })).status, 204);
  });
});

test('(MG1) varje villkor i de nya tabellerna avvisar fel värden', async (t) => {
  const target = await newTarget(t);
  await withDatabase(target, MIGRATION_STEPS, async (db) => {
    await write(db, "INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES ('u', 'u@example.se', 'h', 's', ?)", [NOW]);
    let id = 0;
    const insert = (table, values) => {
      id += 1;
      const row = { id: `r${id}`, created_at: NOW, ...values };
      const names = Object.keys(row);
      return write(db, `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, Object.values(row));
    };
    const request = { purpose: 'reset', email: 'u@example.se', request_ip: 'ip' };
    let token = 0;
    const code = () => {
      token += 1;
      return { user_id: 'u', purpose: 'delete', token_hash: `t${token}`, code_hash: 'k', expires_at: NOW };
    };
    const email = { purpose: 'email', new_email: 'n@example.se', new_code_hash: 'n' };
    for (const [table, values] of [
      ['mail_requests', request],
      // Kontot behöver inte finnas: taken ska gälla också när det är raderat.
      ['mail_requests', { ...request, purpose: 'delete', account_ref: 'borta' }],
      ['mail_requests', { ...request, purpose: 'email', account_ref: null }],
      ['account_codes', code()],
      ['account_codes', { ...code(), ...email }]
    ]) {
      await insert(table, values);
    }
    const rejects = (table, values, sqlState = CHECK_VIOLATION) => (
      assert.rejects(() => insert(table, values), (error) => error.cause.code === sqlState, JSON.stringify(values))
    );
    await rejects('mail_requests', { ...request, purpose: 'annat' });
    await rejects('mail_requests', { ...request, account_ref: 'u' });
    await rejects('account_codes', { ...code(), purpose: 'reset' });
    await rejects('account_codes', { ...code(), attempts: -1 });
    await rejects('account_codes', { ...code(), user_id: 'finns-inte' }, '23503');
    await rejects('account_codes', { ...code(), new_email: 'n@example.se', new_code_hash: 'n' });
    await rejects('account_codes', { ...code(), purpose: 'email' });
    await rejects('account_codes', { ...code(), ...email, new_code_hash: null });
    await rejects('account_codes', { ...code(), new_code_hash: 'n' });
    await rejects('account_codes', { ...code(), token_hash: 't1' }, '23505');
    await write(db, 'DELETE FROM users');
    assert.deepEqual((await allRows(db, NEW_TABLES)).account_codes, []);
    assert.equal((await allRows(db, NEW_TABLES)).mail_requests.length, 3);
  });
});

test('(MG1) kastar steget står version 6 kvar utan tabellerna', async (t) => {
  const target = await newTarget(t);
  await withDatabase(target, UP_TO_6, async () => undefined);
  const interruption = new Error('steg 7 avbröts');
  const broken = Object.freeze({
    version: 7,
    up: async (query, context) => {
      await ACCOUNT_CODES_STEP.up(query, context);
      throw interruption;
    }
  });
  await assert.rejects(
    () => openDatabase(target, { ...QUIET, steps: [...UP_TO_6, broken] }),
    (error) => error instanceof DatabaseError && error.message === DATABASE_MESSAGES.openFailed && error.cause === interruption
  );
  await withDatabase(target, UP_TO_6, async (db) => {
    assert.deepEqual(await readRows(db, 'SELECT version FROM schema_version'), [{ version: 6 }]);
    assert.equal((await tableNames(db)).some((table) => NEW_TABLES.includes(table)), false);
  });
});
