import { CURRENCIES } from '../core/exchange.js';
import { formatSek } from '../core/money.js';
import { MORTGAGE_KEYS } from '../core/mortgage.js';
import { MUNICIPALITY_TAX, taxTableFor } from '../core/municipalities.js';
import { ROTRUT_KEYS } from '../core/rotrut.js';
import { STUDENT_KEYS } from '../core/student-loan.js';
import { WAGE_KEYS } from '../core/wage.js';
import { valuesYear, yearNoteText, yearSources, yearlyValues } from '../core/yearly-values.js';
import { GLOSSARY_LINK, wordPath } from './glossary.js';
import { escapeHtml } from './markdown.js';
import { BASE_URL_PLACEHOLDER, PUBLISHER, SITE_NAME, fillTemplate, jsonLdScript, linkRow, pageShare, shareTags } from './seo.js';

// De öppna räknarna under /rakna (ARKITEKTUR.md, "Etapp 3"): listan, sidorna och räknarnas
// HTML, som artiklarna också använder. Räknarna har samma id, namn och texter som
// kalkylatorerna i index.html, eftersom båda styrs av rakna.js.

export const CALCULATIONS_PATH = '/rakna';
const EMBED_PATH = '/badda-in';
export const CALCULATION_NOTE = 'Beräkningarna är förenklade och inte finansiell rådgivning.';
export const CONVERSION_NOTE =
  'Omräkningen är gjord av Hem och Ekonomi och är ungefärlig. Banken och kortet använder en annan kurs.';

const LIST_HEADING = 'Räkna';
const LIST_TITLE = 'Ekonomiska räknare, gratis och utan konto';
const LIST_DESCRIPTION =
  'Räkna på lön efter skatt, bolån, rot och rut, studielån, ränta på ränta, elavtal och vad bilen kostar. Gratis och utan konto.';
const LOAN_COMPARISON_PATH = '/raknare';
export const STUDENT_PAGE = 'https://www.csn.se/betala-tillbaka/betala-tillbaka-studielan.html';
export const RUT_PAGE =
  'https://www.skatteverket.se/privat/fastigheterochbostad/rotarbeteochrutarbete/safungerarrutavdraget.4.d5e04db14b6fef2c866097.html';

// embed: räknaren kan visas på andras sidor. Valutan kan det inte, eftersom den hämtar kursen.
// words: ord ur ordlistan som sidan länkar till, när de finns.
function calculator(key, path, texts) {
  return Object.freeze({ key, path: `${CALCULATIONS_PATH}/${path}`, words: [], ...texts });
}

