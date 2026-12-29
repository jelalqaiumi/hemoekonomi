import assert from 'node:assert/strict';
import { test } from 'node:test';

import { calendarGrid, calendarItems, heavyMonths } from '../src/core/calendar.js';

// (KL1) ARKITEKTUR.md, "5.6 Kalender".

const months = (...amounts) => amounts.map((amountOre, i) => ({ month: `m${i}`, amountOre }));

test('(KL1) facit: december 2026 börjar på en tisdag och har fem veckor', () => {
  const weeks = calendarGrid('2026-12');
  assert.equal(weeks.length, 5);
  assert.deepEqual(weeks[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.deepEqual(weeks[4], ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
});

test('(KL1) första dagen hamnar på rätt veckodag, också före ankaret, och varje månad har alla sina dagar', () => {
  for (const [month, weekday, count, days] of [
    ['2027-02', 0, 4, 28], ['2026-02', 6, 5, 28], ['2028-02', 1, 5, 29], ['2026-06', 0, 5, 30], ['2026-03', 6, 6, 31],
    ['2026-08', 5, 6, 31], ['1999-12', 2, 5, 31], ['1970-01', 3, 5, 31]
  ]) {
    const weeks = calendarGrid(month);
    const cells = weeks.flat();
    assert.deepEqual([cells.indexOf(`${month}-01`), weeks.length, cells.filter((cell) => cell !== null).length], [weekday, count, days], month);
    assert.equal(weeks.every((week) => week.length === 7), true, month);
  }
  assert.throws(() => calendarGrid('2026-13'), RangeError);
});

test('(KL1) heavyMonths tar månaderna som kostar mer än 25 procent över snittet', () => {
  assert.deepEqual(heavyMonths(months(...Array(11).fill(100000), 300000)).map(({ month }) => month), ['m11']);
  assert.deepEqual(heavyMonths(months(...Array(12).fill(100000))), []);
  assert.deepEqual(heavyMonths(months(...Array(12).fill(0))), []);
  assert.deepEqual(heavyMonths(months(500)), []);
  // Snittet är 100: 125 är exakt 25 procent över, 126 är över.
  assert.deepEqual(heavyMonths(months(125, 100, 100, 75)), []);
  assert.deepEqual(heavyMonths(months(126, 100, 100, 74)).map(({ month }) => month), ['m0']);
});

test('(KL1) calendarItems tar räkningar och återkommande utgifter, med datum bara för en räkning', () => {
  const item = (id, ändringar) => ({
    id, kind: 'expense', name: id, category: 'housing', amountOre: 100, dueDate: '2026-12-15', isBill: false, recurring: false, interval: null, paidAt: null, note: 'x', ...ändringar
  });
  assert.deepEqual(calendarItems([
    item('räkning', { isBill: true, paidAt: '2026-12-02T10:00:00.000Z' }),
    item('fast', { recurring: true, interval: 'monthly' }),
    item('fast räkning', { recurring: true, isBill: true, interval: 'yearly' }),
    item('vanlig'),
    item('lön', { kind: 'income', recurring: true }),
    item('spar', { kind: 'saving', recurring: true })
  ]), [
    { id: 'räkning', name: 'räkning', category: 'housing', amountOre: 100, dueDate: '2026-12-15', isBill: true, interval: null, paid: true },
    { id: 'fast', name: 'fast', category: 'housing', amountOre: 100, dueDate: null, isBill: false, interval: 'monthly', paid: false },
    { id: 'fast räkning', name: 'fast räkning', category: 'housing', amountOre: 100, dueDate: '2026-12-15', isBill: true, interval: 'yearly', paid: false }
  ]);
});
