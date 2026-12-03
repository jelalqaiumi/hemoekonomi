import { isValidIsoMonth, monthName } from './dates.js';

// Äger notisernas texter (ARKITEKTUR.md del 13, "Engångsnotisen om Övrigt").
// Tabellens nycklar är listan över kända notiser.

const NOTICE_TEXTS = Object.freeze({
  other_budget_moved: () => 'Övrigt har delats upp i Övrig fast kostnad och Övrigt. Ditt budgettak gäller nu Övrigt (rörliga utgifter).',
  bills_counted: (month) => `Dina räkningar räknas nu in i månadens budget från och med ${monthName(month)}.`
});

export function noticeText(kind, month) {
  if (!Object.hasOwn(NOTICE_TEXTS, kind)) {
    throw new RangeError(`noticeText känner inte notisen "${String(kind)}".`);
  }
  if (!isValidIsoMonth(month)) {
    throw new RangeError(`noticeText kräver en månad på formen ÅÅÅÅ-MM, fick "${String(month)}".`);
  }
  return NOTICE_TEXTS[kind](month);
}
