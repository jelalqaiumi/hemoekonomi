import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveCategories } from '../src/core/category.js';
import { toCsv } from '../src/core/csv.js';
import { itemsCsvRows, itemsFileName } from '../src/core/items-csv.js';

// ARKITEKTUR.md, "Etapp 6.3: alla poster som CSV", (CP1) och (CP2).

const EGEN = Object.freeze({ id: 'egen-gym', type: 'variable', name: 'Gymmet', icon: 'ticket', color: 'teal', hidden: true });
const KATEGORIER = resolveCategories([], [EGEN]);
const RUBRIK = ['Månad', 'Datum', 'Slag', 'Kategori', 'Namn', 'Belopp', 'Återkommande', 'Räkning', 'Betald', 'Kommentar'];

const post = (values) => ({
  kind: 'expense', category: 'groceries', name: 'Maten', amountOre: 12345, occurredOn: null, dueDate: null,
  recurring: false, isBill: false, paidAt: null, note: null, ...values
});
const varden = (rows) => rows.map((row) => row.map((cell) => ('text' in cell ? cell.text : cell.amountOre)));

test('(CP1) varje kolumn har sitt värde, i postens ordning och månad för månad', () => {
  const rows = itemsCsvRows([
    { month: '2026-01', items: [
      post({ kind: 'income', category: 'salary', name: 'Lön', amountOre: 3000000, occurredOn: '2026-01-25', note: 'från jobbet' }),
      post({ kind: 'expense', category: 'electricity', name: 'El', amountOre: 1, dueDate: '2026-01-31', recurring: true, isBill: true, paidAt: '2026-02-03T22:59:59.999Z' }),
      // readMonth ger ett dueDate också för en återkommande post som inte är en räkning.
      post({ kind: 'saving', category: 'buffer', name: 'Buffert', recurring: true, dueDate: '2026-01-01' })
    ] },
    { month: '2026-02', items: [] },
    { month: '2026-03', items: [
      post({ category: 'egen-gym', name: 'Årskort', isBill: true, occurredOn: '2026-03-02', dueDate: '2026-02-27' }),
      post({ category: 'finns-inte', name: 'Gammalt', paidAt: '2026-03-04T10:00:00.000Z' })
    ] }
  ], KATEGORIER);
  assert.deepEqual(varden(rows), [
    RUBRIK,
    ['2026-01', '2026-01-25', 'Inkomst', 'Lön', 'Lön', 3000000, 'Nej', 'Nej', '', 'från jobbet'],
    ['2026-01', '2026-01-31', 'Utgift', 'El', 'El', 1, 'Ja', 'Ja', '2026-02-03', ''],
    ['2026-01', '', 'Sparande', 'Buffert', 'Buffert', 12345, 'Ja', 'Nej', '', ''],
    ['2026-03', '2026-03-02', 'Utgift', 'Gymmet', 'Årskort', 12345, 'Nej', 'Ja', 'Nej', ''],
    ['2026-03', '', 'Utgift', 'Okänd kategori', 'Gammalt', 12345, 'Nej', 'Nej', '', '']
  ]);
  assert.deepEqual(rows.map((row) => row.findIndex((cell) => 'amountOre' in cell)), [-1, 5, 5, 5, 5, 5]);
  assert.deepEqual(varden(itemsCsvRows([], KATEGORIER)), [RUBRIK]);
  assert.equal(itemsFileName('2026'), 'hemochekonomi-poster-2026.csv');
});

test('(CP1) betald är dagen i Sverige, sommar och vinter', () => {
  for (const [paidAt, dag] of [
    ['2026-02-03T22:59:59.999Z', '2026-02-03'], ['2026-02-03T23:00:00.000Z', '2026-02-04'],
    ['2026-07-03T21:59:59.999Z', '2026-07-03'], ['2026-07-03T22:00:00.000Z', '2026-07-04'], ['2026-12-31T23:30:00.000Z', '2027-01-01']
  ]) {
    const [, rad] = varden(itemsCsvRows([{ month: '2026-01', items: [post({ isBill: true, paidAt })] }], KATEGORIER));
    assert.equal(rad[8], dag, paidAt);
  }
});

test('(CP2) en text som ser ut som en formel får en apostrof, och avgränsare, citattecken och radbrytning citeras', () => {
  const FALL = [
    ['=1+1', "'=1+1"], ['+46', "'+46"], ['-SUMMA(A1)', "'-SUMMA(A1)"], ['@SUM(A1)', "'@SUM(A1)"], ['\tx', "'\tx"], ['\rx', '"\'\rx"'],
    ['a;b', '"a;b"'], ['en "sak"', '"en ""sak"""'], ['rad 1\nrad 2', '"rad 1\nrad 2"'], ['=HYPERLINK("https://x.test";"y")', '"\'=HYPERLINK(""https://x.test"";""y"")"']
  ];
  for (const [text, falt] of FALL) {
    const csv = toCsv(itemsCsvRows([{ month: '2026-01', items: [post({ name: text, note: text, amountOre: -5 })] }], KATEGORIER));
    assert.equal(csv, `\ufeff${RUBRIK.join(';')}\r\n2026-01;;Utgift;Mat & dagligvaror;${falt};-0,05;Nej;Nej;;${falt}\r\n`, JSON.stringify(text));
  }
});
