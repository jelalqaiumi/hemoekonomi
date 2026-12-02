import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BILL_STATUSES,
  REMIND_DAYS_DEFAULT,
  REMIND_DAYS_MAX,
  REMIND_DAYS_MIN,
  billDaysText,
  billStatus,
  daysUntilDue,
  nextBillDueDate,
  validateBillDraft
} from '../src/core/bill.js';
import { INTERVALS } from '../src/core/entry.js';

const IDAG = '2026-09-25';
const NU = '2026-09-25T18:03:00.000Z';

const ICKE_TAL = [-0.5, NaN, Infinity, -Infinity, '3', null, 1n, Symbol('x'), {}, [], new Date(), true];

function bill(ändringar = {}) {
  const värden = {
    id: 'b1',
    name: 'Elräkning',
    amountOre: 85000,
    dueDate: '2026-10-15',
    interval: null,
    remindDays: REMIND_DAYS_DEFAULT,
    paidAt: null,
    ...ändringar
  };
  return { anchorDate: värden.dueDate, ...värden };
}

test('BILL_STATUSES är de fyra värdena i tabellordning och är fryst', () => {
  assert.deepEqual([...BILL_STATUSES], ['betald', 'forfallen', 'paminnelse', 'kommande']);
  assert.equal(Object.isFrozen(BILL_STATUSES), true);
  const svar = new Set([
    billStatus(bill({ paidAt: NU }), IDAG),
    billStatus(bill({ dueDate: '2026-09-20' }), IDAG),
    billStatus(bill({ dueDate: '2026-09-27', remindDays: 3 }), IDAG),
    billStatus(bill({ dueDate: '2026-10-15', remindDays: 3 }), IDAG)
  ]);
  assert.deepEqual([...svar].sort(), [...BILL_STATUSES].sort());
});

test('billStatus ger de fyra värdena, en rad i tabellen var', () => {
  assert.equal(billStatus(bill({ paidAt: NU }), IDAG), 'betald');
  assert.equal(billStatus(bill({ dueDate: '2026-09-24' }), IDAG), 'forfallen');
  assert.equal(billStatus(bill({ dueDate: '2026-09-28', remindDays: 3 }), IDAG), 'paminnelse');
  assert.equal(billStatus(bill({ dueDate: '2026-09-29', remindDays: 3 }), IDAG), 'kommande');
});

test('billStatus låter rad 1 vinna över rad 2: en betald räkning som förfallit är betald', () => {
  const förfallenOchBetald = bill({ dueDate: '2026-09-20', paidAt: NU });
  assert.equal(billStatus(förfallenOchBetald, IDAG), 'betald');
  assert.equal(billStatus({ ...förfallenOchBetald, paidAt: null }, IDAG), 'forfallen');
});

test('billStatus låter rad 2 vinna över rad 3: en förfallen räkning är inte en påminnelse', () => {
  const förfallen = bill({ dueDate: '2026-09-20', remindDays: 3 });
  assert.equal(daysUntilDue(förfallen.dueDate, IDAG), -5);
  assert.equal(billStatus(förfallen, IDAG), 'forfallen');
});

test('billStatus räknar en räkning som förfaller idag som paminnelse, aldrig som forfallen', () => {
  assert.equal(billStatus(bill({ dueDate: IDAG, remindDays: REMIND_DAYS_MIN }), IDAG), 'paminnelse');
  assert.equal(billStatus(bill({ dueDate: '2026-09-24', remindDays: REMIND_DAYS_MIN }), IDAG), 'forfallen');
});

test('billStatus prövar gränsen för paminnelse på båda sidor av remind_days', () => {
  assert.equal(billStatus(bill({ dueDate: '2026-10-02', remindDays: 7 }), IDAG), 'paminnelse');
  assert.equal(billStatus(bill({ dueDate: '2026-10-02', remindDays: 6 }), IDAG), 'kommande');
  assert.equal(billStatus(bill({ dueDate: IDAG, remindDays: REMIND_DAYS_MIN }), IDAG), 'paminnelse');
  assert.equal(billStatus(bill({ dueDate: '2026-09-26', remindDays: REMIND_DAYS_MIN }), IDAG), 'kommande');
  assert.equal(billStatus(bill({ dueDate: '2026-10-25', remindDays: REMIND_DAYS_MAX }), IDAG), 'paminnelse');
  assert.equal(billStatus(bill({ dueDate: '2026-10-26', remindDays: REMIND_DAYS_MAX }), IDAG), 'kommande');
});

test('billStatus kastar RangeError för något som inte är ett objekt', () => {
  for (const value of [null, undefined, 'abc', 42, true, 1n, Symbol('x'), []]) {
    assert.throws(() => billStatus(value, IDAG), {
      name: 'RangeError',
      message: 'billStatus kräver en räkning som objekt.'
    }, String(value));
  }
  assert.throws(() => billStatus(new Date(), IDAG), {
    name: 'RangeError',
    message: 'billStatus kräver ett paidAt som en icke-tom sträng eller null, fick "undefined".'
  });
});

test('billStatus kastar RangeError för ett paidAt som varken är en tidsstämpel eller null', () => {
  for (const paidAt of [undefined, '', '   ', 42, 0, true, 1n, Symbol('x'), {}, [], new Date(), NaN]) {
    assert.throws(() => billStatus(bill({ paidAt }), IDAG), {
      name: 'RangeError',
      message: `billStatus kräver ett paidAt som en icke-tom sträng eller null, fick "${String(paidAt)}".`
    }, String(paidAt));
  }
});

