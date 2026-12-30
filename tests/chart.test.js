import assert from 'node:assert/strict';
import { test } from 'node:test';

import { expenseSlices, largestFlowOre, leftSummary, trendSummary } from '../src/core/chart.js';

// Del 13, paket 27 och 28 (spec delsteg 5): kravlistan (DK1) till (DK3).

const E1 = 'expenseSlices kräver inkomsterna i öre som ett säkert heltal som inte är negativt.';
const E2 = 'expenseSlices kräver en kategori som sträng.';
const E3 = 'expenseSlices kräver att en utgift inte är negativ.';
const M1 = 'trendSummary kräver månaderna som en lista.';
const M2 = 'trendSummary kräver att varje rad har en månad på formen ÅÅÅÅ-MM.';
const M3 = 'trendSummary kräver inkomster och utgifter i öre som säkra heltal som inte är negativa.';

function kastar(fn, message, label) {
  assert.throws(fn, (error) => {
    assert.equal(error.message, message, label);
    assert.equal(error instanceof RangeError, true, label);
    return true;
  }, label);
}

function utgift(category, amountOre, name = category) {
  return { kind: 'expense', name, category, amountOre };
}

function sektor(category, amountOre, tenths, start, share, items) {
  return { category, amountOre, tenths, start, share, items };
}

// --- (DK1) ---

test('(DK1) expenseSlices: inkomster och sparposter ger inga sektorer', () => {
  assert.deepEqual(expenseSlices([
    { kind: 'income', category: 'x', amountOre: 100 },
    { kind: 'saving', category: 'y', amountOre: 50 }
  ], 100), { totalOre: 0, slices: [] });
  assert.deepEqual(expenseSlices([], 0), { totalOre: 0, slices: [] });
});

test('(DK1) expenseSlices: inkomster och sparposter bland utgifterna räknas inte och står inte i items', () => {
  const x = utgift('x', 100);
  assert.deepEqual(expenseSlices([
    { kind: 'income', category: 'x', amountOre: 400 }, x, { kind: 'saving', category: 'x', amountOre: 50 }
  ], 400), { totalOre: 100, slices: [sektor('x', 100, 250, 0, 1000, [x])] });
});

test('(DK1) expenseSlices: tre lika utan inkomster fyller ringen med löpande avrundning', () => {
  const [x, y, z] = [utgift('x', 100), utgift('y', 100), utgift('z', 100)];
  assert.deepEqual(expenseSlices([x, y, z], 0), {
    totalOre: 300,
    slices: [sektor('x', 100, null, 0, 333, [x]), sektor('y', 100, null, 333, 334, [y]), sektor('z', 100, null, 667, 333, [z])]
  });
});

test('(DK1) expenseSlices: störst först, och svarets ordning vid lika', () => {
  const [x, y, z] = [utgift('x', 100), utgift('y', 200), utgift('z', 100)];
  assert.deepEqual(expenseSlices([x, y, z], 1000), {
    totalOre: 400,
    slices: [sektor('y', 200, 200, 0, 500, [y]), sektor('x', 100, 100, 500, 250, [x]), sektor('z', 100, 100, 750, 250, [z])]
  });
});

test('(DK1) expenseSlices: en kategori med summan noll tas bort', () => {
  const y = utgift('y', 5);
  assert.deepEqual(expenseSlices([utgift('x', 0), y], 10), {
    totalOre: 5,
    slices: [sektor('y', 5, 500, 0, 1000, [y])]
  });
});

test('(DK1) expenseSlices: en sektor med andelen 0 finns kvar', () => {
  const [x, y] = [utgift('x', 1999), utgift('y', 1)];
  assert.deepEqual(expenseSlices([x, y], 2000), {
    totalOre: 2000,
    slices: [sektor('x', 1999, 1000, 0, 1000, [x]), sektor('y', 1, 1, 1000, 0, [y])]
  });
});

