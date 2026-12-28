import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CURRENCIES,
  RATE_MAX_AGE_DAYS,
  RATE_SOURCE,
  checkCurrencyAmount,
  conversionText,
  formatCurrency,
  fromSek,
  isExchangeRate,
  isOldRate,
  rateFromNumber,
  rateText,
  toSek
} from '../src/core/exchange.js';
import { formatSek } from '../src/core/money.js';

// Del 16 A, paket 2: kravlistan (A10) och (A11). Hårt blanksteg skrivs som
// escape, eftersom tecknet inte syns. Ingen klocka och ingen server läses.

const MAX_BELOPP = 999999999;
const MIN_KURS = 100;
const MAX_KURS = 4000000;
const SKRAP = [undefined, NaN, Infinity, -Infinity, null, 'x', 1n, Symbol('x'), {}, [], true];
const USD = Object.freeze({ currency: 'USD', rateE5: 1051086, date: '2026-12-23' });

function kastar(namn, anrop, etikett) {
  assert.throws(anrop, (error) => {
    assert.equal(error instanceof RangeError, true, `${etikett}: ${error}`);
    assert.equal(error.message, `${namn} kräver validerad indata.`, etikett);
    return true;
  }, etikett);
}

test('(A10) CURRENCIES och konstanterna ordagrant', () => {
  assert.equal(RATE_SOURCE, 'Sveriges riksbank');
  assert.equal(RATE_MAX_AGE_DAYS, 10);
  assert.deepEqual(CURRENCIES, [
    { code: 'USD', name: 'amerikanska dollar' },
    { code: 'EUR', name: 'euro' },
    { code: 'GBP', name: 'brittiska pund' },
    { code: 'NOK', name: 'norska kronor' },
    { code: 'DKK', name: 'danska kronor' },
    { code: 'CHF', name: 'schweiziska franc' },
    { code: 'PLN', name: 'polska zloty' },
    { code: 'CZK', name: 'tjeckiska kronor' },
    { code: 'HUF', name: 'ungerska forint' },
    { code: 'ISK', name: 'isländska kronor' },
    { code: 'TRY', name: 'turkiska lira' },
    { code: 'THB', name: 'thailändska baht' },
    { code: 'JPY', name: 'japanska yen' },
    { code: 'CNY', name: 'kinesiska yuan' },
    { code: 'AUD', name: 'australiska dollar' },
    { code: 'CAD', name: 'kanadensiska dollar' }
  ]);
  assert.equal(Object.isFrozen(CURRENCIES) && CURRENCIES.every((entry) => Object.isFrozen(entry)), true);
});

test('(A10) rateFromNumber: fem decimaler och gränserna 0,001 till 40 kr', () => {
  for (const [value, expected] of [
    [10.51086, 1051086], [0.0306, 3060], [0.001, 100], [0.00101, 101], [40, 4000000], [39.99999, 3999999], [1, 100000],
    [0.00099, null], [40.00001, null], [1.000001, null], [0, null], [-0, null], [-1, null], [-10.51086, null],
    [1e-9, null], [1e305, null], [Number.MAX_VALUE, null], ['10.51086', null]
  ]) {
    assert.equal(rateFromNumber(value), expected, String(value));
  }
  for (const raw of SKRAP) {
    assert.equal(rateFromNumber(raw), null, String(raw));
  }
  // Varje kurs med fem decimaler läses som sitt heltal, här vart 997:e.
  for (let rateE5 = MIN_KURS; rateE5 <= MAX_KURS; rateE5 += 997) {
    assert.equal(rateFromNumber(Number((rateE5 / 100000).toFixed(5))), rateE5);
  }
});

test('(A10) isExchangeRate: exakt tre fält med giltiga värden', () => {
  assert.equal(isExchangeRate(USD), true);
  for (const { code } of CURRENCIES) {
    assert.equal(isExchangeRate({ ...USD, currency: code }), true, code);
  }
  for (const rateE5 of [MIN_KURS, MAX_KURS]) {
    assert.equal(isExchangeRate({ ...USD, rateE5 }), true, String(rateE5));
  }
  const felaktiga = {
    currency: ['usd', 'SEK', 'IDR', 'constructor', ''],
    rateE5: [MIN_KURS - 1, MAX_KURS + 1, 1051086.5, '1051086', 0, -0],
    date: ['2026-02-30', '2026-12-23T00:00:00Z', '', 20261223]
  };
  for (const [field, varden] of Object.entries(felaktiga)) {
    for (const raw of [...varden, ...SKRAP]) {
      assert.equal(isExchangeRate({ ...USD, [field]: raw }), false, `${field}=${String(raw)}`);
    }
    const { [field]: _, ...utan } = USD;
    assert.equal(isExchangeRate(utan), false, `utan ${field}`);
  }
  assert.equal(isExchangeRate({ ...USD, extra: 1 }), false);
  for (const raw of [-0, new Date(0), ...SKRAP]) {
    assert.equal(isExchangeRate(raw), false, String(raw));
  }
});

