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

**Del 13 startar först när del 12 är slutgranskad, README uppdaterad och
committad**, och först när användaren har besvarat de öppna frågorna nedan.
Flera av dem avgör datamodellen och får inte gissas.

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
  från användaren och ska ha en övre gräns innan den tolkas.
- **2026-08-18 (validering i två vägar):** varje fält i rutan, i
  kvittobekräftelsen och i räknaren valideras i `src/core/` och prövas både som
  sträng från formuläret och som tal från kod, med samma felmeddelande.
- **CLAUDE.md (klockan på ett ställe) och 2026-09-22 (klockan i tester):**
  kvittots förvalda datum, "förra månaden" och räknarens slutmånad tar emot dagens
  datum som parameter. Inget test får bli rött vid midnatt.
- **2026-09-02 (en andra kopia av ett begrepp) och 2026-08-23 (två facit):**
  kategorins namn, typ, ikon och färg får exakt en ägare i `src/core/`. Listor,
  diagram, legend, budget, rapport, CSV och kvittoregler läser samma ägare.
- **2026-09-07 (läs-ändra-skriv i två steg) och 2026-09-22 (404 efter
  borttagning):** "nästa lediga färg", "kom ihåg butik → kategori" och "ta bort
  kategori som används" är läs-ändra-skriv och görs i en transaktion. En
  borttagning som ger `404` hämtar om vyn.
- **2026-10-14 (grönt, kontrast och färgspärrar) och 2026-10-14 (FA4):** varje ny
  färg ska passera (FA1)–(FA8) och ha rader i `CONTRAST_ROWS` i båda lägena, och
  nya stilmallar väljs med samma rekursiva urval. Uppdraget kräver grönt, som del
  9 förbjuder: det är användarens beslut (öppen fråga 6), inte arkitektens.
- **2026-10-11 (element utan klass och role) och 2026-09-10 (tredje
  tillståndet):** varje nytt element asserteras med hela sin öppnande tagg.
  Varje vy (procent, diagram, kort, kvittoruta, räknare) har en rad per tillstånd:
  laddas, lyckat, tomt, fel och utan inkomster.
- **2026-09-12 (rendering två gånger) och 2026-09-16 (testdata som inte skiljer
  fälten åt):** varje ny renderingsfunktion prövas med två anrop med olika data,
  och testdatan väljs så att varje visat fält skiljer sig från alla andra fält.
- **2026-10-12 och 2026-09-07 (sidan lovar det appen inte gör):** varje ny mening
  i integritetspolicyn (kvittobilden), på räknarsidan och på landningssidan får
  en rad i tabellen "lovar inget" med belägg.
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

Ordningen följer användarens delsteg 1–8. Två avsteg är nödvändiga och prövas i
öppen fråga 5: (a) en migrationsmekanism (paket 2) måste finnas innan delsteg 1
kan ändra databasen, och (b) delsteg 8 (databas och API) byggs inte sist i
klump, utan varje delsteg bygger de tabeller och vägar det självt behöver.
Paket 30 är då delsteg 8:s samlade kontroll av ägarskap, migrering och
validering. Varje delsteg börjar med ett specpaket, så att specen kan bygga på det
som faktiskt byggdes i föregående delsteg.

