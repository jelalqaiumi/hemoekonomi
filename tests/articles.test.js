import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { growthLines, growthPlan } from '../src/core/calc.js';
import { RATE_OLD_TEXT, exampleTexts, rateText } from '../src/core/exchange.js';
import { formatSek } from '../src/core/money.js';
import {
  articlePaths,
  createArticleStore,
  parseArticle,
  renderArticleList,
  renderArticlePage
} from '../src/server/articles.js';
import { CALCULATOR_PATHS } from '../src/server/calculators.js';
import { closeDatabase, exec, getDatabase, write } from '../src/server/db.js';
import { getArticleDir, getWebDir } from '../src/server/paths.js';
import { readCachedExchangeRates } from '../src/server/rates.js';
import { renderPage, sitemapXml } from '../src/server/seo.js';
import { insertNewsletter } from '../src/server/newsletter-pages.js';
import { createRequestHandler, createServer, start } from '../src/server/server.js';
import { TOMMA_LAGER } from './helpers/innehall.js';
import { assertShareImage } from './helpers/png.js';
import {
  PROVARTIKEL_ALLT, PROVARTIKEL_UTAN, PUBLIC_PAGES, PROVDAG, PROVKURS, provartikel, readAllPages, readTemplate
} from './helpers/sidor.js';
import { attributeMap } from './helpers/tema.js';

// ARKITEKTUR.md del 16 B: (AR2) för huvudet och knappen, och (AR4)–(AR11). Provartiklarna
// skrivs i en egen katalog. Inget test når Riksbanken: globalThis.fetch är alltid utbytt.
let hamtningar = 0;
globalThis.fetch = async () => {
  hamtningar += 1;
  throw new Error('testet får inte anropa fetch');
};

const B = 'https://exempel.test';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450"></svg>';
const ERSATTNING = 'Vi kan inte visa kursen just nu. Du hittar den hos Sveriges riksbank.';

// Provartikeln utan block, med ändrade eller (null) borttagna nycklar.
function kalla(andringar = {}, text = 'Ett stycke.') {
  const falt = {
    title: 'Provartikeln utan block', description: 'b'.repeat(70), category: 'BUDGET', ingress: 'i'.repeat(40),
    image: 'prov.svg', alt: 'En bild av mynt', published: '2026-12-27', ...andringar
  };
  const rader = Object.entries(falt).filter(([, varde]) => varde !== null).map(([nyckel, varde]) => `${nyckel}: ${varde}`);
  return `---\n${rader.join('\n')}\n---\n${text}\n`;
}

const felen = (source, slug = 'prov') => parseArticle(slug, source, ['prov.svg', 'prov.png']).errors ?? [];

function useEnv(t, values) {
  const wanted = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined, ...values };
  const previous = Object.fromEntries(Object.keys(wanted).map((name) => [name, process.env[name]]));
  const set = (entries) => {
    for (const [name, value] of Object.entries(entries)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  };
  set(wanted);
  t.after(async () => {
    await closeDatabase();
    set(previous);
  });
}

// Loggraderna i stället för på skärmen.
function useLog(t) {
  const rader = [];
  const tidigare = console.error;
  console.error = (...delar) => rader.push(delar.join(' '));
  t.after(() => { console.error = tidigare; });
  return rader;
}

async function katalog(t, filer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-artiklar-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const [namn, innehall] of Object.entries({ 'prov.svg': SVG, ...filer })) {
    await fs.writeFile(path.join(dir, namn), innehall);
  }
  return dir;
}

