import {
  addMonthsClamped,
  compareIsoDates,
  compareMonths,
  daysBetween,
  firstDayOfMonth,
  isValidIsoDate,
  monthOfIsoDate,
  shiftMonth
} from './dates.js';
import { checkAmountSek, checkInterval, checkName, isPlainObject } from './entry.js';
import { sekToOre } from './money.js';
import { normalizeName } from './names.js';
import { MONTHS_PER_PERIOD, nextDueDate } from './schedule.js';

export const BILL_STATUSES = Object.freeze(['betald', 'forfallen', 'paminnelse', 'kommande']);

const [PAID, OVERDUE, REMINDER, UPCOMING] = BILL_STATUSES;

export const REMIND_DAYS_MIN = 0;
export const REMIND_DAYS_MAX = 30;
export const REMIND_DAYS_DEFAULT = 3;

export const BILL_REFERENCE_MAX_LENGTH = 60;

const UPCOMING_WINDOW_MONTHS = 12;

const NAME_COLLATOR = new Intl.Collator('sv');

const MESSAGES = Object.freeze({
  dueDate: 'Förfallodag måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD.',
  interval: 'Välj Engångs, månadsvis, kvartalsvis, halvårsvis eller årsvis.',
  remindDays: `Påminn mig mellan ${REMIND_DAYS_MIN} och ${REMIND_DAYS_MAX} dagar innan.`,
  billReferenceNotText: 'Anteckningen måste vara text.',
  billReferenceTooLong: `Anteckningen får vara högst ${BILL_REFERENCE_MAX_LENGTH} tecken.`
});

export function billStatus(bill, today) {
  if (!isPlainObject(bill)) {
    throw new RangeError('billStatus kräver en räkning som objekt.');
  }
  if (!isValidBillPaidAt(bill.paidAt)) {
    throw new RangeError(`billStatus kräver ett paidAt som en icke-tom sträng eller null, fick "${String(bill.paidAt)}".`);
  }
  if (!isValidRemindDays(bill.remindDays)) {
    throw new RangeError(`billStatus kräver ett remindDays mellan ${REMIND_DAYS_MIN} och ${REMIND_DAYS_MAX}, fick "${String(bill.remindDays)}".`);
  }
  if (bill.paidAt !== null) {
    return PAID;
  }
  if (compareIsoDates(bill.dueDate, today) < 0) {
    return OVERDUE;
  }
  if (daysUntilDue(bill.dueDate, today) <= bill.remindDays) {
    return REMINDER;
  }
  return UPCOMING;
}

export function daysUntilDue(dueDate, today) {
  return daysBetween(today, dueDate);
}

export function billDaysText(daysUntil) {
  if (!Number.isInteger(daysUntil)) {
    throw new RangeError(`billDaysText kräver ett heltal dagar, fick "${String(daysUntil)}".`);
  }
  const antal = Math.abs(daysUntil);
  if (daysUntil <= -2) {
    return `Förföll för ${antal} dagar sedan`;
  }
  if (daysUntil === -1) {
    return 'Förföll igår';
  }
  if (daysUntil === 0) {
    return 'Förfaller idag';
  }
  if (daysUntil === 1) {
    return 'Förfaller imorgon';
  }
  return `Förfaller om ${antal} dagar`;
}

export function nextBillDueDate(bill, today) {
  if (!isPlainObject(bill)) {
    throw new RangeError('nextBillDueDate kräver en räkning som objekt.');
  }
  if (!Object.hasOwn(MONTHS_PER_PERIOD, bill.interval)) {
    throw new RangeError(`nextBillDueDate kräver ett känt interval, fick "${String(bill.interval)}".`);
  }
  const series = { interval: bill.interval, startDate: bill.anchorDate };
  const afterPaid = addMonthsClamped(bill.dueDate, MONTHS_PER_PERIOD[bill.interval]);
  const from = compareIsoDates(today, afterPaid) > 0 ? today : afterPaid;
  return nextDueDate(series, from);
}

