import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { growthPlan, loanCalculation } from '../src/core/calc.js';
import { RATE_OLD_TEXT, conversionText, rateText } from '../src/core/exchange.js';
import { formatSek } from '../src/core/money.js';
import { renderCalculatorPage } from '../src/server/calculators.js';
import { calcViewHtml, createArtikelDom, createFetch, flush, loadArtikel } from './helpers/dom.js';
import { readTemplate } from './helpers/sidor.js';

// ARKITEKTUR.md, "Etapp 3": (E3-9) och (E3-10).

const IDAG = '2026-12-29';
const KURSVAG = '/api/valutakurser';
const USD = Object.freeze({ currency: 'USD', rateE5: 1051086, date: '2026-12-28' });
const EUR = Object.freeze({ currency: 'EUR', rateE5: 1099450, date: '2026-12-28' });
const kurser = (...rates) => ({ status: 200, json: { source: 'Sveriges riksbank', rates } });
const template = await readTemplate();
const sidan = (namn) => renderCalculatorPage(template, `/rakna/${namn}`);

// doldVid har rutans läge varje gång formuläret får en lyssnare.
async function starta(t, namn, { svar = kurser(EUR, USD), idag = IDAG } = {}) {
  const dom = createArtikelDom(sidan(namn));
  const ruta = dom.falt('rakna-ruta');
  const fore = ruta.hidden;
  const doldVid = [];
  const form = dom.falt(dom.ids.find((id) => id.endsWith('-form')));
  const lyssna = form.addEventListener.bind(form);
  form.addEventListener = (...argument) => {
    doldVid.push(ruta.hidden);
    lyssna(...argument);
  };
  const { fetch, anrop } = createFetch(() => svar);
  await loadArtikel(t, { document: dom.document, window: dom.window, fetch, idag, fil: 'raknesida.js' });
  await flush();
  // Skriver värdena i formuläret, ett i taget.
  const skriv = (varden, typ = 'input') => {
    for (const [id, value] of Object.entries(varden)) {
      dom.falt(id).value = value;
      form.utlos(typ, { target: dom.falt(id) });
    }
  };
  return { dom, skriv, anrop, fore, doldVid, ruta };
}

const texter = (dom, ...ids) => ids.map((id) => dom.falt(id).textContent);
const rader = (dom, id) => dom.falt(id).children.map((rad) => rad.children.map((cell) => cell.textContent));

test('(E3-9) rutan är dold tills lyssnarna finns, och bara valutan hämtar, en gång', async (t) => {
  for (const [namn, vantade] of [['ranta-pa-ranta', []], ['lan', []], ['valuta', [['GET', KURSVAG]]]]) {
    await t.test(namn, async (t2) => {
      const { fore, doldVid, ruta, anrop } = await starta(t2, namn);
      assert.equal(fore, true, 'rutan syns före skriptet');
      assert.ok(doldVid.length > 0 && doldVid.every((dold) => dold), 'rutan visades innan lyssnarna fanns');
      assert.equal(ruta.hidden, false, 'rutan är dold efter skriptet');
      assert.deepEqual(anrop.map(({ method, url }) => [method, url]), vantade);
    });
  }
});

test('(E3-9) räntan räknar', async (t) => {
  const { dom, skriv } = await starta(t, 'ranta-pa-ranta');
  skriv({ 'calc-growth-start': '100000', 'calc-growth-monthly': '1000', 'calc-growth-rate': '7', 'calc-growth-years': '10' });
  const plan = growthPlan({ startOre: 10000000, monthlyOre: 100000, rateHundredths: 700, years: 10 });
  assert.deepEqual(
    texter(dom, 'calc-growth-final', 'calc-growth-paid', 'calc-growth-return', 'calc-growth-end'),
    [formatSek(plan.finalOre), formatSek(plan.paidOre), formatSek(plan.returnOre), 'Om 10 år']
  );
  assert.equal(rader(dom, 'calc-growth-rows').length, 10);
});

test('(E3-9) lånet räknar med löptid och med amortering', async (t) => {
  const { dom, skriv } = await starta(t, 'lan');
  const falt = ['calc-loan-monthly', 'calc-loan-interest', 'calc-loan-amortized', 'calc-loan-total-interest', 'calc-loan-time'];
  skriv({ 'calc-loan-amount': '200000', 'calc-loan-rate': '5', 'calc-loan-months': '24' });
  const lopt = loanCalculation({ loanOre: 20000000, rateHundredths: 500, months: 24 });
  assert.deepEqual(
    texter(dom, ...falt),
    [...[lopt.firstPaymentOre, lopt.firstInterestOre, lopt.firstAmortizationOre, lopt.totalInterestOre].map(formatSek), '2 år']
  );
  assert.deepEqual(rader(dom, 'calc-loan-rows'), lopt.years.map((ar) => [
    String(ar.year), ...[ar.paymentOre, ar.interestOre, ar.amortizationOre, ar.balanceOre].map(formatSek)
  ]));
  skriv({ 'calc-loan-mode': 'amortization', 'calc-loan-amortization': '10000' }, 'change');
  const rak = loanCalculation({ loanOre: 20000000, rateHundredths: 500, amortizationOre: 1000000 });
  assert.deepEqual(
    texter(dom, 'calc-loan-monthly', 'calc-loan-time', 'calc-loan-monthly-label'),
    [formatSek(rak.firstPaymentOre), '1 år och 8 månader', 'Kostnad första månaden']
  );
  assert.deepEqual([dom.falt('calc-loan-months-field').hidden, dom.falt('calc-loan-amortization-field').hidden], [true, false]);
});