test('billStatus kastar RangeError för ett remindDays utanför gränserna eller av fel typ', () => {
  for (const remindDays of [...ICKE_TAL, REMIND_DAYS_MIN - 1, REMIND_DAYS_MAX + 1, 2.5, -0.0001]) {
    assert.throws(() => billStatus(bill({ remindDays }), IDAG), {
      name: 'RangeError',
      message: `billStatus kräver ett remindDays mellan ${REMIND_DAYS_MIN} och ${REMIND_DAYS_MAX}, fick "${String(remindDays)}".`
    }, String(remindDays));
  }
  assert.equal(billStatus(bill({ dueDate: IDAG, remindDays: -0 }), IDAG), 'paminnelse');
});

test('billStatus låter compareIsoDates äga frågan "är det här ett datum"', () => {
  assert.throws(() => billStatus(bill({ dueDate: '2026-02-30' }), IDAG), {
    name: 'RangeError',
    message: /^compareIsoDates kräver ett datum på formen ÅÅÅÅ-MM-DD/
  });
  assert.throws(() => billStatus(bill(), '2026-13-01'), {
    name: 'RangeError',
    message: /^compareIsoDates kräver ett datum på formen ÅÅÅÅ-MM-DD/
  });
  assert.equal(billStatus(bill({ dueDate: '2026-02-30', paidAt: NU }), IDAG), 'betald');
});

test('daysUntilDue räknar dagar framåt och bakåt, och ger +0 för samma dag', () => {
  assert.equal(daysUntilDue('2026-10-02', IDAG), 7);
  assert.equal(daysUntilDue('2026-09-20', IDAG), -5);
  assert.equal(daysUntilDue(IDAG, IDAG), 0);
  assert.equal(Object.is(daysUntilDue(IDAG, IDAG), -0), false);
  assert.equal(daysUntilDue('2027-01-01', '2026-12-31'), 1);
  assert.equal(daysUntilDue('2026-03-01', '2026-02-28'), 1);
  assert.equal(daysUntilDue('2028-03-01', '2028-02-28'), 2, 'skottår');
});

test('daysUntilDue låter daysBetween avvisa det som inte är ett datum', () => {
  for (const value of [undefined, null, '', '2026-13-01', 42, 1n, Symbol('x')]) {
    assert.throws(() => daysUntilDue(value, IDAG), {
      name: 'RangeError',
      message: /^daysBetween kräver ett datum på formen ÅÅÅÅ-MM-DD/
    }, String(value));
    assert.throws(() => daysUntilDue(IDAG, value), {
      name: 'RangeError',
      message: /^daysBetween kräver ett datum på formen ÅÅÅÅ-MM-DD/
    }, String(value));
  }
});

test('billDaysText ger Förföll för <N> dagar sedan vid -2 och lägre', () => {
  assert.equal(billDaysText(-2), 'Förföll för 2 dagar sedan');
  assert.equal(billDaysText(-3), 'Förföll för 3 dagar sedan');
  assert.equal(billDaysText(-5), 'Förföll för 5 dagar sedan');
  assert.equal(billDaysText(-31), 'Förföll för 31 dagar sedan');
  assert.equal(billDaysText(-365).includes('-'), false);
});

test('billDaysText ger Förföll igår vid -1', () => {
  assert.equal(billDaysText(-1), 'Förföll igår');
  assert.notEqual(billDaysText(-2), 'Förföll igår');
});

test('billDaysText ger Förfaller idag vid 0', () => {
  assert.equal(billDaysText(0), 'Förfaller idag');
  assert.equal(billDaysText(-0), 'Förfaller idag');
  assert.notEqual(billDaysText(-1), 'Förfaller idag');
  assert.notEqual(billDaysText(1), 'Förfaller idag');
});

test('billDaysText ger Förfaller imorgon vid 1', () => {
  assert.equal(billDaysText(1), 'Förfaller imorgon');
  assert.notEqual(billDaysText(2), 'Förfaller imorgon');
});

test('billDaysText ger Förfaller om <N> dagar vid 2 och högre', () => {
  assert.equal(billDaysText(2), 'Förfaller om 2 dagar');
  assert.equal(billDaysText(3), 'Förfaller om 3 dagar');
  assert.equal(billDaysText(14), 'Förfaller om 14 dagar');
  assert.equal(billDaysText(365), 'Förfaller om 365 dagar');
});

test('billDaysText byter form på exakt de fem gränserna', () => {
  assert.deepEqual(
    [-2, -1, 0, 1, 2].map(billDaysText),
    [
      'Förföll för 2 dagar sedan',
      'Förföll igår',
      'Förfaller idag',
      'Förfaller imorgon',
      'Förfaller om 2 dagar'
    ]
  );
});

test('billDaysText kastar RangeError för allt som inte är ett heltal', () => {
  for (const value of [...ICKE_TAL, undefined, 2.5, -2.5]) {
    assert.throws(() => billDaysText(value), {
      name: 'RangeError',
      message: `billDaysText kräver ett heltal dagar, fick "${String(value)}".`
    }, String(value));
  }
});

test('nextBillDueDate flyttar en period framåt när räkningen betalas i tid', () => {
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-10-15', interval: 'monthly' }), '2026-10-15'), '2026-11-15');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-10-15', interval: 'quarterly' }), '2026-10-15'), '2027-01-15');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-10-15', interval: 'semiannual' }), '2026-10-15'), '2027-04-15');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-10-15', interval: 'yearly' }), '2026-10-15'), '2027-10-15');
});

