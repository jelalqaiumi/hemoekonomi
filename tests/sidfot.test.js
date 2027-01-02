import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MUNICIPALITY_TAX } from '../src/core/municipalities.js';
import { YEARLY_VALUES } from '../src/core/yearly-values.js';
import { SESSION_COOKIE_NAME } from '../src/server/auth.js';
import { RUT_PAGE, STUDENT_PAGE } from '../src/server/calculators.js';
import { INDEXED_PATHS, sitemapXml } from '../src/server/seo.js';
import { insertReviews } from '../src/server/review-row.js';
import { createServer } from '../src/server/server.js';
import {
  APP_PAGE, PROVRECENSIONER, PUBLIC_PAGES, RECENSIONSVARIANT, readAllPages, readPublicPages, synligText, utanSeoMarkorer
} from './helpers/sidor.js';
import { attributeMap, contrast, parseHex, readThemes, resolveToken, stripCssComments } from './helpers/tema.js';
import { assertUnknown } from './helpers/saknas.js';

// ARKITEKTUR.md del 12, (FOT4)-(FOT9).

const WEB = (name) => fileURLToPath(new URL(`../src/web/${name}`, import.meta.url));

// Blocket under "Sidfoten, ordagrant" i ARKITEKTUR.md del 12.
const SIDFOT = `
    <footer class="sidfot">
      <div class="block sidfot-inre">
        <div class="sidfot-topp">
          <div class="sidfot-profil">
            <a class="sidfot-marke" href="/">
              <img
                class="sidfot-logga"
                src="/bilder/hem-ekonomi-logga-vit.svg"
                alt=""
                width="428"
                height="104"
                decoding="async"
              />
              <span class="markesnamn">Hem och Ekonomi</span>
            </a>
            <p class="sidfot-ingress">Koll på hemmets fasta utgifter och prenumerationer &#8211; på ett ställe.</p>
            <a class="knapp sidfot-knapp" href="/app?registrera">Skapa konto gratis</a>
          </div>

          <nav class="sidfot-kolumner" aria-label="Sidfot">
            <div class="sidfot-kolumn">
              <h2 class="sidfot-rubrik">Hem och Ekonomi</h2>
              <ul class="sidfot-lista">
                <li><a href="/#funktioner">Funktioner</a></li>
                <li><a href="/#priser">Pris</a></li>
                <li><a href="/rakna">Räkna</a></li>
                <li><a href="/artiklar">Artiklar</a></li>
              </ul>
            </div>
            <div class="sidfot-kolumn">
              <h2 class="sidfot-rubrik">Hjälp</h2>
              <ul class="sidfot-lista">
                <li><a href="/vanliga-fragor">FAQ</a></li>
                <li><a href="/#sa-fungerar-det">Så fungerar det</a></li>
                <li><a href="/kontakt">Kontakt</a></li>
              </ul>
            </div>
            <div class="sidfot-kolumn">
              <h2 class="sidfot-rubrik">Juridiskt</h2>
              <ul class="sidfot-lista">
                <li><a href="/integritet">Integritet</a></li>
                <li><a href="/cookies">Cookies</a></li>
                <li><a href="/villkor">Användarvillkor</a></li>
                <li><a href="/tillganglighet">Tillgänglighet</a></li>
              </ul>
            </div>
          </nav>
        </div>

        <hr class="sidfot-linje" />

        <div class="sidfot-om">
          <h2 class="sidfot-om-rubrik">Om tjänsten</h2>
          <p class="sidfot-fin">Hem och Ekonomi hjälper dig att få överblick över hushållets fasta utgifter, räkningar och prenumerationer. Tjänsten ger ingen finansiell rådgivning och förmedlar inga lån eller krediter.</p>
        </div>

        <details class="sidfot-kakor">
          <summary>Om kakor</summary>
          <div class="sidfot-kakor-ruta">
            <p>Hem och Ekonomi använder bara en kaka, hemochekonomi_session. Den är nödvändig för inloggningen och används inte till något annat. Inga kakor för statistik eller reklam används.</p>
            <p><a href="/cookies">Mer om kakor</a></p>
          </div>
        </details>

        <p class="sidfot-rad">&#169; {{YEAR}} Hem &amp; Ekonomi</p>
      </div>
    </footer>
`;

// Blocket under "Stilen i landning.css, ordagrant" i ARKITEKTUR.md del 12.
const STIL = `
.sidfot {
  background: linear-gradient(180deg, var(--sidfot-yta-topp), var(--sidfot-yta-botten));
  color: var(--text-pa-mork);
}

.sidfot :focus-visible {
  outline-color: var(--text-pa-mork);
}

.sidfot-inre {
  display: flex;
  flex-direction: column;
  gap: 2rem;
}

.sidfot-topp {
  display: grid;
  gap: 2.5rem;
}

.sidfot-profil {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1.25rem;
}

.sidfot-logga {
  height: 3.5rem;
  width: auto;
  flex: none;
}

.sidfot-ingress {
  margin: 0;
  max-width: 24rem;
  font-size: 1.125rem;
}

.sidfot-knapp {
  background: var(--sidfot-knapp-yta);
  border-color: var(--sidfot-knapp-yta);
  color: var(--sidfot-knapp-text);
}

.sidfot-knapp:hover {
  background: var(--sidfot-knapp-yta-hover);
  border-color: var(--sidfot-knapp-yta-hover);
  color: var(--sidfot-knapp-text);
}

.sidfot-kolumner {
  display: grid;
  gap: 2rem;
}

.sidfot-rubrik {
  margin: 0 0 0.5rem;
  font-size: 0.85rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.sidfot-lista {
  list-style: none;
  margin: 0;
  padding: 0;
}

.sidfot-lista a {
  display: flex;
  align-items: center;
  min-height: var(--traffyta);
  color: var(--text-pa-mork);
  text-decoration: none;
}

.sidfot-lista a:hover {
  text-decoration: underline;
}

.sidfot-kakor summary {
  display: flex;
  align-items: center;
  min-height: var(--traffyta);
  text-decoration-line: underline;
  cursor: pointer;
  list-style: none;
}

.sidfot-kakor summary::-webkit-details-marker {
  display: none;
}

.sidfot-kakor-ruta {
  max-width: 22rem;
  margin: 0.25rem 0 0;
  padding: 1rem;
  border: 1px solid var(--sidfot-linje);
  border-radius: var(--radie-liten);
  font-size: 0.9rem;
}

.sidfot-kakor-ruta p {
  margin: 0 0 0.75rem;
}

.sidfot-kakor-ruta p:last-child {
  margin: 0;
}

.sidfot-kakor-ruta a {
  color: var(--text-pa-mork);
}

.sidfot-linje {
  margin: 0;
  border: 0;
  border-top: 1px solid var(--sidfot-linje);
}

.sidfot-om-rubrik {
  margin: 0 0 0.5rem;
  font-size: 0.95rem;
}

.sidfot-fin {
  max-width: 48rem;
  margin: 0 0 0.5rem;
  font-size: 0.85rem;
}

.sidfot-rad {
  margin: 0;
  font-size: 0.85rem;
}

@media (min-width: 600px) {
  .sidfot-kolumner {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (min-width: 960px) {
  .sidfot-topp {
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    align-items: start;
  }
}
`;

