import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

import { createArticleStore, insertArticles } from '../src/server/articles.js';
import { SESSION_COOKIE_NAME } from '../src/server/auth.js';
import { CALCULATOR_PATHS } from '../src/server/calculators.js';
import { createChecklistStore } from '../src/server/checklists.js';
import { DatabaseError, closeDatabase, exec, getDatabase, openDatabase, readRows } from '../src/server/db.js';
import { createGlossaryStore } from '../src/server/glossary.js';
import { insertNewsletter } from '../src/server/newsletter-pages.js';
import { insertMailTexts } from '../src/server/mail-texts.js';
import { MAILING_KEY_WARNING } from '../src/server/mailing-job.js';
import {
  getCoreDir,
  getImageDir,
  getWebDir
} from '../src/server/paths.js';
import { INDEXED_PATHS } from '../src/server/seo.js';
import {
  ServerStartError,
  asStartError,
  createRequestHandler,
  createServer,
  isDirectRun,
  resolvePort,
  start
} from '../src/server/server.js';
import { etagOf } from '../src/server/respond.js';
import { createTipStore, insertTip } from '../src/server/tips.js';
import { visits } from '../src/server/visits.js';
import { TOMMA_LAGER, provkatalog } from './helpers/innehall.js';
import { PUBLIC_PAGES } from './helpers/sidor.js';
import { assertUnknown } from './helpers/saknas.js';

const HOST = '127.0.0.1';

const HTML_TYPE = 'text/html; charset=utf-8';
const CSS_TYPE = 'text/css; charset=utf-8';
const JS_TYPE = 'text/javascript; charset=utf-8';
const JSON_TYPE = 'application/json; charset=utf-8';
const PNG_TYPE = 'image/png';
const WEBP_TYPE = 'image/webp';
const SVG_TYPE = 'image/svg+xml';

