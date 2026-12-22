import { isValidIsoMonth, monthName, shiftMonth } from './dates.js';
import { AMOUNT_HINT_MAX_LENGTH, AMOUNT_HINT_PATTERN, AMOUNT_MAX_SEK, AMOUNT_PATTERN, MAX_YEAR, MIN_YEAR, isPlainObject } from './entry.js';
import { ORE_PER_SEK, divideRoundHalfUp, formatSek, normalizeZero, oreToSek } from './money.js';
import { formatPercent, percentTenths } from './percent.js';

// Lånekalkylen för räknaren på /raknare (ARKITEKTUR.md, spec delsteg 6).
// Belopp i heltal öre. Flyttal används bara i annuitetsbetalningen och i den
// effektiva räntan, och avrundas till heltal på ett utskrivet ställe.

export const LOAN_MIN_MONTHS = 1;
export const LOAN_MAX_MONTHS = 360;
export const LOAN_MAX_RATE_HUNDREDTHS = 5000;
export const LOAN_MAX_ORE = 999999999;
export const LOAN_MAX_EFFECTIVE_HUNDREDTHS = 999999;
export const LOAN_BUDGET_CATEGORY = 'loan';

const HUNDREDTHS_PER_PERCENT = 100;
const LOAN_MAX_RATE_PERCENT = LOAN_MAX_RATE_HUNDREDTHS / HUNDREDTHS_PER_PERCENT;
const MONTHLY_RATE_DIVISOR = 120000;
const MONTHS_PATTERN = /^-?\d{1,15}$/;

const PRICE_TEXTS = Object.freeze({
  empty: 'Ange priset eller lånebeloppet.',
  hint: 'Skriv priset med siffror, utan mellanslag och utan kr. Till exempel 25000 eller 1999,50.',
  notNumber: 'Priset måste vara ett tal.',
  tooSmall: 'Priset måste vara större än 0 kr.',
  tooLarge: 'Priset får vara högst 9\u00a0999\u00a0999,99 kr.',
  decimals: 'Priset får ha högst två decimaler.'
});

const DOWN_PAYMENT_TEXTS = Object.freeze({
  hint: 'Skriv kontantinsatsen med siffror, utan mellanslag och utan kr. Till exempel 5000.',
  notNumber: 'Kontantinsatsen måste vara ett tal.',
  tooSmall: 'Kontantinsatsen kan inte vara negativ.',
  tooLarge: 'Kontantinsatsen får vara högst 9\u00a0999\u00a0999,99 kr.',
  decimals: 'Kontantinsatsen får ha högst två decimaler.'
});

const SETUP_FEE_TEXTS = Object.freeze({
  hint: 'Skriv uppläggningsavgiften med siffror, utan mellanslag och utan kr. Till exempel 495.',
  notNumber: 'Uppläggningsavgiften måste vara ett tal.',
  tooSmall: 'Uppläggningsavgiften kan inte vara negativ.',
  tooLarge: 'Uppläggningsavgiften får vara högst 9\u00a0999\u00a0999,99 kr.',
  decimals: 'Uppläggningsavgiften får ha högst två decimaler.'
});

const MONTHLY_FEE_TEXTS = Object.freeze({
  hint: 'Skriv avgiften med siffror, utan mellanslag och utan kr. Till exempel 29.',
  notNumber: 'Avgiften per månad måste vara ett tal.',
  tooSmall: 'Avgiften per månad kan inte vara negativ.',
  tooLarge: 'Avgiften per månad får vara högst 9\u00a0999\u00a0999,99 kr.',
  decimals: 'Avgiften per månad får ha högst två decimaler.'
});

const RATE_TEXTS = Object.freeze({
  empty: 'Ange räntan i procent, till exempel 4,5.',
  notNumber: 'Räntan måste vara ett tal, till exempel 4,5.',
  negative: 'Räntan kan inte vara negativ.',
  tooLarge: 'Räntan får vara högst 50 procent.',
  decimals: 'Räntan får ha högst två decimaler.'
});

