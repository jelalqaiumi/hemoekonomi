import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  CATEGORY_TYPES,
  CATEGORY_TYPE_LABELS,
  GOALS_CATEGORY_KEY,
  KIND_BY_CATEGORY_TYPE,
  STANDARD_CATEGORIES,
  CATEGORY_COLOR_LABELS,
  CATEGORY_ICON_LABELS,
  budgetRemovedText,
  checkBudgetCategory,
  checkCategoryList,
  checkCategoryNameFree,
  checkItemCategory,
  checkMoveTarget,
  findCategory,
  itemSections,
  migratedCategoryKey,
  nextFreeColor,
  removalConfirmationText,
  resolveCategories,
  validateCategoryChange,
  validateNewCategory
} from '../src/core/category.js';
import { ITEM_KINDS } from '../src/core/item.js';
import { reportRows } from '../src/core/report.js';
import { reportCsvRows } from '../src/core/report-csv.js';

// Tabellen över standardkategorierna i ARKITEKTUR.md del 13, spec delsteg 1,
// rad för rad: namn, typ, nyckel, reserv, ikon, färg.
const TABLE = [
  ['Lön', 'income', 'salary', false, 'briefcase', 'green'],
  ['Barnbidrag', 'income', 'child_benefit', false, 'stroller', 'teal'],
  ['Underhåll', 'income', 'maintenance', false, 'handshake', 'indigo'],
  ['Bostadsbidrag', 'income', 'housing_allowance', false, 'house-coin', 'amber'],
  ['Övrig inkomst', 'income', 'other_income', true, 'coins', 'slate'],
  ['Boende', 'fixed', 'housing', false, 'house', 'blue'],
  ['El', 'fixed', 'electricity', false, 'bolt', 'amber'],
  ['Mobil', 'fixed', 'mobile', false, 'phone', 'purple'],
  ['Internet', 'fixed', 'internet', false, 'wifi', 'indigo'],
  ['Bil/Transport', 'fixed', 'transport', false, 'car', 'orange'],
  ['Försäkringar', 'fixed', 'insurance', false, 'shield', 'teal'],
  ['Streaming & prenumerationer', 'fixed', 'subscription', false, 'play', 'raspberry'],
  ['Lån & krediter', 'fixed', 'loan', false, 'bank', 'brown'],
  ['Övrig fast kostnad', 'fixed', 'other_fixed', true, 'receipt', 'slate'],
  ['Mat & dagligvaror', 'variable', 'groceries', false, 'basket', 'green'],
  ['Restaurang & café', 'variable', 'restaurants', false, 'cup', 'orange'],
  ['Kläder', 'variable', 'clothing', false, 'shirt', 'purple'],
  ['Hälsa & apotek', 'variable', 'health', false, 'pill', 'raspberry'],
  ['Nöje', 'variable', 'entertainment', false, 'ticket', 'amber'],
  ['Hem & inredning', 'variable', 'home', false, 'sofa', 'brown'],
  ['Barn', 'variable', 'children', false, 'teddy', 'teal'],
  ['Övrigt', 'variable', 'other_variable', true, 'tag', 'slate'],
  ['Buffert', 'savings', 'buffer', false, 'umbrella', 'blue'],
  ['Sparmål', 'savings', 'goals', false, 'target', 'amber'],
  ['Pension & fonder', 'savings', 'investments', false, 'chart-up', 'indigo'],
  ['Övrigt sparande', 'savings', 'other_savings', true, 'piggy-bank', 'slate']
];

const STANDARD = () => resolveCategories([], []);

function setting(fields) {
  return { key: 'electricity', name: null, icon: null, color: null, hidden: false, ...fields };
}

function custom(fields) {
  return { id: 'c1', type: 'variable', name: 'Gym', icon: 'tag', color: 'blue', hidden: false, ...fields };
}

function category(fields) {
  return {
    key: 'electricity', type: 'fixed', name: 'El', icon: 'bolt', color: 'amber',
    standard: true, reserve: false, hidden: false, ...fields
  };
}

function throwsExactly(fn, message) {
  assert.throws(fn, (error) => {
    assert.equal(error instanceof RangeError, true, `fel typ: ${error}`);
    assert.equal(error.message, message);
    return true;
  });
}

test('(KM1) STANDARD_CATEGORIES är tabellen över standardkategorierna, rad för rad, och fryst', () => {
  const expected = TABLE.map(([name, type, key, reserve, icon, color]) => ({ key, type, name, icon, color, reserve }));
  assert.equal(STANDARD_CATEGORIES.length, TABLE.length);
  STANDARD_CATEGORIES.forEach((row, i) => {
    assert.deepEqual({ ...row }, expected[i], `rad ${i}`);
    assert.deepEqual(Object.keys(row).sort(), ['color', 'icon', 'key', 'name', 'reserve', 'type']);
    assert.equal(Object.isFrozen(row), true, `rad ${i} är inte fryst`);
  });
  assert.equal(Object.isFrozen(STANDARD_CATEGORIES), true);
  assert.throws(() => {
    STANDARD_CATEGORIES[0].name = 'x';
  }, TypeError);
  assert.throws(() => {
    STANDARD_CATEGORIES.push({});
  }, TypeError);
});

test('(KM2) exakt en reservkategori per typ, med färgen slate', () => {
  const reserves = STANDARD_CATEGORIES.filter((row) => row.reserve);
  assert.deepEqual(reserves.map((row) => [row.type, row.key, row.color]), [
    ['income', 'other_income', 'slate'],
    ['fixed', 'other_fixed', 'slate'],
    ['variable', 'other_variable', 'slate'],
    ['savings', 'other_savings', 'slate']
  ]);
  for (const row of STANDARD_CATEGORIES) {
    assert.equal(typeof row.reserve, 'boolean', row.key);
  }
});

test('(KM3) typerna, deras etiketter och slag ordagrant, och slagen är ITEM_KINDS', () => {
  assert.deepEqual([...CATEGORY_TYPES], ['income', 'fixed', 'variable', 'savings']);
  assert.deepEqual({ ...CATEGORY_TYPE_LABELS }, { income: 'Inkomst', fixed: 'Fast kostnad', variable: 'Rörlig utgift', savings: 'Sparande' });
  assert.deepEqual({ ...KIND_BY_CATEGORY_TYPE }, { income: 'income', fixed: 'expense', variable: 'expense', savings: 'saving' });
  assert.deepEqual(Object.keys(CATEGORY_TYPE_LABELS).sort(), [...CATEGORY_TYPES].sort());
  assert.deepEqual(Object.keys(KIND_BY_CATEGORY_TYPE).sort(), [...CATEGORY_TYPES].sort());
  assert.deepEqual([...new Set(Object.values(KIND_BY_CATEGORY_TYPE))].sort(), [...ITEM_KINDS].sort());
  for (const value of [CATEGORY_TYPES, CATEGORY_TYPE_LABELS, KIND_BY_CATEGORY_TYPE]) {
    assert.equal(Object.isFrozen(value), true);
  }
  assert.equal(GOALS_CATEGORY_KEY, 'goals');
});

test('(KM4) CATEGORY_ICONS är ikonkolumnen i tabellens ordning, utan dubbletter och med rätt form', () => {
  assert.deepEqual([...CATEGORY_ICONS], TABLE.map((row) => row[4]));
  assert.equal(new Set(CATEGORY_ICONS).size, CATEGORY_ICONS.length);
  for (const icon of CATEGORY_ICONS) {
    assert.match(icon, /^[a-z][a-z0-9-]{0,31}$/);
  }
  assert.equal(Object.isFrozen(CATEGORY_ICONS), true);
});