test('(E3-9) valutan visar kursen, källan och datumet, och räknar åt båda hållen', async (t) => {
  const { dom, skriv } = await starta(t, 'valuta');
  assert.deepEqual(
    texter(dom, 'calc-currency-rate', 'calc-currency-note'),
    ['1 USD = 10,51086\u00a0kr. Källa: Sveriges riksbank, 28 december 2026.', '']
  );
  skriv({ 'calc-currency-amount': '95' });
  assert.deepEqual(texter(dom, 'calc-currency-value'), [conversionText(9500, USD, 'to-sek')]);
  skriv({ 'calc-currency-direction': 'from-sek', 'calc-currency-code': 'EUR' }, 'change');
  assert.deepEqual(texter(dom, 'calc-currency-value', 'calc-currency-rate'), [conversionText(9500, EUR, 'from-sek'), rateText(EUR)]);
  assert.equal(/dagens kurs/i.test(sidan('valuta')), false);
});

test('(E3-9) valutan utan kurs, medan den väntar och med en gammal kurs', async (t) => {
  const SAKNAS = 'Det gick inte att hämta valutakurserna just nu. Försök igen om en stund.';
  for (const [namn, svar, idag, not, kurs] of [
    ['500', { status: 500, json: { error: 'x' } }, IDAG, SAKNAS, ''],
    ['avvisat', new TypeError('Failed to fetch'), IDAG, SAKNAS, ''],
    ['väntar', null, IDAG, 'Hämtar valutakurserna.', ''],
    ['10 dagar', kurser(USD), '2027-01-07', '', rateText(USD)],
    ['11 dagar', kurser(USD), '2027-01-08', RATE_OLD_TEXT, rateText(USD)]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, skriv, ruta } = await starta(t2, 'valuta', { svar, idag });
      skriv({ 'calc-currency-amount': '95' });
      assert.deepEqual([ruta.hidden, ...texter(dom, 'calc-currency-note', 'calc-currency-rate')], [false, not, kurs]);
      assert.equal(dom.falt('calc-currency-result').hidden, kurs === '');
    });
  }
});

test('(E3-9) raknesida.js har exakt två importer', async () => {
  const kalla = await fs.readFile(new URL('../src/web/raknesida.js', import.meta.url), 'utf8');
  assert.deepEqual([...kalla.matchAll(/\bfrom\s*(['"])(.*?)\1/g)].map((traff) => traff[2]), ['/core/dates.js', '/rakna.js']);
  assert.equal(/\bimport\s*[('"]/.test(kalla), false);
});

// Räknarens fält, väljare och texter: [id, [name, role, type, inputmode, hidden, text]].
function innehall(html) {
  const ut = new Map();
  for (const [, tagg, attribut, inre] of html.matchAll(/<(form|input|select|label|p|div|span|strong|tbody|details)\b([^>]*)>([^<]*)/g)) {
    const las = (namn) => new RegExp(`\\s${namn}="([^"]*)"`).exec(attribut)?.[1];
    const nyckel = las('id') ?? (tagg === 'label' ? `label ${las('for')}` : null);
    if (nyckel?.includes('calc-')) {
      ut.set(nyckel, [las('name'), las('role'), las('type'), las('inputmode'), /\shidden\b/.test(attribut), inre.trim()]);
    }
  }
  return [...ut].sort();
}

test('(E3-10) lånesidan har samma id, namn, etiketter och texter som appen', () => {
  const vyn = calcViewHtml();
  const start = vyn.indexOf('<section class="card" id="calc-loan"');
  const appen = vyn.slice(start, vyn.indexOf('</section>', start));
  const sida = sidan('lan');
  const ruta = sida.slice(sida.indexOf('id="rakna-ruta"'), sida.indexOf('<noscript>'));
  assert.ok(innehall(appen).length > 20);
  assert.deepEqual(innehall(ruta), innehall(appen));

  const alla = (html, monster) => [...html.matchAll(monster)].map((traff) => traff[1].trim());
  for (const monster of [/<option value="([^"]*">[^<]*)/g, /<th scope="col">([^<]*)/g, /<summary>([^<]*)/g]) {
    assert.ok(alla(appen, monster).length > 0);
    assert.deepEqual(alla(ruta, monster), alla(appen, monster));
  }
  // Etiketterna i resultatet, tipset och förklaringen har inget id.
  assert.deepEqual(alla(ruta, /<li>(?:<span[^>]*>)?([^<:]*)/g), alla(appen, /<span class="summary-label"[^>]*>([^<]*)/g));
  assert.ok(ruta.includes(`<p class="artikel-not">${alla(appen, /<p class="field-hint">([^<]*)/g)[0]}</p>`));
  assert.ok(ruta.includes(`<h3>Så räknar vi</h3>\n<p class="artikel-not">${alla(appen, /<h4>Så räknar vi<\/h4>\s*<p>([^<]*)/g)[0]}</p>`));
  assert.ok(ruta.includes('<form class="raknare-form" id="calc-loan-form" novalidate autocomplete="off">'));
});
