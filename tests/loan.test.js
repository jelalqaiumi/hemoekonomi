import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as loanModule from '../src/core/loan.js';
import {
  LOAN_BUDGET_CATEGORY,
  LOAN_MAX_EFFECTIVE_HUNDREDTHS,
  LOAN_MAX_MONTHS,
  LOAN_MAX_ORE,
  LOAN_MAX_RATE_HUNDREDTHS,
  LOAN_MIN_MONTHS,
  budgetAddedText,
  effectiveRateHundredths,
  firstLastText,
  formatRateHundredths,
  incomeShareText,
  loanBudgetDraft,
  loanPlan,
  ringShares,
  validateLoanDraft
} from '../src/core/loan.js';
import { AMOUNT_MAX_SEK } from '../src/core/entry.js';
import { ORE_PER_SEK, formatSek } from '../src/core/money.js';

// Del 13, paket 30 (spec delsteg 6): kravlistan (LK1) till (LK11). U+00A0 skrivs
// som escape, eftersom tecknet inte syns. Ingen klocka läses i filen.

const P1 = 'Ange priset eller lånebeloppet.';
const P2 = 'Skriv priset med siffror, utan mellanslag och utan kr. Till exempel 25000 eller 1999,50.';
const P3 = 'Priset måste vara ett tal.';
const P4 = 'Priset måste vara större än 0 kr.';
const P5 = 'Priset får vara högst 9\u00a0999\u00a0999,99 kr.';
const P6 = 'Priset får ha högst två decimaler.';

const K_TEXTS = {
  downPaymentSek: {
    hint: 'Skriv kontantinsatsen med siffror, utan mellanslag och utan kr. Till exempel 5000.',
    notNumber: 'Kontantinsatsen måste vara ett tal.',
    negative: 'Kontantinsatsen kan inte vara negativ.',
    tooLarge: 'Kontantinsatsen får vara högst 9\u00a0999\u00a0999,99 kr.',
    decimals: 'Kontantinsatsen får ha högst två decimaler.'
  },
  setupFeeSek: {
    hint: 'Skriv uppläggningsavgiften med siffror, utan mellanslag och utan kr. Till exempel 495.',
    notNumber: 'Uppläggningsavgiften måste vara ett tal.',
    negative: 'Uppläggningsavgiften kan inte vara negativ.',
    tooLarge: 'Uppläggningsavgiften får vara högst 9\u00a0999\u00a0999,99 kr.',
    decimals: 'Uppläggningsavgiften får ha högst två decimaler.'
  },
  monthlyFeeSek: {
    hint: 'Skriv avgiften med siffror, utan mellanslag och utan kr. Till exempel 29.',
    notNumber: 'Avgiften per månad måste vara ett tal.',
    negative: 'Avgiften per månad kan inte vara negativ.',
    tooLarge: 'Avgiften per månad får vara högst 9\u00a0999\u00a0999,99 kr.',
    decimals: 'Avgiften per månad får ha högst två decimaler.'
  }
};

const R1 = 'Ange räntan i procent, till exempel 4,5.';
const R2 = 'Räntan måste vara ett tal, till exempel 4,5.';
const R3 = 'Räntan kan inte vara negativ.';
const R4 = 'Räntan får vara högst 50 procent.';
const R5 = 'Räntan får ha högst två decimaler.';

const M1 = 'Ange löptiden i hela månader.';
const M2 = 'Löptiden måste vara ett helt antal månader.';
const M3 = 'Löptiden måste vara minst 1 månad.';
const M4 = 'Löptiden får vara högst 360 månader.';

const VX1 = 'Kontantinsatsen måste vara mindre än priset.';

const S1 = 'loanPlan kräver lånet som objekt.';
const S2 = 'loanPlan kräver lånebeloppet i öre som ett heltal från 1 till 999999999.';
const S3 = 'loanPlan kräver räntan i hundradels procent som ett heltal från 0 till 5000.';
const S4 = 'loanPlan kräver löptiden som ett heltal månader från 1 till 360.';
const S5 = 'loanPlan kräver uppläggningsavgiften i öre som ett heltal från 0 till 999999999.';
const S6 = 'loanPlan kräver avgiften per månad i öre som ett heltal från 0 till 999999999.';

const E1 = 'effectiveRateHundredths kräver det utbetalda beloppet i öre som ett säkert heltal större än 0.';
const E2 = 'effectiveRateHundredths kräver betalningarna som en lista med 1 till 360 belopp.';
const E3 = 'effectiveRateHundredths kräver varje betalning i öre som ett säkert heltal som inte är negativt.';
const E4 = 'effectiveRateHundredths kräver att summan av betalningarna är ett säkert heltal.';
const E5 = 'effectiveRateHundredths kräver att betalningarna tillsammans är minst det utbetalda beloppet.';

