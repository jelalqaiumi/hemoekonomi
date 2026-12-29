import crypto from 'node:crypto';

import { monthTotals, sumByKind } from '../core/budget.js';
import { compareMonths, firstDayOfMonth, isValidIsoMonth, monthOfIsoDate, nowIso, parseIsoDate, shiftMonth } from '../core/dates.js';
import { GOALS_CATEGORY_KEY } from '../core/category.js';
import { ITEM_KINDS, checkBillMonth } from '../core/item.js';
import { savingOverlaps } from '../core/overlap.js';
import { nextDueDate } from '../core/schedule.js';
import { readCategories } from './categories.js';
import { DatabaseError, getDatabase, readRows, transaction, write } from './db.js';

const NAME_COLLATOR = new Intl.Collator('sv');

const SQL_TEMPLATES = `
SELECT id, series_id, kind, name, amount_ore, category, interval, start_date,
       from_month, to_month, is_bill, remind_days, bill_reference, binding_until
  FROM templates
 WHERE user_id = ?
   AND from_month <= ?
   AND (to_month IS NULL OR to_month >= ?)`;

const SQL_SERIES_PAYMENTS = `
SELECT series_id, paid_at
  FROM bill_payments
 WHERE user_id = ?
   AND month = ?
   AND series_id IS NOT NULL`;

const SQL_OVERRIDES = `
SELECT template_id, amount_ore, skipped
  FROM overrides
 WHERE user_id = ?
   AND month = ?`;

const MONTH_ITEM_COLUMNS = `
SELECT i.id, i.month, i.kind, i.name, i.amount_ore, i.category, i.occurred_on, i.note,
       i.is_bill, i.remind_days, i.bill_reference, i.original_due_on, p.paid_at
  FROM month_items i
  LEFT JOIN bill_payments p ON p.month_item_id = i.id`;

const SQL_MONTH_ITEMS = `${MONTH_ITEM_COLUMNS}
 WHERE i.user_id = ?
   AND i.month = ?`;

const SQL_MONTH_ITEM_BY_ID = `${MONTH_ITEM_COLUMNS}
 WHERE i.user_id = ?
   AND i.id = ?`;

const SQL_INSERT_MONTH_ITEM = `
INSERT INTO month_items
  (id, user_id, month, kind, name, amount_ore, category, created_at, occurred_on, note,
   is_bill, remind_days, bill_reference)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const SQL_UPDATE_MONTH_ITEM = `
