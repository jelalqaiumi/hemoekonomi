import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import {
  WAGE_KEYS,
  WAGE_MAX_ORE,
  WAGE_MAX_TABLE,
  WAGE_MIN_TABLE,
  monthlyDeduction,
  validateWageDraft,
  wageAfterTax
} from '../src/core/wage.js';
import { yearlyValues } from '../src/core/yearly-values.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-3) och (E4-4). Facit är uttaget ur
// Skatteverkets tabeller och aldrig uträknat med vår kod.

const FACIT = JSON.parse(fs.readFileSync(new URL('./helpers/skattetabell-2027.json', import.meta.url), 'utf8'));
const REGLER = yearlyValues(WAGE_KEYS, 2027);
const TEXTER = {
  tal: 'Beloppet måste vara ett tal.',
  hog: 'Räknaren klarar löner upp till 1\u00a0000\u00a0000 kr i månaden.',
  ingen: 'Välj din kommun, eller skriv din skattetabell.',
  heltal: 'Skattetabellen måste vara ett heltal, till exempel 33.',
  spann: 'Räknaren har skattetabell 29 till 42.'
};

test('(E4-3) avdraget är Skatteverkets i varje rad i facit, på båda sidor om raden', () => {
  assert.equal(FACIT.kronor.length, 93);
  for (const [table, from, to, deduction] of FACIT.kronor) {
    assert.equal(monthlyDeduction(from, table, REGLER), deduction, `tabell ${table}, ${from}`);
    assert.equal(monthlyDeduction(to, table, REGLER), deduction, `tabell ${table}, ${to}`);
  }
  assert.equal(FACIT.procent.length, 18);
  for (const [table, from, to, percent] of FACIT.procent) {
    for (const salary of [from, to]) {
      assert.equal(monthlyDeduction(salary, table, REGLER), Math.floor((salary * percent) / 100), `tabell ${table}, ${salary}`);
    }
  }
});

test('(E4-3) reglerna kommer utifrån: ett annat prisbasbelopp ger ett annat avdrag', () => {
  assert.equal(monthlyDeduction(35000, 33, REGLER), 7127);
  assert.notEqual(monthlyDeduction(35000, 33, { ...REGLER, prisbasbelopp: 6000000 }), 7127);
});

test('(E4-4) varje rad i feltabellen, i fältens ordning', () => {
  const fel = (draft) => validateWageDraft(draft).errors.map(({ field, message }) => [field, message]);
  assert.deepEqual([WAGE_MAX_ORE, WAGE_MIN_TABLE, WAGE_MAX_TABLE], [100000000, 29, 42]);
  for (const [raw, message] of [['x', TEXTER.tal], ['', TEXTER.tal], ['1000000,01', TEXTER.hog], [1000000.01, TEXTER.hog]]) {
    assert.deepEqual(fel({ salarySek: raw, municipality: '0180-31' }), [['salarySek', message]], String(raw));
  }
  for (const municipality of [undefined, '', '0180', '180-31', '0180-28', '0180-43', '0180-311', 31]) {
    assert.deepEqual(fel({ salarySek: '35000', municipality }), [['municipality', TEXTER.ingen]], String(municipality));
  }
  for (const [raw, message] of [
    ['x', TEXTER.heltal], ['33,5', TEXTER.heltal], [33.5, TEXTER.heltal], ['28', TEXTER.spann], [28, TEXTER.spann], ['43', TEXTER.spann]
  ]) {
    assert.deepEqual(fel({ salarySek: '35000', municipality: '0180-31', table: raw }), [['table', message]], String(raw));
  }
  assert.deepEqual(fel(undefined), [['salarySek', TEXTER.tal], ['municipality', TEXTER.ingen]]);
  assert.deepEqual(fel({ table: '1' }), [['salarySek', TEXTER.tal], ['table', TEXTER.spann]]);
});

test('(E4-4) kommunen ger tabellen, och en ifylld tabell går före den', () => {
  const varde = (draft) => validateWageDraft({ salarySek: '35000,50', ...draft });
  assert.deepEqual(varde({ municipality: '0331-35' }), { ok: true, value: { salaryOre: 3500050, table: 35 } });
  assert.deepEqual(varde({ municipality: '0331-35', table: ' ' }).value.table, 35);
  assert.deepEqual(varde({ municipality: '0331-35', table: '34' }).value.table, 34);
  assert.deepEqual(varde({ municipality: '', table: 42 }).value.table, 42);
  assert.deepEqual(validateWageDraft({ salarySek: '1000000', table: 29 }).value, { salaryOre: 100000000, table: 29 });
});

test('(E4-4) lönen efter skatt, skatten i procent och året', () => {
  const lon = (salaryOre, table) => wageAfterTax({ salaryOre, table }, REGLER);
  assert.deepEqual(lon(3500000, 33), { netOre: 2787300, taxOre: 712700, taxTenths: 204, yearNetOre: 33447600, yearTaxOre: 8552400 });
  for (const [salaryKr, table, taxKr] of [
    [62000, 34, 17206], [80000, 34, 26926], [80001, 34, 27200], [100000, 33, 37000], [2100, 33, 0], [2101, 33, 151]
  ]) {
    assert.equal(lon(salaryKr * 100, table).taxOre, taxKr * 100, `${salaryKr}`);
  }
  // Ören i lönen flyttar aldrig till nästa rad i tabellen.
  assert.deepEqual([lon(210099, 33).taxOre, lon(210099, 33).netOre], [0, 210099]);
  assert.deepEqual([lon(3500099, 33).taxOre, lon(1, 29).taxOre], [712700, 0]);
});

test('(E4-4) räknefunktionerna kastar för annat än validerad indata', () => {
  for (const [namn, anrop] of [
    ['monthlyDeduction', () => monthlyDeduction(-1, 33, REGLER)],
    ['monthlyDeduction', () => monthlyDeduction(1000001, 33, REGLER)],
    ['monthlyDeduction', () => monthlyDeduction(100, 28, REGLER)],
    ['monthlyDeduction', () => monthlyDeduction(100, 43, REGLER)],
    ['monthlyDeduction', () => monthlyDeduction(100, 33)],
    ['wageAfterTax', () => wageAfterTax({ salaryOre: 0, table: 33 }, REGLER)],
    ['wageAfterTax', () => wageAfterTax(null, REGLER)]
  ]) {
    assert.throws(anrop, { name: 'RangeError', message: `${namn} kräver validerad indata.` });
  }
});
