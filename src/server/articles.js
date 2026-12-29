import fs from 'node:fs/promises';
import path from 'node:path';

import { growthLines, growthPlan, validateGrowthDraft } from '../core/calc.js';
import { isValidIsoDate, monthName, monthOfIsoDate } from '../core/dates.js';
import { CURRENCIES, RATE_OLD_TEXT, exampleTexts, isOldRate, rateText } from '../core/exchange.js';
import { formatSek } from '../core/money.js';
import { addErrors, escapeHtml, isAllowedTarget, parseFields, renderMarkdown } from './markdown.js';
import { getArticleDir } from './paths.js';
import { BASE_URL_PLACEHOLDER } from './seo.js';

// Artiklarna i src/artiklar: filhuvudet, inläsningen, blocken och sidorna
// (ARKITEKTUR.md del 16 B). Texten tolkas av markdown.js.

export const ARTICLES_PATH = '/artiklar';
const SITE_NAME = 'Hem och Ekonomi';
const LIST_TITLE = 'Artiklar om privatekonomi';
const LIST_DESCRIPTION =
  'Artiklar på enkel svenska om budget, sparande och valuta, med räknare och räkneexempel. Gratis att läsa och utan konto.';

const POPULAR_PLACEHOLDER = '{{ARTIKLAR}}';
const POPULAR_COUNT = 3;
const MENU_LINK = '<a href="/artiklar">Artiklar</a>';
const FOOTER_LINK = `<li>${MENU_LINK}</li>`;

const FRONT_MATTER_MARK = '---';
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_MAX_LENGTH = 60;
const CATEGORY_PATTERN = /^[A-ZÅÄÖ]{2,20}$/;
const IMAGE_PATTERN = /^[a-z0-9-]+\.(png|svg)$/;
const ORDER_PATTERN = /^[1-9][0-9]?$/;
const ARTICLE_SUFFIX = '.md';

const CALCULATING_BLOCKS = Object.freeze(['kurs', 'valutaraknare', 'rantaexempel', 'rantaraknare']);
const SCRIPT_BLOCKS = Object.freeze(['valutaraknare', 'rantaraknare']);

const CALCULATION_NOTE = 'Beräkningarna är förenklade och inte finansiell rådgivning.';
const GENERAL_NOTE = 'Artikeln är allmän information och inte finansiell rådgivning.';
const RATE_MISSING = 'Vi kan inte visa kursen just nu. Du hittar den hos Sveriges riksbank.';
const CONVERSION_NOTE =
  'Omräkningen är gjord av Hem och Ekonomi och är ungefärlig. Banken och kortet använder en annan kurs.';

function lengthCheck(min, max) {
  return (value) => {
    // Längden mäts i tecken. En kodpunkt är högst två kodenheter, så en mycket lång text
    // behöver inte räknas.
    const length = value.length > 2 * max ? Infinity : [...value].length;
    return length >= min && length <= max ? null : `ska ha ${min}\u2013${max} tecken.`;
  };
}

function patternCheck(pattern, message) {
  return (value) => (pattern.test(value) ? null : message);
}

const dateCheck = (value) => (isValidIsoDate(value) ? null : 'ska vara ett datum, ÅÅÅÅ-MM-DD.');
const currencyCheck = (value) =>
  (CURRENCIES.some(({ code }) => code === value) ? null : 'ska vara en valuta som USD eller EUR.');
const anyText = () => null;