export function validateBillDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const errors = [];
  const value = {};

  const name = checkName(source.name);
  if (name.message) {
    errors.push({ field: 'name', message: name.message });
  } else {
    value.name = name.value;
  }

  const amount = checkAmountSek(source.amountSek);
  if (amount.message) {
    errors.push({ field: 'amountSek', message: amount.message });
  } else {
    value.amountOre = sekToOre(amount.value);
  }

  const dueDate = checkBillDueDate(source.dueDate);
  if (dueDate.message) {
    errors.push({ field: 'dueDate', message: dueDate.message });
  } else {
    value.dueDate = dueDate.value;
  }

  const interval = checkBillInterval(source.interval);
  if (interval.message) {
    errors.push({ field: 'interval', message: interval.message });
  } else {
    value.interval = interval.value;
  }

  const remindDays = checkRemindDays(source.remindDays);
  if (remindDays.message) {
    errors.push({ field: 'remindDays', message: remindDays.message });
  } else {
    value.remindDays = remindDays.value;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value };
}

export function checkBillDueDate(raw) {
  if (typeof raw !== 'string') {
    return { message: MESSAGES.dueDate };
  }
  const trimmed = raw.trim();
  if (!isValidIsoDate(trimmed)) {
    return { message: MESSAGES.dueDate };
  }
  return { value: trimmed };
}

function checkBillInterval(raw) {
  if (raw === undefined || raw === null) {
    return { value: null };
  }
  if (typeof raw !== 'string') {
    return { message: MESSAGES.interval };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null };
  }
  const result = checkInterval(trimmed);
  if (result.message) {
    return { message: MESSAGES.interval };
  }
  return { value: result.value };
}

export function checkRemindDays(raw) {
  if (raw === undefined || raw === null) {
    return { value: REMIND_DAYS_DEFAULT };
  }
  let days = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') {
      return { value: REMIND_DAYS_DEFAULT };
    }
    if (trimmed.length > 4 || !/^-?\d{1,3}$/.test(trimmed)) {
      return { message: MESSAGES.remindDays };
    }
    days = Number(trimmed);
  }
  if (!isValidRemindDays(days)) {
    return { message: MESSAGES.remindDays };
  }
  return { value: days };
}

export function checkBillReference(raw) {
  if (raw === undefined || raw === null) {
    return { value: null };
  }
  if (typeof raw !== 'string') {
    return { message: MESSAGES.billReferenceNotText };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null };
  }
  if (trimmed.length > 2 * BILL_REFERENCE_MAX_LENGTH) {
    return { message: MESSAGES.billReferenceTooLong };
  }
  if ([...trimmed].length > BILL_REFERENCE_MAX_LENGTH) {
    return { message: MESSAGES.billReferenceTooLong };
  }
  return { value: trimmed };
}

export function normalizeBillName(name) {
  if (typeof name !== 'string') {
    throw new RangeError('normalizeBillName kräver namnet som en sträng.');
  }
  return normalizeName(name);
}

export function sameBillName(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    throw new RangeError('sameBillName kräver två namn som strängar.');
  }
  return normalizeBillName(a) === normalizeBillName(b);
}

const UPCOMING_LISTS = Object.freeze(['versions', 'overrides', 'payments', 'items']);

