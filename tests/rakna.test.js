import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  growthLines,
  growthPlan,
  loanCalculation,
  savingAddedText,
  savingBudgetDraft,
  savingPlan,
  validateSavingDraft
} from '../src/core/calc.js';
import { nowIso } from '../src/core/dates.js';
import { conversionText, rateText } from '../src/core/exchange.js';
import { formatSek } from '../src/core/money.js';
import { closeDatabase, getDatabase } from '../src/server/db.js';
import { SAVE_ID_PATTERN } from '../src/server/save-requests.js';
import { createServer } from '../src/server/server.js';
import { signIn } from './helpers/account.js';
import { calcViewHtml, createDom, createFetch, flush, loadApp, oppningstagg, raknaUrl } from './helpers/dom.js';
import { readCssRules, stripCssComments } from './helpers/tema.js';

// Vyn Räkna: ARKITEKTUR.md del 16 A, (C1)–(C13). (C11) står i tests/app.test.js,
// (KB1), och här för en vy som är ifylld genom formulären.

const WEB = (name) => fileURLToPath(new URL(`../src/web/${name}`, import.meta.url));
const IDAG = '2026-12-28';
const KURSVAG = '/api/valutakurser';
const MALLVAG = '/api/mallar/2026-12';
const NATFEL = 'Det gick inte att nå appens server. Försök igen.';
const MIG = Object.freeze({ status: 200, json: { email: 'nils@example.se', id: 'konto-nils' } });
const UTLOGGAD = Object.freeze({ status: 401, json: { error: 'Du är inte inloggad.' } });
const MANADEN = Object.freeze({
  status: 200, json: { items: [], totals: { incomeOre: 0, expenseOre: 0, savingOre: 0, leftOre: 0 }, budgets: [] }
});
const USD = Object.freeze({ currency: 'USD', rateE5: 1051086, date: '2026-12-23' });
const EUR = Object.freeze({ currency: 'EUR', rateE5: 1099450, date: '2026-12-23' });
const HUF = Object.freeze({ currency: 'HUF', rateE5: 2828, date: '2026-12-17' });
const kurser = (...rates) => ({ status: 200, json: { source: 'Sveriges riksbank', rates } });
const VYER = ['login-view', 'month-view', 'overview-view', 'account-view', 'calc-view', 'calendar-view', 'contracts-view', 'partner-view', 'settings-view'];
const DELAR = ['growth', 'loan', 'goal', 'currency', 'buffer'];
const OVERSIKT = '/api/oversikt/2026-12';

// svar har svaret, eller en funktion som ger det, per väg; null håller anropet kvar.
async function starta(t, svar = {}, { idag = IDAG } = {}) {
  const dom = createDom();
  const { fetch, anrop } = createFetch((anropet) => {
    const [, ratt] = Object.entries({
      '/api/mig': MIG,
      '/api/auth/': { status: 204 },
      '/api/manad/': MANADEN,
      '/api/rakningar/': { status: 200, json: { bills: [], reminders: [] } },
      '/api/sparmal/': { status: 200, json: { goals: [] } },
      '/api/rapport/': { status: 200, json: { months: [], rows: [], largest: null } },
      '/api/mallar/': { status: 201, json: {} },
      '/api/oversikt/': { status: 200, json: { months: [], savedThisYear: 0 } },
      [KURSVAG]: kurser(USD, EUR, HUF),
      ...svar
    }).sort(([a], [b]) => b.length - a.length).find(([vag]) => anropet.url.startsWith(vag));
    return typeof ratt === 'function' ? ratt(anropet) : ratt;
  });
  const { bytDag } = await loadApp(t, { document: dom.document, fetch, idag });
  await flush();
  return { dom, anrop, bytDag, window: globalThis.window, till: (vag) => anrop.filter(({ url }) => url === vag) };
}

async function startaVyn(t, svar, val) {
  const startad = await starta(t, svar, val);
  startad.dom.falt('show-calc').utlos('click');
  await flush();
  return startad;
}

function formularet(dom, id) {
  return DELAR.map((del) => dom.falt(`calc-${del}-form`)).concat(dom.falt('calc-goal-budget-form'))
    .find((form) => form.attlingar().includes(dom.falt(id)));
}

// Ett tecken i taget märks inte i attrappen: värdet sätts och input utlöses på formuläret.
function skriv(dom, varden) {
  for (const [id, value] of Object.entries(varden)) {
    dom.falt(id).value = value;
    formularet(dom, id).utlos('input', { target: dom.falt(id) });
  }
}

function lamna(dom, id) {
  formularet(dom, id).utlos('change', { target: dom.falt(id) });
}

const text = (dom, id) => dom.falt(id).textContent;
const texter = (dom, ...id) => id.map((ett) => text(dom, ett));
const celler = (dom, id) => dom.rader(id).map((rad) => rad.children.map((cell) => cell.textContent));
const synliga = (dom, id) => id.filter((ett) => !dom.falt(ett).hidden);
const resultat = (dom, del) => synliga(dom, [`calc-${del}-empty`, `calc-${del}-result`]);
const skicka = (dom) => dom.falt('calc-goal-budget-form').utlos('submit', { preventDefault() {} });

// Översiktens tolv månader till och med december 2026. Beloppen är de sista månadernas utgifter.
const utgifter = (...ore) => ({
  status: 200,
  json: { months: Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, expenseOre: ore[i - 12 + ore.length] ?? 0 })), savedThisYear: 0 }
});

const TILLVAXT = Object.freeze({
  'calc-growth-start': '100000', 'calc-growth-monthly': '1000', 'calc-growth-rate': '7', 'calc-growth-years': '3'
});
const LANET = Object.freeze({ 'calc-loan-amount': '1200', 'calc-loan-rate': '12', 'calc-loan-months': '24' });
const MALET = Object.freeze({ 'calc-goal-target': '10000', 'calc-goal-date': '2027-06-01' });
const MALPLAN = Object.freeze({ startMonth: '2026-12', endMonth: '2027-06', months: 7, leftOre: 1000000, perMonthOre: 142858 });

