import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { budgetAddedText, firstLastText, formatRateHundredths, incomeShareText, loanPlan, ringShares, validateLoanDraft } from '../src/core/loan.js';
import { formatSek } from '../src/core/money.js';
import { SAVE_ID_PATTERN } from '../src/server/save-requests.js';
import { renderPage } from '../src/server/seo.js';
import { createServer } from '../src/server/server.js';
import { createDom, createFetch, createRaknareDom, ettMakrovarv, flush, loadApp, loadRaknare, oppningstagg } from './helpers/dom.js';
import { setFrozenDay, todayIso } from './helpers/frozen-dates.js';
import { stripCssComments } from './helpers/tema.js';

// ARKITEKTUR.md del 13, spec delsteg 6, (LP1)-(LP6), (LP8)-(LP15) och (LB1)-(LB12). (LP7)
// står i tests/sidfot.test.js, tests/seo.test.js och tests/seo-sidor.test.js, och (LB8)-(LB10) i
// tests/loan-budget.test.js och tests/loan.test.js.

const WEB = (name) => fileURLToPath(new URL(`../src/web/${name}`, import.meta.url));
const IDAG = '2026-12-21';
const MANADSVAG = '/api/manad/2026-12';
const UTLOGGAD = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });
const PREFIX = ['calc-', 'calc-b-'];
const TOMTEXT = 'Fyll i pris, ränta och löptid, så visas resultatet här.';
const FALT = ['priceSek', 'downPaymentSek', 'ratePercent', 'months', 'setupFeeSek', 'monthlyFeeSek'];
const PRIS_INTE_TAL = 'Priset måste vara ett tal.';

const TOMT = Object.freeze({
  priceSek: '', downPaymentSek: '', ratePercent: '', months: '', setupFeeSek: '', monthlyFeeSek: ''
});
// K1, det kända räkneexemplet.
const LAN_A = Object.freeze({ ...TOMT, priceSek: '10000', ratePercent: '8', months: '10' });
const LAN_B = Object.freeze({
  priceSek: '20000', downPaymentSek: '1500', ratePercent: '5', months: '24', setupFeeSek: '495', monthlyFeeSek: '29'
});

const MIG = '/api/mig';
const KONTO = Object.freeze({ status: 200, json: { email: 'anna@example.se', id: 'konto-anna' } });

// manad är svaret på GET /api/manad/<månad>; null håller det kvar. mallar svarar
// på POST /api/mallar/<månad> och mig på GET /api/mig. anrop har anropen efter
// frågan om kontot, alla har också den.
async function starta(t, { manad = UTLOGGAD, mallar, mig = () => KONTO } = {}) {
  const dom = createRaknareDom();
  const anrop = [];
  const { fetch, anrop: alla } = createFetch((post) => {
    if (post.url === MIG) {
      return mig();
    }
    anrop.push(post);
    if (post.method !== 'GET') {
      return mallar(post);
    }
    return typeof manad === 'function' ? manad() : manad;
  });
  await loadRaknare(t, { document: dom.document, window: dom.window, fetch, idag: IDAG });
  await flush();
  return { dom, anrop, alla };
}

function skriv(dom, prefix, varden) {
  const form = dom.falt(`${prefix}form`);
  for (const [name, value] of Object.entries(varden)) {
    form.elements[name].value = value;
  }
  form.utlos('input');
}

function fel(dom, prefix) {
  return Object.fromEntries(
    FALT.map((field) => [field, dom.falt(`${prefix}error-${field}`).textContent]).filter(([, text]) => text !== '')
  );
}

const KORT = ['monthly', 'total', 'cost', 'effective'];

function korten(dom, prefix) {
  return KORT.map((suffix) => dom.falt(`${prefix}${suffix}`).textContent);
}

function planens(dom, prefix) {
  return dom.falt(`${prefix}plan-body`).children.map((rad) => rad.children.map((cell) => cell.textContent));
}

// Varje element raknare.js skriver i kolumnen, i läget utan giltigt resultat.
function kravTomt(dom, prefix, felrader = {}) {
  assert.equal(dom.falt(`${prefix}empty`).hidden, false, `${prefix}empty är dold`);
  assert.equal(dom.falt(`${prefix}empty`).textContent, TOMTEXT, `${prefix}empty`);
  assert.equal(dom.falt(`${prefix}cards`).hidden, true, `${prefix}cards är synlig`);
  assert.deepEqual(korten(dom, prefix), ['', '', '', ''], `${prefix}: talen i korten`);
  assert.equal(dom.falt(`${prefix}first-last`).textContent, '', `${prefix}first-last`);
  for (const suffix of ['ring', 'legend', 'plan-body']) {
    assert.equal(dom.falt(`${prefix}${suffix}`).children.length, 0, `${prefix}${suffix} är inte tom`);
  }
  assert.deepEqual(fel(dom, prefix), felrader, `${prefix}: felraderna`);
  assert.equal(dom.falt(`${prefix}member`).hidden, true, `${prefix}member är synlig`);
}

// Samma element i läget med ett giltigt resultat för utkastet.
function kravResultat(dom, prefix, utkast) {
  const { ok, value } = validateLoanDraft(utkast);
  assert.equal(ok, true, 'testets utkast är inte giltigt');
  const plan = loanPlan(value);
  const kostnad = formatSek(plan.totalInterestOre + plan.totalFeesOre);
  assert.equal(dom.falt(`${prefix}empty`).hidden, true, `${prefix}empty är synlig`);
  assert.equal(dom.falt(`${prefix}cards`).hidden, false, `${prefix}cards är dold`);
  assert.deepEqual(
    korten(dom, prefix),
    [
      formatSek(plan.regularPaymentOre),
      formatSek(plan.totalOre),
      kostnad,
      formatRateHundredths(plan.effectiveRateHundredths)
    ],
    `${prefix}: talen i korten`
  );
  assert.equal(dom.falt(`${prefix}first-last`).textContent, firstLastText(plan), `${prefix}first-last`);
  const { capitalShare, costShare } = ringShares(plan);
  const streck = costShare === 0 ? [1010, 0] : [capitalShare, costShare + 10];
  assert.equal(dom.falt(`${prefix}ring`).children.length, 1, `${prefix}ring`);
  assert.deepEqual(
    dom.falt(`${prefix}ring`).children[0].children.map((cirkel) => cirkel.getAttribute('stroke-dasharray')),
    streck.map((langd) => `${langd} 1000`),
    `${prefix}ring`
  );
  assert.deepEqual(
    dom.falt(`${prefix}legend`).children.map((rad) => rad.children[1]),
    [`Lånebelopp ${formatSek(value.loanOre)}`, `Ränta och avgifter ${kostnad}`],
    `${prefix}legend`
  );
  assert.deepEqual(
    planens(dom, prefix),
    plan.rows.map((rad) => [
      String(rad.month),
      ...[rad.paymentOre, rad.interestOre, rad.amortizationOre, rad.feeOre, rad.balanceOre].map(formatSek)
    ]),
    `${prefix}plan-body`
  );
  assert.deepEqual(fel(dom, prefix), {}, `${prefix}: felraderna`);
  assert.equal(dom.falt(`${prefix}member`).hidden, true, `${prefix}member är synlig`);
}

