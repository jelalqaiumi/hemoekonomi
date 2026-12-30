import { compareIsoDates, isValidIsoDate, isValidIsoMonth, monthName, monthOfIsoDate } from './dates.js';
import { AMOUNT_PATTERN, MAX_YEAR, checkAmountSek, checkName, isPlainObject } from './entry.js';
import { LOAN_MAX_MONTHS, LOAN_MAX_ORE, LOAN_MAX_RATE_HUNDREDTHS, loanPlan, validateLoanDraft } from './loan.js';
import { divideRoundHalfUp, formatSek, normalizeZero, oreToSek, sekToOre } from './money.js';

// Kalkylatorerna i vyn Räkna (ARKITEKTUR.md, del 16 A): ränta på ränta, lån och
// sparmål. Belopp i heltal öre och procent i hundradelar. Flyttal används bara i
// growthPlan och avrundas till öre en gång per år.

// Räkna på /raknare laddar bara tre moduler, så texten går genom den här.
export { PARTIAL_DATE_TEXT } from './dates.js';

export const GROWTH_MAX_RATE_HUNDREDTHS = 2000;
export const GROWTH_MAX_YEARS = 60;
export const AMORTIZATION_MAX_MONTHS = 2400;
export const SAVING_BUDGET_CATEGORY = 'other_savings';
export const SAVING_DEFAULT_NAME = 'Sparande till mål';

const MONTHS_PER_YEAR = 12;
const HUNDREDTHS_PER_PERCENT = 100;
const MONTHLY_RATE_DIVISOR = 120000;
const AMOUNT_MAX_ORE = LOAN_MAX_ORE;
const ZERO_PATTERN = /^-?0{1,15}([.,]0{1,15})?$/;
const YEARS_PATTERN = /^-?\d{1,15}$/;

const GROWTH_EMPTY = 'Fyll i ett startbelopp eller ett månadssparande.';

const RATE_TEXTS = Object.freeze({
  notNumber: 'Avkastningen måste vara ett tal, till exempel 7.',
  negative: 'Avkastningen kan inte vara negativ.',
  tooLarge: 'Avkastningen får vara högst 20 procent.',
  decimals: 'Avkastningen får ha högst två decimaler.'
});

const YEARS_TEXTS = Object.freeze({
  notWhole: 'Antalet år måste vara ett heltal.',
  tooFew: 'Antalet år måste vara minst 1.',
  tooMany: 'Antalet år får vara högst 60.'
});

const AMORTIZATION_ABOVE_LOAN = 'Amorteringen kan inte vara större än lånet.';

const DATE_TEXTS = Object.freeze({
  format: 'Ange datumet som ÅÅÅÅ-MM-DD.',
  passed: 'Datumet har passerat. Välj dagens datum eller ett senare.',
  tooLate: 'Datumet får vara senast 2099-12-31.'
});

function assertValid(valid, name) {
  if (!valid) {
    throw new RangeError(`${name} kräver validerad indata.`);
  }
}

function isWholeWithin(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function isBlank(raw) {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

function normalizeNumber(raw, pattern) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string' && pattern.test(raw.trim())) {
    return Number(raw.trim().replace(',', '.'));
  }
  return null;
}

function checkAmountOre(raw) {
  const result = checkAmountSek(raw);
  return result.message === undefined ? { value: sekToOre(result.value) } : result;
}

function checkOptionalAmountOre(raw) {
  // 0 === -0, så talet -0 ger också 0 öre.
  if (isBlank(raw) || raw === 0 || (typeof raw === 'string' && ZERO_PATTERN.test(raw.trim()))) {
    return { value: 0 };
  }
  return checkAmountOre(raw);
}

function checkGrowthRate(raw) {
  const v = normalizeNumber(raw, AMOUNT_PATTERN);
  if (v === null) {
    return { message: RATE_TEXTS.notNumber };
  }
  if (v < 0) {
    return { message: RATE_TEXTS.negative };
  }
  if (v > GROWTH_MAX_RATE_HUNDREDTHS / HUNDREDTHS_PER_PERCENT) {
    return { message: RATE_TEXTS.tooLarge };
  }
  const hundredths = Math.round(v * HUNDREDTHS_PER_PERCENT);
  if (Math.abs(v * HUNDREDTHS_PER_PERCENT - hundredths) >= 1e-6) {
    return { message: RATE_TEXTS.decimals };
  }
  return { value: normalizeZero(hundredths) };
}