test('(C1) menyknappen står på sin plats, och vyn har specens fält, etiketter och texter ordagrant', async () => {
  const html = (await fs.readFile(WEB('index.html'), 'utf8')).replace(/\r\n/g, '\n');
  assert.match(html, new RegExp([
    '<button type="button" class="secondary" id="show-overview">Översikt</button>',
    '<button type="button" class="secondary" id="show-calendar">Kalender</button>',
    '<button type="button" class="secondary" id="show-contracts">Avtal</button>',
    '<button type="button" class="secondary" id="show-partner">Partner</button>',
    '<button type="button" class="secondary" id="show-calc">Räkna</button>',
    '<button type="button" class="secondary" id="show-account">Mitt konto</button>'
  ].join('\\s*')));
  const ordning = ['account-view', 'calc-view', 'calendar-view', 'contracts-view', 'settings-view'].map((id) => html.indexOf(`<section id="${id}" hidden>`));
  assert.deepEqual([...ordning].sort((a, b) => a - b), ordning);
  assert.equal(ordning.includes(-1), false);

  const vyn = calcViewHtml().replace(/\s*\n\s*/g, '\n');
  const finns = (del) => assert.equal(vyn.split(del).length - 1, 1, `finns inte exakt en gång: ${del}`);
  finns('<h2>Räkna</h2>\n<button type="button" id="back-from-calc">Tillbaka till månaden</button>');
  for (const [del, etikett, vald] of [
    ['growth', 'Ränta på ränta', true], ['loan', 'Lån', false], ['goal', 'Sparmål', false], ['currency', 'Valuta', false],
    ['buffer', 'Buffert', false]
  ]) {
    finns(`<button type="button" class="secondary" id="calc-show-${del}" aria-pressed="${vald}">${etikett}</button>`);
    finns(`<form id="calc-${del}-form" novalidate>`);
  }
  for (const [del, rubrik, dold] of [
    ['growth', 'Ränta på ränta', ''], ['loan', 'Lån och amortering', ' hidden'], ['goal', 'Sparmål', ' hidden'], ['currency', 'Valuta', ' hidden'],
    ['buffer', 'Buffert', ' hidden']
  ]) {
    finns(`<section class="card" id="calc-${del}"${dold}>\n<h3>${rubrik}</h3>`);
  }
  const tal = 'type="text" inputmode="decimal"';
  for (const [id, name, etikett, typ = tal] of [
    ['calc-growth-start', 'startSek', 'Startbelopp (kr)'],
    ['calc-growth-monthly', 'monthlySek', 'Sparande per månad (kr)'],
    ['calc-growth-rate', 'ratePercent', 'Årlig avkastning (%)'],
    ['calc-growth-years', 'years', 'Antal år'],
    ['calc-loan-amount', 'loanSek', 'Lånebelopp (kr)'],
    ['calc-loan-rate', 'ratePercent', 'Ränta (%)'],
    ['calc-loan-months', 'months', 'Löptid (månader)'],
    ['calc-loan-amortization', 'amortizationSek', 'Amortering per månad (kr)'],
    ['calc-goal-target', 'targetSek', 'Mål (kr)'],
    ['calc-goal-date', 'targetDate', 'När ska du ha sparat klart?', 'type="date"'],
    ['calc-goal-start', 'startSek', 'Redan sparat (kr, valfritt)'],
    ['calc-goal-name', 'name', 'Vad sparar du till? (valfritt)', 'type="text"'],
    ['calc-currency-amount', 'amount', 'Belopp'],
    ['calc-buffer-saved', 'savedSek', 'Redan sparat till buffert (kr, valfritt)']
  ]) {
    const tips = id === 'calc-loan-months' ? '<p class="field-hint">360 månader är 30 år.</p>\n' : '';
    finns(`<label for="${id}">${etikett}</label>\n<input id="${id}" name="${name}" ${typ} autocomplete="off" />\n${tips}<p class="field-error" id="${id}-error" role="alert"></p>`);
  }
  finns('<label for="calc-loan-mode">Räkna med</label>\n<select id="calc-loan-mode" name="mode">\n<option value="term">Löptid</option>\n<option value="amortization">Amortering per månad</option>\n</select>');
  finns('<label for="calc-currency-direction">Räkna om</label>\n<select id="calc-currency-direction" name="direction">\n<option value="from-sek">Från svenska kronor</option>\n<option value="to-sek">Till svenska kronor</option>\n</select>');
  finns('<label for="calc-currency-code">Valuta</label>\n<select id="calc-currency-code" name="currency"></select>');
  finns('<p class="form-error" id="calc-goal-budget-error" role="alert"></p>');
  finns('<button type="submit" class="primary" id="calc-goal-submit">Lägg till som sparande i min budget</button>');
  finns('<p class="lead" id="calc-goal-budget-done" role="status"></p>');
  finns('Omräkningen är gjord av Hem och Ekonomi och är ungefärlig. Banken och kortet använder en annan kurs.');

  assert.deepEqual([...vyn.matchAll(/<h4>Så räknar vi<\/h4>\n<p>([^<]+)<\/p>/g)].map((traff) => traff[1]), [
    'Avkastningen är den effektiva årsräntan, alltså vad pengarna växer på ett helt år. Den läggs till varje månad och ger sedan egen avkastning. Månadssparandet sätts in i slutet av varje månad. Vi räknar inte med skatt, avgifter eller inflation, och verklig avkastning går både upp och ner.',
    'Med löptid betalar du lika mycket varje månad, och räntan är en mindre del för varje månad. Med amortering per månad betalar du av lika mycket varje månad, så kostnaden sjunker när skulden minskar. Räntan är densamma hela tiden, och avgifter och ränteavdrag är inte med.',
    'Vi delar det som fattas med antalet månader, från och med den här månaden till och med månaden för ditt datum. Beloppet avrundas uppåt så att pengarna räcker. Ränta är inte med.',
    'Kursen är Riksbankens mittkurs, i kronor för en enhet av valutan. Den publiceras svenska bankdagar, och vi hämtar den högst en gång per dag. Den visar ungefär vad valutan är värd och är inte en kurs du kan växla till.',
    'Vi tar snittet av utgifterna i din budget, för de avslutade månaderna det senaste året. Sparande räknas inte som utgift. En vanlig tumregel är en buffert på tre till sex månaders utgifter, men hur stor den behöver vara beror på hur du bor och lever.'
  ]);
  assert.match(vyn, /<\/section>\n<p class="lead">Beräkningarna är förenklade och inte finansiell rådgivning\.<\/p>\n<\/section>\n$/);
  for (const huvud of [
    ['År', 'Insatt', 'Avkastning', 'Totalt'],
    ['År', 'Betalat', 'Ränta', 'Amortering', 'Skuld kvar']
  ]) {
    finns(`<tr>${huvud.map((namn) => `<th scope="col">${namn}</th>`).join('')}</tr>`);
  }
});

test('(C2) vyn visas och döljs mot varje annan vy, och utloggad är knappen och vyn dolda', async (t) => {
  const { dom } = await starta(t);
  assert.deepEqual(synliga(dom, VYER), ['month-view']);
  dom.falt('month-error').textContent = 'ett gammalt fel';
  dom.falt('show-calc').utlos('click');
  assert.deepEqual(synliga(dom, VYER), ['calc-view']);
  assert.equal(text(dom, 'month-error'), '');
  assert.equal(dom.falt('back-from-calc').fokusanrop, 1, 'fokus flyttas inte in i vyn');
  dom.falt('back-from-calc').utlos('click');
  assert.deepEqual(synliga(dom, VYER), ['month-view']);
  assert.equal(dom.falt('show-calc').fokusanrop, 1, 'fokus flyttas inte tillbaka');
  for (const [knapp, vy] of [['show-overview', 'overview-view'], ['show-account', 'account-view'], ['show-settings', 'settings-view'], ['log-out', 'login-view']]) {
    dom.falt('show-calc').utlos('click');
    assert.deepEqual(synliga(dom, VYER), ['calc-view'], knapp);
    dom.falt(knapp).utlos('click');
    await flush();
    assert.deepEqual(synliga(dom, VYER), [vy], knapp);
  }
  assert.equal(dom.monthView.attlingar().includes(dom.falt('show-calc')), true, 'knappen står inte i den dolda månadsvyn');
});

test('(C2) ett sent svar från Översikt byter inte vy och skriver inget', async (t) => {
  for (const [vagen, klick, vy] of [
    ['Räkna', ['show-calc'], 'calc-view'],
    ['Mitt konto', ['show-account'], 'account-view'],
    ['Inställningar', ['show-settings'], 'settings-view'],
    ['Räkna och tillbaka', ['show-calc', 'back-from-calc'], 'month-view']
  ]) {
    for (const [namn, svara] of [
      ['200', (anropet) => anropet.svara({ status: 200, json: { months: [], savedThisYear: 100 } })],
      ['500', (anropet) => anropet.svara({ status: 500, json: { error: 'Översiktens fel.' } })],
      ['avvisat', (anropet) => anropet.kasta(new TypeError('Failed to fetch'))]
    ]) {
      await t.test(`(C2) ${vagen}, ${namn}`, async (t2) => {
        const { dom, till } = await starta(t2, { '/api/oversikt/': null });
        dom.falt('show-overview').utlos('click');
        klick.forEach((id) => dom.falt(id).utlos('click'));
        svara(till('/api/oversikt/2026-12')[0]);
        await flush();
        assert.deepEqual(synliga(dom, VYER), [vy]);
        assert.deepEqual(texter(dom, 'month-error', 'overview-label', 'overview-saved'), ['', '', '']);
        assert.equal(dom.falt('show-overview').disabled, false);
      });
    }
  }
  await t.test('(C2) 401 visar inloggningen', async (t2) => {
    const { dom, till } = await starta(t2, { '/api/oversikt/': null });
    dom.falt('show-overview').utlos('click');
    dom.falt('show-calc').utlos('click');
    till('/api/oversikt/2026-12')[0].svara(UTLOGGAD);
    await flush();
    assert.deepEqual(synliga(dom, VYER), ['login-view']);
  });
});

test('(C3) knapparna byter kalkylator, och det ifyllda står kvar', async (t) => {
  const { dom, anrop } = await startaVyn(t);
  const krav = (vald) => {
    assert.deepEqual(synliga(dom, DELAR.map((del) => `calc-${del}`)), [`calc-${vald}`]);
    assert.deepEqual(
      DELAR.filter((del) => dom.falt(`calc-show-${del}`).getAttribute('aria-pressed') === 'true'), [vald], 'aria-pressed'
    );
  };
  krav('growth');
  skriv(dom, TILLVAXT);
  const slut = text(dom, 'calc-growth-final');
  const fore = anrop.length;
  for (const del of ['loan', 'goal', 'currency', 'buffer', 'growth']) {
    dom.falt(`calc-show-${del}`).utlos('click');
    krav(del);
  }
  assert.deepEqual(Object.keys(TILLVAXT).map((id) => dom.falt(id).value), Object.values(TILLVAXT));
  assert.equal(text(dom, 'calc-growth-final'), slut);
  assert.deepEqual(anrop.slice(fore).map(({ url }) => url), [OVERSIKT], 'bara bufferten hämtar när knappen trycks');
});