// Nyckel: { check, optional }. check svarar med null eller slutet av feltexten.
const FRONT_MATTER = Object.freeze({
  title: { check: lengthCheck(10, 70) },
  description: { check: lengthCheck(70, 160) },
  category: { check: patternCheck(CATEGORY_PATTERN, 'ska vara ett ord med 2\u201320 versaler.') },
  ingress: { check: lengthCheck(40, 160) },
  image: { check: patternCheck(IMAGE_PATTERN, 'ska vara ett filnamn med a\u2013z, 0\u20139 och -, som slutar med .svg eller .png.') },
  alt: { check: lengthCheck(10, 200) },
  published: { check: dateCheck },
  updated: { check: dateCheck, optional: true },
  order: { check: patternCheck(ORDER_PATTERN, 'ska vara ett heltal mellan 1 och 99.'), optional: true },
  draft: { check: patternCheck(/^true$/, 'ska vara true. Ta bort raden när artikeln ska publiceras.'), optional: true }
});

const BLOCK_FIELDS = Object.freeze({
  kurs: { currency: { check: currencyCheck } },
  valutaraknare: { currency: { check: currencyCheck } },
  rantaexempel: { start: { check: anyText }, monthly: { check: anyText }, rate: { check: anyText }, years: { check: anyText } },
  rantaraknare: {},
  knapp: {
    text: { check: lengthCheck(3, 40) },
    href: { check: (value) => (value.startsWith('/') && isAllowedTarget(value) ? null : 'ska vara en egen sida, till exempel /app.') }
  }
});

const GROWTH_FIELDS = Object.freeze({ startSek: 'start', monthlySek: 'monthly', ratePercent: 'rate', years: 'years' });

function errorAt(line, message) {
  return `rad ${line}: ${message}`;
}

