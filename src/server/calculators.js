import { CURRENCIES } from '../core/exchange.js';
import { SITE_NAME, fillTemplate } from './seo.js';

// De öppna räknarna under /rakna (ARKITEKTUR.md, "Etapp 3"): listan, sidorna och räknarnas
// HTML, som artiklarna också använder. Räknarna har samma id, namn och texter som
// kalkylatorerna i index.html, eftersom båda styrs av rakna.js.

export const CALCULATIONS_PATH = '/rakna';
export const CALCULATION_NOTE = 'Beräkningarna är förenklade och inte finansiell rådgivning.';
export const CONVERSION_NOTE =
  'Omräkningen är gjord av Hem och Ekonomi och är ungefärlig. Banken och kortet använder en annan kurs.';

const LIST_TITLE = 'Ekonomiska räknare, gratis och utan konto';
const LIST_DESCRIPTION =
  'Räkna på ränta på ränta, lån, valuta, elavtal och vad bilen kostar. Gratis, på svenska och utan konto.';
const LOAN_COMPARISON_PATH = '/raknare';

function calculator(key, path, texts) {
  return Object.freeze({ key, path: `${CALCULATIONS_PATH}/${path}`, ...texts });
}

export const CALCULATORS = Object.freeze([
  calculator('growth', 'ranta-pa-ranta', {
    title: 'Ränta på ränta: räkna på ditt sparande',
    heading: 'Ränta på ränta',
    description: 'Räkna ut vad ett startbelopp och ett månadssparande kan växa till med ränta på ränta. Se beloppet år för år i diagram och tabell.',
    card: 'Se hur ett sparande kan växa år för år.',
    ingress: 'Skriv in vad du har, vad du sparar varje månad och vilken avkastning du räknar med.'
  }),
  calculator('loan', 'lan', {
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
    title: 'Elkostnad: fast eller rörligt elavtal',
    heading: 'Vad kostar elen?',
    description: 'Räkna ut vad elen kostar per månad och år, och jämför ett fast och ett rörligt elavtal med din egen förbrukning och dina egna priser.',
    card: 'Jämför fast och rörligt elavtal.',
    ingress: 'Skriv in din förbrukning och priserna från dina avtal. Det räcker med ett avtal.'
  }),
  calculator('car', 'bilkostnad', {
    title: 'Vad kostar bilen per mil?',
    heading: 'Vad kostar bilen?',
    description: 'Räkna ut vad bilen kostar per mil, per månad och per år med bränsle, försäkring, skatt, värdeminskning och ränta på billånet.',
    card: 'Kostnaden per mil, månad och år.',
    ingress: 'Skriv in det du vet om bilen. Kostnader du lämnar tomma räknas som noll.'
  })
]);

export const CALCULATOR_PATHS = Object.freeze([CALCULATIONS_PATH, ...CALCULATORS.map(({ path }) => path)]);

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

function calculatorContent({ key, heading, ingress }) {
  return `<article class="artikel">
<div class="block block-smal">
<h1>${heading}</h1>
<p class="artikel-ingress">${ingress}</p>
${calculatorBox('rakna-ruta', 'Din beräkning', BODIES[key](), ` data-rakna="${key}"`)}
<noscript><p>Räknaren behöver JavaScript. Slå på JavaScript i webbläsaren för att använda den.</p></noscript>
${key === 'loan' ? LOAN_COMPARISON : ''}<p class="artikel-ansvar">${CALCULATION_NOTE}</p>
<p><a href="${CALCULATIONS_PATH}">Fler räknare</a></p>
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

function listContent() {
  const cards = CALCULATORS.flatMap(({ key, path, heading, card }) => [
    calculatorCard(path, heading, card),
    ...(key === 'loan'
      ? [calculatorCard(LOAN_COMPARISON_PATH, 'Jämför två lån', 'Kostnad per månad, totalt och effektiv ränta.')]
      : [])
  ]);
  return `<section class="artiklar-sida">
<div class="block">
<h1>Räkna</h1>
<p class="artikel-ingress">Gratis räknare för sparande, lån och vardagens kostnader. Du behöver inget konto.</p>
<ul class="artikel-lista">
${cards.join('\n')}
</ul>
<p>Har du ett konto kan du också räkna ut vad du behöver spara till ett mål, <a href="/app?rakna">i appen</a>.</p>
<p class="artikel-ansvar">${CALCULATION_NOTE}</p>
</div>
</section>`;
}

// Sidan för en av CALCULATOR_PATHS, ur artiklarnas sidmall. Annars null.
export function renderCalculatorPage(template, pathname) {
  const isList = pathname === CALCULATIONS_PATH;
  const page = isList
    ? { title: LIST_TITLE, description: LIST_DESCRIPTION }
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
    JSONLD: '',
    INNEHALL: isList ? listContent() : calculatorContent(page)
  });
}
