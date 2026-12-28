// Tolken för artiklarnas text (ARKITEKTUR.md del 16 B, "Markdown"). Ren: inga importer,
// ingen klocka och ingen fil. Säkerheten vilar på en regel: all text ur filen går genom
// escapeHtml innan tolken lägger till sina egna taggar.

const OWN_PAGE = /^\/(?!\/)[a-z0-9\/?=#-]*$/;
const SOURCE_PAGE = /^https:\/\/[a-z0-9.-]+(\/[A-Za-z0-9._~\/?=&%#+-]*)?$/;
const CONTACT = 'mailto:info@hemochekonomi.se';

const BLOCK_NAMES = Object.freeze(['kurs', 'valutaraknare', 'rantaexempel', 'rantaraknare', 'knapp']);

const HEADING = /^(#{2,3}) (\S.*)$/;
const BULLET = /^- (\S.*)$/;
const NUMBERED = /^(\d+)\. (\S.*)$/;
const CONTINUATION = /^ {2}(\S.*)$/;
const BLOCK_OPEN = /^::: ([a-z]+)$/;
const BLOCK_END = ':::';
const WORD = /[\p{L}\p{N}]/u;

// Mellanrummen som blir hårda: i 6 000, och mellan talet och enheten. Stjärnor får stå emellan.
const DIGIT_GAP = /(?<=(?<!\d)\d{1,3})[ \n](?=\d{3}(?!\d))/g;
const UNIT_GAP = /(?<=\d\*{0,2})[ \n](?=\*{0,2}(?:%|(?:kr|kronor|kronorna|dollar|procent)(?![\p{L}\p{N}])))/gu;

// Rader som ser ut som Markdown men inte stöds: [mönster, fel], första träffen gäller.
const UNSUPPORTED = Object.freeze([
  [/^\s/, 'Raden börjar med blanktecken. Bara en fortsättning på en punkt får göra det, med exakt två.'],
  [/^#/, 'En rubrik skrivs med ## eller ### och ett blanksteg. Titeln är sidans enda rubrik på nivå 1.'],
  [/^-/, 'En punkt skrivs med - och ett blanksteg.'],
  [/^\+/, 'En rad får inte börja med +. En punkt skrivs med - och ett blanksteg.'],
  [/^\*(\s|$)/, 'En punkt skrivs med - och ett blanksteg, inte med *.'],
  [/^\d+(\)|\.(\s|$))/, 'En numrerad punkt skrivs som 1. och ett blanksteg.'],
  [/^>/, 'Citat med > stöds inte.'],
  [/^\|/, 'Tabeller stöds inte.'],
  [/^:::/, 'Ett block börjar med ::: och ett namn, och slutar med :::.']
]);

const ERRORS = Object.freeze({
  placeholder: 'Tecknen {{ får inte stå i en artikel.',
  field: 'Raden ska ha formen nyckel: värde.',
  duplicate: (key) => `Nyckeln ${key} står två gånger.`,
  blankLine: 'Det ska vara en tom rad före raden.',
  numbering: (expected) => `Punkten ska ha nummer ${expected}.`,
  blockName: (name) => `Blocket ${name} finns inte.`,
  blockTwice: (name) => `Blocket ${name} står två gånger.`,
  blockOpen: (name) => `Blocket ${name} avslutas inte med :::.`,
  stars: 'Stjärnan hör inte till fet eller kursiv text.',
  tooManyStars: 'Tre eller fler stjärnor i följd stöds inte.',
  linkStars: 'En länktext kan inte vara fet eller kursiv.',
  code: 'Tecknet ` stöds inte.',
  image: 'Bilder i texten stöds inte.',
  bracket: 'En hakparentes hör inte till någon länk. En länk skrivs [text](adress).',
  target: 'Länkens adress är inte tillåten.',
  html: 'HTML i texten stöds inte.',
  reference: 'Teckenkoder som &amp; stöds inte. Skriv tecknet.'
});

export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Prövar adressen som den står i filen, före escapningen.
export function isAllowedTarget(target) {
  return OWN_PAGE.test(target) || SOURCE_PAGE.test(target) || target === CONTACT;
}

function errorAt(line, message) {
  return `rad ${line}: ${message}`;
}

// En i taget: push(...more) kastar när listan är mycket lång.
export function addErrors(errors, more) {
  for (const error of more) {
    errors.push(error);
  }
}

// Raderna nyckel: värde i filhuvudet och i ett block. Varje värde är { value, line }.
export function parseFields(lines, firstLine) {
  const fields = new Map();
  const errors = [];
  lines.forEach((text, index) => {
    const line = firstLine + index;
    if (text.includes('{{')) {
      errors.push(errorAt(line, ERRORS.placeholder));
    }
    const split = text.indexOf(': ');
    const key = text.slice(0, split).trim();
    const value = text.slice(split + 2).trim();
    if (split === -1 || key === '' || value === '') {
      errors.push(errorAt(line, ERRORS.field));
    } else if (fields.has(key)) {
      errors.push(errorAt(line, ERRORS.duplicate(key)));
    } else {
      fields.set(key, { value, line });
    }
  });
  return { fields, errors };
}

// Letar efter ett tecken framåt och minns svaret, så att en rad med många [ inte söks
// igenom en gång per tecken. Anropas med stigande from.
function forwardFinder(text, character) {
  let found = -2;
  return (from) => {
    if (found !== -1 && found < from) {
      found = text.indexOf(character, from);
    }
    return found;
  };
}

// Felet för tecknet på platsen at, eller null när det är vanlig text.
function characterError(text, at) {
  if (text[at] === '`') {
    return ERRORS.code;
  }
  if (text[at] === '<') {
    return /[A-Za-z\/!?]/.test(text[at + 1] ?? '') ? ERRORS.html : null;
  }
  const reference = /&(#|[A-Za-z][A-Za-z0-9]*;)/y;
  reference.lastIndex = at;
  return reference.test(text) ? ERRORS.reference : null;
}

function isBlank(character) {
  return character === undefined || /\s/.test(character);
}

// Text med fet, kursiv och länkar. Raderna i source är skilda av \n, som blir ett blanksteg.
// Ett belopp delas aldrig mellan två rader på sidan. Svarar med HTML och den synliga texten.
function renderInline(source, firstLine, errors) {
  const text = source.replace(DIGIT_GAP, '\u00a0').replace(UNIT_GAP, '\u00a0');
  const html = [];
  const visible = [];
  const open = [];
  const nextBracket = forwardFinder(text, ']');
  const nextParenthesis = forwardFinder(text, ')');
  const nextLineBreak = forwardFinder(source, '\n');
  let line = firstLine;
  let position = 0;

  const fail = (message) => {
    if (message !== null) {
      errors.push(errorAt(line, message));
    }
  };
  const write = (part) => {
    html.push(escapeHtml(part.replaceAll('\n', ' ')));
    visible.push(part);
  };
  const advanceTo = (end) => {
    for (let at = nextLineBreak(position); at !== -1 && at < end; at = nextLineBreak(at + 1)) {
      line += 1;
    }
    position = end;
  };

  const stars = (run, start) => {
    const tag = run === '*' ? 'em' : 'strong';
    if (run.length > 2) {
      fail(ERRORS.tooManyStars);
      write(run);
    } else if (open.at(-1)?.run === run && !isBlank(text[start - 1])) {
      open.pop();
      html.push(`</${tag}>`);
    } else if (!open.some((entry) => entry.run === run) && !isBlank(text[start + run.length])) {
      open.push({ run, line, index: html.length });
      html.push(`<${tag}>`);
    } else {
      fail(ERRORS.stars);
      write(run);
    }
  };

  // Svarar med platsen efter länken, eller null när hakparentesen inte hör till en länk.
  const link = (start) => {
    const close = nextBracket(start);
    const end = close !== -1 && text[close + 1] === '(' ? nextParenthesis(close) : -1;
    const label = text.slice(start + 1, close);
    if (end === -1 || label.includes('[') || label.trim() === '') {
      return null;
    }
    for (const { 0: found, index } of label.matchAll(/\*+|[`<&]/g)) {
      fail(found.startsWith('*') ? ERRORS.linkStars : characterError(label, index));
    }
    const target = text.slice(close + 2, end);
    if (isAllowedTarget(target)) {
      html.push(`<a href="${escapeHtml(target)}">`);
      write(label);
      html.push('</a>');
    } else {
      fail(ERRORS.target);
      write(label);
    }
    return end + 1;
  };

  const special = /\*+|!\[|[`[\]<&]/g;
  for (let match = special.exec(text); match !== null; match = special.exec(text)) {
    const { 0: found, index: start } = match;
    write(text.slice(position, start));
    advanceTo(start);
    let end = start + found.length;
    if (found.startsWith('*')) {
      stars(found, start);
    } else if (found === '![') {
      // Hakparentesen läses om, som en länk eller som ensam.
      fail(ERRORS.image);
      write('!');
      end = start + 1;
    } else {
      const afterLink = found === '[' ? link(start) : null;
      if (afterLink === null) {
        fail(found === '[' || found === ']' ? ERRORS.bracket : characterError(text, start));
        write(found);
      } else {
        end = afterLink;
      }
    }
    advanceTo(end);
    special.lastIndex = end;
  }
  write(text.slice(position));

  for (const entry of open) {
    errors.push(errorAt(entry.line, ERRORS.stars));
    html[entry.index] = entry.run;
  }
  return { html: html.join(''), text: visible.join('') };
}

function lineKind(text) {
  if (HEADING.test(text)) {
    return 'heading';
  }
  if (BULLET.test(text)) {
    return 'ul';
  }
  if (NUMBERED.test(text)) {
    return 'ol';
  }
  if (BLOCK_OPEN.test(text)) {
    return 'block';
  }
  return UNSUPPORTED.some(([pattern]) => pattern.test(text)) ? 'unsupported' : 'text';
}

// firstLine är radnumret i filen för textens första rad.
export function renderMarkdown(text, firstLine) {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((line) => line.trimEnd());
  const lastBlockEnd = lines.lastIndexOf(BLOCK_END);
  const body = [];
  const errors = [];
  const usedBlocks = new Set();
  let words = 0;
  let index = 0;

  const fail = (at, message) => errors.push(errorAt(firstLine + at, message));

  // Raderna från from fram till index, som en enda text.
  const inline = (parts, from) => {
    parts.forEach((part, offset) => {
      if (part.includes('{{')) {
        fail(from + offset, ERRORS.placeholder);
      }
    });
    const result = renderInline(parts.join('\n'), firstLine + from, errors);
    words += result.text.split(/\s+/).filter((part) => WORD.test(part)).length;
    return result.html;
  };

  const heading = () => {
    const [, marks, title] = HEADING.exec(lines[index]);
    body.push(`<h${marks.length}>${inline([title], index)}</h${marks.length}>`);
    index += 1;
  };

  const paragraph = () => {
    const from = index;
    while (index < lines.length && lines[index] !== '' && lineKind(lines[index]) === 'text') {
      index += 1;
    }
    body.push(`<p>${inline(lines.slice(from, index), from)}</p>`);
  };

  // Tomma rader mellan två punkter av samma slag delar inte listan.
  const list = (kind) => {
    const items = [];
    let next = index;
    while (next < lines.length && lineKind(lines[next]) === kind) {
      index = next;
      const from = index;
      const [, first, second] = (kind === 'ul' ? BULLET : NUMBERED).exec(lines[index]);
      if (kind === 'ol' && first !== String(items.length + 1)) {
        fail(index, ERRORS.numbering(items.length + 1));
      }
      const parts = [kind === 'ul' ? first : second];
      index += 1;
      while (index < lines.length && CONTINUATION.test(lines[index])) {
        parts.push(CONTINUATION.exec(lines[index])[1]);
        index += 1;
      }
      items.push(`<li>${inline(parts, from)}</li>`);
      next = index;
      while (next < lines.length && lines[next] === '') {
        next += 1;
      }
    }
    body.push(`<${kind}>${items.join('')}</${kind}>`);
  };

  const block = () => {
    const [, name] = BLOCK_OPEN.exec(lines[index]);
    const line = firstLine + index;
    const end = index < lastBlockEnd ? lines.indexOf(BLOCK_END, index) : -1;
    if (!BLOCK_NAMES.includes(name)) {
      fail(index, ERRORS.blockName(name));
    } else if (usedBlocks.has(name)) {
      fail(index, ERRORS.blockTwice(name));
    }
    usedBlocks.add(name);
    if (end === -1) {
      fail(index, ERRORS.blockOpen(name));
      index += 1;
      return;
    }
    const { fields, errors: fieldErrors } = parseFields(lines.slice(index + 1, end), line + 1);
    addErrors(errors, fieldErrors);
    body.push({ name, params: fields, line });
    index = end + 1;
  };

  const unsupported = () => {
    fail(index, UNSUPPORTED.find(([pattern]) => pattern.test(lines[index]))[1]);
    body.push(`<p>${inline([lines[index]], index)}</p>`);
    index += 1;
  };

  let previous = null;
  while (index < lines.length) {
    if (lines[index] === '') {
      index += 1;
      previous = null;
      continue;
    }
    const kind = lineKind(lines[index]);
    // En rad med ett eget fel, och raden efter den, får inte ett till för den tomma raden.
    if (previous !== null && previous !== 'unsupported' && kind !== 'unsupported') {
      fail(index, ERRORS.blankLine);
    }
    if (kind === 'heading') {
      heading();
    } else if (kind === 'ul' || kind === 'ol') {
      list(kind);
    } else if (kind === 'block') {
      block();
    } else if (kind === 'unsupported') {
      unsupported();
    } else {
      paragraph();
    }
    previous = kind;
  }
  return { body, words, errors };
}