// Prövar fälten mot en av tabellerna ovan. Svarar med värdena, och lägger felen i errors.
function checkFields(fields, rules, line, errors) {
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

// Blockets nycklar utbytta mot prövade värden.
function checkBlock({ name, params, line }, errors) {
  const before = errors.length;
  const values = checkFields(params, BLOCK_FIELDS[name], line, errors);
  if (name !== 'rantaexempel' || errors.length > before) {
    return { name, params: values, line };
  }
  const draft = Object.fromEntries(Object.entries(GROWTH_FIELDS).map(([field, key]) => [field, values[key]]));
  const result = validateGrowthDraft(draft);
  if (!result.ok) {
    errors.push(...result.errors.map(({ field, message }) => errorAt(params.get(GROWTH_FIELDS[field]).line, message)));
    return { name, params: {}, line };
  }
  return { name, params: result.value, line };
}

function findBlock(body, name) {
  return body.find((part) => part.name === name);
}

// source är filens text och fileNames namnen i samma katalog.
export function parseArticle(slug, source, fileNames) {
  const errors = [];
  if (!SLUG_PATTERN.test(slug) || slug.length > SLUG_MAX_LENGTH) {
    errors.push(`Filnamnet ska ha a\u2013z, 0\u20139 och bindestreck mellan orden, och högst ${SLUG_MAX_LENGTH} tecken.`);
  }
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const end = lines.indexOf(FRONT_MATTER_MARK, 1);
  if (lines[0] !== FRONT_MATTER_MARK || end === -1) {
    errors.push('rad 1: Filen ska börja med ett huvud mellan två rader med ---.');
    return { errors };
  }

  const { fields, errors: fieldErrors } = parseFields(lines.slice(1, end), 2);
  addErrors(errors, fieldErrors);
  const values = checkFields(fields, FRONT_MATTER, 1, errors);
  if (values.image !== undefined && !fileNames.includes(values.image)) {
    errors.push(errorAt(fields.get('image').line, `Bilden ${values.image} finns inte.`));
  }
  const { published, updated = null } = values;
  if (published !== undefined && updated !== null && updated < published) {
    errors.push(errorAt(fields.get('updated').line, 'updated får inte vara före published.'));
  }

  const markdown = renderMarkdown(lines.slice(end + 1).join('\n'), end + 2);
  addErrors(errors, markdown.errors);
  const body = markdown.body.map((part) =>
    (typeof part === 'string' || !Object.hasOwn(BLOCK_FIELDS, part.name) ? part : checkBlock(part, errors)));
  const rate = findBlock(body, 'kurs');
  const calculator = findBlock(body, 'valutaraknare');
  if (rate !== undefined && rate.params.currency !== calculator?.params.currency) {
    errors.push(errorAt(rate.line, 'Blocket kurs kräver blocket valutaraknare med samma valuta.'));
  }

  if (errors.length > 0) {
    return { errors };
  }
  return {
    article: {
      slug,
      title: values.title,
      description: values.description,
      category: values.category,
      ingress: values.ingress,
      image: values.image,
      alt: values.alt,
      published,
      updated,
      order: values.order === undefined ? null : Number(values.order),
      draft: values.draft !== undefined,
      body,
      words: markdown.words
    }
  };
}

function compareText(a, b) {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

function compareArticles(a, b) {
  return compareText(b.published, a.published) ||
    (a.order ?? Infinity) - (b.order ?? Infinity) || compareText(a.slug, b.slug);
}

async function readArticleFile(dir, fileName, fileNames) {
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
  return parseArticle(fileName.slice(0, -ARTICLE_SUFFIX.length), source, fileNames);
}

// Artiklarna i en katalog. I drift läses den en gång och utan utkasten, annars vid varje
// anrop, så att en ändrad fil syns när sidan laddas om. En trasig fil utelämnas och loggas.
export function createArticleStore({ dir = getArticleDir() } = {}) {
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
      log('Artiklarna gick inte att läsa.');
      return [];
    }
    const articles = [];
    for (const fileName of fileNames.filter((name) => name.endsWith(ARTICLE_SUFFIX))) {
      const { article, errors } = await readArticleFile(dir, fileName, fileNames);
      if (errors !== undefined) {
        log(`Artikeln ${fileName} visas inte: ${errors.join(' ')}`);
        continue;
      }
      if (production && article.draft) {
        continue;
      }
      articles.push(article);
    }
    return articles.sort(compareArticles);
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

export function articlePath({ slug }) {
  return `${ARTICLES_PATH}/${slug}`;
}

export function articlePaths(articles) {
  const published = articles.filter((article) => !article.draft);
  return published.length === 0 ? [] : [ARTICLES_PATH, ...published.map(articlePath)];
}

// Valutan i blocket kurs, eller null när artikeln inte har blocket.
export function rateCurrency({ body }) {
  return findBlock(body, 'kurs')?.params.currency ?? null;
}

function dateText(date) {
  return `${Number(date.slice(8, 10))} ${monthName(monthOfIsoDate(date))} ${date.slice(0, 4)}`;
}

function timeElement(date) {
  return `<time datetime="${date}">${dateText(date)}</time>`;
}

function listItems(texts) {
  return texts.map((text) => `<li>${escapeHtml(text)}</li>`).join('');
}

function currencyOption(currency) {
  const { code, name } = CURRENCIES.find((entry) => entry.code === currency);
  return `<option value="${code}">${code} \u2013 ${name}</option>`;
}

function textField(id, name, label) {
  return `<div class="raknare-falt">
  <label for="${id}">${label}</label>
  <input id="${id}" name="${name}" type="text" inputmode="decimal" autocomplete="off" />
  <p class="raknare-fel" id="${id}-error" role="alert"></p>
</div>`;
}

const NO_SCRIPT = '<noscript><p>Räknaren behöver JavaScript. Resten av artikeln fungerar utan.</p></noscript>';

function renderRate({ currency }, { rate, today }) {
  const hasRate = rate !== null;
  return `<div class="artikel-ruta" id="artikel-kurs" data-currency="${currency}">
<p class="artikel-kurs-text" id="artikel-kurs-text">${escapeHtml(hasRate ? rateText(rate) : RATE_MISSING)}</p>
<ul class="artikel-kurs-lista" id="artikel-kurs-lista">${hasRate ? listItems(exampleTexts(rate)) : ''}</ul>
<p class="artikel-not" id="artikel-kurs-not">${hasRate && isOldRate(rate.date, today) ? RATE_OLD_TEXT : ''}</p>
<p class="artikel-not">${CONVERSION_NOTE}</p>
</div>`;
}

// Räknarna har samma id, namn och texter som kalkylatorerna i index.html, eftersom båda
// styrs av rakna.js. hidden tas bort av artikel.js när lyssnarna finns.
function renderCurrencyCalculator({ currency }) {
  return `<div class="artikel-ruta" id="artikel-valuta" hidden>
<h2>${currency === 'USD' ? 'Räkna om dollar och kronor' : 'Räkna om valuta'}</h2>
<form class="raknare-form" id="calc-currency-form" novalidate>
${textField('calc-currency-amount', 'amount', 'Belopp')}
<div class="raknare-falt">
  <label for="calc-currency-direction">Räkna om</label>
  <select id="calc-currency-direction" name="direction">
    <option value="to-sek">Till svenska kronor</option>
    <option value="from-sek">Från svenska kronor</option>
  </select>
</div>
<div class="raknare-falt">
  <label for="calc-currency-code">Valuta</label>
  <select id="calc-currency-code" name="currency">${currencyOption(currency)}</select>
</div>
</form>
<p class="artikel-not" id="calc-currency-rate"></p>
<p class="artikel-not" id="calc-currency-note" role="status"></p>
<p class="raknare-tom" id="calc-currency-empty">Skriv ett belopp så räknas det om här.</p>
<div class="raknare-resultat" id="calc-currency-result" hidden>
  <p class="raknare-tal" id="calc-currency-value"></p>
  <p class="artikel-not">${CONVERSION_NOTE}</p>
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Kursen är Riksbankens mittkurs, i kronor för en enhet av valutan. Den publiceras svenska bankdagar, och vi hämtar den högst en gång per dag. Den visar ungefär vad valutan är värd och är inte en kurs du kan växla till.</p>
</div>
${NO_SCRIPT}`;
}

const CHART_KEY = `<ul class="raknare-forklaring">
  <li><span class="raknare-ruta artikel-nyckel-varde"></span>Totalt värde</li>
  <li><span class="raknare-ruta artikel-nyckel-insatt"></span>Insatt</li>
</ul>`;

const YEAR_TABLE_HEAD =
  '<thead><tr><th scope="col">År</th><th scope="col">Insatt</th><th scope="col">Avkastning</th><th scope="col">Totalt</th></tr></thead>';

function renderGrowthExample(value) {
  const plan = growthPlan(value);
  const lines = growthLines(plan.points);
  const rows = plan.points.slice(1).map(({ year, paidOre, valueOre }) =>
    `<tr><td>${year}</td><td>${formatSek(paidOre)}</td><td>${formatSek(valueOre - paidOre)}</td><td>${formatSek(valueOre)}</td></tr>`);
  return `<div class="artikel-ruta" id="artikel-exempel">
<ul class="artikel-summor">
  <li>Slutbelopp: <strong>${formatSek(plan.finalOre)}</strong></li>
  <li>Eget insatt: ${formatSek(plan.paidOre)}</li>
  <li>Avkastning: ${formatSek(plan.returnOre)}</li>
</ul>
<svg viewBox="0 0 120 60" role="img" class="calc-lines"><title>Insatt belopp och totalt värde per år</title><polyline class="calc-line-paid" points="${lines.paid}" /><polyline class="calc-line-value" points="${lines.value}" /></svg>
${CHART_KEY}
<details class="raknare-plan"><summary>Visa år för år</summary><table class="raknare-tabell">${YEAR_TABLE_HEAD}<tbody>${rows.join('')}</tbody></table></details>
</div>`;
}

function renderGrowthCalculator() {
  return `<div class="artikel-ruta" id="artikel-ranta" hidden>
<h2>Räkna på ditt sparande</h2>
<form class="raknare-form" id="calc-growth-form" novalidate>
${textField('calc-growth-start', 'startSek', 'Startbelopp (kr)')}
${textField('calc-growth-monthly', 'monthlySek', 'Sparande per månad (kr)')}
${textField('calc-growth-rate', 'ratePercent', 'Årlig avkastning (%)')}
${textField('calc-growth-years', 'years', 'Antal år')}
</form>
<p class="raknare-tom" id="calc-growth-empty">Fyll i fälten så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-growth-result" hidden>
  <ul class="artikel-summor">
    <li>Slutbelopp: <strong id="calc-growth-final"></strong></li>
    <li>Eget insatt: <span id="calc-growth-paid"></span></li>
    <li>Avkastning: <span id="calc-growth-return"></span></li>
  </ul>
  <div id="calc-growth-chart"></div>
  <p class="artikel-axel"><span>Idag</span><span id="calc-growth-end"></span></p>
${CHART_KEY}
</div>
<details class="raknare-plan" id="calc-growth-details" hidden><summary>Visa år för år</summary><table class="raknare-tabell">${YEAR_TABLE_HEAD}<tbody id="calc-growth-rows"></tbody></table></details>
<h3>Så räknar vi</h3>
<p class="artikel-not">Avkastningen är den effektiva årsräntan, alltså vad pengarna växer på ett helt år. Den läggs till varje månad och ger sedan egen avkastning. Månadssparandet sätts in i slutet av varje månad. Vi räknar inte med skatt, avgifter eller inflation, och verklig avkastning går både upp och ner.</p>
</div>
${NO_SCRIPT}`;
}

function renderButton({ text, href }) {
  return `<p class="artikel-knapp"><a class="knapp knapp-guld" href="${escapeHtml(href)}">${escapeHtml(text)}</a></p>`;
}

const BLOCK_RENDERERS = Object.freeze({
  kurs: renderRate,
  valutaraknare: renderCurrencyCalculator,
  rantaexempel: renderGrowthExample,
  rantaraknare: renderGrowthCalculator,
  knapp: renderButton
});

function hasBlock({ body }, names) {
  return body.some((part) => names.includes(part.name));
}

function imageTag(article, className, attributes) {
  return `<img class="${className}" src="${ARTICLES_PATH}/${article.image}" ${attributes} decoding="async" />`;
}

// Bytet görs en gång med en funktion, så att insatt text aldrig söks igenom och $& i den
// inte betyder något. {{BASE_URL}} och {{YEAR}} sätts in av renderPage.
function fillTemplate(template, values) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (placeholder, name) =>
    (Object.hasOwn(values, name) ? values[name] : placeholder));
}