// Blocket för cookies.html under "De nya sidorna, ordagrant" i ARKITEKTUR.md del 12.
const MAIN_COOKIES = `
    <main id="innehall">
      <section class="faq">
        <div class="block block-smal policy">
          <h1>Cookies</h1>
          <p>Senast uppdaterad: 30 december 2026.</p>
          <p>En kaka (cookie) är en liten textfil som webbläsaren sparar åt en webbplats.</p>

          <h2>Kakan som används</h2>
          <p>Hem och Ekonomi använder bara en kaka, hemochekonomi_session. Den sätts när du loggar in, skapar ett konto eller byter lösenord eller e-postadress, och håller dig inloggad. Den är nödvändig för att inloggningen ska fungera och används inte till något annat.</p>
          <p>Kakan gäller i 30 dagar från att den sattes och tas bort när du loggar ut.</p>

          <h2>Inga andra kakor</h2>
          <p>Inga kakor för statistik eller reklam används, och inga kakor sätts av någon annan webbplats. Därför finns det inga kakor att välja bort.</p>
          <p>Appen sparar en sida på enheten som visas när du saknar internet. Den innehåller inga uppgifter om dig.</p>
          <p>Vi räknar hur ofta sidorna visas, men utan kakor och utan att spara något i din webbläsare. Mer om det står i <a href="/integritet">integritetspolicyn</a>.</p>

          <h2>Mer information</h2>
          <p>Hur dina uppgifter hanteras står i <a href="/integritet">integritetspolicyn</a>. Frågor tas emot på <a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a>.</p>
        </div>
      </section>
    </main>
`;

// Avsnittet i villkoren (ARKITEKTUR.md, "Recensioner", "Villkoren och policyn").
const VILLKOR_RECENSIONER = `          <h2 id="recensioner">Recensioner</h2>
          <p>Bara den som har ett konto kan skriva en recension, och högst en per konto. Vi kontrollerar inte att personen har använt appen.</p>
          <p>Den som driver sajten kan inte lämna en recension från det konto som godkänner recensionerna.</p>
          <p>Vi läser varje recension innan den visas på startsidan. Både positiva och kritiska recensioner godkänns. Vi nekar aldrig en recension för att den är kritisk eller har få stjärnor.</p>
          <p>Vi nekar en recension som är kränkande, lämnar ut uppgifter om någon annan, är reklam eller inte handlar om appen.</p>
          <p>Startsidan visar de tolv senast godkända, oavsett antalet stjärnor.</p>
          <p>Du kan ändra eller ta bort din recension under Mitt konto. En ändrad recension visas igen först när vi har läst och godkänt den.</p>
`;

// Blocket för villkor.html under "De nya sidorna, ordagrant" i ARKITEKTUR.md del 12.
const MAIN_VILLKOR = `
    <main id="innehall">
      <section class="faq">
        <div class="block block-smal policy">
          <h1>Användarvillkor</h1>
          <p>Senast uppdaterad: 31 december 2026.</p>

          <h2>Tjänsten</h2>
          <p>Hem och Ekonomi är en budgetapp för hushållets månadsbudget. Tjänsten är gratis att använda.</p>

          <h2>Ditt konto</h2>
          <p>Du skapar ett konto med e-postadress och lösenord och bekräftar adressen med en kod som mejlas dit. Du ansvarar för att hålla lösenordet hemligt och för det du lägger in i appen.</p>
          <p>Du kan ladda ner allt du har sparat, och ta bort kontot med allt innehåll, under Mitt konto i appen när du vill. Gemensamma utgifter finns kvar hos partnern du hade dem med.</p>

${VILLKOR_RECENSIONER}
          <h2>Ingen rådgivning</h2>
          <p>Appen räknar på de uppgifter du själv lägger in. Den ger ingen ekonomisk rådgivning, och besluten om din ekonomi fattar du själv.</p>

          <h2>Inga garantier</h2>
          <p>Tjänsten tillhandahålls i befintligt skick. Det finns ingen garanti för att den alltid går att nå, att den är fri från fel eller att uppgifter aldrig går förlorade. Spara gärna en egen kopia med Ladda ner mina uppgifter under Mitt konto.</p>
          <p>Så långt lagen tillåter ansvarar tjänsten inte för skador eller förluster som uppstår när du använder den.</p>
          <p>Frågor tas emot på <a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a>, och vi svarar inom en arbetsdag.</p>

          <h2>Ändringar</h2>
          <p>Tjänsten kan ändras eller läggas ned, och villkoren kan ändras. Den senaste versionen av villkoren står alltid på den här sidan.</p>
          <p>Hur dina personuppgifter hanteras står i <a href="/integritet">integritetspolicyn</a>.</p>
        </div>
      </section>
    </main>
`;

// Blocket för tillganglighet.html under "De nya sidorna, ordagrant" i ARKITEKTUR.md del 12.
const MAIN_TILLGANGLIGHET = `
    <main id="innehall">
      <section class="faq">
        <div class="block block-smal policy">
          <h1>Tillgänglighet</h1>
          <p>Senast uppdaterad: 29 december 2026.</p>
          <p>Hem och Ekonomi ska gå att använda för så många som möjligt. Här står vad som är prövat och vad som inte är det.</p>

          <h2>Det här är prövat</h2>
          <ul>
            <li>Kontrasten mellan temats textfärger och de ytor de används på prövas av automatiska tester, med kravet 4,5:1, i både ljust och mörkt läge.</li>
            <li>Startsidan, artiklarna och sidorna om tjänsten fungerar utan JavaScript, utom räknarna. Menyn, de vanliga frågorna och rutan Om kakor öppnas av webbläsaren själv.</li>
            <li>Startsidan och sidorna om tjänsten följer inställningen för mörkt läge och för minskad rörelse på din dator eller telefon.</li>
          </ul>

          <h2>Det här är inte prövat</h2>
          <ul>
            <li>Sidorna och appen har inte granskats mot tillgänglighetsstandarden WCAG, och vi påstår inte att de uppfyller den.</li>
            <li>Appen, alltså det du ser när du är inloggad, har inte prövats med skärmläsare eller med enbart tangentbord.</li>
          </ul>

          <h2>Rapportera en brist</h2>
          <p>Hittar du något som är svårt att använda, skriv till <a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a> och berätta vad som hände och vilken webbläsare du använde.</p>
        </div>
      </section>
    </main>
`;

