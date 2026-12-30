import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';

import { growthPlan, loanCalculation } from '../src/core/calc.js';
import { carCost } from '../src/core/car.js';
import { comparisonText, electricityCost, electricityText } from '../src/core/electricity.js';
import { RATE_OLD_TEXT, conversionText, rateText } from '../src/core/exchange.js';
import { formatRateHundredths } from '../src/core/loan.js';
import { formatSek } from '../src/core/money.js';
import { MUNICIPALITY_TAX } from '../src/core/municipalities.js';
import { MORTGAGE_KEYS, mortgagePlan, validateMortgageDraft } from '../src/core/mortgage.js';
import { formatPercent } from '../src/core/percent.js';
import { ROTRUT_KEYS, rotRutPlan, validateRotRutDraft } from '../src/core/rotrut.js';
import { STUDENT_KEYS, studentLoanPlan, validateStudentDraft } from '../src/core/student-loan.js';
import { WAGE_KEYS, wageAfterTax } from '../src/core/wage.js';
import { yearSources, yearlyValues } from '../src/core/yearly-values.js';
import { CALCULATORS, EMBED_PATHS, RUT_PAGE, STUDENT_PAGE, renderCalculatorPage, renderEmbedPage } from '../src/server/calculators.js';
import { getArticleDir } from '../src/server/paths.js';
import { calcViewHtml, createArtikelDom, createFetch, flush, loadArtikel } from './helpers/dom.js';
import { readTemplate } from './helpers/sidor.js';

// ARKITEKTUR.md, "Etapp 3": (E3-9) till (E3-11) och, för omgång 2, (E4-10) och (E4-11).

const IDAG = '2026-12-29';
const KURSVAG = '/api/valutakurser';
const USD = Object.freeze({ currency: 'USD', rateE5: 1051086, date: '2026-12-28' });
const EUR = Object.freeze({ currency: 'EUR', rateE5: 1099450, date: '2026-12-28' });
const kurser = (...rates) => ({ status: 200, json: { source: 'Sveriges riksbank', rates } });
const template = await readTemplate();
const sidan = (namn) => renderCalculatorPage(template, `/rakna/${namn}`, IDAG);

// doldVid har rutans läge varje gång formuläret får en lyssnare.
async function starta(t, namn, { svar = kurser(EUR, USD), idag = IDAG, html = sidan(namn) } = {}) {
  const dom = createArtikelDom(html);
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
  for (const [namn, vantade] of [['ranta-pa-ranta', []], ['lan', []], ['elkostnad', []], ['bilkostnad', []], ['lon-efter-skatt', []], ['bolan', []],
    ['rot-och-rut', []], ['csn', []], ['valuta', [['GET', KURSVAG]]]]) {
    await t.test(namn, async (t2) => {
      const { fore, doldVid, ruta, anrop } = await starta(t2, namn);
      assert.equal(fore, true, 'rutan syns före skriptet');
      assert.ok(doldVid.length > 0 && doldVid.every((dold) => dold), 'rutan visades innan lyssnarna fanns');
      assert.equal(ruta.hidden, false, 'rutan är dold efter skriptet');
      assert.deepEqual(anrop.map(({ method, url }) => [method, url]), vantade);
    });
  }
});

// Fälten för varje inbäddad räknare och ett svar som ska synas.
const INBADDADE = {
  'ranta-pa-ranta': [{ 'calc-growth-start': '100000', 'calc-growth-monthly': '1000', 'calc-growth-rate': '7', 'calc-growth-years': '10' }, 'calc-growth-final'],
  lan: [{ 'calc-loan-amount': '200000', 'calc-loan-rate': '5', 'calc-loan-months': '24' }, 'calc-loan-monthly'],
  elkostnad: [{ 'calc-electricity-usage': '5000', 'calc-electricity-fixed-price': '98', 'calc-electricity-fixed-fee': '49' }, 'calc-electricity-rows'],
  bilkostnad: [{ 'calc-car-mil': '1500', 'calc-car-consumption': '0,65', 'calc-car-fuel-price': '18,49' }, 'calc-car-per-mil'],
  'lon-efter-skatt': [{ 'calc-wage-salary': '35000', 'calc-wage-table': '33' }, 'calc-wage-net'],
  bolan: [{ 'calc-mortgage-income': '30000', 'calc-mortgage-expenses': '18000', 'calc-mortgage-down': '500000', 'calc-mortgage-rate': '4' }, 'calc-mortgage-price'],
  'rot-och-rut': [{ 'calc-rotrut-labor': '40000' }, 'calc-rotrut-pay'],
  csn: [{ 'calc-student-debt': '300000', 'calc-student-age': '30' }, 'calc-student-year']
};

