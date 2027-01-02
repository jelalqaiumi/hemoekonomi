import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { articlePath, createArticleStore, insertArticles, parseArticle, rateCurrency, renderArticleList, renderArticlePage } from '../../src/server/articles.js';
import { CALCULATOR_PATHS, renderCalculatorPage } from '../../src/server/calculators.js';
import { CHECKLISTS_LINK, checklistPath, createChecklistStore, parseChecklist, renderChecklistPage } from '../../src/server/checklists.js';
import { GLOSSARY_LINK, createGlossaryStore, parseWord, renderGlossaryPage, wordPath } from '../../src/server/glossary.js';
import { insertMailTexts } from '../../src/server/mail-texts.js';
import { insertNewsletter, renderNewsletterPage } from '../../src/server/newsletter-pages.js';
import { getArticleDir } from '../../src/server/paths.js';
import { insertReviews } from '../../src/server/review-row.js';
import { insertTip, parseTip } from '../../src/server/tips.js';

// ARKITEKTUR.md del 12, "Testhjälpen tests/helpers/sidor.js". Sidorna väljs
// med en rekursiv sökning i src/web, och listan nedan måste stämma med den, så
// att en ny HTML-fil inte kan hamna utanför spärrarna.
const WEB_DIR = fileURLToPath(new URL('../../src/web/', import.meta.url));

export const PUBLIC_PAGES = Object.freeze([
  ['landning.html', '/'],
  ['integritet.html', '/integritet'],
  ['villkor.html', '/villkor'],
  ['cookies.html', '/cookies'],
  ['tillganglighet.html', '/tillganglighet'],
  ['kontakt.html', '/kontakt'],
  ['vanliga-fragor.html', '/vanliga-fragor'],
  ['raknare.html', '/raknare']
]);

export const APP_PAGE = 'index.html';

// Sidan utan internet visas av sw.js och har varken header, sidfot eller logga (etapp 6.2).
const OFFLINE_PAGE = 'offline.html';

export async function readPublicPages() {
  const names = await fs.readdir(WEB_DIR, { recursive: true });
  const hittade = names
    .map((name) => name.split(path.sep).join('/'))
    .filter((name) => name.endsWith('.html') && ![APP_PAGE, OFFLINE_PAGE].includes(name))
    .sort();
  const listade = PUBLIC_PAGES.map(([file]) => file).sort();
  assert.deepEqual(hittade, listade, `src/web har de publika sidorna ${hittade}, PUBLIC_PAGES har ${listade}`);
  const pages = [];
  for (const [file, pagePath] of PUBLIC_PAGES) {
    pages.push({ file, path: pagePath, html: insertNewsletter(await fs.readFile(path.join(WEB_DIR, file), 'utf8'), false) });
  }
  return pages;
}

// Sidorna som nyhetsbrevet ändrar eller lägger till när det är öppet (paket 8.5).
export async function readNewsletterPages() {
  const pages = [];
  for (const [file, pagePath] of PUBLIC_PAGES.slice(0, 2)) {
    const source = await fs.readFile(path.join(WEB_DIR, file), 'utf8');
    const html = pagePath === '/integritet' ? insertMailTexts(source, false) : source;
    pages.push({ file: `${file} med nyhetsbrev`, path: pagePath, html: insertNewsletter(html, true) });
  }
  const template = await readTemplate();
  for (const pagePath of ['/nyhetsbrev/bekrafta', '/nyhetsbrev/avsluta']) {
    pages.push({ file: pagePath, path: pagePath, html: renderNewsletterPage(template, pagePath) });
  }
  return pages;
}

// Två provartiklar (ARKITEKTUR.md del 16 B): en med varje block och en utan.
const HUVUD = `---
title: TITEL
description: En provartikel som bara finns i testerna och som har allt ett filhuvud kan ha, i rätt längd.
category: VALUTA
ingress: En provartikel som bara finns i testerna, med en ingress i rätt längd.
image: prov.svg
alt: Två mynt med pilar mellan sig.
published: 2026-12-27
`;