test('nextBillDueDate flyttar en period framåt också när räkningen betalas i förväg', () => {
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-10-15', interval: 'monthly' }), '2026-10-01'), '2026-11-15');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-10-15', interval: 'monthly' }), '2026-11-15'), '2026-11-15');
});

test('nextBillDueDate hoppar över de perioder som redan passerat vid en sen betalning', () => {
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-01-15', interval: 'quarterly' }), '2026-07-20'), '2026-10-15');
  assert.equal(nextBillDueDate(bill({ dueDate: '2020-03-15', interval: 'monthly' }), '2026-09-25'), '2026-10-15');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-01-15', interval: 'monthly' }), '2026-07-15'), '2026-07-15');
});

test('nextBillDueDate klampar genom nextDueDate för den 29 till 31', () => {
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-01-31', interval: 'monthly' }), '2026-01-31'), '2026-02-28');
  assert.equal(nextBillDueDate(bill({ dueDate: '2028-01-31', interval: 'monthly' }), '2028-01-31'), '2028-02-29');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-01-30', interval: 'monthly' }), '2026-01-30'), '2026-02-28');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-01-29', interval: 'monthly' }), '2026-01-29'), '2026-02-28');
  assert.equal(nextBillDueDate(bill({ dueDate: '2026-11-30', interval: 'quarterly' }), '2026-11-30'), '2027-02-28');
});

test('nextBillDueDate kastar RangeError för en engångsräkning och för ett okänt interval', () => {
  assert.throws(() => nextBillDueDate(bill({ interval: null }), IDAG), {
    name: 'RangeError',
    message: 'nextBillDueDate kräver ett känt interval, fick "null".'
  });
  for (const interval of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf', 'weekly', '', undefined, 42, 1n]) {
    assert.throws(() => nextBillDueDate(bill({ interval }), IDAG), {
      name: 'RangeError',
      message: `nextBillDueDate kräver ett känt interval, fick "${String(interval)}".`
    }, String(interval));
  }
});

test('nextBillDueDate kastar RangeError för något som inte är ett objekt', () => {
  for (const value of [null, undefined, 'abc', 42, true, 1n, Symbol('x'), []]) {
    assert.throws(() => nextBillDueDate(value, IDAG), {
      name: 'RangeError',
      message: 'nextBillDueDate kräver en räkning som objekt.'
    }, String(value));
  }
});

test('nextBillDueDate låter dates.js avvisa ett dueDate eller ett today som inte är ett datum', () => {
  assert.throws(() => nextBillDueDate(bill({ dueDate: '2026-02-30', interval: 'monthly' }), IDAG), {
    name: 'RangeError',
    message: /^addMonthsClamped kräver ett datum på formen ÅÅÅÅ-MM-DD/
  });
  assert.throws(() => nextBillDueDate(bill({ interval: 'monthly' }), '2026-13-01'), {
    name: 'RangeError',
    message: /^compareIsoDates kräver ett datum på formen ÅÅÅÅ-MM-DD/
  });
});

test('validateBillDraft tar emot de fem fälten och räknar om beloppet till ören', () => {
  assert.deepEqual(
    validateBillDraft({ name: '  Elräkning ', amountSek: '850,50', dueDate: '2026-10-15', interval: 'monthly', remindDays: 5 }),
    { ok: true, value: { name: 'Elräkning', amountOre: 85050, dueDate: '2026-10-15', interval: 'monthly', remindDays: 5 } }
  );
});

test('validateBillDraft tar emot de fyra intervallen plus Engångs som tomt', () => {
  for (const interval of INTERVALS) {
    const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', interval });
    assert.equal(result.ok, true, interval);
    assert.equal(result.value.interval, interval);
  }
  for (const interval of [undefined, null, '', '   ']) {
    const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', interval });
    assert.equal(result.ok, true, String(interval));
    assert.equal(result.value.interval, null, String(interval));
  }
});

test('validateBillDraft ger förvalet för remindDays när fältet är tomt', () => {
  for (const remindDays of [undefined, null, '', '   ']) {
    const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays });
    assert.equal(result.ok, true, String(remindDays));
    assert.equal(result.value.remindDays, REMIND_DAYS_DEFAULT, String(remindDays));
  }
  assert.equal(REMIND_DAYS_DEFAULT, 3);
});

test('validateBillDraft tar emot remindDays som sträng och som tal, med samma svar', () => {
  for (const [sträng, tal] of [['0', 0], ['3', 3], ['30', 30], [' 7 ', 7]]) {
    assert.deepEqual(
      validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays: sträng }),
      validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays: tal }),
      sträng
    );
  }
  for (const [sträng, tal] of [['31', 31], ['-1', -1], ['999', 999]]) {
    const frånSträng = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays: sträng });
    const frånTal = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays: tal });
    assert.deepEqual(frånSträng, frånTal, sträng);
    assert.equal(frånSträng.errors[0].message, `Påminn mig mellan ${REMIND_DAYS_MIN} och ${REMIND_DAYS_MAX} dagar innan.`);
  }
});

test('validateBillDraft avvisar ett remindDays som inte är ett heltal i intervallet', () => {
  for (const remindDays of [31, -1, 2.5, NaN, Infinity, '2,5', '3 dagar', 'tre', 1n, Symbol('x'), {}, [], true, new Date(), '0031']) {
    const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays });
    assert.equal(result.ok, false, String(remindDays));
    assert.deepEqual(result.errors, [{
      field: 'remindDays',
      message: `Påminn mig mellan ${REMIND_DAYS_MIN} och ${REMIND_DAYS_MAX} dagar innan.`
    }], String(remindDays));
  }
});