// Kolumnens alla element med id. Barnen jämförs på identitet, så att en kolumn
// som ritas om med samma tal också syns.
function avbild(dom, prefix) {
  return dom.ids
    .filter((id) => id.startsWith('calc-b-') === (prefix === 'calc-b-'))
    .map((id) => {
      const element = dom.falt(id);
      return { id, text: element.textContent, hidden: element.hidden, value: element.value, children: [...element.children] };
    });
}

function kravOforandrat(dom, prefix, fore) {
  const efter = avbild(dom, prefix);
  assert.equal(efter.length, fore.length);
  for (const [index, rad] of fore.entries()) {
    const nu = efter[index];
    assert.deepEqual([nu.id, nu.text, nu.hidden, nu.value], [rad.id, rad.text, rad.hidden, rad.value], `#${rad.id} ändrades`);
    assert.equal(
      nu.children.length === rad.children.length && nu.children.every((barn, i) => barn === rad.children[i]),
      true,
      `#${rad.id} ritades om`
    );
  }
}

function hamta(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: 'GET', path, agent: false, headers: { Host: `127.0.0.1:${port}` } },
      (res) => {
        const delar = [];
        res.on('data', (del) => delar.push(del));
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(delar) }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('(LP1) /raknare och /raknare.js levereras utan cookie, och andra stavningar ger 404', async (t) => {
  const miljo = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined };
  const tidigare = Object.fromEntries(Object.keys(miljo).map((name) => [name, process.env[name]]));
  const satt = (varden) => {
    for (const [name, value] of Object.entries(varden)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  };
  satt(miljo);
  t.after(() => satt(tidigare));
  const server = createServer();
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();

  const sida = await hamta(port, '/raknare');
  assert.equal(sida.status, 200);
  assert.equal(sida.headers['content-type'], 'text/html; charset=utf-8');
  const [forsta, andra] = renderPage(await fs.readFile(WEB('raknare.html'), 'utf8'), `http://127.0.0.1:${port}`, 2000).split('2000');
  const text = sida.body.toString('utf8');
  assert.equal(text.startsWith(forsta) && text.endsWith(andra), true, '/raknare är inte raknare.html genom renderPage');
  assert.match(text.slice(forsta.length, text.length - andra.length), /^\d{4}$/);
  assert.equal(text.includes(`<link rel="canonical" href="http://127.0.0.1:${port}/raknare" />`), true, 'canonical');

  const skript = await hamta(port, '/raknare.js');
  assert.equal(skript.status, 200);
  assert.equal(skript.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal(skript.body.equals(await fs.readFile(WEB('raknare.js'))), true, '/raknare.js är inte filen');

  for (const path of ['/raknare/', '/Raknare']) {
    assert.equal((await hamta(port, path)).status, 404, path);
  }
});

const IMPORTRADER = [
  "import { formatSek } from '/core/money.js';",
  "import { monthOfIsoDate, todayIso } from '/core/dates.js';",
  "import { budgetAddedText, firstLastText, formatRateHundredths, incomeShareText, loanBudgetDraft, loanPlan, ringShares, validateLoanDraft } from '/core/loan.js';"
];

test('(LP2) räknaren importerar exakt specens rader och aldrig app.js', async () => {
  const html = await fs.readFile(WEB('raknare.html'), 'utf8');
  const skript = await fs.readFile(WEB('raknare.js'), 'utf8');
  assert.equal(html.includes('app.js'), false, 'raknare.html nämner app.js');
  assert.equal(skript.includes('app.js'), false, 'raknare.js nämner app.js');
  assert.deepEqual(skript.split(/\r?\n/).filter((rad) => /\bimport\b/.test(rad)), IMPORTRADER);
});

test('(LP3) korten räknas om när ett fält ändras, medan månaden väntar och efter 401', async (t) => {
  const { dom, anrop, alla } = await starta(t, { manad: null });
  for (const prefix of PREFIX) {
    kravTomt(dom, prefix);
  }

  skriv(dom, 'calc-', LAN_A);
  kravResultat(dom, 'calc-', LAN_A);
  const forsta = korten(dom, 'calc-');
  assert.equal(forsta[0], '1\u00a0037,03\u00a0kr');

  skriv(dom, 'calc-', { ratePercent: '12' });
  kravResultat(dom, 'calc-', { ...LAN_A, ratePercent: '12' });
  for (const [index, text] of korten(dom, 'calc-').entries()) {
    assert.notEqual(text, forsta[index], `${KORT[index]} ändrades inte`);
  }

  const orord = avbild(dom, 'calc-');
  anrop[0].svara(UTLOGGAD);
  await flush();
  kravOforandrat(dom, 'calc-', orord);
  kravTomt(dom, 'calc-b-');
  assert.deepEqual(alla.map(({ method, url }) => [method, url]), [['GET', MIG], ['GET', MANADSVAG]]);
});

test('(LP3) ett lån på en månad visar hela betalningen med uppläggningsavgiften', async (t) => {
  const { dom } = await starta(t);
  const utkast = { ...TOMT, priceSek: '1000', ratePercent: '0', months: '1', setupFeeSek: '50', monthlyFeeSek: '10' };
  skriv(dom, 'calc-', utkast);
  kravResultat(dom, 'calc-', utkast);
  assert.equal(dom.falt('calc-monthly').textContent, '1\u00a0060,00\u00a0kr');
});

test('(LP4) felraderna visas för ifyllda fält, töms när felet är borta och tar bort resultatet', async (t) => {
  const { dom } = await starta(t);
  skriv(dom, 'calc-', { priceSek: 'abc' });
  kravTomt(dom, 'calc-', { priceSek: PRIS_INTE_TAL });

  skriv(dom, 'calc-', { priceSek: '  ' });
  kravTomt(dom, 'calc-');

  skriv(dom, 'calc-', { ...LAN_A, priceSek: 'abc' });
  kravTomt(dom, 'calc-', { priceSek: PRIS_INTE_TAL });
  skriv(dom, 'calc-', LAN_A);
  kravResultat(dom, 'calc-', LAN_A);

  skriv(dom, 'calc-', { downPaymentSek: '10000' });
  kravTomt(dom, 'calc-', { downPaymentSek: 'Kontantinsatsen måste vara mindre än priset.' });
  skriv(dom, 'calc-', LAN_A);
  kravResultat(dom, 'calc-', LAN_A);

  skriv(dom, 'calc-', { priceSek: 'x', downPaymentSek: 'x', ratePercent: 'x', months: 'x', setupFeeSek: 'x', monthlyFeeSek: 'x' });
  kravTomt(dom, 'calc-', {
    priceSek: PRIS_INTE_TAL,
    downPaymentSek: 'Kontantinsatsen måste vara ett tal.',
    ratePercent: 'Räntan måste vara ett tal, till exempel 4,5.',
    months: 'Löptiden måste vara ett helt antal månader.',
    setupFeeSek: 'Uppläggningsavgiften måste vara ett tal.',
    monthlyFeeSek: 'Avgiften per månad måste vara ett tal.'
  });
});

test('(LP5) ringen och förklaringen har specens element, attribut och texter', async (t) => {
  const { dom } = await starta(t);
  skriv(dom, 'calc-', LAN_A);
  const { capitalShare, costShare } = ringShares(loanPlan(validateLoanDraft(LAN_A).value));
  assert.notEqual(capitalShare, costShare);

  const [svg, ...fler] = dom.falt('calc-ring').children;
  assert.equal(fler.length, 0);
  assert.equal(oppningstagg(svg), '<svg viewBox="0 0 42 42" aria-hidden="true" focusable="false">');
  assert.deepEqual(svg.children.map(oppningstagg), [
    `<circle class="raknare-ring-kapital" cx="21" cy="21" r="15.9" pathLength="1000" stroke-dasharray="${capitalShare} 1000" stroke-dashoffset="0">`,
    `<circle class="raknare-ring-kostnad" cx="21" cy="21" r="15.9" pathLength="1000" stroke-dasharray="${costShare + 10} 1000" stroke-dashoffset="-${capitalShare}">`
  ]);
  for (const element of [svg, ...svg.children]) {
    assert.equal(element.namespace, 'http://www.w3.org/2000/svg');
  }

  const rader = dom.falt('calc-legend').children;
  assert.deepEqual(rader.map(oppningstagg), Array(2).fill('<li class="raknare-forklaring-rad">'));
  assert.deepEqual(rader.map((rad) => oppningstagg(rad.children[0])), [
    '<span class="raknare-ruta raknare-ruta-kapital">',
    '<span class="raknare-ruta raknare-ruta-kostnad">'
  ]);
  assert.deepEqual(rader.map((rad) => rad.children.slice(1)), [
    ['Lånebelopp 10\u00a0000,00\u00a0kr'],
    [`Ränta och avgifter ${dom.falt('calc-cost').textContent}`]
  ]);
  assert.notEqual(dom.falt('calc-cost').textContent, '10\u00a0000,00\u00a0kr');
});

test('(LP5) utan ränta och avgifter är kapitalet hela ringen med överlapp', async (t) => {
  const { dom } = await starta(t);
  skriv(dom, 'calc-', { ...LAN_A, ratePercent: '0' });
  const [svg] = dom.falt('calc-ring').children;
  assert.deepEqual(
    svg.children.map((cirkel) => [cirkel.getAttribute('stroke-dasharray'), cirkel.getAttribute('stroke-dashoffset')]),
    [['1010 1000', '0'], ['0 1000', '-1000']]
  );
});

test('(LP6) planen har en rad per månad med cellerna i ordning, också när löptiden kortas', async (t) => {
  const { dom } = await starta(t);
  const utkast = { ...LAN_A, setupFeeSek: '495', monthlyFeeSek: '29' };
  for (const months of ['10', '3']) {
    skriv(dom, 'calc-', { ...utkast, months });
    const rader = dom.falt('calc-plan-body').children;
    assert.deepEqual(rader.map(oppningstagg), Array(Number(months)).fill('<tr class="raknare-rad">'));
    for (const rad of rader) {
      assert.deepEqual(rad.children.map(oppningstagg), Array(6).fill('<td>'));
    }
    kravResultat(dom, 'calc-', { ...utkast, months });
  }
  const forsta = planens(dom, 'calc-')[0];
  assert.equal(new Set(forsta).size, 6, 'två celler i raden har samma text, så testet skiljer dem inte åt');
});

test('(LP9) Lån B är samma uppmärkning som Lån A med calc- ersatt av calc-b-', async () => {
  const html = await fs.readFile(WEB('raknare.html'), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, `ett id står flera gånger: ${ids.filter((id, i) => ids.indexOf(id) !== i)}`);

  const start = html.indexOf('<section class="raknare-lan" id="calc-loan"');
  const mitt = html.indexOf('<section class="raknare-lan" id="calc-b-loan"');
  assert.equal(start !== -1 && start < mitt, true, 'Lån A står inte före Lån B');
  const kolumner = [html.slice(start, mitt), html.slice(mitt, html.indexOf('<p class="raknare-ansvar">'))];

  const [idsA, idsB] = kolumner.map((del) => [...del.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  assert.equal(idsA.length > 0, true);
  assert.deepEqual(idsB, idsA.map((id) => id.replace(/^calc-/, 'calc-b-')));
  assert.equal(idsA.some((id) => id.startsWith('calc-b-')), false);
  assert.equal(ids.filter((id) => id.startsWith('calc-')).length, idsA.length + idsB.length);

  for (const [index, del] of kolumner.entries()) {
    const mal = [...del.matchAll(/\sfor="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(mal.length, 8);
    for (const id of mal) {
      assert.equal([idsA, idsB][index].includes(id), true, `for="${id}" pekar utanför kolumnen`);
    }
  }
});

test('(LP10) kolumnerna räknas var för sig', async (t) => {
  const { dom } = await starta(t);
  skriv(dom, 'calc-', LAN_A);
  kravTomt(dom, 'calc-b-');
  skriv(dom, 'calc-b-', LAN_B);
  kravResultat(dom, 'calc-', LAN_A);
  kravResultat(dom, 'calc-b-', LAN_B);
  const [kortA, kortB] = PREFIX.map((prefix) => korten(dom, prefix));
  for (const [index, suffix] of KORT.entries()) {
    assert.notEqual(kortA[index], kortB[index], suffix);
  }

  const foreA = avbild(dom, 'calc-');
  skriv(dom, 'calc-b-', { priceSek: 'abc' });
  kravTomt(dom, 'calc-b-', { priceSek: PRIS_INTE_TAL });
  kravOforandrat(dom, 'calc-', foreA);

  const foreB = avbild(dom, 'calc-b-');
  skriv(dom, 'calc-', { priceSek: '' });
  kravTomt(dom, 'calc-');
  kravOforandrat(dom, 'calc-b-', foreB);

  skriv(dom, 'calc-', LAN_A);
  skriv(dom, 'calc-b-', LAN_B);
  assert.equal(dom.falt('calc-plan-body').children.length, 10);
  assert.equal(dom.falt('calc-b-plan-body').children.length, 24);
});

// Tabellen "Tillstånden för jämförelsen". Varje läge nås från ett annat läge, och
// den kolumn som inte ändras ska stå orörd.
const OGILTIGT = Object.freeze({ priceSek: 'abc' });
const LAGEN = [
  ['tomt eller ogiltigt, tomt eller ogiltigt', [LAN_A, LAN_B], ['', 'fel']],
  ['giltigt, tomt eller ogiltigt', [OGILTIGT, LAN_B], ['ok', 'fel']],
  ['tomt eller ogiltigt, giltigt', [LAN_A, OGILTIGT], ['fel', 'ok']],
  ['giltigt, giltigt', [OGILTIGT, OGILTIGT], ['ok', 'ok']]
];

for (const [namn, fore, efter] of LAGEN) {
  test(`(LP11) jämförelsens läge: ${namn}`, async (t) => {
    const { dom } = await starta(t);
    const giltiga = [LAN_A, LAN_B];
    for (const [index, prefix] of PREFIX.entries()) {
      skriv(dom, prefix, { ...giltiga[index], ...fore[index] });
    }
    for (const [index, prefix] of PREFIX.entries()) {
      const andra = PREFIX[1 - index];
      const orord = avbild(dom, andra);
      skriv(dom, prefix, efter[index] === 'ok' ? giltiga[index] : { priceSek: efter[index] === 'fel' ? 'abc' : '' });
      kravOforandrat(dom, andra, orord);
    }
    for (const [index, prefix] of PREFIX.entries()) {
      if (efter[index] === 'ok') {
        kravResultat(dom, prefix, giltiga[index]);
      } else {
        kravTomt(dom, prefix, efter[index] === 'fel' ? { priceSek: PRIS_INTE_TAL } : {});
      }
    }
  });
}

test('(LP12) regeln för hidden står exakt en gång och sist i landning.css', async () => {
  const css = stripCssComments(await fs.readFile(WEB('landning.css'), 'utf8')).replace(/\s+/g, ' ').trim();
  const regel = '[hidden] { display: none; }';
  assert.equal(css.split(regel).length - 1, 1, `${regel} står inte exakt en gång`);
  assert.equal(css.endsWith(regel), true, `${regel} är inte sist`);
});

test('(LP13) skuggan vid betalningsplanen är specens regel och skrivs inte över', async () => {
  const css = stripCssComments(await fs.readFile(WEB('landning.css'), 'utf8')).replace(/\s+/g, ' ').trim();
  const regel = '.raknare-plan { overflow-x: auto; '
    + 'background-image: linear-gradient(90deg, transparent, var(--yta) 60%), linear-gradient(270deg, var(--kant), transparent); '
    + 'background-position: right center, right center; background-repeat: no-repeat; '
    + 'background-size: 2.5rem 100%, 1rem 100%; background-attachment: local, scroll; }';
  assert.equal(css.split(regel).length - 1, 1, 'regeln står inte ordagrant exakt en gång');
  assert.equal(css.split('.raknare-plan {').length - 1, 1, '.raknare-plan har fler än en regel');
});

test('(LP14) den avslagna knappens regel är specens och skrivs inte över', async () => {
  const css = stripCssComments(await fs.readFile(WEB('landning.css'), 'utf8')).replace(/\s+/g, ' ').trim();
  const regel = '.raknare-medlem .knapp:disabled { cursor: not-allowed; opacity: 0.55; filter: grayscale(1); }';
  assert.equal(css.split(regel).length - 1, 1, 'regeln står inte ordagrant exakt en gång');
  assert.equal(css.split('.raknare-medlem .knapp:disabled {').length - 1, 1, 'knappen har fler än en regel');
});

test('(LP8) nätverkstexten i raknare.js är densamma som i app.js', async () => {
  const [egen, appens] = await Promise.all(['raknare.js', 'app.js'].map(async (name) => {
    const traffar = [...(await fs.readFile(WEB(name), 'utf8')).matchAll(/^const GENERAL_ERROR = '([^']*)';$/gm)];
    assert.equal(traffar.length, 1, name);
    return traffar[0][1];
  }));
  assert.equal(egen, NATFEL);
  assert.equal(egen, appens);
});

const NATFEL = 'Det gick inte att nå appens server. Försök igen.';
const UTGANGEN = 'Du är inte inloggad längre. Logga in igen och försök på nytt.';
const INKOMST = 3000000;
const inkomst = (incomeOre) => ({ status: 200, json: { totals: { incomeOre } } });
const SKAPAD = Object.freeze({ status: 201, json: { template: {} } });

const planen = (utkast) => loanPlan(validateLoanDraft(utkast).value);

function andel(utkast) {
  return incomeShareText(planen(utkast).regularPaymentOre, INKOMST, '2026-12');
}

function medlem(dom, prefix) {
  const text = (suffix) => dom.falt(`${prefix}${suffix}`).textContent;
  return {
    name: text('error-name'), startMonth: text('error-startMonth'), error: text('budget-error'), done: text('budget-done')
  };
}

const TYST = Object.freeze({ name: '', startMonth: '', error: '', done: '' });

// Som i webbläsaren: input kommer bara när ett värde verkligen ändras.
function skicka(dom, prefix, namn, startMonth) {
  const form = dom.falt(`${prefix}budget-form`);
  for (const [field, value] of [['name', namn], ['startMonth', startMonth]]) {
    if (value !== undefined && form.elements[field].value !== value) {
      form.elements[field].value = value;
      form.utlos('input');
    }
  }
  let hindrad = 0;
  form.utlos('submit', { preventDefault: () => { hindrad += 1; } });
  assert.equal(hindrad, 1, 'webbläsarens egen sändning hindrades inte');
}

const posterna = (anrop) => anrop.filter(({ method }) => method === 'POST');

test('(LB1) delarna för den inloggade visas när inkomsten har hämtats, med innevarande månad', async (t) => {
  const { dom, anrop } = await starta(t, { manad: null });
  for (const prefix of PREFIX) {
    assert.equal(dom.falt(`${prefix}member`).hidden, true, `${prefix}member syns medan hämtningen pågår`);
  }
  anrop[0].svara(inkomst(INKOMST));
  await flush();
  for (const prefix of PREFIX) {
    assert.equal(dom.falt(`${prefix}member`).hidden, false, `${prefix}member`);
    assert.equal(dom.falt(`${prefix}budget-start`).value, '2026-12');
    assert.equal(dom.falt(`${prefix}budget-name`).value, '');
    assert.equal(dom.falt(`${prefix}income-share`).textContent, '');
    assert.equal(dom.falt(`${prefix}budget-submit`).disabled, true);
  }
  assert.deepEqual(anrop.map(({ method, url }) => [method, url]), [['GET', MANADSVAG]]);
});

const UTAN_DEL = [
  ['401', UTLOGGAD],
  ['401 med inkomst i kroppen', { ...inkomst(INKOMST), status: 401 }],
  ['500 med inkomst i kroppen', { ...inkomst(INKOMST), status: 500 }],
  ['incomeOre som sträng', inkomst('3000000')],
  ['negativ incomeOre', inkomst(-1)],
  ['incomeOre med decimaler', inkomst(1.5)],
  ['utan totals', { status: 200, json: {} }],
  ['null som kropp', { status: 200, json: null }],
  ['ingen JSON', { status: 200 }],
  ['avvisat fetch', new TypeError('Failed to fetch')]
];

for (const [namn, manad] of UTAN_DEL) {
  test(`(LB1) delarna är dolda och räknaren fungerar: ${namn}`, async (t) => {
    const { dom, anrop } = await starta(t, { manad });
    await flush();
    await ettMakrovarv();
    skriv(dom, 'calc-', LAN_A);
    kravResultat(dom, 'calc-', LAN_A);
    kravTomt(dom, 'calc-b-');
    for (const prefix of PREFIX) {
      assert.equal(dom.falt(`${prefix}income-share`).textContent, '');
      assert.equal(dom.falt(`${prefix}budget-start`).value, '');
      assert.deepEqual(medlem(dom, prefix), TYST);
    }
    assert.equal(anrop.length, 1);
  });
}

test('(LB2) andelen av inkomsten följer kolumnens resultat', async (t) => {
  const { dom, anrop } = await starta(t, { manad: null });
  skriv(dom, 'calc-', LAN_A);
  assert.equal(dom.falt('calc-income-share').textContent, '');
  anrop[0].svara(inkomst(INKOMST));
  await flush();
  assert.equal(dom.falt('calc-income-share').textContent, incomeShareText(103703, INKOMST, '2026-12'));
  assert.equal(dom.falt('calc-budget-submit').disabled, false);

  skriv(dom, 'calc-', { ratePercent: '12' });
  assert.equal(dom.falt('calc-income-share').textContent, andel({ ...LAN_A, ratePercent: '12' }));
  assert.notEqual(andel({ ...LAN_A, ratePercent: '50' }), andel(LAN_A));
  skriv(dom, 'calc-', { ratePercent: '50' });
  assert.equal(dom.falt('calc-income-share').textContent, andel({ ...LAN_A, ratePercent: '50' }));

  skriv(dom, 'calc-', { ratePercent: 'x' });
  assert.equal(dom.falt('calc-income-share').textContent, '');
  assert.equal(dom.falt('calc-budget-submit').disabled, true);
});

test('(LB2) utan inkomster i månaden står det i stället för en andel', async (t) => {
  const { dom } = await starta(t, { manad: inkomst(0) });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  assert.equal(dom.falt('calc-member').hidden, false);
  assert.equal(
    dom.falt('calc-income-share').textContent,
    'Du har inga inkomster i december, så andelen kan inte räknas fram.'
  );
});

test('(LB2) andelen räknas med hela betalningen också för ett lån på en månad', async (t) => {
  const { dom } = await starta(t, { manad: inkomst(200000) });
  await flush();
  skriv(dom, 'calc-', { ...TOMT, priceSek: '1000', ratePercent: '0', months: '1', setupFeeSek: '50', monthlyFeeSek: '10' });
  assert.equal(dom.falt('calc-income-share').textContent, incomeShareText(106000, 200000, '2026-12'));
});

test('(LB3) Lägg till i budgeten skickar exakt ett anrop och visar kvittot', async (t) => {
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => null });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  skicka(dom, 'calc-', ' Soffa ');
  assert.equal(dom.falt('calc-budget-submit').disabled, true);
  skicka(dom, 'calc-', ' Soffa ');
  await flush();
  assert.equal(posterna(anrop).length, 1);
  const [post] = posterna(anrop);
  assert.equal(post.url, '/api/mallar/2026-12');
  assert.deepEqual(JSON.parse(post.body), {
    kind: 'expense', name: ' Soffa ', amountSek: 1037.03, category: 'loan', interval: 'monthly', toMonth: '2027-09'
  });
  assert.deepEqual(medlem(dom, 'calc-'), TYST);

  post.svara(SKAPAD);
  await flush();
  assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, done: budgetAddedText('Soffa', '2026-12', '2027-09') });
  assert.equal(dom.falt('calc-budget-submit').disabled, true);
  assert.equal(anrop.length, 2);
});

const UNDER_VANTAN = [
  ['namnet', (dom) => skicka(dom, 'calc-', 'Bil')],
  ['första månaden', (dom) => skicka(dom, 'calc-', 'Soffa', '2027-01')],
  ['ett lånefält', (dom) => skriv(dom, 'calc-', { months: '12' })]
];

for (const [namn, andra] of UNDER_VANTAN) {
  test(`(LB3) ändras ${namn} medan svaret väntar är knappen påslagen efter 201`, async (t) => {
    const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => null });
    await flush();
    skriv(dom, 'calc-', LAN_A);
    skicka(dom, 'calc-', 'Soffa');
    andra(dom);
    dom.falt('calc-budget-form').utlos('submit', { preventDefault() {} });
    assert.equal(dom.falt('calc-budget-submit').disabled, true, 'knappen slogs på medan svaret väntar');
    assert.equal(posterna(anrop).length, 1);

    posterna(anrop)[0].svara(SKAPAD);
    await flush();
    assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, done: budgetAddedText('Soffa', '2026-12', '2027-09') });
    assert.equal(dom.falt('calc-budget-submit').disabled, false);

    // Det nya lånet skickas, och utan en ny ändring gäller spärren för det.
    dom.falt('calc-budget-form').utlos('submit', { preventDefault() {} });
    posterna(anrop)[1].svara(SKAPAD);
    await flush();
    assert.equal(dom.falt('calc-budget-submit').disabled, true);
    assert.equal(posterna(anrop).length, 2);
  });
}