export const CALCULATORS = Object.freeze([
  calculator('growth', 'ranta-pa-ranta', {
    embed: true,
    words: ['ranta-pa-ranta', 'isk'],
    title: 'Ränta på ränta: räkna på ditt sparande',
    heading: 'Ränta på ränta',
    description: 'Räkna ut vad ett startbelopp och ett månadssparande kan växa till med ränta på ränta. Se beloppet år för år i diagram och tabell.',
    card: 'Se hur ett sparande kan växa år för år.',
    ingress: 'Skriv in vad du har, vad du sparar varje månad och vilken avkastning du räknar med.'
  }),
  calculator('loan', 'lan', {
    embed: true,
    words: ['amortering', 'annuitetslan', 'effektiv-ranta'],
    title: 'Räkna på lån och amortering',
    heading: 'Lån och amortering',
    description: 'Räkna ut vad ett lån kostar per månad med löptid eller fast amortering, hur mycket räntan blir totalt och hur skulden minskar år för år.',
    card: 'Månadskostnad, ränta och plan år för år.',
    ingress: 'Skriv in lånet och räntan, och välj löptid eller amortering per månad.'
  }),
  calculator('currency', 'valuta', {
    title: 'Valutaomräknare med Riksbankens kurs',
    heading: 'Räkna om valuta',
    description: 'Räkna om kronor till dollar, euro, pund och andra valutor, och tillbaka. Med kurs från Sveriges riksbank och datumet för kursen.',
    card: 'Kronor till andra valutor och tillbaka.',
    ingress: 'Omräkningen använder den senaste kursen vi har hämtat från Sveriges riksbank.'
  }),
  calculator('electricity', 'elkostnad', {
    embed: true,
    title: 'Elkostnad: fast eller rörligt elavtal',
    heading: 'Vad kostar elen?',
    description: 'Räkna ut vad elen kostar per månad och år, och jämför ett fast och ett rörligt elavtal med din egen förbrukning och dina egna priser.',
    card: 'Jämför fast och rörligt elavtal.',
    ingress: 'Skriv in din förbrukning och priserna från dina avtal. Det räcker med ett avtal.'
  }),
  calculator('car', 'bilkostnad', {
    embed: true,
    title: 'Vad kostar bilen per mil?',
    heading: 'Vad kostar bilen?',
    description: 'Räkna ut vad bilen kostar per mil, per månad och per år med bränsle, försäkring, skatt, värdeminskning och ränta på billånet.',
    card: 'Kostnaden per mil, månad och år.',
    ingress: 'Skriv in det du vet om bilen. Kostnader du lämnar tomma räknas som noll.'
  }),
  calculator('wage', 'lon-efter-skatt', {
    embed: true,
    words: ['skattetabell'],
    title: 'Lön efter skatt per kommun',
    heading: 'Lön efter skatt',
    description: 'Räkna ut lönen efter skatt för din kommun, med skatten i kronor och procent. Bygger på Skatteverkets skattetabeller.',
    card: 'Vad du får ut per månad och år.',
    ingress: 'Skriv in lönen och välj kommun, så ser du ungefär vad som dras och vad du får ut.'
  }),
  calculator('mortgage', 'bolan', {
    embed: true,
    words: ['kalp', 'kontantinsats', 'belaningsgrad', 'ranteavdrag'],
    title: 'Bolånekalkyl: vad har du råd med?',
    heading: 'Vad har du råd att köpa?',
    description: 'Räkna ut hur dyr bostad inkomsten och kontantinsatsen räcker till, och vad månadskostnaden blir om räntan stiger.',
    card: 'Hur dyr bostad pengarna räcker till.',
    ingress: 'Skriv in inkomsten, utgifterna och kontantinsatsen, så ser du ett räkneexempel och vad som händer om räntan stiger.'
  }),
  calculator('rotrut', 'rot-och-rut', {
    embed: true,
    title: 'Räkna ut rotavdrag och rutavdrag',
    heading: 'Rotavdrag och rutavdrag',
    description: 'Räkna ut avdraget för rot och rut och vad du betalar själv, med procenten och taken från Skatteverket.',
    card: 'Avdraget och vad du betalar själv.',
    ingress: 'Skriv in arbetskostnaden från offerten eller fakturan, med moms.'
  }),
  calculator('student', 'csn', {
    embed: true,
    words: ['prisbasbelopp'],
    title: 'CSN: räkna på återbetalningen',
    heading: 'Återbetalning av studielån',
    description: 'Räkna ut ungefär hur mycket du betalar tillbaka på studielånet per år, med din skuld och ålder. Gäller lån från 2022.',
    card: 'Ungefär vad du betalar per år.',
    ingress: 'Skriv in studieskulden och din ålder. Svaret är ungefärligt.'
  })
]);

export const CALCULATOR_PATHS = Object.freeze([CALCULATIONS_PATH, ...CALCULATORS.map(({ path }) => path)]);

function embedPath({ path }) {
  return path.replace(CALCULATIONS_PATH, EMBED_PATH);
}

export const EMBED_PATHS = Object.freeze(CALCULATORS.filter(({ embed }) => embed).map(embedPath));

function currencyOption(currency) {
  const { code, name } = CURRENCIES.find((entry) => entry.code === currency);
  return `<option value="${code}">${code} \u2013 ${name}</option>`;
}

function textField(id, name, label, { attributes = '', hint = '' } = {}) {
  return `<div class="raknare-falt"${attributes}>
  <label for="${id}">${label}</label>
  <input id="${id}" name="${name}" type="text" inputmode="decimal" autocomplete="off" />${hint}
  <p class="raknare-fel" id="${id}-error" role="alert"></p>
</div>`;
}

export const CHART_KEY = `<ul class="raknare-forklaring">
  <li><span class="raknare-ruta artikel-nyckel-varde"></span>Totalt värde</li>
  <li><span class="raknare-ruta artikel-nyckel-insatt"></span>Insatt</li>
</ul>`;

export const GROWTH_TABLE_HEAD =
  '<thead><tr><th scope="col">År</th><th scope="col">Insatt</th><th scope="col">Avkastning</th><th scope="col">Totalt</th></tr></thead>';