test('(KM5) CATEGORY_COLORS ordagrant, och inom en typ har ingen färg två standardkategorier', () => {
  assert.deepEqual([...CATEGORY_COLORS], ['blue', 'green', 'teal', 'amber', 'orange', 'raspberry', 'purple', 'indigo', 'brown', 'slate']);
  assert.equal(Object.isFrozen(CATEGORY_COLORS), true);
  for (const type of CATEGORY_TYPES) {
    const colors = STANDARD_CATEGORIES.filter((row) => row.type === type).map((row) => row.color);
    assert.equal(new Set(colors).size, colors.length, type);
  }
});

test('(KM6) resolveCategories([], []) ger 26 kategorier typ för typ med reserven sist', () => {
  const result = STANDARD();
  assert.equal(result.length, 26);
  const expected = [];
  for (const type of CATEGORY_TYPES) {
    const rows = TABLE.filter((row) => row[1] === type);
    expected.push(...rows.filter((row) => !row[3]), ...rows.filter((row) => row[3]));
  }
  assert.deepEqual(result, expected.map(([name, type, key, reserve, icon, color]) => ({
    key, type, name, icon, color, standard: true, reserve, hidden: false
  })));
  for (const item of result) {
    assert.deepEqual(Object.keys(item).sort(), ['color', 'hidden', 'icon', 'key', 'name', 'reserve', 'standard', 'type']);
  }
});

test('(KM7) egna kategorier sorteras på namn i svensk ordning och vid lika namn på id', () => {
  assert.equal(new Intl.Collator('sv').compare('Ångbåt', 'Zebra') > 0, true);
  assert.equal(new Intl.Collator('en').compare('Ångbåt', 'Zebra') < 0, true);
  for (const order of [['Zebra', 'Ångbåt'], ['Ångbåt', 'Zebra']]) {
    const result = resolveCategories([], order.map((name) => custom({ id: `id-${name}`, name })));
    const variable = result.filter((item) => item.type === 'variable').map((item) => item.name);
    assert.deepEqual(variable.slice(-4), ['Barn', 'Zebra', 'Ångbåt', 'Övrigt']);
    const zebra = result.find((item) => item.name === 'Zebra');
    assert.deepEqual(zebra, { key: 'id-Zebra', type: 'variable', name: 'Zebra', icon: 'tag', color: 'blue', standard: false, reserve: false, hidden: false });
  }
  for (const ids of [['b', 'a'], ['a', 'b']]) {
    const result = resolveCategories([], ids.map((id) => custom({ id, name: 'Gym' })));
    assert.deepEqual(result.filter((item) => !item.standard).map((item) => item.key), ['a', 'b'], ids.join());
  }
});

test('(KM8) en inställning ändrar namn, ikon och färg men aldrig nyckeln; null ger standardvärdet', () => {
  const changed = resolveCategories([setting({ name: 'Elräkning', icon: 'car', color: 'blue' })], []);
  assert.deepEqual(findCategory(changed, 'electricity'), category({ name: 'Elräkning', icon: 'car', color: 'blue' }));
  const unchanged = resolveCategories([setting({})], []);
  assert.deepEqual(findCategory(unchanged, 'electricity'), category({}));
  assert.equal(findCategory(changed, 'Elräkning'), null);
});

test('(KM9) hidden från en inställning och från en egen kategori, och en dold reserv avvisas med R7', () => {
  const result = resolveCategories([setting({ hidden: true })], [custom({ hidden: true })]);
  assert.equal(findCategory(result, 'electricity').hidden, true);
  assert.equal(findCategory(result, 'c1').hidden, true);
  assert.equal(findCategory(result, 'housing').hidden, false);
  const reserve = resolveCategories([setting({ key: 'other_fixed', name: 'Rest', hidden: false })], []);
  assert.deepEqual(findCategory(reserve, 'other_fixed'), category({
    key: 'other_fixed', name: 'Rest', icon: 'receipt', color: 'slate', reserve: true
  }));
  throwsExactly(() => resolveCategories([setting({ key: 'other_fixed', hidden: true })], []),
    'resolveCategories kräver att reservkategorin other_fixed inte är dold.');
});

test('(KM10) varje spärr i resolveCategories ger sitt meddelande ordagrant', () => {
  const cases = [
    [() => resolveCategories('x', []), 'resolveCategories kräver inställningarna som en lista.'],
    [() => resolveCategories([null], []), 'resolveCategories kräver att inställning 0 är ett objekt.'],
    [() => resolveCategories([setting({}), []], []), 'resolveCategories kräver att inställning 1 är ett objekt.'],
    [() => resolveCategories([setting({ extra: 1 })], []), 'resolveCategories kräver att inställning 0 har exakt fälten color, hidden, icon, key och name.'],
    [() => resolveCategories([{ key: 'electricity', name: null, icon: null, color: null }], []), 'resolveCategories kräver att inställning 0 har exakt fälten color, hidden, icon, key och name.'],
    [() => resolveCategories([setting({ key: 'gym' })], []), 'resolveCategories kräver att inställning 0 gäller en standardkategori, fick "gym".'],
    [() => resolveCategories([setting({ key: 1n })], []), 'resolveCategories kräver att inställning 0 gäller en standardkategori, fick "1".'],
    [() => resolveCategories([setting({ key: Symbol('x') })], []), 'resolveCategories kräver att inställning 0 gäller en standardkategori, fick "Symbol(x)".'],
    [() => resolveCategories([setting({}), setting({ hidden: true })], []), 'resolveCategories kräver högst en inställning per kategori, fick "electricity" två gånger.'],
    [() => resolveCategories([setting({ hidden: 'ja' })], []), 'resolveCategories kräver att inställning 0 har hidden som sant eller falskt.'],
    [() => resolveCategories([setting({ key: 'other_income', hidden: true })], []), 'resolveCategories kräver att reservkategorin other_income inte är dold.'],
    [() => resolveCategories([setting({ name: ' El' })], []), 'resolveCategories kräver att inställning 0 har ett giltigt namn eller null.'],
    [() => resolveCategories([setting({ name: '' })], []), 'resolveCategories kräver att inställning 0 har ett giltigt namn eller null.'],
    [() => resolveCategories([setting({ name: 'a'.repeat(41) })], []), 'resolveCategories kräver att inställning 0 har ett giltigt namn eller null.'],
    [() => resolveCategories([setting({ name: 42 })], []), 'resolveCategories kräver att inställning 0 har ett giltigt namn eller null.'],
    [() => resolveCategories([setting({ name: undefined })], []), 'resolveCategories kräver att inställning 0 har ett giltigt namn eller null.'],
    [() => resolveCategories([setting({ name: 1n })], []), 'resolveCategories kräver att inställning 0 har ett giltigt namn eller null.'],
    [() => resolveCategories([setting({ icon: 'x' })], []), 'resolveCategories kräver att inställning 0 har en känd ikon eller null.'],
    [() => resolveCategories([setting({ color: 'red' })], []), 'resolveCategories kräver att inställning 0 har en känd färg eller null.'],
    [() => resolveCategories([], 'x'), 'resolveCategories kräver de egna kategorierna som en lista.'],
    [() => resolveCategories([], [null]), 'resolveCategories kräver att egen kategori 0 är ett objekt.'],
    [() => resolveCategories([], [custom({}), [1]]), 'resolveCategories kräver att egen kategori 1 är ett objekt.'],
    [() => resolveCategories([], [custom({ key: 'x' })]), 'resolveCategories kräver att egen kategori 0 har exakt fälten color, hidden, icon, id, name och type.'],
    [() => resolveCategories([], [custom({ id: '' })]), 'resolveCategories kräver att egen kategori 0 har ett id som inte är en standardnyckel.'],
    [() => resolveCategories([], [custom({ id: 'salary' })]), 'resolveCategories kräver att egen kategori 0 har ett id som inte är en standardnyckel.'],
    [() => resolveCategories([], [custom({ id: 1n })]), 'resolveCategories kräver att egen kategori 0 har ett id som inte är en standardnyckel.'],
    [() => resolveCategories([], [custom({ id: Symbol('x') })]), 'resolveCategories kräver att egen kategori 0 har ett id som inte är en standardnyckel.'],
    [() => resolveCategories([], [custom({}), custom({ name: 'Annat' })]), 'resolveCategories kräver unika id, fick "c1" två gånger.'],
    [() => resolveCategories([], [custom({ type: 'expense' })]), 'resolveCategories kräver att egen kategori 0 har en känd typ.'],
    [() => resolveCategories([], [custom({ name: 'Gym ' })]), 'resolveCategories kräver att egen kategori 0 har ett giltigt namn.'],
    [() => resolveCategories([], [custom({ name: null })]), 'resolveCategories kräver att egen kategori 0 har ett giltigt namn.'],
    [() => resolveCategories([], [custom({ name: undefined })]), 'resolveCategories kräver att egen kategori 0 har ett giltigt namn.'],
    [() => resolveCategories([], [custom({ name: 42 })]), 'resolveCategories kräver att egen kategori 0 har ett giltigt namn.'],
    [() => resolveCategories(new Array(1), []), 'resolveCategories kräver att inställning 0 är ett objekt.'],
    [() => resolveCategories([setting({}), , setting({ key: 'mobile' })], []), 'resolveCategories kräver att inställning 1 är ett objekt.'],
    [() => resolveCategories([], new Array(1)), 'resolveCategories kräver att egen kategori 0 är ett objekt.'],
    [() => resolveCategories([], [custom({}), , custom({ id: 'c2' })]), 'resolveCategories kräver att egen kategori 1 är ett objekt.'],
    [() => resolveCategories([], [custom({ icon: 'x' })]), 'resolveCategories kräver att egen kategori 0 har en känd ikon.'],
    [() => resolveCategories([], [custom({ color: 'red' })]), 'resolveCategories kräver att egen kategori 0 har en känd färg.'],
    [() => resolveCategories([], [custom({ hidden: 0 })]), 'resolveCategories kräver att egen kategori 0 har hidden som sant eller falskt.']
  ];
  for (const [fn, message] of cases) {
    throwsExactly(fn, message);
  }
});

