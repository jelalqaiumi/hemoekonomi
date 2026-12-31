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

---

# Del 12: ny footer

Mål: de publika sidorna (`/`, `/integritet` och de nya sidorna) får en gemensam,
ny sidfot i appens mörka färger, och sidorna Cookies, Användarvillkor,
Tillgänglighet, Kontakt och Vanliga frågor byggs. Om projektet byggdes i paket 4
och tas bort i paket 7 (användarens beslut 2026-11-20). `/app` får ingen ny sidfot.

**Användarens beslut (2026-11-19), bindande:** mörk gradient i marinblått ur
`tema.css`-tokens och ingen bild. Vit logga (`hem-ekonomi-logga-vit.svg`) i stor
storlek. Ingressen "Koll på hemmets fasta utgifter och prenumerationer – på ett
ställe." En vit, rundad knapp "Skapa konto gratis" som pekar på
`/app?registrera`. Inga sociala ikoner. Tre länkkolumner (HEM OCH EKONOMI, HJÄLP,
JURIDISKT) med de länkar uppdraget räknar upp, utan "Räknare". En tunn
halvgenomskinlig linje. Länken "Om kakor" öppnar en ruta som säger att
bara en nödvändig inloggningskaka används. Rubriken "Om tjänsten" följs av de två
finstilta styckena ordagrant, och sist kommer raden med upphovsrätt och årtal,
där årtalet hämtas automatiskt. Sidfoten får **inte** innehålla
organisationsnummer, "AB", adress, text om tillstånd, Finansinspektionen eller
tillsyn, appbutiksknappar, landsväljare, betyg, recensioner eller medialoggor.
(Förbudet gäller sidfoten. Recensioner i hero: se "Recensioner (2026-12-31)" sist i filen.)
Inget annat på sidorna ändras.

**Användarens beslut (2026-11-20), bindande** (se `ARKITEKTUR.md` del 12,
"Tillägg 2026-11-20"):

- Upphovspersonens namn tas bort överallt i projektet. Sidfotens sista rad blir
  "© <år> Hem och Ekonomi · Alla rättigheter förbehållna."
- Den nya sidan `/kontakt` lovar svar inom en arbetsdag, och sidfotens länk
  Kontakt går dit.
- Den nya sidan `/vanliga-fragor` visar startsidans frågor och svar, och sidfotens
  länk Vanliga frågor går dit.
- Användarvillkoren lovar därför svar inom en arbetsdag i stället för "ingen
  support".
- Sidan Om projektet tas bort helt: filen, routen, sitemap-raden och länken i
  sidfoten. Kolumnen Hem och Ekonomi får länkarna Funktioner och Priser. `/om` ger
  `404`, och ingen publik sida länkar dit.

**Nuläge, kontrollerat av projektledaren 2026-11-19 (arkitekten kör om
kontrollerna):**

- Två publika HTML-filer finns: `src/web/landning.html` och
  `src/web/integritet.html`. Båda laddar exakt `/tema.css` och `/landning.css`,
  och båda har ett SEO-block mellan `<!-- seo:start -->` och `<!-- seo:end -->`.
  Sidfötterna i dem är olika: `landning.html` har loggan, en
  `<nav class="sidfot-lankar">` och raden `&#169; 2026 Hem och Ekonomi. Gratis
  att använda.`, och `integritet.html` har bara en rad med en länk till
  startsidan. Årtalet står hårdkodat i båda.
- `landning.html` har ankarna `#funktioner`, `#sa-fungerar-det`, `#priser` och
  `#faq`. Sidfotens länkar på andra sidor än `/` måste alltså skrivas `/#…`.
- `src/server/seo.js`: `INDEXED_PATHS = ['/', '/integritet']`, och samma lista
  styr `sitemap.xml`. `renderPage` kastar `RangeError` om platshållaren
  `{{BASE_URL}}` står utanför SEO-blocket, och när basadressen är `null` tas hela
  blocket bort. Ett årtal i sidfoten ligger utanför blocket och kan därför inte
  läggas in med dagens platshållarregel.
- `src/server/server.js` `STATIC_ROUTES` har sidorna `/`, `/app` och
  `/integritet`. Varje sökväg i `INDEXED_PATHS` går genom `renderPage`.
- Avsnittet Kakor i `integritet.html` säger att bara en nödvändig kaka används
  och "Inga kakor för statistik eller reklam används". Sidan säger också "Du kan
  ta bort kontot och allt innehåll under Mitt konto."
- Avsnittet `#priser` i `landning.html` visar bara "Gratis att använda" och
  `0 kr`. Där står inga exempelpriser (se öppen fråga 1).
- `landning.html` har ett `<script type="application/ld+json">` men inget
  körbart skript. Rutan Om kakor måste därför öppnas utan
  JavaScript.

## Lärdomar som gäller här

- **2026-10-12 och 2026-09-07 (sidan lovar det appen inte gör):** varje mening i
  sidfoten och på de fyra nya sidorna ska ha en rad i tabellen "lovar inget", med
  den kodrad eller körning som visar att den stämmer. Det gäller till exempel
  "fasta utgifter och prenumerationer", "räkningar", "bara en nödvändig
  inloggningskaka", vad villkoren lovar och vad tillgänglighetssidan påstår.
  Tillgänglighetssidan får bara nämna det som har prövats, till exempel
  kontrasttabellen i `tests/tema.test.js` och att sidan fungerar utan
  JavaScript. Den får inte påstå att sidan "uppfyller WCAG".
- **2026-08-23 (två facit i samma fil) och 2026-09-02 (en andra handskriven
  kopia):** sidfoten kommer att finnas i sex HTML-filer. Arkitekten avgör om den
  skrivs en gång och sätts in av servern, eller skrivs för hand i varje fil med
  ett test som kräver att alla kopior är byte för byte lika. Handskrivna kopior
  utan ett sådant test är ett fel.
- **2026-11-18 (renderPage-spärrens delvillkor) och CLAUDE.md (klockan läses på
  ett ställe):** årtalet får bara komma från `todayIso()` i `src/core/dates.js`,
  och funktionen som sätter in det tar emot året som parameter. Varje ny
  platshållare eller ny regel i `renderPage` ska ha ett indata per led där bara
  det ledet är brutet, både före och efter blocket och med och utan basadress.
- **2026-10-14 och 2026-10-13 (kaskadspärren, (FA7)(d), grönt och `url()` med en
  stavning):** sidfotens stil hamnar i `landning.css`, som omfattas av
  kaskadspärren i `tests/hero.test.js`, spärren mot hexkoder och grönt i
  `tests/tema.test.js` och den låsta listan över stilmallar i (FA7). Specen ska
  säga för varje spärr om den nya CSS:en redan är tillåten eller om spärren
  utvidgas, och i så fall med mutationer i minst tre stavningar. Gradienten får
  bara använda `var(--…)`, och inga hexkoder får stå utanför `tema.css`.
- **2026-10-14 (FA4) (en fast fillista släpper igenom en ny fil):** de nya
  HTML-filerna ska omfattas av spärrarna genom samma rekursiva urval som andra
  spärrar använder, inte genom att läggas till i en lista med filnamn.
- **2026-10-14 (logga: det dolda namnet kan tas bort utan att något test
  faller):** (L2) kräver att `<span class="markesnamn">Hem och Ekonomi</span>`
  står två gånger i `landning.html`, varav en gång i sidfoten. Den nya sidfoten
  ska behålla elementet, och (L2) ska utökas till de nya sidorna.
