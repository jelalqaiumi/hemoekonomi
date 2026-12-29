import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chooseEncoding, etagOf, matchesEtag } from '../src/server/respond.js';

// ARKITEKTUR.md, "Etapp 2, paket 2.2", (E2-3).
test('(E2-3) chooseEncoding: br före gzip, bara för ett namn som står i huvudet', () => {
  for (const [header, expected] of [
    [undefined, null],
    ['', null],
    ['gzip', 'gzip'],
    ['br', 'br'],
    ['gzip, deflate, br', 'br'],
    ['gzip, deflate, br, zstd', 'br'],
    ['br;q=0, gzip', 'gzip'],
    ['gzip;q=0', null],
    ['gzip; q=0.000, br ; q=0.0', null],
    ['gzip;q=0.5, br;q=0.01', 'br'],
    ['*', null],
    ['GZIP', 'gzip'],
    ['BR;Q=0, Gzip', 'gzip'],
    ['xbr', null],
    ['deflate, identity', null]
  ]) {
    assert.equal(chooseEncoding(header), expected, JSON.stringify(header));
  }
});

test('(E2-3) matchesEtag: svag jämförelse mot ett värde, en lista eller *', () => {
  const etag = etagOf('kroppen');
  assert.match(etag, /^W\/"[A-Za-z0-9_-]{43}"$/);
  assert.equal(etagOf(Buffer.from('kroppen')), etag);
  assert.notEqual(etagOf('kroppen.'), etag);
  for (const [header, expected] of [
    [etag, true],
    [etag.slice(2), true],
    [`"annat", ${etag}`, true],
    [`${etag},W/"annat"`, true],
    ['*', true],
    [etagOf('annat'), false],
    [etag.slice(3, -1), false],
    ['', false],
    [undefined, false]
  ]) {
    assert.equal(matchesEtag(header, etag), expected, JSON.stringify(header));
  }
});
