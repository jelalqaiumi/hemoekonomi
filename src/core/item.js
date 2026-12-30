import { checkBillDueDate, checkBillReference, checkRemindDays } from './bill.js';
import { CATEGORY_TYPES, checkBudgetCategory, checkItemCategory, findCategory } from './category.js';
import { compareMonths, isValidIsoDate, isValidIsoMonth, monthOfIsoDate } from './dates.js';
import { checkAmountSek, checkInterval, checkName, isPlainObject } from './entry.js';
import { sekToOre } from './money.js';

const NOTE_MAX_LENGTH = 200;

const MESSAGES = Object.freeze({
  kind: 'Välj inkomst, utgift eller sparande.',
  toMonthFormat: 'Till och med måste anges som ÅÅÅÅ-MM, eller lämnas tomt.',
  toMonthBeforeFrom: 'Till och med kan inte vara före den månad posten gäller från.',
  overrideShape: 'Ange ett belopp för månaden, eller att posten ska hoppas över.',
  occurredOn: 'Datum måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD, eller lämnas tomt.',
  noteNotText: 'Kommentaren måste vara text.',
  noteTooLong: `Kommentaren får vara högst ${NOTE_MAX_LENGTH} tecken.`,
  isBill: 'Räkning måste vara på eller av.',
  billNotExpense: 'Bara en utgift kan vara en räkning.',
  billNotFixed: 'En återkommande räkning måste ha en kategori för fasta kostnader.',
  billWithoutDate: 'En räkning måste ha ett datum: dagen den förfaller.',
  billOutsideMonth: 'Datumet för en räkning måste ligga i den månad posten gäller.',
  bindingKind: 'Bindningstid kan bara anges för utgifter.',
  bindingUntil: 'Bindningstiden måste anges som ÅÅÅÅ-MM-DD.'
});

export const ITEM_KINDS = Object.freeze(['income', 'expense', 'saving']);

export const ITEM_KIND_LABELS = Object.freeze({
  income: 'Inkomst',
  expense: 'Utgift',
  saving: 'Sparande'
});

export function isItemKind(value) {
  return ITEM_KINDS.includes(value);
}

// Namnet på formen NFC, som är den som sparas och räknas.
export function checkStoredName(raw) {
  const name = checkName(raw);
  return name.message ? name : checkName(name.value.normalize('NFC'));
}

function checkSharedFields(source, categories) {
  const errors = [];
  const value = {};

  if (!isItemKind(source.kind)) {
    errors.push({ field: 'kind', message: MESSAGES.kind });
  } else {
    value.kind = source.kind;
  }

  const name = checkStoredName(source.name);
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

  const category = checkItemCategory(source.category, source.kind, categories);
  if (category.message) {
    errors.push({ field: 'category', message: category.message });
  } else {
    value.category = category.value;
  }

  return { errors, value };
}

export function checkBillRules({ isBill, kind, categoryType, recurring }) {
  if (isBill !== true) {
    return null;
  }
  if (isItemKind(kind) && kind !== 'expense') {
    return { field: 'isBill', message: MESSAGES.billNotExpense };
  }
  if (recurring === true && CATEGORY_TYPES.includes(categoryType) && categoryType !== 'fixed') {
    return { field: 'isBill', message: MESSAGES.billNotFixed };
  }
  return null;
}

export function checkBillMonth(isBill, occurredOn, month) {
  if (isBill !== true || !isValidIsoDate(occurredOn)) {
    return null;
  }
  if (monthOfIsoDate(occurredOn) !== month) {
    return { field: 'occurredOn', message: MESSAGES.billOutsideMonth };
  }
  return null;
}

function checkBillFields(source, value, errors, recurring, categories) {
  if (source.isBill !== undefined && source.isBill !== true && source.isBill !== false) {
    errors.push({ field: 'isBill', message: MESSAGES.isBill });
  } else {
    value.isBill = source.isBill === undefined ? null : source.isBill;
  }
  const isBill = source.isBill === true;

  const rule = checkBillRules({
    isBill: source.isBill,
    kind: source.kind,
    categoryType: value.category === undefined ? null : findCategory(categories, value.category).type,
    recurring
  });
  if (rule !== null) {
    errors.push(rule);
  }

  const remindDays = isBill ? checkRemindDays(source.remindDays) : { value: null };
  if (remindDays.message) {
    errors.push({ field: 'remindDays', message: remindDays.message });
  } else {
    value.remindDays = remindDays.value;
  }

  const reference = isBill ? checkBillReference(source.billReference) : { value: null };
  if (reference.message) {
    errors.push({ field: 'billReference', message: reference.message });
  } else {
    value.billReference = reference.value;
  }

  if (recurring) {
    const dueDate = isBill ? checkBillDueDate(source.dueDate) : { value: null };
    if (dueDate.message) {
      errors.push({ field: 'dueDate', message: dueDate.message });
    } else {
      value.dueDate = dueDate.value;
    }
  } else if (isBill && value.occurredOn === null) {
    errors.push({ field: 'occurredOn', message: MESSAGES.billWithoutDate });
  }
}

