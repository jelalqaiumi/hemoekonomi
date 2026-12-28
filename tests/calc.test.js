import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  AMORTIZATION_MAX_MONTHS,
  GROWTH_MAX_RATE_HUNDREDTHS,
  GROWTH_MAX_YEARS,
  SAVING_BUDGET_CATEGORY,
  SAVING_DEFAULT_NAME,
  durationText,
  growthLines,
  growthPlan,
  loanCalculation,
  savingAddedText,
  savingBudgetDraft,
  savingPeriodText,
  savingPlan,
  validateGrowthDraft,
  validateLoanCalcDraft,
  validateSavingDraft
} from '../src/core/calc.js';
import { resolveCategories } from '../src/core/category.js';
import { validateTemplateDraft } from '../src/core/item.js';
import { loanPlan } from '../src/core/loan.js';
import { formatSek } from '../src/core/money.js';

// Del 16 A, paket 2: kravlistan (A1) till (A9). Hårt blanksteg skrivs som escape,
// eftersom tecknet inte syns. Ingen klocka läses i filen.

const BELOPP = {
  tal: 'Beloppet måste vara ett tal.',
  hjalp: 'Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000 eller 139,50.',
  positivt: 'Beloppet måste vara större än 0 kr.',
  decimaler: 'Beloppet får ha högst två decimaler.'
};
const MAX_ORE = 999999999;
const MILJON = '1'.repeat(1000000);
const SKRAP = [NaN, Infinity, -Infinity, null, 'x', 1n, Symbol('x'), {}, [], true];

function fel(result) {
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result).sort(), ['errors', 'ok']);
  return result.errors;
}

function kastar(namn, anrop, etikett) {
  assert.throws(anrop, (error) => {
    assert.equal(error instanceof RangeError, true, `${etikett}: ${error}`);
    assert.equal(error.message, `${namn} kräver validerad indata.`, etikett);
    return true;
  }, etikett);
}

function utanMinusNoll(value, etikett) {
  if (typeof value === 'number') {
    assert.equal(Number.isSafeInteger(value) && !Object.is(value, -0), true, `${etikett}: ${Object.is(value, -0) ? '-0' : value}`);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, inner] of Object.entries(value)) {
      utanMinusNoll(inner, `${etikett}.${key}`);
    }
  }
}

test('konstanterna i calc.js', () => {
  assert.deepEqual(
    [GROWTH_MAX_RATE_HUNDREDTHS, GROWTH_MAX_YEARS, AMORTIZATION_MAX_MONTHS, SAVING_BUDGET_CATEGORY, SAVING_DEFAULT_NAME],
    [2000, 60, 2400, 'other_savings', 'Sparande till mål']
  );
});

// (A1)
const VAXT = { startSek: '100', monthlySek: '10', ratePercent: '7', years: '10' };

function vaxtfel(field, raw) {
  const errors = fel(validateGrowthDraft({ ...VAXT, [field]: raw }));
  assert.deepEqual(errors.map((error) => error.field), [field], `${field}=${String(raw).slice(0, 40)}`);
  return errors[0].message;
}

test('(A1) validateGrowthDraft: ett giltigt utkast som strängar och som tal', () => {
  const value = { startOre: 10000, monthlyOre: 1000, rateHundredths: 700, years: 10 };
  assert.deepEqual(validateGrowthDraft(VAXT), { ok: true, value });
  assert.deepEqual(validateGrowthDraft({ startSek: 100, monthlySek: 10, ratePercent: 7, years: 10 }), { ok: true, value });
  assert.deepEqual(
    validateGrowthDraft({ startSek: ' 1234,56 ', monthlySek: '0.01', ratePercent: ' 12,34 ', years: ' 3 ' }).value,
    { startOre: 123456, monthlyOre: 1, rateHundredths: 1234, years: 3 }
  );
});

test('(A1) validateGrowthDraft: avkastningens texter och gränser', () => {
  const tal = 'Avkastningen måste vara ett tal, till exempel 7.';
  for (const raw of [undefined, '', ' ', '7 %', 'sju', MILJON, ...SKRAP]) {
    assert.equal(vaxtfel('ratePercent', raw), tal, String(raw).slice(0, 40));
  }
  for (const raw of ['-0,01', '-0.01', -0.01, '-21']) {
    assert.equal(vaxtfel('ratePercent', raw), 'Avkastningen kan inte vara negativ.', String(raw));
  }
  for (const raw of ['20,01', '20.01', 20.01, '20,001', 20.001]) {
    assert.equal(vaxtfel('ratePercent', raw), 'Avkastningen får vara högst 20 procent.', String(raw));
  }
  for (const raw of ['0,001', 0.001, '19,999', '1,230001', 1.230001]) {
    assert.equal(vaxtfel('ratePercent', raw), 'Avkastningen får ha högst två decimaler.', String(raw));
  }
  for (const [raw, expected] of [['0', 0], [0, 0], ['-0', 0], [-0, 0], ['0,01', 1], ['20', 2000], [20, 2000], ['19,99', 1999]]) {
    const { value } = validateGrowthDraft({ ...VAXT, ratePercent: raw });
    assert.equal(Object.is(value?.rateHundredths, expected), true, String(raw));
  }
});

