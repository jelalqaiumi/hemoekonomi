import { isPlainObject } from './entry.js';
import { assertValid, checkAmountOre, checkWhole, collect, isBlank, isWholeWithin } from './fields.js';
import { ORE_PER_SEK, divideRoundHalfUp } from './money.js';

// Lönen efter skatt, som avdraget i Skatteverkets månadstabell, kolumn 1 (ARKITEKTUR.md,
// "Etapp 3: öppna räknare, omgång 2"). Årets värden kommer som rules, aldrig härifrån.

export const WAGE_KEYS = Object.freeze([
  'prisbasbelopp',
  'inkomstbasbelopp',
  'skiktgrans',
  'grundavdrag',
  'jobbskatteavdrag',
  'skattesatser',
  'forvarvsreduktion'
]);
export const WAGE_MAX_ORE = 100000000;
export const WAGE_MIN_TABLE = 29;
export const WAGE_MAX_TABLE = 42;

const MONTHS_PER_YEAR = 12;
// Procentsatserna står i hundradels procent: 10000 är hela beloppet.
const WHOLE = 10000;

// Tabellens uppställning: bredden på intervallen, och var kronor byts mot procent.
const FIRST_INTERVAL_TOP = 2100;
const NARROW_INTERVAL_TOP = 20000;
const NARROW_INTERVAL = 100;
const WIDE_INTERVAL = 200;
const AMOUNT_ROWS_TOP = 80000;

const MUNICIPALITY_PATTERN = /^\d{4}-(\d{2})$/;
const SALARY_TOO_HIGH = 'Räknaren klarar löner upp till 1\u00a0000\u00a0000 kr i månaden.';
const NO_TABLE = 'Välj din kommun, eller skriv din skattetabell.';
const TABLE_RANGE = `Räknaren har skattetabell ${WAGE_MIN_TABLE} till ${WAGE_MAX_TABLE}.`;
const TABLE_TEXTS = Object.freeze({
  notWhole: 'Skattetabellen måste vara ett heltal, till exempel 33.',
  tooFew: TABLE_RANGE,
  tooMany: TABLE_RANGE
});

function checkSalary(raw) {
  const result = checkAmountOre(raw);
  return result.value > WAGE_MAX_ORE ? { message: SALARY_TOO_HIGH } : result;
}

// Kommunens val är koden och skattetabellen, till exempel 0331-35.
function checkMunicipality(raw) {
  const match = typeof raw === 'string' ? MUNICIPALITY_PATTERN.exec(raw) : null;
  const table = match === null ? 0 : Number(match[1]);
  return isWholeWithin(table, WAGE_MIN_TABLE, WAGE_MAX_TABLE) ? { value: table } : { message: NO_TABLE };
}

export function validateWageDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  return collect([
    ['salarySek', 'salaryOre', checkSalary(source.salarySek)],
    isBlank(source.table)
      ? ['municipality', 'table', checkMunicipality(source.municipality)]
      : ['table', 'table', checkWhole(source.table, { min: WAGE_MIN_TABLE, max: WAGE_MAX_TABLE, texts: TABLE_TEXTS })]
  ]);
}

function intervalTop(salaryKr) {
  if (salaryKr <= FIRST_INTERVAL_TOP) {
    return FIRST_INTERVAL_TOP;
  }
  const width = salaryKr <= NARROW_INTERVAL_TOP ? NARROW_INTERVAL : WIDE_INTERVAL;
  return Math.ceil(salaryKr / width) * width;
}

// Grundavdraget och underlaget för jobbskatteavdraget räknas i tiotusendels kronor, så att
// allt är heltal. income är årsinkomsten och base prisbasbeloppet i kronor.
function basicDeduction(income, base, limits) {
  if (income <= limits.grans1 * base) {
    return limits.lagt * base;
  }
  if (income <= limits.grans2 * base) {
    return limits.lagt * base + (limits.okning * (income - limits.grans1 * base)) / WHOLE;
  }
  if (income <= limits.grans3 * base) {
    return limits.hogt * base;
  }
  if (income <= limits.grans4 * base) {
    return limits.hogt * base - (limits.minskning * (income - limits.grans3 * base)) / WHOLE;
  }
  return limits.hogInkomst * base;
}

