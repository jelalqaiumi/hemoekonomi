import { DRAFT_FIELD, checkWords, createContentStore, lengthCheck, parseContent } from './content.js';
import { escapeHtml } from './markdown.js';
import { getTipDir } from './paths.js';

// Månadens spartips på startsidan: en fil per kalendermånad i src/spartips, 01.md till
// 12.md (ARKITEKTUR.md, "Etapp 8, paket 8.3").

const PLACEHOLDER = '{{SPARTIPS}}';
const MONTH_PATTERN = /^(0[1-9]|1[0-2])$/;

const FIELDS = Object.freeze({
  title: { check: lengthCheck(5, 60) },
  draft: DRAFT_FIELD
});

export function parseTip(slug, source) {
  const { values, body, words, errors } = parseContent(slug, source, FIELDS);
  if (!MONTH_PATTERN.test(slug)) {
    errors.push('Filnamnet ska vara månadens nummer, 01\u201312.');
  }
  if (body.length !== 1 || !String(body[0]).startsWith('<p>')) {
    errors.push('Tipset ska vara ett enda stycke.');
  }
  checkWords(words, 15, 60, errors);
  if (errors.length > 0) {
    return { errors };
  }
  return { item: { slug, title: values.title, draft: values.draft !== undefined, body } };
}

export function createTipStore({ dir = getTipDir() } = {}) {
  return createContentStore({
    dir,
    parse: parseTip,
    compare: (a, b) => a.slug.localeCompare(b.slug),
    readFailed: 'Spartipsen gick inte att läsa.',
    broken: (fileName, errors) => `Spartipset ${fileName} visas inte: ${errors.join(' ')}`
  });
}

// Tipset för månaden i today. Utan ett tips för just den månaden visas ingenting.
export function insertTip(html, tips, today) {
  const month = today.slice(5, 7);
  const tip = tips.find(({ slug }) => slug === month);
  return html.replace(PLACEHOLDER, () => (tip === undefined ? '' : `<section class="spartips">
<div class="block block-smal">
<h2>Månadens spartips</h2>
<h3>${escapeHtml(tip.title)}</h3>
${tip.body.join('\n')}
</div>
</section>`));
}