export const PROVARTIKEL_ALLT = `${HUVUD.replace('TITEL', 'Provartikeln med alla block')}updated: 2026-12-28
order: 1
---
Ett stycke med **fet** och *kursiv* text.

## Kursen

::: kurs
currency: USD
:::

::: valutaraknare
currency: USD
:::

- en punkt med [en källa](https://www.riksbank.se/sv/?a=1&b=2)
- en punkt till

### Sparandet

1. först
2. sedan

::: rantaexempel
start: 100000
monthly: 0
rate: 7
years: 10
:::

::: rantaraknare
:::

[Räkna själv i appen](/app?rakna)

::: knapp
text: Testa i appen \u2013 gratis
href: /app?registrera
:::
`;

export const PROVARTIKEL_UTAN = `${HUVUD.replace('TITEL', 'Provartikeln utan block')}---
Ett stycke med [frågor](/vanliga-fragor).
`;

export const PROVKURS = Object.freeze({ currency: 'USD', rateE5: 1051086, date: '2026-12-23' });
export const PROVDAG = '2026-12-28';

export function provartikel(slug, source) {
  const { article, errors } = parseArticle(slug, source, ['prov.svg']);
  assert.equal(errors, undefined, `${slug}: ${errors}`);
  return article;
}

export function readTemplate() {
  return fs.readFile(path.join(getArticleDir(), 'mall.html'), 'utf8');
}

// Listan och varje artikelsida, med {{BASE_URL}} och {{YEAR}} kvar som i filerna i
// src/web. En artikel med blocket kurs ges både utan och med kurs. prov säger att
// artikeln inte finns på servern.
export async function readArticlePages() {
  const template = await readTemplate();
  const prov = [provartikel('prov-allt', PROVARTIKEL_ALLT), provartikel('prov-utan', PROVARTIKEL_UTAN)];
  const egna = await createArticleStore().read();
  const pages = [{ file: '/artiklar', path: '/artiklar', html: renderArticleList(template, [...prov, ...egna], [GLOSSARY_LINK]) }];
  for (const article of [...prov, ...egna]) {
    const currency = rateCurrency(article);
    for (const rate of currency === null ? [null] : [null, { ...PROVKURS, currency }]) {
      pages.push({
        file: `${articlePath(article)}${rate === null ? '' : ' med kurs'}`,
        path: articlePath(article),
        html: renderArticlePage(template, article, { rate, today: PROVDAG })
      });
    }
  }
  return pages;
}

// Samlingssidan och varje räknare under /rakna (ARKITEKTUR.md, "Etapp 3").
export async function readCalculatorPages() {
  const template = await readTemplate();
  const words = await createGlossaryStore().read();
  const utseenden = [['', undefined], [' med ord och koden att bädda in', { baseUrl: 'https://exempel.test', words }]];
  return CALCULATOR_PATHS.flatMap((sokvag) => utseenden.map(([namn, alternativ]) =>
    ({ file: `${sokvag}${namn}`, path: sokvag, html: renderCalculatorPage(template, sokvag, PROVDAG, alternativ) })));
}

// Listan och varje ord i src/ordlista, och ett provord som är publicerat.
export async function readGlossaryPages() {
  const template = await readTemplate();
  const { item } = parseWord('prov-ord', `---\nword: provordet\ndescription: Ett provord som bara finns i testerna, med en beskrivning i rätt längd.\n---\n${'ord '.repeat(60)}`);
  const words = [item, ...await createGlossaryStore().read()];
  return ['/ordlista', ...words.map(wordPath)].map((sokvag) =>
    ({ file: sokvag, path: sokvag, html: renderGlossaryPage(template, sokvag, words).html }));
}

