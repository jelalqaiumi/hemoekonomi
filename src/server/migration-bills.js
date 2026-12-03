import crypto from 'node:crypto';

import { sameBillName } from '../core/bill.js';
import { STANDARD_CATEGORIES } from '../core/category.js';
import { addMonthsClamped, compareIsoDates, compareMonths, firstDayOfMonth, monthOfIsoDate, shiftMonth } from '../core/dates.js';
import { checkName } from '../core/entry.js';
import { MONTHS_PER_PERIOD, nextDueDate } from '../core/schedule.js';
import { DATE_CHECK, MONTH_CHECK } from './sql-checks.js';

// Räkningssteget, migreringssteg 4 (ARKITEKTUR.md del 13, spec 9, "Databasen:
// räkningssteget"). Varje anrop av query är exakt en SQL-sats.

const VERSION = 4;

const NAME_TABLES = Object.freeze(['templates', 'month_items', 'bills']);

const ADD_COLUMNS = Object.freeze([
  'ALTER TABLE templates ADD COLUMN IF NOT EXISTS is_bill SMALLINT NOT NULL DEFAULT 0 CHECK (is_bill IN (0, 1))',
  'ALTER TABLE templates ADD COLUMN IF NOT EXISTS remind_days INTEGER',
  'ALTER TABLE templates ADD COLUMN IF NOT EXISTS bill_reference TEXT',
  'ALTER TABLE month_items ADD COLUMN IF NOT EXISTS is_bill SMALLINT NOT NULL DEFAULT 0 CHECK (is_bill IN (0, 1))',
  'ALTER TABLE month_items ADD COLUMN IF NOT EXISTS remind_days INTEGER',
  'ALTER TABLE month_items ADD COLUMN IF NOT EXISTS bill_reference TEXT',
  'ALTER TABLE month_items ADD COLUMN IF NOT EXISTS original_due_on TEXT COLLATE "C"'
]);

const BILL_ROW_CHECK =
  '(is_bill = 1 AND kind = \'expense\' AND remind_days IS NOT NULL AND remind_days >= 0 AND remind_days <= 30)';
const NO_BILL_ROW_CHECK = '(is_bill = 0 AND remind_days IS NULL AND bill_reference IS NULL)';

const CONSTRAINTS = Object.freeze([
  ['templates', 'templates_bill_check', `CHECK (${BILL_ROW_CHECK} OR ${NO_BILL_ROW_CHECK})`],
  [
    'month_items',
    'month_items_bill_check',
    `CHECK ((is_bill = 1 AND kind = 'expense' AND remind_days IS NOT NULL AND remind_days >= 0 AND remind_days <= 30 AND occurred_on IS NOT NULL) OR ${NO_BILL_ROW_CHECK})`
  ],
  [
    'month_items',
    'month_items_original_due_check',
    `CHECK (original_due_on IS NULL OR (original_due_on ${DATE_CHECK} AND is_bill = 1 AND original_due_on < occurred_on))`
  ],
  ['account_notices', 'account_notices_kind_check', "CHECK (kind IN ('other_budget_moved', 'bills_counted'))"]
]);

const CREATE_BILL_PAYMENTS = `
CREATE TABLE IF NOT EXISTS bill_payments (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id      TEXT,
  month_item_id  TEXT REFERENCES month_items(id) ON DELETE CASCADE,
  month          TEXT COLLATE "C" NOT NULL CHECK (month ${MONTH_CHECK}),
  paid_at        TEXT COLLATE "C" NOT NULL,
  created_at     TEXT COLLATE "C" NOT NULL,
  CONSTRAINT bill_payments_target_check CHECK ((series_id IS NULL) <> (month_item_id IS NULL)),
  UNIQUE (user_id, series_id, month),
  UNIQUE (month_item_id)
)`;

const SQL_BILLS = `
SELECT id, user_id, name, amount_ore, due_date, anchor_date, interval, remind_days, paid_at, created_at
  FROM bills
 ORDER BY created_at, id`;

const SQL_CANDIDATE_VERSIONS = `
SELECT id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month
  FROM templates
 WHERE user_id = ?
   AND from_month <= ?
   AND (to_month IS NULL OR to_month >= ?)`;

const SQL_EXISTING_SERIES = 'SELECT DISTINCT series_id FROM templates';

