import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MORTGAGE_KEYS, MORTGAGE_MAX_RATE_HUNDREDTHS, mortgagePlan, validateMortgageDraft } from '../src/core/mortgage.js';
import { yearlyValues } from '../src/core/yearly-values.js';

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-5).

const REGLER = yearlyValues(MORTGAGE_KEYS, 2027);
const UTKAST = { incomeSek: '45000', expensesSek: '20000', feeSek: '4000', downPaymentSek: '300000', ratePercent: '3,5' };
const TOMT_RUM = 'Utgifterna är lika stora som inkomsten eller större, så inget blir kvar till ett lån.';

const plan = (roomOre, downPaymentOre, rateHundredths, { feeOre = 0, regler = REGLER } = {}) =>
  mortgagePlan({ roomOre, feeOre, downPaymentOre, rateHundredths }, regler);
const ur = (value, ...keys) => keys.map((key) => value[key]);

test('(E4-5) specens tre exempel, med tabellen för en högre ränta', () => {
  const { value } = validateMortgageDraft(UTKAST);
  assert.deepEqual(value, { roomOre: 2100000, feeOre: 400000, downPaymentOre: 30000000, rateHundredths: 350 });
  assert.deepEqual(mortgagePlan(value, REGLER), {
    priceOre: 300000000,
    loanOre: 270000000,
    loanTenths: 900,
    limitedBy: 'downPayment',
    reliefOre: 236250,
    amortizationOre: 450000,
    rows: [
      { rateHundredths: 350, interestOre: 787500, costOre: 1637500, leftOre: 862500 },
      { rateHundredths: 450, interestOre: 1012500, costOre: 1862500, leftOre: 637500 },
      { rateHundredths: 550, interestOre: 1237500, costOre: 2087500, leftOre: 412500 },
      { rateHundredths: 650, interestOre: 1462500, costOre: 2312500, leftOre: 187500 }
    ]
  });
  const andra = plan(900000, 50000000, 400, { feeOre: 300000 });
  assert.deepEqual(ur(andra, 'loanOre', 'priceOre', 'limitedBy', 'amortizationOre', 'loanTenths'), [180000000, 230000000, 'cost', 300000, 783]);
  assert.deepEqual(andra.rows.map(({ leftOre }) => leftOre), [0, -150000, -300000, -450000]);
  const tredje = plan(500000, 50000000, 400);
  assert.deepEqual(ur(tredje, 'loanOre', 'priceOre', 'limitedBy', 'amortizationOre'), [116600000, 166600000, 'cost', 97167]);
  assert.equal(tredje.rows[0].leftOre, 14166);
});

test('(E4-5) belåning på exakt 50, 70 och 90 procent hör till det lägre kravet', () => {
  // Rummet räcker till hela lånet med det lägre kravet, men inte med det högre.
  const halva = plan(500000, 100000000, 600);
  assert.deepEqual(ur(halva, 'loanOre', 'loanTenths', 'amortizationOre'), [100000000, 500, 0]);
  assert.equal(halva.rows[0].leftOre, 0);
  const sjuttio = plan(700000, 60000000, 500);
  assert.deepEqual(ur(sjuttio, 'loanOre', 'loanTenths', 'amortizationOre', 'limitedBy'), [140000000, 700, 116667, 'cost']);
  const nittio = plan(9000000, 30000000, 400);
  assert.deepEqual(ur(nittio, 'loanOre', 'loanTenths', 'amortizationOre', 'limitedBy'), [270000000, 900, 450000, 'downPayment']);
});

test('(E4-5) räntan noll, utan amortering och med', () => {
  assert.deepEqual(ur(plan(1, 10000000, 0), 'loanOre', 'amortizationOre', 'reliefOre'), [10000000, 0, 0]);
  assert.deepEqual(ur(plan(100000, 10000000, 0), 'loanOre', 'amortizationOre'), [60000000, 100000]);
});

test('(E4-5) lånet sänks ett steg när avrundningen gör kostnaden ett öre för stor', () => {
  // Med 3400000 är räntan 141,67 och amorteringen 2833,33, alltså 2975, men avrundade 142 och 2834.
  const sankt = plan(2975, 3000000, 5);
  assert.deepEqual([sankt.loanOre, sankt.rows[0].leftOre], [3300000, 2975 - 138 - 2750]);
});

test('(E4-5) null när inte ens tusen kronor ryms', () => {
  assert.equal(plan(1, 30000000, 2000), null);
  assert.equal(plan(1000000, 11111, 400), null);
  assert.equal(plan(1000000, 11112, 400).loanOre, 100000);
});