const ANDRINGAR = [
  ['namnet', (dom) => skicka(dom, 'calc-', 'Soffa 2'), 'Soffa 2', '2026-12', '2027-09'],
  ['första månaden', (dom) => skicka(dom, 'calc-', 'Soffa', '2027-01'), 'Soffa', '2027-01', '2027-10'],
  ['ett lånefält', (dom) => {
    skriv(dom, 'calc-', { months: '12' });
    skicka(dom, 'calc-', 'Soffa');
  }, 'Soffa', '2026-12', '2027-11']
];

for (const [namn, andra, postnamn, manad, slut] of ANDRINGAR) {
  test(`(LB3) efter 201 skickas inget nytt förrän ${namn} ändras`, async (t) => {
    const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => SKAPAD });
    await flush();
    skriv(dom, 'calc-', LAN_A);
    skriv(dom, 'calc-b-', LAN_B);
    skicka(dom, 'calc-', 'Soffa');
    await flush();
    const kvitto = { ...TYST, done: budgetAddedText('Soffa', '2026-12', '2027-09') };

    // Det andra klicket i ett dubbelklick, och en ändring i den andra kolumnen.
    skicka(dom, 'calc-', 'Soffa');
    skriv(dom, 'calc-b-', LAN_B);
    dom.falt('calc-b-budget-form').utlos('input');
    skicka(dom, 'calc-', 'Soffa');
    await flush();
    assert.equal(posterna(anrop).length, 1);
    assert.equal(dom.falt('calc-budget-submit').disabled, true);
    assert.equal(dom.falt('calc-b-budget-submit').disabled, false);
    assert.deepEqual(medlem(dom, 'calc-'), kvitto);

    andra(dom);
    assert.equal(posterna(anrop).length, 2, 'ändringen slog inte på knappen');
    assert.deepEqual(medlem(dom, 'calc-'), TYST, 'det gamla kvittot står kvar');
    await flush();
    assert.equal(posterna(anrop)[1].url, `/api/mallar/${manad}`);
    assert.equal(JSON.parse(posterna(anrop)[1].body).toMonth, slut);
    assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, done: budgetAddedText(postnamn, manad, slut) });
  });
}

