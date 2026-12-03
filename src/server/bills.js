import crypto from 'node:crypto';

import { upcomingBills } from '../core/bill.js';
import { firstDayOfMonth, isValidIsoDate, isValidIsoMonth, monthOfIsoDate, nowIso } from '../core/dates.js';
import { nextDueDate } from '../core/schedule.js';
import { getDatabase, readRows, transaction, write } from './db.js';

// Räkningarna som en egenskap hos posten (ARKITEKTUR.md del 13, spec 9):
// listan över förekomster och "Markera som betald".

const SQL_BILL_VERSIONS = `
SELECT id, series_id, name, amount_ore, category, interval, start_date, from_month, to_month,
       remind_days, bill_reference
  FROM templates
 WHERE user_id = ?
   AND is_bill = 1`;

const SQL_BILL_OVERRIDES = `
SELECT o.template_id, o.month, o.amount_ore, o.skipped
  FROM overrides o
  JOIN templates t ON t.id = o.template_id
 WHERE o.user_id = ?
   AND t.is_bill = 1`;

const SQL_PAYMENTS = `
SELECT series_id, month_item_id, month, paid_at
  FROM bill_payments
 WHERE user_id = ?`;

const SQL_BILL_ITEMS = `
SELECT id, month, name, amount_ore, category, occurred_on, original_due_on, remind_days, bill_reference
  FROM month_items
 WHERE user_id = ?
   AND is_bill = 1`;

const SQL_BILL_VERSION_FOR_MONTH = `
SELECT id, interval, start_date
  FROM templates
 WHERE user_id = ?
   AND series_id = ?
   AND is_bill = 1
   AND from_month <= ?
   AND (to_month IS NULL OR to_month >= ?)`;

const SQL_SKIPPED = `
SELECT 1
  FROM overrides
 WHERE user_id = ?
   AND template_id = ?
   AND month = ?
   AND skipped = 1`;

const SQL_BILL_ITEM = `
SELECT id, month
  FROM month_items
 WHERE user_id = ?
   AND id = ?
   AND is_bill = 1`;

const SQL_INSERT_SERIES_PAYMENT = `
INSERT INTO bill_payments (id, user_id, series_id, month_item_id, month, paid_at, created_at)
VALUES (?, ?, ?, NULL, ?, ?, ?)
    ON CONFLICT (user_id, series_id, month) DO NOTHING`;

const SQL_INSERT_ITEM_PAYMENT = `
INSERT INTO bill_payments (id, user_id, series_id, month_item_id, month, paid_at, created_at)
VALUES (?, ?, NULL, ?, ?, ?, ?)
    ON CONFLICT (month_item_id) DO NOTHING`;

const SERIES_KEY = /^series:([^\s:/]+):(\d{4}-\d{2})$/;
const ITEM_KEY = /^item:([^\s:/]+)$/;

export async function readUpcomingBills(userId, today, { db = getDatabase() } = {}) {
  requireToday('readUpcomingBills', today);
  const versions = await readRows(db, SQL_BILL_VERSIONS, [userId]);
  const overrides = await readRows(db, SQL_BILL_OVERRIDES, [userId]);
  const payments = await readRows(db, SQL_PAYMENTS, [userId]);
  const items = await readRows(db, SQL_BILL_ITEMS, [userId]);
  return upcomingBills({
    versions: versions.map((row) => ({
      id: row.id,
      seriesId: row.series_id,
      name: row.name,
      amountOre: row.amount_ore,
      category: row.category,
      interval: row.interval,
      startDate: row.start_date,
      fromMonth: row.from_month,
      toMonth: row.to_month,
      remindDays: row.remind_days,
      billReference: row.bill_reference
    })),
    overrides: overrides.map((row) => ({
      templateId: row.template_id,
      month: row.month,
      amountOre: row.amount_ore,
      skipped: row.skipped === 1
    })),
    payments: payments.map((row) => ({
      seriesId: row.series_id,
      monthItemId: row.month_item_id,
      month: row.month,
      paidAt: row.paid_at
    })),
    items: items.map((row) => ({
      id: row.id,
      month: row.month,
      name: row.name,
      amountOre: row.amount_ore,
      category: row.category,
      occurredOn: row.occurred_on,
      originalDueOn: row.original_due_on,
      remindDays: row.remind_days,
      billReference: row.bill_reference
    })),
    today
  });
}

export async function markOccurrencePaid(userId, key, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  return await transaction(db, async () => {
    const series = typeof key === 'string' ? SERIES_KEY.exec(key) : null;
    if (series !== null && isValidIsoMonth(series[2])) {
      const [, seriesId, month] = series;
      const versions = await readRows(db, SQL_BILL_VERSION_FOR_MONTH, [userId, seriesId, month, month]);
      if (versions.length === 0) {
        return false;
      }
      const version = versions[0];
      const dueDate = nextDueDate({ interval: version.interval, startDate: version.start_date }, firstDayOfMonth(month));
      if (monthOfIsoDate(dueDate) !== month) {
        return false;
      }
      if ((await readRows(db, SQL_SKIPPED, [userId, version.id, month])).length > 0) {
        return false;
      }
      await write(db, SQL_INSERT_SERIES_PAYMENT, [makeId(), userId, seriesId, month, now, now]);
      return true;
    }
    const item = typeof key === 'string' ? ITEM_KEY.exec(key) : null;
    if (item !== null) {
      const rows = await readRows(db, SQL_BILL_ITEM, [userId, item[1]]);
      if (rows.length === 0) {
        return false;
      }
      await write(db, SQL_INSERT_ITEM_PAYMENT, [makeId(), userId, rows[0].id, rows[0].month, now, now]);
      return true;
    }
    return false;
  });
}

function requireToday(functionName, today) {
  if (!isValidIsoDate(today)) {
    throw new RangeError(`${functionName} kräver ett dagens datum på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".`);
  }
}
