import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { MORTGAGE_KEYS } from '../src/core/mortgage.js';
import { MUNICIPALITY_TAX, taxTableFor } from '../src/core/municipalities.js';
import { ROTRUT_KEYS } from '../src/core/rotrut.js';
import { STUDENT_KEYS } from '../src/core/student-loan.js';
import { WAGE_KEYS } from '../src/core/wage.js';
import { yearSources } from '../src/core/yearly-values.js';
import { CALCULATION_NOTE, CALCULATORS, CALCULATOR_PATHS, EMBED_PATHS, renderCalculatorPage } from '../src/server/calculators.js';
import { closeDatabase } from '../src/server/db.js';
import { createGlossaryStore } from '../src/server/glossary.js';
import { getWebDir } from '../src/server/paths.js';
import { createRequestHandler, createServer } from '../src/server/server.js';
import { TOMMA_LAGER } from './helpers/innehall.js';
import { assertShareImage } from './helpers/png.js';
import { avkodaTecken, readTemplate, synligText } from './helpers/sidor.js';
import { attributeMap } from './helpers/tema.js';

// ARKITEKTUR.md, "Etapp 3": (E3-6), (E3-7) och, för omgång 2, (E4-9).

const PAGE_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const IDAG = '2026-12-29';
const SKRIPT = '<script type="module" src="/raknesida.js"></script>';

// [sökväg, h1, titel, beskrivning]
const SIDOR = [
  ['/rakna', 'Räkna', 'Ekonomiska räknare, gratis och utan konto',
    'Räkna på lön efter skatt, bolån, rot och rut, studielån, ränta på ränta, elavtal och vad bilen kostar. Gratis och utan konto.'],
  ['/rakna/ranta-pa-ranta', 'Ränta på ränta', 'Ränta på ränta: räkna på ditt sparande',
    'Räkna ut vad ett startbelopp och ett månadssparande kan växa till med ränta på ränta. Se beloppet år för år i diagram och tabell.'],
  ['/rakna/lan', 'Lån och amortering', 'Räkna på lån och amortering',
    'Räkna ut vad ett lån kostar per månad med löptid eller fast amortering, hur mycket räntan blir totalt och hur skulden minskar år för år.'],
  ['/rakna/valuta', 'Räkna om valuta', 'Valutaomräknare med Riksbankens kurs',
    'Räkna om kronor till dollar, euro, pund och andra valutor, och tillbaka. Med kurs från Sveriges riksbank och datumet för kursen.'],
  ['/rakna/elkostnad', 'Vad kostar elen?', 'Elkostnad: fast eller rörligt elavtal',
    'Räkna ut vad elen kostar per månad och år, och jämför ett fast och ett rörligt elavtal med din egen förbrukning och dina egna priser.'],
  ['/rakna/bilkostnad', 'Vad kostar bilen?', 'Vad kostar bilen per mil?',
    'Räkna ut vad bilen kostar per mil, per månad och per år med bränsle, försäkring, skatt, värdeminskning och ränta på billånet.'],
  ['/rakna/lon-efter-skatt', 'Lön efter skatt', 'Lön efter skatt per kommun',
    'Räkna ut lönen efter skatt för din kommun, med skatten i kronor och procent. Bygger på Skatteverkets skattetabeller.'],
  ['/rakna/bolan', 'Vad har du råd att köpa?', 'Bolånekalkyl: vad har du råd med?',
    'Räkna ut hur dyr bostad inkomsten och kontantinsatsen räcker till, och vad månadskostnaden blir om räntan stiger.'],
  ['/rakna/rot-och-rut', 'Rotavdrag och rutavdrag', 'Räkna ut rotavdrag och rutavdrag',
    'Räkna ut avdraget för rot och rut och vad du betalar själv, med procenten och taken från Skatteverket.'],
  ['/rakna/csn', 'Återbetalning av studielån', 'CSN: räkna på återbetalningen',
    'Räkna ut ungefär hur mycket du betalar tillbaka på studielånet per år, med din skuld och ålder. Gäller lån från 2022.']
];

