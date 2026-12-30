import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { articlePaths, createArticleStore } from '../src/server/articles.js';
import { CALCULATOR_PATHS } from '../src/server/calculators.js';
import { checklistPaths, createChecklistStore } from '../src/server/checklists.js';
import { createGlossaryStore, glossaryPaths, parseWord } from '../src/server/glossary.js';
import { INDEXED_PATHS, NOINDEX_PATHS, renderPage, robotsTxt, shareTags, sitemapXml } from '../src/server/seo.js';
import { createRequestHandler, createServer } from '../src/server/server.js';
import { TOMMA_LAGER } from './helpers/innehall.js';
import { PUBLIC_PAGES } from './helpers/sidor.js';
import { attributeMap } from './helpers/tema.js';

// ARKITEKTUR.md del 11, (SEO4)-(SEO9).

const WEB = (name) => fileURLToPath(new URL(`../src/web/${name}`, import.meta.url));

const HOST = '127.0.0.1';
const B = 'https://exempel.test';
const ROBOTS_TYPE = 'text/plain; charset=utf-8';
const SITEMAP_TYPE = 'application/xml; charset=utf-8';
const CACHE = 'public, max-age=3600';

function useEnv(t, values) {
  const previous = {};
  for (const name of Object.keys(values)) {
    previous[name] = process.env[name];
  }
  setEnv(values);
  t.after(() => {
    setEnv(previous);
  });
}

function setEnv(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

test('(SEO4) robotsTxt med och utan basadress', () => {
  assert.equal(
    robotsTxt(B),
    'User-agent: *\nDisallow: /api\nDisallow: /healthz\n\nSitemap: https://exempel.test/sitemap.xml\n'
  );
  assert.equal(robotsTxt(null), 'User-agent: *\nDisallow: /api\nDisallow: /healthz\n');
});

test('(SEO5) sitemapXml och sökvägslistorna', () => {
  assert.equal(
    sitemapXml(B),
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + '  <url><loc>https://exempel.test/</loc></url>\n'
    + '  <url><loc>https://exempel.test/integritet</loc></url>\n'
    + '  <url><loc>https://exempel.test/villkor</loc></url>\n'
    + '  <url><loc>https://exempel.test/cookies</loc></url>\n'
    + '  <url><loc>https://exempel.test/tillganglighet</loc></url>\n'
    + '  <url><loc>https://exempel.test/kontakt</loc></url>\n'
    + '  <url><loc>https://exempel.test/vanliga-fragor</loc></url>\n'
    + '  <url><loc>https://exempel.test/raknare</loc></url>\n'
    + '</urlset>\n'
  );
  assert.deepEqual([...INDEXED_PATHS], ['/', '/integritet', '/villkor', '/cookies', '/tillganglighet', '/kontakt', '/vanliga-fragor', '/raknare']);
  assert.deepEqual([...NOINDEX_PATHS], ['/app', '/offline.html']);
});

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

// Sitemapen med räknarna och därefter artiklarna och orden i projektets egna filer.
async function vantadSitemap(base) {
  return sitemapXml(base, [
    ...CALCULATOR_PATHS,
    ...articlePaths(await createArticleStore().read()),
    ...glossaryPaths(await createGlossaryStore().read()),
    ...checklistPaths(await createChecklistStore().read())
  ]);
}

async function useSeoServer(t, values, handler = undefined) {
  useEnv(t, {
    HEMOCHEKONOMI_DB_FILE: ':memory:',
    DATABASE_URL: undefined,
    ...values
  });
  const server = createServer(handler);
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => {
    server.listen(0, HOST, resolve);
  });
  return server.address().port;
}

function assertSeoText(res, type, expected, label) {
  assert.equal(res.status, 200, label);
  assert.equal(res.body, expected, label);
  assert.equal(res.headers['content-type'], type, label);
  assert.equal(res.headers['content-length'], String(Buffer.byteLength(expected)), label);
  assert.equal(res.headers['cache-control'], CACHE, label);
}