UPDATE month_items
   SET kind = ?, name = ?, amount_ore = ?, category = ?, occurred_on = ?, note = ?,
       is_bill = ?, remind_days = ?, bill_reference = ?
 WHERE user_id = ?
   AND id = ?`;

const SQL_DELETE_MONTH_ITEM = `
DELETE FROM month_items
 WHERE user_id = ?
   AND id = ?`;

const SQL_BUDGETS = `
SELECT category, amount_ore
  FROM budgets
 WHERE user_id = ?
   AND month = ?`;

const SQL_UPSERT_BUDGET = `
INSERT INTO budgets (id, user_id, month, category, amount_ore, created_at)
VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, month, category)
    DO UPDATE SET amount_ore = excluded.amount_ore`;

const SQL_DELETE_BUDGET = `
DELETE FROM budgets
 WHERE user_id = ?
   AND month = ?
   AND category = ?`;

const SQL_COUNTING_START = `
SELECT from_month
  FROM goal_counting_start
 WHERE user_id = ?`;

const SQL_COUNTED_DEPOSITS = `
SELECT d.id, d.goal_id, d.amount_ore, d.made_on, g.name AS goal_name
  FROM goal_deposits d
  JOIN goals g ON g.id = d.goal_id
 WHERE d.user_id = ?
   AND substr(d.made_on, 1, 7) = ?`;

// Varningen om samma pengar jämför med varje insättning i månaden, oavsett
// startmånaden; villkoret om startmånaden prövas i savingOverlaps.
const SQL_MONTH_DEPOSITS = `
SELECT goal_id, amount_ore
  FROM goal_deposits
 WHERE user_id = ?
   AND substr(made_on, 1, 7) = ?`;

const SQL_GOALS_FOR_OVERLAPS = `
SELECT id, name, created_at
  FROM goals
 WHERE user_id = ?`;

const SQL_OVERLAP_DISMISSALS = `
SELECT post_key, goal_id
  FROM saving_overlap_dismissals
 WHERE user_id = ?`;

const MONTH_MESSAGES = Object.freeze({
  countingStartMissing: 'Sparmålen kunde inte räknas in i månaden. Kontakta den som driftar appen.'
});

// En ändring som servern avvisar efter att ha läst raden i samma transaktion
// (spec 9, "Servern (paket 11)"). fieldError är null för en förfallen förekomst.
export class PostChangeRejected extends Error {
  constructor(fieldError) {
    super(fieldError === null ? 'förfallen förekomst' : fieldError.message);
    this.name = 'PostChangeRejected';
    this.fieldError = fieldError;
  }
}

// Fälten som inte är räkning, för en insättning.
const NO_BILL_FIELDS = Object.freeze({
  isBill: false,
  remindDays: null,
  billReference: null,
  originalDueOn: null,
  paidAt: null,
  startDate: null,
  bindingUntil: null
});

export const OVERVIEW_MIN_MONTHS = 1;
export const OVERVIEW_MAX_MONTHS = 36;
export const TREND_MONTHS = 6;

export async function readMonth(userId, month, { db = getDatabase() } = {}) {
  const firstDay = firstDayOfMonth(month);

  const templates = await readRows(db, SQL_TEMPLATES, [userId, month, month]);
  const overrides = await readRows(db, SQL_OVERRIDES, [userId, month]);
  const oneOffItems = await readRows(db, SQL_MONTH_ITEMS, [userId, month]);
  const seriesPayments = await readRows(db, SQL_SERIES_PAYMENTS, [userId, month]);
  const budgetRows = await readRows(db, SQL_BUDGETS, [userId, month]);
  const categories = await readCategories(userId, { db });
  const countingStart = await readRows(db, SQL_COUNTING_START, [userId]);
  if (countingStart.length === 0) {
    throw new DatabaseError(MONTH_MESSAGES.countingStartMissing);
  }

  const overrideByTemplateId = new Map(overrides.map((row) => [row.template_id, row]));
  const paidAtBySeriesId = new Map(seriesPayments.map((row) => [row.series_id, row.paid_at]));

  const items = [];
  for (const template of templates) {
    const dueDate = nextDueDate({ interval: template.interval, startDate: template.start_date }, firstDay);
    if (monthOfIsoDate(dueDate) !== month) {
      continue;
    }
    const override = overrideByTemplateId.get(template.id);
    if (override !== undefined && override.skipped === 1) {
      continue;
    }
    const overridden = override !== undefined;
    items.push({
      id: template.id,
      kind: template.kind,
      name: template.name,
      amountOre: overridden ? override.amount_ore : template.amount_ore,
      category: template.category,
      occurredOn: null,
      note: null,
      dueDate,
      recurring: true,
      seriesId: template.series_id,
      overridden,
      interval: template.interval,
      toMonth: template.to_month,
      goalId: null,
      isBill: template.is_bill === 1,
      remindDays: template.remind_days,
      billReference: template.bill_reference,
      originalDueOn: null,
      paidAt: paidAtBySeriesId.get(template.series_id) ?? null,
      startDate: template.start_date,
      bindingUntil: template.binding_until
    });
  }

  for (const row of oneOffItems) {
    items.push(toMonthItem(row));
  }

  // Insättningarna räknas som sparande från och med kontots startmånad.
  if (compareMonths(month, countingStart[0].from_month) >= 0) {
    for (const deposit of await readRows(db, SQL_COUNTED_DEPOSITS, [userId, month])) {
      items.push({
        id: deposit.id,
        kind: 'saving',
        name: deposit.goal_name,
        amountOre: deposit.amount_ore,
        category: GOALS_CATEGORY_KEY,
        occurredOn: deposit.made_on,
        note: null,
        dueDate: null,
        recurring: false,
        seriesId: null,
        overridden: false,
        interval: null,
        toMonth: null,
        goalId: deposit.goal_id,
        ...NO_BILL_FIELDS
      });
    }
  }

  items.sort(compareItems);
  const overlaps = savingOverlaps({
    month,
    startMonth: countingStart[0].from_month,
    items: items.filter((item) => item.goalId === null),
    deposits: (await readRows(db, SQL_MONTH_DEPOSITS, [userId, month])).map((row) => ({ goalId: row.goal_id, amountOre: row.amount_ore })),
    goals: (await readRows(db, SQL_GOALS_FOR_OVERLAPS, [userId])).map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at })),
    dismissals: (await readRows(db, SQL_OVERLAP_DISMISSALS, [userId])).map((row) => ({ postKey: row.post_key, goalId: row.goal_id }))
  });
  return { items, totals: monthTotals(items), budgets: budgetLines(budgetRows, items, categories), overlaps };
}

function budgetLines(budgetRows, items, categories) {
  const amountByCategory = new Map(budgetRows.map((row) => [row.category, row.amount_ore]));
  const lines = [];
  for (const { key: category } of categories) {
    if (!amountByCategory.has(category)) {
      continue;
    }
    const amountOre = amountByCategory.get(category);
    const spentOre = sumByKind(items.filter((item) => item.category === category), 'expense');
    lines.push({ category, amountOre, spentOre, leftOre: amountOre - spentOre });
  }
  return lines;
}

export async function readOverview(userId, endMonth, count, { db = getDatabase() } = {}) {
  if (!isValidIsoMonth(endMonth)) {
    throw new RangeError(`readOverview kräver en månad på formen ÅÅÅÅ-MM, fick "${String(endMonth)}".`);
  }
  if (!Number.isInteger(count) || count < OVERVIEW_MIN_MONTHS || count > OVERVIEW_MAX_MONTHS) {
    throw new RangeError(`readOverview kräver ett antal månader mellan ${OVERVIEW_MIN_MONTHS} och ${OVERVIEW_MAX_MONTHS}, fick "${String(count)}".`);
  }

  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const month = shiftMonth(endMonth, -offset);
    months.push({ month, ...(await readMonth(userId, month, { db })).totals });
  }

  const januaryOffset = parseIsoDate(firstDayOfMonth(endMonth)).month - 1;
  const yearItems = [];
  for (let offset = januaryOffset; offset >= 0; offset -= 1) {
    for (const item of (await readMonth(userId, shiftMonth(endMonth, -offset), { db })).items) {
      yearItems.push(item);
    }
  }
  const savedThisYear = sumByKind(yearItems, 'saving');

  return { months, savedThisYear };
}

// Summorna för månaderna i sexmånadersdiagrammet som ligger före de två som
// GET /api/manad/<månad> redan läser, äldst först. Månader före 0000-01 finns
// inte och utelämnas.
export async function readEarlierTotals(userId, month, { db = getDatabase() } = {}) {
  const { year, month: monthNumber } = parseIsoDate(firstDayOfMonth(month));
  const monthsBefore = 12 * year + monthNumber - 1;
  const rows = [];
  for (let offset = Math.min(TREND_MONTHS - 1, monthsBefore); offset >= 2; offset -= 1) {
    const earlierMonth = shiftMonth(month, -offset);
    const { totals } = await readMonth(userId, earlierMonth, { db });
    rows.push({ month: earlierMonth, ...totals });
  }
  return rows;
}

// Räkningsfälten som sparas för ett utkast: isBill null sparas som av.
function billColumns(draft) {
  return draft?.isBill === true
    ? { isBill: 1, remindDays: draft.remindDays, billReference: draft.billReference ?? null }
    : { isBill: 0, remindDays: null, billReference: null };
}

export async function addMonthItem(userId, month, draft, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  requireMonth('addMonthItem', month);
  const id = makeId();
  const bill = billColumns(draft);
  await write(db, SQL_INSERT_MONTH_ITEM, [
    id,
    userId,
    month,
    draft?.kind,
    draft?.name,
    draft?.amountOre,
    draft?.category,
    now,
    draft?.occurredOn ?? null,
    draft?.note ?? null,
    bill.isBill,
    bill.remindDays,
    bill.billReference
  ]);
  const row = await findMonthItem(db, userId, id);
  return row === null ? null : toMonthItem(row);
}

// keptBillErrors: felen ur checkBillRules och B8, i den ordningen, som gäller när
// radens is_bill behålls som på; anroparen räknar dem ur samma kropp med växeln på.
export async function updateMonthItem(userId, itemId, draft, { db = getDatabase(), keptBillErrors = [] } = {}) {
  return await transaction(db, async () => {
    const current = await findMonthItem(db, userId, itemId);
    if (current === null) {
      return null;
    }
    if (current.original_due_on !== null) {
      throw new PostChangeRejected(null);
    }
    let bill;
    if (draft?.isBill === null || draft?.isBill === undefined) {
      bill = { isBill: current.is_bill, remindDays: current.remind_days, billReference: current.bill_reference };
      if (bill.isBill === 1 && keptBillErrors.length > 0) {
        throw new PostChangeRejected(keptBillErrors[0]);
      }
    } else {
      bill = billColumns(draft);
    }
    const monthError = checkBillMonth(bill.isBill === 1, draft?.occurredOn ?? null, current.month);
    if (monthError !== null) {
      throw new PostChangeRejected(monthError);
    }
    await write(db, SQL_UPDATE_MONTH_ITEM, [
      draft?.kind,
      draft?.name,
      draft?.amountOre,
      draft?.category,
      draft?.occurredOn ?? null,
      draft?.note ?? null,
      bill.isBill,
      bill.remindDays,
      bill.billReference,
      userId,
      itemId
    ]);
    const row = await findMonthItem(db, userId, itemId);
    return row === null ? null : toMonthItem(row);
  });
}

export async function removeMonthItem(userId, itemId, { db = getDatabase() } = {}) {
  const result = await write(db, SQL_DELETE_MONTH_ITEM, [userId, itemId]);
  return result.changes > 0;
}

export async function readMonthItem(userId, itemId, { db = getDatabase() } = {}) {
  const row = await findMonthItem(db, userId, itemId);
  return row === null ? null : toMonthItem(row);
}

async function findMonthItem(db, userId, itemId) {
  const rows = await readRows(db, SQL_MONTH_ITEM_BY_ID, [userId, itemId]);
  return rows.length === 0 ? null : rows[0];
}

function toMonthItem(row) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    amountOre: row.amount_ore,
    category: row.category,
    occurredOn: row.occurred_on,
    note: row.note,
    dueDate: row.is_bill === 1 ? (row.original_due_on ?? row.occurred_on) : null,
    recurring: false,
    seriesId: null,
    overridden: false,
    interval: null,
    toMonth: null,
    goalId: null,
    isBill: row.is_bill === 1,
    remindDays: row.remind_days,
    billReference: row.bill_reference,
    originalDueOn: row.original_due_on,
    paidAt: row.paid_at ?? null,
    startDate: null,
    bindingUntil: null
  };
}

function compareItems(a, b) {
  const kindOrder = ITEM_KINDS.indexOf(a.kind) - ITEM_KINDS.indexOf(b.kind);
  if (kindOrder !== 0) {
    return kindOrder;
  }
  const nameOrder = NAME_COLLATOR.compare(a.name, b.name);
  if (nameOrder !== 0) {
    return nameOrder;
  }
  if (a.id < b.id) {
    return -1;
  }
  if (a.id > b.id) {
    return 1;
  }
  return 0;
}

function requireMonth(functionName, month) {
  if (!isValidIsoMonth(month)) {
    throw new RangeError(`${functionName} kräver en månad på formen ÅÅÅÅ-MM, fick "${String(month)}".`);
  }
}

const SQL_INSERT_TEMPLATE = `
INSERT INTO templates
  (id, user_id, series_id, kind, name, amount_ore, category, interval,
   start_date, from_month, to_month, created_at, is_bill, remind_days, bill_reference, binding_until)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const SQL_TEMPLATE_BY_ID = `
SELECT id, series_id, kind, name, amount_ore, category, interval, start_date,
       from_month, to_month, is_bill, remind_days, bill_reference, binding_until
  FROM templates
 WHERE user_id = ?
   AND id = ?`;

