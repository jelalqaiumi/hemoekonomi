import { GOALS_CATEGORY_KEY, KIND_BY_CATEGORY_TYPE, findCategory } from './category.js';
import { daysBetween, isValidIsoDate } from './dates.js';
import { NAME_MAX_LENGTH } from './entry.js';
import { normalizeName } from './names.js';

// Tolkningen av en banks CSV-fil (ARKITEKTUR.md, "Etapp 6.4: hämta in ett
// kontoutdrag"). Allt här körs i webbläsaren: filen skickas aldrig.

export const STATEMENT_MAX_BYTES = 1000000;

export const STATEMENT_MESSAGES = Object.freeze({
  tooLarge: 'Filen är för stor. Ladda ner en kortare period från banken.',
  excel: 'Det här är en Excel-fil. Ladda ner utdraget som CSV från banken, eller öppna filen och spara den som CSV.',
  unreadable: 'Filen går inte att läsa. Välj en CSV-fil.'
});

const MAX_ROWS = 2000;

const SAMPLE_ROWS = 20;

// Bankernas rubriker, i den ordning de väljs (ARKITEKTUR.md, "Rubrikerna"). Hela rutan
// jämförs, så saldon, löpnummer och typer väljs aldrig. Beloppet har en egen regel.
const HEADERS = Object.freeze({
  date: ['Bokföringsdag', 'Bokföringsdatum', 'Bokförd', 'Transaktionsdag', 'Transaktionsdatum', 'Reskontradatum', 'Datum', 'Valutadag', 'Valutadatum'].map(headerKey),
  amountOut: ['Uttag'].map(headerKey),
  amountIn: ['Insättning', 'Insättningar'].map(headerKey),
  currency: ['Valuta', 'Valutakod'].map(headerKey),
  text: ['Beskrivning', 'Text', 'Rubrik', 'Specifikation', 'Transaktion', 'Meddelande', 'Mottagare', 'Namn', 'Referens'].map(headerKey)
});

// Rubriken på en beloppskolumn, efter headerKey: ordet slutar med belopp.
const AMOUNT_HEADER = /belopp(?!\p{L})/u;

const NOT_AMOUNT_HEADER = /saldo|grans/;

const SEK_WORDS = Object.freeze(['sek', 'kr', 'kronor']);

const FOREIGN_WORD = /(?<!\p{L})(?:eur|euro|usd|gbp|nok|dkk|chf|pln)(?!\p{L})/u;

// Färre rader än så säger inget om filens tecken.
const MIN_SIGN_ROWS = 5;

// I den här ordningen när två ger lika många kolumner.
const DELIMITERS = Object.freeze([';', '\t', ',']);

// Början av en .xlsx (en zip) och av en .xls.
const EXCEL_SIGNATURES = Object.freeze([[0x50, 0x4b], [0xd0, 0xcf, 0x11, 0xe0]]);

const DATE_YEAR_FIRST = /^(\d{4})([-/])(\d{2})\2(\d{2})(?:[ T]\d{2}[:.]\d{2}(?:[:.]\d{2})?)?$/;

const DATE_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;

const DATE_DAY_FIRST = /^(\d{2})\.(\d{2})\.(\d{4})$/;

const MAX_AMOUNT_ORE = 999999999;

const MAX_CURRENCY_LENGTH = 10;

const DUPLICATE_DAYS = 3;

const MESSAGES = Object.freeze({
  date: 'Datumet går inte att läsa.',
  amount: 'Beloppet går inte att läsa.',
  amountZero: 'Beloppet är 0.',
  amountTooLarge: 'Beloppet är för stort.',
  bothAmounts: 'Både uttag och insättning är ifyllda.',
  text: 'Texten saknas.',
  currency: (currency) => `Beloppet är i ${currency}. Lägg in raden för hand i kronor.`
});

export const KEYWORDS = Object.freeze([
  ['groceries', ['ica', 'coop', 'willys', 'hemköp', 'lidl', 'city gross']],
  ['restaurants', ['restaurang', 'pizzeria', 'café']],
  ['transport', ['sl', 'sj', 'västtrafik', 'skånetrafiken', 'preem', 'okq8', 'circle k']],
  ['subscription', ['netflix', 'spotify']],
  ['mobile', ['telia', 'telenor', 'tele2']],
  ['health', ['apotek', 'apoteket', 'tandläkare']],
  ['housing', ['hyra']],
  ['insurance', ['försäkring']],
  ['salary', ['lön']]
].map(([category, words]) => Object.freeze({ category, words: Object.freeze(words) })));

