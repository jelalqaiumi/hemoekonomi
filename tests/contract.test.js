import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SUBSCRIPTION_CATEGORIES,
  cancelText,
  contractsFromVersions,
  needsUsageAnswer,
  priceChange,
  priceChangeText,
  remainingOre,
  sameQuarter,
  savedOre,
  subscriptionTotals,
  whatIfTotals,
  yearlyAmountOre
} from '../src/core/contract.js';

// (BT4) ARKITEKTUR.md, "5.4 Bindningstid och prishistorik".

const MÅNAD = '2026-12';
const IDAG = '2026-12-29';
const version = (seriesId, fromMonth, ändringar = {}) => ({
  seriesId, kind: 'expense', name: 'Elavtalet', category: 'electricity', amountOre: 100000, interval: 'monthly',
  fromMonth, toMonth: null, bindingUntil: null, startDate: '2025-01-01', isBill: false, ...ändringar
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
    endMonth: '2028-02', bindingUntil: '2027-05-31', startDate: '2025-01-01', isBill: false,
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

// (AB1) "5.5a Abonnemang".
const abonnemang = (amountOre, interval = 'yearly', ändringar = {}) => ({ kind: 'expense', category: 'subscription', amountOre, interval, endMonth: null, ...ändringar });

test('(AB1) facit: månaden räknas ur årssumman och inte ur avrundade rader', () => {
  // 7 öre om året är 1 öre i månaden avrundat, tre rader är 21 öre och 2 öre i månaden.
  assert.deepEqual(subscriptionTotals([abonnemang(7), abonnemang(7), abonnemang(7)], IDAG), { yearOre: 21, monthOre: 2 });
  assert.deepEqual(subscriptionTotals([abonnemang(12900, 'monthly'), abonnemang(99900)], IDAG), { yearOre: 254700, monthOre: 21225 });
  assert.deepEqual(subscriptionTotals([], IDAG), { yearOre: 0, monthOre: 0 });
});

test('(AB1) bara utgifter i de tre kategorierna räknas', () => {
  assert.deepEqual(SUBSCRIPTION_CATEGORIES, ['subscription', 'mobile', 'internet']);
  assert.deepEqual(subscriptionTotals([
    abonnemang(100), abonnemang(1000, 'yearly', { category: 'mobile' }), abonnemang(10000, 'yearly', { category: 'internet' }),
    abonnemang(5, 'yearly', { category: 'electricity' }), abonnemang(3, 'yearly', { kind: 'income' }), abonnemang(3, 'yearly', { kind: 'saving' })
  ], IDAG).yearOre, 11100);
});

test('(AB1) cancelText för varje läge, med i dag som sista dagen', () => {
  assert.equal(cancelText('2026-12-30', '2026-12-29'), 'Bunden till 2026-12-30. Kan sägas upp så att det slutar då.');
  assert.equal(cancelText('2026-12-29', '2026-12-29'), 'Bunden till 2026-12-29. Kan sägas upp så att det slutar då.');
  assert.equal(cancelText('2026-12-28', '2026-12-29'), 'Bindningstiden gick ut 2026-12-28. Kan sägas upp nu.');
  assert.equal(cancelText(null, '2026-12-29'), 'Ingen bindningstid ifylld. Kan sägas upp nu om avtalet inte är bundet.');
});

test('(AB1) sameQuarter jämför kalenderkvartal, med år', () => {
  for (const [a, b, facit] of [
    ['2026-01-01', '2026-03-31', true], ['2026-03-31', '2026-04-01', false], ['2026-10-01', '2026-12-31', true],
    ['2026-12-31', '2027-01-01', false], ['2025-11-01', '2026-11-01', false], ['2026-04-01', '2026-06-30', true], ['2026-09-30', '2026-07-01', true]
  ]) {
    assert.equal(sameQuarter(a, b), facit, `${a} ${b}`);
    assert.equal(sameQuarter(b, a), facit, `${b} ${a}`);
  }
});

test('(AB1) needsUsageAnswer frågar en gång per kvartal, för serier som började före kvartalet', () => {
  const serie = (fromMonth, answeredOn = null, used = true) => ({ history: [pris(fromMonth, 100), pris('2026-12', 200)], usage: answeredOn === null ? null : { used, answeredOn } });
  for (const [namn, contract, today, facit] of [
    ['aldrig svarat', serie('2026-09'), '2026-12-29', true],
    ['började samma kvartal', serie('2026-10'), '2026-12-29', false],
    ['svar i kvartalet', serie('2026-01', '2026-10-01'), '2026-12-29', false],
    ['nej i kvartalet', serie('2026-01', '2026-10-01', false), '2026-12-29', false],
    ['svar förra kvartalet', serie('2026-01', '2026-09-30'), '2026-12-29', true],
    ['svar samma kvartal förra året', serie('2025-01', '2025-12-29'), '2026-12-29', true],
    ['första dagen i kvartalet', serie('2026-12', '2026-12-31'), '2027-01-01', true]
  ]) {
    assert.equal(needsUsageAnswer(contract, today), facit, namn);
  }
});

// (TO1) "5.5b Tänk om".
const post = (seriesId, kind, amountOre, interval = 'monthly') => ({ seriesId, kind, amountOre, interval, endMonth: null });

test('(TO1) facit: det som blir kvar och skillnaden mot i dag', () => {
  const poster = [post('lön', 'income', 3000000), post('hyra', 'expense', 1000000), post('tv', 'expense', 99900, 'yearly'), post('spar', 'saving', 50000, 'quarterly')];
  assert.deepEqual(whatIfTotals(poster, [], IDAG), {
    yearOre: 23700100, monthOre: 1975008, fiveYearsOre: 118500500, changeYearOre: 0, changeMonthOre: 0, changeFiveYearsOre: 0
  });
  assert.deepEqual(whatIfTotals(poster, new Set(['tv', 'spar', 'okänd']), IDAG), {
    yearOre: 24000000, monthOre: 2000000, fiveYearsOre: 120000000, changeYearOre: 299900, changeMonthOre: 24992, changeFiveYearsOre: 1499500
  });
});

test('(TO1) minus kvar, allt av, avrundning av minusbelopp och aldrig -0', () => {
  const poster = [post('lön', 'income', 100, 'yearly'), post('hyra', 'expense', 118, 'yearly')];
  // -18/12 = -1,5 avrundas uppåt till -1, och 118/12 = 9,83 till 10.
  assert.deepEqual(whatIfTotals(poster, [], IDAG), { yearOre: -18, monthOre: -1, fiveYearsOre: -90, changeYearOre: 0, changeMonthOre: 0, changeFiveYearsOre: 0 });
  assert.deepEqual(whatIfTotals(poster, ['hyra'], IDAG), { yearOre: 100, monthOre: 8, fiveYearsOre: 500, changeYearOre: 118, changeMonthOre: 10, changeFiveYearsOre: 590 });
  for (const [namn, contracts, off] of [
    ['allt av', poster, ['lön', 'hyra']], ['inga poster', [], []], ['några ören i minus', [post('a', 'expense', 1, 'yearly')], []], ['samma tillbaka', [post('a', 'expense', 1, 'yearly')], ['a']]
  ]) {
    for (const [fält, värde] of Object.entries(whatIfTotals(contracts, off, IDAG))) {
      assert.equal(Object.is(värde, -0), false, `${namn}: ${fält}`);
    }
  }
  assert.deepEqual(whatIfTotals(poster, ['lön', 'hyra'], IDAG), { yearOre: 0, monthOre: 0, fiveYearsOre: 0, changeYearOre: 18, changeMonthOre: 2, changeFiveYearsOre: 90 });
});

// (AB5) Poster med slutmånad, "Poster med slutmånad" i 5.5a.
const slutar = (endMonth, ändringar = {}) => ({
  seriesId: 's', kind: 'expense', category: 'subscription', amountOre: 11900, interval: 'monthly', startDate: '2026-01-15', isBill: false, bindingUntil: null, endMonth, ...ändringar
});

test('(AB5) facit: 119 kr i månaden som slutar i dagens månad är 119 kr per år, inte 1 428', () => {
  assert.equal(remainingOre(slutar('2026-12'), IDAG, 12), 11900);
  assert.equal(remainingOre(slutar(null), IDAG, 12), 142800);
  assert.deepEqual(subscriptionTotals([slutar('2026-12')], IDAG), { yearOre: 11900, monthOre: 992 });
});

test('(AB5) betalningarna räknas till och med slutmånaden, högst tolv månader fram', () => {
  for (const [namn, contract, antal] of [
    ['tre månader kvar', slutar('2027-02'), 3], ['elva efter dagens', slutar('2027-11'), 12], ['efter fönstret', slutar('2030-01'), 12],
    ['kvartal', slutar('2027-07', { interval: 'quarterly' }), 3], ['kvartal utan betalning kvar', slutar('2026-12', { interval: 'quarterly' }), 0],
    ['år', slutar('2027-01', { interval: 'yearly' }), 1], ['halvår', slutar('2027-06', { interval: 'semiannual' }), 1],
    ['räkning som har förfallit', slutar('2027-02', { isBill: true }), 2], ['räkning i dag', slutar('2026-12', { isBill: true, startDate: '2026-01-29' }), 1],
    ['räkning i går', slutar('2026-12', { isBill: true, startDate: '2026-01-28' }), 0], ['räkning den 31', slutar('2026-12', { isBill: true, startDate: '2026-01-31' }), 1],
    ['räkning efter fönstret', slutar('2030-01', { isBill: true }), 12]
  ]) {
    assert.equal(remainingOre(contract, IDAG, 12), antal * 11900, namn);
  }
});

test('(AB5) besparingen är betalningarna efter den tidigaste uppsägningen, och 0 när posten redan är uppsagd', () => {
  for (const [namn, contract, antal] of [
    ['utan slut', slutar(null), 12], ['slutar i dagens månad', slutar('2026-12'), 0], ['två månader till', slutar('2027-02'), 2], ['långt fram', slutar('2030-01'), 12],
    ['bunden längre än slutet', slutar('2027-02', { bindingUntil: '2027-02-10' }), 0], ['bunden till januari', slutar('2027-04', { bindingUntil: '2027-01-31' }), 3],
    ['bindningen har gått ut', slutar('2027-02', { bindingUntil: '2026-12-28' }), 2]
  ]) {
    assert.equal(savedOre(contract, IDAG), antal * 11900, namn);
  }
});

test('(AB5) Tänk om räknar inte längre än till slutmånaden, också på fem år', () => {
  const poster = [post('lön', 'income', 100000), slutar('2028-01', { seriesId: 'tv' })];
  assert.deepEqual(whatIfTotals(poster, [], IDAG), {
    yearOre: 1200000 - 142800, monthOre: 88100, fiveYearsOre: 6000000 - 14 * 11900, changeYearOre: 0, changeMonthOre: 0, changeFiveYearsOre: 0
  });
  const av = whatIfTotals(poster, ['tv'], IDAG);
  assert.deepEqual([av.changeYearOre, av.changeFiveYearsOre], [142800, 14 * 11900]);
});