export function upcomingBills(input) {
  if (!isPlainObject(input)) {
    throw new RangeError('upcomingBills kräver ett objekt.');
  }
  const { today } = input;
  if (!isValidIsoDate(today)) {
    throw new RangeError(`upcomingBills kräver ett dagens datum på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".`);
  }
  for (const name of UPCOMING_LISTS) {
    if (!Array.isArray(input[name])) {
      throw new RangeError(`upcomingBills kräver ${name} som en lista.`);
    }
  }
  const { versions, overrides, payments, items } = input;
  const lastMonth = shiftMonth(monthOfIsoDate(today), UPCOMING_WINDOW_MONTHS);
  const result = [];

  const seriesIds = [...new Set(versions.map((version) => version.seriesId))];
  for (const seriesId of seriesIds) {
    const series = versions.filter((version) => version.seriesId === seriesId);
    const firstMonth = series.map((version) => version.fromMonth).sort(compareMonths)[0];
    for (let mo = firstMonth; compareMonths(mo, lastMonth) <= 0; mo = shiftMonth(mo, 1)) {
      const version = series.find(
        (candidate) => compareMonths(candidate.fromMonth, mo) <= 0
          && (candidate.toMonth === null || compareMonths(candidate.toMonth, mo) >= 0)
      );
      if (version === undefined) {
        continue;
      }
      const dueDate = nextDueDate({ interval: version.interval, startDate: version.startDate }, firstDayOfMonth(mo));
      if (monthOfIsoDate(dueDate) !== mo) {
        continue;
      }
      const override = overrides.find((row) => row.templateId === version.id && row.month === mo);
      if (override !== undefined && override.skipped) {
        continue;
      }
      if (payments.some((row) => row.seriesId === seriesId && row.month === mo)) {
        continue;
      }
      result.push(occurrence({
        id: `series:${seriesId}:${mo}`,
        seriesId,
        itemId: null,
        month: mo,
        name: version.name,
        amountOre: override === undefined ? version.amountOre : override.amountOre,
        category: version.category,
        dueDate,
        originalDueOn: null,
        remindDays: version.remindDays,
        billReference: version.billReference
      }, today));
      if (compareIsoDates(dueDate, today) >= 0) {
        break;
      }
    }
  }

  for (const item of items) {
    if (payments.some((row) => row.monthItemId === item.id)) {
      continue;
    }
    result.push(occurrence({
      id: `item:${item.id}`,
      seriesId: null,
      itemId: item.id,
      month: item.month,
      name: item.name,
      amountOre: item.amountOre,
      category: item.category,
      dueDate: item.originalDueOn ?? item.occurredOn,
      originalDueOn: item.originalDueOn,
      remindDays: item.remindDays,
      billReference: item.billReference
    }, today));
  }

  return result.sort(compareBillOccurrences);
}

function occurrence(fields, today) {
  return {
    ...fields,
    paidAt: null,
    daysUntil: daysUntilDue(fields.dueDate, today),
    status: billStatus({ dueDate: fields.dueDate, remindDays: fields.remindDays, paidAt: null }, today)
  };
}

export function compareBillOccurrences(a, b) {
  const byDate = compareIsoDates(a.dueDate, b.dueDate);
  if (byDate !== 0) {
    return byDate;
  }
  const byName = NAME_COLLATOR.compare(a.name, b.name);
  if (byName !== 0) {
    return byName;
  }
  if (a.id < b.id) {
    return -1;
  }
  if (a.id > b.id) {
    return 1;
  }
  return 0;
}

export function reminderNoticeText(reminders) {
  if (!Array.isArray(reminders)) {
    throw new RangeError('reminderNoticeText kräver en lista.');
  }
  let overdue = 0;
  let soon = 0;
  for (let i = 0; i < reminders.length; i += 1) {
    const element = reminders[i];
    if (!isPlainObject(element) || (element.status !== OVERDUE && element.status !== REMINDER)) {
      throw new RangeError(`reminderNoticeText kräver påminnelser, fick "${String(element?.status)}" på plats ${i}.`);
    }
    if (element.status === OVERDUE) {
      overdue += 1;
    } else {
      soon += 1;
    }
  }
  if (reminders.length === 0) {
    throw new RangeError('reminderNoticeText kräver minst en påminnelse.');
  }
  const parts = [];
  if (overdue === 1) {
    parts.push('1 räkning har förfallit.');
  }
  if (overdue >= 2) {
    parts.push(`${overdue} räkningar har förfallit.`);
  }
  if (soon === 1) {
    parts.push('1 räkning förfaller snart.');
  }
  if (soon >= 2) {
    parts.push(`${soon} räkningar förfaller snart.`);
  }
  return parts.join(' ');
}

function isValidRemindDays(value) {
  return Number.isInteger(value) && value >= REMIND_DAYS_MIN && value <= REMIND_DAYS_MAX;
}

function isValidBillPaidAt(value) {
  return value === null || (typeof value === 'string' && value.trim() !== '');
}
