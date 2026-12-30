import { compareMonths, isValidIsoMonth } from './dates.js';
import { AMOUNT_MAX_SEK, isPlainObject } from './entry.js';
import { assertValid, checkOptionalAmountOre, collect, isWholeWithin } from './fields.js';
import { divideRoundHalfUp, sekToOre } from './money.js';

// Bufferten: tre till sex månaders utgifter ur budgeten (ARKITEKTUR.md, "Etapp 3: öppna
// räknare, omgång 2").

const LOW_MONTHS = 3;
const HIGH_MONTHS = 6;
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);
// Med sex månader blir det fortfarande ett säkert heltal.
const AVERAGE_MAX_ORE = Math.floor(Number.MAX_SAFE_INTEGER / HIGH_MONTHS);

// Månaderna i svaret från /api/oversikt, i ordning.
export function isExpenseMonths(months) {
  if (!Array.isArray(months) || months.length === 0) {
    return false;
  }
  for (let i = 0; i < months.length; i += 1) {
    const month = months[i];
    if (!isPlainObject(month) || !isValidIsoMonth(month.month) ||
        !isWholeWithin(month.expenseOre, 0, Math.floor(AVERAGE_MAX_ORE / months.length)) ||
        (i > 0 && compareMonths(months[i - 1].month, month.month) >= 0)) {
      return false;
    }
  }
  return true;
}

// Snittet för de avslutade månaderna, från och med den första med utgifter. Utan någon
// sådan används innevarande månad. null när det inte finns några utgifter.
export function expenseAverage(months, currentMonth) {
  assertValid(isExpenseMonths(months) && isValidIsoMonth(currentMonth), 'expenseAverage');
  const finished = months.filter(({ month }) => compareMonths(month, currentMonth) < 0);
  const first = finished.findIndex(({ expenseOre }) => expenseOre > 0);
  const isCurrent = first === -1;
  const counted = isCurrent ? months.filter(({ month }) => month === currentMonth) : finished.slice(first);
  if (counted.length === 0) {
    return null;
  }
  const sumOre = counted.reduce((sum, { expenseOre }) => sum + expenseOre, 0);
  const averageOre = divideRoundHalfUp(sumOre, counted.length);
  return averageOre < 1 ? null : { averageOre, from: counted[0].month, to: counted.at(-1).month, isCurrent };
}

export function validateBufferDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  return collect([['savedSek', 'savedOre', checkOptionalAmountOre(source.savedSek)]]);
}

export function bufferPlan(value) {
  assertValid(
    isPlainObject(value) &&
      isWholeWithin(value.averageOre, 1, AVERAGE_MAX_ORE) &&
      isWholeWithin(value.savedOre, 0, AMOUNT_MAX_ORE),
    'bufferPlan'
  );
  const { averageOre, savedOre } = value;
  const lowOre = LOW_MONTHS * averageOre;
  const highOre = HIGH_MONTHS * averageOre;
  return {
    lowOre,
    highOre,
    leftLowOre: Math.max(0, lowOre - savedOre),
    leftHighOre: Math.max(0, highOre - savedOre),
    coverTenths: Math.floor((savedOre * 10) / averageOre)
  };
}