export function growthBody() {
  return `<form class="raknare-form" id="calc-growth-form" novalidate>
${textField('calc-growth-start', 'startSek', 'Startbelopp (kr)')}
${textField('calc-growth-monthly', 'monthlySek', 'Sparande per månad (kr)')}
${textField('calc-growth-rate', 'ratePercent', 'Årlig avkastning (%)')}
${textField('calc-growth-years', 'years', 'Antal år')}
</form>
<p class="raknare-tom" id="calc-growth-empty">Fyll i fälten så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-growth-result" hidden>
  <ul class="artikel-summor">
    <li>Slutbelopp: <strong id="calc-growth-final"></strong></li>
    <li>Eget insatt: <span id="calc-growth-paid"></span></li>
    <li>Avkastning: <span id="calc-growth-return"></span></li>
  </ul>
  <div id="calc-growth-chart"></div>
  <p class="artikel-axel"><span>Idag</span><span id="calc-growth-end"></span></p>
${CHART_KEY}
</div>
<details class="raknare-plan" id="calc-growth-details" hidden><summary>Visa år för år</summary><table class="raknare-tabell">${GROWTH_TABLE_HEAD}<tbody id="calc-growth-rows"></tbody></table></details>
<h3>Så räknar vi</h3>
<p class="artikel-not">Avkastningen är den effektiva årsräntan, alltså vad pengarna växer på ett helt år. Den läggs till varje månad och ger sedan egen avkastning. Månadssparandet sätts in i slutet av varje månad. Vi räknar inte med skatt, avgifter eller inflation, och verklig avkastning går både upp och ner.</p>`;
}

export function currencyBody(currency) {
  return `<form class="raknare-form" id="calc-currency-form" novalidate>
${textField('calc-currency-amount', 'amount', 'Belopp')}
<div class="raknare-falt">
  <label for="calc-currency-direction">Räkna om</label>
  <select id="calc-currency-direction" name="direction">
    <option value="to-sek">Till svenska kronor</option>
    <option value="from-sek">Från svenska kronor</option>
  </select>
</div>
<div class="raknare-falt">
  <label for="calc-currency-code">Valuta</label>
  <select id="calc-currency-code" name="currency">${currencyOption(currency)}</select>
</div>
</form>
<p class="artikel-not" id="calc-currency-rate"></p>
<p class="artikel-not" id="calc-currency-note" role="status"></p>
<p class="raknare-tom" id="calc-currency-empty">Skriv ett belopp så räknas det om här.</p>
<div class="raknare-resultat" id="calc-currency-result" hidden>
  <p class="raknare-tal" id="calc-currency-value"></p>
  <p class="artikel-not">${CONVERSION_NOTE}</p>
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Kursen är Riksbankens mittkurs, i kronor för en enhet av valutan. Den publiceras svenska bankdagar, och vi hämtar den högst en gång per dag. Den visar ungefär vad valutan är värd och är inte en kurs du kan växla till.</p>`;
}

export function loanBody() {
  return `<form class="raknare-form" id="calc-loan-form" novalidate autocomplete="off">
${textField('calc-loan-amount', 'loanSek', 'Lånebelopp (kr)')}
${textField('calc-loan-rate', 'ratePercent', 'Ränta (%)')}
<div class="raknare-falt">
  <label for="calc-loan-mode">Räkna med</label>
  <select id="calc-loan-mode" name="mode">
    <option value="term">Löptid</option>
    <option value="amortization">Amortering per månad</option>
  </select>
</div>
${textField('calc-loan-months', 'months', 'Löptid (månader)', {
    attributes: ' id="calc-loan-months-field"',
    hint: '\n  <p class="artikel-not">360 månader är 30 år.</p>'
  })}
${textField('calc-loan-amortization', 'amortizationSek', 'Amortering per månad (kr)', {
    attributes: ' id="calc-loan-amortization-field" hidden'
  })}
</form>
<p class="raknare-tom" id="calc-loan-empty">Fyll i fälten så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-loan-result" hidden>
  <ul class="artikel-summor">
    <li><span id="calc-loan-monthly-label">Kostnad per månad</span>: <strong id="calc-loan-monthly"></strong></li>
    <li>Varav ränta första månaden: <span id="calc-loan-interest"></span></li>
    <li>Varav amortering första månaden: <span id="calc-loan-amortized"></span></li>
    <li>Ränta totalt: <span id="calc-loan-total-interest"></span></li>
    <li>Tid: <span id="calc-loan-time"></span></li>
  </ul>
  <p class="artikel-not" id="calc-loan-last"></p>
</div>
<details class="raknare-plan" id="calc-loan-details" hidden><summary>Visa plan per år</summary><table class="raknare-tabell"><thead><tr><th scope="col">År</th><th scope="col">Betalat</th><th scope="col">Ränta</th><th scope="col">Amortering</th><th scope="col">Skuld kvar</th></tr></thead><tbody id="calc-loan-rows"></tbody></table></details>
<h3>Så räknar vi</h3>
<p class="artikel-not">Med löptid betalar du lika mycket varje månad, och räntan är en mindre del för varje månad. Med amortering per månad betalar du av lika mycket varje månad, så kostnaden sjunker när skulden minskar. Räntan är densamma hela tiden, och avgifter och ränteavdrag är inte med.</p>`;
}

