import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolveCategories } from '../src/core/category.js';
import { INTERVALS, checkAmountSek } from '../src/core/entry.js';
import { ITEM_KINDS, ITEM_KIND_LABELS, isItemKind, validateMonthItemDraft, validateOverrideDraft, validateTemplateDraft } from '../src/core/item.js';

test('ITEM_KINDS är de tre slagen i tabellens ordning', () => {
  assert.deepEqual([...ITEM_KINDS], ['income', 'expense', 'saving']);
});

test('ITEM_KINDS är fryst', () => {
  assert.equal(Object.isFrozen(ITEM_KINDS), true);
  assert.throws(() => {
    ITEM_KINDS[0] = 'gift';
  }, TypeError);
  assert.throws(() => {
    ITEM_KINDS.push('gift');
  }, TypeError);
});

test('(V9) ITEM_KIND_LABELS ger det svenska namnet för exakt de tre slagen, och är fryst', () => {
  assert.deepEqual({ ...ITEM_KIND_LABELS }, { income: 'Inkomst', expense: 'Utgift', saving: 'Sparande' });
  assert.deepEqual(Object.keys(ITEM_KIND_LABELS), [...ITEM_KINDS]);
  assert.equal(Object.isFrozen(ITEM_KIND_LABELS), true);
  assert.throws(() => {
    ITEM_KIND_LABELS.income = 'Lön';
  }, TypeError);
  assert.throws(() => {
    ITEM_KIND_LABELS.gift = 'Gåva';
  }, TypeError);
  assert.equal(ITEM_KIND_LABELS.income, 'Inkomst');
});

test('isItemKind är true för varje värde i ITEM_KINDS', () => {
  for (const kind of ITEM_KINDS) {
    assert.equal(isItemKind(kind), true, kind);
  }
});

test('isItemKind är false för varje annat värde och kastar för ingen indata', () => {
  const värden = [
    'gift', '', ' income', 'income ', 'Income', 'INCOME',
    'constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf',
    null, undefined, 0, 1, -0, NaN, Infinity, true, false,
    {}, [], ['income'], new Date(), 1n, Symbol('x')
  ];
  for (const value of värden) {
    assert.equal(isItemKind(value), false, String(value));
  }
});

const KIND_TEXT = 'Välj inkomst, utgift eller sparande.';

// Standardlistan, som ett nytt konto har (del 13, paket 5).
const KATEGORIER = resolveCategories([], []);

// En kategori som passar varje slag.
const GILTIG_KATEGORI = Object.freeze({ income: 'other_income', expense: 'other_variable', saving: 'other_savings' });

function draft(overrides = {}) {
  return { kind: 'expense', name: 'Tandläkare', amountSek: '950,50', category: 'other_variable', ...overrides };
}

test('V1: ett giltigt utkast ger ok och amountOre i heltal ören', () => {
  const resultat = validateMonthItemDraft(draft(), KATEGORIER);
  assert.deepEqual(resultat, {
    ok: true,
    value: {
      kind: 'expense',
      name: 'Tandläkare',
      amountOre: 95050,
      category: 'other_variable',
      occurredOn: null,
      note: null,
      isBill: null,
      remindDays: null,
      billReference: null
    }
  });
  assert.equal(Object.hasOwn(resultat.value, 'amountSek'), false);
  assert.equal(validateMonthItemDraft(draft({ amountSek: 950.5 }), KATEGORIER).value.amountOre, 95050);
  assert.equal(validateMonthItemDraft(draft({ amountSek: '0,01' }), KATEGORIER).value.amountOre, 1);
  assert.equal(validateMonthItemDraft(draft({ name: '  Hyra  ' }), KATEGORIER).value.name, 'Hyra');
});

test('V1: varje slag i ITEM_KINDS godkänns', () => {
  for (const kind of ITEM_KINDS) {
    const resultat = validateMonthItemDraft(draft({ kind, category: GILTIG_KATEGORI[kind] }), KATEGORIER);
    assert.equal(resultat.ok, true, kind);
    assert.equal(resultat.value.kind, kind);
  }
});

test('V2: ett ogiltigt kind ger kind-texten ordagrant', () => {
  for (const kind of ['gift', '', 'Income', 'INCOME', ' expense', 'constructor', '__proto__', undefined, null, 42, 1n, Symbol('x'), {}, []]) {
    const resultat = validateMonthItemDraft(draft({ kind }), KATEGORIER);
    assert.equal(resultat.ok, false, String(kind));
    assert.deepEqual(resultat.errors, [{ field: 'kind', message: KIND_TEXT }], String(kind));
  }
  for (const nyckel of ITEM_KINDS) {
    assert.equal(KIND_TEXT.includes(nyckel), false, nyckel);
  }
});