function articleJsonLd(article) {
  const publisher = { '@type': 'Organization', name: SITE_NAME, url: `${BASE_URL_PLACEHOLDER}/` };
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.description,
    image: [`${BASE_URL_PLACEHOLDER}${ARTICLES_PATH}/${article.image}`],
    datePublished: article.published,
    dateModified: article.updated ?? article.published,
    inLanguage: 'sv',
    mainEntityOfPage: `${BASE_URL_PLACEHOLDER}${articlePath(article)}`,
    author: publisher,
    publisher
  };
  // < byts, så att </script> i en titel inte avslutar elementet.
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

// rate är kursen för blocket kurs, eller null. today är dagens datum.
export function renderArticlePage(template, article, { rate, today }) {
  const parts = article.body.map((part) =>
    (typeof part === 'string' ? part : BLOCK_RENDERERS[part.name](part.params, { rate, today })));
  const updated = article.updated === null ? '' : `. Uppdaterad ${timeElement(article.updated)}`;
  const content = `<article class="artikel">
<div class="block block-smal">
${article.draft ? '<p class="artikel-utkast">Utkast. Syns inte på hemochekonomi.se.</p>\n' : ''}<p class="artikel-bricka">${article.category}</p>
<h1>${escapeHtml(article.title)}</h1>
<p class="artikel-ingress">${escapeHtml(article.ingress)}</p>
<p class="artikel-datum">Publicerad ${timeElement(article.published)}${updated}</p>
${imageTag(article, 'artikel-bild', `alt="${escapeHtml(article.alt)}" width="800" height="450"`)}
<div class="artikel-text">
${parts.join('\n')}
</div>
<p class="artikel-ansvar">${hasBlock(article, CALCULATING_BLOCKS) ? CALCULATION_NOTE : GENERAL_NOTE}</p>
<p><a href="${ARTICLES_PATH}">Fler artiklar</a></p>
</div>
</article>`;
  return fillTemplate(template, {
    TITEL: `${escapeHtml(article.title)} | ${SITE_NAME}`,
    BESKRIVNING: escapeHtml(article.description),
    SKRIPT: hasBlock(article, SCRIPT_BLOCKS) ? '<script type="module" src="/artikel.js"></script>' : '',
    SOKVAG: articlePath(article),
    OGTYP: 'article',
    JSONLD: articleJsonLd(article),
    INNEHALL: content
  });
}

