import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createServer } from '../src/server/server.js';
import { pngSize } from './helpers/png.js';
import { PUBLIC_PAGES } from './helpers/sidor.js';
import { attributeMap } from './helpers/tema.js';

// ARKITEKTUR.md del 11, (SEO12).

const HOST = '127.0.0.1';
const A_BASE = 'https://exempel.test';
const ALT_MAX_LENGTH = 420;

const ALT = 'En mobil med appens månadsvy: vad som är kvar att leva på i oktober, och hyran, maten och en elräkning som förfaller om fyra dagar.';

// ARKITEKTUR.md del 12, (FOT12): de nya sidorna har samma taggar som
// /integritet, med <title> och meta description ur tabellen under "De nya
// sidorna, ordagrant" som og:title och og:description.
const NEW_PAGES = [
  ['/villkor', 'Användarvillkor | Hem och Ekonomi', 'Villkoren för att använda Hem och Ekonomi, en gratis budgetapp.'],
  ['/cookies', 'Cookies | Hem och Ekonomi', 'Hem och Ekonomi använder bara en kaka, och den behövs för inloggningen.'],
  [
    '/tillganglighet',
    'Tillgänglighet | Hem och Ekonomi',
    'Vad som är prövat för tillgängligheten på Hem och Ekonomi, och hur du rapporterar en brist.'
  ],
  ['/kontakt', 'Kontakt | Hem och Ekonomi', 'Kontakta Hem och Ekonomi på info@hemochekonomi.se. Vi svarar inom en arbetsdag.'],
  [
    '/vanliga-fragor',
    'Vanliga frågor | Hem och Ekonomi',
    'Svar på vanliga frågor om Hem och Ekonomi: vad det kostar, var uppgifterna sparas och hur du kommer igång.'
  ],
  [
    '/raknare',
    'Räknare för lån och avbetalning | Hem och Ekonomi',
    'Räkna ut kostnaden per månad, den totala kostnaden och den effektiva räntan för ett lån eller en avbetalning. Gratis och utan konto.'
  ]
];

const HERO_IMAGE = [
  ['og:image', '{{BASE_URL}}/bilder/hero.png'],
  ['og:image:type', 'image/png'],
  ['og:image:width', '1920'],
  ['og:image:height', '1080'],
  ['og:image:alt', ALT]
];
// Räknaren har sin egen delningsbild (ARKITEKTUR.md, "Etapp 7, paket 7.1").
const CALCULATOR_IMAGE = [
  ['og:image', '{{BASE_URL}}/bilder/delning-raknare.png'],
  ['og:image:type', 'image/png'],
  ['og:image:width', '1200'],
  ['og:image:height', '630'],
  ['og:image:alt', 'Rubriken Räknare för lån och avbetalning på ljusblå bakgrund, med loggan för Hem och Ekonomi.']
];

// Taggarna i "Taggarna, ordagrant" för varje sida, med {{BASE_URL}} kvar. På /
// står null för og:title och og:description: de jämförs bara med sidans
// <title> och meta description (tabellen över fält per paket).
const EXPECTED = Object.freeze({
  '/': [
    ['og:type', 'website'],
    ['og:site_name', 'Hem och Ekonomi'],
    ['og:locale', 'sv_SE'],
    ['og:title', null],
    ['og:description', null],
    ['og:url', '{{BASE_URL}}/'],
    ['og:image', '{{BASE_URL}}/bilder/hero.png'],
    ['og:image:type', 'image/png'],
    ['og:image:width', '1920'],
    ['og:image:height', '1080'],
    ['og:image:alt', ALT],
    ['twitter:card', 'summary_large_image']
  ],
  '/integritet': [
    ['og:type', 'website'],
    ['og:site_name', 'Hem och Ekonomi'],
    ['og:locale', 'sv_SE'],
    ['og:title', 'Integritetspolicy | Hem och Ekonomi'],
    ['og:description', 'Hur Hem och Ekonomi hanterar dina personuppgifter.'],
    ['og:url', '{{BASE_URL}}/integritet'],
    ['og:image', '{{BASE_URL}}/bilder/hero.png'],
    ['og:image:type', 'image/png'],
    ['og:image:width', '1920'],
    ['og:image:height', '1080'],
    ['og:image:alt', ALT],
    ['twitter:card', 'summary_large_image']
  ],
  ...Object.fromEntries(NEW_PAGES.map(([sokvag, title, description]) => [sokvag, [
    ['og:type', 'website'],
    ['og:site_name', 'Hem och Ekonomi'],
    ['og:locale', 'sv_SE'],
    ['og:title', title],
    ['og:description', description],
    ['og:url', `{{BASE_URL}}${sokvag}`],
    ...(sokvag === '/raknare' ? CALCULATOR_IMAGE : HERO_IMAGE),
    ['twitter:card', 'summary_large_image']
  ]]))
});

