import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ELECTRICITY_MAX_KWH,
  ELECTRICITY_MAX_PRICE_HUNDREDTHS,
  comparisonText,
  electricityCost,
  electricityText,
  validateElectricityDraft
} from '../src/core/electricity.js';

// ARKITEKTUR.md, "Etapp 3", (E3-2) och (E3-3). Facit är uträknat med BigInt.

const MAX_ORE = 999999999;
const TEXTER = {
  heltal: 'Förbrukningen måste vara ett helt antal kWh, till exempel 5000.',
  minst: 'Förbrukningen måste vara minst 1 kWh.',
  hogst: 'Förbrukningen får vara högst 1\u00a0000\u00a0000 kWh.',
  pris: 'Elpriset måste vara ett tal i öre, till exempel 125,50.',
  negativt: 'Elpriset kan inte vara negativt.',
  prisHogst: 'Elpriset får vara högst 2000 öre per kWh.',
  decimaler: 'Elpriset får ha högst två decimaler.',
  inget: 'Fyll i elpriset för minst ett avtal.',
  saknas: 'Fyll i elpriset för avtalet också.'
};
const UTKAST = { usageKwh: '5000', fixedPrice: '125,50', fixedFeeSek: '49', variablePrice: '98,25', variableFeeSek: '59' };
const VARDE = { usageKwh: 5000, fixed: { priceHundredths: 12550, feeOre: 4900 }, variable: { priceHundredths: 9825, feeOre: 5900 } };

function felen(andringar) {
  const result = validateElectricityDraft({ ...UTKAST, ...andringar });
  assert.deepEqual(Object.keys(result), ['ok', 'errors']);
  return result.errors.map(({ field, message }) => [field, message]);
}

function kastar(namn, anrop) {
  assert.throws(anrop, (error) => error instanceof RangeError && error.message === `${namn} kräver validerad indata.`, namn);
}

test('(E3-2) varje rad i feltabellen, som text och som tal', () => {
  assert.deepEqual([ELECTRICITY_MAX_KWH, ELECTRICITY_MAX_PRICE_HUNDREDTHS], [1000000, 200000]);
  for (const [raw, message] of [
    ['', TEXTER.heltal], ['x', TEXTER.heltal], ['1,5', TEXTER.heltal], [1.5, TEXTER.heltal], ['0', TEXTER.minst], [0, TEXTER.minst],
    ['-1', TEXTER.minst], ['1000001', TEXTER.hogst], [1000001, TEXTER.hogst]
  ]) {
    assert.deepEqual(felen({ usageKwh: raw }), [['usageKwh', message]], String(raw));
  }
  for (const field of ['fixedPrice', 'variablePrice']) {
    for (const [raw, message] of [
      ['x', TEXTER.pris], ['1 kr', TEXTER.pris], ['-1', TEXTER.negativt], [-1, TEXTER.negativt],
      ['2000,01', TEXTER.prisHogst], [2000.01, TEXTER.prisHogst], ['1,005', TEXTER.decimaler], [1.005, TEXTER.decimaler]
    ]) {
      assert.deepEqual(felen({ [field]: raw }), [[field, message]], `${field} ${raw}`);
    }
  }
  for (const field of ['fixedFeeSek', 'variableFeeSek']) {
    assert.deepEqual(felen({ [field]: 'x' }), [[field, 'Beloppet måste vara ett tal.']]);
    assert.deepEqual(felen({ [field]: '-1' }), [[field, 'Beloppet måste vara större än 0 kr.']]);
  }
  for (const [usageKwh, fixedPrice] of [['1', '0'], ['1000000', '2000'], [1000000, 2000]]) {
    assert.equal(validateElectricityDraft({ usageKwh, fixedPrice }).ok, true, `${usageKwh} ${fixedPrice}`);
  }
});

test('(E3-2) ett avtal utan pris och avgift finns inte, och ett med bara avgift saknar priset', () => {
  assert.deepEqual(validateElectricityDraft(UTKAST), { ok: true, value: VARDE });
  for (const tomt of ['', ' ', null, undefined]) {
    for (const avgift of ['', '0', undefined]) {
      assert.deepEqual(validateElectricityDraft({ ...UTKAST, fixedPrice: tomt, fixedFeeSek: avgift }), { ok: true, value: { ...VARDE, fixed: null } });
      assert.deepEqual(validateElectricityDraft({ ...UTKAST, variablePrice: tomt, variableFeeSek: avgift }), { ok: true, value: { ...VARDE, variable: null } });
    }
  }
  assert.deepEqual(validateElectricityDraft({ ...UTKAST, fixedFeeSek: '' }), { ok: true, value: { ...VARDE, fixed: { priceHundredths: 12550, feeOre: 0 } } });
  assert.deepEqual(validateElectricityDraft({ ...UTKAST, variablePrice: '-0' }), { ok: true, value: { ...VARDE, variable: { priceHundredths: 0, feeOre: 5900 } } });
  assert.deepEqual(felen({ fixedPrice: '' }), [['fixedPrice', TEXTER.saknas]]);
  assert.deepEqual(felen({ variablePrice: '' }), [['variablePrice', TEXTER.saknas]]);
  assert.deepEqual(felen({ fixedPrice: '', variablePrice: '' }), [['fixedPrice', TEXTER.saknas], ['variablePrice', TEXTER.saknas]]);
  assert.deepEqual(felen({ fixedPrice: '', fixedFeeSek: '', variablePrice: '', variableFeeSek: '0' }), [['price', TEXTER.inget]]);
});

