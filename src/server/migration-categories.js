import crypto from 'node:crypto';

import { migratedCategoryKey } from '../core/category.js';
import { monthOfIsoDate } from '../core/dates.js';
import { MONTH_CHECK } from './sql-checks.js';

// Kategoristeget, migreringssteg 3 (ARKITEKTUR.md del 13, "Databasen:
// kategoristeget"). Varje anrop av query är exakt en SQL-sats.

const VERSION = 3;

const CREATE_CATEGORIES = `
CREATE TABLE IF NOT EXISTS categories (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('income', 'fixed', 'variable', 'savings')),
  name        TEXT NOT NULL,
  icon        TEXT NOT NULL,
  color       TEXT NOT NULL,
  hidden      SMALLINT NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  created_at  TEXT COLLATE "C" NOT NULL
)`;

const CREATE_CATEGORY_SETTINGS = `
CREATE TABLE IF NOT EXISTS category_settings (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_key  TEXT COLLATE "C" NOT NULL,
  hidden        SMALLINT NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  name          TEXT,
  icon          TEXT,
  color         TEXT,
  created_at    TEXT COLLATE "C" NOT NULL,
  UNIQUE (user_id, category_key)
)`;

const CREATE_MIGRATION_LOG = `
CREATE TABLE IF NOT EXISTS migration_log (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  table_name  TEXT NOT NULL,
  kind        TEXT,
  from_value  TEXT NOT NULL,
  to_value    TEXT NOT NULL,
  row_count   INTEGER NOT NULL CHECK (row_count > 0),
  created_at  TEXT COLLATE "C" NOT NULL
)`;

const CREATE_ACCOUNT_NOTICES = `
CREATE TABLE IF NOT EXISTS account_notices (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  month       TEXT COLLATE "C" NOT NULL CHECK (month ${MONTH_CHECK}),
  shown_at    TEXT,
  created_at  TEXT COLLATE "C" NOT NULL,
  CONSTRAINT account_notices_kind_check CHECK (kind IN ('other_budget_moved')),
  UNIQUE (user_id, kind)
)`;

const CREATE_GOAL_COUNTING_START = `
CREATE TABLE IF NOT EXISTS goal_counting_start (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  from_month  TEXT COLLATE "C" NOT NULL CHECK (from_month ${MONTH_CHECK}),
  created_at  TEXT COLLATE "C" NOT NULL
)`;

const CREATE_SAVING_OVERLAP_DISMISSALS = `
CREATE TABLE IF NOT EXISTS saving_overlap_dismissals (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_key    TEXT COLLATE "C" NOT NULL,
  goal_id     TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  created_at  TEXT COLLATE "C" NOT NULL,
  UNIQUE (user_id, post_key, goal_id)
)`;

const ADD_SOURCE_COLUMN =
  "ALTER TABLE month_items ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'receipt'))";

// Står före omskrivningen, eftersom den läser den gamla nyckeln.
const INSERT_OTHER_BUDGET_NOTICES = `
INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at)
SELECT gen_random_uuid()::text, owners.user_id, 'other_budget_moved', ?, NULL, ?
  FROM (SELECT DISTINCT user_id FROM budgets WHERE category = 'other') AS owners
    ON CONFLICT (user_id, kind) DO NOTHING`;

const ITEM_GROUPS = (table) => `
SELECT user_id, kind, category, COUNT(*) AS n
  FROM ${table}
 GROUP BY user_id, kind, category
 ORDER BY user_id, kind, category`;

const BUDGET_GROUPS = `
SELECT user_id, category, COUNT(*) AS n
  FROM budgets
 GROUP BY user_id, category
 ORDER BY user_id, category`;

const UPDATE_ITEM_GROUP = (table) => `
UPDATE ${table}
   SET category = ?
 WHERE user_id = ?
   AND kind = ?
   AND category = ?`;

const UPDATE_BUDGET_GROUP = `
UPDATE budgets
   SET category = ?
 WHERE user_id = ?
   AND category = ?`;

const INSERT_LOG_ROW = `
INSERT INTO migration_log (id, user_id, version, table_name, kind, from_value, to_value, row_count, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const INSERT_COUNTING_START = `
INSERT INTO goal_counting_start (user_id, from_month, created_at)
SELECT id, ?, ?
  FROM users
    ON CONFLICT (user_id) DO NOTHING`;

async function rewriteTable(query, table, context, counts) {
  const budgets = table === 'budgets';
  const groups = (await query(budgets ? BUDGET_GROUPS : ITEM_GROUPS(table))).rows;
  for (const group of groups) {
    const kind = budgets ? null : group.kind;
    const to = migratedCategoryKey(group.category, kind, table);
    if (to === group.category) {
      continue;
    }
    if (budgets) {
      await query(UPDATE_BUDGET_GROUP, [to, group.user_id, group.category]);
    } else {
      await query(UPDATE_ITEM_GROUP(table), [to, group.user_id, kind, group.category]);
    }
    await query(INSERT_LOG_ROW, [
      crypto.randomUUID(),
      group.user_id,
      VERSION,
      table,
      kind,
      group.category,
      to,
      group.n,
      context.now
    ]);
    counts.rows += group.n;
    counts.accounts.add(group.user_id);
  }
}

async function up(query, context) {
  await query(CREATE_CATEGORIES);
  await query(CREATE_CATEGORY_SETTINGS);
  await query(CREATE_MIGRATION_LOG);
  await query(CREATE_ACCOUNT_NOTICES);
  await query(CREATE_GOAL_COUNTING_START);
  await query(CREATE_SAVING_OVERLAP_DISMISSALS);
  await query(ADD_SOURCE_COLUMN);

  const month = monthOfIsoDate(context.today);
  await query(INSERT_OTHER_BUDGET_NOTICES, [month, context.now]);

  const counts = { rows: 0, accounts: new Set() };
  for (const table of ['templates', 'month_items', 'budgets']) {
    await rewriteTable(query, table, context, counts);
  }

  await query(INSERT_COUNTING_START, [month, context.now]);

  context.log(`Migreringssteg ${VERSION}: ${counts.rows} rader fick ny kategori i ${counts.accounts.size} konton.`);
}

export const CATEGORIES_STEP = Object.freeze({ version: VERSION, up });