// Blocket under "kontakt.html, ordagrant" i tillägget 2026-11-20 i ARKITEKTUR.md del 12.
const MAIN_KONTAKT = `
    <main id="innehall">
      <section class="faq">
        <div class="block block-smal policy">
          <h1>Kontakt</h1>
          <p>Har du en fråga om Hem och Ekonomi, eller har du hittat något som inte fungerar? Skriv till oss.</p>
          <p><a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a></p>
          <p>Vi svarar inom en arbetsdag.</p>
        </div>
      </section>
    </main>
`;

// Blocket under "vanliga-fragor.html" i tillägget 2026-11-20 i ARKITEKTUR.md del 12. FRÅGORNA är
// specens markering och står aldrig i filen; (FOT19) sätter in startsidans frågor där.
const MAIN_VANLIGA_FRAGOR = `
    <main id="innehall">
      <section class="faq">
        <div class="block block-smal policy">
          <h1>Vanliga frågor</h1>

          FRÅGORNA
        </div>
      </section>
    </main>
`;

// Blocket under "Sidan `/raknare` (paket 31)" i ARKITEKTUR.md del 13, spec delsteg 6.
const MAIN_RAKNARE = `
    <main id="innehall">
      <section class="raknare">
        <div class="block">
          <h1>Räknare för lån och avbetalning</h1>
          <p class="raknare-ingress">Skriv in priset, räntan och löptiden. Räknaren visar vad lånet eller avbetalningen kostar per månad och totalt, och vilken effektiv ränta det blir.</p>
          <noscript><p class="raknare-utan-skript">Räknaren behöver JavaScript. Slå på JavaScript i webbläsaren för att använda den.</p></noscript>

          <div class="raknare-jamforelse">
          <section class="raknare-lan" id="calc-loan" aria-labelledby="calc-heading">
          <h2 id="calc-heading">Lån A</h2>
          <form class="raknare-form" id="calc-form" novalidate>
            <div class="raknare-falt">
              <label for="calc-price">Pris eller lånebelopp (kr)</label>
              <input id="calc-price" name="priceSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-error-priceSek" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-down-payment">Kontantinsats (kr, valfritt)</label>
              <input id="calc-down-payment" name="downPaymentSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-error-downPaymentSek" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-rate">Ränta per år (%)</label>
              <input id="calc-rate" name="ratePercent" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-error-ratePercent" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-months">Löptid (månader)</label>
              <input id="calc-months" name="months" type="text" inputmode="numeric" autocomplete="off" />
              <p class="raknare-fel" id="calc-error-months" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-setup-fee">Uppläggningsavgift (kr, valfritt)</label>
              <input id="calc-setup-fee" name="setupFeeSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-error-setupFeeSek" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-monthly-fee">Avgift per månad (kr, valfritt)</label>
              <input id="calc-monthly-fee" name="monthlyFeeSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-error-monthlyFeeSek" role="alert"></p>
            </div>
          </form>

          <div class="raknare-resultat" id="calc-result" aria-live="polite">
            <h3>Resultat</h3>
            <p class="raknare-tom" id="calc-empty">Fyll i pris, ränta och löptid, så visas resultatet här.</p>
            <div class="raknare-kortlista" id="calc-cards" hidden>
              <div class="raknare-kort">
                <h4>Kostnad per månad</h4>
                <p class="raknare-tal" id="calc-monthly"></p>
              </div>
              <div class="raknare-kort">
                <h4>Totalt att betala</h4>
                <p class="raknare-tal" id="calc-total"></p>
              </div>
              <div class="raknare-kort">
                <h4>Ränta och avgifter</h4>
                <p class="raknare-tal" id="calc-cost"></p>
              </div>
              <div class="raknare-kort">
                <h4>Effektiv ränta</h4>
                <p class="raknare-tal" id="calc-effective"></p>
              </div>
            </div>
            <p class="raknare-not" id="calc-first-last"></p>
            <div class="raknare-ring" id="calc-ring"></div>
            <ul class="raknare-forklaring" id="calc-legend"></ul>
            <details class="raknare-plan" id="calc-plan">
              <summary>Visa betalningsplanen</summary>
              <table class="raknare-tabell">
                <thead>
                  <tr><th scope="col">Månad</th><th scope="col">Betalning</th><th scope="col">Ränta</th><th scope="col">Amortering</th><th scope="col">Avgift</th><th scope="col">Skuld kvar</th></tr>
                </thead>
                <tbody id="calc-plan-body"></tbody>
              </table>
            </details>
          </div>

          <div class="raknare-medlem" id="calc-member" hidden>
            <h3>I din budget</h3>
            <p class="raknare-andel" id="calc-income-share"></p>
            <form class="raknare-form" id="calc-budget-form" novalidate>
              <div class="raknare-falt">
                <label for="calc-budget-name">Namn i budgeten</label>
                <input id="calc-budget-name" name="name" type="text" autocomplete="off" />
                <p class="raknare-fel" id="calc-error-name" role="alert"></p>
              </div>
              <div class="raknare-falt">
                <label for="calc-budget-start">Första månaden (ÅÅÅÅ-MM)</label>
                <input id="calc-budget-start" name="startMonth" type="text" inputmode="numeric" autocomplete="off" />
                <p class="raknare-fel" id="calc-error-startMonth" role="alert"></p>
              </div>
              <button class="knapp knapp-fylld" id="calc-budget-submit" type="submit">Lägg till i budgeten</button>
              <p class="raknare-fel" id="calc-budget-error" role="alert"></p>
              <p class="raknare-klar" id="calc-budget-done" role="status"></p>
            </form>
          </div>
          </section>

          <section class="raknare-lan" id="calc-b-loan" aria-labelledby="calc-b-heading">
          <h2 id="calc-b-heading">Lån B</h2>
          <form class="raknare-form" id="calc-b-form" novalidate>
            <div class="raknare-falt">
              <label for="calc-b-price">Pris eller lånebelopp (kr)</label>
              <input id="calc-b-price" name="priceSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-b-error-priceSek" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-b-down-payment">Kontantinsats (kr, valfritt)</label>
              <input id="calc-b-down-payment" name="downPaymentSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-b-error-downPaymentSek" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-b-rate">Ränta per år (%)</label>
              <input id="calc-b-rate" name="ratePercent" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-b-error-ratePercent" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-b-months">Löptid (månader)</label>
              <input id="calc-b-months" name="months" type="text" inputmode="numeric" autocomplete="off" />
              <p class="raknare-fel" id="calc-b-error-months" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-b-setup-fee">Uppläggningsavgift (kr, valfritt)</label>
              <input id="calc-b-setup-fee" name="setupFeeSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-b-error-setupFeeSek" role="alert"></p>
            </div>
            <div class="raknare-falt">
              <label for="calc-b-monthly-fee">Avgift per månad (kr, valfritt)</label>
              <input id="calc-b-monthly-fee" name="monthlyFeeSek" type="text" inputmode="decimal" autocomplete="off" />
              <p class="raknare-fel" id="calc-b-error-monthlyFeeSek" role="alert"></p>
            </div>
          </form>

          <div class="raknare-resultat" id="calc-b-result" aria-live="polite">
            <h3>Resultat</h3>
            <p class="raknare-tom" id="calc-b-empty">Fyll i pris, ränta och löptid, så visas resultatet här.</p>
            <div class="raknare-kortlista" id="calc-b-cards" hidden>
              <div class="raknare-kort">
                <h4>Kostnad per månad</h4>
                <p class="raknare-tal" id="calc-b-monthly"></p>
              </div>
              <div class="raknare-kort">
                <h4>Totalt att betala</h4>
                <p class="raknare-tal" id="calc-b-total"></p>
              </div>
              <div class="raknare-kort">
                <h4>Ränta och avgifter</h4>
                <p class="raknare-tal" id="calc-b-cost"></p>
              </div>
              <div class="raknare-kort">
                <h4>Effektiv ränta</h4>
                <p class="raknare-tal" id="calc-b-effective"></p>
              </div>
            </div>
            <p class="raknare-not" id="calc-b-first-last"></p>
            <div class="raknare-ring" id="calc-b-ring"></div>
            <ul class="raknare-forklaring" id="calc-b-legend"></ul>
            <details class="raknare-plan" id="calc-b-plan">
              <summary>Visa betalningsplanen</summary>
              <table class="raknare-tabell">
                <thead>
                  <tr><th scope="col">Månad</th><th scope="col">Betalning</th><th scope="col">Ränta</th><th scope="col">Amortering</th><th scope="col">Avgift</th><th scope="col">Skuld kvar</th></tr>
                </thead>
                <tbody id="calc-b-plan-body"></tbody>
              </table>
            </details>
          </div>

          <div class="raknare-medlem" id="calc-b-member" hidden>
            <h3>I din budget</h3>
            <p class="raknare-andel" id="calc-b-income-share"></p>
            <form class="raknare-form" id="calc-b-budget-form" novalidate>
              <div class="raknare-falt">
                <label for="calc-b-budget-name">Namn i budgeten</label>
                <input id="calc-b-budget-name" name="name" type="text" autocomplete="off" />
                <p class="raknare-fel" id="calc-b-error-name" role="alert"></p>
              </div>
              <div class="raknare-falt">
                <label for="calc-b-budget-start">Första månaden (ÅÅÅÅ-MM)</label>
                <input id="calc-b-budget-start" name="startMonth" type="text" inputmode="numeric" autocomplete="off" />
                <p class="raknare-fel" id="calc-b-error-startMonth" role="alert"></p>
              </div>
              <button class="knapp knapp-fylld" id="calc-b-budget-submit" type="submit">Lägg till i budgeten</button>
              <p class="raknare-fel" id="calc-b-budget-error" role="alert"></p>
              <p class="raknare-klar" id="calc-b-budget-done" role="status"></p>
            </form>
          </div>
          </section>
          </div>

          <p class="raknare-ansvar">Räknaren visar ett räkneexempel utifrån det du skriver in. Långivarens egna villkor och beräkningar gäller, och deras belopp och effektiva ränta kan skilja sig från exemplet. Hem och Ekonomi ger ingen finansiell rådgivning och förmedlar inga lån eller krediter.</p>
        </div>
      </section>
    </main>
`;

