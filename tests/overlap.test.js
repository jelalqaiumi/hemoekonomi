import assert from 'node:assert/strict';
import { test } from 'node:test';

import { savingOverlaps } from '../src/core/overlap.js';
import { MEMORY_PATH, openDatabase } from '../src/server/db.js';
import { addDeposit, addGoal, dismissSavingOverlap } from '../src/server/goals.js';
import { addMonthItem, addTemplate, readMonth, setOverride } from '../src/server/months.js';
import { insertAccount } from './helpers/sql.js';

// ARKITEKTUR.md del 13, "Varningen om samma pengar" och spec delsteg 1,
// "src/core/overlap.js", kravpunkt (KG8).

const MANAD = '2026-09';

function sparpost(extra = {}) {
  return { id: 't-buffert', kind: 'saving', amountOre: 50000, recurring: true, seriesId: 's-buffert', ...extra };
}

const RESA = Object.freeze({ id: 'g-resa', name: 'Resa', createdAt: '2026-08-01T10:00:00.000Z' });

function indata(extra = {}) {
  return {
    month: MANAD,
    startMonth: MANAD,
    items: [sparpost()],
    deposits: [{ goalId: RESA.id, amountOre: 50000 }],
    goals: [RESA],
    dismissals: [],
    ...extra
  };
}

const PARET = Object.freeze({ postKey: 'series:s-buffert', itemId: 't-buffert', goalId: 'g-resa', goalName: 'Resa' });

test('(KG8) en sparpost och en insättning med samma belopp i månaden bildar ett par', () => {
  assert.deepEqual(savingOverlaps(indata()), [PARET]);
});

test('(KG8) villkor 1: bara en post med slaget saving bildar ett par', () => {
  for (const kind of ['expense', 'income']) {
    assert.deepEqual(savingOverlaps(indata({ items: [sparpost({ kind })] })), [], kind);
  }
});

test('(KG8) villkor 2: en månad före startmånaden ger inget par, startmånaden själv ger ett', () => {
  assert.deepEqual(savingOverlaps(indata({ startMonth: '2026-10' })), []);
  assert.deepEqual(savingOverlaps(indata({ startMonth: '2026-08' })), [PARET]);
});

test('(KG8) villkor 3: beloppen måste vara lika, och ett uttag med samma belopp bildar aldrig ett par', () => {
  assert.deepEqual(savingOverlaps(indata({ deposits: [{ goalId: RESA.id, amountOre: -50000 }] })), []);
  assert.deepEqual(savingOverlaps(indata({ deposits: [{ goalId: RESA.id, amountOre: 50001 }] })), []);
});

test('(KG8) villkor 4: ett avfärdat par visas inte, men samma sparpost mot ett annat sparmål gör det', () => {
  assert.deepEqual(savingOverlaps(indata({ dismissals: [{ postKey: 'series:s-buffert', goalId: RESA.id }] })), []);
  assert.deepEqual(savingOverlaps(indata({ dismissals: [{ postKey: 'series:s-annan', goalId: RESA.id }] })), [PARET]);
  assert.deepEqual(savingOverlaps(indata({ dismissals: [{ postKey: 'series:s-buffert', goalId: 'g-annat' }] })), [PARET]);
});

test('(KG8) en engångspost har nyckeln item:<id>, en mallförekomst series:<seriesId>', () => {
  const engang = { id: 'm-1', kind: 'saving', amountOre: 50000, recurring: false, seriesId: null };
  assert.deepEqual(savingOverlaps(indata({ items: [engang] })), [{ ...PARET, postKey: 'item:m-1', itemId: 'm-1' }]);
  assert.deepEqual(
    savingOverlaps(indata({ items: [engang], dismissals: [{ postKey: 'item:m-1', goalId: RESA.id }] })),
    []
  );
});