function rawRequest(port, rawPath, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: HOST, port, method, path: rawPath, agent: false, headers },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => {
          chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

// Miljöregeln i ARKITEKTUR.md del 11, (SEO10): databasen i minnet, och APP_URL,
// NODE_ENV, DATABASE_URL, HOST och PORT borttagna, så att basadressen blir
// http://127.0.0.1:<port> ur anropets Host och skalets HOST och PORT inte läses.
// Allt läggs tillbaka i en enda t.after.
const TEMP_ENV = Object.freeze({
  HEMOCHEKONOMI_DB_FILE: ':memory:',
  APP_URL: undefined,
  NODE_ENV: undefined,
  DATABASE_URL: undefined,
  HOST: undefined,
  PORT: undefined,
  MAILING_JOB_KEY: undefined
});

function setEnvValues(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

// Bokför tillståndet och inte anropet: ögonblicksbilden tas när inget anrop är
// aktivt, och miljön läggs tillbaka när det sista anropets t.after har körts. Så
// blir slutläget läget före testet, också när ett test anropar flera gånger eller
// gör ett anrop i ett underordnat t.test (ARKITEKTUR.md del 11, (SEO10)).
let tempEnvDepth = 0;
let tempEnvPrevious = null;

function useTempDataFile(t, values = {}) {
  for (const name of Object.keys(values)) {
    if (!Object.hasOwn(TEMP_ENV, name)) {
      throw new Error(`useTempDataFile känner inte variabeln ${name}; lägg till den i TEMP_ENV.`);
    }
  }
  if (tempEnvDepth === 0) {
    tempEnvPrevious = {};
    for (const name of Object.keys(TEMP_ENV)) {
      tempEnvPrevious[name] = process.env[name];
    }
  }
  tempEnvDepth += 1;
  setEnvValues({ ...TEMP_ENV, ...values });
  void closeDatabase();
  t.after(async () => {
    if (--tempEnvDepth === 0) {
      await closeDatabase();
      setEnvValues(tempEnvPrevious);
    }
  });
  return Promise.resolve(':memory:');
}

let appUrlForeFlerAnrop;

test('useTempDataFile återställer miljön efter flera anrop i samma test', async (t) => {
  appUrlForeFlerAnrop = process.env.APP_URL;
  process.env.APP_URL = 'https://forut.test';
  await useTempDataFile(t);
  await useTempDataFile(t);
  await t.test('barn', async (t2) => {
    await useTempDataFile(t2);
  });
  assert.equal(process.env.APP_URL, undefined, 'barnets återställning kördes innan föräldern var klar');
  assert.throws(
    () => useTempDataFile(t, { FINNS_INTE: '1' }),
    { message: 'useTempDataFile känner inte variabeln FINNS_INTE; lägg till den i TEMP_ENV.' }
  );
});

test('useTempDataFile lämnade tillbaka miljön som den var', () => {
  const efter = process.env.APP_URL;
  if (appUrlForeFlerAnrop === undefined) {
    delete process.env.APP_URL;
  } else {
    process.env.APP_URL = appUrlForeFlerAnrop;
  }
  assert.equal(efter, 'https://forut.test');
});

async function useServer(t, handler) {
  const filePath = await useTempDataFile(t);
  const server = createServer(handler);
  t.after(() => closeServer(server));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  const address = server.address();
  assert.equal(address.address, HOST);
  assert.equal(typeof address.port, 'number');
  assert.notEqual(address.port, 0);
  return { port: address.port, filePath };
}

// ARKITEKTUR.md, "Paket 5.8", (SU8). Nycklarna är påhittade.
test('(SU8) /integritet har texterna om mejlen bara med en giltig nyckel, och nyckeln syns inte', async (t) => {
  const { port } = await useServer(t);
  const key = 'k'.repeat(43);
  for (const [value, mailings] of [[undefined, false], [key.slice(1), false], [key, true]]) {
    setEnvValues({ MAILING_JOB_KEY: value });
    await assertPageServed(port, '/integritet', path.join(getWebDir(), 'integritet.html'), { mailings });
    const body = (await rawRequest(port, '/integritet')).body.toString('utf8');
    assert.equal(body.includes('månadsrapporter'), mailings, String(value));
    assert.equal(body.includes('utskick:') || body.includes(key.slice(1)), false);
  }
});

test('(SU2) en nyckel med fel form ger en varning utan värdet vid starten, och servern startar', async (t) => {
  const lines = [];
  t.mock.method(console, 'error', (line) => lines.push(line));
  t.mock.method(console, 'log', () => undefined);
  await useTempDataFile(t);
  for (const [value, expected] of [[undefined, []], ['', []], ['k'.repeat(43), []], ['hemlig-men-kort', [MAILING_KEY_WARNING]]]) {
    lines.length = 0;
    setEnvValues({ MAILING_JOB_KEY: value });
    const server = await start(0, HOST);
    await closeServer(server);
    assert.deepEqual(lines, expected, String(value));
  }
});

async function assertStaticNotFound(port, rawPath) {
  const res = await rawRequest(port, rawPath);
  assertUnknown(res, rawPath);
}

// En sida som går genom renderPage: det väntade svaret är filen med
// {{BASE_URL}} utbytt mot den basadress servern ska ha räknat ut, och med
// {{YEAR}} utbytt mot fyra siffror. (FOT3) i ARKITEKTUR.md del 12: testet läser
// ingen klocka, så året jämförs bara mot sin form; värdet prövas av (FOT2).
async function assertPageServed(port, rawPath, filePath, { mailings = false } = {}) {
  const res = await rawRequest(port, rawPath);
  const body = res.body.toString('utf8');
  // Månaden läses ur svaret, av samma skäl som året. Rätt månad prövas av (E8-12).
  const tips = await createTipStore().read();
  const manad = tips.find(({ title }) => body.includes(`<h3>${title}</h3>`))?.slug;
  const source = await fs.readFile(filePath, 'utf8');
  const text = insertArticles(rawPath === '/integritet' ? insertMailTexts(source, mailings) : source, await createArticleStore().read());
  const delar = insertNewsletter(insertTip(text, tips, `2026-${manad}-01`), false)
    .split('{{BASE_URL}}').join(`http://127.0.0.1:${port}`)
    .split('{{YEAR}}');
  assert.equal(delar.length, 2, `${filePath} har inte {{YEAR}} exakt en gång`);
  const [forsta, andra] = delar;
  assert.equal(res.status, 200, rawPath);
  assert.equal(res.headers['content-type'], HTML_TYPE, rawPath);
  assert.equal(
    res.headers['content-length'],
    String(Buffer.byteLength(forsta) + Buffer.byteLength('0000') + Buffer.byteLength(andra)),
    rawPath
  );
  assert.equal(body.includes('{{'), false, `${rawPath} innehåller {{`);
  assert.equal(body.startsWith(forsta), true, `${rawPath} levererade inte ${filePath} med basadressen insatt (före året)`);
  assert.equal(body.endsWith(andra), true, `${rawPath} levererade inte ${filePath} med basadressen insatt (efter året)`);
  const ar = body.slice(forsta.length, body.length - andra.length);
  assert.match(ar, /^[0-9]{4}$/, `${rawPath}: året är ${JSON.stringify(ar)}`);
}

async function assertFileServed(port, rawPath, filePath, type) {
  const expected = await fs.readFile(filePath);
  const res = await rawRequest(port, rawPath);
  assert.equal(res.status, 200, rawPath);
  assert.equal(res.headers['content-type'], type, rawPath);
  assert.equal(res.headers['content-length'], String(expected.length), rawPath);
  assert.equal(res.body.length, expected.length, rawPath);
  assert.equal(res.body.equals(expected), true, `${rawPath} levererade inte innehållet i ${filePath}`);
}

test('varje rad i STATIC_ROUTES ger 200 med exakt den Content-Type tabellen anger', async (t) => {
  const { port } = await useServer(t);
  await assertFileServed(port, '/app', path.join(getWebDir(), 'index.html'), HTML_TYPE);
  await assertFileServed(port, '/landning.css', path.join(getWebDir(), 'landning.css'), CSS_TYPE);
  await assertFileServed(port, '/tema.css', path.join(getWebDir(), 'tema.css'), CSS_TYPE);
  await assertFileServed(port, '/style.css', path.join(getWebDir(), 'style.css'), CSS_TYPE);
  await assertFileServed(port, '/app.js', path.join(getWebDir(), 'app.js'), JS_TYPE);
  await assertFileServed(port, '/ikoner.js', path.join(getWebDir(), 'ikoner.js'), JS_TYPE);
  await assertFileServed(port, '/raknare.js', path.join(getWebDir(), 'raknare.js'), JS_TYPE);
  await assertFileServed(port, '/rakna.js', path.join(getWebDir(), 'rakna.js'), JS_TYPE);
  await assertFileServed(port, '/avtal.js', path.join(getWebDir(), 'avtal.js'), JS_TYPE);
  await assertFileServed(port, '/import.js', path.join(getWebDir(), 'import.js'), JS_TYPE);
  await assertFileServed(port, '/jamforelse.js', path.join(getWebDir(), 'jamforelse.js'), JS_TYPE);
  await assertFileServed(port, '/kalender.js', path.join(getWebDir(), 'kalender.js'), JS_TYPE);
  await assertFileServed(port, '/partner.js', path.join(getWebDir(), 'partner.js'), JS_TYPE);
  await assertFileServed(port, '/recension.js', path.join(getWebDir(), 'recension.js'), JS_TYPE);
  await assertFileServed(port, '/gemensamt.js', path.join(getWebDir(), 'gemensamt.js'), JS_TYPE);
  await assertFileServed(port, '/artikel.js', path.join(getWebDir(), 'artikel.js'), JS_TYPE);
  await assertFileServed(port, '/raknesida.js', path.join(getWebDir(), 'raknesida.js'), JS_TYPE);
  await assertFileServed(port, '/rakneregler.js', path.join(getWebDir(), 'rakneregler.js'), JS_TYPE);
  await assertFileServed(port, '/sw.js', path.join(getWebDir(), 'sw.js'), JS_TYPE);
  await assertFileServed(port, '/app.webmanifest', path.join(getWebDir(), 'app.webmanifest'), 'application/manifest+json; charset=utf-8');
  await assertFileServed(port, '/offline.html', path.join(getWebDir(), 'offline.html'), HTML_TYPE);
  await assertFileServed(port, '/offline.css', path.join(getWebDir(), 'offline.css'), CSS_TYPE);
  // ARKITEKTUR.md del 12, (FOT11): varje publik sida.
  for (const [file, sokvag] of PUBLIC_PAGES) {
    await assertPageServed(port, sokvag, path.join(getWebDir(), file));
  }
  await assertFileServed(port, '/core/entry.js', path.join(getCoreDir(), 'entry.js'), JS_TYPE);
});

test('/ ger landningssidan och /app ger appen, och de är inte samma fil', async (t) => {
  const { port } = await useServer(t);
  const landning = await rawRequest(port, '/');
  const app = await rawRequest(port, '/app');
  assert.equal(landning.status, 200);
  assert.equal(app.status, 200);
  assert.notEqual(landning.body.length, app.body.length);
  assert.equal(landning.body.equals(app.body), false);

  const landningstext = landning.body.toString('utf8');
  const apptext = app.body.toString('utf8');
  assert.equal(landningstext.includes('Full koll på hushållets månadsbudget på ett ställe'), true);
  assert.equal(landningstext.includes('/landning.css'), true);
  assert.equal(apptext.includes('/app.js'), true);
  assert.equal(apptext.includes('id="login-view"'), true);
  assert.equal(landningstext.includes('/app.js'), false);
  assert.equal(apptext.includes('/landning.css'), false);
});

test('(H6) bilderna under /bilder/ ger 200 med sin egen Content-Type', async (t) => {
  const { port } = await useServer(t);
  await assertFileServed(
    port,
    '/bilder/hem-ekonomi-logga.svg',
    path.join(getImageDir(), 'hem-ekonomi-logga.svg'),
    SVG_TYPE
  );
  await assertFileServed(port, '/bilder/hero.png', path.join(getImageDir(), 'hero.png'), PNG_TYPE);
  await assertFileServed(port, '/bilder/hero.webp', path.join(getImageDir(), 'hero.webp'), WEBP_TYPE);
});

test('(H9) landning.css pekar ut typsnittet och hero-bilden, och adresserna ger filerna', async (t) => {
  const css = await fs.readFile(path.join(getWebDir(), 'landning.css'), 'utf8');
  const urls = [...css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi)].map((match) => match[2]);
  assert.deepEqual(urls, ['typsnitt/plus-jakarta-sans.woff2', 'bilder/hero.webp'], `landning.css har url(): ${urls.join(', ')}`);
  assert.equal(/image-set\s*\(/i.test(css), false, 'landning.css innehåller image-set(');
  const pathnames = urls.map((url) => new URL(url, 'http://127.0.0.1/landning.css').pathname);
  assert.deepEqual(pathnames, ['/typsnitt/plus-jakarta-sans.woff2', '/bilder/hero.webp']);
  const { port } = await useServer(t);
  await assertFileServed(port, pathnames[0], path.join(getWebDir(), 'typsnitt', 'plus-jakarta-sans.woff2'), 'font/woff2');
  await assertFileServed(port, pathnames[1], path.join(getImageDir(), 'hero.webp'), WEBP_TYPE);
});

test('(H7) src/web/bilder har exakt loggorna, hero-bilden i två format, skärmbilderna, delningsbilderna och appens tre ikoner, och varje bild levereras under /bilder/ med sitt eget innehåll', async (t) => {
  const imageDir = getImageDir();
  const names = (await fs.readdir(imageDir)).sort();
  assert.deepEqual(names, [
    'app-192.png',
    'app-512-maskbar.png',
    'app-512.png',
    'app-kategorier.webp',
    'app-manad.webp',
    'app-rakna.webp',
    ...[
      'artiklar', 'bilkostnad', 'bolan', 'checklistor', 'csn', 'elkostnad', 'lan', 'lon-efter-skatt', 'ordlista', 'rakna', 'raknare', 'ranta-pa-ranta',
      'rot-och-rut', 'valuta'
    ].map((name) => `delning-${name}.png`),
    'hem-ekonomi-ikon.svg',
    'hem-ekonomi-logga-vit.svg',
    'hem-ekonomi-logga.svg',
    'hero.png',
    'hero.webp'
  ]);
  const { port } = await useServer(t);
  for (const name of names) {
    const type = { svg: SVG_TYPE, png: PNG_TYPE, webp: WEBP_TYPE }[name.split('.')[1]];
    await assertFileServed(port, `/bilder/${name}`, path.join(imageDir, name), type);
  }
});

test('sökvägsfiltret för /bilder/: en sökväg ut ur bildkatalogen ger 404', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of [
    '/bilder/../index.html',
    '/bilder/..%2findex.html',
    '/bilder/../../package.json',
    '/bilder/%2e%2e/index.html',
    '/bilder/..%2Fserver%2Fpaths.js',
    '/bilder/under/hero.png',
    '/bilder/Hero.png',
    '/bilder/HERO.PNG',
    '/bilder/hero.png%00.png',
    '/bilder/hero.png.',
    '/bilder/hero.png::$DATA',
    '/bilder/hero.txt',
    '/bilder/hero.js',
    '/bilder/finns-inte.png',
    '/bilder/finns-inte.svg',
    '/bilder/hero.PNG',
    '/bilder/HERO.png',
    '/bilder/hero.WEBP',
    '/bilder/hem-ekonomi-ikon.SVG',
    '/bilder/HEM-EKONOMI-IKON.svg',
    '/bilder/',
    '/bilder'
  ]) {
    await assertStaticNotFound(port, rawPath);
  }
  await assertFileServed(port, '/bilder/hero.png', path.join(getImageDir(), 'hero.png'), PNG_TYPE);
});

test('en sökväg utanför /bilder/ ger 404 även när dess svans är ett bildfilnamn', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of ['/bilden/hero.png', '/xxxxxxxhero.png', '/bilder2/hero.png']) {
    await assertStaticNotFound(port, rawPath);
  }
  await assertFileServed(port, '/bilder/hero.png', path.join(getImageDir(), 'hero.png'), PNG_TYPE);
});

test('varje modul i src/core levereras under /core/ med sitt eget innehåll', async (t) => {
  const coreDir = getCoreDir();
  // Talen för den avstängda jämförelsen prövas i (JF7).
  const names = (await fs.readdir(coreDir)).filter((name) => name.endsWith('.js') && name !== 'consumer-costs.js').sort();
  assert.ok(names.length >= 4, `förväntade minst fyra moduler i ${coreDir}, fick ${names.join(', ')}`);
  const { port } = await useServer(t);
  for (const name of names) {
    await assertFileServed(port, `/core/${name}`, path.join(coreDir, name), JS_TYPE);
  }
});