test('(LB3) en fältändring efter 201 tar bort kvittot och slår på knappen före nästa klick', async (t) => {
  const { dom } = await starta(t, { manad: inkomst(INKOMST), mallar: () => SKAPAD });
  await flush();
  for (const formular of ['calc-form', 'calc-budget-form']) {
    skriv(dom, 'calc-', LAN_A);
    skicka(dom, 'calc-', formular);
    await flush();
    assert.equal(dom.falt('calc-budget-submit').disabled, true, formular);
    dom.falt(formular).utlos('input');
    assert.equal(dom.falt('calc-budget-submit').disabled, false, formular);
    assert.deepEqual(medlem(dom, 'calc-'), TYST, formular);
  }
});

test('(LB3) ett gammalt fel töms när nästa försök skickas', async (t) => {
  const svar = [{ status: 500, json: { error: 'Trasigt.' } }, null];
  const { dom } = await starta(t, { manad: inkomst(INKOMST), mallar: () => svar.shift() });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  skicka(dom, 'calc-', 'Soffa');
  await flush();
  assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, error: 'Trasigt.' });
  dom.falt('calc-form').utlos('input');
  dom.falt('calc-budget-form').utlos('input');
  assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, error: 'Trasigt.' });
  skicka(dom, 'calc-', 'Soffa');
  assert.deepEqual(medlem(dom, 'calc-'), TYST);
});