test('V3: fyra fel ger fyra poster i errors, i fältordningen', () => {
  const resultat = validateMonthItemDraft({ kind: 'gift', name: '', amountSek: 'abc', category: 'x' }, KATEGORIER);
  assert.equal(resultat.ok, false);
  assert.equal(Object.hasOwn(resultat, 'value'), false);
  assert.deepEqual(resultat.errors.map((fel) => fel.field), ['kind', 'name', 'amountSek', 'category']);
  assert.deepEqual(resultat.errors, [
    { field: 'kind', message: KIND_TEXT },
    { field: 'name', message: 'Namnet får inte vara tomt.' },
    { field: 'amountSek', message: 'Beloppet måste vara ett tal.' },
    { field: 'category', message: 'Välj en giltig kategori.' }
  ]);
});

test('V3: ett utkast som inte är ett objekt ger fyra fel och kastar inte', () => {
  for (const värde of [undefined, null, 'abc', 42, true, [], 1n, Symbol('x')]) {
    const resultat = validateMonthItemDraft(värde, KATEGORIER);
    assert.equal(resultat.ok, false, String(värde));
    assert.deepEqual(resultat.errors.map((fel) => fel.field), ['kind', 'name', 'amountSek', 'category'], String(värde));
  }
});

test('V4: ett belopp med mellanslag ger den vägledande texten ur checkAmountSek', () => {
  const vägledande = 'Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000 eller 139,50.';
  for (const amountSek of ['12 000', '12 000 kr', '1 234,50 kr']) {
    const resultat = validateMonthItemDraft(draft({ amountSek }), KATEGORIER);
    assert.equal(resultat.ok, false, amountSek);
    assert.deepEqual(resultat.errors, [{ field: 'amountSek', message: vägledande }], amountSek);
  }
  assert.equal(checkAmountSek('12 000').message, vägledande);
});

test('V4: varje annan beloppsregel kommer också från ägaren', () => {
  for (const amountSek of ['0', '-5', '10000000', '1,234', 'abc', '', null]) {
    const förväntat = checkAmountSek(amountSek).message;
    assert.equal(typeof förväntat, 'string', String(amountSek));
    const resultat = validateMonthItemDraft(draft({ amountSek }), KATEGORIER);
    assert.deepEqual(resultat.errors, [{ field: 'amountSek', message: förväntat }], String(amountSek));
  }
});

const MALL_MANAD = '2026-10';

function mallUtkast(extra = {}) {
  return {
    kind: 'expense',
    name: 'Hyra',
    amountSek: '12500',
    category: 'housing',
    interval: 'monthly',
    ...extra
  };
}

test('validateTemplateDraft ger fälten med beloppet i ören, toMonth null och räkningsfälten null', () => {
  const resultat = validateTemplateDraft(mallUtkast(), MALL_MANAD, KATEGORIER);
  assert.equal(resultat.ok, true);
  assert.deepEqual(resultat.value, {
    kind: 'expense',
    name: 'Hyra',
    amountOre: 1250000,
    category: 'housing',
    interval: 'monthly',
    toMonth: null,
    isBill: null,
    remindDays: null,
    billReference: null,
    dueDate: null
  });
});

test('validateTemplateDraft tar emot varje värde i INTERVALS', () => {
  for (const interval of INTERVALS) {
    const resultat = validateTemplateDraft(mallUtkast({ interval }), MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, true, interval);
    assert.equal(resultat.value.interval, interval, interval);
  }
});

test('validateTemplateDraft ger intervallets egen text för ett intervall utanför INTERVALS', () => {
  for (const interval of ['weekly', 'veckovis', 'MONTHLY', '', ' monthly', null, undefined, 42, 1n, Symbol('x'), {}, [], ['monthly']]) {
    const resultat = validateTemplateDraft(mallUtkast({ interval }), MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, false, String(interval));
    assert.deepEqual(
      resultat.errors,
      [{ field: 'interval', message: 'Välj ett giltigt betalningsintervall: månadsvis, kvartalsvis, halvårsvis eller årsvis.' }],
      String(interval)
    );
  }
});

test('validateTemplateDraft läser utelämnad, null och tom toMonth som tills vidare', () => {
  for (const toMonth of [undefined, null, '', '   ']) {
    const resultat = validateTemplateDraft(mallUtkast({ toMonth }), MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, true, JSON.stringify(toMonth));
    assert.equal(resultat.value.toMonth, null, JSON.stringify(toMonth));
  }
});