function setEnv(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

async function useSeoServer(t, values) {
  const wanted = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, ...values };
  const previous = {};
  for (const name of Object.keys(wanted)) {
    previous[name] = process.env[name];
  }
  setEnv(wanted);
  t.after(() => {
    setEnv(previous);
  });
  const server = createServer();
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  return server.address().port;
}

function request(port, rawPath, host) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: HOST, port, method: 'GET', path: rawPath, agent: false, headers: { Host: host } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => {
          chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          resolve({ status: res.statusCode, headers: res.headers, raw, body: raw.toString('utf8') });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

const SOCIAL_PREFIXES = ['og:', 'twitter:'];

function isSocial(value) {
  // Trimningen gäller bara urvalet; kravet på exakt värde prövar det otrimmade.
  const lower = (value ?? '').trim().toLowerCase();
  return SOCIAL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

// Rollen, inte stavningen: varje <meta> där property eller name, i gemener,
// börjar med og: eller twitter:. Varje utvald tagg ges som sina par
// [attributnamn, värde] för de attribut som pekar ut den, och sitt content.
function socialTags(html) {
  const tags = [];
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = attributeMap(tag);
    const pairs = ['property', 'name']
      .filter((attribute) => isSocial(attributes.get(attribute)))
      .map((attribute) => [attribute, attributes.get(attribute)]);
    if (pairs.length > 0) {
      tags.push({ tag, pairs, content: attributes.get('content') });
    }
  }
  return tags;
}

function expectedAttribute(value) {
  return value.startsWith('og:') ? 'property' : 'name';
}

function pageTitle(html) {
  const match = /<title>([\s\S]*?)<\/title>/i.exec(html);
  assert.notEqual(match, null, 'sidan har ingen <title>');
  return match[1];
}

function metaDescription(html) {
  const contents = [];
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = attributeMap(tag);
    if ((attributes.get('name') ?? '').toLowerCase() === 'description') {
      contents.push(attributes.get('content'));
    }
  }
  assert.equal(contents.length, 1, 'sidan har inte exakt en meta description');
  return contents[0];
}

function canonicalHref(html) {
  const hrefs = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = attributeMap(tag);
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (rel.includes('canonical')) {
      hrefs.push(attributes.get('href'));
    }
  }
  assert.equal(hrefs.length, 1, 'sidan har inte exakt en canonical');
  return hrefs[0];
}

function sortPairs(pairs) {
  return [...pairs].map((pair) => JSON.stringify(pair)).sort();
}

