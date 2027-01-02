import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { insertMailTexts } from '../src/server/mail-texts.js';
import { insertNewsletter } from '../src/server/newsletter-pages.js';
import { APP_PAGE, UPPHOVSNAMN, avkodaTecken, readAllPages, readArticlePages, readPublicPages, synligText } from './helpers/sidor.js';
import { attributeMap, readCssRules, stripCssComments } from './helpers/tema.js';

const WEB = fileURLToPath(new URL('../src/web/', import.meta.url));

const FORBJUDET = [
  /\bdemo/i,
  /\bBas\b/,
  /\bPlus\b/,
  /\bPremium\b/,
  /\d+ kr\/mån/,
  /engångskod/i,
  /egen dator/i,
  /lokalt/i,
  /Min plan/,
  /Se planer/,
  /Uppgradera/
];

// ARKITEKTUR.md del 12, (FOT10): listan byggs av de publika sidorna och appens sida.
const SIDOR = [...(await readPublicPages()).map((sida) => sida.file), APP_PAGE];

for (const fil of SIDOR) {
  test(`${fil} lovar inget som inte finns`, async () => {
    const text = synligText(await fs.readFile(`${WEB}${fil}`, 'utf8'));
    for (const mönster of FORBJUDET) {
      assert.equal(mönster.test(text), false, `${fil}: ${mönster} i "${text.match(mönster)?.[0]}"`);
    }
  });
}

// ARKITEKTUR.md del 16 B: artikelsidorna prövas med samma mönster, också de texter
// som bara en sökmotor ser.
test('artikelsidorna lovar inget som inte finns', async () => {
  for (const { file, html } of await readArticlePages()) {
    for (const text of [synligText(html), ...metaTexter(html), ...jsonLdStrangar(html)]) {
      for (const mönster of FORBJUDET) {
        assert.equal(mönster.test(text), false, `${file}: ${mönster} i "${text.match(mönster)?.[0]}"`);
      }
    }
  }
});

test('landningssidan säger att appen är gratis och länkar till integritetspolicyn', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const text = synligText(html);
  assert.match(text, /Gratis att använda/);
  assert.match(text, /0 kr/);
  assert.equal(html.includes('href="/integritet"'), true);
  assert.equal(html.includes('href="/app?registrera"'), true);
  assert.equal(html.includes('/demo/'), false);
  assert.equal(html.includes('/priser.js'), false);
});

// ARKITEKTUR.md del 13, spec 9, (RG11): stycket under Räkningar i tid säger
// Markera som betald (beslut 47), exakt en gång, och inte längre klickar Betald.
const RAKNINGSMENINGEN =
  'Ange förfallodag och se hur många dagar som är kvar. Klickar du Markera som betald flyttas en återkommande räkning fram.';

test('(RG11) landningssidan har meningen om Markera som betald exakt en gång och inte klickar Betald', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const text = synligText(html).replace(/\s+/g, ' ');
  assert.equal(text.split(RAKNINGSMENINGEN).length - 1, 1, 'meningen står inte exakt en gång');
  assert.equal(text.includes('klickar Betald'), false);
});

// ARKITEKTUR.md del 14, "Uppmärkningen, bindande ordagrant".
const INLOGGNINGEN = `        <h2 id="login-title">Logga in</h2>

        <div class="login-tabs" id="login-tabs">
          <button type="button" class="secondary" id="tab-login" aria-pressed="true">Logga in</button>
          <button type="button" class="secondary" id="tab-register" aria-pressed="false">Skapa konto</button>
        </div>
        <p class="lead" id="login-intro" hidden>Vi mejlar en kod till adressen. Kontot skapas när du har skrivit in koden.</p>

        <form id="login-form" novalidate>
          <div class="field" id="login-email-field">
            <label for="login-email">E-postadress</label>
            <input id="login-email" name="email" type="email" inputmode="email" autocomplete="email" />
            <p class="field-error" id="error-email" role="alert"></p>
          </div>
          <div class="field" id="login-password-field">
            <label for="login-password" id="login-password-label">Lösenord</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" />
            <p class="field-hint" id="password-hint" hidden>Minst 10 tecken. En mening med flera ord är lätt att minnas och svår att gissa.</p>
            <p class="field-error" id="error-password" role="alert"></p>
          </div>
          <div class="field" id="login-code-field" hidden>
            <label for="login-code">Kod från mejlet</label>
            <input id="login-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" />
            <p class="field-error" id="error-code" role="alert"></p>
          </div>
          <button type="submit" class="primary" id="login-submit" disabled>Logga in</button>
          <button type="button" class="link-button" id="forgot-link">Glömt lösenordet?</button>
          <button type="button" class="link-button" id="back-to-login" hidden>Tillbaka till inloggningen</button>
          <button type="button" class="link-button" id="resend-code" hidden>Skicka ny kod</button>
          <button type="button" class="link-button" id="change-email" hidden>Tillbaka och ändra adressen</button>
        </form>
`;
const BORTTAGNINGSFALTET = `            <div class="field" id="delete-password-field">
              <label for="delete-password">Ditt lösenord</label>
              <input id="delete-password" name="password" type="password" autocomplete="current-password" />
            </div>
`;