const KORT = [
  ['/rakna/ranta-pa-ranta', 'Ränta på ränta', 'Se hur ett sparande kan växa år för år.'],
  ['/rakna/lan', 'Lån och amortering', 'Månadskostnad, ränta och plan år för år.'],
  ['/raknare', 'Jämför två lån', 'Kostnad per månad, totalt och effektiv ränta.'],
  ['/rakna/valuta', 'Räkna om valuta', 'Kronor till andra valutor och tillbaka.'],
  ['/rakna/elkostnad', 'Vad kostar elen?', 'Jämför fast och rörligt elavtal.'],
  ['/rakna/bilkostnad', 'Vad kostar bilen?', 'Kostnaden per mil, månad och år.'],
  ['/rakna/lon-efter-skatt', 'Lön efter skatt', 'Vad du får ut per månad och år.'],
  ['/rakna/bolan', 'Vad har du råd att köpa?', 'Hur dyr bostad pengarna räcker till.'],
  ['/rakna/rot-och-rut', 'Rotavdrag och rutavdrag', 'Avdraget och vad du betalar själv.'],
  ['/rakna/csn', 'Återbetalning av studielån', 'Ungefär vad du betalar per år.']
];

globalThis.fetch = async () => {
  throw new Error('testet får inte anropa fetch');
};

// Bara ett element får köra kod; JSON-LD är text.
const korbara = (html) => [...html.matchAll(/<script\b.*?<\/script>/gs)].map(([tagg]) => tagg).filter((tagg) => !tagg.startsWith('<script type="application/ld+json">'));

function hamta(port, rawPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, agent: false, headers }, (res) => {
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
async function starta(t, today = () => IDAG, stores) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-rakna-'));
  const databas = path.join(dir, 'databas');
  const wanted = { HEMOCHEKONOMI_DB_FILE: databas, DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined };
  const previous = Object.fromEntries(Object.keys(wanted).map((name) => [name, process.env[name]]));
  setEnv(wanted);
  const server = createServer(createRequestHandler(today, stores));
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
  return { bas: `http://127.0.0.1:${port}`, databas, get: (rawPath, headers) => hamta(port, rawPath, headers) };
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
    assert.deepEqual(korbara(body), sokvag === '/rakna' ? [] : [SKRIPT], sokvag);
    assert.equal(CALCULATION_NOTE, 'Beräkningarna är förenklade och inte finansiell rådgivning.');
    assert.equal(body.split(CALCULATION_NOTE).length - 1, 1, `${sokvag}: ansvarstexten`);
    assert.equal(body.includes('{{'), false, sokvag);
  }
  await assert.rejects(fs.access(databas), undefined, 'en sida öppnade databasen');
});

test('(E7-1) varje räknare har sitt JSON-LD i läge A och B, listan har inget, och läge C har inget', async (t) => {
  const { bas, get } = await starta(t);
  const kontrollera = async (adress) => {
    for (const [sokvag, rubrik, , beskrivning] of SIDOR) {
      const data = [...(await get(sokvag)).body.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map(([, text]) => JSON.parse(text));
      assert.deepEqual(data, sokvag === '/rakna' || adress === null ? [] : [{
        '@context': 'https://schema.org', '@type': 'WebApplication', name: rubrik, description: beskrivning, url: `${adress}${sokvag}`,
        inLanguage: 'sv', applicationCategory: 'FinanceApplication', operatingSystem: 'Webbläsare',
        browserRequirements: 'Kräver JavaScript.', isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'SEK' },
        publisher: { '@type': 'Organization', name: 'Hem och Ekonomi', url: `${adress}/` }
      }], `${adress} ${sokvag}`);
    }
  };
  await kontrollera(bas);
  process.env.NODE_ENV = 'production';
  await kontrollera(null);
  process.env.APP_URL = 'https://exempel.test';
  await kontrollera('https://exempel.test');
});