const FR1 = 'formatRateHundredths kräver hundradels procent som ett heltal från 0 till 999999, eller null.';

const MILLION = '1'.repeat(1000000);
const ROUND_TRIP = formatSek(123450);

// Ett giltigt utkast, som sträng från formuläret och som tal från kod.
const VALID_STRINGS = {
  priceSek: '10000',
  downPaymentSek: '',
  ratePercent: '8',
  months: '10',
  setupFeeSek: '',
  monthlyFeeSek: ''
};
const VALID_NUMBERS = {
  priceSek: 10000,
  downPaymentSek: 0,
  ratePercent: 8,
  months: 10,
  setupFeeSek: 0,
  monthlyFeeSek: 0
};

const FIELD_TO_VALUE = {
  priceSek: 'priceOre',
  downPaymentSek: 'downPaymentOre',
  ratePercent: 'rateHundredths',
  months: 'months',
  setupFeeSek: 'setupFeeOre',
  monthlyFeeSek: 'monthlyFeeOre'
};

// Utfallet för ett fält: { message } för fältets första fel, annars { value }.
function fieldOutcome(base, field, raw) {
  const result = validateLoanDraft({ ...base, [field]: raw });
  if (!result.ok) {
    const error = result.errors.find((entry) => entry.field === field);
    assert.ok(error !== undefined, `${field}=${String(raw)}: fel på ett annat fält ${JSON.stringify(result.errors)}`);
    return { message: error.message };
  }
  return { value: result.value[FIELD_TO_VALUE[field]] };
}

function assertOutcome(base, field, raw, expected) {
  const outcome = fieldOutcome(base, field, raw);
  const label = `${field}=${typeof raw === 'string' && raw.length > 40 ? `sträng på ${raw.length} tecken` : String(raw)}`;
  if ('message' in expected) {
    assert.equal(outcome.message, expected.message, label);
  } else {
    assert.equal(outcome.message, undefined, label);
    assert.equal(Object.is(outcome.value, expected.value), true, `${label}: fick ${Object.is(outcome.value, -0) ? '-0' : outcome.value}`);
  }
}

// Varje rad: [sträng, tal eller NO_NUMBER, förväntat]. Samma förväntan gäller
// båda ingångarna (lärdomen 2026-08-18).
const NO_NUMBER = Symbol('inget tal');

function runCases(field, cases) {
  for (const [asString, asNumber, expected] of cases) {
    assertOutcome(VALID_STRINGS, field, asString, expected);
    if (asNumber !== NO_NUMBER) {
      assertOutcome(VALID_NUMBERS, field, asNumber, expected);
    }
  }
}

test('(LK1) priset: varje rad P1 till P7 som sträng och som tal, med samma text', () => {
  runCases('priceSek', [
    ['', undefined, { message: P1 }],
    ['   ', null, { message: P1 }],
    ['25 000', NO_NUMBER, { message: P2 }],
    ['25\u00a0000', NO_NUMBER, { message: P2 }],
    [ROUND_TRIP, NO_NUMBER, { message: P2 }],
    ['1 2'.padEnd(40, '1'), NO_NUMBER, { message: P2 }],
    ['1 2'.padEnd(41, '1'), NO_NUMBER, { message: P3 }],
    ['abc', NaN, { message: P3 }],
    ['12a', -Infinity, { message: P3 }],
    [MILLION, NO_NUMBER, { message: P3 }],
    ['0', 0, { message: P4 }],
    ['-0', -0, { message: P4 }],
    ['-5', -5, { message: P4 }],
    ['-0,004', -0.004, { message: P4 }],
    ['0,01', 0.01, { value: 1 }],
    ['9999999,99', 9999999.99, { value: 999999999 }],
    ['10000000', 10000000, { message: P5 }],
    ['9999999,991', 9999999.991, { message: P5 }],
    ['1,234', 1.234, { message: P6 }],
    ['1,230001', 1.230001, { message: P6 }],
    ['1,23', 1.23, { value: 123 }],
    ['0,000000001', 1e-9, { message: P4 }]
  ]);
  assert.equal(ROUND_TRIP, '1\u00a0234,50\u00a0kr');
  assert.equal(fieldOutcome(VALID_NUMBERS, 'priceSek', true).message, P3);
  assert.equal(fieldOutcome(VALID_NUMBERS, 'priceSek', {}).message, P3);
});