test('validateTemplateDraft tar emot en toMonth i eller efter månaden, trimmad', () => {
  for (const [toMonth, väntat] of [['2026-10', '2026-10'], ['2026-11', '2026-11'], ['2099-12', '2099-12'], ['  2026-12  ', '2026-12']]) {
    const resultat = validateTemplateDraft(mallUtkast({ toMonth }), MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, true, toMonth);
    assert.equal(resultat.value.toMonth, väntat, toMonth);
  }
});

test('validateTemplateDraft ger formattexten för en toMonth som inte är en månad', () => {
  for (const toMonth of ['2026-13', '2026-00', '2026-1', '2026', '2026-10-01', 'oktober', '2026-1O', 202610, 1n, Symbol('x'), {}, [], true]) {
    const resultat = validateTemplateDraft(mallUtkast({ toMonth }), MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, false, String(toMonth));
    assert.deepEqual(
      resultat.errors,
      [{ field: 'toMonth', message: 'Till och med måste anges som ÅÅÅÅ-MM, eller lämnas tomt.' }],
      String(toMonth)
    );
  }
});

test('validateTemplateDraft ger den egna texten för en toMonth före månaden', () => {
  for (const toMonth of ['2026-09', '2026-01', '2025-12', '1970-01']) {
    const resultat = validateTemplateDraft(mallUtkast({ toMonth }), MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, false, toMonth);
    assert.deepEqual(
      resultat.errors,
      [{ field: 'toMonth', message: 'Till och med kan inte vara före den månad posten gäller från.' }],
      toMonth
    );
  }
  assert.equal(validateTemplateDraft(mallUtkast({ toMonth: '2026-10' }), MALL_MANAD, KATEGORIER).ok, true);
  assert.equal(validateTemplateDraft(mallUtkast({ toMonth: '2026-09' }), MALL_MANAD, KATEGORIER).ok, false);
});

test('validateTemplateDraft ger sex fel i fältordning för ett utkast där allt är fel', () => {
  const resultat = validateTemplateDraft(
    { kind: 'gift', name: '', amountSek: 'abc', category: 'x', interval: 'weekly', toMonth: '2026-09' },
    MALL_MANAD
  , KATEGORIER);
  assert.equal(resultat.ok, false);
  assert.deepEqual(resultat.errors.map((fel) => fel.field), [
    'kind', 'name', 'amountSek', 'category', 'interval', 'toMonth'
  ]);
});

test('validateTemplateDraft ger samma fel som validateMonthItemDraft för de fyra gemensamma fälten', () => {
  const trasigt = { kind: 'gift', name: '', amountSek: '12 000', category: 'x' };
  const mall = validateTemplateDraft({ ...trasigt, interval: 'monthly' }, MALL_MANAD, KATEGORIER);
  const månad = validateMonthItemDraft(trasigt, KATEGORIER);
  assert.deepEqual(mall.errors, månad.errors);
});

test('validateTemplateDraft ger fältfel för ett utkast som inte är ett objekt', () => {
  for (const draft of [undefined, null, 'abc', 42, true, [], 1n, Symbol('x')]) {
    const resultat = validateTemplateDraft(draft, MALL_MANAD, KATEGORIER);
    assert.equal(resultat.ok, false, String(draft));
    assert.deepEqual(resultat.errors.map((fel) => fel.field), ['kind', 'name', 'amountSek', 'category', 'interval'], String(draft));
  }
});

test('validateTemplateDraft kastar RangeError för en månad som inte är en månad', () => {
  for (const month of ['2026-13', '2026-00', '2026-1', '2026-10-01', '', null, undefined, 202610, 1n, Symbol('x')]) {
    assert.throws(
      () => validateTemplateDraft(mallUtkast(), month, KATEGORIER),
      { name: 'RangeError', message: `validateTemplateDraft kräver en månad på formen ÅÅÅÅ-MM, fick "${String(month)}".` },
      String(month)
    );
  }
});

test('validateOverrideDraft läser { skipped: true } som en överhoppning utan belopp', () => {
  assert.deepEqual(validateOverrideDraft({ skipped: true }), {
    ok: true,
    value: { skipped: true, amountOre: null }
  });
});

test('validateOverrideDraft låter skipped: true vinna över ett amountSek i samma kropp', () => {
  assert.deepEqual(validateOverrideDraft({ skipped: true, amountSek: 'abc' }), {
    ok: true,
    value: { skipped: true, amountOre: null }
  });
});

test('validateOverrideDraft godtar bara true som skipped, inte 1 eller "true"', () => {
  for (const skipped of [1, 'true', 'ja', {}, [], -1, 1n]) {
    const resultat = validateOverrideDraft({ skipped });
    assert.equal(resultat.ok, false, String(skipped));
    assert.deepEqual(
      resultat.errors,
      [{ field: 'skipped', message: 'Ange ett belopp för månaden, eller att posten ska hoppas över.' }],
      String(skipped)
    );
  }
});