const SQL_TEMPLATE_VERSION_FOR_MONTH = `
SELECT id, series_id, kind, name, amount_ore, category, interval, start_date,
       from_month, to_month, is_bill, remind_days, bill_reference, binding_until
  FROM templates
 WHERE user_id = ?
   AND series_id = ?
   AND from_month <= ?
   AND (to_month IS NULL OR to_month >= ?)`;

const SQL_END_TEMPLATE_VERSION = `
UPDATE templates
   SET to_month = ?
 WHERE user_id = ?
   AND series_id = ?
   AND from_month < ?
   AND (to_month IS NULL OR to_month >= ?)`;

const SQL_DELETE_TEMPLATES_FROM = `
DELETE FROM templates
 WHERE user_id = ?
   AND series_id = ?
   AND from_month >= ?`;

// Svaret på kvartalsfrågan försvinner med seriens sista version.
const SQL_DELETE_UNUSED_CHECK = `
DELETE FROM subscription_checks
 WHERE user_id = ?
   AND series_id = ?
   AND NOT EXISTS (SELECT 1 FROM templates WHERE user_id = ? AND series_id = ?)`;

const SQL_DELETE_TEMPLATES_FROM_EXCEPT = `
DELETE FROM templates
 WHERE user_id = ?
   AND series_id = ?
   AND from_month >= ?
   AND id <> ?`;

