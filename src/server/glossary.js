import {
  DRAFT_FIELD,
  DRAFT_NOTE,
  checkWords,
  createContentStore,
  errorAt,
  lengthCheck,
  parseContent
} from './content.js';
import { escapeHtml } from './markdown.js';
import { getGlossaryDir } from './paths.js';
import { BASE_URL_PLACEHOLDER, SITE_NAME, fillTemplate, jsonLdScript, pageShare, shareTags } from './seo.js';

// Ordlistan i src/ordlista, ett ord per fil (ARKITEKTUR.md, "Etapp 8, paket 8.1").

export const GLOSSARY_PATH = '/ordlista';
const LIST_HEADING = 'Ordlista';
export const GLOSSARY_LINK = Object.freeze([GLOSSARY_PATH, LIST_HEADING]);
const LIST_TITLE = 'Ordlista om privatekonomi';
const LIST_DESCRIPTION =
  'Ordlista med vanliga ord om lån, sparande, skatt och budget, förklarade på enkel svenska. Gratis att läsa och utan konto.';
const GENERAL_NOTE = 'Texten är allmän information och inte finansiell rådgivning.';

const FIELDS = Object.freeze({
  word: { check: lengthCheck(2, 29) },
  description: { check: lengthCheck(70, 160) },
  draft: DRAFT_FIELD
});

export function parseWord(slug, source) {
  const { values, body, words, errors } = parseContent(slug, source, FIELDS);
  for (const { line } of body.filter((part) => typeof part !== 'string')) {
    errors.push(errorAt(line, 'Block stöds inte i ordlistan.'));
  }
  checkWords(words, 60, 300, errors);
  if (errors.length > 0) {
    return { errors };
  }
  const { word, description, draft } = values;
  return { item: { slug, word, description, draft: draft !== undefined, body } };
}

export function createGlossaryStore({ dir = getGlossaryDir() } = {}) {
  return createContentStore({
    dir,
    parse: parseWord,
    compare: (a, b) => a.word.localeCompare(b.word, 'sv'),
    readFailed: 'Ordlistan gick inte att läsa.',
    broken: (fileName, errors) => `Ordet ${fileName} visas inte: ${errors.join(' ')}`
  });
}

export function wordPath({ slug }) {
  return `${GLOSSARY_PATH}/${slug}`;
}

// Listan och de publicerade orden, eller ingenting när inget ord är publicerat.
export function glossaryPaths(words) {
  const published = words.filter(({ draft }) => !draft);
  return published.length === 0 ? [] : [GLOSSARY_PATH, ...published.map(wordPath)];
}

function capitalized(word) {
  const [first, ...rest] = word;
  return first.toLocaleUpperCase('sv') + rest.join('');
}

function wordContent({ word, draft, body }) {
  return `<article class="artikel">
<div class="block block-smal">
${draft ? `${DRAFT_NOTE}\n` : ''}<h1>${escapeHtml(capitalized(word))}</h1>
<div class="artikel-text">
${body.join('\n')}
</div>
<p class="artikel-ansvar">${GENERAL_NOTE}</p>
<p><a href="${GLOSSARY_PATH}">Hela ordlistan</a></p>
</div>
</article>`;
}

function wordJsonLd({ word, description, slug }) {
  return jsonLdScript({
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    name: word,
    description,
    url: `${BASE_URL_PLACEHOLDER}${wordPath({ slug })}`,
    inLanguage: 'sv',
    inDefinedTermSet: { '@type': 'DefinedTermSet', name: LIST_HEADING, url: `${BASE_URL_PLACEHOLDER}${GLOSSARY_PATH}` }
  });
}

function listContent(words) {
  const rows = words.map((entry) =>
    `<li><a href="${wordPath(entry)}">${escapeHtml(capitalized(entry.word))}</a>: ${escapeHtml(entry.description)}${entry.draft ? ' (Utkast)' : ''}</li>`);
  return `<section class="artiklar-sida">
<div class="block block-smal">
<h1>${LIST_HEADING}</h1>
<p class="artikel-ingress">Ord om privatekonomi, förklarade på enkel svenska.</p>
<ul class="artikel-text-lista">
${rows.join('\n')}
</ul>
</div>
</section>`;
}

// Listan eller sidan för ett ord, som { html, indexed }. null när sökvägen inte finns.
export function renderGlossaryPage(template, pathname, words) {
  const isList = pathname === GLOSSARY_PATH && words.length > 0;
  const entry = words.find((candidate) => wordPath(candidate) === pathname);
  if (!isList && entry === undefined) {
    return null;
  }
  const page = isList
    ? { title: LIST_TITLE, description: LIST_DESCRIPTION, jsonLd: '', content: listContent(words) }
    : { title: `Vad betyder ${entry.word}?`, description: entry.description, jsonLd: wordJsonLd(entry), content: wordContent(entry) };
  const html = fillTemplate(template, {
    TITEL: `${escapeHtml(page.title)} | ${SITE_NAME}`,
    BESKRIVNING: escapeHtml(page.description),
    SKRIPT: '',
    SOKVAG: pathname,
    OGTYP: 'website',
    DELNING: shareTags(pageShare(GLOSSARY_PATH, LIST_HEADING)),
    JSONLD: page.jsonLd,
    INNEHALL: page.content
  });
  return { html, indexed: glossaryPaths(words).includes(pathname) };
}
