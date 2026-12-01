import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeName } from '../src/core/names.js';

// (KV15) i ARKITEKTUR.md del 13, spec delsteg 1: normalizeName med testfallen
// för sameBillName under "Räkningsflytten". Varje tecken som inte syns, och varje
// kombinerande tecken, står som escape.

const SAMMA = [
  ['El', ' el '],
  ['El', 'EL'],
  ['El', 'el'],
  ['E  l', 'e l'],
  ['Åkeri', 'åKERI'],
  ['ÄLG ÖST', 'älg öst'],
  ['El\tavtal', 'el avtal'],
  ['El\u00a0avtal', 'el avtal'],
  ['\u00c5', 'A\u030a'],
  ['Hyra \u00c5rsvis', ' hyra a\u030arsvis']
];

const OLIKA = [
  ['e l', 'el'],
  ['El', 'Elen'],
  ['\u00c5', 'A']
];

test('(KV15) normalizeName ger samma värde för varje par som räknas som samma namn', () => {
  for (const [a, b] of SAMMA) {
    assert.equal(normalizeName(a), normalizeName(b), JSON.stringify([a, b]));
  }
});

test('(KV15) normalizeName ger olika värden för varje par som är olika namn', () => {
  for (const [a, b] of OLIKA) {
    assert.notEqual(normalizeName(a), normalizeName(b), JSON.stringify([a, b]));
  }
});

test('(KV15) normalizeName slår ihop blanksteg inuti, trimmar och ger gemener', () => {
  assert.equal(normalizeName('  Mat   Ute '), 'mat ute');
});

test('(KV15) normalizeName kastar RangeError för allt som inte är en sträng', () => {
  for (const value of [undefined, null, 42, 1n, Symbol('x')]) {
    assert.throws(
      () => normalizeName(value),
      (error) => error instanceof RangeError && error.message === 'normalizeName kräver namnet som en sträng.',
      String(typeof value)
    );
  }
});