test('validateBillDraft avvisar ett remindDays på en miljon tecken utan att läsa hela', () => {
  const start = Date.now();
  const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', remindDays: '1'.repeat(1000000) });
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].field, 'remindDays');
  assert.equal(Date.now() - start < 1000, true, `tog ${Date.now() - start} ms`);
});

test('validateBillDraft kräver en förfallodag och avvisar ett datum som inte finns', () => {
  for (const dueDate of [undefined, null, '', '   ', '2026-10', '20261015', '2026-2-1', '2026-02-30', '2026-13-01', 'imorgon', 42, 1n, Symbol('x'), {}, [], new Date()]) {
    const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate });
    assert.equal(result.ok, false, String(dueDate));
    assert.deepEqual(result.errors, [{
      field: 'dueDate',
      message: 'Förfallodag måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD.'
    }], String(dueDate));
  }
  assert.equal(validateBillDraft({ name: 'El', amountSek: '100', dueDate: ' 2026-10-15 ' }).value.dueDate, '2026-10-15');
  assert.equal(validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2028-02-29' }).ok, true);
  assert.equal(validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-02-29' }).ok, false);
});

test('validateBillDraft avvisar ett intervall som inte är ett av de fyra, med sin egen text', () => {
  for (const interval of ['weekly', 'MONTHLY', 'constructor', 'toString', 42, 1n, Symbol('x'), {}, [], true, new Date()]) {
    const result = validateBillDraft({ name: 'El', amountSek: '100', dueDate: '2026-10-15', interval });
    assert.equal(result.ok, false, String(interval));
    assert.deepEqual(result.errors, [{
      field: 'interval',
      message: 'Välj Engångs, månadsvis, kvartalsvis, halvårsvis eller årsvis.'
    }], String(interval));
  }
});

test('validateBillDraft lånar namnets och beloppets texter av deras ägare i entry.js', () => {
  assert.deepEqual(
    validateBillDraft({ name: '  ', amountSek: '100', dueDate: '2026-10-15' }).errors,
    [{ field: 'name', message: 'Namnet får inte vara tomt.' }]
  );
  assert.deepEqual(
    validateBillDraft({ name: 'a'.repeat(61), amountSek: '100', dueDate: '2026-10-15' }).errors,
    [{ field: 'name', message: 'Namnet får vara högst 60 tecken.' }]
  );
  assert.deepEqual(
    validateBillDraft({ name: 'El', amountSek: '0', dueDate: '2026-10-15' }).errors,
    [{ field: 'amountSek', message: 'Beloppet måste vara större än 0 kr.' }]
  );
  assert.deepEqual(
    validateBillDraft({ name: 'El', amountSek: '1,005', dueDate: '2026-10-15' }).errors,
    [{ field: 'amountSek', message: 'Beloppet får ha högst två decimaler.' }]
  );
});

test('validateBillDraft prövar alla fem fälten och ger felen i formulärets ordning', () => {
  const result = validateBillDraft({ name: '', amountSek: 'abc', dueDate: 'nej', interval: 'weekly', remindDays: 99 });
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors.map((fel) => fel.field), ['name', 'amountSek', 'dueDate', 'interval', 'remindDays']);
});

test('validateBillDraft tar emot något som inte är ett objekt och svarar med fem fältfel', () => {
  for (const draft of [undefined, null, 'abc', 42, true, 1n, Symbol('x'), []]) {
    const result = validateBillDraft(draft);
    assert.equal(result.ok, false, String(draft));
    assert.deepEqual(result.errors.map((fel) => fel.field), ['name', 'amountSek', 'dueDate'], String(draft));
  }
});

// --- Del 13, paket 10 (spec 9): kravlistan (RK1) till (RK3), (RK8) till (RK10) och (RK12). ---

import { readFileSync } from 'node:fs';

import {
  BILL_REFERENCE_MAX_LENGTH,
  checkBillDueDate,
  compareBillOccurrences,
  checkBillReference,
  checkRemindDays,
  normalizeBillName,
  reminderNoticeText,
  sameBillName,
  upcomingBills
} from '../src/core/bill.js';
import { firstDayOfMonth } from '../src/core/dates.js';
import { nextDueDate } from '../src/core/schedule.js';

const ICKE_STRÄNGAR = [undefined, null, 42, 1n, Symbol('x')];

test('(RK1) normalizeBillName ger facittabellens svar för varje indata', () => {
  const facit = [
    ['El', 'el'],
    [' el ', 'el'],
    ['EL', 'el'],
    ['E  l', 'e l'],
    ['E l', 'e l'],
    ['El\tavtal', 'el avtal'],
    ['El\u00a0avtal', 'el avtal'],
    ['\u00c5', '\u00e5'],
    ['\u00e5', '\u00e5'],
    ['\u00c4', '\u00e4'],
    ['\u00e4', '\u00e4'],
    ['\u00d6', '\u00f6'],
    ['\u00f6', '\u00f6'],
    ['\u00c5rsavgift', '\u00e5rsavgift'],
    ['A\u030arsavgift', '\u00e5rsavgift'],
    ['e l', 'e l'],
    ['Elen', 'elen']
  ];
  for (const [indata, svar] of facit) {
    assert.equal(normalizeBillName(indata), svar, JSON.stringify(indata));
  }
});

test('(RK1) normalizeBillName kastar N1 för ett namn som inte är en sträng', () => {
  for (const namn of ICKE_STRÄNGAR) {
    assert.throws(
      () => normalizeBillName(namn),
      { name: 'RangeError', message: 'normalizeBillName kräver namnet som en sträng.' },
      String(namn)
    );
  }
});