const MONTHS_TEXTS = Object.freeze({
  empty: 'Ange löptiden i hela månader.',
  notWhole: 'Löptiden måste vara ett helt antal månader.',
  tooShort: 'Löptiden måste vara minst 1 månad.',
  tooLong: 'Löptiden får vara högst 360 månader.'
});

const DOWN_PAYMENT_NOT_BELOW_PRICE = 'Kontantinsatsen måste vara mindre än priset.';

const PLAN_MESSAGES = Object.freeze({
  loan: 'loanPlan kräver lånet som objekt.',
  loanOre: 'loanPlan kräver lånebeloppet i öre som ett heltal från 1 till 999999999.',
  rate: 'loanPlan kräver räntan i hundradels procent som ett heltal från 0 till 5000.',
  months: 'loanPlan kräver löptiden som ett heltal månader från 1 till 360.',
  setupFee: 'loanPlan kräver uppläggningsavgiften i öre som ett heltal från 0 till 999999999.',
  monthlyFee: 'loanPlan kräver avgiften per månad i öre som ett heltal från 0 till 999999999.'
});

const EFFECTIVE_MESSAGES = Object.freeze({
  received: 'effectiveRateHundredths kräver det utbetalda beloppet i öre som ett säkert heltal större än 0.',
  list: 'effectiveRateHundredths kräver betalningarna som en lista med 1 till 360 belopp.',
  payment: 'effectiveRateHundredths kräver varje betalning i öre som ett säkert heltal som inte är negativt.',
  sum: 'effectiveRateHundredths kräver att summan av betalningarna är ett säkert heltal.',
  tooSmall: 'effectiveRateHundredths kräver att betalningarna tillsammans är minst det utbetalda beloppet.'
});

const FORMAT_RATE_MESSAGE =
  'formatRateHundredths kräver hundradels procent som ett heltal från 0 till 999999, eller null.';

const BUDGET_MESSAGES = Object.freeze({
  input: 'loanBudgetDraft kräver indata som objekt.',
  months: 'loanBudgetDraft kräver löptiden som ett heltal månader från 1 till 360.',
  plan: 'loanBudgetDraft kräver planen med en betalning i öre större än 0.'
});

const START_MONTH_FORMAT = 'Ange första månaden som ÅÅÅÅ-MM.';
const START_MONTH_RANGE = 'Första månaden måste ligga mellan 1970-01 och 2099-12.';
const ADDED_NAME_MESSAGE = 'budgetAddedText kräver ett namn.';

const MORE_THAN_LIMIT_TEXT = 'Mer än 9\u00a0999,99\u00a0%';

function isEmpty(raw) {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

function normalizeAmount(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!AMOUNT_PATTERN.test(trimmed)) {
      return null;
    }
    return Number(trimmed.replace(',', '.'));
  }
  return null;
}

function normalizeMonths(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!MONTHS_PATTERN.test(trimmed)) {
      return null;
    }
    return Number(trimmed);
  }
  return null;
}

function isAmountHint(raw) {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  return trimmed.length <= AMOUNT_HINT_MAX_LENGTH && AMOUNT_HINT_PATTERN.test(trimmed);
}

function hasMoreThanTwoDecimals(v, scale) {
  return Math.abs(v * scale - Math.round(v * scale)) >= 1e-6;
}

// Kedjan för pris (required: P1 till P7) och för kontantinsats och avgifter
// (inte required: K1 till K6).
function checkAmountField(raw, texts, required) {
  if (isEmpty(raw)) {
    return required ? { message: texts.empty } : { value: 0 };
  }
  const v = normalizeAmount(raw);
  if (v === null) {
    return { message: isAmountHint(raw) ? texts.hint : texts.notNumber };
  }
  if (required ? v <= 0 : v < 0) {
    return { message: texts.tooSmall };
  }
  if (v > AMOUNT_MAX_SEK) {
    return { message: texts.tooLarge };
  }
  if (hasMoreThanTwoDecimals(v, ORE_PER_SEK)) {
    return { message: texts.decimals };
  }
  const ore = normalizeZero(Math.round(v * ORE_PER_SEK));
  if (required && ore < 1) {
    return { message: texts.tooSmall };
  }
  return { value: ore };
}