function collapse(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function occurrences(text, part) {
  return text.split(part).length - 1;
}

test('(FOT4) INDEXED_PATHS är sökvägarna i PUBLIC_PAGES', () => {
  assert.deepEqual([...INDEXED_PATHS], PUBLIC_PAGES.map(([, sokvag]) => sokvag));
});

test('(FOT5) sidfoten står ordagrant och sist på varje publik sida, och inte på appens sida', async () => {
  for (const { file, html } of await readAllPages()) {
    assert.equal(html.match(/<footer\b/gi)?.length ?? 0, 1, `${file}: <footer förekommer inte exakt en gång`);
    const start = html.indexOf('<footer class="sidfot">');
    assert.notEqual(start, -1, `${file}: har ingen <footer class="sidfot">`);
    const slut = html.indexOf('</footer>', start);
    assert.notEqual(slut, -1, `${file}: sidfoten slutar aldrig`);
    const stycke = html.slice(start, slut + '</footer>'.length);
    assert.equal(collapse(stycke), collapse(SIDFOT), `${file}: sidfoten är inte blocket i ARKITEKTUR.md`);
    assert.equal(
      html.slice(slut + '</footer>'.length).replace(/\s+/g, ''),
      '</body></html>',
      `${file}: något annat än </body></html> står efter sidfoten`
    );
  }
  const app = await fs.readFile(WEB(APP_PAGE), 'utf8');
  assert.equal(/<footer\b/i.test(app), false, `${APP_PAGE} har en <footer`);
  assert.equal(app.includes('sidfot'), false, `${APP_PAGE} nämner sidfot`);
});

// Ett mönster per roll i tabellen under (FOT6) i ARKITEKTUR.md del 12.
const FORBJUDET_INNEHALL = [
  /organisationsn(umme)?r|org\.?[\s-]*(nr|nummer)/i,
  /\b\d{6}[\s-]?\d{4}\b/,
  /\bAB\b/,
  /aktiebolag/i,
  /finansinspektionen/i,
  /tillsyn/i,
  /tillstånd/i,
  /app\s*store|google\s*play/i,
  // (?!kr): valutakursen 10,51086 kr är ingen postadress (del 16 B).
  /\b\d{3}\s?\d{2}\s+(?!kr\b)[a-zåäö]+/i,
  /[a-zåäö]*(gatan|vägen|gränd|torget|backen)\s+\d/i,
  /portfolio/i,
  /stjärn|betyg|recension|omdöme/i,
  /[\u2605\u2606]/
];

// En artikel eller ett ord får namnge Finansinspektionen som källa: i ett stycke eller en
// punkt med en länk till fi.se, som inte handlar om appen. Annars är namnet förbjudet.
function utanKallhanvisning(html, sokvag) {
  if (!/^\/(artiklar|ordlista)\/./.test(sokvag)) {
    return html;
  }
  return html.replace(/<(p|li)>[\s\S]*?<\/\1>/g, (del) => (
    del.includes('<a href="https://www.fi.se/') && !/\bappen\b|hem och ekonomi|\b(vi|oss|vår|våra)\b/i.test(synligText(del))
      ? del.replaceAll('Finansinspektionen', '')
      : del));
}

test('(FOT6) Finansinspektionen får bara nämnas som källa, med länk, i en artikel eller ett ord', () => {
  const lank = '<a href="https://www.fi.se/sv/">en rapport</a>';
  const traff = (html, sokvag) => /finansinspektionen/i.test(synligText(utanKallhanvisning(html, sokvag)));
  for (const [html, sokvag, vantat] of [
    [`<p>Det säger Finansinspektionen i ${lank}.</p>`, '/artiklar/prov', false],
    [`<ul><li>Finansinspektionen: ${lank}</li></ul>`, '/ordlista/prov', false],
    [`<p>Det säger Finansinspektionen i ${lank}.</p>`, '/villkor', true],
    [`<p>Det säger Finansinspektionen i ${lank}.</p>`, '/artiklar', true],
    ['<p>Det säger Finansinspektionen.</p>', '/artiklar/prov', true],
    [`<p>Finansinspektionen.</p><p>${lank}</p>`, '/artiklar/prov', true],
    [`<h2>Finansinspektionen ${lank}</h2>`, '/artiklar/prov', true],
    [`<p>Appen är godkänd av Finansinspektionen, se ${lank}.</p>`, '/artiklar/prov', true],
    [`<p>Hem och Ekonomi följer Finansinspektionen, se ${lank}.</p>`, '/ordlista/prov', true],
    [`<p>Vi följer Finansinspektionen, se ${lank}.</p>`, '/ordlista/prov', true]
  ]) {
    assert.equal(traff(html, sokvag), vantat, `${sokvag}: ${html}`);
  }
});

// Texterna om recensioner som får stå på en publik sida, ordagrant och bara på sin sida
// (ARKITEKTUR.md, "Recensioner", "(FOT6) avgränsas så här").
const POLICY_RECENSIONER = Object.freeze([
  '<li>Om du skriver en recension: stjärnorna, texten, namnet du väljer, när den skrevs och ändrades och om den är godkänd. När vi har godkänt den visas stjärnorna, texten och namnet öppet på startsidan, för alla. Din e-postadress visas aldrig där.</li>',
  ' Ett undantag är din recension, om du har skrivit en: den visar vi öppet på startsidan när den är godkänd.',
  ' En recension försvinner från startsidan när du tar bort den eller kontot.',
  '<li>Du kan ändra eller ta bort din recension under Mitt konto. En ändrad recension döljs tills vi har godkänt den igen.</li>'
]);

function tillatnaRecensionstexter(file, sokvag) {
  if (file === RECENSIONSVARIANT) {
    const [rad, remsa] = insertReviews('<svg class="hero-vag"|<section class="fordelar"', PROVRECENSIONER)
      .split('<section class="fordelar"')[0].split('<svg class="hero-vag"|');
    return [rad, remsa];
  }
  return { '/villkor': [VILLKOR_RECENSIONER], '/integritet': POLICY_RECENSIONER }[sokvag] ?? [];
}

// Sidan utan de tillåtna texterna, som var och en ska finnas exakt en gång.
function utanRecensionstexter(html, file, sokvag) {
  return tillatnaRecensionstexter(file, sokvag).reduce((rest, text) => {
    assert.equal(occurrences(rest, text), 1, `${file}: texten finns inte exakt en gång: ${text.slice(0, 80)}`);
    return rest.replace(text, () => '');
  }, html.replaceAll('\r\n', '\n'));
}

function forbjudet(html, file, sokvag) {
  const text = synligText(utanKallhanvisning(utanRecensionstexter(html, file, sokvag), sokvag));
  return FORBJUDET_INNEHALL.filter((monster) => monster.test(text)).map((monster) => `${monster} i "${text.match(monster)[0]}"`);
}

test('(FOT6) texterna om recensioner är bara tillåtna ordagrant och på sin plats', async () => {
  const sidor = new Map((await readAllPages()).map(({ file, path: sokvag, html }) => [file, { sokvag, html }]));
  const stjarnor = ['/stjärn|betyg|recension|omdöme/i i "stjärn"'];
  for (const [file, fore, efter] of [
    [RECENSIONSVARIANT, '<p class="sidfot-rad">', '<p>5 stjärnor</p><p class="sidfot-rad">'],
    [RECENSIONSVARIANT, '<div class="roster" ', '<p>5 stjärnor</p><div class="roster" '],
    ['villkor.html', '<h1>Användarvillkor</h1>', '<h1>Användarvillkor, 5 stjärnor</h1>'],
    ['integritet.html', '<h1>Integritetspolicy</h1>', '<h1>Integritetspolicy, 5 stjärnor</h1>'],
    ['landning.html', '<p class="sidfot-rad">', '<p>5 stjärnor</p><p class="sidfot-rad">']
  ]) {
    const { sokvag, html } = sidor.get(file);
    assert.deepEqual(forbjudet(html, file, sokvag), [], file);
    assert.equal(occurrences(html, fore), 1, fore);
    assert.deepEqual(forbjudet(html.replace(fore, () => efter), file, sokvag), stjarnor, `${file}: ${efter}`);
  }
  // Ett tillägg inne i en tillåten text gör att den inte längre är den ordagranna.
  for (const [file, fore, efter] of [
    ['villkor.html', '<p>Startsidan visar de tolv', '<p>5 stjärnor av alla.</p>\n          <p>Startsidan visar de tolv'],
    ['integritet.html', '<li>Om du skriver en recension:', '<li>Vi har 5 stjärnor. Om du skriver en recension:'],
    [RECENSIONSVARIANT, '<p>Skrivna av personer', '<p>5 stjärnor. Skrivna av personer']
  ]) {
    const { sokvag, html } = sidor.get(file);
    assert.equal(occurrences(html, fore), 1, fore);
    assert.throws(() => forbjudet(html.replace(fore, () => efter), file, sokvag), { name: 'AssertionError' }, `${file}: ${efter}`);
  }
});

test('(FOT6) ingen publik sida har förbjudet innehåll eller ett körbart skript, utom räknarnas och artiklarnas eget', async () => {
  for (const { file, path: sokvag, html } of await readAllPages()) {
    assert.deepEqual(forbjudet(html, file, sokvag), [], file);
    // Artikelsidorna börjar med /artiklar; räknarna där har två väljare och ett skript.
    // Räknarna under /rakna/ har var sitt skript, och två av dem har väljare.
    const harRaknare = sokvag.startsWith('/artiklar/') && html.includes('<form class="raknare-form"');
    const arRaknare = sokvag.startsWith('/rakna/');
    const valutans = ['calc-currency-code', 'calc-currency-direction'];
    const valjare = {
      '/rakna/lan': ['calc-loan-mode'],
      '/rakna/valuta': valutans,
      '/rakna/lon-efter-skatt': ['calc-wage-municipality'],
      '/rakna/rot-och-rut': ['calc-rotrut-kind']
    }[sokvag] ?? (harRaknare ? valutans : []);
    for (const [tag] of html.matchAll(/<select\b[^>]*>/gi)) {
      const id = attributeMap(tag).get('id');
      assert.equal(valjare.includes(id), true, `${file}: har ett <select (en landsväljare)`);
    }
    for (const [tag] of html.matchAll(/<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
      const utanVarden = tag.replace(/"[^"]*"|'[^']*'/g, ' ');
      assert.equal(/[\s\/]on[a-z]+\s*=/i.test(utanVarden), false, `${file}: ${tag} har ett händelseattribut`);
    }
    if (file === 'raknare.html') {
      const skript = [...html.matchAll(/<script\b[^>]*>/gi)];
      assert.equal(skript.length, 2, `${file}: har ${skript.length} <script i stället för räknarens och ett JSON-LD`);
      const [{ 0: tag, index }, { 0: ld }] = skript;
      assert.deepEqual([...attributeMap(ld)], [['type', 'application/ld+json']], `${file}: ${ld} är inget JSON-LD`);
      assert.deepEqual(
        [...attributeMap(tag)].sort(),
        [['src', '/raknare.js'], ['type', 'module']],
        `${file}: ${tag} är inte räknarens skript`
      );
      assert.equal(
        html.slice(index).startsWith('<script type="module" src="/raknare.js"></script>'),
        true,
        `${file}: ${tag} är inte ordagrant räknarens tomma skriptelement`
      );
      continue;
    }
    const artikelskript = '<script type="module" src="/artikel.js"></script>';
    assert.equal(occurrences(html, artikelskript), harRaknare ? 1 : 0, `${file}: artikelns skript`);
    const raknarskript = '<script type="module" src="/raknesida.js"></script>';
    assert.equal(occurrences(html, raknarskript), arRaknare ? 1 : 0, `${file}: räknarens skript`);
    const harNyhetsbrev = file === 'landning.html med nyhetsbrev' || sokvag.startsWith('/nyhetsbrev/');
    const brevskript = '<script type="module" src="/nyhetsbrev.js"></script>';
    assert.equal(occurrences(html, brevskript), harNyhetsbrev ? 1 : 0, `${file}: nyhetsbrevets skript`);
    for (const [tag] of html.replace(artikelskript, '').replace(raknarskript, '').replace(brevskript, '').matchAll(/<script\b[^>]*>/gi)) {
      const attribut = attributeMap(tag);
      assert.equal((attribut.get('type') ?? '').toLowerCase(), 'application/ld+json', `${file}: ${tag} är inget JSON-LD`);
      assert.equal(attribut.has('src'), false, `${file}: ${tag} har src`);
    }
  }
});

test('(FOT7) rutan Om kakor nämner kakan som auth.js sätter, och integritetspolicyn säger samma sak', async () => {
  const oppning = '<details class="sidfot-kakor">';
  assert.equal(occurrences(SIDFOT, oppning), 1, `sidfoten har inte exakt ett ${oppning}`);
  const start = SIDFOT.indexOf(oppning);
  const ruta = SIDFOT.slice(start, SIDFOT.indexOf('</details>', start));
  assert.equal(occurrences(ruta, SESSION_COOKIE_NAME), 1, `rutan nämner inte ${SESSION_COOKIE_NAME} exakt en gång`);

  const integritet = await fs.readFile(WEB('integritet.html'), 'utf8');
  const fotStart = integritet.indexOf('<footer class="sidfot">');
  assert.notEqual(fotStart, -1, 'integritet.html har ingen <footer class="sidfot">');
  const utanSidfot = collapse(integritet.slice(0, fotStart));
  for (const mening of ['Tjänsten använder en enda kaka, som håller dig inloggad.', 'Inga kakor för statistik eller reklam används.']) {
    assert.equal(utanSidfot.includes(mening), true, `integritet.html säger inte längre: ${mening}`);
  }
});

test('(FOT8) stilen för sidfoten står ordagrant och en gång i landning.css', async () => {
  const css = collapse(stripCssComments(await fs.readFile(WEB('landning.css'), 'utf8')));
  const stil = collapse(STIL);
  assert.equal(occurrences(css, stil), 1, 'landning.css har inte stilblocket i ARKITEKTUR.md exakt en gång');
  const rest = css.split(stil).join('').split('.markeslank, .sidfot-marke {').join('');
  assert.equal(
    rest.toLowerCase().includes('sidfot'),
    false,
    `landning.css nämner sidfot utanför blocket: ${rest.match(/.{0,40}sidfot.{0,40}/i)?.[0]}`
  );
  for (const [, selektor] of css.matchAll(/([^{}]+)\{/g)) {
    assert.equal(/\bfooter\b/i.test(selektor), false, `landning.css har selektorn ${selektor.trim()}`);
  }
});

test('(FOT9) sidfotens tokener är desamma i båda lägena och håller kontrasten mot hela gradienten', async () => {
  const { lightTokens, darkTokens, darkOwn } = readThemes(await fs.readFile(WEB('tema.css'), 'utf8'));
  const egnaMorka = [...darkOwn.keys()].filter((namn) => namn.startsWith('--sidfot-'));
  assert.deepEqual(egnaMorka, [], 'det mörka :root deklarerar sidfotens tokener');
  const sidfotTokener = [...lightTokens.keys()].filter((namn) => namn.startsWith('--sidfot-'));
  assert.ok(sidfotTokener.length > 0, 'tema.css har inga --sidfot-tokener');
  for (const namn of sidfotTokener) {
    assert.equal(
      resolveToken(darkTokens, namn, 'mörkt'),
      resolveToken(lightTokens, namn, 'ljust'),
      `${namn} ger olika värden i ljust och mörkt läge`
    );
  }
  for (const [lage, tokens] of [['ljust', lightTokens], ['mörkt', darkTokens]]) {
    const hex = (namn) => parseHex(resolveToken(tokens, namn, lage), `${lage}: ${namn}`);
    const topp = hex('--sidfot-yta-topp');
    const botten = hex('--sidfot-yta-botten');
    const ljusast = { r: Math.max(topp.r, botten.r), g: Math.max(topp.g, botten.g), b: Math.max(topp.b, botten.b), a: 1 };
    for (const [namn, krav] of [['--text-pa-mork', 4.5], ['--sidfot-knapp-yta', 3]]) {
      const farg = hex(namn);
      const kvot = Math.max(contrast(farg, ljusast), contrast(ljusast, farg));
      assert.ok(kvot >= krav, `${lage}: ${namn} mot gradientens ljusaste punkt ger ${kvot}, under kravet ${krav}`);
    }
  }
});

// ARKITEKTUR.md del 12, (FOT13) och (FOT14).

// Tabellen och blocken under "De nya sidorna, ordagrant" i ARKITEKTUR.md del 12.
const NYA_SIDOR = [
  ['cookies.html', 'Cookies | Hem och Ekonomi', 'Hem och Ekonomi använder bara en kaka, och den behövs för inloggningen.', MAIN_COOKIES],
  ['villkor.html', 'Användarvillkor | Hem och Ekonomi', 'Villkoren för att använda Hem och Ekonomi, en gratis budgetapp.', MAIN_VILLKOR],
  [
    'tillganglighet.html',
    'Tillgänglighet | Hem och Ekonomi',
    'Vad som är prövat för tillgängligheten på Hem och Ekonomi, och hur du rapporterar en brist.',
    MAIN_TILLGANGLIGHET
  ],
  ['kontakt.html', 'Kontakt | Hem och Ekonomi', 'Kontakta Hem och Ekonomi på info@hemochekonomi.se. Vi svarar inom en arbetsdag.', MAIN_KONTAKT],
  // <main> på vanliga-fragor.html prövas av (FOT19) mot startsidans frågor.
  [
    'vanliga-fragor.html',
    'Vanliga frågor | Hem och Ekonomi',
    'Svar på vanliga frågor om Hem och Ekonomi: vad det kostar, var uppgifterna sparas och hur du kommer igång.',
    null
  ],
  [
    'raknare.html',
    'Räknare för lån och avbetalning | Hem och Ekonomi',
    'Räkna ut kostnaden per månad, den totala kostnaden och den effektiva räntan för ett lån eller en avbetalning. Gratis och utan konto.',
    MAIN_RAKNARE
  ]
];

function element(html, oppning, stangning, etikett) {
  assert.equal(occurrences(html, oppning), 1, `${etikett}: ${oppning} står inte exakt en gång`);
  const start = html.indexOf(oppning);
  const slut = html.indexOf(stangning, start);
  assert.notEqual(slut, -1, `${etikett}: ${oppning} slutar aldrig`);
  return html.slice(start, slut + stangning.length);
}

function enda(html, monster, etikett) {
  const traffar = [...html.matchAll(monster)];
  assert.equal(traffar.length, 1, `${etikett}: inte exakt en träff för ${monster}`);
  return traffar[0];
}

function metaBeskrivningar(html) {
  const innehall = [];
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attribut = attributeMap(tag);
    if ((attribut.get('name') ?? '').toLowerCase() === 'description') {
      innehall.push(attribut.get('content'));
    }
  }
  return innehall;
}

test('(FOT13) de nya sidornas text, titel, beskrivning och header är specens', async () => {
  const integritet = await fs.readFile(WEB('integritet.html'), 'utf8');
  const header = element(integritet, '<header class="sidhuvud">', '</header>', 'integritet.html');
  for (const [fil, titel, beskrivning, main] of NYA_SIDOR) {
    const html = await fs.readFile(WEB(fil), 'utf8');
    const sidansMain = element(html, '<main id="innehall">', '</main>', fil);
    if (main !== null) {
      assert.equal(collapse(sidansMain), collapse(main), `${fil}: <main> är inte blocket i ARKITEKTUR.md`);
    }
    assert.equal(enda(html, /<title\b[^>]*>([\s\S]*?)<\/title>/gi, fil)[1], titel, `${fil}: <title>`);
    assert.deepEqual(metaBeskrivningar(html), [beskrivning], `${fil}: meta description`);
    assert.equal(
      collapse(element(html, '<header class="sidhuvud">', '</header>', fil)),
      collapse(header),
      `${fil}: headern är inte densamma som i integritet.html`
    );
    if (fil === 'cookies.html') {
      assert.equal(occurrences(sidansMain, SESSION_COOKIE_NAME), 1, `cookies.html nämner inte ${SESSION_COOKIE_NAME} exakt en gång i <main>`);
    }
  }
});

function useEnv(t, values) {
  const previous = {};
  for (const name of Object.keys(values)) {
    previous[name] = process.env[name];
  }
  const set = (entries) => {
    for (const [name, value] of Object.entries(entries)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  };
  set(values);
  t.after(() => {
    set(previous);
  });
}

function hamta(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: 'GET', path: rawPath, agent: false, headers: { Host: `127.0.0.1:${port}` } },
      (res) => {
        res.resume();
        res.on('error', reject);
        res.on('end', () => resolve(res.statusCode));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function idn(html, file) {
  const ut = new Set();
  for (const [tag] of utanSeoMarkorer(html, file).matchAll(/<[a-z][^>]*>/gi)) {
    const id = attributeMap(tag).get('id');
    if (id !== undefined) {
      ut.add(id);
    }
  }
  return ut;
}

test('(E3-13) bara samlingssidan, lånesidan och texterna i ordlistan länkar till /raknare', async () => {
  const sidor = (await readAllPages()).filter(({ path: sokvag }) => !sokvag.startsWith('/ordlista/'));
  assert.deepEqual(
    [...new Set(sidor.filter(({ html }) => html.includes('href="/raknare"')).map(({ path: sokvag }) => sokvag))],
    ['/rakna', '/rakna/lan']
  );
});

test('(FOT14) varje länk på de publika sidorna har ett mål', async (t) => {
  useEnv(t, { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined });
  const server = createServer();
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();

  const sidor = await readAllPages();
  // Servern har inte provtexterna.
  const provadresser = new Set(sidor.filter((sida) => /^\/(artiklar|ordlista|checklistor)\/prov-/.test(sida.path)).map((sida) => sida.path));
  const landningIdn = idn(sidor.find((sida) => sida.file === 'landning.html').html, 'landning.html');
  // Räknarnas källor: bara adresser som värdena har, sidan om rutavdraget och CSN:s räknare.
  const kallor = new Set([...YEARLY_VALUES, ...MUNICIPALITY_TAX].map(({ url }) => url).concat(RUT_PAGE, STUDENT_PAGE));
  for (const { file, path: sokvag, html } of sidor) {
    const egnaIdn = idn(html, file);
    const utan = utanSeoMarkorer(html, file);
    const textStart = utan.indexOf('<div class="artikel-text">');
    const textSlut = utan.indexOf('<p class="artikel-ansvar">');
    for (const { 0: tag, index } of utan.matchAll(/<a\b[^>]*>/gi)) {
      const href = attributeMap(tag).get('href');
      if (href === undefined || provadresser.has(href.replace(/\.pdf$/, ''))) {
        continue;
      }
      // En källa: bara i en artikels text, och aldrig hämtad av testet.
      if (href.startsWith('https://') && textStart !== -1 && index > textStart && index < textSlut) {
        continue;
      }
      if (href.startsWith('https://') && sokvag.startsWith('/rakna/') && index < textSlut) {
        assert.equal(kallor.has(href), true, `${file}: ${href} är ingen av källorna`);
        continue;
      }
      assert.equal(/^http/i.test(href), false, `${file}: ${href} börjar med http`);
      if (href.startsWith('mailto:')) {
        assert.equal(href, 'mailto:info@hemochekonomi.se', `${file}: ${href}`);
      } else if (href.startsWith('/#')) {
        assert.equal(landningIdn.has(href.slice(2)), true, `${file}: ${href} pekar på ett id som landning.html inte har`);
      } else if (href.startsWith('#')) {
        assert.equal(egnaIdn.has(href.slice(1)), true, `${file}: ${href} pekar på ett id som sidan inte har`);
      } else {
        assert.equal(await hamta(port, href), 200, `${file}: GET ${href}`);
      }
    }
  }
});

// ARKITEKTUR.md del 12, tillägget 2026-11-20, (FOT19) och (FOT20).

function fragor(html) {
  const ut = [];
  for (const match of html.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details>/gi)) {
    const klasser = (attributeMap(`<details${match[1]}>`).get('class') ?? '').split(/\s+/);
    if (klasser.includes('fraga')) {
      ut.push(match);
    }
  }
  return ut;
}

const utanTaggar = (text) => text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

// Frågan och svaret, utdragna och normaliserade som i (SEO14).
function fragaOchSvar(match) {
  const kropp = match[2];
  const start = kropp.indexOf('<summary>');
  const slut = kropp.indexOf('</summary>');
  assert.equal(start >= 0 && slut > start, true, `en fråga saknar <summary>: ${kropp.slice(0, 80)}`);
  return [utanTaggar(kropp.slice(start + '<summary>'.length, slut)), utanTaggar(kropp.slice(slut + '</summary>'.length))];
}

test('(FOT19) vanliga frågor är lika på startsidan och på /vanliga-fragor', async () => {
  const landning = utanSeoMarkorer(await fs.readFile(WEB('landning.html'), 'utf8'), 'landning.html');
  const sida = utanSeoMarkorer(await fs.readFile(WEB('vanliga-fragor.html'), 'utf8'), 'vanliga-fragor.html');
  const fran = fragor(landning);
  const till = fragor(sida);
  assert.equal(fran.length >= 1, true, 'landning.html har inga <details class="fraga">');
  assert.equal(till.length, fran.length, `vanliga-fragor.html har ${till.length} frågor, landning.html har ${fran.length}`);
  for (const [index, match] of fran.entries()) {
    assert.equal(collapse(till[index][0]), collapse(match[0]), `fråga ${index + 1}: uppmärkningen skiljer sig`);
  }
  assert.deepEqual(till.map(fragaOchSvar), fran.map(fragaOchSvar), 'frågorna och svaren skiljer sig');

  const [prefix, suffix] = MAIN_VANLIGA_FRAGOR.split('FRÅGORNA');
  const vantad = [collapse(prefix), ...fran.map((match) => collapse(match[0])), collapse(suffix)].join(' ');
  const main = element(sida, '<main id="innehall">', '</main>', 'vanliga-fragor.html');
  assert.equal(collapse(main), vantad, 'vanliga-fragor.html: <main> är inte rubriken och startsidans frågor');
});

test('(FOT20) sidan Om projektet finns inte', async (t) => {
  useEnv(t, { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined });
  const server = createServer();
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  for (const rawPath of ['/om', '/om?x']) {
    const svar = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, method: 'GET', path: rawPath, agent: false, headers: { Host: `127.0.0.1:${port}` } },
        (res) => {
          const delar = [];
          res.on('data', (del) => delar.push(del));
          res.on('error', reject);
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, kropp: Buffer.concat(delar) }));
        }
      );
      req.on('error', reject);
      req.end();
    });
    assertUnknown({ ...svar, body: svar.kropp }, rawPath);
  }

  assert.equal(PUBLIC_PAGES.some(([file, sokvag]) => file === 'om.html' || sokvag === '/om'), false, 'PUBLIC_PAGES har om.html eller /om');
  assert.equal([...INDEXED_PATHS].includes('/om'), false, 'INDEXED_PATHS har /om');
  assert.equal(sitemapXml('https://exempel.test').includes('/om</loc>'), false, 'sitemap.xml har /om');
  await assert.rejects(fs.access(WEB('om.html')), (error) => error.code === 'ENOENT', 'src/web/om.html finns');

  for (const { file, html } of await readPublicPages()) {
    for (const [tag] of utanSeoMarkorer(html, file).matchAll(/<a\b[^>]*>/gi)) {
      const href = attributeMap(tag).get('href');
      if (href === undefined || href.startsWith('mailto:')) {
        continue;
      }
      const sokvag = new URL(href, 'http://127.0.0.1').pathname.replace(/\/+$/, '');
      assert.notEqual(sokvag, '/om', `${file}: ${href} pekar på /om`);
    }
    assert.equal(synligText(html).includes('Om projektet'), false, `${file}: texten nämner Om projektet`);
  }
});