test('(LB3) budgetposten får löptiden och beloppet som gäller vid klicket', async (t) => {
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => SKAPAD });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  skriv(dom, 'calc-', { months: '24' });
  skicka(dom, 'calc-', 'Soffa');
  const { amountSek, toMonth } = JSON.parse(posterna(anrop)[0].body);
  assert.deepEqual([amountSek, toMonth], [planen({ ...LAN_A, months: '24' }).budgetPaymentOre / 100, '2028-11']);
});

// Tillståndet i bakåtcachen: båda kolumnerna ifyllda, Lån A tillagt.
async function medTillagtLan(t) {
  const manader = [inkomst(INKOMST), null];
  const lage = await starta(t, { mallar: () => SKAPAD, manad: () => manader.shift() });
  await flush();
  skriv(lage.dom, 'calc-', LAN_A);
  skriv(lage.dom, 'calc-b-', LAN_B);
  skicka(lage.dom, 'calc-b-', 'Bil', '2027-13');
  skicka(lage.dom, 'calc-', 'Soffa');
  await flush();
  return lage;
}

test('(LP15) en återställd sida tömmer och döljer delarna och prövar inloggningen på nytt', async (t) => {
  const { dom, anrop } = await medTillagtLan(t);
  assert.notEqual(medlem(dom, 'calc-').done, '');
  assert.notEqual(medlem(dom, 'calc-b-').startMonth, '');

  dom.window.utlos('pageshow', { persisted: true });
  const kravRensat = () => {
    for (const [prefix, utkast] of [['calc-', LAN_A], ['calc-b-', LAN_B]]) {
      kravResultat(dom, prefix, utkast);
      assert.equal(dom.falt(`${prefix}income-share`).textContent, '', prefix);
      assert.equal(dom.falt(`${prefix}budget-name`).value, '', prefix);
      assert.equal(dom.falt(`${prefix}budget-start`).value, '', prefix);
      assert.deepEqual(medlem(dom, prefix), TYST, prefix);
      for (const [field, value] of Object.entries(utkast)) {
        assert.equal(dom.falt(`${prefix}form`).elements[field].value, value, field);
      }
    }
  };
  kravRensat();
  await flush();
  assert.deepEqual(anrop.map(({ method, url }) => [method, url]), [
    ['GET', MANADSVAG], ['POST', '/api/mallar/2026-12'], ['GET', MANADSVAG]
  ]);
  anrop[2].svara(UTLOGGAD);
  await flush();
  kravRensat();
});