test('(A1) validateGrowthDraft: årens texter och gränser', () => {
  for (const raw of [undefined, '', '1,5', 1.5, '10.0', 'tio', MILJON, ...SKRAP]) {
    assert.equal(vaxtfel('years', raw), 'Antalet år måste vara ett heltal.', String(raw).slice(0, 40));
  }
  for (const raw of ['0', 0, '-0', -0, '-1', -1]) {
    assert.equal(vaxtfel('years', raw), 'Antalet år måste vara minst 1.', String(raw));
  }
  for (const raw of ['61', 61, '999999999999999']) {
    assert.equal(vaxtfel('years', raw), 'Antalet år får vara högst 60.', String(raw));
  }
  for (const raw of ['1', 1, '60', 60]) {
    assert.equal(validateGrowthDraft({ ...VAXT, years: raw }).value?.years, Number(raw), String(raw));
  }
});

test('(A1) validateGrowthDraft: valfria belopp, noll och vägledningen', () => {
  const nollor = [undefined, null, '', '  ', '0', '00', '0,00', '0.0', '-0', '-0,00', ' -0 ', 0, -0];
  for (const raw of nollor) {
    const start = validateGrowthDraft({ ...VAXT, startSek: raw });
    assert.equal(Object.is(start.value?.startOre, 0), true, `startSek=${String(raw)}`);
    const monthly = validateGrowthDraft({ ...VAXT, monthlySek: raw });
    assert.equal(Object.is(monthly.value?.monthlyOre, 0), true, `monthlySek=${String(raw)}`);
    assert.deepEqual(
      fel(validateGrowthDraft({ ...VAXT, startSek: raw, monthlySek: raw })),
      [{ field: 'monthlySek', message: 'Fyll i ett startbelopp eller ett månadssparande.' }],
      `båda ${String(raw)}`
    );
  }
  for (const field of ['startSek', 'monthlySek']) {
    for (const raw of ['12 000,00 kr', '12\u00a0000,00\u00a0kr', formatSek(1200000), '0'.repeat(16)]) {
      assert.equal(vaxtfel(field, raw), BELOPP.hjalp, raw);
    }
    for (const raw of ['-1', -1, '-0,01', '0,000000001', 1e-9]) {
      assert.equal(vaxtfel(field, raw), BELOPP.positivt, String(raw));
    }
    for (const raw of [...SKRAP.filter((v) => v !== null), 'abc', MILJON]) {
      assert.equal(vaxtfel(field, raw), BELOPP.tal, String(raw).slice(0, 40));
    }
    assert.equal(vaxtfel(field, '1,234'), BELOPP.decimaler);
    assert.match(vaxtfel(field, '10000000'), /^Beloppet får vara högst /);
    assert.equal(validateGrowthDraft({ ...VAXT, [field]: '9999999,99' }).ok, true);
  }
});

test('(A1) validateGrowthDraft: alla fel i fältens ordning, och ett utkast som inte är ett objekt', () => {
  assert.deepEqual(
    fel(validateGrowthDraft({ years: '0', ratePercent: '21', monthlySek: 'y', startSek: 'x' })).map((error) => error.field),
    ['startSek', 'monthlySek', 'ratePercent', 'years']
  );
  // Ett ogiltigt startbelopp ger bara sitt eget fel, inte också texten om att fylla i något.
  assert.deepEqual(fel(validateGrowthDraft({ ...VAXT, startSek: 'x', monthlySek: '0' })), [{ field: 'startSek', message: BELOPP.tal }]);
  for (const draft of [undefined, ...SKRAP]) {
    assert.deepEqual(fel(validateGrowthDraft(draft)).map((error) => error.field), ['monthlySek', 'ratePercent', 'years']);
  }
});

// (A2)
const vaxt = (startOre, monthlyOre, rateHundredths, years) => growthPlan({ startOre, monthlyOre, rateHundredths, years });

test('(A2) growthPlan mot facit', () => {
  const facit = [
    [[0, 100000, 0, 10], 12000000, 12000000, 0],
    [[10000000, 0, 700, 1], 10700000, 10000000, 700000],
    [[10000000, 0, 700, 10], 19671514, 10000000, 9671514],
    [[0, 100000, 700, 1], 1238030, 1200000, 38030]
  ];
  for (const [input, finalOre, paidOre, returnOre] of facit) {
    const { points, ...rest } = vaxt(...input);
    assert.deepEqual(rest, { finalOre, paidOre, returnOre }, input.join());
    assert.equal(points.length, input[3] + 1, input.join());
    assert.deepEqual(points.map((point) => point.year), Array.from({ length: input[3] + 1 }, (_, i) => i));
    assert.deepEqual(points[0], { year: 0, paidOre: input[0], valueOre: input[0] });
    assert.deepEqual(points.at(-1), { year: input[3], paidOre, valueOre: finalOre });
  }
});