test('(DK1) expenseSlices: posterna grupperas per kategori, i svarets ordning', () => {
  const [x1, y, x2] = [utgift('x', 100, 'El vår'), utgift('y', 150), utgift('x', 100, 'El höst')];
  assert.deepEqual(expenseSlices([x1, y, x2], 1000), {
    totalOre: 350,
    slices: [sektor('x', 200, 200, 0, 571, [x1, x2]), sektor('y', 150, 150, 571, 429, [y])]
  });
});

// --- (DK2) ---

test('(DK2) E1: inkomsterna i öre är ett säkert heltal som inte är negativt, och prövas först', () => {
  for (const incomeOre of [-1, 1.5, 2 ** 53, '1', null, undefined, NaN, 1n, Symbol('x')]) {
    kastar(() => expenseSlices([], incomeOre), E1, String(incomeOre));
  }
  kastar(() => expenseSlices(null, -1), E1, 'E1 före listan');
});

test('(DK2) spärrarna i sumByKind och percentTenths släpps igenom', () => {
  kastar(() => expenseSlices(null, 1), 'monthTotals kräver en lista med poster.', 'null');
  kastar(() => expenseSlices([null], 1), 'monthTotals kräver poster som objekt.', '[null]');
  kastar(() => expenseSlices(new Array(1), 1), 'monthTotals kräver poster som objekt.', 'gles lista');
  kastar(() => expenseSlices([{ ...utgift('x', 1), kind: 'okänt' }], 1), 'monthTotals kräver ett känt slag, fick "okänt".', 'okänt slag');
  kastar(() => expenseSlices([utgift('x', '1')], 1), 'monthTotals kräver ett belopp i heltal ören.', "beloppet '1'");
  kastar(
    () => expenseSlices([utgift('x', Number.MAX_SAFE_INTEGER)], 1),
    'percentTenths kräver att 2 * delen * 1000 + helheten är ett säkert heltal.',
    'för stor summa'
  );
});

test('(DK2) E2 och E3 prövas per utgift, E2 först, och bara för utgifter', () => {
  kastar(() => expenseSlices([utgift(undefined, 1)], 1), E2, 'undefined');
  kastar(() => expenseSlices([utgift(1, 1)], 1), E2, '1');
  kastar(() => expenseSlices([utgift('x', -1)], 1), E3, '-1');
  // Summan 2 döljer inte den negativa utgiften.
  kastar(() => expenseSlices([utgift('x', 3), utgift('x', -1)], 1), E3, '3 och -1');
  kastar(() => expenseSlices([utgift(1, -1)], 1), E2, 'bryter båda');
  kastar(() => expenseSlices([utgift('x', -1), utgift(1, 1)], 1), E3, 'första utgiften först');
  assert.deepEqual(
    expenseSlices([{ kind: 'income', category: 1, amountOre: 5 }, { kind: 'saving', category: 'x', amountOre: -5 }], 5),
    { totalOre: 0, slices: [] }
  );
});

// --- (DK3) ---

function manad(month, incomeOre, expenseOre) {
  return { month, incomeOre, expenseOre };
}

function svar(countedMonths, averageIncomeOre, averageExpenseOre, highestMonth, highestExpenseOre, largestOre) {
  return { countedMonths, averageIncomeOre, averageExpenseOre, highestMonth, highestExpenseOre, largestOre };
}

const TREND_ROWS = [
  ['tom lista', [], null],
  ['bara tomma månader', [manad('2026-08', 0, 0), manad('2026-09', 0, 0)], null],
  [
    'tomma månader räknas inte, halva öret uppåt',
    [manad('2026-07', 0, 0), manad('2026-08', 101, 40), manad('2026-09', 100, 41)],
    svar(2, 101, 41, '2026-09', 41, 101)
  ],
  [
    'lika: den äldsta, och största talet är en utgift',
    [manad('2026-08', 0, 50), manad('2026-09', 10, 50)],
    svar(2, 5, 50, '2026-08', 50, 50)
  ],
  ['inga utgifter', [manad('2026-09', 70, 0)], svar(1, 70, 0, null, 0, 70)],
  [
    'testdata T',
    [
      manad('2026-04', 3000000, 1000000), manad('2026-05', 3100000, 1200000), manad('2026-06', 2900000, 3200000),
      manad('2026-07', 0, 0), manad('2026-08', 3150000, 900000), manad('2026-09', 2800000, 1700000)
    ],
    svar(5, 2990000, 1600000, '2026-06', 3200000, 3200000)
  ]
];