const SQL_UPDATE_TEMPLATE_IN_PLACE = `
UPDATE templates
   SET kind = ?, name = ?, amount_ore = ?, category = ?, interval = ?, to_month = ?,
       start_date = ?, is_bill = ?, remind_days = ?, bill_reference = ?, binding_until = ?
 WHERE user_id = ?
   AND id = ?`;

const SQL_DELETE_SERIES_PAYMENTS_FROM = `
DELETE FROM bill_payments
 WHERE user_id = ?
   AND series_id = ?
   AND month >= ?`;

const SQL_UPSERT_OVERRIDE = `
INSERT INTO overrides (id, user_id, template_id, month, amount_ore, skipped, created_at)
SELECT ?, t.user_id, t.id, ?, ?::integer, ?::smallint, ?
  FROM templates t
 WHERE t.user_id = ?
   AND t.id = ?
    ON CONFLICT (template_id, month)
    DO UPDATE SET amount_ore = excluded.amount_ore, skipped = excluded.skipped`;

const SQL_DELETE_OVERRIDE = `
DELETE FROM overrides
 WHERE user_id = ?
   AND template_id = ?
   AND month = ?`;

export async function addTemplate(userId, month, draft, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  requireMonth('addTemplate', month);
  const id = makeId();
  const bill = billColumns(draft);
  await write(db, SQL_INSERT_TEMPLATE, [
    id,
    userId,
    id,
    draft?.kind,
    draft?.name,
    draft?.amountOre,
    draft?.category,
    draft?.interval,
    bill.isBill === 1 ? draft.dueDate : firstDayOfMonth(month),
    month,
    draft?.toMonth ?? null,
    now,
    bill.isBill,
    bill.remindDays,
    bill.billReference,
    draft?.bindingUntil ?? null
  ]);
  const row = await findTemplate(db, userId, id);
  return row === null ? null : toTemplate(row);
}