test('(LP15) med en ny inloggning visas delarna med den nya inkomsten och knappen är påslagen', async (t) => {
  const { dom, anrop } = await medTillagtLan(t);
  dom.window.utlos('pageshow', { persisted: true });
  await flush();
  anrop[2].svara(inkomst(6000000));
  await flush();
  for (const [prefix, utkast] of [['calc-', LAN_A], ['calc-b-', LAN_B]]) {
    assert.equal(dom.falt(`${prefix}member`).hidden, false);
    assert.equal(dom.falt(`${prefix}budget-start`).value, '2026-12');
    assert.equal(
      dom.falt(`${prefix}income-share`).textContent,
      incomeShareText(planen(utkast).regularPaymentOre, 6000000, '2026-12')
    );
    assert.equal(dom.falt(`${prefix}budget-submit`).disabled, false);
  }
});

test('(LP15) månaden läses om när sidan återställs i nästa månad', async (t) => {
  const { dom, anrop } = await medTillagtLan(t);
  setFrozenDay('2027-01-02');
  dom.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.equal(anrop[2].url, '/api/manad/2027-01');
  anrop[2].svara(inkomst(INKOMST));
  await flush();
  for (const [prefix, utkast] of [['calc-', LAN_A], ['calc-b-', LAN_B]]) {
    assert.equal(dom.falt(`${prefix}budget-start`).value, '2027-01');
    assert.equal(
      dom.falt(`${prefix}income-share`).textContent,
      incomeShareText(planen(utkast).regularPaymentOre, INKOMST, '2027-01')
    );
  }
});

test('(LP15) utan persisted händer ingenting', async (t) => {
  const { dom, anrop } = await medTillagtLan(t);
  const fore = PREFIX.map((prefix) => avbild(dom, prefix));
  dom.window.utlos('pageshow', { persisted: false });
  await flush();
  PREFIX.forEach((prefix, index) => kravOforandrat(dom, prefix, fore[index]));
  assert.equal(anrop.length, 2);
});

test('(LP15) ett sent svar från den tidigare hämtningen skrivs inte', async (t) => {
  const { dom, anrop } = await starta(t, { manad: null });
  skriv(dom, 'calc-', LAN_A);
  dom.window.utlos('pageshow', { persisted: true });
  await flush();
  anrop[1].svara(UTLOGGAD);
  await flush();
  anrop[0].svara(inkomst(INKOMST));
  await flush();
  kravResultat(dom, 'calc-', LAN_A);
  kravTomt(dom, 'calc-b-');
  for (const prefix of PREFIX) {
    assert.equal(dom.falt(`${prefix}income-share`).textContent, '');
    assert.equal(dom.falt(`${prefix}budget-start`).value, '');
  }
});

test('(LP15) ett sent svar på Lägg till i budgeten skrivs inte, och knappen är inte kvar i vänteläget', async (t) => {
  const manader = [inkomst(INKOMST), inkomst(INKOMST)];
  const { dom, anrop } = await starta(t, { manad: () => manader.shift(), mallar: () => null });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  skicka(dom, 'calc-', 'Soffa');
  dom.window.utlos('pageshow', { persisted: true });
  await flush();
  assert.equal(dom.falt('calc-budget-submit').disabled, false);
  posterna(anrop)[0].svara(SKAPAD);
  await flush();
  assert.deepEqual(medlem(dom, 'calc-'), TYST);
  assert.equal(dom.falt('calc-budget-submit').disabled, false);
});

const FEL_KONTO = 'Sidan visar ett annat konto än det du är inloggad på. Inget har ändrats. Ladda om sidan.';
const BERIT = Object.freeze({ status: 200, json: { email: 'berit@example.se', id: 'konto-berit' } });