test('(RK2) sameBillName ger facittabellens svar för varje par', () => {
  const lika = [
    ['El', ' el '],
    ['El', 'EL'],
    ['El', 'el'],
    ['E  l', 'E l'],
    ['Åkeri', 'åKERI'],
    ['ÄLG ÖST', 'älg öst'],
    ['El\tavtal', 'El avtal'],
    ['El\u00a0avtal', 'El avtal'],
    ['\u00c5rsavgift', 'A\u030arsavgift'],
    ['Hyra \u00c5rsvis', ' hyra a\u030arsvis']
  ];
  for (const [a, b] of lika) {
    assert.equal(sameBillName(a, b), true, JSON.stringify([a, b]));
  }
  const olika = [
    ['e l', 'el'],
    ['El', 'Elen'],
    ['\u00c5', 'A']
  ];
  for (const [a, b] of olika) {
    assert.equal(sameBillName(a, b), false, JSON.stringify([a, b]));
  }
});

test('(RK2) sameBillName kastar N2 när vardera argumentet inte är en sträng', () => {
  for (const namn of ICKE_STRÄNGAR) {
    assert.throws(() => sameBillName(namn, 'El'), { name: 'RangeError', message: 'sameBillName kräver två namn som strängar.' }, `första ${String(namn)}`);
    assert.throws(() => sameBillName('El', namn), { name: 'RangeError', message: 'sameBillName kräver två namn som strängar.' }, `andra ${String(namn)}`);
  }
});

test('(RK3) src/core/bill.js har ingen egen kopia av namnuttrycket', () => {
  const källa = readFileSync(new URL('../src/core/bill.js', import.meta.url), 'utf8');
  assert.equal(källa.includes('normalize('), false, 'normalize( står i bill.js');
  assert.equal(källa.includes('toLowerCase('), false, 'toLowerCase( står i bill.js');
});

test('(RK8) facittabellen för förfallen, med förfallodagen räknad med nextDueDate', () => {
  const facit = [
    ['2026-01-31', '2026-02', '2026-02-28', '2026-02-27', 'paminnelse'],
    ['2026-01-31', '2026-02', '2026-02-28', '2026-02-28', 'paminnelse'],
    ['2026-01-31', '2026-02', '2026-02-28', '2026-03-01', 'forfallen'],
    ['2026-01-31', '2026-03', '2026-03-31', '2026-03-31', 'paminnelse'],
    ['2026-01-30', '2026-02', '2026-02-28', '2026-03-01', 'forfallen'],
    ['2026-01-29', '2026-02', '2026-02-28', '2026-02-28', 'paminnelse'],
    ['2028-01-29', '2028-02', '2028-02-29', '2028-02-29', 'paminnelse'],
    ['2028-01-29', '2028-02', '2028-02-29', '2028-03-01', 'forfallen'],
    ['2026-03-31', '2026-04', '2026-04-30', '2026-05-01', 'forfallen'],
    ['2026-01-15', '2026-01', '2026-01-15', '2026-01-11', 'kommande'],
    ['2026-01-15', '2026-01', '2026-01-15', '2026-01-12', 'paminnelse']
  ];
  for (const [startDate, månad, förfallodag, idag, status] of facit) {
    const dueDate = nextDueDate({ interval: 'monthly', startDate }, firstDayOfMonth(månad));
    assert.equal(dueDate, förfallodag, `${startDate} i ${månad}`);
    assert.equal(billStatus({ dueDate, remindDays: 3, paidAt: null }, idag), status, `${dueDate} ${idag}`);
  }
});

// (RK9) upcomingBills. Dagens datum 2026-11-05, alltså T = 2026-11.
const UPPKOMMANDE_IDAG = '2026-11-05';

function version(ändringar = {}) {
  return {
    id: 'v1',
    seriesId: 's1',
    name: 'El',
    amountOre: 50000,
    category: 'electricity',
    interval: 'monthly',
    startDate: '2026-08-10',
    fromMonth: '2026-08',
    toMonth: null,
    remindDays: 3,
    billReference: null,
    ...ändringar
  };
}

function post(ändringar = {}) {
  return {
    id: 'i1',
    month: '2026-11',
    name: 'Tandläkare',
    amountOre: 95000,
    category: 'other_variable',
    occurredOn: '2026-11-30',
    originalDueOn: null,
    remindDays: 3,
    billReference: null,
    ...ändringar
  };
}

function lista(ändringar = {}) {
  return upcomingBills({ versions: [], overrides: [], payments: [], items: [], today: UPPKOMMANDE_IDAG, ...ändringar });
}

function serieRad(månad, dueDate, ändringar = {}) {
  return {
    id: `series:s1:${månad}`,
    seriesId: 's1',
    itemId: null,
    month: månad,
    name: 'El',
    amountOre: 50000,
    category: 'electricity',
    dueDate,
    originalDueOn: null,
    remindDays: 3,
    billReference: null,
    paidAt: null,
    daysUntil: daysUntilDue(dueDate, UPPKOMMANDE_IDAG),
    status: billStatus({ dueDate, remindDays: 3, paidAt: null }, UPPKOMMANDE_IDAG),
    ...ändringar
  };
}