test('(SEO6) läge A: i drift med APP_URL läses aldrig Host', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: B });
  const robots = await request(port, '/robots.txt', 'ond.example');
  assertSeoText(robots, ROBOTS_TYPE, robotsTxt(B), 'läge A /robots.txt');
  const sitemap = await request(port, '/sitemap.xml', 'ond.example');
  assertSeoText(sitemap, SITEMAP_TYPE, await vantadSitemap(B), 'läge A /sitemap.xml');
  assert.equal(robots.body.includes('ond.example'), false);
  assert.equal(sitemap.body.includes('ond.example'), false);
});

test('(E8-6) sitemapen har räknarna, artiklarna, orden och checklistorna i den ordningen', async (t) => {
  const { item } = parseWord('prov', `---\nword: provord\ndescription: ${'b'.repeat(70)}\n---\n${'ord '.repeat(60)}`);
  const lager = (items) => ({ read: async () => items });
  const artiklar = [{ slug: 'en-artikel', draft: false, body: [] }];
  const adresser = async (stores) => {
    const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: B }, createRequestHandler(undefined, stores));
    return [...(await request(port, '/sitemap.xml', 'ond.example')).body.matchAll(/<loc>([^<]*)</g)].map(([, adress]) => adress.slice(B.length));
  };
  const forst = [...INDEXED_PATHS, ...CALCULATOR_PATHS, '/artiklar', '/artiklar/en-artikel'];
  assert.deepEqual(await adresser({ articles: lager(artiklar), glossary: lager([item]), checklists: lager([{ slug: 'en-lista', draft: false }, { slug: 'utkast', draft: true }]) }),
    [...forst, '/ordlista', '/ordlista/prov', '/checklistor', '/checklistor/en-lista']);
  assert.deepEqual(await adresser({ articles: lager(artiklar), glossary: lager([]), checklists: lager([]) }), forst);
});

test('(SEO6) läge B: utan APP_URL utanför drift blir basadressen Host', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: undefined, APP_URL: undefined });
  const base = `http://127.0.0.1:${port}`;
  const host = `127.0.0.1:${port}`;
  assertSeoText(await request(port, '/robots.txt', host), ROBOTS_TYPE, robotsTxt(base), 'läge B /robots.txt');
  assertSeoText(await request(port, '/sitemap.xml', host), SITEMAP_TYPE, await vantadSitemap(base), 'läge B /sitemap.xml');
});

test('(SEO6) läge C: utan basadress saknar robots.txt Sitemap-raden och sitemap.xml ger 404, tills APP_URL sätts', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: undefined });
  assertSeoText(await request(port, '/robots.txt', 'ond.example'), ROBOTS_TYPE, robotsTxt(null), 'läge C /robots.txt');
  const sitemap = await request(port, '/sitemap.xml', 'ond.example');
  assert.equal(sitemap.status, 404);
  assert.equal(sitemap.body, '');
  assert.equal(sitemap.headers['content-type'], undefined);

  process.env.APP_URL = B;
  const efter = await request(port, '/sitemap.xml', 'ond.example');
  assertSeoText(efter, SITEMAP_TYPE, await vantadSitemap(B), 'samma server efter att APP_URL satts');
});

test('(E7-3) shareTags ger raderna för hero-bilden tecken för tecken, och escapar sidans rubrik', async () => {
  const sida = (await fs.readFile(WEB('villkor.html'), 'utf8')).replaceAll('\r\n', '\n');
  const rader = sida.split('\n').filter((rad) => rad.includes('og:image'));
  assert.equal(rader.length, 5);
  assert.equal(`    ${shareTags(null)}`, rader.join('\n'));
  assert.equal(shareTags({ path: '/bilder/x.png', heading: 'Så "här" <b> & så' }), [
    '<meta property="og:image" content="{{BASE_URL}}/bilder/x.png" />',
    '<meta property="og:image:type" content="image/png" />',
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="Rubriken Så &quot;här&quot; &lt;b&gt; &amp; så på ljusblå bakgrund, med loggan för Hem och Ekonomi." />'
  ].join('\n    '));
});

