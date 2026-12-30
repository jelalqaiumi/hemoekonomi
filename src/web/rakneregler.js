import { formatRateHundredths } from '/core/loan.js';
import { formatSek } from '/core/money.js';
import { mortgagePlan, validateMortgageDraft } from '/core/mortgage.js';
import { isBlank } from '/core/fields.js';
import { formatPercent } from '/core/percent.js';
import { rotRutPlan, validateRotRutDraft } from '/core/rotrut.js';
import { studentLoanPlan, validateStudentDraft } from '/core/student-loan.js';
import { validateWageDraft, wageAfterTax } from '/core/wage.js';
import { element, liveForm, missingText, setTexts, showResult, tableRow } from '/rakna.js';

// Räknarna som bygger på årets värden (ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2").
// rules är värdena för nycklarna, och kommer från sidan som startar räknaren.

export { MORTGAGE_KEYS } from '/core/mortgage.js';
export { ROTRUT_KEYS } from '/core/rotrut.js';
export { STUDENT_KEYS } from '/core/student-loan.js';
export { WAGE_KEYS } from '/core/wage.js';

const NOTHING_LEFT = 'Då går hela din inkomst åt, och inget blir över i månaden.';
const BANK_NOTE = 'Banken räknar med högre ränta och egna marginaler och kan låna ut mindre.';
const NOTHING_LEFT_BELOW_ORE = 10000;
const NO_HOUSING_FEE = 'Du har inte skrivit någon avgift eller drift, så den räknas som noll.';
const NO_LOAN = 'Det som blir kvar räcker inte till ett lån med de här uppgifterna.';

function mortgageLimitText({ limitedBy, rows }) {
  if (limitedBy === 'downPayment') {
    return 'Kontantinsatsen sätter gränsen.';
  }
  return rows[0].leftOre < NOTHING_LEFT_BELOW_ORE ? `${NOTHING_LEFT} ${BANK_NOTE}` : BANK_NOTE;
}

// Ett formulär med en rad per resultat. ids är resultatets element, och calculate får
// utkastet och svarar med felen, eller med texterna till elementen. Saknar svaret texts
// är tomradens text empty. ownTexts är de tomma fälten vars fel visas i tomraden.
function rulesForm(part, { fields, selects = {}, ids, ownTexts = [], onClear = () => {} }, calculate) {
  const emptyText = element(`calc-${part}-empty`).textContent;

  liveForm(`calc-${part}-form`, { fields, selects }, (draft) => {
    const { errors = [], texts, empty } = calculate(draft);
    if (texts === undefined) {
      showResult(part, false);
      onClear();
      setTexts({
        ...Object.fromEntries(ids.map((id) => [`calc-${part}-${id}`, ''])),
        [`calc-${part}-empty`]: empty ?? missingText(draft, errors, emptyText, ownTexts)
      });
      return errors;
    }
    setTexts(Object.fromEntries(ids.map((id) => [`calc-${part}-${id}`, texts[id]])));
    showResult(part, true);
    return [];
  });
}

export function createWageCalculator(rules) {
  rulesForm('wage', {
    fields: { salarySek: 'calc-wage-salary', table: 'calc-wage-table' },
    selects: { municipality: 'calc-wage-municipality' },
    ids: ['net', 'tax', 'percent', 'year-net', 'year-tax', 'used-table'],
    ownTexts: ['municipality']
  }, (draft) => {
    const result = validateWageDraft(draft);
    if (!result.ok) {
      return result;
    }
    const wage = wageAfterTax(result.value, rules);
    return {
      texts: {
        net: formatSek(wage.netOre),
        tax: formatSek(wage.taxOre),
        percent: formatPercent(wage.taxTenths),
        'year-net': formatSek(wage.yearNetOre),
        'year-tax': formatSek(wage.yearTaxOre),
        'used-table': String(result.value.table)
      }
    };
  });
}

export function createMortgageCalculator(rules) {
  const rows = element('calc-mortgage-rows');

  rulesForm('mortgage', {
    fields: {
      incomeSek: 'calc-mortgage-income',
      expensesSek: 'calc-mortgage-expenses',
      feeSek: 'calc-mortgage-fee',
      downPaymentSek: 'calc-mortgage-down',
      ratePercent: 'calc-mortgage-rate'
    },
    ids: ['price', 'loan', 'share', 'cost', 'amortization', 'relief', 'limit', 'blank'],
    ownTexts: ['expensesSek', 'room'],
    onClear: () => rows.replaceChildren()
  }, (draft) => {
    const result = validateMortgageDraft(draft);
    if (!result.ok) {
      return result;
    }
    const plan = mortgagePlan(result.value, rules);
    if (plan === null) {
      return { empty: NO_LOAN };
    }
    rows.replaceChildren(...plan.rows.map((row) => tableRow([
      formatRateHundredths(row.rateHundredths),
      formatSek(row.interestOre),
      formatSek(row.costOre),
      formatSek(row.leftOre)
    ])));
    return {
      texts: {
        price: formatSek(plan.priceOre),
        loan: formatSek(plan.loanOre),
        share: formatPercent(plan.loanTenths),
        cost: formatSek(plan.rows[0].costOre),
        amortization: formatSek(plan.amortizationOre),
        relief: formatSek(plan.reliefOre),
        limit: mortgageLimitText(plan),
        blank: isBlank(draft.feeSek) ? NO_HOUSING_FEE : ''
      }
    };
  });
}

export function createRotRutCalculator(rules) {
  rulesForm('rotrut', {
    fields: {
      laborSek: 'calc-rotrut-labor',
      otherSek: 'calc-rotrut-other',
      usedRotSek: 'calc-rotrut-used-rot',
      usedRutSek: 'calc-rotrut-used-rut'
    },
    selects: { kind: 'calc-rotrut-kind' },
    ids: ['pay', 'deduction', 'left', 'limit']
  }, (draft) => {
    const result = validateRotRutDraft(draft, rules);
    if (!result.ok) {
      return result;
    }
    const plan = rotRutPlan(result.value, rules);
    return {
      texts: {
        pay: formatSek(plan.payOre),
        deduction: formatSek(plan.deductionOre),
        left: formatSek(plan.roomOre - plan.deductionOre),
        limit: plan.deductionOre < plan.fullDeductionOre
          ? `Avdraget stannar vid taket. Utan taket hade det varit ${formatSek(plan.fullDeductionOre)}.`
          : ''
      }
    };
  });
}

const STUDENT_NOTES = Object.freeze({
  normal: '',
  lowest: 'Det är det lägsta årsbeloppet.',
  all: 'Skulden är mindre än det lägsta årsbeloppet, så hela betalas första året.'
});

// year är året som rules gäller.
export function createStudentLoanCalculator(rules, year) {
  rulesForm('student', {
    fields: { debtSek: 'calc-student-debt', age: 'calc-student-age', firstYear: 'calc-student-first' },
    ids: ['year', 'fee', 'month', 'time', 'note'],
    ownTexts: ['left']
  }, (draft) => {
    const result = validateStudentDraft(draft, rules, year);
    if (!result.ok) {
      return result;
    }
    const plan = studentLoanPlan(result.value, rules);
    return {
      texts: {
        year: formatSek(plan.yearOre),
        fee: formatSek(plan.feeOre),
        month: formatSek(plan.monthOre),
        time: `Du har ${plan.years} år kvar att betala.`,
        note: STUDENT_NOTES[plan.kind]
      }
    };
  });
}