function hamta(port, rawPath, host = `127.0.0.1:${port}`, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, agent: false, headers: { Host: host, ...headers } }, (res) => {
      const delar = [];
      res.on('data', (del) => delar.push(del));
      res.on('error', reject);
      res.on('end', () => {
        const raw = Buffer.concat(delar);
        resolve({ status: res.statusCode, headers: res.headers, raw, body: raw.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function stang(server) {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

async function starta(t, filer, { env = {}, idag = PROVDAG } = {}) {
  useEnv(t, env);
  const dir = await katalog(t, filer);
  const server = createServer(createRequestHandler(() => idag, { ...TOMMA_LAGER, articles: createArticleStore({ dir }) }));
  t.after(() => stang(server));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  return { dir, port, get: (rawPath, host, headers) => hamta(port, rawPath, host, headers) };
}

const slugs = (articles) => articles.map(({ slug }) => slug);

test('(AR4) en hel artikel får alla fält, och valfria är null eller false', () => {
  const { body, ...utan } = provartikel('prov', kalla());
  assert.deepEqual(utan, {
    slug: 'prov', title: 'Provartikeln utan block', description: 'b'.repeat(70), category: 'BUDGET', ingress: 'i'.repeat(40),
    image: 'prov.svg', alt: 'En bild av mynt', share: null, published: '2026-12-27', updated: null, order: null, draft: false, words: 2
  });
  assert.deepEqual(body, ['<p>Ett stycke.</p>']);
  const med = provartikel('prov', kalla({ updated: '2026-12-27', order: '7', draft: 'true' }));
  assert.deepEqual([med.updated, med.order, med.draft], ['2026-12-27', 7, true]);
  assert.deepEqual(felen(kalla().replaceAll('\n', '\r\n')), []);
});

test('(AR4) varje krav i huvudet prövas på båda sidor om sin gräns', () => {
  const langd = (min, max) => (nyckel) => [
    ['x'.repeat(min - 1), false], ['x'.repeat(min), true], ['x'.repeat(max), true], ['x'.repeat(max + 1), false],
    ['\u{1F600}'.repeat(max), true], ['\u{1F600}'.repeat(max + 1), false], ['x'.repeat(100000), false]
  ].map(([varde, ok]) => [nyckel, varde, ok]);
  for (const [nyckel, varde, ok] of [
    ...langd(10, 70)('title'), ...langd(70, 160)('description'), ...langd(40, 160)('ingress'), ...langd(10, 200)('alt'),
    ['category', 'A', false], ['category', 'ÅÄ', true], ['category', 'A'.repeat(20), true], ['category', 'A'.repeat(21), false],
    ['category', 'Budget', false], ['category', 'A B', false],
    ['image', 'prov.png', true], ['image', 'finns-inte.svg', false], ['image', 'Prov.svg', false], ['image', '../prov.svg', false],
    ['image', 'prov.jpg', false],
    ['share', 'prov.png', true], ['share', 'prov.svg', false], ['share', 'finns-inte.png', false], ['share', 'Prov.png', false],
    ['published', '2026-02-29', false], ['published', '2026-1-1', false], ['published', '2028-02-29', true],
    ['updated', '2026-12-26', false], ['updated', '2026-12-27', true], ['updated', '2026-13-01', false],
    ['order', '0', false], ['order', '1', true], ['order', '99', true], ['order', '100', false], ['order', '01', false],
    ['draft', 'false', false], ['draft', 'true', true]
  ]) {
    const fel = felen(kalla({ [nyckel]: varde }));
    assert.equal(fel.length, ok ? 0 : 1, `${nyckel}: ${varde.slice(0, 30)} (${varde.length}) gav ${fel}`);
    if (!ok) {
      assert.match(fel[0], new RegExp(`^rad \\d+: (${nyckel} |Bilden )`), `${nyckel}: ${varde.slice(0, 30)}`);
    }
  }
  assert.deepEqual(felen(kalla({ updated: '2026-12-26' })), ['rad 9: updated får inte vara före published.']);
});

test('(AR4) saknade, okända och dubbla nycklar, och flera fel på en gång', () => {
  for (const nyckel of ['title', 'description', 'category', 'ingress', 'image', 'alt', 'published']) {
    assert.deepEqual(felen(kalla({ [nyckel]: null })), [`rad 1: Nyckeln ${nyckel} saknas.`]);
  }
  assert.deepEqual(felen(kalla({ author: 'x' })), ['rad 9: Nyckeln author finns inte.']);
  assert.deepEqual(felen(kalla({ constructor: 'x' })), ['rad 9: Nyckeln constructor finns inte.']);
  assert.deepEqual(felen(kalla({ alt: 'En bild av mynt\nalt: En bild av mynt' })), ['rad 8: Nyckeln alt står två gånger.']);
  assert.deepEqual(felen(kalla({ title: '{{BASE_URL}} och mer' })), ['rad 2: Tecknen {{ får inte stå i en artikel.']);
  assert.deepEqual(felen(kalla({ title: 'kort', order: '0' }, 'a\n- b')), [
    'rad 2: title ska ha 10\u201370 tecken.',
    'rad 9: order ska vara ett heltal mellan 1 och 99.',
    'rad 12: Det ska vara en tom rad före raden.'
  ]);
  const huvud = ['rad 1: Filen ska börja med ett huvud mellan två rader med ---.'];
  for (const source of ['', 'text', '---\ntitle: x', ` ${kalla()}`, '--- \n---\n']) {
    assert.deepEqual(felen(source), huvud, JSON.stringify(source));
  }
});

test('(AR4) slugen är filnamnet, med små bokstäver och bindestreck', () => {
  for (const slug of ['a', 'dollar-i-kronor', '2027-a', 'a'.repeat(60)]) {
    assert.deepEqual(felen(kalla(), slug), [], slug);
  }
  for (const slug of ['', '-a', 'a-', 'a--b', 'A', 'å', 'a b', 'a.b', 'a_b', '../a', 'a'.repeat(61)]) {
    assert.deepEqual(felen(kalla(), slug), ['Filnamnet ska ha a\u2013z, 0\u20139 och bindestreck mellan orden, och högst 60 tecken.'], slug);
  }
});

test('(AR4) blockens nycklar prövas, och kurs kräver en räknare med samma valuta', () => {
  const block = (namn, ...rader) => `::: ${namn}\n${rader.map((rad) => `${rad}\n`).join('')}:::`;
  const valuta = 'ska vara en valuta som USD eller EUR.';
  const tillvaxt = ['start: 100', 'monthly: 0', 'rate: 7', 'years: 10'];
  for (const [text, ...fel] of [
    [`${block('kurs', 'currency: USD')}\n\n${block('valutaraknare', 'currency: USD')}`],
    [block('kurs', 'currency: USD'), 'rad 10: Blocket kurs kräver blocket valutaraknare med samma valuta.'],
    [`${block('kurs', 'currency: USD')}\n\n${block('valutaraknare', 'currency: EUR')}`, 'rad 10: Blocket kurs kräver blocket valutaraknare med samma valuta.'],
    [block('valutaraknare', 'currency: EUR')],
    [block('valutaraknare', 'currency: SEK'), `rad 11: currency ${valuta}`],
    [block('valutaraknare'), 'rad 10: Nyckeln currency saknas.'],
    [block('rantaraknare', 'x: 1'), 'rad 11: Nyckeln x finns inte.'],
    [block('rantaexempel', ...tillvaxt)],
    [block('rantaexempel', 'start: x', 'monthly: 0', 'rate: 21', 'years: 61'),
      'rad 11: Beloppet måste vara ett tal.', 'rad 13: Avkastningen får vara högst 20 procent.', 'rad 14: Antalet år får vara högst 60.'],
    [block('rantaexempel', ...tillvaxt.slice(1)), 'rad 10: Nyckeln start saknas.'],
    [block('knapp', 'text: Testa', 'href: /app')],
    [block('knapp', 'text: ab', 'href: /app'), 'rad 11: text ska ha 3\u201340 tecken.'],
    [block('knapp', `text: ${'x'.repeat(41)}`, 'href: /app'), 'rad 11: text ska ha 3\u201340 tecken.'],
    ...['https://exempel.se', 'javascript:x', '//ond', 'mailto:info@hemochekonomi.se'].map((href) =>
      [block('knapp', 'text: Testa', `href: ${href}`), 'rad 12: href ska vara en egen sida, till exempel /app.'])
  ]) {
    assert.deepEqual(felen(kalla({}, text)), fel, text);
  }
});

test('(AR2) HTML i huvudet och knappen blir text på sidan, i listan och i JSON-LD', async () => {
  const template = await readTemplate();
  for (const x of ['<script>alert(1)</script>', '"><b>x</b>', "' onclick='alert(1)", '</title><svg/onload=x>', '</script><script>x', '$& $1 $` {']) {
    const lang = (min) => `${x} ${'x'.repeat(min)}`;
    const artikel = provartikel('prov', kalla(
      { title: lang(12), description: lang(60), ingress: lang(35), alt: lang(12) },
      `::: knapp\ntext: ${x.slice(0, 40)}\nhref: /app\n:::`
    ));
    for (const html of [renderArticlePage(template, artikel, { rate: null, today: PROVDAG }), renderArticleList(template, [artikel])]) {
      const utanLd = html.replace(/<script type="application\/ld\+json">[^<]*<\/script>/, '');
      assert.equal(/<script|<svg|<b>|onclick='/i.test(utanLd), false, x);
      const taggar = [...utanLd.matchAll(/<(?:"[^"]*"|[^"<>])*>/g)].map(([tagg]) => tagg);
      assert.equal(taggar.some((tagg) => /[\s"]on\w+=/i.test(tagg.replace(/"[^"]*"/g, '""'))), false, x);
      assert.equal(html.includes('{{TITEL}}'), false, x);
    }
    const html = renderArticlePage(template, artikel, { rate: null, today: PROVDAG });
    const ld = /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(html);
    assert.equal(JSON.parse(ld[1]).headline, artikel.title);
  }
});

test('(AR5) en trasig fil utelämnas och loggas en gång, och de andra visas', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const dir = await katalog(t, {
    'hel-a.md': kalla(), 'hel-b.md': `\ufeff${kalla()}`, 'trasig.md': kalla({ title: 'kort', order: '0' }),
    'ansi.md': Buffer.concat([Buffer.from(kalla()), Buffer.from([0xe5, 0x0a])]), 'mall.html': '{{TITEL}}', 'lasmig.txt': 'x'
  });
  await fs.mkdir(path.join(dir, 'katalog.md'));
  const store = createArticleStore({ dir });
  const vantad = [
    'Artikeln ansi.md visas inte: Filen är inte sparad som UTF-8.',
    'Artikeln katalog.md visas inte: Filen gick inte att läsa.',
    'Artikeln trasig.md visas inte: rad 2: title ska ha 10\u201370 tecken. rad 9: order ska vara ett heltal mellan 1 och 99.'
  ];
  assert.deepEqual(slugs(await store.read()), ['hel-a', 'hel-b']);
  assert.deepEqual(logg, vantad);
  assert.deepEqual(slugs(await store.read()), ['hel-a', 'hel-b']);
  assert.deepEqual(logg, vantad, 'loggen fick en rad till vid nästa läsning');

  const saknas = createArticleStore({ dir: path.join(dir, 'finns-inte') });
  assert.deepEqual([await saknas.read(), await saknas.read()], [[], []]);
  assert.deepEqual(logg.slice(3), ['Artiklarna gick inte att läsa.']);
});

test('(AR5) en fil med 200 000 fel utelämnas som andra, var felen än står', async (t) => {
  useEnv(t);
  const logg = useLog(t);
  const rader = 'x\n'.repeat(200000);
  const dir = await katalog(t, {
    'hel-a.md': kalla(), 'hel-b.md': kalla(), 'huvudet.md': `---\n${rader}---\ntext`,
    'texten.md': kalla({}, '`'.repeat(200000)), 'blocket.md': kalla({}, `::: kurs\n${rader}:::`)
  });
  assert.deepEqual(slugs(await createArticleStore({ dir }).read()), ['hel-a', 'hel-b']);
  assert.deepEqual(logg.map((rad) => rad.slice(0, rad.indexOf(' visas inte'))), ['blocket', 'huvudet', 'texten'].map((namn) => `Artikeln ${namn}.md`));
});

test('(AR5) ordningen är published fallande, order stigande och sedan slug', async (t) => {
  useEnv(t);
  const dir = await katalog(t, Object.fromEntries([
    ['aldre', { published: '2026-12-01', order: '1' }], ['b-utan', {}], ['a-utan', { updated: '2026-12-29' }], ['uppdaterad', { published: '2026-12-02', updated: '2026-12-30' }], ['tio', { order: '10' }],
    ['tva', { order: '2' }], ['nyast', { published: '2026-12-28', order: '99' }]
  ].map(([slug, andringar]) => [`${slug}.md`, kalla(andringar)])));
  assert.deepEqual(slugs(await createArticleStore({ dir }).read()), ['nyast', 'tva', 'tio', 'a-utan', 'b-utan', 'uppdaterad', 'aldre']);
});

test('(AR5) i drift läses katalogen en gång per lager, annars vid varje anrop', async (t) => {
  useEnv(t);
  const dir = await katalog(t, { 'en.md': kalla() });
  const store = createArticleStore({ dir });
  assert.deepEqual(slugs(await store.read()), ['en']);
  process.env.NODE_ENV = 'production';
  assert.deepEqual(slugs(await store.read()), ['en']);
  await fs.writeFile(path.join(dir, 'tva.md'), kalla());
  assert.deepEqual(slugs(await store.read()), ['en'], 'drift läste katalogen igen');
  delete process.env.NODE_ENV;
  assert.deepEqual(slugs(await store.read()), ['en', 'tva']);
});

test('(AR5) start() läser artiklarna före listen, och servern läser inte katalogen igen i drift', async (t) => {
  useEnv(t, { NODE_ENV: 'production', APP_URL: B });
  // start() kräver en PostgreSQL-adress i drift, men använder den databas som redan är öppen.
  await getDatabase();
  process.env.DATABASE_URL = 'postgresql://anna:hemligt@127.0.0.1:1/budget';
  const handelser = [];
  const { readdir } = fs;
  const { listen } = http.Server.prototype;
  t.after(() => {
    fs.readdir = readdir;
    http.Server.prototype.listen = listen;
  });
  fs.readdir = (dir, ...resten) => {
    if (dir === getArticleDir()) {
      handelser.push('läst');
    }
    return readdir(dir, ...resten);
  };
  http.Server.prototype.listen = function (...argument) {
    handelser.push('listen');
    return listen.apply(this, argument);
  };
  const server = await start(0, '127.0.0.1');
  t.after(() => stang(server));
  assert.deepEqual(handelser, ['läst', 'listen']);
  assert.equal((await hamta(server.address().port, '/artiklar')).status, 200);
  assert.deepEqual(handelser, ['läst', 'listen'], 'servern fick inte lagret från start()');
});

function taggvarden(html) {
  const varden = {};
  for (const [tagg] of html.matchAll(/<(?:meta|link)\b[^>]*>/g)) {
    const attribut = attributeMap(tagg);
    varden[attribut.get('property') ?? attribut.get('name') ?? attribut.get('rel')] = attribut.get('content') ?? attribut.get('href');
  }
  return varden;
}

test('(AR6) en ny fil räcker: sidan, bilden, listan och sitemapen får den på samma server', async (t) => {
  const { dir, port, get } = await starta(t, { 'en.md': kalla() });
  assert.equal((await get('/artiklar/ny')).status, 404);
  await fs.writeFile(path.join(dir, 'ny.md'), kalla({ title: 'En alldeles ny artikel', image: 'ny.svg' }));
  await fs.writeFile(path.join(dir, 'ny.svg'), `${SVG}\n`);
  const sida = await get('/artiklar/ny');
  assert.equal(sida.status, 200);
  assert.ok(sida.body.includes('<h1>En alldeles ny artikel</h1>'));
  const bild = await get('/artiklar/ny.svg');
  assert.deepEqual([bild.status, bild.headers['content-type'], bild.body], [200, 'image/svg+xml', `${SVG}\n`]);
  assert.ok((await get('/artiklar')).body.includes('<h2><a href="/artiklar/ny">En alldeles ny artikel</a></h2>'));
  assert.equal((await get('/sitemap.xml')).body, sitemapXml(`http://127.0.0.1:${port}`, [...CALCULATOR_PATHS, '/artiklar', '/artiklar/en', '/artiklar/ny']));
});

test('(E2-5) en ny artikel ger startsidan och listan en ny ETag, och den gamla räcker inte till 304', async (t) => {
  const { dir, get } = await starta(t, { 'en.md': kalla() });
  const fore = new Map();
  for (const vag of ['/', '/artiklar']) {
    const { headers } = await get(vag);
    fore.set(vag, headers.etag);
    assert.equal((await get(vag, undefined, { 'If-None-Match': headers.etag })).status, 304, vag);
  }
  await fs.writeFile(path.join(dir, 'ny.md'), kalla({ title: 'En alldeles ny artikel' }));
  for (const [vag, etag] of fore) {
    const svar = await get(vag, undefined, { 'If-None-Match': etag });
    assert.equal(svar.status, 200, vag);
    assert.notEqual(svar.headers.etag, etag, vag);
    assert.ok(svar.body.includes('En alldeles ny artikel'), vag);
  }
});

test('(AR6) titel, beskrivning, canonical, delningstaggar och JSON-LD i läge A, B och C', async (t) => {
  const { port, get } = await starta(t, { 'prov-allt.md': PROVARTIKEL_ALLT, 'prov-utan.md': PROVARTIKEL_UTAN });
  const kontrollera = async (bas, host) => {
    for (const [slug, uppdaterad, titel] of [['prov-allt', '2026-12-28', 'Provartikeln med alla block'], ['prov-utan', '2026-12-27', 'Provartikeln utan block']]) {
      const { status, headers, body } = await get(`/artiklar/${slug}`, host);
      const { description } = provartikel(slug, slug === 'prov-allt' ? PROVARTIKEL_ALLT : PROVARTIKEL_UTAN);
      assert.equal(status, 200);
      assert.equal(headers['content-type'], 'text/html; charset=utf-8');
      assert.equal(headers['content-length'], String(Buffer.byteLength(body)));
      assert.deepEqual([headers['x-robots-tag'], headers['cache-control']], [undefined, 'no-cache']);
      assert.ok(body.includes(`<title>${titel} | Hem och Ekonomi</title>`), slug);
      assert.equal(body.includes('{{'), false, slug);
      assert.ok(body.includes('&#169; 2026 Hem'), slug);
      const varden = taggvarden(body);
      assert.equal(varden.description, description);
      if (bas === null) {
        assert.deepEqual([varden.canonical, varden['og:title'], body.includes('ld+json')], [undefined, undefined, false]);
        continue;
      }
      const adress = `${bas}/artiklar/${slug}`;
      assert.deepEqual(
        [varden.canonical, varden['og:url'], varden['og:type'], varden['og:title'], varden['og:description'], varden['og:image']],
        [adress, adress, 'article', `${titel} | Hem och Ekonomi`, description, `${bas}/bilder/hero.png`]
      );
      const organisation = { '@type': 'Organization', name: 'Hem och Ekonomi', url: `${bas}/` };
      assert.deepEqual(JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(body)[1]), {
        '@context': 'https://schema.org', '@type': 'Article', headline: titel, description,
        image: [`${bas}/artiklar/prov.svg`], datePublished: '2026-12-27', dateModified: uppdaterad, inLanguage: 'sv',
        mainEntityOfPage: adress, author: organisation, publisher: organisation
      });
    }
    const lista = await get('/artiklar', host);
    assert.equal(lista.headers['x-robots-tag'], undefined);
    assert.ok(lista.body.includes('<title>Artiklar om privatekonomi | Hem och Ekonomi</title>'));
    assert.equal(/<script/.test(lista.body), false);
    const varden = taggvarden(lista.body);
    assert.deepEqual([varden.canonical, varden['og:type'], varden['og:image']], bas === null ? [undefined, undefined, undefined] : [`${bas}/artiklar`, 'website', `${bas}/bilder/delning-artiklar.png`]);
  };
  await kontrollera(`http://127.0.0.1:${port}`);
  process.env.NODE_ENV = 'production';
  await kontrollera(null, 'ond.example');
  process.env.APP_URL = B;
  await kontrollera(B, 'ond.example');
});

test('(AR6) </script> och $& i en titel ändrar varken elementen eller mallen', async (t) => {
  const titel = '</script> $& $1 och {BASE_URL}} & "så"';
  const { get } = await starta(t, { 'prov.md': kalla({ title: titel }) });
  const { body } = await get('/artiklar/prov');
  assert.ok(body.includes('<h1>&lt;/script&gt; $&amp; $1 och {BASE_URL}} &amp; &quot;så&quot;</h1>'));
  assert.deepEqual([body.split('<script').length, body.split('</script>').length], [2, 2]);
  assert.equal(JSON.parse(/ld\+json">([^<]*)<\/script>/.exec(body)[1]).headline, titel);
});

test('(AR6) titlar och beskrivningar är unika bland alla publika sidor', async () => {
  const sidor = new Map((await readAllPages()).map((sida) => [sida.path, sida.html]));
  for (const monster of [/<title>([^<]*)<\/title>/, /<meta name="description" content="([^"]*)"/]) {
    const varden = [...sidor.values()].map((html) => monster.exec(html)[1]);
    // De två provartiklarna delar beskrivning.
    const dubbla = varden.filter((varde, index) => varden.indexOf(varde) !== index && !varde.startsWith('En provartikel'));
    assert.deepEqual(dubbla, []);
  }
});

test('(AR6) mallens header, ikon och logga är de i integritet.html', async () => {
  const mall = (await readTemplate()).replaceAll('\r\n', '\n');
  const integritet = (await fs.readFile(path.join(getWebDir(), 'integritet.html'), 'utf8')).replaceAll('\r\n', '\n');
  const mellan = (html, fran, till) => html.slice(html.indexOf(fran), html.indexOf(till, html.indexOf(fran)));
  for (const [fran, till] of [['<body>', '<main'], ['<link rel="icon"', '\n'], ['<a class="sidfot-marke"', '</a>']]) {
    assert.notEqual(mellan(mall, fran, till), '', fran);
    assert.equal(mellan(mall, fran, till), mellan(integritet, fran, till), fran);
  }
  assert.ok(mall.includes('<main id="innehall">\n'), 'mallens main');
  assert.deepEqual([...new Set(mall.match(/\{\{\w+\}\}/g))].sort(), [
    '{{BASE_URL}}', '{{BESKRIVNING}}', '{{DELNING}}', '{{INNEHALL}}', '{{JSONLD}}', '{{OGTYP}}', '{{SKRIPT}}', '{{SOKVAG}}', '{{TITEL}}', '{{YEAR}}'
  ]);
});

test('(AR6) sidan har brickan, datumen, bilden, ansvarstexten och länken i ordning', async () => {
  const template = await readTemplate();
  const main = (html) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const allt = main(renderArticlePage(template, provartikel('prov-allt', PROVARTIKEL_ALLT), { rate: PROVKURS, today: PROVDAG }));
  const ordning = [
    '<article class="artikel">', '<p class="artikel-bricka">VALUTA</p>', '<h1>Provartikeln med alla block</h1>', '<p class="artikel-ingress">',
    '<p class="artikel-datum">Publicerad <time datetime="2026-12-27">27 december 2026</time>. Uppdaterad <time datetime="2026-12-28">28 december 2026</time></p>',
    '<img class="artikel-bild" src="/artiklar/prov.svg" alt="Två mynt med pilar mellan sig." width="800" height="450" decoding="async" />',
    '<div class="artikel-text">', '<p class="artikel-knapp"><a class="knapp knapp-guld" href="/app?registrera">Testa i appen \u2013 gratis</a></p>',
    '<p class="artikel-ansvar">', '<p><a href="/artiklar">Fler artiklar</a></p>'
  ].map((del) => [del, allt.indexOf(del)]);
  assert.deepEqual(ordning.filter(([, plats]) => plats === -1), []);
  assert.deepEqual(ordning.map(([, plats]) => plats), ordning.map(([, plats]) => plats).sort((a, b) => a - b));
  const utan = main(renderArticlePage(template, provartikel('prov-utan', PROVARTIKEL_UTAN), { rate: null, today: PROVDAG }));
  assert.ok(utan.includes('<p class="artikel-datum">Publicerad <time datetime="2026-12-27">27 december 2026</time></p>'));
  const lista = renderArticleList(template, [provartikel('prov-utan', PROVARTIKEL_UTAN)]);
  assert.ok(lista.includes(`<li class="artikel-kort">
<img class="artikel-kort-bild" src="/artiklar/prov.svg" alt="" width="800" height="450" loading="lazy" decoding="async" />
<div class="artikel-kort-text">
<p class="artikel-bricka">VALUTA</p>
<h2><a href="/artiklar/prov-utan">Provartikeln utan block</a></h2>
<p class="artikel-kort-ingress">En provartikel som bara finns i testerna, med en ingress i rätt längd.</p>
<p class="artikel-kort-mer" aria-hidden="true">Läs mer &#8594;</p>
</div>
</li>`));
});

test('(E7-5) share ger sidan sin egen delningsbild, först i JSON-LD, och bilden är artikelns', async (t) => {
  const filer = {
    'klar.md': kalla({ title: 'En "bra" artikel', share: 'klar-delning.png' }), 'klar-delning.png': 'x', 'ensam-delning.png': 'x',
    'utkast.md': kalla({ share: 'utkast-delning.png', draft: 'true' }), 'utkast-delning.png': 'x'
  };
  const { port, get } = await starta(t, filer);
  const bas = `http://127.0.0.1:${port}`;
  const { body } = await get('/artiklar/klar');
  const varden = taggvarden(body);
  assert.deepEqual(
    [varden['og:image'], varden['og:image:width'], varden['og:image:alt']],
    [`${bas}/artiklar/klar-delning.png`, '1200', 'Rubriken En &quot;bra&quot; artikel på ljusblå bakgrund, med loggan för Hem och Ekonomi.']
  );
  const ld = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(body)[1]);
  assert.deepEqual(ld.image, [`${bas}/artiklar/klar-delning.png`, `${bas}/artiklar/prov.svg`]);
  const status = async (namn) => (await get(`/artiklar/${namn}`)).status;
  assert.deepEqual([await status('klar-delning.png'), await status('utkast-delning.png'), await status('ensam-delning.png')], [200, 200, 404]);
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: B });
  assert.deepEqual([await status('klar-delning.png'), await status('utkast-delning.png')], [200, 404]);
  for (const share of ['finns-inte.png', 'prov.svg']) {
    assert.equal(felen(kalla({ share })).length, 1, share);
  }
});

test('(E7-4) listan och varje artikel i src/artiklar har sin egen delningsbild', async (t) => {
  useEnv(t);
  const server = createServer(createRequestHandler(() => PROVDAG));
  t.after(() => stang(server));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  const sidor = [
    ['/artiklar', '/bilder/delning-artiklar.png'],
    ...(await createArticleStore().read()).map(({ slug }) => [`/artiklar/${slug}`, `/artiklar/${slug}-delning.png`])
  ];
  for (const [sokvag, bild] of sidor) {
    const taggar = new Map(Object.entries(taggvarden((await hamta(port, sokvag)).body)));
    assert.equal(taggar.get('og:image'), `http://127.0.0.1:${port}${bild}`);
    assertShareImage(taggar, await hamta(port, bild), sokvag);
  }
});

test('(AR7) bara exakta namn ur listan svarar, allt annat är 404 utan kropp', async (t) => {
  useLog(t);
  const { dir, get } = await starta(t, { 'dollar-i-kronor.md': kalla(), 'mall.html': '{{TITEL}}', 'ensam.svg': SVG });
  for (const rawPath of [
    '/artiklar/', '/artiklar/dollar-i-kronor/', '/artiklar/dollar-i-krono', '/artiklar/d', '/artiklar/dollar-i-kronor.md', '/artiklar/Dollar-I-Kronor',
    '/artiklar/dollar-i-kronor%00', '/artiklar/dollar-i-kronor%2f', '/artiklar/dollar%2di-kronor', '/artiklar//dollar-i-kronor',
    '/artiklar/../server/paths.js', '/artiklar/%2e%2e/server/paths.js', '/artiklar/..%2fmall', '/artiklar/..%2f..%2fpackage.json',
    '/artiklar/..%5cserver%5cpaths.js', '/artiklar/mall', '/artiklar/mall.html', '/artiklar/ensam.svg', '/artiklar/PROV.svg', '/artiklar/prov.svg.',
    '/artiklar/constructor', '/artiklar/__proto__', '/artiklar/undefined', '/artiklarna', '/artiklar-dollar-i-kronor', '/Artiklar'
  ]) {
    const { status, raw, headers } = await get(rawPath);
    assert.deepEqual([status, raw.length, headers['content-type']], [404, 0, undefined], rawPath);
  }
  const start = await get('/artiklar/%2e%2e/');
  assert.equal(start.status, 200);
  assert.ok(start.body.includes('<section class="hero"'));
  for (const rawPath of ['/artiklar', '/artiklar/dollar-i-kronor', '/artiklar/dollar-i-kronor?x=1', '/artiklar/prov.svg', '/artiklar/finns-inte']) {
    const { headers } = await get(rawPath);
    assert.deepEqual(
      [headers['x-content-type-options'], headers['x-frame-options'], headers['referrer-policy']],
      ['nosniff', 'DENY', 'same-origin'], rawPath
    );
  }
  assert.equal((await get('/artiklar/prov.svg')).headers['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  await fs.rm(path.join(dir, 'prov.svg'));
  assert.equal((await get('/artiklar/prov.svg')).status, 404, 'en bild som försvann');
});

test('(AR7) utan artiklar visar listan sin text och indexeras inte', async (t) => {
  const { port, get } = await starta(t, {});
  const { status, headers, body } = await get('/artiklar');
  assert.deepEqual([status, headers['x-robots-tag']], [200, 'noindex']);
  assert.ok(body.includes('<p>De första artiklarna kommer snart.</p>'));
  assert.equal(body.includes('<ul class="artikel-lista">'), false);
  assert.equal((await get('/sitemap.xml')).body, sitemapXml(`http://127.0.0.1:${port}`, CALCULATOR_PATHS));
});

test('(AR8) ett utkast syns lokalt, märkt och utan indexering, och ingenstans i drift', async (t) => {
  const filer = { 'klar.md': kalla(), 'utkast.md': kalla({ draft: 'true', image: 'prov.png' }), 'prov.png': 'x' };
  const { port, get } = await starta(t, filer);
  const sida = await get('/artiklar/utkast');
  assert.deepEqual([sida.status, sida.headers['x-robots-tag']], [200, 'noindex']);
  assert.ok(sida.body.includes('<p class="artikel-utkast">Utkast. Syns inte på hemochekonomi.se.</p>'));
  assert.equal((await get('/artiklar/klar')).body.includes('artikel-utkast'), false);
  assert.equal((await get('/artiklar/klar')).headers['x-robots-tag'], undefined);
  const lista = await get('/artiklar');
  assert.ok(lista.body.includes('<p class="artikel-bricka">BUDGET Utkast</p>'));
  assert.ok(lista.body.includes('<p class="artikel-bricka">BUDGET</p>'));
  assert.equal(lista.headers['x-robots-tag'], undefined);
  assert.equal((await get('/sitemap.xml')).body, sitemapXml(`http://127.0.0.1:${port}`, [...CALCULATOR_PATHS, '/artiklar', '/artiklar/klar']));

  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: B });
  for (const rawPath of ['/artiklar/utkast', '/artiklar/prov.png']) {
    const { status, raw } = await get(rawPath);
    assert.deepEqual([status, raw.length], [404, 0], rawPath);
  }
  assert.equal((await get('/artiklar')).body.includes('utkast'), false);
  assert.equal((await get('/sitemap.xml')).body, sitemapXml(B, [...CALCULATOR_PATHS, '/artiklar', '/artiklar/klar']));
  assert.deepEqual(articlePaths([provartikel('u', kalla({ draft: 'true' }))]), [], 'bara utkast ger ingen lista i sitemapen');
});

const MENYLANK = '<a href="/artiklar">Artiklar</a>';
const LANK = `<li>${MENYLANK}</li>`;
const landningsfilen = async () => insertNewsletter(await fs.readFile(path.join(getWebDir(), 'landning.html'), 'utf8'), false);

test('(AR15) startsidan har de tre nyaste korten mellan skärmbilderna och fördelarna', async (t) => {
  const { port, get } = await starta(t, {
    'aldst.md': kalla({ published: '2026-12-01' }), 'a.md': kalla({ title: 'Kortet med <b> & "citat"', order: '1', ingress: 'Kortets ingress, som är tillräckligt lång $&.' }),
    'b.md': kalla({ order: '2', draft: 'true' }), 'c.md': kalla({ published: '2026-12-26', image: 'prov.png' }), 'prov.png': 'x'
  });
  const { status, body } = await get('/');
  assert.equal(status, 200);
  const sektion = /<section class="artiklar">[\s\S]*?<\/section>/.exec(body)[0];
  const kort = sektion.match(/<li class="artikel-kort">[\s\S]*?<\/li>/g);
  assert.deepEqual(kort.map((html) => /<h3><a href="([^"]*)">/.exec(html)[1]), ['/artiklar/a', '/artiklar/b', '/artiklar/c']);
  assert.equal(kort[0], `<li class="artikel-kort">
<img class="artikel-kort-bild" src="/artiklar/prov.svg" alt="" width="800" height="450" loading="lazy" decoding="async" />
<div class="artikel-kort-text">
<p class="artikel-bricka">BUDGET</p>
<h3><a href="/artiklar/a">Kortet med &lt;b&gt; &amp; &quot;citat&quot;</a></h3>
<p class="artikel-kort-ingress">Kortets ingress, som är tillräckligt lång $&amp;.</p>
<p class="artikel-kort-mer" aria-hidden="true">Läs mer &#8594;</p>
</div>
</li>`);
  assert.ok(kort[1].includes('<p class="artikel-bricka">BUDGET Utkast</p>'));
  assert.ok(sektion.includes('<div class="artiklar-huvud"><h2>Populära artiklar</h2><a href="/artiklar">Se alla artiklar &#8594;</a></div>'));
  const banan = (html, klass) => new RegExp(`<svg class="overgang" viewBox="0 0 1440 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">\\s*<path class="${klass}" d="([^"]*)"`).exec(html)[1];
  assert.equal(banan(sektion, 'overgang-tillbaka'), banan(body, 'overgang-yta'));

  const [fore, efter] = (await landningsfilen()).replace('{{SPARTIPS}}', '').split('{{ARTIKLAR}}');
  assert.match(fore, /<section class="visning">(?:(?!<section)[\s\S])*<\/section>\s*$/);
  assert.match(efter, /^\s*<section class="varfor"/);
  const i = body.indexOf(sektion);
  const klar = (html) => html.replaceAll('{{BASE_URL}}', `http://127.0.0.1:${port}`).replace('{{YEAR}}', '2026');
  assert.equal(body.slice(0, i), klar(fore));
  assert.equal(body.slice(i + sektion.length), klar(efter));
  for (const [, adress] of sektion.matchAll(/(?:href|src)="([^"]*)"/g)) {
    assert.equal((await get(adress)).status, 200, adress);
  }
});