// --- (TV1) ---

const F1 = 'largestFlowOre kräver månaderna som en lista.';
const F2 = 'largestFlowOre kräver att varje rad har en månad på formen ÅÅÅÅ-MM.';
const F3 = 'largestFlowOre kräver inkomster, utgifter och sparande i öre som säkra heltal som inte är negativa.';
const flode = (incomeOre, expenseOre, savingOre, month = '2026-08') => ({ month, incomeOre, expenseOre, savingOre });

test('(TV1) largestFlowOre: det största beloppet i vart och ett av fälten, och 0 utan belopp', () => {
  for (const [months, expected] of [
    [[], 0],
    [[flode(0, 0, 0), flode(0, 0, 0)], 0],
    [[flode(1, 2, 3), flode(9, 4, 5), flode(6, 7, 8)], 9],
    [[flode(1, 2, 3), flode(4, 9, 5), flode(6, 7, 8)], 9],
    [[flode(1, 2, 3), flode(4, 5, 9), flode(6, 7, 8)], 9],
    [[flode(9, 0, 0), flode(0, 0, 0)], 9],
    [[flode(0, 0, 0), flode(0, 0, Number.MAX_SAFE_INTEGER)], Number.MAX_SAFE_INTEGER]
  ]) {
    assert.equal(largestFlowOre(months), expected, JSON.stringify(months));
  }
});

test('(TV1) largestFlowOre: varje ogiltig indata har sin text', () => {
  for (const months of [null, undefined, 'x', { length: 0 }]) {
    kastar(() => largestFlowOre(months), F1, String(months));
  }
  const halSist = [flode(1, 1, 1)];
  halSist.length = 2;
  for (const [label, months] of [
    ['null', [null]], ['gles lista', new Array(1)], ['hål sist', halSist], ['utan månad', [{}]],
    ['2026-13', [flode(1, 1, 1, '2026-13')]], ['lista som rad', [Object.assign([], flode(1, 1, 1))]], ['månaden före beloppen', [flode(-1, 1, 1, 'x')]]
  ]) {
    kastar(() => largestFlowOre(months), F2, label);
  }
  for (const value of [-1, 1.5, 2 ** 53, '1', 1n, null, undefined, NaN, Symbol('x')]) {
    kastar(() => largestFlowOre([flode(value, 1, 1)]), F3, `incomeOre ${String(value)}`);
    kastar(() => largestFlowOre([flode(1, value, 1)]), F3, `expenseOre ${String(value)}`);
    kastar(() => largestFlowOre([flode(1, 1, value)]), F3, `savingOre ${String(value)}`);
  }
});

// ARKITEKTUR.md, "Etapp 2: putsning efter bildgenomgången".
test('(PU1) leftSummary delar på månader med inkomst eller utgift', () => {
  const rad = (month, incomeOre, expenseOre, savingOre) => ({ month, incomeOre, expenseOre, savingOre, leftOre: incomeOre - expenseOre - savingOre });
  const tom = rad('2026-07', 0, 0, 0);
  const baraSparande = rad('2026-08', 0, 0, 90000);
  for (const [label, months, expected] of [
    ['ingen månad', [], null],
    ['bara tomma', [tom, tom], null],
    ['bara sparande', [baraSparande], null],
    ['tomma räknas inte', [tom, rad('2026-08', 300000, 100000, 0), tom, rad('2026-09', 300000, 200000, 50000)], { countedMonths: 2, averageLeftOre: 125000, bestMonth: '2026-08' }],
    ['sparande utan inkomst räknas inte i summan heller', [baraSparande, rad('2026-09', 300000, 100000, 0)], { countedMonths: 1, averageLeftOre: 200000, bestMonth: '2026-09' }],
    ['bara utgift räknas', [rad('2026-08', 0, 100001, 0), rad('2026-09', 0, 100000, 0)], { countedMonths: 2, averageLeftOre: -100000, bestMonth: '2026-09' }],
    ['en tom månad är aldrig bäst', [tom, baraSparande, rad('2026-09', 0, 1, 0)], { countedMonths: 1, averageLeftOre: -1, bestMonth: '2026-09' }],
    ['den första av två lika är bäst', [rad('2026-08', 5, 0, 0), rad('2026-09', 5, 0, 0)], { countedMonths: 2, averageLeftOre: 5, bestMonth: '2026-08' }],
    ['halva öret uppåt', [rad('2026-08', 3, 0, 0), rad('2026-09', 2, 0, 0)], { countedMonths: 2, averageLeftOre: 3, bestMonth: '2026-08' }]
  ]) {
    assert.deepEqual(leftSummary(months), expected, label);
  }
});