const SQL_CUSTOM_CATEGORY_TYPE = `
SELECT type
  FROM categories
 WHERE user_id = ?
   AND id = ?`;

const SQL_VERSION_OVERRIDES = `
SELECT month, amount_ore, skipped
  FROM overrides
 WHERE template_id = ?`;

const SQL_MARK_VERSION = `
UPDATE templates
   SET is_bill = 1, remind_days = ?
 WHERE id = ?`;

const SQL_END_VERSION = `
UPDATE templates
   SET to_month = ?
 WHERE id = ?`;

const SQL_INSERT_TEMPLATE = `
INSERT INTO templates
  (id, user_id, series_id, kind, name, amount_ore, category, interval,
   start_date, from_month, to_month, created_at, is_bill, remind_days, bill_reference)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL)`;

const SQL_MOVE_OVERRIDES = `
UPDATE overrides SET template_id = ? WHERE user_id = ? AND template_id = ? AND month >= ?`;

const SQL_MARK_LATER_VERSIONS = `
UPDATE templates
   SET is_bill = 1, remind_days = ?
 WHERE user_id = ?
   AND series_id = ?
   AND from_month > ?
   AND kind = 'expense'`;

const SQL_INSERT_ITEM = `
INSERT INTO month_items
  (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, note,
   source, is_bill, remind_days, bill_reference, original_due_on)
VALUES (?, ?, ?, 'expense', ?, ?, ?, ?, ?, NULL, 'manual', 1, ?, NULL, ?)`;

const SQL_INSERT_PAYMENT = `
INSERT INTO bill_payments (id, user_id, series_id, month_item_id, month, paid_at, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?)`;

const SQL_DELETE_BILL = `
DELETE FROM bills
 WHERE id = ?`;

const SQL_KEPT_LOGGED = `
SELECT 1
  FROM migration_log
 WHERE user_id = ?
   AND version = 4
   AND table_name = 'bills'
   AND to_value = 'kept'`;

const SQL_INSERT_LOG_ROW = `
INSERT INTO migration_log (id, user_id, version, table_name, kind, from_value, to_value, row_count, created_at)
VALUES (?, ?, ?, 'bills', NULL, 'bills', ?, ?, ?)`;

const SQL_INSERT_NOTICE = `
INSERT INTO account_notices (id, user_id, kind, month, shown_at, created_at)
VALUES (?, ?, 'bills_counted', ?, NULL, ?)
    ON CONFLICT (user_id, kind) DO NOTHING`;

const LOG_VALUES = Object.freeze(['linked', 'new_template', 'new_month_item', 'overdue_month_item', 'kept']);
const NOTICE_VALUES = Object.freeze(['new_template', 'new_month_item', 'overdue_month_item']);

const STANDARD_TYPE_BY_KEY = new Map(STANDARD_CATEGORIES.map((row) => [row.key, row.type]));

function newId() {
  return crypto.randomUUID();
}

// Steg 1: befintliga namn i NFC (beslut 43). Bara rader där värdet skiljer sig,
// och inte där NFC ger ett namn som checkName avvisar.
async function rewriteNamesToNfc(query) {
  for (const table of NAME_TABLES) {
    const rows = (await query(`SELECT id, name FROM ${table}`)).rows;
    for (const row of rows) {
      const nfc = row.name.normalize('NFC');
      if (nfc === row.name || checkName(nfc).message !== undefined) {
        continue;
      }
      await query(`UPDATE ${table} SET name = ? WHERE id = ?`, [nfc, row.id]);
    }
  }
}

function occurrenceIn(version, month) {
  const dueDate = nextDueDate({ interval: version.interval, startDate: version.start_date }, firstDayOfMonth(month));
  return monthOfIsoDate(dueDate) === month ? dueDate : null;
}

async function categoryType(query, userId, key) {
  if (STANDARD_TYPE_BY_KEY.has(key)) {
    return STANDARD_TYPE_BY_KEY.get(key);
  }
  const rows = (await query(SQL_CUSTOM_CATEGORY_TYPE, [userId, key])).rows;
  return rows.length === 0 ? null : rows[0].type;
}