// Listan och varje checklista i src/checklistor, och en publicerad provlista med PDF.
export async function readChecklistPages() {
  const template = await readTemplate();
  const { item } = parseChecklist('prov-lista', `---\ntitle: Checklista för provet\ndescription: ${'En provlista som bara finns i testerna. '.repeat(2)}\ningress: En provlista som bara finns i projektets tester.\n---\n## Först\n\n${'- Gör en sak\n'.repeat(5)}\n## Sedan\n\n${'- Gör en sak\n'.repeat(5)}`, ['prov-lista.pdf']);
  const checklists = [item, ...await createChecklistStore().read()];
  return ['/checklistor', ...checklists.map(checklistPath)].map((sokvag) =>
    ({ file: sokvag, path: sokvag, html: renderChecklistPage(template, sokvag, checklists).html }));
}

const { item: PROVTIPS } = parseTip(PROVDAG.slice(5, 7), `---\ntitle: Ett provtips\n---\n${'Lägg undan en liten slant. '.repeat(4)}[Räkna](/rakna)`);

// Provrecensioner som bara finns i testerna.
export const PROVRECENSIONER = Object.freeze([
  { stars: 5, name: 'Prov Ett', body: 'Exempeltext ett för testerna.' },
  { stars: 3, name: 'Prov Två', body: 'Exempeltext två för testerna.' },
  { stars: 1, name: 'Prov Tre', body: 'Exempeltext tre för testerna.' }
]);
export const RECENSIONSVARIANT = 'landning.html med recensioner';

export async function readAllPages() {
  const pages = await readPublicPages();
  const prov = [provartikel('prov-allt', PROVARTIKEL_ALLT), provartikel('prov-utan', PROVARTIKEL_UTAN)];
  const landning = pages.find(({ file }) => file === 'landning.html');
  const medKort = { ...landning, file: 'landning.html med kort och tips', html: insertTip(insertArticles(landning.html, prov), [PROVTIPS], PROVDAG) };
  const medRecensioner = { ...landning, file: RECENSIONSVARIANT, html: insertReviews(landning.html, PROVRECENSIONER) };
  return [...pages, medKort, medRecensioner, ...await readCalculatorPages(), ...await readArticlePages(), ...await readGlossaryPages(), ...await readChecklistPages(), ...await readNewsletterPages()];
}

// ARKITEKTUR.md del 12, (FOT14): kommentarer läses inte bort, de förbjuds. Bara
// SEO-blockets två markörer tas bort, en gång var, och därefter får varken <!--
// eller --> stå kvar. Policyns utskicksmarkörer tas bort som servern gör det, med
// texterna kvar, så att de prövas som resten av sidan (Paket 5.8).
export function utanSeoMarkorer(html, file) {
  const source = file === 'integritet.html' ? insertMailTexts(html, true) : html;
  const text = source.replace('<!-- seo:start -->', '').replace('<!-- seo:end -->', '');
  assert.ok(
    !text.includes('<!--') && !text.includes('-->'),
    `${file} har en HTML-kommentar utöver SEO-blockets markörer`
  );
  return text;
}

// ARKITEKTUR.md del 12, (FOT6): taggarna tas bort först, därefter avkodas
// referenserna, så att ett avkodat &lt; aldrig kan bli en tagg.
const NAMNGIVNA_REFERENSER = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  shy: ''
});

// ARKITEKTUR.md del 12, (FOT16): steg 2 till 5 i synligText, utan att taggarna
// tas bort, så att också hela filen kan prövas efter avkodning.
export function avkodaTecken(text) {
  return text
    .replace(/&#(\d+);/g, (m, tal) => String.fromCodePoint(Number(tal)))
    .replace(/&#x([0-9a-f]+);/gi, (m, tal) => String.fromCodePoint(parseInt(tal, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp|shy);/gi, (m, namn) => NAMNGIVNA_REFERENSER[namn.toLowerCase()])
    .replace(/[\u00ad\u200b\u200c\u200d\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ');
}

export function synligText(html) {
  return avkodaTecken(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

// Upphovspersonens för- och efternamn, ett tecken per escape, så att namnet inte
// står i klartext.
export const UPPHOVSNAMN = Object.freeze([/\u006a\u0065\u006c\u0061\u006c/i, /\u0071\u0061\u0069\u0075\u006d\u0069/i]);
