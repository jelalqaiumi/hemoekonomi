import { AMOUNT_MAX_SEK, isPlainObject } from './entry.js';
import { assertValid, checkAmountOre, checkWhole, collect, isBlank, isWholeWithin } from './fields.js';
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
// Studiestödslagen 4 kap. 3 §: ett lån från 2022 betalas tillbaka tidigast från 2023.
const EARLIEST_FIRST_YEAR = 2023;
const MONTHS_PER_YEAR = 12;
const WHOLE = 10000;
// Räntan står i tusendels procent och ökningen i hundradels.
const WHOLE_THOUSANDTHS = 100000;
const THOUSANDTHS_PER_HUNDREDTH = 10;
const YEAR_STEP_ORE = 1000;
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);

const NO_TIME_LEFT = 'Tiden att betala tillbaka är slut. Finns det skuld kvar ska den betalas året efter, så titta i ditt besked från CSN.';

function checkFirstYear(raw, year) {
  if (isBlank(raw)) {
    return { value: year };
  }
  return checkWhole(raw, {
    min: EARLIEST_FIRST_YEAR,
    max: year,
    texts: {
      notWhole: 'Året måste vara ett heltal, till exempel 2025.',
      tooFew: `Lån från 2022 började betalas tillbaka tidigast ${EARLIEST_FIRST_YEAR}.`,
      tooMany: `Skriv ett år till och med ${year}.`
    }
  });
}

// year är året som rules gäller, och det år åldern fylls.
export function validateStudentDraft(draft, rules, year) {
  assertValid(isPlainObject(rules) && Number.isSafeInteger(year), 'validateStudentDraft');
  const source = isPlainObject(draft) ? draft : {};
  const { ar, sistaAlder: maxAge } = rules['studielan-tid'];
  const result = collect([
    ['debtSek', 'debtOre', checkAmountOre(source.debtSek)],
    ['age', 'age', checkWhole(source.age, {
      min: MIN_AGE,
      max: maxAge,
      texts: {
        notWhole: 'Åldern måste vara ett heltal.',
        tooFew: `Räknaren gäller från ${MIN_AGE} år.`,
        tooMany: `Räknaren gäller till och med det år du fyller ${maxAge}.`
      }
    })],
    ['firstYear', 'firstYear', checkFirstYear(source.firstYear, year)]
  ]);
  if (!result.ok) {
    return result;
  }
  const { debtOre, age, firstYear } = result.value;
  const yearsLeft = Math.min(ar - (year - firstYear), maxAge - age + 1);
  if (yearsLeft < 1) {
    return { ok: false, errors: [{ field: 'left', message: NO_TIME_LEFT }] };
  }
  return { ok: true, value: { debtOre, yearsLeft } };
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

// Åren tills skulden är betald när det lägsta beloppet ökar varje år (4 kap. 10 §).
function yearsAtLeast(debtOre, leastOre, rateThousandths, increaseThousandths) {
  let left = debtOre;
  let payment = leastOre;
  let years = 0;
  while (left > 0) {
    left = left * (1 + rateThousandths / WHOLE_THOUSANDTHS) - payment;
    payment *= 1 + increaseThousandths / WHOLE_THOUSANDTHS;
    years += 1;
  }
  return years;
}

export function studentLoanPlan(value, rules) {
  assertValid(
    isPlainObject(value) &&
      isPlainObject(rules) &&
      isWholeWithin(value.debtOre, 1, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.yearsLeft, 1, rules['studielan-tid'].ar),
    'studentLoanPlan'
  );
  const { debtOre, yearsLeft } = value;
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
  // Med ett enda år kvar räknar CSN ingen ränta.
  if (yearsLeft === 1) {
    return plan(debtOre, 1, 'normal');
  }
  const rate = rules['studielan-ranta'];
  const increase = okning * THOUSANDTHS_PER_HUNDREDTH;
  const exactOre = firstPayment(debtOre, yearsLeft, rate, increase);
  const yearOre = Math.round(exactOre / YEAR_STEP_ORE) * YEAR_STEP_ORE;
  return yearOre < leastOre
    ? plan(leastOre, yearsAtLeast(debtOre, leastOre, rate, increase), 'lowest')
    : plan(yearOre, yearsLeft, 'normal');
}
