import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CAR_MAX_CONSUMPTION_HUNDREDTHS,
  CAR_MAX_FUEL_PRICE_ORE,
  CAR_MAX_MIL,
  carCost,
  validateCarDraft
} from '../src/core/car.js';

// ARKITEKTUR.md, "Etapp 3", (E3-4) och (E3-5). Facit är uträknat med BigInt.

const MAX_ORE = 999999999;
const UTKAST = {
  mil: '1500', consumption: '0,65', fuelPrice: '18,49', insuranceSek: '450', interestSek: '300', taxSek: '1200',
  depreciationSek: '18000', otherSek: '4000'
};
const VARDE = {
  mil: 1500, consumptionHundredths: 65, fuelPriceOre: 1849, insuranceOre: 45000, interestOre: 30000, taxOre: 120000,
  depreciationOre: 1800000, otherOre: 400000
};
const NOLL = { mil: 1000, consumptionHundredths: 0, fuelPriceOre: 0, insuranceOre: 0, interestOre: 0, taxOre: 0, depreciationOre: 0, otherOre: 0 };
const INGEN_KOSTNAD = [['cost', 'Fyll i minst en kostnad.']];

function felen(draft) {
  const result = validateCarDraft(draft);
  assert.deepEqual(Object.keys(result), ['ok', 'errors']);
  return result.errors.map(({ field, message }) => [field, message]);
}

test('(E3-4) varje rad i feltabellen, som text och som tal', () => {
  assert.deepEqual([CAR_MAX_MIL, CAR_MAX_CONSUMPTION_HUNDREDTHS, CAR_MAX_FUEL_PRICE_ORE], [50000, 10000, 100000]);
  const rader = {
    mil: [
      [['', 'x', '1,5', 1.5], 'Antalet mil måste vara ett heltal, till exempel 1500.'],
      [['0', 0, '-1'], 'Antalet mil måste vara minst 1.'],
      [['50001', 50001], 'Antalet mil får vara högst 50\u00a0000.']
    ],
    consumption: [
      [['x', NaN], 'Förbrukningen måste vara ett tal, till exempel 0,65.'],
      [['-0,01', -0.01], 'Förbrukningen kan inte vara negativ.'],
      [['100,01', 100.01], 'Förbrukningen får vara högst 100 per mil.'],
      [['0,655', 0.655], 'Förbrukningen får ha högst två decimaler.']
    ],
    fuelPrice: [
      [['x', NaN], 'Priset måste vara ett tal, till exempel 18,50.'],
      [['-0,01', -0.01], 'Priset kan inte vara negativt.'],
      [['1000,01', 1000.01], 'Priset får vara högst 1000 kr.'],
      [['18,499', 18.499], 'Priset får ha högst två decimaler.']
    ]
  };
  for (const [field, delar] of Object.entries(rader)) {
    for (const [varden, message] of delar) {
      for (const raw of varden) {
        assert.deepEqual(felen({ ...UTKAST, [field]: raw }), [[field, message]], `${field} ${raw}`);
      }
    }
  }
  for (const field of ['insuranceSek', 'interestSek', 'taxSek', 'depreciationSek', 'otherSek']) {
    assert.deepEqual(felen({ ...UTKAST, [field]: 'x' }), [[field, 'Beloppet måste vara ett tal.']]);
  }
  assert.deepEqual(validateCarDraft(UTKAST), { ok: true, value: VARDE });
  assert.equal(validateCarDraft({ mil: 50000, consumption: 100, fuelPrice: 1000 }).ok, true);
  assert.deepEqual(felen(Object.fromEntries(Object.keys(UTKAST).map((field) => [field, 'x']))).map(([field]) => field), Object.keys(UTKAST));
});