for (const field of ['downPaymentSek', 'setupFeeSek', 'monthlyFeeSek']) {
  test(`(LK1) ${field}: varje rad K1 till K6 som sträng och som tal, med samma text`, () => {
    const texts = K_TEXTS[field];
    runCases(field, [
      ['', undefined, { value: 0 }],
      ['   ', null, { value: 0 }],
      ['0', 0, { value: 0 }],
      ['-0', -0, { value: 0 }],
      ['0,000000001', 1e-9, { value: 0 }],
      ['-1', -1, { message: texts.negative }],
      ['-0,01', -0.01, { message: texts.negative }],
      ['25 000', NO_NUMBER, { message: texts.hint }],
      [ROUND_TRIP, NO_NUMBER, { message: texts.hint }],
      ['abc', NaN, { message: texts.notNumber }],
      ['12a', Infinity, { message: texts.notNumber }],
      [MILLION, NO_NUMBER, { message: texts.notNumber }],
      ['10000000', 10000000, { message: texts.tooLarge }],
      ['1,234', 1.234, { message: texts.decimals }],
      ['12,34', 12.34, { value: 1234 }]
    ]);
    const high = field === 'downPaymentSek'
      ? { ...VALID_STRINGS, priceSek: '9999999,99', downPaymentSek: '9999999,98' }
      : { ...VALID_STRINGS, [field]: '9999999,99' };
    const result = validateLoanDraft(high);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.value[FIELD_TO_VALUE[field]], field === 'downPaymentSek' ? 999999998 : 999999999);
  });
}

test('(LK1) räntan: varje rad R1 till R5 som sträng och som tal, med samma text', () => {
  runCases('ratePercent', [
    ['', undefined, { message: R1 }],
    ['  ', null, { message: R1 }],
    ['abc', NaN, { message: R2 }],
    ['4,5 %', Infinity, { message: R2 }],
    ['25 000', NO_NUMBER, { message: R2 }],
    [MILLION, NO_NUMBER, { message: R2 }],
    ['-0,01', -0.01, { message: R3 }],
    ['0', 0, { value: 0 }],
    ['-0', -0, { value: 0 }],
    ['50', 50, { value: 5000 }],
    ['50,01', 50.01, { message: R4 }],
    ['3,555', 3.555, { message: R5 }],
    ['3,55', 3.55, { value: 355 }]
  ]);
});

test('(LK1) löptiden: varje rad M1 till M4 som sträng och som tal, med samma text', () => {
  runCases('months', [
    ['', undefined, { message: M1 }],
    ['  ', null, { message: M1 }],
    ['abc', NaN, { message: M2 }],
    ['12,5', 12.5, { message: M2 }],
    ['1e3', Infinity, { message: M2 }],
    [MILLION, NO_NUMBER, { message: M2 }],
    ['0', 0, { message: M3 }],
    ['-1', -1, { message: M3 }],
    ['-0', -0, { message: M3 }],
    ['1', 1, { value: 1 }],
    ['360', 360, { value: 360 }],
    ['361', 361, { message: M4 }]
  ]);
  for (const raw of [true, {}, [], 1n]) {
    assert.equal(fieldOutcome(VALID_NUMBERS, 'months', raw).message, M2, String(typeof raw));
  }
});

test('(LK1) ett utkast som inte är ett vanligt objekt ger felen för de tre krävda fälten', () => {
  for (const draft of [null, undefined, [], 'abc', new Date(), 42]) {
    assert.deepEqual(validateLoanDraft(draft), {
      ok: false,
      errors: [
        { field: 'priceSek', message: P1 },
        { field: 'ratePercent', message: R1 },
        { field: 'months', message: M1 }
      ]
    }, String(draft));
  }
});

test('(LK1) ett giltigt utkast ger värdet med fälten i specens ordning', () => {
  const result = validateLoanDraft({
    priceSek: '25000', downPaymentSek: '5000', ratePercent: '4,5', months: '36',
    setupFeeSek: '495', monthlyFeeSek: '29'
  });
  assert.deepEqual(result, {
    ok: true,
    value: {
      priceOre: 2500000,
      downPaymentOre: 500000,
      loanOre: 2000000,
      rateHundredths: 450,
      months: 36,
      setupFeeOre: 49500,
      monthlyFeeOre: 2900
    }
  });
  assert.deepEqual(Object.keys(result.value), [
    'priceOre', 'downPaymentOre', 'loanOre', 'rateHundredths', 'months', 'setupFeeOre', 'monthlyFeeOre'
  ]);
});

test('(LK1) felen står i fältens ordning', () => {
  const result = validateLoanDraft({
    priceSek: '', downPaymentSek: 'x', ratePercent: '', months: '', setupFeeSek: 'x', monthlyFeeSek: 'x'
  });
  assert.deepEqual(result.errors.map((entry) => entry.field), [
    'priceSek', 'downPaymentSek', 'ratePercent', 'months', 'setupFeeSek', 'monthlyFeeSek'
  ]);
});