// Hela ord: varken bokstav eller siffra intill.
const KEYWORD_PATTERNS = KEYWORDS.map(({ category, words }) => ({
  category,
  pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'u')
}));

export function decodeStatement(bytes) {
  if (EXCEL_SIGNATURES.some((signature) => signature.every((byte, index) => bytes[index] === byte))) {
    return { error: STATEMENT_MESSAGES.excel };
  }
  if (bytes.includes(0)) {
    return { error: STATEMENT_MESSAGES.unreadable };
  }
  // Båda tar bort en BOM.
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes) };
  }
}

// Högst limit rader med innehåll, med radnumret i filen där de börjar. null när
// ett citattecken aldrig avslutas.
function readRows(text, delimiter, limit) {
  const rows = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;

  const endCell = () => {
    cells.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (cells.some((value) => value.trim() !== '')) {
      rows.push({ line: startLine, cells });
    }
    cells = [];
  };

  for (let index = 0; index < text.length && rows.length < limit; index += 1) {
    const char = text[index];
    if (char === '\n') {
      line += 1;
    }
    if (quoted) {
      if (char !== '"') {
        cell += char;
      } else if (text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (char === '"' && cell === '') {
      quoted = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n') {
      endRow();
      startLine = line;
    } else if (char !== '\r' || text[index + 1] !== '\n') {
      cell += char;
    }
  }
  if (quoted) {
    return null;
  }
  if (rows.length < limit) {
    endRow();
  }
  return rows;
}

// Så många kolumner som flest av raderna har, och det större antalet när två är lika vanliga.
function commonWidth(rows) {
  const counts = new Map();
  for (const { cells } of rows) {
    counts.set(cells.length, (counts.get(cells.length) ?? 0) + 1);
  }
  return [...counts].sort(([widthA, countA], [widthB, countB]) => countB - countA || widthB - widthA)[0]?.[0] ?? 0;
}

export function parseCsv(text) {
  let best = null;
  let width = 1;
  for (const delimiter of DELIMITERS) {
    const candidate = commonWidth(readRows(text, delimiter, SAMPLE_ROWS) ?? []);
    if (candidate > width) {
      best = delimiter;
      width = candidate;
    }
  }
  const rows = best === null ? null : readRows(text, best, MAX_ROWS + 1);
  if (rows === null) {
    return { error: STATEMENT_MESSAGES.unreadable };
  }
  return rows.length > MAX_ROWS ? { error: STATEMENT_MESSAGES.tooLarge } : { rows };
}

function parseDate(cell) {
  const value = cell.trim();
  let parts = null;
  if (DATE_YEAR_FIRST.test(value)) {
    const [, year, , month, day] = DATE_YEAR_FIRST.exec(value);
    parts = [year, month, day];
  } else if (DATE_COMPACT.test(value)) {
    parts = DATE_COMPACT.exec(value).slice(1);
  } else if (DATE_DAY_FIRST.test(value)) {
    parts = DATE_DAY_FIRST.exec(value).slice(1).reverse();
  }
  const date = parts === null ? null : parts.join('-');
  return isValidIsoDate(date) ? date : null;
}

// Beloppet i öre med sitt tecken, eller null. \s täcker också U+00A0 och U+202F. Grupperna
// har samma tecken, som inte får komma igen före decimalerna.
function parseAmount(cell) {
  const value = cell.replace(/\s/g, '').replace(/^(?:kr|sek)|(?:kr|sek)$/i, '').replace(/[\u2212\u2013]/, '-').replace(/^(.+)-$/, '-$1');
  const match = /^([+-]?)(\d+|[1-9]\d{0,2}(?:(?:\.\d{3})+(?!\.)|(?:,\d{3})+(?!,)))(?:[.,](\d{1,2}))?$/.exec(value);
  if (match === null) {
    return null;
  }
  const [, sign, whole, decimals = ''] = match;
  const ore = Number(whole.replace(/[.,]/g, '')) * 100 + Number(decimals.padEnd(2, '0'));
  return sign === '-' && ore !== 0 ? -ore : ore;
}

function headerKey(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

// Kolumnerna ur en rubrikrad, eller null när raden inte är en. Med flera kolumner för
// belopp är amount null: vilken som är i kronor går inte att veta.
function headerColumns({ cells }) {
  const names = cells.map(headerKey);
  const columnOf = (words) => words.map((word) => names.indexOf(word)).find((index) => index !== -1) ?? null;
  const date = columnOf(HEADERS.date);
  const text = columnOf(HEADERS.text);
  const amounts = names.flatMap((name, index) => (AMOUNT_HEADER.test(name) && !NOT_AMOUNT_HEADER.test(name) ? [index] : []));
  if (date === null) {
    return null;
  }
  if (amounts.length > 0) {
    return { date, text, amount: amounts.length === 1 ? amounts[0] : null, amountIn: null };
  }
  const amount = columnOf(HEADERS.amountOut);
  const amountIn = columnOf(HEADERS.amountIn);
  return amount === null || amountIn === null ? null : { date, text, amount, amountIn };
}

// Rubrikraden avgör kolumnerna. Finns ingen gissas inget: ett löpnummer går också att
// läsa som ett belopp.
export function guessColumns(rows) {
  for (const [header, row] of rows.slice(0, SAMPLE_ROWS).entries()) {
    const columns = headerColumns(row);
    if (columns !== null) {
      return { header, ...columns };
    }
  }
  return { header: null, date: null, text: null, amount: null, amountIn: null };
}

// Raderna under rubrikraden, eller alla när det inte finns någon.
export function dataRows(rows, header) {
  return header === null ? rows : rows.slice(header + 1);
}

function cleanName(cell, maxLength = NAME_MAX_LENGTH) {
  const text = cell.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  return [...text].slice(0, maxLength).join('').trimEnd();
}

// Den främmande valutan för en rad, eller null när beloppet är i kronor. Rubriken på
// beloppets egen kolumn går före filens valutakolumner.
function currencyReader(names, amountColumn) {
  const own = names[amountColumn] ?? '';
  if (own.split(/[^\p{L}]+/u).some((word) => SEK_WORDS.includes(word))) {
    return () => null;
  }
  const foreign = FOREIGN_WORD.exec(own);
  if (foreign !== null) {
    return () => foreign[0].toUpperCase();
  }
  const columns = names.flatMap((name, index) => (HEADERS.currency.includes(name) ? [index] : []));
  return (cells) => columns
    .map((index) => cleanName(cells[index] ?? '', MAX_CURRENCY_LENGTH))
    .find((currency) => currency !== '' && !SEK_WORDS.includes(currency.toLowerCase())) ?? null;
}

// { amountOre } eller { message }. Med en egen kolumn för insättningar avgör kolumnen
// tecknet. En nolla i den ena räknas inte som ifylld: banker skriver 0,00 där inget hänt.
function rowAmount(outCell, inCell) {
  if (inCell === null) {
    const amountOre = parseAmount(outCell);
    return amountOre === null ? { message: MESSAGES.amount } : checkedAmount(amountOre);
  }
  const filled = [outCell, inCell].map((cell) => (cell.trim() === '' ? 0 : parseAmount(cell)));
  if (filled.includes(null) || [outCell, inCell].every((cell) => cell.trim() === '')) {
    return { message: MESSAGES.amount };
  }
  const [out, into] = filled.map(Math.abs);
  if (out !== 0 && into !== 0) {
    return { message: MESSAGES.bothAmounts };
  }
  return checkedAmount(into === 0 && out !== 0 ? -out : into);
}

function checkedAmount(amountOre) {
  if (amountOre === 0) {
    return { message: MESSAGES.amountZero };
  }
  return Math.abs(amountOre) > MAX_AMOUNT_ORE ? { message: MESSAGES.amountTooLarge } : { amountOre };
}

// Raderna i filens första tabell. skipped är raderna under en ny rubrikrad: de kan ha
// kolumnerna på andra platser.
export function statementRows(rows, columns) {
  const entries = [];
  const errors = [];
  const table = dataRows(rows, columns.header);
  const nextHeader = columns.header === null ? -1 : table.findIndex((row) => headerColumns(row) !== null);
  const own = nextHeader === -1 ? table : table.slice(0, nextHeader);
  const skipped = table.slice(own.length).filter((row) => headerColumns(row) === null).length;
  const currencyOf = currencyReader(columns.header === null ? [] : rows[columns.header].cells.map(headerKey), columns.amount);
  for (const { line, cells } of own) {
    const date = parseDate(cells[columns.date] ?? '');
    const currency = currencyOf(cells);
    const { amountOre, message } = rowAmount(cells[columns.amount] ?? '', columns.amountIn === null ? null : cells[columns.amountIn] ?? '');
    const name = cleanName(cells[columns.text] ?? '');
    if (date === null) {
      errors.push({ line, message: MESSAGES.date });
    } else if (currency !== null) {
      errors.push({ line, message: MESSAGES.currency(currency) });
    } else if (message !== undefined) {
      errors.push({ line, message });
    } else if (name === '') {
      errors.push({ line, message: MESSAGES.text });
    } else {
      entries.push({ line, date, name, amountOre: columns.flipped ? -amountOre : amountOre });
    }
  }
  return { entries, errors, skipped };
}

// Sant när nästan alla belopp är plus. Då kan filen ha köp utan minus.
export function isMostlyIncome(entries) {
  const income = entries.filter(({ amountOre }) => amountOre > 0).length;
  return entries.length >= MIN_SIGN_ROWS && income * 10 >= entries.length * 9;
}

export function statementKey(name) {
  return normalizeName(name).replace(/[\d*/:#]/g, '').replace(/\s+/g, ' ').trim();
}

function hasRightType(category, amountOre) {
  return (KIND_BY_CATEGORY_TYPE[category.type] === 'income') === (amountOre > 0);
}

// Kategorierna som går att välja för en rad: slaget följer beloppets tecken, och
// Sparmål har egna insättningar.
export function fitsStatement(category, amountOre) {
  return !category.hidden && category.key !== GOALS_CATEGORY_KEY && hasRightType(category, amountOre);
}

// Nyckeln för varje post i historiken räknas en gång, inte en gång per rad i filen.
const historyKeys = new WeakMap();

function historyKey(item) {
  const known = historyKeys.get(item);
  if (known !== undefined) {
    return known;
  }
  const key = statementKey(item.name);
  historyKeys.set(item, key);
  return key;
}

// history är kontots poster, den senaste först.
export function suggestCategory({ name, amountOre }, history, categories) {
  const passes = (key, isRight) => {
    const category = findCategory(categories, key);
    return category !== null && isRight(category, amountOre);
  };
  const key = statementKey(name);
  const earlier = key === '' ? undefined : history.find((item) => historyKey(item) === key && passes(item.category, fitsStatement));
  if (earlier !== undefined) {
    return { category: earlier.category };
  }
  const text = normalizeName(name);
  const keyword = KEYWORD_PATTERNS.find(({ category, pattern }) => pattern.test(text) && passes(category, hasRightType));
  return keyword === undefined || !passes(keyword.category, fitsStatement) ? null : { category: keyword.category };
}

// Vilka rader som kanske redan finns bland månadens poster. Varje post motsvarar
// högst en rad, så att två likadana köp inte blir dubbletter av en enda post.
export function markDuplicates(entries, items) {
  const left = [...items];
  const found = entries.map(() => false);
  const pair = (distanceOf) => {
    entries.forEach((entry, index) => {
      if (found[index]) {
        return;
      }
      let nearest = null;
      for (const item of left) {
        const isSame = (item.kind === 'income') === (entry.amountOre > 0) && item.amountOre === Math.abs(entry.amountOre);
        const distance = isSame ? distanceOf(entry, item) : null;
        if (distance !== null && (nearest === null || distance < nearest.distance)) {
          nearest = { item, distance };
        }
      }
      if (nearest !== null) {
        found[index] = true;
        left.splice(left.indexOf(nearest.item), 1);
      }
    });
  };
  const days = (entry, item) => {
    const date = item.occurredOn ?? item.dueDate ?? null;
    return date === null ? null : Math.abs(daysBetween(date, entry.date));
  };
  pair((entry, item) => (days(entry, item) === 0 ? 0 : null));
  pair((entry, item) => {
    const distance = days(entry, item);
    if (distance !== null && distance <= DUPLICATE_DAYS) {
      return distance;
    }
    return item.recurring ? DUPLICATE_DAYS + 1 : null;
  });
  return found;
}