test('(E7-10) varje inbäddad räknare räknar som på sin sida, utan att hämta något', async (t) => {
  const inbaddad = await fs.readFile(path.join(getArticleDir(), 'inbaddad.html'), 'utf8');
  assert.deepEqual(EMBED_PATHS.map((sokvag) => sokvag.slice('/badda-in/'.length)), Object.keys(INBADDADE));
  const ovriga = [RUT_PAGE, STUDENT_PAGE, MUNICIPALITY_TAX[0].url];
  const nycklar = { mortgage: MORTGAGE_KEYS, rotrut: ROTRUT_KEYS, student: STUDENT_KEYS, wage: WAGE_KEYS };
  for (const [namn, [varden, svarsfalt]] of Object.entries(INBADDADE)) {
    const visat = [];
    for (const html of [sidan(namn), renderEmbedPage(inbaddad, `/badda-in/${namn}`, IDAG)]) {
      await t.test(namn, async (t2) => {
        const { dom, skriv, anrop } = await starta(t2, namn, { html });
        skriv(varden);
        assert.deepEqual(anrop, []);
        assert.ok(dom.falt(svarsfalt).textContent.length + dom.falt(svarsfalt).children.length > 0, `${namn} räknade inte`);
        visat.push(dom.ids.filter((id) => id !== 'innehall').map((id) => [id, dom.falt(id).hidden, dom.falt(id).textContent, dom.falt(id).children.map((rad) => rad.textContent)]));
      });
    }
    assert.deepEqual(visat[1], visat[0], namn);
    const html = renderEmbedPage(inbaddad, `/badda-in/${namn}`, IDAG);
    assert.equal(/<form\b[^>]*\baction=/i.test(html), false, namn);
    const { key, path: egen } = CALCULATORS.find((entry) => entry.path === `/rakna/${namn}`);
    const kallor = nycklar[key] === undefined ? [] : yearSources(nycklar[key], 2027).map(({ url }) => url);
    const lankar = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(([, href]) => href);
    assert.deepEqual(lankar.filter((href) => href !== egen && !kallor.includes(href) && !ovriga.includes(href)), [], namn);
    assert.ok(lankar.includes(egen), namn);
  }
  assert.equal(renderEmbedPage(inbaddad, '/badda-in/valuta', IDAG), null);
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

test('(E3-9) raknesida.js har exakt fyra importer', async () => {
  const kalla = await fs.readFile(new URL('../src/web/raknesida.js', import.meta.url), 'utf8');
  assert.deepEqual([...kalla.matchAll(/\bfrom\s*(['"])(.*?)\1/g)].map((traff) => traff[2]), ['/core/dates.js', '/core/yearly-values.js', '/rakna.js', '/rakneregler.js']);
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

const EL = { 'calc-electricity-usage': '5000', 'calc-electricity-fixed-price': '125,50', 'calc-electricity-fixed-fee': '49', 'calc-electricity-variable-price': '98,25', 'calc-electricity-variable-fee': '59' };
const EL_TOM = 'Fyll i förbrukningen och minst ett elpris så visas resultatet här.';
const BIL = {
  'calc-car-mil': '1500', 'calc-car-consumption': '0,65', 'calc-car-fuel-price': '18,49', 'calc-car-insurance': '450', 'calc-car-interest': '300',
  'calc-car-tax': '1200', 'calc-car-depreciation': '18000', 'calc-car-other': '4000'
};
const BIL_TOM = 'Fyll i körsträckan och dina kostnader så visas resultatet här.';
const RATTA = 'Rätta fältet som är markerat ovan.';

// Vad som syns: resultatet eller tomraden, och texten vid varje fält som har ett fel.
function lage(dom, del) {
  const [resultat, tomt] = [`calc-${del}-result`, `calc-${del}-empty`].map((id) => dom.falt(id).hidden);
  assert.notEqual(resultat, tomt, 'resultatet och tomraden syns samtidigt, eller ingen av dem');
  const fel = dom.ids.filter((id) => id.endsWith('-error') && dom.falt(id).textContent !== '');
  return [resultat ? dom.falt(`calc-${del}-empty`).textContent : 'resultat', Object.fromEntries(fel.map((id) => [id.slice(5 + del.length + 1, -6), dom.falt(id).textContent]))];
}

test('(E3-11) elen: varje läge, båda avtalen och varje fält till rätt nyckel', async (t) => {
  const { dom, skriv } = await starta(t, 'elkostnad');
  const avtal = () => dom.falt('calc-electricity-rows').children.map((rad) => rad.textContent);
  const PRISET = 'Fyll i elpriset för minst ett avtal.';
  assert.deepEqual(lage(dom, 'electricity'), [EL_TOM, {}]);
  skriv({ 'calc-electricity-fixed-fee': '49' });
  assert.deepEqual(lage(dom, 'electricity'), [EL_TOM, {}], 'flera fält fattas');
  skriv({ 'calc-electricity-usage': '5000' });
  assert.deepEqual(lage(dom, 'electricity'), ['Fyll i elpriset för avtalet också.', {}]);
  skriv({ 'calc-electricity-fixed-fee': '' });
  assert.deepEqual(lage(dom, 'electricity'), [PRISET, {}]);
  skriv({ 'calc-electricity-usage': '' });
  assert.deepEqual(lage(dom, 'electricity'), [EL_TOM, {}], 'tömt formulär');

  skriv(EL);
  const costs = electricityCost({ usageKwh: 5000, fixed: { priceHundredths: 12550, feeOre: 4900 }, variable: { priceHundredths: 9825, feeOre: 5900 } });
  assert.deepEqual(lage(dom, 'electricity'), ['resultat', {}]);
  assert.deepEqual(avtal(), [electricityText('Fast avtal', costs.fixed), electricityText('Rörligt avtal', costs.variable)]);
  assert.deepEqual(texter(dom, 'calc-electricity-comparison'), [comparisonText(costs)]);

  skriv({ 'calc-electricity-usage': 'x' });
  assert.deepEqual(lage(dom, 'electricity'), [RATTA, { usage: 'Förbrukningen måste vara ett helt antal kWh, till exempel 5000.' }]);
  assert.deepEqual([avtal(), texter(dom, 'calc-electricity-comparison')], [[], ['']], 'resultatet står kvar');
  skriv({ 'calc-electricity-usage': '' });
  assert.deepEqual(lage(dom, 'electricity'), ['Förbrukningen måste vara ett helt antal kWh, till exempel 5000.', {}], 'ett tomt fält får inget fel');

  skriv({ 'calc-electricity-usage': '5000', 'calc-electricity-variable-price': '', 'calc-electricity-variable-fee': '' });
  assert.deepEqual([lage(dom, 'electricity'), avtal(), texter(dom, 'calc-electricity-comparison')], [['resultat', {}], [electricityText('Fast avtal', costs.fixed)], ['']]);
  skriv({ ...EL, 'calc-electricity-fixed-price': '', 'calc-electricity-fixed-fee': '' });
  assert.deepEqual(avtal(), [electricityText('Rörligt avtal', costs.variable)]);
  // Allt som behövs är ifyllt, men en frivillig avgift är fel.
  skriv({ 'calc-electricity-fixed-fee': '49 kronor' });
  assert.deepEqual(lage(dom, 'electricity'), [RATTA, { 'fixed-fee': 'Beloppet måste vara ett tal.' }]);
});

test('(E3-11) bilen: varje läge, delarna och varje fält till rätt nyckel', async (t) => {
  const { dom, skriv } = await starta(t, 'bilkostnad');
  const summor = () => texter(dom, 'calc-car-per-mil', 'calc-car-month', 'calc-car-year');
  assert.deepEqual(lage(dom, 'car'), [BIL_TOM, {}]);
  skriv({ 'calc-car-mil': ' ' });
  assert.deepEqual(lage(dom, 'car'), [BIL_TOM, {}], 'ett tomt formulär får inget fel');
  skriv({ 'calc-car-mil': '1500' });
  assert.deepEqual(lage(dom, 'car'), ['Fyll i minst en kostnad.', {}]);
  skriv({ 'calc-car-consumption': '0,65' });
  assert.deepEqual(lage(dom, 'car'), ['Fyll i priset per liter eller kWh också.', {}]);
  skriv({ 'calc-car-mil': '' });
  assert.deepEqual(lage(dom, 'car'), [BIL_TOM, {}], 'flera fält fattas');

  skriv(BIL);
  const kostnad = carCost({
    mil: 1500, consumptionHundredths: 65, fuelPriceOre: 1849, insuranceOre: 45000, interestOre: 30000, taxOre: 120000,
    depreciationOre: 1800000, otherOre: 400000
  });
  assert.deepEqual([lage(dom, 'car'), dom.falt('calc-car-details').hidden], [['resultat', {}], false]);
  assert.deepEqual(summor(), [kostnad.perMilOre, kostnad.monthOre, kostnad.yearOre].map(formatSek));
  assert.deepEqual(rader(dom, 'calc-car-rows'), kostnad.parts.map(({ label, ore }) => [label, formatSek(ore)]));

  skriv({ 'calc-car-tax': '-1' });
  assert.deepEqual(lage(dom, 'car'), [RATTA, { tax: 'Beloppet måste vara större än 0 kr.' }]);
  assert.deepEqual([summor(), rader(dom, 'calc-car-rows'), dom.falt('calc-car-details').hidden], [['', '', ''], [], true], 'resultatet står kvar');
});

test('(E3-11) ett halvskrivet tal får inget fel förrän fältet lämnas', async (t) => {
  const { dom, skriv } = await starta(t, 'bilkostnad');
  skriv(BIL);
  skriv({ 'calc-car-consumption': '0,' });
  assert.deepEqual(lage(dom, 'car'), ['resultat', {}]);
  assert.equal(rader(dom, 'calc-car-rows').some(([namn]) => namn === 'Drivmedel'), false);
  skriv({ 'calc-car-consumption': '0,' }, 'change');
  assert.deepEqual(lage(dom, 'car'), [RATTA, { consumption: 'Förbrukningen måste vara ett tal, till exempel 0,65.' }]);
  skriv({ 'calc-car-consumption': '0,6' });
  assert.deepEqual(lage(dom, 'car'), ['resultat', {}]);
});

// Etiketterna, tomtexterna och förklaringen, ordagrant ur specen.
test('(E3-11) el- och bilsidans fält och texter', () => {
  const falt = (html) => [...html.matchAll(/<label for="([^"]*)">([^<]*)<\/label>\n  <input id="([^"]*)" name="([^"]*)" type="text" inputmode="decimal" autocomplete="off" \/>(?:\n  <p class="artikel-not">[^<]*<\/p>)?\n  <p class="raknare-fel" id="([^"]*)-error" role="alert"><\/p>/g)]
    .map(([, etikettFor, etikett, id, namn, fel]) => {
      assert.deepEqual([etikettFor, fel], [id, id]);
      return [id, namn, etikett];
    });
  const [el, bil] = [sidan('elkostnad'), sidan('bilkostnad')];
  assert.deepEqual(falt(el), [
    ['calc-electricity-usage', 'usageKwh', 'Förbrukning per år (kWh)'],
    ['calc-electricity-fixed-price', 'fixedPrice', 'Fast avtal: pris (öre per kWh)'],
    ['calc-electricity-fixed-fee', 'fixedFeeSek', 'Fast avtal: avgift per månad (kr)'],
    ['calc-electricity-variable-price', 'variablePrice', 'Rörligt avtal: pris (öre per kWh)'],
    ['calc-electricity-variable-fee', 'variableFeeSek', 'Rörligt avtal: avgift per månad (kr)']
  ]);
  assert.deepEqual(falt(bil), [
    ['calc-car-mil', 'mil', 'Körsträcka per år (mil)'],
    ['calc-car-consumption', 'consumption', 'Förbrukning per mil (liter eller kWh)'],
    ['calc-car-fuel-price', 'fuelPrice', 'Pris per liter eller kWh (kr)'],
    ['calc-car-insurance', 'insuranceSek', 'Försäkring per månad (kr)'],
    ['calc-car-interest', 'interestSek', 'Ränta och avgifter på billånet per månad (kr)'],
    ['calc-car-tax', 'taxSek', 'Fordonsskatt per år (kr)'],
    ['calc-car-depreciation', 'depreciationSek', 'Värdeminskning per år (kr)'],
    ['calc-car-other', 'otherSek', 'Övrigt per år (kr)']
  ]);
  for (const [html, delar] of [
    [el, [
      '<form class="raknare-form" id="calc-electricity-form" novalidate autocomplete="off">',
      '<p class="artikel-not">Skriv priserna med moms. 1,25 kr är 125 öre.</p>',
      'name="variablePrice" type="text" inputmode="decimal" autocomplete="off" />\n  <p class="artikel-not">Räkna in elbolagets påslag, inte bara spotpriset.</p>\n',
      '<p class="artikel-not">Kostnaden för ett år är förbrukningen gånger elpriset, plus tolv månadsavgifter. Kostnaden per månad är året delat med tolv. Ett rörligt pris ändras hela tiden, så skriv ett snitt från dina fakturor. Elnätet och energiskatten är inte med, eftersom de kostar lika mycket vilket elavtal du än har. Alla priser är de du själv skriver in.</p>'
    ]],
    [bil, [
      '<form class="raknare-form" id="calc-car-form" novalidate autocomplete="off">',
      'name="consumption" type="text" inputmode="decimal" autocomplete="off" />\n  <p class="artikel-not">6,5 liter per 100 km är 0,65 liter per mil.</p>\n',
      '<p class="artikel-not">Övrigt är till exempel service, däck, besiktning och parkering.</p>',
      '<li>Per mil: <strong id="calc-car-per-mil"></strong></li>', '<li>Per månad: <span id="calc-car-month"></span></li>', '<li>Per år: <span id="calc-car-year"></span></li>',
      '<summary>Visa vad som kostar</summary>', '<th scope="col">Kostnad</th><th scope="col">Per år</th>',
      '<p class="artikel-not">Kostnaden för ett år är drivmedel, värdeminskning, skatt och övrigt, plus tolv månader med försäkring och ränta. Drivmedel är antalet mil gånger förbrukningen gånger priset. Amorteringen på billånet är inte med, eftersom värdeminskningen redan visar vad bilen kostar att äga. Alla uppgifter är de du själv skriver in.</p>'
    ]]
  ]) {
    for (const del of delar) {
      assert.ok(html.includes(del), del);
    }
  }
});

const LON = { 'calc-wage-salary': '35000', 'calc-wage-municipality': '0331-35' };
const LON_TOM = 'Fyll i lönen och välj kommun så visas resultatet här.';
const LON_ID = ['net', 'tax', 'percent', 'year-net', 'year-tax', 'used-table'].map((id) => `calc-wage-${id}`);

test('(E4-10) lönen: varje läge, tabellen före kommunen och resultatet mot kärnan', async (t) => {
  const { dom, skriv } = await starta(t, 'lon-efter-skatt');
  const vantat = (table) => {
    const lon = wageAfterTax({ salaryOre: 3500000, table }, yearlyValues(WAGE_KEYS, 2027));
    return [formatSek(lon.netOre), formatSek(lon.taxOre), formatPercent(lon.taxTenths), formatSek(lon.yearNetOre), formatSek(lon.yearTaxOre), String(table)];
  };
  assert.deepEqual(lage(dom, 'wage'), [LON_TOM, {}]);
  skriv({ 'calc-wage-salary': '35000' });
  assert.deepEqual(lage(dom, 'wage'), ['Välj din kommun, eller skriv din skattetabell.', {}]);
  skriv({ 'calc-wage-salary': '', 'calc-wage-municipality': '0331-35' }, 'change');
  assert.deepEqual(lage(dom, 'wage'), [LON_TOM, {}], 'lönen fattas');
  skriv(LON);
  assert.deepEqual([lage(dom, 'wage'), texter(dom, ...LON_ID)], [['resultat', {}], vantat(35)]);
  skriv({ 'calc-wage-table': '33' });
  assert.deepEqual(texter(dom, ...LON_ID), vantat(33));
  assert.deepEqual(texter(dom, 'calc-wage-net', 'calc-wage-percent'), ['27\u00a0873,00\u00a0kr', '20,4\u00a0%']);
  skriv({ 'calc-wage-table': '3' });
  assert.deepEqual(lage(dom, 'wage'), [RATTA, { table: 'Räknaren har skattetabell 29 till 42.' }]);
  assert.deepEqual(texter(dom, ...LON_ID), ['', '', '', '', '', ''], 'resultatet står kvar');
});

test('(E4-10) bolånet: varje läge, varje fält till rätt nyckel, tabellen och null', async (t) => {
  const { dom, skriv } = await starta(t, 'bolan');
  const TOM = 'Fyll i inkomsten, andra utgifter, kontantinsatsen och räntan så visas resultatet här.';
  const ID = ['price', 'loan', 'share', 'cost', 'amortization', 'relief', 'limit', 'blank'].map((id) => `calc-mortgage-${id}`);
  const vantat = (draft) => mortgagePlan(validateMortgageDraft(draft).value, yearlyValues(MORTGAGE_KEYS, 2027));
  const GRANSEN = 'Då går hela din inkomst åt, och inget blir över i månaden. Banken räknar med högre ränta och egna marginaler och kan låna ut mindre.';
  const visat = (plan, limit, blank = '') => [
    ...[plan.priceOre, plan.loanOre].map(formatSek), formatPercent(plan.loanTenths),
    ...[plan.rows[0].costOre, plan.amortizationOre, plan.reliefOre].map(formatSek), limit, blank
  ];
  assert.deepEqual(lage(dom, 'mortgage'), [TOM, {}]);
  skriv({ 'calc-mortgage-income': '30000', 'calc-mortgage-rate': '4' });
  assert.deepEqual(lage(dom, 'mortgage'), [TOM, {}], 'kontantinsatsen fattas');
  skriv({ 'calc-mortgage-down': '500000' });
  assert.deepEqual(lage(dom, 'mortgage'), ['Fyll i dina andra utgifter, eller skriv 0.', {}]);
  skriv({ 'calc-mortgage-expenses': '0' });
  const utanAvgift = vantat({ incomeSek: 30000, expensesSek: 0, downPaymentSek: 500000, ratePercent: 4 });
  assert.deepEqual(texter(dom, ...ID), visat(utanAvgift, 'Kontantinsatsen sätter gränsen.', 'Du har inte skrivit någon avgift eller drift, så den räknas som noll.'));
  skriv({ 'calc-mortgage-expenses': '18000', 'calc-mortgage-fee': '3000' });
  const plan = vantat({ incomeSek: 30000, expensesSek: 18000, feeSek: 3000, downPaymentSek: 500000, ratePercent: 4 });
  assert.deepEqual([lage(dom, 'mortgage'), texter(dom, ...ID)], [['resultat', {}], visat(plan, GRANSEN)]);
  assert.deepEqual(rader(dom, 'calc-mortgage-rows'), plan.rows.map((rad) => [
    formatRateHundredths(rad.rateHundredths), formatSek(rad.interestOre), formatSek(rad.costOre), formatSek(rad.leftOre)
  ]));
  assert.deepEqual(rader(dom, 'calc-mortgage-rows').map(([ranta, , , kvar]) => [ranta, kvar])[1], ['5,00\u00a0%', '\u22121\u00a0500,00\u00a0kr']);

  // Lånet stannar vid gränsen för amortering, så pengar blir över: exakt 100 kr, och ett öre mindre.
  const BANKEN = 'Banken räknar med högre ränta och egna marginaler och kan låna ut mindre.';
  for (const [inkomst, kvar, text] of [['19475', '100,00\u00a0kr', BANKEN], ['19474,99', '99,99\u00a0kr', GRANSEN]]) {
    skriv({ 'calc-mortgage-income': inkomst, 'calc-mortgage-expenses': '15000', 'calc-mortgage-fee': '', 'calc-mortgage-down': '450000' });
    assert.deepEqual([rader(dom, 'calc-mortgage-rows')[0][3], ...texter(dom, 'calc-mortgage-limit')], [kvar, text], inkomst);
  }

  skriv({ 'calc-mortgage-income': '45000', 'calc-mortgage-expenses': '20000', 'calc-mortgage-fee': '3000', 'calc-mortgage-down': '30000' });
  assert.deepEqual(texter(dom, 'calc-mortgage-limit'), ['Kontantinsatsen sätter gränsen.']);
  skriv({ 'calc-mortgage-expenses': '42000' });
  assert.deepEqual(lage(dom, 'mortgage'), ['Utgifterna är lika stora som inkomsten eller större, så inget blir kvar till ett lån.', {}]);
  assert.deepEqual([texter(dom, ...ID), rader(dom, 'calc-mortgage-rows')], [Array(8).fill(''), []], 'resultatet står kvar');
  skriv({ 'calc-mortgage-expenses': '41999,99' });
  assert.deepEqual(lage(dom, 'mortgage'), ['Det som blir kvar räcker inte till ett lån med de här uppgifterna.', {}]);
  skriv({ 'calc-mortgage-fee': 'x' });
  assert.deepEqual(lage(dom, 'mortgage'), [RATTA, { fee: 'Beloppet måste vara ett tal.' }]);
});

test('(E4-10) rot och rut: varje läge, varje fält till rätt nyckel och noten om taket', async (t) => {
  const { dom, skriv } = await starta(t, 'rot-och-rut');
  const TOM = 'Fyll i arbetskostnaden så visas resultatet här.';
  const visat = () => texter(dom, 'calc-rotrut-pay', 'calc-rotrut-deduction', 'calc-rotrut-left', 'calc-rotrut-limit');
  const regler = yearlyValues(ROTRUT_KEYS, 2027);
  const vantat = (draft, limit) => {
    const plan = rotRutPlan(validateRotRutDraft(draft, regler).value, regler);
    return [plan.payOre, plan.deductionOre, plan.roomOre - plan.deductionOre].map(formatSek).concat(limit);
  };
  assert.deepEqual(lage(dom, 'rotrut'), [TOM, {}]);
  skriv({ 'calc-rotrut-kind': 'rut' }, 'change');
  assert.deepEqual(lage(dom, 'rotrut'), [TOM, {}], 'arbetskostnaden fattas');
  const draft = { kind: 'rut', laborSek: 40000, otherSek: 5000, usedRotSek: 30000, usedRutSek: 20000 };
  skriv({ 'calc-rotrut-labor': '40000', 'calc-rotrut-other': '5000', 'calc-rotrut-used-rot': '30000', 'calc-rotrut-used-rut': '20000' });
  assert.deepEqual([lage(dom, 'rotrut'), visat()], [['resultat', {}], vantat(draft, '')]);
  assert.deepEqual(visat().slice(1, 3), ['20\u00a0000,00\u00a0kr', '5\u00a0000,00\u00a0kr']);
  skriv({ 'calc-rotrut-kind': 'rot', 'calc-rotrut-labor': '100000' }, 'change');
  assert.deepEqual(visat(), vantat({ ...draft, kind: 'rot', laborSek: 100000 }, 'Avdraget stannar vid taket. Utan taket hade det varit 30\u00a0000,00\u00a0kr.'));
  skriv({ 'calc-rotrut-used-rot': '50001' });
  assert.deepEqual([lage(dom, 'rotrut'), visat()], [[RATTA, { 'used-rot': 'Rotavdraget är högst 50\u00a0000,00\u00a0kr per person och år.' }], ['', '', '', '']]);
});

test('(E4-10) studielånet: varje läge och de tre sorterna', async (t) => {
  const { dom, skriv } = await starta(t, 'csn');
  const visat = () => texter(dom, 'calc-student-year', 'calc-student-fee', 'calc-student-month', 'calc-student-time', 'calc-student-note');
  const regler = yearlyValues(STUDENT_KEYS, 2027);
  const TOM = 'Fyll i skulden och åldern så visas resultatet här.';
  assert.deepEqual(lage(dom, 'student'), [TOM, {}]);
  skriv({ 'calc-student-debt': '207000' });
  assert.deepEqual(lage(dom, 'student'), [TOM, {}], 'åldern fattas');
  for (const [debtSek, age, firstYear, ar, not] of [
    ['207000', '51', '', 14, ''],
    ['300000', '33', '2024', 22, ''],
    ['100000', '30', '', 12, 'Det är det lägsta årsbeloppet.'],
    ['5000', '30', '', 1, 'Skulden är mindre än det lägsta årsbeloppet, så hela betalas första året.']
  ]) {
    skriv({ 'calc-student-debt': debtSek, 'calc-student-age': age, 'calc-student-first': firstYear });
    const plan = studentLoanPlan(validateStudentDraft({ debtSek, age, firstYear }, regler, 2027).value, regler);
    assert.deepEqual([lage(dom, 'student'), visat()], [['resultat', {}], [...[plan.yearOre, plan.feeOre, plan.monthOre].map(formatSek), `Du har ${ar} år kvar att betala.`, not]]);
  }
  skriv({ 'calc-student-first': '2028' });
  assert.deepEqual(lage(dom, 'student'), [RATTA, { first: 'Skriv ett år till och med 2027.' }]);
  skriv({ 'calc-student-age': '65', 'calc-student-first': '' });
  assert.deepEqual([lage(dom, 'student'), visat()], [[RATTA, { age: 'Räknaren gäller till och med det år du fyller 64.' }], ['', '', '', '', '']]);
});

test('(E4-10) året kommer från sidan: finns inga värden för det startar inte räknaren', async (t) => {
  for (const namn of ['lon-efter-skatt', 'bolan', 'rot-och-rut', 'csn']) {
    await t.test(namn, async (t2) => {
      const html = sidan(namn).replace('data-ar="2027"', 'data-ar="2026"');
      assert.notEqual(html, sidan(namn));
      await assert.rejects(starta(t2, namn, { html }), { name: 'RangeError', message: /saknas för 2026\.$/ });
    });
  }
});

// Alla filer som en fil i src/web laddar, direkt eller genom andra.
async function laddade(start) {
  const src = new URL('../src/', import.meta.url);
  const hittade = new Set();
  const ko = [new URL(start, new URL('web/', src))];
  while (ko.length > 0) {
    const fil = ko.pop();
    const kalla = await fs.readFile(fil, 'utf8');
    for (const [, specifier] of kalla.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) {
      const mal = specifier.startsWith('/core/')
        ? new URL(specifier.slice(1), src)
        : new URL(specifier.startsWith('/') ? `web${specifier}` : specifier, specifier.startsWith('/') ? src : fil);
      if (!hittade.has(mal.href)) {
        hittade.add(mal.href);
        ko.push(mal);
      }
    }
  }
  return [...hittade].map((href) => href.slice(src.href.length));
}

test('(E4-11) bara räknarnas sidor laddar årsvärdena, och ingen sida laddar kommunerna', async () => {
  assert.ok((await laddade('raknesida.js')).includes('core/yearly-values.js'));
  for (const fil of ['artikel.js', 'rakna.js', 'app.js', 'raknare.js']) {
    const filer = await laddade(fil);
    assert.ok(filer.includes('core/money.js'), fil);
    assert.equal(filer.includes('core/yearly-values.js'), false, fil);
  }
  for (const fil of (await fs.readdir(new URL('../src/web/', import.meta.url))).filter((namn) => namn.endsWith('.js'))) {
    assert.equal((await laddade(fil)).includes('core/municipalities.js'), false, fil);
  }
});
