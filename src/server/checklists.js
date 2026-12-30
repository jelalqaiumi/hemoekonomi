import {
  DRAFT_FIELD,
  DRAFT_NOTE,
  createContentStore,
  lengthCheck,
  parseContent
} from './content.js';
import { escapeHtml } from './markdown.js';
import { getChecklistDir } from './paths.js';
import { SITE_NAME, fillTemplate, pageShare, shareTags } from './seo.js';

// Checklistorna i src/checklistor: en textfil och en PDF per lista (ARKITEKTUR.md,
// "Etapp 8, paket 8.2"). PDF:en görs ur sidan för hand, se README.md.

export const CHECKLISTS_PATH = '/checklistor';
const LIST_HEADING = 'Checklistor';
export const CHECKLISTS_LINK = Object.freeze([CHECKLISTS_PATH, LIST_HEADING]);
const LIST_TITLE = 'Checklistor om hem och ekonomi';
const LIST_DESCRIPTION =
  'Checklistor för flytten, första lägenheten och bolånet. Läs dem här eller ladda ner dem som PDF, gratis och utan konto.';

const FIELDS = Object.freeze({
  title: { check: lengthCheck(10, 41) },
  description: { check: lengthCheck(70, 160) },
  ingress: { check: lengthCheck(40, 160) },
  draft: DRAFT_FIELD
});

function occurrences(parts, mark) {
  return parts.join('').split(mark).length - 1;
}

export function parseChecklist(slug, source, fileNames) {
  const { values, body, errors } = parseContent(slug, source, FIELDS);
  if (!body.every((part) => typeof part === 'string' && /^<(h2|ul)>/.test(part))) {
    errors.push('En checklista har bara rubriker och punkter.');
  } else {
    const headings = occurrences(body, '<h2>');
    const items = occurrences(body, '<li>');
    if (headings < 2 || items < 10 || items > 40) {
      errors.push(`Checklistan ska ha minst två rubriker och 10\u201340 punkter, och har ${headings} och ${items}.`);
    }
  }
  if (errors.length > 0) {
    return { errors };
  }
  const { title, description, ingress, draft } = values;
  return {
    item: { slug, title, description, ingress, draft: draft !== undefined, body, hasPdf: fileNames.includes(`${slug}.pdf`) }
  };
}

export function createChecklistStore({ dir = getChecklistDir() } = {}) {
  return createContentStore({
    dir,
    parse: parseChecklist,
    compare: (a, b) => a.title.localeCompare(b.title, 'sv'),
    readFailed: 'Checklistorna gick inte att läsa.',
    broken: (fileName, errors) => `Checklistan ${fileName} visas inte: ${errors.join(' ')}`
  });
}

export function checklistPath({ slug }) {
  return `${CHECKLISTS_PATH}/${slug}`;
}

// Sökvägen till PDF:en, eller null när filen inte finns.
export function pdfPath(checklist) {
  return checklist.hasPdf ? `${checklistPath(checklist)}.pdf` : null;
}

// Listan och de publicerade checklistorna, eller ingenting när ingen är publicerad.
export function checklistPaths(checklists) {
  const published = checklists.filter(({ draft }) => !draft);
  return published.length === 0 ? [] : [CHECKLISTS_PATH, ...published.map(checklistPath)];
}

function checklistContent(checklist) {
  const pdf = pdfPath(checklist);
  return `<article class="artikel checklista">
<div class="block block-smal">
${checklist.draft ? `${DRAFT_NOTE}\n` : ''}<h1>${escapeHtml(checklist.title)}</h1>
<p class="artikel-ingress">${escapeHtml(checklist.ingress)}</p>
${pdf === null ? '' : `<p class="artikel-knapp"><a class="knapp knapp-guld" href="${pdf}">Ladda ner som PDF</a></p>\n`}<div class="artikel-text">
${checklist.body.join('\n')}
</div>
<p class="artikel-ansvar">Checklistan är allmän information och inte finansiell rådgivning.</p>
<p class="checklista-fler"><a href="${CHECKLISTS_PATH}">Fler checklistor</a></p>
</div>
</article>`;
}

function listContent(checklists) {
  const rows = checklists.map((checklist) =>
    `<li><a href="${checklistPath(checklist)}">${escapeHtml(checklist.title)}</a>: ${escapeHtml(checklist.ingress)}${checklist.draft ? ' (Utkast)' : ''}</li>`);
  return `<section class="artiklar-sida">
<div class="block block-smal">
<h1>${LIST_HEADING}</h1>
<p class="artikel-ingress">Att läsa här eller ladda ner och skriva ut.</p>
<ul class="artikel-text-lista">
${rows.join('\n')}
</ul>
</div>
</section>`;
}

// Listan eller sidan för en checklista, som { html, indexed }. null när sökvägen inte finns.
export function renderChecklistPage(template, pathname, checklists) {
  const isList = pathname === CHECKLISTS_PATH && checklists.length > 0;
  const checklist = checklists.find((candidate) => checklistPath(candidate) === pathname);
  if (!isList && checklist === undefined) {
    return null;
  }
  const page = isList
    ? { title: LIST_TITLE, description: LIST_DESCRIPTION, content: listContent(checklists) }
    : { ...checklist, content: checklistContent(checklist) };
  const html = fillTemplate(template, {
    TITEL: `${escapeHtml(page.title)} | ${SITE_NAME}`,
    BESKRIVNING: escapeHtml(page.description),
    SKRIPT: '',
    SOKVAG: pathname,
    OGTYP: 'website',
    DELNING: shareTags(pageShare(CHECKLISTS_PATH, LIST_HEADING)),
    JSONLD: '',
    INNEHALL: page.content
  });
  return { html, indexed: checklistPaths(checklists).includes(pathname) };
}