test('(KG14-7) appens sida har inloggningen och fältet för borttagningen ordagrant', async () => {
  const html = (await fs.readFile(`${WEB}index.html`, 'utf8')).replaceAll('\r\n', '\n');
  assert.equal(html.includes('/demo/'), false);
  assert.equal(html.split(INLOGGNINGEN).length - 1, 1, 'inloggningsformuläret');
  assert.equal(html.split(BORTTAGNINGSFALTET).length - 1, 1, 'fältet för borttagningen');
  assert.equal(html.split('<p class="lead" id="login-note" role="status"></p>').length - 1, 1, 'beskedet om koden');
  assert.equal(html.split('<p class="form-error" id="login-error" role="alert"></p>').length - 1, 1, 'felraden');
  assert.equal(html.includes('href="/integritet"'), true);
});

test('(KG14-7) felraden för koden har plats för tre rader på smal skärm, så att knapparna under inte flyttas', async () => {
  const css = (await fs.readFile(`${WEB}style.css`, 'utf8')).replace(/\s+/g, ' ');
  const regler = readCssRules(stripCssComments(css)).filter(({ selector }) => selector.includes('#error-code'));
  assert.deepEqual(regler.map(({ context, body }) => [context.join(' '), body.trim()]), [['@media (max-width: 39.99rem)', 'min-height: 4.5em;']]);
});

// (TX1): texterna under "Texterna" (ARKITEKTUR.md del 14), med blanktecken ihopslagna.
const FAQ_FRAGA = 'Vad händer om jag glömmer lösenordet?';
const FAQ_SVAR =
  'Klicka på Glömt lösenordet? under inloggningen. Du får en länk till din e-postadress och väljer ett nytt lösenord.';
const LAGRING_FRAGA = 'Var sparas mina uppgifter?';
const LAGRING_SVAR =
  'I en databas hos vår leverantör Neon, krypterat på vägen dit. Uppgifterna om din ekonomi säljs aldrig och delas inte med någon för deras egna syften. Läs mer i integritetspolicyn.';
const LAGRING_HTML =
  `<summary>${LAGRING_FRAGA}</summary> <p> ${LAGRING_SVAR.replace('integritetspolicyn', '<a href="/integritet">integritetspolicyn</a>')} </p>`;