test('validateOverrideDraft läser { amountSek } som ett belopp i ören', () => {
  for (const [amountSek, amountOre] of [['950,50', 95050], ['12500', 1250000], [139.5, 13950], ['0,01', 1]]) {
    assert.deepEqual(validateOverrideDraft({ amountSek }), {
      ok: true,
      value: { skipped: false, amountOre }
    }, String(amountSek));
  }
});

test('validateOverrideDraft ger beloppets egen text för ett ogiltigt belopp', () => {
  for (const [amountSek, väntat] of [
    ['abc', 'Beloppet måste vara ett tal.'],
    ['12 000', 'Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000 eller 139,50.'],
    ['0', 'Beloppet måste vara större än 0 kr.'],
    ['-5', 'Beloppet måste vara större än 0 kr.'],
    ['1,234', 'Beloppet får ha högst två decimaler.'],
    ['10000000', 'Beloppet får vara högst 9 999 999,99 kr.']
  ]) {
    assert.deepEqual(validateOverrideDraft({ amountSek }), {
      ok: false,
      errors: [{ field: 'amountSek', message: väntat }]
    }, amountSek);
  }
  for (const amountSek of [null, true, {}, [], 1n, Symbol('x'), NaN, Infinity, -0]) {
    const resultat = validateOverrideDraft({ amountSek });
    assert.equal(resultat.ok, false, String(amountSek));
    assert.equal(resultat.errors[0].field, 'amountSek', String(amountSek));
  }
});

test('validateOverrideDraft ger formtexten för en kropp som varken är belopp eller överhoppning', () => {
  for (const draft of [{}, { skipped: false }, { belopp: '100' }, { amountSek: undefined }, undefined, null, 'abc', 42, true, [], 1n, Symbol('x')]) {
    const resultat = validateOverrideDraft(draft);
    assert.equal(resultat.ok, false, String(draft));
    assert.deepEqual(
      resultat.errors,
      [{ field: 'skipped', message: 'Ange ett belopp för månaden, eller att posten ska hoppas över.' }],
      String(draft)
    );
  }
});


const DATUM_TEXT = 'Datum måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD, eller lämnas tomt.';
const NOTE_TEXT_TYP = 'Kommentaren måste vara text.';
const NOTE_TEXT_LANG = 'Kommentaren får vara högst 200 tecken.';

test('occurredOn och note är valfria: utan dem, som null och som tom sträng ger null', () => {
  for (const extra of [{}, { occurredOn: null, note: null }, { occurredOn: '', note: '' }, { occurredOn: '   ', note: '   ' }]) {
    const resultat = validateMonthItemDraft(draft(extra), KATEGORIER);
    assert.equal(resultat.ok, true, JSON.stringify(extra));
    assert.equal(resultat.value.occurredOn, null, JSON.stringify(extra));
    assert.equal(resultat.value.note, null, JSON.stringify(extra));
  }
});

test('occurredOn tas emot som ett datum och trimmas, och är inte dueDate', () => {
  assert.equal(validateMonthItemDraft(draft({ occurredOn: '2026-10-03' }), KATEGORIER).value.occurredOn, '2026-10-03');
  assert.equal(validateMonthItemDraft(draft({ occurredOn: '  2026-10-03  ' }), KATEGORIER).value.occurredOn, '2026-10-03');
  assert.equal(validateMonthItemDraft(draft({ occurredOn: '2024-02-29' }), KATEGORIER).value.occurredOn, '2024-02-29');
  assert.equal(Object.hasOwn(validateMonthItemDraft(draft({ occurredOn: '2026-10-03' }), KATEGORIER).value, 'dueDate'), false);
});

test('ett occurredOn som inte är ett giltigt datum avvisas med textens exakta lydelse', () => {
  const trasiga = [
    '2026-10-3', '20261003', '2026-10', '2026-13-01', '2026-00-01', '2026-02-30',
    '2026-04-31', '2026-10-32', '2026-10-00', 'igår', '2026-10-03T00:00:00.000Z',
    42, true, {}, [], 1n, Symbol('x'), new Date('2026-10-03')
  ];
  for (const occurredOn of trasiga) {
    const resultat = validateMonthItemDraft(draft({ occurredOn }), KATEGORIER);
    assert.equal(resultat.ok, false, String(occurredOn));
    assert.deepEqual(resultat.errors, [{ field: 'occurredOn', message: DATUM_TEXT }], String(occurredOn));
  }
});

