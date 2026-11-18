# Plan: Del 11. Landningssidan blir fullt sökmotoranpassad (SEO), med alla absoluta adresser hämtade ur APP_URL

Användarens ord (2026-11-17): "Gör SEO 100% på landningssidan så att den syns
enklare på Google … fixa allt det som saknas." Användaren har bekräftat två saker:
målet gäller **bara SEO**, inte CRO eller CRM, och appen ska ha en **egen domän**.
Domännamnet är inte angivet.

**Koordinatorns beslut:** alla absoluta adresser härleds när servern körs, ur
miljövariabeln `APP_URL`. Det gäller canonical, `og:url`, `og:image`,
`sitemap.xml` och raden `Sitemap:` i `robots.txt`. `APP_URL` finns redan, läses i
`src/server/api.js` (`appUrl`, ca rad 1153) och står i `ARKITEKTUR.md` del 10
under "Miljövariabler i drift". Ingen domän skrivs in i koden.

**Om den förra planen:** `PLAN.md` beskrev del 9 (temat följer loggan) och var
inaktuell. Del 10 (riktig drift: gratis konto, lösenord och PostgreSQL,
`ARKITEKTUR.md` rad 17653) fick ingen egen plan i `PLAN.md`. Den byggdes och
verifierades enligt `ARKITEKTUR.md` del 10, "Verifiering". Del 10 gäller före allt
äldre i `ARKITEKTUR.md`, och därför också före del 11:s underlag nedan där de
säger emot varandra.

**Nuläge, kontrollerat av koordinatorn och projektledaren (arkitekten ska köra
om kontrollerna):**

- `src/web/landning.html` har `lang="sv"`, `<title>`, en `meta description`,
  exakt en `<h1>` och rubriker `h2`/`h3` i rimlig ordning. FAQ-sektionen
  (`#faq`) har sex frågor i `<details class="fraga">`.
- `src/server/server.js` `STATIC_ROUTES` serverar bara sidorna `/`
  (`landning.html`), `/app` (`index.html`) och `/integritet` (`integritet.html`).
  Det finns ingen `/robots.txt` och ingen `/sitemap.xml`, så båda ger `404` i dag.
- Länken för nytt lösenord är `/app?aterstall=<token>` och registreringen är
  `/app?registrera`. Båda ligger alltså på sidan `/app`.
- `IMAGE_FILE_PATTERN` släpper bara igenom `png` och `svg`. Rasterbilden som finns
  är `src/web/bilder/hero.png` (1920×1080). Loggorna finns bara som svg, och svg
  godtas inte som `og:image` av de vanliga tjänsterna.
- `appUrl(req)` i `api.js` faller tillbaka på `Host`-huvudet när `APP_URL` saknas
  utanför drift, och svarar `null` i drift.
- Det saknas: `robots.txt`, `sitemap.xml`, canonical, `noindex` på `/app`, Open
  Graph, Twitter-kort och JSON-LD.
- Arbetsträdet har den ändrade filen `package.json` och den ospårade filen
  `hemochekonomi-gratis-konto.patch`, som inte hör till del 11. Ingen agent rör
  dem.

## Lärdomar som gäller här

- **2026-10-12 (landningssidan lovar det appen inte gör):** varje ny mening som
  en sökmotor eller ett delningskort visar ska prövas mot dagens app, mening för
  mening, med den kodrad eller körning som visar att den stämmer. Det gäller
  `<title>`, `meta description`, `og:title`, `og:description`, `twitter:*`, varje
  fält i JSON-LD (till exempel `featureList`, `offers` och `description`) och
  varje ändrad rubrik. Sökord som "påminnelse" får bara stå om appen faktiskt
  påminner. Del 10 tog bort planer och priser, så ett `offers` som inte är 0 SEK
  eller som nämner Plus eller Premium är fel. Avsnittet "Landningssidan lovar
  inget som inte finns" (`ARKITEKTUR.md` rad 9581) och tabellen T1–T55 är skrivna
  före del 10 och delvis historik. Arkitekten avgör vilka rader som fortfarande
  gäller och skriver det.