const PUBLIKA_TEXTER = Object.freeze({
  'landning.html': [
    LAGRING_HTML,
    `<summary>${FAQ_FRAGA}</summary> <p> ${FAQ_SVAR} </p>`,
    // Steg 1 har del 15:s text.
    '<h3>Skapa konto med e-post</h3> <p> Registrera dig med din e-postadress. Kontot är gratis, och du behöver inget kort. </p>'
  ],
  'vanliga-fragor.html': [`<summary>${FAQ_FRAGA}</summary> <p> ${FAQ_SVAR} </p>`, LAGRING_HTML],
  'villkor.html': [
    '<p>Senast uppdaterad: 31 december 2026.</p>',
    '<p>Du kan ladda ner allt du har sparat, och ta bort kontot med allt innehåll, under Mitt konto i appen när du vill. Gemensamma utgifter finns kvar hos partnern du hade dem med.</p>',
    '<h2 id="recensioner">Recensioner</h2> <p>Bara den som har ett konto kan skriva en recension, och högst en per konto. Vi kontrollerar inte att personen har använt appen.</p> <p>Den som driver sajten kan inte lämna en recension från det konto som godkänner recensionerna.</p> <p>Vi läser varje recension innan den visas på startsidan. Både positiva och kritiska recensioner godkänns. Vi nekar aldrig en recension för att den är kritisk eller har få stjärnor.</p> <p>Vi nekar en recension som är kränkande, lämnar ut uppgifter om någon annan, är reklam eller inte handlar om appen.</p> <p>Startsidan visar de tolv senast godkända, oavsett antalet stjärnor.</p> <p>Du kan ändra eller ta bort din recension under Mitt konto. En ändrad recension visas igen först när vi har läst och godkänt den.</p>',
    '<p>Du skapar ett konto med e-postadress och lösenord och bekräftar adressen med en kod som mejlas dit. Du ansvarar för att hålla lösenordet hemligt och för det du lägger in i appen.</p>'
  ],
  'integritet.html': [
    '<p>Senast uppdaterad: 31 december 2026.</p>',
    '</p> <p> Appen sparar en sida på enheten som visas när du saknar internet. Den innehåller inga uppgifter om dig. </p> <h2>Statistik</h2>',
    '<h2>Statistik</h2> <p> Vi räknar hur många gånger de öppna sidorna visas och hur många konton som skapas. Vi sparar bara antalet per dag. I statistiken finns ingen IP-adress, inget om din webbläsare och inget namn eller id. Den visar alltså inte vem som har besökt en sida eller om två besök kommer från samma person. Vad du gör i appen räknas inte. Siffrorna sparas i ungefär två år. </p> {{NYHETSBREVPOLICY}} <h2>Hur länge sparas de?</h2>',
    '<h2>Vilka uppgifter sparas?</h2> <ul> <li>Din e-postadress, så att du kan logga in och få mejl om kontot: koder, länken om du glömmer lösenordet och besked om adressen byts.</li> <li>Ditt lösenord, men aldrig i klartext. Det sparas som en hash som inte går att räkna tillbaka.</li>',
    '<li>Det du själv lägger in: inkomster, utgifter, sparande, budgettak, räkningar, bindningstider, sparmål, egna kategorier, kommentarer och OCR-nummer. När du ändrar beloppet på en återkommande post från en viss månad sparas det gamla beloppet. Svarar du på om du använder ett abonnemang sparas ditt senaste svar och dagen du svarade. Hämtar du in ett kontoutdrag läses filen bara i din webbläsare. Bara de rader du väljer sparas.</li> <li>Om du har en partner i appen: vem det är, när ni kopplades ihop och ditt svar på om partnern får se din budget. Gemensamma utgifter sparas hos er båda med vad, belopp, datum, vem som betalade och partnerns del. De finns kvar när kopplingen tas bort, tills du tar bort listan eller ditt konto. Byter en tidigare partner e-postadress visas inte den nya.</li> <li>Om du bjuder in någon: den inbjudnas e-postadress, tills inbjudan besvaras, dras tillbaka eller har gått ut och nästa inbjudan skickas. Varje inbjudan räknas också, med adressen, din IP-adress och tidpunkten, för att stoppa den som skickar många mejl. Det rensas när ett dygn har gått, nästa gång någon begär ett mejl om sitt konto.</li> <li>Om du skriver en recension: stjärnorna, texten, namnet du väljer, när den skrevs och ändrades och om den är godkänd. När vi har godkänt den visas stjärnorna, texten och namnet öppet på startsidan, för alla. Din e-postadress visas aldrig där.</li> <li>Inloggningsförsök med e-postadress, IP-adress och tidpunkt, också om adressen saknar konto, för att stoppa den som försöker gissa lösenord. De rensas efter 30 dagar, nästa gång någon försöker logga in.</li>',
    '<li>När kontot skapades, när du loggade in och hur länge inloggningen gäller. Det sparas så länge du har ett konto.</li> <li>Varje begäran om en kod för ett nytt konto, också om kontot aldrig blir klart: e-postadressen, IP-adressen, tidpunkten och hashar av koden och lösenordet. De behövs för att skapa kontot och för att stoppa den som gissar koder eller skickar många. De rensas när ett dygn har gått, nästa gång någon begär en kod.</li>',
    '<li>Varje begäran om ett nytt lösenord, också om adressen saknar konto: e-postadressen, IP-adressen och tidpunkten. Den behövs för att stoppa den som skickar många mejl. Den rensas när ett dygn har gått, nästa gång någon begär ett mejl om sitt konto. Har du ett konto sparas också en hash av länken, tidpunkten och IP-adressen i minst 30 dagar, tills nästa gång någon försöker logga in.</li>',
    '<li>Varje begäran om att ta bort kontot eller byta e-postadress: e-postadressen, IP-adressen, tidpunkten och hashar av koderna. Den rensas när ett dygn har gått, nästa gång någon gör en sådan begäran.</li> <li>Ett slumpat nummer för varje ny post, varje nytt sparmål, varje ny insättning, varje ny egen kategori och varje ny gemensam utgift, med tidpunkten och en hash av det du sparade. Det hindrar att samma sak sparas två gånger om nätet bryts. Det rensas när sju dygn har gått, nästa gång du sparar något nytt.</li> </ul> <h2>Varför sparas de?</h2>',
    '<h2>Varför sparas de?</h2> <p> För att appen ska fungera: du har ett konto, och appen visar det du har lagt in. Inloggningsförsök och begäranden sparas för att skydda kontona. Uppgifterna används inte till reklam, säljs inte och delas inte med någon för deras egna syften. Ett undantag är din recension, om du har skrivit en: den visar vi öppet på startsidan när den är godkänd. Din partner ser din budget bara om du själv har svarat Ja, och aldrig dina inloggningar eller ditt lösenord. </p>',
    '<h2>Var sparas de?</h2> <p> Databasen ligger hos Neon och servern hos Render, båda i Frankfurt i Tyskland. Mejlen om kontot och inbjudningarna skickas genom Resend från Irland, men Resend lagrar mejlen och uppgifter om utskicket i USA, alltså utanför EU. Leverantörerna behandlar uppgifterna för att tjänsten ska fungera. All trafik mellan din webbläsare och tjänsten är krypterad (HTTPS). </p>',
    'Inga kakor för statistik eller reklam används. </p> <p> Medan du väntar på koden för ett nytt konto minns webbläsaren din e-postadress och en tillfällig nyckel i den öppna fliken, men aldrig lösenordet. De tas bort när kontot är skapat, när du går tillbaka eller när fliken stängs. På samma sätt minns webbläsaren ett påbörjat byte av adress eller en påbörjad borttagning av kontot tills det är klart, du loggar ut eller fliken stängs. Öppnar du en inbjudan från en partner minns fliken en tillfällig nyckel tills du har svarat eller stänger den. </p>',
    '<h2>Hur länge sparas de?</h2> <p> Så länge du har ett konto, om inget annat står ovan. Tar du bort kontot tas kontot och allt du har lagt in bort ur databasen direkt. Ett undantag är gemensamma utgifter: din partner eller tidigare partner har kvar sin egen lista, så att den kan se vad ni var skyldiga varandra. Där står vad, belopp, datum och om det var du eller den andra som betalade, även det du själv har skrivit, men inte din e-postadress eller något annat om ditt konto. IP-adressen och tidpunkten för de koder och länkar du har begärt finns kvar i minst ett dygn, tills de rensas, och likaså den nya adressen om du har begärt ett byte. De är inte kopplade till något konto. Databasens leverantör kan återställa en äldre version av databasen en kort tid, och så länge kan dina uppgifter finnas kvar där. Mejlen om kontot, med din e-postadress, finns kvar hos Resend i 30 dagar, också om du tar bort kontot. Det gäller också en inbjudan, som innehåller både din och den inbjudnas e-postadress. Tar du bort kontot försvinner kopplingen till din partner. En recension försvinner från startsidan när du tar bort den eller kontot. </p>',
    '<h2>Dina rättigheter</h2> <ul> <li>Du kan ladda ner allt du har lagt in under Mitt konto i appen, tillsammans med dina inloggningar. Begäranden om koder och länkar är inte med, och inte heller numren som hindrar dubbla sparningar. Posterna finns också som CSV-fil, ett år i taget.</li> <li>Du kan ändra eller ta bort inkomster, utgifter, sparande, räkningar, sparmål, insättningar, budgettak och egna kategorier i appen. Gemensamma utgifter som du har lagt in kan du ta bort så länge ni är partner, men inte ändra.</li>',
    '<li>Du kan byta e-postadress och logga ut från alla enheter under Mitt konto.</li> <li>Du kan ändra eller ta bort din recension under Mitt konto. En ändrad recension döljs tills vi har godkänt den igen.</li> <li>Du kan när som helst ändra ditt svar till din partner eller ta bort kopplingen under Mitt konto.</li> <li>Du kan ta bort en avslutad lista med gemensamma utgifter. Den försvinner bara för dig.</li> <li>Du kan ta bort kontot och allt innehåll under Mitt konto. Gemensamma utgifter finns kvar hos partnern.</li>'
  ]
});