test('(KG8) en sparpost med flera par får ett, sparmålet först i created_at och sedan id; elementen följer items', () => {
  const tidig = { id: 'g-z', name: 'Tidig', createdAt: '2026-01-01T00:00:00.000Z' };
  const sammaA = { id: 'g-a', name: 'Samma A', createdAt: '2026-05-01T00:00:00.000Z' };
  const sammaB = { id: 'g-b', name: 'Samma B', createdAt: '2026-05-01T00:00:00.000Z' };
  const deposits = [
    { goalId: sammaB.id, amountOre: 50000 },
    { goalId: sammaA.id, amountOre: 50000 },
    { goalId: tidig.id, amountOre: 50000 }
  ];
  const andra = sparpost({ id: 't-andra', seriesId: 's-andra' });
  assert.deepEqual(savingOverlaps(indata({ items: [andra, sparpost()], deposits, goals: [sammaB, sammaA, tidig] })), [
    { postKey: 'series:s-andra', itemId: 't-andra', goalId: 'g-z', goalName: 'Tidig' },
    { postKey: 'series:s-buffert', itemId: 't-buffert', goalId: 'g-z', goalName: 'Tidig' }
  ]);
  assert.deepEqual(savingOverlaps(indata({ deposits: deposits.slice(0, 2), goals: [sammaB, sammaA] })), [
    { ...PARET, goalId: 'g-a', goalName: 'Samma A' }
  ]);
  assert.deepEqual(
    savingOverlaps(
      indata({ deposits: deposits.slice(0, 2), goals: [sammaB, sammaA], dismissals: [{ postKey: 'series:s-buffert', goalId: 'g-a' }] })
    ),
    [{ ...PARET, goalId: 'g-b', goalName: 'Samma B' }]
  );
});

test('(KG8) spärrarna, i ordning, första träff vinner', () => {
  const fall = [
    [null, 'ett objekt'],
    [[], 'ett objekt'],
    [indata({ month: '2026-9' }), 'month på formen ÅÅÅÅ-MM'],
    [indata({ month: '2026-13', startMonth: 'x' }), 'month på formen ÅÅÅÅ-MM'],
    [indata({ startMonth: undefined }), 'startMonth på formen ÅÅÅÅ-MM'],
    [indata({ items: null, deposits: null }), 'items som en lista'],
    [indata({ deposits: {}, goals: null }), 'deposits som en lista'],
    [indata({ goals: 'x', dismissals: null }), 'goals som en lista'],
    [indata({ dismissals: undefined }), 'dismissals som en lista'],
    [indata({ items: [sparpost(), null], deposits: [1] }), 'att element 1 i items är ett objekt'],
    [indata({ items: new Array(1) }), 'att element 0 i items är ett objekt'],
    [indata({ deposits: [[]], goals: [null] }), 'att element 0 i deposits är ett objekt'],
    [indata({ goals: [RESA, , RESA] }), 'att element 1 i goals är ett objekt'],
    [indata({ dismissals: [[1]] }), 'att element 0 i dismissals är ett objekt'],
    [indata({ goals: [] }), 'att insättningens sparmål finns i goals, fick "g-resa"'],
    [indata({ startMonth: '2026-10', deposits: [{ goalId: 'g-okänt', amountOre: 1 }] }), 'att insättningens sparmål finns i goals, fick "g-okänt"']
  ];
  for (const [varde, vad] of fall) {
    assert.throws(() => savingOverlaps(varde), { name: 'RangeError', message: `savingOverlaps kräver ${vad}.` }, vad);
  }
});

const NOW = '2026-09-10T08:00:00.000Z';
const ANNA = 'u-anna';
const BERIT = 'u-berit';

async function databas() {
  const db = await openDatabase(MEMORY_PATH);
  await insertAccount(db, ANNA, 'anna@example.se', NOW, '2026-01');
  await insertAccount(db, BERIT, 'berit@example.se', NOW, '2026-01');
  return db;
}

const SPARMALL = Object.freeze({ kind: 'saving', name: 'Spara till resan', amountOre: 50000, category: 'buffer', interval: 'monthly', toMonth: null });

test('(KG8) readMonth ger overlaps: samma belopp i olika månader ger ingen varning', async () => {
  const db = await databas();
  const mall = await addTemplate(ANNA, '2026-08', SPARMALL, { db, now: NOW, makeId: () => 't-mall' });
  const goal = await addGoal(ANNA, { name: 'Resa', targetOre: 1000000, targetDate: null }, { db, now: NOW, makeId: () => 'g-resa' });
  await addDeposit(ANNA, goal.id, { amountOre: 50000, madeOn: '2026-08-15' }, { db, now: NOW, makeId: () => 'd-1' });

  assert.deepEqual((await readMonth(ANNA, '2026-08', { db })).overlaps, [
    { postKey: `series:${mall.seriesId}`, itemId: 't-mall', goalId: 'g-resa', goalName: 'Resa' }
  ]);
  assert.deepEqual((await readMonth(ANNA, '2026-09', { db })).overlaps, [], 'insättningen i augusti ger ingen varning i september');
  assert.deepEqual((await readMonth(BERIT, '2026-08', { db })).overlaps, [], 'ett annat konto ser inget');
});