test('(C4) ränta på ränta räknas om vid varje ändring, och ett fel döljer och tömmer resultatet', async (t) => {
  const { dom } = await startaVyn(t);
  assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-empty']);
  skriv(dom, TILLVAXT);
  const krav = (value) => {
    const plan = growthPlan(value);
    assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-result']);
    assert.equal(dom.falt('calc-growth-details').hidden, false);
    assert.deepEqual(
      texter(dom, 'calc-growth-final', 'calc-growth-paid', 'calc-growth-return'),
      [plan.finalOre, plan.paidOre, plan.returnOre].map(formatSek)
    );
    assert.deepEqual(celler(dom, 'calc-growth-rows'), plan.points.slice(1).map((punkt) => [
      String(punkt.year), ...[punkt.paidOre, punkt.valueOre - punkt.paidOre, punkt.valueOre].map(formatSek)
    ]));
  };
  krav({ startOre: 10000000, monthlyOre: 100000, rateHundredths: 700, years: 3 });
  assert.equal(text(dom, 'calc-growth-end'), 'Om 3 år');
  skriv(dom, { 'calc-growth-years': '2' });
  krav({ startOre: 10000000, monthlyOre: 100000, rateHundredths: 700, years: 2 });
  skriv(dom, { 'calc-growth-rate': '21' });
  assert.equal(text(dom, 'calc-growth-rate-error'), 'Avkastningen får vara högst 20 procent.');
  assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-empty']);
  assert.equal(dom.falt('calc-growth-details').hidden, true);
  assert.deepEqual(texter(dom, 'calc-growth-final', 'calc-growth-paid', 'calc-growth-return', 'calc-growth-end'), ['', '', '', '']);
  assert.deepEqual([dom.rader('calc-growth-rows').length, dom.rader('calc-growth-chart').length], [0, 0]);
  skriv(dom, { 'calc-growth-rate': ' ' });
  assert.equal(text(dom, 'calc-growth-rate-error'), '', 'ett tomt fält ger ett fel');
  assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-empty']);
});

test('(C4) sparmålet: resultatet, redan nått, och felet för datumet från årtalet 1970', async (t) => {
  const { dom } = await startaVyn(t);
  skriv(dom, MALET);
  assert.deepEqual(resultat(dom, 'goal'), ['calc-goal-result']);
  assert.deepEqual(texter(dom, 'calc-goal-monthly', 'calc-goal-period'), [
    '1\u00a0428,58\u00a0kr', '7 månader, från och med december 2026 till och med juni 2027.'
  ]);
  skriv(dom, { 'calc-goal-date': IDAG });
  assert.equal(text(dom, 'calc-goal-period'), '1 månad, december 2026.');
  assert.equal(dom.falt('calc-goal-budget-form').hidden, false);
  skriv(dom, { 'calc-goal-start': '10000' });
  assert.deepEqual(texter(dom, 'calc-goal-monthly', 'calc-goal-period'), ['0,00\u00a0kr', 'Du har redan sparat så mycket som målet.']);
  assert.equal(dom.falt('calc-goal-budget-form').hidden, true);
  assert.equal(dom.falt('calc-goal-submit').disabled, true);
  for (const [datum, fel] of [
    ['0002-06-01', ''], ['1969-12-31', ''], ['1970-01-01', 'Datumet har passerat. Välj dagens datum eller ett senare.'], ['', '']
  ]) {
    skriv(dom, { 'calc-goal-date': datum });
    assert.equal(text(dom, 'calc-goal-date-error'), fel, datum);
    assert.deepEqual(resultat(dom, 'goal'), ['calc-goal-empty'], datum);
    assert.deepEqual(texter(dom, 'calc-goal-monthly', 'calc-goal-period'), ['', ''], datum);
  }
});

test('(C4) submit avbryts i varje formulär', async (t) => {
  const { dom, anrop } = await startaVyn(t);
  const fore = anrop.length;
  for (const id of [...DELAR.map((del) => `calc-${del}-form`), 'calc-goal-budget-form']) {
    let avbrutna = 0;
    dom.falt(id).utlos('submit', { preventDefault() { avbrutna += 1; } });
    assert.equal(avbrutna > 0, true, id);
  }
  await flush();
  assert.equal(anrop.length, fore);
});

test('(C5) lånet med löptid och med amortering: blocken, etiketten, raderna och det dolda fältet', async (t) => {
  const { dom } = await startaVyn(t);
  const krav = (value, etikett, sista, tid) => {
    const plan = loanCalculation(value);
    assert.deepEqual(resultat(dom, 'loan'), ['calc-loan-result']);
    assert.deepEqual(
      texter(dom, 'calc-loan-monthly-label', 'calc-loan-monthly', 'calc-loan-interest', 'calc-loan-amortized', 'calc-loan-total-interest', 'calc-loan-last', 'calc-loan-time'),
      [etikett, ...[plan.firstPaymentOre, plan.firstInterestOre, plan.firstAmortizationOre, plan.totalInterestOre].map(formatSek), sista, tid]
    );
    assert.deepEqual(celler(dom, 'calc-loan-rows'), plan.years.map((ar) => [
      String(ar.year), ...[ar.paymentOre, ar.interestOre, ar.amortizationOre, ar.balanceOre].map(formatSek)
    ]));
  };
  const blocken = () => synliga(dom, ['calc-loan-months-field', 'calc-loan-amortization-field']);
  assert.deepEqual(blocken(), ['calc-loan-months-field']);

  skriv(dom, { ...LANET, 'calc-loan-rate': '0', 'calc-loan-amortization': 'skräp' });
  krav({ loanOre: 120000, rateHundredths: 0, months: 24 }, 'Kostnad per månad', '', '2 år');
  assert.equal(text(dom, 'calc-loan-amortization-error'), '', 'det dolda fältet räknas');
  skriv(dom, { 'calc-loan-rate': '12', 'calc-loan-amortization': '100' });

  skriv(dom, { 'calc-loan-mode': 'amortization' });
  assert.deepEqual(blocken(), ['calc-loan-amortization-field']);
  krav({ loanOre: 120000, rateHundredths: 1200, amortizationOre: 10000 }, 'Kostnad första månaden', 'Sista månaden är kostnaden 101,00\u00a0kr.', '1 år');
  assert.equal(dom.falt('calc-loan-months').value, '24');
  skriv(dom, { 'calc-loan-amortization': '1201' });
  assert.equal(text(dom, 'calc-loan-amortization-error'), 'Amorteringen kan inte vara större än lånet.');
  assert.deepEqual([resultat(dom, 'loan'), dom.falt('calc-loan-details').hidden, dom.rader('calc-loan-rows').length], [['calc-loan-empty'], true, 0]);
  skriv(dom, { 'calc-loan-mode': 'term', 'calc-loan-rate': '0' });
  krav({ loanOre: 120000, rateHundredths: 0, months: 24 }, 'Kostnad per månad', '', '2 år');
  assert.equal(text(dom, 'calc-loan-amortization-error'), '');
});

test('(C6) diagrammet har de två linjerna och ersätts av nästa resultat', async (t) => {
  const { dom } = await startaVyn(t);
  skriv(dom, TILLVAXT);
  for (const years of [3, 5]) {
    skriv(dom, { 'calc-growth-years': String(years) });
    const linjer = growthLines(growthPlan({ startOre: 10000000, monthlyOre: 100000, rateHundredths: 700, years }).points);
    const barn = dom.rader('calc-growth-chart');
    assert.equal(barn.length, 1);
    assert.equal(oppningstagg(barn[0]), '<svg viewBox="0 0 120 60" role="img" class="calc-lines">');
    assert.deepEqual([barn[0].children[0].tagName, barn[0].children[0].textContent], ['title', 'Insatt belopp och totalt värde per år']);
    assert.deepEqual(barn[0].children.slice(1).map(oppningstagg), [
      `<polyline class="calc-line-paid" points="${linjer.paid}">`,
      `<polyline class="calc-line-value" points="${linjer.value}">`
    ]);
  }
});

const KURSRADER = ['calc-currency-rate', 'calc-currency-note'];
const SAKNAS = 'Det gick inte att hämta valutakurserna just nu. Försök igen om en stund.';

test('(C7) kursen hämtas när vyn öppnas, och varje läge har sin rad', async (t) => {
  const { dom, till } = await startaVyn(t, { [KURSVAG]: null });
  assert.equal(till(KURSVAG).length, 1);
  assert.deepEqual(texter(dom, ...KURSRADER), ['', 'Hämtar valutakurserna.']);
  skriv(dom, { 'calc-currency-amount': '1000' });
  assert.deepEqual(resultat(dom, 'currency'), ['calc-currency-empty']);
  const HITTEPA = { currency: 'XXX', rateE5: 100000, date: '2026-12-23' };
  till(KURSVAG)[0].svara(kurser(HITTEPA, USD, EUR, HUF));
  await flush();
  assert.deepEqual(dom.rader('calc-currency-code').map((val) => [val.value, val.textContent]), [
    ['USD', 'USD \u2013 amerikanska dollar'], ['EUR', 'EUR \u2013 euro'], ['HUF', 'HUF \u2013 ungerska forint']
  ]);
  assert.equal(dom.falt('calc-currency-code').value, 'USD');
  assert.deepEqual(resultat(dom, 'currency'), ['calc-currency-result'], 'beloppet från före kursen räknas inte om');
  assert.deepEqual(texter(dom, 'calc-currency-value', ...KURSRADER), [conversionText(100000, USD, 'from-sek'), rateText(USD), '']);
  skriv(dom, { 'calc-currency-direction': 'to-sek' });
  assert.equal(text(dom, 'calc-currency-value'), conversionText(100000, USD, 'to-sek'));
  skriv(dom, { 'calc-currency-code': 'HUF' });
  assert.deepEqual(texter(dom, 'calc-currency-value', ...KURSRADER), [
    conversionText(100000, HUF, 'to-sek'), rateText(HUF), 'Kursen är gammal och kan ha ändrats mycket sedan dess.'
  ]);
  skriv(dom, { 'calc-currency-amount': '-1' });
  assert.equal(text(dom, 'calc-currency-amount-error'), 'Beloppet måste vara större än 0.');
  assert.deepEqual([resultat(dom, 'currency'), text(dom, 'calc-currency-value')], [['calc-currency-empty'], '']);
});