function renderCard(article, heading) {
  return `<li class="artikel-kort">
${imageTag(article, 'artikel-kort-bild', 'alt="" width="800" height="450" loading="lazy"')}
<div class="artikel-kort-text">
<p class="artikel-bricka">${article.category}${article.draft ? ' Utkast' : ''}</p>
<${heading}><a href="${articlePath(article)}">${escapeHtml(article.title)}</a></${heading}>
<p class="artikel-kort-ingress">${escapeHtml(article.ingress)}</p>
<p class="artikel-kort-mer" aria-hidden="true">Läs mer &#8594;</p>
</div>
</li>`;
}

// Vågen är den i sektionen visning, med ytan i sektionen efter.
function renderPopularArticles(articles) {
  return `<section class="artiklar">
<div class="block block-luft">
<div class="artiklar-huvud"><h2>Populära artiklar</h2><a href="${ARTICLES_PATH}">Se alla artiklar &#8594;</a></div>
<ul class="artikel-lista">
${articles.map((article) => renderCard(article, 'h3')).join('\n')}
</ul>
</div>
<svg class="overgang" viewBox="0 0 1440 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
<path class="overgang-tillbaka" d="M0 50 C80 64 200 80 360 80 C600 80 840 4 1080 4 C1200 4 1320 18 1440 42 V100 H0 Z" />
</svg>
</section>`;
}

