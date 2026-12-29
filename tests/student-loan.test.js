import assert from 'node:assert/strict';
import { test } from 'node:test';

import { STUDENT_KEYS, studentLoanPlan, validateStudentDraft } from '../src/core/student-loan.js';
import { yearlyValues } from '../src/core/yearly-values.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-7).

const REGLER = yearlyValues(STUDENT_KEYS, 2027);
const plan = (debtKr, age, regler = REGLER) => studentLoanPlan({ debtOre: Math.round(debtKr * 100), age }, regler);

test('(E4-7) specens exempel', () => {
  for (const [skuld, alder, yearOre, monthOre, years, kind] of [
    [207000, 51, 1508000, 126917, 14, 'normal'],
    [300000, 30, 1224000, 103250, 25, 'normal'],
    [100000, 30, 894000, 75750, null, 'lowest'],
    [5000, 30, 500000, 42917, 1, 'all'],
    [207000, 64, 21114000, 1760750, 1, 'normal']
  ]) {
    assert.deepEqual(plan(skuld, alder), { yearOre, feeOre: 15000, monthOre, years, kind }, `${skuld} ${alder}`);
  }
});

test('(E4-7) tiden är 25 år, eller till och med det år man fyller 64', () => {
  assert.deepEqual([18, 40, 41, 63, 64].map((age) => plan(5000000, age).years), [25, 25, 24, 2, 1]);
});

test('(E4-7) en skuld under det lägsta årsbeloppet betalas hel första året', () => {
  assert.deepEqual([plan(8939.99, 64).kind, plan(8939.99, 64).yearOre], ['all', 893999]);
  assert.deepEqual([plan(8940, 64).kind, plan(8940, 64).years], ['normal', 1]);
  assert.equal(plan(8940, 30).kind, 'lowest');
});

test('(E4-7) betalningar som ökar med 2 procent per år nollar skulden', () => {
  for (const [regler, skuld, alder] of [
    [REGLER, 300000, 30], [REGLER, 900000, 55],
    [{ ...REGLER, 'studielan-ranta': 2000 }, 300000, 30],
    [{ ...REGLER, 'studielan-ranta': 1000 }, 300000, 30],
    [{ ...REGLER, 'studielan-ranta': 4500 }, 300000, 45]
  ]) {
    const { yearOre, years } = plan(skuld, alder, regler);
    let kvar = skuld * 100;
    let betalning = yearOre;
    for (let ar = 0; ar < years; ar += 1) {
      kvar = kvar * (1 + regler['studielan-ranta'] / 100000) - betalning;
      betalning *= 1.02;
    }
    // Årsbeloppet är avrundat till tio kronor, alltså högst 500 öre fel per betalning.
    assert.ok(Math.abs(kvar) < 500 * years * 1.05 ** years, `${skuld}, ${regler['studielan-ranta']}: ${kvar} öre kvar`);
  }
});

test('(E4-7) varje fel, i fältens ordning, och åldern ur reglerna', () => {
  const fel = (draft, regler = REGLER) => validateStudentDraft(draft, regler).errors.map(({ field, message }) => [field, message]);
  assert.deepEqual(fel(undefined), [['debtSek', 'Beloppet måste vara ett tal.'], ['age', 'Åldern måste vara ett heltal.']]);
  for (const [age, message] of [
    ['30,5', 'Åldern måste vara ett heltal.'], ['17', 'Räknaren gäller från 18 år.'], [17, 'Räknaren gäller från 18 år.'],
    ['65', 'Räknaren gäller till och med det år du fyller 64.']
  ]) {
    assert.deepEqual(fel({ debtSek: '1000', age }), [['age', message]], String(age));
  }
  assert.deepEqual(validateStudentDraft({ debtSek: '1000,50', age: '18' }, REGLER).value, { debtOre: 100050, age: 18 });
  assert.equal(validateStudentDraft({ debtSek: 1000, age: 64 }, REGLER).ok, true);
  const senare = { ...REGLER, 'studielan-tid': { ar: 25, sistaAlder: 66 } };
  assert.deepEqual(fel({ debtSek: 1000, age: 67 }, senare), [['age', 'Räknaren gäller till och med det år du fyller 66.']]);
  for (const value of [null, { debtOre: 0, age: 30 }, { debtOre: 1, age: 17 }, { debtOre: 1, age: 65 }]) {
    assert.throws(() => studentLoanPlan(value, REGLER), { name: 'RangeError', message: 'studentLoanPlan kräver validerad indata.' });
  }
});