test('(LK2) V-X1: kontantinsatsen måste vara mindre än priset, prövas bara när båda är giltiga och står sist', () => {
  const close = validateLoanDraft({ ...VALID_STRINGS, priceSek: '1000', downPaymentSek: '999,99' });
  assert.equal(close.ok, true);
  assert.equal(close.value.loanOre, 1);
  assert.deepEqual(validateLoanDraft({ ...VALID_STRINGS, priceSek: '1000', downPaymentSek: '1000' }), {
    ok: false,
    errors: [{ field: 'downPaymentSek', message: VX1 }]
  });
  assert.deepEqual(validateLoanDraft({ ...VALID_NUMBERS, priceSek: 1000, downPaymentSek: 1000.01 }), {
    ok: false,
    errors: [{ field: 'downPaymentSek', message: VX1 }]
  });
  assert.deepEqual(validateLoanDraft({ ...VALID_STRINGS, priceSek: 'abc', downPaymentSek: '5' }), {
    ok: false,
    errors: [{ field: 'priceSek', message: P3 }]
  });
  assert.deepEqual(validateLoanDraft({ ...VALID_STRINGS, priceSek: '5', downPaymentSek: 'abc' }), {
    ok: false,
    errors: [{ field: 'downPaymentSek', message: K_TEXTS.downPaymentSek.notNumber }]
  });
  assert.deepEqual(validateLoanDraft({
    ...VALID_STRINGS, priceSek: '1000', downPaymentSek: '2000', months: '', monthlyFeeSek: '-1'
  }), {
    ok: false,
    errors: [
      { field: 'months', message: M1 },
      { field: 'monthlyFeeSek', message: K_TEXTS.monthlyFeeSek.negative },
      { field: 'downPaymentSek', message: VX1 }
    ]
  });
});

function plan(loanOre, rateHundredths, months, setupFeeOre = 0, monthlyFeeOre = 0) {
  return loanPlan({ loanOre, rateHundredths, months, setupFeeOre, monthlyFeeOre });
}

function rowsFrom(spec) {
  return spec.map(([paymentOre, interestOre, amortizationOre, feeOre, balanceOre], index) => ({
    month: index + 1, paymentOre, interestOre, amortizationOre, feeOre, balanceOre
  }));
}

test('(LK3) facittabellen för loanPlan, varje rad med varje fält', () => {
  const cases = [
    {
      input: [100000, 0, 4], annuity: 25000, regular: 25000, budget: 25000, interest: 0, fees: 0, total: 100000, effective: 0,
      rows: [[25000, 0, 25000, 0, 75000], [25000, 0, 25000, 0, 50000], [25000, 0, 25000, 0, 25000], [25000, 0, 25000, 0, 0]]
    },
    {
      input: [100000, 0, 3], annuity: 33333, regular: 33333, budget: 33333, interest: 0, fees: 0, total: 100000, effective: 0,
      rows: [[33333, 0, 33333, 0, 66667], [33333, 0, 33333, 0, 33334], [33334, 0, 33334, 0, 0]]
    },
    {
      input: [100000, 0, 3, 5000, 1000], annuity: 33333, regular: 34333, budget: 34333, interest: 0, fees: 8000, total: 108000, effective: 6096,
      rows: [[39333, 0, 33333, 6000, 66667], [34333, 0, 33333, 1000, 33334], [34334, 0, 33334, 1000, 0]]
    },
    {
      input: [100000, 0, 3, 5000, 0], annuity: 33333, regular: 33333, budget: 33333, interest: 0, fees: 5000, total: 105000, effective: 3515,
      rows: [[38333, 0, 33333, 5000, 66667], [33333, 0, 33333, 0, 33334], [33334, 0, 33334, 0, 0]]
    },
    {
      input: [100000, 0, 3, 0, 1000], annuity: 33333, regular: 34333, budget: 34333, interest: 0, fees: 3000, total: 103000, effective: 1946,
      rows: [[34333, 0, 33333, 1000, 66667], [34333, 0, 33333, 1000, 33334], [34334, 0, 33334, 1000, 0]]
    },
    {
      input: [120000, 1200, 2], annuity: 60901, regular: 60901, budget: 60901, interest: 1803, fees: 0, total: 121803, effective: 1268,
      rows: [[60901, 1200, 59701, 0, 60299], [60902, 603, 60299, 0, 0]]
    },
    {
      input: [120000, 1200, 1], annuity: 121200, regular: 121200, budget: 121200, interest: 1200, fees: 0, total: 121200, effective: 1268,
      rows: [[121200, 1200, 120000, 0, 0]]
    },
    {
      input: [100000, 0, 1, 5000, 1000], annuity: 100000, regular: 106000, budget: 101000, interest: 0, fees: 6000, total: 106000, effective: 10122,
      rows: [[106000, 0, 100000, 6000, 0]]
    }
  ];
  for (const expected of cases) {
    const label = expected.input.join(' | ');
    const result = plan(...expected.input);
    assert.equal(result.annuityOre, expected.annuity, `${label}: annuityOre`);
    assert.equal(result.regularPaymentOre, expected.regular, `${label}: regularPaymentOre`);
    assert.equal(result.budgetPaymentOre, expected.budget, `${label}: budgetPaymentOre`);
    assert.equal(result.totalInterestOre, expected.interest, `${label}: totalInterestOre`);
    assert.equal(result.totalFeesOre, expected.fees, `${label}: totalFeesOre`);
    assert.equal(result.totalOre, expected.total, `${label}: totalOre`);
    assert.equal(result.effectiveRateHundredths, expected.effective, `${label}: effectiveRateHundredths`);
    assert.deepEqual(result.rows, rowsFrom(expected.rows), `${label}: rows`);
  }
});

