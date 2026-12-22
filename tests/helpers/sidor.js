import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

export async function readPublicPages() {
  const names = await fs.readdir(WEB_DIR, { recursive: true });
  const hittade = names
    .map((name) => name.split(path.sep).join('/'))
    .filter((name) => name.endsWith('.html') && name !== APP_PAGE)
    .sort();
  const listade = PUBLIC_PAGES.map(([file]) => file).sort();
  assert.deepEqual(hittade, listade, `src/web har de publika sidorna ${hittade}, PUBLIC_PAGES har ${listade}`);
  const pages = [];
  for (const [file, pagePath] of PUBLIC_PAGES) {
    pages.push({ file, path: pagePath, html: await fs.readFile(path.join(WEB_DIR, file), 'utf8') });
  }
  return pages;
}

// ARKITEKTUR.md del 12, (FOT14): kommentarer läses inte bort, de förbjuds. Bara
// SEO-blockets två markörer tas bort, en gång var, och därefter får varken <!--
// eller --> stå kvar.
export function utanSeoMarkorer(html, file) {
  const text = html.replace('<!-- seo:start -->', '').replace('<!-- seo:end -->', '');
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