test('(KM10) ordningen i resolveCategories: inställningarna före de egna, raderna i tur och ordning', () => {
  throwsExactly(() => resolveCategories([setting({ key: 'gym' })], 'x'),
    'resolveCategories kräver att inställning 0 gäller en standardkategori, fick "gym".');
  throwsExactly(() => resolveCategories([setting({ key: 'gym', hidden: 'x' })], []),
    'resolveCategories kräver att inställning 0 gäller en standardkategori, fick "gym".');
  throwsExactly(() => resolveCategories([], [custom({ id: 'salary', type: 'x' })]),
    'resolveCategories kräver att egen kategori 0 har ett id som inte är en standardnyckel.');
});

test('(KM10) C1 och C2 för varje funktion som tar kategorierna', () => {
  const calls = {
    findCategory: (list) => findCategory(list, 'housing'),
    checkItemCategory: (list) => checkItemCategory('housing', 'expense', list),
    checkBudgetCategory: (list) => checkBudgetCategory('housing', list),
    nextFreeColor: (list) => nextFreeColor('fixed', list)
  };
  for (const [name, call] of Object.entries(calls)) {
    throwsExactly(() => call('x'), `${name} kräver kategorierna som en lista.`);
    throwsExactly(() => call(undefined), `${name} kräver kategorierna som en lista.`);
    throwsExactly(() => call([...STANDARD(), 1]), `${name} kräver att post 26 är en kategori.`);
    throwsExactly(() => call(new Array(1)), `${name} kräver att post 0 är en kategori.`);
    throwsExactly(() => call([, STANDARD()[5]]), `${name} kräver att post 0 är en kategori.`);
  }
});

test('(KM10) N1 för nextFreeColor, före C1', () => {
  throwsExactly(() => nextFreeColor('expense', STANDARD()), 'nextFreeColor kräver en känd typ, fick "expense".');
  throwsExactly(() => nextFreeColor(Symbol('x'), STANDARD()), 'nextFreeColor kräver en känd typ, fick "Symbol(x)".');
  throwsExactly(() => nextFreeColor('x', 'x'), 'nextFreeColor kräver en känd typ, fick "x".');
});

test('(KM10) V1 för validateCategoryChange, före formen', () => {
  throwsExactly(() => validateCategoryChange({ name: 'Ny' }, null), 'validateCategoryChange kräver kategorin som en kategori.');
  throwsExactly(() => validateCategoryChange('x', category({ extra: 1 })), 'validateCategoryChange kräver kategorin som en kategori.');
});

test('(KM10) M1 till M3 för migratedCategoryKey, i tur och ordning', () => {
  throwsExactly(() => migratedCategoryKey('housing', 'expense', 'bills'),
    'migratedCategoryKey kräver tabellen templates, month_items eller budgets, fick "bills".');
  throwsExactly(() => migratedCategoryKey(1, 'x', Symbol('t')),
    'migratedCategoryKey kräver tabellen templates, month_items eller budgets, fick "Symbol(t)".');
  throwsExactly(() => migratedCategoryKey('housing', 'expense', 'budgets'),
    'migratedCategoryKey kräver ett slag som passar tabellen, fick "expense".');
  throwsExactly(() => migratedCategoryKey('housing', undefined, 'budgets'),
    'migratedCategoryKey kräver ett slag som passar tabellen, fick "undefined".');
  throwsExactly(() => migratedCategoryKey('housing', null, 'templates'),
    'migratedCategoryKey kräver ett slag som passar tabellen, fick "null".');
  throwsExactly(() => migratedCategoryKey(1, 'gift', 'month_items'),
    'migratedCategoryKey kräver ett slag som passar tabellen, fick "gift".');
  throwsExactly(() => migratedCategoryKey(42, 'expense', 'templates'),
    'migratedCategoryKey kräver nyckeln som en sträng, fick "42".');
  throwsExactly(() => migratedCategoryKey(Symbol('k'), null, 'budgets'),
    'migratedCategoryKey kräver nyckeln som en sträng, fick "Symbol(k)".');
});

test('(KM11) typvakten avvisar allt som inte är en kategori efter sammanslagningen', () => {
  const C2 = 'findCategory kräver att post 0 är en kategori.';
  const bad = [
    category({ extra: 1 }),
    (() => { const value = category({}); delete value.reserve; return value; })(),
    category({ key: 'other_fixed', type: 'fixed', name: 'Övrig fast kostnad', icon: 'receipt', color: 'slate', reserve: true, hidden: true }),
    category({ key: 'gym', standard: false, reserve: true }),
    category({ key: 'electricity', reserve: true }),
    category({ key: 'electricity', type: 'variable' }),
    category({ key: 'other_fixed', type: 'fixed', name: 'Övrig fast kostnad', icon: 'receipt', color: 'slate', reserve: false }),
    category({ key: 'gym', standard: true }),
    category({ name: ' El' }),
    category({ name: '' }),
    category({ name: 'a'.repeat(41) }),
    category({ icon: 'x' }),
    category({ color: 'red' }),
    category({ type: 'expense' }),
    category({ key: 'gym', standard: false, type: 'okänd' }),
    category({ name: undefined }),
    category({ key: '', standard: false }),
    category({ key: 1, standard: false }),
    category({ key: 'gym' }),
    category({ standard: false }),
    category({ standard: 'true' }),
    category({ reserve: 0 }),
    category({ hidden: 0 }),
    [],
    [1],
    new Date(),
    null,
    'electricity'
  ];
  bad.forEach((value, i) => {
    throwsExactly(() => findCategory([value], 'electricity'), C2, `fall ${i}`);
  });
  const good = [
    category({}),
    category({ key: 'gym', standard: false, hidden: true }),
    category({ key: 'gym', type: 'income', standard: false }),
    category({ key: 'other_fixed', reserve: true }),
    category({ name: 'Elräkning', icon: 'car', color: 'blue' }),
    ...STANDARD()
  ];
  for (const value of good) {
    assert.equal(findCategory([value], value.key), value);
  }
});