test('(LK3) facitraden L=100, n=200: amorteringen 1 i rad 1 till 100 och 0 i rad 101 till 200', () => {
  const result = plan(100, 0, 200);
  assert.equal(result.annuityOre, 1);
  assert.equal(result.totalOre, 100);
  assert.equal(result.effectiveRateHundredths, 0);
  assert.equal(result.rows.length, 200);
  for (const row of result.rows) {
    const paid = row.month <= 100 ? 1 : 0;
    assert.deepEqual(row, {
      month: row.month, paymentOre: paid, interestOre: 0, amortizationOre: paid, feeOre: 0,
      balanceOre: Math.max(0, 100 - row.month)
    }, `rad ${row.month}`);
  }
});

test('(LK3) beslut 67: ett lån på en månad med avgifter skiljer regularPaymentOre och budgetPaymentOre åt', () => {
  const result = plan(100000, 0, 1, 5000, 1000);
  assert.equal(result.regularPaymentOre, 106000);
  assert.equal(result.budgetPaymentOre, 101000);
});

test('(LK3) svaret har fälten i specens ordning', () => {
  assert.deepEqual(Object.keys(plan(100000, 800, 12)), [
    'annuityOre', 'regularPaymentOre', 'budgetPaymentOre', 'rows', 'totalInterestOre',
    'totalFeesOre', 'totalOre', 'effectiveRateHundredths'
  ]);
  assert.deepEqual(Object.keys(plan(100000, 800, 12).rows[0]), [
    'month', 'paymentOre', 'interestOre', 'amortizationOre', 'feeOre', 'balanceOre'
  ]);
});

function firstDifference(actual, expected) {
  const length = Math.min(actual.length, expected.length);
  for (let i = 0; i < length; i += 1) {
    if (actual[i] !== expected[i]) {
      return i;
    }
  }
  return -1;
}

function assertNoNegativeZero(value, where) {
  if (typeof value === 'number') {
    assert.equal(Object.is(value, -0), false, `${where} är -0`);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      assertNoNegativeZero(inner, `${where}.${key}`);
    }
  }
}

test('(LK4) invarianterna för rutnätet', () => {
  let plans = 0;
  for (const loanOre of [1, 99, 100, 12345, 1000000, 999999999]) {
    for (const rateHundredths of [0, 1, 799, 800, 4999, 5000]) {
      for (const months of [1, 2, 12, 359, 360]) {
        for (const [setupFeeOre, monthlyFeeOre] of [[0, 0], [495, 2900]]) {
          const label = `${loanOre} | ${rateHundredths} | ${months} | ${setupFeeOre} | ${monthlyFeeOre}`;
          const result = plan(loanOre, rateHundredths, months, setupFeeOre, monthlyFeeOre);
          plans += 1;
          assert.equal(result.rows.length, months, `${label}: antal rader`);
          const months1 = result.rows.map((row) => row.month);
          const expectedMonths = Array.from({ length: months }, (unused, index) => index + 1);
          assert.equal(firstDifference(months1, expectedMonths), -1, `${label}: månadsnumren`);
          let amortization = 0;
          let payments = 0;
          let previousBalance = loanOre;
          for (const row of result.rows) {
            amortization += row.amortizationOre;
            payments += row.paymentOre;
            assert.equal(row.amortizationOre >= 0, true, `${label}: amorteringen i rad ${row.month} är negativ`);
            assert.equal(row.balanceOre <= previousBalance, true, `${label}: skulden växer i rad ${row.month}`);
            previousBalance = row.balanceOre;
          }
          assert.equal(amortization, loanOre, `${label}: summan av amorteringarna`);
          assert.equal(payments, result.totalOre, `${label}: summan av betalningarna`);
          assert.equal(result.rows[months - 1].balanceOre, 0, `${label}: skulden i sista raden`);
          assertNoNegativeZero(result, label);
        }
      }
    }
  }
  assert.equal(plans, 360);
});

