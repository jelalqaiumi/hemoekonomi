import { sumByKind } from './budget.js';
import { isValidIsoMonth } from './dates.js';
import { isPlainObject } from './entry.js';
import { divideRoundHalfUp } from './money.js';
import { categoryPercentTenths, percentTenths } from './percent.js';

// Beräkningarna bakom diagrammen i månadsvyn (ARKITEKTUR.md, spec delsteg 5):
// ringens sektorer och sammanfattningen av de senaste månaderna.

export function expenseSlices(items, incomeOre) {
  if (!Number.isSafeInteger(incomeOre) || incomeOre < 0) {
    throw new RangeError('expenseSlices kräver inkomsterna i öre som ett säkert heltal som inte är negativt.');
  }
  const totalOre = sumByKind(items, 'expense');
  const expenses = items.filter((item) => item.kind === 'expense');
  for (const item of expenses) {
    if (typeof item.category !== 'string') {
      throw new RangeError('expenseSlices kräver en kategori som sträng.');
    }
    if (item.amountOre < 0) {
      throw new RangeError('expenseSlices kräver att en utgift inte är negativ.');
    }
  }

  const itemsByCategory = new Map();
  for (const item of expenses) {
    const group = itemsByCategory.get(item.category);
    if (group === undefined) {
      itemsByCategory.set(item.category, [item]);
    } else {
      group.push(item);
    }
  }
  const slices = [...itemsByCategory]
    .map(([category, group]) => ({ category, amountOre: sumByKind(group, 'expense'), items: group }))
    .filter((slice) => slice.amountOre > 0);
  slices.sort((a, b) => b.amountOre - a.amountOre);

  // start och share är tusendelar av ringen, räknade på den löpande summan, så
  // att andelarna summerar till 1000 också när varje andel för sig avrundas.
  let cumulativeOre = 0;
  let start = 0;
  return {
    totalOre,
    slices: slices.map((slice) => {
      cumulativeOre += slice.amountOre;
      const end = percentTenths(cumulativeOre, totalOre);
      const result = {
        category: slice.category,
        amountOre: slice.amountOre,
        tenths: categoryPercentTenths([slice.amountOre], incomeOre),
        start,
        share: end - start,
        items: slice.items
      };
      start = end;
      return result;
    })
  };
}

function isAmountOre(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

// Det största beloppet i Översikts diagram över inkomster, utgifter och sparande
// (ARKITEKTUR.md, "Etapp 6.1"). 0 när listan är tom eller alla belopp är noll.
export function largestFlowOre(months) {
  if (!Array.isArray(months)) {
    throw new RangeError('largestFlowOre kräver månaderna som en lista.');
  }
  let largestOre = 0;
  for (let i = 0; i < months.length; i += 1) {
    const row = months[i];
    if (!isPlainObject(row) || !isValidIsoMonth(row.month)) {
      throw new RangeError('largestFlowOre kräver att varje rad har en månad på formen ÅÅÅÅ-MM.');
    }
    if (!isAmountOre(row.incomeOre) || !isAmountOre(row.expenseOre) || !isAmountOre(row.savingOre)) {
      throw new RangeError('largestFlowOre kräver inkomster, utgifter och sparande i öre som säkra heltal som inte är negativa.');
    }
    largestOre = Math.max(largestOre, row.incomeOre, row.expenseOre, row.savingOre);
  }
  return largestOre;
}

// Månaderna som ett snitt delas på (ARKITEKTUR.md, "Etapp 2: putsning efter bildgenomgången").
export function hasIncomeOrExpense({ incomeOre, expenseOre }) {
  return incomeOre > 0 || expenseOre > 0;
}

export function leftSummary(months) {
  if (!Array.isArray(months)) {
    throw new RangeError('leftSummary kräver månaderna som en lista.');
  }
  let countedMonths = 0;
  let leftSumOre = 0;
  let best = null;
  for (let i = 0; i < months.length; i += 1) {
    const row = months[i];
    if (!isPlainObject(row) || !isValidIsoMonth(row.month)) {
      throw new RangeError('leftSummary kräver att varje rad har en månad på formen ÅÅÅÅ-MM.');
    }
    if (!isAmountOre(row.incomeOre) || !isAmountOre(row.expenseOre) || !Number.isSafeInteger(row.leftOre)) {
      throw new RangeError('leftSummary kräver inkomster och utgifter i öre som säkra heltal som inte är negativa, och kvar i öre som ett säkert heltal.');
    }
    if (hasIncomeOrExpense(row)) {
      countedMonths += 1;
      leftSumOre += row.leftOre;
      if (best === null || row.leftOre > best.leftOre) {
        best = row;
      }
    }
  }
  return countedMonths === 0 ? null : {
    countedMonths,
    averageLeftOre: divideRoundHalfUp(leftSumOre, countedMonths),
    bestMonth: best.month
  };
}

export function trendSummary(months) {
  if (!Array.isArray(months)) {
    throw new RangeError('trendSummary kräver månaderna som en lista.');
  }
  let countedMonths = 0;
  let incomeSumOre = 0;
  let expenseSumOre = 0;
  let highestMonth = null;
  let highestExpenseOre = 0;
  let largestOre = 0;
  for (let i = 0; i < months.length; i += 1) {
    const row = months[i];
    if (!isPlainObject(row) || !isValidIsoMonth(row.month)) {
      throw new RangeError('trendSummary kräver att varje rad har en månad på formen ÅÅÅÅ-MM.');
    }
    if (!isAmountOre(row.incomeOre) || !isAmountOre(row.expenseOre)) {
      throw new RangeError('trendSummary kräver inkomster och utgifter i öre som säkra heltal som inte är negativa.');
    }
    if (hasIncomeOrExpense(row)) {
      countedMonths += 1;
    }
    incomeSumOre += row.incomeOre;
    expenseSumOre += row.expenseOre;
    if (row.expenseOre > highestExpenseOre) {
      highestMonth = row.month;
      highestExpenseOre = row.expenseOre;
    }
    largestOre = Math.max(largestOre, row.incomeOre, row.expenseOre);
  }
  if (largestOre === 0) {
    return null;
  }
  return {
    countedMonths,
    averageIncomeOre: divideRoundHalfUp(incomeSumOre, countedMonths),
    averageExpenseOre: divideRoundHalfUp(expenseSumOre, countedMonths),
    highestMonth,
    highestExpenseOre,
    largestOre
  };
}
