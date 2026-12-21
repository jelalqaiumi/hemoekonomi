import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  PERCENT_STATES,
  PERCENT_TENTHS_WHOLE,
  categoryPercentTenths,
  formatPercent,
  percentChangeText,
  percentTenths,
  totalsPercent
} from '../src/core/percent.js';

// Del 13, paket 24 (spec delsteg 4): kravlistan (PC1) till (PC11). Strängarna
// skrivs med escape för U+00A0, U+2212, U+2191 och U+2193, som inte syns.

const P1 = 'percentTenths kräver delen i öre som ett säkert heltal.';
const P2 = 'percentTenths kräver helheten i öre som ett säkert heltal som inte är negativt.';
const P3 = 'percentTenths kräver att 2 * delen * 1000 + helheten är ett säkert heltal.';
const T1 = 'totalsPercent kräver summorna som objekt.';
const T2 = 'totalsPercent kräver inkomsterna i öre som ett säkert heltal som inte är negativt.';
const T3 = 'totalsPercent kräver utgifterna i öre som ett säkert heltal som inte är negativt.';
const T4 = 'totalsPercent kräver sparandet i öre som ett säkert heltal.';
const F1 = 'formatPercent kräver ett säkert heltal tiondels procent.';
const C1 = 'percentChangeText kräver denna månads andel som ett säkert heltal tiondels procent.';
const C2 = 'percentChangeText kräver förra månadens andel som ett säkert heltal tiondels procent eller null.';
const C4 = 'percentChangeText kräver att skillnaden är ett säkert heltal.';
const Q1 = 'categoryPercentTenths kräver inkomsterna i öre som ett säkert heltal som inte är negativt.';
const Q2 = 'categoryPercentTenths kräver beloppen som en lista.';
const Q3 = 'categoryPercentTenths kräver varje belopp i öre som ett säkert heltal.';
const Q4 = 'categoryPercentTenths kräver att summan är ett säkert heltal.';

function c3(value) {
  return `percentChangeText kräver förra månaden på formen ÅÅÅÅ-MM, fick "${String(value)}".`;
}

function visa(value) {
  if (Object.is(value, -0)) {
    return '-0';
  }
  if (typeof value === 'symbol' || typeof value === 'bigint') {
    return String(value);
  }
  return Array.isArray(value) ? `[${value.map(visa).join(', ')}]` : JSON.stringify(value) ?? String(value);
}

function kastar(fn, message, label) {
  assert.throws(fn, (error) => error instanceof RangeError && error.message === message, label);
}

test('konstanterna i percent.js', () => {
  assert.equal(PERCENT_TENTHS_WHOLE, 1000);
  assert.deepEqual(PERCENT_STATES, ['no-income', 'over', 'planned-over', 'normal']);
  assert.equal(Object.isFrozen(PERCENT_STATES), true);
});

// --- (PC1) ---

const PERCENT_TENTHS_ROWS = [
  [1, 2000, 1],
  [1, 3, 333],
  [2, 3, 667],
  [-1, 2000, 0],
  [-3, 2000, -1],
  [-1, 3000, 0],
  [5, 1, 5000],
  [-0, 100, 0],
  [0, 0, null],
  [5, 0, null],
  [-5, 0, null],
  [5, -0, null],
  [4503599627370, 1, 4503599627370000],
  [-4503599627370, 1, -4503599627370000]
];

test('(PC1) percentTenths ger varje rad i facittabellen, och aldrig -0', () => {
  for (const [part, whole, expected] of PERCENT_TENTHS_ROWS) {
    const label = `(${visa(part)}, ${visa(whole)})`;
    const svar = percentTenths(part, whole);
    assert.equal(svar, expected, label);
    if (expected === 0) {
      assert.equal(Object.is(svar, -0), false, `${label} gav -0`);
    }
  }
});

// --- (PC2) ---