export function electricityBody() {
  return `<form class="raknare-form" id="calc-electricity-form" novalidate autocomplete="off">
${textField('calc-electricity-usage', 'usageKwh', 'Förbrukning per år (kWh)')}
${textField('calc-electricity-fixed-price', 'fixedPrice', 'Fast avtal: pris (öre per kWh)')}
${textField('calc-electricity-fixed-fee', 'fixedFeeSek', 'Fast avtal: avgift per månad (kr)')}
${textField('calc-electricity-variable-price', 'variablePrice', 'Rörligt avtal: pris (öre per kWh)', {
    hint: '\n  <p class="artikel-not">Räkna in elbolagets påslag, inte bara spotpriset.</p>'
  })}
${textField('calc-electricity-variable-fee', 'variableFeeSek', 'Rörligt avtal: avgift per månad (kr)')}
</form>
<p class="artikel-not">Skriv priserna med moms. 1,25 kr är 125 öre.</p>
<p class="raknare-tom" id="calc-electricity-empty">Fyll i förbrukningen och minst ett elpris så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-electricity-result" hidden>
  <ul class="artikel-summor" id="calc-electricity-rows"></ul>
  <p class="artikel-kurs-text" id="calc-electricity-comparison"></p>
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Kostnaden för ett år är förbrukningen gånger elpriset, plus tolv månadsavgifter. Kostnaden per månad är året delat med tolv. Ett rörligt pris ändras hela tiden, så skriv ett snitt från dina fakturor. Elnätet och energiskatten är inte med, eftersom de kostar lika mycket vilket elavtal du än har. Alla priser är de du själv skriver in.</p>`;
}

export function carBody() {
  return `<form class="raknare-form" id="calc-car-form" novalidate autocomplete="off">
${textField('calc-car-mil', 'mil', 'Körsträcka per år (mil)')}
${textField('calc-car-consumption', 'consumption', 'Förbrukning per mil (liter eller kWh)', {
    hint: '\n  <p class="artikel-not">6,5 liter per 100 km är 0,65 liter per mil.</p>'
  })}
${textField('calc-car-fuel-price', 'fuelPrice', 'Pris per liter eller kWh (kr)')}
${textField('calc-car-insurance', 'insuranceSek', 'Försäkring per månad (kr)')}
${textField('calc-car-interest', 'interestSek', 'Ränta och avgifter på billånet per månad (kr)')}
${textField('calc-car-tax', 'taxSek', 'Fordonsskatt per år (kr)')}
${textField('calc-car-depreciation', 'depreciationSek', 'Värdeminskning per år (kr)')}
${textField('calc-car-other', 'otherSek', 'Övrigt per år (kr)')}
</form>
<p class="artikel-not">Övrigt är till exempel service, däck, besiktning och parkering.</p>
<p class="raknare-tom" id="calc-car-empty">Fyll i körsträckan och dina kostnader så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-car-result" hidden>
  <ul class="artikel-summor">
    <li>Per mil: <strong id="calc-car-per-mil"></strong></li>
    <li>Per månad: <span id="calc-car-month"></span></li>
    <li>Per år: <span id="calc-car-year"></span></li>
  </ul>
</div>
<details class="raknare-plan" id="calc-car-details" hidden><summary>Visa vad som kostar</summary><table class="raknare-tabell"><thead><tr><th scope="col">Kostnad</th><th scope="col">Per år</th></tr></thead><tbody id="calc-car-rows"></tbody></table></details>
<h3>Så räknar vi</h3>
<p class="artikel-not">Kostnaden för ett år är drivmedel, värdeminskning, skatt och övrigt, plus tolv månader med försäkring och ränta. Drivmedel är antalet mil gånger förbrukningen gånger priset. Amorteringen på billånet är inte med, eftersom värdeminskningen redan visar vad bilen kostar att äga. Alla uppgifter är de du själv skriver in.</p>`;
}