test('(KM12) findCategory ger kategorin, eller null för en okänd nyckel', () => {
  const list = STANDARD();
  assert.equal(findCategory(list, 'housing'), list[5]);
  assert.equal(findCategory(list, 'gym'), null);
  assert.equal(findCategory(list, 42), null);
  assert.equal(findCategory([], 'housing'), null);
});

test('(KM13) validateNewCategory prövar namn, typ, ikon och färg och samlar felen i ordning', () => {
  const valid = { name: 'Gym', type: 'variable', icon: 'tag', color: 'blue' };
  assert.deepEqual(validateNewCategory(valid), { ok: true, value: valid });
  assert.deepEqual(validateNewCategory({ ...valid, name: '  Gym  ' }), { ok: true, value: valid });

  const nameEmpty = [{ field: 'name', message: 'Kategorin måste ha ett namn.' }];
  const nameLong = [{ field: 'name', message: 'Kategorins namn får vara högst 40 tecken.' }];
  for (const name of [42, '', '   ', undefined, null]) {
    assert.deepEqual(validateNewCategory({ ...valid, name }), { ok: false, errors: nameEmpty }, String(name));
  }
  assert.equal(validateNewCategory({ ...valid, name: 'a'.repeat(40) }).ok, true);
  assert.deepEqual(validateNewCategory({ ...valid, name: 'a'.repeat(41) }), { ok: false, errors: nameLong });
  const emoji = '\u{1F600}';
  assert.deepEqual(validateNewCategory({ ...valid, name: emoji.repeat(40) }), { ok: true, value: { ...valid, name: emoji.repeat(40) } });
  assert.deepEqual(validateNewCategory({ ...valid, name: emoji.repeat(41) }), { ok: false, errors: nameLong });
  assert.deepEqual(validateNewCategory({ ...valid, name: emoji.repeat(39) + 'ab' }), { ok: false, errors: nameLong });
  assert.deepEqual(validateNewCategory({ ...valid, name: 'a'.repeat(1000000) }), { ok: false, errors: nameLong });

  assert.deepEqual(validateNewCategory({ ...valid, type: 'expense' }),
    { ok: false, errors: [{ field: 'type', message: 'Välj en typ: inkomst, fast kostnad, rörlig utgift eller sparande.' }] });
  assert.deepEqual(validateNewCategory({ ...valid, icon: 'x' }),
    { ok: false, errors: [{ field: 'icon', message: 'Välj en ikon i listan.' }] });
  assert.deepEqual(validateNewCategory({ ...valid, color: 'red' }),
    { ok: false, errors: [{ field: 'color', message: 'Välj en färg i listan.' }] });

  const all = [
    { field: 'name', message: 'Kategorin måste ha ett namn.' },
    { field: 'type', message: 'Välj en typ: inkomst, fast kostnad, rörlig utgift eller sparande.' },
    { field: 'icon', message: 'Välj en ikon i listan.' },
    { field: 'color', message: 'Välj en färg i listan.' }
  ];
  for (const draft of [{}, null, 'x', [], { name: '', type: 1, icon: 1, color: 1 }]) {
    assert.deepEqual(validateNewCategory(draft), { ok: false, errors: all });
  }
});

test('(KM14) validateCategoryChange: rad 1 till 6, och värdet har aldrig key eller type', () => {
  const plain = category({});
  const reserve = findCategory(STANDARD(), 'other_variable');
  const change = [{ field: 'change', message: 'Ange vad som ska ändras: namn, ikon, färg eller om kategorin är dold.' }];
  for (const draft of [{}, { key: 'x' }, { name: 'Ny', key: 'x' }, { type: 'income' }, null, [], 'x']) {
    assert.deepEqual(validateCategoryChange(draft, plain), { ok: false, errors: change }, JSON.stringify(draft));
  }
  assert.deepEqual(validateCategoryChange({ name: '' }, plain),
    { ok: false, errors: [{ field: 'name', message: 'Kategorin måste ha ett namn.' }] });
  assert.deepEqual(validateCategoryChange({ name: 'a'.repeat(41) }, plain),
    { ok: false, errors: [{ field: 'name', message: 'Kategorins namn får vara högst 40 tecken.' }] });
  assert.deepEqual(validateCategoryChange({ icon: 'x' }, plain),
    { ok: false, errors: [{ field: 'icon', message: 'Välj en ikon i listan.' }] });
  assert.deepEqual(validateCategoryChange({ color: 'x' }, plain),
    { ok: false, errors: [{ field: 'color', message: 'Välj en färg i listan.' }] });
  assert.deepEqual(validateCategoryChange({ hidden: 'ja' }, plain),
    { ok: false, errors: [{ field: 'hidden', message: 'Ange dold som sant eller falskt.' }] });
  assert.deepEqual(validateCategoryChange({ hidden: true }, reserve),
    { ok: false, errors: [{ field: 'hidden', message: 'Den här kategorin används när ingen annan passar och kan inte döljas.' }] });
  assert.deepEqual(validateCategoryChange({ name: '', icon: 'x', color: 'x', hidden: 1 }, plain), {
    ok: false,
    errors: [
      { field: 'name', message: 'Kategorin måste ha ett namn.' },
      { field: 'icon', message: 'Välj en ikon i listan.' },
      { field: 'color', message: 'Välj en färg i listan.' },
      { field: 'hidden', message: 'Ange dold som sant eller falskt.' }
    ]
  });

  assert.deepEqual(validateCategoryChange({ hidden: false }, reserve), { ok: true, value: { hidden: false } });
  assert.deepEqual(validateCategoryChange({ hidden: true }, plain), { ok: true, value: { hidden: true } });
  assert.deepEqual(validateCategoryChange({ hidden: false }, plain), { ok: true, value: { hidden: false } });
  assert.deepEqual(validateCategoryChange({ name: '  Elräkning ' }, plain), { ok: true, value: { name: 'Elräkning' } });
  assert.deepEqual(validateCategoryChange({ icon: 'car' }, plain), { ok: true, value: { icon: 'car' } });
  assert.deepEqual(validateCategoryChange({ color: 'blue' }, plain), { ok: true, value: { color: 'blue' } });
  assert.deepEqual(validateCategoryChange({ name: 'Ny', icon: 'car', color: 'blue', hidden: true }, plain),
    { ok: true, value: { name: 'Ny', icon: 'car', color: 'blue', hidden: true } });
});