- **2026-08-23 (två facit i samma fil) och 2026-09-22 (rundgång mellan
  formaterare och tolk):** FAQPage i JSON-LD är en andra kopia av FAQ-texten.
  Testet ska läsa både `<details class="fraga">` och JSON-LD ur samma fil och
  kräva att frågor och svar är identiska, i samma ordning och lika många, efter
  att blanktecken slagits ihop. Två handskrivna kopior utan ett sådant test är
  ett fel.
- **2026-09-07 och 2026-09-02 (det som inte står i en tabell blev inte byggt):**
  specen ska ha en tabell med en rad per sökväg som servern svarar på, för både
  sidor, statiska filer, `/api/*`, `/healthz`, `/robots.txt` och `/sitemap.xml`.
  Varje rad anger om sökvägen får indexeras och med vilken mekanism (meta,
  `X-Robots-Tag`, `Disallow`, eller ingenting). En tabell per läge av `APP_URL`
  ska också finnas (satt, saknas utanför drift, saknas i drift).
- **2026-09-07 (en `async` hanterare som kraschar servern) och del 10:s `Host`:**
  en absolut adress får aldrig byggas av `Host`-huvudet i drift, för då skriver
  vem som helst sin egen domän i canonical och sitemap. Arkitekten avgör vad som
  händer utan `APP_URL`. Svaret ska stå i en tabell och testas i båda lägena, och
  `appUrl` ska ha **en** ägare som både `api.js` och SEO-koden läser. En andra,
  handskriven kopia av samma regel får inte finnas (2026-09-02, `isPlainObject`).
- **2026-10-14 (FA7)(d) och kaskadspärren, 2026-10-13 (`url()` med en stavning),
  2026-09-07 (`saveEntries as X`):** `tests/tema.test.js` (FA7), `tests/hero.test.js`
  led 3 och `tests/logga.test.js` läser varje `<link>` i `landning.html` och
  `index.html`. En ny `<link rel="canonical">` eller `<script type="application/ld+json">`
  kan fälla dem eller slinka förbi dem. Specen ska säga hur varje befintlig spärr
  ska behandla de nya taggarna, och de nya testerna ska läsa attribut utan hänsyn
  till skiftläge och citatform, med den gemensamma attributläsaren i
  `tests/helpers/tema.js`. Varje ny textspärr ska ha mutationer i minst tre
  stavningar.
- **2026-10-13 (sonden `hero-ekonomi.jpeg` gav 404 av fel orsak):** ett test som
  kräver `404` eller frånvaro av en tagg ska konstrueras så att svaret bara kan
  komma från den regel som prövas.
- **2026-10-17 (`?registrera` stod kvar i adressen):** `/app?aterstall=…` och
  `/app?registrera` ska ha samma indexeringsregel som `/app`, och det ska testas
  med frågesträngen på. Canonical får aldrig innehålla en frågesträng.
- **2026-08-18 och 2026-09-14 (kommandon och antal utan körning):** varje kommando,
  antal och exempelutdata i `ARKITEKTUR.md` och `README.md` (till exempel exakt
  innehåll i `robots.txt` och `sitemap.xml`) ska komma från en körning mot en
  lokal server, med utdatan inklistrad.
- **2026-09-23 (README åldrades när en sträng ändrades):** `README.md` ska ingå
  i sökningen när `<title>` eller beskrivningen byts.
- **2026-09-11, 2026-09-14 och 2026-10-10 (osynliga tecken):** JSON-LD och
  meta-texter får inte innehålla råa U+00A0, U+2013, U+2212 eller U+FEFF. Den
  breda sökningen efter tecken utanför ASCII i strängliteraler körs på de ändrade
  filerna.
- **2026-09-07 (paket startade under granskningen), 2026-10-14 (`git diff HEAD`
  kan inte bli tom), 2026-09-07 (felsökningsutskrifter i `src`):** paketen körs
  ett i taget. Granskaren mäter `sha256sum` över `src` och `tests` före och efter.
  Mutationer körs i en kopia i scratchpad, aldrig i `src/`.
- **2026-09-15 och 2026-10-12 (opålitliga processtester):** varje byggpaket
  redovisas med tre `npm test` i rad, med `ℹ fail` och `EXIT=` inklistrade.

## Arbetspaket