| # | Uppgift | Agent | Klar när |
|---|---------|-------|----------|
| 1 | **Grundspec för del 13 i `ARKITEKTUR.md`.** Skriv användarens svar på de öppna frågorna som bindande beslut. Fatta besluten 1–8 under "Beslut för arkitekten (del 13)". Lägg till en rad i teknikvalstabellen för varje beroende användaren har godkänt, och skriv "valt bort" med skäl för dem som avslogs. Skriv begreppsmodellen (kategori, typ, fast, rörlig, frekvens, källa) och dess förhållande till `templates`, `month_items`, `bills` och `budgets`. | arkitekt | Avsnittet "Del 13" finns, och varje beslut har ett skäl. Teknikvalstabellen har en rad per godkänt beroende, med version, storlek och hur det levereras. Det finns en tabell som för varje befintlig tabell och varje ny anger vad som händer med dagens data. Inget i specen säger emot del 9:s regel för grönt utan att användarens beslut om grönt står intill. |
| 2 | **Migrationsmekanism.** Bygg stegvisa migreringar från schemaversion 2 enligt spec 1, utan någon funktionsändring. | byggare | Ett test skapar en databas i version 2 med data i varje tabell, startar appen och kräver att datan finns kvar och att versionen är den nya. Ett test kör migreringen två gånger och kräver samma utfall. Testerna körs mot PGlite, och en körning mot PostgreSQL på trådnivå (som i del 10) är inklistrad. Ett avbrutet steg lämnar databasen i den gamla versionen. Tre gröna `timeout 900 npm test`. |
| 3 | **Spec delsteg 1: kategorier.** Standardkategorierna ordagrant med typ, ikon och färg, och hur de sex befintliga nycklarna förs över. Valideringen och felmeddelandena. Färgtokens med kontrast i båda lägena. API-tabellen för kategorier. Kravlista med mutationer för paket 4–6. | arkitekt | Varje standardkategori har en rad med namn, typ, ikonnyckel och färgtoken. Varje färg har rader i `CONTRAST_ROWS` och är prövad mot regeln för grönt eller mot användarens undantag. Mappningen av `housing` … `other` står rad för rad, även för `subscription` och `loan`, som saknas i uppdragets lista. |
| 4 | **Delsteg 1a: kategorimodellen i `src/core/`.** Ägaren av kategorier: standardlistan, typer, ikonnycklar, färger, validering och "nästa lediga färg". | byggare | `tests/<modul>.test.js` prövar varje export direkt. Namnlängden prövas med emoji och med 1 000 000 tecken. Typvakten avvisar okända fält. Inga `node:`-moduler. Mutationer enligt kravlistan och tre gröna `npm test`. |
| 5 | **Delsteg 1b: kategorier i databasen och API:et.** Tabellen, migreringssteget för befintliga användare och vägarna för att läsa, skapa, ändra och ta bort, med ägarkontroll. | byggare | Varje väg prövas med en annan användares id och ger `404` utan att röja något. Befintliga poster, mallar, budgettak och rapporter visar samma kategori som före migreringen. Två samtidiga skapanden i 20 omgångar ger två kategorier. API-tabellen har varje statuskod. Tre gröna `npm test`. |
| 6 | **Delsteg 1c: kategorier i gränssnittet.** Ikon, färg och namn tillsammans överallt där en kategori visas: listor, formulär, diagram, budget, rapport och CSV. | byggare | `tests/app.test.js` kräver ikon, namn och färgklass för varje plats, och ingen plats visar enbart färg. Befintliga tester för rapport och CSV passerar oförändrade, eller ändras först i `ARKITEKTUR.md`. Tre gröna `npm test`. |
| 7 | **Spec delsteg 2: "+ Lägg till annan".** Var knappen står i varje sektion, rutans fält och felmeddelanden ordagrant, hur 0 kr lagras, hur kvartal, år och en gång lagras och räknas om till månadsbelopp, ikonrutnätet, paletten, kortets uppmärkning och vad en ändring eller borttagning av en återkommande post gör. | arkitekt | Facittabellen för omräkningen har rader på båda sidor om varje avrundningsgräns. Varje felmeddelande står ordagrant. Det står uttryckligen hur rutan förhåller sig till dagens `+ Ny utgift` och om dagens formulär står kvar. |
| 8 | **Delsteg 2a: validering och omräkning i `src/core/`.** | byggare | Varje regel har ett testfall för strängvägen och talvägen. Omräkningen till månadsbelopp är i heltal öre och har ett test per frekvens och för summan över ett år. Mutationer och tre gröna `npm test`. |
| 9 | **Delsteg 2b: lagring och API för egna poster**, enligt spec 7, med ägarkontroll och servervalidering. | byggare | Samma ägartest som i paket 5. Servern avvisar det gränssnittet avvisar, med samma svenska text. Befintliga vägar svarar som innan, vilket befintliga tester visar utan ändring. Tre gröna `npm test`. |
| 10 | **Delsteg 2c: rutan och korten i gränssnittet.** | byggare | Testerna visar att ett sparat kort syns direkt, att ändra och ta bort fungerar, att typen är förvald efter sektion, att nästa lediga färg är förvald, och att varje fel visas vid sitt fält. Rendering två gånger med olika data. Tre gröna `npm test`. |
| 11 | **Spec delsteg 3: kvittoskanning.** Tolkreglerna för belopp, datum och butik med svenska exempelkvitton som text, regeltabellen butik → kategori, hur användarens val sparas, hur OCR-motorn och språkdatan levereras, CSP, nedskalningen, bekräftelserutans text, meddelandet när inget belopp hittas och den nya texten i integritetspolicyn. | arkitekt | Varje exempelkvitto har det förväntade utfallet utskrivet, också kvitton med moms, växel, rabatt och flera summor. Meningen i integritetspolicyn har en rad i "lovar inget". Det står vilka adresser webbläsaren kontaktar under en skanning. |
| 12 | **Delsteg 3a: kvittotolken i `src/core/`.** Ur OCR-text till butik, datum och totalbelopp, utan OCR. | byggare | Varje exempelkvitto i specen är ett testfall. Rundgångstestet mot `formatSek` passerar. Stora indata avvisas snabbt. Mutationer på varje nyckelord (`Att betala`, `Totalt`, `Summa`, `Total`) och varje undantag (moms, växel). Tre gröna `npm test`. |
| 13 | **Delsteg 3b: kategorimatchning och minnet butik → kategori**, i `src/core/` och med tabell och API. | byggare | Varje butik i uppdragets lista matchas i flera stavningar (versaler, mellanslag, `ICA Kvantum`, `Apotek Hjärtat`). Okänd butik ger Övrigt. Ett sparat användarval vinner över regeltabellen, och ägartestet passerar. Tre gröna `npm test`. |
| 14 | **Delsteg 3c: rörliga utgifter med datum, belopp, butik, kategori och källa**, och manuell inmatning utan kvitto, enligt spec 11. | byggare | En manuell rörlig utgift kan sparas, ändras och tas bort, och syns i rätt månad, kategori och summa. Källan är kvitto eller manuell. Ägartest. Tre gröna `npm test`. |
| 15 | **Delsteg 3d: leverans av OCR-motorn**, enligt det användaren valde i fråga 1 och 2: beroendet, serverns vägar för worker, `wasm` och språkdata med rätt `Content-Type`, och CSP. Inget gränssnitt ännu. | byggare | Varje ny statisk väg svarar `200` med rätt typ från en riktig server, och en sökväg utanför mönstret ger `404` av rätt orsak. CSP-huvudet prövas på varje sida och bryter inget befintligt test. `npm install` från en ren katalog är körd och inklistrad. Tre gröna `npm test`. |
| 16 | **Delsteg 3e: skanningen i gränssnittet.** Knapparna på översikten och i utgiftslistan, filvalet, nedskalningen, "Läser kvittot…", bekräftelserutan med bild och redigerbara fält, "Spara utgift" och "Avbryt", och meddelandet när inget belopp hittas. Integritetspolicyns nya text. | byggare | `tests/app.test.js` prövar flödet med en attrapp för OCR-motorn: lyckad tolkning, inget belopp, avbrott och sparning. Inget anrop skickar bilden till servern. Integritetstexten är ordagrann. Användaren har provat en riktig skanning på telefon, eller så står det uttryckligen att ingen har gjort det. Tre gröna `npm test`. |
| 17 | **Spec delsteg 4: procent.** Formlerna ordagrant, inklusive hur sparande räknas, avrundningsregeln, formateringen, texterna utan inkomster och vid överskridande, jämförelsen med förra månaden och vad som visas när förra månaden saknar inkomster. | arkitekt | Facittabellen har rader för 0 inkomster, exakt 100 %, över 100 %, avrundning på båda sidor om ,x5 och negativa jämförelser. Varje text står med escape för de osynliga tecknen. |
| 18 | **Delsteg 4a: procentberäkningen i `src/core/`.** | byggare | Varje rad i facittabellen är ett testfall. Inga flyttal i summorna, bara i den sista kvoten. Mutationer och tre gröna `npm test`. |
| 19 | **Delsteg 4b: procenten i gränssnittet.** De två stora siffrorna med ikon, den delade stapeln, procent per kategori och pilen. | byggare | Varje tillstånd i spec 17 har ett testfall i `tests/app.test.js`, med hela elementen asserterade. Tre gröna `npm test`. |
| 20 | **Spec delsteg 5: diagram.** Om de egna SVG-diagrammen byggs ut eller ett bibliotek används (enligt fråga 1), ringdiagrammet, stapeldiagrammet för sex månader, sammanfattningen, tooltip, klick på kategori, tomt läge och den dolda tabellen. Vilken API-väg som ger sex månader. | arkitekt | Varje tillstånd har en rad. Det står hur diagrammet är tillgängligt utan att se det, och den dolda tabellens innehåll är ordagrant. |
| 21 | **Delsteg 5a: ringdiagram med legend och klick.** | byggare | Testerna kräver legendens ikon, namn, belopp och procent per kategori, summan i mitten, den dolda tabellen och det tomma läget. Klick på en kategori visar dess utgifter. Tre gröna `npm test`. |
| 22 | **Delsteg 5b: stapeldiagram för sex månader och sammanfattningen.** | byggare | Testdata där varje månad skiljer sig från grannarna. Månadsväljaren uppdaterar båda diagrammen. Tre gröna `npm test`. |
| 23 | **Spec delsteg 6: räknaren.** Adressen, om sidan indexeras, fälten och felmeddelandena, formlerna, avrundningen, den effektiva räntan, betalningsplanen, jämförelsen, ansvarstexten ordagrant, och vad "Lägg till i budgeten" skapar och hur den slutar räknas efter sista månaden. | arkitekt | Ett känt räkneexempel är kört och inklistrat, med källan till exemplet. Varje mening på sidan har en rad i "lovar inget". Indexeringstabellen och sitemap har en rad för sidan. |
| 24 | **Delsteg 6a: lånekalkylen i `src/core/`.** | byggare | Testfall för 0 %, vanlig ränta, med och utan avgifter och kontantinsats, gränserna 0, 50, 1 och 360, och det kända exemplet. Summan av betalningsplanen är lika med totalbeloppet. Mutationer och tre gröna `npm test`. |
| 25 | **Delsteg 6b: den publika räknarsidan.** Formuläret, resultatkorten, ringdiagrammet, den kvarvarande skulden, den utfällbara planen och jämförelsen sida vid sida, utan inloggning. | byggare | En riktig server svarar `200` utan cookie. Resultaten uppdateras när ett fält ändras. Sidan omfattas av spärrarna för publika sidor. Tre gröna `npm test`. |
| 26 | **Delsteg 6c: räknaren för inloggad användare.** Andelen av månadsinkomsten och "Lägg till i budgeten", som skapar en fast kostnad med slutmånad. | byggare | Den skapade posten syns i varje månad från start till och med sista månaden, och inte efter. Utan inloggning syns ingen av de två delarna. Ägartest. Tre gröna `npm test`. |
| 27 | **Spec delsteg 7: färgglad design.** Tokens, kortens kant och ikonbubbla, rubrikfärger, gradienter, ikonuppsättningen, animationer med `prefers-reduced-motion` och layouten per brytpunkt. | arkitekt | Varje nytt par av text och bakgrund har en rad i `CONTRAST_ROWS` med minst 4,5:1, och grafik minst 3:1. Varje spärr i `tests/tema.test.js` och `tests/hero.test.js` har ett besked om den ändras. |
| 28 | **Delsteg 7a: färger, kort och ikoner.** | byggare | Kontrasttabellen passerar i båda lägena. Inga emojis i appens uppmärkning eller kod, vilket ett test prövar. Tre gröna `npm test`. |
| 29 | **Delsteg 7b: animationer och responsiv layout.** | byggare | Varje animation har en regel under `prefers-reduced-motion: reduce`, vilket ett test prövar. Användaren har sett appen på mobil och dator, eller så står det uttryckligen att ingen har gjort det. Tre gröna `npm test`. |
| 30 | **Delsteg 8: samlad kontroll av databas och API.** Ett test som går igenom varje ny väg med en annan användares id. En migrering från version 2 med verklig data mot PostgreSQL på trådnivå. En kontroll av att servern validerar varje fält och att inga hemligheter står i koden. | byggare | Ägartestet täcker varje rad i API-tabellen för del 13. Migreringen mot PostgreSQL är körd och inklistrad. `grep` efter nycklar och lösenord i `src` och `tests` är inklistrad. Tre gröna `npm test`. |
| 31 | **Slutgranskning av del 13.** Hela kedjan: att befintliga funktioner fungerar som innan, varje delsteg mot uppdraget, löftena på sidorna, kontrasten, CSP och åldrade meningar. | granskare | Beskedet är skrivet, med `sha256sum` före och efter. En lokal server är startad, och `curl -i` mot `/app`, räknarsidan, de nya statiska vägarna och varje ny API-väg är inklistrad. Sökningen efter åldrade markörer i del 13 är inklistrad. Nya fel står i `LARDOMAR.md`. |
| 32 | **README och överlämning.** Lista över ändrade och nya filer, och instruktioner för att testa kvittoskanning och räknaren. | dokumentator | Listan kommer ur `git diff --stat` och `git status --porcelain -uall` mot del 12:s commit, med kommandot inklistrat. Varje instruktion är körd. `README.md` ingår i sökningen efter varje ändrad användartext. |