function checkRate(raw) {
  if (isEmpty(raw)) {
    return { message: RATE_TEXTS.empty };
  }
  const v = normalizeAmount(raw);
  if (v === null) {
    return { message: RATE_TEXTS.notNumber };
  }
  if (v < 0) {
    return { message: RATE_TEXTS.negative };
  }
  if (v > LOAN_MAX_RATE_PERCENT) {
    return { message: RATE_TEXTS.tooLarge };
  }
  if (hasMoreThanTwoDecimals(v, HUNDREDTHS_PER_PERCENT)) {
    return { message: RATE_TEXTS.decimals };
  }
  return { value: normalizeZero(Math.round(v * HUNDREDTHS_PER_PERCENT)) };
}

function checkMonths(raw) {
  if (isEmpty(raw)) {
    return { message: MONTHS_TEXTS.empty };
  }
  const v = normalizeMonths(raw);
  if (v === null || !Number.isInteger(v)) {
    return { message: MONTHS_TEXTS.notWhole };
  }
  if (v < LOAN_MIN_MONTHS) {
    return { message: MONTHS_TEXTS.tooShort };
  }
  if (v > LOAN_MAX_MONTHS) {
    return { message: MONTHS_TEXTS.tooLong };
  }
  return { value: v };
}

export function validateLoanDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const checks = [
    ['priceSek', checkAmountField(source.priceSek, PRICE_TEXTS, true)],
    ['downPaymentSek', checkAmountField(source.downPaymentSek, DOWN_PAYMENT_TEXTS, false)],
    ['ratePercent', checkRate(source.ratePercent)],
    ['months', checkMonths(source.months)],
    ['setupFeeSek', checkAmountField(source.setupFeeSek, SETUP_FEE_TEXTS, false)],
    ['monthlyFeeSek', checkAmountField(source.monthlyFeeSek, MONTHLY_FEE_TEXTS, false)]
  ];
  const errors = [];
  const values = {};
  for (const [field, result] of checks) {
    if (result.message !== undefined) {
      errors.push({ field, message: result.message });
    } else {
      values[field] = result.value;
    }
  }
  // V-X1 prövas bara när pris och kontantinsats båda är giltiga: ett ogiltigt
  // fält saknas i values, och en jämförelse med undefined är alltid false.
  const price = values.priceSek;
  const downPayment = values.downPaymentSek;
  if (downPayment >= price) {
    errors.push({ field: 'downPaymentSek', message: DOWN_PAYMENT_NOT_BELOW_PRICE });
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      priceOre: price,
      downPaymentOre: downPayment,
      loanOre: price - downPayment,
      rateHundredths: values.ratePercent,
      months: values.months,
      setupFeeOre: values.setupFeeSek,
      monthlyFeeOre: values.monthlyFeeSek
    }
  };
}

