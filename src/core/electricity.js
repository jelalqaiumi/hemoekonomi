import { AMOUNT_MAX_SEK, isPlainObject } from './entry.js';
import {
  assertValid,
  checkHundredths,
  checkOptionalAmountOre,
  checkWhole,
  collect,
  isBlank,
  isWholeWithin
} from './fields.js';
import { divideRoundHalfUp, formatSek, sekToOre } from './money.js';

// Vad elen kostar med ett fast och ett rörligt avtal (ARKITEKTUR.md, "Etapp 3").
// Priset är hundradels öre per kWh, avgiften öre per månad.

export const ELECTRICITY_MAX_KWH = 1000000;
export const ELECTRICITY_MAX_PRICE_HUNDREDTHS = 200000;

const MONTHS_PER_YEAR = 12;
const PRICE_HUNDREDTHS_PER_ORE = 100;
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);

const USAGE_TEXTS = Object.freeze({
  notWhole: 'Förbrukningen måste vara ett helt antal kWh, till exempel 5000.',
  tooFew: 'Förbrukningen måste vara minst 1 kWh.',
  tooMany: 'Förbrukningen får vara högst 1\u00a0000\u00a0000 kWh.'
});

const PRICE_TEXTS = Object.freeze({
  notNumber: 'Elpriset måste vara ett tal i öre, till exempel 125,50.',
  negative: 'Elpriset kan inte vara negativt.',
  tooLarge: 'Elpriset får vara högst 2000 öre per kWh.',
  decimals: 'Elpriset får ha högst två decimaler.'
});

const NO_CONTRACT = 'Fyll i elpriset för minst ett avtal.';
const PRICE_MISSING = 'Fyll i elpriset för avtalet också.';

// Ett avtal utan pris och utan avgift finns inte: priset blir null.
function checkPrice(raw, fee) {
  if (isBlank(raw)) {
    return fee.value === 0 ? { value: null } : { message: PRICE_MISSING };
  }
  return checkHundredths(raw, { maxHundredths: ELECTRICITY_MAX_PRICE_HUNDREDTHS, texts: PRICE_TEXTS });
}

function contractOf(priceHundredths, feeOre) {
  return priceHundredths === null ? null : { priceHundredths, feeOre };
}

export function validateElectricityDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const fixedFee = checkOptionalAmountOre(source.fixedFeeSek);
  const variableFee = checkOptionalAmountOre(source.variableFeeSek);
  const fixedPrice = checkPrice(source.fixedPrice, fixedFee);
  const variablePrice = checkPrice(source.variablePrice, variableFee);
  const checks = [
    ['usageKwh', 'usageKwh', checkWhole(source.usageKwh, { min: 1, max: ELECTRICITY_MAX_KWH, texts: USAGE_TEXTS })],
    ['fixedPrice', 'fixedPrice', fixedPrice],
    ['fixedFeeSek', 'fixedFee', fixedFee],
    ['variablePrice', 'variablePrice', variablePrice],
    ['variableFeeSek', 'variableFee', variableFee]
  ];
  if (fixedPrice.value === null && variablePrice.value === null) {
    checks.push(['price', 'price', { message: NO_CONTRACT }]);
  }
  const result = collect(checks);
  if (!result.ok) {
    return result;
  }
  const { value } = result;
  return {
    ok: true,
    value: {
      usageKwh: value.usageKwh,
      fixed: contractOf(value.fixedPrice, value.fixedFee),
      variable: contractOf(value.variablePrice, value.variableFee)
    }
  };
}

function isContract(contract) {
  return contract === null || (isPlainObject(contract) &&
    isWholeWithin(contract.priceHundredths, 0, ELECTRICITY_MAX_PRICE_HUNDREDTHS) &&
    isWholeWithin(contract.feeOre, 0, AMOUNT_MAX_ORE));
}

function contractCost(usageKwh, contract) {
  if (contract === null) {
    return null;
  }
  const { priceHundredths, feeOre } = contract;
  const yearOre = divideRoundHalfUp(usageKwh * priceHundredths, PRICE_HUNDREDTHS_PER_ORE) + MONTHS_PER_YEAR * feeOre;
  return { yearOre, monthOre: divideRoundHalfUp(yearOre, MONTHS_PER_YEAR) };
}

export function electricityCost(value) {
  assertValid(
    isPlainObject(value) &&
      isWholeWithin(value.usageKwh, 1, ELECTRICITY_MAX_KWH) &&
      isContract(value.fixed) &&
      isContract(value.variable) &&
      (value.fixed !== null || value.variable !== null),
    'electricityCost'
  );
  return { fixed: contractCost(value.usageKwh, value.fixed), variable: contractCost(value.usageKwh, value.variable) };
}

function isCost(cost) {
  return isPlainObject(cost) &&
    isWholeWithin(cost.yearOre, 0, Number.MAX_SAFE_INTEGER) &&
    isWholeWithin(cost.monthOre, 0, Number.MAX_SAFE_INTEGER);
}

export function electricityText(name, cost) {
  assertValid(typeof name === 'string' && !isBlank(name) && isCost(cost), 'electricityText');
  return `${name}: ${formatSek(cost.monthOre)} per månad, ${formatSek(cost.yearOre)} per år.`;
}

// Tom text när det bara finns ett avtal att visa.
export function comparisonText(costs) {
  assertValid(
    isPlainObject(costs) &&
      (costs.fixed === null || isCost(costs.fixed)) &&
      (costs.variable === null || isCost(costs.variable)),
    'comparisonText'
  );
  const { fixed, variable } = costs;
  if (fixed === null || variable === null) {
    return '';
  }
  const difference = fixed.yearOre - variable.yearOre;
  if (difference === 0) {
    return 'Avtalen kostar lika mycket med de här priserna.';
  }
  const cheaper = difference > 0 ? 'Rörligt avtal' : 'Fast avtal';
  return `${cheaper} är ${formatSek(Math.abs(difference))} billigare per år med de här priserna.`;
}
