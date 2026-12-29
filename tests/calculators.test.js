import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { CALCULATION_NOTE, CALCULATORS, CALCULATOR_PATHS, renderCalculatorPage } from '../src/server/calculators.js';
import { closeDatabase } from '../src/server/db.js';
import { getWebDir } from '../src/server/paths.js';
import { createRequestHandler, createServer } from '../src/server/server.js';
import { avkodaTecken, readTemplate, synligText } from './helpers/sidor.js';
import { attributeMap } from './helpers/tema.js';

// ARKITEKTUR.md, "Etapp 3": (E3-6) och (E3-7).

const PAGE_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const SKRIPT = '<script type="module" src="/raknesida.js"></script>';

// [sökväg, h1, titel, beskrivning]
const SIDOR = [
  ['/rakna', 'Räkna', 'Ekonomiska räknare, gratis och utan konto',
    'Räkna på ränta på ränta, lån, valuta, elavtal och vad bilen kostar. Gratis, på svenska och utan konto.'],
  ['/rakna/ranta-pa-ranta', 'Ränta på ränta', 'Ränta på ränta: räkna på ditt sparande',
    'Räkna ut vad ett startbelopp och ett månadssparande kan växa till med ränta på ränta. Se beloppet år för år i diagram och tabell.'],
  ['/rakna/lan', 'Lån och amortering', 'Räkna på lån och amortering',
    'Räkna ut vad ett lån kostar per månad med löptid eller fast amortering, hur mycket räntan blir totalt och hur skulden minskar år för år.'],
  ['/rakna/valuta', 'Räkna om valuta', 'Valutaomräknare med Riksbankens kurs',
    'Räkna om kronor till dollar, euro, pund och andra valutor, och tillbaka. Med kurs från Sveriges riksbank och datumet för kursen.'],
  ['/rakna/elkostnad', 'Vad kostar elen?', 'Elkostnad: fast eller rörligt elavtal',
    'Räkna ut vad elen kostar per månad och år, och jämför ett fast och ett rörligt elavtal med din egen förbrukning och dina egna priser.'],
  ['/rakna/bilkostnad', 'Vad kostar bilen?', 'Vad kostar bilen per mil?',
    'Räkna ut vad bilen kostar per mil, per månad och per år med bränsle, försäkring, skatt, värdeminskning och ränta på billånet.']
];

const KORT = [
  ['/rakna/ranta-pa-ranta', 'Ränta på ränta', 'Se hur ett sparande kan växa år för år.'],
  ['/rakna/lan', 'Lån och amortering', 'Månadskostnad, ränta och plan år för år.'],
  ['/raknare', 'Jämför två lån', 'Kostnad per månad, totalt och effektiv ränta.'],
  ['/rakna/valuta', 'Räkna om valuta', 'Kronor till andra valutor och tillbaka.'],
  ['/rakna/elkostnad', 'Vad kostar elen?', 'Jämför fast och rörligt elavtal.'],
  ['/rakna/bilkostnad', 'Vad kostar bilen?', 'Kostnaden per mil, månad och år.']
];

globalThis.fetch = async () => {
  throw new Error('testet får inte anropa fetch');
};