test('(AR15) utan artiklar är sidorna som förut: ingen sektion och ingen länk i menyerna eller sidfoten', async (t) => {
  const { get } = await starta(t, { 'en.md': kalla({ draft: 'true' }) });
  assert.equal((await get('/')).body.match(/<li class="artikel-kort">/g).length, 1, 'en artikel ger ett kort');
  assert.ok((await get('/kontakt')).body.includes(LANK));
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: B });
  const { body } = await get('/');
  assert.equal(body, (await landningsfilen()).replace('{{ARTIKLAR}}', '').replace('{{SPARTIPS}}', '').replace(LANK, '').replaceAll(MENYLANK, '').replaceAll('{{BASE_URL}}', B).replace('{{YEAR}}', '2026'));
  assert.ok((await landningsfilen()).includes(LANK));
  for (const [, sokvag] of [...PUBLIC_PAGES, ['', '/artiklar']]) {
    const sida = await get(sokvag);
    assert.deepEqual([sida.status, sida.body.includes('href="/artiklar"'), sida.body.includes('{{')], [200, false, false], sokvag);
  }
});

// Länkarna till /artiklar som står i menyerna och sidfoten: [i varje <nav>, i <footer>].
function artikellankar(html) {
  const antal = (del) => del.split('href="/artiklar"').length - 1;
  const huvud = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  return [[...huvud.matchAll(/<nav\b[\s\S]*?<\/nav>/g)].map(([nav]) => antal(nav)), antal(html.slice(html.indexOf('<footer')))];
}