export function loanPlan(loan) {
  if (!isPlainObject(loan)) {
    throw new RangeError(PLAN_MESSAGES.loan);
  }
  if (!Number.isSafeInteger(loan.loanOre) || loan.loanOre < 1 || loan.loanOre > LOAN_MAX_ORE) {
    throw new RangeError(PLAN_MESSAGES.loanOre);
  }
  if (!Number.isSafeInteger(loan.rateHundredths) || loan.rateHundredths < 0 || loan.rateHundredths > LOAN_MAX_RATE_HUNDREDTHS) {
    throw new RangeError(PLAN_MESSAGES.rate);
  }
  if (!Number.isSafeInteger(loan.months) || loan.months < LOAN_MIN_MONTHS || loan.months > LOAN_MAX_MONTHS) {
    throw new RangeError(PLAN_MESSAGES.months);
  }
  if (!Number.isSafeInteger(loan.setupFeeOre) || loan.setupFeeOre < 0 || loan.setupFeeOre > LOAN_MAX_ORE) {
    throw new RangeError(PLAN_MESSAGES.setupFee);
  }
  if (!Number.isSafeInteger(loan.monthlyFeeOre) || loan.monthlyFeeOre < 0 || loan.monthlyFeeOre > LOAN_MAX_ORE) {
    throw new RangeError(PLAN_MESSAGES.monthlyFee);
  }

  const { loanOre, rateHundredths, months, setupFeeOre, monthlyFeeOre } = loan;
  const r = rateHundredths / MONTHLY_RATE_DIVISOR;
  const annuityOre = rateHundredths === 0
    ? divideRoundHalfUp(loanOre, months)
    : Math.round(loanOre * r / (1 - (1 + r) ** -months));

  const rows = [];
  let balanceOre = loanOre;
  let totalInterestOre = 0;
  for (let k = 1; k <= months; k += 1) {
    const interestOre = divideRoundHalfUp(balanceOre * rateHundredths, MONTHLY_RATE_DIVISOR);
    const amortizationOre = k === months ? balanceOre : Math.min(balanceOre, annuityOre - interestOre);
    const feeOre = normalizeZero(monthlyFeeOre + (k === 1 ? setupFeeOre : 0));
    const paymentOre = amortizationOre + interestOre + feeOre;
    balanceOre = balanceOre - amortizationOre;
    totalInterestOre += interestOre;
    rows.push({ month: k, paymentOre, interestOre, amortizationOre, feeOre, balanceOre });
  }

  const totalFeesOre = normalizeZero(setupFeeOre + months * monthlyFeeOre);
  return {
    annuityOre,
    regularPaymentOre: months === 1 ? rows[0].paymentOre : annuityOre + monthlyFeeOre,
    budgetPaymentOre: annuityOre + monthlyFeeOre,
    rows,
    totalInterestOre,
    totalFeesOre,
    totalOre: loanOre + totalInterestOre + totalFeesOre,
    effectiveRateHundredths: effectiveRateHundredths(loanOre, rows.map((row) => row.paymentOre))
  };
}

export function effectiveRateHundredths(receivedOre, paymentsOre) {
  if (!Number.isSafeInteger(receivedOre) || receivedOre < 1) {
    throw new RangeError(EFFECTIVE_MESSAGES.received);
  }
  if (!Array.isArray(paymentsOre) || paymentsOre.length < 1 || paymentsOre.length > LOAN_MAX_MONTHS) {
    throw new RangeError(EFFECTIVE_MESSAGES.list);
  }
  let sum = 0;
  for (let i = 0; i < paymentsOre.length; i += 1) {
    if (!Number.isSafeInteger(paymentsOre[i]) || paymentsOre[i] < 0) {
      throw new RangeError(EFFECTIVE_MESSAGES.payment);
    }
    sum += paymentsOre[i];
    if (!Number.isSafeInteger(sum)) {
      throw new RangeError(EFFECTIVE_MESSAGES.sum);
    }
  }
  if (sum < receivedOre) {
    throw new RangeError(EFFECTIVE_MESSAGES.tooSmall);
  }

  const f = (i) => {
    let present = 0;
    for (let k = 1; k <= paymentsOre.length; k += 1) {
      present += paymentsOre[k - 1] / (1 + i) ** k;
    }
    return present - receivedOre;
  };

  if (sum === receivedOre) {
    return 0;
  }
  if (f(1) > 0) {
    return null;
  }
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 200; step += 1) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const yearly = (1 + (lo + hi) / 2) ** 12 - 1;
  const hundredths = Math.round(yearly * 10000);
  return hundredths > LOAN_MAX_EFFECTIVE_HUNDREDTHS ? null : hundredths;
}