async function provaTaggar(port, host, base, lage) {
  for (const [, sokvag] of PUBLIC_PAGES) {
    const etikett = `läge ${lage} ${sokvag}`;
    const res = await request(port, sokvag, host);
    assert.equal(res.status, 200, etikett);
    const tags = socialTags(res.body);
    const pairs = tags.flatMap((entry) => entry.pairs);
    for (const [attribute, value] of pairs) {
      assert.equal(value, value.toLowerCase(), `${etikett}: ${value} står inte med gemener`);
      assert.equal(attribute, expectedAttribute(value.toLowerCase()), `${etikett}: ${value} står i ${attribute}`);
    }
    const values = pairs.map(([, value]) => value);
    assert.equal(new Set(values).size, values.length, `${etikett}: ett värde förekommer två gånger: ${values.join(', ')}`);
    assert.deepEqual(
      sortPairs(pairs),
      sortPairs(EXPECTED[sokvag].map(([key]) => [expectedAttribute(key), key])),
      `${etikett}: og- och twitter-taggarna`
    );

    const byKey = new Map(tags.map((entry) => [entry.pairs[0][1], entry.content]));
    for (const [key, value] of EXPECTED[sokvag]) {
      if (value !== null) {
        assert.equal(byKey.get(key), value.split('{{BASE_URL}}').join(base), `${etikett}: content för ${key}`);
      }
    }

    assert.equal(byKey.get('og:title'), pageTitle(res.body), `${etikett}: og:title skiljer sig från <title>`);
    assert.equal(byKey.get('og:description'), metaDescription(res.body), `${etikett}: og:description skiljer sig från meta description`);
    assert.equal(byKey.get('og:url'), canonicalHref(res.body), `${etikett}: og:url skiljer sig från canonical`);
    const bild = await request(port, byKey.get('og:image').slice(base.length), host);
    assert.deepEqual([bild.status, bild.headers['content-type']], [200, 'image/png'], `${etikett}: og:image`);
    const size = pngSize(bild.raw);
    assert.equal(byKey.get('og:image:width'), String(size.width), `${etikett}: og:image:width mot IHDR`);
    assert.equal(byKey.get('og:image:height'), String(size.height), `${etikett}: og:image:height mot IHDR`);
    assert.equal([...byKey.get('og:image:alt')].length <= ALT_MAX_LENGTH, true, `${etikett}: og:image:alt är längre än ${ALT_MAX_LENGTH} tecken`);
    if (lage === 'A') {
      assert.equal(res.body.includes('ond.example'), false, `${etikett}: kroppen innehåller ond.example`);
    }
  }
}

test('(SEO12) og- och twitter-taggarna på de publika sidorna i läge A, med ett främmande Host', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: A_BASE });
  await provaTaggar(port, 'ond.example', A_BASE, 'A');
});

test('(SEO12) og- och twitter-taggarna på de publika sidorna i läge B', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: undefined, APP_URL: undefined });
  await provaTaggar(port, `127.0.0.1:${port}`, `http://127.0.0.1:${port}`, 'B');
});

test('(SEO12) i läge C har de publika sidorna inga og- eller twitter-taggar', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: undefined });
  for (const [, sokvag] of PUBLIC_PAGES) {
    const res = await request(port, sokvag, 'ond.example');
    assert.equal(res.status, 200, `läge C ${sokvag}`);
    assert.deepEqual(socialTags(res.body), [], `läge C ${sokvag}`);
  }
});

// ARKITEKTUR.md del 11, (SEO13) och (SEO14).

const WEB = (name) => fileURLToPath(new URL(`../src/web/${name}`, import.meta.url));

// WebApplication i "Taggarna, ordagrant" utan description, med {{BASE_URL}} kvar.
// description jämförs bara med sidans meta description (tabellen över fält per paket).
const EXPECTED_WEB_APPLICATION = Object.freeze({
  '@type': 'WebApplication',
  name: 'Hem och Ekonomi',
  url: '{{BASE_URL}}/',
  inLanguage: 'sv',
  applicationCategory: 'FinanceApplication',
  operatingSystem: 'Webbläsare',
  browserRequirements: 'Kräver JavaScript.',
  isAccessibleForFree: true,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'SEK'
  },
  publisher: {
    '@type': 'Organization',
    name: 'Hem och Ekonomi',
    url: '{{BASE_URL}}/',
    email: 'info@hemochekonomi.se'
  }
});

// Innehållet i varje <script> vars type, i gemener, är application/ld+json.
function ldScripts(html) {
  const contents = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const type = (attributeMap(`<script${match[1]}>`).get('type') ?? '').toLowerCase();
    if (type === 'application/ld+json') {
      contents.push(match[2]);
    }
  }
  return contents;
}

function parseLd(content, etikett) {
  assert.equal(/<\/script/i.test(content), false, `${etikett}: JSON-LD innehåller </script`);
  assert.equal(content.includes('<!--'), false, `${etikett}: JSON-LD innehåller <!--`);
  return JSON.parse(content);
}

function withBase(value, base) {
  if (typeof value === 'string') {
    return value.split('{{BASE_URL}}').join(base);
  }
  if (Array.isArray(value)) {
    return value.map((item) => withBase(item, base));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withBase(item, base)]));
  }
  return value;
}

const LD_FILES = ['landning.html', 'raknare.html'];