test('(A2) growthPlan: 100 000 kr ger den effektiva årsräntan efter ett år, 1 till 20 procent', () => {
  for (let percent = 1; percent <= 20; percent += 1) {
    assert.equal(vaxt(10000000, 0, percent * 100, 1).finalOre, 10000000 + percent * 100000, `${percent} %`);
  }
});

test('(A2) growthPlan: varje punkt mot en sluten formel, inom 1 öre', () => {
  const fall = [[10000000, 100000, 700, 30], [5000, 250000, 325, 20], [12345678, 98765, 1234, 15], [0, 50000, 1, 40], [100000000, 1, 2000, 5]];
  for (const [start, monthly, rate, years] of fall) {
    const factor = (1 + rate / 10000) ** (1 / 12);
    for (const point of vaxt(start, monthly, rate, years).points) {
      const n = 12 * point.year;
      const expected = start * factor ** n + (monthly * (factor ** n - 1)) / (factor - 1);
      assert.equal(Math.abs(point.valueOre - expected) <= 1, true, `${start} ${monthly} ${rate} år ${point.year}: ${point.valueOre} mot ${expected}`);
      assert.equal(point.paidOre, start + n * monthly);
    }
  }
});

test('(A2) growthPlan: taken ger ett säkert heltal, och inget fält är negativt eller -0', () => {
  const tak = vaxt(MAX_ORE, MAX_ORE, 2000, 60);
  utanMinusNoll(tak, 'tak');
  assert.equal(tak.finalOre > 3e15, true);
  for (const start of [0, -0, 1, 2, 49, 100000]) {
    for (const monthly of [0, -0, 1, 3]) {
      if (start + monthly === 0) {
        continue;
      }
      for (const rate of [0, -0, 1, 50, 2000]) {
        for (const years of [1, 2, 60]) {
          const plan = vaxt(start, monthly, rate, years);
          const etikett = [start, monthly, rate, years].join();
          utanMinusNoll(plan, etikett);
          assert.equal(plan.returnOre >= 0, true, etikett);
          assert.equal(plan.returnOre, plan.finalOre - plan.paidOre, etikett);
        }
      }
    }
  }
});

test('(A2) growthPlan kastar utanför valideringens gränser', () => {
  const giltig = { startOre: 100, monthlyOre: 100, rateHundredths: 700, years: 10 };
  const gränser = { startOre: [-1, MAX_ORE + 1], monthlyOre: [-1, MAX_ORE + 1], rateHundredths: [-1, 2001], years: [0, -0, -1, 61] };
  for (const [field, utanför] of Object.entries(gränser)) {
    for (const raw of [undefined, 1.5, ...utanför, ...SKRAP]) {
      kastar('growthPlan', () => growthPlan({ ...giltig, [field]: raw }), `${field}=${String(raw)}`);
    }
  }
  kastar('growthPlan', () => vaxt(0, -0, 700, 10), 'båda noll');
  for (const raw of [undefined, -0, ...SKRAP]) {
    kastar('growthPlan', () => growthPlan(raw), String(raw));
  }
});

// (A3)
const PUNKTER = [
  { year: 0, paidOre: 100, valueOre: 100 },
  { year: 1, paidOre: 200, valueOre: 400 },
  { year: 2, paidOre: 300, valueOre: 800 }
];

test('(A3) growthLines mot facit', () => {
  assert.deepEqual(growthLines(PUNKTER), { paid: '0,52.5 60,45 120,37.5', value: '0,52.5 60,30 120,0' });
  const stor = growthLines(vaxt(MAX_ORE, MAX_ORE, 2000, 60).points);
  for (const line of [stor.paid, stor.value]) {
    assert.equal(line.split(' ').length, 61);
    assert.match(line, /^(\d{1,3}(\.\d)?,\d{1,2}(\.\d)?( |$))+$/);
  }
  assert.equal(stor.value.endsWith(' 120,0'), true);
});