test('(PC2) P1, P2 och P3 i percentTenths med hela texten', () => {
  for (const part of [1.5, NaN, '1', null, undefined, 1n, Symbol('x'), Infinity, 2 ** 53]) {
    kastar(() => percentTenths(part, 100), P1, `P1 ${visa(part)}`);
  }
  for (const whole of [-1, 1.5, '100', null, 1n, Symbol('x')]) {
    kastar(() => percentTenths(1, whole), P2, `P2 ${visa(whole)}`);
  }
  for (const part of [4503599627371, -4503599627371]) {
    kastar(() => percentTenths(part, 1), P3, `P3 ${part}`);
  }
});

// --- (PC3) ---

// [rad, I, E, S, state, spentTenths, savedTenths, plannedTenths, savedOre, plannedOre]
const TOTALS_ROWS = [
  ['A', 0, 50000, 0, 'no-income', null, null, null, -50000, 0],
  ['A0', 0, 0, -0, 'no-income', null, null, null, 0, 0],
  ['B', 1280000, 1280000, 0, 'normal', 1000, 0, 0, 0, 0],
  ['B2', 1280000, 1280000, 1, 'planned-over', 1000, 0, 0, 0, 1],
  ['I', 100000, 100001, 0, 'over', 1000, 0, 0, -1, 0],
  ['C', 100000, 112500, 0, 'over', 1125, -125, 0, -12500, 0],
  ['C2', 100000, 112550, 0, 'over', 1126, -126, 0, -12550, 0],
  ['D1', 100000, 27449, 0, 'normal', 274, 726, 0, 72551, 0],
  ['D2', 100000, 27450, 0, 'normal', 275, 725, 0, 72550, 0],
  ['D3', 100000, 27451, 0, 'normal', 275, 725, 0, 72549, 0],
  ['K', 2000, 1, 0, 'normal', 1, 999, 0, 1999, 0],
  ['E', 100000, 27449, 10001, 'normal', 274, 726, 100, 72551, 10001],
  ['F', 100000, 80000, 30000, 'planned-over', 800, 200, 300, 20000, 30000],
  ['H', 100000, 80000, 20000, 'normal', 800, 200, 200, 20000, 20000],
  ['G', 100000, 50000, -5000, 'normal', 500, 500, -50, 50000, -5000]
];

test('(PC3) totalsPercent ger varje rad i facittabellen', () => {
  for (const [rad, I, E, S, state, spentTenths, savedTenths, plannedTenths, savedOre, plannedOre] of TOTALS_ROWS) {
    const svar = totalsPercent({ incomeOre: I, expenseOre: E, savingOre: S });
    assert.deepEqual(
      svar,
      { expenseOre: E, savedOre, plannedOre, spentTenths, savedTenths, plannedTenths, state },
      `rad ${rad}`
    );
    assert.deepEqual(Object.keys(svar), ['expenseOre', 'savedOre', 'plannedOre', 'spentTenths', 'savedTenths', 'plannedTenths', 'state'], `rad ${rad}`);
  }
});

// --- (PC4) ---

test('(PC4) T1 till T4 i totalsPercent med hela texten, och P3 släpps igenom', () => {
  for (const totals of [null, [], 'x', undefined, 1, Symbol('x')]) {
    kastar(() => totalsPercent(totals), T1, `T1 ${visa(totals)}`);
  }
  // isPlainObject släpper igenom ett Date, vars incomeOre är undefined.
  kastar(() => totalsPercent(new Date()), T2, 'T2 new Date()');
  const giltig = { incomeOre: 100000, expenseOre: 50000, savingOre: 0 };
  for (const value of [-1, 1.5, '100', undefined, 1n, Symbol('x')]) {
    kastar(() => totalsPercent({ ...giltig, incomeOre: value }), T2, `T2 ${visa(value)}`);
    kastar(() => totalsPercent({ ...giltig, expenseOre: value }), T3, `T3 ${visa(value)}`);
    if (value !== -1) {
      kastar(() => totalsPercent({ ...giltig, savingOre: value }), T4, `T4 ${visa(value)}`);
    }
  }
  // T4 godtar ett negativt sparande (ett uttag).
  assert.equal(totalsPercent({ ...giltig, savingOre: -1 }).plannedOre, -1);
  kastar(() => totalsPercent({ incomeOre: 1, expenseOre: 4503599627371, savingOre: 0 }), P3, 'P3 genom totalsPercent');
});