test('(KG8) readMonth jämför en mallförekomst med ett ändrat belopp med det ändrade beloppet', async () => {
  const db = await databas();
  await addTemplate(ANNA, '2026-08', SPARMALL, { db, now: NOW, makeId: () => 't-mall' });
  const goal = await addGoal(ANNA, { name: 'Resa', targetOre: 1000000, targetDate: null }, { db, now: NOW, makeId: () => 'g-resa' });
  await addDeposit(ANNA, goal.id, { amountOre: 30000, madeOn: '2026-09-15' }, { db, now: NOW, makeId: () => 'd-1' });

  assert.deepEqual((await readMonth(ANNA, MANAD, { db })).overlaps, [], 'mallens belopp är 500 kr, insättningen 300 kr');
  await setOverride(ANNA, 't-mall', MANAD, 30000, { db, now: NOW, makeId: () => 'o-1' });
  assert.deepEqual((await readMonth(ANNA, MANAD, { db })).overlaps.map((overlap) => overlap.goalId), ['g-resa']);
});

test('(KG8) readMonth jämför med insättningar före startmånaden men ger inget par där', async () => {
  const db = await openDatabase(MEMORY_PATH);
  await insertAccount(db, ANNA, 'anna@example.se', NOW, '2026-10');
  await addMonthItem(ANNA, MANAD, { kind: 'saving', name: 'Buffert', amountOre: 50000, category: 'buffer' }, { db, now: NOW, makeId: () => 'm-1' });
  const goal = await addGoal(ANNA, { name: 'Resa', targetOre: 1000000, targetDate: null }, { db, now: NOW, makeId: () => 'g-resa' });
  await addDeposit(ANNA, goal.id, { amountOre: 50000, madeOn: '2026-10-15' }, { db, now: NOW, makeId: () => 'd-1' });
  await addMonthItem(ANNA, '2026-10', { kind: 'saving', name: 'Buffert', amountOre: 50000, category: 'buffer' }, { db, now: NOW, makeId: () => 'm-2' });
  await addDeposit(ANNA, goal.id, { amountOre: 50000, madeOn: '2026-09-15' }, { db, now: NOW, makeId: () => 'd-2' });

  assert.deepEqual((await readMonth(ANNA, MANAD, { db })).overlaps, []);
  assert.deepEqual((await readMonth(ANNA, '2026-10', { db })).overlaps, [
    { postKey: 'item:m-2', itemId: 'm-2', goalId: 'g-resa', goalName: 'Resa' }
  ]);
});

test('(KG8) ett avfärdat par visas inte i någon månad, och två avfärdanden ger en rad', async () => {
  const db = await databas();
  const mall = await addTemplate(ANNA, '2026-08', SPARMALL, { db, now: NOW, makeId: () => 't-mall' });
  const goal = await addGoal(ANNA, { name: 'Resa', targetOre: 1000000, targetDate: null }, { db, now: NOW, makeId: () => 'g-resa' });
  await addDeposit(ANNA, goal.id, { amountOre: 50000, madeOn: '2026-08-15' }, { db, now: NOW, makeId: () => 'd-1' });
  await addDeposit(ANNA, goal.id, { amountOre: 50000, madeOn: '2026-09-15' }, { db, now: NOW, makeId: () => 'd-2' });

  let id = 0;
  const makeId = () => `x-${(id += 1)}`;
  assert.equal(await dismissSavingOverlap(ANNA, `series:${mall.seriesId}`, 'g-resa', { db, now: NOW, makeId }), true);
  assert.equal(await dismissSavingOverlap(ANNA, `series:${mall.seriesId}`, 'g-resa', { db, now: NOW, makeId }), true);
  assert.deepEqual((await readMonth(ANNA, '2026-08', { db })).overlaps, []);
  assert.deepEqual((await readMonth(ANNA, MANAD, { db })).overlaps, []);
});

test('(KG8) ett Date passerar elementspärren: i items ger det inget par, i deposits fälls det av spärren om sparmålet', () => {
  assert.deepEqual(savingOverlaps(indata({ items: [new Date()] })), []);
  assert.throws(() => savingOverlaps(indata({ deposits: [new Date()] })), {
    name: 'RangeError',
    message: 'savingOverlaps kräver att insättningens sparmål finns i goals, fick "undefined".'
  });
});