test('(TX1) (TE1) de publika sidorna har texterna om kontot och uppgifterna, med samma FAQ-svar i JSON-LD och på båda sidorna', async () => {
  for (const [fil, texter] of Object.entries(PUBLIKA_TEXTER)) {
    const källa = await fs.readFile(`${WEB}${fil}`, 'utf8');
    const html = (fil === 'integritet.html' ? insertMailTexts(källa, false) : källa).replace(/\s+/g, ' ');
    for (const text of texter) {
      assert.equal(html.split(text).length - 1, 1, `${fil}: ${text}`);
    }
  }
  const landning = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(landning)[1]);
  const fragor = data['@graph'].find((nod) => nod['@type'] === 'FAQPage').mainEntity;
  assert.deepEqual(fragor.filter(({ name }) => name === FAQ_FRAGA).map(({ acceptedAnswer }) => acceptedAnswer.text), [FAQ_SVAR]);
  assert.deepEqual(fragor.filter(({ name }) => name === LAGRING_FRAGA).map(({ acceptedAnswer }) => acceptedAnswer.text), [LAGRING_SVAR]);
});

// Användaren har inte visat regionerna hos Neon, Render och Resend, så EU nämns bara som
// en möjlig plats utanför (ARKITEKTUR.md, "Etapp 1", "EU, två varianter").
test('(TE1) ingen publik sida har kvar påståendena om EU, rättslig grund eller att uppgifter aldrig delas', async () => {
  const sidor = await readAllPages();
  assert.equal(sidor.length > (await readPublicPages()).length, true, 'artiklarna prövas inte');
  for (const { file, html } of sidor) {
    for (const text of [avkodaTecken(html), ...metaTexter(html), ...jsonLdStrangar(html)].map((del) => del.replace(/\s+/g, ' '))) {
      for (const gammalt of ['inom eu', 'rättsliga grunden', 'delas inte med någon.', 'delas aldrig']) {
        assert.equal(text.toLowerCase().includes(gammalt), false, `${file}: ${gammalt}`);
      }
    }
  }
});