// --- (PC5) ---

const FORMAT_ROWS = [
  [0, '0,0\u00a0%'],
  [-0, '0,0\u00a0%'],
  [5, '0,5\u00a0%'],
  [-5, '\u22120,5\u00a0%'],
  [275, '27,5\u00a0%'],
  [1000, '100,0\u00a0%'],
  [9999, '999,9\u00a0%'],
  [10000, '1\u00a0000,0\u00a0%'],
  [-125, '\u221212,5\u00a0%'],
  [1234567, '123\u00a0456,7\u00a0%'],
  [12345678, '1\u00a0234\u00a0567,8\u00a0%']
];

test('(PC5) formatPercent ger varje rad i facittabellen, och F1 med hela texten', () => {
  for (const [tenths, expected] of FORMAT_ROWS) {
    assert.equal(formatPercent(tenths) === expected, true, `${visa(tenths)} gav ${JSON.stringify(formatPercent(tenths))}`);
  }
  for (const tenths of [1.5, NaN, '275', null, 1n, Symbol('x'), Infinity]) {
    kastar(() => formatPercent(tenths), F1, `F1 ${visa(tenths)}`);
  }
});

// --- (PC6) ---

const CHANGE_ROWS = [
  [275, 250, '2026-10', '\u2191 2,5 procentenheter mer spenderat än i oktober'],
  [250, 275, '2026-10', '\u2193 2,5 procentenheter mindre spenderat än i oktober'],
  [0, 1, '2026-01', '\u2193 0,1 procentenheter mindre spenderat än i januari'],
  [1126, 800, '2026-12', '\u2191 32,6 procentenheter mer spenderat än i december'],
  [12345, 0, '2026-10', '\u2191 1\u00a0234,5 procentenheter mer spenderat än i oktober'],
  [275, 275, '2026-10', 'Lika stor andel spenderat som i oktober'],
  [-0, 0, '2026-10', 'Lika stor andel spenderat som i oktober'],
  [275, null, '2026-10', 'Ingen jämförelse med oktober, som saknar inkomster.']
];

test('(PC6) percentChangeText ger varje rad i facittabellen, och C1 till C4 med hela texten', () => {
  for (const [current, previous, month, expected] of CHANGE_ROWS) {
    const svar = percentChangeText(current, previous, month);
    assert.equal(svar === expected, true, `(${visa(current)}, ${visa(previous)}, ${month}) gav ${JSON.stringify(svar)}`);
  }
  for (const value of [1.5, null, '275']) {
    kastar(() => percentChangeText(value, 250, '2026-10'), C1, `C1 ${visa(value)}`);
  }
  for (const value of [1.5, undefined, '250']) {
    kastar(() => percentChangeText(275, value, '2026-10'), C2, `C2 ${visa(value)}`);
  }
  for (const value of ['2026-13', '2026-1', null, 202610]) {
    kastar(() => percentChangeText(275, 250, value), c3(value), `C3 ${visa(value)}`);
  }
  kastar(() => percentChangeText(Number.MAX_SAFE_INTEGER, -1, '2026-10'), C4, 'C4');
});

// --- (PC7) ---

test('(PC7) totalsPercent ger inget -0 när fälten är -0', () => {
  for (const incomeOre of [0, -0, 100000]) {
    for (const expenseOre of [0, -0]) {
      for (const savingOre of [0, -0]) {
        const svar = totalsPercent({ incomeOre, expenseOre, savingOre });
        for (const [fält, värde] of Object.entries(svar)) {
          assert.equal(Object.is(värde, -0), false, `${fält} för (${visa(incomeOre)}, ${visa(expenseOre)}, ${visa(savingOre)})`);
        }
      }
    }
  }
});

// --- (PC8) ---

function referens(part, whole) {
  const a = 2n * BigInt(part) * 1000n + BigInt(whole);
  const b = 2n * BigInt(whole);
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}

