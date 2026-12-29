import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ROTRUT_KEYS, rotRutPlan, validateRotRutDraft } from '../src/core/rotrut.js';
import { yearlyValues } from '../src/core/yearly-values.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-6).

const REGLER = yearlyValues(ROTRUT_KEYS, 2027);
const ROT_TAK = 'Rotavdraget är högst 50\u00a0000,00\u00a0kr per person och år.';
const TILLSAMMANS = 'Rot och rut är tillsammans högst 75\u00a0000,00\u00a0kr per person och år.';

const kr = (draft) => {
  const plan = rotRutPlan(validateRotRutDraft(draft, REGLER).value, REGLER);
  return ['deductionOre', 'fullDeductionOre', 'payOre', 'roomOre'].map((key) => plan[key] / 100);
};
const fel = (draft) => validateRotRutDraft({ kind: 'rot', laborSek: '1000', ...draft }, REGLER).errors.map(({ field, message }) => [field, message]);

test('(E4-6) avdraget, det hela avdraget, vad man betalar och utrymmet', () => {
  for (const [draft, ...vantat] of [
    [{ kind: 'rot', laborSek: '100000', otherSek: '20000' }, 30000, 30000, 90000, 50000],
    [{ kind: 'rot', laborSek: '200000' }, 50000, 60000, 150000, 50000],
    [{ kind: 'rut', laborSek: '200000' }, 75000, 100000, 125000, 75000],
    [{ kind: 'rot', laborSek: '100000', usedRotSek: '40000', usedRutSek: '30000' }, 5000, 30000, 95000, 5000],
    // Rottaket gäller inte rut, men det använda rotavdraget minskar det gemensamma utrymmet.
    [{ kind: 'rut', laborSek: '100000', usedRotSek: '50000', usedRutSek: '5000' }, 20000, 50000, 80000, 20000],
    [{ kind: 'rot', laborSek: '100000', usedRotSek: '45000' }, 5000, 30000, 95000, 5000]
  ]) {
    assert.deepEqual(kr(draft), vantat, JSON.stringify(draft));
  }
});

test('(E4-6) taken exakt och en krona över, och hela kronor nedåt', () => {
  assert.deepEqual(kr({ kind: 'rot', laborSek: '166666,67' }).slice(0, 2), [50000, 50000]);
  assert.deepEqual(kr({ kind: 'rot', laborSek: '166670' }).slice(0, 2), [50000, 50001]);
  assert.deepEqual(kr({ kind: 'rut', laborSek: '150000' }).slice(0, 2), [75000, 75000]);
  assert.deepEqual(kr({ kind: 'rut', laborSek: '150002' }).slice(0, 2), [75000, 75001]);
  assert.deepEqual(kr({ kind: 'rot', laborSek: '3,33' }), [0, 0, 3.33, 50000]);
  assert.deepEqual(kr({ kind: 'rot', laborSek: '3,34' }), [1, 1, 2.34, 50000]);
});

test('(E4-6) varje fel, och rot när avdraget inte är valt', () => {
  assert.deepEqual(validateRotRutDraft(undefined, REGLER).errors, [{ field: 'laborSek', message: 'Beloppet måste vara ett tal.' }]);
  assert.deepEqual(validateRotRutDraft({ kind: 'x', laborSek: 1 }, REGLER).value, { kind: 'rot', laborOre: 100, otherOre: 0, usedRotOre: 0, usedRutOre: 0 });
  for (const field of ['otherSek', 'usedRotSek', 'usedRutSek']) {
    assert.deepEqual(fel({ [field]: 'x' }), [[field, 'Beloppet måste vara ett tal.']]);
  }
  assert.equal(validateRotRutDraft({ laborSek: 1, usedRotSek: '50000', usedRutSek: '25000' }, REGLER).ok, true);
  assert.deepEqual(fel({ usedRotSek: '50000,01' }), [['usedRotSek', ROT_TAK]]);
  assert.deepEqual(fel({ usedRotSek: '50000', usedRutSek: '25000,01' }), [['usedRutSek', TILLSAMMANS]]);
  assert.deepEqual(fel({ usedRotSek: '50001', usedRutSek: '75000' }), [['usedRotSek', ROT_TAK]]);
  assert.deepEqual(fel({ usedRotSek: '50001', usedRutSek: '75001' }), [['usedRotSek', ROT_TAK], ['usedRutSek', TILLSAMMANS]]);
});

test('(E4-6) utrymmet blir aldrig negativt, och ovaliderad indata kastar', () => {
  const plan = (extra) => rotRutPlan({ kind: 'rot', laborOre: 100000, otherOre: 0, usedRotOre: 0, usedRutOre: 0, ...extra }, REGLER);
  // Taken kan sänkas ett år, så att det som redan har använts är mer än utrymmet.
  assert.deepEqual([plan({ usedRotOre: 6000000 }).roomOre, plan({ kind: 'rut', usedRotOre: 4000000, usedRutOre: 4000000 }).roomOre], [0, 0]);
  assert.equal(plan({ usedRotOre: 6000000 }).deductionOre, 0);
  for (const extra of [{ kind: 'x' }, { laborOre: 0 }, { otherOre: -1 }, { usedRotOre: 1.5 }, { usedRutOre: -1 }]) {
    assert.throws(() => plan(extra), { name: 'RangeError', message: 'rotRutPlan kräver validerad indata.' });
  }
  assert.throws(() => validateRotRutDraft({}), { name: 'RangeError', message: 'validateRotRutDraft kräver validerad indata.' });
});