// (JF7) ARKITEKTUR.md, "Etapp 6.5".
test('(JF7) talen för jämförelsen ger 404 så länge den är avstängd, och filen när den är på', async (t) => {
  const { port } = await useServer(t);
  await assertStaticNotFound(port, '/core/consumer-costs.js');
  await assertFileServed(port, '/core/comparison-visible.js', path.join(getCoreDir(), 'comparison-visible.js'), JS_TYPE);

  const server = createServer(createRequestHandler(undefined, { comparisonVisible: true }));
  t.after(() => closeServer(server));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  await assertFileServed(server.address().port, '/core/consumer-costs.js', path.join(getCoreDir(), 'consumer-costs.js'), JS_TYPE);
});

// (IN5) ARKITEKTUR.md, "Etapp 6.2".
test('(IN5) manifestet har appens namn, temats färger och ikoner i den storlek det anger, och appen pekar ut det', async (t) => {
  const { port } = await useServer(t);
  const { icons, ...manifest } = JSON.parse((await rawRequest(port, '/app.webmanifest')).body.toString('utf8'));
  const bakgrund = /--bakgrund:\s*(#[0-9a-f]{6});/.exec(await fs.readFile(path.join(getWebDir(), 'tema.css'), 'utf8'))[1];
  assert.deepEqual(manifest, {
    name: 'Hem och Ekonomi', short_name: 'Ekonomi', lang: 'sv', id: '/app', start_url: '/app', scope: '/', display: 'standalone',
    background_color: bakgrund, theme_color: bakgrund
  });
  assert.deepEqual(icons.map(({ src, purpose }) => [src, purpose]), [
    ['/bilder/app-192.png', undefined], ['/bilder/app-512.png', undefined], ['/bilder/app-512-maskbar.png', 'maskable']
  ]);
  for (const { src, sizes, type } of icons) {
    const res = await rawRequest(port, src);
    assert.deepEqual([res.status, res.headers['content-type'], type], [200, PNG_TYPE, PNG_TYPE], src);
    assert.equal(`${res.body.readUInt32BE(16)}x${res.body.readUInt32BE(20)}`, sizes, src);
  }
  const app = (await rawRequest(port, '/app')).body.toString('utf8');
  assert.equal(app.split('<link rel="manifest" href="/app.webmanifest" />').length, 2);
  assert.equal(app.split('<link rel="apple-touch-icon" href="/bilder/app-512-maskbar.png" />').length, 2);
  for (const [, sokvag] of PUBLIC_PAGES) {
    assert.equal((await rawRequest(port, sokvag)).body.includes('app.webmanifest'), false, sokvag);
  }
});

test('(IN4) offline-sidan har texten och länken men inget skript, och bara stilmallarna som sw.js sparar', async () => {
  const html = (await fs.readFile(path.join(getWebDir(), 'offline.html'), 'utf8')).replaceAll('\r\n', '\n');
  for (const del of [
    '<title>Ingen anslutning | Hem och Ekonomi</title>', '<h1>Du är inte ansluten</h1>',
    '<p>Appen behöver internet för att visa din budget. Inget av det du har lagt in sparas på enheten.</p>',
    '<p><a href="/app">Försök igen</a></p>'
  ]) {
    assert.equal(html.split(del).length, 2, del);
  }
  assert.deepEqual([...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((match) => match[1]), ['/bilder/hem-ekonomi-ikon.svg', '/tema.css', '/offline.css', '/app']);
  assert.equal(html.split('<link rel="icon" href="/bilder/hem-ekonomi-ikon.svg" type="image/svg+xml" />').length, 2);
  assert.equal(/<script|\son[a-z]+\s*=|style/i.test(html.replaceAll('rel="stylesheet"', '')), false);
});

test('en okänd statisk sökväg ger 404, med sidan för en sidadress och utan kropp för en fil', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of [
    '/finns-inte',
    '/index.html',
    '/web/index.html',
    '/style.css.map',
    '/APP.JS',
    '/favicon.ico',
    '/core',
    '/core/',
    '/landning.html',
    '/tema.css.map',
    '/App',
    '/offline',
    '/manifest.json',
    '/app/',
    '/app/index.html'
  ]) {
    await assertStaticNotFound(port, rawPath);
  }
});

test('GET /api/finns-inte ger 404 med JSON-kroppen medan GET /finns-inte ger 404 med sidan', async (t) => {
  const { port } = await useServer(t);
  const res = await rawRequest(port, '/api/finns-inte');
  assert.equal(res.status, 404);
  assert.equal(res.headers['content-type'], JSON_TYPE);
  assert.deepEqual(JSON.parse(res.body.toString('utf8')), { error: 'Okänd adress.' });
  await assertStaticNotFound(port, '/finns-inte');
});

test('GET /api/mig hanteras av api.js och inte av den statiska vägen', async (t) => {
  const { port } = await useServer(t);
  const res = await rawRequest(port, '/api/mig');
  assert.equal(res.status, 401);
  assert.equal(res.headers['content-type'], JSON_TYPE);
  assert.deepEqual(JSON.parse(res.body.toString('utf8')), { error: 'Du är inte inloggad.' });
});

test('GET /healthz svarar 200 ok för värdtjänstens hälsokontroll', async (t) => {
  const { port } = await useServer(t);
  const res = await rawRequest(port, '/healthz');
  assert.equal(res.status, 200);
  assert.equal(res.body.toString('utf8'), 'ok');
});

// ARKITEKTUR.md, "Etapp 1", (SK1).
const EMBED_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors *";
const PAGE_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const WORKER_POLICY = "default-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const DEFAULT_POLICY = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const IMAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

test('(SK1) varje svar bär säkerhetshuvudena ordagrant', async (t) => {
  await useTempDataFile(t);
  const pages = createRequestHandler();
  const server = createServer((req, res) => (req.url === '/kastar' ? Promise.reject(new Error('trasig')) : pages(req, res)));
  t.after(() => closeServer(server));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  const { port } = server.address();
  t.mock.method(console, 'error', () => {});
  const articles = (await createArticleStore().read()).filter((article) => !article.draft);
  assert.equal(articles.length > 0, true);
  for (const [väg, status, policy, method] of [
    ['/', 200, PAGE_POLICY],
    ['/app', 200, PAGE_POLICY],
    ['/raknare', 200, PAGE_POLICY],
    ['/rakna', 200, PAGE_POLICY],
    ['/rakna/lan', 200, PAGE_POLICY],
    ['/badda-in/lan', 200, EMBED_POLICY],
    ['/artiklar', 200, PAGE_POLICY],
    [`/artiklar/${articles[0].slug}`, 200, PAGE_POLICY],
    [`/artiklar/${articles[0].image}`, 200, IMAGE_POLICY],
    ['/app.js', 200, DEFAULT_POLICY],
    ['/offline.html', 200, PAGE_POLICY],
    ['/sw.js', 200, WORKER_POLICY],
    ['/app.webmanifest', 200, DEFAULT_POLICY],
    ['/offline.css', 200, DEFAULT_POLICY],
    ['/bilder/hero.png', 200, DEFAULT_POLICY],
    ['/api/mig', 401, DEFAULT_POLICY],
    ['/healthz', 200, DEFAULT_POLICY],
    ['/finns-inte', 404, PAGE_POLICY],
    ['/finns-inte.js', 404, DEFAULT_POLICY],
    ['/api/auth/logga-in', 400, DEFAULT_POLICY, 'POST'],
    ['/kastar', 500, DEFAULT_POLICY]
  ]) {
    const res = await rawRequest(port, väg, method);
    assert.equal(res.status, status, väg);
    assert.equal(res.headers['content-security-policy'], policy, väg);
    assert.equal(
      res.headers['permissions-policy'],
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()',
      väg
    );
    assert.equal(res.headers['x-content-type-options'], 'nosniff', väg);
    assert.equal(res.headers['x-frame-options'], policy === EMBED_POLICY ? undefined : 'DENY', väg);
    assert.equal(res.headers['referrer-policy'], 'same-origin', väg);
  }
});

test('(E7-7) ingen annan sida än de inbäddade räknarna får visas i en ram', async (t) => {
  const { port } = await useServer(t);
  const { slug } = await publishedArticle();
  for (const väg of [
    ...INDEXED_PATHS, '/app', ...CALCULATOR_PATHS, '/artiklar', `/artiklar/${slug}`, '/app.js', '/sitemap.xml', '/api/mig', '/finns-inte'
  ]) {
    const { headers } = await rawRequest(port, väg);
    assert.equal(headers['x-frame-options'], 'DENY', väg);
    assert.match(headers['content-security-policy'], /; frame-ancestors 'none'$/, väg);
  }
});

// ARKITEKTUR.md, "Etapp 2, paket 2.2", (E2-1), (E2-4) och (E2-6).
test('(E2-1) typsnittet och dess licens levereras byte för byte, och ingen katalog öppnas', async (t) => {
  const { port } = await useServer(t);
  const fontDir = path.join(getWebDir(), 'typsnitt');
  await assertFileServed(port, '/typsnitt/plus-jakarta-sans.woff2', path.join(fontDir, 'plus-jakarta-sans.woff2'), 'font/woff2');
  await assertFileServed(port, '/typsnitt/OFL.txt', path.join(fontDir, 'OFL.txt'), 'text/plain; charset=utf-8');
  assert.equal((await rawRequest(port, '/typsnitt/plus-jakarta-sans.woff2')).body.toString('latin1', 0, 4), 'wOF2');
  assert.equal(
    (await rawRequest(port, '/typsnitt/OFL.txt')).body.toString('utf8').split(/\r?\n/)[0],
    'Copyright 2020 The Plus Jakarta Sans Project Authors (https://github.com/tokotype/PlusJakartaSans)'
  );
  for (const rawPath of ['/typsnitt', '/typsnitt/', '/typsnitt/x.woff2', '/typsnitt/OFL.TXT', '/typsnitt/../app.js.map']) {
    await assertStaticNotFound(port, rawPath);
  }
});