test('(E7-4) varje sida har sin egen delningsbild, med måtten i taggarna', async (t) => {
  const { bas, get } = await starta(t);
  const bilder = [];
  for (const [sokvag, rubrik] of SIDOR) {
    const taggar = meta((await get(sokvag)).body);
    const bild = taggar.get('og:image').slice(bas.length);
    assert.equal(bild, `/bilder/delning-${sokvag.split('/').pop()}.png`);
    assert.equal(taggar.get('og:image:alt'), `Rubriken ${rubrik} på ljusblå bakgrund, med loggan för Hem och Ekonomi.`);
    const svar = await get(bild);
    assertShareImage(taggar, svar, sokvag);
    bilder.push(svar.raw.toString('base64'));
  }
  assert.equal(new Set(bilder).size, SIDOR.length, 'två sidor har samma bild');
});

const EMBED_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors *";
const INBADDADE = ['ranta-pa-ranta', 'lan', 'elkostnad', 'bilkostnad', 'lon-efter-skatt', 'bolan', 'rot-och-rut', 'csn'];

test('(E7-6) de inbäddade räknarna får visas i en ram, och allt annat under /badda-in vägras', async (t) => {
  const { get } = await starta(t);
  assert.deepEqual([...EMBED_PATHS], INBADDADE.map((namn) => `/badda-in/${namn}`));
  const huvuden = ({ headers }) => ['content-security-policy', 'x-frame-options', 'x-robots-tag', 'cache-control', 'x-content-type-options', 'referrer-policy']
    .map((namn) => headers[namn]);
  const vantat = [EMBED_POLICY, undefined, 'noindex', 'no-cache', 'nosniff', 'same-origin'];
  for (const sokvag of EMBED_PATHS) {
    const svar = await get(sokvag);
    // inbaddad.html kan ha CRLF, beroende på hur filen checkades ut.
    svar.body = svar.body.replaceAll('\r\n', '\n');
    assert.deepEqual([svar.status, svar.headers['content-type'], ...huvuden(svar)], [200, 'text/html; charset=utf-8', ...vantat], sokvag);
    const andra = await get(sokvag, { 'If-None-Match': svar.headers.etag });
    assert.deepEqual([andra.status, andra.body, ...huvuden(andra)], [304, '', ...vantat], sokvag);
    assert.equal(svar.body.includes('{{'), false, sokvag);
    const { heading, title, path: egen } = CALCULATORS.find((entry) => entry.path === sokvag.replace('/badda-in', '/rakna'));
    assert.ok(svar.body.includes(`<title>${title} | Hem och Ekonomi</title>\n    <base target="_blank" />\n`), sokvag);
    assert.ok(svar.body.includes(`<main class="block block-smal inbaddad">\n<h1>${heading}</h1>\n<div class="artikel-ruta" id="rakna-ruta"`), sokvag);
    assert.ok(svar.body.includes(`<p class="artikel-ansvar">${CALCULATION_NOTE}</p>\n<p class="artikel-not">Räknaren kommer från <a href="${egen}">Hem och Ekonomi</a>.</p>\n    </main>`), sokvag);
    assert.deepEqual([/<header|<footer|canonical|og:/.test(svar.body), korbara(svar.body)], [false, [SKRIPT]], sokvag);
  }
  for (const sokvag of ['/badda-in', '/badda-in/', '/badda-in/valuta', '/badda-in/lan/', '/badda-in/LAN', '/badda-in/finns-inte', '/badda-in%2flan', '/badda-in/inbaddad.html']) {
    const svar = await get(sokvag);
    assert.deepEqual([svar.status, svar.body, svar.headers['x-frame-options']], [404, '', 'DENY'], sokvag);
    assert.match(svar.headers['content-security-policy'], /frame-ancestors 'none'$/, sokvag);
  }
});

test('(E7-8) en inbäddad räknare läser inte sessionen, sätter ingen kaka och öppnar inte databasen', async (t) => {
  const { databas, get } = await starta(t);
  for (const sokvag of EMBED_PATHS) {
    const utan = await get(sokvag);
    const med = await get(sokvag, { Cookie: 'hemochekonomi_session=11111111-1111-4111-8111-111111111111' });
    assert.deepEqual([med.body, med.headers.etag, med.headers['set-cookie']], [utan.body, utan.headers.etag, undefined], sokvag);
    assert.equal(utan.headers['set-cookie'], undefined, sokvag);
  }
  await assert.rejects(fs.access(databas), undefined, 'en inbäddad sida öppnade databasen');
});

