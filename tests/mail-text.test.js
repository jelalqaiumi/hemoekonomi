import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isEmptyMonth, reminderText, reportText } from '../src/core/mail-text.js';

// (UT9) ARKITEKTUR.md, "Etapp 5.7", "Mejlen".

const LINKS = Object.freeze({ baseUrl: 'https://exempel.test', unsubscribeKey: 'nyckel' });
const bill = (number) => ({ name: `Räkning ${number}`, amountOre: 100 * number, dueDate: '2026-12-22' });

function footer(subject) {
  return [
    'Öppna appen: https://exempel.test/app',
    '',
    `Du får mejlet eftersom du har slagit på ${subject}. Stäng av alla sådana mejl: https://exempel.test/app#avregistrera=nyckel`
  ];
}

test('(UT9) påminnelsen har räkningarna i sin ordning och sedan bindningstiderna på datum', () => {
  const bindings = [{ name: 'Bredband', bindingUntil: '2027-01-15' }, { name: 'Mobil', bindingUntil: '2026-12-31' }, { name: 'Avtal', bindingUntil: '2027-01-15' }];
  const text = reminderText({
    bills: [{ name: 'Ö-el', amountOre: 123456, dueDate: '2026-12-22' }, { name: 'Hyra', amountOre: 1, dueDate: '2026-12-21' }],
    bindings,
    ...LINKS
  });
  assert.deepEqual(text.split('\n'), [
    'Det här närmar sig:',
    '',
    'Ö-el: 1\u00a0234,56\u00a0kr, förfaller 2026-12-22',
    'Hyra: 0,01\u00a0kr, förfaller 2026-12-21',
    'Mobil: bindningstiden går ut 2026-12-31',
    'Bredband: bindningstiden går ut 2027-01-15',
    'Avtal: bindningstiden går ut 2027-01-15',
    '',
    ...footer('påminnelser')
  ]);
  assert.deepEqual(bindings.map(({ name }) => name), ['Bredband', 'Mobil', 'Avtal'], 'listan ändrades');
});

test('(UT9) högst 20 rader, och resten som ett antal', () => {
  const lines = (count, bindings = []) => reminderText({ bills: Array.from({ length: count }, (_, i) => bill(i + 1)), bindings, ...LINKS }).split('\n').slice(2, -4);
  const twenty = lines(20);
  assert.equal(twenty.length, 20);
  assert.equal(twenty[19], 'Räkning 20: 20,00\u00a0kr, förfaller 2026-12-22');
  assert.deepEqual(lines(21), [...twenty, 'Och 1 till i appen.']);
  assert.deepEqual(lines(20, [{ name: 'Mobil', bindingUntil: '2026-12-31' }, { name: 'Avtal', bindingUntil: '2026-12-31' }]), [...twenty, 'Och 2 till i appen.']);
});

function report(leftOre, earlierLeftOre, { totals = {}, earlierTotals = {}, month = '2026-11', earlierMonth = '2026-10' } = {}) {
  return reportText({
    month,
    totals: { incomeOre: 900000, expenseOre: 500000, savingOre: 80000, leftOre, ...totals },
    earlierMonth,
    earlierTotals: { incomeOre: 100, expenseOre: 0, savingOre: 0, leftOre: earlierLeftOre, ...earlierTotals },
    ...LINKS
  });
}

test('(UT9) rapporten har meningen, summorna och länkarna', () => {
  assert.deepEqual(report(320000, 240000).split('\n'), [
    'I november blev 3\u00a0200,00\u00a0kr över. Det är 800,00\u00a0kr mer än i oktober.',
    '',
    'Inkomster: 9\u00a0000,00\u00a0kr',
    'Utgifter: 5\u00a0000,00\u00a0kr',
    'Sparande: 800,00\u00a0kr',
    '',
    ...footer('månadsrapporten')
  ]);
});

test('(UT9) meningen om det som blev över och jämförelsen, rad för rad', () => {
  const first = (...args) => report(...args).split('\n')[0];
  assert.equal(first(1, 0), 'I november blev 0,01\u00a0kr över. Det är 0,01\u00a0kr mer än i oktober.');
  assert.equal(first(0, 0), 'I november gick det jämnt ut. Det är lika mycket som i oktober.');
  assert.equal(first(-12300, 10000), 'I november fattades 123,00\u00a0kr. Det är 223,00\u00a0kr mindre än i oktober.');
  assert.equal(first(500, 500, { month: '2027-01', earlierMonth: '2026-12' }), 'I januari blev 5,00\u00a0kr över. Det är lika mycket som i december.');
  const empty = { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 };
  assert.equal(first(500, 0, { earlierTotals: empty }), 'I november blev 5,00\u00a0kr över.');
  for (const field of ['incomeOre', 'expenseOre', 'savingOre']) {
    assert.equal(first(500, 500, { earlierTotals: { ...empty, leftOre: 500, [field]: 1 } }), 'I november blev 5,00\u00a0kr över. Det är lika mycket som i oktober.', field);
    assert.equal(isEmptyMonth({ ...empty, [field]: 1 }), false, field);
  }
  assert.equal(isEmptyMonth(empty), true);
});