test('(RK9) en månadsserie med tre obetalda förekomster före today och en efter ger fyra rader i datumordning', () => {
  assert.deepEqual(lista({ versions: [version()] }), [
    serieRad('2026-08', '2026-08-10'),
    serieRad('2026-09', '2026-09-10'),
    serieRad('2026-10', '2026-10-10'),
    serieRad('2026-11', '2026-11-10')
  ]);
  assert.deepEqual(lista({ versions: [version()] }).map((rad) => rad.status), ['forfallen', 'forfallen', 'forfallen', 'kommande']);
});

test('(RK9) en betald förekomst syns inte, varken för en serie eller för en engångspost', () => {
  const rader = lista({
    versions: [version()],
    items: [post()],
    payments: [
      { seriesId: 's1', monthItemId: null, month: '2026-09', paidAt: '2026-09-09T10:00:00.000Z' },
      { seriesId: null, monthItemId: 'i1', month: '2026-11', paidAt: '2026-11-02T10:00:00.000Z' }
    ]
  });
  assert.deepEqual(rader.map((rad) => rad.id), ['series:s1:2026-08', 'series:s1:2026-10', 'series:s1:2026-11']);
});

test('(RK9) en hoppad månad syns inte, och ett ändrat belopp i overrides syns med det beloppet', () => {
  const rader = lista({
    versions: [version()],
    overrides: [
      { templateId: 'v1', month: '2026-10', amountOre: null, skipped: true },
      { templateId: 'v1', month: '2026-08', amountOre: 12345, skipped: false },
      { templateId: 'annan', month: '2026-09', amountOre: 1, skipped: true }
    ]
  });
  assert.deepEqual(rader, [
    serieRad('2026-08', '2026-08-10', { amountOre: 12345 }),
    serieRad('2026-09', '2026-09-10'),
    serieRad('2026-11', '2026-11-10')
  ]);
});

test('(RK9) en serie vars version med is_bill = 1 börjar i T - 2 syns från T - 2', () => {
  const rader = lista({ versions: [version({ startDate: '2026-01-20', fromMonth: '2026-09' })] });
  assert.deepEqual(rader.map((rad) => [rad.month, rad.dueDate]), [
    ['2026-09', '2026-09-20'],
    ['2026-10', '2026-10-20'],
    ['2026-11', '2026-11-20']
  ]);
});

test('(RK9) nästa obetalda efter today är bara en rad också när fler finns inom fönstret', () => {
  const rader = lista({ versions: [version({ startDate: '2026-11-10', fromMonth: '2026-11' })] });
  assert.deepEqual(rader.map((rad) => rad.dueDate), ['2026-11-10']);
});

test('(RK9) en förekomst i shiftMonth(T, 12) syns och en i shiftMonth(T, 13) inte', () => {
  const inom = lista({ versions: [version({ interval: 'yearly', startDate: '2027-11-01', fromMonth: '2026-11' })] });
  assert.deepEqual(inom.map((rad) => [rad.month, rad.dueDate]), [['2027-11', '2027-11-01']]);
  const utanför = lista({ versions: [version({ interval: 'yearly', startDate: '2027-12-01', fromMonth: '2026-11' })] });
  assert.deepEqual(utanför, []);
});

test('(RK9) en version som slutat gäller inte, och en senare version tar över i sin månad', () => {
  const rader = lista({
    versions: [
      version({ toMonth: '2026-08' }),
      version({ id: 'v2', fromMonth: '2026-10', amountOre: 60000 })
    ]
  });
  assert.deepEqual(rader.map((rad) => [rad.month, rad.amountOre]), [['2026-08', 50000], ['2026-10', 60000], ['2026-11', 60000]]);
});

test('(RK9) en engångspost med originalDueOn får det som dueDate och sorteras på det', () => {
  const rader = lista({ versions: [version()], items: [post({ originalDueOn: '2026-10-01' })] });
  assert.deepEqual(rader.map((rad) => rad.id), [
    'series:s1:2026-08', 'series:s1:2026-09', 'item:i1', 'series:s1:2026-10', 'series:s1:2026-11'
  ]);
  assert.deepEqual(rader[2], {
    id: 'item:i1',
    seriesId: null,
    itemId: 'i1',
    month: '2026-11',
    name: 'Tandläkare',
    amountOre: 95000,
    category: 'other_variable',
    dueDate: '2026-10-01',
    originalDueOn: '2026-10-01',
    remindDays: 3,
    billReference: null,
    paidAt: null,
    daysUntil: -35,
    status: 'forfallen'
  });
});

test('(RK9) en engångspost utan originalDueOn har occurredOn som dueDate, hur långt fram den än ligger', () => {
  const rader = lista({ items: [post({ month: '2028-03', occurredOn: '2028-03-02', billReference: 'OCR 1' })] });
  assert.deepEqual(rader.map((rad) => [rad.id, rad.month, rad.dueDate, rad.originalDueOn, rad.billReference]), [
    ['item:i1', '2028-03', '2028-03-02', null, 'OCR 1']
  ]);
});

test('(RK9) två rader med samma datum ordnas på namn med sv och därefter på id', () => {
  assert.equal(new Intl.Collator('en').compare('Ångbåt', 'Zebra') < 0, true);
  const rader = lista({
    items: [
      post({ id: 'a', name: 'Ångbåt', occurredOn: '2026-11-20' }),
      post({ id: 'b', name: 'Zebra', occurredOn: '2026-11-20' }),
      post({ id: 'd', name: 'Hyra', occurredOn: '2026-11-21' }),
      post({ id: 'c', name: 'Hyra', occurredOn: '2026-11-21' })
    ]
  });
  assert.deepEqual(rader.map((rad) => rad.id), ['item:b', 'item:a', 'item:c', 'item:d']);
});

