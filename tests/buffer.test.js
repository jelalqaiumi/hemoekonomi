import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bufferPlan, expenseAverage, isExpenseMonths, validateBufferDraft } from '../src/core/buffer.js';
import { shiftMonth } from '../src/core/dates.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-8).

const NU = '2026-12';

// Tolv månader till och med NU. utgifter är de sista, i ordning.
function manader(...utgifter) {
  return Array.from({ length: 12 }, (_, i) => ({ month: shiftMonth(NU, i - 11), incomeOre: 1, expenseOre: utgifter[i - 12 + utgifter.length] ?? 0 }));
}

test('(E4-8) snittet är för de avslutade månaderna, från och med den första med utgifter', () => {
  const snitt = expenseAverage(manader(2000000, 2200001, 500000), NU);
  assert.deepEqual(snitt, { averageOre: 2100001, from: '2026-10', to: '2026-11', isCurrent: false });
  assert.deepEqual(bufferPlan({ averageOre: snitt.averageOre, savedOre: 5000000 }), {
    lowOre: 6300003, highOre: 12600006, leftLowOre: 1300003, leftHighOre: 7600006, coverTenths: 23
  });
  // En tom månad mitt i och sist räknas med.
  assert.deepEqual(expenseAverage(manader(300, 0, 0, 500), NU), { averageOre: 100, from: '2026-09', to: '2026-11', isCurrent: false });
});

test('(E4-8) utan avslutade utgifter används innevarande månad, och utan några alls blir det null', () => {
  assert.deepEqual(expenseAverage(manader(500000), NU), { averageOre: 500000, from: NU, to: NU, isCurrent: true });
  assert.equal(expenseAverage(manader(), NU), null);
  assert.equal(expenseAverage(manader().slice(0, 11), NU), null);
  // Ett öre på elva månader är mindre än ett halvt öre i snitt.
  assert.equal(expenseAverage(manader(1, ...Array(10).fill(0), 700), NU), null);
});

test('(E4-8) kvar är aldrig under noll, och månaderna avrundas nedåt', () => {
  assert.deepEqual(bufferPlan({ averageOre: 100, savedOre: 450 }), { lowOre: 300, highOre: 600, leftLowOre: 0, leftHighOre: 150, coverTenths: 45 });
  assert.deepEqual(bufferPlan({ averageOre: 100, savedOre: 999 }), { lowOre: 300, highOre: 600, leftLowOre: 0, leftHighOre: 0, coverTenths: 99 });
  assert.equal(bufferPlan({ averageOre: 1, savedOre: 0 }).coverTenths, 0);
  for (const value of [null, { averageOre: 0, savedOre: 1 }, { averageOre: 1, savedOre: -1 }]) {
    assert.throws(() => bufferPlan(value), { name: 'RangeError', message: 'bufferPlan kräver validerad indata.' });
  }
});

test('(E4-8) sparat är valfritt', () => {
  assert.deepEqual(validateBufferDraft({}), { ok: true, value: { savedOre: 0 } });
  assert.deepEqual(validateBufferDraft({ savedSek: '50000' }), { ok: true, value: { savedOre: 5000000 } });
  assert.deepEqual(validateBufferDraft({ savedSek: 'x' }).errors, [{ field: 'savedSek', message: 'Beloppet måste vara ett tal.' }]);
});

test('(E4-8) ett svar som inte är månader med utgifter känns igen', () => {
  assert.equal(isExpenseMonths(manader(1)), true);
  const [forsta, andra] = manader(1);
  for (const fel of [undefined, {}, [], [null], new Array(2), [forsta, , andra], [andra, forsta], [forsta, forsta],
    [{ month: '2026-13', expenseOre: 1 }], [{ month: NU, expenseOre: -1 }], [{ month: NU, expenseOre: '1' }], [{ month: NU }]]) {
    assert.equal(isExpenseMonths(fel), false, JSON.stringify(fel));
    assert.throws(() => expenseAverage(fel, NU), { name: 'RangeError', message: 'expenseAverage kräver validerad indata.' });
  }
  assert.throws(() => expenseAverage(manader(1), '2026-12-01'), RangeError);
});
