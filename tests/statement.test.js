import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KIND_BY_CATEGORY_TYPE, STANDARD_CATEGORIES, resolveCategories } from '../src/core/category.js';
import {
  KEYWORDS,
  STATEMENT_MESSAGES,
  decodeStatement,
  fitsStatement,
  guessColumns,
  isMostlyIncome,
  markDuplicates,
  parseCsv,
  statementKey,
  statementRows,
  suggestCategory
} from '../src/core/statement.js';

// ARKITEKTUR.md, "Etapp 6.4: hämta in ett kontoutdrag", (KU1) till (KU5).

const bytes = (...values) => Uint8Array.from(values);
const utf8 = (text) => new TextEncoder().encode(text);
const parsed = (text) => {
  const result = parseCsv(text);
  assert.equal(result.error, undefined);
  return result.rows;
};
const cells = (text) => parsed(text).map((row) => row.cells);
const EXCEL = 'Det här är en Excel-fil. Ladda ner utdraget som CSV från banken, eller öppna filen och spara den som CSV.';
const UNREADABLE = 'Filen går inte att läsa. Välj en CSV-fil.';
const TOO_LARGE = 'Filen är för stor. Ladda ner en kortare period från banken.';

test('(KU1) teckenkoden: UTF-8, annars Windows-1252, och BOM tas bort', () => {
  assert.deepEqual(decodeStatement(utf8('Köp å')), { text: 'Köp å' });
  assert.deepEqual(decodeStatement(bytes(0xef, 0xbb, 0xbf, 0x61)), { text: 'a' });
  assert.deepEqual(decodeStatement(bytes(0x4b, 0xf6, 0x70, 0x20, 0xe5, 0x20, 0x80)), { text: 'Köp å \u20ac' });
  assert.deepEqual(decodeStatement(bytes()), { text: '' });
});

test('(KU1) en Excel-fil och en fil med nollor avvisas med var sin text', () => {
  assert.deepEqual(STATEMENT_MESSAGES, { tooLarge: TOO_LARGE, excel: EXCEL, unreadable: UNREADABLE });
  assert.deepEqual(decodeStatement(bytes(0x50, 0x4b, 0x03, 0x04, 0)), { error: EXCEL });
  assert.deepEqual(decodeStatement(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1)), { error: EXCEL });
  assert.deepEqual(decodeStatement(bytes(0xd0, 0xcf, 0x11)), { text: '\u00d0\u00cf\u0011' });
  assert.deepEqual(decodeStatement(utf8('Pris;K')), { text: 'Pris;K' });
  assert.deepEqual(decodeStatement(bytes(0x61, 0x3b, 0)), { error: UNREADABLE });
});

