import assert from 'node:assert/strict';
import { test } from 'node:test';

import { debtText, partnerShareOre, sharedSummary, validateSharedDraft } from '../src/core/shared.js';

// (GU2) och (GU3) ARKITEKTUR.md, "Etapp 6.6b", "Räkningen".

const kr = (text) => `${text.replace(/ /g, '\u00a0')}\u00a0kr`;
const entry = (mine, amountOre, shareOre, kind = 'expense') => ({ mine, kind, amountOre, partnerShareOre: shareOre });
const flipped = (entries) => entries.map((row) => ({ ...row, mine: !row.mine }));
const NOT_NUMBERS = Object.freeze([NaN, Infinity, -Infinity, -0, 0, -1, 1.5, '50', '', null, undefined, 1n, Symbol('x'), {}, []]);

test('(GU2) partnerns del avrundas nedåt, och delarna går jämnt ut för varje belopp och andel', () => {
  for (const [amount, percent, share] of [[100001, 50, 50000], [10000, 33, 3300], [10000, 100, 10000], [1, 99, 0], [999999999, 100, 999999999], [999999999, 99, 989999999], [101, 1, 1]]) {
    assert.equal(partnerShareOre(amount, percent), share, `${amount} ${percent}`);
  }
  for (let amount = 1; amount <= 1000; amount += 1) {
    for (let percent = 1; percent <= 100; percent += 1) {
      const share = partnerShareOre(amount, percent);
      assert.equal(BigInt(share), (BigInt(amount) * BigInt(percent)) / 100n);
      assert.equal(Object.is(share, -0), false);
    }
  }
});

test('(GU2) partnerShareOre avvisar allt som inte är ett belopp och en andel', () => {
  for (const value of NOT_NUMBERS) {
    assert.throws(() => partnerShareOre(value, 50), { name: 'RangeError', message: 'partnerShareOre kräver ett belopp i öre större än 0.' });
    assert.throws(() => partnerShareOre(100, value), { name: 'RangeError', message: 'partnerShareOre kräver en andel från 1 till 100.' });
  }
  assert.throws(() => partnerShareOre(100, 101), { name: 'RangeError', message: 'partnerShareOre kräver en andel från 1 till 100.' });
  assert.throws(() => partnerShareOre(2 ** 53, 1), { name: 'RangeError', message: 'partnerShareOre kräver ett belopp i öre större än 0.' });
  assert.throws(() => partnerShareOre(Number.MAX_SAFE_INTEGER, 2), { name: 'RangeError', message: 'partnerShareOre kräver att beloppet gånger andelen är ett säkert heltal.' });
  assert.equal(partnerShareOre(Number.MAX_SAFE_INTEGER, 1), 90071992547409);
});

test('(GU2) facit för skulden, med omvänt tecken för partnern', () => {
  const both = [entry(true, 100001, 50000), entry(false, 30000, 15000)];
  for (const [entries, summary] of [
    [[], { paidByMeOre: 0, paidByPartnerOre: 0, balanceOre: 0 }],
    [both, { paidByMeOre: 100001, paidByPartnerOre: 30000, balanceOre: 35000 }],
    [[...both, entry(false, 35000, 35000, 'payment')], { paidByMeOre: 100001, paidByPartnerOre: 30000, balanceOre: 0 }],
    [[...both, entry(false, 40000, 40000, 'payment')], { paidByMeOre: 100001, paidByPartnerOre: 30000, balanceOre: -5000 }],
    [[entry(true, 700, 700, 'payment')], { paidByMeOre: 0, paidByPartnerOre: 0, balanceOre: 700 }]
  ]) {
    assert.deepEqual(sharedSummary(entries), summary);
    const partner = sharedSummary(flipped(entries));
    assert.deepEqual(partner, { paidByMeOre: summary.paidByPartnerOre, paidByPartnerOre: summary.paidByMeOre, balanceOre: 0 - summary.balanceOre });
    for (const value of [...Object.values(sharedSummary(entries)), ...Object.values(partner)]) {
      assert.equal(Object.is(value, -0), false);
    }
  }
});

test('(GU2) sharedSummary avvisar trasiga rader, en gles lista och en summa utanför de säkra heltalen', () => {
  const LIST = 'sharedSummary kräver en lista med rader.';
  const ROW = 'sharedSummary kräver rader med mine och kind.';
  const AMOUNT = 'sharedSummary kräver belopp i öre större än 0.';
  const good = entry(true, 100, 50);
  for (const [entries, message] of [
    [undefined, LIST], [null, LIST], ['rad', LIST], [{}, LIST],
    [new Array(1), ROW], [[good, , good], ROW], [[null], ROW], [[[]], ROW],
    [[{ ...good, mine: 1 }], ROW], [[{ ...good, mine: undefined }], ROW], [[{ ...good, kind: 'annat' }], ROW],
    ...NOT_NUMBERS.flatMap((value) => [[[{ ...good, amountOre: value }], AMOUNT], [[{ ...good, partnerShareOre: value }], AMOUNT]])
  ]) {
    assert.throws(() => sharedSummary(entries), { name: 'RangeError', message });
  }
  const huge = Number.MAX_SAFE_INTEGER;
  const TOO_BIG = { name: 'RangeError', message: 'sharedSummary kräver att varje summa är ett säkert heltal.' };
  for (const mine of [true, false]) {
    assert.throws(() => sharedSummary([entry(mine, huge, 1), entry(mine, 1, 1)]), TOO_BIG);
    assert.throws(() => sharedSummary([entry(mine, huge, huge, 'payment'), entry(mine, 1, 1, 'payment')]), TOO_BIG);
  }
  assert.equal(sharedSummary([entry(true, huge, huge), entry(false, huge, huge)]).balanceOre, 0);
});