const RENDER_PAGE_MESSAGE = 'renderPage kräver exakt ett SEO-block och platshållaren bara inuti det.';
const RENDER_YEAR_MESSAGE = 'renderPage kräver platshållaren för året exakt en gång, efter SEO-blocket, och ett år med fyra siffror.';

// (FOT1) i ARKITEKTUR.md del 12: strängen efter blocket har {{YEAR}} före
// </body>, och varje anrop får året som tredje argument.
test('(SEO7) renderPage byter varje platshållare, tar bort blocket utan basadress och spärrar fel form', () => {
  const fore = '<head>\n  <title>x</title>\n  ';
  const block = '<!-- seo:start -->\n  <link rel="canonical" href="{{BASE_URL}}/" />\n  <meta content="{{BASE_URL}}/b" />\n  <!-- seo:end -->';
  const efter = '\n</head>\n<body>{{inte platshållaren}{{YEAR}}</body>';
  const html = fore + block + efter;
  assert.equal(renderPage(html, B, '2031'), html.split('{{BASE_URL}}').join(B).split('{{YEAR}}').join('2031'));
  assert.equal(renderPage(html, B, '2031').includes('{{BASE_URL}}'), false);
  assert.equal(renderPage(html, null, '2031'), (fore + efter).split('{{YEAR}}').join('2031'));

  const sparrade = [
    ['inget block', '<head></head>'],
    ['två block', html + block],
    ['slutet före början', '<!-- seo:end --><!-- seo:start -->'],
    ['platshållaren utanför blocket', html + '{{BASE_URL}}'],
    ['två början och ett slut', fore + '<!-- seo:start -->' + block + efter],
    ['en början och två slut', fore + block + '<!-- seo:end -->' + efter],
    ['platshållaren före blocket', '{{BASE_URL}}' + html]
  ];
  for (const [namn, fel] of sparrade) {
    for (const base of [B, null]) {
      assert.throws(
        () => renderPage(fel, base, '2031'),
        (error) => error instanceof RangeError && error.message === RENDER_PAGE_MESSAGE,
        `${namn}, basadress ${base}`
      );
    }
  }
});

test('(FOT1) renderPage spärrar platshållaren för året och året, med och utan basadress', () => {
  const fore = '<head>\n  <title>x</title>\n  ';
  const block = '<!-- seo:start -->\n  <link rel="canonical" href="{{BASE_URL}}/" />\n  <!-- seo:end -->';
  const blockMedAr = '<!-- seo:start -->\n  <link rel="canonical" href="{{BASE_URL}}/" />{{YEAR}}\n  <!-- seo:end -->';
  const efter = '\n</head>\n<body>{{YEAR}}</body>';
  const utanAr = '\n</head>\n<body></body>';
  const html = fore + block + efter;
  const sparrade = [
    ['ingen {{YEAR}}', fore + block + utanAr, '2031'],
    ['två {{YEAR}}, båda efter blocket', fore + block + efter + '{{YEAR}}', '2031'],
    ['en {{YEAR}} inne i blocket och ingen efter', fore + blockMedAr + utanAr, '2031'],
    ['en {{YEAR}} före seo:start och ingen efter', '{{YEAR}}' + fore + block + utanAr, '2031'],
    ["året 'x2031'", html, 'x2031'],
    ["året '20311'", html, '20311'],
    ["året '203'", html, '203'],
    ['året undefined', html, undefined]
  ];
  for (const [namn, fel, ar] of sparrade) {
    for (const base of [B, null]) {
      assert.throws(
        () => renderPage(fel, base, ar),
        (error) => error instanceof RangeError && error.message === RENDER_YEAR_MESSAGE,
        `${namn}, basadress ${base}`
      );
    }
  }
});