test('(RK9) upcomingBills kastar U1 till U3 med hela meddelandet', () => {
  for (const indata of [undefined, null, 'abc', 42, [], 1n, Symbol('x')]) {
    assert.throws(() => upcomingBills(indata), { name: 'RangeError', message: 'upcomingBills kräver ett objekt.' }, String(indata));
  }
  for (const today of ['2026-02-30', undefined, 42, '2026-11']) {
    assert.throws(
      () => upcomingBills({ versions: [], overrides: [], payments: [], items: [], today }),
      { name: 'RangeError', message: `upcomingBills kräver ett dagens datum på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".` },
      String(today)
    );
  }
  for (const namn of ['versions', 'overrides', 'payments', 'items']) {
    for (const värde of [undefined, null, {}, 'abc']) {
      assert.throws(
        () => upcomingBills({ versions: [], overrides: [], payments: [], items: [], today: UPPKOMMANDE_IDAG, [namn]: värde }),
        { name: 'RangeError', message: `upcomingBills kräver ${namn} som en lista.` },
        `${namn} ${String(värde)}`
      );
    }
  }
});

test('(RK10) reminderNoticeText ger delarna för varje kombination av förfallna och snart förfallna', () => {
  const påminnelser = (f, p) => [
    ...Array.from({ length: f }, () => ({ status: 'forfallen' })),
    ...Array.from({ length: p }, () => ({ status: 'paminnelse' }))
  ];
  const facit = [
    [0, 1, '1 räkning förfaller snart.'],
    [0, 2, '2 räkningar förfaller snart.'],
    [1, 0, '1 räkning har förfallit.'],
    [1, 1, '1 räkning har förfallit. 1 räkning förfaller snart.'],
    [1, 2, '1 räkning har förfallit. 2 räkningar förfaller snart.'],
    [2, 0, '2 räkningar har förfallit.'],
    [2, 1, '2 räkningar har förfallit. 1 räkning förfaller snart.'],
    [2, 2, '2 räkningar har förfallit. 2 räkningar förfaller snart.']
  ];
  for (const [f, p, text] of facit) {
    assert.equal(reminderNoticeText(påminnelser(f, p)), text, `${f} ${p}`);
    assert.equal(reminderNoticeText(påminnelser(f, p).reverse()), text, `${f} ${p} omvänd`);
  }
});

test('(RK10) reminderNoticeText kastar R1, R2 och R3', () => {
  for (const indata of [undefined, null, 'abc', {}, 1n]) {
    assert.throws(() => reminderNoticeText(indata), { name: 'RangeError', message: 'reminderNoticeText kräver en lista.' }, String(indata));
  }
  assert.throws(
    () => reminderNoticeText([{ status: 'forfallen' }, { status: 'kommande' }]),
    { name: 'RangeError', message: 'reminderNoticeText kräver påminnelser, fick "kommande" på plats 1.' }
  );
  assert.throws(
    () => reminderNoticeText([42]),
    { name: 'RangeError', message: 'reminderNoticeText kräver påminnelser, fick "undefined" på plats 0.' }
  );
  assert.throws(
    () => reminderNoticeText([{ status: 'betald' }]),
    { name: 'RangeError', message: 'reminderNoticeText kräver påminnelser, fick "betald" på plats 0.' }
  );
  // eslint-disable-next-line no-sparse-arrays
  assert.throws(
    () => reminderNoticeText([, { status: 'paminnelse' }]),
    { name: 'RangeError', message: 'reminderNoticeText kräver påminnelser, fick "undefined" på plats 0.' }
  );
  assert.throws(() => reminderNoticeText([]), { name: 'RangeError', message: 'reminderNoticeText kräver minst en påminnelse.' });
});

const PÅMINN_TEXT = 'Påminn mig mellan 0 och 30 dagar innan.';
const FÖRFALLODAG_TEXT = 'Förfallodag måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD.';

test('(RK12) checkRemindDays godtar 0 till 30 som tal och sträng och ger förvalet för tomt', () => {
  assert.deepEqual(checkRemindDays(0), { value: 0 });
  assert.deepEqual(checkRemindDays(30), { value: 30 });
  assert.deepEqual(checkRemindDays('5'), { value: 5 });
  assert.deepEqual(checkRemindDays(5), { value: 5 });
  for (const tomt of ['', null, undefined]) {
    assert.deepEqual(checkRemindDays(tomt), { value: REMIND_DAYS_DEFAULT }, String(tomt));
  }
  for (const fel of [-1, 31, '31', '5.5', 'abc', 1n]) {
    assert.deepEqual(checkRemindDays(fel), { message: PÅMINN_TEXT }, String(fel));
  }
});

test('(RK12) checkBillDueDate trimmar ett giltigt datum och avvisar resten', () => {
  assert.deepEqual(checkBillDueDate(' 2026-12-10 '), { value: '2026-12-10' });
  for (const fel of ['2026-02-30', '', null, 42]) {
    assert.deepEqual(checkBillDueDate(fel), { message: FÖRFALLODAG_TEXT }, String(fel));
  }
});