// Resultatet som en rad per tal: [etikett, id]. Den första raden är svaret.
// note är en egen rad direkt under den första.
function resultRows(part, rows, note = null) {
  const lines = rows.map(([label, id], i) => {
    const tag = i === 0 ? 'strong' : 'span';
    return `    <li>${label}: <${tag} id="calc-${part}-${id}"></${tag}></li>`;
  });
  if (note !== null) {
    lines.splice(1, 0, note);
  }
  return `<ul class="artikel-summor">
${lines.join('\n')}
  </ul>`;
}

// Värdena ur rules i löptext: hundradels procent, och öre som alltid är hela kronor.
function percentText(hundredths) {
  return String(hundredths / 100).replace('.', ',');
}

function wholeSekText(ore) {
  return formatSek(ore).replace(',00', '');
}

function municipalitiesFor(year) {
  return MUNICIPALITY_TAX.find((entry) => entry.year === year);
}

function municipalityOptions(year) {
  return [...municipalitiesFor(year).rows]
    .sort((a, b) => a[1].localeCompare(b[1], 'sv'))
    .map(([code, name, rate]) => `    <option value="${code}-${taxTableFor(rate)}">${name}</option>`)
    .join('\n');
}

function wageBody({ year }) {
  return `<form class="raknare-form" id="calc-wage-form" novalidate autocomplete="off">
${textField('calc-wage-salary', 'salarySek', 'Lön före skatt per månad (kr)')}
<div class="raknare-falt">
  <label for="calc-wage-municipality">Kommun</label>
  <select id="calc-wage-municipality" name="municipality">
    <option value="">Välj kommun</option>
${municipalityOptions(year)}
  </select>
</div>
${textField('calc-wage-table', 'table', 'Skattetabell (valfritt)', {
    hint: '\n  <p class="artikel-not">Den står ofta på lönebeskedet. Lämna tomt så väljer vi tabellen för kommunen, utan avgift till Svenska kyrkan eller ett annat trossamfund.</p>'
  })}
</form>
<p class="raknare-tom" id="calc-wage-empty">Fyll i lönen och välj kommun så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-wage-result" hidden>
  ${resultRows('wage', [
    ['Lön efter skatt per månad', 'net'],
    ['Skatt per månad', 'tax'],
    ['Skatt i procent', 'percent'],
    ['Lön efter skatt per år', 'year-net'],
    ['Skatt per år', 'year-tax'],
    ['Skattetabell', 'used-table']
  ])}
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Räknaren visar det preliminära skatteavdraget enligt Skatteverkets skattetabell, kolumn 1. Det är vad en arbetsgivare normalt drar från månadslönen för den som inte har fyllt 67 år när året börjar. Året är tolv likadana månader. Kommunala avdrag, förmåner, semestertillägg och andra inkomster är inte med. Den slutliga skatten räknas ut i deklarationen och kan skilja sig. Är du medlem i Svenska kyrkan eller ett annat trossamfund kan du ha en högre skattetabell.</p>`;
}

function mortgageBody({ rules }) {
  const { tak, gransHog, gransLag, amorteringHog, amorteringLag } = rules.bolaneregler;
  return `<form class="raknare-form" id="calc-mortgage-form" novalidate autocomplete="off">
${textField('calc-mortgage-income', 'incomeSek', 'Hushållets inkomst efter skatt per månad (kr)')}
${textField('calc-mortgage-expenses', 'expensesSek', 'Andra utgifter per månad (kr)')}
${textField('calc-mortgage-fee', 'feeSek', 'Avgift eller drift för bostaden per månad (kr, valfritt)')}
${textField('calc-mortgage-down', 'downPaymentSek', 'Kontantinsats (kr)')}
${textField('calc-mortgage-rate', 'ratePercent', 'Ränta (%)')}
</form>
<p class="raknare-tom" id="calc-mortgage-empty">Fyll i inkomsten, andra utgifter, kontantinsatsen och räntan så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-mortgage-result" hidden>
  ${resultRows('mortgage', [
    ['Högsta pris innan pengarna tar slut', 'price'],
    ['Varav lån', 'loan'],
    ['Lånets del av priset', 'share'],
    ['Kostnad per månad med avgiften', 'cost'],
    ['Varav amortering', 'amortization'],
    ['Ungefärligt ränteavdrag per månad', 'relief']
  ], '    <li class="artikel-not" id="calc-mortgage-limit"></li>')}
  <p class="artikel-not" id="calc-mortgage-blank"></p>
  <div class="raknare-plan"><table class="raknare-tabell"><caption>Per månad</caption><thead><tr><th scope="col">Ränta</th><th scope="col">Räntekostnad</th><th scope="col">Hela kostnaden</th><th scope="col">Kvar</th></tr></thead><tbody id="calc-mortgage-rows"></tbody></table></div>
  <p class="artikel-not">Kvar är det som återstår av inkomsten när alla utgifter är betalda. Ett minustecken betyder att pengarna inte räcker.</p>
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Vi söker det högsta pris där allt som blir kvar av inkomsten räcker till ränta och amortering. Lånet får vara högst ${percentText(tak)} procent av priset. Är det över ${percentText(gransHog)} procent amorterar du minst ${percentText(amorteringHog)} procent av lånet per år, och över ${percentText(gransLag)} procent minst ${percentText(amorteringLag)} procent. Tabellen visar samma lån om räntan stiger med 1, 2 och 3 procentenheter. Ränteavdraget är räknat för en person och är inte med i kostnaden. Banken gör en egen prövning och kan säga nej eller låna ut mindre. Lagfart, pantbrev och flytt är inte med.</p>`;
}