test('note trimmas, tar emot 200 tecken och avvisar 201 i tecken och inte i kodenheter', () => {
  assert.equal(validateMonthItemDraft(draft({ note: '  lagning  ' }), KATEGORIER).value.note, 'lagning');
  for (const tecken of ['a', '\u{1f600}']) {
    assert.equal(validateMonthItemDraft(draft({ note: tecken.repeat(200) }), KATEGORIER).ok, true, tecken);
    const resultat = validateMonthItemDraft(draft({ note: tecken.repeat(201) }), KATEGORIER);
    assert.equal(resultat.ok, false, tecken);
    assert.deepEqual(resultat.errors, [{ field: 'note', message: NOTE_TEXT_LANG }], tecken);
  }
  assert.deepEqual(
    validateMonthItemDraft(draft({ note: 'a'.repeat(1000000) }), KATEGORIER).errors,
    [{ field: 'note', message: NOTE_TEXT_LANG }]
  );
});

test('en note som inte är text avvisas med sin egen text', () => {
  for (const note of [42, true, {}, [], 1n, Symbol('x'), new Date()]) {
    const resultat = validateMonthItemDraft(draft({ note }), KATEGORIER);
    assert.equal(resultat.ok, false, String(note));
    assert.deepEqual(resultat.errors, [{ field: 'note', message: NOTE_TEXT_TYP }], String(note));
  }
});

test('fältordningen i errors är kind, name, amountSek, category, occurredOn, note', () => {
  const resultat = validateMonthItemDraft({
    kind: 'gift',
    name: '',
    amountSek: 'abc',
    category: 'x',
    occurredOn: 'igår',
    note: 42
  }, KATEGORIER);
  assert.equal(resultat.ok, false);
  assert.deepEqual(resultat.errors.map((fel) => fel.field), [
    'kind', 'name', 'amountSek', 'category', 'occurredOn', 'note'
  ]);
  assert.equal(resultat.errors.length, 6);
});
// --- Del 13, paket 10 (spec 9): kravlistan (RK4) till (RK6). ---

import { validateGoalDraft } from '../src/core/goal.js';
import { checkBillMonth, checkBillRules } from '../src/core/item.js';

const NAMN_FÖR_LÅNGT = 'Namnet får vara högst 60 tecken.';
const NAMN_NFD = 'A\u030arsavgift';
const NAMN_NFC = '\u00c5rsavgift';

function räkning(ändringar = {}) {
  return {
    kind: 'expense',
    name: 'El',
    amountSek: '500',
    category: 'electricity',
    occurredOn: '2026-12-10',
    isBill: true,
    ...ändringar
  };
}

function räkningsmall(ändringar = {}) {
  return {
    kind: 'expense',
    name: 'El',
    amountSek: '500',
    category: 'electricity',
    interval: 'monthly',
    dueDate: '2026-12-10',
    isBill: true,
    ...ändringar
  };
}

function månadspost(ändringar) {
  return validateMonthItemDraft(räkning(ändringar), KATEGORIER);
}

function mall(ändringar) {
  return validateTemplateDraft(räkningsmall(ändringar), MALL_MANAD, KATEGORIER);
}

test('(RK4) namnet sparas i NFC från både validateMonthItemDraft och validateTemplateDraft', () => {
  assert.equal(validateMonthItemDraft(draft({ name: NAMN_NFD }), KATEGORIER).value.name, NAMN_NFC);
  assert.equal(validateTemplateDraft(mallUtkast({ name: NAMN_NFD }), MALL_MANAD, KATEGORIER).value.name, NAMN_NFC);
});

test('(RK4) versaler och blanksteg inuti namnet lämnas orörda, bara början och slutet trimmas', () => {
  assert.equal(validateMonthItemDraft(draft({ name: '  El  Avtal ' }), KATEGORIER).value.name, 'El  Avtal');
  assert.equal(validateTemplateDraft(mallUtkast({ name: '  El  Avtal ' }), MALL_MANAD, KATEGORIER).value.name, 'El  Avtal');
});

test('(RK4) längden prövas både före och efter NFC', () => {
  const blirLängre = '\u0958'.repeat(60);
  assert.equal([...blirLängre].length, 60);
  assert.equal([...blirLängre.normalize('NFC')].length, 120);
  for (const resultat of [
    validateMonthItemDraft(draft({ name: blirLängre }), KATEGORIER),
    validateTemplateDraft(mallUtkast({ name: blirLängre }), MALL_MANAD, KATEGORIER)
  ]) {
    assert.equal(resultat.ok, false);
    assert.deepEqual(resultat.errors, [{ field: 'name', message: NAMN_FÖR_LÅNGT }]);
  }
  assert.equal(validateMonthItemDraft(draft({ name: 'a'.repeat(60) }), KATEGORIER).value.name, 'a'.repeat(60));
  assert.equal(validateTemplateDraft(mallUtkast({ name: 'a'.repeat(60) }), MALL_MANAD, KATEGORIER).value.name, 'a'.repeat(60));
  assert.deepEqual(validateMonthItemDraft(draft({ name: 'a'.repeat(61) }), KATEGORIER).errors, [{ field: 'name', message: NAMN_FÖR_LÅNGT }]);
});