test('(FOT2) servern sätter in året ur den dag den får, på varje indexerad sida', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: undefined, APP_URL: undefined }, createRequestHandler(() => '2031-01-01'));
  const host = `127.0.0.1:${port}`;
  for (const sokvag of INDEXED_PATHS) {
    const res = await request(port, sokvag, host);
    assert.equal(res.status, 200, sokvag);
    assert.equal(occurrences(res.body, '&#169; 2031 Hem &amp; Ekonomi'), 1, `${sokvag}: &#169; 2031 Hem &amp; Ekonomi`);
    assert.equal(res.body.includes('{{'), false, `${sokvag}: kroppen innehåller {{`);
  }
});

function canonicalHrefs(html) {
  const hrefs = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = attributeMap(tag);
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (rel.includes('canonical')) {
      hrefs.push(attributes.get('href'));
    }
  }
  return hrefs;
}

const NOINDEX_SOKVAGAR = [['/app', 'index.html'], ['/app?registrera', 'index.html'], ['/app?aterstall=x', 'index.html'], ['/offline.html', 'offline.html']];
const OVRIGA_SOKVAGAR = ['/landning.css', '/app.js', '/core/entry.js', '/bilder/hero.png', '/robots.txt', '/sitemap.xml'];

async function provaIndexering(port, host, base, lage) {
  // ARKITEKTUR.md del 12, (FOT12): varje publik sida, och / med en frågesträng.
  const sidor = [...PUBLIC_PAGES.map(([, sokvag]) => [sokvag, sokvag]), ['/?utm_source=x', '/']];
  for (const [rawPath, sokvag] of sidor) {
    const res = await request(port, rawPath, host);
    const etikett = `läge ${lage} ${rawPath}`;
    assert.equal(res.status, 200, etikett);
    assert.equal(res.headers['x-robots-tag'], undefined, etikett);
    assert.equal(res.body.includes('{{'), false, `${etikett}: kroppen innehåller {{`);
    if (base === null) {
      assert.deepEqual(canonicalHrefs(res.body), [], etikett);
      assert.equal(res.body.includes('seo:start'), false, etikett);
    } else {
      const hrefs = canonicalHrefs(res.body);
      assert.deepEqual(hrefs, [`${base}${sokvag}`], etikett);
      assert.equal(hrefs[0].includes('?'), false, etikett);
    }
    if (lage === 'A') {
      assert.equal(res.body.includes('ond.example'), false, `${etikett}: kroppen innehåller ond.example`);
    }
  }
  if (base === null) {
    return;
  }

  for (const [rawPath, file] of NOINDEX_SOKVAGAR) {
    const res = await request(port, rawPath, host);
    const etikett = `läge ${lage} ${rawPath}`;
    assert.equal(res.status, 200, etikett);
    assert.equal(res.headers['x-robots-tag'], 'noindex', etikett);
    assert.equal(res.raw.equals(await fs.readFile(WEB(file))), true, `${etikett}: kroppen är inte ${file} byte för byte`);
    assert.deepEqual(canonicalHrefs(res.body), [], etikett);
  }
  for (const rawPath of OVRIGA_SOKVAGAR) {
    const res = await request(port, rawPath, host);
    assert.equal(res.status, 200, `läge ${lage} ${rawPath}`);
    assert.equal(res.headers['x-robots-tag'], undefined, `läge ${lage} ${rawPath}`);
  }
  const robots = (await request(port, '/robots.txt', host)).body.split('\n');
  assert.equal(robots.includes('Disallow: /api'), true, `läge ${lage} robots.txt`);
  assert.equal(robots.includes('Disallow: /healthz'), true, `läge ${lage} robots.txt`);
  assert.equal(robots.includes('Disallow: /app'), false, `läge ${lage} robots.txt`);
}

test('(SEO8) indexeringstabellen i läge A, med ett främmande Host', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: B });
  await provaIndexering(port, 'ond.example', B, 'A');
});

test('(SEO8) indexeringstabellen i läge B', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: undefined, APP_URL: undefined });
  await provaIndexering(port, `127.0.0.1:${port}`, `http://127.0.0.1:${port}`, 'B');
});

