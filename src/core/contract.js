import { MONTHS_PER_YEAR, PAYMENTS_PER_YEAR } from './cost.js';
import { addMonthsClamped, compareIsoDates, compareMonths, firstDayOfMonth, isValidIsoMonth, monthLabel, monthOfIsoDate, shiftMonth } from './dates.js';
import { divideRoundHalfUp, normalizeZero } from './money.js';
import { formatPercent, percentTenths } from './percent.js';
import { nextDueDate } from './schedule.js';

// Vyn Avtal (ARKITEKTUR.md, "Etapp 5: mål, avtal och kalender"). En serie är en
// återkommande post med alla sina versioner i templates.

export const SUBSCRIPTION_CATEGORIES = Object.freeze(['subscription', 'mobile', 'internet']);

const QUARTER_MONTHS = 3;
const WHAT_IF_MONTHS = 60;
const NAME_COLLATOR = new Intl.Collator('sv');

export function yearlyAmountOre(amountOre, interval) {
  if (!Number.isSafeInteger(amountOre) || amountOre <= 0) {
    throw new RangeError('yearlyAmountOre kräver ett belopp i öre som är ett säkert heltal större än 0.');
  }
  if (!Object.hasOwn(PAYMENTS_PER_YEAR, interval)) {
    throw new RangeError(`yearlyAmountOre kräver ett känt interval, fick "${String(interval)}".`);
  }
  const yearOre = amountOre * PAYMENTS_PER_YEAR[interval];
  if (!Number.isSafeInteger(yearOre)) {
    throw new RangeError('yearlyAmountOre kräver att årsbeloppet är ett säkert heltal.');
  }
  return yearOre;
}

// Serierna som har en version i month. versions är alla versioner av alla serier,
// i valfri ordning: { seriesId, kind, name, category, amountOre, interval, fromMonth,
// toMonth, bindingUntil, startDate, isBill }.
export function contractsFromVersions(versions, month) {
  if (!Array.isArray(versions)) {
    throw new RangeError('contractsFromVersions kräver versionerna som en lista.');
  }
  if (!isValidIsoMonth(month)) {
    throw new RangeError(`contractsFromVersions kräver en månad på formen ÅÅÅÅ-MM, fick "${String(month)}".`);
  }
  const series = new Map();
  for (const version of versions) {
    series.set(version.seriesId, [...(series.get(version.seriesId) ?? []), version]);
  }
  const contracts = [];
  for (const [seriesId, unsorted] of series) {
    const sorted = unsorted.sort((a, b) => compareMonths(a.fromMonth, b.fromMonth));
    const current = sorted.find(({ fromMonth, toMonth }) => (
      compareMonths(fromMonth, month) <= 0 && (toMonth === null || compareMonths(toMonth, month) >= 0)
    ));
    if (current === undefined) {
      continue;
    }
    contracts.push({
      seriesId,
      kind: current.kind,
      name: current.name,
      category: current.category,
      amountOre: current.amountOre,
      interval: current.interval,
      endMonth: sorted.at(-1).toMonth,
      bindingUntil: current.bindingUntil,
      startDate: current.startDate,
      isBill: current.isBill,
      history: priceHistory(sorted)
    });
  }
  return contracts.sort(compareContracts);
}

// Versioner i följd med samma belopp och intervall är samma pris.
function priceHistory(versions) {
  const history = [];
  for (const { fromMonth, amountOre, interval } of versions) {
    const last = history.at(-1);
    if (last === undefined || last.amountOre !== amountOre || last.interval !== interval) {
      history.push({ fromMonth, amountOre, interval });
    }
  }
  return history;
}

function compareContracts(a, b) {
  const nameOrder = NAME_COLLATOR.compare(a.name, b.name);
  if (nameOrder !== 0) {
    return nameOrder;
  }
  return a.seriesId < b.seriesId ? -1 : 1;
}

// Årspriset i month mot det första. Kommande priser räknas inte in.
export function priceChange(history, month) {
  const current = history.findLast(({ fromMonth }) => compareMonths(fromMonth, month) <= 0);
  if (current === undefined) {
    throw new RangeError(`priceChange kräver ett pris till och med månaden, fick "${String(month)}".`);
  }
  const [first] = history;
  const firstOre = yearlyAmountOre(first.amountOre, first.interval);
  const differenceOre = yearlyAmountOre(current.amountOre, current.interval) - firstOre;
  return {
    direction: differenceOre === 0 ? 'same' : differenceOre > 0 ? 'up' : 'down',
    tenths: percentTenths(Math.abs(differenceOre), firstOre),
    sinceMonth: first.fromMonth
  };
}

export function priceChangeText(name, { direction, tenths, sinceMonth }) {
  const month = monthLabel(sinceMonth).toLowerCase();
  if (direction === 'same') {
    return `${name} kostar lika mycket som i ${month}.`;
  }
  return `${name} har gått ${direction === 'up' ? 'upp' : 'ner'} ${formatPercent(tenths)} sedan ${month}.`;
}