test('(RK4) checkName ändras inte: sparmål lämnar namnet orört', () => {
  assert.equal(validateGoalDraft({ name: NAMN_NFD, targetSek: '1000' }).value.name, NAMN_NFD);
});

test('(RK5) en räkning ger räkningsfälten i värdet', () => {
  assert.deepEqual(månadspost({ remindDays: '5', billReference: ' OCR 123 ' }).value, {
    kind: 'expense',
    name: 'El',
    amountOre: 50000,
    category: 'electricity',
    occurredOn: '2026-12-10',
    note: null,
    isBill: true,
    remindDays: 5,
    billReference: 'OCR 123'
  });
  assert.deepEqual(mall({}).value, {
    kind: 'expense',
    name: 'El',
    amountOre: 50000,
    category: 'electricity',
    interval: 'monthly',
    toMonth: null,
    isBill: true,
    remindDays: 3,
    billReference: null,
    dueDate: '2026-12-10'
  });
});

test('(RK5) värdet har isBill: null när nyckeln saknas, och false när den är false', () => {
  const utan = { ...räkning() };
  delete utan.isBill;
  assert.equal(validateMonthItemDraft(utan, KATEGORIER).value.isBill, null);
  const mallUtan = { ...räkningsmall() };
  delete mallUtan.isBill;
  assert.equal(validateTemplateDraft(mallUtan, MALL_MANAD, KATEGORIER).value.isBill, null);
  assert.equal(månadspost({ isBill: false }).value.isBill, false);
  assert.equal(mall({ isBill: false }).value.isBill, false);
});

test('(RK5) B1: isBill som varken är true eller false ger B1', () => {
  for (const isBill of ['true', 1, null, 'false', 0]) {
    for (const resultat of [månadspost({ isBill }), mall({ isBill })]) {
      assert.equal(resultat.ok, false, String(isBill));
      assert.deepEqual(resultat.errors, [{ field: 'isBill', message: 'Räkning måste vara på eller av.' }], String(isBill));
    }
  }
});

test('(RK5) B2: en räkning som inte är en utgift ger B2, också för en mall', () => {
  for (const [kind, category] of [['income', 'other_income'], ['saving', 'other_savings']]) {
    for (const resultat of [månadspost({ kind, category }), mall({ kind, category })]) {
      assert.deepEqual(resultat.errors, [{ field: 'isBill', message: 'Bara en utgift kan vara en räkning.' }], kind);
    }
  }
});

test('(RK5) B3: en återkommande räkning utanför fasta kostnader ger B3, en engångsräkning godtas', () => {
  assert.deepEqual(mall({ category: 'other_variable' }).errors, [
    { field: 'isBill', message: 'En återkommande räkning måste ha en kategori för fasta kostnader.' }
  ]);
  assert.equal(månadspost({ category: 'other_variable' }).ok, true);
  assert.equal(mall({ category: 'other_variable', isBill: false }).ok, true);
});

test('(RK5) B2 och B3 ges inte när kind respektive category redan är fel', () => {
  for (const resultat of [månadspost({ kind: 'gift' }), mall({ kind: 'gift' })]) {
    assert.equal(resultat.errors.some((fel) => fel.field === 'isBill'), false);
    assert.equal(resultat.errors[0].field, 'kind');
  }
  for (const resultat of [månadspost({ category: 'x' }), mall({ category: 'x' })]) {
    assert.deepEqual(resultat.errors.map((fel) => fel.field), ['category']);
  }
});

test('(RK5) B4: remindDays som sträng och som tal ger samma värde och samma text', () => {
  assert.equal(månadspost({ remindDays: '5' }).value.remindDays, 5);
  assert.equal(månadspost({ remindDays: 5 }).value.remindDays, 5);
  assert.equal(mall({ remindDays: '5' }).value.remindDays, 5);
  for (const remindDays of ['31', 31, 'x', -1]) {
    for (const resultat of [månadspost({ remindDays }), mall({ remindDays })]) {
      assert.deepEqual(resultat.errors, [{ field: 'remindDays', message: 'Påminn mig mellan 0 och 30 dagar innan.' }], String(remindDays));
    }
  }
});

