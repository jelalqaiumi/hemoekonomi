import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isValidIsoDate } from '../src/core/dates.js';
import { MORTGAGE_KEYS } from '../src/core/mortgage.js';
import { ROTRUT_KEYS } from '../src/core/rotrut.js';
import { STUDENT_KEYS } from '../src/core/student-loan.js';
import { WAGE_KEYS } from '../src/core/wage.js';
import { YEARLY_VALUES, valuesYear, yearNoteText, yearSources, yearlyValues } from '../src/core/yearly-values.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-1).

const FALT = ['key', 'year', 'value', 'unit', 'source', 'page', 'url', 'checked'];

test('(E4-1) varje rad följer kraven på fälten, är fryst och finns en gång per år', () => {
  assert.equal(Object.isFrozen(YEARLY_VALUES), true);
  const nycklar = YEARLY_VALUES.map(({ key, year }) => `${key} ${year}`);
  assert.equal(new Set(nycklar).size, nycklar.length);
  for (const row of YEARLY_VALUES) {
    assert.equal(Object.isFrozen(row), true, row.key);
    assert.deepEqual(Object.keys(row).sort(), [...FALT].sort(), row.key);
    assert.match(row.key, /^[a-z0-9-]+$/);
    assert.equal(Number.isInteger(row.year) && row.year >= 2027, true, row.key);
    assert.equal(['ore', 'hundredths', 'thousandths', 'count'].includes(row.unit), true, row.key);
    assert.equal(row.source.length > 0 && row.page.length > 0, true, row.key);
    assert.match(row.url, /^https:\/\/www\.(skatteverket|riksdagen|csn)\.se\/\S+$/);
    assert.equal(isValidIsoDate(row.checked), true, row.key);
    if (typeof row.value === 'object') {
      assert.equal(Object.isFrozen(row.value), true, row.key);
    }
    for (const tal of typeof row.value === 'object' ? Object.values(row.value) : [row.value]) {
      assert.equal(Number.isSafeInteger(tal) && tal > 0, true, row.key);
    }
  }
});

test('(E4-1) värdena för 2027 är de som är lästa hos myndigheterna', () => {
  const varden = Object.fromEntries(YEARLY_VALUES.filter(({ year }) => year === 2027).map(({ key, value }) => [key, value]));
  assert.deepEqual(varden, {
    prisbasbelopp: 5960000,
    inkomstbasbelopp: 8660000,
    skiktgrans: 66030000,
    grundavdrag: {
      grans1: 9900, grans2: 27200, grans3: 31100, grans4: 78800, lagt: 4230, hogt: 7700, hogInkomst: 2930, okning: 2000, minskning: 1000
    },
    jobbskatteavdrag: { grans1: 9100, grans2: 32400, grans3: 80800, okning1: 3874, niva2: 18130, okning2: 2510, hogst: 30270 },
    skattesatser: {
      statlig: 2000, trossamfund: 116, pensionsavgift: 700, pensionstak: 80700, publicService: 100, publicServiceTak: 14200, forvarv: 75
    },
    forvarvsreduktion: { fran: 4000000, hogst: 150000 },
    bolaneregler: { tak: 9000, gransHog: 7000, gransLag: 5000, amorteringHog: 200, amorteringLag: 100 },
    ranteavdrag: { lag: 3000, hog: 2100 },
    'ranteavdrag-grans': 10000000,
    'rot-rut': { rot: 3000, rut: 5000 },
    'rot-rut-tak': { rot: 5000000, tillsammans: 7500000 },
    'studielan-ranta': 2002,
    'studielan-tid': { ar: 25, sistaAlder: 64 },
    'studielan-regler': { okning: 200, lagst: 1500 },
    'studielan-avgift': 15000
  });
});

const rad = (key, year, extra = {}) => ({ key, year, value: year, source: 'S', page: `Sida ${key}`, url: `https://x.se/${key}`, checked: '2026-01-02', ...extra });
const PROV = [rad('a', 2025), rad('b', 2025), rad('a', 2027), rad('a', 2028), rad('b', 2028), rad('a', 2030), rad('b', 2030)];

test('(E4-1) året är årets, annars det senaste tidigare, annars det tidigaste senare, och alla nycklar ska finnas', () => {
  for (const [keys, today, other, year] of [
    [['a', 'b'], '2028-06-01', null, 2028],
    [['a', 'b'], '2029-01-01', null, 2028],
    [['a', 'b'], '2027-12-31', null, 2025],
    [['a'], '2027-12-31', null, 2027],
    [['a', 'b'], '2024-12-31', null, 2025],
    [['a', 'b'], '2028-06-01', [2025, 2030], 2025],
    [['a', 'b'], '2028-06-01', [2030], 2030]
  ]) {
    assert.equal(valuesYear(keys, today, other, PROV), year, `${keys} ${today} ${other}`);
    assert.equal(valuesYear(keys, today, other, [...PROV].reverse()), year, `omvänd ordning, ${keys} ${today}`);
  }
  assert.throws(() => valuesYear(['a', 'c'], '2028-06-01', null, PROV), { name: 'RangeError', message: 'Inget år har alla årsvärden: a, c.' });
  assert.throws(() => valuesYear(['a'], '2028-06-01', [2026], PROV), RangeError);
  assert.throws(() => valuesYear(['a'], '2028', null, PROV), RangeError);
  for (const keys of [WAGE_KEYS, MORTGAGE_KEYS, ROTRUT_KEYS, STUDENT_KEYS]) {
    for (const today of ['2026-12-29', '2027-01-01', '2028-01-01']) {
      assert.equal(valuesYear(keys, today), 2027);
    }
  }
});

test('(E4-1) yearlyValues ger bara nycklarna för året och kastar när en saknas', () => {
  assert.deepEqual(yearlyValues(['b', 'a'], 2028, PROV), { b: 2028, a: 2028 });
  assert.throws(() => yearlyValues(['a', 'b'], 2027, PROV), { name: 'RangeError', message: 'Årsvärdet b saknas för 2027.' });
});

test('(E4-1) en källa per adress, i nycklarnas ordning', () => {
  const rows = [rad('a', 2027), rad('b', 2027), rad('c', 2027, { url: 'https://x.se/b' })];
  assert.deepEqual(yearSources(['c', 'a', 'b'], 2027, rows), [
    { source: 'S', page: 'Sida c', url: 'https://x.se/b', checked: '2026-01-02' },
    { source: 'S', page: 'Sida a', url: 'https://x.se/a', checked: '2026-01-02' }
  ]);
  assert.deepEqual(yearSources(STUDENT_KEYS, 2027).map(({ page }) => page), ['Belopp och procent 2027', 'Räntan på studielån 2027', 'Studiestödslagen']);
});

test('(E4-1) texten säger om värdena gäller i år, nästa år eller har passerat', () => {
  assert.equal(yearNoteText(2027, '2027-01-01'), 'Värdena gäller 2027.');
  assert.equal(yearNoteText(2027, '2026-12-31'), 'Värdena gäller från den 1 januari 2027.');
  assert.equal(
    yearNoteText(2027, '2028-01-01'),
    'Vi har inte lagt in värdena för 2028 ännu. Räknaren använder värdena för 2027, så svaret kan vara fel.'
  );
});
