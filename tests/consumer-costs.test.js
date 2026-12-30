import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { COMPARISON_VISIBLE } from '../src/core/comparison-visible.js';
import { CONSUMER_COSTS } from '../src/core/consumer-costs.js';
import { isValidIsoDate } from '../src/core/dates.js';

// (JF1) ARKITEKTUR.md, "Etapp 6.5: jämförelse med Konsumentverkets siffror".

const { people, posts } = CONSUMER_COSTS;
const post = (key) => posts.find((candidate) => candidate.key === key);

test('(JF1) jämförelsen är avstängd tills användaren har jämfört siffrorna med PDF:en', () => {
  assert.equal(COMPARISON_VISIBLE, false);
});

test('(JF1) varje tal är underlagets, och README räknar upp samma tal', async () => {
  const underlag = JSON.parse(await fs.readFile(new URL('../utkast/varden/konsumentverket.json', import.meta.url), 'utf8'));
  assert.deepEqual(CONSUMER_COSTS, underlag);
  const readme = (await fs.readFile(new URL('../README.md', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const kronor = (ore) => (ore === 0 ? '\u2013' : String(ore / 100).replace(/\B(?=(\d{3})+$)/g, ' '));
  for (const { label, perPerson, perHousehold } of posts) {
    const row = `| ${[label, ...(perHousehold ?? people.map(({ key }) => perPerson[key])).map(kronor)].join(' | ')} |\n`;
    assert.equal(readme.split(row).length - 1, 1, row);
  }
});

test('(JF1) formen: en sort per post, varje grupp och storlek, och allt fryst', () => {
  const { year, source, url, checked, maxHousehold } = CONSUMER_COSTS;
  assert.deepEqual([Number.isInteger(year), source, url.startsWith('https://'), isValidIsoDate(checked), maxHousehold], [true, 'Konsumentverket', true, true, 7]);
  const keys = people.map(({ key }) => key);
  assert.equal(new Set(keys).size, 10);
  assert.equal(new Set(posts.map(({ key }) => key)).size, posts.length);
  for (const { key, label, perPerson, perHousehold } of posts) {
    assert.equal((perPerson === undefined) !== (perHousehold === undefined), true, key);
    assert.notEqual(label, '');
    if (perPerson !== undefined) {
      assert.deepEqual(Object.keys(perPerson), keys, key);
      assert.equal(Object.values(perPerson).every((ore) => Number.isSafeInteger(ore) && ore >= 0), true, key);
    } else {
      assert.equal(perHousehold.length === maxHousehold && perHousehold.every((ore) => Number.isSafeInteger(ore) && ore > 0), true, key);
    }
  }
  const frozen = (value) => typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(frozen));
  assert.equal(frozen(CONSUMER_COSTS), true);
});

test('(JF1) källans egna summor och exempel stämmer', () => {
  const perPerson = posts.filter((row) => row.perPerson !== undefined && !row.key.startsWith('food'));
  assert.deepEqual(people.map(({ key }) => perPerson.reduce((sum, row) => sum + row.perPerson[key], 0) / 100), [3030, 2820, 2030, 2140, 2150, 2490, 2290, 2250, 2150, 1980]);
  const perHousehold = posts.filter((row) => row.perHousehold !== undefined);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((index) => perHousehold.reduce((sum, row) => sum + row.perHousehold[index], 0) / 100), [3760, 4660, 5870, 6970, 7980, 8940, 9980]);
  for (const [key, alone, share] of [['electricity', 500, 270], ['water', 230, 230], ['consumables', 210, 140], ['homeEquipment', 930, 400], ['internetMobile', 1010, 430], ['homeInsurance', 150, 70]]) {
    const values = post(key).perHousehold;
    assert.deepEqual([values[0] / 100, Math.round(values[3] / 4000) * 10], [alone, share], key);
  }
});