test('(KM15) checkItemCategory: rad 1 till 3, ogiltigt slag och dold kategori', () => {
  const list = STANDARD();
  const invalid = { message: 'Välj en giltig kategori.' };
  assert.deepEqual(checkItemCategory('gym', 'expense', list), invalid);
  assert.deepEqual(checkItemCategory(3, 'expense', list), invalid);
  assert.deepEqual(checkItemCategory(undefined, 'expense', list), invalid);
  assert.deepEqual(checkItemCategory('goals', 'saving', list),
    { message: 'Sparande till ett sparmål läggs in som en insättning på sparmålet.' });
  assert.deepEqual(checkItemCategory('goals', 'expense', list),
    { message: 'Sparande till ett sparmål läggs in som en insättning på sparmålet.' });
  const mismatch = { message: 'Kategorin passar inte för den här sortens post.' };
  assert.deepEqual(checkItemCategory('electricity', 'income', list), mismatch);
  assert.deepEqual(checkItemCategory('salary', 'expense', list), mismatch);
  assert.deepEqual(checkItemCategory('buffer', 'expense', list), mismatch);
  for (const [key, kind] of [['salary', 'income'], ['electricity', 'expense'], ['groceries', 'expense'], ['buffer', 'saving'], ['other_savings', 'saving']]) {
    assert.deepEqual(checkItemCategory(key, kind, list), { value: key }, `${key} ${kind}`);
  }
  assert.deepEqual(checkItemCategory('electricity', 'gift', list), { value: 'electricity' });
  assert.deepEqual(checkItemCategory('electricity', undefined, list), { value: 'electricity' });
  const hidden = resolveCategories([setting({ hidden: true })], []);
  assert.deepEqual(checkItemCategory('electricity', 'expense', hidden), { value: 'electricity' });
});

test('(KM16) checkBudgetCategory: bara utgiftskategorier', () => {
  const list = STANDARD();
  assert.deepEqual(checkBudgetCategory('gym', list), { message: 'Välj en giltig kategori.' });
  assert.deepEqual(checkBudgetCategory(3, list), { message: 'Välj en giltig kategori.' });
  for (const key of ['salary', 'buffer', 'goals']) {
    assert.deepEqual(checkBudgetCategory(key, list), { message: 'Budgettak kan bara sättas på en utgiftskategori.' }, key);
  }
  for (const key of ['housing', 'groceries']) {
    assert.deepEqual(checkBudgetCategory(key, list), { value: key });
  }
});

test('(KM17) nextFreeColor ger den första minst använda färgen inom typen, dolda inräknade', () => {
  const list = STANDARD();
  assert.equal(nextFreeColor('income', list), 'blue');
  assert.equal(nextFreeColor('fixed', list), 'green');
  assert.equal(nextFreeColor('variable', list), 'blue');
  assert.equal(nextFreeColor('savings', list), 'green');
  const withGreen = resolveCategories([], [custom({ type: 'fixed', color: 'green' })]);
  assert.equal(nextFreeColor('fixed', withGreen), 'blue');
  const hiddenGreen = resolveCategories([], [custom({ type: 'fixed', color: 'green', hidden: true })]);
  assert.equal(nextFreeColor('fixed', hiddenGreen), 'blue');
  const hiddenStandard = resolveCategories([setting({ key: 'salary', hidden: true })], []);
  assert.equal(nextFreeColor('income', hiddenStandard), 'blue');
  const income = resolveCategories([], [custom({ type: 'income', color: 'blue' })]);
  assert.equal(nextFreeColor('income', income), 'orange');
  assert.equal(nextFreeColor('fixed', []), 'blue');
});

test('(KM18) migratedCategoryKey följer mappningstabellen och ger varje svar sig självt tillbaka', () => {
  const known = ['housing', 'subscription', 'insurance', 'transport', 'loan'];
  const rows = [];
  for (const key of known) {
    rows.push([key, 'expense', 'templates', key], [key, 'expense', 'month_items', key], [key, null, 'budgets', key]);
  }
  for (const key of ['other', 'gym']) {
    rows.push([key, 'expense', 'templates', 'other_fixed'], [key, 'expense', 'month_items', 'other_variable'], [key, null, 'budgets', 'other_variable']);
  }
  for (const key of [...known, 'other', 'gym']) {
    for (const table of ['templates', 'month_items']) {
      rows.push([key, 'income', table, 'other_income'], [key, 'saving', table, 'other_savings']);
    }
  }
  rows.push(
    ['goals', 'saving', 'templates', 'other_savings'],
    ['goals', 'saving', 'month_items', 'other_savings'],
    ['goals', null, 'budgets', 'other_variable'],
    ['salary', null, 'budgets', 'other_variable'],
    ['buffer', 'saving', 'month_items', 'buffer'],
    ['salary', 'income', 'templates', 'salary'],
    ['groceries', 'expense', 'templates', 'groceries'],
    ['groceries', null, 'budgets', 'groceries']
  );
  for (const [key, kind, table, expected] of rows) {
    const answer = migratedCategoryKey(key, kind, table);
    assert.equal(answer, expected, `${key} ${kind} ${table}`);
    assert.equal(migratedCategoryKey(answer, kind, table), answer, `idempotens ${key} ${kind} ${table}`);
  }
});

// Paket 5-delen.

test('(KD8) checkCategoryList ger C1 och C2 med anroparens namn, och undefined för en giltig lista', () => {
  const lista = resolveCategories([], []);
  assert.equal(checkCategoryList('reportRows', lista), undefined);
  assert.equal(checkCategoryList('reportRows', []), undefined);
  for (const value of [undefined, null, 'abc', {}, 1n, Symbol('x')]) {
    assert.throws(
      () => checkCategoryList('reportRows', value),
      { name: 'RangeError', message: 'reportRows kräver kategorierna som en lista.' },
      String(value)
    );
  }
  assert.throws(
    () => checkCategoryList('reportRows', [lista[0], 1]),
    { name: 'RangeError', message: 'reportRows kräver att post 1 är en kategori.' }
  );
  assert.throws(
    () => checkCategoryList('reportRows', new Array(1)),
    { name: 'RangeError', message: 'reportRows kräver att post 0 är en kategori.' }
  );
  assert.throws(
    () => checkCategoryList('reportRows', [, lista[0]]),
    { name: 'RangeError', message: 'reportRows kräver att post 0 är en kategori.' }
  );
});

test('(KD8) checkCategoryList kräver ett funktionsnamn, före listans spärrar', () => {
  for (const name of ['', null, 1n, undefined, 42, Symbol('x')]) {
    assert.throws(
      () => checkCategoryList(name, 'ingen lista'),
      { name: 'RangeError', message: 'checkCategoryList kräver ett funktionsnamn.' },
      String(name)
    );
  }
});

test('(KD8) reportRows och reportCsvRows fäller en trasig lista med sitt eget namn', () => {
  const månad = { month: '2026-01', items: [], budgets: [] };
  assert.throws(
    () => reportRows([månad], [1]),
    { name: 'RangeError', message: 'reportRows kräver att post 0 är en kategori.' }
  );
  assert.throws(
    () => reportCsvRows({ months: ['2026-01'], rows: [], largest: null }, [1]),
    { name: 'RangeError', message: 'reportCsvRows kräver att post 0 är en kategori.' }
  );
});

// Paket 7: (KI12) och (KI13) i ARKITEKTUR.md del 13, spec delsteg 1.

const GYM = Object.freeze({ id: 'egen-gym', type: 'variable', name: 'Gym', icon: 'ticket', color: 'teal', hidden: false });
const SPAR = Object.freeze({ id: 'egen-spar', type: 'savings', name: 'Resekassa', icon: 'piggy-bank', color: 'blue', hidden: false });

function moveList(settings = []) {
  return resolveCategories(
    [{ key: 'groceries', name: null, icon: null, color: null, hidden: true }, ...settings],
    [GYM, SPAR]
  );
}

function byKey(list, key) {
  return list.find((entry) => entry.key === key);
}