test('(E3-4) förbrukningen och priset hör ihop, och minst en kostnad krävs', () => {
  for (const tomt of ['', ' ', null, undefined]) {
    assert.deepEqual(felen({ ...UTKAST, consumption: tomt }), [['consumption', 'Fyll i förbrukningen per mil också.']]);
    assert.deepEqual(felen({ ...UTKAST, fuelPrice: tomt }), [['fuelPrice', 'Fyll i priset per liter eller kWh också.']]);
    assert.deepEqual(
      validateCarDraft({ ...UTKAST, consumption: tomt, fuelPrice: tomt }),
      { ok: true, value: { ...VARDE, consumptionHundredths: 0, fuelPriceOre: 0 } }
    );
  }
  assert.deepEqual(felen({ mil: '1000' }), INGEN_KOSTNAD);
  assert.deepEqual(felen({ mil: '1000', consumption: '0', fuelPrice: '0', insuranceSek: '0', interestSek: '0', taxSek: '0', depreciationSek: '0', otherSek: '0' }), INGEN_KOSTNAD);
  assert.deepEqual(felen({ mil: '1', consumption: '0,01', fuelPrice: '0,01' }), INGEN_KOSTNAD, 'drivmedlet blir noll öre');
  for (const inget of [{}, null, 'x', []]) {
    assert.deepEqual(felen(inget).map(([field]) => field), ['mil']);
  }
});

test('(E3-5) kostnaden och delarna för exemplet', () => {
  assert.deepEqual(carCost(VARDE), {
    yearOre: 5022775,
    monthOre: 418565,
    perMilOre: 3349,
    parts: [
      { label: 'Drivmedel', ore: 1802775 },
      { label: 'Värdeminskning', ore: 1800000 },
      { label: 'Försäkring', ore: 540000 },
      { label: 'Ränta och avgifter på billånet', ore: 360000 },
      { label: 'Skatt', ore: 120000 },
      { label: 'Övrigt', ore: 400000 }
    ]
  });
});

test('(E3-5) varje kostnad för sig, halva uppåt och de största värdena', () => {
  const ensam = [
    [{ consumptionHundredths: 7, fuelPriceOre: 11 }, 'Drivmedel', 770],
    [{ depreciationOre: 13 }, 'Värdeminskning', 13],
    [{ insuranceOre: 17 }, 'Försäkring', 204],
    [{ interestOre: 19 }, 'Ränta och avgifter på billånet', 228],
    [{ taxOre: 23 }, 'Skatt', 23],
    [{ otherOre: 29 }, 'Övrigt', 29]
  ];
  for (const [andring, label, ore] of ensam) {
    const kostnad = carCost({ ...NOLL, ...andring });
    assert.deepEqual([kostnad.yearOre, kostnad.parts], [ore, [{ label, ore }]], label);
  }
  assert.deepEqual(carCost({ ...NOLL, mil: 2, taxOre: 5 }), { yearOre: 5, monthOre: 0, perMilOre: 3, parts: [{ label: 'Skatt', ore: 5 }] });
  assert.equal(carCost({ ...NOLL, mil: 1, taxOre: 6 }).monthOre, 1);
  assert.equal(carCost({ ...NOLL, mil: 1, consumptionHundredths: 5, fuelPriceOre: 10 }).yearOre, 1);

  const stort = { mil: 50000, consumptionHundredths: 10000, fuelPriceOre: 100000, insuranceOre: MAX_ORE, interestOre: MAX_ORE, taxOre: MAX_ORE, depreciationOre: MAX_ORE, otherOre: MAX_ORE };
  const ar = (50000n * 10000n * 100000n) / 100n + 27n * BigInt(MAX_ORE);
  const { yearOre, monthOre, perMilOre } = carCost(stort);
  assert.deepEqual([yearOre, monthOre, perMilOre], [Number(ar), Number((2n * ar + 12n) / 24n), Number((2n * ar + 50000n) / 100000n)]);
});

test('(E3-5) carCost kastar för annat än validerad indata', () => {
  const fel = [null, [], {}, NOLL, { ...VARDE, mil: 0 }, { ...VARDE, mil: 50001 }, { ...VARDE, consumptionHundredths: 10001 }, { ...VARDE, fuelPriceOre: 100001 }];
  for (const key of Object.keys(VARDE)) {
    fel.push({ ...VARDE, [key]: undefined }, { ...VARDE, [key]: -1 }, { ...VARDE, [key]: 1.5 }, { ...VARDE, [key]: 1n });
  }
  for (const key of ['insuranceOre', 'interestOre', 'taxOre', 'depreciationOre', 'otherOre']) {
    fel.push({ ...VARDE, [key]: MAX_ORE + 1 });
  }
  for (const varde of fel) {
    assert.throws(() => carCost(varde), (error) => error instanceof RangeError && error.message === 'carCost kräver validerad indata.');
  }
});