function rotRutBody({ rules }) {
  const { rot, rut } = rules['rot-rut'];
  const limits = rules['rot-rut-tak'];
  return `<form class="raknare-form" id="calc-rotrut-form" novalidate autocomplete="off">
<div class="raknare-falt">
  <label for="calc-rotrut-kind">Avdrag</label>
  <select id="calc-rotrut-kind" name="kind">
    <option value="rot">Rot, till exempel renovering</option>
    <option value="rut">Rut, till exempel städning</option>
  </select>
</div>
${textField('calc-rotrut-labor', 'laborSek', 'Arbetskostnad med moms (kr)')}
${textField('calc-rotrut-other', 'otherSek', 'Material, resor och annat med moms (kr, valfritt)')}
${textField('calc-rotrut-used-rot', 'usedRotSek', 'Rotavdrag du redan har fått i år (kr, valfritt)')}
${textField('calc-rotrut-used-rut', 'usedRutSek', 'Rutavdrag du redan har fått i år (kr, valfritt)')}
</form>
<p class="raknare-tom" id="calc-rotrut-empty">Fyll i arbetskostnaden så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-rotrut-result" hidden>
  ${resultRows('rotrut', [['Du betalar', 'pay'], ['Avdrag', 'deduction'], ['Kvar av avdraget i år', 'left']])}
  <p class="artikel-not" id="calc-rotrut-limit"></p>
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Rotavdraget är ${percentText(rot)} procent och rutavdraget ${percentText(rut)} procent av arbetskostnaden med moms. Material, resor och utrustning ger inget avdrag. Tillsammans är avdragen högst ${wholeSekText(limits.tillsammans)} per person och år, och rot högst ${wholeSekText(limits.rot)}. Delar ni på arbetet har var och en sitt eget tak. Du måste ha tillräckligt med skatt att dra av från. Dagen du betalar fakturan avgör vilket år avdraget hör till.</p>
<p class="artikel-not">Läs mer om <a href="${RUT_PAGE}">rutavdraget hos Skatteverket</a>.</p>`;
}

function studentBody({ year, rules }) {
  const { ar, sistaAlder } = rules['studielan-tid'];
  return `<form class="raknare-form" id="calc-student-form" novalidate autocomplete="off">
${textField('calc-student-debt', 'debtSek', 'Studieskuld (kr)')}
${textField('calc-student-age', 'age', `Ålder du fyller ${year}`)}
${textField('calc-student-first', 'firstYear', 'Första året du betalade tillbaka (valfritt)', {
    hint: `\n  <p class="artikel-not">Lämna tomt om du börjar betala ${year}.</p>`
  })}
</form>
<p class="raknare-tom" id="calc-student-empty">Fyll i skulden och åldern så visas resultatet här.</p>
<div class="raknare-resultat" id="calc-student-result" hidden>
  ${resultRows('student', [
    ['Ungefär per år', 'year'],
    ['Avgift till CSN per år', 'fee'],
    ['Ungefär per månad med avgiften', 'month']
  ])}
  <p id="calc-student-time"></p>
  <p class="artikel-not" id="calc-student-note"></p>
</div>
<h3>Så räknar vi</h3>
<p class="artikel-not">Räknaren gäller lån du har tagit från 2022. De betalas tillbaka på ${ar} år, eller till och med det år du fyller ${sistaAlder}, och beloppet ökar med ${percentText(rules['studielan-regler'].okning)} procent per år. CSN visar inte sin exakta formel, så vi har räknat fram beloppet ur studiestödslagen och årets ränta. Det är därför ungefärligt och avrundat till tiotal kronor. Är ett enda år kvar är beloppet hela skulden. Ditt riktiga belopp står på Mina sidor hos CSN. Har du äldre lån gäller andra regler, har du tagit nya lån sedan du började betala kan du ha en annan tid, och har du låg inkomst kan du ansöka om att betala mindre.</p>
<p class="artikel-not"><a href="${STUDENT_PAGE}">Räkna exakt hos CSN</a></p>`;
}