test('(FK3) kontot hämtas först, och månaden och sparandet bär dess id, också efter pageshow', async (t) => {
  const konton = [KONTO, BERIT];
  const { dom, alla } = await starta(t, { mig: () => konton.shift(), manad: () => inkomst(INKOMST), mallar: () => SKAPAD });
  for (const omgang of [0, 1]) {
    skriv(dom, 'calc-', LAN_A);
    skicka(dom, 'calc-', 'Soffa');
    await flush();
    const id = ['konto-anna', 'konto-berit'][omgang];
    const anropen = alla.slice(3 * omgang).map(({ method, url, headers: { 'X-Save-Id': saveId, ...headers } }) => ({ method, url, headers, saveId }));
    assert.deepEqual(anropen.map(({ method, url, headers }) => [method, url, headers]), [
      ['GET', MIG, {}],
      ['GET', MANADSVAG, { 'X-Account': id }],
      ['POST', '/api/mallar/2026-12', { 'Content-Type': 'application/json', 'X-Account': id }]
    ]);
    assert.deepEqual(anropen.map(({ saveId }) => SAVE_ID_PATTERN.test(saveId)), [false, false, true]);
    dom.window.utlos('pageshow', { persisted: true });
    await flush();
  }
});

test('(FK3) utan ett svar om kontot görs inget mer anrop, och delarna är dolda', async (t) => {
  for (const [namn, mig] of [
    ['401', UTLOGGAD], ['500 med id', { ...KONTO, status: 500 }], ['utan id', { status: 200, json: { email: 'a@example.se' } }],
    ['ingen JSON', { status: 200 }], ['avvisat', new TypeError('Failed to fetch')]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, alla } = await starta(t2, { mig: () => mig, manad: inkomst(INKOMST) });
      await ettMakrovarv();
      assert.deepEqual(alla.map(({ url }) => url), [MIG]);
      for (const prefix of PREFIX) {
        assert.equal(dom.falt(`${prefix}member`).hidden, true);
      }
    });
  }
});

test('(FK3) 409 på månaden döljer delarna, och 409 på sparandet visar serverns text', async (t) => {
  const svar = { status: 409, json: { error: FEL_KONTO } };
  await t.test('månaden', async (t2) => {
    const { dom } = await starta(t2, { manad: svar });
    assert.deepEqual(PREFIX.map((prefix) => dom.falt(`${prefix}member`).hidden), [true, true]);
  });
  await t.test('sparandet', async (t2) => {
    const { dom } = await starta(t2, { manad: inkomst(INKOMST), mallar: () => svar });
    skriv(dom, 'calc-', LAN_A);
    skicka(dom, 'calc-', 'Soffa');
    await flush();
    assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, error: FEL_KONTO });
  });
});

test('(FK3) ett sent svar om det förra kontot används inte efter pageshow', async (t) => {
  const { dom, alla } = await starta(t, { mig: () => null, manad: inkomst(INKOMST) });
  dom.window.utlos('pageshow', { persisted: true });
  alla[0].svara(KONTO);
  await flush();
  assert.equal(alla.length, 2, 'månaden hämtades för det förra kontot');
  alla[1].svara(BERIT);
  await flush();
  assert.deepEqual(alla[2].headers, { 'X-Account': 'konto-berit' });
  assert.equal(dom.falt('calc-member').hidden, false);
});

test('(LB3) ett lån på en månad läggs till utan uppläggningsavgiften', async (t) => {
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => SKAPAD });
  await flush();
  skriv(dom, 'calc-', { ...TOMT, priceSek: '1000', ratePercent: '0', months: '1', setupFeeSek: '50', monthlyFeeSek: '10' });
  assert.equal(dom.falt('calc-monthly').textContent, formatSek(106000));
  skicka(dom, 'calc-', 'Soffa');
  await flush();
  const [post] = posterna(anrop);
  const { amountSek, toMonth } = JSON.parse(post.body);
  assert.deepEqual([post.url, amountSek, toMonth], ['/api/mallar/2026-12', 1010, '2026-12']);
});

const falt = (field, message) => ({ field, message });
const SVAREN = [
  ['(LB4) fel i namnet', { status: 400, json: { error: 'E', fieldErrors: [falt('name', 'N')] } }, { name: 'N' }],
  ['(LB4) fel i sista månaden', { status: 400, json: { error: 'E', fieldErrors: [falt('toMonth', 'M')] } }, { startMonth: 'M' }],
  ['(LB4) fel i beloppet', { status: 400, json: { error: 'E', fieldErrors: [falt('amountSek', 'B')] } }, { error: 'B' }],
  [
    '(LB4) flera fel, där det första andra felet visas',
    { status: 400, json: { error: 'E', fieldErrors: [falt('name', 'N'), falt('toMonth', 'M'), falt('amountSek', 'B'), falt('category', 'K')] } },
    { name: 'N', startMonth: 'M', error: 'B' }
  ],
  ['(LB4) 400 utan fieldErrors', { status: 400, json: { error: 'Ogiltig månad.' } }, { error: 'Ogiltig månad.' }],
  ['(LB4) 500 med fieldErrors visar error', { status: 500, json: { error: 'Trasigt.', fieldErrors: [falt('name', 'N')] } }, { error: 'Trasigt.' }],
  ['(LB5) sessionen har gått ut', UTLOGGAD, { error: UTGANGEN }],
  ['(LB5) 401 utan JSON', { status: 401 }, { error: UTGANGEN }],
  ['(LB6) error är ingen sträng', { status: 500, json: { error: 42 } }, { error: NATFEL }],
  ['(LB6) kroppen är null', { status: 500, json: null }, { error: NATFEL }],
  ['(LB6) kroppen är null vid 400', { status: 400, json: null }, { error: NATFEL }],
  ['(LB6) kroppen är ingen JSON', { status: 502 }, { error: NATFEL }],
  ['(LB6) avvisat fetch', new TypeError('Failed to fetch'), { error: NATFEL }]
];

for (const [namn, svar, vantat] of SVAREN) {
  test(`${namn}: svaret står i sitt element och knappen slås på igen`, async (t) => {
    const { dom } = await starta(t, { manad: inkomst(INKOMST), mallar: () => svar });
    await flush();
    skriv(dom, 'calc-', LAN_A);
    skicka(dom, 'calc-', 'Soffa');
    await flush();
    assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, ...vantat });
    assert.deepEqual(medlem(dom, 'calc-b-'), TYST);
    assert.equal(dom.falt('calc-budget-submit').disabled, false);
  });
}

test('(LB7) ett fel i startmånaden ger ett fältfel och inget anrop, och försvinner efter rättningen', async (t) => {
  const svar = [{ status: 400, json: { fieldErrors: [falt('name', 'N'), falt('amountSek', 'B')] } }, SKAPAD];
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => svar.shift() });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  skicka(dom, 'calc-', '');
  await flush();
  assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, name: 'N', error: 'B' });

  skicka(dom, 'calc-', 'Soffa', '2026-13');
  await flush();
  assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, startMonth: 'Ange första månaden som ÅÅÅÅ-MM.' });
  assert.equal(posterna(anrop).length, 1);
  assert.equal(dom.falt('calc-budget-submit').disabled, false);

  skicka(dom, 'calc-', 'Soffa', '2027-01');
  await flush();
  assert.equal(posterna(anrop)[1].url, '/api/mallar/2027-01');
  assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, done: budgetAddedText('Soffa', '2027-01', '2027-10') });
});