test('(SEO13) bara landning.html och raknare.html har JSON-LD på disk, och det går att tolka', async () => {
  for (const fil of LD_FILES) {
    const scripts = ldScripts(await fs.readFile(WEB(fil), 'utf8'));
    assert.equal(scripts.length, 1, `${fil} har inte exakt ett JSON-LD`);
    parseLd(scripts[0], fil);
  }
  // ARKITEKTUR.md del 12, (FOT12): ingen annan publik sida har JSON-LD.
  for (const fil of [...PUBLIC_PAGES.map(([file]) => file).filter((file) => !LD_FILES.includes(file)), 'index.html']) {
    assert.deepEqual(ldScripts(await fs.readFile(WEB(fil), 'utf8')), [], `${fil} har JSON-LD`);
  }
});

async function provaJsonLd(port, host, base, lage) {
  const etikett = `läge ${lage} /`;
  const res = await request(port, '/', host);
  assert.equal(res.status, 200, etikett);
  const scripts = ldScripts(res.body);
  assert.equal(scripts.length, 1, `${etikett}: inte exakt ett JSON-LD`);
  const data = parseLd(scripts[0], etikett);
  assert.equal(data['@context'], 'https://schema.org', etikett);
  assert.equal(Array.isArray(data['@graph']), true, `${etikett}: @graph är ingen lista`);
  assert.deepEqual(data['@graph'].map((node) => node['@type']), ['WebApplication', 'FAQPage'], etikett);
  const { description, ...app } = data['@graph'][0];
  assert.deepEqual(app, withBase(EXPECTED_WEB_APPLICATION, base), `${etikett}: WebApplication`);
  assert.equal(description, metaDescription(res.body), `${etikett}: description skiljer sig från meta description`);
  assert.equal(app.url, canonicalHref(res.body), `${etikett}: url skiljer sig från canonical`);
  for (const [, sokvag] of PUBLIC_PAGES.filter(([file]) => !LD_FILES.includes(file))) {
    const sida = await request(port, sokvag, host);
    assert.deepEqual(ldScripts(sida.body), [], `läge ${lage} ${sokvag} har JSON-LD`);
  }

  // (E7-2): räknaren för lån, med sidans egen rubrik och beskrivning.
  const raknare = await request(port, '/raknare', host);
  const { name, description: text, ...resten } = parseLd(ldScripts(raknare.body)[0], '/raknare');
  assert.deepEqual([name, text], [/<h1\b[^>]*>([^<]*)/.exec(raknare.body)[1], metaDescription(raknare.body)], `läge ${lage} /raknare`);
  const { name: appens, publisher: { email, ...publisher }, ...gemensamt } = EXPECTED_WEB_APPLICATION;
  assert.deepEqual(resten, withBase({ '@context': 'https://schema.org', ...gemensamt, url: '{{BASE_URL}}/raknare', publisher }, base), `läge ${lage} /raknare`);
}

test('(SEO13) JSON-LD i svaret i läge A, med ett främmande Host', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: A_BASE });
  await provaJsonLd(port, 'ond.example', A_BASE, 'A');
});

test('(SEO13) JSON-LD i svaret i läge B', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: undefined, APP_URL: undefined });
  await provaJsonLd(port, `127.0.0.1:${port}`, `http://127.0.0.1:${port}`, 'B');
});

const normalizeHtml = (text) => text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const normalizeSpace = (text) => text.replace(/\s+/g, ' ').trim();

test('(SEO14) FAQPage i JSON-LD speglar frågorna och svaren i <details class="fraga">', async () => {
  const html = await fs.readFile(WEB('landning.html'), 'utf8');
  const fromHtml = [];
  for (const match of html.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details>/gi)) {
    const classes = (attributeMap(`<details${match[1]}>`).get('class') ?? '').split(/\s+/);
    if (!classes.includes('fraga')) {
      continue;
    }
    const body = match[2];
    const summaryStart = body.indexOf('<summary>');
    const summaryEnd = body.indexOf('</summary>');
    assert.equal(summaryStart >= 0 && summaryEnd > summaryStart, true, `en fråga saknar <summary>: ${body.slice(0, 80)}`);
    const question = normalizeHtml(body.slice(summaryStart + '<summary>'.length, summaryEnd));
    const answer = normalizeHtml(body.slice(summaryEnd + '</summary>'.length));
    assert.equal(question.includes('&') || answer.includes('&'), false, `frågan eller svaret innehåller &: ${question}`);
    fromHtml.push([question, answer]);
  }

  const scripts = ldScripts(html);
  assert.equal(scripts.length, 1, 'landning.html har inte exakt ett JSON-LD');
  const faq = parseLd(scripts[0], 'landning.html')['@graph'].find((node) => node['@type'] === 'FAQPage');
  assert.notEqual(faq, undefined, 'JSON-LD saknar FAQPage');
  const fromLd = faq.mainEntity.map((item) => {
    const pair = [item.name, item.acceptedAnswer.text];
    for (const text of pair) {
      assert.equal(text, normalizeSpace(text), `JSON-LD har blanktecken som inte är normaliserade: ${text}`);
    }
    return pair;
  });

  assert.equal(fromHtml.length >= 1, true, 'inga frågor i <details class="fraga">');
  assert.deepEqual(fromLd, fromHtml);
});