test('(C7) ett fel vid nästa öppning lämnar kursen kvar, och vald valuta behålls när den finns', async (t) => {
  let svaret = kurser(USD, EUR);
  const { dom, till } = await startaVyn(t, { [KURSVAG]: () => svaret });
  skriv(dom, { 'calc-currency-code': 'EUR', 'calc-currency-amount': '10' });
  const fore = texter(dom, 'calc-currency-value', ...KURSRADER);
  const oppna = async (nasta) => {
    svaret = nasta;
    dom.falt('back-from-calc').utlos('click');
    dom.falt('show-calc').utlos('click');
    await flush();
  };
  for (const nasta of [new TypeError('Failed to fetch'), { ...kurser({ ...EUR, rateE5: 1200000 }), status: 500 }, kurser(), { status: 200, json: null }]) {
    await oppna(nasta);
    assert.deepEqual(texter(dom, 'calc-currency-value', ...KURSRADER), fore);
  }
  assert.equal(till(KURSVAG).length, 5);
  await oppna(kurser(USD, { ...EUR, rateE5: 1200000 }));
  assert.equal(dom.falt('calc-currency-code').value, 'EUR');
  assert.equal(text(dom, 'calc-currency-value'), conversionText(1000, { ...EUR, rateE5: 1200000 }, 'from-sek'));
  await oppna(kurser(USD));
  assert.equal(dom.falt('calc-currency-code').value, 'USD');
});

test('(C7) utan någon kurs visas beskedet, och nästa öppning försöker igen', async (t) => {
  for (const [namn, forsta] of [['avvisat', new TypeError('Failed to fetch')], ['500', { status: 500, json: {} }], ['tom lista', kurser()]]) {
    await t.test(`(C7) ${namn}`, async (t2) => {
      let svaret = forsta;
      const { dom } = await startaVyn(t2, { [KURSVAG]: () => svaret });
      assert.deepEqual(texter(dom, ...KURSRADER), ['', SAKNAS]);
      svaret = kurser(USD);
      dom.falt('back-from-calc').utlos('click');
      dom.falt('show-calc').utlos('click');
      await flush();
      assert.deepEqual(texter(dom, ...KURSRADER), [rateText(USD), '']);
    });
  }
});

// Konto A loggar ut och konto B loggar in genom formuläret, och öppnar vyn.
async function bytKonto(dom) {
  dom.falt('log-out').utlos('click');
  await flush();
  dom.falt('login-email').value = 'berit@example.se';
  dom.falt('login-password').value = 'ett långt lösenord';
  dom.falt('login-form').utlos('submit', { preventDefault() {} });
  await flush();
  dom.falt('show-calc').utlos('click');
  await flush();
}

// Tre sätt för konto A:s svar att komma efter bytet. fordrojd har kroppen kvar.
const SENA = Object.freeze({
  svar: (anropet, svaret) => anropet.svara(svaret),
  avvisat: (anropet) => anropet.kasta(new TypeError('Failed to fetch'))
});

test('(C8) konto A:s sena kurs skrivs inte, och konto B:s hämtning står kvar som pågående', async (t) => {
  for (const [namn, sent] of Object.entries(SENA)) {
    await t.test(`(C8) ${namn}`, async (t2) => {
      const { dom, till } = await startaVyn(t2, { [KURSVAG]: null });
      await bytKonto(dom);
      assert.equal(till(KURSVAG).length, 2);
      sent(till(KURSVAG)[0], kurser(EUR));
      await flush();
      assert.deepEqual(texter(dom, ...KURSRADER), ['', 'Hämtar valutakurserna.']);
      assert.equal(dom.rader('calc-currency-code').length, 0);
      skriv(dom, { 'calc-currency-amount': '10' });
      assert.equal(text(dom, 'calc-currency-note'), 'Hämtar valutakurserna.', 'konto B:s hämtning räknas inte som pågående');
      till(KURSVAG)[1].svara(kurser(USD));
      await flush();
      assert.deepEqual(texter(dom, ...KURSRADER), [rateText(USD), '']);
    });
  }
  await t.test('(C8) kroppen fördröjd', async (t2) => {
    const { dom, till } = await startaVyn(t2, { [KURSVAG]: null });
    let kropp;
    till(KURSVAG)[0].svara({ status: 200, json: new Promise((resolve) => { kropp = resolve; }) });
    await flush();
    await bytKonto(dom);
    kropp(kurser(EUR).json);
    await flush();
    assert.deepEqual(texter(dom, ...KURSRADER), ['', 'Hämtar valutakurserna.']);
    assert.equal(dom.rader('calc-currency-code').length, 0);
  });
});

const POSTKROPP = Object.freeze({
  kind: 'saving', name: 'Resa', amountSek: 1428.58, category: 'other_savings', interval: 'monthly', toMonth: '2027-06'
});
const KVITTO = 'Resa lades till som sparande i din budget: 1\u00a0428,58\u00a0kr i månaden från och med december 2026 till och med juni 2027.';
const budgetdelen = (dom) => [
  ...texter(dom, 'calc-goal-name-error', 'calc-goal-budget-error', 'calc-goal-budget-done'), dom.falt('calc-goal-submit').disabled
];
const manadsanrop = (startad) => startad.till('/api/manad/2026-12').length;
const rapportanrop = (startad) => startad.till('/api/rapport/2026-12/12').length;

test('(C8) konto A:s sena svar på sparposten skrivs inte, och konto B:s anrop står kvar som pågående', async (t) => {
  const kontobyte = async (t2, svara) => {
    const startad = await startaVyn(t2, { '/api/mallar/': null });
    const { dom, till } = startad;
    skriv(dom, { ...MALET, 'calc-goal-name': 'Resa' });
    skicka(dom);
    await svara.fore?.(till(MALLVAG)[0]);
    await bytKonto(dom);
    skriv(dom, { ...MALET, 'calc-goal-name': 'Bil' });
    skicka(dom);
    assert.equal(till(MALLVAG).length, 2);
    const fore = manadsanrop(startad);
    svara.efter(till(MALLVAG)[0]);
    await flush();
    assert.deepEqual(budgetdelen(dom), ['', '', '', true]);
    skicka(dom);
    assert.equal(till(MALLVAG).length, 2, 'konto B:s anrop räknas inte som pågående');
    assert.equal(manadsanrop(startad), fore, 'onAdded anropades för konto A');
    assert.deepEqual(synliga(dom, VYER), ['calc-view']);
    till(MALLVAG)[1].svara({ status: 201, json: {} });
    await flush();
    assert.equal(text(dom, 'calc-goal-budget-done'), KVITTO.replace('Resa', 'Bil'));
  };
  await t.test('(C8) 201', (t2) => kontobyte(t2, { efter: (a) => a.svara({ status: 201, json: {} }) }));
  await t.test('(C8) 401', (t2) => kontobyte(t2, { efter: (a) => a.svara(UTLOGGAD) }));
  await t.test('(C8) avvisat', (t2) => kontobyte(t2, { efter: (a) => a.kasta(new TypeError('Failed to fetch')) }));
  await t.test('(C8) kroppen fördröjd', (t2) => {
    let kropp;
    return kontobyte(t2, {
      fore: async (a) => {
        a.svara({ status: 201, json: new Promise((resolve) => { kropp = resolve; }) });
        await flush();
      },
      efter: () => kropp({})
    });
  });
});