test('(E2-19) menyerna och sidfoten länkar till artiklarna bara när det finns en artikel', async (t) => {
  const { get } = await starta(t, { 'en.md': kalla({ draft: 'true' }) });
  const sidor = [...PUBLIC_PAGES.map(([, sokvag]) => sokvag), '/artiklar'];
  for (const sokvag of sidor) {
    assert.deepEqual(artikellankar((await get(sokvag)).body), [sokvag === '/' ? [1, 1] : [], 1], sokvag);
  }
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: B });
  for (const sokvag of sidor) {
    const { status, body } = await get(sokvag);
    assert.deepEqual([status, body.includes('href="/artiklar"')], [200, false], sokvag);
  }
});

// Det som är fel med artiklarna i en katalog: trasiga filer och fel antal ord.
async function brister(t, dir) {
  const logg = useLog(t);
  const artiklar = await createArticleStore({ dir }).read();
  return [...logg, ...artiklar.filter(({ words }) => words < 500 || words > 900).map(({ slug, words }) => `${slug}.md har ${words} ord`)];
}

test('(AR9) varje artikel i src/artiklar är giltig och har 500–900 ord', async (t) => {
  useEnv(t);
  assert.deepEqual(await brister(t, getArticleDir()), []);
});

// De tre första artiklarna: blocken i ordning (utan parametrar), brickan och order.
const ARTIKLAR = [
  ['dollar-i-kronor', 'Hur mycket är en dollar i svenska kronor?', 'VALUTA', 1, ['kurs', 'valutaraknare']],
  ['basta-sattet-att-budgetera', 'Bästa sättet att budgetera \u2013 så får du kontroll', 'BUDGET', 2, ['knapp']],
  ['ranta-pa-ranta', 'Hur fungerar ränta på ränta-effekten?', 'SPARA', 3, ['rantaexempel', 'rantaraknare']]
];