async function publishedArticle() {
  const article = (await createArticleStore().read()).find(({ draft }) => !draft);
  assert.notEqual(article, undefined, 'ingen publicerad artikel');
  return article;
}

test('(E2-4) filer och sidor har no-cache och ETag, robots och sitemap max-age, och allt annat no-store', async (t) => {
  await useTempDataFile(t);
  const pages = createRequestHandler();
  const server = createServer((req, res) => (req.url === '/kastar' ? Promise.reject(new Error('trasig')) : pages(req, res)));
  t.after(() => closeServer(server));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  const { port } = server.address();
  t.mock.method(console, 'error', () => {});
  const { slug, image } = await publishedArticle();
  const compressed = (type) => /^text\/(html|css|javascript)|^image\/svg/.test(type);
  for (const väg of [
    '/', '/raknare', '/style.css', '/app.js', '/sw.js', '/app.webmanifest', '/offline.html', '/offline.css', '/typsnitt/plus-jakarta-sans.woff2', '/typsnitt/OFL.txt', '/core/entry.js',
    '/bilder/hero.webp', '/bilder/hem-ekonomi-logga.svg', '/artiklar', `/artiklar/${slug}`, `/artiklar/${image}`,
    '/raknesida.js', '/rakneregler.js', ...CALCULATOR_PATHS
  ]) {
    const [first, second] = [await rawRequest(port, väg), await rawRequest(port, väg)];
    assert.equal(first.status, 200, väg);
    assert.equal(first.headers['cache-control'], 'no-cache', väg);
    assert.match(first.headers.etag, /^W\/"[A-Za-z0-9_-]{43}"$/, väg);
    assert.equal(second.headers.etag, first.headers.etag, väg);
    assert.equal(first.headers.vary, compressed(first.headers['content-type']) ? 'Accept-Encoding' : undefined, väg);
  }
  for (const väg of ['/robots.txt', '/sitemap.xml']) {
    const res = await rawRequest(port, väg, 'GET', { 'Accept-Encoding': 'br, gzip' });
    assert.deepEqual(
      [res.status, res.headers['cache-control'], res.headers.etag, res.headers['content-encoding']],
      [200, 'public, max-age=3600', undefined, undefined],
      väg
    );
  }
  const assertNoStore = async (väg, status, method = 'GET', headers = {}) => {
    const res = await rawRequest(port, väg, method, { 'Accept-Encoding': 'br, gzip', ...headers });
    assert.equal(res.status, status, väg);
    assert.deepEqual([res.headers['cache-control'], res.headers.etag, res.headers['content-encoding']], ['no-store', undefined, undefined], väg);
  };
  await assertNoStore('/healthz', 200);
  await assertNoStore('/api/mig', 401);
  await assertNoStore('/api/auth/logga-in', 400, 'POST');
  await assertNoStore('/api/finns-inte', 404);
  await assertNoStore('http://[v1.x]/', 400);
  await assertNoStore('/finns-inte', 404);
  await assertNoStore('/artiklar/finns-inte', 404);
  await assertNoStore('/kastar', 500);
  setEnvValues({ NODE_ENV: 'production', APP_URL: 'https://exempel.test' });
  await assertNoStore('/app', 308, 'GET', { Host: 'hemochekonomi.onrender.com' });
});

test('(E2-4) If-None-Match ger 304 utan kropp för GET och HEAD, med samma huvuden som 200', async (t) => {
  const { port } = await useServer(t);
  const { slug } = await publishedArticle();
  for (const väg of ['/', '/raknare', `/artiklar/${slug}`, '/style.css', ...CALCULATOR_PATHS]) {
    const full = await rawRequest(port, väg, 'GET', { 'Accept-Encoding': 'br' });
    const { etag } = full.headers;
    for (const method of ['GET', 'HEAD']) {
      const res = await rawRequest(port, väg, method, { 'If-None-Match': etag, 'Accept-Encoding': 'br' });
      assert.equal(res.status, 304, `${method} ${väg}`);
      assert.equal(res.body.length, 0, `${method} ${väg}`);
      for (const name of ['etag', 'content-security-policy', 'x-robots-tag', 'vary', 'cache-control']) {
        assert.equal(res.headers[name], full.headers[name], `${method} ${väg}: ${name}`);
      }
      assert.equal(res.headers['content-encoding'], undefined, `${method} ${väg}`);
    }
    assert.equal((await rawRequest(port, väg, 'GET', { 'If-None-Match': 'W/"annat"' })).status, 200, väg);
    assert.equal((await rawRequest(port, väg, 'POST', { 'If-None-Match': etag })).status, 200, `POST ${väg}`);
  }
  assert.equal((await rawRequest(port, '/app')).headers['x-robots-tag'], 'noindex');
  const head = await rawRequest(port, '/style.css', 'HEAD');
  assert.deepEqual([head.status, head.body.length], [200, 0]);
});

test('(E2-4) en sida med ett kontos uppgifter sparas inte, inte heller i bakåtcachen', async (t) => {
  const { port } = await useServer(t);
  const session = { Cookie: `annat=1; ${SESSION_COOKIE_NAME}=vad-som-helst` };
  for (const [väg, fil, headers] of [['/app', 'index.html', {}], ['/app', 'index.html', session], ['/app?registrera', 'index.html', {}], ['/raknare', null, session],
    ['/raknare', null, { Cookie: `${SESSION_COOKIE_NAME}=` }]]) {
    const res = await rawRequest(port, väg, 'GET', headers);
    assert.deepEqual([res.status, res.headers['cache-control'], res.headers.etag, res.headers.vary], [200, 'no-store', undefined, 'Accept-Encoding'], väg);
    assert.equal(res.headers['content-security-policy'], PAGE_POLICY, väg);
    // Webbläsaren kan ha en sida kvar från innan: den får aldrig ett 304.
    const igen = await rawRequest(port, väg, 'GET', { ...headers, 'If-None-Match': `*, ${etagOf(res.body)}` });
    assert.equal(igen.status, 200, väg);
    if (fil !== null) {
      assert.equal(res.body.equals(await fs.readFile(path.join(getWebDir(), fil))), true, väg);
    }
  }
  for (const väg of ['/raknare', '/app.js', '/style.css']) {
    const headers = väg === '/raknare' ? { Cookie: `x${SESSION_COOKIE_NAME}=1` } : session;
    assert.equal((await rawRequest(port, väg, 'GET', headers)).headers['cache-control'], 'no-cache', väg);
  }
});

test('(E2-4) lönesidan får en ny ETag när årtalet byter innehållet, och den gamla ger då 200', async (t) => {
  let today = '2027-06-01';
  const { port } = await useServer(t, createRequestHandler(() => today));
  const wage = '/rakna/lon-efter-skatt';
  const { etag } = (await rawRequest(port, wage)).headers;
  today = '2027-12-31';
  assert.equal((await rawRequest(port, wage, 'GET', { 'If-None-Match': etag })).status, 304, 'samma år');
  today = '2028-01-01';
  const res = await rawRequest(port, wage, 'GET', { 'If-None-Match': etag });
  assert.equal(res.status, 200);
  assert.notEqual(res.headers.etag, etag);
});

test('(E2-6) br och gzip ger samma innehåll med rätt längd, och bara text och SVG komprimeras', async (t) => {
  const { port } = await useServer(t);
  const { slug } = await publishedArticle();
  for (const väg of ['/', '/style.css', '/app.js', '/bilder/hem-ekonomi-logga.svg', `/artiklar/${slug}`, '/raknesida.js', '/rakneregler.js', ...CALCULATOR_PATHS]) {
    const plain = await rawRequest(port, väg);
    assert.equal(plain.headers['content-encoding'], undefined, väg);
    assert.equal(plain.headers['content-length'], String(plain.body.length), väg);
    for (const [encoding, unpack] of [['br', brotliDecompressSync], ['gzip', gunzipSync]]) {
      const res = await rawRequest(port, väg, 'GET', { 'Accept-Encoding': encoding });
      assert.equal(res.headers['content-encoding'], encoding, väg);
      assert.equal(res.headers['content-length'], String(res.body.length), `${encoding} ${väg}`);
      assert.equal(res.headers.vary, 'Accept-Encoding', väg);
      assert.equal(res.headers.etag, plain.headers.etag, väg);
      assert.equal(res.body.length < plain.body.length, true, `${encoding} ${väg}`);
      assert.equal(unpack(res.body).equals(plain.body), true, `${encoding} ${väg}`);
      const head = await rawRequest(port, väg, 'HEAD', { 'Accept-Encoding': encoding });
      assert.deepEqual(
        [head.headers['content-encoding'], head.headers['content-length'], head.body.length],
        [encoding, res.headers['content-length'], 0],
        `HEAD ${encoding} ${väg}`
      );
    }
  }
  for (const väg of ['/bilder/hero.png', '/bilder/hero.webp', '/typsnitt/plus-jakarta-sans.woff2', '/typsnitt/OFL.txt']) {
    const res = await rawRequest(port, väg, 'GET', { 'Accept-Encoding': 'br, gzip' });
    assert.deepEqual([res.status, res.headers['content-encoding'], res.headers.vary], [200, undefined, undefined], väg);
  }
});