export function isSubscription({ kind, category }) {
  return kind === 'expense' && SUBSCRIPTION_CATEGORIES.includes(category);
}

// Betalningarna från och med from, i months månader men inte efter seriens slutmånad.
function paymentsOre({ amountOre, interval, startDate, endMonth }, from, months) {
  const limit = addMonthsClamped(from, months);
  const firstMonth = monthOfIsoDate(from);
  let count = 0;
  for (let offset = 0; offset <= months; offset += 1) {
    const month = shiftMonth(firstMonth, offset);
    if (compareMonths(month, endMonth) > 0) {
      break;
    }
    const dueDate = nextDueDate({ interval, startDate }, firstDayOfMonth(month));
    if (monthOfIsoDate(dueDate) === month && compareIsoDates(dueDate, from) >= 0 && compareIsoDates(dueDate, limit) < 0) {
      count += 1;
    }
  }
  return count * amountOre;
}

// Det som återstår att betala de närmaste månaderna, i hela år. Bara en räkning har en
// känd dag: för andra poster räknas hela dagens månad.
export function remainingOre(contract, today, months) {
  if (contract.endMonth === null) {
    return yearlyAmountOre(contract.amountOre, contract.interval) * (months / MONTHS_PER_YEAR);
  }
  return paymentsOre(contract, contract.isBill ? today : firstDayOfMonth(monthOfIsoDate(today)), months);
}

// Betalningarna under tolv månader efter den tidigaste uppsägningen. 0 är redan uppsagd.
export function savedOre(contract, today) {
  if (contract.endMonth === null) {
    return yearlyAmountOre(contract.amountOre, contract.interval);
  }
  const lastDay = isBound(contract.bindingUntil, today) ? contract.bindingUntil : today;
  return paymentsOre(contract, firstDayOfMonth(shiftMonth(monthOfIsoDate(lastDay), 1)), MONTHS_PER_YEAR);
}

// Månaden räknas ur årssumman, inte ur avrundade rader.
export function subscriptionTotals(contracts, today) {
  const yearOre = contracts.filter(isSubscription)
    .reduce((sum, contract) => sum + remainingOre(contract, today, MONTHS_PER_YEAR), 0);
  return { yearOre, monthOre: divideRoundHalfUp(yearOre, MONTHS_PER_YEAR) };
}

export function isBound(bindingUntil, today) {
  return bindingUntil !== null && compareIsoDates(bindingUntil, today) >= 0;
}

export function cancelText(bindingUntil, today) {
  if (bindingUntil === null) {
    return 'Ingen bindningstid ifylld. Kan sägas upp nu om avtalet inte är bundet.';
  }
  return isBound(bindingUntil, today)
    ? `Bunden till ${bindingUntil}. Kan sägas upp så att det slutar då.`
    : `Bindningstiden gick ut ${bindingUntil}. Kan sägas upp nu.`;
}

// Första månaden i datumets kalenderkvartal.
function quarterStart(isoDate) {
  const month = monthOfIsoDate(isoDate);
  const number = Number(month.slice(5));
  return `${month.slice(0, 5)}${String(number - ((number - 1) % QUARTER_MONTHS)).padStart(2, '0')}`;
}

export function sameQuarter(a, b) {
  return quarterStart(a) === quarterStart(b);
}

// Frågan ställs en gång per kalenderkvartal, om serien började före kvartalet.
export function needsUsageAnswer({ history, usage }, today) {
  const isAnswered = usage !== null && sameQuarter(usage.answeredOn, today);
  return !isAnswered && compareMonths(history[0].fromMonth, quarterStart(today)) < 0;
}

// Vad som blir kvar med de urkryssade raderna borta, och skillnaden mot att ha alla på.
// Fem år räknas utan ränta och prisökningar.
export function whatIfTotals(contracts, offSeriesIds, today) {
  const off = new Set(offSeriesIds);
  const kept = contracts.filter(({ seriesId }) => !off.has(seriesId));
  const sumOre = (rows, months) => rows.reduce((sum, contract) => (
    sum + (contract.kind === 'income' ? 1 : -1) * remainingOre(contract, today, months)
  ), 0);
  const yearOre = sumOre(kept, MONTHS_PER_YEAR);
  const fiveYearsOre = sumOre(kept, WHAT_IF_MONTHS);
  const changeYearOre = yearOre - sumOre(contracts, MONTHS_PER_YEAR);
  return {
    yearOre: normalizeZero(yearOre),
    monthOre: normalizeZero(divideRoundHalfUp(yearOre, MONTHS_PER_YEAR)),
    fiveYearsOre: normalizeZero(fiveYearsOre),
    changeYearOre: normalizeZero(changeYearOre),
    changeMonthOre: normalizeZero(divideRoundHalfUp(changeYearOre, MONTHS_PER_YEAR)),
    changeFiveYearsOre: normalizeZero(fiveYearsOre - sumOre(contracts, WHAT_IF_MONTHS))
  };
}