test('(PC8) percentTenths är exakt mot en referens i BigInt vid P3:s gränser', () => {
  for (const w of [1, 3, 7, 100000, 999999999]) {
    const pmax = Math.floor((Number.MAX_SAFE_INTEGER - w) / 2000);
    const pmin = -Math.floor((Number.MAX_SAFE_INTEGER + w) / 2000);
    for (const p of [pmax, pmax - 1, pmin, pmin + 1]) {
      const svar = percentTenths(p, w);
      assert.equal(BigInt(svar), referens(p, w), `(${p}, ${w})`);
    }
    kastar(() => percentTenths(pmax + 1, w), P3, `pmax + 1 för ${w}`);
    kastar(() => percentTenths(pmin - 1, w), P3, `pmin - 1 för ${w}`);
  }
});

// --- (PC9) ---

test('(PC9) Spenderat och Sparat summerar till 100,0 procent för varje par (beslut 57)', () => {
  let avvikande = 0;
  let forsta = null;
  let provadeK1 = false;
  for (let i = 1; i <= 300; i += 1) {
    for (let e = 0; e <= 2 * i; e += 1) {
      const { spentTenths, savedTenths } = totalsPercent({ incomeOre: i, expenseOre: e, savingOre: 0 });
      if (i === 16 && e === 1) {
        provadeK1 = true;
      }
      if (spentTenths + savedTenths !== PERCENT_TENTHS_WHOLE) {
        avvikande += 1;
        if (forsta === null) {
          forsta = [i, e, spentTenths, savedTenths];
        }
      }
    }
  }
  assert.equal(avvikande, 0, `första avvikande paret: ${JSON.stringify(forsta)}`);
  assert.equal(provadeK1, true, 'paret i = 16, e = 1 prövades inte');
});

// --- (PC10) ---

const CATEGORY_ROWS = [
  [[], 100000, 0],
  [[150000], 200000, 750],
  [[10050, 50], 200000, 51],
  [[50, 10050], 200000, 51],
  [[-500], 200000, -2],
  [[500, -500], 100000, 0],
  [[-0], 100, 0],
  [[1], 0, null],
  [[], 0, null],
  [[1], -0, null],
  [[4503599627370], 1, 4503599627370000]
];

test('(PC10) categoryPercentTenths ger varje rad i facittabellen, och aldrig -0', () => {
  for (const [amounts, income, expected] of CATEGORY_ROWS) {
    const label = `(${visa(amounts)}, ${visa(income)})`;
    const svar = categoryPercentTenths(amounts, income);
    assert.equal(svar, expected, label);
    if (expected === 0) {
      assert.equal(Object.is(svar, -0), false, `${label} gav -0`);
    }
  }
  kastar(() => categoryPercentTenths([4503599627371], 1), P3, 'P3 släpps igenom');
});

// --- (PC11) ---

test('(PC11) Q1 till Q4 i categoryPercentTenths med hela texten', () => {
  for (const income of [-1, 1.5, '100', null, undefined, 1n, Symbol('x'), Infinity]) {
    kastar(() => categoryPercentTenths([1], income), Q1, `Q1 ${visa(income)}`);
  }
  for (const amounts of [null, {}, '1', new Set([1])]) {
    kastar(() => categoryPercentTenths(amounts, 100), Q2, `Q2 ${visa(amounts)}`);
  }
  for (const amounts of [[1.5], ['1'], [null], [1n], [NaN], new Array(1), [1, , 2]]) {
    kastar(() => categoryPercentTenths(amounts, 100), Q3, `Q3 ${visa(amounts)}`);
  }
  kastar(() => categoryPercentTenths([Number.MAX_SAFE_INTEGER, 1], 100), Q4, 'Q4');
  // Q4 prövas i slingan, före nästa index: Q4 vinner över Q3 för 'x'.
  kastar(() => categoryPercentTenths([Number.MAX_SAFE_INTEGER, 1, 'x'], 100), Q4, 'Q4 före Q3');
});
