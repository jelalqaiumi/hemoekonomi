import { AMOUNT_MAX_SEK, isPlainObject } from './entry.js';
import { assertValid, checkAmountOre, checkWhole, collect, isWholeWithin } from './fields.js';
import { divideRoundHalfUp, sekToOre } from './money.js';

// Årsbeloppet på ett studielån från 2022 eller senare (ARKITEKTUR.md, "Etapp 3: öppna
// räknare, omgång 2"). Formeln är härledd ur studiestödslagen 4 kap. 8 § och är inte CSN:s
// egen, så beloppet är ungefärligt. Räntan och reglerna kommer som rules.

export const STUDENT_KEYS = Object.freeze([
  'prisbasbelopp',
  'studielan-ranta',
  'studielan-tid',
  'studielan-regler',
  'studielan-avgift'
]);

const MIN_AGE = 18;
const MONTHS_PER_YEAR = 12;
const WHOLE = 10000;
// Räntan står i tusendels procent och ökningen i hundradels.
const WHOLE_THOUSANDTHS = 100000;
const THOUSANDTHS_PER_HUNDREDTH = 10;
const YEAR_STEP_ORE = 1000;
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);

export function validateStudentDraft(draft, rules) {
  assertValid(isPlainObject(rules), 'validateStudentDraft');
  const source = isPlainObject(draft) ? draft : {};
  const maxAge = rules['studielan-tid'].sistaAlder;
  return collect([
    ['debtSek', 'debtOre', checkAmountOre(source.debtSek)],
    ['age', 'age', checkWhole(source.age, {
      min: MIN_AGE,
      max: maxAge,
      texts: {
        notWhole: 'Åldern måste vara ett heltal.',
        tooFew: `Räknaren gäller från ${MIN_AGE} år.`,
        tooMany: `Räknaren gäller till och med det år du fyller ${maxAge}.`
      }
    })]
  ]);
}

// Den första av betalningar som ökar lika mycket varje år och nollar skulden på years år.
function firstPayment(debtOre, years, rateThousandths, increaseThousandths) {
  const rate = rateThousandths / WHOLE_THOUSANDTHS;
  if (rateThousandths === increaseThousandths) {
    return (debtOre * (1 + rate)) / years;
  }
  const difference = (rateThousandths - increaseThousandths) / WHOLE_THOUSANDTHS;
  const growth = (1 + increaseThousandths / WHOLE_THOUSANDTHS) / (1 + rate);
  return (debtOre * difference) / (1 - growth ** years);
}

export function studentLoanPlan(value, rules) {
  assertValid(
    isPlainObject(value) &&
      isPlainObject(rules) &&
      isWholeWithin(value.debtOre, 1, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.age, MIN_AGE, rules['studielan-tid'].sistaAlder),
    'studentLoanPlan'
  );
  const { debtOre, age } = value;
  const time = rules['studielan-tid'];
  const { okning, lagst } = rules['studielan-regler'];
  const feeOre = rules['studielan-avgift'];
  const leastOre = divideRoundHalfUp(rules.prisbasbelopp * lagst, WHOLE);
  const plan = (yearOre, years, kind) => ({
    yearOre,
    feeOre,
    monthOre: divideRoundHalfUp(yearOre + feeOre, MONTHS_PER_YEAR),
    years,
    kind
  });

  if (debtOre < leastOre) {
    return plan(debtOre, 1, 'all');
  }
  const years = Math.min(time.ar, time.sistaAlder - age + 1);
  const exactOre = firstPayment(debtOre, years, rules['studielan-ranta'], okning * THOUSANDTHS_PER_HUNDREDTH);
  const yearOre = Math.round(exactOre / YEAR_STEP_ORE) * YEAR_STEP_ORE;
  // Med det lägsta beloppet är lånet betalt tidigare, och hur mycket tidigare räknas inte.
  return yearOre < leastOre ? plan(leastOre, null, 'lowest') : plan(yearOre, years, 'normal');
}