test('(E7-9) räknarens sida har koden att kopiera, med adressen från APP_URL, och valutan och läge C har ingen', async (t) => {
  // Utan ordlista: raden med ord prövas i (E8-4).
  const { get } = await starta(t, () => IDAG, TOMMA_LAGER);
  const koden = (html) => /<pre class="inbaddad-kod" tabindex="0"><code>([^<]*)<\/code><\/pre>/.exec(html);
  Object.assign(process.env, { NODE_ENV: 'production', APP_URL: 'https://exempel.test' });
  for (const { path: sokvag, heading } of CALCULATORS) {
    const { body } = await get(sokvag);
    const inbaddad = sokvag.replace('/rakna/', '/badda-in/');
    if (sokvag === '/rakna/valuta') {
      assert.deepEqual([koden(body), body.includes('badda-in')], [null, false]);
      continue;
    }
    assert.equal(avkodaTecken(koden(body)[1]), avkodaTecken(`<iframe src="https://exempel.test${inbaddad}" title="${heading}, räknare från Hem och Ekonomi" width="100%" height="700" loading="lazy"></iframe>
<p>Räknare från <a href="https://exempel.test${sokvag}">Hem och Ekonomi</a></p>`), sokvag);
    assert.ok(body.includes(`<details class="raknare-plan"><summary>Visa räknaren på din egen webbplats</summary>
<p class="artikel-not">Kopiera koden och klistra in den på din sida. Räknaren är gratis, sätter inga kakor och sparar inte det som skrivs in.</p>
${koden(body)[0]}
</details>
<p><a href="/rakna">Fler räknare</a></p>`), sokvag);
    const { src } = Object.fromEntries(attributeMap(/<iframe[^>]*>/.exec(avkodaTecken(koden(body)[1]))[0]));
    assert.equal((await get(src.slice('https://exempel.test'.length))).status, 200, src);
  }
  const css = (await fs.readFile(path.join(getWebDir(), 'landning.css'), 'utf8')).replaceAll('\r\n', '\n');
  for (const [selektor, deklaration] of [['.inbaddad-kod', 'overflow-x: auto'], ['.inbaddad-kod', 'user-select: all'], ['.artikel .block > details', 'background-image: none']]) {
    const start = css.indexOf(`\n${selektor} {`);
    assert.ok(start !== -1 && css.slice(start, css.indexOf('}', start)).includes(`\n  ${deklaration};\n`), `${selektor}: ${deklaration}`);
  }
  assert.equal((await get('/rakna')).body.includes('badda-in'), false);
  delete process.env.APP_URL;
  assert.equal((await get('/rakna/lan')).body.includes('badda-in'), false, 'läge C');
});

test('(E8-4) räknarens sida länkar till de ord som finns, och varje ord i listan har en fil', async () => {
  const template = await readTemplate();
  const alla = await createGlossaryStore().read();
  const sidan = (sokvag, words) => renderCalculatorPage(template, sokvag, IDAG, { words });
  const LAN = [['amortering', 'amortering'], ['annuitetslan', 'annuitetslån'], ['effektiv-ranta', 'effektiv ränta']];
  const raden = (ord) => `<p>Ord att känna till: ${ord.map(([slug, word]) => `<a href="/ordlista/${slug}">${word}</a>`).join(', ')}</p>\n<p><a href="/rakna">Fler räknare</a></p>`;
  assert.ok(sidan('/rakna/lan', alla).includes(raden(LAN)));
  assert.ok(sidan('/rakna/lan', alla.filter(({ slug }) => slug === 'annuitetslan')).includes(raden([LAN[1]])));
  assert.equal(sidan('/rakna/lan', alla.filter(({ slug }) => slug === 'isk')).includes('Ord att känna till'), false);
  const farligt = [{ slug: 'annuitetslan', word: '<b>"x"</b>&' }];
  assert.ok(sidan('/rakna/lan', farligt).includes(raden([['annuitetslan', '&lt;b&gt;&quot;x&quot;&lt;/b&gt;&amp;']])));
  assert.equal(sidan('/rakna/elkostnad', alla).includes('Ord att känna till'), false);
  assert.deepEqual(CALCULATORS.flatMap(({ words }) => words).filter((slug) => !alla.some((ord) => ord.slug === slug)), []);
  assert.deepEqual(CALCULATORS.map(({ words }) => words.length), [2, 3, 0, 0, 0, 1, 4, 0, 1]);
});