test('(E4-5) ränteavdraget är 30 procent till och med 100000 kr och 21 procent över', () => {
  const grans = plan(90000000, 27777778, 400);
  assert.deepEqual(ur(grans, 'loanOre', 'reliefOre'), [250000000, 250000]);
  const pa = plan(90000000, 27800000, 400);
  assert.equal(pa.loanOre, 250200000);
  assert.equal(pa.reliefOre, Math.floor((10000000 * 3000 + 8000 * 2100) / 120000));
  const over = plan(90000000, 60000000, 1000);
  assert.equal(over.loanOre, 540000000);
  assert.equal(over.reliefOre, (10000000 * 3000 + 44000000 * 2100) / 120000);
});

test('(E4-5) reglerna kommer utifrån', () => {
  const regler = { ...REGLER, bolaneregler: { ...REGLER.bolaneregler, tak: 8000 } };
  assert.deepEqual(ur(plan(9000000, 30000000, 400, { regler }), 'loanOre', 'limitedBy'), [120000000, 'downPayment']);
});

test('(E4-5) varje fel, i fältens ordning, och rummet bara när allt annat är giltigt', () => {
  const fel = (andringar) => validateMortgageDraft({ ...UTKAST, ...andringar }).errors.map(({ field, message }) => [field, message]);
  assert.equal(MORTGAGE_MAX_RATE_HUNDREDTHS, 2000);
  for (const [raw, message] of [
    ['', 'Räntan måste vara ett tal, till exempel 4,5.'], ['x', 'Räntan måste vara ett tal, till exempel 4,5.'],
    ['-1', 'Räntan kan inte vara negativ.'], [-1, 'Räntan kan inte vara negativ.'],
    ['20,01', 'Räntan får vara högst 20 procent.'], ['1,005', 'Räntan får ha högst två decimaler.']
  ]) {
    assert.deepEqual(fel({ ratePercent: raw }), [['ratePercent', message]], String(raw));
  }
  assert.deepEqual(validateMortgageDraft(undefined).errors.map(({ field }) => field), ['incomeSek', 'expensesSek', 'downPaymentSek', 'ratePercent']);
  for (const tomt of ['', ' ', undefined, null]) {
    assert.deepEqual(fel({ expensesSek: tomt }), [['expensesSek', 'Fyll i dina andra utgifter, eller skriv 0.']], String(tomt));
  }
  // Granskarens fall gav förut ett pris på nästan 12 miljoner kronor.
  assert.equal(validateMortgageDraft({ incomeSek: '45000', expensesSek: '', downPaymentSek: '2000000', ratePercent: '3,5' }).ok, false);
  for (const noll of ['0', 0, '0,00']) {
    assert.equal(validateMortgageDraft({ ...UTKAST, expensesSek: noll, feeSek: '' }).value.roomOre, 4500000, String(noll));
  }
  assert.deepEqual(fel({ incomeSek: 'x', expensesSek: 'x', feeSek: '-1', downPaymentSek: '0', ratePercent: 'x' }).map(([field]) => field),
    ['incomeSek', 'expensesSek', 'feeSek', 'downPaymentSek', 'ratePercent']);
  assert.deepEqual(fel({ incomeSek: '24000' }), [['room', TOMT_RUM]]);
  assert.deepEqual(fel({ incomeSek: '24000', ratePercent: '' }).map(([field]) => field), ['ratePercent']);
  assert.equal(validateMortgageDraft({ ...UTKAST, incomeSek: '24000,01' }).value.roomOre, 1);
  assert.deepEqual(validateMortgageDraft({ incomeSek: 1, expensesSek: 0, downPaymentSek: 2, ratePercent: 20 }).value,
    { roomOre: 100, feeOre: 0, downPaymentOre: 200, rateHundredths: 2000 });
});

test('(E4-5) största värdena räknas exakt, och ovaliderad indata kastar', () => {
  const storst = plan(999999999, 999999999, 2000);
  const lan = BigInt(storst.loanOre);
  assert.equal(BigInt(storst.rows[3].interestOre), (2n * lan * 2300n + 120000n) / 240000n);
  assert.equal(storst.rows[0].leftOre >= 0, true);
  for (const anrop of [
    () => plan(0, 1, 1), () => plan(1, 0, 1), () => plan(1, 1, 2001), () => plan(1, 1, -1), () => plan(1, 1, 1, { feeOre: -1 }),
    () => mortgagePlan(null, REGLER), () => mortgagePlan({ roomOre: 1, feeOre: 0, downPaymentOre: 1, rateHundredths: 1 })
  ]) {
    assert.throws(anrop, { name: 'RangeError', message: 'mortgagePlan kräver validerad indata.' });
  }
});
