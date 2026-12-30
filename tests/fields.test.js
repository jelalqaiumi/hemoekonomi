import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkHundredths, checkWhole } from '../src/core/fields.js';

// ARKITEKTUR.md, "Etapp 3", (E3-1). De flyttade kontrollerna prövas också av
// calc.test.js och exchange.test.js.

const DECIMALTAL = { maxHundredths: 200000, texts: { notNumber: 'inget tal', negative: 'negativt', tooLarge: 'för stort', decimals: 'decimaler' } };
const HELTAL = { min: 1, max: 50000, texts: { notWhole: 'inget heltal', tooFew: 'för få', tooMany: 'för många' } };
const SKRAP = [undefined, null, '', ' ', 'x', '1 000', '1,', '1e3', NaN, Infinity, -Infinity, 1n, Symbol('x'), true, [], {}, '1'.repeat(1000000)];

// assert.deepEqual skiljer -0 från 0.
function prova(kontroll, regler, rader) {
  for (const [raw, vantat] of rader) {
    const svar = kontroll(raw, regler);
    assert.deepEqual(svar, typeof vantat === 'string' ? { message: vantat } : { value: vantat }, `${typeof raw} ${String(raw).slice(0, 30)}`);
  }
}

test('(E3-1) checkHundredths på båda sidor om varje gräns, som text och som tal', () => {
  prova(checkHundredths, DECIMALTAL, [
    ...SKRAP.map((raw) => [raw, 'inget tal']),
    ['0', 0], [0, 0], ['-0', 0], [-0, 0], ['-0,00', 0],
    ['-1', 'negativt'], [-1, 'negativt'], ['-0,01', 'negativt'], [-0.01, 'negativt'],
    ['0,01', 1], [0.01, 1], ['1,25', 125], [1.25, 125], ['1.25', 125], [' 1,25 ', 125], ['1,250', 125],
    ['1,005', 'decimaler'], [1.005, 'decimaler'], ['1,250001', 'decimaler'], [1.250001, 'decimaler'],
    ['1999,99', 199999], [1999.99, 199999], ['2000', 200000], [2000, 200000],
    ['2000,01', 'för stort'], [2000.01, 'för stort'], ['2000,001', 'för stort'], [2000.001, 'för stort']
  ]);
});

test('(E3-1) checkWhole på båda sidor om varje gräns, som text och som tal', () => {
  prova(checkWhole, HELTAL, [
    ...SKRAP.map((raw) => [raw, 'inget heltal']),
    ['1,25', 'inget heltal'], [1.25, 'inget heltal'], ['1,0', 'inget heltal'], ['1,005', 'inget heltal'], [1.005, 'inget heltal'],
    ['-1', 'för få'], [-1, 'för få'], ['0', 'för få'], [0, 'för få'], ['-0', 'för få'], [-0, 'för få'],
    ['1', 1], [1, 1], [' 007 ', 7], ['50000', 50000], [50000, 50000], ['50001', 'för många'], [50001, 'för många']
  ]);
  prova(checkWhole, { ...HELTAL, min: 0 }, [['-0', 0], [-0, 0], ['0', 0], ['-1', 'för få']]);
});