test('(AR9) de tre första artiklarna har rubrikerna, blocken och bara tal som blocken visar', async (t) => {
  useEnv(t);
  const alla = await createArticleStore().read();
  const [dollar, budget, ranta] = ARTIKLAR.map(([slug]) => alla.find((artikel) => artikel.slug === slug));
  assert.deepEqual(
    [dollar, budget, ranta].map(({ slug, title, category, order, body }) => [slug, title, category, order, body.filter((del) => typeof del !== 'string').map(({ name }) => name)]),
    ARTIKLAR
  );
  assert.equal(new Set([dollar, budget, ranta].map(({ published }) => published)).size, 1, 'samma datum');
  const texten = ({ body }) => body.filter((del) => typeof del === 'string').join('\n');
  const parametrar = ({ body }, namn) => body.find(({ name }) => name === namn).params;

  const forstaRubriken = dollar.body.findIndex((del) => typeof del === 'string' && del.startsWith('<h2>'));
  assert.ok(dollar.body.findIndex(({ name }) => name === 'valutaraknare') < forstaRubriken, 'räknaren står före första rubriken');
  assert.deepEqual([parametrar(dollar, 'kurs').currency, parametrar(dollar, 'valutaraknare').currency], ['USD', 'USD']);
  assert.deepEqual(texten(dollar).match(/\d,\d/g), null, 'en kurs med decimaler blir gammal i texten');
  assert.ok(texten(dollar).includes('<a href="https://www.riksbank.se/'), 'källan');

  assert.deepEqual(budget.body.at(-1).params, { text: 'Testa i appen \u2013 gratis', href: '/app?registrera' });

  const exempel = parametrar(ranta, 'rantaexempel');
  assert.deepEqual(exempel, { startOre: 10000000, monthlyOre: 0, rateHundredths: 700, years: 10 });
  const plan = growthPlan(exempel);
  const visade = plan.points.flatMap(({ paidOre, valueOre }) => [paidOre, valueOre, valueOre - paidOre]).map(formatSek);
  const belopp = texten(ranta).match(/\d[\d\u00a0]*,\d+\u00a0kr/g);
  assert.ok(belopp.includes('196\u00a0715,14\u00a0kr'));
  assert.deepEqual(belopp.filter((tal) => !visade.includes(tal)), []);
  assert.ok(texten(ranta).includes('<a href="/rakna/ranta-pa-ranta">Räkna på ditt eget sparande</a>. Räknaren är gratis och kräver inget konto.'));
  assert.equal(texten(ranta).includes('/app?rakna'), false);
});