test('(KI12) checkMoveTarget: rad 1 till 6 var för sig, och ett giltigt mål', () => {
  const list = moveList();
  const gym = byKey(list, 'egen-gym');
  const spar = byKey(list, 'egen-spar');

  for (const raw of [undefined, null, '']) {
    assert.deepEqual(checkMoveTarget(raw, gym, list), { message: 'Välj vart posterna ska flyttas.' }, String(raw));
  }
  for (const raw of ['finns-inte', 42]) {
    assert.deepEqual(checkMoveTarget(raw, gym, list), { message: 'Välj en kategori att flytta till.' }, String(raw));
  }
  assert.deepEqual(checkMoveTarget('egen-gym', gym, list), { message: 'Välj en annan kategori än den som tas bort.' });
  assert.deepEqual(checkMoveTarget('electricity', gym, list), { message: 'Posterna kan bara flyttas till en kategori av samma typ.' });
  assert.deepEqual(checkMoveTarget('goals', spar, list), { message: 'Poster kan inte flyttas till Sparmål.' });
  assert.deepEqual(checkMoveTarget('groceries', gym, list), { message: 'Posterna kan inte flyttas till en dold kategori.' });
  assert.deepEqual(checkMoveTarget('other_variable', gym, list), { value: 'other_variable' });
  assert.deepEqual(checkMoveTarget('other_savings', spar, list), { value: 'other_savings' });

  // En inställning som säger att Sparmål är dold gör inte Sparmål dold
  // (beslut 46): målet ger rad 5.
  const hiddenGoals = moveList([{ key: 'goals', name: null, icon: null, color: null, hidden: true }]);
  assert.equal(byKey(hiddenGoals, 'goals').hidden, false);
  assert.deepEqual(
    checkMoveTarget('goals', byKey(hiddenGoals, 'egen-spar'), hiddenGoals),
    { message: 'Poster kan inte flyttas till Sparmål.' }
  );
});

test('(KI12) checkMoveTarget: C1 och C2 före V1, med hål och ett namn som är undefined', () => {
  const list = moveList();
  const gym = byKey(list, 'egen-gym');

  for (const categories of [null, {}]) {
    throwsExactly(() => checkMoveTarget('other_variable', gym, categories), 'checkMoveTarget kräver kategorierna som en lista.');
  }
  throwsExactly(() => checkMoveTarget('other_variable', gym, new Array(1)), 'checkMoveTarget kräver att post 0 är en kategori.');
  throwsExactly(() => checkMoveTarget('other_variable', gym, [list[0], , list[1]]), 'checkMoveTarget kräver att post 1 är en kategori.');
  throwsExactly(() => checkMoveTarget('other_variable', gym, [, list[0]]), 'checkMoveTarget kräver att post 0 är en kategori.');
  throwsExactly(() => checkMoveTarget('other_variable', gym, [{ ...gym, name: undefined }]), 'checkMoveTarget kräver att post 0 är en kategori.');

  const withoutReserve = { ...gym };
  delete withoutReserve.reserve;
  for (const bad of [null, withoutReserve, { ...gym, name: undefined }]) {
    throwsExactly(() => checkMoveTarget('other_variable', bad, list), 'checkMoveTarget kräver kategorin som en kategori.');
  }

  // Både listan och kategorin är ogiltiga: listans spärr vinner.
  throwsExactly(() => checkMoveTarget('other_variable', null, 'x'), 'checkMoveTarget kräver kategorierna som en lista.');
});

test('(KI13) budgetRemovedText ger texten ordagrant med beloppet ur formatSek', () => {
  assert.equal(
    budgetRemovedText('Gym', 'Övrigt', 150000),
    'Budgettaket för Gym togs bort. Övrigt behåller sitt tak på 1\u00a0500,00\u00a0kr.'
  );
});

test('(KI13) B1 för vart och ett av namnen, och beloppets spärr ur formatSek', () => {
  for (const bad of ['', null, undefined, 1n]) {
    throwsExactly(() => budgetRemovedText(bad, 'Övrigt', 150000), 'budgetRemovedText kräver två namn.');
    throwsExactly(() => budgetRemovedText('Gym', bad, 150000), 'budgetRemovedText kräver två namn.');
  }
  throwsExactly(() => budgetRemovedText('Gym', 'Övrigt', 1.5), 'oreToSek kräver ett säkert heltal öre.');
});

// Paket 8: (KV11)-(KV13) och (KV16) i ARKITEKTUR.md del 13, spec delsteg 1.

function rasar(fn, message, etikett) {
  assert.throws(fn, (error) => error instanceof RangeError && error.message === message, etikett);
}

const BORTTAGNING = Object.freeze({ name: 'Gym', targetName: 'Övrigt', posts: 3, movedMonths: [], removedMonths: [] });

test('(KV11) removalConfirmationText ger exemplet i specen ordagrant', () => {
  assert.equal(
    removalConfirmationText({ name: 'Gym', targetName: 'Övrigt', posts: 3, movedMonths: ['2026-10'], removedMonths: ['2026-11', '2026-12'] }),
    'Vill du ta bort kategorin Gym? 3 poster flyttas till Övrigt. Budgettaket flyttas till Övrigt för oktober 2026. Budgettaket för Gym tas bort för november 2026 och december 2026, eftersom Övrigt redan har ett tak de månaderna.'
  );
});

test('(KV11) removalConfirmationText: varje led för sig, och listor med en, två och tre månader', () => {
  assert.equal(
    removalConfirmationText({ ...BORTTAGNING, posts: 1 }),
    'Vill du ta bort kategorin Gym? 1 post flyttas till Övrigt.'
  );
  assert.equal(
    removalConfirmationText({ ...BORTTAGNING, posts: 2 }),
    'Vill du ta bort kategorin Gym? 2 poster flyttas till Övrigt.'
  );
  assert.equal(
    removalConfirmationText({ ...BORTTAGNING, posts: 0, movedMonths: ['2026-10'] }),
    'Vill du ta bort kategorin Gym? Budgettaket flyttas till Övrigt för oktober 2026.'
  );
  assert.equal(
    removalConfirmationText({ ...BORTTAGNING, posts: 0, removedMonths: ['2026-10', '2027-01'] }),
    'Vill du ta bort kategorin Gym? Budgettaket för Gym tas bort för oktober 2026 och januari 2027, eftersom Övrigt redan har ett tak de månaderna.'
  );
  assert.equal(
    removalConfirmationText({ ...BORTTAGNING, posts: 0, movedMonths: ['2026-10', '2026-11', '2026-12'] }),
    'Vill du ta bort kategorin Gym? Budgettaket flyttas till Övrigt för oktober 2026, november 2026 och december 2026.'
  );
});

test('(KV11) removalConfirmationText: spärrarna T1 till T6 var för sig', () => {
  for (const value of [null, undefined, [], 'Gym', 42]) {
    rasar(() => removalConfirmationText(value), 'removalConfirmationText kräver ett objekt.', String(value));
  }
  for (const fel of [{ name: '' }, { name: null }, { name: 42 }, { targetName: '' }, { targetName: undefined }, { targetName: 1n }]) {
    rasar(() => removalConfirmationText({ ...BORTTAGNING, ...fel }), 'removalConfirmationText kräver två namn.', Object.keys(fel).join());
  }
  for (const posts of [-1, 1.5, '3', null, Number.MAX_SAFE_INTEGER + 1]) {
    rasar(
      () => removalConfirmationText({ ...BORTTAGNING, posts }),
      `removalConfirmationText kräver antalet poster som ett heltal, fick "${String(posts)}".`,
      String(posts)
    );
  }
  const glesLista = ['2026-10', '2026-11', '2026-12'];
  delete glesLista[1];
  for (const fel of [
    { movedMonths: '2026-10' },
    { removedMonths: null },
    { movedMonths: ['2026-13'] },
    { removedMonths: ['2026-10-01'] },
    { movedMonths: new Array(1) },
    { removedMonths: glesLista }
  ]) {
    rasar(() => removalConfirmationText({ ...BORTTAGNING, ...fel }), 'removalConfirmationText kräver månaderna som listor med ÅÅÅÅ-MM.', Object.keys(fel).join());
  }
  for (const fel of [
    { movedMonths: ['2026-11', '2026-10'] },
    { removedMonths: ['2026-10', '2026-10'] },
    { movedMonths: ['2026-10'], removedMonths: ['2026-10'] }
  ]) {
    rasar(
      () => removalConfirmationText({ ...BORTTAGNING, ...fel }),
      'removalConfirmationText kräver månaderna i stigande ordning och i en lista var.',
      JSON.stringify(fel)
    );
  }
  rasar(() => removalConfirmationText({ ...BORTTAGNING, posts: 0 }), 'removalConfirmationText kräver poster eller tak att räkna upp.', 'T6');
});

