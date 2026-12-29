import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isValidIsoDate } from '../src/core/dates.js';
import { MUNICIPALITY_TAX, taxTableFor } from '../src/core/municipalities.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-2).

const [AR_2027] = MUNICIPALITY_TAX;
const summa = (namn) => AR_2027.rows.find(([, name]) => name === namn)[2];

test('(E4-2) 290 kommuner för 2027, med unika koder och namn, och källan', () => {
  assert.equal(MUNICIPALITY_TAX.length, 1);
  assert.equal(AR_2027.year, 2027);
  assert.equal(AR_2027.source, 'Skatteverket');
  assert.equal(AR_2027.page, 'Kommunala skattesatser 2027');
  assert.match(AR_2027.url, /^https:\/\/www\.skatteverket\.se\/\S+\.xlsx$/);
  assert.equal(isValidIsoDate(AR_2027.checked), true);
  assert.equal(AR_2027.rows.length, 290);
  assert.equal(new Set(AR_2027.rows.map(([code]) => code)).size, 290);
  assert.equal(new Set(AR_2027.rows.map(([, name]) => name)).size, 290);
  assert.equal(Object.isFrozen(MUNICIPALITY_TAX) && Object.isFrozen(AR_2027) && Object.isFrozen(AR_2027.rows), true);
  for (const row of AR_2027.rows) {
    assert.equal(Object.isFrozen(row) && row.length === 3, true);
    assert.match(row[0], /^\d{4}$/);
    assert.match(row[1], /^\p{Lu}\p{Ll}+([ -]\p{Lu}\p{Ll}+)*$/u);
    assert.equal(Number.isInteger(row[2]) && row[2] >= 29173 && row[2] <= 35943, true, row[1]);
  }
});

test('(E4-2) kända skattesatser stämmer', () => {
  assert.deepEqual(
    ['Stockholm', 'Tranås', 'Gotland', 'Österåker', 'Dorotea', 'Heby', 'Oskarshamn', 'Vingåker'].map(summa),
    [30580, 34055, 33893, 29173, 35943, 34503, 34503, 34493]
  );
  // Summan av alla rader i Skatteverkets fil, så att en ändrad sats upptäcks.
  assert.equal(AR_2027.rows.reduce((sum, [, , rate]) => sum + rate, 0), 9749109);
});

test('(E4-2) skattetabellen är närmaste högre krontal när öretalet är över femtio, annars det lägre', () => {
  assert.deepEqual([34000, 34500, 34501, 34999, 35000].map(taxTableFor), [34, 34, 35, 35, 35]);
  assert.deepEqual(['Heby', 'Oskarshamn', 'Vingåker', 'Stockholm'].map((namn) => taxTableFor(summa(namn))), [35, 35, 34, 31]);
  for (const fel of [-1, 34.5, 100001, '34500', undefined]) {
    assert.throws(() => taxTableFor(fel), { name: 'RangeError', message: 'taxTableFor kräver validerad indata.' });
  }
});