export function validateMonthItemDraft(draft, categories) {
  const source = isPlainObject(draft) ? draft : {};
  const { errors, value } = checkSharedFields(source, categories);

  const occurredOn = checkOccurredOn(source.occurredOn);
  if (occurredOn.message) {
    errors.push({ field: 'occurredOn', message: occurredOn.message });
  } else {
    value.occurredOn = occurredOn.value;
  }

  const note = checkNote(source.note);
  if (note.message) {
    errors.push({ field: 'note', message: note.message });
  } else {
    value.note = note.value;
  }

  checkBillFields(source, value, errors, false, categories);

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value };
}

function checkOccurredOn(raw) {
  if (raw === undefined || raw === null) {
    return { value: null };
  }
  if (typeof raw !== 'string') {
    return { message: MESSAGES.occurredOn };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null };
  }
  if (!isValidIsoDate(trimmed)) {
    return { message: MESSAGES.occurredOn };
  }
  return { value: trimmed };
}

function checkNote(raw) {
  if (raw === undefined || raw === null) {
    return { value: null };
  }
  if (typeof raw !== 'string') {
    return { message: MESSAGES.noteNotText };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null };
  }
  if (trimmed.length > 2 * NOTE_MAX_LENGTH) {
    return { message: MESSAGES.noteTooLong };
  }
  if ([...trimmed].length > NOTE_MAX_LENGTH) {
    return { message: MESSAGES.noteTooLong };
  }
  return { value: trimmed };
}

export function validateTemplateDraft(draft, month, categories) {
  if (!isValidIsoMonth(month)) {
    throw new RangeError(`validateTemplateDraft kräver en månad på formen ÅÅÅÅ-MM, fick "${String(month)}".`);
  }
  const source = isPlainObject(draft) ? draft : {};
  const { errors, value } = checkSharedFields(source, categories);

  const interval = checkInterval(source.interval);
  if (interval.message) {
    errors.push({ field: 'interval', message: interval.message });
  } else {
    value.interval = interval.value;
  }

  const toMonth = checkToMonth(source.toMonth, month);
  if (toMonth.message) {
    errors.push({ field: 'toMonth', message: toMonth.message });
  } else {
    value.toMonth = toMonth.value;
  }

  checkBillFields(source, value, errors, true, categories);

  // En saknad nyckel lämnas orörd, så att en äldre flik inte tömmer fältet.
  if (source.bindingUntil !== undefined) {
    const bindingUntil = checkBindingUntil(source.bindingUntil, source.kind);
    if (bindingUntil.message) {
      errors.push({ field: 'bindingUntil', message: bindingUntil.message });
    } else {
      value.bindingUntil = bindingUntil.value;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value };
}

function checkBindingUntil(raw, kind) {
  const trimmed = typeof raw === 'string' ? raw.trim() : raw;
  if (trimmed === null || trimmed === '') {
    return { value: null };
  }
  if (!isValidIsoDate(trimmed)) {
    return { message: MESSAGES.bindingUntil };
  }
  if (kind !== 'expense') {
    return { message: MESSAGES.bindingKind };
  }
  return { value: trimmed };
}

function checkToMonth(raw, month) {
  if (raw === undefined || raw === null) {
    return { value: null };
  }
  if (typeof raw !== 'string') {
    return { message: MESSAGES.toMonthFormat };
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null };
  }
  if (!isValidIsoMonth(trimmed)) {
    return { message: MESSAGES.toMonthFormat };
  }
  if (compareMonths(trimmed, month) < 0) {
    return { message: MESSAGES.toMonthBeforeFrom };
  }
  return { value: trimmed };
}

export function validateBudgetDraft(draft, categories) {
  const source = isPlainObject(draft) ? draft : {};
  const errors = [];
  const value = {};

  const category = checkBudgetCategory(source.category, categories);
  if (category.message) {
    errors.push({ field: 'category', message: category.message });
  } else {
    value.category = category.value;
  }

  const amount = checkAmountSek(source.amountSek);
  if (amount.message) {
    errors.push({ field: 'amountSek', message: amount.message });
  } else {
    value.amountOre = sekToOre(amount.value);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value };
}

export function validateOverrideDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};

  if (source.skipped === true) {
    return { ok: true, value: { skipped: true, amountOre: null } };
  }

  if (source.amountSek === undefined) {
    return { ok: false, errors: [{ field: 'skipped', message: MESSAGES.overrideShape }] };
  }

  const amount = checkAmountSek(source.amountSek);
  if (amount.message) {
    return { ok: false, errors: [{ field: 'amountSek', message: amount.message }] };
  }
  return { ok: true, value: { skipped: false, amountOre: sekToOre(amount.value) } };
}
