import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { MIGRATION_STEPS, openDatabase, readRows, write } from '../../src/server/db.js';

// Gemensamt för testerna av migreringssteg 9 och framåt.

export const NOW = '2026-12-29T10:00:00.000Z';
export const QUIET = Object.freeze({ log: () => undefined, today: '2026-12-29', now: NOW });
export const stepsUpTo = (last) => MIGRATION_STEPS.filter((step) => step.version <= last);

export async function newTarget(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-steg-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'databas');
}

export async function withDatabase(target, steps, work) {
  const db = await openDatabase(target, { ...QUIET, steps });
  try {
    return await work(db);
  } finally {
    await db.close();
  }
}

export const version = (db) => readRows(db, 'SELECT version FROM schema_version');

export async function schema(db) {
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
export async function columnsByTable(db) {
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
  save_id: '00000000-0000-4000-8000-000000000001', remind_days: 3, bill_reference: null, amount_ore: 100, target_ore: 1000, month_item_id: null, category_key: 'electricity',
  version: 3, attempts: 0, row_count: 1, template_id: 'templates', goal_id: 'goals', purpose: 'delete', new_email: null,
  new_code_hash: null, note: 'åäö', source: 'manual', rates: '{}', binding_until: '2027-12-31', used: 1, answered_on: '2026-12-29', reminders: 1, monthly_report: 0, shares: 1, mine: 1, partner_share_ore: 50, spent_on: '2026-12-05', day: '2026-12-29', total: 1, partner_id: 'berit', post_key: 'item:x', revoked_at: null, used_at: null, shown_at: null, stars: 5, status: 'approved'
});
const KINDS = Object.freeze({ account_notices: 'bills_counted', mail_sends: 'code', migration_log: null });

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

export const insert = (db, table, row) => (
  write(db, `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row))
);

export const user = (id) => ({ id, email: `${id}@example.se`, password_hash: 'h', password_salt: 's', created_at: NOW });

export async function allRows(db, tables) {
  const data = {};
  for (const table of tables) {
    data[table] = (await readRows(db, `SELECT * FROM ${table}`)).map((row) => JSON.stringify(row)).sort();
  }
  return data;
}

// En rad i varje tabell, och ett andra konto när det finns en koppling att peka på. Ger alla rader som text per tabell, för en jämförelse efteråt.
export async function fillEveryTable(db) {
  const tables = await columnsByTable(db);
  if (tables.has('partner_links')) {
    await insert(db, 'users', user('berit'));
  }
  const first = ['users', 'templates', 'goals', 'month_items'];
  for (const table of [...first, ...[...tables.keys()].filter((name) => !first.includes(name))]) {
    const row = table === 'users' ? user('anna') : Object.fromEntries(tables.get(table).map((column) => [column, valueFor(table, column)]));
    await insert(db, table, row);
  }
  return allRows(db, tables.keys());
}