test('(SEO8) de publika sidorna i läge C har varken canonical eller SEO-block', async (t) => {
  const port = await useSeoServer(t, { NODE_ENV: 'production', APP_URL: undefined });
  await provaIndexering(port, 'ond.example', null, 'C');
});

function occurrences(text, part) {
  return text.split(part).length - 1;
}

for (const [fil, href] of PUBLIC_PAGES.map(([file, sokvag]) => [file, `{{BASE_URL}}${sokvag}`])) {
  test(`(SEO9) ${fil} har ett SEO-block med platshållaren bara inuti och exakt en canonical`, async () => {
    const html = await fs.readFile(WEB(fil), 'utf8');
    assert.equal(occurrences(html, '<!-- seo:start -->'), 1, `${fil}: seo:start`);
    assert.equal(occurrences(html, '<!-- seo:end -->'), 1, `${fil}: seo:end`);
    const start = html.indexOf('<!-- seo:start -->');
    const end = html.indexOf('<!-- seo:end -->');
    assert.equal(start < end, true, `${fil}: seo:end står före seo:start`);
    assert.equal(
      occurrences(html.slice(start, end), '{{BASE_URL}}'),
      occurrences(html, '{{BASE_URL}}'),
      `${fil}: {{BASE_URL}} står utanför blocket`
    );
    assert.deepEqual(canonicalHrefs(html), [href], `${fil}: canonical i den råa texten`);
    assert.deepEqual(canonicalHrefs(html.replace(/<!--[\s\S]*?-->/g, '')), [href], `${fil}: canonical utan kommentarer`);
  });
}

test('(SEO9) index.html har inget SEO-block, ingen canonical och inga delningstaggar', async () => {
  const html = await fs.readFile(WEB('index.html'), 'utf8');
  for (const del of ['seo:start', '{{BASE_URL}}', 'og:', 'twitter:', 'application/ld+json']) {
    assert.equal(html.includes(del), false, `index.html innehåller ${del}`);
  }
  assert.deepEqual(canonicalHrefs(html), [], 'index.html har en canonical i den råa texten');
  assert.deepEqual(canonicalHrefs(html.replace(/<!--[\s\S]*?-->/g, '')), [], 'index.html har en canonical');
});

test('(E3-8) sitemapen har räknarna efter de fasta sidorna och före artiklarna, också utan artiklar', async (t) => {
  const vagar = async (port) => {
    const { body } = await request(port, '/sitemap.xml', `127.0.0.1:${port}`);
    return [...body.matchAll(/<loc>http:\/\/127\.0\.0\.1:\d+([^<]*)<\/loc>/g)].map((traff) => traff[1]);
  };
  const raknare = ['/rakna', '/rakna/ranta-pa-ranta', '/rakna/lan', '/rakna/valuta', '/rakna/elkostnad', '/rakna/bilkostnad', '/rakna/lon-efter-skatt', '/rakna/bolan', '/rakna/rot-och-rut', '/rakna/csn'];
  await t.test('med artiklar', async (t2) => {
    const artiklar = articlePaths(await createArticleStore().read());
    assert.ok(artiklar.length > 1);
    const port = await useSeoServer(t2, { NODE_ENV: undefined, APP_URL: undefined });
    // Facit räknas ur filerna, eftersom ord och checklistor kommer med när de publiceras.
    const ovriga = [...glossaryPaths(await createGlossaryStore().read()), ...checklistPaths(await createChecklistStore().read())];
    assert.deepEqual(await vagar(port), [...INDEXED_PATHS, ...raknare, ...artiklar, ...ovriga]);
  });
  await t.test('utan artiklar', async (t2) => {
    const utan = createRequestHandler(undefined, TOMMA_LAGER);
    const port = await useSeoServer(t2, { NODE_ENV: undefined, APP_URL: undefined }, utan);
    assert.deepEqual(await vagar(port), [...INDEXED_PATHS, ...raknare]);
  });
});