test('(A3) growthLines kastar för en punkt, värdet 0 och en trasig punkt', () => {
  const sista = { year: 1, paidOre: 0, valueOre: 0 };
  const listor = [[], [PUNKTER[2]], [PUNKTER[0], { ...PUNKTER[1], year: 0 }], [{ year: 0, paidOre: 0, valueOre: 0 }, sista], [, PUNKTER[1]], [PUNKTER[0], , PUNKTER[2]], new Array(2)];
  for (const [i, list] of listor.entries()) {
    kastar('growthLines', () => growthLines(list), `lista ${i}`);
  }
  for (const index of [0, 1, 2]) {
    for (const field of ['year', 'paidOre', 'valueOre']) {
      for (const raw of [undefined, -1, 1.5, 801, ...SKRAP]) {
        // 801 är ett giltigt slutvärde och slutår, men för högt överallt annars.
        if (raw === 801 && index === 2 && field !== 'paidOre') {
          continue;
        }
        const list = PUNKTER.map((point, i) => (i === index ? { ...point, [field]: raw } : point));
        kastar('growthLines', () => growthLines(list), `${index}.${field}=${String(raw)}`);
      }
    }
  }
  for (const raw of [undefined, -0, ...SKRAP]) {
    kastar('growthLines', () => growthLines(raw), String(raw));
  }
});

// (A4)
const LOPTID = { loanSek: '1200', ratePercent: '4,5', mode: 'term', months: '24', amortizationSek: '' };
const RAK = { loanSek: '1200', ratePercent: '4,5', mode: 'amortization', months: '', amortizationSek: '100' };

test('(A4) validateLoanCalcDraft: båda lägena, och det andra fältets skräp påverkar inte', () => {
  const term = { ok: true, value: { loanOre: 120000, rateHundredths: 450, months: 24 } };
  const straight = { ok: true, value: { loanOre: 120000, rateHundredths: 450, amortizationOre: 10000 } };
  for (const skrap of [undefined, '', 'x', '-5', '99999', ...SKRAP]) {
    assert.deepEqual(validateLoanCalcDraft({ ...LOPTID, amortizationSek: skrap }), term, String(skrap));
    assert.deepEqual(validateLoanCalcDraft({ ...RAK, months: skrap }), straight, String(skrap));
  }
  for (const mode of [undefined, 'x', 1n, Symbol('x')]) {
    assert.deepEqual(validateLoanCalcDraft({ ...LOPTID, mode }), term, String(mode));
  }
  assert.deepEqual(validateLoanCalcDraft({ loanSek: 1200, ratePercent: 4.5, mode: 'term', months: 24 }), term);
  assert.deepEqual(validateLoanCalcDraft({ loanSek: 1200, ratePercent: 4.5, mode: 'amortization', amortizationSek: 100 }), straight);
});

test('(A4) validateLoanCalcDraft: räntans och löptidens gränser i loan.js', () => {
  for (const base of [LOPTID, RAK]) {
    for (const [raw, expected] of [['0', 0], ['-0', 0], [-0, 0], ['50', 5000], [50, 5000]]) {
      assert.equal(Object.is(validateLoanCalcDraft({ ...base, ratePercent: raw }).value?.rateHundredths, expected), true, String(raw));
    }
    for (const [raw, message] of [
      ['50,01', 'Räntan får vara högst 50 procent.'],
      ['-1', 'Räntan kan inte vara negativ.'],
      ['', 'Ange räntan i procent, till exempel 4,5.'],
      [Symbol('x'), 'Räntan måste vara ett tal, till exempel 4,5.']
    ]) {
      assert.deepEqual(fel(validateLoanCalcDraft({ ...base, ratePercent: raw })), [{ field: 'ratePercent', message }]);
    }
  }
  assert.equal(validateLoanCalcDraft({ ...LOPTID, months: '360' }).value?.months, 360);
  assert.equal(validateLoanCalcDraft({ ...LOPTID, months: 1 }).value?.months, 1);
  for (const [raw, message] of [
    ['361', 'Löptiden får vara högst 360 månader.'],
    ['0', 'Löptiden måste vara minst 1 månad.'],
    ['', 'Ange löptiden i hela månader.'],
    [1n, 'Löptiden måste vara ett helt antal månader.']
  ]) {
    assert.deepEqual(fel(validateLoanCalcDraft({ ...LOPTID, months: raw })), [{ field: 'months', message }]);
  }
});

test('(A4) validateLoanCalcDraft: amorteringens gränser', () => {
  const amortering = (loanSek, amortizationSek) => validateLoanCalcDraft({ ...RAK, loanSek, amortizationSek });
  const forLite = (belopp) => [{ field: 'amortizationSek', message: `Då tar lånet mer än 200 år att betala. Skriv minst ${belopp}\u00a0kr per månad.` }];
  assert.equal(amortering('1200', '1200').value?.amortizationOre, 120000);
  assert.deepEqual(fel(amortering('1200', '1200,01')), [{ field: 'amortizationSek', message: 'Amorteringen kan inte vara större än lånet.' }]);
  assert.equal(amortering('1000000', '416,67').value?.amortizationOre, 41667);
  assert.deepEqual(fel(amortering('1000000', '416,66')), forLite('416,67'));
  // Exakt 2400 månader är tillåtet, 2401 är det inte.
  assert.equal(amortering('2400', '1').value?.amortizationOre, 100);
  assert.deepEqual(fel(amortering('2400,01', '1')), forLite('1,01'));
  // Det minsta beloppet i texten går att skriva in.
  assert.equal(amortering('2400,01', '1,01').ok, true);
  assert.equal(amortering('0,01', '0,01').ok, true);
  for (const [raw, message] of [['', BELOPP.tal], [undefined, BELOPP.tal], ['0', BELOPP.positivt], ['12\u00a0000,00\u00a0kr', BELOPP.hjalp], [1n, BELOPP.tal]]) {
    assert.deepEqual(fel(amortering('1200', raw)), [{ field: 'amortizationSek', message }]);
  }
});