test('sökvägsfiltret: de obligatoriska sonderna ger 404 utan kropp', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of [
    '/core/../server/paths.js',
    '/core/..%2fpaths.js',
    '/core/../../package.json',
    '/core/Entry.js',
    '/core/under/entry.js',
    '/core/entry.txt',
    '/core/%2e%2e/paths.js',
    '/core/..%2Fserver%2Fpaths.js',
    '/core/entry.js%00.js',
    '/core/entry.js.'
  ]) {
    await assertStaticNotFound(port, rawPath);
  }
});

test('ett versalt filnamn under /core/ ger 404 fastän filsystemet är skiftlägesokänsligt', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of ['/core/Entry.js', '/core/ENTRY.JS', '/core/entry.JS']) {
    await assertStaticNotFound(port, rawPath);
  }
  await assertFileServed(port, '/core/entry.js', path.join(getCoreDir(), 'entry.js'), JS_TYPE);
});

test('en sökväg utanför /core/ ger 404 även när dess svans är ett kärnfilnamn', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of ['/apps/entry.js', '/xxxxxentry.js', '/core2/entry.js']) {
    await assertStaticNotFound(port, rawPath);
  }
  await assertFileServed(port, '/core/entry.js', path.join(getCoreDir(), 'entry.js'), JS_TYPE);
});

test('ett filnamn som matchar mönstret men saknas på disk ger 404 utan kropp', async (t) => {
  const { port } = await useServer(t);
  for (const rawPath of ['/core/finns-inte.js', '/core/x-y-z9.js', '/core/a.js']) {
    await assertStaticNotFound(port, rawPath);
  }
});

test('start(0) lyssnar på 127.0.0.1 med en tilldelad port och svarar på /', async (t) => {
  await useTempDataFile(t);
  const server = await start(0);
  t.after(() => closeServer(server));
  const address = server.address();
  assert.equal(address.address, HOST);
  assert.equal(typeof address.port, 'number');
  assert.notEqual(address.port, 0);
  await assertPageServed(address.port, '/', path.join(getWebDir(), 'landning.html'));
});

async function probeFreePort() {
  const server = http.createServer();
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  const { port } = server.address();
  assert.equal(typeof port, 'number');
  assert.notEqual(port, 0);
  await new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
  return port;
}

const SERVER_URL = new URL('../src/server/server.js', import.meta.url).href;
const SERVER_PATH = fileURLToPath(SERVER_URL);

const CHILD_START_TIMEOUT_MS = 30000;

test('resolvePort: facittabellens sex rader, ett anrop per rad', () => {
  const beforePort = process.env.PORT;
  const rader = [
    { namn: 'osatt (undefined)', env: {}, vantat: 3000 },
    { namn: "''", env: { PORT: '' }, vantat: 3000 },
    { namn: "'   '", env: { PORT: '   ' }, vantat: 3000 },
    { namn: "'abc'", env: { PORT: 'abc' }, vantat: 3000 },
    { namn: "'0'", env: { PORT: '0' }, vantat: 3000 },
    { namn: "'8080'", env: { PORT: '8080' }, vantat: 8080 }
  ];
  for (const { namn, env, vantat } of rader) {
    assert.equal(resolvePort(env), vantat, `facittabellens rad PORT = ${namn}`);
  }
  assert.equal(process.env.PORT, beforePort, 'resolvePort ändrade process.env.PORT');
});

test('isDirectRun: serverns egen sökväg ger true, varje annan argv1 ger false', () => {
  assert.equal(isDirectRun(SERVER_PATH, SERVER_URL), true);
  const kringvag = `${path.dirname(SERVER_PATH)}${path.sep}..${path.sep}server${path.sep}server.js`;
  assert.notEqual(kringvag, SERVER_PATH);
  assert.equal(isDirectRun(kringvag, SERVER_URL), true);
  assert.equal(isDirectRun(fileURLToPath(import.meta.url), SERVER_URL), false);
  assert.equal(isDirectRun(path.join(path.dirname(SERVER_PATH), 'api.js'), SERVER_URL), false);
  assert.equal(isDirectRun(undefined, SERVER_URL), false);
});

test('start() utan argument lyssnar på den port PORT anger', async (t) => {
  const port = await probeFreePort();
  await useTempDataFile(t, { PORT: String(port) });
  assert.equal(resolvePort(), port);
  const server = await start();
  t.after(() => closeServer(server));
  const address = server.address();
  assert.equal(address.address, HOST);
  assert.equal(address.port, port, 'start() band en annan port än PORT angav');
  const res = await rawRequest(port, '/healthz');
  assert.equal(res.status, 200);
});