function workCreditBase(income, base, limits) {
  if (income <= limits.grans1 * base) {
    return income;
  }
  if (income <= limits.grans2 * base) {
    return limits.grans1 * base + (limits.okning1 * (income - limits.grans1 * base)) / WHOLE;
  }
  if (income <= limits.grans3 * base) {
    return limits.niva2 * base + (limits.okning2 * (income - limits.grans2 * base)) / WHOLE;
  }
  return limits.hogst * base;
}

// Skatten i hela kronor på en årsinkomst i hela hundratal kronor.
function yearTax(income, table, rules) {
  const base = rules.prisbasbelopp / ORE_PER_SEK;
  const incomeBase = rules.inkomstbasbelopp / ORE_PER_SEK;
  const stateLimit = rules.skiktgrans / ORE_PER_SEK;
  const rates = rules.skattesatser;
  const reduction = rules.forvarvsreduktion;
  const exactIncome = income * WHOLE;

  const deduction = Math.min(
    income,
    Math.ceil(basicDeduction(exactIncome, base, rules.grundavdrag) / (100 * WHOLE)) * 100
  );
  const taxable = income - deduction;
  const localRate = table * 100 - rates.trossamfund;

  const stateTax = (Math.max(0, taxable - stateLimit) * rates.statlig) / WHOLE;
  const localTax = Math.floor((taxable * localRate) / WHOLE);
  const burialFee = Math.floor((taxable * rates.trossamfund) / WHOLE);
  const pensionFee = exactIncome < rules.grundavdrag.lagt * base
    ? 0
    : divideRoundHalfUp(
        Math.min(income, (rates.pensionstak * incomeBase) / WHOLE) * rates.pensionsavgift,
        100 * WHOLE
      ) * 100;

  // Reduktionen för pensionsavgiften tas först av den statliga skatten.
  const pensionCredit = Math.min(pensionFee, stateTax + localTax);
  const localLeft = localTax - Math.max(0, pensionCredit - stateTax);
  const creditBase = workCreditBase(exactIncome, base, rules.jobbskatteavdrag) - deduction * WHOLE;
  const workCredit = Math.min(localLeft, Math.max(0, Math.floor((creditBase * localRate) / (WHOLE * WHOLE))));
  const incomeCredit = Math.min(
    localLeft - workCredit,
    reduction.hogst / ORE_PER_SEK,
    Math.max(0, Math.floor(((taxable - reduction.fran / ORE_PER_SEK) * rates.forvarv) / WHOLE))
  );
  const publicServiceFee = Math.floor(
    (Math.min(taxable, (rates.publicServiceTak * incomeBase) / WHOLE) * rates.publicService) / WHOLE
  );
  return stateTax + localTax - pensionCredit - workCredit - incomeCredit + burialFee + pensionFee + publicServiceFee;
}

// Avdraget i hela kronor för en månadslön i hela kronor.
export function monthlyDeduction(salaryKr, table, rules) {
  assertValid(
    isWholeWithin(salaryKr, 0, WAGE_MAX_ORE / ORE_PER_SEK) &&
      isWholeWithin(table, WAGE_MIN_TABLE, WAGE_MAX_TABLE) &&
      isPlainObject(rules),
    'monthlyDeduction'
  );
  const income = Math.floor((intervalTop(salaryKr) * MONTHS_PER_YEAR) / 100) * 100;
  const tax = yearTax(income, table, rules);
  if (salaryKr <= AMOUNT_ROWS_TOP) {
    return Math.floor(tax / MONTHS_PER_YEAR);
  }
  // Högre löner har en procentsats i tabellen. Att kronorna avrundas nedåt är vår regel.
  return Math.floor((salaryKr * divideRoundHalfUp(tax * 100, income)) / 100);
}

export function wageAfterTax(value, rules) {
  assertValid(isPlainObject(value) && isWholeWithin(value.salaryOre, 1, WAGE_MAX_ORE), 'wageAfterTax');
  const { salaryOre, table } = value;
  const taxOre = ORE_PER_SEK * monthlyDeduction(Math.floor(salaryOre / ORE_PER_SEK), table, rules);
  const netOre = salaryOre - taxOre;
  return {
    netOre,
    taxOre,
    taxTenths: divideRoundHalfUp(taxOre * 1000, salaryOre),
    yearNetOre: MONTHS_PER_YEAR * netOre,
    yearTaxOre: MONTHS_PER_YEAR * taxOre
  };
}