test('(RK12) checkBillReference ger null för tomt, trimmar och gränsar på 60 tecken', () => {
  for (const tomt of ['', '   ', null, undefined]) {
    assert.deepEqual(checkBillReference(tomt), { value: null }, String(tomt));
  }
  assert.deepEqual(checkBillReference(' OCR 123 '), { value: 'OCR 123' });
  assert.deepEqual(checkBillReference('a'.repeat(60)), { value: 'a'.repeat(60) });
  assert.deepEqual(checkBillReference('a'.repeat(61)), { message: 'Anteckningen får vara högst 60 tecken.' });
  assert.deepEqual(checkBillReference('\u{1F600}'.repeat(60)), { value: '\u{1F600}'.repeat(60) });
  assert.deepEqual(checkBillReference('\u{1F600}'.repeat(61)), { message: 'Anteckningen får vara högst 60 tecken.' });
  assert.deepEqual(checkBillReference('a'.repeat(1000000)), { message: 'Anteckningen får vara högst 60 tecken.' });
  assert.deepEqual(checkBillReference(42), { message: 'Anteckningen måste vara text.' });
  assert.equal(BILL_REFERENCE_MAX_LENGTH, 60);
});


test('(RK13) compareBillOccurrences ger -1, 0 och 1 för datum, namn med sv och id', () => {
  const rad = (dueDate, name, id) => ({ dueDate, name, id });
  assert.equal(compareBillOccurrences(rad('2026-11-01', 'Zebra', 'b'), rad('2026-11-02', 'Al', 'a')), -1);
  assert.equal(compareBillOccurrences(rad('2026-11-02', 'Al', 'a'), rad('2026-11-01', 'Zebra', 'b')), 1);
  assert.equal(compareBillOccurrences(rad('2026-11-01', 'Zebra', 'b'), rad('2026-11-01', 'Ångbåt', 'a')), -1);
  assert.equal(compareBillOccurrences(rad('2026-11-01', 'Ångbåt', 'a'), rad('2026-11-01', 'Zebra', 'b')), 1);
  assert.equal(compareBillOccurrences(rad('2026-11-01', 'Hyra', 'a'), rad('2026-11-01', 'Hyra', 'b')), -1);
  assert.equal(compareBillOccurrences(rad('2026-11-01', 'Hyra', 'b'), rad('2026-11-01', 'Hyra', 'a')), 1);
  assert.equal(compareBillOccurrences(rad('2026-11-01', 'Hyra', 'a'), rad('2026-11-01', 'Hyra', 'a')), 0);
});


// --- (RK9), testdatan tillagd efter granskningen 2026-12-01: två serier, versioner
// i omvänd ordning, remindDays 10, billReference satt och en förekomst på today. ---

test('(RK9) två serier med olika seriesId, namn och datum ger båda seriernas rader', () => {
  const rader = lista({
    versions: [
      version(),
      version({ id: 'v9', seriesId: 's2', name: 'Hyra', amountOre: 1200000, category: 'housing', startDate: '2026-10-25', fromMonth: '2026-10' })
    ]
  });
  assert.deepEqual(rader.map((rad) => [rad.id, rad.name, rad.dueDate]), [
    ['series:s1:2026-08', 'El', '2026-08-10'],
    ['series:s1:2026-09', 'El', '2026-09-10'],
    ['series:s1:2026-10', 'El', '2026-10-10'],
    ['series:s2:2026-10', 'Hyra', '2026-10-25'],
    ['series:s1:2026-11', 'El', '2026-11-10'],
    ['series:s2:2026-11', 'Hyra', '2026-11-25']
  ]);
});

test('(RK9) versioner i omvänd fromMonth-ordning ger de förfallna förekomsterna från den tidigaste versionen', () => {
  const rader = lista({
    versions: [
      version({ id: 'v2', fromMonth: '2026-10', amountOre: 60000 }),
      version({ id: 'v1', fromMonth: '2026-08', toMonth: '2026-09' })
    ]
  });
  assert.deepEqual(rader.map((rad) => [rad.dueDate, rad.amountOre]), [
    ['2026-08-10', 50000],
    ['2026-09-10', 50000],
    ['2026-10-10', 60000],
    ['2026-11-10', 60000]
  ]);
});

test('(RK9) remindDays och billReference följer med från versionen och posten', () => {
  const rader = lista({
    versions: [version({ id: 'v7', seriesId: 's7', name: 'Bredband', amountOre: 39900, category: 'broadband', startDate: '2026-11-10', fromMonth: '2026-11', remindDays: 10, billReference: 'OCR 9' })],
    items: [post({ id: 'i7', name: 'Tandvård', amountOre: 120000, category: 'other_variable', occurredOn: '2026-11-10', remindDays: 10, billReference: 'BG 5555-1234' })]
  });
  assert.deepEqual(rader, [
    {
      id: 'series:s7:2026-11',
      seriesId: 's7',
      itemId: null,
      month: '2026-11',
      name: 'Bredband',
      amountOre: 39900,
      category: 'broadband',
      dueDate: '2026-11-10',
      originalDueOn: null,
      remindDays: 10,
      billReference: 'OCR 9',
      paidAt: null,
      daysUntil: 5,
      status: 'paminnelse'
    },
    {
      id: 'item:i7',
      seriesId: null,
      itemId: 'i7',
      month: '2026-11',
      name: 'Tandvård',
      amountOre: 120000,
      category: 'other_variable',
      dueDate: '2026-11-10',
      originalDueOn: null,
      remindDays: 10,
      billReference: 'BG 5555-1234',
      paidAt: null,
      daysUntil: 5,
      status: 'paminnelse'
    }
  ]);
});

test('(RK9) en förekomst på today är seriens enda rad från och med today', () => {
  const rader = lista({ versions: [version({ startDate: '2026-11-05', fromMonth: '2026-11' })] });
  assert.deepEqual(rader.map((rad) => [rad.dueDate, rad.daysUntil, rad.status]), [['2026-11-05', 0, 'paminnelse']]);
});
