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