// ARKITEKTUR.md del 11, (SEO16) och (SEO17).

const NEW_TITLE = 'Gratis budgetapp för hushållet | Hem och Ekonomi';
const NEW_DESCRIPTION = 'Gratis budgetapp för hushållets månadsbudget. Samla inkomster, utgifter, räkningar och sparmål på ett ställe och se vad som är kvar att leva på varje månad.';
const TITLE_MIN = 30;
const TITLE_MAX = 60;
const DESCRIPTION_MIN = 70;
const DESCRIPTION_MAX = 160;

// Rollen, inte stavningen: varje <h1> oavsett attribut.
function onlyHeading(html) {
  assert.equal([...html.matchAll(/<h1\b[^>]*>/gi)].length, 1, 'landning.html har inte exakt en <h1>');
  return /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)[1];
}

// Varje <p> vars class, delad på blanktecken, innehåller hero-ingress.
function onlyIngress(html) {
  const ingresser = [...html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)].filter((match) =>
    (attributeMap(`<p${match[1]}>`).get('class') ?? '').split(/\s+/).includes('hero-ingress'));
  assert.equal(
    [...html.matchAll(/<p\b[^>]*>/gi)].filter(([tag]) =>
      (attributeMap(tag).get('class') ?? '').split(/\s+/).includes('hero-ingress')).length,
    1,
    'landning.html har inte exakt en ingress'
  );
  assert.equal(ingresser.length, 1, 'landning.html har inte exakt en avslutad ingress');
  return ingresser[0][2];
}

test('(SEO16) landningssidans titel, beskrivning, ingress och h1 är de nya texterna', async () => {
  const html = await fs.readFile(WEB('landning.html'), 'utf8');
  const title = pageTitle(html);
  const description = metaDescription(html);
  assert.equal(title, NEW_TITLE);
  assert.equal(description, NEW_DESCRIPTION);
  assert.equal(onlyIngress(html), 'Gratis budgetapp för hushållet');
  assert.equal(onlyHeading(html), 'Full koll på hushållets månadsbudget på ett ställe');

  const titleLength = [...title].length;
  const descriptionLength = [...description].length;
  assert.equal(titleLength >= TITLE_MIN && titleLength <= TITLE_MAX, true, `titeln är ${titleLength} tecken`);
  assert.equal(
    descriptionLength >= DESCRIPTION_MIN && descriptionLength <= DESCRIPTION_MAX,
    true,
    `beskrivningen är ${descriptionLength} tecken`
  );
});

const INVISIBLE = ['\u00a0', '\u2013', '\u2212', '\u200b', '\ufeff'];
const INVISIBLE_FILES = [
  ...PUBLIC_PAGES.map(([file]) => [file, new URL(`../src/web/${file}`, import.meta.url)]),
  ['seo.js', new URL('../src/server/seo.js', import.meta.url)],
  ['public-url.js', new URL('../src/server/public-url.js', import.meta.url)]
];

test('(SEO17) sidorna och SEO-modulerna har inga osynliga tecken', async () => {
  for (const [namn, url] of INVISIBLE_FILES) {
    const text = await fs.readFile(fileURLToPath(url), 'utf8');
    for (const tecken of INVISIBLE) {
      const index = text.indexOf(tecken);
      const kodpunkt = `U+${tecken.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
      assert.equal(index, -1, `${namn} innehåller ${kodpunkt} vid tecken ${index}`);
    }
  }
});