const IKONETIKETTER = Object.freeze({
  briefcase: 'Portfölj', basket: 'Korg',
  stroller: 'Barnvagn', cup: 'Kopp',
  handshake: 'Handslag', shirt: 'Tröja',
  'house-coin': 'Hus med mynt', pill: 'Tablett',
  coins: 'Mynt', ticket: 'Biljett',
  house: 'Hus', sofa: 'Soffa',
  bolt: 'Blixt', teddy: 'Nalle',
  phone: 'Telefon', tag: 'Etikett',
  wifi: 'Wifi', umbrella: 'Paraply',
  car: 'Bil', target: 'Måltavla',
  shield: 'Sköld', 'chart-up': 'Stigande diagram',
  play: 'Spela', 'piggy-bank': 'Spargris',
  bank: 'Bank', receipt: 'Kvitto'
});

const FARGETIKETTER = Object.freeze({
  blue: 'Blå',
  green: 'Grön',
  teal: 'Blågrön',
  amber: 'Bärnsten',
  orange: 'Orange',
  raspberry: 'Hallon',
  purple: 'Lila',
  indigo: 'Indigo',
  brown: 'Brun',
  slate: 'Skiffer'
});

test('(KV12) etiketterna för ikoner och färger har en nyckel per ikon och färg, ordagrant, och är frusna', () => {
  assert.deepEqual(Object.keys(CATEGORY_ICON_LABELS).sort(), [...CATEGORY_ICONS].sort());
  assert.deepEqual(Object.keys(CATEGORY_COLOR_LABELS).sort(), [...CATEGORY_COLORS].sort());
  assert.deepEqual(CATEGORY_ICON_LABELS, IKONETIKETTER);
  assert.deepEqual(CATEGORY_COLOR_LABELS, FARGETIKETTER);
  assert.equal(Object.isFrozen(CATEGORY_ICON_LABELS), true);
  assert.equal(Object.isFrozen(CATEGORY_COLOR_LABELS), true);
});

const DOLD_TEXT = 'Den här kategorin visar dina sparmål och insättningar och kan inte döljas.';

test('(KV13) Sparmål kan inte döljas i validateCategoryChange, och regeln gäller bara goals', () => {
  const lista = resolveCategories([], [GYM]);
  const sparmal = byKey(lista, 'goals');
  assert.deepEqual(validateCategoryChange({ hidden: true }, sparmal), { ok: false, errors: [{ field: 'hidden', message: DOLD_TEXT }] });
  assert.deepEqual(validateCategoryChange({ hidden: false }, sparmal), { ok: true, value: { hidden: false } });
  assert.deepEqual(validateCategoryChange({ name: 'Mål', hidden: true }, sparmal), { ok: false, errors: [{ field: 'hidden', message: DOLD_TEXT }] });
  for (const key of ['groceries', 'egen-gym']) {
    assert.deepEqual(validateCategoryChange({ hidden: true }, byKey(lista, key)), { ok: true, value: { hidden: true } }, key);
  }
});

test('(KV13) resolveCategories läser Sparmål som synlig, och isCategory avvisar ett dolt Sparmål', () => {
  const lista = resolveCategories([{ key: 'goals', hidden: true, name: 'Mål', icon: null, color: null }], []);
  assert.equal(byKey(lista, 'goals').hidden, false);
  assert.equal(byKey(lista, 'goals').name, 'Mål');
  const mat = resolveCategories([{ key: 'groceries', hidden: true, name: 'Mål', icon: null, color: null }], []);
  assert.equal(byKey(mat, 'groceries').hidden, true);
  const sparmal = byKey(resolveCategories([], []), 'goals');
  rasar(() => findCategory([{ ...sparmal, hidden: true }], 'goals'), 'findCategory kräver att post 0 är en kategori.', 'dolt Sparmål');
});

const UPPTAGET = (namn) => ({ message: `Det finns redan en kategori som heter ${namn}.` });
const BASTU = Object.freeze({ id: 'egen-bastu', type: 'fixed', name: 'Bastu', icon: 'house', color: 'blue', hidden: true });

test('(KV16) checkCategoryNameFree jämför mot alla kategorier på kontot med normalizeName', () => {
  const lista = resolveCategories([], [GYM, BASTU]);
  for (const namn of ['el', 'EL', 'El']) {
    assert.deepEqual(checkCategoryNameFree(namn, lista, null), UPPTAGET('El'), namn);
  }
  assert.deepEqual(checkCategoryNameFree('bastu', lista, null), UPPTAGET('Bastu'));
  assert.deepEqual(checkCategoryNameFree('övrigt sparande', lista, null), UPPTAGET('Övrigt sparande'));
  assert.deepEqual(checkCategoryNameFree('sparmål', lista, null), UPPTAGET('Sparmål'));
  assert.deepEqual(checkCategoryNameFree('Gymmet', lista, null), { value: 'Gymmet' });

  const alder = resolveCategories([], [{ ...GYM, id: 'egen-alder', name: '\u00c5lder' }]);
  assert.deepEqual(checkCategoryNameFree('A\u030alder', alder, null), UPPTAGET('\u00c5lder'));

  const strom = resolveCategories([{ key: 'electricity', hidden: false, name: 'Ström', icon: null, color: null }], []);
  assert.deepEqual(checkCategoryNameFree('El', strom, null), { value: 'El' });
  assert.deepEqual(checkCategoryNameFree('ström', strom, null), UPPTAGET('Ström'));
});

test('(KV16) checkCategoryNameFree: steg 2 når listans första och sista kategori', () => {
  const lista = resolveCategories([], [GYM, BASTU]);
  assert.equal(lista[0].key, 'salary', 'listans första kategori');
  assert.equal(lista.at(-1).key, 'other_savings', 'listans sista kategori');
  assert.deepEqual(checkCategoryNameFree('lön', lista, null), { message: 'Det finns redan en kategori som heter Lön.' });
  assert.deepEqual(checkCategoryNameFree('övrigt sparande', lista, null), UPPTAGET('Övrigt sparande'));
});

test('(KV16) checkCategoryNameFree: kategorins eget namn är ingen dubblett, och två befintliga Gym', () => {
  const lista = resolveCategories([], [GYM, BASTU]);
  for (const namn of ['GYM', 'Gym']) {
    assert.deepEqual(checkCategoryNameFree(namn, lista, 'egen-gym'), { value: namn }, namn);
  }
  const dubbla = resolveCategories([], [GYM, { ...GYM, id: 'egen-gym2' }]);
  assert.deepEqual(checkCategoryNameFree('Gym', dubbla, 'egen-gym2'), { value: 'Gym' });
  assert.deepEqual(checkCategoryNameFree('Gym', dubbla, null), UPPTAGET('Gym'));
});

test('(KV16) checkCategoryNameFree: spärrarna C1, C2, F1 och F2', () => {
  const lista = resolveCategories([], [GYM]);
  rasar(() => checkCategoryNameFree('Gym', null, null), 'checkCategoryNameFree kräver kategorierna som en lista.', 'C1');
  rasar(() => checkCategoryNameFree('Gym', new Array(1), null), 'checkCategoryNameFree kräver att post 0 är en kategori.', 'C2');
  for (const namn of [' Gym', '', undefined, 'a'.repeat(41)]) {
    rasar(() => checkCategoryNameFree(namn, lista, null), 'checkCategoryNameFree kräver ett giltigt, trimmat namn.', String(namn));
  }
  for (const ownKey of ['finns-inte', 42]) {
    rasar(
      () => checkCategoryNameFree('Gym', lista, ownKey),
      `checkCategoryNameFree kräver ownKey som null eller en nyckel i listan, fick "${String(ownKey)}".`,
      String(ownKey)
    );
  }
});