test('(E3-2) felen kommer i fältens ordning', () => {
  assert.deepEqual(
    felen({ usageKwh: 'x', fixedPrice: 'x', fixedFeeSek: 'x', variablePrice: 'x', variableFeeSek: 'x' }).map(([field]) => field),
    ['usageKwh', 'fixedPrice', 'fixedFeeSek', 'variablePrice', 'variableFeeSek']
  );
  for (const inget of [{}, null, undefined, 'x', []]) {
    assert.deepEqual(validateElectricityDraft(inget).errors.map(({ field }) => field), ['usageKwh', 'price']);
  }
});

test('(E3-3) kostnaden för exemplet, för ett avtal och för de största värdena', () => {
  const kostnad = electricityCost(VARDE);
  assert.deepEqual(kostnad, { fixed: { yearOre: 686300, monthOre: 57192 }, variable: { yearOre: 562050, monthOre: 46838 } });
  assert.deepEqual(electricityCost({ ...VARDE, fixed: null }), { ...kostnad, fixed: null });
  assert.deepEqual(electricityCost({ ...VARDE, variable: null }), { ...kostnad, variable: null });
  // 1 kWh för 0,50 öre: halva uppåt till 1 öre.
  assert.deepEqual(electricityCost({ usageKwh: 1, fixed: { priceHundredths: 50, feeOre: 0 }, variable: { priceHundredths: 49, feeOre: 0 } }), {
    fixed: { yearOre: 1, monthOre: 0 }, variable: { yearOre: 0, monthOre: 0 }
  });
  const ar = (1000000n * 200000n) / 100n + 12n * BigInt(MAX_ORE);
  const storst = { priceHundredths: 200000, feeOre: MAX_ORE };
  assert.deepEqual(electricityCost({ usageKwh: 1000000, fixed: storst, variable: null }).fixed, {
    yearOre: Number(ar), monthOre: Number((2n * ar + 12n) / 24n)
  });
});

test('(E3-3) texterna för avtalen och de tre jämförelserna', () => {
  const { fixed, variable } = electricityCost(VARDE);
  assert.equal(electricityText('Fast avtal', fixed), 'Fast avtal: 571,92\u00a0kr per månad, 6\u00a0863,00\u00a0kr per år.');
  assert.equal(electricityText('Rörligt avtal', variable), 'Rörligt avtal: 468,38\u00a0kr per månad, 5\u00a0620,50\u00a0kr per år.');
  assert.equal(comparisonText({ fixed, variable }), 'Rörligt avtal är 1\u00a0242,50\u00a0kr billigare per år med de här priserna.');
  assert.equal(comparisonText({ fixed: variable, variable: fixed }), 'Fast avtal är 1\u00a0242,50\u00a0kr billigare per år med de här priserna.');
  assert.equal(comparisonText({ fixed, variable: { ...fixed } }), 'Avtalen kostar lika mycket med de här priserna.');
  // Samma månad men ett öre på året.
  assert.equal(
    comparisonText({ fixed: { yearOre: 1200, monthOre: 100 }, variable: { yearOre: 1201, monthOre: 100 } }),
    'Fast avtal är 0,01\u00a0kr billigare per år med de här priserna.'
  );
  assert.equal(comparisonText({ fixed, variable: null }), '');
  assert.equal(comparisonText({ fixed: null, variable }), '');
});

test('(E3-3) funktionerna kastar för annat än validerad indata', () => {
  const { fixed } = VARDE;
  for (const varde of [
    null, [], {}, { ...VARDE, usageKwh: 0 }, { ...VARDE, usageKwh: 1000001 }, { ...VARDE, usageKwh: 1.5 }, { ...VARDE, usageKwh: 1n },
    { ...VARDE, fixed: null, variable: null }, { ...VARDE, fixed: undefined }, { ...VARDE, variable: undefined },
    { ...VARDE, fixed: { ...fixed, priceHundredths: -1 } }, { ...VARDE, fixed: { ...fixed, priceHundredths: 200001 } },
    { ...VARDE, variable: { ...fixed, feeOre: -1 } }, { ...VARDE, variable: { ...fixed, feeOre: MAX_ORE + 1 } }, { ...VARDE, fixed: { ...fixed, feeOre: NaN } }
  ]) {
    kastar('electricityCost', () => electricityCost(varde));
  }
  const cost = { yearOre: 12, monthOre: 1 };
  for (const [namn, varde] of [['', cost], [null, cost], ['x', null], ['x', {}], ['x', { ...cost, monthOre: -1 }], ['x', { ...cost, yearOre: 1.5 }]]) {
    kastar('electricityText', () => electricityText(namn, varde));
  }
  for (const varde of [null, {}, { fixed: cost }, { fixed: cost, variable: {} }, { fixed: { ...cost, yearOre: NaN }, variable: cost }]) {
    kastar('comparisonText', () => comparisonText(varde));
  }
});