Ordningen är bindande. Ett paket startar först när granskaren har gett ett
skriftligt besked om det föregående.

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Spec för del 11 i `ARKITEKTUR.md`.** Fatta och skriv besluten under "Beslut för arkitekten" nedan. Skriv indexeringstabellen (en rad per sökväg eller grupp av sökvägar som servern svarar på), tabellen för `APP_URL`:s tre lägen, det exakta innehållet i `robots.txt` och `sitemap.xml`, och ordagrann text för varje ny tagg i `<head>` på `/`, `/integritet` och `/app`: canonical, `robots`, Open Graph, Twitter och JSON-LD. Lägg till en rad per påstående i "lovar inget"-tabellen, med den kodrad som visar att det stämmer. Skriv kravlistan för testerna i paket 2–6 med numrerade punkter och mutationer. | arkitekt | `ARKITEKTUR.md` har avsnittet "Del 11: SEO", med alla tabeller ovan. Varje beslut i listan nedan är fattat och har ett skäl. Varje exempelutdata kommer från en körning, och kommandot är inklistrat. Varje mutation i kravlistan ger exakt en träff med `grep -c -F` i den fil den gäller. `appUrl` har en utpekad ägare och en signatur. Ingen domän står i specen utom som exemplet `https://din-doman.se` från del 10. |
| 2 | **Den gemensamma adressregeln och `robots.txt` och `sitemap.xml`.** Flytta eller exportera regeln för den publika basadressen till den ägare spec 1 pekar ut, så att `api.js` och de nya vägarna läser samma funktion. Lägg till `/robots.txt` och `/sitemap.xml` i servern, med innehåll, `Content-Type` och cachehuvuden enligt specen. Skriv testerna enligt kravlistan. | byggare | Båda vägarna svarar enligt specen när `APP_URL` är satt, saknas utanför drift och saknas i drift, och varje läge har ett testfall. Ett testfall skickar ett främmande `Host`-huvud och visar att det inte syns i svaret i drift. `grep -rn "process.env.APP_URL" src` ger bara ägaren. Varje mutation i kravlistan för paketet ger `EXIT=1` med kryssraden inklistrad. `npm test` ger `fail 0` och `EXIT=0` tre gånger i rad. |
| 3 | **Indexeringsregler per sida.** `/app` (även med `?aterstall=…` och `?registrera`) får `noindex` enligt specens mekanism, med meta-tagg och/eller `X-Robots-Tag`. Övriga sökvägar som inte ska indexeras får huvudet enligt indexeringstabellen. `/` och `/integritet` får en canonical utan frågesträng, byggd ur basadressen enligt specen. | byggare | Ett test går igenom varje rad i indexeringstabellen mot en riktig server och kräver det angivna huvudet eller den angivna taggen, eller att de saknas. `/app?aterstall=x` och `/app?registrera` ingår. Canonical prövas i alla tre `APP_URL`-lägen. (FA7), led 3 i `hero.test.js` och `logga.test.js` passerar utan att någon assertion har försvagats. Om en av dem behövde ändras står ändringen först i `ARKITEKTUR.md`. Mutationer och tre gröna `npm test` som i paket 2. |
| 4 | **Open Graph och Twitter-kort på `/` och `/integritet`.** Taggarna läggs in enligt specens ordagranna text. `og:image` pekar på den bild spec 1 valde, som en absolut adress. | byggare | Ett test läser taggarna ur svaret från servern och kräver specens värden, med `og:url` och `og:image` lika med basadressen plus sökvägen i varje `APP_URL`-läge. Bilden som `og:image` pekar på svarar `200` med rätt `Content-Type` från samma server. Testet kräver också att `og:title` och `og:description` är identiska med de texter specen anger, så att de inte glider isär från `<title>` och `meta description`. Mutationer och tre gröna `npm test`. |
| 5 | **JSON-LD på `/`.** `WebApplication` (eller den typ specen valt) med pris 0 SEK, `Organization` och `FAQPage`. FAQPage speglar FAQ-sektionen ordagrant. | byggare | Ett test parsar JSON-LD ur sidan med `JSON.parse` utan fel och kräver specens fält. FAQ-testet kräver att frågorna och svaren i `<details class="fraga">` och i FAQPage är lika många, står i samma ordning och har samma text efter att blanktecken slagits ihop. Mutationen "ändra ett ord i ett FAQ-svar i HTML men inte i JSON-LD" ger `EXIT=1`, och likaså mutationen åt andra hållet och mutationen "ta bort en fråga ur bara den ena". Inga råa osynliga tecken (sökningen inklistrad). Tre gröna `npm test`. |
| 6 | **Title, description och rubriker mot svenska sökord.** Ändra bara den text spec 1 beslutat, ordagrant. | byggare | Den synliga texten och meta-texterna är identiska med specen, vilket `tests/sidor.test.js` eller en ny punkt prövar. Varje ändrad mening har sin rad i "lovar inget"-tabellen. `grep -rn "<gammal text>" README.md ARKITEKTUR.md src tests` är körd före och efter för varje ändrad sträng, och utdatan är inklistrad. Tre gröna `npm test`. |
| 7 | **Slutgranskning av del 11.** Hela kedjan: indexeringstabellen mot en körande server, alla tre `APP_URL`-lägen, FAQ-speglingen, löftena på sidan, och åldrade meningar. | granskare | Beskedet är skrivet, med `sha256sum` före och efter. En lokal server är startad med `APP_URL` satt och utan, och `curl -i` mot `/`, `/app`, `/app?aterstall=x`, `/integritet`, `/robots.txt`, `/sitemap.xml`, `/healthz` och en `/api/`-väg är inklistrad. JSON-LD är prövat med `JSON.parse`. Sökningen efter `Byggaren ska`, `Kvar i`, `inte kör(t\|d\|da)` och `förrän` i del 11 är körd och inklistrad. Nya fel är skrivna i `LARDOMAR.md`. |
| 8 | **README.** Skriv i driftavsnittet att `APP_URL` nu också styr canonical, sitemap och delningskort, vad som händer om den saknas, och hur man lämnar in `https://<domän>/sitemap.xml` i Google Search Console. Läs avsnittet om landningssidan mot de nya texterna. | dokumentator | Varje påstående om vad servern svarar är avgränsat till det som kördes, och körningen är inklistrad. `grep -niE "APP_URL\|robots\|sitemap\|title"` mot `README.md` är körd, och för varje träff står det om den har rättats eller varför den står kvar. |