test('(LK5) det kända exemplet K1: 8 procent, 10 månader, 10 000 kr', () => {
  const result = plan(1000000, 800, 10);
  assert.equal(result.annuityOre, 103703);
  assert.deepEqual(result.rows, rowsFrom([
    [103703, 6667, 97036, 0, 902964],
    [103703, 6020, 97683, 0, 805281],
    [103703, 5369, 98334, 0, 706947],
    [103703, 4713, 98990, 0, 607957],
    [103703, 4053, 99650, 0, 508307],
    [103703, 3389, 100314, 0, 407993],
    [103703, 2720, 100983, 0, 307010],
    [103703, 2047, 101656, 0, 205354],
    [103703, 1369, 102334, 0, 103020],
    [103707, 687, 103020, 0, 0]
  ]));
  assert.equal(result.regularPaymentOre, 103703);
  assert.equal(result.budgetPaymentOre, 103703);
  assert.equal(result.totalInterestOre, 37034);
  assert.equal(result.totalFeesOre, 0);
  assert.equal(result.totalOre, 1037034);
  assert.equal(result.effectiveRateHundredths, 830);
});

const VALID_LOAN = { loanOre: 100000, rateHundredths: 800, months: 12, setupFeeOre: 0, monthlyFeeOre: 0 };
const NOT_INTEGERS = [undefined, null, NaN, 1n, Symbol('x'), '5', 1.5, Infinity];

test('(LK6) S1: lånet som inte är ett vanligt objekt', () => {
  for (const loan of [null, undefined, [], 'abc', 42, 1n, Symbol('x')]) {
    assert.throws(() => loanPlan(loan), { name: 'RangeError', message: S1 }, String(typeof loan));
  }
});

test('(LK6) S2 till S6: varje led för sig och gränserna på båda sidor, med hela texten', () => {
  const guards = [
    ['loanOre', S2, [0, -1, -0, 1000000000], [1, 999999999]],
    ['rateHundredths', S3, [-1, 5001], [0, -0, 5000]],
    ['months', S4, [0, 361, -0], [1, 360]],
    ['setupFeeOre', S5, [-1, 1000000000], [0, -0, 999999999]],
    ['monthlyFeeOre', S6, [-1, 1000000000], [0, -0, 999999999]]
  ];
  for (const [field, message, outside, inside] of guards) {
    for (const value of [...NOT_INTEGERS, ...outside]) {
      assert.throws(() => loanPlan({ ...VALID_LOAN, [field]: value }), { name: 'RangeError', message },
        `${field}=${String(value)}`);
    }
    for (const value of inside) {
      assert.doesNotThrow(() => loanPlan({ ...VALID_LOAN, [field]: value }), `${field}=${String(value)}`);
    }
  }
});

test('(LK6) spärrarna prövas i ordning, första träff vinner', () => {
  const allBad = { loanOre: 0, rateHundredths: -1, months: 0, setupFeeOre: -1, monthlyFeeOre: -1 };
  assert.throws(() => loanPlan(allBad), { message: S2 });
  assert.throws(() => loanPlan({ ...allBad, loanOre: 1 }), { message: S3 });
  assert.throws(() => loanPlan({ ...allBad, loanOre: 1, rateHundredths: 0 }), { message: S4 });
  assert.throws(() => loanPlan({ ...allBad, loanOre: 1, rateHundredths: 0, months: 1 }), { message: S5 });
  assert.throws(() => loanPlan({ ...VALID_LOAN, monthlyFeeOre: -1 }), { message: S6 });
});

test('(LK6) -0 i räntan och avgifterna ger inget -0 i svaret', () => {
  const result = loanPlan({ loanOre: 100000, rateHundredths: -0, months: 3, setupFeeOre: -0, monthlyFeeOre: -0 });
  const values = [
    result.annuityOre, result.regularPaymentOre, result.budgetPaymentOre, result.totalInterestOre,
    result.totalFeesOre, result.totalOre, result.effectiveRateHundredths
  ];
  for (const row of result.rows) {
    values.push(row.month, row.paymentOre, row.interestOre, row.amortizationOre, row.feeOre, row.balanceOre);
  }
  for (const value of values) {
    assert.equal(Object.is(value, -0), false);
  }
});

test('(LK7) facittabellen för effectiveRateHundredths', () => {
  assert.equal(effectiveRateHundredths(100000, [25000, 25000, 25000, 25000]), 0);
  assert.equal(effectiveRateHundredths(120000, [121200]), 1268);
  assert.equal(effectiveRateHundredths(100, [201]), null);
  assert.equal(effectiveRateHundredths(100, [200]), null);
});

test('(LK7) gränsen LOAN_MAX_EFFECTIVE_HUNDREDTHS: 999999 ges, 1000000 blir null', () => {
  // En betalning efter en månad: årsräntan är (P / R) ** 12 - 1. Körd 2026-12-21:
  // P = 146901676 ger yearly * 10000 = 999999.149722606, och P = 146901684 ger
  // 999999.8097555633, alltså avrundat 999999 respektive 1000000.
  assert.equal(effectiveRateHundredths(100000000, [146901676]), 999999);
  assert.equal(effectiveRateHundredths(100000000, [146901684]), null);
});