test('(LB11) kolumnerna har var sin andel, var sin knapp och var sitt svar', async (t) => {
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => null });
  await flush();
  skriv(dom, 'calc-', LAN_A);
  skriv(dom, 'calc-b-', LAN_B);
  assert.equal(dom.falt('calc-income-share').textContent, andel(LAN_A));
  assert.equal(dom.falt('calc-b-income-share').textContent, andel(LAN_B));
  assert.notEqual(andel(LAN_A), andel(LAN_B));

  skicka(dom, 'calc-b-', 'Bil');
  assert.equal(dom.falt('calc-b-budget-submit').disabled, true);
  assert.equal(dom.falt('calc-budget-submit').disabled, false);
  const [forsta] = posterna(anrop);
  assert.equal(forsta.url, '/api/mallar/2026-12');
  const kropp = JSON.parse(forsta.body);
  assert.deepEqual(
    [kropp.name, kropp.amountSek, kropp.toMonth],
    ['Bil', planen(LAN_B).budgetPaymentOre / 100, '2028-11']
  );
  assert.equal(posterna(anrop).length, 1);
  skriv(dom, 'calc-', LAN_A);
  assert.equal(dom.falt('calc-budget-submit').disabled, false);

  forsta.svara(SKAPAD);
  await flush();
  assert.deepEqual(medlem(dom, 'calc-b-'), { ...TYST, done: budgetAddedText('Bil', '2026-12', '2028-11') });
  assert.deepEqual(medlem(dom, 'calc-'), TYST);

  skicka(dom, 'calc-b-', '');
  posterna(anrop)[1].svara({ status: 400, json: { fieldErrors: [falt('name', 'N')] } });
  await flush();
  assert.deepEqual(medlem(dom, 'calc-b-'), { ...TYST, name: 'N' });
  assert.deepEqual(medlem(dom, 'calc-'), TYST);

  // Lån B räknades om sist; Lån A skickar ändå sin egen plan.
  skriv(dom, 'calc-b-', LAN_B);
  skicka(dom, 'calc-', 'Soffa');
  const { amountSek, toMonth } = JSON.parse(posterna(anrop)[2].body);
  assert.deepEqual([amountSek, toMonth], [1037.03, '2027-09']);
});

test('(LB12) ett giltigt lån med betalningen 0 öre kan inte läggas till', async (t) => {
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => SKAPAD });
  await flush();
  const noll = { ...TOMT, priceSek: '0,01', ratePercent: '0', months: '3' };
  skriv(dom, 'calc-', LAN_A);
  for (const prefix of ['calc-b-', 'calc-']) {
    assert.equal(planen(noll).budgetPaymentOre, 0);
    skriv(dom, prefix, noll);
    assert.equal(dom.falt(`${prefix}budget-submit`).disabled, true);
    if (prefix === 'calc-b-') {
      assert.equal(dom.falt('calc-budget-submit').disabled, false);
    }
    skicka(dom, prefix, 'Soffa');
    await flush();
    await ettMakrovarv();
    assert.equal(anrop.length, 1);
    assert.deepEqual(medlem(dom, prefix), TYST);

    skriv(dom, prefix, { priceSek: '1000' });
    assert.equal(dom.falt(`${prefix}budget-submit`).disabled, false);
  }
});

test('(LB12) ett ogiltigt resultat kan inte läggas till', async (t) => {
  const { dom, anrop } = await starta(t, { manad: inkomst(INKOMST), mallar: () => SKAPAD });
  await flush();
  skicka(dom, 'calc-', 'Soffa');
  skriv(dom, 'calc-', LAN_A);
  skriv(dom, 'calc-', { priceSek: 'abc' });
  assert.equal(dom.falt('calc-budget-submit').disabled, true);
  skicka(dom, 'calc-', 'Soffa');
  await flush();
  await ettMakrovarv();
  assert.equal(anrop.length, 1);
  assert.deepEqual(medlem(dom, 'calc-'), TYST);
});

test('loadRaknare och loadApp vägrar en andra levande instans och städar globalThis', async (t) => {
  const fore = [globalThis.document, globalThis.fetch];
  const app = () => ({ document: createDom().document, fetch: createFetch(() => ({ status: 401, json: {} })).fetch, idag: IDAG });

  await t.test('raknare.js lever', async (t2) => {
    await starta(t2);
    assert.equal(todayIso(), IDAG);
    await assert.rejects(starta(t2), {
      message: 'loadRaknare: en instans av src/web/raknare.js lever redan och delar globalThis och laddarens dag.'
    });
    await assert.rejects(loadApp(t2, app()), {
      message: 'loadApp: en instans av src/web/raknare.js lever redan och delar globalThis och laddarens dag.'
    });
  });
  assert.deepEqual([globalThis.document === fore[0], globalThis.fetch === fore[1]], [true, true]);
  assert.throws(() => todayIso(), /ingen dag är satt/);

  await t.test('app.js lever', async (t2) => {
    await loadApp(t2, app());
    await assert.rejects(starta(t2), {
      message: 'loadRaknare: en instans av src/web/app.js lever redan och delar globalThis och laddarens dag.'
    });
    await flush();
  });
  await t.test('ingen lever', async (t2) => {
    await starta(t2);
  });
});

test('(ID9) varje kolumns budgetpost behåller sitt id tills det är känt att den sparades', async (t) => {
  const svaren = [];
  const { dom, anrop } = await starta(t, { manad: () => inkomst(INKOMST), mallar: () => svaren.shift() });
  await flush();
  const spara = async (prefix, namn, svar) => {
    svaren.push(svar);
    skicka(dom, prefix, namn);
    await flush();
    const id = posterna(anrop).at(-1).headers['X-Save-Id'];
    assert.match(id, SAVE_ID_PATTERN);
    return id;
  };
  const fel = (status) => ({ status, json: { error: `Text ${status}.` } });
  skriv(dom, 'calc-', LAN_A);
  skriv(dom, 'calc-b-', LAN_B);
  const id = [];
  for (const svar of [new TypeError('Failed to fetch'), fel(500), fel(400), UTLOGGAD, SKAPAD]) {
    id.push(await spara('calc-', `Soffa ${id.length}`, svar));
  }
  assert.equal(new Set(id).size, 1, id.join());
  id.push(await spara('calc-b-', 'Bil', new TypeError('Failed to fetch')));
  for (const status of [422, 410]) {
    id.push(await spara('calc-', `Soffa ${status}`, fel(status)));
    assert.deepEqual(medlem(dom, 'calc-'), { ...TYST, error: `Text ${status}.` });
  }
  id.push(await spara('calc-', 'Sista', new TypeError('Failed to fetch')));
  assert.equal(new Set(id).size, 5, id.join());
  assert.equal(await spara('calc-b-', 'Bil 2', new TypeError('Failed to fetch')), id[5], 'kolumnerna delar id');
  dom.window.utlos('pageshow', { persisted: true });
  await flush();
  for (const prefix of PREFIX) {
    id.push(await spara(prefix, 'Efter', SKAPAD));
  }
  assert.equal(new Set(id).size, 7, 'id:t överlevde bakåtcachen');
  assert.equal(posterna(anrop).length, 12);
});
