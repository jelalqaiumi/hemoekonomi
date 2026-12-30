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

// I den här ordningen när två ger lika många kolumner.
const DELIMITERS = Object.freeze([';', '\t', ',']);

// Början av en .xlsx (en zip) och av en .xls.
const EXCEL_SIGNATURES = Object.freeze([[0x50, 0x4b], [0xd0, 0xcf, 0x11, 0xe0]]);

const DATE_YEAR_FIRST = /^(\d{4})([-/])(\d{2})\2(\d{2})(?:[ T]\d{2}[:.]\d{2}(?:[:.]\d{2})?)?$/;

const DATE_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;

const DATE_DAY_FIRST = /^(\d{2})\.(\d{2})\.(\d{4})$/;

const WHOLE_NUMBER = /^\d+$/;

const MAX_AMOUNT_ORE = 999999999;

const DUPLICATE_DAYS = 3;

const MESSAGES = Object.freeze({
  date: 'Datumet går inte att läsa.',
  amount: 'Beloppet går inte att läsa.',
  amountZero: 'Beloppet är 0.',
  amountTooLarge: 'Beloppet är för stort.',
  bothAmounts: 'Både uttag och insättning är ifyllda.',
  text: 'Texten saknas.'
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

// Beloppet i öre med sitt tecken, eller null. \s täcker också U+00A0 och U+202F.
function parseAmount(cell) {
  const value = cell.replace(/\s/g, '').replace(/^(?:kr|sek)|(?:kr|sek)$/i, '').replace('\u2212', '-');
  const match = /^([+-]?)(\d+|\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{1,2}))?$/.exec(value);
  if (match === null) {
    return null;
  }
  const [, sign, whole, decimals = ''] = match;
  const ore = Number(whole.replace(/[.,]/g, '')) * 100 + Number(decimals.padEnd(2, '0'));
  return sign === '-' && ore !== 0 ? -ore : ore;
}

const isDate = (cell) => parseDate(cell) !== null;

const isAmount = (cell) => parseAmount(cell) !== null && !isDate(cell);

export function guessColumns(rows) {
  const header = rows.length > 0 && !rows[0].cells.some(isDate);
  const data = header ? rows.slice(1) : rows;
  const width = data.reduce((widest, { cells }) => Math.max(widest, cells.length), 0);
  const columns = Array.from({ length: width }, (_, index) => index);

  const firstWhere = (matches, taken) => columns.find((index) => (
    !taken.includes(index) && data.filter(({ cells }) => matches(cells[index] ?? '')).length * 2 >= data.length
  )) ?? null;
  const date = firstWhere(isDate, []);
  // Ett radnummer eller ett kontonummer är heltal utan tecken. Har någon annan kolumn
  // decimaler eller minus är det aldrig beloppet.
  const cellsOf = (index) => data.map(({ cells }) => cells[index] ?? '').filter((cell) => cell.trim() !== '');
  const isNumbering = (index) => cellsOf(index).every((cell) => WHOLE_NUMBER.test(cell.replace(/\s/g, '')));
  const hasAmounts = columns.some((index) => cellsOf(index).some((cell) => isAmount(cell) && !WHOLE_NUMBER.test(cell.replace(/\s/g, ''))));
  const amount = firstWhere(isAmount, hasAmounts ? [date, ...columns.filter(isNumbering)] : [date]);

  let text = null;
  let longest = 0;
  // En andra datumkolumn och saldot är inte text.
  const isTextColumn = (column) => firstWhere(isDate, columns.filter((other) => other !== column)) === null
    && firstWhere(isAmount, columns.filter((other) => other !== column)) === null;
  for (const index of columns.filter(isTextColumn)) {
    const length = data.reduce((sum, { cells }) => sum + (cells[index] ?? '').trim().length, 0);
    if (length > longest) {
      text = index;
      longest = length;
    }
  }
  return { header, date, text, amount, amountIn: null };
}

function cleanName(cell) {
  const text = cell.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  return [...text].slice(0, NAME_MAX_LENGTH).join('').trimEnd();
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

export function statementRows(rows, columns) {
  const entries = [];
  const errors = [];
  for (const { line, cells } of columns.header ? rows.slice(1) : rows) {
    const date = parseDate(cells[columns.date] ?? '');
    const { amountOre, message } = rowAmount(cells[columns.amount] ?? '', columns.amountIn === null ? null : cells[columns.amountIn] ?? '');
    const name = cleanName(cells[columns.text] ?? '');
    if (date === null) {
      errors.push({ line, message: MESSAGES.date });
    } else if (message !== undefined) {
      errors.push({ line, message });
    } else if (name === '') {
      errors.push({ line, message: MESSAGES.text });
    } else {
      entries.push({ line, date, name, amountOre });
    }
  }
  return { entries, errors };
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