test('(LK7) E1 till E5 med hela texten', () => {
  for (const received of [...NOT_INTEGERS, 0, -1, -0]) {
    assert.throws(() => effectiveRateHundredths(received, [100]), { name: 'RangeError', message: E1 }, String(received));
  }
  for (const payments of [undefined, null, 'abc', { length: 1, 0: 100 }, [], new Array(361).fill(1)]) {
    assert.throws(() => effectiveRateHundredths(1, payments), { name: 'RangeError', message: E2 });
  }
  assert.equal(effectiveRateHundredths(360, new Array(360).fill(1)), 0);
  for (const payments of [[-1], [1.5], ['5'], [NaN], [1n], [Symbol('x')], [null], new Array(1), [100, , 100]]) {
    assert.throws(() => effectiveRateHundredths(1, payments), { name: 'RangeError', message: E3 });
  }
  assert.throws(() => effectiveRateHundredths(1, [Number.MAX_SAFE_INTEGER, 1, -1]), { name: 'RangeError', message: E4 });
  assert.throws(() => effectiveRateHundredths(100, [99]), { name: 'RangeError', message: E5 });
  assert.equal(effectiveRateHundredths(100, [100]), 0);
});

test('(LK8) formatRateHundredths: raderna under "Formatet" och facitraderna', () => {
  const cases = [
    [null, 'Mer än 9\u00a0999,99\u00a0%'],
    [0, '0,00\u00a0%'],
    [-0, '0,00\u00a0%'],
    [99, '0,99\u00a0%'],
    [100, '1,00\u00a0%'],
    [512, '5,12\u00a0%'],
    [1000, '10,00\u00a0%'],
    [100000, '1\u00a0000,00\u00a0%'],
    [999999, '9\u00a0999,99\u00a0%']
  ];
  for (const [hundredths, text] of cases) {
    assert.equal(formatRateHundredths(hundredths), text, String(hundredths));
  }
  assert.equal(formatRateHundredths(5), '0,05\u00a0%');
  for (const value of [-1, 1000000, 1.5, '5', NaN, undefined, 1n, Symbol('x')]) {
    assert.throws(() => formatRateHundredths(value), { name: 'RangeError', message: FR1 }, String(value));
  }
});

test('(LK9) LOAN_MAX_ORE är AMOUNT_MAX_SEK i öre, och exporternas namn och värden', () => {
  assert.equal(LOAN_MAX_ORE, Math.round(AMOUNT_MAX_SEK * ORE_PER_SEK));
  assert.equal(LOAN_MAX_ORE, 999999999);
  assert.equal(LOAN_MIN_MONTHS, 1);
  assert.equal(LOAN_MAX_MONTHS, 360);
  assert.equal(LOAN_MAX_RATE_HUNDREDTHS, 5000);
  assert.equal(LOAN_MAX_EFFECTIVE_HUNDREDTHS, 999999);
  assert.equal(LOAN_BUDGET_CATEGORY, 'loan');
  assert.deepEqual(Object.keys(loanModule).sort(), [
    'LOAN_BUDGET_CATEGORY', 'LOAN_MAX_EFFECTIVE_HUNDREDTHS', 'LOAN_MAX_MONTHS', 'LOAN_MAX_ORE',
    'LOAN_MAX_RATE_HUNDREDTHS', 'LOAN_MIN_MONTHS', 'budgetAddedText', 'effectiveRateHundredths', 'firstLastText',
    'formatRateHundredths', 'incomeShareText', 'loanBudgetDraft', 'loanPlan', 'ringShares', 'validateLoanDraft'
  ]);
});

test('(LK10) firstLastText: varje rad i tabellen', () => {
  assert.equal(firstLastText(plan(100000, 0, 1, 5000, 1000)), '');
  assert.equal(firstLastText(plan(100000, 0, 3, 5000, 1000)),
    'Första betalningen är 393,33\u00a0kr och den sista 343,34\u00a0kr.');
  assert.equal(firstLastText(plan(100000, 0, 4, 5000, 0)), 'Första betalningen är 300,00\u00a0kr.');
  assert.equal(firstLastText(plan(100000, 0, 3)), 'Sista betalningen är 333,34\u00a0kr.');
  assert.equal(firstLastText(plan(100000, 0, 4)), '');
});

test('(LK11) ringShares: utan kostnad, med avgifter, med ränta, och summan är alltid 1000', () => {
  assert.deepEqual(ringShares(plan(100000, 0, 4)), { capitalShare: 1000, costShare: 0 });
  assert.deepEqual(ringShares(plan(100000, 0, 3, 5000, 1000)), { capitalShare: 926, costShare: 74 });
  assert.deepEqual(ringShares(plan(1000000, 800, 10)), { capitalShare: 964, costShare: 36 });
  for (const result of [plan(1000000, 800, 10), plan(1, 5000, 360, 999999999, 999999999), plan(120000, 1200, 2)]) {
    const shares = ringShares(result);
    assert.equal(shares.capitalShare + shares.costShare, 1000);
  }
});

