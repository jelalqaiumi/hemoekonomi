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
import { divideRoundHalfUp, sekToOre } from './money.js';

// Vad bilen kostar per mil, månad och år (ARKITEKTUR.md, "Etapp 3"). Räntan på billånet
// räknas men inte amorteringen, eftersom värdeminskningen är samma pengar.

export const CAR_MAX_MIL = 50000;
export const CAR_MAX_CONSUMPTION_HUNDREDTHS = 10000;
export const CAR_MAX_FUEL_PRICE_ORE = 100000;

const MONTHS_PER_YEAR = 12;
const CONSUMPTION_HUNDREDTHS_PER_UNIT = 100;
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);
const AMOUNT_KEYS = Object.freeze(['insuranceOre', 'interestOre', 'taxOre', 'depreciationOre', 'otherOre']);

const MIL_TEXTS = Object.freeze({
  notWhole: 'Antalet mil måste vara ett heltal, till exempel 1500.',
  tooFew: 'Antalet mil måste vara minst 1.',
  tooMany: 'Antalet mil får vara högst 50\u00a0000.'
});

const CONSUMPTION_TEXTS = Object.freeze({
  notNumber: 'Förbrukningen måste vara ett tal, till exempel 0,65.',
  negative: 'Förbrukningen kan inte vara negativ.',
  tooLarge: 'Förbrukningen får vara högst 100 per mil.',
  decimals: 'Förbrukningen får ha högst två decimaler.'
});

const FUEL_PRICE_TEXTS = Object.freeze({
  notNumber: 'Priset måste vara ett tal, till exempel 18,50.',
  negative: 'Priset kan inte vara negativt.',
  tooLarge: 'Priset får vara högst 1000 kr.',
  decimals: 'Priset får ha högst två decimaler.'
});

const CONSUMPTION_MISSING = 'Fyll i förbrukningen per mil också.';
const FUEL_PRICE_MISSING = 'Fyll i priset per liter eller kWh också.';
const NO_COST = 'Fyll i minst en kostnad.';

// Förbrukningen och priset hör ihop: båda tomma är 0, men bara det ena är ett fel.
function checkFuelField(raw, otherRaw, missing, rules) {
  if (isBlank(raw)) {
    return isBlank(otherRaw) ? { value: 0 } : { message: missing };
  }
  return checkHundredths(raw, rules);
}

// Årets kostnader i den ordning de visas.
function yearParts(value) {
  const fuelOre = divideRoundHalfUp(
    value.mil * value.consumptionHundredths * value.fuelPriceOre,
    CONSUMPTION_HUNDREDTHS_PER_UNIT
  );
  return [
    { label: 'Drivmedel', ore: fuelOre },
    { label: 'Värdeminskning', ore: value.depreciationOre },
    { label: 'Försäkring', ore: MONTHS_PER_YEAR * value.insuranceOre },
    { label: 'Ränta och avgifter på billånet', ore: MONTHS_PER_YEAR * value.interestOre },
    { label: 'Skatt', ore: value.taxOre },
    { label: 'Övrigt', ore: value.otherOre }
  ].filter(({ ore }) => ore > 0);
}

export function validateCarDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const { consumption, fuelPrice } = source;
  const result = collect([
    ['mil', 'mil', checkWhole(source.mil, { min: 1, max: CAR_MAX_MIL, texts: MIL_TEXTS })],
    ['consumption', 'consumptionHundredths', checkFuelField(consumption, fuelPrice, CONSUMPTION_MISSING, {
      maxHundredths: CAR_MAX_CONSUMPTION_HUNDREDTHS,
      texts: CONSUMPTION_TEXTS
    })],
    ['fuelPrice', 'fuelPriceOre', checkFuelField(fuelPrice, consumption, FUEL_PRICE_MISSING, {
      maxHundredths: CAR_MAX_FUEL_PRICE_ORE,
      texts: FUEL_PRICE_TEXTS
    })],
    ['insuranceSek', 'insuranceOre', checkOptionalAmountOre(source.insuranceSek)],
    ['interestSek', 'interestOre', checkOptionalAmountOre(source.interestSek)],
    ['taxSek', 'taxOre', checkOptionalAmountOre(source.taxSek)],
    ['depreciationSek', 'depreciationOre', checkOptionalAmountOre(source.depreciationSek)],
    ['otherSek', 'otherOre', checkOptionalAmountOre(source.otherSek)]
  ]);
  if (result.ok && yearParts(result.value).length === 0) {
    return { ok: false, errors: [{ field: 'cost', message: NO_COST }] };
  }
  return result;
}

function isCarValue(value) {
  return isPlainObject(value) &&
    isWholeWithin(value.mil, 1, CAR_MAX_MIL) &&
    isWholeWithin(value.consumptionHundredths, 0, CAR_MAX_CONSUMPTION_HUNDREDTHS) &&
    isWholeWithin(value.fuelPriceOre, 0, CAR_MAX_FUEL_PRICE_ORE) &&
    AMOUNT_KEYS.every((key) => isWholeWithin(value[key], 0, AMOUNT_MAX_ORE)) &&
    yearParts(value).length > 0;
}

export function carCost(value) {
  assertValid(isCarValue(value), 'carCost');
  const parts = yearParts(value);
  const yearOre = parts.reduce((sum, { ore }) => sum + ore, 0);
  return {
    yearOre,
    monthOre: divideRoundHalfUp(yearOre, MONTHS_PER_YEAR),
    perMilOre: divideRoundHalfUp(yearOre, value.mil),
    parts
  };
}