test('(PU1) leftSummary: spärrarna', () => {
  const rad = { month: '2026-09', incomeOre: 1, expenseOre: 1, leftOre: 0 };
  for (const value of [undefined, null, 'abc', {}]) {
    kastar(() => leftSummary(value), 'leftSummary kräver månaderna som en lista.', String(value));
  }
  for (const value of [null, [], new Array(1)[0], { ...rad, month: '2026-13' }]) {
    kastar(() => leftSummary([value]), 'leftSummary kräver att varje rad har en månad på formen ÅÅÅÅ-MM.', String(value));
  }
  kastar(() => leftSummary(new Array(1)), 'leftSummary kräver att varje rad har en månad på formen ÅÅÅÅ-MM.', 'gles');
  for (const field of ['incomeOre', 'expenseOre', 'leftOre']) {
    for (const value of [undefined, null, '1', 0.5, NaN, Infinity, 1n, Symbol('x'), ...(field === 'leftOre' ? [] : [-1])]) {
      kastar(() => leftSummary([{ ...rad, [field]: value }]), 'leftSummary kräver inkomster och utgifter i öre som säkra heltal som inte är negativa, och kvar i öre som ett säkert heltal.', `${field} ${String(value)}`);
    }
  }
});

test('(DK3) trendSummary: varje facitrad', () => {
  for (const [label, months, expected] of TREND_ROWS) {
    assert.deepEqual(trendSummary(months), expected, label);
  }
});

test('(DK3) M1: månaderna är en lista', () => {
  for (const months of [null, 'x', undefined, { length: 0 }]) {
    kastar(() => trendSummary(months), M1, String(months));
  }
});

test('(DK3) M2: varje rad är ett objekt med en giltig månad, också på ett hål', () => {
  const giltig = manad('2026-08', 1, 1);
  const halSist = [giltig];
  halSist.length = 2;
  for (const [label, months] of [
    ['[null]', [null]],
    ['gles lista', new Array(1)],
    ['hål sist', halSist],
    ['[{}]', [{}]],
    ['2026-13', [manad('2026-13', 1, 1)]],
    ['andra raden', [giltig, manad('2026-1', 1, 1)]],
    ['M2 före M3', [manad('2026-13', -1, 1)]]
  ]) {
    kastar(() => trendSummary(months), M2, label);
  }
});

test('(DK3) M2: en lista med en giltig månad som egenskap är ingen rad', () => {
  kastar(() => trendSummary([Object.assign([], manad('2026-08', 1, 1))]), M2, 'array');
});

test('(DK3) M3: båda beloppen är säkra heltal som inte är negativa', () => {
  for (const value of [-1, 1.5, 2 ** 53, '1', 1n, null, undefined, NaN, Symbol('x')]) {
    kastar(() => trendSummary([manad('2026-08', value, 1)]), M3, `incomeOre ${String(value)}`);
    kastar(() => trendSummary([manad('2026-08', 1, value)]), M3, `expenseOre ${String(value)}`);
  }
});

test('(DK3) en för stor summa fälls av spärren i divideRoundHalfUp', () => {
  kastar(
    () => trendSummary([manad('2026-08', Number.MAX_SAFE_INTEGER, 0)]),
    'divideRoundHalfUp kräver att 2 * täljaren + nämnaren är ett säkert heltal.',
    'MAX_SAFE_INTEGER'
  );
});
