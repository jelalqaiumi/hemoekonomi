import assert from 'node:assert/strict';
import { test } from 'node:test';

import { STUDENT_KEYS, studentLoanPlan, validateStudentDraft } from '../src/core/student-loan.js';
import { yearlyValues } from '../src/core/yearly-values.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-7).

const REGLER = yearlyValues(STUDENT_KEYS, 2027);
const plan = (debtSek, age, regler = REGLER, firstYear = '', year = 2027) =>
  studentLoanPlan(validateStudentDraft({ debtSek, age, firstYear }, regler, year).value, regler);

test('(E4-7) specens exempel', () => {
  for (const [skuld, alder, yearOre, monthOre, years, kind] of [
    [207000, 51, 1508000, 126917, 14, 'normal'],
    [300000, 30, 1224000, 103250, 25, 'normal'],
    [100000, 30, 894000, 75750, 12, 'lowest'],
    [5000, 30, 500000, 42917, 1, 'all'],
    [207000, 64, 20700000, 1726250, 1, 'normal']
  ]) {
    assert.deepEqual(plan(skuld, alder), { yearOre, feeOre: 15000, monthOre, years, kind }, `${skuld} ${alder}`);
  }
});

test('(E4-7) samma belopp och år som CSN:s egen räknare 2026-12-29', () => {
  for (const [skuld, alder, perManad, years] of [
    [300000, 44, 1227, 21], [207000, 51, 1269, 14], [250000, 60, 4263, 5], [450000, 64, 37513, 1], [100000, 39, 758, 12],
    [20000, 60, 758, 3], [30000, 62, 863, 3], [5000, 39, 429, 1], [2000000, 39, 6814, 25], [207000, 64, 17263, 1]
  ]) {
    const { monthOre, years: ar } = plan(skuld, alder);
    assert.deepEqual([Math.round(monthOre / 100), ar], [perManad, years], `${skuld} ${alder}`);
  }
});

test('(E4-7) åren som redan är betalda dras av, men tiden slutar ändå vid 64', () => {
  assert.deepEqual([plan(300000, 33, REGLER, '2024').yearOre, plan(300000, 33, REGLER, '2024').years], [1391000, 22]);
  assert.deepEqual(['', '2027', '2026', 2023].map((forsta) => plan(5000000, 33, REGLER, forsta).years), [25, 25, 24, 21]);
  assert.equal(plan(5000000, 60, REGLER, '2023').years, 5);
  assert.equal(plan(5000000, 43, REGLER, '2023').years, 21);
  assert.equal(plan(5000000, 44, REGLER, '2023').years, 21);
  assert.equal(plan(5000000, 45, REGLER, '2023').years, 20);
  // Med ett enda år kvar är beloppet hela skulden, på öret.
  assert.equal(plan(123456.78, 48, REGLER, '2023', 2047).yearOre, 12345678);
  const slut = (year) => validateStudentDraft({ debtSek: 1000, age: 48, firstYear: 2023 }, REGLER, year);
  assert.equal(slut(2047).value.yearsLeft, 1);
  assert.deepEqual(slut(2048), {
    ok: false,
    errors: [{ field: 'left', message: 'Tiden att betala tillbaka är slut. Finns det skuld kvar ska den betalas året efter, så titta i ditt besked från CSN.' }]
  });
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
  const fel = (draft, regler = REGLER) => validateStudentDraft(draft, regler, 2027).errors.map(({ field, message }) => [field, message]);
  assert.deepEqual(fel(undefined), [['debtSek', 'Beloppet måste vara ett tal.'], ['age', 'Åldern måste vara ett heltal.']]);
  for (const [age, message] of [
    ['30,5', 'Åldern måste vara ett heltal.'], ['17', 'Räknaren gäller från 18 år.'], [17, 'Räknaren gäller från 18 år.'],
    ['65', 'Räknaren gäller till och med det år du fyller 64.']
  ]) {
    assert.deepEqual(fel({ debtSek: '1000', age }), [['age', message]], String(age));
  }
  for (const [firstYear, message] of [
    ['x', 'Året måste vara ett heltal, till exempel 2025.'], ['2022', 'Lån från 2022 började betalas tillbaka tidigast 2023.'],
    [2022, 'Lån från 2022 började betalas tillbaka tidigast 2023.'], ['2028', 'Skriv ett år till och med 2027.']
  ]) {
    assert.deepEqual(fel({ debtSek: '1000', age: 30, firstYear }), [['firstYear', message]], String(firstYear));
  }
  assert.deepEqual(validateStudentDraft({ debtSek: '1000,50', age: '18' }, REGLER, 2027).value, { debtOre: 100050, yearsLeft: 25 });
  assert.equal(validateStudentDraft({ debtSek: 1000, age: 64 }, REGLER, 2027).ok, true);
  assert.throws(() => validateStudentDraft({}, REGLER), { name: 'RangeError', message: 'validateStudentDraft kräver validerad indata.' });
  const senare = { ...REGLER, 'studielan-tid': { ar: 25, sistaAlder: 66 } };
  assert.deepEqual(fel({ debtSek: 1000, age: 67 }, senare), [['age', 'Räknaren gäller till och med det år du fyller 66.']]);
  for (const value of [null, { debtOre: 0, yearsLeft: 5 }, { debtOre: 1, yearsLeft: 0 }, { debtOre: 1, yearsLeft: 26 }]) {
    assert.throws(() => studentLoanPlan(value, REGLER), { name: 'RangeError', message: 'studentLoanPlan kräver validerad indata.' });
  }
});