function hamta(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, agent: false }, (res) => {
      const delar = [];
      res.on('data', (del) => delar.push(del));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(delar).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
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

// Databasen pekas på en katalog som inte finns, så att det syns om en sida öppnar den.
async function starta(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-rakna-'));
  const databas = path.join(dir, 'databas');
  const wanted = { HEMOCHEKONOMI_DB_FILE: databas, DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined };
  const previous = Object.fromEntries(Object.keys(wanted).map((name) => [name, process.env[name]]));
  setEnv(wanted);
  const server = createServer(createRequestHandler(() => '2026-12-29'));
  t.after(async () => {
    await new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    });
    await closeDatabase();
    setEnv(previous);
    await fs.rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  return { bas: `http://127.0.0.1:${port}`, databas, get: (rawPath) => hamta(port, rawPath) };
}

function meta(html) {
  return new Map([...html.matchAll(/<meta\b[^>]*>/g)]
    .map(([tagg]) => attributeMap(tagg))
    .map((attribut) => [attribut.get('property') ?? attribut.get('name'), attribut.get('content')]));
}

test('(E3-6) varje sida har sina huvuden, sin titel, sina taggar och sitt skript, utan databasen', async (t) => {
  const { bas, databas, get } = await starta(t);
  assert.deepEqual([...CALCULATOR_PATHS], SIDOR.map(([sokvag]) => sokvag));
  for (const [sokvag, rubrik, titel, beskrivning] of SIDOR) {
    const { status, headers, body } = await get(`${sokvag}?q=1`);
    assert.deepEqual(
      [status, headers['content-type'], headers['content-security-policy'], headers['content-length'], headers['x-robots-tag']],
      [200, 'text/html; charset=utf-8', PAGE_POLICY, String(Buffer.byteLength(body)), undefined],
      sokvag
    );
    const taggar = meta(body);
    const helTitel = `${titel} | Hem och Ekonomi`;
    assert.ok(body.includes(`<title>${helTitel}</title>`), sokvag);
    assert.deepEqual(
      ['description', 'og:title', 'og:description', 'og:url', 'og:type'].map((namn) => taggar.get(namn)),
      [beskrivning, helTitel, beskrivning, `${bas}${sokvag}`, 'website'],
      sokvag
    );
    assert.ok(body.includes(`<link rel="canonical" href="${bas}${sokvag}" />`), sokvag);
    assert.deepEqual([...body.matchAll(/<h1\b[^>]*>([^<]*)/g)].map((traff) => traff[1]), [rubrik], sokvag);
    assert.deepEqual([...body.matchAll(/<script\b.*?<\/script>/gs)].map(([tagg]) => tagg), sokvag === '/rakna' ? [] : [SKRIPT], sokvag);
    assert.equal(CALCULATION_NOTE, 'Beräkningarna är förenklade och inte finansiell rådgivning.');
    assert.equal(body.split(CALCULATION_NOTE).length - 1, 1, `${sokvag}: ansvarstexten`);
    assert.equal(body.includes('{{'), false, sokvag);
  }
  await assert.rejects(fs.access(databas), undefined, 'en sida öppnade databasen');
});

test('(E3-6) andra sökvägar än exakt sidornas ger 404 utan kropp', async (t) => {
  const { get } = await starta(t);
  for (const rawPath of ['/rakna/', '/rakna/lan/', '/Rakna', '/rakna/LAN', '/rakna/finns-inte', '/rakna/lan/x', '/raknax', '/rakna%2flan']) {
    const { status, headers, body } = await get(rawPath);
    assert.deepEqual([status, body, headers['content-type']], [404, '', undefined], rawPath);
  }
  const template = await readTemplate();
  for (const annat of ['/raknare', '/rakna/', '/rakna/lan/', undefined, 'growth']) {
    assert.equal(renderCalculatorPage(template, annat), null, String(annat));
  }
});

test('(E3-7) titlarna och beskrivningarna har rätt längd', async () => {
  const template = await readTemplate();
  for (const sokvag of CALCULATOR_PATHS) {
    const html = renderCalculatorPage(template, sokvag);
    const titel = [...avkodaTecken(/<title>([^<]*)<\/title>/.exec(html)[1])].length;
    const beskrivning = [...avkodaTecken(meta(html).get('description'))].length;
    assert.ok(titel >= 30 && titel <= 60, `${sokvag}: titeln har ${titel} tecken`);
    assert.ok(beskrivning >= 70 && beskrivning <= 160, `${sokvag}: beskrivningen har ${beskrivning} tecken`);
  }
});

test('(E3-7) samlingssidan har ett kort per räknare och ett för /raknare, och varje länk ger 200', async (t) => {
  const { get } = await starta(t);
  const { body } = await get('/rakna');
  const kort = [...body.matchAll(/<li class="artikel-kort">(.*?)<\/li>/gs)].map(([, inre]) => [
    ...(/<h2><a href="([^"]*)">([^<]*)<\/a><\/h2>/.exec(inre)).slice(1),
    /<p class="artikel-kort-ingress">([^<]*)<\/p>/.exec(inre)[1]
  ]);
  assert.deepEqual(kort, KORT);
  assert.equal(CALCULATORS.length, KORT.length - 1);
  assert.equal(body.includes('artikel-kort-bild'), false);
  assert.ok(synligText(body).includes('Gratis räknare för sparande, lån och vardagens kostnader. Du behöver inget konto.'));
  assert.ok(body.includes('<p>Har du ett konto kan du också räkna ut vad du behöver spara till ett mål, <a href="/app?rakna">i appen</a>.</p>'));
  for (const sokvag of CALCULATOR_PATHS) {
    const sida = (await get(sokvag)).body;
    for (const [, href] of sida.matchAll(/<a\b[^>]*\bhref="([^"#]+)/g)) {
      assert.equal((await get(href)).status, 200, `${sokvag}: ${href}`);
    }
    assert.equal(sida.includes('<p><a href="/rakna">Fler räknare</a></p>'), sokvag !== '/rakna', sokvag);
    assert.equal(sida.includes('<a href="/raknare">Öppna räknaren för lån och avbetalning</a>'), sokvag === '/rakna/lan', sokvag);
  }
});

test('(E3-7) landning.css har luften under korten och låter bilens kostnader brytas', async () => {
  const css = (await fs.readFile(path.join(getWebDir(), 'landning.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.ok(css.includes('\n.artikel-lista + p {\n  margin-top: 1.5rem;\n}\n'));
  assert.ok(css.includes('\n#calc-car-details th:first-child,\n#calc-car-details td:first-child {\n  text-align: left;\n  white-space: normal;\n}\n'));
  // Förbrukningen har en egen rad, så att priset och avgiften för samma avtal står bredvid varandra.
  const bred = css.slice(css.indexOf('\n@media (min-width: 600px) {'), css.indexOf('\n@media (min-width: 700px) {'));
  assert.ok(bred.includes('\n  #calc-electricity-form .raknare-falt:first-child {\n    grid-column: 1 / -1;\n  }\n'));
});
