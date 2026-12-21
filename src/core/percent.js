import { isValidIsoMonth, monthName } from './dates.js';
import { isPlainObject } from './entry.js';
import { divideRoundHalfUp, normalizeZero } from './money.js';

// Procenträkningen för kortet Spenderat och sparat och för procent per
// kategori (ARKITEKTUR.md, spec delsteg 4). Enheten är tiondels procent, ett
// heltal: 275 är 27,5 procent och PERCENT_TENTHS_WHOLE är 100 procent.

export const PERCENT_TENTHS_WHOLE = 1000;
export const PERCENT_STATES = Object.freeze(['no-income', 'over', 'planned-over', 'normal']);

const [STATE_NO_INCOME, STATE_OVER, STATE_PLANNED_OVER, STATE_NORMAL] = PERCENT_STATES;

export function percentTenths(partOre, wholeOre) {
  if (!Number.isSafeInteger(partOre)) {
    throw new RangeError('percentTenths kräver delen i öre som ett säkert heltal.');
  }
  if (!Number.isSafeInteger(wholeOre) || wholeOre < 0) {
    throw new RangeError('percentTenths kräver helheten i öre som ett säkert heltal som inte är negativt.');
  }
  if (wholeOre === 0) {
    return null;
  }
  if (!Number.isSafeInteger(2 * partOre * PERCENT_TENTHS_WHOLE + wholeOre)) {
    throw new RangeError('percentTenths kräver att 2 * delen * 1000 + helheten är ett säkert heltal.');
  }
  return divideRoundHalfUp(partOre * PERCENT_TENTHS_WHOLE, wholeOre);
}

export function totalsPercent(totals) {
  if (!isPlainObject(totals)) {
    throw new RangeError('totalsPercent kräver summorna som objekt.');
  }
  if (!Number.isSafeInteger(totals.incomeOre) || totals.incomeOre < 0) {
    throw new RangeError('totalsPercent kräver inkomsterna i öre som ett säkert heltal som inte är negativt.');
  }
  if (!Number.isSafeInteger(totals.expenseOre) || totals.expenseOre < 0) {
    throw new RangeError('totalsPercent kräver utgifterna i öre som ett säkert heltal som inte är negativt.');
  }
  if (!Number.isSafeInteger(totals.savingOre)) {
    throw new RangeError('totalsPercent kräver sparandet i öre som ett säkert heltal.');
  }
  const incomeOre = totals.incomeOre;
  const expenseOre = normalizeZero(totals.expenseOre);
  const savedOre = normalizeZero(totals.incomeOre - totals.expenseOre);
  const plannedOre = normalizeZero(totals.savingOre);
  const spentTenths = percentTenths(expenseOre, incomeOre);
  const savedTenths = spentTenths === null ? null : PERCENT_TENTHS_WHOLE - spentTenths;
  const plannedTenths = percentTenths(plannedOre, incomeOre);
  let state;
  if (incomeOre === 0) {
    state = STATE_NO_INCOME;
  } else if (expenseOre > incomeOre) {
    state = STATE_OVER;
  } else if (plannedOre > savedOre) {
    state = STATE_PLANNED_OVER;
  } else {
    state = STATE_NORMAL;
  }
  return { expenseOre, savedOre, plannedOre, spentTenths, savedTenths, plannedTenths, state };
}

export function categoryPercentTenths(amountsOre, incomeOre) {
  if (!Number.isSafeInteger(incomeOre) || incomeOre < 0) {
    throw new RangeError('categoryPercentTenths kräver inkomsterna i öre som ett säkert heltal som inte är negativt.');
  }
  if (!Array.isArray(amountsOre)) {
    throw new RangeError('categoryPercentTenths kräver beloppen som en lista.');
  }
  let sum = 0;
  for (let i = 0; i < amountsOre.length; i += 1) {
    if (!Number.isSafeInteger(amountsOre[i])) {
      throw new RangeError('categoryPercentTenths kräver varje belopp i öre som ett säkert heltal.');
    }
    sum += amountsOre[i];
    if (!Number.isSafeInteger(sum)) {
      throw new RangeError('categoryPercentTenths kräver att summan är ett säkert heltal.');
    }
  }
  return percentTenths(sum, incomeOre);
}

function formatTenths(tenths) {
  const sign = tenths < 0 ? '\u2212' : '';
  const digits = String(Math.abs(tenths)).padStart(2, '0');
  const grouped = digits.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return `${sign}${grouped},${digits.slice(-1)}`;
}

export function formatPercent(tenths) {
  if (!Number.isSafeInteger(tenths)) {
    throw new RangeError('formatPercent kräver ett säkert heltal tiondels procent.');
  }
  return `${formatTenths(tenths)}\u00a0%`;
}

export function percentChangeText(currentTenths, previousTenths, previousMonth) {
  if (!Number.isSafeInteger(currentTenths)) {
    throw new RangeError('percentChangeText kräver denna månads andel som ett säkert heltal tiondels procent.');
  }
  if (previousTenths !== null && !Number.isSafeInteger(previousTenths)) {
    throw new RangeError('percentChangeText kräver förra månadens andel som ett säkert heltal tiondels procent eller null.');
  }
  if (!isValidIsoMonth(previousMonth)) {
    throw new RangeError(`percentChangeText kräver förra månaden på formen ÅÅÅÅ-MM, fick "${String(previousMonth)}".`);
  }
  if (previousTenths !== null && !Number.isSafeInteger(currentTenths - previousTenths)) {
    throw new RangeError('percentChangeText kräver att skillnaden är ett säkert heltal.');
  }
  const month = monthName(previousMonth);
  if (previousTenths === null) {
    return `Ingen jämförelse med ${month}, som saknar inkomster.`;
  }
  const difference = currentTenths - previousTenths;
  const amount = formatTenths(Math.abs(difference));
  if (difference > 0) {
    return `\u2191 ${amount} procentenheter mer spenderat än i ${month}`;
  }
  if (difference < 0) {
    return `\u2193 ${amount} procentenheter mindre spenderat än i ${month}`;
  }
  return `Lika stor andel spenderat som i ${month}`;
}