**Stående regel:** granskaren körs efter varje paket, alltså efter paket 1–30 och
inte bara som paket 31. Ett paket startar först när granskarens skriftliga besked
om det föregående finns.

## Beslut för arkitekten (del 13)

1. **Begreppsmodellen.** Hur "inkomst, fast kostnad och rörlig utgift" förhåller
   sig till dagens `kind` (`income`, `expense`, `saving`), till mallar och
   engångsposter, och till räkningar. Var sparande hamnar. Om rörliga utgifter
   blir en ny tabell eller en utvidgning av `month_items`. Beslutet ska säga vad
   som händer med varje befintlig rad.
2. **Migreringar.** Formen på stegvisa migreringar efter version 2, hur ett steg
   som misslyckas lämnar databasen, och hur samma steg körs mot Neon och PGlite.
3. **Kategoriernas ägare och lagring.** Om standardkategorierna står i
   `src/core/` och bara egna kategorier i databasen, eller om varje användare får
   en egen kopia. Vad som händer med poster och budgettak när en kategori tas
   bort. Om budgettaken ska nycklas på kategorins id i stället för på dagens
   nyckel.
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

- **Uppdraget är stort och rör nästan varje fil.** 32 paket med granskning efter
  varje. Risken är att befintliga funktioner går sönder i tysthet. Det märks på
  att befintliga tester ska passera oförändrade, och ett test som måste ändras
  ändras i `ARKITEKTUR.md` först.