test('(A4) validateLoanCalcDraft: ett ogiltigt lån ger bara sitt eget fel, och felen har fältens ordning', () => {
  for (const base of [LOPTID, RAK]) {
    for (const [raw, message] of [['', BELOPP.tal], ['0', BELOPP.positivt], ['12 000', BELOPP.hjalp], [Symbol('x'), BELOPP.tal]]) {
      assert.deepEqual(fel(validateLoanCalcDraft({ ...base, loanSek: raw })), [{ field: 'loanSek', message }]);
    }
  }
  assert.deepEqual(fel(validateLoanCalcDraft({ mode: 'amortization' })).map((error) => error.field), ['loanSek', 'ratePercent', 'amortizationSek']);
  for (const draft of [undefined, ...SKRAP]) {
    assert.deepEqual(fel(validateLoanCalcDraft(draft)).map((error) => error.field), ['loanSek', 'ratePercent', 'months']);
  }
});

// (A5)
test('(A5) loanCalculation mot facit', () => {
  assert.deepEqual(loanCalculation({ loanOre: 120000, rateHundredths: 1200, amortizationOre: 10000 }), {
    months: 12,
    firstPaymentOre: 11200,
    firstInterestOre: 1200,
    firstAmortizationOre: 10000,
    lastPaymentOre: 10100,
    totalInterestOre: 7800,
    totalOre: 127800,
    years: [{ year: 1, paymentOre: 127800, interestOre: 7800, amortizationOre: 120000, balanceOre: 0 }]
  });
  const lang = loanCalculation({ loanOre: 300000000, rateHundredths: 300, amortizationOre: 250000 });
  assert.deepEqual(
    [lang.months, lang.firstPaymentOre, lang.firstInterestOre, lang.firstAmortizationOre, lang.totalInterestOre, lang.totalOre, lang.years.length],
    [1200, 1000000, 750000, 250000, 450375000, 750375000, 100]
  );
  assert.deepEqual(lang.years[0], { year: 1, paymentOre: 11958750, interestOre: 8958750, amortizationOre: 3000000, balanceOre: 297000000 });
  assert.equal(lang.years[99].year, 100);
  const kort = loanCalculation({ loanOre: 100000, rateHundredths: 0, amortizationOre: 30000 });
  assert.deepEqual([kort.months, kort.firstPaymentOre, kort.lastPaymentOre, kort.totalInterestOre], [4, 30000, 10000, 0]);
  assert.deepEqual(loanCalculation({ loanOre: 120000, rateHundredths: 0, months: 24 }).years, [
    { year: 1, paymentOre: 60000, interestOre: 0, amortizationOre: 60000, balanceOre: 60000 },
    { year: 2, paymentOre: 60000, interestOre: 0, amortizationOre: 60000, balanceOre: 0 }
  ]);
  assert.equal(loanCalculation({ loanOre: 240000, rateHundredths: 0, amortizationOre: 100 }).months, 2400);
});

test('(A5) loanCalculation: summorna stämmer i båda lägena, och löptidens rader är loanPlan:s', () => {
  const lan = [
    { loanOre: 1234567, rateHundredths: 725, amortizationOre: 7654 },
    { loanOre: 1, rateHundredths: 5000, amortizationOre: 1 },
    { loanOre: MAX_ORE, rateHundredths: 5000, amortizationOre: 416667 },
    { loanOre: 1234567, rateHundredths: 725, months: 31 },
    { loanOre: 100000, rateHundredths: -0, months: 1 },
    { loanOre: MAX_ORE, rateHundredths: 5000, months: 360 }
  ];
  for (const value of lan) {
    const etikett = JSON.stringify(value);
    const result = loanCalculation(value);
    const sum = (key) => result.years.reduce((total, year) => total + year[key], 0);
    utanMinusNoll(result, etikett);
    assert.equal(sum('amortizationOre'), value.loanOre, etikett);
    assert.equal(sum('interestOre'), result.totalInterestOre, etikett);
    assert.equal(sum('paymentOre'), result.totalOre, etikett);
    assert.equal(result.totalOre, value.loanOre + result.totalInterestOre, etikett);
    assert.equal(result.years.at(-1).balanceOre, 0, etikett);
    assert.equal(result.years.length, Math.ceil(result.months / 12), etikett);
    assert.equal(result.firstPaymentOre, result.firstInterestOre + result.firstAmortizationOre, etikett);
    if (value.months !== undefined) {
      const { rows, totalInterestOre } = loanPlan({ ...value, setupFeeOre: 0, monthlyFeeOre: 0 });
      assert.deepEqual(
        [result.months, result.firstPaymentOre, result.firstInterestOre, result.lastPaymentOre, result.totalInterestOre],
        [rows.length, rows[0].paymentOre, rows[0].interestOre, rows.at(-1).paymentOre, totalInterestOre],
        etikett
      );
      result.years.forEach((year, i) => {
        assert.equal(year.balanceOre, rows[Math.min(12 * i + 11, rows.length - 1)].balanceOre, `${etikett} år ${year.year}`);
      });
    }
  }
});

