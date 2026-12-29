import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contractsFromVersions, priceChange, priceChangeText, yearlyAmountOre } from '../src/core/contract.js';

// (BT4) ARKITEKTUR.md, "5.4 Bindningstid och prishistorik".

const MÅNAD = '2026-12';
const version = (seriesId, fromMonth, ändringar = {}) => ({
  seriesId, kind: 'expense', name: 'Elavtalet', category: 'electricity', amountOre: 100000, interval: 'monthly',
  fromMonth, toMonth: null, bindingUntil: null, ...ändringar
});
const pris = (fromMonth, amountOre, interval = 'monthly') => ({ fromMonth, amountOre, interval });

test('(BT4) yearlyAmountOre räknar per år och kastar för fel belopp och intervall', () => {
  assert.deepEqual(
    ['monthly', 'quarterly', 'semiannual', 'yearly'].map((interval) => yearlyAmountOre(12345, interval)),
    [148140, 49380, 24690, 12345]
  );
  for (const [amountOre, interval] of [[0, 'monthly'], [-1, 'monthly'], [1.5, 'monthly'], ['1', 'monthly'], [1, 'weekly'], [1, undefined], [Number.MAX_SAFE_INTEGER, 'monthly']]) {
    assert.throws(() => yearlyAmountOre(amountOre, interval), RangeError, `${amountOre} ${interval}`);
  }
});

test('(BT4) facit: priset gick upp 18,0 procent', () => {
  const ändring = priceChange([pris('2025-01', 100000), pris('2026-12', 118000)], MÅNAD);
  assert.deepEqual(ändring, { direction: 'up', tenths: 180, sinceMonth: '2025-01' });
  assert.equal(priceChangeText('Elavtalet', ändring), 'Elavtalet har gått upp 18,0\u00a0% sedan januari 2025.');
});

test('(BT4) priceChange jämför årspriset och räknar inte in kommande priser', () => {
  for (const [namn, historik, facit] of [
    ['ner', [pris('2025-01', 118000), pris('2026-12', 100000)], { direction: 'down', tenths: 153, sinceMonth: '2025-01' }],
    ['lika efter en omväg', [pris('2025-01', 100), pris('2025-05', 200), pris('2026-01', 100)], { direction: 'same', tenths: 0, sinceMonth: '2025-01' }],
    ['samma belopp per kvartal', [pris('2025-01', 30000), pris('2025-05', 30000, 'quarterly')], { direction: 'down', tenths: 667, sinceMonth: '2025-01' }],
    ['samma årspris', [pris('2025-01', 10000), pris('2025-05', 30000, 'quarterly')], { direction: 'same', tenths: 0, sinceMonth: '2025-01' }],
    ['kommande', [pris('2025-01', 100), pris('2026-12', 110), pris('2027-01', 900)], { direction: 'up', tenths: 100, sinceMonth: '2025-01' }]
  ]) {
    assert.deepEqual(priceChange(historik, MÅNAD), facit, namn);
  }
  assert.throws(() => priceChange([pris('2027-01', 100)], MÅNAD), RangeError);
  assert.equal(priceChangeText('Elen', { direction: 'down', tenths: 5, sinceMonth: '2026-02' }), 'Elen har gått ner 0,5\u00a0% sedan februari 2026.');
  assert.equal(priceChangeText('Elen', { direction: 'same', tenths: 0, sinceMonth: '2026-02' }), 'Elen kostar lika mycket som i februari 2026.');
});

test('(BT4) contractsFromVersions tar serierna som gäller i månaden, med versionen som gäller då', () => {
  const versioner = [
    version('avslutad', '2026-01', { toMonth: '2026-11', name: 'A' }),
    version('slutar nu', '2026-01', { toMonth: '2026-12', name: 'B' }),
    version('inte börjat', '2027-01', { name: 'C' }),
    version('börjar nu', '2026-12', { name: 'D', kind: 'saving', category: 'buffer' }),
    // Versionerna i fel ordning, med en kommande.
    version('el', '2027-03', { name: 'E kommande', amountOre: 130000, toMonth: '2028-02' }),
    version('el', '2026-06', { name: 'E nu', amountOre: 118000, toMonth: '2027-02', bindingUntil: '2027-05-31' }),
    version('el', '2025-01', { name: 'E förr', toMonth: '2026-05', bindingUntil: '2026-01-31' })
  ];
  const före = structuredClone(versioner);
  const avtal = contractsFromVersions(versioner, MÅNAD);
  assert.deepEqual(versioner, före, 'indata ändrades');
  assert.deepEqual(avtal.map(({ seriesId, endMonth }) => [seriesId, endMonth]), [['slutar nu', '2026-12'], ['börjar nu', null], ['el', '2028-02']]);
  assert.deepEqual(avtal[2], {
    seriesId: 'el', kind: 'expense', name: 'E nu', category: 'electricity', amountOre: 118000, interval: 'monthly',
    endMonth: '2028-02', bindingUntil: '2027-05-31',
    history: [pris('2025-01', 100000), pris('2026-06', 118000), pris('2027-03', 130000)]
  });
});

test('(BT4) versioner i följd med samma belopp och intervall slås ihop till den första', () => {
  const historik = (...rader) => contractsFromVersions(
    rader.map(([fromMonth, amountOre, interval], i) => version('s', fromMonth, { amountOre, interval, toMonth: i === rader.length - 1 ? null : '2025-12' })),
    MÅNAD
  )[0].history;
  assert.deepEqual(
    historik(['2025-01', 100, 'monthly'], ['2025-03', 100, 'monthly'], ['2025-05', 100, 'yearly'], ['2025-07', 200, 'yearly'], ['2025-09', 100, 'yearly'], ['2025-11', 100, 'yearly']),
    [pris('2025-01', 100), pris('2025-05', 100, 'yearly'), pris('2025-07', 200, 'yearly'), pris('2025-09', 100, 'yearly')]
  );
});

test('(BT4) ordningen är namnen på svenska, och serien för lika namn', () => {
  const avtal = contractsFromVersions(
    [['1', 'Östgöta'], ['2', 'Zon'], ['4', 'Bredband'], ['3', 'Bredband'], ['5', 'Åka']].map(([id, name]) => version(id, '2026-01', { name })),
    MÅNAD
  );
  assert.deepEqual(avtal.map(({ seriesId }) => seriesId), ['3', '4', '2', '5', '1']);
});

test('(BT4) contractsFromVersions kastar för fel lista och fel månad', () => {
  assert.throws(() => contractsFromVersions(null, MÅNAD), RangeError);
  assert.throws(() => contractsFromVersions([], '2026-13'), RangeError);
});