- **Migreringen förstör eller tappar data i drift.** Dagens `migrate` kan inte
  ändra en tabell. Det märks i paket 2, med testet som startar från en databas i
  version 2 med data, och i paket 30 mot PostgreSQL.
- **Kategoribytet ändrar dagens budgettak, rapporter och CSV.** De är nycklade på
  de sex gamla nycklarna. Det märks i paket 5 och 6 på befintliga tester för
  rapport och CSV.
- **OCR går inte att pröva i testerna.** Tesseract körs i webbläsaren, och ingen
  agent kan fotografera ett kvitto. Tolken prövas på text, och flödet med en
  attrapp. Användaren ska prova en riktig skanning på telefon, och granskaren
  skriver uttryckligen om det inte har gjorts.
- **OCR-motorn blir för tung.** Språkdata och `wasm` är flera megabyte, och Renders
  gratisnivå somnar. Det märks i paket 15 på storleken och på svarstiden från en
  riktig server.
- **CSP bryter befintliga sidor.** En ny säkerhetspolicy kan stoppa skript, stilar
  eller bilder som fungerar i dag. Det märks i paket 15 på befintliga
  sidtester och på en `curl -i` mot varje sida.
- **Grönt och färgspärrarna.** Utan användarens beslut i fråga 6 faller
  (FA1)–(FA8) så snart inkomsterna blir gröna. Det märks direkt i paket 6 och 28.
- **Räknaren ger fel siffror.** Annuitet och effektiv ränta räknas med flyttal,
  och ett fel här är ett fel om pengar. Det märks på det kända räkneexemplet och
  på kravet att betalningsplanen summerar till totalbeloppet (paket 24).
- **Sidan lovar mer än appen gör.** Integritetspolicyn om kvittobilden,
  räknarens ansvarstext och eventuella nya meningar på landningssidan. Det märks
  på raderna i "lovar inget".
- **Ingen agent kan se designen.** Färger, animationer och layout på mobil går inte
  att se i testerna. Användaren tittar efter paket 6, 16, 19, 22, 25 och 29.
- **Del 12 pågår samtidigt.** Arbetsträdet har ändringar från del 12 som inte är
  committade. Del 13 startar först efter commit, och granskaren jämför
  `sha256sum`.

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