test('(KU1) avgränsaren är den som ger flest kolumner på flest rader', () => {
  assert.deepEqual(cells('a;b\nc;d'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(cells('a\tb'), [['a', 'b']]);
  assert.deepEqual(cells('a,b'), [['a', 'b']]);
  // Decimalkomma ger kommat lika många kolumner som semikolon: semikolon går först.
  assert.deepEqual(cells('2026-01-01;ICA, Kista;-12,50'), [['2026-01-01', 'ICA, Kista', '-12,50']]);
  assert.deepEqual(cells('a,b,c;d'), [['a', 'b', 'c;d']]);
  // Ingressen har få kolumner, men de flesta raderna avgör.
  assert.deepEqual(cells('Konto,1,2,3,4\na;b\nc;d\ne;f')[1], ['a', 'b']);
  // Rad 21 och framåt räknas inte.
  const long = `${'a;b\n'.repeat(20)}${'1,2,3\n'.repeat(60)}`;
  assert.deepEqual(cells(long)[0], ['a', 'b']);
  // Tio rader var: lika vanliga antal, och det större gäller. Rad 21 hade ändrat det.
  const even = `${'a;b\n1,2,3\n'.repeat(10)}a;b`;
  assert.deepEqual(cells(even)[0], ['a;b']);
  for (const text of ['', '\n\n', ' ; ;\n;;', 'bara text\nrad två', '<html><body>x</body></html>']) {
    assert.deepEqual(parseCsv(text), { error: UNREADABLE }, JSON.stringify(text));
  }
});

test('(KU1) citattecken som i RFC 4180, och radnumret är radens första rad i filen', () => {
  assert.deepEqual(parsed('"a;b";c\r\n"två\nrader";"en ""sak"""\r\n\r\n;;\r\nsist;x'), [
    { line: 1, cells: ['a;b', 'c'] },
    { line: 2, cells: ['två\nrader', 'en "sak"'] },
    { line: 6, cells: ['sist', 'x'] }
  ]);
  assert.deepEqual(cells('24" TV;1\n"";x'), [['24" TV', '1'], ['', 'x']]);
  assert.deepEqual(cells('"a\r\nb";c'), [['a\r\nb', 'c']]);
  assert.deepEqual(parseCsv('a;b\n"öppen;c\nd;e'), { error: UNREADABLE });
  assert.deepEqual(parseCsv(`${'a;b\n'.repeat(30)}"öppen;c\nd;e`), { error: UNREADABLE });
});

test('(KU1) 2 000 rader med innehåll går, 2 001 är för många, och tomma rader räknas inte', () => {
  assert.equal(parsed(`${'a;b\n;\n'.repeat(2000)}\n\n`).length, 2000);
  assert.deepEqual(parseCsv('a;b\n'.repeat(2001)), { error: TOO_LARGE });
  assert.equal(parsed('a;b\n'.repeat(1999) + 'c;d').at(-1).cells[0], 'c');
});

const COLUMNS = Object.freeze({ header: null, date: 0, text: 1, amount: 2, amountIn: null });
const rowsOf = (...lines) => lines.map((line, index) => ({ line: index + 1, cells: line }));
const one = (line, columns = {}) => {
  const { entries, errors } = statementRows(rowsOf(line), { ...COLUMNS, ...columns });
  assert.equal(entries.length + errors.length, 1);
  return errors[0]?.message ?? entries[0];
};
const NO_DATE = 'Datumet går inte att läsa.';
const NO_AMOUNT = 'Beloppet går inte att läsa.';
const ZERO = 'Beloppet är 0.';
const TOO_BIG = 'Beloppet är för stort.';
const BOTH = 'Både uttag och insättning är ifyllda.';

test('(KU2) datumen', () => {
  for (const [cell, date] of [
    ['2026-02-28', '2026-02-28'], ['2026/02/28', '2026-02-28'], ['20260228', '2026-02-28'], ['28.02.2026', '2026-02-28'], [' 2026-02-28 ', '2026-02-28'],
    ['2026-02-28 23:59', '2026-02-28'], ['2026/02/28 23:59:59', '2026-02-28'], ['2026-02-28T07.05', '2026-02-28']
  ]) {
    assert.equal(one([cell, 'x', '1']).date, date, cell);
  }
  for (const cell of ['', '03/04/2026', '2026-02-29', '20261301', '31.04.2026', '2026-02/28', '26-02-28', '2026-2-8', '28.02.2026 10:00', '20260228 10:00', '2026-02-28 hej', 'x2026-02-28']) {
    assert.equal(one([cell, 'x', '1']), NO_DATE, cell);
  }
});

test('(KU2) beloppen', () => {
  for (const [cell, ore] of [
    ['-1 234,50', -123450], ['-1\u00a0234,50', -123450], ['1\u202f234,5', 123450], ['1.234,50', 123450], ['1,234.50', 123450], ['1234.50', 123450], ['\u221250', -5000], ['+50', 5000], ['\u201350', -5000], ['512,35-', -51235], ['1 234,50 -', -123450], ['50\u2212', -5000], ['50,00- kr', -5000], ['-1\u202f512,35', -151235],
    ['50 kr', 5000], ['50 SEK', 5000], ['kr -50', -5000], ['1.234', 123400], ['1,234', 123400], ['12.345.678,90', TOO_BIG], ['1.234.567', 123456700],
    ['0,01', 1], ['-0,1', -10], ['9999999,99', 999999999], ['-9 999 999,99', -999999999], ['10000000,00', TOO_BIG], ['-10000000', TOO_BIG], ['9'.repeat(400), TOO_BIG],
    ['0,00', ZERO], ['-0', ZERO], ['0', ZERO],
    ['12.34.5', NO_AMOUNT], ['1234.567', NO_AMOUNT], ['1.23.456', NO_AMOUNT], ['', NO_AMOUNT], ['abc', NO_AMOUNT], [',50', NO_AMOUNT], ['50,', NO_AMOUNT], ['--5', NO_AMOUNT], ['-5-', NO_AMOUNT], ['+5-', NO_AMOUNT], ['-', NO_AMOUNT], ['1.234,567', NO_AMOUNT], ['1,234.567', NO_AMOUNT], ['1.234.56', NO_AMOUNT], ['1,234,56', NO_AMOUNT], ['1.234,567,89', NO_AMOUNT], ['0.500', NO_AMOUNT], ['012.345', NO_AMOUNT], ['1e3', NO_AMOUNT], ['50 EUR', NO_AMOUNT]
  ]) {
    const result = one(['2026-01-01', 'x', cell]);
    assert.equal(typeof result === 'string' ? result : result.amountOre, ore, cell);
  }
});

test('(KU2) två beloppskolumner: kolumnen avgör tecknet, och båda ifyllda är ett fel', () => {
  for (const [out, into, ore] of [
    ['100', '', -10000], ['-100', '', -10000], ['', '100', 10000], ['', '-100', 10000], ['0,00', '25,50', 2550], ['25,50', '0', -2550],
    ['1', '1', BOTH], ['', '', NO_AMOUNT], ['x', '1', NO_AMOUNT], ['1', 'x', NO_AMOUNT], ['0', '0', ZERO], ['', '0', ZERO], ['10000000', '', TOO_BIG], ['', '10000000', TOO_BIG]
  ]) {
    const result = one(['2026-01-01', 'x', out, into], { amountIn: 3 });
    assert.equal(typeof result === 'string' ? result : result.amountOre, ore, `${out} | ${into}`);
  }
  assert.equal(one(['2026-01-01', 'x', '1'], { amountIn: 3 }).amountOre, -100);
});

test('(KU2) felen kommer i ordningen datum, belopp, text, och en felrad stoppar inte de andra', () => {
  assert.equal(one(['x', '', 'x']), NO_DATE);
  assert.equal(one(['2026-01-01', '', 'x']), NO_AMOUNT);
  assert.equal(one(['2026-01-01', ' ', '1']), 'Texten saknas.');
  assert.equal(one([]), NO_DATE);
  const rows = parsed('Datum;Text;Belopp\n2026-01-01;A;1\nfel;B;2\n\n2026-01-03;C;-3');
  assert.deepEqual(statementRows(rows, { ...COLUMNS, header: 0 }), {
    entries: [{ line: 2, date: '2026-01-01', name: 'A', amountOre: 100 }, { line: 5, date: '2026-01-03', name: 'C', amountOre: -300 }],
    errors: [{ line: 3, message: NO_DATE }],
    skipped: 0
  });
  assert.deepEqual(statementRows(rows, COLUMNS).errors.map(({ line }) => line), [1, 3]);
});

test('(KU3) namnet: kontrolltecken och blanksteg i rad blir ett blanksteg, och 61 tecken klipps till 60', () => {
  const name = (cell) => one(['2026-01-01', cell, '1']).name;
  assert.equal(name('  ICA\t\u0007 \u00a0MAXI\r\nKista '), 'ICA MAXI Kista');
  assert.equal(name('\u{1f600}'.repeat(60)), '\u{1f600}'.repeat(60));
  assert.equal(name('\u{1f600}'.repeat(61)), '\u{1f600}'.repeat(60));
  assert.equal(name(`${'a'.repeat(59)} b`), 'a'.repeat(59));
  assert.equal(name('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
});

// De sex filerna är påhittade i bankernas form: ingen riktig bankfil är provad.
const latin1 = (text) => Uint8Array.from([...text].map((char) => char.charCodeAt(0)));
const ICA_ROW = { date: '2026-12-29', name: 'ICA NÄRA', amountOre: -51235 };
const PAY_ROW = { date: '2026-12-23', name: 'Lön', amountOre: 3210000 };
const BANKS = Object.freeze({
  Swedbank: [latin1('* Transaktionsrapport Period 2026-11-01 - 2026-12-29 Skapad 2026-12-30 10:00 CET\r\nRadnummer,Clearingnummer,Kontonummer,Produkt,Valuta,Bokföringsdag,Transaktionsdag,Valutadag,Referens,Beskrivning,Belopp,Bokfört saldo\r\n1,81059,9043211234,Privatkonto,SEK,2026-12-29,2026-12-28,2026-12-27,"KORT 1234, MALMÖ","ICA NÄRA",-512.35,10234.10\r\n2,81059,9043211234,Privatkonto,SEK,2026-12-23,2026-12-22,2026-12-21,Referensen är lång,Lön,32100.00,10746.45\r\n'),
    { header: 1, date: 5, text: 9, amount: 10, amountIn: null }, [{ line: 3, ...ICA_ROW }, { line: 4, ...PAY_ROW }], []],
  SEB: [utf8('\ufeffBokföringsdatum;Valutadatum;Verifikationsnummer;Text;Belopp;Saldo\r\n2026-12-29;2026-12-28;5490990004;ICA NÄRA;-512,35;10234,10\r\n2026-12-23;2026-12-22;5490990005;Lön;32100,00;10746,45\r\n'),
    { header: 0, date: 0, text: 3, amount: 4, amountIn: null }, [{ line: 2, ...ICA_ROW }, { line: 3, ...PAY_ROW }], []],
  'SEB med två beloppskolumner': [utf8('Bokförd;Valutadatum;Text;Typ;Insättningar;Uttag;Bokfört saldo\r\n2026-12-29;2026-12-28;ICA NÄRA;Korttransaktion;;-512,35;10234,10\r\n2026-12-23;2026-12-22;Lön;Insättning;32 100,00;;10746,45\r\n'),
    { header: 0, date: 0, text: 2, amount: 5, amountIn: 4 }, [{ line: 2, ...ICA_ROW }, { line: 3, ...PAY_ROW }], []],
  Handelsbanken: [latin1('Kontonummer:\t123 456 789\t\t\t\r\n\r\nReskontradatum\tTransaktionsdatum\tText\tBelopp\tSaldo\r\n2026-12-30\t2026-12-29\tICA NÄRA\t-512,35\t10\u00a0234,10\r\n2026-12-24\t2026-12-23\tLön\t32 100,00\t10 746,45\r\n'),
    { header: 1, date: 1, text: 2, amount: 3, amountIn: null }, [{ line: 4, ...ICA_ROW }, { line: 5, ...PAY_ROW }], []],
  Nordea: [utf8('\ufeffBokföringsdag;Belopp;Avsändare;Mottagare;Namn;Rubrik;Saldo;Valuta;\r\nReserverad;-99,00;;;;Reservation Kortköp;;SEK;\r\n2026/12/29;-512,35;1234 56 78901;;Namnet;ICA NÄRA;10234,10;SEK;\r\n2026/12/23;32100,00;;1234 56 78901;;Lön;10746,45;SEK;\r\n'),
    { header: 0, date: 0, text: 5, amount: 1, amountIn: null }, [{ line: 3, ...ICA_ROW }, { line: 4, ...PAY_ROW }], [{ line: 2, message: NO_DATE }]],
  'ICA Banken': [utf8('Datum;Text;Typ;Budgetgrupp;Belopp;Saldo\r\n2026-12-29;ICA NÄRA;Korttransaktion;Mat;-512,35 kr;10 234,10 kr\r\n2026-12-23;Lön;Insättning;;32\u00a0100,00 kr;10\u00a0746,45 kr\r\n'),
    { header: 0, date: 0, text: 1, amount: 4, amountIn: null }, [{ line: 2, ...ICA_ROW }, { line: 3, ...PAY_ROW }], []],
  Länsförsäkringar: [latin1('"9024-1234567";"Privatkonto";"Saldo";"10 234,10"\r\n"Bokföringsdatum";"Transaktionsdatum";"Transaktionstyp";"Meddelande";"Belopp"\r\n"2026-12-29";"2026-12-28";"Kortköp i butik";"ICA NÄRA";"-512,35"\r\n"2026-12-23";"2026-12-22";"Insättning";"Lön";"32100,00"\r\n'),
    { header: 1, date: 0, text: 3, amount: 4, amountIn: null }, [{ line: 3, ...ICA_ROW }, { line: 4, ...PAY_ROW }], []]
});

test('(KU3) sex påhittade filer i bankernas form läses genom hela tolkningen', () => {
  for (const [bank, [file, columns, entries, errors]] of Object.entries(BANKS)) {
    const { rows } = parseCsv(decodeStatement(file).text);
    assert.deepEqual(guessColumns(rows), columns, bank);
    assert.deepEqual(statementRows(rows, columns), { entries, errors, skipped: 0 }, bank);
  }
});

const NOTHING = Object.freeze({ header: null, date: null, text: null, amount: null, amountIn: null });

test('(KU3) rubrikernas ord, i ordning, och de som aldrig väljs', () => {
  const guess = (...header) => guessColumns(rowsOf(header));
  const DATES = ['Bokföringsdag', 'Bokföringsdatum', 'Bokförd', 'Transaktionsdag', 'Transaktionsdatum', 'Reskontradatum', 'Datum', 'Valutadag', 'Valutadatum'];
  const TEXTS = ['Beskrivning', 'Text', 'Rubrik', 'Specifikation', 'Transaktion', 'Meddelande', 'Mottagare', 'Namn', 'Referens'];
  // Omvänd ordning i filen: listans ordning avgör, inte filens.
  DATES.forEach((_, index) => {
    const header = [...DATES.slice(index)].reverse();
    assert.equal(guess('Belopp', ...header).date, header.length, DATES[index]);
  });
  TEXTS.forEach((_, index) => {
    const header = [...TEXTS.slice(index)].reverse();
    assert.equal(guess('Datum', 'Belopp', ...header).text, header.length + 1, TEXTS[index]);
  });
  assert.deepEqual(guess(' DATUM ', 'text', 'BELOPP\u00a0'), { header: 0, date: 0, text: 1, amount: 2, amountIn: null });
  assert.equal(guess('Bokforingsdag', 'Belopp').date, 0);
  assert.equal(guess('Bokfo\u0308ringsdag', 'Belopp').date, 0);
  assert.deepEqual(guess('Datum', 'Uttag', 'Insattning'), { header: 0, date: 0, text: null, amount: 1, amountIn: 2 });
  assert.deepEqual(guess('Datum', 'Insättning', 'Uttag', 'Belopp'), { header: 0, date: 0, text: null, amount: 3, amountIn: null });
  for (const header of [['Datum', 'Uttag'], ['Datum', 'Insättning'], ['Belopp', 'Text'], ['Date', 'Amount'],
    ...['Saldo', 'Bokfört saldo', 'Radnummer', 'Clearingnummer', 'Kontonummer', 'Verifikationsnummer'].map((name) => ['Datum', name])]) {
    assert.deepEqual(guess(...header), NOTHING, header.join());
  }
  // Ordet kan stå i en längre rubrik, men beloppsgräns och saldo är inget belopp på raden.
  for (const name of ['Belopp i SEK', 'Belopp  kr', 'Transaktionsbelopp', 'BELOPP (SEK)']) {
    assert.equal(guess('Datum', 'Beloppsgräns', 'Saldobelopp', 'Gräns för belopp', name).amount, 4, name);
  }
  assert.deepEqual(guess('Datum', 'Beloppsgräns', 'Text'), NOTHING);
  assert.deepEqual(guess('Datum', 'Beloppstyp', 'Text'), NOTHING);
  // Två belopp: rubrikraden gäller, men ingen av dem väljs, inte heller Uttag och Insättning.
  assert.deepEqual(guess('Datum', 'Belopp', 'Text', 'Belopp i SEK'), { header: 0, date: 0, text: 2, amount: null, amountIn: null });
  assert.deepEqual(guess('Datum', 'Belopp', 'Belopp', 'Uttag', 'Insättning'), { header: 0, date: 0, text: null, amount: null, amountIn: null });
  for (const name of ['Typ', 'Transaktionstyp', 'Valuta']) {
    assert.equal(guess('Datum', 'Belopp', name).text, null, name);
  }
});

test('(KU3) en rad i en annan valuta blir ett fel, och kronor läses', () => {
  const EUR = 'Beloppet är i EUR. Lägg in raden för hand i kronor.';
  const rows = parsed('Datum;Text;Belopp;Valuta;Belopp i SEK;Belopp i eur\n2026-12-29;HOTEL;-10,00;EUR;-112,50;-10\n2026-12-28;ICA;-5;SEK;-5;-1\n2026-12-27;SL;-6;;-6;-1\n2026-12-26;SJ;-7; kr ;-7;-1\nfel;X;-7;EUR;-7;-1\n2026-12-25;Y;x;EUR;x;-1');
  assert.deepEqual(guessColumns(rows), { header: 0, date: 0, text: 1, amount: null, amountIn: null });
  const read = (amount) => {
    const { entries, errors } = statementRows(rows, { header: 0, date: 0, text: 1, amount, amountIn: null });
    return [entries.map(({ amountOre }) => amountOre), errors];
  };
  assert.deepEqual(read(2), [[-500, -600, -700], [{ line: 2, message: EUR }, { line: 6, message: NO_DATE }, { line: 7, message: EUR }]]);
  assert.deepEqual(read(4), [[-11250, -500, -600, -700], [{ line: 6, message: NO_DATE }, { line: 7, message: NO_AMOUNT }]]);
  assert.deepEqual(read(5)[0], []);
  assert.equal(read(5)[1].filter(({ message }) => message === EUR).length, 5);
  // Någon av två valutakolumner räcker, och en lång text klipps.
  const one = (header, line) => statementRows(rowsOf(header, line), { header: 0, date: 0, text: 1, amount: 2, amountIn: null }).errors[0]?.message;
  assert.equal(one(['Datum', 'Text', 'Belopp', 'Valuta', 'Valutakod'], ['2026-01-01', 'x', '1', 'SEK', 'usd']), 'Beloppet är i usd. Lägg in raden för hand i kronor.');
  assert.equal(one(['Datum', 'Text', 'Belopp', 'Valuta'], ['2026-01-01', 'x', '1', 'x'.repeat(50)]), `Beloppet är i ${'x'.repeat(10)}. Lägg in raden för hand i kronor.`);
  assert.equal(one(['Datum', 'Text', 'Belopp valeur'], ['2026-01-01', 'x', '1']), undefined);
  assert.equal(one(['Datum', 'Text', 'Skript belopp', 'Valuta'], ['2026-01-01', 'x', '1', 'NOK']), 'Beloppet är i NOK. Lägg in raden för hand i kronor.');
});

test('(KU3) raderna under en ny rubrikrad läses inte, också när rubrikerna är desamma', () => {
  const read = (text) => {
    const rows = parsed(text);
    const { entries, errors, skipped } = statementRows(rows, guessColumns(rows));
    return [entries.map(({ name }) => name), errors.length, skipped];
  };
  assert.deepEqual(read('Datum;Text;Belopp;Saldo\n2026-12-29;ICA;-100,00;900,00\n\nDatum;Text;Saldo;Belopp\n2026-12-28;LIDL;12000,00;-50,00\n2026-12-27;SL;1;-5'), [['ICA'], 0, 2]);
  assert.deepEqual(read('Datum;Text;Belopp\n2026-12-29;ICA;-1\nDatum;Text;Belopp\n2026-12-28;SL;-2\nDatum;Text;Belopp\n2026-12-27;SJ;-3'), [['ICA'], 0, 2]);
  assert.deepEqual(read('Datum;Text;Belopp\n2026-12-29;ICA;-1\nDatum;Text;Belopp'), [['ICA'], 0, 0]);
  // Utan rubrikrad bland de 20 första har användaren valt själv: då läses alla rader.
  const late = rowsOf(...Array.from({ length: 20 }, () => ['info', '', '']), ['Datum', 'Text', 'Belopp'], ['2026-12-29', 'ICA', '-1']);
  assert.deepEqual([statementRows(late, COLUMNS).entries.length, statementRows(late, COLUMNS).skipped], [1, 0]);
});

test('(KU3) tecknet: vändningen, och när nästan alla belopp är plus', () => {
  const rows = rowsOf(['2026-12-29', 'ICA', '512,35'], ['2026-12-28', 'Betalning', '-3000']);
  assert.deepEqual(statementRows(rows, { ...COLUMNS, flipped: true }).entries.map(({ amountOre }) => amountOre), [-51235, 300000]);
  const mix = (plus, minus) => [...Array.from({ length: plus }, () => ({ amountOre: 1 })), ...Array.from({ length: minus }, () => ({ amountOre: -1 }))];
  for (const [plus, minus, expected] of [[4, 0, false], [5, 0, true], [9, 1, true], [8, 1, false], [89, 11, false], [90, 10, true], [0, 5, false], [0, 0, false]]) {
    assert.equal(isMostlyIncome(mix(plus, minus)), expected, `${plus} plus, ${minus} minus`);
  }
});

test('(KU3) rubrikraden är den första av de 20 första, och utan den väljs inget', () => {
  const filler = (count) => Array.from({ length: count }, () => ['Utdrag', '1', '2']);
  const at = (count) => guessColumns(rowsOf(...filler(count), ['Datum', 'Text', 'Belopp'], ['Belopp', 'Text', 'Datum']));
  assert.deepEqual([at(0).header, at(0).date, at(19).header], [0, 0, 19]);
  assert.deepEqual(at(20), NOTHING);
  assert.deepEqual(guessColumns([]), NOTHING);
  // Ett löpnummer, ett datum, en text och ett belopp, men inga rubriker: inget gissas.
  const rows = rowsOf(['1', '2026-01-02', 'ICA', '-12,50'], ['2', '2026-01-03', 'SL', '-30']);
  assert.deepEqual(guessColumns(rows), NOTHING);
  assert.equal(statementRows(rows, { header: null, date: 1, text: 2, amount: 3, amountIn: null }).entries.length, 2);
});

const HIDDEN_CAR = Object.freeze({ id: 'egen-hobby', type: 'variable', name: 'Hobby', icon: 'ticket', color: 'teal', hidden: false });
const CATEGORIES = resolveCategories([], [HIDDEN_CAR]);
const hide = (...keys) => CATEGORIES.map((category) => (keys.includes(category.key) ? { ...category, hidden: true } : category));
const suggest = (name, amountOre = -100, history = [], categories = CATEGORIES) => suggestCategory({ name, amountOre }, history, categories)?.category ?? null;

test('(KU4) nyckeln för namn', () => {
  assert.equal(statementKey(' ICA  Maxi *1234 / 26:01 #7 '), 'ica maxi');
  assert.equal(statementKey('Cafe\u0301 1'), 'café');
  assert.equal(statementKey('123/4'), '');
});

test('(KU4) nyckelorden finns, är fria från dubbletter och matchar bara hela ord', () => {
  assert.equal(Object.isFrozen(KEYWORDS) && KEYWORDS.every((row) => Object.isFrozen(row) && Object.isFrozen(row.words)), true);
  const words = KEYWORDS.flatMap((row) => row.words);
  assert.equal(new Set(words).size, words.length);
  assert.equal(words.length, 27);
  for (const { category, words: own } of KEYWORDS) {
    const { type } = STANDARD_CATEGORIES.find(({ key }) => key === category);
    const amount = KIND_BY_CATEGORY_TYPE[type] === 'income' ? 100 : -100;
    for (const word of own) {
      assert.equal(suggest(`KÖP ${word.toUpperCase()} 12`, amount), category, word);
      assert.equal(suggest(word, -amount), null, word);
      assert.equal(suggest(`x${word}`, amount) ?? suggest(`${word}x`, amount) ?? suggest(`${word}9`, amount), null, word);
    }
  }
  assert.equal(suggest('Monica'), null);
  assert.equal(suggest('ICA*KISTA'), 'groceries');
  assert.equal(suggest('Lön ICA AB', 100), 'salary');
  assert.equal(suggest('ICA', -100, [], hide('groceries')), null);
  assert.equal(suggest('ICA hyra', -100, [], hide('groceries')), null);
});

test('(KU4) historiken går före nyckelorden: den senaste med samma nyckel och en tillåten kategori', () => {
  const post = (name, category) => ({ name, category, kind: 'expense' });
  assert.equal(suggest('ICA 123', -100, [post('Annat', 'health'), post('ica 9', 'egen-hobby'), post('ICA', 'restaurants')]), 'egen-hobby');
  assert.equal(suggest('Okänd butik', -100, [post('OKÄND BUTIK', 'buffer')]), 'buffer');
  assert.equal(suggest('Okänd butik', -100, [post('Okänd', 'health')]), null);
  assert.equal(suggest('ICA', -100, [post('ICA', 'egen-hobby'), post('ICA', 'health')], hide('egen-hobby')), 'health');
  assert.equal(suggest('ICA', -100, [post('ICA', 'borttagen'), post('ICA', 'goals'), post('ICA', 'salary')]), 'groceries');
  assert.equal(suggest('Klarna', 100, [post('Klarna', 'groceries'), post('Klarna', 'other_income')]), CATEGORIES.some(({ key }) => key === 'other_income') ? 'other_income' : null);
  assert.equal(suggest('Klarna', -100, [post('Klarna', 'salary'), post('Klarna', 'groceries')]), 'groceries');
  // Samma historik för nästa rad ger samma svar.
  const shared = [post('Okänd butik', 'health')];
  assert.deepEqual([1, 2, 3].map(() => suggest('Okänd butik', -100, shared)), ['health', 'health', 'health']);
  // Ett namn med bara siffror säger inget om vad det var.
  assert.equal(suggest('1234', -100, [post('5678', 'health')]), null);
});

test('(KU4) kategorierna som går att välja', () => {
  const keys = (amountOre, categories = CATEGORIES) => categories.filter((category) => fitsStatement(category, amountOre));
  assert.deepEqual([...new Set(keys(-1).map(({ type }) => type))], ['fixed', 'variable', 'savings']);
  assert.deepEqual([...new Set(keys(1).map(({ type }) => type))], ['income']);
  assert.equal(keys(-1).some(({ key }) => key === 'goals'), false);
  assert.equal(keys(-1, hide('groceries')).some(({ key }) => key === 'groceries'), false);
  assert.equal(keys(1).length + keys(-1).length, CATEGORIES.length - 1);
});

test('(KU5) dubbletterna', () => {
  const row = (date, amountOre = -10000) => ({ line: 1, date, name: 'x', amountOre });
  const item = (occurredOn, values = {}) => ({ kind: 'expense', amountOre: 10000, occurredOn, dueDate: null, recurring: false, ...values });
  const mark = (rows, items) => markDuplicates(rows, items);

  // Två likadana köp samma dag mot en och två poster.
  const two = [row('2026-01-10'), row('2026-01-10')];
  assert.deepEqual(mark(two, [item('2026-01-10')]), [true, false]);
  assert.deepEqual(mark(two, [item('2026-01-10'), item('2026-01-10')]), [true, true]);
  // Samma datum går före ett datum i närheten.
  assert.deepEqual(mark([row('2026-01-09'), row('2026-01-10')], [item('2026-01-10')]), [false, true]);
  // Tre dagar, åt båda hållen, men inte fyra.
  for (const [date, expected] of [['2026-01-07', true], ['2026-01-13', true], ['2026-01-06', false], ['2026-01-14', false]]) {
    assert.deepEqual(mark([row(date)], [item('2026-01-10')]), [expected], date);
  }
  // Den närmaste posten tas, så att nästa rad får den andra.
  assert.deepEqual(mark([row('2026-01-02'), row('2026-01-07')], [item('2026-01-04'), item('2026-01-01')]), [true, true]);
  // Belopp och slag.
  assert.deepEqual(mark([row('2026-01-10', -10001)], [item('2026-01-10')]), [false]);
  assert.deepEqual(mark([row('2026-01-10', 10000)], [item('2026-01-10')]), [false]);
  assert.deepEqual(mark([row('2026-01-10', 10000)], [item('2026-01-10', { kind: 'income' })]), [true]);
  assert.deepEqual(mark([row('2026-01-10')], [item('2026-01-10', { kind: 'income' })]), [false]);
  assert.deepEqual(mark([row('2026-01-10')], [item('2026-01-10', { kind: 'saving' })]), [true]);
  // Förfallodagen när datumet saknas, och en återkommande post oavsett dag.
  assert.deepEqual(mark([row('2026-01-10')], [item(null, { dueDate: '2026-01-12' })]), [true]);
  assert.deepEqual(mark([row('2026-01-10')], [item('2026-01-10', { dueDate: '2026-01-30' })]), [true]);
  assert.deepEqual(mark([row('2026-01-10')], [item(null)]), [false]);
  assert.deepEqual(mark([row('2026-01-31')], [item(null, { recurring: true, dueDate: '2026-01-01' })]), [true]);
  assert.deepEqual(mark([row('2026-01-31')], [item(null, { recurring: true })]), [true]);
  // En post nära i tid går före en återkommande.
  assert.deepEqual(mark([row('2026-01-31'), row('2026-01-20')], [item(null, { recurring: true }), item('2026-01-30')]), [true, true]);
  assert.deepEqual(mark([], [item('2026-01-10')]), []);
});