// Matchningen, villkor V2 till V11 (spec 9, "Matchningen, villkor för villkor").
async function findMatch(query, bill, m, M, linkedSeries, existingSeries) {
  const earlier = compareMonths(m, M) <= 0 ? m : M;
  const later = compareMonths(m, M) <= 0 ? M : m;
  const versions = (await query(SQL_CANDIDATE_VERSIONS, [bill.user_id, earlier, later])).rows;
  const candidates = [];
  for (const version of versions) {
    if (linkedSeries.has(version.series_id)) {
      continue;
    }
    if (!existingSeries.has(version.series_id)) {
      continue;
    }
    if ((await categoryType(query, bill.user_id, version.category)) !== 'fixed') {
      continue;
    }
    if (!sameBillName(version.name, bill.name)) {
      continue;
    }
    if (version.interval !== bill.interval) {
      continue;
    }
    const overrides = (await query(SQL_VERSION_OVERRIDES, [version.id])).rows;
    const override = overrides.find((row) => row.month === m);
    const skippedInM = override !== undefined && override.skipped === 1;
    const amountOre = override !== undefined && !skippedInM ? override.amount_ore : version.amount_ore;
    if (amountOre !== bill.amount_ore) {
      continue;
    }
    if (skippedInM || occurrenceIn(version, m) !== bill.due_date) {
      continue;
    }
    candidates.push({ version, overrides });
  }
  return candidates.length === 1 ? candidates[0] : null;
}

async function insertOverdue(query, bill, M, dueDate, category, createdAt) {
  await query(SQL_INSERT_ITEM, [
    newId(),
    bill.user_id,
    M,
    bill.name,
    bill.amount_ore,
    category,
    createdAt,
    firstDayOfMonth(M),
    bill.remind_days,
    dueDate
  ]);
}

async function insertPayment(query, bill, { seriesId = null, itemId = null, month }, now) {
  await query(SQL_INSERT_PAYMENT, [newId(), bill.user_id, seriesId, itemId, month, bill.paid_at, now]);
}

function accountCounts(perAccount, userId) {
  if (!perAccount.has(userId)) {
    perAccount.set(userId, { linked: 0, new_template: 0, new_month_item: 0, overdue_month_item: 0, kept: 0, months: [] });
  }
  return perAccount.get(userId);
}

async function linkBill(query, bill, match, m, M, context, account) {
  const { version: V, overrides } = match;
  const F = m;

  // 1. De hoppade månaderna strikt mellan m och M, räknade före delningen.
  for (let h = shiftMonth(m, 1); compareMonths(h, M) < 0; h = shiftMonth(h, 1)) {
    const dueDate = occurrenceIn(V, h);
    if (dueDate === null) {
      continue;
    }
    if (overrides.some((row) => row.month === h && row.skipped === 1)) {
      await insertOverdue(query, bill, M, dueDate, V.category, context.now);
      account.overdue_month_item += 1;
      account.months.push(M);
    }
  }

  // 2. Markeringen eller delningen av V.
  if (V.from_month === F) {
    await query(SQL_MARK_VERSION, [bill.remind_days, V.id]);
  } else {
    const id = newId();
    await query(SQL_END_VERSION, [shiftMonth(F, -1), V.id]);
    await query(SQL_INSERT_TEMPLATE, [
      id,
      bill.user_id,
      V.series_id,
      V.kind,
      V.name,
      V.amount_ore,
      V.category,
      V.interval,
      V.start_date,
      F,
      V.to_month,
      context.now,
      bill.remind_days
    ]);
    await query(SQL_MOVE_OVERRIDES, [id, bill.user_id, V.id, F]);
  }

  // 3. Senare versioner av serien med slaget expense.
  await query(SQL_MARK_LATER_VERSIONS, [bill.remind_days, bill.user_id, V.series_id, V.from_month]);

  // 4. R11: förfallodagen räknas som betald (beslut 51).
  if (bill.paid_at !== null) {
    await insertPayment(query, bill, { seriesId: V.series_id, month: m }, context.now);
  }
  account.linked += 1;
}

