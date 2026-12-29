import { AMOUNT_MAX_SEK, isPlainObject } from './entry.js';
import { assertValid, checkAmountOre, checkHundredths, checkOptionalAmountOre, collect, isBlank, isWholeWithin } from './fields.js';
import { divideRoundHalfUp, sekToOre } from './money.js';

// Hur stort bolån som ryms i hushållets ekonomi (ARKITEKTUR.md, "Etapp 3: öppna räknare,
// omgång 2"). Reglerna för belåning, amortering och ränteavdrag kommer som rules.

export const MORTGAGE_KEYS = Object.freeze(['bolaneregler', 'ranteavdrag', 'ranteavdrag-grans']);
export const MORTGAGE_MAX_RATE_HUNDREDTHS = 2000;

const WHOLE = 10000;
const MONTHS_PER_YEAR = 12;
// Årsräntan i hundradels procent till kostnaden för en månad.
const MONTHLY_RATE_DIVISOR = WHOLE * MONTHS_PER_YEAR;
const LOAN_STEP_ORE = 100000;
const RATE_STEPS = Object.freeze([0, 100, 200, 300]);
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);

const NO_EXPENSES = 'Fyll i dina andra utgifter, eller skriv 0.';
const NO_ROOM = 'Utgifterna är lika stora som inkomsten eller större, så inget blir kvar till ett lån.';
const RATE_TEXTS = Object.freeze({
  notNumber: 'Räntan måste vara ett tal, till exempel 4,5.',
  negative: 'Räntan kan inte vara negativ.',
  tooLarge: 'Räntan får vara högst 20 procent.',
  decimals: 'Räntan får ha högst två decimaler.'
});

// Ett tomt fält som räknas som noll hade gett ett för högt pris.
function checkExpenses(raw) {
  return isBlank(raw) ? { message: NO_EXPENSES } : checkOptionalAmountOre(raw);
}

export function validateMortgageDraft(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const result = collect([
    ['incomeSek', 'incomeOre', checkAmountOre(source.incomeSek)],
    ['expensesSek', 'expensesOre', checkExpenses(source.expensesSek)],
    ['feeSek', 'feeOre', checkOptionalAmountOre(source.feeSek)],
    ['downPaymentSek', 'downPaymentOre', checkAmountOre(source.downPaymentSek)],
    ['ratePercent', 'rateHundredths', checkHundredths(source.ratePercent, {
      maxHundredths: MORTGAGE_MAX_RATE_HUNDREDTHS,
      texts: RATE_TEXTS
    })]
  ]);
  if (!result.ok) {
    return result;
  }
  const { incomeOre, expensesOre, feeOre, downPaymentOre, rateHundredths } = result.value;
  const roomOre = incomeOre - expensesOre - feeOre;
  if (roomOre < 1) {
    return { ok: false, errors: [{ field: 'room', message: NO_ROOM }] };
  }
  return { ok: true, value: { roomOre, feeOre, downPaymentOre, rateHundredths } };
}

function largestLoan(downPaymentOre, shareLimit) {
  return Math.floor((downPaymentOre * shareLimit) / (WHOLE - shareLimit));
}

function monthlyInterest(loanOre, rateHundredths) {
  return divideRoundHalfUp(loanOre * rateHundredths, MONTHLY_RATE_DIVISOR);
}

function monthlyAmortization(loanOre, downPaymentOre, limits) {
  const priceOre = loanOre + downPaymentOre;
  const isAbove = (share) => loanOre * WHOLE > share * priceOre;
  const rate = isAbove(limits.gransHog)
    ? limits.amorteringHog
    : isAbove(limits.gransLag) ? limits.amorteringLag : 0;
  return Math.floor((loanOre * rate + MONTHLY_RATE_DIVISOR - 1) / MONTHLY_RATE_DIVISOR);
}

function monthlyRelief(loanOre, rateHundredths, relief, reliefLimitOre) {
  const yearInterestOre = Math.floor((loanOre * rateHundredths) / WHOLE);
  const lowPartOre = Math.min(yearInterestOre, reliefLimitOre);
  const highPartOre = yearInterestOre - lowPartOre;
  return Math.floor((lowPartOre * relief.lag + highPartOre * relief.hog) / MONTHLY_RATE_DIVISOR);
}

// null när inget lån ryms.
export function mortgagePlan(value, rules) {
  assertValid(
    isPlainObject(value) &&
      isWholeWithin(value.roomOre, 1, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.feeOre, 0, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.downPaymentOre, 1, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.rateHundredths, 0, MORTGAGE_MAX_RATE_HUNDREDTHS) &&
      isPlainObject(rules),
    'mortgagePlan'
  );
  const { roomOre, feeOre, downPaymentOre, rateHundredths } = value;
  const limits = rules.bolaneregler;

  // Ett lägre amorteringskrav ger ibland ett större lån, så varje krav prövas för sig.
  const candidate = (shareLimit, amortizationRate) => {
    // Utan ränta och amortering blir kvoten Infinity: bara belåningen begränsar.
    const affordable = Math.floor((roomOre * MONTHLY_RATE_DIVISOR) / (rateHundredths + amortizationRate));
    return Math.min(largestLoan(downPaymentOre, shareLimit), affordable);
  };
  const toStep = (ore) => Math.floor(ore / LOAN_STEP_ORE) * LOAN_STEP_ORE;
  const costOf = (loan) => monthlyInterest(loan, rateHundredths) + monthlyAmortization(loan, downPaymentOre, limits);

  let loanOre = toStep(Math.max(
    candidate(limits.gransLag, 0),
    candidate(limits.gransHog, limits.amorteringLag),
    candidate(limits.tak, limits.amorteringHog)
  ));
  // Avrundningen till öre kan göra kostnaden ett öre större än det som är kvar.
  if (costOf(loanOre) > roomOre) {
    loanOre -= LOAN_STEP_ORE;
  }
  if (loanOre < 1) {
    return null;
  }

  const amortizationOre = monthlyAmortization(loanOre, downPaymentOre, limits);
  const priceOre = loanOre + downPaymentOre;
  return {
    priceOre,
    loanOre,
    loanTenths: divideRoundHalfUp(loanOre * 1000, priceOre),
    limitedBy: loanOre === toStep(largestLoan(downPaymentOre, limits.tak)) ? 'downPayment' : 'cost',
    reliefOre: monthlyRelief(loanOre, rateHundredths, rules.ranteavdrag, rules['ranteavdrag-grans']),
    amortizationOre,
    rows: RATE_STEPS.map((step) => {
      const interestOre = monthlyInterest(loanOre, rateHundredths + step);
      return {
        rateHundredths: rateHundredths + step,
        interestOre,
        costOre: interestOre + amortizationOre + feeOre,
        leftOre: roomOre - interestOre - amortizationOre
      };
    })
  };
}