test('(TX1) ingen publik sida säger att appen saknar lösenord', async () => {
  for (const { file, html } of await readPublicPages()) {
    assert.equal(avkodaTecken(html).replace(/\s+/g, ' ').includes('Behöver jag ett lösenord'), false, file);
  }
});

// ARKITEKTUR.md, "Paket 5.8", "Kortet och policyn", med meningen före och efter.
const UTSKICKSTEXTER = Object.freeze([
  ['nästa gång du sparar något nytt.</li>', ' <li>Om du slår på mejl från appen: vilka du har valt, en nyckel för länken som stänger av dem, och vad vi har mejlat om och när, så att du inte får samma sak två gånger. Uppgiften om vad vi har mejlat rensas efter ungefär ett år, nästa gång mejlen skickas. Valen och nyckeln finns kvar tills du tar bort kontot.</li>', ' </ul> <h2>Varför sparas de?</h2>'],
  ['alltså utanför EU.', ' Påminnelser och månadsrapporter skickas på samma sätt och innehåller namn och belopp från din budget.', ' Leverantörerna behandlar uppgifterna'],
  ['kvar hos Resend i 30 dagar, också om du tar bort kontot.', ' Detsamma gäller påminnelser och månadsrapporter, med namnen och beloppen i dem.', ' Det gäller också en inbjudan, som innehåller'],
  ['Gemensamma utgifter finns kvar hos partnern.</li>', ' <li>Du kan stänga av påminnelser och månadsrapporter under Mitt konto, eller med länken i varje mejl.</li>', ' <li> Tycker du att dina uppgifter hanteras fel']
]);

test('(SU8) policyn har texterna om mejlen bara när utskicken är på, och aldrig markörerna', async () => {
  const källa = await fs.readFile(`${WEB}integritet.html`, 'utf8');
  const rensad = (html) => html.replace(/\s+/g, ' ');
  const [på, av] = [true, false].map((läge) => rensad(insertMailTexts(källa, läge)));
  for (const [före, text, efter] of UTSKICKSTEXTER) {
    assert.equal(på.split(`${före}${text}${efter}`).length, 2, text);
    assert.equal(av.split(`${före}${efter}`).length, 2, text);
  }
  assert.equal(UTSKICKSTEXTER.reduce((html, [, text]) => html.replace(text, ''), på), av);
  for (const html of [på, av]) {
    assert.equal(html.includes('utskick:'), false);
  }
  for (const { file, html } of await readAllPages()) {
    const text = file.endsWith('integritet.html') ? av : avkodaTecken(html);
    assert.equal(/månadsrapport|påminnelser[^.]{0,40}mejl|mejl[^.]{0,40}påminnelser/i.test(text), false, file);
  }
});

