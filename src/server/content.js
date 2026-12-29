import fs from 'node:fs/promises';
import path from 'node:path';

import { addErrors, parseFields, renderMarkdown } from './markdown.js';

// Innehåll från Markdown-filer: artiklarna, orden, checklistorna och tipsen (ARKITEKTUR.md,
// "Etapp 8, paket 8.1"). Varje fil har ett huvud mellan --- och en text som markdown.js tolkar.

const FRONT_MATTER_MARK = '---';
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_MAX_LENGTH = 60;
const FILE_SUFFIX = '.md';

export const DRAFT_NOTE = '<p class="artikel-utkast">Utkast. Syns inte på hemochekonomi.se.</p>';

export function errorAt(line, message) {
  return `rad ${line}: ${message}`;
}

export function lengthCheck(min, max) {
  return (value) => {
    // Längden mäts i tecken. En kodpunkt är högst två kodenheter, så en mycket lång text
    // behöver inte räknas.
    const length = value.length > 2 * max ? Infinity : [...value].length;
    return length >= min && length <= max ? null : `ska ha ${min}\u2013${max} tecken.`;
  };
}

export function patternCheck(pattern, message) {
  return (value) => (pattern.test(value) ? null : message);
}

export const DRAFT_FIELD = Object.freeze({
  check: patternCheck(/^true$/, 'ska vara true. Ta bort raden när texten ska publiceras.'),
  optional: true
});

// Prövar fälten mot rules, { nyckel: { check, optional } }. check svarar med null eller slutet
// av feltexten. Svarar med värdena, och lägger felen i errors.
export function checkFields(fields, rules, line, errors) {
  const values = {};
  for (const [key, field] of fields) {
    if (!Object.hasOwn(rules, key)) {
      errors.push(errorAt(field.line, `Nyckeln ${key} finns inte.`));
      continue;
    }
    const problem = rules[key].check(field.value);
    if (problem === null) {
      values[key] = field.value;
    } else {
      errors.push(errorAt(field.line, `${key} ${problem}`));
    }
  }
  for (const [key, { optional = false }] of Object.entries(rules)) {
    if (!optional && !fields.has(key)) {
      errors.push(errorAt(line, `Nyckeln ${key} saknas.`));
    }
  }
  return values;
}

// Antalet ord i texten, som ett fel i errors när det är utanför gränserna.
export function checkWords(words, min, max, errors) {
  if (words < min || words > max) {
    errors.push(`Texten ska ha ${min}\u2013${max} ord, och har ${words}.`);
  }
}

// Huvudet, slugens form, fälten mot rules och texten. checkHead lägger till egna fel för
// huvudet, före textens. errors är tom när allt är rätt.
export function parseContent(slug, source, rules, checkHead = () => {}) {
  const errors = [];
  if (!SLUG_PATTERN.test(slug) || slug.length > SLUG_MAX_LENGTH) {
    errors.push(`Filnamnet ska ha a\u2013z, 0\u20139 och bindestreck mellan orden, och högst ${SLUG_MAX_LENGTH} tecken.`);
  }
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const end = lines.indexOf(FRONT_MATTER_MARK, 1);
  if (lines[0] !== FRONT_MATTER_MARK || end === -1) {
    errors.push('rad 1: Filen ska börja med ett huvud mellan två rader med ---.');
    return { values: {}, fields: new Map(), body: [], words: 0, errors };
  }

  const { fields, errors: fieldErrors } = parseFields(lines.slice(1, end), 2);
  addErrors(errors, fieldErrors);
  const values = checkFields(fields, rules, 1, errors);
  checkHead(values, fields, errors);

  const { body, words, errors: textErrors } = renderMarkdown(lines.slice(end + 1).join('\n'), end + 2);
  addErrors(errors, textErrors);
  return { values, fields, body, words, errors };
}

async function readContentFile(dir, fileName, fileNames, parse) {
  let bytes;
  try {
    bytes = await fs.readFile(path.join(dir, fileName));
  } catch {
    return { errors: ['Filen gick inte att läsa.'] };
  }
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { errors: ['Filen är inte sparad som UTF-8.'] };
  }
  return parse(fileName.slice(0, -FILE_SUFFIX.length), source, fileNames);
}

// Filerna i en katalog. I drift läses den en gång och utan utkasten, annars vid varje
// anrop, så att en ändrad fil syns när sidan laddas om. En trasig fil utelämnas och loggas.
// parse(slug, source, fileNames) svarar { item } eller { errors }.
export function createContentStore({ dir, parse, compare, readFailed, broken }) {
  const logged = new Set();
  let inProduction = null;

  const log = (message) => {
    if (!logged.has(message)) {
      logged.add(message);
      console.error(message);
    }
  };

  const readAll = async (production) => {
    let fileNames;
    try {
      fileNames = (await fs.readdir(dir)).sort();
    } catch {
      log(readFailed);
      return [];
    }
    const items = [];
    for (const fileName of fileNames.filter((name) => name.endsWith(FILE_SUFFIX))) {
      const { item, errors } = await readContentFile(dir, fileName, fileNames, parse);
      if (errors !== undefined) {
        log(broken(fileName, errors));
        continue;
      }
      if (production && item.draft) {
        continue;
      }
      items.push(item);
    }
    return items.sort(compare);
  };

  return {
    dir,
    read() {
      if (process.env.NODE_ENV !== 'production') {
        return readAll(false);
      }
      inProduction ??= readAll(true);
      return inProduction;
    }
  };
}