test('(A5) loanCalculation kastar utanför valideringens gränser', () => {
  const rak = { loanOre: 240100, rateHundredths: 450, amortizationOre: 10000 };
  const term = { loanOre: 240100, rateHundredths: 450, months: 24 };
  const skrap = [undefined, -1, 1.5, ...SKRAP];
  for (const base of [rak, term]) {
    for (const raw of [...skrap, 0, -0, MAX_ORE + 1]) {
      kastar('loanCalculation', () => loanCalculation({ ...base, loanOre: raw }), `loanOre=${String(raw)}`);
    }
    for (const raw of [...skrap, 5001]) {
      kastar('loanCalculation', () => loanCalculation({ ...base, rateHundredths: raw }), `rateHundredths=${String(raw)}`);
    }
  }
  for (const raw of [...skrap, 0, -0, 361]) {
    kastar('loanCalculation', () => loanCalculation({ ...term, months: raw }), `months=${String(raw)}`);
  }
  // 100 öre per månad ger 2401 månader.
  for (const raw of [...skrap, 0, -0, 240101, 100]) {
    kastar('loanCalculation', () => loanCalculation({ ...rak, amortizationOre: raw }), `amortizationOre=${String(raw)}`);
  }
  kastar('loanCalculation', () => loanCalculation({ ...rak, months: 24 }), 'både löptid och amortering');
  for (const raw of [undefined, -0, ...SKRAP]) {
    kastar('loanCalculation', () => loanCalculation(raw), String(raw));
  }
});

// (A6)
test('(A6) durationText', () => {
  for (const [months, text] of [
    [1, '1 månad'], [5, '5 månader'], [11, '11 månader'], [12, '1 år'], [13, '1 år och 1 månad'],
    [24, '2 år'], [29, '2 år och 5 månader'], [1200, '100 år'], [2400, '200 år']
  ]) {
    assert.equal(durationText(months), text);
  }
  for (const raw of [undefined, 0, -0, -1, 1.5, ...SKRAP]) {
    kastar('durationText', () => durationText(raw), String(raw));
  }
});

// (A7)
const IDAG = '2026-12-28';
const SPAR = { targetSek: '10000', targetDate: '2027-06-01', startSek: '' };

test('(A7) validateSavingDraft: datumets gränser och texter', () => {
  const datum = (targetDate, today = IDAG) => validateSavingDraft({ ...SPAR, targetDate }, today);
  const passerat = 'Datumet har passerat. Välj dagens datum eller ett senare.';
  for (const [raw, message] of [
    ['2026-12-27', passerat],
    ['0002-06-01', passerat],
    ['2100-01-01', 'Datumet får vara senast 2099-12-31.'],
    ...[undefined, '', ' ', '2027-02-30', '2027-6-1', '20270601', MILJON, 20270601, ...SKRAP].map((v) => [v, 'Ange datumet som ÅÅÅÅ-MM-DD.'])
  ]) {
    assert.deepEqual(fel(datum(raw)), [{ field: 'targetDate', message }], String(raw).slice(0, 40));
  }
  for (const [raw, today, endMonth, months] of [
    ['2026-12-28', IDAG, '2026-12', 1],
    ['2026-12-29', IDAG, '2026-12', 1],
    [' 2027-06-01 ', IDAG, '2027-06', 7],
    ['2027-02-28', '2026-12-31', '2027-02', 3],
    ['2027-01-01', '2026-12-31', '2027-01', 2],
    ['2099-12-31', IDAG, '2099-12', 877]
  ]) {
    assert.deepEqual(datum(raw, today), {
      ok: true,
      value: { targetOre: 1000000, startOre: 0, startMonth: '2026-12', endMonth, months }
    }, raw);
  }
});