test('policyn har styckena i samma ordning oavsett vilka funktioner som är på, och partnern alltid', async () => {
  const källa = await fs.readFile(`${WEB}integritet.html`, 'utf8');
  for (const utskick of [true, false]) {
    for (const nyhetsbrev of [true, false]) {
      const html = insertNewsletter(insertMailTexts(källa, utskick), nyhetsbrev).replace(/\s+/g, ' ');
      const läge = `utskick ${utskick}, nyhetsbrev ${nyhetsbrev}`;
      const platser = [
        [true, 'Om du har en partner i appen:'], [true, 'Om du bjuder in någon:'], [utskick, 'Om du slår på mejl från appen:'],
        [true, '<h2>Varför sparas de?</h2>'], [utskick, 'Påminnelser och månadsrapporter skickas på samma sätt'], [true, '<h2>Kakor</h2>'],
        [nyhetsbrev, '<h2>Nyhetsbrevet</h2>'], [true, '<h2>Hur länge sparas de?</h2>'], [utskick, 'Detsamma gäller påminnelser'],
        [true, 'Det gäller också en inbjudan,'], [true, '<h2>Dina rättigheter</h2>'], [true, 'ändra ditt svar till din partner'], [utskick, 'Du kan stänga av påminnelser']
      ].filter(([på, text]) => {
        assert.equal(html.split(text).length - 1, på ? 1 : 0, `${läge}: ${text}`);
        return på;
      }).map(([, text]) => html.indexOf(text));
      assert.deepEqual(platser, [...platser].sort((a, b) => a - b), läge);
      assert.equal(/\{\{NYHETS|utskick:/.test(html), false, läge);
    }
  }
});

test('(SU8) insertMailTexts kastar för markörer som inte är hela par', () => {
  const [A, B] = ['<!-- utskick:start -->', '<!-- utskick:end -->'];
  assert.deepEqual([true, false].map((läge) => insertMailTexts(`a${A}b${B}c${A}d${B}e`, läge)), ['abcde', 'ace']);
  for (const html of ['a', '', `a${A}b`, `a${B}b`, `${B}a${A}`, `${A}${A}a${B}${B}`, `${A}a${B}${B}`, `${A}a${B}${A}`]) {
    for (const läge of [true, false]) {
      assert.throws(() => insertMailTexts(html, läge), { name: 'RangeError', message: 'insertMailTexts kräver hela par av utskicksmarkörer.' }, html);
    }
  }
});

test('integritetspolicyn har kontaktadressen och inga platshållare', async () => {
  const html = await fs.readFile(`${WEB}integritet.html`, 'utf8');
  assert.equal(/\[[A-ZÅÄÖ -]+\]/.test(html), false, 'en platshållare står kvar');
  assert.equal(html.includes('<a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a>'), true);
  assert.equal(html.includes('hotmail'), false);
});

test('landningssidan har kontaktadressen i sidfoten och bland vanliga frågor', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  // ARKITEKTUR.md del 12, (FOT17): sidfoten länkar till /kontakt och /vanliga-fragor.
  const start = html.indexOf('<footer class="sidfot">');
  assert.notEqual(start, -1, 'landning.html har ingen <footer class="sidfot">');
  const sidfot = html.slice(start, html.indexOf('</footer>', start));
  assert.equal(sidfot.includes('<a href="/kontakt">Kontakt</a>'), true, 'sidfoten länkar inte till /kontakt');
  assert.equal(sidfot.includes('<a href="/vanliga-fragor">FAQ</a>'), true, 'sidfoten länkar inte till /vanliga-fragor');
  assert.equal(html.includes('<summary>Hur kontaktar jag er?</summary>'), true);
  assert.equal(html.includes('<a href="mailto:info@hemochekonomi.se">info@hemochekonomi.se</a>'), true);
});

// (SEO15) i ARKITEKTUR.md del 11: samma förbudslista gäller de texter en
// sökmotor eller ett delningskort visar men som synligText inte ser, alltså
// content i meta description och i og:-taggarna och varje sträng i JSON-LD.
function metaTexter(html) {
  const texter = [];
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attribut = attributeMap(tag);
    const namn = (attribut.get('name') ?? '').toLowerCase();
    const egenskap = (attribut.get('property') ?? '').toLowerCase();
    if (namn === 'description' || egenskap.startsWith('og:')) {
      texter.push(attribut.get('content') ?? '');
    }
  }
  return texter;
}

function strangar(varde, ut = []) {
  if (typeof varde === 'string') {
    ut.push(varde);
  } else if (Array.isArray(varde)) {
    for (const del of varde) {
      strangar(del, ut);
    }
  } else if (varde !== null && typeof varde === 'object') {
    for (const del of Object.values(varde)) {
      strangar(del, ut);
    }
  }
  return ut;
}

function jsonLdStrangar(html) {
  const ut = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const typ = (attributeMap(`<script${match[1]}>`).get('type') ?? '').toLowerCase();
    if (typ === 'application/ld+json') {
      strangar(JSON.parse(match[2]), ut);
    }
  }
  return ut;
}