test('(A11) fromSek och toSek mot facit och mot BigInt vid taken', () => {
  for (const [amount, rate, expected] of [[100000, 1051086, 9514], [1, 200000, 1], [1, 200001, 0]]) {
    assert.equal(fromSek(amount, rate), expected, `fromSek(${amount}, ${rate})`);
  }
  for (const [amount, rate, expected] of [[10000, 1051086, 105109], [1, 50000, 1], [1, 49999, 0]]) {
    assert.equal(toSek(amount, rate), expected, `toSek(${amount}, ${rate})`);
  }
  assert.doesNotThrow(() => fromSek(MAX_BELOPP, MIN_KURS), 'beloppstaket');
  const avrundad = (n, d) => Number((2n * n + d) / (2n * d));
  for (const amount of [0, -0, 1, 2, 123456789, MAX_BELOPP - 1, MAX_BELOPP]) {
    for (const rate of [MIN_KURS, 101, 3060, 1051086, MAX_KURS - 1, MAX_KURS]) {
      const etikett = `${amount} ${rate}`;
      assert.equal(Object.is(fromSek(amount, rate), avrundad(BigInt(amount) * 100000n, BigInt(rate))), true, etikett);
      assert.equal(Object.is(toSek(amount, rate), avrundad(BigInt(amount) * BigInt(rate), 100000n)), true, etikett);
    }
  }
  assert.equal(fromSek(MAX_BELOPP, MIN_KURS), 999999999000);
});

test('(A11) fromSek och toSek kastar utanför gränserna', () => {
  for (const [namn, rakna] of [['fromSek', fromSek], ['toSek', toSek]]) {
    for (const raw of [-1, 1.5, MAX_BELOPP + 1, ...SKRAP]) {
      kastar(namn, () => rakna(raw, 1051086), `belopp ${String(raw)}`);
    }
    for (const raw of [0, -0, MIN_KURS - 1, MAX_KURS + 1, 100.5, ...SKRAP]) {
      kastar(namn, () => rakna(100, raw), `kurs ${String(raw)}`);
    }
  }
});

test('(A11) checkCurrencyAmount: texterna från checkAmountSek utan kr sist', () => {
  for (const [raw, value] of [['1234,56', 123456], [1234.56, 123456], ['0,01', 1], ['9999999,99', MAX_BELOPP], [9999999.99, MAX_BELOPP]]) {
    assert.deepEqual(checkCurrencyAmount(raw), { value }, String(raw));
  }
  const tal = 'Beloppet måste vara ett tal.';
  const hjalp = 'Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000 eller 139,50.';
  const texter = [
    ['', tal], ['x', tal], ...SKRAP.map((raw) => [raw, tal]),
    ['12 000', hjalp], [formatSek(1200000), hjalp],
    ['0', 'Beloppet måste vara större än 0.'], [-0, 'Beloppet måste vara större än 0.'], ['-1', 'Beloppet måste vara större än 0.'],
    ['0,001', 'Beloppet får ha högst två decimaler.']
  ];
  for (const [raw, message] of texter) {
    assert.deepEqual(checkCurrencyAmount(raw), { message }, String(raw));
  }
  const tak = checkCurrencyAmount('10000000').message;
  assert.match(tak, /^Beloppet får vara högst 9.999.999,99\.$/);
  for (const { message } of [...texter.map(([raw]) => checkCurrencyAmount(raw)), { message: tak }]) {
    assert.doesNotMatch(message, /(0|99)\skr\./);
  }
});