// ARKITEKTUR.md, "Etapp 8, paket 8.4".
const ETAPP_8 = [
  ['sank-elrakningen', 'Så sänker du din elräkning', 'BOENDE', 1, ['/rakna/elkostnad']],
  ['isk-eller-sparkonto', 'ISK eller sparkonto \u2013 vad passar dig?', 'SPARA', 2, ['/ordlista/isk', '/rakna/ranta-pa-ranta']],
  ['skapa-en-buffert', 'Så skapar du en buffert', 'SPARA', 3, ['/ordlista/buffert', '/app?rakna']],
  ['infor-deklarationen', 'Checklista inför deklarationen', 'SKATT', 4, ['/ordlista/ranteavdrag', '/rakna/rot-och-rut']],
  ['kostnad-for-barn', 'Vad kostar det att ha barn?', 'FAMILJ', 5, ['/ordlista/buffert', '/app?registrera']],
  ['sag-upp-abonnemang', 'Så säger du upp abonnemang du inte använder', 'BUDGET', 6, ['/app?registrera']],
  ['fast-eller-rorligt', 'Fast eller rörligt elavtal och bolån', 'BOENDE', 7, ['/rakna/elkostnad', '/rakna/bolan', '/ordlista/amortering']]
];

test('(E8-13) de sju artiklarna har titeln, brickan, ordningen, delningsbilden och länkarna, som utkast och som publicerade', async () => {
  const filer = await fs.readdir(getArticleDir());
  for (const [slug, title, category, order, lankar] of ETAPP_8) {
    const kallan = (await fs.readFile(path.join(getArticleDir(), `${slug}.md`), 'utf8')).replace(/^draft: true\r?\n/m, '');
    for (const draft of [false, true]) {
      const { article, errors } = parseArticle(slug, draft ? kallan.replace('---', '---\ndraft: true') : kallan, filer);
      assert.deepEqual(errors, undefined, slug);
      assert.deepEqual([article.title, article.category, article.order, article.draft, article.share], [title, category, order, draft, `${slug}-delning.png`]);
      const text = article.body.map((del) => (typeof del === 'string' ? del : `href="${del.params.href ?? ''}"`)).join('\n');
      for (const adress of lankar) {
        assert.ok(text.includes(`href="${adress}"`), `${slug} länkar inte till ${adress}`);
      }
    }
  }
});