test('(A7) validateSavingDraft: beloppen, felens ordning och today', () => {
  assert.equal(validateSavingDraft({ ...SPAR, targetSek: 1234.56, startSek: '99,50' }, IDAG).value?.startOre, 9950);
  assert.equal(validateSavingDraft({ ...SPAR, targetSek: 1234.56 }, IDAG).value?.targetOre, 123456);
  assert.equal(Object.is(validateSavingDraft({ ...SPAR, startSek: '-0,00' }, IDAG).value?.startOre, 0), true);
  assert.equal(validateSavingDraft({ ...SPAR, startSek: '20000' }, IDAG).ok, true);
  for (const [raw, message] of [['', BELOPP.tal], ['0', BELOPP.positivt], ['12 000', BELOPP.hjalp], [1n, BELOPP.tal]]) {
    assert.deepEqual(fel(validateSavingDraft({ ...SPAR, targetSek: raw }, IDAG)), [{ field: 'targetSek', message }]);
  }
  assert.deepEqual(
    fel(validateSavingDraft({ startSek: 'x', targetDate: 'x', targetSek: 'x' }, IDAG)).map((error) => error.field),
    ['targetSek', 'targetDate', 'startSek']
  );
  for (const draft of [undefined, ...SKRAP]) {
    assert.deepEqual(fel(validateSavingDraft(draft, IDAG)).map((error) => error.field), ['targetSek', 'targetDate']);
  }
  for (const today of [undefined, '2026-02-30', -0, ...SKRAP]) {
    kastar('validateSavingDraft', () => validateSavingDraft(SPAR, today), String(today));
  }
});

// (A8)
const MAL = { targetOre: 1000000, startOre: 0, startMonth: '2026-12', endMonth: '2027-06', months: 7 };

test('(A8) savingPlan mot facit, och startsumman runt målet', () => {
  assert.deepEqual(savingPlan({ ...MAL, endMonth: '2026-12', months: 1 }), EN_MANAD);
  assert.deepEqual(savingPlan(MAL), { startMonth: '2026-12', endMonth: '2027-06', months: 7, leftOre: 1000000, perMonthOre: 142858 });
  for (const [startOre, leftOre, perMonthOre] of [[300000, 700000, 100000], [999999, 1, 1], [1000000, 0, 0], [1000001, 0, 0], [MAX_ORE, 0, 0], [-0, 1000000, 142858]]) {
    const plan = savingPlan({ ...MAL, startOre });
    utanMinusNoll({ leftOre: plan.leftOre, perMonthOre: plan.perMonthOre }, String(startOre));
    assert.deepEqual([plan.leftOre, plan.perMonthOre], [leftOre, perMonthOre], String(startOre));
  }
});

test('(A8) savingPlan: beloppet räcker, och ett öre mindre räcker inte, för 200 kombinationer', () => {
  const perioder = [['2026-12', '2026-12', 1], ['2026-12', '2027-01', 2], ['2026-12', '2027-06', 7], ['2026-01', '2026-12', 12], ['2026-12', '2099-12', 877]];
  let antal = 0;
  for (const [startMonth, endMonth, months] of perioder) {
    for (const leftOre of [1, 2, 6, 7, 8, 11, 12, 13, 876, 877, 878, 99999, 100000, 1000000, 1234567, 7654321, 99999999, 123456789, 999999998, MAX_ORE]) {
      for (const startOre of [0, MAX_ORE - leftOre]) {
        const plan = savingPlan({ targetOre: leftOre + startOre, startOre, startMonth, endMonth, months });
        const etikett = [leftOre, startOre, months].join();
        assert.equal(plan.leftOre, leftOre, etikett);
        assert.equal(plan.perMonthOre * months >= leftOre, true, `${etikett}: räcker inte`);
        assert.equal((plan.perMonthOre - 1) * months < leftOre, true, `${etikett}: för mycket`);
        antal += 1;
      }
    }
  }
  assert.equal(antal, 200);
});

test('(A8) savingPlan kastar utanför valideringens gränser', () => {
  const felaktiga = {
    targetOre: [0, -0, MAX_ORE + 1],
    startOre: [MAX_ORE + 1],
    startMonth: ['2026-13', '2027-07', '2026-11', ''],
    endMonth: ['2027-00', '2026-11', '2027-07', ''],
    months: [0, 6, 8]
  };
  for (const [field, varden] of Object.entries(felaktiga)) {
    for (const raw of [undefined, -1, 1.5, ...varden, ...SKRAP]) {
      kastar('savingPlan', () => savingPlan({ ...MAL, [field]: raw }), `${field}=${String(raw)}`);
    }
  }
  kastar('savingPlan', () => savingPlan({ ...MAL, startMonth: '2099-12', endMonth: '2100-01', months: 2 }), 'efter 2099');
  kastar('savingPlan', () => savingPlan({ ...MAL, endMonth: '2026-10', months: -1 }), 'baklänges');
  for (const raw of [undefined, -0, ...SKRAP]) {
    kastar('savingPlan', () => savingPlan(raw), String(raw));
  }
});