test('(C9) sparposten skickas exakt en gång, och knappen är avslagen tills något ändras', async (t) => {
  const startad = await startaVyn(t, { '/api/mallar/': null });
  const { dom, till } = startad;
  assert.equal(dom.falt('calc-goal-submit').disabled, true, 'knappen är påslagen utan plan');
  skicka(dom);
  assert.equal(till(MALLVAG).length, 0);
  skriv(dom, { ...MALET, 'calc-goal-name': 'Resa' });
  assert.equal(dom.falt('calc-goal-submit').disabled, false);
  skicka(dom);
  assert.equal(dom.falt('calc-goal-submit').disabled, true, 'knappen är påslagen under väntan');
  skicka(dom);
  assert.equal(till(MALLVAG).length, 1, 'ett dubbelklick skickar två poster');
  assert.deepEqual([till(MALLVAG)[0].method, JSON.parse(till(MALLVAG)[0].body)], ['POST', POSTKROPP]);
  const fore = manadsanrop(startad);
  const rapporterFore = rapportanrop(startad);
  till(MALLVAG)[0].svara({ status: 201, json: {} });
  await flush();
  assert.equal(rapportanrop(startad), rapporterFore + 1, 'rapporten hämtas inte om');
  assert.deepEqual(budgetdelen(dom), ['', '', KVITTO, true]);
  assert.equal(manadsanrop(startad), fore + 1, 'månaden hämtas inte om');
  assert.deepEqual(synliga(dom, VYER), ['calc-view']);
  skicka(dom);
  assert.equal(till(MALLVAG).length, 1, 'ett klick efter 201 skickar posten igen');
  lamna(dom, 'calc-goal-target');
  assert.deepEqual(budgetdelen(dom), ['', '', KVITTO, true], 'att lämna ett fält räknas som en ändring');

  for (const andring of [{ 'calc-goal-name': 'Bil' }, { 'calc-goal-target': '20000' }]) {
    skriv(dom, andring);
    assert.deepEqual(budgetdelen(dom), ['', '', '', false]);
    skicka(dom);
    till(MALLVAG).at(-1).svara({ status: 201, json: {} });
    await flush();
    assert.equal(dom.falt('calc-goal-submit').disabled, true);
  }
  assert.equal(till(MALLVAG).length, 3);
  assert.deepEqual(JSON.parse(till(MALLVAG)[2].body), { ...POSTKROPP, name: 'Bil', amountSek: 2857.15 });
});

test('(C9) en ändring under väntan slår på knappen efter 201', async (t) => {
  for (const andring of [{ 'calc-goal-name': 'Bil' }, { 'calc-goal-target': '20000' }]) {
    await t.test(`(C9) ${Object.keys(andring)[0]}`, async (t2) => {
      const { dom, till } = await startaVyn(t2, { '/api/mallar/': null });
      skriv(dom, { ...MALET, 'calc-goal-name': 'Resa' });
      skicka(dom);
      skriv(dom, andring);
      assert.equal(dom.falt('calc-goal-submit').disabled, true);
      till(MALLVAG)[0].svara({ status: 201, json: {} });
      await flush();
      assert.deepEqual(budgetdelen(dom), ['', '', KVITTO, false]);
    });
  }
});

test('(C9) efter ett dygnsbyte skickas planen som visas', async (t) => {
  const { dom, till, bytDag } = await startaVyn(t, {}, { idag: '2026-12-31' });
  skriv(dom, MALET);
  bytDag('2027-01-01');
  skicka(dom);
  await flush();
  assert.equal(till(MALLVAG).length, 1);
  assert.deepEqual(JSON.parse(till(MALLVAG)[0].body), { ...POSTKROPP, name: 'Sparande till mål' });
  assert.equal(text(dom, 'calc-goal-budget-done'), savingAddedText('Sparande till mål', MALPLAN));
});

test('(C9) varje annat svar har sin text, och posten går att skicka igen', async (t) => {
  const FALTFEL = (field) => ({ status: 400, json: { error: 'Något är fel ifyllt.', fieldErrors: [{ field, message: 'Fältets text.' }] } });
  for (const [namn, svaret, vantat] of [
    ['400 för namnet', FALTFEL('name'), ['Fältets text.', '', '', false]],
    ['400 för ett annat fält', FALTFEL('toMonth'), ['', 'Något är fel ifyllt.', '', false]],
    ['500 med fel för namnet', { ...FALTFEL('name'), status: 500 }, ['', 'Något är fel ifyllt.', '', false]],
    ['403', { status: 403, json: { error: 'Nej.' } }, ['', 'Nej.', '', false]],
    ['500 utan JSON', { status: 500 }, ['', NATFEL, '', false]],
    ['avvisat', new TypeError('Failed to fetch'), ['', NATFEL, '', false]]
  ]) {
    await t.test(`(C9) ${namn}`, async (t2) => {
      let nasta = svaret;
      const startad = await startaVyn(t2, { '/api/mallar/': () => nasta });
      const { dom, till } = startad;
      skriv(dom, { ...MALET, 'calc-goal-name': 'Resa' });
      const fore = manadsanrop(startad);
      skicka(dom);
      await flush();
      assert.deepEqual(budgetdelen(dom), vantat);
      assert.equal(manadsanrop(startad), fore);
      nasta = { status: 201, json: {} };
      skicka(dom);
      await flush();
      assert.equal(till(MALLVAG).length, 2);
      assert.deepEqual(budgetdelen(dom), ['', '', KVITTO, true]);
    });
  }
  await t.test('(C9) 401', async (t2) => {
    const { dom } = await startaVyn(t2, { '/api/mallar/': UTLOGGAD });
    skriv(dom, MALET);
    skicka(dom);
    await flush();
    assert.deepEqual(synliga(dom, VYER), ['login-view']);
  });
  await t.test('(C9) ett för långt namn skickas inte', async (t2) => {
    const { dom, till } = await startaVyn(t2);
    skriv(dom, { ...MALET, 'calc-goal-name': 'a'.repeat(61) });
    skicka(dom);
    assert.deepEqual(budgetdelen(dom), ['Namnet får vara högst 60 tecken.', '', '', false]);
    assert.equal(till(MALLVAG).length, 0);
    skriv(dom, { 'calc-goal-name': 'a' });
    assert.equal(text(dom, 'calc-goal-name-error'), '', 'felet står kvar när namnet ändras');
  });
});

const MILJO = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, APP_URL: undefined, NODE_ENV: undefined };