for (const fil of ['landning.html', 'integritet.html']) {
  test(`(SEO15) ${fil}: meta-texterna och JSON-LD lovar inget som inte finns`, async () => {
    const html = await fs.readFile(`${WEB}${fil}`, 'utf8');
    const texter = [...metaTexter(html), ...jsonLdStrangar(html)];
    assert.equal(texter.length > 0, true, `${fil}: inga meta-texter eller JSON-LD-strängar`);
    for (const text of texter) {
      for (const mönster of FORBJUDET) {
        assert.equal(mönster.test(text), false, `${fil}: ${mönster} i "${text}"`);
      }
    }
  });
}

// (SEO15), påminnelsedelen: appen skickar ingen påminnelse, så ordet får inte
// stå i landningssidans synliga text, meta-texter eller JSON-LD.
test('(SEO15) landning.html nämner ingen påminnelse, varken synligt, i meta-texterna eller i JSON-LD', async () => {
  const html = await fs.readFile(`${WEB}landning.html`, 'utf8');
  const texter = [synligText(html), ...metaTexter(html), ...jsonLdStrangar(html)];
  for (const text of texter) {
    assert.equal(/påminn/i.test(text), false, `landning.html: påminn i "${text.match(/.{0,40}påminn.{0,40}/i)?.[0]}"`);
  }
});