**Stående regel:** granskaren körs efter varje paket, alltså efter paket 1–6 och
inte bara som paket 7.

## Beslut för arkitekten (paket 1)

1. **Hur de absoluta adresserna kommer in i HTML.** Sidorna serveras i dag som
   statiska filer. Arkitekten väljer mellan att servern sätter in basadressen i
   `landning.html` och `integritet.html` när sidan serveras (med en platshållare
   som aldrig kan nå webbläsaren oersatt) eller någon annan mekanism. Beslutet
   ska ange var platshållaren står, att varje förekomst ersätts och hur
   `Content-Length` räknas. Det ska också ange vad som gäller för befintliga test
   som jämför filen på disk med svaret byte för byte.
2. **När `APP_URL` saknas.** Det finns tre lägen: satt, saknas utanför drift och
   saknas i drift. För vart och ett anger arkitekten vad canonical, `og:url`,
   `og:image`, `sitemap.xml` och raden `Sitemap:` blir. De kan utelämnas, bli
   `http://127.0.0.1:<PORT>` eller något annat. I drift får svaret aldrig bygga på
   `Host`. Arkitekten avgör också om servern ska vägra starta i drift utan
   `APP_URL` eller bara utelämna taggarna, och skriver ett eventuellt startfel som
   en svensk text i feltabellen för start.
3. **Vilka sökvägar som ska indexeras.** Förslaget är att `/` och `/integritet`
   indexeras och att `/app` med alla frågesträngar får `noindex`. Arkitekten avgör
   resten: `/api/*`, `/healthz`, `/core/*`, css, js och `/bilder/*`, och om
   `robots.txt` ska ha `Disallow` för något. `Disallow` på `/app` skulle hindra
   Google från att läsa `noindex`, så arkitekten avgör vilket av dem som gäller
   och skriver skälet.
4. **`og:image`.** Arkitekten avgör om `hero.png` (1920×1080, 16:9) duger som
   delningsbild eller om en annan befintlig bild ska användas. Inga nya beroenden
   får användas, och ingen bild får genereras med ett verktyg som inte finns i
   projektet. Om en ny bild i 1200×630 behövs är det en fråga till användaren,
   inte en gissning. Arkitekten avgör också `og:image:width`, `height` och `alt`,
   och `twitter:card` (`summary_large_image` eller `summary`).