// Korten på startsidan. Utan artiklar tas sektionen, menyernas länkar och sidfotens länk
// bort, så att ingen leds till en tom lista.
export function insertArticles(html, articles) {
  if (articles.length === 0) {
    return html.replace(POPULAR_PLACEHOLDER, '').replace(FOOTER_LINK, '').replaceAll(MENU_LINK, '');
  }
  return html.replace(POPULAR_PLACEHOLDER, () => renderPopularArticles(articles.slice(0, POPULAR_COUNT)));
}

export function renderArticleList(template, articles) {
  const list = articles.length === 0
    ? '<p>De första artiklarna kommer snart.</p>'
    : `<ul class="artikel-lista">\n${articles.map((article) => renderCard(article, 'h2')).join('\n')}\n</ul>`;
  return fillTemplate(template, {
    TITEL: `${LIST_TITLE} | ${SITE_NAME}`,
    BESKRIVNING: LIST_DESCRIPTION,
    SKRIPT: '',
    SOKVAG: ARTICLES_PATH,
    OGTYP: 'website',
    JSONLD: '',
    INNEHALL: `<section class="artiklar-sida">
<div class="block">
<h1>Artiklar</h1>
<p class="artikel-ingress">Om budget, sparande och valuta, på enkel svenska.</p>
${list}
</div>
</section>`
  });
}