- **2026-10-11 (#report-error tappade klass och role utan att något test föll):**
  varje nytt element i sidfoten och i rutan Om kakor ska
  asserteras med hela sin öppnande tagg, med klass, id och attribut som påverkar
  tillgänglighet (`popover`, `aria-*`, `role`).
- **2026-10-14 (kontrast och färger i mörkt läge):** varje nytt par av text och
  bakgrund i sidfoten, i både ljust och mörkt läge, ska ha en rad i
  `CONTRAST_ROWS` med minst 4,5:1. Den vita knappens text mot vitt ingår.
- **2026-09-11, 2026-09-14 och 2026-10-10 (osynliga tecken):** ingressen
  innehåller ett tankstreck (U+2013), och raden med © innehåller `·` och `©`. I
  HTML-texten är de typografi. I ett test eller en spec som jämför strängen
  skrivs de som escape (`–`, `·`, `©`). Den breda sökningen efter
  tecken utanför ASCII körs på varje ändrad fil.
- **2026-11-17 och 2026-11-18 (antal och radnummer i specen åldras):** specen
  skriver inga antal i löptext ("sex sidor", "fyra länkar") när uppräkningen står
  intill. Radnummer anges som sökbara ankare, inte som tal.
- **2026-09-23 (README åldrades):** `README.md` ingår i sökningen när en
  användarvänd sträng byts, till exempel den gamla raden `Gratis att använda.` i
  sidfoten.
- **2026-10-10 (val som byggaren låste i test utan att specen avgjort dem):**
  hittar en byggare ett fall som specen inte avgör lämnas paketet tillbaka till
  arkitekten innan något test skrivs.
- **2026-11-18 (npm test utan tidsgräns):** varje körning har en yttre
  tidsgräns (`timeout 900 npm test`). Tre gröna körningar i rad redovisas med
  `ℹ fail` och `EXIT=` inklistrade.
- **2026-09-07 (paket startade under granskningen):** ett paket startar först
  när granskaren har gett ett skriftligt besked om det föregående. Granskaren
  mäter `sha256sum` över `src` och `tests` före och efter.

## Arbetspaket

Ordningen är bindande. **Paket 2, 3 och 4 får inte påbörjas förrän paket 1 har
skrivit deras del i `ARKITEKTUR.md`**, eftersom de ändrar kontrakt som redan är
bindande: `renderPage` och SEO-spärren (paket 2), `landning.css` under
kaskadspärren, (L2), (FA7) och `CONTRAST_ROWS` (paket 3), och `INDEXED_PATHS`,
`sitemap.xml`, `STATIC_ROUTES` och SEO-testerna (paket 4). Mellan paket 1 och 2
ska användaren besvara de öppna frågorna nedan och läsa texterna till de nya
sidorna.

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Spec för del 12 i `ARKITEKTUR.md`.** Fatta och skriv besluten i "Beslut för arkitekten (del 12)" nedan. Skriv sidfotens uppmärkning ordagrant, med länkar, rutan Om kakor och platshållaren för årtalet. Skriv ordagrann text för `/om`, `/cookies`, `/villkor` och `/tillganglighet` (eller de adresser arkitekten väljer), inklusive `<title>`, `meta description` och SEO-block. Lägg till en rad i tabellen "lovar inget" för varje mening i sidfoten och på de nya sidorna, med belägg. Lägg till rader i indexeringstabellen och i `CONTRAST_ROWS`. Skriv kravlistan för testerna i paket 2–4, med numrerade punkter och mutationer. | arkitekt | `ARKITEKTUR.md` har avsnittet "Del 12: ny footer" där varje beslut nedan har ett skäl. För varje befintlig spärr står om den ändras och hur: (SEO7), `renderPage`, kaskadspärren led 1–3, (FA2)–(FA8), (L2) och sitemap-testerna. Varje mutation i kravlistan ger exakt en träff med `grep -c -F` i den fil den gäller. Inget i sidfoten eller på de nya sidorna tillhör listan över det som inte får finnas. Varje påstående om en körning har kommandot och utdatan inklistrade. Den breda sökningen efter tecken utanför ASCII över det nya avsnittet är inklistrad. |
| 2 | **Årtalet i sidfoten.** Bygg mekanismen för att sätta in årtalet när sidan serveras, enligt spec 1. Året kommer från `todayIso()`, och funktionen som sätter in det tar emot året som parameter. Inget annat på sidorna ändras än. | byggare | Ett test med ett injicerat datum (till exempel `2031-01-01`) kräver året `2031` i svaret, och ett test kräver att platshållaren aldrig når webbläsaren oersatt, både med basadress och utan. Varje led i den nya eller ändrade spärren har ett indata där bara det ledet är brutet. `grep -rn "new Date\|Date.now" src` visar ingen ny klockläsning utanför `todayIso()`. Varje mutation i paketets kravlista ger `EXIT=1` med kryssraden inklistrad. `timeout 900 npm test` ger `fail 0` och `EXIT=0` tre gånger i rad. |
| 3 | **Den nya sidfoten på `/` och `/integritet`.** Byt sidfoten mot specens uppmärkning och lägg till stilen i `landning.css` enligt specen: gradient i tokens, tre kolumner, avdelaren, rutan Om kakor utan JavaScript, och responsivitet för surfplatta och mobil. Ändra inget annat i sidorna. | byggare | Testerna enligt kravlistan kräver sidfoten ordagrant i båda filerna, och om specen valt handskrivna kopior kräver ett test att de är identiska. Testerna kräver också länkarna och deras mål, rutans uppmärkning, att rutan nämner exakt den kaka som `cookieHeader` i `src/server/auth.js` sätter, och att inget i listan över förbjudet innehåll finns. Kontrasttabellen täcker varje nytt par i ljust och mörkt läge. Kaskadspärren, (FA2)–(FA8) och (L2) passerar, och varje assertion som ändrats har ändrats i `ARKITEKTUR.md` först. En jämförelse med filerna före paketet visar att inget i `landning.html` och `integritet.html` har ändrats utanför sidfoten och det spec 1 uttryckligen pekar ut. Mutationer och tre gröna `npm test`. |
| 4 | **De nya sidorna.** Skapa HTML-filerna för Om projektet, Cookies, Användarvillkor och Tillgänglighet med specens text och sidfot. Lägg till dem i `STATIC_ROUTES` och i `INDEXED_PATHS`, och därmed i `sitemap.xml`, med SEO-block enligt specen. | byggare | En riktig server svarar `200` med rätt `Content-Type` på varje ny sökväg, med canonical i varje `APP_URL`-läge. `sitemap.xml` innehåller exakt sökvägarna i specens lista. Varje sidas text är identisk med specen, och sidfoten är densamma som i paket 3. Ett test, inte en genomläsning, visar att varje länk i sidfoten pekar på en sökväg som svarar `200` eller på ett ankare som finns i `landning.html`. (FA7), led 3 och (L2) prövar också de nya filerna, eftersom de väljs med samma rekursiva sökning och inte med en fast lista. Mutationer och tre gröna `npm test`. |
| 5 | **Slutgranskning av del 12.** Hela kedjan: sidfoten på varje publik sida och inte på `/app`, årtalet, varje länk, rutan Om kakor, de nya sidornas text mot appen och mot `integritet.html`, kontrasten och åldrade meningar. | granskare | Beskedet är skrivet, med `sha256sum` före och efter. En lokal server är startad, och `curl -i` mot varje publik sida, `/app`, `/sitemap.xml` och varje länkmål i sidfoten är inklistrad. Sökningen efter förbjudet innehåll (`organisationsnummer`, `AB`, `Finansinspektionen`, `tillsyn`, `App Store`, `Google Play`) över `src/web` är inklistrad. Sökningen efter åldrade markörer i del 12 är körd och inklistrad. Nya fel står i `LARDOMAR.md`. Har ingen agent kunnat se responsiviteten i en webbläsare står det uttryckligen i beskedet. |
| 6 | **README.** Uppdatera avsnitten om landningssidan, sidorna som servern svarar på och sitemap, med de nya sidorna och sidfoten. | dokumentator | `grep -rn "Gratis att använda\.\|/integritet\|sitemap" README.md` är körd före och efter, och för varje träff står om den har rättats eller varför den står kvar. Varje påstående om vad servern svarar är avgränsat till det som kördes, och körningen är inklistrad. |
| 7 | **Användarens beslut 2026-11-20.** Bygg "Tillägg 2026-11-20" i `ARKITEKTUR.md` del 12. Det gäller sex saker: upphovspersonens namn tas bort ur varje fil, sidan Om projektet tas bort, sidorna `/kontakt` och `/vanliga-fragor` tillkommer, sidfotens nya länkar, den omskrivna meningen i `/villkor`, och testerna (FOT16) till (FOT20). Paket 7 byggs och granskas före slutgranskningen (paket 5) och README (paket 6). | byggare | En sökning efter upphovspersonens namn, utan hänsyn till skiftläge, över projektet ger noll träffar. Sökningen redovisas utan att namnet skrivs ut. `/om` ger `404`, och ingen publik sida länkar dit. `/kontakt` och `/vanliga-fragor` svarar `200` med canonical i varje `APP_URL`-läge och står i `sitemap.xml`. Varje mutation i paketets kravlista ger `EXIT=1` med kryssraden inklistrad. `timeout 900 npm test` ger `fail 0` och `EXIT=0` tre gånger i rad. Granskarens skriftliga besked finns innan paket 5 startar. |

**Stående regel:** granskaren körs efter varje paket, alltså efter paket 1–4 och
inte bara som paket 5.

## Beslut för arkitekten (del 12)

1. **En sidfot eller sex kopior.** Arkitekten avgör om servern sätter in en
   gemensam sidfot, till exempel med en ny platshållare som `renderPage` eller en
   funktion bredvid den ersätter, eller om sidfoten skrivs för hand i varje
   HTML-fil med ett test som kräver identiska kopior. Beslutet ska ange hur
   `/#…`-ankarna hanteras på `/` och på de andra sidorna, och hur
   `Content-Length` räknas.
2. **Årtalet.** Arkitekten avgör var året sätts in. Förslaget är att servern läser
   `todayIso()` en gång per svar och skickar året som parameter till den funktion
   som renderar sidan. Arkitekten avgör om platshållaren får stå utanför
   SEO-blocket, och hur `renderPage`-spärren i så fall ändras. Den ska fortfarande
   garantera att ingen platshållare når webbläsaren oersatt, även när
   basadressen är `null`.
3. **Rutan Om kakor.** Arkitekten väljer hur rutan öppnas och
   stängs utan JavaScript, till exempel med `popover` och `popovertarget` eller
   med `<details>`. Arkitekten bestämmer också hur rutan beter sig i webbläsare
   utan stöd, och om länken då ska peka på `/cookies` som reserv. Texten anger
   kakans namn och syfte, och båda ska stämma med `cookieHeader` i
   `src/server/auth.js` och med avsnittet Kakor i `integritet.html`.
4. **Adresser och SEO för de nya sidorna.** Arkitekten fastställer adresserna
   (förslag `/om`, `/cookies`, `/villkor` och `/tillganglighet`), om sidorna
   indexeras och om de får Open Graph som `/integritet` eller bara canonical.
   Arkitekten kontrollerar också att ingen ny adress krockar med `/core/`,
   `/bilder/` eller `/api/`.
5. **Texten på de nya sidorna.** Arkitekten skriver texten ordagrant, kort och
   ärligt. Om projektet beskriver ett portfolioprojekt. Cookies upprepar
   integritetspolicyns avsnitt Kakor utan att säga emot det. Användarvillkor
   lovar ingen tillgänglighet och inget skadestånd (svar inom en arbetsdag sedan
   användarens beslut 2026-11-20), och säger att
   tjänsten är gratis och kan upphöra. Tillgänglighet säger vad som är prövat och
   vad som inte är det, och hur man rapporterar brister
   (`info@hemochekonomi.se`). Varje mening får en rad i tabellen "lovar inget".
6. **Sidfotens stil och spärrarna.** Arkitekten anger vilka tokens gradienten
   och texten använder, och om nya tokens behövs i `tema.css`. Nya tokens ska ha
   kontrastrader i båda lägena. Arkitekten avgör om sidfoten ser likadan ut i
   ljust och mörkt läge. För kaskadspärren anger arkitekten om sidfotens nya
   regler ligger utanför `HERO_SELECTORS`. För (FA7) anger arkitekten om de nya
   HTML-filerna omfattas av den låsta listan `['/tema.css', '/landning.css']`.
7. **Brytpunkter.** Arkitekten anger brytpunkterna för surfplatta och mobil
   utifrån de brytpunkter `landning.css` redan använder, och vad testerna kan och
   inte kan pröva av layouten.
8. **Det gamla innehållet i sidfoten.** Länktexterna `Pris` och `FAQ` och raden
   `Gratis att använda.` försvinner. Arkitekten söker upp varje test och
   specavsnitt som citerar dem och skriver om det, eller anger varför det står
   kvar.

## Öppna frågor till användaren (besvaras efter paket 1, före paket 2)

1. **"Priserna på sidan är exempel i ett portfolioprojekt."** Startsidan visar i
   dag bara priset 0 kr och "Gratis att använda", alltså inga exempelpriser. Ska
   meningen stå kvar ordagrant, skrivas om (till exempel "Hem och Ekonomi är
   gratis. Ingen betalning dras.") eller strykas? Projektets regel är att sidan
   inte får påstå något som inte stämmer.
2. **Texterna på de nya sidorna.** Användarvillkor, tillgänglighetstext och
   Om projektet skrivs av arkitekten utan att en jurist har läst dem. Användaren
   ska läsa och godkänna dem innan de byggs.
3. **Länkens namn.** Besvarad 2026-11-19: länken heter "Om kakor"
   (`ARKITEKTUR.md` del 12, användarens beslut 2).
4. **"prenumerationer" i ingressen.** Appen har återkommande poster och
   räkningar, men ingen särskild funktion för prenumerationer. Arkitekten
   prövar ordet mot appen i paket 1. Om belägget saknas avgör användaren om
   ordet står kvar.

## Risker

- **Sidfoten lovar mer än appen gör.** "Fasta utgifter och prenumerationer" och
  "Priserna på sidan är exempel" är användarens ordagranna texter, men appen är
  en månadsbudget och visar bara priset 0 kr. Det märks i paket 1 när raderna i
  tabellen "lovar inget" ska skrivas. Om belägg saknas går frågan till användaren
  (öppna frågor 1 och 4) i stället för att texten skrivs om i tysthet.
- **Sex kopior av sidfoten glider isär.** Det märks bara om spec 1 väljer en
  mekanism med ett test som jämför kopiorna, och om mutationen "ändra en länk i
  en fil" fälls.
- **Årtalet bryter mot klockregeln eller mot `renderPage`-spärren.** En
  platshållare utanför SEO-blocket kastar `RangeError` i dag. Det märks direkt i
  paket 2. Spärren får inte försvagas utan att det står i `ARKITEKTUR.md` först.
- **Befintliga spärrar faller eller slinker förbi.** Kaskadspärren, (FA7) och
  (L2) läser `landning.html` och `landning.css`. Nya filer som väljs ut
  med en fast lista kan hamna utanför spärrarna (2026-10-14, (FA4)). Det märks i
  paket 3 och 4 med mutationen "lägg till en ny fil med förbjudet innehåll".
- **Responsiviteten går inte att se.** Testerna kan läsa CSS-regler men inte
  rendera dem. Om ingen agent kan öppna en webbläsare ska användaren titta på
  sidfoten på mobil, surfplatta och dator efter paket 3. Granskaren skriver det
  uttryckligen i beskedet.
- **`popover` saknas i äldre webbläsare.** Då öppnas inte rutan. Det märks inte i
  testerna, och därför ska spec 1 bestämma en reserv.
- **Juridisk text skrivs av en agent.** Användarvillkor och tillgänglighetstext
  har inte granskats av en jurist. Ingen test kan upptäcka den risken, och därför
  läser användaren texterna efter paket 1 (öppen fråga 2).

---

# Del 13: kategorier med ikon och färg, egna poster, kvittoskanning, procent, diagram, räknare och färgglad design

Mål (användarens uppdrag 2026-11-20): bygg vidare på den befintliga appen, inte
om från början, i åtta delsteg i användarens ordning: (1) kategorier med namn,
typ (inkomst, fast kostnad, rörlig utgift), ikon och färg; (2) "+ Lägg till
annan" med ruta, kort, ändra och ta bort; (3) kvittoskanning med OCR i
webbläsaren och bekräftelseruta; (4) procent spenderat och sparat för vald
månad; (5) ringdiagram, stapeldiagram och sammanfattning; (6) en publik sida
Räknare för avbetalning och lån; (7) färgglad design i mörkt tema; (8) databas
och API för allt detta, med ägarkontroll. Klart när allt fungerar, befintliga
funktioner fungerar som innan, alla tester går igenom och en lista över ändrade
och nya filer samt instruktioner för att testa kvittoskanning och räknare finns.

**Tillägg efter användarens svar 2026-11-22:** delsteg 1 omfattar också
kategoriinställningar (dölja standardkategorier, byta deras namn, ikon och färg,
och ta bort egna kategorier med ett val av var posterna flyttas). Räkning och fast
kostnad blir en och samma post (se "Användarens svar 2026-11-22" nedan).

**Del 13 startar först när del 12 är slutgranskad, README uppdaterad och
committad**, och först när användaren har besvarat de öppna frågorna nedan.
Flera av dem avgör datamodellen och får inte gissas. Del 12 är committad
(`6e57899`), och planen och svaren från 2026-11-20 är committade (`99a435f`).
Paket 1 pågår: arkitekten skriver grundspecen, och svaren 2026-11-22 besvarar
arkitektens frågor från paket 1.

**Nuläge, kontrollerat av projektledaren 2026-11-20 (arkitekten kör om
kontrollerna; radnumren gäller arbetsträdet den dagen och anges som ankare i
specen):**

- **Frontend.** En enda appsida, `/app` (`src/server/server.js` rad 42 →
  `src/web/index.html`), med ren JavaScript som ES-modul utan ramverk och utan
  byggsteg (`index.html` rad 398, `app.js` rad 1–13 importerar `/core/*.js`;
  `ARKITEKTUR.md` "Teknikval" rad 231–232). Vyerna är `#login-view`,
  `#month-view`, `#overview-view` och `#account-view` (`index.html` rad 18, 48,
  321, 363). Stilen ligger i `tema.css` och `style.css` (`index.html` rad 8–9).
- **"+ Lägg till annan" finns inte.** En sökning efter `Lägg till annan` och
  `annan` i `src/web/*.html` och `src/web/*.js` ger ingen träff i appen. Det som
  finns är `+ Ny inkomst`, `+ Ny utgift` och `+ Nytt sparande` (`index.html` rad
  160, 167, 174), som öppnar ett gemensamt formulär `#item-form` (rad 93–155) via
  `openForm` (`app.js` rad 1087), samt `+ Ny räkning` (rad 182), `+ Sätt tak`
  (rad 222) och `+ Nytt sparmål` (rad 246). Posterna kan redan ändras och tas
  bort, och en återkommande post frågar "Bara <månad>" eller "Från och med
  <månad>" (`app.js` rad 440–493).
- **Kategorier.** En fast lista med sex nycklar, `housing`, `subscription`,
  `insurance`, `transport`, `loan` och `other`, med svenska etiketter
  (`src/core/entry.js` rad 13–24). Samma lista gäller inkomster, utgifter och
  sparande (`src/core/item.js` rad 53 anropar `checkCategory`). Kategorier har
  ingen ikon, ingen färg och kan inte skapas av användaren. Databasen lagrar
  `category TEXT NOT NULL` utan `CHECK` (`src/server/db.js` rad 92, 110, 134),
  och budgettaket är unikt per `(user_id, month, category)` (rad 137).
- **Typ.** `kind` är `income`, `expense` eller `saving` (`item.js` rad 17,
  `db.js` rad 89 och 107). Fast och rörlig utgift skiljs inte åt. Det som liknar
  "fast" är en återkommande mall (`templates`, `db.js` rad 85–99), och det som
  liknar "rörlig" är en engångspost med datum och kommentar (`month_items`, rad
  103–114). Räkningar (`bills`, rad 140–151) är en tredje, separat sak.
- **Frekvens.** `monthly`, `quarterly`, `semiannual` och `yearly`
  (`entry.js` rad 4). "En gång" motsvarar `month_items`. En kvartalspost räknas
  i dag bara i den månad den dras, inte utslagen per månad
  (`src/server/months.js` rad 86–90).
- **Belopp.** `amount_ore > 0` i varje tabell (`db.js` rad 91, 109, 135, 144).
  Uppdraget kräver att 0 kr godtas.
- **Tabeller.** `schema_version`, `users`, `login_attempts`, `password_resets`,
  `sessions`, `templates`, `month_items`, `overrides`, `budgets`, `bills`,
  `goals`, `goal_deposits` (`db.js` rad 29–169). Schemaversionen är 2, och
  `migrate` kör bara `CREATE TABLE IF NOT EXISTS` och skriver versionsnumret
  (`db.js` rad 7 och 260–268). Det finns alltså ingen väg att ändra en befintlig
  tabell (ny kolumn, ändrad `CHECK`) i en databas som redan har data, varken i
  Neon eller i PGlite.
- **API-vägar** (`src/server/api.js` rad 56–87, styrning rad 219–469):
  `/api/auth/registrera`, `logga-in`, `logga-ut`, `glomt-losenord`,
  `nytt-losenord`; `/api/mig` (GET, DELETE) och `/api/mig/export`;
  `/api/manad/<månad>` (GET, POST); `/api/poster/<id>` (PUT, DELETE) och
  `/api/poster/<id>/manad/<månad>` (PUT); `/api/mallar/<månad>` (POST) och
  `/api/mallar/<serie>/<månad>` (PUT, DELETE); `/api/budget/<månad>` (PUT) och
  `/api/budget/<månad>/<kategori>` (DELETE); `/api/rakningar` och
  `/api/rakningar/<…>`; `/api/sparmal` och `/api/sparmal/<…>`;
  `/api/oversikt/<månad>` (GET, tolv månader, rad 62) och
  `/api/rapport/<månad>/<N>` med `/csv`. Ägarskap är per användare: varje
  datatabell har `user_id … ON DELETE CASCADE`. **Hushåll finns inte**: ingen
  tabell, ingen kod (sökningen efter `household`, `hushall` och `hushåll` i
  `src` ger bara texter på de publika sidorna).
- **Diagram.** Egna SVG-diagram utan bibliotek: liggande staplar per kategori
  (`renderChart`, `app.js` rad 556) och översiktens staplar per månad
  (`renderOverviewChart`, rad 1472). Rapportkortet har ett eget diagram
  (`index.html` rad 297).
- **Ikoner.** Inline-SVG, inget ikonbibliotek, med skälet att projektet har noll
  beroenden för gränssnittet (`ARKITEKTUR.md` rad 9079–9081). Typsnitt och
  resurser hämtas aldrig från tredje part (rad 9083–9086).
- **Färger.** Ljust och mörkt läge via `prefers-color-scheme` i `tema.css`. Del 9
  tog bort allt grönt på användarens beslut 2026-10-14 (`ARKITEKTUR.md` rad
  8976 och 16043), och "Regeln för grönt (bindande)" (rad 16189) prövas av
  (FA1)–(FA8) i `tests/tema.test.js`.
- **Beroenden.** Två, `pg` och `@electric-sql/pglite` (`ARKITEKTUR.md` rad 266,
  `CLAUDE.md`). Servern levererar bara `STATIC_ROUTES`, `/core/*.js` och
  `/bilder/*.png|svg` (`server.js` rad 40–63 och 97–121): ingen `wasm`, ingen
  worker och ingen språkdata.
- **Säkerhetshuvuden.** `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy` och i drift `Strict-Transport-Security`. **Ingen
  Content-Security-Policy finns** (`server.js` rad 189–196).
- **Publika sidor** går genom `renderPage` och `INDEXED_PATHS`
  (`server.js` rad 140–146). Räknaren ska fungera utan inloggning, men `/app`
  visar inloggningen först. Sidfoten i del 12 utesluter uttryckligen en länk
  "Räknare" (del 12 ovan, användarens beslut 2026-11-19).
- **Planer.** Mitt konto säger "Hem och Ekonomi är gratis, och alla funktioner
  ingår." (`index.html` rad 374). Planer togs bort i del 10.
- **Integritet.** `integritet.html` nämner Render, Neon och Resend (rad 79) men
  inget om bilder eller OCR.

## Lärdomar som gäller här

- **CLAUDE.md och 2026-08-18 (nytt beroende):** Tesseract.js, Chart.js och
  Lucide får inte installeras förrän användaren har godkänt dem och varje
  beroende har en egen rad i teknikvalstabellen i `ARKITEKTUR.md`. Del 4:s beslut
  om inline-SVG och inga externa förfrågningar (`ARKITEKTUR.md` rad 9079–9086)
  gäller tills användaren säger annat.
- **2026-09-02 (exakthet utan körning) och 2026-08-23 (flyttalsgränser):**
  räknarens annuitet och effektiva ränta räknas med flyttal och iteration.
  Specen får inte kalla dem "exakta" utan en körning mot ett känt räkneexempel,
  och avrundningen till hela kronor och öre ska stå som en regel. Belopp som
  sparas i budgeten är heltal öre, som allt annat i projektet.
- **2026-09-22 (rundgång mellan formaterare och tolk):** kvittotolken ska godta
  det `formatSek` själv visar, till exempel `1 234,50 kr` med hårt blanksteg, och
  det ska finnas ett rundgångstest.
- **2026-08-18 (namnlängd i tecken) och 2026-08-23 (stora indata):** "max 40
  tecken" mäts med `[...text].length` efter en snabb gräns på kodenheter, med ett
  testfall med emoji och ett med minst 1 000 000 tecken. OCR-texten är indata
  från användaren och ska ha en övre gräns innan den tolkas. Detsamma gäller
  kategoriernas visningsnamn och räkningens anteckning för OCR-nummer eller
  bankgiro.
- **2026-08-18 (validering i två vägar):** varje fält i rutan, i
  kvittobekräftelsen, i kategoriinställningarna, i räkningsfälten och i räknaren
  valideras i `src/core/` och prövas både som sträng från formuläret och som tal
  från kod, med samma felmeddelande.
- **CLAUDE.md (klockan på ett ställe) och 2026-09-22 (klockan i tester):**
  kvittots förvalda datum, "förra månaden", räknarens slutmånad och om en räkning
  är förfallen tar emot dagens datum som parameter. Inget test får bli rött vid
  midnatt.
- **2026-09-02 (en andra kopia av ett begrepp) och 2026-08-23 (två facit):**
  kategorins namn, typ, ikon och färg får exakt en ägare i `src/core/`. Listor,
  diagram, legend, budget, rapport, CSV och kvittoregler läser samma ägare. Med
  användarens inställningar (svar 2026-11-22, punkt 4) betyder det en funktion som
  slår ihop standardlistan med inställningarna, och ingen plats som läser
  visningsnamnet på egen hand. På samma sätt får en räknings belopp bara finnas
  på ett ställe (svar 5).
- **2026-09-07 (läs-ändra-skriv i två steg) och 2026-09-22 (404 efter
  borttagning):** "nästa lediga färg", "kom ihåg butik → kategori", "ta bort
  kategori som används" (flytt av posterna och borttagning i samma steg) och
  "Markera som betald" är läs-ändra-skriv och görs i en transaktion. En
  borttagning som ger `404` hämtar om vyn.
- **2026-09-07 (en export utan anropare):** när räkningarna slås ihop med de fasta
  kostnaderna ska varje funktion och väg för `bills` som tappar sin anropare tas
  bort eller märkas, och `grep -rn` per export redovisas.
- **2026-10-14 (grönt, kontrast och färgspärrar) och 2026-10-14 (FA4):** varje ny
  färg ska passera (FA1)–(FA8) och ha rader i `CONTRAST_ROWS` i båda lägena, och
  nya stilmallar väljs med samma rekursiva urval. Uppdraget kräver grönt, som del
  9 förbjuder: det är användarens beslut (fråga 6, besvarad 2026-11-20: grönt tillåts igen), inte arkitektens. Det
  röda för förfallna räkningar och färger som användaren väljer för en kategori
  omfattas av samma krav.
- **2026-10-11 (element utan klass och role) och 2026-09-10 (tredje
  tillståndet):** varje nytt element asserteras med hela sin öppnande tagg.
  Varje vy (procent, diagram, kort, kvittoruta, räknare, Inställningar →
  Kategorier, Kommande räkningar) har en rad per tillstånd: laddas, lyckat, tomt,
  fel och utan inkomster.
- **2026-09-12 (rendering två gånger) och 2026-09-16 (testdata som inte skiljer
  fälten åt):** varje ny renderingsfunktion prövas med två anrop med olika data,
  och testdatan väljs så att varje visat fält skiljer sig från alla andra fält.
  För räkningar betyder det olika förfallodagar och minst en förfallen obetald,
  en förfallen betald och en framtida räkning.
- **2026-10-12 och 2026-09-07 (sidan lovar det appen inte gör):** varje ny mening
  i integritetspolicyn (kvittobilden), på räknarsidan och på landningssidan får
  en rad i tabellen "lovar inget" med belägg. Landningssidans meningar om
  räkningar (till exempel att Betald flyttar fram dem) prövas igen när räkningen
  blir en fast kostnad med status per månad.
- **2026-09-11, 2026-09-14 och 2026-10-10 (osynliga tecken):** procenttexten
  `27,5 %` och texten med tankstreck i uppdraget innehåller tecken som ser ut som
  mellanslag och bindestreck. I test och spec skrivs de som escape, och den breda
  sökningen efter tecken utanför ASCII körs på varje ändrad fil.
- **2026-10-10 (byggaren låser val som specen inte gjort):** OCR-tolkning har
  många gränsfall. Varje fall som specen inte avgör lämnas tillbaka till
  arkitekten innan ett test skrivs.
- **2026-09-24 och 2026-09-04 (mutationer och onåbara grenar):** varje nytt
  delvillkor prövas med mutation i en kopia av trädet, inte i `src/`.
- **2026-11-17 (miljön i tester) och 2026-11-18 (`useTempDataFile` två gånger):**
  migrationstester sätter `HEMOCHEKONOMI_DB_FILE` och återställer miljön en gång
  per test.
- **2026-11-18 (tidsgräns) och 2026-09-07 (paket under granskning):** varje
  körning har `timeout 900 npm test`, tre gröna körningar i rad redovisas, och ett
  paket startar först när granskaren har gett ett skriftligt besked.
- **2026-09-07 (det som inte står i en tabell blev inte byggt):** varje ny
  API-väg står i API-tabellen med alla statuskoder, och varje ny publik sökväg i
  indexeringstabellen.

## Arbetspaket

Ordningen följer användarens delsteg 1–8. Två avsteg är nödvändiga och har
godkänts i svar 5 (2026-11-20): (a) en migrationsmekanism (paket 2) måste finnas
innan delsteg 1 kan ändra databasen, och (b) delsteg 8 (databas och API) byggs
inte sist i klump, utan varje delsteg bygger de tabeller och vägar det självt
behöver. Paket 36 är då delsteg 8:s samlade kontroll av ägarskap, migrering och
validering. Varje delsteg börjar med ett specpaket, så att specen kan bygga på det
som faktiskt byggdes i föregående delsteg.

Svaren 2026-11-22 lägger till två omfång. **Kategoriinställningarna** (svar 4)
hör till delsteg 1 och byggs i paket 7–8, direkt efter kategorierna. **Räkning
och fast kostnad som en post** (svar 5) byggs i paket 9–12, efter delsteg 1 och
före delsteg 2. Skälet är att posten bygger på typen fast kostnad och på
kategorierna, att delsteg 2 återanvänder samma formulär (svar 2026-11-20,
kortvyn), och att procenten i delsteg 4 räknar summor där en räkning bara får
räknas en gång. Byggs delsteg 2 före, bygger det på `bills`, som ska slås ihop.

**Numreringen ändrades 2026-11-22.** Paket 1–6 har samma nummer som förut.
Paket 7–12 är nya. De tidigare paketen 7–32 heter nu 13–38, alltså det gamla
numret plus 6: 7→13, 8→14, 9→15, 10→16, 11→17, 12→18, 13→19, 14→20, 15→21,
16→22, 17→23, 18→24, 19→25, 20→26, 21→27, 22→28, 23→29, 24→30, 25→31, 26→32,
27→33, 28→34, 29→35, 30→36, 31→37 och 32→38. Hänvisningar mellan paketen, i den
stående regeln och i riskerna är omskrivna till de nya numren. Svaren 2026-11-20
nedan citeras som de skrevs.

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Grundspec för del 13 i `ARKITEKTUR.md`.** Skriv användarens svar 2026-11-20 och 2026-11-22 som bindande beslut. Fatta besluten under "Beslut för arkitekten (del 13)", utom var vyn Inställningar → Kategorier ligger i appen, som avgörs i paket 3. Lägg till en rad i teknikvalstabellen för Tesseract.js, och skriv "valt bort" med skäl för Chart.js och Lucide (svar fråga 1). Skriv begreppsmodellen: kategori, typ (inkomst, fast kostnad, rörlig utgift, sparande), frekvens, källa och räkning som en egenskap på en post, och dess förhållande till `templates`, `month_items`, `bills`, `budgets` och `goals`. | arkitekt | Avsnittet "Del 13" finns med Beslut 1–8 och användarens beslut, och varje beslut har ett skäl. Räkningsmodellen (beslut 10 i listan nedan) är avgjord i grundspecen. Var vyn Inställningar → Kategorier ligger (en del av beslut 9 i listan nedan) avgörs i paket 3 och krävs inte här. Teknikvalstabellen har raden för Tesseract.js med hur den levereras och en övre gräns på 15 MB för det som levereras. Version och storlek står medvetet inte i raden: de tas fram med `npm view` och skrivs in i paket 21, innan något installeras. Det finns en tabell som för varje befintlig tabell och varje ny anger vad som händer med dagens data, också `bills` och `goals`. Mappningstabellen enligt svar 2 har en rad per gammal nyckel och typ, också `other` och poster vars typ inte passar den nya kategorins typ. De rader som svar 2 inte avgör är godkända av användaren innan paket 5 startar. Det står att inställningar och data gäller per konto (svar fråga 8, 2026-11-20). Inget i specen säger emot del 9:s regel för grönt utan att användarens beslut om grönt står intill. |
| 2 | **Migrationsmekanism.** Bygg stegvisa migreringar från schemaversion 2 enligt spec 1, utan någon funktionsändring. Mekanismen levereras med en tom stegslista. De verkliga stegen läggs till av de paket som ändrar databasen. | byggare | Ett test skapar en databas i version 2 med data i varje tabell, startar appen med den tomma stegslistan och kräver att datan finns kvar och att versionen fortfarande är 2. Testerna skickar in egna steg och kräver att datan finns kvar och att versionen blir det sista inskickade stegets version. Ett test kör migreringen två gånger och kräver samma utfall. Testerna körs mot PGlite, och en körning mot PostgreSQL på trådnivå (som i del 10) är inklistrad. Ett avbrutet steg lämnar databasen i den gamla versionen. Tre gröna `timeout 900 npm test`. |
| 3 | **Spec delsteg 1: kategorier och kategoriinställningar.** Standardkategorierna ur svar 1 (2026-11-22) ordagrant, med svenskt namn, typ, intern engelsk nyckel, ikon och färg. Reservkategorin per typ (svar 3). Mappningen av de gamla nycklarna (svar 2), regeln att okända gamla kategorier går till reservkategorin för sin typ, och att migreringen kan köras flera gånger. Inställningarna (svar 4): dölja och visa, byta visningsnamn, ikon och färg, att den interna nyckeln aldrig ändras, att reservkategorier inte kan döljas eller tas bort, att standardkategorier bara kan döljas, och borttagning av en egen kategori med val av vart posterna flyttas. Att egna kategorier också kan döljas, med samma regler som standardkategorier (svar 5, andra omgången). Vad som händer med budgettaket vid borttagning (svar 6, andra omgången), med texten till användaren ordagrant. Hur kategorin Sparmål kopplas till dagens sparmål med insättningar (svar 3, andra omgången). Varningen innan döljning och frågan vid borttagning ordagrant. Valideringen och felmeddelandena. Färgtokens med kontrast i båda lägena. API-tabellen. Tillståndstabellen för Inställningar → Kategorier och var vyn ligger i appen. Kravlista med mutationer för paket 4–8. | arkitekt | Varje rad i svar 1 har en rad i specen med namn, typ och nyckel ordagrant, plus ikonnyckel och färgtoken. Varje färg har sina rader för `CONTRAST_ROWS` i båda lägena utskrivna i specen med par, krav och id. De uppmätta talen kräver en körning: byggaren kör dem i början av paket 6, och arkitekten skriver in dem i "Kontrastraderna" innan raderna i `CONTRAST_ROWS` byggs. Varje färg är prövad mot regeln för grönt i den form användarens beslut 2026-11-20 gav den. Mappningen står rad för rad, med de rader paket 1 lät användaren godkänna. Varje reservkategori är markerad som varken döljbar eller borttagbar, och regeln har mutationer i kravlistan. Det står vad en dold kategori gör i formulären och att dess poster syns i historik, diagram och summor. Varje text står ordagrant. Det står var vyn Inställningar → Kategorier ligger i appen (flyttat hit från paket 1, eftersom grundspecen inte avgjorde det), eller så står det som en öppen fråga till användaren, och då startar paket 8 inte förrän frågan är besvarad. Det står att inställningarna sparas per konto. **Svar 2026-11-23:** specen anger att sparmålsinsättningar räknas som sparande från och med innevarande månad och att ett uttag räknas som negativt sparande i uttagsmånaden (svar 1), regeln för när en vanlig sparpost kan gälla samma pengar som ett sparmål och den mjuka varningens text och två knappar ordagrant (svar 1), att budgettaket på dagens Övrigt följer med till Övrigt (`other_variable`) och engångsnotisens text ordagrant (svar 5), och att texten om budgettaket formateras med `formatSek` och gäller innevarande månad (svar 4). Varje sådan text står med escape för de osynliga tecknen. |
| 4 | **Delsteg 1a: kategorimodellen i `src/core/`.** Den nya modulen `src/core/category.js` enligt "`src/core/category.js` — gränssnitt (bindande)" och "Paketen och vad som byggs i vilket" i spec delsteg 1 (`ARKITEKTUR.md` del 13). Modulen innehåller standardlistan med namn, typ, nyckel, reserv, ikon och färg, typerna och deras slag, `resolveCategories` som slår ihop standardlistan med kontots inställningar och egna kategorier utan att nyckeln ändras, `findCategory`, valideringen av en ny kategori och av en ändring, kontrollerna av en posts och ett taks kategori, `nextFreeColor` och `migratedCategoryKey`. Etiketterna för ikoner och färger (`CATEGORY_ICON_LABELS`, `CATEGORY_COLOR_LABELS`) byggs i paket 8, och funktionerna för borttagning (`checkMoveTarget`, `budgetRemovedText`) i paket 7. Inget i `src/` utanför modulen ändras. | byggare | `tests/category.test.js` har ett testfall för varje punkt (KM1)–(KM19) i kravlistan i spec delsteg 1, och varje mutation i kravlistan ger `EXIT=1` med punktens egen kryssrad. Mutationerna körs en i taget i en kopia av trädet, aldrig i `src/`. Listan är ett minimum: varje `if`, varje led i `||` och `&&` och varje `catch` i modulen prövas också. För varje mutation redovisas den ändrade raden och att `grep -c -F "<raden>" <filen>` ger `1`. `git status --porcelain -uall -- src` visar bara `src/core/category.js`. Tre gröna `timeout 900 npm test`. |
| 5 | **Delsteg 1b: kategorier i databasen och API:et, och som text i appen.** Byggs enligt raden för paket 5 i "Paketen och vad som byggs i vilket" och avsnitten för paket 5 i spec delsteg 1. Paketet omfattar: kategoristeget (migreringssteg 3) med mappningen, sparmålens räkning från innevarande månad och flytten av taket på dagens Övrigt till `other_variable`; vägarna för att läsa och skapa kategorier (`GET` och `POST /api/kategorier`); notiserna (`GET /api/notiser` och `POST /api/notiser/<kind>/visad`); och ändringarna i befintliga moduler i `src/core/` och `src/server/`. Bland ändringarna kräver `register` alternativet `today` utan förval, med en spärr före allt annat i funktionen (`!isValidIsoDate(options.today)` kastar `RangeError` med texten i "`src/server/auth.js` (paket 5)"), och `api.js` skickar `today: todayIso()`. Det är det enda stället där registreringens klocka läses, och `auth.js` importerar inte `todayIso`. Anropen av `register` i `tests/auth.test.js` får `today` enligt "Befintliga tester som ändras i paket 5". `tests/helpers/sql.js` får `TEST_COUNTING_START` (`'2099-12'`) och `insertAccount`, så att konton som testerna skapar med SQL får en rad i `goal_counting_start`. I `app.js` byggs kategorierna som text enligt "Gränssnittet, paket 5": namnet ur kategorilistan ersätter varje uppslag i `CATEGORY_LABELS`, formulärens listor fylls ur samma lista, och en insättning visas utan knappar. Ikon och färg byggs i paket 6. Vägen för att ändra en kategori byggs i paket 7. | byggare | Varje punkt (KD1)–(KD7) och (KA1)–(KA8) i kravlistan i spec delsteg 1 finns, och likaså testerna i `tests/notices-api.test.js` och `tests/notice.test.js`. Varje mutation i kravlistan ger `EXIT=1` med punktens kryssrad. Grundspecens bindande test för sparmålen, för att ingen insättning räknas dubbelt och för notisen om Övrigt ingår genom (KD5) och (KD6), med grundspecens mutationer. Befintliga tester ändras bara enligt "Befintliga tester som ändras i paket 5" och "Konton som testerna skapar med SQL". I testfilerna som det avsnittet räknar upp byts varje `insertUser` och varje handskrivet `INSERT INTO users` mot `insertAccount`. `tests/db.test.js`, `tests/db-migrations.test.js` och `tests/category-migration.test.js` behåller `insertUser` (undantagen i "Konton som testerna skapar med SQL"). Ingen assertion tas bort, och varje ändring redovisas med filnamn och testnamn. Appen fungerar med de nya nycklarna efter paketet: ingen plats visar `undefined`, vilket (KA8) prövar. `grep -n "import.*todayIso" src/server/auth.js` ger noll träffar, och `grep -n "today: todayIso()" src/server/api.js` ger registreringsvägen. Mutationen som tar bort `today: todayIso()` ur `api.js` ger `EXIT=1` med kryssraden inklistrad. Ett anrop av `register` utan `today` och ett med `today: undefined` ger spärrens `RangeError` ordagrant. Tre gröna `timeout 900 npm test`. Utfört 2026-11-26: arkitekten skrev om de meningar i "Meningar i tidigare delar som delsteg 1 gör osanna" som gäller till och med paket 5 (raden "Utfört 2026-11-26" i tabellen). |
| 6 | **Delsteg 1c: kategorierna med ikon och färg, notisen och varningen.** Byggs enligt raden för paket 6 i "Paketen och vad som byggs i vilket", "Färgerna", "Färgregeln efter del 13", "Ikonerna" och "Gränssnittet, paket 6" i spec delsteg 1. **Paketet börjar med en körning av kontrasttalen** enligt "Kontrastraderna". Den görs i en kopia av trädet, och utdatan lämnas till arkitekten. Arkitekten skriver in talen i specen innan raderna i `CONTRAST_ROWS` byggs, vilket är en extra runda med arkitekten. Därefter byggs: färgtokens i `tema.css`, klasserna i `style.css`, `src/web/ikoner.js` med sin rad i `STATIC_ROUTES`, och märket med ikon, namn och färg på varje plats där kategorin visas. Paketet bygger också notiskortet med engångsnotisen om Övrigt, och varningen om samma pengar med `src/core/overlap.js`, vägen `POST /api/sparvarning` och fältet `overlaps`. Till sist skrivs (FA2), (FA4) och (FA6) om. | byggare | Kontrastkörningen är inklistrad med kommandot och med talen både oavrundade och med `toFixed(2)`. Arkitekten har skrivit in talen i "Kontrastraderna" innan (KG2) byggs. Ger en rad under `3` byter arkitekten färgen i specen innan något byggs vidare. Varje punkt (KG1)–(KG9) i kravlistan i spec delsteg 1 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens kryssrad. Ingen plats visar bara färg, och namnet står alltid bredvid ikonen. Befintliga tester för rapport och CSV passerar, eller ändras först i `ARKITEKTUR.md`. Användaren har sett märkena, notisen och varningen, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. Utfört 2026-11-26: arkitekten skrev om de meningar i "Meningar i tidigare delar som delsteg 1 gör osanna" som gäller till och med paket 6, innan granskaren godkände paket 6, på koordinatorns uppdrag (raden "Utfört 2026-11-26" i tabellen). |
| 7 | **Första steg (arkitekt, innan byggaren börjar):** för varje rad i "Meningar i tidigare delar som delsteg 1 gör osanna" som gäller till och med paket 5 eller 6 körs `grep -n "<ankaret>" ARKITEKTUR.md`; varje träff utanför tabellen ska ha en hänvisning till delsteg 1 på samma rad (lärdomen 2026-11-26), och utfallet klistras in. **Delsteg 1d: ändra, dölja och ta bort kategorier i databasen och API:et.** Byggs enligt raden för paket 7 i "Paketen och vad som byggs i vilket", "Servern (paket 5 och 7)" och "Budgettaken när en egen kategori tas bort". Paketet omfattar: `PUT /api/kategorier/<nyckel>` för namn, ikon, färg och dold, för både standardkategorier och egna kategorier, med inställningarna sparade per konto; `DELETE /api/kategorier/<nyckel>` för en egen kategori, där anropet anger vart posterna flyttas; fältet `usage` i `GET /api/kategorier`, med `{ posts, budgetMonths }` per kategori; och i `src/core/category.js` exporterna `checkMoveTarget` och `budgetRemovedText`. Flytten av poster, mallar och tak och borttagningen görs i en transaktion. Texten om budgettaket formateras med `formatSek` och gäller innevarande månad (svar 4, 2026-11-23). | byggare | Varje punkt (KI1)–(KI18) i kravlistan i spec delsteg 1 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens kryssrad. De två nya exporterna `checkMoveTarget` och `budgetRemovedText` prövas direkt i `tests/category.test.js` genom (KI12) och (KI13). Mutationen av `FOR UPDATE` i (KI9) redovisas med sitt utfall, enligt "Det testerna inte kan pröva" i kravlistan. Varje `if`, varje led i `||` och `&&` och varje `catch` i de ändrade raderna prövas med mutation. Tre gröna `timeout 900 npm test`. Första steget är utfört och grep-utfallet är inklistrat innan byggaren startar. |
| 8 | **Första steg (arkitekt, innan byggaren börjar):** utfört 2026-11-29. Se 'Kontrollerat 2026-11-29, första steget i paket 8' i `ARKITEKTUR.md`: paket 7 gjorde ingen mening i en tidigare del osann, och grep-utfallet står där. **Delsteg 1e: Inställningar och Kategorier i gränssnittet.** Byggs enligt raden för paket 8 i "Paketen och vad som byggs i vilket" och "Gränssnittet, paket 8: Inställningar och Kategorier". Paketet omfattar: knappen `Inställningar` i sidomenyn och vyn med kortet Kategorier; listan per typ med dölj och visa, också för egna kategorier; byte av namn, ikon och färg; att skapa en egen kategori med förifylld ikon och `nextFreeColor`; varningen före döljning; frågan vid borttagning om vart posterna ska flyttas; och texten om budgettaket med innevarande månads tak formaterat med `formatSek`. Bekräftelsen vid borttagning byggs av `removalConfirmationText` ur `usage`, räknar upp månaderna där taket flyttas och där det tas bort, och räknas om när användaren byter mål. I `src/core/category.js` byggs exporterna `removalConfirmationText`, `CATEGORY_ICON_LABELS` och `CATEGORY_COLOR_LABELS`. Paketet bygger också användarens beslut 45 och 46 (2026-11-29) enligt 'Unika kategorinamn och Sparmål som inte kan döljas (paket 8)': den nya modulen `src/core/names.js` med `normalizeName`, `checkCategoryNameFree` och regeln att Sparmål inte kan döljas i `src/core/category.js`, dubblettkontrollen med lås i `addCategory` och `changeCategory` och svaret i `handleCreateCategory`, och att `Dölj`/`Visa` saknas för Sparmål. **Efter granskningen (avgjort 2026-11-30, se beslutsloggens post 'Avgjort 2026-11-30 efter granskningen av paket 8' i `ARKITEKTUR.md`):** målfältet i dialogen byggs enligt 'Målfältet och dess `change`', där `showCategoryDialog` får ett fjärde argument och är ensam ägare av fältets `hidden` och av `removalCategory`, och lyssnaren på `change` gör ingenting när `removalCategory` är `null`; `removeCategory` i `src/server/categories.js` får statusen `permanent` för reservkategorierna och Sparmål, och `api.js` svarar med texten `Den här kategorin kan varken tas bort eller döljas.` enligt API-tabellen och texttabellen, medan standardtexten står kvar för de standardkategorier som kan döljas; en ny testfil `tests/names-imports.test.js` prövar att `src/core/names.js` inte importerar något; och (KM19):s textkontroll i `tests/category-imports.test.js` läser varje fil i `src/core/`. | byggare | Varje punkt (KV1)–(KV24) i kravlistan i spec delsteg 1 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens kryssrad, utom låsmutationerna i (KV17) och (KV18), som redovisas med sitt utfall enligt 'Det testerna inte kan pröva, beslut 45'. Raderna `categoryUsage = {};` har ingen mutation och står under 'Det testerna inte kan pröva [paket 8], nollställningen av `categoryUsage`'. De nya exporterna prövas direkt: `removalConfirmationText`, `CATEGORY_ICON_LABELS` och `CATEGORY_COLOR_LABELS` genom (KV11) och (KV12), `checkCategoryNameFree` genom (KV16), och `normalizeName` i `tests/names.test.js` genom (KV15). Testfilen `tests/names-imports.test.js` finns och har de två testen i (KV23), med de testnamn som (KV23) anger. För varje mutationsrad som inte fanns i koden före paketet redovisas att `grep -c -F` ger `1`. Befintliga tester ändras bara enligt 'Befintliga tester som ändras i paket 8': (KI12); (KM19) med nytt testnamn för kroktestet; (KM19):s textkontroll, som läser varje fil i `src/core/` och får det nya namnet i (KV23); (KI14); (KI4), där `other_variable` ger `Den här kategorin kan varken tas bort eller döljas.` och `electricity` standardtexten; och testet `POST /api/kategorier ger 500 med lagringens text när skrivningen misslyckas` med sina fall och sin mutation enligt samma avsnitt. Ingen `PUT` eller `DELETE` skickas utan att användaren har bekräftat i dialogen, och `Avbryt` skickar inget anrop (KV4, KV5). Antalet hämtningar i vyn och vid `Tillbaka till månaden` följer 'Hämtningar som testerna räknar' (KV20, KV21). Användaren har sett vyn, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. Första steget är utfört och grep-utfallet är inklistrat. |
| 9 | **Första steg:** arkitekten skriver om de meningar i "Meningar i tidigare delar som delsteg 1 gör osanna" som gäller till och med paket 8, på samma sätt som i paket 8, och klistrar in grep-kontrollen. **Spec: räkning och fast kostnad som en post (svar 5, 2026-11-22).** Hur en fast kostnad markeras som räkning med en växel och vilka fält den då får: förfallodag, påminnelse ett antal dagar innan (förval 3), status per månad (Obetald eller Betald, med knappen "Markera som betald") och en valfri anteckning för OCR-nummer eller bankgiro. Hur en räkning som inte är fast skapas med frekvensen "en gång" och i vilken typ den räknas i den månad den förfaller. Regeln för förfallodagar som inte finns i en kortare månad. Vad "förfallen" betyder, med dagens datum som parameter. Listan Kommande räkningar: sortering på förfallodag, ordningen vid lika förfallodag, kategorins färg och ikon, och förfallna obetalda räkningar i rött med en markering som inte bara är färg. Migreringen av varje rad i `bills`, inklusive hur dagens "Betald flyttar fram" blir status per månad. Vad som händer med vägarna `/api/rakningar`. Texter, felmeddelanden och API-tabell ordagrant, och kravlista med mutationer för paket 10–12. Förfallna återkommande räkningar och engångsräkningar från tidigare månader enligt svar 2 och 3 (2026-11-23). Matchningen, startmånaden för en räkning vars nästa förfallodag ligger i en senare månad, de förfallna förekomsterna för en kopplad räkning och engångsnotisens villkor enligt fjärde omgången (svar 1c, 2a, 3a, 4a och 5b, 2026-11-23). Preciseringarna i femte och sjätte omgången (beslut 39–44): NFC i jämförelsen, vid lagring och i befintliga namn, förfallna förekomster för hoppade månader, notisens månad och notisens villkor. | arkitekt | Specen har en tabell med en rad per kolumn och tillstånd i `bills` som anger vad raden blir, och ingen rad försvinner. Det står uttryckligen om dagens räkningar räknas i månadens summa, och om migreringen ändrar någon summa för en befintlig användare. Användaren har godkänt regeln (svar 2, andra omgången): passerade månader ändras inte, och en räkning som inte matchar blir en ny post från och med innevarande månad, med undantaget i svar 3a nedan. **Svar 2026-11-23, fjärde omgången (1c, 2a, 3a, 4a och 5b):** specen skriver in svaren ordagrant och bygger reglerna på dem. (1c och beslut 39) Namnet jämförs efter normalisering: först Unicode NFC, därefter tas blanksteg först och sist bort, flera blanksteg i rad räknas som ett, och versaler räknas som gemener på ett sätt som klarar Å, Ä och Ö. Normaliseringen har en enda ägare, och specen har en facittabell med minst `"El"`, `" el "` och `"EL"`, två namn som bara skiljer sig i antalet blanksteg inuti, ett par per bokstav Å, Ä och Ö i versal och gemen, ett namn med `Å` skrivet som ett tecken (U+00C5) mot samma namn skrivet med `A` och kombinerande ring (U+030A), och namn som inte ska matcha. Belopp, frekvens och förfallodag jämförs exakt. (2a) En räkning kopplas bara till en återkommande fast kostnad. En engångsräkning kopplas aldrig och blir alltid en ny post. (3a) En återkommande räkning vars nästa förfallodag ligger i en senare månad blir en post som börjar i den senare månaden och räknas inte i innevarande månad. Specen anger vad svar 3a betyder för en räkning som kopplas till en fast kostnad, och den fasta kostnadens belopp ändras inte i någon månad (svar 2, andra omgången). (4a) För en kopplad räkning som har varit obetald sedan tidigare månader visas de obetalda förfallodatumen före innevarande månad som förfallna, men deras belopp räknas inte igen i någon summa, eftersom kostnaden redan räknades de månaderna. Undantag (beslut 40 och 42): ett obetalt förfallodatum i en månad där användaren hoppade över den fasta kostnaden blir en förfallen förekomst som räknas en gång i innevarande månad, med den fasta kostnadens kategori. (5b och beslut 44) Engångsnotisen visas när räkningssteget skapade minst en ny rad för kontot, också när den enda nya raden är en förfallen förekomst för en hoppad månad hos en kopplad räkning. Ett konto där varje räkning kopplades utan en sådan förekomst får ingen notis. Specen anger för varje utfall i flytten om det skapar en ny rad: kopplad, kopplad med en hoppad månad, ny post från innevarande månad, ny post från en senare månad (3a), betald engångsräkning från en tidigare månad som sparas orörd och inte visas, och obetald engångsräkning som blir obetald i innevarande månad. (Beslut 41) Notisen nämner den tidigaste månad där någon av kontots nya rader räknas. (Beslut 39 och 43) En posts namn sparas i NFC, med postvalideringen i `src/core/item.js` som ägare, och räkningssteget skriver först om befintliga namn i `templates`, `month_items` och `bills` till NFC, i stegets egen transaktion, så att en andra körning inte ändrar något. Specen anger matchningen enligt svar 1c, 2a och beslut 39, engångsnotisens text med månaden som parameter, notisens månad enligt beslut 41 och dess villkor enligt svar 5b och beslut 44, och påminnelsekanalen: bara i appen nu (Kommande räkningar, en markering på översikten och en notis vid inloggning), bakom ett utbytbart gränssnitt så att e-post via Resend kan läggas till senare utan att logiken skrivs om. Resend får ingen rad i teknikvalstabellen nu. Facittabellen för "förfallen" har rader på båda sidor om förfallodagen och för förfallodagarna 29–31 i en kortare månad. Det röda har rader i `CONTRAST_ROWS` i båda lägena, med minst 4,5:1 för text och 3:1 för grafik, och markeringen för förfallen har en text eller ikon utöver färgen. Varje mening på landningssidan och i FAQ om räkningar har en rad i "lovar inget". **Svar 2026-11-23:** specen anger att en återkommande räkning som är obetald sedan en tidigare månad blir en separat obetald förekomst i innevarande månad utöver månadens vanliga, med "Förföll <datum>" i rött och en markering som inte bara är färg, i vilken månad förekomstens belopp räknas så att det räknas exakt en gång och ingen förekomst försvinner, och att betaldatumet sparas när den markeras som betald. Den anger också att en engångsräkning med förfallodag i en tidigare månad (som enligt svar 2a aldrig kopplas) sparas orörd om den är betald, finns i exporten och inte visas, och blir obetald i innevarande månad med sitt ursprungliga förfallodatum synligt om den är obetald. Datumformatet i "Förföll <datum>" har en facitrad. Ett obligatoriskt testfall står utskrivet: en fast kostnad som också är räkning räknas bara en gång i månadens totalsumma. Varje punkt under 'Krav på spec 9 från granskningen 2026-11-23' i ARKITEKTUR.md är löst i specen, eller har ett utskrivet skäl till att den inte gäller. Reglerna under "Räkningsflytten: regler och underlag för spec 9" i `ARKITEKTUR.md` stämmer med beslut 30–44, och ingen regel där säger emot ett svar från fjärde, femte eller sjätte omgången. Första steget är utfört och grep-utfallet är inklistrat. |
| 10 | **Delsteg 1f: räkningsfälten och summeringen i `src/core/`.** Validering av räkningsfälten, status per månad, beräkningen av om en räkning är förfallen, och regeln att en post som är räkning räknas en gång i summor, procent och diagram. Att en förfallen förekomst (en post med `originalDueOn` satt, som räkningssteget skapar i paket 11 enligt svar 2, 2026-11-23) räknas exakt en gång i månadens summa (RK11). Den rena funktionen `upcomingBills` i `src/core/bill.js`, som ger varje förfallen obetald förekomst i sin egen månad, också för en kopplad räkning (svar 4a och beslut 37), och seriens nästa obetalda förekomst (RK9). Att de kopplade förekomsterna inte räknas igen i någon summa avgörs i `readMonth` på servern och prövas i paket 11 som (RS1). För en månad där den fasta kostnaden hoppades över gäller beslut 40 och 42, som räkningssteget bygger i paket 11. Postvalideringen i `src/core/item.js` blir ägare av att en posts namn sparas i NFC (beslut 39), för både `validateMonthItemDraft` och `validateTemplateDraft`, och `normalizeBillName` för matchningen byggs här och anropar `normalizeName` ur `src/core/names.js` (paket 8, beslut 45) utan en egen kopia av uttrycket (NFC, trimning, ihopslagna blanksteg och gemener). `normalizeBillName` och `sameBillName` byggs i `src/core/bill.js`. Byggs enligt raden för paket 10 i "Paketen och vad som byggs i vilket" och avsnitten för paket 10 i spec 9 (`ARKITEKTUR.md` del 13): räkningsfälten `isBill`, `remindDays`, `billReference` och, för en mall, `dueDate` i `validateMonthItemDraft` och `validateTemplateDraft`, med felen B1–B8; exporterna `checkBillRules` och `checkBillMonth` i `src/core/item.js`; `checkRemindDays`, `checkBillDueDate`, `checkBillReference`, `BILL_REFERENCE_MAX_LENGTH`, `upcomingBills`, `compareBillOccurrences` och `reminderNoticeText` i `src/core/bill.js`; och `overdueSinceText` (texten `Förföll <dag> <månad>`) i `src/core/dates.js`. Paketet börjar med körningen av U+0958 under "Tecknet som NFC gör längre". Ingen ändring i `src/server/` eller `src/web/`. | byggare | Testfallet "en fast kostnad som också är räkning räknas bara en gång i månadens totalsumma" finns, och mutationen som räknar räkningens belopp en gång till ger `EXIT=1` med den kryssraden. Varje fält valideras både som sträng och som tal med samma text. Anteckningens längdgräns prövas med emoji och med 1 000 000 tecken. Beräkningen av förfallen tar dagens datum som parameter, har testfall på båda sidor om gränsen och läser ingen klocka. **Svar 2026-11-23:** en förfallen förekomst (`originalDueOn` satt) i månaden räknas exakt en gång i `monthTotals` och tappas inte. Det prövas med mutationerna i (RK11), där `sumByKind` räknar en räkning två gånger respektive hoppar över en post med `originalDueOn`, båda med `EXIT=1`. (Avgjort i spec 9, 2026-12-01: testet över flera månader, där varje förekomst räknas exakt en gång och ingen försvinner, står i paket 11 som (RS5), eftersom förekomsterna skapas av räkningssteget.) `upcomingBills` ger varje förfallen obetald förekomst i sin egen månad och nästa obetalda förekomst (RK9). **Svar 2026-11-23, fjärde omgången:** för en räkning som är kopplad till en fast kostnad bidrar de förfallna förekomsterna före innevarande månad med 0 kr till innevarande månads summa, procent och diagram, och summan för varje passerad månad är oförändrad (svar 4a), med ett testfall och en mutation som räknar dem igen och ger `EXIT=1`. (Avgjort i spec 9, 2026-12-01: summan räknas i `readMonth` på servern, så det testfallet och den mutationen står i paket 11 som (RS1); paket 10 prövar kärnans del, att `upcomingBills` ger förekomsten sin egen månad, i (RK9).) **Femte och sjätte omgången (beslut 39):** `normalizeBillName` har ett direkt test per rad i specens facittabell, också NFC-paret (U+00C5 mot `A` och U+030A), och mutationen som tar bort `normalize('NFC')` ger `EXIT=1`. Postvalideringen i `src/core/item.js` returnerar namnet i NFC från både `validateMonthItemDraft` och `validateTemplateDraft`, prövar längden både före och efter NFC som specen säger, och lämnar versaler och blanksteg inuti namnet orörda. Varje regel har ett testfall med strängen från formuläret och en mutation som ger `EXIT=1`. `checkName` ändras inte, vilket ett test för sparmål och räkningar visar. Facitrader på båda sidor om månadsskiftet. Varje export har ett direkt test. Varje punkt (RK1)–(RK13) i kravlistan i spec 9 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens egen kryssrad och raden efter den inklistrade. För varje mutationsrad som paketet skapar redovisas att `grep -c -F "<raden>" <filen>` ger `1`. Körningen av U+0958 är inklistrad. Ger den något annat än `2 2 915 93c` lämnas paketet tillbaka till arkitekten innan testfallen med tecknet skrivs. Befintliga tester ändras bara enligt "Befintliga tester som ändras", paket 10, och varje ändring redovisas med filnamn och testnamn. `git status --porcelain -uall -- src` visar bara filer i `src/core/`. Tre gröna `timeout 900 npm test`. |
| 11 | **Delsteg 1g: migreringen av `bills`, lagringen och API:et.** Migreringssteget enligt spec 9, med engångsräkningar från tidigare månader och betaldatumet enligt svar 2 och 3 (2026-11-23) och med matchningen, startmånaden, de förfallna förekomsterna för kopplade räkningar och notisens villkor enligt fjärde omgången (svar 1c, 2a, 3a, 4a och 5b, 2026-11-23) och femte och sjätte omgången (beslut 39–44: omskrivningen av befintliga namn till NFC först i räkningssteget, förfallna förekomster för hoppade månader med den fasta kostnadens kategori, notisens månad och notisens villkor), lagringen av räkningsfälten och betalstatusen per månad, och vägarna för att markera som betald och ändra räkningsfälten, med ägarkontroll. Byggs enligt raden för paket 11 i "Paketen och vad som byggs i vilket" och avsnitten för paket 11 i spec 9: räkningssteget som migreringssteg 4 i den nya modulen `src/server/migration-bills.js` (`BILLS_STEP`), med ordningen i `up` och tabellerna "Matchningen, villkor för villkor", "Varje rad i `bills`, per tillstånd" och "Varje kolumn i `bills`"; kolumnerna `is_bill`, `remind_days`, `bill_reference` och `original_due_on`, och tabellen `bill_payments`; räkningsfälten i `readMonth`, i lagringen och i `PUT` (ett `isBill` som saknas behåller fälten, och en förfallen förekomst kan inte ändras); `readUpcomingBills` och `markOccurrencePaid` i `src/server/bills.js`; `collectReminders` i den nya `src/server/reminders.js`, som är sömmen för e-post (inget gränssnitt för kanaler byggs); notistexten `bills_counted` i `src/core/notice.js`; och exportens nya kolumner och API-tabellen i spec 9. **Den tillfälliga kompatibiliteten med dagens gränssnitt** byggs enligt "Varför paket 11 har en kompatibilitetsväg" och "Kompatibilitetsvägen `POST /api/rakningar` (bara paket 11)": `POST /api/rakningar` skapar en post med växeln på från dagens formulär `+ Ny räkning`; `GET /api/rakningar/<dag>` ger varje förekomst med fälten `id`, `name`, `amountOre`, `dueDate`, `daysUntil`, `status` och `paidAt`, som dagens `billRow` och `renderBills` läser, och dessutom `reminders`; `POST /api/rakningar/<id>/betald` tar förekomstens nyckel och läser inte kroppen; och `PUT` på `/api/mallar/…` och `/api/poster/…` behåller räkningsfälten när kroppen saknar `isBill`. Kompatibilitetsvägen tas bort i paket 12. `readBills`, `addBill`, `updateBill`, `markBillPaid` och `removeBill` tas bort ur `src/server/bills.js`, och `validateBillDraft` och `nextBillDueDate` ur `src/core/bill.js`, med sina tester. | byggare | Ett test skapar en databas med räkningar i dagens form, migrerar och kräver att varje räkning finns kvar med samma belopp och förfallodag och med samma namn jämfört med `sameBillName` (namnet skrivs om till NFC i steget; (RS4), med en engångsräkning med `'A\u030a'` i namnet), utom en återkommande räkning med `paid_at` satt som förs över som R4 (R11 i spec 9), som finns kvar som raden i `bill_payments` för sin serie och månad med räkningens `paid_at` enligt "Kravet per rad" i (RS4), att antalet poster och summan per månad är som spec 9 säger, och att en andra körning ger samma utfall utan dubbletter. Räkningssteget skriver först, i sin egen transaktion och före matchningen, om `name` till NFC i `templates`, `month_items` och `bills` (beslut 43). Bara rader vars namn skiljer sig från NFC skrivs, en andra körning skriver inga rader, `goals` och `categories` rörs inte, namn som blir för långa av NFC hanteras som specen säger, och ett fel senare i steget rullar tillbaka omskrivningen. Varje regel har ett testfall och en mutation som ger `EXIT=1`. Nya poster och förfallna förekomster skrivs med räkningens namn i NFC (beslut 39). Ingen räkning finns som en andra post med samma belopp. Två samtidiga "Markera som betald" i 20 omgångar ger en status, inte två. En återkommande räkning med `paid_at` satt (R11 i spec 9) följer användarens beslut 51 ("Räkna som betald"): den förs över som R1–R6 och får en rad i `bill_payments` för serien och månaden för `due_date` med räkningens `paid_at`, och `due_date` blir ingen förfallen förekomst. Det prövas i (RS7) med fallen och mutationerna där. Betalvägen svarar 204, och `okStatus` i `payBill` i `src/web/app.js` är 204 redan i paket 11, med de tre testfallen i `tests/app.test.js` som spec 9 räknar upp under "Paket 11 i `src/web/app.js`". `PUT` utan `isBill` på en engångsräkning med tomt datum ger 400 med B8:s text (RS14), och raderna i `migration_log` följer tabellen i spec 9 (RS7). Varje väg prövas med en annan användares id och ger `404`. De gamla vägarna svarar enligt API-tabellen. Varje funktion som räknas upp under "Funktioner som tappar sin anropare" i spec 9 är borttagen, med `grep -rn "<namn>" src` före och efter inklistrat för varje namn. `SCHEMA_VERSION` är `4` och `MIGRATION_STEPS` är `[CATEGORIES_STEP, BILLS_STEP]` ((d) i `tests/db-migrations.test.js`). Ett test med räkningar och fasta kostnader i flera passerade månader kräver att "Kvar att leva på" för varje passerad månad är exakt som före migreringen. En återkommande räkning som stämmer med en befintlig återkommande fast kostnad, med namnet jämfört efter normaliseringen i svar 1c och belopp, frekvens och förfallodag jämförda exakt, kopplas ihop med den posten och ändrar ingen summa, med ett testfall och en mutation per villkor V1–V10 i tabellen "Matchningen, villkor för villkor" (RS2), alla med `EXIT=1`. Normaliseringsreglerna (NFC, blanksteg först och sist, flera blanksteg i rad, versaler) har var sin mutation i paket 10 (RK1). Här fälls mutationen där `sameBillName` byts mot `===` av mallarna med blanksteg och versaler. Testdatan har namn som bara matchar efter normaliseringen (`" el "` mot `"El"`, flera blanksteg inuti, versaler med Å, Ä och Ö, och `Å` som ett tecken mot `A` med U+030A) och namn som inte ska matcha. En engångsräkning kopplas aldrig, också när en post med samma namn, belopp och datum finns, och blir alltid en ny post (svar 2a), med ett testfall och en mutation som kopplar den och ger `EXIT=1`. En räkning som inte matchar förs över enligt tabellen "Varje rad i `bills`, per tillstånd" (R4–R10). En återkommande räkning blir en ny post i Övrig fast kostnad (`other_fixed`) från och med innevarande månad. En engångsräkning som förfaller i innevarande månad eller senare blir en ny post i Övrigt (`other_variable`) i sin egen månad. Ingen av dem finns i någon månad före innevarande. Varje tillstånd R1–R10 prövas i (RS7), med raderna i `migration_log`, serverloggens rad och en andra körning. Undantag (svar 3a): en återkommande räkning vars nästa förfallodag ligger i en senare månad blir en post som börjar i den månaden och räknas inte i innevarande månad, med ett testfall och en mutation som låter den börja i innevarande månad och ger `EXIT=1`. För en kopplad räkning som har varit obetald sedan tidigare månader finns de obetalda förfallodatumen före innevarande månad som förfallna förekomster, men summan för innevarande månad och för varje passerad månad är oförändrad (svar 4a), med en mutation som räknar dem och ger `EXIT=1`. Undantag (beslut 40 och 42): ett obetalt förfallodatum i en månad där användaren hoppade över den fasta kostnaden blir en förfallen förekomst som räknas exakt en gång, i innevarande månad och med den fasta kostnadens kategori, och summan för varje passerad månad är oförändrad. Testet har en mutation som tappar förekomsten, en som räknar den två gånger och en som ger den kategorin `other_fixed`, alla med `EXIT=1`. Engångsnotisen visas en gång, bara för ett konto där räkningssteget skapade minst en ny rad (svar 5b och beslut 44), också för ett konto vars enda räkning kopplades men fick en förfallen förekomst för en hoppad månad. Ett konto där varje räkning kopplades utan en sådan förekomst får ingen notis. Notisen nämner den tidigaste månad där någon av kontots nya rader räknas (beslut 41). Testet har ett fall där den månaden är senare än innevarande månad (svar 3a) och ett där migreringen körs i en annan månad än november, så att texten inte kan vara hårdkodad. Var och en av följande mutationer ger `EXIT=1`: notisen visas för kontot utan ny rad, notisen saknas för kontot med den hoppade månaden, och notisen nämner migreringsmånaden i stället för den tidigaste månaden. Påminnelserna samlas av `collectReminders` i `src/server/reminders.js` och visas bara i appen. (RS13) kräver att `GET /api/rakningar/<dag>` ger noll anrop mot `https://api.resend.com` också när listan har påminnelser. **Svar 2026-11-23:** "Markera som betald" sparar betaldatumet, vilket ett test kräver. En engångsräkning med förfallodag i en tidigare månad (som enligt svar 2a aldrig kopplas) sparas orörd om den är betald och finns i exporten men inte i månadsvyns data. Är den obetald blir den obetald i innevarande månad, med det ursprungliga förfallodatumet kvar. Varje fall har ett testfall och en mutation med `EXIT=1`, och summan för passerade månader är oförändrad. Varje punkt (RS1)–(RS16) i kravlistan i spec 9 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens egen kryssrad och raden efter den inklistrade. Testet för svar 4a, där de kopplade förekomsterna bidrar med 0 kr i innevarande månad och i varje passerad månad, är (RS1) med dess mutationer. Testet över flera månader för förfallna förekomster är (RS5). Kompatibiliteten med dagens gränssnitt prövas i (RS13): kompatibilitetsvägen med en engångsräkning och en återkommande, dagens fältfel och fälten i `GET /api/rakningar/<dag>`. Dagens tester för kortet Räkningar i `tests/app.test.js` passerar utan ändring. Befintliga tester ändras bara enligt "Befintliga tester som ändras", paket 11, och varje ändring redovisas med filnamn och testnamn. Tre gröna `timeout 900 npm test`. |
| 12 | **Första steg (arkitekt, innan byggaren börjar):** arkitekten skriver om raderna med "paket 11" i tabellen "Meningar i tidigare delar som spec 9 gör osanna", med en hänvisning till spec 9 på samma rad, och klistrar in `grep -n "<ankaret>" ARKITEKTUR.md` för varje ankare. Arkitekten kontrollerar också att (RG9) och dess mutationer står i kravlistan efter "Användarens beslut 2026-12-01, åttonde omgången". **Delsteg 1h: räkningen i gränssnittet.** Växeln "Räkning" i formuläret för en fast kostnad, extrafälten som bara visas när växeln är på, "Markera som betald", att skapa en räkning med frekvensen "en gång", och listan Kommande räkningar med kategorins färg och ikon och förfallna obetalda räkningar i rött. Knappen `+ Ny räkning` i kortet Kommande räkningar öppnar formuläret för en utgift med växeln på (spec 9, "Kortet Kommande räkningar"). Påminnelsen vid inloggning är kortet `#reminder-card` med `reminderNoticeText`. Markeringen av kommande räkningar på översikten (svar 4, andra omgången) står i vyn Översikt, och landningssidans mening "när du klickar Betald" byts till "Markera som betald". Båda följer "Användarens beslut 2026-12-01, åttonde omgången" i `ARKITEKTUR.md`. Engångsnotisen efter migreringen visas av dagens notiskort utan ändring i `app.js`. Förfallna räkningar från tidigare månader visas med `Förföll <dag> <månad>` ur `overdueSinceText` (svar 2 och 3, 2026-11-23). **Borttagningen av kompatibiliteten från paket 11:** vägen `POST /api/rakningar` tas bort och svarar `405` med `Metoden stöds inte.`. Dagens formulär `#bill-form` och `BILL_ONE_TIME_LABEL` tas bort ur `index.html` och `app.js`, med `grep -rn` före och efter inklistrat, och `tests/helpers/dom.js` byter elementen enligt "DOM-attrappen i paket 12" i spec 9. Dagens kort Räkningar ersätts av kortet Kommande räkningar. Kopplade räkningars förfallna förekomster (svar 4a) och engångsnotisens villkor (svar 5b), fjärde omgången 2026-11-23. Förfallna förekomster för hoppade månader (beslut 40 och 42), notisens månad (beslut 41) och notisens villkor (beslut 44), femte och sjätte omgången. | byggare | Första steget är utfört och grep-utfallet är inklistrat. Varje punkt (RG1)–(RG14) i kravlistan i spec 9 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens egen kryssrad och raden efter den inklistrade. (RG9) prövar markeringen i vyn Översikt enligt "Användarens beslut 2026-12-01, åttonde omgången". Landningssidans mening säger "Markera som betald", och de spärrar som prövar landningssidans text passerar. `tests/app.test.js` har ett testfall per tillstånd i spec 9. Testdatan har räkningar med olika förfallodagar, en förfallen obetald, en förfallen betald (i postens rad, (RG4); i kortet visas en betald förekomst inte), en förfallen förekomst för en hoppad månad med `electricity` och ett `original_due_on` som skiljer sig från månadens förfallodag, och en framtida, så att varje visat fält skiljer sig från de andra (RG5). **Svar 2026-11-23:** en förfallen obetald återkommande räkning från en tidigare månad visas som en egen rad i innevarande månad, bredvid månadens vanliga, med `Förföll <dag> <månad>` i rött. Markeringen som inte bara är färg är just den texten (beslut 30). En obetald engångsräkning från en tidigare månad visas med sitt ursprungliga förfallodatum, och en betald engångsräkning från en tidigare månad visas inte. **Svar 2026-11-23, fjärde omgången:** en kopplad räkning med obetalda förfallodatum före innevarande månad visar dem som förfallna, med samma markering. Att månadens summa är densamma med och utan dem (svar 4a), att en räkning vars nästa förfallodag ligger i en senare månad inte räknas i innevarande månad (svar 3a), vilka konton som får engångsnotisen om räkningarna (svar 5b och beslut 44) och vilken månad notisen nämner (beslut 41) räknas ut av servern och prövas i paket 11, i (RS1), (RS5), (RS7) och (RS8) i spec 9; vyn visar totals och notisens text som servern ger, och (RG8) prövar att notiskortet visar texten. En förfallen förekomst för en hoppad månad visas med "Förföll <datum>" och med den fasta kostnadens kategori, färg och ikon. Att den räknas en gång i innevarande månads summa (beslut 40 och 42) prövas i (RS5). Testdatan har ett ursprungligt förfallodatum som skiljer sig från innevarande månads förfallodag. Markeringen för förfallen asserteras med hela sin tagg och sin text, inte bara med klassen. Dagens datum kommer från den frusna dagen i testerna, och inget test blir rött vid midnatt. Att månadens summa är densamma med växeln på och av prövas i (RS9). Rendering två gånger med olika data (RG5). Kontrasttabellen passerar i båda lägena. Det röda är `--fel-text`, som bara text på `--yta`, så inga nya rader i `CONTRAST_ROWS` behövs. `git diff HEAD -- src/web/style.css` är redovisad och visar att ingen ny regel har en deklaration av `background`. Vill paketet ha röd grafik eller en annan bakgrund skrivs raderna först i spec 9. Befintliga tester ändras bara enligt "Befintliga tester som ändras", paket 12: varje testfall i `tests/app.test.js` som räknas upp där stryks, ersätts eller ändras som det står, `tests/helpers/dom.js` ändras enligt "DOM-attrappen i paket 12" i spec 9, och testet för kompatibilitetsvägen ersätts av ett som kräver `405`. Användaren har sett vyn, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. |
| 13 | **Spec delsteg 2: "+ Lägg till annan".** Var knappen står i varje sektion, och att knappen i sektionen Sparande öppnar formuläret för en sparpost och aldrig gör en insättning; insättningar görs i kortet Sparmål (avgjort i spec 13 inom användarens beslut 14), att rutan återanvänder det befintliga formuläret (svar 2026-11-20, kortvyn) med räkningsväxeln från spec 9, rutans fält och felmeddelanden ordagrant, att 0 kr avvisas (svar fråga 9), hur kvartal, år och en gång lagras, att summorna är oförändrade och att kortet visar ett ungefärligt månadsbelopp (svar fråga 10), att dolda kategorier inte erbjuds, kortets uppmärkning (ikonrutnät och palett ingår inte i rutan, användarens beslut 53) och vad en ändring eller borttagning av en återkommande post gör. | arkitekt | Facittabellen för det ungefärliga månadsbeloppet har rader på båda sidor om varje avrundningsgräns. Varje felmeddelande står ordagrant. Det står uttryckligen hur rutan förhåller sig till dagens `+ Ny utgift` och att dagens formulär återanvänds. |
| 14 | **Delsteg 2a: det ungefärliga månadsbeloppet och indelningen i sektioner och kort i `src/core/`.** Ingen ny valideringsregel (spec 13, användarens beslut 53). Exporten `itemSections` i `src/core/category.js` enligt "Indelningen i sektioner och kort (paket 14)" i spec 13. Exporterna `approxMonthlyOre` och `approxMonthlyText` i `src/core/cost.js` enligt "Det ungefärliga månadsbeloppet (paket 14)" i spec 13. Paketet börjar med körningen av facittabellen. | byggare | Körningen av facittabellen i spec 13 är inklistrad, och avviker någon rad lämnas paketet tillbaka till arkitekten. Varje punkt (RL1)–(RL6) i spec 13 finns, och varje mutation ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade. För varje mutationsrad redovisas att `grep -c -F` ger `1`. Mutationer och tre gröna `timeout 900 npm test`. |
| 15 | **Utgår (spec 13, "API (paket 15 utgår)").** Rutan sparar genom dagens vägar, och `readMonth` ger redan `interval`, så ingen lagring och ingen väg tillkommer. | – | Inget byggs. Granskaren av paket 16 kräver att `git diff HEAD -- src/server` är tom. |
| 16 | **Delsteg 2c: sektionerna, korten och "+ Lägg till annan" i gränssnittet**, enligt "Gränssnittet (paket 16)" i spec 13: dagens tre listor och knappar ersätts av en sektion per typ med ett kort per kategori (användarens beslut 54 och 55). | byggare | Varje punkt (RV1)–(RV7) i spec 13 finns, och varje mutation ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade. Testerna visar att ett sparat kort syns direkt, att ändra och ta bort fungerar, att rutan bara erbjuder sektionens typ och att varje fel visas vid sitt fält. Ikonrutnät och palett ingår inte (beslut 53). Rendering två gånger med olika data (RV4). Befintliga tester ändras bara enligt "Befintliga tester som ändras, paket 16", och varje ändrat testfall redovisas med namn. `git diff HEAD -- src/server` är tom. Körningen av `timeout 300 node --test tests/tema.test.js` med de nya CSS-reglerna i en kopia är inklistrad och ger `fail 0`, innan något annat byggs. Ett kort visas bara för en kategori med poster i månaden (användarens beslut 56). Användaren har sett vyn, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. |
| 17 | **UPPSKJUTET (användarens beslut 52, 2026-12-03): byggs inte förrän användaren beställer det.** **Spec delsteg 3: kvittoskanning.** Tolkreglerna för belopp, datum och butik med svenska exempelkvitton som text, regeltabellen butik → kategori (okänd butik ger reservkategorin Övrigt, `other_variable`, enligt svar 3), hur användarens val sparas, hur OCR-motorn och språkdatan levereras från appens egen server (svar fråga 2), CSP, nedskalningen, bekräftelserutans text, meddelandet när inget belopp hittas och den nya texten i integritetspolicyn. Steget som pekar om butiksminnen till målet när en egen kategori tas bort (grundspecen, beslutet om borttagning av en egen kategori). | arkitekt | Varje exempelkvitto har det förväntade utfallet utskrivet, också kvitton med moms, växel, rabatt och flera summor. Meningen i integritetspolicyn har en rad i "lovar inget". Det står vilka adresser webbläsaren kontaktar under en skanning. |
| 18 | **UPPSKJUTET (beslut 52).** **Delsteg 3a: kvittotolken i `src/core/`.** Ur OCR-text till butik, datum och totalbelopp, utan OCR. | byggare | Varje exempelkvitto i specen är ett testfall. Rundgångstestet mot `formatSek` passerar. Stora indata avvisas snabbt. Mutationer på varje nyckelord (`Att betala`, `Totalt`, `Summa`, `Total`) och varje undantag (moms, växel). Tre gröna `timeout 900 npm test`. |
| 19 | **UPPSKJUTET (beslut 52).** **Delsteg 3b: kategorimatchning och minnet butik → kategori**, i `src/core/` och med tabell och API. | byggare | Varje butik i uppdragets lista matchas i flera stavningar (versaler, mellanslag, `ICA Kvantum`, `Apotek Hjärtat`). Okänd butik ger reservkategorin Övrigt (`other_variable`). Ett sparat användarval vinner över regeltabellen, och ägartestet passerar. När en egen kategori tas bort pekas butiksminnen som pekar på den om till målet, i samma transaktion som flytten i paket 7, enligt spec 17. Tre gröna `timeout 900 npm test`. |
| 20 | **UPPSKJUTET (beslut 52).** **Delsteg 3c: rörliga utgifter med datum, belopp, butik, kategori och källa**, och manuell inmatning utan kvitto, enligt spec 17. | byggare | En manuell rörlig utgift kan sparas, ändras och tas bort, och syns i rätt månad, kategori och summa. Källan är kvitto eller manuell. Ägartest. Tre gröna `timeout 900 npm test`. |
| 21 | **UPPSKJUTET (beslut 52).** **Delsteg 3d: leverans av OCR-motorn**, enligt svaren på fråga 1 och 2: version och storlek för Tesseract.js tas fram med `npm view` och skrivs in i teknikvalsraden i `ARKITEKTUR.md` före installationen, och därefter beroendet, serverns vägar för worker, `wasm` och språkdata med rätt `Content-Type`, och CSP. Inget gränssnitt ännu. | byggare | Varje ny statisk väg svarar `200` med rätt typ från en riktig server, och en sökväg utanför mönstret ger `404` av rätt orsak. CSP-huvudet prövas på varje sida och bryter inget befintligt test. Utdatan från `npm view` för version och storlek är inklistrad, och teknikvalsraden har version och storlek, med storleken under gränsen 15 MB, innan `npm install` körs. `npm install` från en ren katalog är körd och inklistrad. Tre gröna `timeout 900 npm test`. |
| 22 | **UPPSKJUTET (beslut 52).** **Delsteg 3e: skanningen i gränssnittet.** Knapparna på översikten och i utgiftslistan, filvalet, nedskalningen, "Läser kvittot…", bekräftelserutan med bild och redigerbara fält, "Spara utgift" och "Avbryt", och meddelandet när inget belopp hittas. Integritetspolicyns nya text. | byggare | `tests/app.test.js` prövar flödet med en attrapp för OCR-motorn: lyckad tolkning, inget belopp, avbrott och sparning. Inget anrop skickar bilden till servern. Integritetstexten är ordagrann. Användaren har provat en riktig skanning på telefon, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. |
| 23 | **Spec delsteg 4: procent.** Formlerna ur svar 1 (2026-11-22) ordagrant: Spenderat i procent är fasta kostnader plus rörliga utgifter delat med inkomsterna, och Sparat i procent är inkomsterna minus fasta kostnader minus rörliga utgifter, delat med inkomsterna. Det som ligger i sparkategorierna visas som "varav planerat sparande" inom sparat och räknas aldrig som spenderat. En fast kostnad som är räkning räknas en gång. **Användarens beslut 57–60 (2026-12-21):** Sparat visas som 100,0 % minus det visade Spenderat, så att bara Spenderat avrundas och de två visade talen alltid summerar till 100,0 % (beslut 57, preciserar beslut 16; Sparat i kronor är fortfarande inkomsterna minus utgifterna). Procent per kategori är kategorikortets andel av inkomsterna, med samma bas och avrundning som Spenderat (beslut 58), på korten i alla fyra sektionerna, också Inkomst (beslut 59), och utan inkomster visas ingen procentrad (beslut 60). Avrundningsregeln, formateringen, texterna utan inkomster, vid överskridande och när planerat sparande är större än det sparade, jämförelsen med förra månaden och vad som visas när förra månaden saknar inkomster. "Kvar att leva på" står kvar (svar fråga 11, 2026-11-20). | arkitekt | `ARKITEKTUR.md` har "Spec delsteg 4: procent" med beslut 57–60 ordagrant under "Användarens beslut 2026-12-21, trettonde omgången (bindande)". Facittabellerna för `percentTenths`, `totalsPercent`, `categoryPercentTenths`, `formatPercent` och `percentChangeText` har rader för 0 inkomster, exakt 100 %, över 100 %, avrundning på båda sidor om ,x5, negativa jämförelser, ett sparande större än 0 som inte ändrar Spenderat, ett planerat sparande som är större än det sparade, och en räkning som räknas en gång. Körningen K1 står med kommandot och utdatan ordagrant och avgör att Spenderat och Sparat avrundade var för sig inte alltid summerar till 100,0 %; regeln efter beslut 57 prövas av (PC9). Kravlistan för paket 24 har (PC1)–(PC11), (PS1) och (PS2), och kravlistan för paket 25 har (PV1)–(PV14), båda med mutationer vars ankare ska ge `1` med `grep -c -F` efter bygget. "Befintliga tester som ändras", "Det testerna inte kan pröva [spec delsteg 4]" och "Meningar i tidigare delar som spec delsteg 4 gör osanna" finns, med det paket efter vilket varje mening skrivs om. Varje text står med escape för de osynliga tecknen. |
| 24 | **Delsteg 4a: procentberäkningen i `src/core/` och förra månadens summor från servern.** Byggs enligt "`src/core/percent.js` (paket 24)", "Avrundningen och formatet (bindande)" och "Servern (paket 24)" i spec delsteg 4. Den nya modulen `src/core/percent.js` med `PERCENT_TENTHS_WHOLE`, `PERCENT_STATES`, `percentTenths`, `totalsPercent`, `categoryPercentTenths`, `formatPercent` och `percentChangeText`. Sparat i tiondels procent är `PERCENT_TENTHS_WHOLE - spentTenths` och avrundas aldrig för sig (beslut 57), och `categoryPercentTenths` ger kortets summa som andel av `totals.incomeOre` (beslut 58), för kort i alla fyra sektionerna (beslut 59), eller `null` utan inkomster (beslut 60). I servern läser `handleReadMonth` i `src/server/api.js` också förra månaden, och svaret från `GET /api/manad/<månad>` får `previousTotals` (`null` för `0000-01`), med raderna ordagrant som specen anger. Testerna: den nya `tests/percent.test.js`, `tests/month-api.test.js` (PS1), `tests/months.test.js` (PS2), och `['percent', percentModule]` i `CORE_MODULES` i `tests/money.test.js` (PC7). Inget i `src/web/` ändras. | byggare | Varje punkt (PC1)–(PC11), (PS1) och (PS2) i kravlistan för paket 24 i spec delsteg 4 finns, och varje mutation i kravlistan ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade. Det gäller särskilt mutationen där Sparat räknas och avrundas själv, i (PC3) och (PC9), mutationerna som räknar sparkategorierna in i Spenderat och drar planerat sparande från Sparat, i (PC3), och mutationen som räknar en räkning två gånger, i (PS2). (PC8) är en mätning mot en `BigInt`-referens: avviker en rad lämnas paketet tillbaka till arkitekten. Varje mutationsankare ger `1` med `grep -c -F` i sin fil efter bygget, med utdatan inklistrad; ett ankare som inte ger `1` lämnas tillbaka till arkitekten. Inga flyttal i summorna, och den enda divisionen är `divideRoundHalfUp`. Befintliga tester ändras bara enligt punkt 1 och 4 i "Befintliga tester som ändras" i spec delsteg 4 (`previousTotals` i testet för en tom månad i `tests/month-api.test.js`, och `CORE_MODULES` i `tests/money.test.js`), och varje ändring redovisas med filnamn och testnamn. `git status --porcelain -uall -- src` visar bara `src/core/percent.js` och `src/server/api.js`. Tre gröna `timeout 900 npm test`. |
| 25 | **Första steg (arkitekt, innan byggaren börjar, efter granskarens godkännande av paket 24):** arkitekten skriver om raden för spec 9:s API-tabell i "Meningar i tidigare delar som spec delsteg 4 gör osanna" (svaret har också `previousTotals`) och klistrar in `grep -n "<ankaret>" ARKITEKTUR.md`. **Delsteg 4b: procenten i gränssnittet**, enligt "Gränssnittet (paket 25)" i spec delsteg 4: kortet direkt efter summeringskortet med Spenderat och Sparat i stora siffror med ikon och belopp, raden "varav planerat sparande", den delade stapeln, jämförelsen med förra månaden ur `previousTotals` med pil, och texterna för lägena utan inkomster, vid överskridande och när planerat sparande är större än det sparade. Det visade Sparat är 100,0 % minus det visade Spenderat (beslut 57). Procent per kategori står på varje kort i alla fyra sektionerna, också Inkomst (beslut 59), som kortets andel av inkomsterna (beslut 58), räknad av `categoryPercentTenths` och aldrig i `app.js`, och utan inkomster får inget kort någon procentrad (beslut 60). Kortet Spenderat och sparat töms och döljs när `loadMonth` börjar hämta en annan månad än kortet visar, och står kvar orört medan samma månad hämtas om. "Kvar att leva på", `renderTotals` och `monthTotals` ändras inte, och ingen ny hämtning tillkommer. | byggare | Första steget är utfört och grep-utfallet är inklistrat. Varje punkt (PV1)–(PV14) i kravlistan för paket 25 finns i `tests/app.test.js`, och varje mutation ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade; (PV13):s mutation räknas som fälld enligt sin rad i kravlistan. (PV14) prövar båda fallen vid ett månadsbyte medan hämtningen pågår: kortet töms och döljs när en annan månad hämtas, och står kvar när samma månad hämtas om. Testdatan är specens: Spenderat, Sparat, planerat sparande och de tre beloppen skiljer sig från varandra, och `totals.incomeOre` skiljer sig från summan av inkomstposterna, så att basen för procent per kategori prövas. Rendering två gånger med olika data (PV7), ett misslyckat månadsbyte (PV8), ett kontobyte med sent svar (PV9) och ett månadsbyte under pågående hämtning (PV14). Befintliga tester ändras bara enligt punkt 2, 3, 5 och 6 i "Befintliga tester som ändras" i spec delsteg 4. Ett test som faller utöver det lämnas till arkitekten innan det ändras, och mutationen i (RV4) är körd mot den nya raden med kryssraden inklistrad. Innan paket 26 startar skriver arkitekten om de rader i "Meningar i tidigare delar som spec delsteg 4 gör osanna" som gäller efter granskarens godkännande av paket 25, och klistrar in grep-kontrollen. Användaren har sett kortet och procenten på korten, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. |
| 26 | **Spec delsteg 5: diagram.** De egna SVG-diagrammen byggs ut (svar fråga 1): ringdiagrammet, stapeldiagrammet för sex månader, sammanfattningen, tooltip, klick på kategori, tomt läge och den dolda tabellen. Om sparkategorierna står i ringdiagrammet över utgifter, i linje med svar 1 där sparande inte är spenderat. Att dolda kategorier syns i diagrammen (svar 4). Vilken API-väg som ger sex månader. | arkitekt | Varje tillstånd har en rad. Det står hur diagrammet är tillgängligt utan att se det, och den dolda tabellens innehåll är ordagrant. Det står hur sparkategorier och dolda kategorier visas. |
| 27 | **Delsteg 5a: ringdiagram med legend och klick.** | byggare | Testerna kräver legendens ikon, namn, belopp och procent per kategori, summan i mitten, den dolda tabellen och det tomma läget. Klick på en kategori visar dess utgifter. Tre gröna `timeout 900 npm test`. |
| 28 | **Delsteg 5b: stapeldiagram för sex månader och sammanfattningen.** | byggare | Testdata där varje månad skiljer sig från grannarna. Månadsväljaren uppdaterar båda diagrammen. Tre gröna `timeout 900 npm test`. |
| 29 | **Spec delsteg 6: räknaren**, efter användarens beslut 61–68 (2026-12-21, fjortonde omgången), som arkitekten skriver in ordagrant, och svar fråga 12 (2026-11-20). Sidan `/raknare` (filen `raknare.html`) som publik sida som indexeras och står i `sitemap.xml`, med länken Räknare i sidfoten på alla publika sidor. Texterna på räknarsidan: de som användaren godkände i frågan om räknarsidans texter, som de står, med gränserna ränta 0–50 % och löptid 1–360 månader (beslut 66, som bara gäller texterna i den frågan), och texterna i följdfrågan, som arkitekten skriver i samma stil och märker som arkitektens: sidbeskrivningen, tomtexten, korttitlarna, planens kolumnrubriker, Lån A och Lån B, delen "I din budget" med knappen och texten för utloggad (beslut 68). Formlerna för annuiteten, avrundningen och den effektiva räntan, där uppläggningsavgiften betalas med första betalningen och avgiften per månad läggs på varje betalning, båda valfria (beslut 61). Betalningsplanen, där den kvarvarande skulden bara visas som kolumnen Skuld kvar (beslut 63). Jämförelsen av två lån, Lån A och Lån B, i två kolumner, med id-prefixet `calc-b-` för Lån B, där varje lån har sin egen andel av inkomsten och sin egen knapp "Lägg till i budgeten" (beslut 62). Ansvarstexten ordagrant. Vad "Lägg till i budgeten" skapar: ett `POST` som skapar en mall i kategorin Lån & krediter (`loan`), månadsvis, med samma belopp i alla månader och `toMonth` lika med första månaden plus löptiden minus 1 (beslut 64). Beloppet är `budgetPaymentOre` (`annuityOre + monthlyFeeOre`), alltså utan uppläggningsavgift, också för ett lån på en månad (beslut 67). Tillgänglighetssidans mening blir "Startsidan och sidorna om tjänsten, utom räknaren, fungerar utan JavaScript.", med nytt datum i "Senast uppdaterad" (beslut 65). (FOT6) får ett undantag för exakt ett skript på `raknare.html`. | arkitekt | `ARKITEKTUR.md` har "Spec delsteg 6: räknaren" och beslut 61–68 ordagrant under "Användarens beslut 2026-12-21, fjortonde omgången (bindande)". Varje text på räknarsidan står under "Beslut 66 och 68: vems texten är" och är märkt som användarens (beslut 66) eller arkitektens (beslut 68). Det kända exemplet (annuitet med 8 % ränta per år, 10 månader och lånebeloppet 10 000 kr ger 1 037,03 kr per månad) står i specen med sin källa. Det står inte som kört: körningen K1 av exemplet görs först i paket 30, och K1 kräver `loanPlan`. Varje mening på räknarsidan och den ändrade meningen på Tillgänglighetssidan har en rad i "lovar inget". Indexeringstabellen och sitemap har en rad för sidan. Del 12:s ordagranna sidfotsblock och (FOT)-spärrarna har var sitt besked om hur de ändras för länken Räknare, och (FOT6):s undantag gäller exakt ett skript och bara `raknare.html`. Kravlistan i spec delsteg 6 har tre delar med mutationer: "Paket 30: `tests/loan.test.js`" med (LK1)–(LK11), "Paket 31: `tests/raknare.test.js`, `tests/helpers/dom.js` och de befintliga spärrarna" med (LP1)–(LP7) och (LP9)–(LP12), och "Paket 32: `tests/loan.test.js`, `tests/raknare.test.js` och `tests/loan-budget.test.js`" med (LP8) och (LB1)–(LB12). Det står att paket 32 kräver att paket 24 är byggt. Varje text står med escape för de osynliga tecknen. |
| 30 | **Delsteg 6a: lånekalkylen i `src/core/`**, enligt "`src/core/loan.js` (paket 30 och 32)" och delen "Paket 30: `tests/loan.test.js`" i kravlistan i spec delsteg 6. **Paketet börjar med körningen K1** av det kända exemplet under "Det kända räkneexemplet (bindande, körs i början av paket 30)". K1 kräver `loanPlan`, så `loanPlan` byggs först, men **inga tester skrivs förrän K1 är inklistrad** i beslutsloggen. Ger K1 inte `annuityOre` `103703` (1 037,03 kr per månad) lämnas paketet tillbaka till arkitekten innan något annat byggs. Kalkylen ger månadsbetalningen, totalbeloppet, den effektiva räntan och betalningsplanen med kolumnen Skuld kvar (beslut 63), med uppläggningsavgiften i första betalningen och avgiften per månad i varje betalning, båda valfria (beslut 61), fältet `budgetPaymentOre` (`annuityOre + monthlyFeeOre`, utan uppläggningsavgift, beslut 64 och 67), och valideringen med gränserna ränta 0–50 % och löptid 1–360 månader och felmeddelandena ordagrant (beslut 66). Facittabellernas rader körs mot den byggda funktionen innan testerna skrivs, och en rad som avviker lämnas tillbaka till arkitekten. Inget i `src/server/` eller `src/web/` ändras. | byggare | Körningen K1 är inklistrad med kommandot innan något test skrivs, och körningen av facittabellerna likaså. Inga tester skrevs förrän K1 var inklistrad. Varje punkt (LK1)–(LK11) i delen "Paket 30: `tests/loan.test.js`" finns, och varje mutation ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade. Testfall för 0 %, vanlig ränta, med och utan uppläggningsavgift och avgift per månad, med och utan kontantinsats, gränserna 0 och 50 för räntan och 1 och 360 för löptiden med värdena strax utanför, och det kända exemplet. Summan av betalningsplanen är lika med totalbeloppet, och kolumnen Skuld kvar är 0 på sista raden (LK4). Varje fält valideras både som sträng och som tal med samma text (LK1). Varje mutationsankare ger `1` med `grep -c -F` efter bygget, med utdatan inklistrad. `git status --porcelain -uall -- src` visar bara filer i `src/core/`. Tre gröna `timeout 900 npm test`. |
| 31 | **Delsteg 6b: den publika räknarsidan**, enligt "Sidan `/raknare` (paket 31)", "`src/web/raknare.js` (paket 31 och 32)", "Stilen i `landning.css` (paket 31)", "Server, indexering och sitemap (paket 31)", "Sidfoten och spärrarna (paket 31)" och delen "Paket 31: `tests/raknare.test.js`, `tests/helpers/dom.js` och de befintliga spärrarna" i kravlistan i spec delsteg 6: `raknare.html` med formuläret, de godkända texterna (beslut 66) och arkitektens texter ur följdfrågan (beslut 68), resultatkorten, ringdiagrammet, den utfällbara betalningsplanen där skulden bara visas som kolumnen Skuld kvar (beslut 63), jämförelsen av Lån A och Lån B i två kolumner med id-prefixet `calc-b-` för Lån B (beslut 62) och ansvarstexten, utan inloggning. Regeln `[hidden] { display: none; }` står sist i `landning.css`. `tests/helpers/dom.js` får `createRaknareDom()` och `loadRaknare`. Sidan läggs till i `STATIC_ROUTES` och `INDEXED_PATHS`, och därmed i `sitemap.xml`. Länken Räknare läggs i sidfoten på alla publika sidor (svar fråga 12, ändrar del 12:s beslut). (FOT6) får ett undantag för exakt ett skript på `raknare.html`. Tillgänglighetssidan får meningen "Startsidan och sidorna om tjänsten, utom räknaren, fungerar utan JavaScript." och nytt datum i "Senast uppdaterad" (beslut 65). | byggare | Varje punkt (LP1)–(LP7) och (LP9)–(LP12) i delen "Paket 31: …" finns, och varje mutation ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade. (LP12) prövar att regeln `[hidden] { display: none; }` står exakt en gång och sist i `landning.css`. En riktig server svarar `200` på räknarsidan utan cookie, med canonical i varje `APP_URL`-läge, och sidan står i `sitemap.xml`. Resultaten uppdateras när ett fält ändras, utan något anrop (LP3), och Lån A och Lån B räknas var för sig (LP10, LP11). Skulden visas bara i kolumnen Skuld kvar. Varje text på sidan är ordagrann enligt specen, både användarens (beslut 66) och arkitektens (beslut 68). Sidan omfattas av spärrarna för publika sidor, och sidfotens länk Räknare finns på varje publik sida och ger `200`. (FOT6) godtar exakt ett skript på `raknare.html` och avvisar ett andra skript där och varje skript på de andra publika sidorna, med mutationer som ger `EXIT=1`. Tillgänglighetssidans mening och datum är ordagranna. Ändringar i del 12:s ordagranna sidfotsblock och i befintliga spärrar står i `ARKITEKTUR.md` först. Användaren har sett sidan på mobil och dator, eller så står det uttryckligen att ingen har gjort det. Tre gröna `timeout 900 npm test`. |
| 32 | **Delsteg 6c: räknaren för inloggad användare**, enligt "Lägg till i budgeten (paket 32)", "`src/web/raknare.js` (paket 31 och 32)" och delen "Paket 32: `tests/loan.test.js`, `tests/raknare.test.js` och `tests/loan-budget.test.js`" i kravlistan i spec delsteg 6. Paketet kräver att paket 24 är byggt. Lån A och Lån B har var sin andel av månadsinkomsten och var sin knapp "Lägg till i budgeten" (beslut 62). Knappen gör ett enda `POST`, som skapar en mall i kategorin Lån & krediter (`loan`), månadsvis, med samma belopp i alla månader, också den första, och `toMonth` lika med första månaden plus löptiden minus 1 (beslut 64). Beloppet i budgeten är `budgetPaymentOre` (`annuityOre + monthlyFeeOre`), alltså utan uppläggningsavgift, också för ett lån på en månad (beslut 67). Knappen är avslagen när betalningen i budgeten är under 1 öre (`plan.budgetPaymentOre < 1`). Delen "I din budget" med knappen och texten för utloggad är arkitektens texter ur följdfrågan (beslut 68). | byggare | Varje punkt (LP8), (LP13), (LP14), (LP15) och (LB1)–(LB12) i spec delsteg 6 finns, och varje mutation ger `EXIT=1` med punktens kryssrad och raden efter den inklistrade; (LB9):s mutation redovisas med sitt utfall enligt sin rad i kravlistan. (LP3) ändras enligt raden för (LP3) i "Befintliga tester som ändras": från paket 32 kräver den exakt ett `fetch`, `GET /api/manad/<månad>` vid laddning och aldrig vid `input`. Den skapade posten har beloppet `budgetPaymentOre`, utan uppläggningsavgift, i varje månad från första månaden till och med `toMonth`, och inte efter (LB3, LB8). (LB12) prövar att knappen är avslagen när `budgetPaymentOre` är under 1 öre. Ett klick skickar exakt ett `POST`, och knappen för Lån B skickar Lån B:s värden (LB3, LB11). Utan inloggning syns ingen av de två delarna. Ägartest (LB9). Tre gröna `timeout 900 npm test`. |
| 33 | **Spec delsteg 7: färgglad design.** Tokens för både ljust och mörkt läge (svar fråga 7), grönt enligt svar fråga 6, kortens kant och ikonbubbla, rubrikfärger, gradienter, ikonuppsättningen, animationer med `prefers-reduced-motion` och layouten per brytpunkt. Kategorifärgerna från spec 3 och det röda från spec 9 är utgångspunkten. | arkitekt | Varje nytt par av text och bakgrund har en rad i `CONTRAST_ROWS` med minst 4,5:1, och grafik minst 3:1, i båda lägena. Varje spärr i `tests/tema.test.js` och `tests/hero.test.js` har ett besked om den ändras. |
| 34 | **Delsteg 7a: färger, kort och ikoner.** | byggare | Kontrasttabellen passerar i båda lägena. Inga emojis i appens uppmärkning eller kod, vilket ett test prövar. Tre gröna `timeout 900 npm test`. |
| 35 | **Delsteg 7b: animationer och responsiv layout.** | byggare | Varje animation har en regel under `prefers-reduced-motion: reduce`, vilket ett test prövar. Användaren har sett appen på mobil och dator, eller så står det uttryckligen att ingen har gjort det. (2026-12-22: ingen har sett appen på en riktig telefon. Koordinatorn, byggaren och granskaren har sett den i Chrome på en dator, i 390, 1280 och 1440 px, ljust och mörkt.) Tre gröna `timeout 900 npm test`. |
| 36 | **Delsteg 8: samlad kontroll av databas och API.** Ett test som går igenom varje ny väg med en annan användares id. En migrering från version 2 med verklig data mot PostgreSQL på trådnivå, som omfattar kategorierna (svar 2) och räkningarna (svar 5). En kontroll av att servern validerar varje fält och att inga hemligheter står i koden. | byggare | Ägartestet täcker varje rad i API-tabellen för del 13, också kategoriinställningarna och räkningsvägarna. (OW1) och (OW2) i `ARKITEKTUR.md` finns, och (TS1) i `tests/db.test.js` prövar att testerna inte kan öppna den riktiga databasen (tillagt 2026-12-22 efter granskningen). Migreringen mot PostgreSQL är körd och inklistrad, med antal rader och summor per månad före och efter. `grep` efter nycklar och lösenord i `src` och `tests` är inklistrad. Tre gröna `timeout 900 npm test`. |
| 37 | **Slutgranskning av del 13.** Hela kedjan: att befintliga funktioner fungerar som innan, varje delsteg mot uppdraget, varje svar från 2026-11-20, 2026-11-22 och 2026-11-23 mot det byggda, löftena på sidorna, kontrasten och åldrade meningar. Delsteg 3 (paket 17–22) och CSP ingår inte (beslut 52). | granskare | Beskedet är skrivet, med `sha256sum` före och efter. Det har en rad per svar från 2026-11-20, 2026-11-22 och 2026-11-23 med belägg; för beslut 1, 2 och 13 står det att de är uppskjutna (beslut 52). En lokal server är startad, och `curl -i` mot `/app`, räknarsidan, de nya statiska vägarna och varje ny API-väg är inklistrad. Sökningen efter åldrade markörer i del 13 är inklistrad. Nya fel står i `LARDOMAR.md`. |
| 38 | **README och överlämning.** Lista över ändrade och nya filer, och instruktioner för att testa räknaren. Kvittoskanningen är uppskjuten (beslut 52). | dokumentator | Listan kommer ur `git diff --stat` och `git status --porcelain -uall` mot del 12:s commit, med kommandot inklistrat. Varje instruktion är körd. `README.md` ingår i sökningen efter varje ändrad användartext. |

**Stående regel:** granskaren körs efter varje paket, alltså efter paket 1–36 och
inte bara som paket 37. Ett paket startar först när granskarens skriftliga besked
om det föregående finns.

**Beslut av koordinatorn 2026-12-22 (användaren bad om att allt byggs klart inom fem timmar): paketen byggs i par.** Paren rör olika filer, utom de delade testhjälparna, och granskas tillsammans med ett gemensamt besked. Nästa par startar först när beskedet för det föregående finns:

- paket 24 och 30 (båda byggda 2026-12-21)
- paket 25 (appen) och 31 (den publika räknarsidan)
- paket 27 och 28 (diagrammen) och 32 (räknaren för inloggad)
- paket 34 och 35 (designen)
- paket 36, därefter slutgranskningen (37) och README (38)

**Ändrat 2026-12-22 efter att användaren bett om högre tempo:** paket 25 och 31 granskas var för sig så snart de är klara. Delarna av paket 27 och 28 i `src/core/` och `src/server/` och hela paket 36 byggs medan paket 25 och 31 pågår, eftersom de rör andra filer. Gränssnittsdelen av paket 27 och 28 startar när paket 25 och spec delsteg 5 är godkända. Ändrar granskningen av specen något som redan är byggt rättas bygget efter specen. Varje paket granskas som förut.

**Ändrat 2026-12-22 kl. 12:30 efter att användaren på nytt bett om högre tempo:** paket 34 och 35 byggs av samma byggare och startar medan paket 27 och 28 granskas mot en fryst kopia. README (paket 38) påbörjas samtidigt och kompletteras sist. Slutgranskningen (paket 37) startar först när alla paket är godkända, och prövar det färdiga trädet.

**Läget 2026-12-22 kl. 13:40:** paket 23–25, 26–28, 29–32 och 33–36 är byggda och granskade, och slutgranskningen (paket 37) har godkänt del 13. Hela sviten är grön tre gånger på den slutliga koden. Paket 17–22 (kvittoskanningen) är uppskjutna av användaren.

Tillägg utanför den ursprungliga planen, alla efter fynd i granskningarna: (SM13), (MB1)–(MB3), (KB1) och (TS1).

Kvar att göra, inget av det hindrar publicering:
- Test för `signedOut` medan hämtningen efter en formulärinloggning väntar (sista posten i LARDOMAR.md).
- Användaren avgör om egna kategorier ska nämnas i integritetspolicyn.
- Användaren avgör om luckan U3 i färgspärren också godtas för de nya at-blocken från paket 35.
- Ingen har provat appen på en riktig telefon, i andra webbläsare än Chrome eller mot Neon.
- En räkning som har markerats som betald går inte att ångra i appen. Det har aldrig ingått i planen.

Specarna för paket 26 och 33 skrivs medan paket 24 och 30 granskas, eftersom de inte ändrar någon kod.

Där en rad kräver `timeout 900 npm test` godtas ett körskript som kör exakt samma testfiler (`tests/**/*.test.js`), en process per fil och med ett tak för hur många databastester som körs samtidigt. Skälet är minnet på datorn. Redovisningen har antalet testfiler, `fail` och `EXIT=` för varje omgång. Mutationer körs mot de testfiler som laddar den ändrade modulen eller läser filen, och en mutation som överlever körs om mot hela sviten.

**Stående regel (svar 7, andra omgången):** appen ska fungera och gå att använda efter varje paket. Alla tester körs efter varje paket (`timeout 900 npm test`, med `ℹ fail` och `EXIT=` inklistrade). Ingen `git push` till main förrän paketet är granskat och testat, eftersom Render publicerar automatiskt vid varje push.

## Beslut för arkitekten (del 13)

1. **Begreppsmodellen.** Hur "inkomst, fast kostnad och rörlig utgift" förhåller
   sig till dagens `kind` (`income`, `expense`, `saving`), till mallar och
   engångsposter, och till räkningar. Var sparande hamnar. Om rörliga utgifter
   blir en ny tabell eller en utvidgning av `month_items`. Beslutet ska säga vad
   som händer med varje befintlig rad. Svar 5 (2026-11-22) avgör att en räkning
   är en egenskap på en post och inte en egen post.
2. **Migreringar.** Formen på stegvisa migreringar efter version 2, hur ett steg
   som misslyckas lämnar databasen, och hur samma steg körs mot Neon och PGlite.
   Varje steg ska kunna köras flera gånger utan dubbletter (svar 2, 2026-11-22).
3. **Kategoriernas ägare och lagring.** Om standardkategorierna står i
   `src/core/` och bara egna kategorier och inställningar i databasen, eller om
   varje användare får en egen kopia. Om budgettaken ska nycklas på kategorins id
   i stället för på dagens nyckel. Vad som händer med poster och budgettak när en
   kategori döljs eller tas bort är avgjort av svar 4 (2026-11-22).
4. **Omräkning till månadsbelopp.** Hur kvartal och år visas i översikten utan
   att dagens summa per månad ändras för befintliga användare, och avrundningen i
   heltal öre.
5. **Ikoner.** Om ikonerna blir inline-SVG i projektet (som i del 4) eller ett
   bibliotek, efter användarens svar. Formatet på ikonnyckeln och var SVG-koden
   bor, så att `src/core/` inte innehåller uppmärkning.
6. **OCR och CSP.** Hur Tesseract.js, dess worker, `wasm` och språkdatan når
   webbläsaren, och den Content-Security-Policy som följer av det. CSP gäller
   alla sidor och får inte bryta JSON-LD, delningskort eller befintliga test.
7. **Räknarens plats.** Adress, om sidan indexeras, om den får sidfoten från del
   12, och hur samma sida visar extra delar för en inloggad användare utan att
   `/app` blir publik.
8. **Felmeddelanden och tillstånd.** Varje ny text mot användaren står ordagrant i
   `ARKITEKTUR.md`, och varje vy har en tabell över sina tillstånd.
9. **Kategoriinställningarnas lagring.** *(2026-11-23: grundspecen avgjorde inte var vyn Inställningar → Kategorier ligger i appen. Den delen avgörs i paket 3, kategorispecen.)* Hur dold, visningsnamn, ikon och färg
   lagras per konto utan att den interna nyckeln ändras, var vyn Inställningar →
   Kategorier ligger i appen (dagens vyer är `#month-view`, `#overview-view` och
   `#account-view`), och hur flytten vid borttagning av en egen kategori görs i en
   transaktion.
10. **Räkning och fast kostnad.** *(Avgjort i grundspecen.)* Om räkningsfälten blir kolumner på posten eller
    en egen tabell som pekar på posten (svar 5 tillåter båda, men beloppet får
    bara finnas på ett ställe), i vilken typ en räkning med frekvensen "en gång"
    räknas, och hur påminnelsen visas.

## Öppna frågor till användaren (besvaras före paket 1)

1. **Nya beroenden.** Uppdraget nämner Tesseract.js, Chart.js och Lucide.
   `CLAUDE.md` tillåter bara `pg` och `@electric-sql/pglite`, och del 4 valde
   inline-SVG och inga externa resurser. Appen har redan egna SVG-diagram
   (`app.js` rad 556 och 1472). Förslag: Tesseract.js tillåts, eftersom OCR inte
   går att bygga själv; diagrammen byggs ut i egen SVG och ikonerna ritas som
   inline-SVG, utan Chart.js och Lucide. Vill du det, eller ska alla tre
   tillåtas? Och ska de levereras från appens egen server eller från en CDN?
2. **Var OCR-motorn och språkdatan hämtas.** Tesseract.js hämtar worker-kod,
   `wasm` och språkdatan för svenska, som är flera megabyte. Ska allt ligga på
   appens egen server (ingen tredje part ser att någon skannar, men större
   driftsättning på Renders gratisnivå), eller hämtas från en extern adress? En
   extern adress måste stå i integritetspolicyn, och appen har i dag ingen
   säkerhetspolicy (CSP), så en sådan skulle införas i samma steg.
3. **Rörliga utgifter och egna kategorier mot det som finns.** Appen har i dag
   återkommande poster (mallar), engångsposter med datum och kommentar,
   räkningar och sex fasta kategorier (Boende, Prenumeration, Försäkring,
   Transport, Lån, Övrigt). Ska en rörlig utgift vara samma sak som dagens
   engångsutgift, eller något nytt? Ska de sex gamla kategorierna föras över till
   de nya, och i så fall: vart går Prenumeration (till Streaming?) och Lån, som
   saknas i den nya listan? Ska samma utgift aldrig kunna stå både som räkning
   och som fast kostnad?
4. **Planer.** Ska de nya funktionerna vara gratis för alla, som allt annat sedan
   del 10 ("alla funktioner ingår"), eller ligga bakom en plan?
5. **Ordningen.** Ska uppdragets ordning 1–8 gälla? Planen föreslår två avsteg:
   en migrationsmekanism byggs först, och databas och API byggs i varje delsteg i
   stället för sist. Vill du hellre prioritera något, till exempel räknaren eller
   kvittoskanningen först?
6. **Grönt.** Del 9 tog bort allt grönt på ditt beslut 2026-10-14, och ett test
   förbjuder grönt i stilen. Uppdraget vill ha grönt för Inkomster. Ska grönt
   tillåtas igen (för inkomster, eller också i kategoripaletten), eller ska
   inkomster få en annan färg?
7. **Mörkt tema.** Appen följer i dag enhetens inställning för ljust eller mörkt
   läge. Ska appen alltid vara mörk, eller ska det nya gälla det mörka läget
   medan det ljusa finns kvar?
8. **Hushåll.** Uppdraget säger "per användare/hushåll", men appen har inga
   hushåll: allt sparas per konto. Räcker per konto i del 13, eller ska delat
   hushåll byggas (det är ett eget, stort steg)?
9. **0 kr och "en gång".** Ska ett belopp på 0 kr verkligen kunna sparas? I dag
   kräver varje tabell mer än 0. Och ska "en gång" vara en post i en enda månad,
   som dagens engångspost?
10. **Kvartal och år i översikten.** I dag räknas en kvartalspost bara i den
    månad den dras. Uppdraget vill att den räknas om till månadsbelopp i
    översikten. Gäller det bara de nya korten, eller också befintliga
    återkommande poster? Ska "Kvar att leva på" för en månad då också ändras?
11. **Sparande i procenten.** Appen har en egen typ Sparande. Räknas sparande som
    utgift i "Spenderat", eller räknas "Sparat" som inkomster minus utgifter, där
    sparandet då ingår i det sparade? Och ska "Kvar att spendera" ersätta dagens
    "Kvar att leva på" eller visas bredvid?
12. **Räknarens sida.** Ska räknaren vara en publik sida som Google får indexera
    och som syns i sitemap, och ska den få en länk från landningssidan eller
    sidfoten? Sidfoten i del 12 utesluter uttryckligen "Räknare" på ditt beslut.
13. **Kvittobilden i bekräftelserutan.** Bilden visas bara i webbläsaren och
    sparas inte. Godtar du att kvittotexten som läses ut (butik, datum, belopp)
    sparas, men inte resten av texten?

## Risker

- **Uppdraget är stort och rör nästan varje fil.** 38 paket med granskning efter
  varje. Risken är att befintliga funktioner går sönder i tysthet. Det märks på
  att befintliga tester ska passera oförändrade, och ett test som måste ändras
  ändras i `ARKITEKTUR.md` först.
- **Migreringen förstör eller tappar data i drift.** Dagens `migrate` kan inte
  ändra en tabell. Det märks i paket 2, med testet som startar från en databas i
  version 2 med data, i paket 5 och 11 på antal rader och summor före och efter,
  och i paket 36 mot PostgreSQL.
- **Kategoribytet ändrar dagens budgettak, rapporter och CSV.** De är nycklade på
  de sex gamla nycklarna. Det märks i paket 5 och 6 på befintliga tester för
  rapport och CSV.
- **Gamla poster passar inte den nya kategorins typ.** Dagens sex kategorier
  gällde inkomster, utgifter och sparande lika, men i svar 1 hör Boende, Lån och
  de andra till typen fast kostnad. En inkomst med kategorin `housing`, ett
  sparande med `loan` och alla poster med `other` avgörs inte av svar 2. Det
  märks i paket 1, där mappningstabellen ska ha en rad för varje sådant fall, och
  användaren godkänner raderna innan paket 5 (fråga 1 i andra omgången, besvarad 2026-11-22).
- **"Per användare/hushåll" i svar 4.** Svaret 2026-11-20 på fråga 8 säger att
  inget delat hushåll byggs och att allt sparas per konto. **Kategoriinställningarna
  sparas per konto** tills användaren säger något annat. Det märks i paket 3 och
  7, där specen och ägartestet ska säga per konto.
- **Räkningarnas migrering ändrar summorna eller räknar dubbelt.** Om dagens
  räkningar inte räknas i månadens summa ändrar sammanslagningen "Kvar att leva
  på" för befintliga användare, och om en användare har samma utgift både som
  mall och som räkning blir den dubbel efter migreringen. Svar 2 kräver att inga
  belopp ändras, och svar 5 att inget räknas dubbelt. Det märks i paket 9, där
  specen ska säga vad som händer med summorna, och i paket 10 och 11 på testet att
  en räkning räknas en gång och på summorna före och efter (frågorna 2 och 3 i andra
  omgången, besvarade 2026-11-22, och fjärde omgången, besvarad 2026-11-23).
- **Status per månad ersätter "Betald flyttar fram".** Räkningarna flyttar i dag
  fram förfallodagen när de markeras som betalda, och landningssidan säger det.
  Det märks i paket 9 på raderna i "lovar inget" och i paket 11 på migreringen av
  dagens betalda räkningar.
- **Förfallna räkningar i rött.** Rött måste ha rader i `CONTRAST_ROWS` i både
  ljust och mörkt läge, med minst 4,5:1 för text och 3:1 för grafik, och
  markeringen får inte bygga på enbart färg: en text eller ikon ska säga att
  räkningen är förfallen. Det märks i paket 9 (spec), 12 (testet som kräver
  markeringens text) och 34 (kontrasttabellen). Att en räkning är förfallen
  beror på dagens datum, så testerna använder den frusna dagen.
- **Procentformeln ändras.** Svar 1 räknar sparkategorierna som sparat och aldrig
  som spenderat, och visar dem som "varav planerat sparande". Körningen K1 i spec
  delsteg 4 visade att Spenderat och Sparat avrundade var för sig inte alltid
  summerar till 100,0 %, och användaren beslutade 2026-12-21 att Sparat visas som
  100,0 % minus det visade Spenderat (beslut 57). Procent per kategori är
  kategorikortets andel av inkomsterna (beslut 58), på korten i alla fyra
  sektionerna, också Inkomst (beslut 59), och utan inkomster visas ingen
  procentrad (beslut 60). Det märks i paket 24 på mutationen som räknar sparandet
  in i Spenderat och på mutationen där Sparat räknas och avrundas själv, i (PC3)
  och (PC9), som båda ska ge `EXIT=1`, och i paket 25 på (PV12) och (PV13), som
  kräver procentraden på korten med inkomster och ingen rad utan, och på (PV14),
  som kräver att kortet Spenderat och sparat inte står bredvid fel månads namn
  medan en hämtning pågår.
- **Kategorin Sparmål och funktionen Sparmål.** Svar 1 har kategorin Sparmål
  (`goals`), och appen har redan sparmål med insättningar (`goals`,
  `goal_deposits`). Blir de två olika saker kan samma pengar räknas två gånger.
  Det märks i paket 1, där begreppsmodellen ska säga hur de hänger ihop (fråga 4
  i andra omgången, besvarad 2026-11-22).
- **OCR går inte att pröva i testerna.** Tesseract körs i webbläsaren, och ingen
  agent kan fotografera ett kvitto. Tolken prövas på text, och flödet med en
  attrapp. Användaren ska prova en riktig skanning på telefon, och granskaren
  skriver uttryckligen om det inte har gjorts.
- **OCR-motorn blir för tung.** Språkdata och `wasm` är flera megabyte, och Renders
  gratisnivå somnar. Det märks i paket 21 på storleken och på svarstiden från en
  riktig server.
- **CSP bryter befintliga sidor.** En ny säkerhetspolicy kan stoppa skript, stilar
  eller bilder som fungerar i dag. Det märks i paket 21 på befintliga
  sidtester och på en `curl -i` mot varje sida.
- **Grönt och färgspärrarna.** Användaren har tillåtit grönt igen (svar fråga 6,
  2026-11-20), men (FA1)–(FA8) förbjuder det tills `ARKITEKTUR.md` och testerna
  har skrivits om. Det märks direkt i paket 6 och 34.
- **Räknaren ger fel siffror.** Annuitet och effektiv ränta räknas med flyttal,
  och ett fel här är ett fel om pengar. Det märks på det kända räkneexemplet och
  på kravet att betalningsplanen summerar till totalbeloppet (paket 30).
- **Sidan lovar mer än appen gör.** Integritetspolicyn om kvittobilden,
  räknarens ansvarstext, meningarna om räkningar och eventuella nya meningar på
  landningssidan. Det märks på raderna i "lovar inget".
- **Ingen agent kan se designen.** Färger, animationer och layout på mobil går inte
  att se i testerna. Användaren tittar efter paket 6, 8, 12, 22, 25, 28, 31 och
  35.
- **Numreringen ändrades 2026-11-22.** En agent som läser en äldre redovisning
  eller en hänvisning i `ARKITEKTUR.md` till de gamla paketnumren 7–32 hamnar på
  fel paket. Det märks när arkitekten skriver kravlistorna: varje hänvisning till
  ett paketnummer i del 13 ska använda de nya numren.

## Användarens svar på de öppna frågorna (2026-11-20)

Svaren är bindande för paket 1 i del 13. Frågor som inte står här är obesvarade, och arkitekten lämnar dem tillbaka i stället för att välja själv.

- **Fråga 1, beroenden:** bara Tesseract.js tillåts. Diagram och ikoner byggs vidare i egen SVG. Inget Chart.js och inget Lucide. Tesseract får en rad i teknikvalstabellen, och raden i `CLAUDE.md` om tillåtna beroenden uppdateras.
- **Fråga 2, OCR-filerna:** worker, wasm och svensk språkdata levereras från appens egen server. Ingen extern adress används.
- **Fråga 3, kategorier:** de befintliga kategorierna mappas till närmaste nya kategori. Arkitekten skriver en mappningstabell, en rad per gammal nyckel, som användaren godkänner innan migreringen byggs.
- **Fråga 4, planer:** allt är gratis för alla.
- **Fråga 5, ordningen:** uppdragets ordning 1–8 gäller, med migrationsmekanismen först (paket 2), som planen föreslår.
- **Fråga 6, grönt:** grönt tillåts igen. Del 9:s förbud och färgspärrarna (FA1)–(FA8) skrivs om i ARKITEKTUR.md innan något grönt byggs.
- **Fråga 12, räknaren:** räknaren blir en publik sida, indexeras i `sitemap.xml` och länkas från sidfoten. Det ändrar beslutet i del 12.
- **Fråga 11, procent:** sparposter räknas som sparat. Spenderat = utgifter / inkomster, och Sparat = (inkomster − utgifter) / inkomster. "Kvar att leva på" står kvar.
- **Kortvyn:** vyn med kort per kategori, och "+ Lägg till annan" i varje sektion, byggs nytt i månadsvyn och återanvänder det befintliga formuläret.
- **Fråga 7, tema:** både ljust och mörkt läge finns kvar och följer systemets inställning. Den färgglada designen görs för båda lägena.
- **Fråga 8, hushåll:** allt sparas per konto, som i dag. Inget delat hushåll byggs.
- **Fråga 9, belopp:** en post måste vara större än 0 kr, som i dag. 0 kr tillåts inte. "En gång" betyder en post i en enda månad.
- **Fråga 10, kvartal och år:** posten räknas fortfarande i den månad den dras, så summor, "Kvar att leva på" och procent är oförändrade. Kortet visar dessutom ett ungefärligt månadsbelopp ("≈ X kr/mån") som extra information.
- **Fråga 13, kvittot:** bara butik, datum och belopp sparas. Bilden och resten av kvittots text sparas aldrig.

## Användarens svar 2026-11-22

Användaren svarade på arkitektens frågor från paket 1. Svaren är bindande och står
ordagrant i
`C:\Users\<användare>\AppData\Local\Temp\claude\90c2e8f476ff293d\032cef7a-2139-46ff-8c10-b35db91c358b\scratchpad\svar-2026-11-22.md`.
Filen ligger i scratchpad och kan försvinna, så svaren sammanfattas troget här.
Arkitekten skriver in dem ordagrant i `ARKITEKTUR.md` i paket 1. Där svaren säger
emot svaren 2026-11-20 gäller de nya, utom för hushåll (se Risker).

1. **Nya kategorier.** Interna nycklar på engelska i kod och databas, svenska namn
   i gränssnittet. Namn, typ och nyckel:
   - Inkomst (`income`): Lön `salary`, Barnbidrag `child_benefit`, Underhåll
     `maintenance`, Bostadsbidrag `housing_allowance`, Övrig inkomst
     `other_income` (reserv).
   - Fast kostnad (`fixed`): Boende `housing`, El `electricity`, Mobil `mobile`,
     Internet `internet`, Bil/Transport `transport`, Försäkringar `insurance`,
     Streaming & prenumerationer `subscription`, Lån & krediter `loan`, Övrig fast
     kostnad `other_fixed` (reserv).
   - Rörlig utgift (`variable`): Mat & dagligvaror `groceries`, Restaurang & café
     `restaurants`, Kläder `clothing`, Hälsa & apotek `health`, Nöje
     `entertainment`, Hem & inredning `home`, Barn `children`, Övrigt
     `other_variable` (reserv).
   - Sparande (`savings`): Buffert `buffer`, Sparmål `goals`, Pension & fonder
     `investments`, Övrigt sparande `other_savings` (reserv).

   Sparande räknas som sparat och inte som spenderat. Spenderat i procent är fasta
   kostnader plus rörliga utgifter delat med inkomsterna. Sparat i procent är
   inkomsterna minus fasta kostnader minus rörliga utgifter, delat med
   inkomsterna. Det som läggs i sparkategorierna visas som "varav planerat
   sparande" inom sparat.
2. **Flytt av befintliga kategorier.** `housing` blir Boende, `subscription`
   Streaming & prenumerationer, `insurance` Försäkringar, `transport`
   Bil/Transport och `loan` Lån & krediter, alla med samma nyckel. Befintlig data
   migreras så att inget försvinner och inga belopp ändras. Migreringen kan köras
   flera gånger utan att skapa dubbletter. Okända gamla kategorier flyttas till
   reservkategorin för sin typ.
3. **Reservkategori per typ.** Övrig inkomst, Övrig fast kostnad, Övrigt och
   Övrigt sparande. De används när en kategori saknas, inte går att tolka (till
   exempel en okänd butik vid kvittoskanning) eller när en egen kategori tas bort
   och har poster kvar. De kan inte döljas eller tas bort.
4. **Dölja och byta namn.** (Preciseras av användarens beslut 45 och 46, 2026-11-29: ett kategorinamn som en annan kategori redan har avvisas, och Sparmål kan inte döljas; se "Användarens svar 2026-11-29, sjunde omgången".) Användaren kan dölja standardkategorier och visa dem
   igen under Inställningar → Kategorier, och byta visningsnamn, ikon och färg på
   standardkategorier. Den interna nyckeln ändras aldrig. Standardkategorier kan
   bara döljas, egna kategorier kan tas bort. Döljs en kategori med poster finns
   posterna kvar och syns i historik, diagram och summor, och en varning visas
   innan. Tas en egen kategori med poster bort frågar appen om posterna ska
   flyttas till en annan kategori eller till reservkategorin, och ingen data får
   försvinna utan att användaren har bekräftat. Inställningarna sparas "per
   användare/hushåll", vilket i del 13 betyder per konto (se Risker).
5. **Räkning och fast kostnad är en post.** En fast kostnad kan markeras som
   räkning med en växel och får då förfallodag, påminnelse ett antal dagar innan
   (förval 3 dagar), status per månad (Obetald eller Betald, med knappen "Markera
   som betald") och en valfri anteckning för OCR-nummer eller bankgiro. Posten
   räknas en gång i summor, procent och diagram. En räkning som inte är fast (till
   exempel tandläkare eller en engångsfaktura) skapas med frekvensen "en gång" och
   räknas som utgift i den månad den förfaller. Listan "Kommande räkningar" visar
   alla poster som är markerade som räkning, sorterade på förfallodag, med
   kategorins färg och ikon, och förfallna obetalda räkningar i rött. Finns det
   separata tabeller för räkningar och fasta kostnader ska de kopplas ihop, så att
   en räkning pekar på sin fasta kostnad i stället för att duplicera beloppet,
   eller slås ihop, och befintlig data migreras utan att något försvinner. Det ska
   finnas tester som visar att en fast kostnad som också är räkning bara räknas en
   gång i månadens totalsumma.

## Användarens svar 2026-11-22, andra omgången

Svaren är bindande och står ordagrant i `C:\Users\<användare>\AppData\Local\Temp\claude\90c2e8f476ff293d\032cef7a-2139-46ff-8c10-b35db91c358b\scratchpad\svar-2026-11-22-b.md`. Scratchpad kan rensas, och sammanfattningen här gäller.

1. **Kategorier som inte passar:** gamla `other` och poster vars typ inte passar den nya kategorin går till reservkategorin för sin egen typ (utgift till Övrigt, eller Övrig fast kostnad om posten är fast; inkomst till Övrig inkomst; sparande till Övrigt sparande). Migreringen loggar hur många poster som flyttades och varifrån.
2. **Befintliga räkningar:** alternativ b med exakt matchning. En räkning som stämmer exakt med en fast kostnad (namn, belopp, frekvens och förfallodag) kopplas ihop med den. Annars blir den en ny post (Övrig fast kostnad, eller Övrigt om den gäller en gång) från och med innevarande månad. Passerade månader ändras inte, och "Kvar att leva på" i historiken är exakt som innan. En engångsnotis visas: "Dina räkningar räknas nu in i månadens budget från och med november." Månaden är den då migreringen körs. (Preciserat av svaren i fjärde omgången, 2026-11-23: matchningen enligt svar 1c och 2a, startmånaden enligt svar 3a och notisens villkor enligt svar 5b, och av femte och sjätte omgången: NFC i namnen (beslut 39 och 43), notisens månad, som är den tidigaste månad där en ny rad räknas och inte alltid migreringsmånaden (beslut 41), och notisens villkor (beslut 44).)
3. **Sparmål:** kategorin Sparmål kopplas till dagens sparmål med insättningar. En insättning räknas som sparande i Sparmål den månad den görs, utan dubbelräkning, och befintliga insättningar behåller datum och belopp.
4. **Påminnelser:** bara i appen tills vidare (Kommande räkningar, en markering på översikten och en notis vid inloggning). Byggs så att e-post via Resend kan läggas till senare utan omskrivning. Ingen e-post skickas nu.
5. **Dölja egna kategorier:** ja, med samma regler som standardkategorier.
6. **Budgettak vid borttagning:** taket följer med posterna. Saknar målet tak flyttas det dit. Har målet redan ett tak behålls det, och användaren ser vad som hände ("Budgettaket för Gym togs bort. Övrigt behåller sitt tak på 1 500 kr."). Användaren tillfrågas alltid innan något tas bort.
7. **Ordningen:** räkningspaketen före "+ Lägg till annan" är godkänt, på villkor att appen fungerar efter varje paket, att alla tester körs efter varje paket och att inget pushas till main förrän paketet är klart och testat.

## Användarens svar 2026-11-23, tredje omgången

Svaren är bindande och står ordagrant i `C:\Users\<användare>\AppData\Local\Temp\claude\90c2e8f476ff293d\032cef7a-2139-46ff-8c10-b35db91c358b\scratchpad\svar-2026-11-23.md`. Scratchpad kan rensas, och sammanfattningen här gäller. Arkitekten skriver in dem ordagrant i `ARKITEKTUR.md` i spec 3 och spec 9.

1. **Sparmålsinsättningar:** räknas som sparande från och med innevarande månad. Historiken lämnas orörd, med samma princip som för räkningarna. Ett uttag räknas som negativt sparande i den månad det görs. När en vanlig sparpost kan gälla samma pengar som ett sparmål, till exempel samma belopp i samma månad, visas en mjuk varning som inte blockerar: "Gäller det här samma pengar som insättningen på sparmålet Resa? Då räknas de två gånger." med knapparna "Det är olika pengar" och "Ta bort sparposten".
2. **Återkommande räkning som varit obetald sedan en tidigare månad:** den blir en obetald räkning i innevarande månad, så att den inte missas, och visar tydligt sitt ursprungliga förfallodatum, till exempel "Förföll 28 okt" i rött. Den är en separat förekomst utöver innevarande månads vanliga räkning. Ingen förekomst får räknas två gånger, och ingen får försvinna. När den markeras som betald sparas betaldatumet.
3. **Engångsräkning med förfallodag i en tidigare månad som inte matchar någon post:** som förslaget. En betald räkning sparas orörd, finns med i exporten men visas inte. En obetald räkning blir obetald i innevarande månad, med det ursprungliga förfallodatumet synligt.
4. **Texten om budgettaket:** följer resten av appen, alltså "1 500,00 kr" (i appen det `formatSek` ger, med `\u00a0`), så att allt är enhetligt. Texten gäller bara innevarande månad. Frågan om hela kronor i hela gränssnittet är en separat uppgift till senare (se "Uppgift efter del 13" sist i filen).
5. **Budgettaket på dagens Övrigt:** som arkitektens förslag följer taket med till Övrigt för rörliga utgifter (`other_variable`). Summorna får inte ändras. En engångsnotis visas: "Övrigt har delats upp i Övrig fast kostnad och Övrigt. Ditt budgettak gäller nu Övrigt (rörliga utgifter)." Användaren kan själv sätta ett tak på Övrig fast kostnad i efterhand.

## Öppna frågor till användaren (efter svaren 2026-11-22)

**De fem frågorna i den här listan (andra omgången) är besvarade 2026-11-22.** Frågorna i fjärde omgången besvarades 2026-11-23, se avsnittet "Användarens svar 2026-11-23, fjärde omgången" nedan. Svaren: fråga 1 av svar 1, fråga 2 och 3 av svar 2, fråga 4 av svar 3 och fråga 5 av svar 4.

**Inga frågor till användaren är öppna för paket 23–32 (2026-12-21).** Frågorna om procenten i spec delsteg 4 är besvarade av beslut 57–60, och räknarens frågor av beslut 61–68. Frågorna står bara i `ARKITEKTUR.md`, och svaren sammanfattas under "Användarens svar 2026-12-21, trettonde och fjortonde omgången" nedan.

Arkitekten tar med dem i paket 1 och väntar på svaren innan de paket som anges.

1. (Besvarad) **Gamla poster som inte passar den nya typen (före paket 5).** Svar 2 avgör
   fem nycklar men inte `other`, och inte poster vars typ inte passar den nya
   kategorin, till exempel en inkomst eller ett sparande med kategorin Boende.
   Förslag: varje sådan post går till reservkategorin för sin egen typ. Godtar du
   det?
2. (Besvarad) **Räkningar som redan finns som fast kostnad (före paket 11).** Har en
   användare i dag samma utgift både som återkommande post och som räkning, ska
   migreringen koppla räkningen till den befintliga posten (i så fall: när räknas
   de som samma, till exempel samma namn och belopp), eller ska varje räkning bli
   en egen fast kostnad, så att du själv tar bort en eventuell dubblett?
3. (Besvarad) **Om summorna ändras (före paket 11, bara om paket 9 visar det).** Räknas
   dagens räkningar inte i månadens summa i dag, ändrar sammanslagningen "Kvar att
   leva på" för befintliga användare. Godtar du det?
4. (Besvarad) **Kategorin Sparmål och funktionen Sparmål (före paket 5).** Ska kategorin
   Sparmål (`goals`) vara samma sak som dagens sparmål med insättningar, eller två
   olika saker?
5. (Besvarad) **Påminnelsen (före paket 9).** Ska påminnelsen X dagar innan bara synas i
   appen, eller ska den skickas, till exempel som e-post?

## Användarens svar 2026-11-23, fjärde omgången

Användaren besvarade de fem frågorna i fjärde omgången 2026-11-23: **1c, 2a, 3a, 4a och 5b.** Svaren är bindande och står ordagrant i `C:\Users\<användare>\AppData\Local\Temp\claude\90c2e8f476ff293d\032cef7a-2139-46ff-8c10-b35db91c358b\scratchpad\svar-2026-11-23-b.md`. Scratchpad kan rensas, så svaren citeras ordagrant nedan. Den bindande lydelsen i specen står i `ARKITEKTUR.md` del 13, där arkitekten skriver in svaren i spec 9 (paket 9). Vid skillnad mellan den här sammanfattningen och `ARKITEKTUR.md` gäller `ARKITEKTUR.md`, och skillnaden lämnas till projektledaren.

Inga paket är spärrade av frågor till användaren, och inga frågor om räkningsflytten är öppna. Svar 1c, 4a och 5b preciseras av femte och sjätte omgången nedan (beslut 39–44). Paket 9 är klart när Klar när för paket 9 är uppfyllt, och paket 10–12 startar som vanligt efter granskarens besked om föregående paket.

Frågorna står bara på ett ställe: i `ARKITEKTUR.md` del 13, under "Frågorna till användaren 2026-11-23, fjärde omgången". Här står bara frågans nummer, rubrik och svar.

1. (Besvarad: 1c) **Namnet vid matchning.** Svaret ordagrant: "Blanksteg först och sist ignoreras, flera blanksteg i rad räknas som ett, och versaler räknas som gemener (Unicode-medvetet, så att Å/Ä/Ö fungerar). 'El', ' el ' och 'EL' ska räknas som samma namn. Belopp, frekvens och förfallodag måste fortfarande stämma exakt, så risken för felaktig matchning är liten."
2. (Besvarad: 2a) **Vad en räkning får kopplas till.** Svaret ordagrant: "Bara en återkommande fast kostnad. En engångsräkning blir alltid en ny post."
3. (Besvarad: 3a) **En räkning vars nästa förfallodag ligger i en senare månad.** Svaret ordagrant: "Posten börjar i den senare månaden och räknas inte i innevarande månad."
4. (Besvarad: 4a) **En räkning som kopplas till en fast kostnad men har varit obetald sedan tidigare månader.** Svaret ordagrant: "De obetalda datumen visas som förfallna men räknas inte igen, eftersom kostnaden redan räknades de månaderna."
5. (Besvarad: 5b) **Vem som får notisen om att räkningarna räknas in i budgeten.** Svaret ordagrant: "Visa den bara när flytten faktiskt ändrade något, alltså när minst en räkning blev en ny post. Om allt kopplades till befintliga fasta kostnader ändrades inget i budgeten, och då behövs ingen notis."

## Användarens svar 2026-11-23, femte omgången

Användaren svarade 2026-11-23 på fråga 1–3 i femte omgången, med 1a, 2a och 3a och tillägget "Lägg till tester för alla tre fallen." Svaren står ordagrant i `C:\Users\<användare>\AppData\Local\Temp\claude\90c2e8f476ff293d\032cef7a-2139-46ff-8c10-b35db91c358b\scratchpad\svar-2026-11-23-c.md`, som kan rensas. Frågorna står bara i `ARKITEKTUR.md` del 13, under "Frågorna till användaren 2026-11-23, femte omgången (besvarade 2026-11-23)". Den bindande lydelsen är beslut 39–41 under "Användarens beslut 2026-11-23, femte omgången (bindande)". I korthet, och vid skillnad gäller `ARKITEKTUR.md`:

- **Beslut 39 (svar 1):** namnet jämförs efter Unicode NFC, före reglerna i svar 1c. En posts namn sparas i NFC när posten skapas eller ändras. Ägaren är postvalideringen i `src/core/item.js`, som byggs i paket 10. Versaler och blanksteg inuti namnet sparas som användaren skrev dem.
- **Beslut 40 (svar 2):** ett obetalt förfallodatum för en kopplad räkning i en månad där användaren hoppade över den fasta kostnaden visas som förfallet och räknas en gång i innevarande månad, som för en räkning som inte kopplas. Svaret är märkt "a", men dess text beskriver alternativ (c) i frågan, och enligt `ARKITEKTUR.md` gäller texten.
- **Beslut 41 (svar 3):** notisen nämner den tidigaste månad där någon av kontots nya rader från räkningssteget räknas, till exempel december, och inte alltid den månad migreringen körs.

## Användarens svar 2026-11-23, sjätte omgången

Användaren svarade 2026-11-23 "Som förslaget: 1a 2a 3a.", med ett tillägg till 2a. Svaren står ordagrant i `C:\Users\<användare>\AppData\Local\Temp\claude\90c2e8f476ff293d\032cef7a-2139-46ff-8c10-b35db91c358b\scratchpad\svar-2026-11-23-d.md`, som kan rensas. Frågorna står bara i `ARKITEKTUR.md` del 13, under "Frågorna till användaren 2026-11-23, sjätte omgången (besvarade 2026-11-23)". Den bindande lydelsen är beslut 42–44 under "Användarens beslut 2026-11-23, sjätte omgången (bindande)". I korthet, och vid skillnad gäller `ARKITEKTUR.md`:

- **Beslut 42 (svar 1a):** den förfallna förekomsten för en hoppad månad får den fasta kostnadens kategori, till exempel El, och inte `other_fixed`.
- **Beslut 43 (svar 2a med tillägget):** befintliga namn i `templates`, `month_items` och `bills` skrivs om till NFC först i räkningssteget (migreringssteg 4, paket 11), i stegets egen transaktion och före matchningen. En andra körning ändrar ingenting.
- **Beslut 44 (svar 3a):** notisen visas också när en kopplad räkning fick en förfallen förekomst för en hoppad månad, eftersom budgeten för innevarande månad då ändrades. Notisen visas alltså när räkningssteget skapade minst en ny rad för kontot.

Inga frågor om räkningsflytten är öppna efter sjätte omgången.

## Användarens svar 2026-11-29, sjunde omgången

Användaren svarade 2026-11-29 på två frågor som koordinatorn ställde inför paket 8. Svaren står ordagrant i `ARKITEKTUR.md` del 13 under "Användarens beslut 2026-11-29, sjunde omgången (bindande)", och reglerna står under "Unika kategorinamn och Sparmål som inte kan döljas (paket 8)". I korthet, och vid skillnad gäller `ARKITEKTUR.md`:

- **Beslut 45:** "Förbjud dubbletter (Rekommenderas)". Ett kategorinamn som en annan kategori på kontot redan har avvisas med ett svenskt felmeddelande, när en egen kategori skapas och när en kategori döps om. Namnen jämförs som för räkningar (NFC, trimning, ihopslagna blanksteg och gemener). Byggs i paket 8.
- **Beslut 46:** "Får inte döljas (Rekommenderas)". Kategorin Sparmål (`goals`) kan inte döljas: knappen `Dölj` visas inte för den, och servern avvisar ett försök. Byggs i paket 8.

## Användarens svar 2026-12-21, trettonde och fjortonde omgången

Frågorna och svaren står bara i `ARKITEKTUR.md`, ordagrant: beslut 57–60 under "Användarens beslut 2026-12-21, trettonde omgången (bindande)" och beslut 61–68 under "Användarens beslut 2026-12-21, fjortonde omgången (bindande)". Reglerna står i "Spec delsteg 4: procent" respektive "Spec delsteg 6: räknaren". Beslut 61–66 hette F1–F6 i utkastet till spec delsteg 6. I korthet, och vid skillnad gäller `ARKITEKTUR.md`:

- **Beslut 57 (procenten):** Sparat visas som 100,0 % minus det visade Spenderat. Bara Spenderat avrundas, och de två visade talen summerar alltid till 100,0 %. Byggs i paket 24 och 25.
- **Beslut 58 (procent per kategori):** procenten är kategorins andel av månadens inkomster. Byggs i paket 24 och 25.
- **Beslut 59 (sektionerna med procent):** "Alla fyra (även Inkomst)". Varje kategorikort i Inkomst, Fast kostnad, Rörlig utgift och Sparande får procentraden. Bekräftar specens val. Byggs i paket 25.
- **Beslut 60 (utan inkomster):** "Ingen procentrad". Kortet visas utan procentrad när månaden saknar inkomster. Bekräftar specens val. Byggs i paket 24 och 25.
- **Beslut 61 (räknarens avgifter, F1):** uppläggningsavgift, som betalas med första betalningen, och avgift per månad. Båda är valfria. Kalkyl i paket 30.
- **Beslut 62 (jämförelsen, F2):** två lån, Lån A och Lån B, i två kolumner, med id-prefixet `calc-b-` för Lån B. Varje lån har sin egen andel av inkomsten och sin egen knapp "Lägg till i budgeten". Paket 31 och 32.
- **Beslut 63 (skulden, F3):** den kvarvarande skulden visas bara som kolumnen Skuld kvar i betalningsplanen. Paket 30 och 31.
- **Beslut 64 (beloppet i budgeten, F4):** budgetposten har samma belopp i alla månader: ett `POST`, en mall i kategorin `loan`, månadsvis, med `toMonth` lika med första månaden plus löptiden minus 1. Paket 32.
- **Beslut 65 (Tillgänglighetssidan, F5):** meningen blir "Startsidan och sidorna om tjänsten, utom räknaren, fungerar utan JavaScript.", med nytt datum i "Senast uppdaterad". Paket 31.
- **Beslut 66 (räknarsidans texter, F6):** texterna i frågan är godkända som de står, med räntan 0–50 % och löptiden 1–360 månader. Beslutet gäller bara de texterna. Paket 30 och 31.
- **Beslut 67 (budgetposten för ett lån på en månad):** "Utan uppläggningsavgift". Budgetposten får alltid `budgetPaymentOre` (`annuityOre + monthlyFeeOre`), aldrig uppläggningsavgiften, också för ett lån på en månad. Paket 30 (fältet) och 32 (budgetposten).
- **Beslut 68 (räknarsidans övriga texter):** "Arkitekten skriver dem". Texterna i följdfrågan, alltså sidbeskrivningen, tomtexten, korttitlarna, planens kolumnrubriker, Lån A och Lån B, delen "I din budget" med knappen och texten för utloggad, skrivs av arkitekten i samma stil och märks i specen som arkitektens, under "Beslut 66 och 68: vems texten är". Paket 29–32.

## Användarens svar 2026-12-22, femtonde omgången

Frågorna och svaren står i `ARKITEKTUR.md` under "Spec delsteg 5: diagram" (beslut 72–74) och "Spec delsteg 7: färgglad design" (beslut 69–71). I korthet, och vid skillnad gäller `ARKITEKTUR.md`:

- **Beslut 69 (färgstyrka):** färgade kanter, fyllda ikonbubblor, färgade rubriker och en gradient överst; själva korten är vita respektive blå. Paket 34.
- **Beslut 70 (sektionernas färger):** Inkomst grön, Fast kostnad blå, Rörlig utgift orange, Sparande lila. Rött bara för fel och förfallna räkningar. Paket 34.
- **Beslut 71 (rörelse):** vyn tonar in och knapparna reagerar mjukt. Paket 35.
- **Beslut 72 (ringdiagrammet):** ringen visas tillsammans med dagens liggande staplar. Paket 27.
- **Beslut 73 (sex månader):** två staplar per månad, inkomster och utgifter. Paket 28.
- **Beslut 74 (sammanfattningen):** snitt för inkomster, snitt för utgifter och den dyraste månaden. Paket 28.

## Uppgift efter del 13 (inte ett paket i del 13)

**Utred hela kronor i hela gränssnittet** (svar 4, 2026-11-23): ska appen visa "1 500 kr" när ören är ,00 och behålla decimaler bara när de behövs? Det ändras överallt samtidigt eller inte alls, aldrig på ett enskilt ställe. Uppgiften startar först när del 13 är slutgranskad, och den planeras som en egen del när användaren har sagt till.

# Del 14: inloggning med engångskod via e-post, utan lösenord

**Mål:** alla loggar in med en sexsiffrig kod som mejlas, och appen har inga lösenord.

## Användarens beslut 2026-12-27 (del 14)

1. Alla, med nya och gamla konton, loggar in med en sexsiffrig engångskod som mejlas. Ett konto skapas när den första rätta koden för adressen anges. Glömt lösenord och alla sparade lösenord tas bort. Användaren vet att ingen kan logga in om mejlen inte fungerar.
2. Miljövariablerna heter exakt `RESEND_API_KEY` och `RESEND_FROM` (`noreply@hemochekonomi.se`). Användaren har lagt in båda på Render, och domänen är verifierad i Resend. `EMAIL_FROM` används inte.
3. Före push ska användaren ha fått ett riktigt mejl från dagens Glömt lösenord, eftersom migreringen tar bort lösenorden och inte går att backa.
4. Ta bort konto bekräftas med e-postadressen i stället för lösenordet (koordinatorns val, meddelat användaren).

Besluten ersätter det användaren tidigare valde: lösenord vid inloggning, kod bara vid registrering och återställningslänk. De upphäver också beslut 3 i del 10 (e-post och lösenord).

## Ram för del 14 (arkitekten preciserar)

- Migreringssteg 5 lägger till det koderna behöver och tar bort lösenorden och återställningslänkarna. Befintliga konton och all deras data finns kvar oförändrade i övrigt.
- När ett utskick misslyckas loggas orsaken på servern, utan adress, kod eller nyckel. Utvecklingsläget utan `RESEND_API_KEY`, där länken i dag skrivs i terminalen, regleras för sig i specen.
- Inga nya beroenden. Inget test skickar ett riktigt mejl, och ingen agent läser `.env`.
- Ingen push: Render publicerar från `main`. Push sker först när paket 4 är godkänt, villkoret i beslut 3 är uppfyllt och användaren har sagt till.

## Lärdomar som gäller här (del 14)

- 2026-12-22, "en mutation öppnade användarens riktiga databas": varje körning har `APPDATA` pekad till scratchpad och saknar `DATABASE_URL`. I del 14 tas också `RESEND_API_KEY` bort, så att inget mejl kan skickas.
- 2026-11-23 och 2026-12-01, om "Befintliga tester som ändras": specen räknar upp varje test som skapar ett konto, loggar in, använder ett lösenord eller läser schemaversionen, med sökningen inklistrad.
- 2026-12-03 och 2026-12-22, om kontobyte och bakåtknappen: ett sent svar, en utloggning eller en återställd sida får inte visa en annan persons adress eller uppgifter.
- 2026-11-29, om kontovillkor i SQL: koder för två adresser prövas mot varandra, så att en kod aldrig loggar in på fel konto.
- 2026-09-23 och 2026-10-14, om texter som byts: orden för lösenord och återställning söks i `ARKITEKTUR.md`, `README.md`, `render.yaml`, `.env.example`, `src` och `tests`, och varje träff åtgärdas.
- 2026-09-07 och 2026-11-19, om paketordningen: nästa paket startar först när granskaren har godkänt det förra.

## Arbetspaket (del 14)

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Spec.** Skriv "Del 14" i `ARKITEKTUR.md`: migreringssteg 5, vägarna för att begära en kod och logga in med den, kodens giltighetstid och lagring, spärrar mot gissning och mot många utskick, borttagning av konto med e-postadressen, texterna i mejlet, gränssnittet och på de publika sidorna, vad som loggas, och en kravlista med mutationer. | arkitekt | Specen har ett svar för varje fall: fel kod, utgången kod, förbrukad kod, för många försök, ny kod medan en gammal gäller, två inloggningar samtidigt med samma kod och ett utskick som misslyckas. Den säger om svaret får avslöja att en adress har ett konto, när gamla koder rensas, varifrån ett nytt kontos startmånad tas och vad som händer med sessioner som redan är inloggade. Befintliga tester som ändras är uppräknade, med ett gemensamt sätt för testerna att logga in. Meningar i tidigare delar som blir osanna är uppräknade. Granskaren har godkänt specen. |
| 2 | **Server.** Bygg migreringssteget, inloggningen med kod, borttagningen av konto med e-postadressen och loggningen av misslyckade utskick. Ta bort lösenord, registrering med lösenord och Glömt lösenord. | byggare, sedan granskare | Kravlistans serverpunkter har test och varje mutation ger `EXIT=1`. En databas i version 4 med konton och data migreras utan att något annat än lösenorden och återställningslänkarna försvinner, och ett gammalt konto når sin data med en kod. Inget konto och ingen session skapas utan rätt kod. Test med ett utbytt `fetch` visar att koden skickas med avsändaren ur `RESEND_FROM`, och att loggen saknar adress, kod och nyckel. `npm test` körs, och varje kvarvarande fel hör till en gränssnittspunkt som specen lägger i paket 3. Granskaren har godkänt. |
| 3 | **Gränssnitt.** Bygg inloggningen i `/app` i två steg, adress och kod, med ny kod och byte av adress. Ta bort lösenordsfälten, Glömt lösenord och återställningsvyn. Ändra Ta bort konto. Rätta texterna om lösenord på de publika sidorna, också i sidornas data för sökmotorer. | byggare, sedan granskare | Kravlistans gränssnittspunkter har test och varje mutation ger `EXIT=1`. Omladdning, bakåtknappen, dubbelklick och sena svar gör det specen säger. Länkarna till Skapa konto leder rätt. Ingen sida nämner lösenord, utom där specen uttryckligen säger att appen saknar dem, och ändrade policysidor har nytt datum. Flödet är provat i en webbläsare mot en lokal server, på mobil och bred skärm, utan riktigt mejl. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 4 | **Slutgranskning och README.** Granska del 14 som helhet. Uppdatera `README.md` och skriv en kort anvisning för hur användaren testar att få en kod till sin e-post. | granskare, dokumentator | Tre `npm test` i rad ger `fail 0` och exit 0. Lösenord finns bara kvar i historiska avsnitt, i migreringarna med deras tester och där specen säger det. `EMAIL_FROM` finns inte i koden, `render.yaml`, `.env.example` eller `README.md`. Anvisningen säger vad användaren ska se hos Render, i Resend och i sin inkorg, och var orsaken syns om mejlet uteblir. Granskaren har godkänt slutläget. Användaren har bekräftat att ett riktigt mejl från dagens Glömt lösenord har kommit fram och har fått frågan om push. |

## Före push: provet av dagens mejl

Den publicerade appen läser redan `RESEND_API_KEY` och `RESEND_FROM`, så användaren kan göra provet nu, utan att vänta på paketen: trycka på Glömt lösenord för ett konto som finns och kontrollera inkorgen och skräpposten. Kommer inget mejl utreds orsaken innan något i del 14 pushas.

## Risker (del 14)

- **Ingen kan logga in om mejlen inte fungerar.** Användaren har godtagt det. Provet före push visar att nyckeln, avsändaren och domänen fungerar, och loggen visar orsaken om det slutar fungera senare.
- **Migreringen går inte att backa.** Lösenorden är borta, och en äldre version av appen vägrar öppna en databas med schemaversion 5. Fel efter driftsättningen rättas framåt.
- **Ett konto vars adress är felstavad eller inte längre används går inte att nå.** Det finns inget lösenord att falla tillbaka på.
- **En sexsiffrig kod går att gissa, och vägen kan användas för att skicka många mejl till någon annan.** Spärrarna prövas med test på båda sidor om varje gräns.
- **Paket 2 utan paket 3 gör inloggningen obrukbar.** Därför pushas paketen tillsammans.
- **Många testfiler registrerar konton med lösenord och faller i paket 2.** Specens gemensamma sätt att logga in byggs först.

## Öppna frågor till användaren (del 14)

Inga som spärrar paket 1.

## Del 15: startsidan under hero (användarens beslut 2026-12-27)

Specen står i `ARKITEKTUR.md`, "Del 15: startsidan under hero". Vid skillnad gäller `ARKITEKTUR.md`.

| Paket | Agent | Uppgift | Klar när |
|-------|-------|---------|----------|
| 1. Bygg | byggare | Bygg sektionerna, skärmbilderna, stilen och sidfoten på alla publika sidor, ändra testerna som specen räknar upp, skriv `tests/startsida.test.js` och rätta `README.md`. | `npm test` ger `fail 0` och exit 0. Varje mutation i kravlistan har gett `EXIT=1`. Skärmbilder av `/` på 390, 820 och 1280 px i ljust och mörkt läge finns i scratchpad. Hero, sidhuvudet och `<head>` är oförändrade enligt `git diff`. |
| 2. Granskning | granskare | Granska paket 1 mot specen: texterna mot vad appen gör, skärmbilderna mot alt-texterna och utan e-postadress, kontrasten, tangentbordet och minskad rörelse. Skriv bekräftade fel i `LARDOMAR.md`. | Skriftligt godkännande. Användaren har sett skärmbilderna för dator och mobil innan grenen slås ihop med `main`, eftersom `main` driftsätts. |


# Del 16: Räkna i appen och artiklar på startsidan

**Mål:** inloggade får vyn Räkna med kalkylatorer för ränta på ränta, lån, sparmål och valuta, och startsidan får sektionen Populära artiklar med egna artiklar som är lätta att utöka.

## Användarens uppdrag 2026-12-28 (del 16)

Allmänt: följ det blå färgschemat och befintlig design. Rör inte startsidans sidhuvud eller hero. Del A byggs med tester före del B, och resultatet visas för användaren efter varje del.

**Del A, Räkna.** Nytt menyval "Räkna" i appen, bara för inloggade, med flikar eller kort för varje kalkylator:

1. **Ränta på ränta:** startbelopp, månadssparande, årlig avkastning (%), antal år. Visar slutbelopp, eget insatt och avkastning, och ett diagram över tid med insatt kapital mot totalt värde.
2. **Lån och amortering:** lånebelopp, ränta (%), löptid eller amortering per månad. Visar månadskostnad (ränta och amortering), total räntekostnad och en enkel amorteringsplan per år.
3. **Sparmål:** mål (kr), datum, eventuell startsumma. Visar vad som behöver sparas per månad. Knapp: "Lägg till som sparande i min budget".
4. **Valutaomräknare:** SEK mot USD, EUR och övriga vanliga valutor, med aktuell kurs ur samma källa som del B.

Krav på del A: resultaten uppdateras direkt när en siffra ändras. Belopp i svenskt format (1 234,56 kr). Beräkningarna ligger i egna funktioner med tester. Varje kalkylator har en kort förklaring, "Så räknar vi", och den lilla texten "Beräkningarna är förenklade och inte finansiell rådgivning." visas.

**Del B, artiklar.** Egna texter på svenska, ingen kopierad text. Varje artikel har en egen sida, till exempel `/artiklar/dollar-i-kronor`, och ett kort i "Populära artiklar" på startsidan. Kortet har bild, kategoribricka, rubrik, två rader ingress och "Läs mer →". Länken "Se alla artiklar →" står längst upp till höger i sektionen.

1. **"Hur mycket är en dollar i svenska kronor?"** (VALUTA): dagens kurs USD/SEK hämtad automatiskt från en öppen och tillförlitlig källa, helst Riksbanken, uppdaterad högst en gång per dag, med datum och källa. En liten omräknare i artikeln. Vad som påverkar kursen och vad det betyder för hushållet (resor, näthandel, fonder).
2. **"Bästa sättet att budgetera – så får du kontroll"** (BUDGET): steg för steg om inkomster, fasta utgifter, rörliga utgifter, sparande först och uppföljning varje månad. Avslutas med knappen "Testa i appen – gratis".
3. **"Hur fungerar ränta på ränta-effekten?"** (SPARA): ett enkelt räkneexempel och ett diagram, och "Räkna själv" som länk till kalkylatorn eller en enklare version i artikeln.

Krav på del B: ungefär 500–900 ord per artikel, enkel svenska, korta stycken och mellanrubriker. Egna illustrationer eller fria bilder, med fotograf om licensen kräver det. Unik titel, metabeskrivning och plats i sitemap. Lätt att lägga till fler artiklar, till exempel Markdown-filer i en mapp. Användaren läser artiklarna innan de publiceras.

## Koordinatorns val (meddelas användaren)

- Egna SVG-illustrationer, inga foton. Inga nya beroenden: en egen liten Markdown-tolk för det artiklarna behöver.
- Kursen (hämtning, cache och väg) byggs i del A och återanvänds i del B.
- Lånekalkylatorn återanvänder `src/core/loan.js` där det går: löptid ger annuitet, amortering per månad ger rak amortering. Den publika sidan `/raknare` ändras inte.
- Sparmålsknappen skapar en återkommande sparpost från innevarande månad till målmånaden.
- Artikel 3 får både en enkel räknare och en länk till Räkna i appen.
- Ingen push utan användarens ja, eftersom `main` driftsätts på Render.

## Det vi vet i dag

- Koordinatorns anrop 2026-12-28 till `https://api.riksbank.se/swea/v1/Observations/Latest/SEKUSDPMI` gav `200` utan nyckel, med `{"date":"2026-12-23","value":10.51086}`. `Observations/Latest/ByGroup/130` gav alla valutor i ett anrop, i kronor per en enhet, men också nedlagda serier med gamla datum (`SEKATSPMI` från 2002). Helgdagar saknar kurs.
- `loan.js` godtar högst 9 999 999,99 kr och 360 månader, och har bara annuitet. En låg rak amortering på ett stort lån tar längre tid än så.
- De publika sidorna och sitemapen räknas upp med namn i `STATIC_ROUTES`, `INDEXED_PATHS` och `PUBLIC_PAGES` i testerna. `tests/sidfot.test.js` (FOT6) tillåter ett körbart skript bara på `/raknare`.
- `/tillganglighet` säger att alla sidor om tjänsten utom räknaren fungerar utan JavaScript. En räknare i en artikel kan göra det osant.

## Lärdomar som gäller här (del 16)

- 2026-12-22, "en mutation öppnade användarens riktiga databas": varje körning har `APPDATA` pekad till scratchpad och saknar `DATABASE_URL` och `RESEND_API_KEY`. Inget test anropar Riksbanken.
- 2026-08-23 och 2026-09-02, om flyttal och `-0`: facittabeller och gränser körs innan de skrivs som bindande, och ingen funktion i `src/core/` returnerar `NaN` eller `-0`.
- 2026-11-23, om beloppsformatet: det appen visar ska gå att skriva in eller ge en text som förklarar skillnaden.
- 2026-12-03 och 2026-12-22, om kontobyte, sena svar, bakåtknappen och dubbelklick: de prövas i Räkna, och sparmålsknappen får inte skapa två lika poster.
- 2026-12-01, om "Befintliga tester som ändras": specen bygger listan på sökningar, med utdatan inklistrad.
- 2026-10-14 och 2026-12-22, om spärrar som bara ser en stavning: de skrivs efter rollen och prövas med flera stavningar. Det gäller skript, grönt och tokener på de nya sidorna.
- 2026-10-12, om löften på startsidan: varje mening om appen i artiklarna och på korten kontrolleras mot koden.
- 2026-09-07 och 2026-11-19, om paketordningen: nästa paket startar först när granskaren har godkänt det förra.

## Arbetspaket (del 16)

### Del A: Räkna

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Spec A.** Skriv "Del 16 A" i `ARKITEKTUR.md`: kalkylatorernas regler, gränser, avrundning och texter, vyn, kursens hämtning och cache, sparposten och en kravlista med mutationer. | arkitekt, sedan granskare | Specen har svar för tomma och ogiltiga fält, noll procent, målmånad som är passerad eller innevarande, redan uppnått mål, amortering som överskrider `loan.js` gränser, saknad eller gammal kurs, nedlagda serier, omstart av servern samma dag och Riksbanken som inte svarar. Den säger vilka valutor som visas och vilken kategori sparposten får. Riksbankens villkor och anropsgränser är lästa, med adressen angiven. Facittabellerna är körda av granskaren, och specen säger det. Granskaren har godkänt. |
| 2 | **Kärnfunktioner.** Bygg beräkningarna för ränta på ränta, rak amortering, plan per år, sparande per månad och valutaomräkning i `src/core/`. | byggare, sedan granskare | Varje export har direkta tester mot specens facit och på båda sidor om varje gräns, och varje mutation ger `EXIT=1`. Testerna för `loan.js` och `/raknare` passerar oförändrade. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 3 | **Valutakurs på servern.** Bygg hämtningen från Riksbanken, cachen och vägen som gränssnittet läser. | byggare, sedan granskare | Test med ett utbytt `fetch` visar att många anrop samma dag, också samtidiga, ger högst en uppdatering, att datum och källa följer med och att nedlagda serier inte visas. Fel status, trasigt svar, inget svar och helgdag ger det specen säger. Varje mutation ger `EXIT=1`. En körning mot den riktiga källan är inklistrad i redovisningen. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 4 | **Vyn Räkna.** Bygg menyvalet, vyn med kalkylatorerna, diagrammet, amorteringsplanen, förklaringarna och sparmålsknappen. | byggare, sedan granskare | Kravlistans gränssnittspunkter har test och varje mutation ger `EXIT=1`. Resultaten ändras vid varje inmatning utan knapptryck. Utloggad syns varken menyvalet eller vyn. Sparmålsknappen ger exakt en sparpost med rätt belopp, första månad och sista månad, också vid dubbelklick. Kontobyte och bakåtknappen visar inget från förra kontot. Vyn är provad i Chrome på 390, 820 och 1280 px, i ljust och mörkt läge och med tangentbord, och skärmbilderna finns i scratchpad. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 5 | **Avslut av del A.** Granska del A som helhet, uppdatera `README.md` och visa resultatet för användaren. | granskare, dokumentator | Tre `npm test` i rad ger `fail 0` och exit 0. `README.md` beskriver Räkna, kursens källa och hur ofta den uppdateras. Granskaren har godkänt slutläget. Användaren har sett skärmbilder på dator och mobil, och svaret står i `PLAN.md`. |

### Del B: artiklarna

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 6 | **Spec B.** Skriv "Del 16 B" i `ARKITEKTUR.md`: artikelfilernas format, Markdown-delmängden, sidorna, `/artiklar`, SEO, skript på artikelsidor, illustrationerna, sektionen på startsidan och kravlistan. | arkitekt, sedan granskare | Specen visar steg för steg hur en ny artikel läggs till och vilka filer som då ändras. Den säger hur otillåten Markdown, HTML i texten, dubbla adresser och okända adresser hanteras, vad artikel 1 visar utan kurs och vad räknarna visar utan JavaScript. Befintliga tester och meningar på andra sidor som ändras är uppräknade. Kortens utseende bygger på användarens bild, eller står som öppet och spärrar paket 9. Granskaren har godkänt eller fått varje punkt rättad. |
| 7 | **Artikelmotor och sidor.** Bygg tolken, artikelsidorna, listan `/artiklar`, SEO, `/app?rakna`, meningen på `/tillganglighet` och räknarna i artiklarna, (AR1)–(AR16) för paket 7. Provtexterna finns bara i testerna. | byggare, sedan granskare | Ett test lägger till en artikelfil och visar att sidan, listan och sitemapen får den utan annan kodändring. Titel och metabeskrivning är unika för varje sida. HTML och skript i en artikelfil körs aldrig. En okänd artikel ger `404`. Artikel 1 visar kurs, datum och källa ur samma cache som Räkna. Varje mutation ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 8 | **Texter och illustrationer.** Skriv artiklarna och rita en SVG till var och en. Ta bort provtexterna. | dokumentator (texter), byggare (illustrationer), sedan granskare | Varje artikel har 500–900 ord enligt en räkning som är inklistrad, och alla innehållspunkter i uppdraget. Källor för sakuppgifter om valuta står i redovisningen. Räkneexemplet ger samma tal som kärnfunktionen. Granskaren har kontrollerat varje mening om appen mot koden och sökt på utvalda meningar för att utesluta kopierad text. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 9 | **Korten på startsidan.** Bygg "Populära artiklar" med korten, länken till alla artiklar och länken i sidfoten, efter beskrivningen i `UPPDRAG.md`. | byggare, sedan granskare | Varje kort har de delar uppdraget räknar upp, och varje länk ger `200`. Sidhuvudet och hero är oförändrade enligt `git diff`. Skärmbilder på 390, 820 och 1280 px i ljust och mörkt läge är jämförda med beskrivningen i `UPPDRAG.md`. Varje mutation ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 10 | **Slutgranskning och användarens genomläsning.** Granska del 16 som helhet, uppdatera `README.md` med hur en artikel läggs till och ge användaren artiklarna att läsa. | granskare, dokumentator | Tre `npm test` i rad ger `fail 0` och exit 0. Granskaren har godkänt slutläget. Användaren har läst och godkänt varje artikel, och eventuella ändringar är införda och granskade. Användaren har sett startsidan på dator och mobil och har fått frågan om push. |

## Risker (del 16)

- **Grenen ligger ovanpå del 14 och 15.** En push av del 16 publicerar också dem, så villkoret om provmejlet i del 14 måste vara uppfyllt först.
- **Artiklarna publiceras i samma stund som `main` pushas.** Därför sker ingen push av del B före användarens genomläsning.
- **Riksbanken kan ligga nere, ändra svaret eller begränsa anropen.** Det prövas i paket 3, och sidan ska fungera utan ny kurs.
- **En cache som bara finns i minnet försvinner vid omstart.** Då kan kursen hämtas flera gånger samma dag. Spec A avgör frågan, och ett eventuellt migreringssteg ska stå där.
- **Kursen är en dagskurs, inte bankens eller kortets kurs.** Texten vid omräknaren säger det, så att användaren inte räknar med fel belopp.
- **En egen Markdown-tolk kan släppa igenom HTML.** Den prövas med flera stavningar i paket 7.
- **Ändringar av de publika sidorna fäller många befintliga tester.** Specen räknar upp dem i förväg.
- **Kortens bild kommer sent.** Bara paket 9 väntar på den.

## Öppna frågor till användaren (del 16)

1. Kan du skicka bilden av artikelkorten igen? Den kom inte fram. Den spärrar paket 9, men inget i del A.
2. Vill du att del A publiceras för sig när du har sett och godkänt den, eller ska allt vänta tills artiklarna är klara? Det avgör bara när vi frågar om push.

## Kö efter del 16: utbyggnaden i `UPPDRAG.md` (användarens uppdrag 2026-12-28)

Användaren har bett oss göra klart del 16 först och sedan fortsätta med `UPPDRAG.md`, en etapp i taget. Varje etapp börjar med en plan som användaren godkänner och slutar med skärmbilder före driftsättning.

Det som redan påverkar del 16:

- Ränta på ränta, lån och valuta ska senare också finnas som öppna sidor. Kärnfunktionerna och vyns kod i del 16 A byggs så att de går att använda utan inloggning. Sparmål kräver inloggning.
- Artikelkorten är beskrivna i ord: tre i rad, ett per rad på mobil, stor bild med rundade hörn, kategoribricka, rubrik, två rader ingress, "Läs mer →", lätt lyft och skugga vid hovring. Paket 9 kan därför byggas utan bilden.

Frågor som ställs innan den etapp de gäller:

- Uppdraget säger "Inget grönt" och också "grönt om plus" för Kvar att leva på.
- Export till Excel, PDF-checklistor och helmet kan kräva nya beroenden.

## Ändrat beslut om del 14 (användaren, 2026-12-28)

Användarens ord: "Lösenord ska finnas kvar, man ska kunna logga in med lösenord" och "man loggar in med lösenord men när man skapar ett konto förstagången får man en kod till sin mejl för att bekräfta att mailen tillhör en själv".

Det ersätter beslut 1, 3 och 4 i del 14:

1. Inloggning sker med e-post och lösenord, som i den publicerade appen (`main`). Glömt lösenord finns kvar. Ingen loggar in med en kod.
2. Ett nytt konto kräver en sexsiffrig kod som mejlas. Kontot och sessionen skapas först när koden stämmer.
3. Befintliga konton och deras lösenord fungerar oförändrade och behöver ingen kod. Migreringen tar inte bort något. Steg 5 är aldrig publicerat och får skrivas om.
4. Ta bort konto bekräftas med lösenordet, som i `main`.

Ingen push utan användarens ja. Eftersom ett nytt konto kräver ett mejl ska användaren först ha fått ett riktigt mejl från den publicerade appen.

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| L1 | Spec: skriv om del 14 efter beslutet. | arkitekt | Varje väg, text, test och åldrad mening är uppräknad. |
| L2 | Bygg server och gränssnitt, rätta de publika texterna och README. | byggare, sedan granskare | En databas i version 4 med konton och lösenord migreras och ägaren loggar in med samma lösenord. Inget konto skapas utan rätt kod. `npm test` ger `fail 0`. Flödena är provade i Chrome på mobil och dator. Granskaren har godkänt. |

L1 och L2 granskas tillsammans efter L2 (koordinatorns val 2026-12-28): koordinatorn har läst specens säkerhetsdel, och konstruktionen bygger på redan granskad kod i `main` och del 14.

### Tillägg om del 16 B (koordinatorn 2026-12-28)

Specen granskades 2026-12-28, och de sju punkterna är rättade i `ARKITEKTUR.md`. Texterna i paket 8 skrivs som utkast medan paket 7 byggs, utanför projektet, och läggs in först när paket 7 är godkänt.

Koordinatorns val 2026-12-28 efter granskningen av paket 7: rättelserna av paket 7, paket 8 (texter och bilder som utkast) och paket 9 byggs i var sin commit och granskas tillsammans, eftersom korten behöver de riktiga artiklarna för att gå att bedöma. Artikeln om budget heter `basta-sattet-att-budgetera`. Uppgiften om moms, tull och hanteringsavgift får stå i dollarartikeln, utan belopp och med länk till Tullverket (kontrollerad ordagrant mot tullverket.se samma dag).

# Etapp 1: Förtroende och säkerhet (Del 5 i `UPPDRAG.md`)

**Mål:** användaren kan radera sitt konto, hämta sin data, byta adress och logga ut överallt, och sajten har de skydd, säkerhetskopior och juridiska texter som Del 5 kräver innan den marknadsförs.

**Läge:** förslag 2026-12-28. Inget byggs förrän användaren har godkänt planen. Inventeringen bygger på läsning av koden; inget test, ingen webbläsare och ingen driftmiljö har körts för den.

## Inventering

| Krav i `UPPDRAG.md` | Läget i dag | Återstår |
|---|---|---|
| Integritetspolicy | Finns, `src/web/integritet.html`: vad som sparas, varför, Neon, Render, Resend, "inom EU", säljs inte | Land i stället för bara "EU", Resends lagring och roll, loggar och säkerhetskopior. "Försvinner direkt ur databasen" är inte hela sanningen om Neon har kvar äldre versioner. Rättas efter paket 4–6. |
| Cookies | Finns, `cookies.html`. En enda, nödvändig kaka. Ingen analys | Ingen banner behövs. Texten kontrolleras mot de nya flödena. |
| Användarvillkor | Finns, `villkor.html` | Läses om. Ändras bara det som blir osant. |
| Om oss | Finns inte. `/om` togs bort och namnet förbjöds på användarens begäran 2026-11-20 (del 12, (FOT16) och (FOT20)) | Användaren avgör, fråga 1. |
| Kontakt | Finns, `kontakt.html`: `info@hemochekonomi.se`, svar inom en arbetsdag | Uppdraget är uppfyllt med adressen. Formulär bara om användaren vill, fråga 3. |
| Radera mitt konto med e-postkod | Finns med lösenord (`deleteAccount` i `auth.js`, Mitt konto i `index.html`). Tar bort allt i en transaktion | Bekräftelse med kod. Ingen gräns finns i dag för fel lösenord här. |
| Ladda ner min data | Finns, `/api/mig/export`, en JSON-fil med budgetens tabeller | Inloggningsförsök, sessioner och IP-adresser saknas i filen. Specen avgör om de ska med eller om policyn ska säga att de inte är med. |
| Byt e-postadress | Finns inte | Kod till både gammal och ny adress. |
| Logga ut från alla enheter | Finns inte som val. Nytt lösenord avslutar alla sessioner | Knapp i Mitt konto och en väg på servern. |
| HTTPS, www och onrender | `www` omdirigerar till `https://hemochekonomi.se` (koordinatorn 2026-12-28). `server.js` omdirigerar aldrig. `APP_URL` krävs i drift | onrender-adressen är inte kontrollerad. Omdirigering dit byggs, utan att Renders hälsokontroll `/healthz` påverkas. |
| Säkerhetshuvuden | `server.js`: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, HSTS i drift | CSP saknas på sidorna (finns bara på artikelbilderna). Inga `style=`, inga `<style>` och inga skript från andra finns i `src`, bara JSON-LD i sidan. Det talar för en strikt CSP, men den ska provas i webbläsare. |
| Begränsa antal anrop | `auth.js`: inloggning, koder och Glömt lösenord, per adress och IP | De nya kodvägarna. Nyhetsbrev och formulär finns inte och får gräns när de byggs. Gränserna per IP bygger på första värdet i `X-Forwarded-For`; om en besökare kan förfalska det hos Render är inte prövat. |
| Säkerhetskopior | `README.md` säger bara att man "kopierar hos Neon" | Dagliga kopior, en beskriven återställning och ett genomfört prov. |
| `npm audit` vid varje bygge | Finns inte. `render.yaml` kör `npm ci` | Läggs i bygget. |
| Felloggning | `mail.js` och `rates.js` loggar utan adress, kod och nyckel. `server.js` skriver däremot hela felobjektet vid ett oväntat fel, och ett databasfel kan innehålla en e-postadress. `api.js` svarar `500` på många ställen utan att logga något | En gemensam loggning som visar orsaken utan personuppgifter. |
| Källa och datum på siffror | Finns för valutakursen | Inget nu. Skatt, CSN och liknande hör till etapp 3. |
| "Inte finansiell rådgivning" | Finns i Räkna, `/raknare` och artiklarna | Inget, bara kontroll. |
| Reklam märks | Det finns ingen reklam | Inget nu, hör till etapp 7. |

Kvar från tidigare granskningar och med i etappen: Glömt lösenord kan avslöja om en adress har ett konto (`429`, `502`, svarstid), och tecknet U+0000 i adress eller lösenord ger `500` i stället för `400`. Månadsvyn på små mobiler vid mycket stora belopp hör till designetappen.

## Lärdomar som gäller här

- 2026-12-22, "en mutation öppnade användarens riktiga databas": varje körning har `APPDATA` i scratchpad och saknar `DATABASE_URL` och `RESEND_API_KEY`. Provet av återställning görs aldrig mot den riktiga databasen.
- 2026-12-27, om gränserna i del 14: varje tak prövas för en IP-adress mot många adresser, för nekade begäranden, för osäkra utskick och för sista försöket.
- 2026-11-29, om kontovillkor i SQL: varje ny sats prövas med två konton.
- 2026-12-03 och 2026-12-22, om sena svar, kontobyte, dubbelklick och bakåtknappen: de prövas i de nya flödena i Mitt konto.
- 2026-12-01, om "Befintliga tester som ändras": specen bygger listan på sökningar med utdatan inklistrad.
- 2026-09-23 och 2026-11-20, om ändrade texter: gamla ord söks i `src`, `tests`, `README.md` och `ARKITEKTUR.md`, och ändrade policysidor får nytt datum.
- 2026-08-18: ett kommando skrivs i `README.md` först när det har körts. Det gäller återställningen.
- 2026-09-07 och 2026-11-19: nästa paket startar först när granskaren har godkänt det förra.

## Arbetspaket

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Spec.** Skriv etappen i `ARKITEKTUR.md`: huvuden, omdirigering, loggning, kontoflödena, gränser, eventuellt migreringssteg, säkerhetskopior, `npm audit`, texter och en kravlista med mutationer. | arkitekt, sedan granskare | Specen svarar på fel, utgången och förbrukad kod, uteblivet mejl, en ny adress som redan har konto, bara en av två koder angiven, två byten samtidigt och vad som händer med sessioner. En kod för ett ändamål kan inte användas för ett annat eller av ett annat konto. Ändrade tester och åldrade meningar är uppräknade. Användarens svar är införda, och obesvarade frågor spärrar bara sitt paket. Granskaren har godkänt. |
| 2 | **Skydd på servern.** Bygg CSP, omdirigeringen till `APP_URL`, den säkra loggningen, `400` för U+0000 och gränsen 100 000 byte för anropets kropp. | byggare, sedan granskare | Test visar huvudena på sidor, API, bilder och fel, att en för stor kropp ger `413` utan att läsas in, att en värd på `.onrender.com` omdirigeras med sökvägen kvar och att andra värdar lämnas ifred, att `/healthz` svarar `200` och att ingen omdirigering kan styras till en främmande adress. Test framkallar databasfel och visar att loggen har orsaken men ingen adress, kod, nyckel eller belopp. Alla sidor, appen, nedladdningar och JSON-LD är provade i Chrome utan CSP-fel i konsolen. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 3 | **Glömt lösenord och IP-gränser.** Stäng läckan om vilka adresser som har konto. Låt `clientIp` klara både det första och ett av de sista värdena i `X-Forwarded-For`. Bygg migreringssteg 7 med tabellerna för paket 3 och 4. | byggare, sedan granskare | Svar och status är lika för en adress med och utan konto, också vid nådd gräns och misslyckat mejl, och svaret väntar inte på något som bara görs för ett konto som finns. En databas från version 6 migreras med all data kvar. Renders dokumentation beskriver inte `X-Forwarded-For`, så `TRUST_PROXY` ändras först efter provet i drift i paket 8. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 4 | **Kontofunktioner på servern.** Bygg radering med kod, byte av e-postadress, utloggning överallt och det specen säger om nedladdningen. | byggare, sedan granskare | En radering lämnar varken kontots id eller adress i någon tabell, utom de rader för mejltaken som specen anger, och rör inte ett annat kontos rader. Upprepade raderingar nollställer inga mejltak. Adressen byts bara med båda koderna. Efter utloggning överallt ger varje gammal session `401`. Gränserna är prövade på båda sidor. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 5 | **Mitt konto.** Först, i en egen commit på servern: spärren för fel lösenord vid samtidiga anrop (FF1) och de nya taken för en ny adress (KO5). Bygg sedan gränssnittet för de fyra funktionerna, i befintlig stil. | byggare, sedan granskare | Av 30 fel lösenord samtidigt prövas högst tio, på båda vägarna. Ett konto eller en IP-adress kan inte ensam stoppa bytet till en adress. Varje flöde är provat i Chrome på 320, 390 och 1280 px, i ljust och mörkt läge och med tangentbord, med fel kod, ny kod, dubbelklick, omladdning, bakåtknapp och kontobyte. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Skärmbilder finns i scratchpad. Granskaren har godkänt. |
| 6 | **Säkerhetskopior och `npm audit`.** Inför den lösning användaren valt i fråga 4, beskriv återställningen och lägg kontrollen av beroenden i bygget. | arkitekt (val), byggare, sedan granskare | En kopia av en provdatabas är återställd steg för steg enligt `README.md`, och antalet rader per tabell är lika före och efter. Var kopiorna ligger, hur länge de sparas och vem som kommer åt dem är nedskrivet. Bygget stoppas av en sårbarhet på den nivå specen anger, och `README.md` säger vad man gör då. Utdatan från `npm audit` är inklistrad. Granskaren har godkänt. |
| 7 | **Sidorna.** Uppdatera integritetspolicyn, cookies, villkor, kontakt och eventuellt Om oss efter det som är byggt. | dokumentator (texter), byggare, sedan granskare | Varje mening är kontrollerad mot koden, leverantörens egen sida eller användarens svar, med källan i redovisningen. Land, lagringstid, kopior och leverantörer står på enkel svenska. Ändrade sidor har nytt datum. Finns Om oss är (FOT16) och (FOT20) ändrade i specen först. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 8 | **Avslut.** Granska etappen som helhet, uppdatera `README.md` och visa resultatet. Publiceringen går inte att backa med Rollback i Render: den gamla koden startar inte mot databasversion 7. Fel rättas framåt med steg 7 kvar. Är data skadad återställs Neon till före publiceringen, inom 6 timmar, och först därefter görs Rollback; allt som sparats däremellan försvinner. Se "Om publiceringen går fel" i `ARKITEKTUR.md`. | granskare, dokumentator | Användaren har fått veta detta före sitt svar om push, och tidpunkten strax före push är uppskriven i UTC. Tre `npm test` i rad ger `fail 0` och exit 0. Användaren har fått skärmbilder på dator och mobil, en lista över ändringarna, en anvisning för att prova varje funktion själv och sin egen att göra-lista. Användaren har svarat om push. Efter en push är huvudena, omdirigeringarna, ett riktigt kodmejl och IP-gränsen kontrollerade i drift, och utfallet står i `PLAN.md`. |

## Det användaren själv behöver göra

- **Före publicering:** bekräfta att ett riktigt mejl från Glömt lösenord på den publicerade sajten kommer fram. Villkoret gäller redan för den nuvarande grenen.
- **Render:** kontrollera att `APP_URL` är `https://hemochekonomi.se`, att tjänstens region är Frankfurt och att byggkommandot uppdateras efter paket 6. Se om onrender-adressen kan stängas av i inställningarna.
- **Neon:** läsa av projektets region, plan och hur långt tillbaka databasen kan återställas. Lägga in eventuella hemligheter för säkerhetskopiorna själv; de skrivs aldrig i chatten.
- **Resend:** läsa av region, hur länge mejl sparas och hur många mejl planen tillåter. De nya funktionerna skickar fler mejl.
- **DNS:** troligen inget, eftersom `www` redan omdirigerar.
- **Inkorgen `info@hemochekonomi.se`:** bekräfta att den tar emot mejl och läses.

## Frågor till användaren

1. **Om oss.** Uppdraget vill visa vem som står bakom sajten, men du bad oss tidigare ta bort namnet överallt och sidan helt. Ska sidan (a) ha ett namn, och vilket, (b) berätta om sajten utan namn, eller (c) inte finnas? Spärrar bara Om oss i paket 7. Den som ansvarar för personuppgifter ska normalt kunna identifieras i en integritetspolicy, så svaret kan också påverka den.
2. **Radera konto.** Tidigare valde du lösenord som bekräftelse, och uppdraget säger e-postkod. Ska det krävas (a) bara koden eller (b) både lösenord och kod? Spärrar den delen av paket 4 och 5.
3. **Kontakt.** Räcker mejladressen, eller vill du ha ett formulär? Ett formulär kräver skydd mot skräppost och blir ett eget paket.
4. **Säkerhetskopior.** Neons inbyggda återställning och dess gräns på gratisnivån måste kontrolleras först. Räcker den inte för dagliga kopior: vill du (a) betala för en högre nivå eller (b) ha en egen daglig kopia på en plats du väljer? Vi tar fram pris och alternativ innan du svarar. Spärrar paket 6 och meningen om kopior i paket 7.
5. **Byta adress utan tillgång till den gamla.** Med kod till båda adresserna kan den som förlorat sin gamla e-post inte byta själv. Är det rätt, eller ska det finnas en väg via kontakt?
6. **Kostnader.** Får något i etappen kosta pengar, och i så fall hur mycket per månad? Utan svar väljs bara gratis lösningar, och inget konto skapas utan att vi frågar.
7. **Publicering.** Ska den nuvarande grenen (inloggning, startsida, Räkna och artiklar) publiceras före etapp 1, eller tillsammans med den? Vi föreslår före, så att varje publicering blir mindre.

## Risker

- **CSP kan tyst stoppa något i appen.** Den provas i webbläsare på varje sida, inte bara med tester.
- **En felaktig omdirigering kan göra sajten onåbar eller få hälsokontrollen att falla.** `/healthz`, `www`, onrender och rätt adress har varsitt test, och paket 8 kontrollerar drift direkt efter push.
- **Kontofunktionerna är beroende av mejl.** Slutar Resend fungera går det inte att radera konto eller byta adress. Appen ska säga det och hänvisa till kontakt.
- **Koder för radering är känsligare än koder för nya konton.** En förväxling kan radera fel konto. Därför prövas ändamål och konto för varje kod.
- **`npm audit` kan stoppa en viktig publicering** på grund av en ny sårbarhet som inte rör appen. Specen anger nivån och hur ett undantag dokumenteras.
- **Säkerhetskopior är också personuppgifter.** De ska skyddas och rensas, och ett raderat konto finns kvar i dem tills de rensas. Policyn ska säga det.
- **`X-Frame-Options: DENY` hindrar de inbäddade kalkylatorerna i etapp 7.** Det ändras då, bara för de sidorna.
- **Texterna är inte juridisk granskning.** Vi kontrollerar att de stämmer med appen, inte att de uppfyller all lag.

## Användarens svar 2026-12-28 (etapp 1)

- Mejlet från Glömt lösenord på den publicerade sajten kom fram. Villkoret i del 14 är uppfyllt.
- Om oss (fråga 1): ingen sida byggs.
- Radera konto (fråga 2): både lösenord och kod från mejlet krävs.
- Säkerhetskopior (fråga 4): användaren bestämmer senare. Paket 6:s del om kopior och meningen i policyn väntar; `npm audit` väntar inte.
- Frågorna 3, 5 och 6 är obesvarade. Tills de besvaras gäller: mejladress utan formulär, ingen egen väg för den som förlorat sin gamla adress, och bara gratis lösningar.

Kontrollerat av koordinatorn samma dag: `http://hemochekonomi.se` ger `301` till `https`. `https://hemochekonomi.onrender.com/` ger `404` med `no-server`, så den adressen används inte; tjänstens verkliga onrender-adress står hos Render. Neons gratisnivå kan återställa 6 timmar bakåt och har en manuell kopia men inga schemalagda (neon.com/docs/introduction/plans).

**Godkänt av användaren 2026-12-28:** planen för etapp 1. Del 14, 15 och 16 publicerades på hemochekonomi.se samma dag, och artiklarna efter användarens godkännande. Etapp 1 byggs på grenen `etapp-1-sakerhet`. Migreringar byggs från schemaversion 6, som nu är den publicerade.

Koordinatorns val 2026-12-28 efter granskningen av paket 2 och 6: paket 2 är godkänt. Rättelserna av `check-deps` och av knappen Spara, som var avslagen under omhämtningen, byggs i en egen commit. Paket 3 och 4 (servern) delar tabeller och låsordning, byggs i var sin commit och granskas tillsammans. Svarar npm med 429 eller 5xx räknas det som att npm inte svarade: bygget går vidare med en tydlig rad i loggen.

Upptäckt 2026-12-28 av granskaren, byggs inte i etapp 1 och ska tas upp med användaren i planen för etapp 5 (Appfunktioner del 1):

- **En post kan sparas två gånger** när nätet bryts efter att servern svarat, för Chrome skickar då om anropet själv. Felet finns redan i den publicerade appen. Lösning: ett id per sparning som servern känner igen.
- **Knappar saknas** för att ändra och ta bort sparmål och insättningar, och för att ta bort ett budgettak.

## Användarens svar 2026-12-29 (etapp 1)

- Regionerna: Render i Frankfurt, Neon i Frankfurt, Resend i Irland. Resend lagrar ändå mejl och loggar i USA enligt sina egna sidor, så sajten säger inte "inom EU".
- Obesvarat: vem som är personuppgiftsansvarig i policyn, rättslig grund, biträdesavtalen, `DATABASE_URL`, Renders Build Command och om etapp 1 ska publiceras.

# Etapp 2 till 8: fortsättningen av `UPPDRAG.md` (2026-12-29)

**Mål:** startsidan och appen får samma blå design, och därefter byggs etapp 3 till 8 i ordning.

**Beslut från användaren 2026-12-29, återgivna av koordinatorn:** "Fixa allt", och därefter "börja med etapp 2 och kör vidare steg för steg mot etapp 8!"

- Etapperna byggs i ordningen 2, 3, 4, 5, 6, 7, 8. Vi väntar inte på klartecken mellan dem. Det ersätter "vänta på mitt klartecken" i `UPPDRAG.md`.
- Efter varje etapp visas ändå skärmbilder, en lista över ändringarna, hur man provar själv och vad användaren behöver göra.
- Beslutet är inget ja till publicering, betalningar, annonser, nya konton hos andra företag eller kostnader. Sådant har egna paket, märkta "väntar på ja", som inte stoppar resten av etappen.
- De kända bristerna (dubbelsparning och saknade knappar) byggs först i etapp 5.

Läget nedan bygger på läsning av koden 2026-12-29. Inget test och ingen webbläsare har körts för planen.

## Lärdomar som gäller här

- 2026-12-22, "en mutation öppnade användarens riktiga databas": varje körning har `APPDATA` i scratchpad och saknar `DATABASE_URL` och `RESEND_API_KEY`.
- 2026-12-28, "ett felskrivet DATABASE_URL": spärren byggs i S1 och ska vara klar före publicering.
- 2026-12-28, "en post kan sparas två gånger": löses i 5.1. Formulär som byggs före dess ska inte göra det svårare.
- 2026-12-28, om den valda knappen vid hovring, kalenderikonen i mörkt läge och långa namn: varje ändrad vy provas i Chrome i båda lägena, med hovring och med 60 `W` på 320 px.
- 2026-12-28, "Spara tar inte om nästa post fylls i": behålls när formulären flyttas i 2.3.
- 2026-10-13 och 2026-12-22, om kaskaden och fokusramen: en ny stilregel prövas mot en senare regel med samma selektor.
- 2026-12-01 och 2026-12-03, om "Befintliga tester som ändras": specen bygger listan på sökningar med utdatan inklistrad. Hero, sidhuvud, sidfot, färger och skärmbildernas format är låsta i tester.
- 2026-10-12, om löften på startsidan: varje mening kontrolleras mot koden.
- 2026-12-27, om tokener: en token som förlorar sin sista användare tas bort eller får ett skrivet skäl.
- 2026-09-07 och 2026-11-19: nästa paket startar först när granskaren har godkänt det förra.

## Vid sidan av: avslutet av etapp 1

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| S1 | **Spärren för `DATABASE_URL`.** I drift vägrar servern starta när variabeln saknas eller inte börjar med `postgres://` eller `postgresql://`. | arkitekt (spec), byggare, granskare, dokumentator (`README.md`) | Test startar servern i drift utan variabeln och med ett felaktigt värde. Båda ger exit 1 och en svensk rad på stderr som inte visar värdet, och ingen lokal databaskatalog skapas. Båda giltiga formerna godtas, och lokal start utan variabeln fungerar som förut. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. `README.md` beskriver felet. Granskaren har godkänt. |
| P1 | **Publicering. Väntar på ja.** | användaren, sedan koordinator och granskare | S1 är godkänt. Användaren har svarat på F13 och uttryckligen sagt ja i F14, och har fått veta att Rollback inte räcker efter databasversion 7. Kontrollerna efter push i etapp 1 paket 8 är gjorda, och utfallet står här. |

## Etapp 2: design (Del 4)

### Startsidan

| Krav | Läget i dag | Återstår |
|---|---|---|
| Sidhuvudet kvar, med Artiklar och Räkna i menyn | `landning.html`: menyn har Funktioner, Pris och FAQ, på bred och smal skärm | Lägg till de två valen i båda menyerna |
| Hela hero oförändrad | `landning.html`, `landning.css`, låst i `tests/hero.test.js` | Inget. Får inte ändras |
| Färger som CSS-variabler, inget grönt | `tema.css` äger färgerna. Startsidans tokener är blå, beige och gula. De gröna tokenerna används i appen | Inget på startsidan. Appen, se nedan |
| Fyra saker appen gör, 2×2 med ikon, skugga och lyft | Finns: `fordel-lista`, `ikon-rund` och reglerna för hovring | Bara ikonfamiljen |
| Så fungerar det, tre steg med linje | Finns, med uppdragets rubriker | Inget |
| Visa appen, med månadsvyn och kalkylatorerna, växelvis | Finns med `app-manad.png` och `app-kategorier.png` | En rad om kalkylatorerna. Nya skärmbilder när appens utseende har ändrats |
| Populära artiklar | Finns, byggs av `articles.js` | Inget. Bilderna hör till etapp 4 |
| Fördelar, tre punkter | Finns under "Gratis att använda" | Bara ikonfamiljen |
| Avslutande ruta med gul knapp | Finns | Inget. Nyhetsbrevet hör till etapp 8 |
| FAQ med plus och minus | Finns, `.fraga summary` | Inget |
| Sidfot med logga, slogan och länkar | Finns. Länken heter "Räknare". Om oss saknas enligt användarens beslut 2026-12-28 | Länken får heta "Räkna" |
| Luft, växlande bakgrund och fler vågor | Finns: `block-luft`, växlande ytor och vågor runt artiklarna | Inget krav. Specen avgör om en våg till behövs |
| En ikonfamilj överallt | Startsidan har tvåfärgade ikoner i 32-ruta, appen har `ikoner.js` i 24-ruta | Samma familj på båda |
| Modernt, rundat typsnitt | `tema.css` nämner Inter och Plus Jakarta Sans, men ingen typsnittsfil laddas. Besökaren ser oftast systemets typsnitt | Egen typsnittsfil på servern, se F3 |

### Inloggade sidor och övriga krav

| Krav | Läget i dag | Återstår |
|---|---|---|
| Samma färger, kort och knappar som startsidan | Kort, rundning och knappar delar tokener. Rubrikerna är lila (`--rubrik`) och banden går från blått till lila (`--band-fran`, `--band-till`) | Blå rubriker och band, se F2 |
| Stora kort överst, grönt vid plus och rött vid minus | Ett gemensamt kort med rader (`.summary`). Plus är blått (`--positiv`), minus rött | Egna stora kort, med Kvar att leva på störst. Grönt vid plus, se F1 |
| Formulär öppnas med "+ Ny" | Formulären är dolda tills man trycker på "+ Lägg till annan", "+ Ny räkning", "+ Sätt tak" eller "+ Nytt sparmål" | Enhetliga texter. Formuläret för poster ligger ovanför listorna, och `app.js` flyttar varken fokus eller sidan dit, så på mobil kan det öppnas utanför skärmen (inte provat) |
| Vänliga tomma lägen | Finns för månadens sektioner, räkningar och diagram | Saknas för sparmål och budgettak |
| Mörkt läge efter enheten | Finns i `tema.css` för både startsidan och appen | Inget nytt. Provas för allt som ändras |
| Mobil, surfplatta och dator | Brytpunkter finns i båda stilmallarna | Stora belopp på små mobiler, kvar från etapp 1. Allt ändrat provas |
| WCAG AA och tangentbord | `tests/tema.test.js` prövar en kontrasttabell och `tests/design.test.js` fokusramen | Nya färgpar i tabellen och en genomgång med tangentbord |
| Snabb laddning, WebP och lazy loading | Skärmbilderna och artikelkorten har lazy loading. Bilderna är PNG, och servern godtar bara png och svg | WebP. `server.js` skickar varken cachetid för stil, skript och bilder eller komprimerade svar; specen avgör hur det löses |

### Arbetspaket, etapp 2

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 2.1 | **Spec.** Skriv etapp 2 i `ARKITEKTUR.md`: bildformat, cachetid och komprimering, typsnitt med licens, ikoner, appens färger, summeringskorten, formulärets plats och fokus, texter och en kravlista med mutationer. | arkitekt, sedan granskare | Varje rad med något i kolumnen "Återstår" har en lösning eller ett skrivet skäl att avstå. Reglerna från tidigare delar som upphävs är uppräknade, bland annat för grönt, lila och knapptexterna. Ändrade tester bygger på sökningar med utdatan inklistrad. Kontrasterna är körda. Typsnittets licens är läst med adressen angiven, och ändringen av säkerhetshuvudet är utskriven. Inget nytt beroende införs. Granskaren har godkänt. |
| 2.2 | **Grunden.** Bygg WebP, cachetid och komprimering enligt specen, typsnittet och den gemensamma ikonfamiljen. | byggare, sedan granskare | Sidornas bilder är WebP och mindre än dagens filer, med båda storlekarna redovisade. Delningsbilden är fortfarande PNG. Hero ser likadan ut före och efter i skärmbilder på 390 och 1280 px. Typsnittet laddas från egen server, och Chrome visar inga CSP-fel. En ändrad stilmall når en återkommande besökare enligt specens regel. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 2.3 | **Den inloggade delen.** Bygg de blå rubrikerna och banden, summeringskorten, "+ Ny", formulärets plats och fokus, och tomtexterna för sparmål och budget. | byggare, sedan granskare | Varje "+ Ny" öppnar rätt formulär synligt på skärmen med fokus i första fältet, också på 320 px, och Avbryt lämnar tillbaka fokus. Kvar att leva på är grönt vid plus och rött vid minus, och skillnaden syns också utan färg. Belopp på 9 999 999,99 kr och namn med 60 `W` gör inte sidan bredare än skärmen. Månadsvyn, Översikt, Räkna, Mitt konto, Inställningar och inloggningen är provade i Chrome på 320, 390, 820 och 1280 px, i ljust och mörkt läge och med tangentbord. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 2.4 | **Startsidan.** Lägg till menyvalen, raden om kalkylatorerna, "Räkna" i sidfoten och nya skärmbilder av den nya appen med påhittade uppgifter. | byggare, sedan granskare | Artiklar och Räkna finns i båda menyerna och ger `200`. Räkna leder till `/raknare` tills etapp 3 har en samlingssida. Menyn får plats på varje bredd mellan 320 och 1280 px. I sidhuvudet ändras bara de två valen, och hero är oförändrad enligt `git diff`. Alt-texterna stämmer med bilderna, och ingen e-postadress syns. Skärmbilder finns på 390, 820 och 1280 px i båda lägena. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 2.5 | **Avslut.** Granska etappen som helhet, uppdatera `README.md` och visa resultatet. | granskare, dokumentator | Tre `npm test` i rad ger `fail 0` och exit 0. Varje rad i tabellerna ovan är klar eller har ett skrivet skäl. Användaren har fått skärmbilder på dator och mobil, ändringslistan och hur man provar själv. Etapp 3 startar utan att vänta på svar. |

## Etapp 3: kalkylatorer (Del 1)

I appen finns ränta på ränta, lån, sparmål och valuta. Öppen är bara `/raknare`, som jämför två lån. Detaljerad plan skrivs när etapp 2 är klar.

| # | Innehåll | Beror på |
|---|----------|----------|
| 3.1 | Samlingssida för Räkna, öppna sidor för ränta på ränta, lån och valuta, och filen med årsvärden | 2.4. Menyvalet pekas om till samlingssidan |
| 3.2 | Lön efter skatt | 3.1. Skattesatser per kommun från officiell källa, med år |
| 3.3 | Bolån, ROT och RUT, CSN | 3.1. Regler och tak hämtas från myndigheternas sidor, med år och adress |
| 3.4 | Elkostnad och bilkostnad | 3.1. Användaren skriver in priserna själv, så ingen ny tjänst behövs |
| 3.5 | Buffert i appen, från budgeten | Månadsvyns summor |

Förval: `/raknare` behåller sin adress. Värden för 2027 används när källan har publicerat dem, annars 2026, och året syns alltid. Etappen kräver inga pengar, konton eller nya beroenden.

## Etapp 4: artiklarna (Del 3, avstämning)

| Krav | Läget i dag | Återstår |
|---|---|---|
| Markdown-filer i en mapp, egen sida och kort | Finns, `src/artiklar` och `articles.js` | Inget |
| Tre kort i rad, bild, bricka, två rader, "Läs mer →", "Se alla artiklar →", lyft vid hovring | Finns, `renderCard` och `.artikel-kort` | Inget |
| De tre första artiklarna | Finns och är publicerade enligt anteckningen 2026-12-28. Dollarkurs, räknare, räkneexempel och knapp finns som block | Länken i artikeln om ränta går till appen. Den pekas om till den öppna sidan efter 3.1 |
| Alt-text, unik titel, metabeskrivning och sitemap | Finns i filhuvudet och `articlePaths` | Inget. Antalet ord är inte räknat om |
| Bilder | Egna SVG-illustrationer | Användarens PNG på 1600 x 900, se F4 |

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 4.1 | **Artikelbilderna. Väntar på användarens filer.** Byt de tre bilderna och deras alt-texter. | byggare, sedan granskare | Bilderna är komprimerade enligt 2.2 och visas på kort, artikelsida och i listan utan beskärningsfel på 390, 820 och 1280 px. Alt-texterna beskriver de nya bilderna. Fotograf anges om licensen kräver det. `npm test` ger `fail 0` och exit 0. Granskaren har godkänt. |
| 4.2 | **Avstämning.** Peka om räntelänken efter 3.1 och kontrollera etappen mot Del 3. | byggare, sedan granskare | Länken ger `200` utan inloggning. Granskaren har bekräftat varje rad ovan i Chrome. |

## Etapp 5: appfunktioner, del 1 (Del 2, punkt 1 till 7)

| # | Innehåll | Beror på |
|---|----------|----------|
| 5.1 | **Känd brist: dubbelsparning.** Ett id per sparning som servern känner igen, för varje anrop som skapar något: poster, återkommande poster, sparmål, insättningar och kategorier | Nytt migreringssteg. Samma anrop två gånger ska ge en rad |
| 5.2 | **Känd brist: knappar.** Ändra och ta bort sparmål och insättningar, ta bort ett budgettak | Servern kan redan ändra och ta bort sparmål och ta bort budgettak. För insättningar finns bara väg för att skapa, så ändra och ta bort byggs också på servern |
| 5.3 | Sparmål med beräknat datum. Stapel och procent finns redan | 5.2 |
| 5.4 | Prishistorik och fältet "bindningstid till" | Migreringssteg. Hur gamla belopp sparas i dag kontrolleras i specen |
| 5.5 | Abonnemangskoll och Tänk om-läge | 5.4 |
| 5.6 | Kalender över förfallodagar | Räkningarna som finns |
| 5.7 | Påminnelser och månadsrapport via mejl, med val i Mitt konto och länk för att stänga av. Byggs klart och testas, men skickas inte automatiskt | 5.4, ny text i integritetspolicyn |
| 5.8 | **Schemalagda utskick. Väntar på ja.** | 5.7, F5 |

Förval: påminnelser och månadsrapport är avstängda tills användaren slår på dem. 5.1 och 5.2 byggs först.

## Etapp 6: appfunktioner, del 2 (Del 2, punkt 8 till 12)

| # | Innehåll | Beror på |
|---|----------|----------|
| 6.1 | Statistik över tolv månader. Översikt har redan tolv månader, sparat i år och ett diagram över det som är kvar | Bara diagram för inkomst, utgifter och sparande återstår |
| 6.2 | Installera som app, med offline-sida | Etapp 2. Uppgifter om ekonomin sparas inte offline |
| 6.3 | Export till CSV och Excel. I dag finns en JSON-fil med allt och rapporten som CSV | F6 gäller bara Excel |
| 6.4 | Import av kontoutdrag med förslag på kategori som användaren bekräftar | 5.1, F7 |
| 6.5 | Jämförelse med Konsumentverkets siffror | Filen från 3.1. Uppgifter om hushållet är nya personuppgifter och ska stå i policyn |
| 6.6 | Dela budget med partner. Sist, eftersom varje fråga om vem som får se vad ändras | 5.1, F8, migreringssteg och en egen säkerhetsgranskning |

## Etapp 7: tillväxt (Del 6)

| # | Innehåll | Beror på |
|---|----------|----------|
| 7.1 | SEO för de nya sidorna och egna delningsbilder. Titlar, sitemap, robots.txt och strukturerad data för FAQ och artiklar finns | Etapp 3 och 4 |
| 7.2 | Inbäddningsbara kalkylatorer | Etapp 3. Förbudet mot inbäddning lättas bara för de sidorna |
| 7.3 | Flagga för premium i databasen, utan synlig effekt | Migreringssteg |
| 7.4 | **Analys utan kakor. Väntar på ja.** Konto och eventuell kostnad | F9 |
| 7.5 | **Betalning och premium. Väntar på ja.** Pris, avtal och leverantör | 7.3, F10 |
| 7.6 | **Annonslänkar. Väntar på ja.** | F10 |

## Etapp 8: mer innehåll (Del 3)

| # | Innehåll | Beror på |
|---|----------|----------|
| 8.1 | Ordlista med länkar från artiklar och kalkylatorer | Etapp 3 |
| 8.2 | Checklistor som färdiga PDF-filer, utan nytt beroende | Inget |
| 8.3 | Månadens spartips från en fil | Etapp 2 |
| 8.4 | De sju nya artiklarna, skrivna som utkast som inte syns i drift | Etapp 3 för länkarna. Varje artikel väntar på F12 |
| 8.5 | Nyhetsbrevet, med bekräftelse, avregistrering och gräns mot missbruk. Byggs dolt | Etapp 5 för mejl, ny text i policyn |
| 8.6 | **Öppna nyhetsbrevet. Väntar på ja.** | 8.5, F11 |

## Frågor till användaren, etapp 2 till 8

| # | Fråga | Spärrar | Förval tills svaret kommer |
|---|-------|---------|-----------------------------|
| F1 | Uppdraget säger både "Inget grönt" och "grönt om plus". Får appen ha grönt? | Inget | Grönt används i appen, för plus och inkomster. De publika sidorna har inget grönt |
| F2 | Appens lila rubriker och färgband kommer från ditt tidigare önskemål om färgglad design. Ska de bli blå som startsidan? | Inget | Ja, blå. Kategoriernas egna färger blir kvar |
| F3 | Får sidhuvudet och hero byta typsnitt, eller ska de se exakt likadana ut? | Inget | De behåller dagens. Det nya används under vågen, på övriga sidor och i appen |
| F4 | Kan du lämna de tre artikelbilderna som PNG på 1600 x 900, och säga var de kommer ifrån? | 4.1 | Dagens illustrationer blir kvar |
| F5 | Något måste starta utskicken varje dag, och `render.yaml` anger gratisplanen. Får det kosta pengar eller kräva ett konto? Vi tar fram alternativ och pris före 5.8 | 5.8 | Mejlen byggs men skickas inte automatiskt |
| F6 | Får vi lägga till ett beroende för Excel om det behövs? | Excel i 6.3 | Bara CSV |
| F7 | Vilken bank använder du, och kan du lämna en exempelfil med påhittade uppgifter? | Inget | Användaren pekar själv ut kolumnerna för datum, text och belopp |
| F8 | Ska hela budgeten delas med partnern, eller väljer man per post? Och vad händer med uppgifterna när hushållet delas upp? | 6.6 | Inget byggs. Övriga delar av etapp 6 går vidare |
| F9 | Vill du ha besöksstatistik, och får den kosta pengar? | 7.4 | Ingen statistik |
| F10 | Vill du ha premium, betalning eller annonslänkar, och till vilket pris? | 7.5 och 7.6 | Allt är gratis och utan reklam |
| F11 | Ska nyhetsbrevet öppnas, och vem skriver det? | 8.6 | Det byggs men syns inte |
| F12 | Godkänner du varje ny artikel när du har läst den? | Varje artikel i 8.4 | Den ligger kvar som utkast |
| F13 | Kvar från etapp 1: vem är personuppgiftsansvarig, vilken är den rättsliga grunden, är biträdesavtalen på plats, börjar `DATABASE_URL` på Render med `postgres://` eller `postgresql://`, och är Build Command `npm ci && npm run check-deps`? Skriv aldrig själva värdet av `DATABASE_URL` i chatten | P1 | Ingen publicering |
| F14 | Ska det färdiga publiceras, och i så fall vilka etapper? | P1 | Ingen publicering |
| F15 | Kvar från etapp 1: hur ska dagliga säkerhetskopior lösas? | Marknadsföring av sajten | Bara Neons inbyggda återställning, 6 timmar |

## Risker

- **Många opublicerade etapper samlas på hög.** Då blir publiceringen stor och svår att felsöka. Varje etapp får en egen gren ovanpå den förra och går att publicera i ordning. Efter varje etapp påminns användaren om F14.
- **Etapp 2 bygger på etapp 1.** Den kan inte publiceras utan etapp 1 och dess databasversion 7.
- **Hero ändras av misstag** genom typsnitt, bildformat eller färgtokener. Skärmbilder före och efter jämförs i 2.2 och 2.4.
- **Cachetid kan visa gammal stil efter en publicering.** Specen anger hur en ny version når besökaren.
- **Skärmbilderna på startsidan åldras.** De tas i 2.4, efter appens ändringar, och på nytt om en senare etapp ändrar samma vyer.
- **Regler och belopp i etapp 3 kan bli fel eller gamla.** Varje värde har källa, år och datum, och granskaren kontrollerar dem mot källan.
- **Flera etapper ändrar databasen.** Varje steg prövas från den version som är publicerad när det byggs.
- **Mejl kostar av kvoten hos Resend.** Koderna för konton får inte sluta fungera på grund av påminnelser. Antalet räknas i specen för 5.7.

## Användarens svar 2026-12-30 (etapp 2 till 8)

- **F5 och F9, kostnader:** "bara gratis". Schemalagda mejl (5.8) och besöksstatistik (7.4) får byggas om lösningen är gratis. Nya konton hos andra företag kräver fortfarande ett eget ja, liksom publiceringen.
- **F10, premium:** "vänta med premium". 7.3 och 7.5 byggs inte. Annonslänkar (7.6) nämndes inte och väntar.
- Obesvarat: F13 (personuppgiftsansvarig, rättslig grund, biträdesavtal, `DATABASE_URL`), F14 (publicering), F6 (Excel), F11 (öppna nyhetsbrevet) och F12 (godkänna texterna).
- **F8, delad budget (2026-12-30):** användarens ord: "partnern ska se hela budgeten och man ska kunna kryssa i de om man vill att ens partner ska kunna se hela budgeten. de ska finnas ruta för de ja och nej!" Alltså ett eget val per konto med Ja och Nej, och Nej från början. Partnern ser hela budgeten; att ändra i den har användaren inte bett om (koordinatorns tolkning, meddelas användaren).
- **"allt ska vara gratis!"** (2026-12-30): ingen premium, betalning eller kostnad, varken för användaren eller för den som använder appen.

## Läget 2026-12-30: etapp 2 till 8

- **Byggt och samlat i grenen `slutlig`:** etapp 1, 2, 3, 5.1 till 5.8, 6.1 till 6.6, 7.1, 7.2, 7.4 och 8.1 till 8.5. Databasen uppgraderas från version 6 till 16.
- **Byggt men avstängt:** mejlen (5.8), nyhetsbrevet (8.5), jämförelsen med Konsumentverket (5.7) och alla texter som är utkast.
- **Inte byggt:** premium och betalning (7.3, 7.5), annonslänkar (7.6), Excel-fil (F6), utskicket av nyhetsbrevet (8.6) och dagliga säkerhetskopior (F15).
- **Väntar på användaren:** se svaren 2026-12-31 nedan.

## Användarens svar 2026-12-31

- `DATABASE_URL` hos Render börjar med `postgresql://`. Formen godtas av den nya versionen.
- Kom igång i hero leder till Skapa konto. Klart.
- Ja till dagliga säkerhetskopior: gratis, krypterade, sparade 14 till 30 dagar, med en beskrivning av återställningen. Inga konton skapas utan att användaren har tillfrågats.
- Personuppgiftsansvarig är en privatperson. Beslut 2026-12-31: inget för- och efternamn i policyn, bara info@hemochekonomi.se.
- Väntar: namn och kontaktadress i policyn, ja till ett privat repo för kopiorna och ja till publicering.

## Provat mot PostgreSQL 17.8 (2026-12-31)

Uppgraderingen 6 till 16, samtidighet mellan två servrar, 97 API-anrop och avbrott i databasen är provade lokalt på 1c5a0cf och godkända. Oprövat: Neons poolade adress och krypterad anslutning.

Kvar att rätta, inget av det hindrar publiceringen:

1. Tas en kategori bort i samma ögonblick som en post eller ett tak sparas i den kan posten hamna i en kategori som inte finns, och taket ge `500`. Lås kategorin när posten eller taket sparas.
2. En sparning medan det egna kontot raderas ger `500` i stället för `401`.
3. Startar flera servrar samtidigt mot en tom databas avslutas alla utom en.

## Recensioner (2026-12-31)

**Mål:** den som har ett konto kan lämna en recension, ägaren godkänner den, och godkända recensioner rör sig som små kort nederst i hero.

**Användarens beslut 2026-12-31:**

1. Alla som registrerar sig kan lämna en recension.
2. Ägaren godkänner varje recension innan den visas. Både positiva och kritiska ska kunna godkännas.
3. På startsidan: små vita kort med guldstjärnor, text och namn, som rör sig från höger till vänster nederst i hero. De syns i det blå och går bakom den vita vågen. Små, tar lite plats.
4. Påhittade recensioner får aldrig förekomma. Utan godkända recensioner syns ingen rad, och hero ser ut exakt som i dag.
5. Allt är gratis. Publicering, push och nya konton hos andra kräver ett uttryckligt ja.

**Koordinatorns ramar, inte användarbeslut:** ägaren pekas ut med en miljövariabel med e-postadressen, som aldrig står i koden eftersom repot är öppet, och godkänner i appen. En recension per konto. Startsidan läser inte databasen vid varje besök (Neons gratistimmar).

**Följer av beslut 2:** en ändrad recension döljs tills ägaren har godkänt den nya texten.

**Följer av beslut 4** (användaren 2026-12-31: "De ska endast vara riktiga kommentarer!"): ägarens konto kan inte lämna eller godkänna en egen recension.

Förbudet mot recensioner i del 12 gäller sidfoten och står kvar där. (FOT6) i `tests/sidfot.test.js` förbjuder i dag orden och stjärntecknen på alla publika sidor, så specen avgränsar det.

### Lärdomar som gäller här

- 2026-12-31, "en återställning delar budgeten med en tidigare partner igen": ett godkännande i en gammal kopia får inte gälla igen.
- 2026-12-22, "en mutation öppnade användarens riktiga databas": varje körning har `APPDATA` i scratchpad och saknar `DATABASE_URL` och `RESEND_API_KEY`.
- 2026-12-03, om sena svar efter ett kontobyte, och 2026-12-22, om bakåtknappen: gäller den nya delen i appen och särskilt ägarens lista.
- 2026-12-03, "Befintliga tester som ändras": listan bygger på sökningar. Hero, kaskaden, ägartestet och säkerhetskopiornas tabeller är låsta i tester.
- 2026-12-31, "menyraden kapar den högsta bergstoppen": raden mäts mot hero på 320 till 3440 px.

### Arbetspaket (recensioner)

Paketen görs i ordning. Nästa startar först när granskaren har godkänt det förra.

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| R0 | **Spec.** Skriv delen i `ARKITEKTUR.md`: fält och gränser, tillstånd, vägar och svar, ägarens miljövariabel, hur startsidan får recensionerna, rörelsen, alla texter, ändrade tester och en kravlista med mutationer. | arkitekt, sedan granskare | Varje beslut och ram ovan har en regel. Marknadsföringslagens regler om kundrecensioner är lästa med adressen angiven, det som inte gick att läsa står utskrivet, och texterna följer dem. Frågan nedan är besvarad eller förvalet inskrivet. Granskaren har godkänt. |
| R1 | **Databas och API.** Bygg migreringssteget, vägarna för att läsa, skriva, ändra och ta bort sin egen recension, ägarens vägar för att läsa och avgöra recensioner, och ta med recensionen i exporten, borttagningen av kontot och återställningen av säkerhetskopior. | byggare, sedan granskare | Test visar: högst en recension per konto, också vid samtidiga anrop; en ny eller ändrad recension är aldrig godkänd; ett annat konto kan varken läsa, ändra eller avgöra den; saknas miljövariabeln är ingen ägare; ägaren kan godkänna, neka och ångra andras recensioner oavsett antal stjärnor, men inte lämna eller godkänna en egen. Exporten har recensionen, ett borttaget konto lämnar ingen kvar, och efter en återställning är ingen godkänd. Uppgraderingen från närmast föregående databasversion behåller alla rader. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. |
| R2 | **Appen.** Bygg delen där man skriver, ändrar och tar bort sin recension och ser om den väntar, visas eller är nekad, och ägarens lista där recensioner godkänns, nekas och ångras. | byggare, sedan granskare | Formuläret säger före Spara att text, stjärnor och namn visas öppet efter godkännande, och e-postadressen visas aldrig öppet. Bara ägaren ser listan, och den är tömd efter utloggning och kontobyte. Långa ord och HTML i texten visas som vanlig text utan att göra sidan bredare. Provat i Chrome på 320, 390 och 1280 px, i ljust och mörkt läge och med tangentbord. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. |
| R3 | **Startsidan och texterna.** Bygg raden med kort i hero, och skriv in recensionerna i integritetspolicyn och användarvillkoren med nytt datum. | byggare, sedan granskare | Utan godkända recensioner är startsidans HTML och skärmbilderna av hero lika som före. Med en, tre och många rör sig korten från höger till vänster bakom vågen, utan att täcka text, knappar eller telefon, på 320, 390, 820, 1280, 1920 och 3440 px. Rörelsen går att pausa, också med tangentbord, och står still vid minskad rörelse. 100 besök i följd ger ingen databasfråga för recensionerna. En recension som ändras, tas bort eller nekas försvinner från nästa hämtning av sidan, liksom när kontot tas bort. Inga recensioner finns i koden utanför testerna. Policyn säger vad som visas öppet och hur man tar bort det. Mutationerna ger `EXIT=1`. `npm test` ger `fail 0` och exit 0. |
| R4 | **Avslut.** Granska helheten, och beskriv miljövariabeln och godkännandet i `README.md`. | granskare, sedan dokumentator | Flödet skriva, godkänna, synas, ändra, försvinna är provat i Chrome mot en lokal server. `README.md` säger hur ägaren sätter variabeln hos Render, godkänner och ångrar, utan någon riktig adress. Användaren har fått skärmbilder på mobil och dator. Inget är pushat eller publicerat. |

### Risker (recensioner)

- **Bara positiva godkänns.** Då kan raden bli vilseledande. Ägarens lista visar alla lika, och `README.md` säger att kritiska också ska godkännas.
- **Hero blir rörig, särskilt på mobil.** Skärmbilder från R3 visas för användaren innan paketet räknas som klart.
- **Vågen täcker kortens text där den är hög.** Mäts på varje bredd i R3; varje kort ska gå att läsa någon gång på sin väg.
- **Fel adress i miljövariabeln** ger ingen eller fel ägare. Testas i R1 med tom variabel, versaler och blanksteg.

### Öppen fråga till användaren (recensioner)

| Fråga | Spärrar | Förval tills svaret kommer |
|-------|---------|-----------------------------|
| Vilket namn ska stå på kortet? Appen har i dag bara e-postadresser. | Inget | Den som skriver fyller i ett namn själv, till exempel ett förnamn |