// Räknarna som bygger på årets värden: nycklarna och sidans innehåll.
const RULES_BODIES = Object.freeze({
  wage: { keys: WAGE_KEYS, body: wageBody },
  mortgage: { keys: MORTGAGE_KEYS, body: mortgageBody },
  rotrut: { keys: ROTRUT_KEYS, body: rotRutBody },
  student: { keys: STUDENT_KEYS, body: studentBody }
});

function sourceList(sources) {
  const rows = sources.map(({ source, page, url, checked }) => `  <li><a href="${url}">${source}: ${page}</a>, läst ${checked}.</li>`);
  return `<p class="artikel-not">Källor:</p>
<ul class="artikel-summor" id="rakna-kallor">
${rows.join('\n')}
</ul>`;
}

// Året väljs här och följer med sidan, så att kommunerna och värdena alltid är från samma år.
function rulesBox(key, today) {
  const { keys, body } = RULES_BODIES[key];
  const isWage = key === 'wage';
  const year = valuesYear(keys, today, isWage ? MUNICIPALITY_TAX.map((entry) => entry.year) : null);
  const sources = [...yearSources(keys, year), ...(isWage ? [municipalitiesFor(year)] : [])];
  const content = `<p class="artikel-not" id="rakna-ar">${yearNoteText(year, today)}</p>
${body({ year, rules: yearlyValues(keys, year) })}
${sourceList(sources)}`;
  return calculatorBox('rakna-ruta', 'Din beräkning', content, ` data-rakna="${key}" data-ar="${year}"`);
}

// Rutan är dold tills skriptet på sidan har lagt till lyssnarna.
export function calculatorBox(id, heading, body, attributes = '') {
  return `<div class="artikel-ruta" id="${id}"${attributes} hidden>
<h2>${heading}</h2>
${body}
</div>`;
}

const BODIES = Object.freeze({
  growth: growthBody,
  loan: loanBody,
  currency: () => currencyBody('USD'),
  electricity: electricityBody,
  car: carBody
});

const LOAN_COMPARISON =
  `<p>Vill du jämföra två lån, med avgifter och effektiv ränta? <a href="${LOAN_COMPARISON_PATH}">Öppna räknaren för lån och avbetalning</a>.</p>\n`;

// Räknaren, likadan på sin egen sida och inbäddad.
function pageBox(key, today) {
  const box = RULES_BODIES[key] === undefined
    ? calculatorBox('rakna-ruta', 'Din beräkning', BODIES[key](), ` data-rakna="${key}"`)
    : rulesBox(key, today);
  return `${box}
<noscript><p>Räknaren behöver JavaScript. Slå på JavaScript i webbläsaren för att använda den.</p></noscript>`;
}

const RESPONSIBILITY = `<p class="artikel-ansvar">${CALCULATION_NOTE}</p>`;

// Koden som andra klistrar in på sin sida. Länken har vårt namn och inga sökord.
function embedCode(page, baseUrl) {
  return `<iframe src="${baseUrl}${embedPath(page)}" title="${escapeHtml(page.heading)}, räknare från ${SITE_NAME}" width="100%" height="700" loading="lazy"></iframe>
<p>Räknare från <a href="${baseUrl}${page.path}">${SITE_NAME}</a></p>`;
}

function embedSection(page, baseUrl) {
  if (!page.embed || baseUrl === null) {
    return '';
  }
  return `<details class="raknare-plan"><summary>Visa räknaren på din egen webbplats</summary>
<p class="artikel-not">Kopiera koden och klistra in den på din sida. Räknaren är gratis, sätter inga kakor och sparar inte det som skrivs in.</p>
<pre class="inbaddad-kod" tabindex="0"><code>${escapeHtml(embedCode(page, baseUrl))}</code></pre>
</details>
`;
}