function checkGrowthYears(raw) {
  const v = normalizeNumber(raw, YEARS_PATTERN);
  if (v === null || !Number.isInteger(v)) {
    return { message: YEARS_TEXTS.notWhole };
  }
  if (v < 1) {
    return { message: YEARS_TEXTS.tooFew };
  }
  if (v > GROWTH_MAX_YEARS) {
    return { message: YEARS_TEXTS.tooMany };
  }
  return { value: v };
}

// checks är [fältet i utkastet, fältet i värdet, { value } eller { message }].
function collect(checks) {
  const errors = [];
  const value = {};
  for (const [field, key, result] of checks) {
    if (result.message !== undefined) {
      errors.push({ field, message: result.message });
    } else {
      value[key] = result.value;
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value };
}

export function validateGrowthDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const start = checkOptionalAmountOre(source.startSek);
  const monthly = checkOptionalAmountOre(source.monthlySek);
  const bothZero = start.value === 0 && monthly.value === 0;
  return collect([
    ['startSek', 'startOre', start],
    ['monthlySek', 'monthlyOre', bothZero ? { message: GROWTH_EMPTY } : monthly],
    ['ratePercent', 'rateHundredths', checkGrowthRate(source.ratePercent)],
    ['years', 'years', checkGrowthYears(source.years)]
  ]);
}

export function growthPlan(value) {
  assertValid(
    isPlainObject(value) &&
      isWholeWithin(value.startOre, 0, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.monthlyOre, 0, AMOUNT_MAX_ORE) &&
      value.startOre + value.monthlyOre > 0 &&
      isWholeWithin(value.rateHundredths, 0, GROWTH_MAX_RATE_HUNDREDTHS) &&
      isWholeWithin(value.years, 1, GROWTH_MAX_YEARS),
    'growthPlan'
  );
  const { monthlyOre, rateHundredths, years } = value;
  const start = normalizeZero(value.startOre);
  const factor = rateHundredths === 0 ? 1 : (1 + rateHundredths / 10000) ** (1 / 12);
  const points = [{ year: 0, paidOre: start, valueOre: start }];
  let worth = start;
  for (let k = 1; k <= MONTHS_PER_YEAR * years; k += 1) {
    worth = worth * factor + monthlyOre;
    if (k % MONTHS_PER_YEAR === 0) {
      points.push({ year: k / MONTHS_PER_YEAR, paidOre: start + k * monthlyOre, valueOre: Math.round(worth) });
    }
  }
  const last = points.at(-1);
  return { finalOre: last.valueOre, paidOre: last.paidOre, returnOre: last.valueOre - last.paidOre, points };
}

function isPointList(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return false;
  }
  const last = points.at(-1);
  if (!isPlainObject(last) || !isWholeWithin(last.year, 1, Number.MAX_SAFE_INTEGER) ||
      !isWholeWithin(last.valueOre, 1, Number.MAX_SAFE_INTEGER)) {
    return false;
  }
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    if (!isPlainObject(point) || !isWholeWithin(point.year, 0, last.year) ||
        !isWholeWithin(point.paidOre, 0, last.valueOre) || !isWholeWithin(point.valueOre, 0, last.valueOre)) {
      return false;
    }
  }
  return true;
}

export function growthLines(points) {
  assertValid(isPointList(points), 'growthLines');
  const last = points.at(-1);
  const line = (key) => points.map((point) => {
    const x = Math.round((1200 * point.year) / last.year) / 10;
    const y = Math.round(600 - (600 * point[key]) / last.valueOre) / 10;
    return `${x},${y}`;
  }).join(' ');
  return { paid: line('paidOre'), value: line('valueOre') };
}

function straightMonths(loanOre, amortizationOre) {
  return Math.floor((loanOre + amortizationOre - 1) / amortizationOre);
}

function checkAmortization(raw, loanOre) {
  const result = checkAmountOre(raw);
  if (result.message !== undefined) {
    return result;
  }
  // loanOre saknas när lånet är ogiltigt: då är båda jämförelserna falska.
  if (result.value > loanOre) {
    return { message: AMORTIZATION_ABOVE_LOAN };
  }
  if (straightMonths(loanOre, result.value) > AMORTIZATION_MAX_MONTHS) {
    const least = Math.floor((loanOre + AMORTIZATION_MAX_MONTHS - 1) / AMORTIZATION_MAX_MONTHS);
    return { message: `Då tar lånet mer än 200 år att betala. Skriv minst ${formatSek(least)} per månad.` };
  }
  return result;
}

