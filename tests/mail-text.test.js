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

test('(UT9) radbrytningar och styrtecken i ett namn blir ett blanksteg', () => {
  const name = 'El\r\n\r\nStäng\tav\u0000här\u2028nu\u2029\u0085!';
  const lines = reminderText({ bills: [{ ...bill(1), name }], bindings: [{ name, bindingUntil: '2026-12-31' }], ...LINKS }).split('\n');
  assert.deepEqual(lines.slice(2, 5), [
    'El Stäng av här nu !: 1,00\u00a0kr, förfaller 2026-12-22',
    'El Stäng av här nu !: bindningstiden går ut 2026-12-31',
    ''
  ]);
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
    'I november hade du 3\u00a0200,00\u00a0kr över. I oktober hade du 2\u00a0400,00\u00a0kr över.',
    '',
    'Inkomster: 9\u00a0000,00\u00a0kr',
    'Utgifter: 5\u00a0000,00\u00a0kr',
    'Sparande: 800,00\u00a0kr',
    '',
    ...footer('månadsrapporten')
  ]);
});

test('(UT9) månaden och månaden före i alla nio kombinationer av över, jämnt och under', () => {
  const first = (...args) => report(...args).split('\n')[0];
  for (const [leftOre, earlierLeftOre, expected] of [
    [50000, 10000, 'I november hade du 500,00\u00a0kr över. I oktober hade du 100,00\u00a0kr över.'],
    [50000, 0, 'I november hade du 500,00\u00a0kr över. I oktober gick det jämnt ut.'],
    [50000, -30000, 'I november hade du 500,00\u00a0kr över. I oktober fattades 300,00\u00a0kr.'],
    [0, 10000, 'I november gick det jämnt ut. I oktober hade du 100,00\u00a0kr över.'],
    [0, 0, 'I november gick det jämnt ut. I oktober gick det jämnt ut.'],
    [0, -30000, 'I november gick det jämnt ut. I oktober fattades 300,00\u00a0kr.'],
    [-12300, 10000, 'I november fattades 123,00\u00a0kr. I oktober hade du 100,00\u00a0kr över.'],
    [-12300, 0, 'I november fattades 123,00\u00a0kr. I oktober gick det jämnt ut.'],
    [-12300, -30000, 'I november fattades 123,00\u00a0kr. I oktober fattades 300,00\u00a0kr.']
  ]) {
    assert.equal(first(leftOre, earlierLeftOre), expected);
  }
  assert.equal(first(1, -1, { month: '2027-01', earlierMonth: '2026-12' }), 'I januari hade du 0,01\u00a0kr över. I december fattades 0,01\u00a0kr.');
  const empty = { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 };
  assert.equal(first(500, 0, { earlierTotals: empty }), 'I november hade du 5,00\u00a0kr över.');
  for (const field of ['incomeOre', 'expenseOre', 'savingOre']) {
    assert.equal(first(500, 500, { earlierTotals: { ...empty, leftOre: 500, [field]: 1 } }), 'I november hade du 5,00\u00a0kr över. I oktober hade du 5,00\u00a0kr över.', field);
    assert.equal(isEmptyMonth({ ...empty, [field]: 1 }), false, field);
  }
  assert.equal(isEmptyMonth(empty), true);
});