test('(A11) formatCurrency: decimaler, avgränsare och den egna gränsen', () => {
  assert.doesNotThrow(() => formatCurrency(999999999000, 'ISK'), 'det största fromSek kan ge');
  for (const [hundredths, code, text] of [
    [123456, 'EUR', '1\u00a0234,56\u00a0EUR'],
    [0, 'USD', '0,00\u00a0USD'],
    [-0, 'USD', '0,00\u00a0USD'],
    [5, 'USD', '0,05\u00a0USD'],
    [99999, 'JPY', '999,99\u00a0JPY'],
    [100000, 'JPY', '1\u00a0000,00\u00a0JPY'],
    [999999999000, 'ISK', '9\u00a0999\u00a0999\u00a0990,00\u00a0ISK']
  ]) {
    assert.equal(formatCurrency(hundredths, code), text);
  }
  for (const raw of [999999999001, -1, 0.5, ...SKRAP]) {
    kastar('formatCurrency', () => formatCurrency(raw, 'USD'), String(raw));
  }
  for (const raw of ['SEK', 'usd', '', -0, ...SKRAP]) {
    kastar('formatCurrency', () => formatCurrency(100, raw), String(raw));
  }
});

test('(A11) conversionText i båda riktningarna', () => {
  assert.equal(conversionText(100000, USD, 'from-sek'), '1\u00a0000,00\u00a0kr är ungefär 95,14\u00a0USD');
  assert.equal(conversionText(10000, USD, 'to-sek'), '100,00\u00a0USD är ungefär 1\u00a0051,09\u00a0kr');
  assert.equal(conversionText(-0, USD, 'from-sek'), '0,00\u00a0kr är ungefär 0,00\u00a0USD');
  assert.equal(conversionText(-0, USD, 'to-sek'), '0,00\u00a0USD är ungefär 0,00\u00a0kr');
  const forint = conversionText(MAX_BELOPP, { ...USD, currency: 'HUF', rateE5: 3060 }, 'from-sek');
  assert.equal(forint.endsWith(' 326\u00a0797\u00a0385,29\u00a0HUF'), true, forint);
  assert.equal(
    conversionText(MAX_BELOPP, { ...USD, rateE5: MAX_KURS }, 'to-sek'),
    '9\u00a0999\u00a0999,99\u00a0USD är ungefär 399\u00a0999\u00a0999,60\u00a0kr'
  );
  for (const raw of [-1, 1.5, MAX_BELOPP + 1, ...SKRAP]) {
    kastar('conversionText', () => conversionText(raw, USD, 'to-sek'), String(raw));
  }
  for (const raw of [{ ...USD, rateE5: 99 }, -0, ...SKRAP]) {
    kastar('conversionText', () => conversionText(100, raw, 'from-sek'), String(raw));
  }
  for (const raw of ['FROM-SEK', '', -0, ...SKRAP]) {
    kastar('conversionText', () => conversionText(100, USD, raw), String(raw));
  }
});

test('(A11) rateText: minst två och högst fem decimaler, källan och datumet', () => {
  assert.equal(rateText(USD), '1 USD = 10,51086\u00a0kr. Källa: Sveriges riksbank, 23 december 2026.');
  for (const [rateE5, kurs] of [
    [1122350, '11,2235'], [750000, '7,50'], [1000000, '10,00'], [710000, '7,10'], [700100, '7,001'], [3060, '0,0306'], [100, '0,001'], [4000000, '40,00'], [100001, '1,00001']
  ]) {
    assert.equal(
      rateText({ currency: 'EUR', rateE5, date: '2027-01-04' }),
      `1 EUR = ${kurs}\u00a0kr. Källa: Sveriges riksbank, 4 januari 2027.`
    );
  }
  for (const raw of [{ ...USD, date: 'x' }, -0, ...SKRAP]) {
    kastar('rateText', () => rateText(raw), String(raw));
  }
});

test('(A11) isOldRate: tio dagar är inte gammalt, elva är det', () => {
  assert.equal(isOldRate('2026-12-23', '2026-12-23'), false);
  assert.equal(isOldRate('2026-12-23', '2027-01-02'), false);
  assert.equal(isOldRate('2026-12-23', '2027-01-03'), true);
  assert.equal(isOldRate('2026-12-24', '2026-12-23'), false);
  for (const raw of ['2026-02-30', '', -0, ...SKRAP]) {
    kastar('isOldRate', () => isOldRate(raw, '2026-12-23'), String(raw));
    kastar('isOldRate', () => isOldRate('2026-12-23', raw), String(raw));
  }
});