test('(AR14) varje SVG har rätt mått, bara tillåtna element och färger, och ingen text eller referens', async () => {
  const FARGER = '#0b2c63 #014085 #01529c #0069b7 #8fc2f2 #a3c6f2 #d6deec #eef1f7 #ffffff #f7f5ef #4a5875 #e3a21a #feed7e'.split(' ');
  const ELEMENT = ['svg', 'g', 'rect', 'circle', 'ellipse', 'path', 'line', 'polyline', 'polygon'];
  const ATTRIBUT = [
    'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'width', 'height',
    'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'transform'
  ];
  const START = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">';
  const tema = (await fs.readFile(path.join(getWebDir(), 'tema.css'), 'utf8')).toLowerCase();
  assert.deepEqual(FARGER.filter((farg) => !tema.includes(farg)), [], 'färger som inte finns i tema.css');
  const filer = (await fs.readdir(getArticleDir())).filter((namn) => namn.endsWith('.svg'));
  assert.ok(filer.length >= 3);
  for (const fil of filer) {
    const svg = await fs.readFile(path.join(getArticleDir(), fil), 'utf8');
    assert.ok(svg.length <= 20000, `${fil} är för stor`);
    assert.match(svg, /^[\r\n\x20-\x7e]*$/, `${fil} har annat än ASCII`);
    assert.ok(svg.startsWith(START), `${fil}: taggen`);
    const resten = svg.slice(START.length);
    assert.match(resten, /^\s*<rect width="800" height="450" fill="#a3c6f2"\/>/, `${fil}: bakgrunden`);
    // Mellan taggarna står bara blanktecken, och varje tagg är ett element med tillåtna attribut.
    assert.match(resten, /^(\s*<\/?[a-z]+(\s+[a-z0-9-]+="[^"<>&]*")*\s*\/?>)*\s*$/, `${fil}: text eller okänd form`);
    for (const [, namn] of resten.matchAll(/<\/?([a-z]+)/g)) {
      assert.ok(ELEMENT.includes(namn), `${fil}: <${namn}>`);
    }
    for (const [, namn, varde] of resten.matchAll(/\s([a-z0-9-]+)="([^"]*)"/g)) {
      assert.ok(ATTRIBUT.includes(namn), `${fil}: ${namn}=`);
      if (namn === 'fill' || namn === 'stroke') {
        assert.ok(varde === 'none' || FARGER.includes(varde), `${fil}: ${namn}="${varde}"`);
      }
      assert.equal(/url\(|:/.test(varde), false, `${fil}: ${namn}="${varde}"`);
    }
  }
});

test('(AR9) kontrollen ser en trasig fil och en för kort och en för lång text', async (t) => {
  useEnv(t);
  const ord = (antal) => kalla({}, 'ord '.repeat(antal));
  const dir = await katalog(t, {
    'kort.md': ord(499), 'lagom.md': ord(500), 'langst.md': ord(900), 'lang.md': ord(901), 'trasig.md': kalla({ description: 'x'.repeat(60) })
  });
  assert.deepEqual((await brister(t, dir)).sort(), [
    'Artikeln trasig.md visas inte: rad 3: description ska ha 70\u2013160 tecken.', 'kort.md har 499 ord', 'lang.md har 901 ord'
  ]);
});

function kursrutan(body) {
  const ruta = body.slice(body.indexOf('<div class="artikel-ruta" id="artikel-kurs"'), body.indexOf('<div class="artikel-ruta" id="artikel-valuta"'));
  const del = (id) => new RegExp(`id="${id}">([\\s\\S]*?)</(?:p|ul)>`).exec(ruta)[1];
  return [del('artikel-kurs-text'), [...del('artikel-kurs-lista').matchAll(/<li>(.*?)<\/li>/g)].map((traff) => traff[1]), del('artikel-kurs-not')];
}

async function sparaKurser(...rates) {
  await write(await getDatabase(), `INSERT INTO exchange_rate_cache (id, rates, fetched_at, attempted_at) VALUES (1, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET rates = EXCLUDED.rates`, [JSON.stringify(rates), '2026-12-23T10:00:00.000Z', '2026-12-23T10:00:00.000Z']);
}

test('(AR10) kursen kommer ur cachen, och sidan svarar utan den och hämtar aldrig', async (t) => {
  let idag = '2027-01-02';
  const { dir } = await starta(t, { 'prov-allt.md': PROVARTIKEL_ALLT, 'prov-utan.md': PROVARTIKEL_UTAN });
  const server = createServer(createRequestHandler(() => idag, { articles: createArticleStore({ dir }) }));
  t.after(() => stang(server));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const ruta = async () => {
    const { status, body } = await hamta(server.address().port, '/artiklar/prov-allt');
    assert.equal(status, 200);
    return kursrutan(body);
  };
  const fore = hamtningar;
  assert.deepEqual(await ruta(), [ERSATTNING, [], ''], 'tom cache');
  await sparaKurser({ ...PROVKURS, currency: 'EUR' });
  assert.deepEqual(await ruta(), [ERSATTNING, [], ''], 'valutan saknas');
  await sparaKurser({ ...PROVKURS, currency: 'EUR', rateE5: 1100000 }, PROVKURS);
  assert.deepEqual(await readCachedExchangeRates(await getDatabase()), [{ ...PROVKURS, currency: 'EUR', rateE5: 1100000 }, PROVKURS]);
  const vantad = [
    '1 USD = 10,51086\u00a0kr. Källa: Sveriges riksbank, 23 december 2026.',
    ['1,00\u00a0USD är ungefär 10,51\u00a0kr', '10,00\u00a0USD är ungefär 105,11\u00a0kr', '100,00\u00a0USD är ungefär 1\u00a0051,09\u00a0kr', '1\u00a0000,00\u00a0USD är ungefär 10\u00a0510,86\u00a0kr']
  ];
  assert.deepEqual([rateText(PROVKURS), exampleTexts(PROVKURS)], vantad);
  assert.deepEqual(await ruta(), [...vantad, ''], '10 dagar gammal');
  idag = '2027-01-03';
  assert.deepEqual(await ruta(), [...vantad, RATE_OLD_TEXT], '11 dagar gammal');
  await exec(await getDatabase(), 'DROP TABLE exchange_rate_cache');
  assert.deepEqual(await ruta(), [ERSATTNING, [], ''], 'databasen svarar med ett fel');
  assert.equal(hamtningar, fore, 'sidan hämtade något');
});

test('(AR10) en artikel utan blocket kurs öppnar inte databasen', async (t) => {
  const { get } = await starta(t, { 'prov-utan.md': PROVARTIKEL_UTAN, 'prov-allt.md': PROVARTIKEL_ALLT });
  const db = await getDatabase();
  const fragor = [];
  const { run } = db;
  db.run = (...argument) => {
    fragor.push(argument[0]);
    return run.apply(db, argument);
  };
  await get('/artiklar/prov-allt');
  assert.equal(fragor.length, 1, 'kursen läses med en enda fråga');
  for (const rawPath of ['/artiklar/prov-utan', '/artiklar', '/artiklar/prov.svg']) {
    assert.equal((await get(rawPath)).status, 200);
  }
  assert.equal(fragor.length, 1);
});

test('(AR11) räkneexemplet är growthPlan och growthLines, färdigt i HTML', async () => {
  const html = renderArticlePage(await readTemplate(), provartikel('prov-allt', PROVARTIKEL_ALLT), { rate: null, today: PROVDAG });
  const ruta = html.slice(html.indexOf('id="artikel-exempel"'), html.indexOf('id="artikel-ranta"'));
  assert.ok(html.includes('<div class="artikel-ruta" id="artikel-exempel">'), 'exemplet syns utan skript');
  const plan = growthPlan({ startOre: 10000000, monthlyOre: 0, rateHundredths: 700, years: 10 });
  assert.equal(plan.finalOre, 19671514);
  for (const text of ['Slutbelopp: <strong>196\u00a0715,14\u00a0kr</strong>', 'Eget insatt: 100\u00a0000,00\u00a0kr', 'Avkastning: 96\u00a0715,14\u00a0kr']) {
    assert.ok(ruta.includes(`<li>${text}</li>`), text);
  }
  const lines = growthLines(plan.points);
  assert.ok(ruta.includes('<svg viewBox="0 0 120 60" role="img" class="calc-lines"><title>Insatt belopp och totalt värde per år</title>' +
    `<polyline class="calc-line-paid" points="${lines.paid}" /><polyline class="calc-line-value" points="${lines.value}" /></svg>`));
  assert.ok(ruta.replace(/\s*\n\s*/g, '').includes('<ul class="raknare-forklaring"><li><span class="raknare-ruta artikel-nyckel-varde"></span>Totalt värde</li>' +
    '<li><span class="raknare-ruta artikel-nyckel-insatt"></span>Insatt</li></ul>'));
  const rader = [...ruta.matchAll(/<tr><td>(.*?)<\/td><\/tr>/g)].map((traff) => traff[1].split('</td><td>'));
  assert.deepEqual(rader, plan.points.slice(1).map(({ year, paidOre, valueOre }) =>
    [String(year), formatSek(paidOre), formatSek(valueOre - paidOre), formatSek(valueOre)]));
  assert.deepEqual([...ruta.matchAll(/<th scope="col">(.*?)<\/th>/g)].map((traff) => traff[1]), ['År', 'Insatt', 'Avkastning', 'Totalt']);
});

test('(AR11) varje artikel har sin ansvarstext en gång, efter vilka block den har', async () => {
  const template = await readTemplate();
  const raknar = 'Beräkningarna är förenklade och inte finansiell rådgivning.';
  const allman = 'Artikeln är allmän information och inte finansiell rådgivning.';
  const knapp = '::: knapp\ntext: Testa\nhref: /app\n:::';
  const valuta = '::: valutaraknare\ncurrency: EUR\n:::';
  for (const [text, vantad, skript] of [
    ['Text.', allman, false], [knapp, allman, false], [valuta, raknar, true], [`::: kurs\ncurrency: EUR\n:::\n\n${valuta}`, raknar, true],
    ['::: rantaraknare\n:::', raknar, true], ['::: rantaexempel\nstart: 1\nmonthly: 1\nrate: 1\nyears: 1\n:::', raknar, false]
  ]) {
    const html = renderArticlePage(template, provartikel('prov', kalla({}, text)), { rate: null, today: PROVDAG });
    assert.deepEqual([...html.matchAll(/<p class="artikel-ansvar">(.*?)<\/p>/g)].map((traff) => traff[1]), [vantad], text);
    assert.equal(html.split(/inte finansiell rådgivning/).length - 1, 1, text);
    assert.equal(html.includes('<script type="module" src="/artikel.js"></script>'), skript, text);
    assert.doesNotThrow(() => renderPage(html, B, '2026'), text);
  }
  assert.equal(renderArticleList(template, []).includes('artikel-ansvar'), false);
});