const EXPENSE = Object.freeze({ kind: 'expense', name: 'Middag', amountSek: '100', percent: '50', spentOn: '2026-12-05' });
const PERCENT = 'Andelen måste vara ett helt tal från 1 till 100.';
const ZERO = 'Din partners del blir 0 kr. Ändra beloppet eller andelen.';
const DATE = 'Datumet måste anges som ÅÅÅÅ-MM-DD.';
const messages = (draft) => {
  const result = validateSharedDraft(draft);
  return result.ok ? [] : result.errors.map(({ field, message }) => [field, message]);
};

test('(GU3) ett giltigt utkast som strängar och som tal, med namnet trimmat i NFC', () => {
  const value = { kind: 'expense', name: 'Middag', amountOre: 10000, partnerShareOre: 5000, spentOn: '2026-12-05' };
  assert.deepEqual(validateSharedDraft(EXPENSE), { ok: true, value });
  assert.deepEqual(validateSharedDraft({ ...EXPENSE, amountSek: 100, percent: 50 }), { ok: true, value });
  assert.deepEqual(validateSharedDraft({ ...EXPENSE, name: ' A\u030angbåt ', percent: ' 50 ', linkId: 'x', userId: 'y' }), { ok: true, value: { ...value, name: '\u00c5ngbåt' } });
  assert.deepEqual(validateSharedDraft({ ...EXPENSE, amountSek: '1000,01' }).value, { ...value, amountOre: 100001, partnerShareOre: 50000 });
  for (const percent of [1, '1', 100, '100']) {
    assert.equal(validateSharedDraft({ ...EXPENSE, percent }).value.partnerShareOre, Number(percent) * 100);
  }
  assert.equal(validateSharedDraft({ ...EXPENSE, amountSek: '9999999,99', percent: 100 }).value.partnerShareOre, 999999999);
});

test('(GU3) en betalning har varken namn eller andel, och hela beloppet är partnerns del', () => {
  const value = { kind: 'payment', name: null, amountOre: 35000, partnerShareOre: 35000, spentOn: '2026-12-06' };
  for (const extra of [{}, { name: null, percent: null }, { name: 'Något', percent: 10 }]) {
    assert.deepEqual(validateSharedDraft({ kind: 'payment', amountSek: '350', spentOn: '2026-12-06', ...extra }), { ok: true, value });
  }
  assert.deepEqual(messages({ kind: 'payment', amountSek: '0,01', spentOn: '2026-12-06' }), []);
});

test('(GU3) varje fel har sitt fält och sin text', () => {
  for (const percent of [0, '0', -1, '-1', 101, '101', 12.5, '12,5', '12.5', '', ' ', 'femtio', '1e1', null, undefined, NaN, 1n, Symbol('x'), [], [50], true]) {
    assert.deepEqual(messages({ ...EXPENSE, percent }), [['percent', PERCENT]]);
  }
  for (const [amountSek, percent] of [['0,01', 99], [0.01, '1'], ['0,99', 1]]) {
    assert.deepEqual(messages({ ...EXPENSE, amountSek, percent }), [['percent', ZERO]]);
  }
  for (const spentOn of ['', '2026-02-30', '2026-12-5', 20261205, null, undefined, 1n, Symbol('x'), new Date()]) {
    assert.deepEqual(messages({ ...EXPENSE, spentOn }), [['spentOn', DATE]]);
  }
  assert.equal(messages({ ...EXPENSE, name: ' ' })[0][0], 'name');
  assert.equal(messages({ ...EXPENSE, name: '🎉'.repeat(61) })[0][0], 'name');
  assert.deepEqual(messages({ ...EXPENSE, name: '🎉'.repeat(60) }), []);
  for (const amountSek of ['', '0', '10000000', 'x', -1, NaN, 1n, Symbol('x')]) {
    assert.deepEqual(messages({ ...EXPENSE, amountSek }).map(([field]) => field), ['amountSek']);
  }
  assert.deepEqual(messages({ kind: 'expense' }).map(([field]) => field), ['name', 'amountSek', 'percent', 'spentOn']);
  for (const draft of [undefined, null, [], 'x', {}, { ...EXPENSE, kind: 'annat' }, { ...EXPENSE, kind: undefined }]) {
    assert.deepEqual(messages(draft), [['kind', 'Kunde inte tolka anropet.']]);
  }
});

test('(GU2) skuldens mening för plus, minus och noll, med och utan adress', () => {
  assert.equal(debtText('berit@example.se', 35000), `berit@example.se är skyldig dig ${kr('350,00')}.`);
  assert.equal(debtText('berit@example.se', -35000), `Du är skyldig berit@example.se ${kr('350,00')}.`);
  assert.equal(debtText(null, 100000), `Din tidigare partner är skyldig dig ${kr('1 000,00')}.`);
  assert.equal(debtText(null, -1), `Du är skyldig din tidigare partner ${kr('0,01')}.`);
  assert.deepEqual([debtText('x', 0), debtText(null, 0)], ['Ni är kvitt.', 'Ni är kvitt.']);
});