// Del 13, paket 32: (LB2), (LB3), (LB7) och (LB10) direkt mot kärnan.

const K1 = plan(1000000, 800, 10);

test('(LB2) incomeShareText: andelen av inkomsten, och texten utan inkomster', () => {
  assert.equal(incomeShareText(103703, 3000000, '2026-12'),
    'Kostnaden per månad är 3,5\u00a0% av dina inkomster i december.');
  assert.equal(incomeShareText(103703, 0, '2026-11'),
    'Du har inga inkomster i november, så andelen kan inte räknas fram.');
});

test('(LB3) loanBudgetDraft: kroppen har betalningen utan uppläggningsavgift och slutar i sista månaden', () => {
  assert.deepEqual(loanBudgetDraft({ name: ' Soffa ', startMonth: ' 2026-12 ', plan: K1, months: 10 }), {
    ok: true,
    value: {
      month: '2026-12',
      endMonth: '2027-09',
      body: {
        kind: 'expense', name: ' Soffa ', amountSek: 1037.03, category: 'loan', interval: 'monthly', toMonth: '2027-09'
      }
    }
  });
  const enManad = plan(100000, 0, 1, 5000, 1000);
  assert.equal(enManad.regularPaymentOre, 106000);
  const { value } = loanBudgetDraft({ name: 'Soffa', startMonth: '2026-12', plan: enManad, months: 1 });
  assert.equal(value.body.amountSek, 1010);
  assert.equal(value.body.toMonth, '2026-12');
});

test('(LB7) loanBudgetDraft: B1 till B3, varje led för sig', () => {
  const giltig = { name: 'Soffa', startMonth: '2026-12', plan: K1, months: 10 };
  const kastar = (input, message) => {
    assert.throws(() => loanBudgetDraft(input), { name: 'RangeError', message });
  };
  for (const input of [null, undefined, [], 'x', 42]) {
    kastar(input, 'loanBudgetDraft kräver indata som objekt.');
  }
  for (const months of [0, 361, 1.5, '10', NaN, undefined]) {
    kastar({ ...giltig, months }, 'loanBudgetDraft kräver löptiden som ett heltal månader från 1 till 360.');
  }
  const fel = [
    null, [], 'x', {}, { budgetPaymentOre: 0 }, { budgetPaymentOre: 1.5 }, { budgetPaymentOre: '100' },
    { regularPaymentOre: 106000, budgetPaymentOre: 0 }
  ];
  for (const trasig of fel) {
    kastar({ ...giltig, plan: trasig }, 'loanBudgetDraft kräver planen med en betalning i öre större än 0.');
  }
  assert.equal(loanBudgetDraft({ ...giltig, plan: { budgetPaymentOre: 1 } }).value.body.amountSek, 0.01);
  assert.equal(loanBudgetDraft({ ...giltig, months: 1 }).value.endMonth, '2026-12');
  assert.equal(loanBudgetDraft({ ...giltig, startMonth: '2099-12', months: 360 }).value.endMonth, '2129-11');
});

test('(LB7) loanBudgetDraft: BS1 till BS3 för startmånaden', () => {
  const forMonth = (startMonth) => loanBudgetDraft({ name: 'Soffa', startMonth, plan: K1, months: 10 });
  const fel = (message) => ({ ok: false, errors: [{ field: 'startMonth', message }] });
  for (const startMonth of ['', '  ', '2026-13', '2026-1', 42, undefined, null]) {
    assert.deepEqual(forMonth(startMonth), fel('Ange första månaden som ÅÅÅÅ-MM.'), String(startMonth));
  }
  for (const startMonth of ['1969-12', '2100-01']) {
    assert.deepEqual(forMonth(startMonth), fel('Första månaden måste ligga mellan 1970-01 och 2099-12.'), startMonth);
  }
  for (const startMonth of ['1970-01', '2099-12']) {
    assert.equal(forMonth(startMonth).value.month, startMonth);
  }
});

test('(LB10) budgetAddedText: samma år, över årsskiftet, och BA1', () => {
  assert.equal(budgetAddedText('Soffa', '2026-01', '2026-10'),
    'Soffa lades till i budgeten som en fast kostnad från januari 2026 till och med oktober 2026.');
  assert.equal(budgetAddedText('Soffa', '2026-12', '2027-09'),
    'Soffa lades till i budgeten som en fast kostnad från december 2026 till och med september 2027.');
  for (const name of ['', 42]) {
    assert.throws(() => budgetAddedText(name, '2026-12', '2027-09'),
      { name: 'RangeError', message: 'budgetAddedText kräver ett namn.' });
  }
});