export async function endTemplate(userId, seriesId, month, { db = getDatabase() } = {}) {
  requireMonth('endTemplate', month);
  const previous = shiftMonth(month, -1);
  return await transaction(db, async () => {
    const ended = await write(db, SQL_END_TEMPLATE_VERSION, [previous, userId, seriesId, month, month]);
    const removed = await write(db, SQL_DELETE_TEMPLATES_FROM, [userId, seriesId, month]);
    await write(db, SQL_DELETE_SERIES_PAYMENTS_FROM, [userId, seriesId, month]);
    await write(db, SQL_DELETE_UNUSED_CHECK, [userId, seriesId, userId, seriesId]);
    return ended.changes + removed.changes > 0;
  });
}

// keptBillError: felet ur checkBillRules som gäller när versionens is_bill
// behålls som på; anroparen räknar det med den nya kind och kategorins typ.
export async function changeTemplateFrom(userId, seriesId, month, draft, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID(), keptBillError = null } = {}) {
  requireMonth('changeTemplateFrom', month);
  const previous = shiftMonth(month, -1);
  const changedId = await transaction(db, async () => {
    const rows = await readRows(db, SQL_TEMPLATE_VERSION_FOR_MONTH, [userId, seriesId, month, month]);
    if (rows.length === 0) {
      return null;
    }
    const current = rows[0];

    let bill;
    let startDate;
    if (draft?.isBill === null || draft?.isBill === undefined) {
      bill = { isBill: current.is_bill, remindDays: current.remind_days, billReference: current.bill_reference };
      startDate = current.start_date;
      if (bill.isBill === 1 && keptBillError !== null) {
        throw new PostChangeRejected(keptBillError);
      }
    } else {
      bill = billColumns(draft);
      startDate = bill.isBill === 1 ? draft.dueDate : current.start_date;
    }

    // Saknas nyckeln kommer kroppen från en äldre flik: bindningstiden står kvar.
    const keptBinding = draft?.bindingUntil === undefined ? current.binding_until : draft.bindingUntil;
    const bindingUntil = draft?.kind === 'expense' ? keptBinding : null;

    if (compareMonths(previous, current.from_month) < 0) {
      await write(db, SQL_DELETE_TEMPLATES_FROM_EXCEPT, [userId, seriesId, month, current.id]);
      await write(db, SQL_UPDATE_TEMPLATE_IN_PLACE, [
        draft?.kind,
        draft?.name,
        draft?.amountOre,
        draft?.category,
        draft?.interval,
        draft?.toMonth ?? null,
        startDate,
        bill.isBill,
        bill.remindDays,
        bill.billReference,
        bindingUntil,
        userId,
        current.id
      ]);
      return current.id;
    }

    const id = makeId();
    await write(db, SQL_DELETE_TEMPLATES_FROM_EXCEPT, [userId, seriesId, month, current.id]);
    await write(db, SQL_END_TEMPLATE_VERSION, [previous, userId, seriesId, month, month]);
    await write(db, SQL_INSERT_TEMPLATE, [
      id,
      userId,
      current.series_id,
      draft?.kind,
      draft?.name,
      draft?.amountOre,
      draft?.category,
      draft?.interval,
      startDate,
      month,
      draft?.toMonth ?? null,
      now,
      bill.isBill,
      bill.remindDays,
      bill.billReference,
      bindingUntil
    ]);
    return id;
  });
  if (changedId === null) {
    return null;
  }
  const row = await findTemplate(db, userId, changedId);
  return row === null ? null : toTemplate(row);
}