// ARKITEKTUR.md, "Etapp 1", (SK2): inget i src behöver något som sidornas
// Content-Security-Policy stoppar.
const STOPPAS_AV_CSP = Object.freeze([
  /\bstyle\s*=\s*["'{]/i, /<[a-z][^<>]*\sstyle\s*=/i, /<style\b/i, /\.style\b/i, /\bcssText\b/i,
  /<[a-z][^<>]*\son[a-z]+\s*=/i, /javascript:/i
]);

function stoppasAvCsp(text) {
  return STOPPAS_AV_CSP.some((monster) => monster.test(text))
    || [...text.matchAll(/<script\b[^>]*>/gi)].some(([tagg]) => {
      const attribut = attributeMap(tagg);
      return !attribut.has('src') && (attribut.get('type') ?? '').toLowerCase() !== 'application/ld+json';
    });
}

test('(SK2) ingen .html, .js eller .svg under src har inbäddad stil eller inbäddade skript', async () => {
  for (const text of [
    '<p style="color:red">', '<p STYLE = color:red>', '<style>p{}</style>', '<STYLE media="print">', 'rad.style.color = 1;',
    'rad.style = 1;', 'x.cssText = 1;', '<body onload=x()>', '<img src="a" ONERROR = "x()">', '<a href="JavaScript:x()">',
    '<script>x()</script>', '<SCRIPT type="module">x()</SCRIPT>', "const s = '<rect style=\"fill:red\"/>';"
  ]) {
    assert.equal(stoppasAvCsp(text), true, text);
  }
  for (const text of [
    '<script type="application/ld+json">{}</script>', '<script type="module" src="/app.js"></script>', 'const once = 1; if (a < b && on === c) {}',
    '<link rel="stylesheet" href="/style.css" />'
  ]) {
    assert.equal(stoppasAvCsp(text), false, text);
  }
  const { lasta } = await gaIgenomProjekt(path.join(ROT, 'src'));
  const filer = lasta.filter(({ relativ }) => /\.(html|js|svg)$/i.test(relativ));
  for (const fil of ['web/app.js', 'web/landning.html', 'artiklar/mall.html', 'core/chart.js']) {
    assert.equal(filer.some(({ relativ }) => relativ === fil), true, `${fil} lästes inte`);
  }
  assert.equal(filer.some(({ relativ }) => relativ.endsWith('.svg')), true, 'ingen .svg lästes');
  for (const { relativ, text } of filer) {
    assert.equal(stoppasAvCsp(text), false, `${relativ} har något som sidornas CSP stoppar`);
  }
});

// ARKITEKTUR.md del 12, tillägget 2026-11-20, (FOT16): upphovspersonens namn står
// ingenstans. Mönstren står i tests/helpers/sidor.js, ett tecken per escape.
const ROT = fileURLToPath(new URL('../', import.meta.url));
const HOPPA_OVER = ['.git', 'node_modules'];
const BINAR_GRANS = 8000;

function traffarNamnet(text) {
  return UPPHOVSNAMN.some((monster) => monster.test(text));
}

// Går igenom varje fil under rot, rekursivt, utan att följa länkar. Första träff
// avgör: namnet i HOPPA_OVER, sedan länk (också en katalogkoppling i Windows),
// sedan katalog, sedan fil. relativ skrivs med / som avgränsare.
async function gaIgenomProjekt(rot) {
  const lasta = [];
  const binara = [];
  const lankar = [];
  const ga = async (katalog) => {
    for (const post of await fs.readdir(path.join(rot, katalog), { withFileTypes: true })) {
      const relativ = katalog === '' ? post.name : `${katalog}/${post.name}`;
      if (HOPPA_OVER.includes(post.name)) {
        continue;
      }
      if (post.isSymbolicLink()) {
        lankar.push(relativ);
        continue;
      }
      if (post.isDirectory()) {
        await ga(relativ);
        continue;
      }
      let innehall;
      try {
        innehall = await fs.readFile(path.join(rot, relativ));
      } catch (error) {
        assert.fail(`${relativ} gick inte att läsa: ${error.code ?? error.message}`);
      }
      if (innehall.subarray(0, BINAR_GRANS).includes(0)) {
        binara.push(relativ);
        continue;
      }
      lasta.push({ relativ, text: innehall.toString('utf8') });
    }
  };
  await ga('');
  return { lasta, binara, lankar };
}

test('(FOT16) upphovspersonens namn står ingenstans', async () => {
  for (const { file, html } of await readAllPages()) {
    assert.equal(traffarNamnet(avkodaTecken(html)), false, `${file}: namnet står i filen efter avkodning`);
    assert.equal(traffarNamnet(synligText(html)), false, `${file}: namnet står i den synliga texten`);
  }

  // Varje fil i projektet, rekursivt från projektroten; bara .git och
  // node_modules hoppas över. Filerna väljs inte efter namn eller ändelse.
  const { lasta, binara } = await gaIgenomProjekt(ROT);
  for (const { relativ, text } of lasta) {
    assert.equal(traffarNamnet(text), false, `${relativ}: namnet står i filen`);
  }
  const lastaNamn = lasta.map((fil) => fil.relativ);
  for (const fil of ['package.json', '.env.example', 'ARKITEKTUR.md', 'src/web/landning.html']) {
    assert.equal(lastaNamn.includes(fil), true, `${fil} fanns inte bland de lästa textfilerna`);
  }
  assert.equal(binara.includes('src/web/bilder/hero.png'), true, 'src/web/bilder/hero.png fanns inte bland de överhoppade binärfilerna');
});

test('(FOT16) genomgången följer inga länkar', async (t) => {
  const katalog = await fs.mkdtemp(path.join(os.tmpdir(), 'fot16-'));
  t.after(() => fs.rm(katalog, { recursive: true, force: true }));
  await fs.writeFile(path.join(katalog, 'a.txt'), 'a', 'utf8');
  await fs.mkdir(path.join(katalog, 'mal'));
  await fs.writeFile(path.join(katalog, 'mal', 'b.txt'), 'b', 'utf8');
  await fs.mkdir(path.join(katalog, '.git'));
  await fs.writeFile(path.join(katalog, '.git', 'config.txt'), 'c', 'utf8');
  // Riktiga kataloger med namn i HOPPA_OVER på djup större än noll: namnkontrollen
  // görs på varje djup och inte bara i roten.
  await fs.mkdir(path.join(katalog, 'mal', 'node_modules'));
  await fs.writeFile(path.join(katalog, 'mal', 'node_modules', 'x.txt'), 'x', 'utf8');
  await fs.mkdir(path.join(katalog, 'mal', '.git'));
  await fs.writeFile(path.join(katalog, 'mal', '.git', 'y.txt'), 'y', 'utf8');
  await fs.symlink(path.join(katalog, 'mal'), path.join(katalog, 'lank'), 'junction');
  await fs.symlink(path.join(katalog, 'mal'), path.join(katalog, 'node_modules'), 'junction');
  // mal/inre pekar på katalogen den ligger i: en genomgång som följde den skulle
  // aldrig ta slut.
  await fs.symlink(path.join(katalog, 'mal'), path.join(katalog, 'mal', 'inre'), 'junction');

  const { lasta, binara, lankar } = await gaIgenomProjekt(katalog);
  const lastaNamn = lasta.map((fil) => fil.relativ);
  assert.deepEqual(lastaNamn.sort(), ['a.txt', 'mal/b.txt']);
  assert.deepEqual([...lankar].sort(), ['lank', 'mal/inre']);
  assert.deepEqual(binara, []);
  const gitFil = '.git/config.txt';
  assert.equal(
    lastaNamn.includes(gitFil) || binara.includes(gitFil) || lankar.includes(gitFil),
    false,
    `${gitFil} står i lasta, binara eller lankar, fast .git ska hoppas över`,
  );
  for (const djupFil of ['mal/node_modules/x.txt', 'mal/.git/y.txt']) {
    assert.equal(
      lastaNamn.includes(djupFil) || binara.includes(djupFil) || lankar.includes(djupFil),
      false,
      `${djupFil} står i lasta, binara eller lankar, fast namnen i HOPPA_OVER ska hoppas över på varje djup`,
    );
  }
});