test('(E3-6) andra sökvägar än exakt sidornas ger 404 utan kropp', async (t) => {
  const { get } = await starta(t);
  for (const rawPath of ['/rakna/', '/rakna/lan/', '/Rakna', '/rakna/LAN', '/rakna/finns-inte', '/rakna/lan/x', '/raknax', '/rakna%2flan']) {
    const { status, headers, body } = await get(rawPath);
    assert.deepEqual([status, body, headers['content-type']], [404, '', undefined], rawPath);
  }
  const template = await readTemplate();
  for (const annat of ['/raknare', '/rakna/', '/rakna/lan/', undefined, 'growth']) {
    assert.equal(renderCalculatorPage(template, annat, IDAG), null, String(annat));
  }
});

test('(E3-7) titlarna och beskrivningarna har rätt längd', async () => {
  const template = await readTemplate();
  for (const sokvag of CALCULATOR_PATHS) {
    const html = renderCalculatorPage(template, sokvag, IDAG);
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
      // Källorna hämtas aldrig av testet: (E4-9) och (FOT14) prövar adresserna.
      if (href.startsWith('https://')) {
        continue;
      }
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

const ARSSIDOR = [
  ['/rakna/lon-efter-skatt', 'wage', [...yearSources(WAGE_KEYS, 2027), MUNICIPALITY_TAX[0]]],
  ['/rakna/bolan', 'mortgage', yearSources(MORTGAGE_KEYS, 2027)],
  ['/rakna/rot-och-rut', 'rotrut', yearSources(ROTRUT_KEYS, 2027)],
  ['/rakna/csn', 'student', yearSources(STUDENT_KEYS, 2027)]
];

test('(E4-9) servern väljer året med sin egen dag och skriver det på sidan', async (t) => {
  let idag = IDAG;
  const { get } = await starta(t, () => idag);
  for (const [dag, text] of [
    ['2026-12-29', 'Värdena gäller från den 1 januari 2027.'],
    ['2027-01-01', 'Värdena gäller 2027.'],
    ['2028-01-01', 'Vi har inte lagt in värdena för 2028 ännu. Räknaren använder värdena för 2027, så svaret kan vara fel.']
  ]) {
    idag = dag;
    for (const [sokvag, key] of ARSSIDOR) {
      const { body } = await get(sokvag);
      assert.ok(body.includes(`<div class="artikel-ruta" id="rakna-ruta" data-rakna="${key}" data-ar="2027" hidden>\n<h2>Din beräkning</h2>\n<p class="artikel-not" id="rakna-ar">${text}</p>`), `${dag} ${sokvag}`);
    }
  }
  assert.equal((await get('/rakna/lan')).body.includes('data-ar'), false);
});

test('(E4-9) källorna står sist i rutan, med länk och dagen de lästes', async () => {
  const template = await readTemplate();
  for (const [sokvag, , kallor] of ARSSIDOR) {
    const html = renderCalculatorPage(template, sokvag, IDAG);
    const rader = kallor.map(({ source, page, url, checked }) => `  <li><a href="${url}">${source}: ${page}</a>, läst ${checked}.</li>`);
    assert.ok(html.includes(`<p class="artikel-not">Källor:</p>\n<ul class="artikel-summor" id="rakna-kallor">\n${rader.join('\n')}\n</ul>\n</div>\n<noscript>`), sokvag);
    assert.equal([...html.matchAll(/href="https:\/\//g)].length, kallor.length + (['/rakna/rot-och-rut', '/rakna/csn'].includes(sokvag) ? 1 : 0), sokvag);
  }
});

test('(E4-9) landning.css låter bolånetabellens rubriker brytas, så att den får plats på en telefon', async () => {
  const css = (await fs.readFile(path.join(getWebDir(), 'landning.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.ok(css.includes('\n#calc-mortgage-result caption {\n  text-align: left;\n}\n\n#calc-mortgage-result th {\n  white-space: normal;\n}\n'));
  assert.ok(css.includes('\n#calc-mortgage-result th,\n#calc-mortgage-result td {\n  padding-right: 0.25rem;\n  padding-left: 0.25rem;\n}\n'));
});

test('(E4-9) kommunerna är 290 val i svensk ordning, bara på lönesidan', async () => {
  const template = await readTemplate();
  const val = (sokvag) => [...renderCalculatorPage(template, sokvag, IDAG).matchAll(/<option value="(\d{4})-(\d{2})">([^<]*)<\/option>/g)].map((traff) => traff.slice(1));
  const kommuner = val('/rakna/lon-efter-skatt');
  assert.equal(kommuner.length, 290);
  const facit = new Map(MUNICIPALITY_TAX[0].rows.map(([code, name, rate]) => [code, [String(taxTableFor(rate)), name]]));
  for (const [code, table, name] of kommuner) {
    assert.deepEqual([table, name], facit.get(code));
  }
  assert.deepEqual(kommuner.find(([, , name]) => name === 'Heby'), ['0331', '35', 'Heby']);
  const platser = ['Ale', 'Ystad', 'Åre', 'Älmhult', 'Öckerö', 'Övertorneå'].map((namn) => kommuner.findIndex(([, , name]) => name === namn));
  assert.deepEqual(platser, [...platser].sort((a, b) => a - b));
  assert.deepEqual([platser[0], platser.at(-1)], [0, 289]);
  assert.ok(renderCalculatorPage(template, '/rakna/lon-efter-skatt', IDAG).includes('name="municipality">\n    <option value="">Välj kommun</option>\n'));
  for (const sokvag of CALCULATOR_PATHS.filter((annan) => annan !== '/rakna/lon-efter-skatt')) {
    assert.deepEqual(val(sokvag), [], sokvag);
  }
});

test('(E4-9) fälten och texterna på de fyra sidorna, med talen ur årsvärdena', async () => {
  const template = await readTemplate();
  const sidan = (namn) => renderCalculatorPage(template, `/rakna/${namn}`, IDAG);
  for (const [namn, falt, delar] of [
    ['lon-efter-skatt', [
      ['calc-wage-salary', 'salarySek', 'Lön före skatt per månad (kr)'],
      ['calc-wage-municipality', 'municipality', 'Kommun'],
      ['calc-wage-table', 'table', 'Skattetabell (valfritt)']
    ], [
      'Den står ofta på lönebeskedet. Lämna tomt så väljer vi tabellen för kommunen, utan avgift till Svenska kyrkan eller ett annat trossamfund.',
      'för den som inte har fyllt 67 år när året börjar.',
      '<li>Lön efter skatt per månad: <strong id="calc-wage-net"></strong></li>', '<li>Skatt per månad: <span id="calc-wage-tax"></span></li>',
      '<li>Skatt i procent: <span id="calc-wage-percent"></span></li>', '<li>Lön efter skatt per år: <span id="calc-wage-year-net"></span></li>',
      '<li>Skatt per år: <span id="calc-wage-year-tax"></span></li>', '<li>Skattetabell: <span id="calc-wage-used-table"></span></li>'
    ]],
    ['bolan', [
      ['calc-mortgage-income', 'incomeSek', 'Hushållets inkomst efter skatt per månad (kr)'],
      ['calc-mortgage-expenses', 'expensesSek', 'Andra utgifter per månad (kr)'],
      ['calc-mortgage-fee', 'feeSek', 'Avgift eller drift för bostaden per månad (kr, valfritt)'],
      ['calc-mortgage-down', 'downPaymentSek', 'Kontantinsats (kr)'],
      ['calc-mortgage-rate', 'ratePercent', 'Ränta (%)']
    ], [
      'Lånet får vara högst 90 procent av priset. Är det över 70 procent amorterar du minst 2 procent av lånet per år, och över 50 procent minst 1 procent.',
      'Kvar är det som återstår av inkomsten när alla utgifter är betalda. Ett minustecken betyder att pengarna inte räcker.',
      '<caption>Per månad</caption><thead><tr><th scope="col">Ränta</th><th scope="col">Räntekostnad</th><th scope="col">Hela kostnaden</th><th scope="col">Kvar</th></tr></thead>',
      '<li>Högsta pris innan pengarna tar slut: <strong id="calc-mortgage-price"></strong></li>\n    <li class="artikel-not" id="calc-mortgage-limit"></li>\n',
      '<p class="artikel-not" id="calc-mortgage-blank"></p>', '<li>Varav lån: <span id="calc-mortgage-loan"></span></li>',
      '<li>Lånets del av priset: <span id="calc-mortgage-share"></span></li>', '<li>Kostnad per månad med avgiften: <span id="calc-mortgage-cost"></span></li>',
      '<li>Varav amortering: <span id="calc-mortgage-amortization"></span></li>', '<li>Ungefärligt ränteavdrag per månad: <span id="calc-mortgage-relief"></span></li>'
    ]],
    ['rot-och-rut', [
      ['calc-rotrut-kind', 'kind', 'Avdrag'],
      ['calc-rotrut-labor', 'laborSek', 'Arbetskostnad med moms (kr)'],
      ['calc-rotrut-other', 'otherSek', 'Material, resor och annat med moms (kr, valfritt)'],
      ['calc-rotrut-used-rot', 'usedRotSek', 'Rotavdrag du redan har fått i år (kr, valfritt)'],
      ['calc-rotrut-used-rut', 'usedRutSek', 'Rutavdrag du redan har fått i år (kr, valfritt)']
    ], [
      '<option value="rot">Rot, till exempel renovering</option>\n    <option value="rut">Rut, till exempel städning</option>',
      'Rotavdraget är 30 procent och rutavdraget 50 procent av arbetskostnaden med moms.',
      'Tillsammans är avdragen högst 75\u00a0000\u00a0kr per person och år, och rot högst 50\u00a0000\u00a0kr.',
      '<li>Du betalar: <strong id="calc-rotrut-pay"></strong></li>', '<li>Avdrag: <span id="calc-rotrut-deduction"></span></li>',
      '<li>Kvar av avdraget i år: <span id="calc-rotrut-left"></span></li>',
      'Läs mer om <a href="https://www.skatteverket.se/privat/fastigheterochbostad/rotarbeteochrutarbete/safungerarrutavdraget.4.d5e04db14b6fef2c866097.html">rutavdraget hos Skatteverket</a>.'
    ]],
    ['csn', [
      ['calc-student-debt', 'debtSek', 'Studieskuld (kr)'],
      ['calc-student-age', 'age', 'Ålder du fyller 2027'],
      ['calc-student-first', 'firstYear', 'Första året du betalade tillbaka (valfritt)']
    ], [
      'De betalas tillbaka på 25 år, eller till och med det år du fyller 64, och beloppet ökar med 2 procent per år. CSN visar inte sin exakta formel,',
      '<li>Ungefär per år: <strong id="calc-student-year"></strong></li>', '<li>Avgift till CSN per år: <span id="calc-student-fee"></span></li>',
      '<li>Ungefär per månad med avgiften: <span id="calc-student-month"></span></li>', '<p id="calc-student-time"></p>',
      '<p class="artikel-not">Lämna tomt om du börjar betala 2027.</p>', 'Är ett enda år kvar är beloppet hela skulden.',
      '<a href="https://www.csn.se/betala-tillbaka/betala-tillbaka-studielan.html">Räkna exakt hos CSN</a>'
    ]]
  ]) {
    const html = sidan(namn);
    assert.deepEqual(
      [...html.matchAll(/<label for="([^"]*)">([^<]*)<\/label>\n  <(?:input|select) id="([^"]*)" name="([^"]*)"/g)].map(([, etikettFor, etikett, id, name]) => {
        assert.equal(etikettFor, id);
        return [id, name, etikett];
      }),
      falt,
      namn
    );
    assert.match(html, /<form class="raknare-form" id="calc-[a-z]+-form" novalidate autocomplete="off">/);
    for (const del of delar) {
      assert.ok(html.includes(del), del);
    }
  }
});