test('(RK5) B5: en anteckning som inte är text ger B5', () => {
  for (const billReference of [42, true, {}]) {
    for (const resultat of [månadspost({ billReference }), mall({ billReference })]) {
      assert.deepEqual(resultat.errors, [{ field: 'billReference', message: 'Anteckningen måste vara text.' }], String(billReference));
    }
  }
});

test('(RK5) B6: anteckningens längd räknas i tecken, med 60 och 61 tecken, emoji och 1 000 000 tecken', () => {
  const B6 = [{ field: 'billReference', message: 'Anteckningen får vara högst 60 tecken.' }];
  assert.equal(månadspost({ billReference: 'a'.repeat(60) }).value.billReference, 'a'.repeat(60));
  assert.equal(månadspost({ billReference: '\u{1F600}'.repeat(60) }).value.billReference, '\u{1F600}'.repeat(60));
  assert.equal(mall({ billReference: '\u{1F600}'.repeat(60) }).value.billReference, '\u{1F600}'.repeat(60));
  for (const billReference of ['a'.repeat(61), '\u{1F600}'.repeat(61), 'a'.repeat(1000000)]) {
    assert.deepEqual(månadspost({ billReference }).errors, B6, String(billReference.length));
    assert.deepEqual(mall({ billReference }).errors, B6, String(billReference.length));
  }
});

test('(RK5) B7: en räkningsmall utan giltig förfallodag ger B7', () => {
  for (const dueDate of [undefined, '', '2026-02-30', 42]) {
    assert.deepEqual(mall({ dueDate }).errors, [
      { field: 'dueDate', message: 'Förfallodag måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD.' }
    ], String(dueDate));
  }
  assert.equal(mall({ dueDate: ' 2026-12-10 ' }).value.dueDate, '2026-12-10');
});

test('(RK5) B8: en engångsräkning utan datum ger B8', () => {
  for (const occurredOn of [undefined, null, '', '   ']) {
    assert.deepEqual(månadspost({ occurredOn }).errors, [
      { field: 'occurredOn', message: 'En räkning måste ha ett datum: dagen den förfaller.' }
    ], String(occurredOn));
  }
  assert.deepEqual(månadspost({ occurredOn: '2026-02-30' }).errors, [
    { field: 'occurredOn', message: 'Datum måste vara ett giltigt datum på formen ÅÅÅÅ-MM-DD, eller lämnas tomt.' }
  ]);
});

test('(RK5) isBill: false läser inte räkningsfälten och ger null i dem', () => {
  for (const resultat of [
    månadspost({ isBill: false, remindDays: 'x', billReference: 42, occurredOn: null }),
    mall({ isBill: false, remindDays: 'x', billReference: 42, dueDate: 'x' })
  ]) {
    assert.equal(resultat.ok, true);
    assert.equal(resultat.value.remindDays, null);
    assert.equal(resultat.value.billReference, null);
  }
  assert.equal(mall({ isBill: false, dueDate: '2026-12-10' }).value.dueDate, null);
});

test('(RK5) räkningsfelen står efter dagens fält, i ordningen B1 till B8', () => {
  assert.deepEqual(månadspost({ note: 42, remindDays: 'x', billReference: 42, occurredOn: null }).errors.map((fel) => fel.field), [
    'note', 'remindDays', 'billReference', 'occurredOn'
  ]);
  assert.deepEqual(mall({ toMonth: 'x', category: 'other_variable', remindDays: 'x', billReference: 42, dueDate: 'x' }).errors.map((fel) => fel.field), [
    'toMonth', 'isBill', 'remindDays', 'billReference', 'dueDate'
  ]);
});

test('(RK5) checkBillMonth ger sin text när datumet ligger i en annan månad', () => {
  assert.deepEqual(checkBillMonth(true, '2026-11-30', '2026-12'), {
    field: 'occurredOn',
    message: 'Datumet för en räkning måste ligga i den månad posten gäller.'
  });
});