// Räntan och löptiden prövas av loan.js, med ett pris som alltid är giltigt.
function checkLoanField(field, valueField, ratePercent, months) {
  const result = validateLoanDraft({ priceSek: 1, ratePercent, months });
  return result.ok ? { value: result.value[valueField] } : result.errors.find((error) => error.field === field);
}

export function validateLoanCalcDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const loan = checkAmountOre(source.loanSek);
  const rate = checkLoanField('ratePercent', 'rateHundredths', source.ratePercent, 1);
  const checks = [
    ['loanSek', 'loanOre', loan],
    ['ratePercent', 'rateHundredths', rate]
  ];
  if (source.mode === 'amortization') {
    checks.push(['amortizationSek', 'amortizationOre', checkAmortization(source.amortizationSek, loan.value)]);
  } else {
    checks.push(['months', 'months', checkLoanField('months', 'months', 0, source.months)]);
  }
  return collect(checks);
}

function straightRows({ loanOre, rateHundredths, amortizationOre }) {
  const rows = [];
  let balanceOre = loanOre;
  for (let k = 1; k <= straightMonths(loanOre, amortizationOre); k += 1) {
    const interestOre = divideRoundHalfUp(balanceOre * rateHundredths, MONTHLY_RATE_DIVISOR);
    const paidOffOre = Math.min(balanceOre, amortizationOre);
    balanceOre -= paidOffOre;
    rows.push({ paymentOre: paidOffOre + interestOre, interestOre, amortizationOre: paidOffOre, balanceOre });
  }
  return rows;
}

function isLoanValue(value) {
  if (!isPlainObject(value) || !isWholeWithin(value.loanOre, 1, LOAN_MAX_ORE) ||
      !isWholeWithin(value.rateHundredths, 0, LOAN_MAX_RATE_HUNDREDTHS)) {
    return false;
  }
  if (value.amortizationOre === undefined) {
    return isWholeWithin(value.months, 1, LOAN_MAX_MONTHS);
  }
  return value.months === undefined &&
    isWholeWithin(value.amortizationOre, 1, value.loanOre) &&
    straightMonths(value.loanOre, value.amortizationOre) <= AMORTIZATION_MAX_MONTHS;
}

function sumOf(rows, key) {
  return rows.reduce((sum, row) => sum + row[key], 0);
}

export function loanCalculation(value) {
  assertValid(isLoanValue(value), 'loanCalculation');
  const { loanOre, rateHundredths, months } = value;
  const rows = months === undefined
    ? straightRows(value)
    : loanPlan({ loanOre, rateHundredths, months, setupFeeOre: 0, monthlyFeeOre: 0 }).rows;
  const years = [];
  for (let i = 0; i < rows.length; i += MONTHS_PER_YEAR) {
    const group = rows.slice(i, i + MONTHS_PER_YEAR);
    years.push({
      year: years.length + 1,
      paymentOre: sumOf(group, 'paymentOre'),
      interestOre: sumOf(group, 'interestOre'),
      amortizationOre: sumOf(group, 'amortizationOre'),
      balanceOre: group.at(-1).balanceOre
    });
  }
  return {
    months: rows.length,
    firstPaymentOre: rows[0].paymentOre,
    firstInterestOre: rows[0].interestOre,
    firstAmortizationOre: rows[0].amortizationOre,
    lastPaymentOre: rows.at(-1).paymentOre,
    totalInterestOre: sumOf(rows, 'interestOre'),
    totalOre: sumOf(rows, 'paymentOre'),
    years
  };
}

export function durationText(months) {
  assertValid(isWholeWithin(months, 1, Number.MAX_SAFE_INTEGER), 'durationText');
  const years = Math.floor(months / MONTHS_PER_YEAR);
  const rest = months % MONTHS_PER_YEAR;
  const parts = [];
  if (years > 0) {
    parts.push(`${years} år`);
  }
  if (rest > 0) {
    parts.push(rest === 1 ? '1 månad' : `${rest} månader`);
  }
  return parts.join(' och ');
}

