import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KIND_BY_CATEGORY_TYPE, STANDARD_CATEGORIES } from '../src/core/category.js';
import { COMPARISONS, compareCosts, householdCosts, householdSize } from '../src/core/comparison.js';
import { CONSUMER_COSTS } from '../src/core/consumer-costs.js';

// (JF2), (JF3) ARKITEKTUR.md, "Etapp 6.5: jämförelse med Konsumentverkets siffror".

const costs = (household) => householdCosts(household, CONSUMER_COSTS);
const FAMILJ = Object.freeze({ age25to50: 2, age4to6: 1, age7to10: 1 });
const rad = (category, perMonthOre, kind = 'expense') => ({ kind, category, perMonthOre });
const MÅNADER = Object.freeze(['2026-09', '2026-10', '2026-11']);
const jämför = (rows, household = { age25to50: 1 }, months = MÅNADER) => compareCosts(rows, months, household, CONSUMER_COSTS);
const deras = (household) => Object.fromEntries(jämför([rad('groceries', [1, 1, 1])], household).map(({ key, theirsOre }) => [key, theirsOre]));

test('(JF2) källans familj och en ensam 18-24-åring', () => {
  assert.equal(costs(FAMILJ).food, 853000);
  assert.deepEqual(deras(FAMILJ), { groceries: 910000, clothing: 400000, mobileInternet: null, subscription: 83000, electricity: 109000, home: 158000 });
  assert.deepEqual(deras({ age18to24: 1 }), { groceries: 308000, clothing: 88000, mobileInternet: 101000, subscription: 73000, electricity: 50000, home: 93000 });
});

test('(JF2) en post per person räknas gånger antalet, en per hushåll på storleken', () => {
  assert.equal(householdSize(FAMILJ), 4);
  assert.equal(costs({ age51to70: 3 }).clothing, 240000);
  assert.equal(costs({ age51to70: 3 }).water, 69000);
  assert.equal(costs({ age0: 7 }).electricity, 161000);
  assert.deepEqual(Object.keys(costs({ age0: 1 })).sort(), ['food', ...CONSUMER_COSTS.posts.map(({ key }) => key).filter((key) => !key.startsWith('food'))].sort());
});

test('(JF2) lunchregeln: 15-17 år äter lunch på annat håll, 18-24 år hemma, i varje grupp', () => {
  const [allt, utan] = ['foodAllMeals', 'foodWithoutWeekdayLunch'].map((key) => CONSUMER_COSTS.posts.find((post) => post.key === key).perPerson);
  for (const [index, { key }] of CONSUMER_COSTS.people.entries()) {
    assert.equal(costs({ [key]: 1 }).food, index <= 5 ? utan[key] : allt[key], key);
  }
  assert.deepEqual([costs({ age15to17: 1 }).food, costs({ age18to24: 1 }).food], [239000, 287000]);
});

test('(JF2) mobil och internet jämförs inte med någon i de fyra yngsta grupperna, och bara den raden', () => {
  for (const [index, { key }] of CONSUMER_COSTS.people.entries()) {
    const rader = jämför([rad('mobile', [100, 100, 100])], { age25to50: 1, [key]: key === 'age25to50' ? 2 : 1 });
    const mobil = rader.find((row) => row.key === 'mobileInternet');
    assert.deepEqual([mobil.theirsOre, mobil.differenceOre], index <= 3 ? [null, null] : [124000, 100 - 124000], key);
    assert.equal(rader.filter(({ theirsOre }) => theirsOre === null).length, index <= 3 ? 1 : 0, key);
  }
  assert.notEqual(deras({ age25to50: 1, age0: 0 }).mobileInternet, null);
});

test('(JF2) snittet räknas över månaderna med någon utgift, och halva öret avrundas uppåt', () => {
  const mat = (rows, months) => jämför(rows, undefined, months)[0].yoursOre;
  assert.equal(mat([rad('groceries', [600000, 0, 700001])]), 650001);
  // En utgift i en annan kategori gör att månaden räknas.
  assert.equal(mat([rad('groceries', [600000, 0, 700001]), rad('egen-gym', [0, 1, 0])]), 433334);
  // Inkomster och sparande gör det inte, och räknas aldrig som utgift.
  assert.equal(mat([rad('groceries', [600000, 0, 700001]), rad('salary', [0, 9, 0], 'income'), rad('buffer', [0, 9, 0], 'saving'), rad('groceries', [5, 5, 5], 'income')]), 650001);
  const [, , mobil] = jämför([rad('mobile', [100, 200, 300]), rad('internet', [10, 20, 30])]);
  assert.deepEqual([mobil.label, mobil.yoursOre, mobil.differenceOre], ['Mobil och internet', 220, 220 - 101000]);
  assert.deepEqual(jämför([rad('groceries', [0, 0, 0]), rad('salary', [1, 1, 1], 'income')]), []);
  assert.deepEqual(jämför([]), []);
});

test('(JF2) ett tomt, för stort eller okänt hushåll avvisas', () => {
  const STORLEK = (size) => ({ name: 'RangeError', message: `householdCosts kräver ett hushåll med 1 till 7 personer, fick ${size}.` });
  assert.throws(() => costs({}), STORLEK(0));
  assert.throws(() => costs({ age0: 0 }), STORLEK(0));
  assert.throws(() => costs({ age0: 4, age71plus: 4 }), STORLEK(8));
  assert.equal(costs({ age0: 3, age71plus: 4 }).homeInsurance, 39000);
  for (const household of [{ age99: 1 }, { age0: -1, age71plus: 2 }, { age0: 1.5 }, { age0: '1' }]) {
    const key = Object.keys(household)[0];
    assert.throws(() => costs(household), { name: 'RangeError', message: `householdCosts kräver ett antal från och med 0 i en känd åldersgrupp, fick "${key}".` });
  }
});

test('(JF3) varje kategori och post finns, är en utgift och står en gång', () => {
  const kategorier = COMPARISONS.flatMap(({ categories }) => categories);
  const poster = COMPARISONS.flatMap(({ posts }) => posts);
  assert.equal(new Set(kategorier).size, kategorier.length);
  assert.equal(new Set(poster).size, poster.length);
  for (const key of kategorier) {
    assert.equal(KIND_BY_CATEGORY_TYPE[STANDARD_CATEGORIES.find((category) => category.key === key)?.type], 'expense', key);
  }
  const finns = Object.keys(costs({ age25to50: 1 }));
  assert.deepEqual(poster.filter((key) => !finns.includes(key)), []);
  assert.deepEqual(COMPARISONS.map(({ label }) => label), ['Mat & dagligvaror', 'Kläder', 'Mobil och internet', 'Streaming & prenumerationer', 'El', 'Hem']);
  assert.equal(Object.isFrozen(COMPARISONS) && COMPARISONS.every((row) => Object.isFrozen(row) && Object.isFrozen(row.posts) && Object.isFrozen(row.categories)), true);
});