export function formatRateHundredths(hundredths) {
  if (hundredths !== null && (!Number.isSafeInteger(hundredths) || hundredths < 0 || hundredths > LOAN_MAX_EFFECTIVE_HUNDREDTHS)) {
    throw new RangeError(FORMAT_RATE_MESSAGE);
  }
  if (hundredths === null) {
    return MORE_THAN_LIMIT_TEXT;
  }
  const whole = String(Math.floor(hundredths / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return `${whole},${String(hundredths % 100).padStart(2, '0')}\u00a0%`;
}

export function firstLastText(plan) {
  const first = plan.rows[0].paymentOre;
  const last = plan.rows[plan.rows.length - 1].paymentOre;
  const firstDiffers = first !== plan.regularPaymentOre;
  const lastDiffers = last !== plan.regularPaymentOre;
  if (plan.rows.length === 1) {
    return '';
  }
  if (firstDiffers && lastDiffers) {
    return `Första betalningen är ${formatSek(first)} och den sista ${formatSek(last)}.`;
  }
  if (firstDiffers) {
    return `Första betalningen är ${formatSek(first)}.`;
  }
  if (lastDiffers) {
    return `Sista betalningen är ${formatSek(last)}.`;
  }
  return '';
}

export function ringShares(plan) {
  const loanOre = plan.totalOre - plan.totalInterestOre - plan.totalFeesOre;
  const capitalShare = divideRoundHalfUp(1000 * loanOre, loanOre + plan.totalInterestOre + plan.totalFeesOre);
  return { capitalShare, costShare: 1000 - capitalShare };
}

function startMonthError(message) {
  return { ok: false, errors: [{ field: 'startMonth', message }] };
}

export function loanBudgetDraft(input) {
  if (!isPlainObject(input)) {
    throw new RangeError(BUDGET_MESSAGES.input);
  }
  if (!Number.isSafeInteger(input.months) || input.months < LOAN_MIN_MONTHS || input.months > LOAN_MAX_MONTHS) {
    throw new RangeError(BUDGET_MESSAGES.months);
  }
  if (!isPlainObject(input.plan) || !Number.isSafeInteger(input.plan.budgetPaymentOre) || input.plan.budgetPaymentOre < 1) {
    throw new RangeError(BUDGET_MESSAGES.plan);
  }

  const { name, startMonth, plan, months } = input;
  // BS1 och BS2: isValidIsoMonth avvisar också den tomma strängen.
  if (typeof startMonth !== 'string' || !isValidIsoMonth(startMonth.trim())) {
    return startMonthError(START_MONTH_FORMAT);
  }
  const month = startMonth.trim();
  const year = Number(month.slice(0, 4));
  if (year < MIN_YEAR || year > MAX_YEAR) {
    return startMonthError(START_MONTH_RANGE);
  }

  const endMonth = shiftMonth(month, months - 1);
  return {
    ok: true,
    value: {
      month,
      endMonth,
      body: {
        kind: 'expense',
        name,
        amountSek: oreToSek(plan.budgetPaymentOre),
        category: LOAN_BUDGET_CATEGORY,
        interval: 'monthly',
        toMonth: endMonth
      }
    }
  };
}

export function incomeShareText(regularPaymentOre, incomeOre, month) {
  if (incomeOre === 0) {
    return `Du har inga inkomster i ${monthName(month)}, så andelen kan inte räknas fram.`;
  }
  return `Kostnaden per månad är ${formatPercent(percentTenths(regularPaymentOre, incomeOre))} av dina inkomster i ${monthName(month)}.`;
}

export function budgetAddedText(name, startMonth, endMonth) {
  if (typeof name !== 'string' || name === '') {
    throw new RangeError(ADDED_NAME_MESSAGE);
  }
  return `${name} lades till i budgeten som en fast kostnad från ${monthName(startMonth)} ${startMonth.slice(0, 4)} till och med ${monthName(endMonth)} ${endMonth.slice(0, 4)}.`;
}