function sattMiljo(varden) {
  for (const [name, value] of Object.entries(varden)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

test('(C10) sparposten från den 31:a finns i varje månad till och med målmånaden, men inte före eller efter', async (t) => {
  const tidigare = Object.fromEntries(Object.keys(MILJO).map((name) => [name, process.env[name]]));
  sattMiljo(MILJO);
  const server = createServer();
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await closeDatabase();
    sattMiljo(tidigare);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { cookie } = await signIn(getDatabase(), { email: 'anna@example.se', now: nowIso() });
  const anropa = (method, path, body) => new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', Cookie: cookie };
    const req = http.request({ host: '127.0.0.1', port: server.address().port, method, path, agent: false, headers }, (res) => {
      let svar = '';
      res.setEncoding('utf8');
      res.on('data', (del) => { svar += del; });
      res.on('end', () => resolve({ status: res.statusCode, text: svar }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });

  const plan = savingPlan(validateSavingDraft({ targetSek: '3000', targetDate: '2027-02-28', startSek: '' }, '2026-12-31').value);
  const { month, body } = savingBudgetDraft({ name: 'Resa', plan }).value;
  const skapad = await anropa('POST', `/api/mallar/${month}`, body);
  assert.equal(skapad.status, 201, skapad.text);
  const poster = {};
  for (const manad of ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03']) {
    const svar = await anropa('GET', `/api/manad/${manad}`);
    assert.equal(svar.status, 200, svar.text);
    poster[manad] = JSON.parse(svar.text).items.map(({ kind, name, amountOre, category }) => [kind, name, amountOre, category]);
  }
  const RESAN = [['saving', 'Resa', 100000, 'other_savings']];
  assert.deepEqual(poster, { '2026-11': [], '2026-12': RESAN, '2027-01': RESAN, '2027-02': RESAN, '2027-03': [] });
});

test('(C11) en ifylld vy är som ny efter utloggning, 401, Ta bort kontot och bakåtcachen', async (t) => {
  const bild = (dom) => dom.ids.filter((id) => id.startsWith('calc-')).map((id) => {
    const { textContent, value, hidden, disabled, children } = dom.falt(id);
    const knapp = id.startsWith('calc-show-') ? dom.falt(id).getAttribute('aria-pressed') : null;
    return [id, textContent, value, hidden, disabled, children.length, knapp];
  });
  let ny;
  await t.test('(C11) facit: vyn för den som just har loggat in', async (t2) => {
    const { dom } = await starta(t2);
    ny = bild(dom);
  });
  for (const [namn, byt] of [
    ['Logga ut', ({ dom }) => dom.falt('log-out').utlos('click')],
    ['401', ({ dom }) => dom.falt('month-next').utlos('click')],
    ['Ta bort kontot', async ({ dom }) => {
      dom.falt('delete-form').utlos('submit', { preventDefault() {} });
      await flush();
      dom.falt('delete-form').utlos('submit', { preventDefault() {} });
    }],
    ['bakåtcachen', ({ window }) => window.utlos('pageshow', { persisted: true })]
  ]) {
    await t.test(`(C11) ${namn}`, async (t2) => {
      const startad = await startaVyn(t2, {
        '/api/manad/2027-01': UTLOGGAD, '/api/oversikt/': utgifter(100000, 0), '/api/mig/radera-kod': { status: 202, json: { token: 'token' } }, '/api/mig': (anropet) => (anropet.method === 'DELETE' ? { status: 204 } : MIG)
      });
      const { dom } = startad;
      skriv(dom, { ...TILLVAXT, ...LANET, 'calc-loan-mode': 'amortization', 'calc-loan-amortization': '100' });
      skriv(dom, { ...MALET, 'calc-goal-start': '1', 'calc-goal-name': 'Resa', 'calc-currency-amount': '10', 'calc-currency-direction': 'to-sek', 'calc-currency-code': 'EUR' });
      skicka(dom);
      dom.falt('calc-show-buffer').utlos('click');
      await flush();
      skriv(dom, { 'calc-buffer-saved': '50' });
      for (const del of DELAR) {
        assert.deepEqual(resultat(dom, del), [`calc-${del}-result`]);
      }
      assert.notEqual(text(dom, 'calc-goal-budget-done'), '');
      dom.falt('calc-show-currency').utlos('click');
      await byt(startad);
      if (namn !== 'bakåtcachen') {
        await flush();
        assert.deepEqual(synliga(dom, VYER), ['login-view']);
      }
      assert.deepEqual(bild(dom), ny);
      await flush();
    });
  }
});

test('(C12) diagrammets regler och regeln mot vågrät rullning finns exakt en gång i style.css', async () => {
  const rules = readCssRules(stripCssComments(await fs.readFile(WEB('style.css'), 'utf8')));
  for (const [selektor, kropp] of [
    ['.calc-lines', 'display: block; width: 100%; height: auto; overflow: visible;'],
    ['.calc-line-paid, .calc-line-value', 'fill: none; stroke-width: 2px; vector-effect: non-scaling-stroke;'],
    ['.calc-line-paid', 'stroke: var(--kategori-slate); stroke-dasharray: 6 4;'],
    ['.calc-line-value', 'stroke: var(--ikon-bla);']
  ]) {
    const traffar = rules.filter(({ selector }) => selector.replace(/\s+/g, ' ') === selektor);
    assert.deepEqual(traffar.map(({ body, context }) => [body.replace(/\s+/g, ' '), context]), [[kropp, []]], selektor);
  }
  const tabellen = rules.filter(({ selector }) => selector === '.calc-table');
  assert.equal(tabellen.length, 1);
  assert.match(tabellen[0].body, /overflow-x: auto;/);
});

test('(C13) ett tal som slutar på komma eller punkt ger inget fel förrän fältet lämnas', async (t) => {
  const FEL = 'Beloppet måste vara ett tal.';
  const LEDNING = 'Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000 eller 139,50.';
  const { dom } = await startaVyn(t);
  skriv(dom, { ...TILLVAXT, 'calc-growth-start': '139' });
  const for139 = texter(dom, 'calc-growth-final', 'calc-growth-paid');
  for (const varde of ['139,', '139.', '139, ']) {
    skriv(dom, { 'calc-growth-start': varde });
    assert.equal(text(dom, 'calc-growth-start-error'), '', varde);
    assert.deepEqual([resultat(dom, 'growth'), texter(dom, 'calc-growth-final', 'calc-growth-paid')], [['calc-growth-result'], for139], varde);
  }
  skriv(dom, { 'calc-growth-start': '139,5' });
  assert.notDeepEqual(texter(dom, 'calc-growth-final', 'calc-growth-paid'), for139);
  skriv(dom, { 'calc-growth-start': '139,x' });
  assert.equal(text(dom, 'calc-growth-start-error'), FEL, 'nästa tecken ger inte felet');
  skriv(dom, { 'calc-growth-start': '139,' });
  assert.equal(text(dom, 'calc-growth-start-error'), '');
  lamna(dom, 'calc-growth-start');
  assert.equal(text(dom, 'calc-growth-start-error'), LEDNING, 'change ger inte felet');
  assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-empty']);
  skriv(dom, { 'calc-growth-years': '4' });
  assert.equal(text(dom, 'calc-growth-start-error'), LEDNING, 'felet försvinner när ett annat fält skrivs');

  // Andra fält visar sina fel medan ett tal är ofärdigt.
  skriv(dom, { 'calc-growth-start': '139', 'calc-growth-rate': '21', 'calc-growth-years': '4,' });
  assert.deepEqual(
    texter(dom, 'calc-growth-years-error', 'calc-growth-rate-error'), ['', 'Avkastningen får vara högst 20 procent.']
  );
  skriv(dom, { 'calc-loan-amount': '0,' });
  assert.equal(text(dom, 'calc-loan-amount-error'), '');
  lamna(dom, 'calc-loan-amount');
  assert.equal(text(dom, 'calc-loan-amount-error'), LEDNING);
});

test('(C13) kursen som kommer medan talet är ofärdigt visar inget fel', async (t) => {
  const { dom, till } = await startaVyn(t, { [KURSVAG]: null });
  skriv(dom, { 'calc-currency-amount': '10,' });
  till(KURSVAG)[0].svara(kurser(USD));
  await flush();
  assert.equal(text(dom, 'calc-currency-amount-error'), '');
  assert.equal(text(dom, 'calc-currency-value'), conversionText(1000, USD, 'from-sek'));
});

test('(C15) ett långt namn bryts överallt där det visas, och diagrammens text klipps', async () => {
  const rules = readCssRules(stripCssComments(await fs.readFile(WEB('style.css'), 'utf8')));
  const brutna = rules.filter(({ body, context }) => context.length === 0 && /(^|;)\s*overflow-wrap: anywhere;/.test(body))
    .flatMap(({ selector }) => selector.split(',').map((del) => del.trim()));
  for (const selektor of [
    '.section-card', '.item-list', '.ring-legend', '.notice-list', '#item-category-preview', '#category-groups',
    '#category-dialog-text', '#category-settings-status', '#calc-goal-budget-done', '#user-email'
  ]) {
    assert.equal(brutna.includes(selektor), true, `${selektor} bryter inte långa ord`);
  }
  assert.deepEqual(
    rules.filter(({ body }) => /overflow-wrap|word-break/.test(body) && !/overflow-wrap: anywhere;/.test(body)).map(({ selector }) => selector),
    // De här bryter bara ett ord som är bredare än hela raden (ARKITEKTUR.md, "Etapp 2: putsning efter bildgenomgången").
    ['.item-name, .budget-category, .bill-name', '.category-name'],
    'en regel tar tillbaka brytningen'
  );
});

test('(C16) varje vald knapp behåller sin yta vid hovring', async () => {
  const rules = readCssRules(stripCssComments(await fs.readFile(WEB('style.css'), 'utf8')));
  const valda = rules.filter(({ selector, body }) => /\[aria-pressed="true"\]$/.test(selector) && /background/.test(body));
  assert.deepEqual(valda.map(({ selector }) => selector), ['.login-tabs button[aria-pressed="true"]', '.report-periods [aria-pressed="true"]']);
  // Lika tung som button.secondary:hover, så den vinner genom att stå efter.
  const plats = (selektor) => rules.findIndex(({ selector }) => selector === selektor);
  assert.equal(plats('button.secondary:hover') !== -1 && plats('button.secondary:hover') < plats(valda[0].selector), true, valda[0].selector);
  // Lättare än den, så den behöver en egen regel.
  assert.deepEqual(
    rules.filter(({ selector }) => selector === '.report-periods [aria-pressed="true"]:hover').map(({ body, context }) => [body, context]),
    [['background: var(--knapp-fylld-yta-hover);', []]]
  );
});

test('(C17) varje datumfält följer färgläget', async () => {
  const css = stripCssComments(await fs.readFile(WEB('style.css'), 'utf8'));
  assert.deepEqual(
    readCssRules(css).filter(({ body }) => /color-scheme/.test(body)).map(({ selector, body, context }) => [selector, body, context]),
    [['input[type="date"]', 'color-scheme: light dark;', []]]
  );
});

test('(C18) fattas bara startbelopp och månadssparande står det vid fältet', async (t) => {
  const BEHOVS = 'Fyll i ett startbelopp eller ett månadssparande.';
  const { dom } = await startaVyn(t);
  const raden = () => text(dom, 'calc-growth-monthly-error');
  skriv(dom, { 'calc-growth-rate': '7' });
  assert.equal(raden(), '', 'raden visas innan de övriga fälten är ifyllda');
  skriv(dom, { 'calc-growth-years': '10' });
  assert.equal(raden(), BEHOVS);
  assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-empty']);
  for (const [start, manad] of [['0', ''], ['', '0'], ['0', '0,00']]) {
    skriv(dom, { 'calc-growth-start': start, 'calc-growth-monthly': manad });
    assert.equal(raden(), BEHOVS, `${start}/${manad}`);
  }
  skriv(dom, { 'calc-growth-monthly': '', 'calc-growth-start': 'x' });
  assert.equal(raden(), '', 'raden visas när startbeloppet är fel ifyllt');
  skriv(dom, { 'calc-growth-start': '100' });
  assert.equal(raden(), '');
  assert.deepEqual(resultat(dom, 'growth'), ['calc-growth-result']);
});

test('(C19) beskedet om mer än 200 år väntar tills amorteringsfältet har lämnats en gång', async (t) => {
  const FOR_LAGT = 'Då tar lånet mer än 200 år att betala. Skriv minst 1\u00a0250,00\u00a0kr per månad.';
  const { dom } = await startaVyn(t);
  const raden = () => text(dom, 'calc-loan-amortization-error');
  skriv(dom, { 'calc-loan-mode': 'amortization', 'calc-loan-amount': '3000000', 'calc-loan-rate': '3' });
  lamna(dom, 'calc-loan-rate');
  for (const del of ['5', '50', '500']) {
    skriv(dom, { 'calc-loan-amortization': del });
    assert.equal(raden(), '', del);
    assert.deepEqual(resultat(dom, 'loan'), ['calc-loan-empty']);
  }
  skriv(dom, { 'calc-loan-amortization': '4000000' });
  assert.equal(raden(), 'Amorteringen kan inte vara större än lånet.', 'andra fel väntar inte');
  skriv(dom, { 'calc-loan-amortization': '500' });
  lamna(dom, 'calc-loan-amortization');
  assert.equal(raden(), FOR_LAGT);
  skriv(dom, { 'calc-loan-amortization': '5000' });
  assert.equal(raden(), '');
  assert.deepEqual(resultat(dom, 'loan'), ['calc-loan-result']);
  skriv(dom, { 'calc-loan-amortization': '50' });
  assert.equal(raden(), FOR_LAGT, 'beskedet väntar igen fast fältet har lämnats');
  lamna(dom, 'calc-loan-rate');
  assert.equal(raden(), FOR_LAGT, 'beskedet försvinner när ett annat fält lämnas');
  dom.falt('log-out').utlos('click');
  await flush();
  skriv(dom, { 'calc-loan-mode': 'amortization', 'calc-loan-amount': '3000000', 'calc-loan-rate': '3', 'calc-loan-amortization': '5' });
  assert.equal(raden(), '', 'nästa konto får beskedet direkt');
});

test('(C14) ränta på ränta, lån och valuta fungerar på en sida utan app.js och utan inloggning', async (t) => {
  const kalla = (await fs.readFile(WEB('rakna.js'), 'utf8')).replace(/\r\n/g, '\n');
  const importer = [...kalla.matchAll(/\bfrom\s*(['"])(.*?)\1/g)].map((traff) => traff[2]);
  assert.deepEqual(importer, [
    '/core/buffer.js', '/core/calc.js', '/core/car.js', '/core/dates.js', '/core/electricity.js', '/core/exchange.js', '/core/money.js'
  ]);
  assert.equal(/\bimport\s*[('"]/.test(kalla), false);
  assert.equal(kalla.includes('todayIso'), false);

  const tidigare = { document: globalThis.document, fetch: globalThis.fetch };
  t.after(() => { Object.assign(globalThis, tidigare); });
  const dom = createDom();
  const bara = (tillatna) => {
    globalThis.document = {
      ...dom.document,
      querySelector: (selektor) => (tillatna.some((del) => selektor.startsWith(`#calc-${del}-`)) ? dom.document.querySelector(selektor) : null)
    };
  };
  const { fetch, anrop } = createFetch(() => kurser(USD));
  globalThis.fetch = fetch;
  const modul = await import(await raknaUrl());

  bara(['growth']);
  assert.doesNotThrow(() => modul.createGrowthCalculator(), 'kalkylatorn läser element utanför sig själv');
  skriv(dom, TILLVAXT);
  assert.notEqual(text(dom, 'calc-growth-final'), '');
  bara(['loan']);
  modul.createLoanCalculator();
  skriv(dom, LANET);
  assert.notEqual(text(dom, 'calc-loan-monthly'), '');
  assert.equal(anrop.length, 0);
  bara(['currency']);
  await modul.createCurrencyCalculator({ today: () => IDAG }).load();
  skriv(dom, { 'calc-currency-amount': '1000' });
  assert.equal(text(dom, 'calc-currency-value'), conversionText(100000, USD, 'from-sek'));
  assert.deepEqual(anrop.map(({ url }) => url), [KURSVAG]);
});

test('(ID9) sparposten behåller sitt id tills det är känt att den sparades', async (t) => {
  const svaren = [];
  const { dom, anrop, till } = await startaVyn(t, { '/api/mallar/': () => svaren.shift() });
  const spara = async (namn, svar) => {
    svaren.push(svar);
    skriv(dom, { 'calc-goal-name': namn });
    skicka(dom);
    await flush();
    const id = till(MALLVAG).at(-1).headers['X-Save-Id'];
    assert.match(id, SAVE_ID_PATTERN);
    return id;
  };
  skriv(dom, MALET);
  const id = [];
  for (const svar of [new TypeError('Failed to fetch'), { status: 500, json: {} }, { status: 400, json: { error: 'Fel.' } }, { status: 201, json: {} }]) {
    id.push(await spara(`Resa ${id.length}`, svar));
  }
  assert.equal(new Set(id).size, 1, id.join());
  for (const status of [422, 410]) {
    const fore = anrop.length;
    id.push(await spara(`Resa ${status}`, { status, json: { error: `Text ${status}.` } }));
    assert.deepEqual(budgetdelen(dom), ['', `Text ${status}.`, '', false]);
    // Det som redan är sparat syns i månaden och rapporten.
    assert.deepEqual(anrop.slice(fore).filter(({ method = 'GET' }) => method === 'GET').map(({ url }) => url.split('/')[2]), ['manad', 'rapport']);
  }
  id.push(await spara('Sista', new TypeError('Failed to fetch')));
  assert.equal(new Set(id).size, 4, id.join());
  await bytKonto(dom);
  skriv(dom, MALET);
  id.push(await spara('Konto B', { status: 201, json: {} }));
  assert.equal(new Set(id).size, 5, 'konto B fick konto A:s id');
  assert.equal(till(MALLVAG).length, 8);
});

test('(E3-12) appen länkar till räknarna som bara finns som öppna sidor', async () => {
  const vyn = calcViewHtml().replace(/\r\n/g, '\n');
  const flikar = vyn.slice(vyn.indexOf('<div class="report-periods calc-tabs">'), vyn.indexOf('<section class="card" id="calc-growth"'));
  assert.ok(flikar.includes(
    '</div>\n          <p class="lead">Fler räknare (öppnas i ny flik): <a href="/rakna/lon-efter-skatt" target="_blank" rel="noopener">lön efter skatt</a>, <a href="/rakna/bolan" target="_blank" rel="noopener">bolån</a>, <a href="/rakna/rot-och-rut" target="_blank" rel="noopener">rot och rut</a>, <a href="/rakna/csn" target="_blank" rel="noopener">studielån</a>, <a href="/rakna/elkostnad" target="_blank" rel="noopener">elkostnad</a> och <a href="/rakna/bilkostnad" target="_blank" rel="noopener">bilkostnad</a>.</p>\n'
  ));
  const css = (await fs.readFile(WEB('style.css'), 'utf8')).replace(/\r\n/g, '\n');
  assert.ok(css.includes('.login-privacy a,\n#calc-view a {\n  color: var(--lank);\n}'));
});

// ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2", (E4-12).
const HAMTAR = 'Hämtar dina utgifter.';
const INGA_UTGIFTER = 'Lägg in dina utgifter i månaden först, så räknar vi ut bufferten här.';
const bufferten = (dom) => [
  dom.falt('calc-buffer-result').hidden ? text(dom, 'calc-buffer-empty') : 'resultat',
  ...texter(dom, ...['average', 'low', 'high', 'left-low', 'left-high', 'cover', 'period'].map((id) => `calc-buffer-${id}`))
];
const tom = (besked) => [besked, '', '', '', '', '', '', ''];
const visaBuffert = async (dom) => {
  dom.falt('calc-show-buffer').utlos('click');
  await flush();
};
const SNITTET = ['resultat', '21\u00a0000,01\u00a0kr', '63\u00a0000,03\u00a0kr', '126\u00a0000,06\u00a0kr'];
const PERIODEN = 'Snitt från och med oktober 2026 till och med november 2026.';

test('(E4-12) bufferten hämtas när knappen trycks, inte när vyn öppnas, och räknas om när sparat ändras', async (t) => {
  const { dom, till } = await startaVyn(t, { '/api/oversikt/': utgifter(2000000, 2200001, 500000) });
  assert.equal(till(OVERSIKT).length, 0);
  await visaBuffert(dom);
  assert.deepEqual(till(OVERSIKT).map(({ method }) => method), ['GET']);
  assert.deepEqual(bufferten(dom), [...SNITTET, '63\u00a0000,03\u00a0kr', '126\u00a0000,06\u00a0kr', '0,0 månader', PERIODEN]);
  skriv(dom, { 'calc-buffer-saved': '50000' });
  assert.deepEqual(bufferten(dom), [...SNITTET, '13\u00a0000,03\u00a0kr', '76\u00a0000,06\u00a0kr', '2,3 månader', PERIODEN]);
  skriv(dom, { 'calc-buffer-saved': 'x' });
  assert.deepEqual([bufferten(dom), text(dom, 'calc-buffer-saved-error')], [tom('Rätta fältet som är markerat ovan.'), 'Beloppet måste vara ett tal.']);
  skriv(dom, { 'calc-buffer-saved': '' });
  assert.equal(bufferten(dom)[0], 'resultat');
  assert.equal(till(OVERSIKT).length, 1, 'fältet hämtar igen');
});

test('(E4-12) bara innevarande månad, inga utgifter, väntan och varje fel', async (t) => {
  for (const [namn, svaret, vantat] of [
    ['bara innevarande', utgifter(500000), ['resultat', '5\u00a0000,00\u00a0kr', '15\u00a0000,00\u00a0kr', '30\u00a0000,00\u00a0kr', '15\u00a0000,00\u00a0kr',
      '30\u00a0000,00\u00a0kr', '0,0 månader', 'Bygger bara på december 2026, som inte är slut än.']],
    ['en avslutad månad', utgifter(300000, 500000), ['resultat', '3\u00a0000,00\u00a0kr', '9\u00a0000,00\u00a0kr', '18\u00a0000,00\u00a0kr', '9\u00a0000,00\u00a0kr',
      '18\u00a0000,00\u00a0kr', '0,0 månader', 'Snitt för november 2026.']],
    ['inga utgifter', utgifter(), tom(INGA_UTGIFTER)],
    ['väntar', null, tom(HAMTAR)],
    ['500', { status: 500, json: { error: 'Översiktens fel.' } }, tom('Översiktens fel.')],
    ['500 med månader', { ...utgifter(500000, 1), status: 500 }, tom(NATFEL)],
    ['avvisat', new TypeError('Failed to fetch'), tom(NATFEL)],
    ['trasig kropp', { status: 200, json: { months: [{ month: '2026-12' }] } }, tom(NATFEL)],
    ['tom kropp', { status: 200 }, tom(NATFEL)]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom } = await startaVyn(t2, { '/api/oversikt/': svaret });
      await visaBuffert(dom);
      assert.deepEqual(bufferten(dom), vantat);
    });
  }
  await t.test('401', async (t2) => {
    const { dom } = await startaVyn(t2, { '/api/oversikt/': UTLOGGAD });
    await visaBuffert(dom);
    assert.deepEqual([synliga(dom, VYER), bufferten(dom)], [['login-view'], tom(HAMTAR)]);
  });
  await t.test('nästa tryck försöker igen', async (t2) => {
    let svaret = { status: 500, json: {} };
    const { dom } = await startaVyn(t2, { '/api/oversikt/': () => svaret });
    await visaBuffert(dom);
    assert.deepEqual(bufferten(dom), tom(NATFEL));
    svaret = utgifter(2000000, 2200001, 500000);
    await visaBuffert(dom);
    assert.equal(bufferten(dom)[0], 'resultat');
    svaret = null;
    await visaBuffert(dom);
    assert.deepEqual(bufferten(dom), tom(HAMTAR), 'det förra resultatet står kvar under väntan');
  });
});

test('(E4-12) utgifterna hämtas på nytt när vyn öppnas med Buffert vald, och det gamla snittet visas inte', async (t) => {
  let svaret = utgifter();
  const { dom, till } = await startaVyn(t, { '/api/oversikt/': () => svaret });
  await visaBuffert(dom);
  assert.deepEqual(bufferten(dom), tom(INGA_UTGIFTER));
  const oppnaIgen = async () => {
    dom.falt('back-from-calc').utlos('click');
    dom.falt('show-calc').utlos('click');
    await flush();
  };
  svaret = utgifter(300000, 0);
  await oppnaIgen();
  assert.equal(till(OVERSIKT).length, 2);
  assert.equal(bufferten(dom)[1], '3\u00a0000,00\u00a0kr');
  svaret = null;
  await oppnaIgen();
  assert.deepEqual(bufferten(dom), tom(HAMTAR), 'det gamla snittet står kvar');
  dom.falt('calc-show-loan').utlos('click');
  await oppnaIgen();
  assert.equal(till(OVERSIKT).length, 3, 'hämtar fast en annan flik är vald');
});

test('(E4-12) det äldre trycket skrivs inte, hur det än slutar', async (t) => {
  for (const [namn, sent] of [
    ['200', (anropet) => anropet.svara(utgifter(100, 100))],
    ['500', (anropet) => anropet.svara({ status: 500, json: { error: 'Sent fel.' } })],
    ['avvisat', (anropet) => anropet.kasta(new TypeError('Failed to fetch'))]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, till } = await startaVyn(t2, { '/api/oversikt/': null });
      await visaBuffert(dom);
      await visaBuffert(dom);
      till(OVERSIKT)[1].svara(utgifter(2000000, 2200001, 500000));
      await flush();
      const visat = bufferten(dom);
      assert.equal(visat[1], '21\u00a0000,01\u00a0kr');
      sent(till(OVERSIKT)[0]);
      await flush();
      assert.deepEqual(bufferten(dom), visat);
    });
  }
});

test('(E4-12) konto A:s sena svar skrivs inte hos konto B, och utloggningen tömmer', async (t) => {
  for (const [namn, sent] of [
    ['200', (anropet) => anropet.svara(utgifter(100, 100))],
    ['401', (anropet) => anropet.svara(UTLOGGAD)],
    ['avvisat', (anropet) => anropet.kasta(new TypeError('Failed to fetch'))]
  ]) {
    await t.test(namn, async (t2) => {
      const { dom, till } = await startaVyn(t2, { '/api/oversikt/': null });
      await visaBuffert(dom);
      await bytKonto(dom);
      sent(till(OVERSIKT)[0]);
      await flush();
      assert.deepEqual([synliga(dom, VYER), bufferten(dom)], [['calc-view'], tom(HAMTAR)]);
      assert.equal(till(OVERSIKT).length, 1, 'hämtningen görs utan ett tryck');
    });
  }
  await t.test('kroppen fördröjd', async (t2) => {
    const { dom, till } = await startaVyn(t2, { '/api/oversikt/': null });
    await visaBuffert(dom);
    let kropp;
    till(OVERSIKT)[0].svara({ status: 200, json: new Promise((resolve) => { kropp = resolve; }) });
    await flush();
    await bytKonto(dom);
    kropp(utgifter(100, 100).json);
    await flush();
    assert.deepEqual(bufferten(dom), tom(HAMTAR));
  });
  await t.test('ifylld', async (t2) => {
    const { dom } = await startaVyn(t2, { '/api/oversikt/': utgifter(100, 100) });
    await visaBuffert(dom);
    skriv(dom, { 'calc-buffer-saved': '7' });
    await bytKonto(dom);
    assert.deepEqual([dom.falt('calc-buffer-saved').value, bufferten(dom)], ['', tom(HAMTAR)]);
    skriv(dom, { 'calc-buffer-saved': '7' });
    assert.deepEqual(bufferten(dom), tom(HAMTAR), 'konto A:s snitt finns kvar');
  });
});

test('(KN12) ett halvt datum i sparmålet ger sin text när fältet lämnas, och inget resultat', async (t) => {
  const { dom } = await startaVyn(t);
  dom.falt('calc-show-goal').utlos('click');
  skriv(dom, MALET);
  assert.deepEqual(resultat(dom, 'goal'), ['calc-goal-result']);
  const datum = dom.falt('calc-goal-date');
  datum.validity = { badInput: true };
  datum.focus();
  skriv(dom, { 'calc-goal-date': '' });
  assert.equal(text(dom, 'calc-goal-date-error'), '', 'felet visas medan datumet skrivs');
  dom.falt('calc-goal-target').focus();
  datum.utlos('blur');
  assert.deepEqual([text(dom, 'calc-goal-date-error'), ...resultat(dom, 'goal')], ['Skriv hela datumet eller töm fältet.', 'calc-goal-empty']);
  datum.validity = { badInput: false };
  skriv(dom, MALET);
  assert.deepEqual([text(dom, 'calc-goal-date-error'), ...resultat(dom, 'goal')], ['', 'calc-goal-result']);
});