test('node src/server/server.js startar servern, skriver sin rad och svarar på /', async (t) => {
  const filePath = await useTempDataFile(t);
  const port = await probeFreePort();
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, HEMOCHEKONOMI_DB_FILE: ':memory:', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => {
    child.kill('SIGKILL');
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  const vantadRad = `Hem och Ekonomi kör på http://${HOST}:${port}`;
  const harRaden = () => stdout.split(/\r?\n/).includes(vantadRad);
  const outcome = await new Promise((resolve) => {
    child.stdout.on('data', () => {
      if (harRaden()) {
        resolve({ kind: 'rad' });
      }
    });
    child.once('exit', () => resolve({ kind: 'exit' }));
    child.once('error', (error) => resolve({ kind: 'error', error }));
    AbortSignal.timeout(CHILD_START_TIMEOUT_MS).addEventListener(
      'abort',
      () => resolve({ kind: 'timeout' }),
      { once: true }
    );
  });

  if (outcome.kind !== 'rad') {
    const upptagen = stderr.includes('EADDRINUSE')
      ? ` Orsak: porten ${port} togs av något annat mellan sonden och barnets listen (EADDRINUSE).`
      : '';
    const orsak = outcome.error ? `${outcome.kind}: ${outcome.error.message}` : outcome.kind;
    assert.fail(
      `barnprocessen ${SERVER_PATH} skrev aldrig raden "${vantadRad}" (${orsak}): `
      + `exitCode=${child.exitCode}, signalCode=${child.signalCode}, `
      + `stdout=${JSON.stringify(stdout)}, stderr=${stderr}${upptagen}`
    );
  }

  const res = await rawRequest(port, '/');
  assert.equal(res.status, 200);
});

const RESPONSE_TIMEOUT_MS = 30000;
const CR_LF = String.fromCharCode(13) + String.fromCharCode(10);
const HANGDE = Symbol('hängde');

function hangGuard() {
  return new Promise((resolve) => {
    setTimeout(() => resolve(HANGDE), RESPONSE_TIMEOUT_MS).unref();
  });
}

function sendRawLine(port, line, host = HOST) {
  return new Promise((resolve) => {
    let fel = null;
    let text = '';
    const socket = net.connect(port, HOST, () => {
      socket.write(`${line}\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
    });
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      text += chunk;
    });
    socket.on('error', (error) => {
      fel = error;
    });
    socket.on('close', () => resolve({ text, fel }));
  });
}

const CHUNKAD_TOM_KROPP = '0' + CR_LF + CR_LF;

function kroppsinnehall(body) {
  return body === CHUNKAD_TOM_KROPP ? '' : body;
}

async function rawLineResponse(port, line, host) {
  const utfall = await Promise.race([sendRawLine(port, line, host), hangGuard()]);
  assert.notEqual(utfall, HANGDE, `inget svar kom på sockeln för förfrågningsraden ${line}`);
  const [huvuden, ...rest] = utfall.text.split('\r\n\r\n');
  const statusLine = huvuden.split('\r\n')[0];
  return {
    statusLine,
    status: Number(statusLine.split(' ')[1]),
    huvuden,
    body: rest.join('\r\n\r\n'),
    fel: utfall.fel
  };
}

async function useHandlerServer(t, handler) {
  await useTempDataFile(t);
  const server = createServer(handler);
  t.after(() => closeServer(server));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  return server.address().port;
}

function kastarForsta(sort) {
  let forsta = true;
  if (sort === 'async') {
    return async (req, res) => {
      if (forsta) {
        forsta = false;
        throw new Error('trasig');
      }
      res.writeHead(404);
      res.end();
    };
  }
  return (req, res) => {
    if (forsta) {
      forsta = false;
      throw new Error('trasig');
    }
    res.writeHead(404);
    res.end();
    return Promise.resolve();
  };
}

test('rad S1: en förfrågningsrad som new URL inte kan tolka ger 400 och servern lever vidare', async (t) => {
  const { port } = await useServer(t);
  for (const line of [
    'GET http://[v1.x]/ HTTP/1.1',
    'GET http://[::1 HTTP/1.1',
    'GET https://[fe80::1%25]/ HTTP/1.1',
    'GET http://%/ HTTP/1.1'
  ]) {
    const res = await rawLineResponse(port, line);
    assert.equal(res.status, 400, `${line}: ${res.statusLine}`);
    assert.equal(res.huvuden.includes('Content-Type: application/json; charset=utf-8'), true, line);
    assert.deepEqual(JSON.parse(res.body), { error: 'Kunde inte tolka anropet.' }, line);
    const efter = await rawRequest(port, '/healthz');
    assert.equal(efter.status, 200, `${line}: servern svarade inte efteråt`);
  }
});

test('OPTIONS * HTTP/1.1 ger 404 utan kropp och servern lever vidare', async (t) => {
  const { port } = await useServer(t);
  const res = await rawLineResponse(port, 'OPTIONS * HTTP/1.1');
  assert.equal(res.status, 404, res.statusLine);
  assert.equal(kroppsinnehall(res.body), '', `kroppen var ${JSON.stringify(res.body)}`);
  assert.equal(/^Content-Type:/im.test(res.huvuden), false, res.huvuden);
  const efter = await rawRequest(port, '/healthz');
  assert.equal(efter.status, 200);
});

test('rad S2: en hanterare som kastar ger 500 med svensk text, och nästa anrop besvaras', async (t) => {
  const rader = [];
  t.mock.method(console, 'error', (...delar) => rader.push(delar.join(' ')));
  // Var sin sökväg, eftersom samma rad skrivs bara en gång per minut.
  for (const [sort, namn, etikett] of [
    ['sync', '/api/mallar/0b1e?x=anna@example.se', 'GET /api/mallar/*'],
    ['async', '/api/anna@example.se', 'GET /api/*']
  ]) {
    const port = await useHandlerServer(t, kastarForsta(sort));
    rader.length = 0;
    const res = await rawLineResponse(port, `GET ${namn} HTTP/1.1`);
    assert.equal(rader.length, 1, sort);
    assert.equal(rader[0].startsWith(`Fel: ${etikett} (Error, server.js:`), true, rader[0]);
    assert.equal(rader[0].includes('anna') || rader[0].includes('trasig'), false, rader[0]);
    assert.equal(res.status, 500, `${sort}: ${res.statusLine}`);
    assert.equal(res.huvuden.includes('Content-Type: application/json; charset=utf-8'), true, sort);
    assert.deepEqual(JSON.parse(res.body), { error: 'Ett oväntat fel inträffade. Försök igen.' }, sort);

    const efter = await rawLineResponse(port, 'GET /vad-som-helst HTTP/1.1');
    assert.equal(efter.status, 404, `${sort}: ${efter.statusLine}`);
    assert.equal(kroppsinnehall(efter.body), '', sort);
  }
});

test('det brutna kontraktet: createServer(() => undefined) ger 500 med rad S2:s kropp på två anrop i rad', async (t) => {
  t.mock.method(console, 'error', () => {});
  const port = await useHandlerServer(t, () => undefined);
  for (const nummer of [1, 2]) {
    const res = await rawLineResponse(port, 'GET /vad-som-helst HTTP/1.1');
    assert.equal(res.status, 500, `anrop ${nummer}: ${res.statusLine}`);
    assert.equal(
      res.huvuden.includes('Content-Type: application/json; charset=utf-8'),
      true,
      `anrop ${nummer}: ${res.huvuden}`
    );
    assert.deepEqual(
      JSON.parse(res.body),
      { error: 'Ett oväntat fel inträffade. Försök igen.' },
      `anrop ${nummer}`
    );
  }
});

test('rad S3: en hanterare som kastar efter writeHead avbryter svaret utan att döda processen', async (t) => {
  let forsta = true;
  const rader = [];
  t.mock.method(console, 'error', (...delar) => rader.push(delar.join(' ')));
  const port = await useHandlerServer(t, async (req, res) => {
    if (forsta) {
      forsta = false;
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': 100 });
      throw new Error('trasig');
    }
    res.writeHead(404);
    res.end();
  });

  const utfall = await Promise.race([sendRawLine(port, 'GET /app HTTP/1.1'), hangGuard()]);
  assert.notEqual(utfall, HANGDE, 'sockeln gav varken ett svar eller en stängning');
  assert.equal(utfall.text, '', `klienten fick ${JSON.stringify(utfall.text)}`);
  assert.equal(rader.length, 1);
  assert.match(rader[0], /^Fel: GET \/app \(Error, server\.js:\d+\)\.$/);

  const efter = await rawLineResponse(port, 'GET /vad-som-helst HTTP/1.1');
  assert.equal(efter.status, 404, efter.statusLine);
  assert.equal(kroppsinnehall(efter.body), '');
});

function upptagenText(port) {
  return `Port ${port} är upptagen. Stäng programmet som använder porten, `
    + 'eller sätt PORT till ett annat portnummer och starta om Hem och Ekonomi.';
}

test('asStartError: tabellens fyra rader, ett anrop per rad', () => {
  const port = 3098;

  const dbFel = new DatabaseError('Databasen kunde inte öppnas. Kontakta den som driftar appen.');
  const rad0 = asStartError(port, dbFel);
  assert.ok(rad0 instanceof ServerStartError, `rad 0: förväntade ServerStartError, fick ${rad0}`);
  assert.equal(rad0.message, 'Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.');
  assert.equal(rad0.cause, dbFel);

  const testversion = new DatabaseError(
    'Databasen kommer från en testversion av appen där lösenorden var borttagna, och den går inte att använda. Flytta undan databaskatalogen och starta igen, så skapas en ny.'
  );
  const radTestversion = asStartError(port, testversion);
  assert.ok(radTestversion instanceof ServerStartError);
  assert.equal(radTestversion.message, testversion.message);
  assert.equal(radTestversion.cause, testversion);

  const rader = [
    ['EADDRINUSE', upptagenText(port)],
    ['EACCES', `Port ${port} gick inte att öppna: åtkomst nekades. Sätt PORT till ett annat portnummer.`],
    ['EFELSTAVAT', `Servern kunde inte startas på port ${port}.`]
  ];

  for (const [code, vantat] of rader) {
    const original = Object.assign(new Error('listen ' + code), { code });
    const fel = asStartError(port, original);
    assert.ok(fel instanceof ServerStartError, `${code}: förväntade ServerStartError, fick ${fel}`);
    assert.equal(fel.name, 'ServerStartError', code);
    assert.equal(fel.message, vantat, code);
    assert.equal(fel.cause, original, code);
  }

  const utanCode = new Error('något helt annat');
  assert.equal(asStartError(port, utanCode).message, `Servern kunde inte startas på port ${port}.`);
});

test('start på en upptagen port avvisas med rad 1:s svenska text i stället för att krascha', async (t) => {
  await useTempDataFile(t);
  const upptagen = http.createServer();
  t.after(() => closeServer(upptagen));
  await new Promise((resolve) => {
    upptagen.listen(0, HOST, resolve);
  });
  const { port } = upptagen.address();

  const utfall = await Promise.race([
    start(port).then((server) => ({ sort: 'server', server }), (error) => ({ sort: 'fel', error })),
    hangGuard()
  ]);
  assert.notEqual(
    utfall,
    HANGDE,
    'start() svarade aldrig: löftet varken uppfylldes eller avvisades inom hängningsspärren'
  );
  if (utfall.sort === 'server') {
    t.after(() => closeServer(utfall.server));
  }
  assert.equal(utfall.sort, 'fel', 'start() lyckades binda en port som redan var upptagen');

  const { error } = utfall;
  assert.ok(error instanceof ServerStartError, `förväntade ServerStartError, fick ${error}`);
  assert.equal(error.message, upptagenText(port));
  assert.equal(error.message.includes('address already in use'), false, error.message);
  assert.ok(error.cause, 'cause var inte satt');
  assert.equal(error.cause.code, 'EADDRINUSE');

  const efter = await start(0);
  t.after(() => closeServer(efter));
  const res = await rawRequest(efter.address().port, '/healthz');
  assert.equal(res.status, 200);
});

test('node src/server/server.js mot en upptagen port skriver svensk text till stderr och avslutas med 1', async (t) => {
  const filePath = await useTempDataFile(t);
  const upptagen = http.createServer();
  t.after(() => closeServer(upptagen));
  await new Promise((resolve) => {
    upptagen.listen(0, HOST, resolve);
  });
  const { port } = upptagen.address();

  const child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, HEMOCHEKONOMI_DB_FILE: ':memory:', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => {
    child.kill('SIGKILL');
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  const utfall = await Promise.race([
    new Promise((resolve) => {
      child.once('exit', (code) => resolve({ sort: 'exit', code }));
      child.once('error', (error) => resolve({ sort: 'error', error }));
    }),
    new Promise((resolve) => {
      setTimeout(() => resolve({ sort: 'timeout' }), CHILD_START_TIMEOUT_MS).unref();
    })
  ]);

  assert.equal(
    utfall.sort,
    'exit',
    `barnprocessen avslutades aldrig (${utfall.sort}): stdout=${JSON.stringify(stdout)}, stderr=${stderr}`
  );
  assert.equal(utfall.code, 1, `stderr=${stderr}`);
  // Databasen öppnas före listen, och en ny minnesdatabas kör kategoristeget
  // och räkningssteget, vars rader går till serverloggen (ARKITEKTUR.md del 13, "Loggen över vad
  // migreringen flyttade"). Ingen annan rad får stå där.
  assert.equal(
    stdout,
    'Migreringssteg 3: 0 rader fick ny kategori i 0 konton.\nMigreringssteg 4: 0 räkningar kopplades till en befintlig fast kostnad, 0 blev nya poster och 0 står kvar i bills, i 0 konton.\n',
    'ett misslyckat listen får inte skriva någon rad till stdout utöver migreringens'
  );
  assert.equal(
    stderr,
    `Port ${port} är upptagen. Stäng programmet som använder porten, `
    + 'eller sätt PORT till ett annat portnummer och starta om Hem och Ekonomi.\n'
  );
  assert.equal(stderr.includes('address already in use'), false, stderr);
  assert.equal(stderr.includes('Error:'), false, stderr);
});

// ARKITEKTUR.md, "Etapp 1", (SK4).
const DRIFT = Object.freeze({ NODE_ENV: 'production', APP_URL: 'https://hemochekonomi.se' });
const RENDER_HOST = 'x.onrender.com';

function locationOf(res) {
  return /^Location: (.*)$/im.exec(res.huvuden)?.[1] ?? null;
}

async function useProductionServer(t) {
  await useTempDataFile(t, DRIFT);
  const server = createServer();
  t.after(() => closeServer(server));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  return server.address().port;
}

test('(SK4) i drift ger Renders subdomän 308 till APP_URL för varje metod, före API:t', async (t) => {
  const port = await useProductionServer(t);
  for (const [line, path] of [
    ['GET /app?registrera HTTP/1.1', '/app?registrera'],
    ['HEAD / HTTP/1.1', '/'],
    ['GET /robots.txt HTTP/1.1', '/robots.txt'],
    ['GET /finns-inte HTTP/1.1', '/finns-inte'],
    ['GET //ond.example/x HTTP/1.1', '/x'],
    ['GET http://ond.example/x HTTP/1.1', '/x']
  ]) {
    const res = await rawLineResponse(port, line, RENDER_HOST);
    assert.equal(res.status, 308, `${line}: ${res.statusLine}`);
    assert.equal(locationOf(res), `${DRIFT.APP_URL}${path}`, line);
    assert.equal(res.body, '', line);
    assert.match(res.huvuden, /^Strict-Transport-Security: /im);
  }

  const kropp = JSON.stringify({ email: 'anna@example.se', password: 'fel' });
  const inloggning = `POST /api/auth/logga-in HTTP/1.1\r\nContent-Length: ${kropp.length}`;
  const attempts = async () => (await readRows(getDatabase(), 'SELECT id FROM login_attempts')).length;
  const skicka = (host) => sendBytes(port, [`${inloggning}\r\nHost: ${host}\r\nConnection: close\r\n\r\n${kropp}`]);
  const nekad = await skicka(RENDER_HOST);
  assert.equal(nekad.status, 308);
  assert.equal(locationOf(nekad), `${DRIFT.APP_URL}/api/auth/logga-in`);
  assert.equal(await attempts(), 0, 'anropet utfördes på fel adress');

  const halsa = await rawLineResponse(port, 'GET /healthz HTTP/1.1', RENDER_HOST);
  assert.equal(halsa.status, 200);

  for (const host of ['exempel.test', 'ond.example', 'hemochekonomi.se']) {
    for (const line of ['GET /app HTTP/1.1', 'HEAD / HTTP/1.1', 'GET /robots.txt HTTP/1.1', 'GET /healthz HTTP/1.1']) {
      assert.equal((await rawLineResponse(port, line, host)).status, 200, `${host} ${line}`);
    }
  }
  assert.equal((await skicka('ond.example')).status, 401);
  assert.equal(await attempts(), 1);
});

test('(SK4) en sökväg utan snedstreck ger 400 och ingen omdirigering', async (t) => {
  const port = await useProductionServer(t);
  const svar = { headers: null };
  const res = {
    writeHead(status, headers) {
      Object.assign(svar, { status, headers });
    },
    end(text) {
      svar.text = text;
    }
  };
  await createRequestHandler()({ method: 'GET', url: 'x:.ond.example', headers: { host: RENDER_HOST } }, res);
  assert.equal(svar.status, 400);
  assert.equal(svar.headers.Location, undefined);
  assert.deepEqual(JSON.parse(svar.text), { error: 'Kunde inte tolka anropet.' });

  const rad = await rawLineResponse(port, 'GET x:.ond.example HTTP/1.1', RENDER_HOST);
  assert.equal(rad.status, 400, rad.statusLine);
  assert.equal(locationOf(rad), null);
});

// ARKITEKTUR.md, "Etapp 1", (KS1). Skickar delarna och avslutar aldrig själv.
// Svaret räknas när servern har stängt anslutningen.
async function sendBytes(port, parts) {
  let text = '';
  let fel = null;
  const socket = net.connect(port, HOST);
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    text += chunk;
  });
  socket.on('error', (error) => {
    fel = error;
  });
  const stangd = new Promise((resolve) => {
    socket.on('close', () => resolve(true));
  });
  for (const part of parts) {
    socket.write(part);
  }
  const utfall = await Promise.race([stangd, hangGuard()]);
  socket.destroy();
  assert.notEqual(utfall, HANGDE, 'servern varken svarade eller stängde anslutningen');
  const [huvuden, ...rest] = text.split('\r\n\r\n');
  return { huvuden, status: Number(huvuden.split(' ')[1]), body: rest.join('\r\n\r\n'), fel };
}

const INLOGGNING = 'POST /api/auth/logga-in HTTP/1.1\r\nHost: 127.0.0.1\r\n';

function chunk(size) {
  return `${size.toString(16)}\r\n${'x'.repeat(size)}\r\n`;
}

test('(KS1) en för stor kropp får 413 utan att läsas in, och nästa anrop får svar', async (t) => {
  const { port } = await useServer(t);
  const error = t.mock.method(console, 'error', () => {});
  const forStor = (res) => {
    assert.equal(res.status, 413, res.huvuden);
    assert.match(res.huvuden, /^Connection: close$/im);
    assert.deepEqual(JSON.parse(res.body), { error: 'Anropet är för stort.' });
  };
  await t.test('Content-Length över gränsen, utan en enda byte av kroppen', async () => {
    forStor(await sendBytes(port, [`${INLOGGNING}Content-Length: 100001\r\n\r\n`]));
  });
  await t.test('en chunked kropp som stannar strax över gränsen', async () => {
    forStor(await sendBytes(port, [`${INLOGGNING}Transfer-Encoding: chunked\r\n\r\n`, chunk(60000), chunk(40001)]));
  });
  await t.test('en chunked kropp på gränsen läses klart', async () => {
    const res = await sendBytes(port, [`${INLOGGNING}Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n`, chunk(60000), chunk(40000), '0\r\n\r\n']);
    assert.equal(res.status, 400);
    assert.deepEqual(JSON.parse(res.body), { error: 'Kunde inte tolka anropet.' });
  });
  await t.test('5 MB utan paus ger 413 eller en stängd anslutning', async () => {
    const res = await sendBytes(port, [`${INLOGGNING}Transfer-Encoding: chunked\r\n\r\n`, ...Array.from({ length: 80 }, () => chunk(65536))]);
    if (res.fel === null || res.huvuden !== '') {
      forStor(res);
    } else {
      assert.equal(['ECONNRESET', 'EPIPE', 'ECONNABORTED'].includes(res.fel.code), true, String(res.fel));
    }
  });
  assert.equal((await rawRequest(port, '/healthz')).status, 200);
  assert.equal(error.mock.callCount(), 0);
});

// ARKITEKTUR.md, "Etapp 1", "Loggning": orsaken till ett databasfel vid starten.
test('en databas som inte går att öppna ger orsaken på en egen rad, utan databasens adress', async (t) => {
  await useTempDataFile(t);
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, DATABASE_URL: 'postgresql://anna:hemligt@127.0.0.1:1/budget', PORT: '0' },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  t.after(() => {
    child.kill('SIGKILL');
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const kod = await new Promise((resolve) => {
    child.once('close', resolve);
    AbortSignal.timeout(CHILD_START_TIMEOUT_MS).addEventListener('abort', () => resolve('timeout'), { once: true });
  });
  assert.equal(kod, 1, stderr);
  const [text, orsak, ...rest] = stderr.split('\n');
  assert.equal(text, 'Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.');
  assert.match(orsak, /^Orsak: DatabaseError, ECONNREFUSED, db\.js:\d+\.$/);
  assert.deepEqual(rest, ['']);
});

// ARKITEKTUR.md, "Paket 7.4: besöksstatistik utan kakor".
const OPPNAD = Object.freeze({ 'Sec-Fetch-Dest': 'document' });

async function sparadStatistik() {
  await visits.flush();
  const rader = await readRows(await getDatabase(), 'SELECT item, SUM(total) AS total FROM visit_counts GROUP BY item ORDER BY item');
  return Object.fromEntries(rader.map(({ item, total }) => [item, total]));
}

test('(BS3) varje sida i sitemapen räknas under sin sökväg, vid 200 och 304, och inget annat', async (t) => {
  const artikel = (extra) => `---\ntitle: En provartikel\ndescription: ${'b'.repeat(70)}\ncategory: PROV\ningress: ${'i'.repeat(40)}\nimage: prov.svg\nalt: En bild av mynt\npublished: 2026-12-27\n${extra}---\nText.\n`;
  const ord = (extra) => `---\nword: provord\ndescription: ${'b'.repeat(70)}\n${extra}---\n${'ord '.repeat(60)}\n`;
  const lista = `---\ntitle: En provlista\ndescription: ${'b'.repeat(70)}\ningress: ${'i'.repeat(40)}\n---\n## Ett\n\n${'- Gör en sak\n'.repeat(5)}\n## Två\n\n${'- Gör en sak\n'.repeat(5)}`;
  const dir = await provkatalog(t, { 'prov.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'klar.md': artikel(''), 'utkast.md': artikel('draft: true\n') });
  const orden = await provkatalog(t, { 'prov.md': ord(''), 'hemligt.md': ord('draft: true\n') });
  const listor = await provkatalog(t, { 'prov.md': lista, 'prov.pdf': '%PDF-1.4' });
  const { port } = await useServer(t, createRequestHandler(() => '2026-12-28', {
    ...TOMMA_LAGER,
    articles: createArticleStore({ dir }), glossary: createGlossaryStore({ dir: orden }), checklists: createChecklistStore({ dir: listor })
  }));
  const sitemap = (await rawRequest(port, '/sitemap.xml')).body.toString('utf8');
  const sidor = [...sitemap.matchAll(/<loc>http:\/\/127\.0\.0\.1:\d+([^<]*)<\/loc>/g)].map(([, sida]) => sida);
  for (const sida of ['/', '/raknare', '/rakna', '/rakna/lan', '/artiklar', '/artiklar/klar', '/ordlista', '/ordlista/prov', '/checklistor', '/checklistor/prov']) {
    assert.ok(sidor.includes(sida), sida);
  }
  await sparadStatistik();
  await exec(await getDatabase(), 'DELETE FROM visit_counts');
  assert.equal((await rawRequest(port, '/sitemap.xml', 'GET', OPPNAD)).status, 200);
  assert.deepEqual(await sparadStatistik(), {}, 'sitemapen är ingen sidvisning');
  for (const sida of sidor) {
    const svar = await rawRequest(port, `${sida}?namn=anna@example.se`, 'GET', OPPNAD);
    assert.equal(svar.status, 200, sida);
    const igen = await rawRequest(port, sida, 'GET', { ...OPPNAD, 'If-None-Match': svar.headers.etag });
    assert.equal(igen.status, 304, sida);
  }
  const vantat = Object.fromEntries(sidor.map((sida) => [`sida ${sida}`, 2]));
  assert.deepEqual(await sparadStatistik(), vantat);

  for (const [sida, status] of [
    ['/app', 200], ['/offline.html', 200], ['/offline.css', 200], ['/sw.js', 200], ['/app.webmanifest', 200], ['/badda-in/lan', 200], ['/bilder/hem-ekonomi-ikon.svg', 200], ['/style.css', 200], ['/robots.txt', 200], ['/healthz', 200],
    ['/artiklar/prov.svg', 200], ['/checklistor/prov.pdf', 200], ['/artiklar/utkast', 200], ['/ordlista/hemligt', 200],
    ['/artiklar/finns-inte', 404], ['/ordlista/finns-inte', 404], ['/checklistor/finns-inte', 404], ['/rakna/finns-inte', 404], ['/badda-in/finns-inte', 404],
    ['/finns-inte', 404], ['/villkor/', 404], ['/api/mig', 401], ['/api/finns-inte', 404]
  ]) {
    assert.equal((await rawRequest(port, sida, 'GET', OPPNAD)).status, status, sida);
  }
  // Utan webbläsarens huvud räknas ingenting.
  await rawRequest(port, '/', 'HEAD', OPPNAD);
  await rawRequest(port, '/rakna/lan');
  assert.deepEqual(await sparadStatistik(), vantat);
});

test('(BS3) en databas som inte svarar märks inte för besökaren', async (t) => {
  const { port } = await useServer(t);
  await visits.flush();
  const rader = [];
  t.mock.method(console, 'error', (...delar) => {
    const rad = delar.join(' ');
    // Loggens egen rad om det den höll inne tidigare kommer när en minut har gått, och hör inte hit.
    if (!/^Fel: \d+ rader till skrevs inte ut\.$/.test(rad)) {
      rader.push(rad);
    }
  });
  await exec(await getDatabase(), 'ALTER TABLE visit_counts RENAME TO undan');
  assert.equal((await rawRequest(port, '/villkor', 'GET', OPPNAD)).status, 200);
  await visits.flush();
  assert.equal((await rawRequest(port, '/villkor', 'GET', OPPNAD)).status, 200);
  assert.equal(rader.length, 1);
  assert.match(rader[0], /^Fel: statistik \(DatabaseError, 42P01, /);
  await exec(await getDatabase(), 'ALTER TABLE undan RENAME TO visit_counts');
  assert.deepEqual(await sparadStatistik(), { 'sida /villkor': 2 });
});

test('(BS10) statistiken som väntar skrivs när servern stängs', async (t) => {
  await useTempDataFile(t);
  const katalog = await provkatalog(t, {});
  const databas = path.join(katalog, 'databas');
  const port = await probeFreePort();
  const child = spawn(process.execPath, ['--import', new URL('./helpers/avsluta.js', import.meta.url).href, SERVER_PATH], {
    env: { ...process.env, HEMOCHEKONOMI_DB_FILE: databas, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  t.after(() => child.kill('SIGKILL'));
  let utskrift = '';
  const stangd = new Promise((resolve) => {
    child.once('close', (kod) => resolve(kod));
    AbortSignal.timeout(CHILD_START_TIMEOUT_MS).addEventListener('abort', () => resolve('timeout'), { once: true });
  });
  const startad = new Promise((resolve) => {
    for (const strom of [child.stdout, child.stderr]) {
      strom.setEncoding('utf8').on('data', (del) => {
        utskrift += del;
        if (utskrift.includes('Hem och Ekonomi kör på')) {
          resolve('rad');
        }
      });
    }
  });
  assert.equal(await Promise.race([startad, stangd]), 'rad', utskrift);
  assert.equal((await rawRequest(port, '/villkor', 'GET', OPPNAD)).status, 200);
  child.send('avsluta');
  assert.equal(await stangd, 0, utskrift);
  const db = await openDatabase(databas);
  try {
    assert.deepEqual(await readRows(db, 'SELECT item, total FROM visit_counts'), [{ item: 'sida /villkor', total: 1 }]);
  } finally {
    await db.close();
  }
  // En skrivning efter stängningen öppnar databasen igen, så ordningen prövas på källtexten.
  const source = (await fs.readFile(SERVER_PATH, 'utf8')).replace(/\s+/g, ' ');
  assert.ok(source.includes('backgroundIdle().then(() => visits.flush()).then(closeDatabase).finally('));
});

test('(SA1) en okänd sidadress svarar 404 med en svensk sida, lika för allt som inte får synas', async (t) => {
  const { port } = await useServer(t);
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: 'https://exempel.test' });
  const drafts = [];
  for (const [prefix, store] of [['/artiklar', createArticleStore], ['/ordlista', createGlossaryStore], ['/checklistor', createChecklistStore]]) {
    delete process.env.NODE_ENV;
    drafts.push(...(await store().read()).filter(({ draft }) => draft).map(({ slug }) => `${prefix}/${slug}`));
    process.env.NODE_ENV = 'production';
  }
  const forsta = await rawRequest(port, '/apps');
  const sidan = forsta.body.toString('utf8');
  assert.equal(forsta.status, 404);
  assert.match(sidan, /<h1>Sidan finns inte<\/h1>/);
  assert.deepEqual([...sidan.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, text]) => [href, text]), [['/', 'Till startsidan'], ['/app', 'Till appen']]);
  assert.equal(/<script|utkast|\{\{/i.test(sidan), false);
  assert.deepEqual(
    ['content-type', 'content-length', 'content-security-policy', 'x-robots-tag', 'cache-control', 'x-frame-options', 'strict-transport-security'].map((namn) => forsta.headers[namn]),
    [HTML_TYPE, String(forsta.body.length), PAGE_POLICY, 'noindex', 'no-store', 'DENY', 'max-age=31536000; includeSubDomains']
  );
  const { date, ...huvuden } = forsta.headers;
  for (const rawPath of ['/ordlista/finns-inte', '/artiklar/finns-inte', '/artiklar/', '/rakna/finns-inte', '/nyhetsbrev/bekrafta', '/checklistor/finns-inte', ...drafts]) {
    const svar = await rawRequest(port, rawPath);
    const { date: annan, ...egna } = svar.headers;
    assert.deepEqual([svar.status, egna, svar.body.toString('utf8')], [404, huvuden, sidan], rawPath);
  }
  for (const rawPath of ['/finns-inte.html', '/core/finns-inte', '/bilder/finns-inte', '/nyhetsbrev.js']) {
    const svar = await rawRequest(port, rawPath);
    assert.deepEqual([svar.status, svar.body.length, svar.headers['content-type'], svar.headers['x-robots-tag']], [404, 0, undefined, undefined], rawPath);
  }
  // Den som öppnar filens adress i webbläsaren får sidan; en stilmall som saknas får ingen.
  for (const rawPath of ['/finns-inte.html', '/bilder/finns-inte.png', '/nyhetsbrev.js']) {
    for (const [accept, langd] of [['text/html,application/xhtml+xml,*/*;q=0.8', forsta.body.length], ['text/css,*/*;q=0.1', 0], ['image/avif,image/webp,*/*', 0]]) {
      const svar = await fetch(`http://127.0.0.1:${port}${rawPath}`, { headers: { Accept: accept } });
      assert.deepEqual([svar.status, (await svar.arrayBuffer()).byteLength], [404, langd], `${rawPath} ${accept}`);
    }
  }
  const head = await rawRequest(port, '/apps', 'HEAD');
  assert.deepEqual([head.status, head.body.length, head.headers['content-length']], [404, 0, String(forsta.body.length)]);
  assert.equal((await rawRequest(port, '/apps', 'POST')).body.length, 0);
});
