import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { growthPlan, loanCalculation } from '../src/core/calc.js';
import { carCost } from '../src/core/car.js';
import { comparisonText, electricityCost, electricityText } from '../src/core/electricity.js';
import { RATE_OLD_TEXT, conversionText, rateText } from '../src/core/exchange.js';
import { formatSek } from '../src/core/money.js';
import { renderCalculatorPage } from '../src/server/calculators.js';
import { calcViewHtml, createArtikelDom, createFetch, flush, loadArtikel } from './helpers/dom.js';
import { readTemplate } from './helpers/sidor.js';

// ARKITEKTUR.md, "Etapp 3": (E3-9) till (E3-11).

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
  for (const [namn, vantade] of [['ranta-pa-ranta', []], ['lan', []], ['elkostnad', []], ['bilkostnad', []], ['valuta', [['GET', KURSVAG]]]]) {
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