async function newSeries(query, bill, m, M, context, account) {
  const id = newId();
  const fromMonth = compareMonths(m, M) > 0 ? m : M;
  await query(SQL_INSERT_TEMPLATE, [
    id,
    bill.user_id,
    id,
    'expense',
    bill.name,
    bill.amount_ore,
    'other_fixed',
    bill.interval,
    bill.anchor_date,
    fromMonth,
    null,
    bill.created_at,
    bill.remind_days
  ]);
  account.new_template += 1;
  account.months.push(fromMonth);

  if (compareMonths(m, M) < 0) {
    // R4: en förfallen förekomst per obetalt förfallodatum före M.
    const firstOfM = firstDayOfMonth(M);
    const dates = bill.paid_at === null ? [bill.due_date] : [];
    const step = MONTHS_PER_PERIOD[bill.interval];
    for (let k = 0; ; k += 1) {
      const date = addMonthsClamped(bill.anchor_date, k * step);
      if (compareIsoDates(date, firstOfM) >= 0) {
        break;
      }
      if (compareIsoDates(date, bill.due_date) > 0) {
        dates.push(date);
      }
    }
    for (const date of dates) {
      await insertOverdue(query, bill, M, date, 'other_fixed', context.now);
    }
    if (dates.length > 0) {
      account.overdue_month_item += dates.length;
      account.months.push(M);
    }
  }

  if (bill.paid_at !== null) {
    await insertPayment(query, bill, { seriesId: id, month: m }, context.now);
  }
}

async function oneOffBill(query, bill, m, M, context, account) {
  if (compareMonths(m, M) < 0) {
    if (bill.paid_at !== null) {
      account.kept += 1;
      return false;
    }
    await insertOverdue(query, bill, M, bill.due_date, 'other_variable', bill.created_at);
    account.overdue_month_item += 1;
    account.months.push(M);
    return true;
  }
  const id = newId();
  await query(SQL_INSERT_ITEM, [
    id,
    bill.user_id,
    m,
    bill.name,
    bill.amount_ore,
    'other_variable',
    bill.created_at,
    bill.due_date,
    bill.remind_days,
    null
  ]);
  if (bill.paid_at !== null) {
    await insertPayment(query, bill, { itemId: id, month: m }, context.now);
  }
  account.new_month_item += 1;
  account.months.push(m);
  return true;
}

async function up(query, context) {
  await rewriteNamesToNfc(query);
  for (const sql of ADD_COLUMNS) {
    await query(sql);
  }
  for (const [table, name, check] of CONSTRAINTS) {
    await query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${name}`);
    await query(`ALTER TABLE ${table} ADD CONSTRAINT ${name} ${check}`);
  }
  await query(CREATE_BILL_PAYMENTS);

  const M = monthOfIsoDate(context.today);
  const perAccount = new Map();
  const linkedSeries = new Set();
  const existingSeries = new Set((await query(SQL_EXISTING_SERIES)).rows.map((row) => row.series_id));
  let linked = 0;
  let fresh = 0;
  let kept = 0;

  for (const bill of (await query(SQL_BILLS)).rows) {
    const account = accountCounts(perAccount, bill.user_id);
    const m = monthOfIsoDate(bill.due_date);
    if (bill.interval === null) {
      if (await oneOffBill(query, bill, m, M, context, account)) {
        fresh += 1;
        await query(SQL_DELETE_BILL, [bill.id]);
      } else {
        kept += 1;
      }
      continue;
    }
    const match = await findMatch(query, bill, m, M, linkedSeries, existingSeries);
    if (match !== null) {
      linkedSeries.add(match.version.series_id);
      await linkBill(query, bill, match, m, M, context, account);
      linked += 1;
    } else {
      await newSeries(query, bill, m, M, context, account);
      fresh += 1;
    }
    await query(SQL_DELETE_BILL, [bill.id]);
  }

  for (const [userId, account] of perAccount) {
    for (const value of LOG_VALUES) {
      if (account[value] === 0) {
        continue;
      }
      if (value === 'kept' && (await query(SQL_KEPT_LOGGED, [userId])).rows.length > 0) {
        continue;
      }
      await query(SQL_INSERT_LOG_ROW, [newId(), userId, VERSION, value, account[value], context.now]);
    }
    if (NOTICE_VALUES.some((value) => account[value] > 0)) {
      const month = [...account.months].sort(compareMonths)[0];
      await query(SQL_INSERT_NOTICE, [newId(), userId, month, context.now]);
    }
  }

  context.log(
    `Migreringssteg ${VERSION}: ${linked} räkningar kopplades till en befintlig fast kostnad, ${fresh} blev nya poster och ${kept} står kvar i bills, i ${perAccount.size} konton.`
  );
}

export const BILLS_STEP = Object.freeze({ version: VERSION, up });