test('(RK6) checkBillRules för varje kombination av isBill, recurring och kategorityp', () => {
  const B2 = { field: 'isBill', message: 'Bara en utgift kan vara en räkning.' };
  const B3 = { field: 'isBill', message: 'En återkommande räkning måste ha en kategori för fasta kostnader.' };
  for (const isBill of [false, null, undefined, 'true']) {
    for (const recurring of [true, false]) {
      for (const categoryType of ['fixed', 'variable']) {
        assert.equal(checkBillRules({ isBill, kind: 'income', categoryType, recurring }), null, `${String(isBill)} ${recurring} ${categoryType}`);
      }
    }
  }
  assert.equal(checkBillRules({ isBill: true, kind: 'expense', categoryType: 'fixed', recurring: true }), null);
  assert.equal(checkBillRules({ isBill: true, kind: 'expense', categoryType: 'fixed', recurring: false }), null);
  assert.equal(checkBillRules({ isBill: true, kind: 'expense', categoryType: 'variable', recurring: false }), null);
  assert.deepEqual(checkBillRules({ isBill: true, kind: 'expense', categoryType: 'variable', recurring: true }), B3);
  assert.deepEqual(checkBillRules({ isBill: true, kind: 'income', categoryType: 'variable', recurring: true }), B2);
  assert.deepEqual(checkBillRules({ isBill: true, kind: 'saving', categoryType: 'fixed', recurring: false }), B2);
  assert.equal(checkBillRules({ isBill: true, kind: 'gift', categoryType: null, recurring: true }), null);
  assert.equal(checkBillRules({ isBill: true, kind: 'expense', categoryType: null, recurring: true }), null);
  assert.equal(checkBillRules({ isBill: true, kind: 'expense', categoryType: 'okänd', recurring: true }), null);
  assert.equal(checkBillRules({ isBill: true, kind: 'okänd', categoryType: 'fixed', recurring: true }), null);
  assert.equal(checkBillRules({ isBill: true, kind: 'okänd', categoryType: 'fixed', recurring: false }), null);
});

test('(RK6) checkBillMonth med första och sista dagen i månaden och dagen före och efter', () => {
  const FEL = { field: 'occurredOn', message: 'Datumet för en räkning måste ligga i den månad posten gäller.' };
  assert.equal(checkBillMonth(true, '2026-12-01', '2026-12'), null);
  assert.equal(checkBillMonth(true, '2026-12-31', '2026-12'), null);
  assert.deepEqual(checkBillMonth(true, '2026-11-30', '2026-12'), FEL);
  assert.deepEqual(checkBillMonth(true, '2027-01-01', '2026-12'), FEL);
  for (const isBill of ['true', 1]) {
    assert.equal(checkBillMonth(isBill, '2026-11-30', '2026-12'), null, String(isBill));
    assert.equal(checkBillMonth(isBill, '2027-01-01', '2026-12'), null, String(isBill));
  }
  for (const isBill of [false, null]) {
    assert.equal(checkBillMonth(isBill, '2026-11-30', '2026-12'), null, String(isBill));
    assert.equal(checkBillMonth(isBill, '2027-01-01', '2026-12'), null, String(isBill));
  }
  for (const occurredOn of [null, undefined, '2026-02-30']) {
    assert.equal(checkBillMonth(true, occurredOn, '2026-12'), null, String(occurredOn));
  }
});

// (BT2) ARKITEKTUR.md, "5.4 Bindningstid och prishistorik".
test('(BT2) bindningstiden valideras sist, och ett utkast utan nyckeln är oförändrat', () => {
  const FEL = 'Bindningstiden måste anges som ÅÅÅÅ-MM-DD.';
  const pröva = (extra) => validateTemplateDraft(mallUtkast(extra), MALL_MANAD, KATEGORIER);
  assert.equal(Object.hasOwn(pröva({}).value, 'bindingUntil'), false);
  assert.equal(Object.hasOwn(pröva({ bindingUntil: undefined }).value, 'bindingUntil'), false);
  for (const bindingUntil of [null, '', '  ']) {
    assert.equal(pröva({ bindingUntil }).value.bindingUntil, null, String(bindingUntil));
  }
  assert.equal(pröva({ bindingUntil: ' 2028-02-29 ' }).value.bindingUntil, '2028-02-29');
  assert.equal(pröva({ bindingUntil: '2020-01-01' }).value.bindingUntil, '2020-01-01', 'en passerad dag godtas');
  for (const bindingUntil of ['2027-02-29', '2027-1-1', 'x', 20270101, true, {}, 1n]) {
    assert.deepEqual(pröva({ bindingUntil }).errors, [{ field: 'bindingUntil', message: FEL }], String(bindingUntil));
  }
  const inkomst = { kind: 'income', category: 'salary' };
  assert.equal(pröva({ ...inkomst, bindingUntil: null }).value.bindingUntil, null);
  assert.equal(pröva({ ...inkomst, bindingUntil: '' }).value.bindingUntil, null);
  assert.deepEqual(pröva({ ...inkomst, bindingUntil: '2027-12-31' }).errors, [{ field: 'bindingUntil', message: 'Bindningstid kan bara anges för utgifter.' }]);
  assert.deepEqual(pröva({ name: '', toMonth: 'x', bindingUntil: 'x' }).errors.map(({ field }) => field), ['name', 'toMonth', 'bindingUntil']);
});