export async function setOverride(userId, templateId, month, amountOre, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  requireMonth('setOverride', month);
  const result = await write(db, SQL_UPSERT_OVERRIDE, [makeId(), month, amountOre, 0, now, userId, templateId]);
  return result.changes > 0;
}

export async function skipMonth(userId, templateId, month, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  requireMonth('skipMonth', month);
  const result = await write(db, SQL_UPSERT_OVERRIDE, [makeId(), month, null, 1, now, userId, templateId]);
  return result.changes > 0;
}

export async function clearOverride(userId, templateId, month, { db = getDatabase() } = {}) {
  requireMonth('clearOverride', month);
  const result = await write(db, SQL_DELETE_OVERRIDE, [userId, templateId, month]);
  return result.changes > 0;
}

export async function setBudget(userId, month, category, amountOre, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  requireMonth('setBudget', month);
  await write(db, SQL_UPSERT_BUDGET, [makeId(), userId, month, category, amountOre, now]);
}

export async function removeBudget(userId, month, category, { db = getDatabase() } = {}) {
  requireMonth('removeBudget', month);
  const result = await write(db, SQL_DELETE_BUDGET, [userId, month, category]);
  return result.changes > 0;
}

export async function readTemplate(userId, templateId, { db = getDatabase() } = {}) {
  const row = await findTemplate(db, userId, templateId);
  return row === null ? null : toTemplate(row);
}

async function findTemplate(db, userId, templateId) {
  const rows = await readRows(db, SQL_TEMPLATE_BY_ID, [userId, templateId]);
  return rows.length === 0 ? null : rows[0];
}

function toTemplate(row) {
  return {
    id: row.id,
    seriesId: row.series_id,
    kind: row.kind,
    name: row.name,
    amountOre: row.amount_ore,
    category: row.category,
    interval: row.interval,
    startDate: row.start_date,
    fromMonth: row.from_month,
    toMonth: row.to_month,
    isBill: row.is_bill === 1,
    remindDays: row.remind_days,
    billReference: row.bill_reference,
    bindingUntil: row.binding_until
  };
}