// (A9)
const PLAN = Object.freeze({ startMonth: '2026-12', endMonth: '2027-06', months: 7, leftOre: 1000000, perMonthOre: 142858 });
const EN_MANAD = Object.freeze({ startMonth: '2026-12', endMonth: '2026-12', months: 1, leftOre: 1000000, perMonthOre: 1000000 });

test('(A9) savingBudgetDraft: hela värdet, och mallens validering godkänner det', () => {
  const expected = (name) => ({
    ok: true,
    value: {
      month: '2026-12',
      body: { kind: 'saving', name, amountSek: 1428.58, category: 'other_savings', interval: 'monthly', toMonth: '2027-06' }
    }
  });
  const emoji60 = '\u{1F600}'.repeat(60);
  for (const [name, sparat] of [['Resa', 'Resa'], [' Resa ', 'Resa'], ['', SAVING_DEFAULT_NAME], ['  ', SAVING_DEFAULT_NAME], [undefined, SAVING_DEFAULT_NAME], [null, SAVING_DEFAULT_NAME], [emoji60, emoji60]]) {
    const draft = savingBudgetDraft({ name, plan: PLAN });
    assert.deepEqual(draft, expected(sparat));
    const checked = validateTemplateDraft(draft.value.body, draft.value.month, resolveCategories([], []));
    assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  }
  assert.deepEqual(savingBudgetDraft({ plan: PLAN }), expected(SAVING_DEFAULT_NAME));
});

test('(A9) savingBudgetDraft: ett mål som nås samma månad får en sista månad', () => {
  assert.deepEqual(savingBudgetDraft({ name: 'Resa', plan: EN_MANAD }), {
    ok: true,
    value: {
      month: '2026-12',
      body: { kind: 'saving', name: 'Resa', amountSek: 10000, category: 'other_savings', interval: 'monthly', toMonth: '2026-12' }
    }
  });
});

test('(A9) savingBudgetDraft: namnets fel, och kast utan ett belopp att spara', () => {
  for (const name of [`${'\u{1F600}'.repeat(61)}`, MILJON]) {
    assert.deepEqual(fel(savingBudgetDraft({ name, plan: PLAN })), [{ field: 'name', message: 'Namnet får vara högst 60 tecken.' }]);
  }
  for (const name of [NaN, -0, 42, 1n, Symbol('x'), {}]) {
    assert.deepEqual(fel(savingBudgetDraft({ name, plan: PLAN })), [{ field: 'name', message: 'Namnet får inte vara tomt.' }]);
  }
  const naddMal = savingPlan({ ...MAL, startOre: 1000000 });
  const planer = [undefined, naddMal, { ...PLAN, startMonth: 'x' }, { ...PLAN, endMonth: '2026-11' }, ...[-0, 1.5, MAX_ORE + 1, ...SKRAP].map((perMonthOre) => ({ ...PLAN, perMonthOre })), ...SKRAP];
  for (const [i, plan] of planer.entries()) {
    kastar('savingBudgetDraft', () => savingBudgetDraft({ name: 'Resa', plan }), `plan ${i}`);
    kastar('savingAddedText', () => savingAddedText('Resa', plan), `plan ${i}`);
  }
  for (const raw of [undefined, -0, ...SKRAP]) {
    kastar('savingBudgetDraft', () => savingBudgetDraft(raw), String(raw));
  }
});

test('(A9) savingPeriodText och savingAddedText för en och flera månader', () => {
  assert.equal(savingPeriodText('2026-12', '2026-12'), 'december 2026');
  assert.equal(savingPeriodText('2026-12', '2027-06'), 'från och med december 2026 till och med juni 2027');
  assert.equal(
    savingAddedText('Resa', PLAN),
    'Resa lades till som sparande i din budget: 1\u00a0428,58\u00a0kr i månaden från och med december 2026 till och med juni 2027.'
  );
  assert.equal(savingAddedText('Resa', EN_MANAD), 'Resa lades till som sparande i din budget: 10\u00a0000,00\u00a0kr i december 2026.');
  for (const name of [undefined, '', ' ', -0, ...SKRAP.filter((v) => v !== 'x')]) {
    kastar('savingAddedText', () => savingAddedText(name, PLAN), String(name));
  }
  for (const raw of [undefined, '', '2026-13', '2027-07', -0, ...SKRAP]) {
    kastar('savingPeriodText', () => savingPeriodText(raw, '2027-06'), String(raw));
  }
  for (const raw of [undefined, '', '2026-13', '2026-11', -0, ...SKRAP]) {
    kastar('savingPeriodText', () => savingPeriodText('2026-12', raw), String(raw));
  }
});