5. **JSON-LD.** Arkitekten avgör typen (`WebApplication` eller
   `SoftwareApplication`), `applicationCategory`, `operatingSystem`, `offers`
   (pris `0`, `priceCurrency` `SEK`) och vad `Organization` får innehålla när det
   inte finns någon domän eller någon organisation med namn och kontakt i
   projektet. `logo` och `url` följer beslut 2. Inget fält får påstå något som
   inte står i appen eller i `integritet.html`. Arkitekten avgör också om FAQPage
   ska genereras ur HTML-texten vid servering eller skrivas för hand med ett
   speglingstest. Bara en av de två formerna får väljas.
6. **Sökord och text.** Arkitekten tar fram de svenska sökord sidan ska rankas på
   (till exempel hushållsbudget, budgetapp gratis, månadsbudget, räkningar) och
   bestämmer vilka av dem som står i `<title>`, `meta description`, `<h1>` och
   rubrikerna. Varje formulering ska stämma med appen. "Påminnelse" får bara
   användas om appen faktiskt påminner (räkningarnas förfallodag visas i appen,
   men inget skickas ut). Längden ska anges i tecken, och kommandot som räknar
   den ska vara inklistrat.
7. **Cache och huvuden.** Arkitekten avgör `Cache-Control` för `robots.txt`,
   `sitemap.xml` och HTML-sidorna, om `lastmod` ska stå i sitemap (och i så fall
   varifrån det kommer, eftersom klockan bara läses i `todayIso()`), och om
   `X-Robots-Tag` används utöver meta-taggen.
8. **Befintliga spärrar.** För (FA7), led 3 i `hero.test.js`, `logga.test.js` och
   `tests/sidor.test.js` anger arkitekten om de nya `<link>`- och
   `<script>`-taggarna redan är tillåtna eller om spärren ska utvidgas, och i så
   fall med vilka mutationer.

## Risker

- **Ingen agent kan se hur Google läser sidan.** Strukturerad data och
  delningskort går att pröva lokalt med `JSON.parse` och med att läsa taggarna,
  men inte med Googles verktyg, eftersom sidan inte är publicerad på en domän.
  Användaren ska därför efter driftsättningen pröva `/` i Googles test för
  utökade resultat och lämna in `sitemap.xml` i Search Console. Det står som en
  egen punkt i README (paket 8). "SEO 100 %" kan inte bevisas av projektet, bara
  att varje kontroll i specen passerar.
- **Fel basadress i drift.** Om `APP_URL` saknas eller är fel pekar canonical och
  sitemap på fel domän, och Google kan indexera fel adress eller ingen alls. Det
  märks på testerna för de tre lägena i paket 2 och 3, och på granskarens
  `curl` i paket 7.
- **`Host`-injektion.** Om reservvägen i `appUrl` (`req.headers.host`) används
  för SEO-taggarna i drift kan en främmande domän hamna i canonical. Det märks på
  testfallet med ett främmande `Host` i paket 2.
- **Befintliga test faller när `<head>` växer.** (FA7), `logga.test.js` och led 3
  läser `<link>`, och testerna som jämför filen med svaret byte för byte kan falla
  om servern sätter in basadressen. Det märks direkt i paket 3. Ett test som
  faller rättas genom att `ARKITEKTUR.md` ändras först, aldrig genom att en
  assertion bara försvagas.
- **FAQ och JSON-LD glider isär.** Det märks bara om speglingstestet i paket 5
  finns och dess mutationer fälls.
- **Sidan lovar mer än appen gör.** Det är lockande att stoppa in sökord som
  "påminnelser", "delat hushåll" eller "bank". Det märks på raden i
  "lovar inget"-tabellen som ska finnas för varje ny mening (paket 1 och 6).
- **Ospårade och ändrade filer utanför del 11** (`package.json`,
  `hemochekonomi-gratis-konto.patch`). En `git diff HEAD` kommer att visa dem.
  Granskaren jämför därför `sha256sum`, och ingen agent kör `git checkout --` mot
  dem.