function wordLinks({ words: slugs }, words) {
  const found = slugs.map((slug) => words.find((entry) => entry.slug === slug)).filter((entry) => entry !== undefined);
  if (found.length === 0) {
    return '';
  }
  return `<p>Ord att känna till: ${found.map((entry) => `<a href="${wordPath(entry)}">${escapeHtml(entry.word)}</a>`).join(', ')}</p>\n`;
}

function calculatorContent(page, today, { baseUrl, words }) {
  const { key, heading, ingress } = page;
  return `<article class="artikel">
<div class="block block-smal">
<h1>${heading}</h1>
<p class="artikel-ingress">${ingress}</p>
${pageBox(key, today)}
${key === 'loan' ? LOAN_COMPARISON : ''}${RESPONSIBILITY}
${embedSection(page, baseUrl)}${wordLinks(page, words)}<p><a href="${CALCULATIONS_PATH}">Fler räknare</a></p>
</div>
</article>`;
}

function calculatorCard(path, heading, text) {
  return `<li class="artikel-kort">
<div class="artikel-kort-text">
<h2><a href="${path}">${heading}</a></h2>
<p class="artikel-kort-ingress">${text}</p>
<p class="artikel-kort-mer" aria-hidden="true">Räkna &#8594;</p>
</div>
</li>`;
}

function listContent(words) {
  const cards = CALCULATORS.flatMap(({ key, path, heading, card }) => [
    calculatorCard(path, heading, card),
    ...(key === 'loan'
      ? [calculatorCard(LOAN_COMPARISON_PATH, 'Jämför två lån', 'Kostnad per månad, totalt och effektiv ränta.')]
      : [])
  ]);
  return `<section class="artiklar-sida">
<div class="block">
<h1>${LIST_HEADING}</h1>
<p class="artikel-ingress">Gratis räknare för sparande, lån och vardagens kostnader. Du behöver inget konto.</p>
<ul class="artikel-lista">
${cards.join('\n')}
</ul>
<p>Har du ett konto kan du också räkna ut vad du behöver spara till ett mål, <a href="/app?rakna">i appen</a>.</p>
<p class="artikel-ansvar">${CALCULATION_NOTE}</p>${words.length > 0 ? `\n${linkRow(GLOSSARY_LINK)}` : ''}
</div>
</section>`;
}

function calculatorJsonLd({ path, heading, description }) {
  return jsonLdScript({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: heading,
    description,
    url: `${BASE_URL_PLACEHOLDER}${path}`,
    inLanguage: 'sv',
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'Webbläsare',
    browserRequirements: 'Kräver JavaScript.',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'SEK' },
    publisher: PUBLISHER
  });
}

// Sidan för en av CALCULATOR_PATHS, ur artiklarnas sidmall. Annars null. today är dagens
// datum, som avgör vilket års värden sidan använder. Utan baseUrl visas ingen kod att bädda in. words är orden i ordlistan.
export function renderCalculatorPage(template, pathname, today, { baseUrl = null, words = [] } = {}) {
  const isList = pathname === CALCULATIONS_PATH;
  const page = isList
    ? { heading: LIST_HEADING, title: LIST_TITLE, description: LIST_DESCRIPTION }
    : CALCULATORS.find(({ path }) => path === pathname);
  if (page === undefined) {
    return null;
  }
  return fillTemplate(template, {
    TITEL: `${page.title} | ${SITE_NAME}`,
    BESKRIVNING: page.description,
    SKRIPT: isList ? '' : '<script type="module" src="/raknesida.js"></script>',
    SOKVAG: pathname,
    OGTYP: 'website',
    DELNING: shareTags(pageShare(pathname, page.heading)),
    JSONLD: isList ? '' : calculatorJsonLd(page),
    INNEHALL: isList ? listContent(words) : calculatorContent(page, today, { baseUrl, words })
  });
}

// Sidan för en av EMBED_PATHS, ur inbaddad.html. Annars null.
export function renderEmbedPage(template, pathname, today) {
  const page = CALCULATORS.find((entry) => entry.embed && embedPath(entry) === pathname);
  if (page === undefined) {
    return null;
  }
  return fillTemplate(template, {
    TITEL: `${page.title} | ${SITE_NAME}`,
    INNEHALL: `<h1>${page.heading}</h1>
${pageBox(page.key, today)}
${RESPONSIBILITY}
<p class="artikel-not">Räknaren kommer från <a href="${page.path}">${SITE_NAME}</a>.</p>`
  });
}