// Spec delsteg 2 i ARKITEKTUR.md: indelningen i sektioner och kort (paket 14).

function post(id, kind, categoryKey) {
  return { id, kind, category: categoryKey, amountOre: 100 };
}

function sectionsAsKeys(sections) {
  return sections.map((section) => ({
    type: section.type,
    cards: section.cards.map((card) => ({ key: card.key, ids: card.items.map((item) => item.id) }))
  }));
}

test('(RL5) itemSections ger facittabellen, med samma postobjekt som i indata', () => {
  const items = [
    post('h', 'expense', 'electricity'),
    post('a', 'expense', 'groceries'),
    post('b', 'expense', 'housing'),
    post('c', 'expense', 'groceries'),
    post('d', 'income', 'salary'),
    post('e', 'saving', 'goals'),
    post('f', 'expense', 'okand'),
    post('g', 'income', 'housing')
  ];
  const sections = itemSections(items, STANDARD());
  assert.deepEqual(sectionsAsKeys(sections), [
    { type: 'income', cards: [{ key: 'salary', ids: ['d'] }, { key: 'housing', ids: ['g'] }] },
    { type: 'fixed', cards: [{ key: 'housing', ids: ['b'] }, { key: 'electricity', ids: ['h'] }] },
    { type: 'variable', cards: [{ key: 'groceries', ids: ['a', 'c'] }, { key: 'okand', ids: ['f'] }] },
    { type: 'savings', cards: [{ key: 'goals', ids: ['e'] }] }
  ]);
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const section of sections) {
    for (const card of section.cards) {
      for (const item of card.items) {
        assert.equal(item, byId.get(item.id), `post ${item.id} är inte samma objekt`);
      }
    }
  }
});

test('(RL5) itemSections: j och k, där bara slagvillkoret avgör sektionen', () => {
  // j: slaget saving i en kategori av typen variable. k: slaget expense i en
  // kategori av typen savings. Båda hamnar i slagets reservsektion.
  const j = post('j', 'saving', 'groceries');
  assert.deepEqual(itemSections([j], STANDARD()), [
    { type: 'income', cards: [] },
    { type: 'fixed', cards: [] },
    { type: 'variable', cards: [] },
    { type: 'savings', cards: [{ key: 'groceries', items: [j] }] }
  ]);
  const k = post('k', 'expense', 'buffer');
  assert.deepEqual(itemSections([k], STANDARD()), [
    { type: 'income', cards: [] },
    { type: 'fixed', cards: [] },
    { type: 'variable', cards: [{ key: 'buffer', items: [k] }] },
    { type: 'savings', cards: [] }
  ]);
});

test('(RL5) itemSections: en sektion utan poster har cards [], och en tom lista ger fyra tomma sektioner', () => {
  assert.deepEqual(itemSections([], STANDARD()), CATEGORY_TYPES.map((type) => ({ type, cards: [] })));
  assert.deepEqual(sectionsAsKeys(itemSections([post('d', 'income', 'salary')], STANDARD())), [
    { type: 'income', cards: [{ key: 'salary', ids: ['d'] }] },
    { type: 'fixed', cards: [] },
    { type: 'variable', cards: [] },
    { type: 'savings', cards: [] }
  ]);
});

test('(RL5) itemSections: en dold kategori med poster får sitt kort i sin egen sektion', () => {
  const lista = resolveCategories([setting({ key: 'electricity', hidden: true })], []);
  assert.equal(findCategory(lista, 'electricity').hidden, true);
  assert.deepEqual(sectionsAsKeys(itemSections([post('h', 'expense', 'electricity')], lista)), [
    { type: 'income', cards: [] },
    { type: 'fixed', cards: [{ key: 'electricity', ids: ['h'] }] },
    { type: 'variable', cards: [] },
    { type: 'savings', cards: [] }
  ]);
});

test('(RL5) itemSections: en dold kategori behåller sin plats bland korten, efter sitt index i categories', () => {
  // housing står före electricity i categories. Döljs housing ska kortet ändå
  // stå först: ordningen läses ur hela listan, inte ur de synliga kategorierna.
  const lista = resolveCategories([setting({ key: 'housing', hidden: true })], []);
  assert.equal(findCategory(lista, 'housing').hidden, true);
  const items = [post('h', 'expense', 'electricity'), post('b', 'expense', 'housing')];
  assert.deepEqual(sectionsAsKeys(itemSections(items, lista))[1], {
    type: 'fixed',
    cards: [{ key: 'housing', ids: ['b'] }, { key: 'electricity', ids: ['h'] }]
  });
});

test('(RL5) itemSections: nycklar som saknas i categories står sist, i den ordning de först förekom, i slagets sektion', () => {
  const items = [
    post('x', 'expense', 'okand-2'),
    post('y', 'expense', 'okand-1'),
    post('z', 'expense', 'other_variable'),
    post('w', 'expense', 'okand-2'),
    post('s', 'saving', 'okand-3'),
    post('i', 'income', 'okand-4')
  ];
  assert.deepEqual(sectionsAsKeys(itemSections(items, STANDARD())), [
    { type: 'income', cards: [{ key: 'okand-4', ids: ['i'] }] },
    { type: 'fixed', cards: [] },
    {
      type: 'variable',
      cards: [
        { key: 'other_variable', ids: ['z'] },
        { key: 'okand-2', ids: ['x', 'w'] },
        { key: 'okand-1', ids: ['y'] }
      ]
    },
    { type: 'savings', cards: [{ key: 'okand-3', ids: ['s'] }] }
  ]);
});

test('(RL6) itemSections har spärrarna C1, C2 och S1-S4 med hela texten, i ordning', () => {
  const ok = post('a', 'expense', 'groceries');
  throwsExactly(() => itemSections([], null), 'itemSections kräver kategorierna som en lista.');
  throwsExactly(() => itemSections(null, null), 'itemSections kräver kategorierna som en lista.');
  throwsExactly(() => itemSections([], [null]), 'itemSections kräver att post 0 är en kategori.');
  throwsExactly(() => itemSections([], [...STANDARD(), null]), 'itemSections kräver att post 26 är en kategori.');
  for (const items of [null, {}]) {
    throwsExactly(() => itemSections(items, STANDARD()), 'itemSections kräver en lista med poster.');
  }
  for (const items of [[null], [[]], new Array(1), [ok, null], [ok, , ok]]) {
    throwsExactly(() => itemSections(items, STANDARD()), 'itemSections kräver poster som objekt.');
  }
  for (const [kind, text] of [['fixed', 'fixed'], [undefined, 'undefined'], ['constructor', 'constructor']]) {
    throwsExactly(() => itemSections([{ ...ok, kind }], STANDARD()), `itemSections kräver ett känt slag, fick "${text}".`);
    throwsExactly(() => itemSections([ok, { ...ok, kind }], STANDARD()), `itemSections kräver ett känt slag, fick "${text}".`);
  }
  for (const categoryKey of [null, 1, undefined]) {
    throwsExactly(() => itemSections([{ ...ok, category: categoryKey }], STANDARD()), 'itemSections kräver en kategori som sträng.');
  }
  // Första träff vinner: S3 före S4 i samma post.
  throwsExactly(() => itemSections([{ kind: 'fixed', category: null }], STANDARD()), 'itemSections kräver ett känt slag, fick "fixed".');
});