// Antalet månader från och med den första till och med den sista.
function monthCount(startMonth, endMonth) {
  const index = (month) => Number(month.slice(0, 4)) * MONTHS_PER_YEAR + Number(month.slice(5, 7));
  return index(endMonth) - index(startMonth) + 1;
}

function checkTargetDate(raw, today) {
  const date = typeof raw === 'string' ? raw.trim() : raw;
  if (!isValidIsoDate(date)) {
    return { message: DATE_TEXTS.format };
  }
  if (compareIsoDates(date, today) < 0) {
    return { message: DATE_TEXTS.passed };
  }
  if (Number(date.slice(0, 4)) > MAX_YEAR) {
    return { message: DATE_TEXTS.tooLate };
  }
  return { value: monthOfIsoDate(date) };
}

export function validateSavingDraft(draft, today) {
  assertValid(isValidIsoDate(today), 'validateSavingDraft');
  const source = isPlainObject(draft) ? draft : {};
  const result = collect([
    ['targetSek', 'targetOre', checkAmountOre(source.targetSek)],
    ['targetDate', 'endMonth', checkTargetDate(source.targetDate, today)],
    ['startSek', 'startOre', checkOptionalAmountOre(source.startSek)]
  ]);
  if (!result.ok) {
    return result;
  }
  const { targetOre, startOre, endMonth } = result.value;
  const startMonth = monthOfIsoDate(today);
  return { ok: true, value: { targetOre, startOre, startMonth, endMonth, months: monthCount(startMonth, endMonth) } };
}

function isPeriod(startMonth, endMonth) {
  return isValidIsoMonth(startMonth) && isValidIsoMonth(endMonth) && monthCount(startMonth, endMonth) >= 1;
}

export function savingPlan(value) {
  assertValid(
    isPlainObject(value) &&
      isWholeWithin(value.targetOre, 1, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.startOre, 0, AMOUNT_MAX_ORE) &&
      isPeriod(value.startMonth, value.endMonth) &&
      Number(value.endMonth.slice(0, 4)) <= MAX_YEAR &&
      value.months === monthCount(value.startMonth, value.endMonth),
    'savingPlan'
  );
  const { targetOre, startOre, startMonth, endMonth, months } = value;
  const leftOre = Math.max(0, targetOre - startOre);
  const perMonthOre = Math.floor((leftOre + months - 1) / months);
  return { startMonth, endMonth, months, leftOre, perMonthOre };
}

export function savingPeriodText(startMonth, endMonth) {
  assertValid(isPeriod(startMonth, endMonth), 'savingPeriodText');
  const text = (month) => `${monthName(month)} ${month.slice(0, 4)}`;
  if (startMonth === endMonth) {
    return text(startMonth);
  }
  return `från och med ${text(startMonth)} till och med ${text(endMonth)}`;
}

function isBudgetPlan(plan) {
  return isPlainObject(plan) &&
    isWholeWithin(plan.perMonthOre, 1, AMOUNT_MAX_ORE) &&
    isPeriod(plan.startMonth, plan.endMonth);
}

export function savingBudgetDraft(input) {
  assertValid(isPlainObject(input) && isBudgetPlan(input.plan), 'savingBudgetDraft');
  const { name, plan } = input;
  const checked = isBlank(name) ? { value: SAVING_DEFAULT_NAME } : checkName(name);
  if (checked.message !== undefined) {
    return { ok: false, errors: [{ field: 'name', message: checked.message }] };
  }
  return {
    ok: true,
    value: {
      month: plan.startMonth,
      body: {
        kind: 'saving',
        name: checked.value,
        amountSek: oreToSek(plan.perMonthOre),
        category: SAVING_BUDGET_CATEGORY,
        interval: 'monthly',
        toMonth: plan.endMonth
      }
    }
  };
}

export function savingAddedText(name, plan) {
  assertValid(typeof name === 'string' && !isBlank(name) && isBudgetPlan(plan), 'savingAddedText');
  const period = savingPeriodText(plan.startMonth, plan.endMonth);
  const amount = formatSek(plan.perMonthOre);
  const when = plan.startMonth === plan.endMonth ? `i ${period}` : `i månaden ${period}`;
  return `${name} lades till som sparande i din budget: ${amount} ${when}.`;
}
