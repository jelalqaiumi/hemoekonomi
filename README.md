# Hem och Ekonomi

En gratis webbapp för hushållets ekonomi. Du skapar ett konto med e-postadress
och lösenord och för sedan in månadens inkomster, utgifter och sparande. Appen
visar vad som blir kvar att leva på, hur stor del av inkomsterna som är
spenderad, hur mycket som återstår av budgeten per kategori, vilka räkningar som
snart förfaller, hur dina sparmål går och en rapport över flera månader som går
att ladda ned som CSV. Den visar också vad dina abonnemang kostar och när
räkningarna kommer. På sajten finns dessutom [öppna räknare](#de-öppna-räknarna)
som fungerar utan konto.

Allt är gratis och alla funktioner ingår. Uppgifterna sparas på kontot i en
databas, så ingenting försvinner vid utloggning eller när servern startas om.

**Så är texten skriven.** Står det *(kontrollera)* handlar det om en annan tjänsts
menyer eller gränser, som kan ha ändrats och som inte syns i appens kod. Delar märkta
*för den som kan* kräver att man är van vid kommandon eller kod.

---

## Det här kan du slå på själv

Allt i tabellen är byggt men avstängt eller osynligt på nätet.

| Vad | Läge nu | Vad som krävs |
|---|---|---|
| **Mejl med påminnelser och månadsrapport** | Avstängt. | Du skapar en nyckel och lägger in den som `MAILING_JOB_KEY` hos både GitHub och Render. Följ [stegen](#6-mejl-med-påminnelser-och-månadsrapport). |
| **Nyhetsbrevet** | Stängt. Själva utskicket är **inte byggt**. | Låt det vara. `NEWSLETTER_OPEN=ja` hos Render öppnar bara anmälan, och de som anmäler sig får inget brev. |
| **Jämförelsen med Konsumentverket** | Dold. | Du jämför talen med Konsumentverkets PDF, se [listan](#jämförelsen-med-konsumentverket-avstängd). Sedan ändrar någon som kan programmera en rad och ett test. |
| **Artiklar** | Tre är publicerade och sju är utkast. | Läs texten, [ta bort raden `draft: true`](#utkast-och-publicering) och [publicera](#publicera-en-ny-version). |
| **Ordlistan** | 26 ord, alla utkast. | Samma sak, i `src/ordlista/`. Publicera orden före artiklarna som länkar till dem. |
| **Checklistorna** | Tre, alla utkast. | Samma sak, i `src/checklistor/`. |
| **Månadens spartips** | Tolv, ett per månad, alla utkast. | Samma sak, i `src/spartips/`. |
| **Recensioner på startsidan** | Kan skrivas i appen, men ingen visas förrän du har godkänt den. | Du lägger in adressen till ditt konto som `REVIEW_OWNER_EMAIL` hos Render och godkänner i appen, se [Recensionerna](#recensionerna). |

---

## Det här kostar

Tjänsterna appen använder är gratis så länge du håller dig under deras gränser. Det
enda du betalar för är domänen, oftast 100 till 200 kr om året.

| Tjänst | Gratis upp till | Vad användaren märker när gränsen nås |
|---|---|---|
| **Render**, kör appen | 750 timmar i månaden, vilket räcker för en tjänst dygnet runt. Appen vilar efter 15 minuter utan besök. | Första besöket efter vilan tar upp till en minut. Tar timmarna slut stannar sajten till nästa månad *(kontrollera)*. |
| **Neon**, databasen | 100 beräkningstimmar i månaden. Det är ungefär 400 timmar vaken tid om databasen har den minsta storleken *(kontrollera storleken hos Neon)*. Den vilar efter 5 minuter. Det finns också en gräns för hur mycket som får sparas *(kontrollera)*. | Det går inte att logga in eller se sin budget, och det står till exempel `Det gick inte att läsa dina uppgifter. Försök igen.` Startar appen om medan databasen är stoppad ligger hela sajten nere. |
| **Resend**, mejlen | 100 mejl per dygn och 3 000 per månad. Appen håller själv räkningen och stannar i tid. | Nya konton får `För många koder har skickats. Vänta en stund och försök igen.` Den som har glömt lösenordet får inget mejl och ingen förklaring. Påminnelser uteblir. Den som redan har ett konto loggar in som vanligt. |
| **GitHub**, koden och schemat för mejlen | Schemat är gratis i ett öppet repo. I ett stängt finns en gräns i minuter per månad, och jobbet tar någon minut om dagen *(kontrollera)*. | Bara påminnelserna och rapporterna påverkas. GitHub stänger också av schemat efter 60 dagar utan ändringar i ett öppet repo, se [Slå på schemat igen](#6-mejl-med-påminnelser-och-månadsrapport). |

Titta på förbrukningen hos Neon och Render någon gång i månaden, och oftare när
besöken ökar.

---

## Innehåll

**För dig som äger sajten**

- [Det här kan du slå på själv](#det-här-kan-du-slå-på-själv)
- [Det här kostar](#det-här-kostar)
- [Publicera en ny version](#publicera-en-ny-version)
- [Om en publicering går fel](#om-en-publicering-går-fel)
- [Byt årets värden](#byt-årets-värden)
- [Artiklarna](#artiklarna)
- [Jämförelsen med Konsumentverket](#jämförelsen-med-konsumentverket-avstängd)
- [Recensionerna](#recensionerna)
- [Se hur många som besöker sidorna](#se-hur-många-som-besöker-sidorna)
- [Testa att koden kommer fram](#testa-att-koden-kommer-fram)

**Köra och driva appen**

- [Vad du behöver](#vad-du-behöver)
- [Installera](#installera)
- [Starta](#starta)
- [Testa](#testa)
- [Var dina uppgifter sparas](#var-dina-uppgifter-sparas)
- [Miljövariabler](#miljövariabler)
- [Lägga ut appen på nätet](#lägga-ut-appen-på-nätet)
- [Dagliga säkerhetskopior](#dagliga-säkerhetskopior)
- [Sökmotorer och Google](#sökmotorer-och-google)

**Sidorna och appen**

- [Sidorna om tjänsten och sidfoten](#sidorna-om-tjänsten-och-sidfoten)
- [De öppna räknarna](#de-öppna-räknarna)
- [Räknaren för lån och avbetalning](#räknaren-för-lån-och-avbetalning)
- [Skapa konto och logga in](#skapa-konto-och-logga-in)
- [Mitt konto](#mitt-konto)
- [Månadsvyn](#månadsvyn)
- [Spenderat och sparat](#spenderat-och-sparat)
- [Diagrammen i månadsvyn](#diagrammen-i-månadsvyn)
- [Kategorier](#kategorier)
- [Återkommande poster](#återkommande-poster)
- [Budget per kategori](#budget-per-kategori)
- [Räkningar och påminnelser](#räkningar-och-påminnelser)
- [Sparmål](#sparmål)
- [Rapport och CSV-export](#rapport-och-csv-export)
- [Översikt över tolv månader](#översikt-över-tolv-månader)
- [Kalender](#kalender)
- [Avtal](#avtal)
- [Räkna](#räkna)
- [Så skriver du ett belopp](#så-skriver-du-ett-belopp)
- [Bra att veta](#bra-att-veta)
- [Inte byggt](#inte-byggt)
- [Projektets filer](#projektets-filer)

---

## Vad du behöver

- **Node.js 22.5 eller senare.** Kontrollera med `node --version`.
- En webbläsare.

Du behöver **ingen databasserver** för att köra appen på din egen dator. Där,
utan `DATABASE_URL`, använder appen PGlite, en PostgreSQL som körs inuti Node och
sparar i en katalog på disken. På nätet krävs en riktig PostgreSQL, här hos Neon.

---

## Installera

```
npm install
```

Kommandot hämtar projektets två beroenden: `pg` (anslutningen till PostgreSQL)
och `@electric-sql/pglite` (den lokala databasen). Kör det en gång, och igen när
`package.json` har ändrats.

---

## Starta

```
npm start
```

Servern skriver en rad i terminalen:

```
Hem och Ekonomi kör på http://127.0.0.1:3000
```

**Öppna adressen själv i webbläsaren.** Appen öppnar inget fönster åt dig.

- `http://127.0.0.1:3000/` är landningssidan med funktioner, artiklar och vanliga frågor.
  Knapparna **Logga in**, **Registrera**, **Kom igång** och **Skapa konto gratis**
  leder till appen.
- `http://127.0.0.1:3000/app` är själva appen.
- `http://127.0.0.1:3000/rakna` är listan med [de öppna räknarna](#de-öppna-räknarna).
- `http://127.0.0.1:3000/artiklar` är listan med [artiklarna](#artiklarna).

Sidorna om tjänsten, som integritetspolicyn och villkoren, beskrivs i
[Sidorna om tjänsten och sidfoten](#sidorna-om-tjänsten-och-sidfoten).

**Låt terminalen vara öppen.** Med `npm start` på din egen dator skickas inga
mejl. Koden för ett nytt konto och länken för nytt lösenord skrivs ut där i
stället (se [På din egen dator](#på-din-egen-dator) och
[Glömt lösenord](#glömt-lösenord)). Stäng appen med `Ctrl+C` i terminalen.

Vill du använda en annan port sätter du miljövariabeln `PORT` innan du startar.

PowerShell:

```
$env:PORT = "3100"; npm start
```

Bash:

```
PORT=3100 npm start
```

Är porten upptagen startar appen inte. Den skriver i stället ett svenskt besked
som börjar `Port <port> är upptagen.` och talar om att du kan stänga det andra
programmet eller sätta `PORT` till ett annat portnummer.

---

## Testa

```
npm test
```

Kommandot kör `node --test "tests/**/*.test.js"`. Hela sviten ska sluta med
raden `ℹ fail 0` och avsluta med exitkod 0. Antalet tester står inte här, eftersom
det växer med varje tillägg. Raden `ℹ tests` i din egen körning är det som gäller.

**Citattecknen runt glob-mönstret är nödvändiga.** Skriv inte
`node --test tests/`. På Node 24 tolkas `tests/` som ett glob-mönster som inte
matchar något, och kommandot avslutas med `Cannot find module`. Använd
`npm test`, så blir det rätt.

**Testerna kan inte öppna din egen lokala databas av misstag.** Node sätter
variabeln `NODE_TEST_CONTEXT` i allt som `node --test` startar. När den är satt
vägrar `src/server/paths.js` att använda den vanliga databaskatalogen, och
testet faller med:

```
Testerna får inte öppna den riktiga databasen. Sätt HEMOCHEKONOMI_DB_FILE.
```

Får du felet i ett nytt test: sätt `HEMOCHEKONOMI_DB_FILE` till `:memory:` i
testet, så körs databasen i minnet. Testet `(TS1)` i `tests/db.test.js` prövar
spärren.

Spärren gäller inte en databas på nätet. **Ha därför inte `DATABASE_URL` satt i
terminalen när du kör testerna.** Den gäller inte heller egna skript som du
startar utan `node --test`.

### Kontrollera beroendena

```
npm run check-deps
```

Kommandot frågar npm om projektets beroenden har kända sårbarheter. Render kör det
vid varje bygge, och en sårbarhet på nivån `high` eller `critical` stoppar bygget.
Den förra versionen av appen ligger då kvar.

| Rad | Vad du gör |
|---|---|
| `Inga allvarliga kända sårbarheter i beroendena.` | Ingenting. |
| `<paket>: <allvar>, <adress>` | Öppna adressen och läs vad som gäller. Kör `npm update`, sedan `npm test`, och checka in `package-lock.json`. |
| `Beroendena kunde inte kontrolleras: npm svarade inte. Bygget fortsätter.` | Ingenting. Kontrollen görs om vid nästa bygge. |
| `Beroendena kunde inte kontrolleras: npm audit gav ett okänt svar.` | Försök igen om en stund. |
| `npm audit har ett nytt format. Uppdatera scripts/check-deps.js.` | Skriptet måste ändras för den nya versionen av npm. |

Finns ingen rättad version, och rör felet inte appen, kan du göra ett undantag i
`audit-undantag.json`, i en egen commit:

```
[{ "url": "https://github.com/advisories/GHSA-…", "reason": "Varför felet inte rör appen.", "until": "2027-01-31" }]
```

`until` är sista dagen undantaget gäller och får ligga högst 90 dagar fram.

---

## Sidorna om tjänsten och sidfoten

Utöver appen har servern de här sidorna. De flesta är en fil i `src/web/`. Räknarna
under `/rakna`, artiklarna, ordlistan och checklistorna byggs i stället av servern,
med `src/artiklar/mall.html` som mall:

| Adress | Fil | Innehåll |
|---|---|---|
| `/` | `landning.html` | Landningssidan. |
| `/integritet` | `integritet.html` | Integritetspolicy. |
| `/villkor` | `villkor.html` | Användarvillkor. Lovar svar på frågor inom en arbetsdag. |
| `/cookies` | `cookies.html` | Vilken kaka tjänsten använder. |
| `/tillganglighet` | `tillganglighet.html` | Vad som är prövat för tillgängligheten, och hur du rapporterar en brist. |
| `/kontakt` | `kontakt.html` | Kontaktadressen `info@hemochekonomi.se`. Lovar svar inom en arbetsdag. |
| `/vanliga-fragor` | `vanliga-fragor.html` | Samma frågor och svar som avsnittet Vanliga frågor på landningssidan. |
| `/rakna` | `src/server/calculators.js` | Listan med [de öppna räknarna](#de-öppna-räknarna). |
| `/rakna/<namn>` | `src/server/calculators.js` | En räknare. Det finns nio. |
| `/raknare` | `raknare.html` | [Räknaren för lån och avbetalning](#räknaren-för-lån-och-avbetalning), som jämför två lån. |
| `/artiklar` | `src/server/articles.js` | Listan med [artiklarna](#artiklarna). |
| `/artiklar/<namn>` | `src/artiklar/<namn>.md` | En artikel. |
| `/ordlista` och `/ordlista/<ord>` | `src/ordlista/<ord>.md` | [Ordlistan](#ordlistan-checklistorna-och-spartipsen). Finns inte på nätet förrän ett ord är publicerat. |
| `/checklistor` och `/checklistor/<namn>` | `src/checklistor/<namn>.md` | Checklistorna, som också går att ladda ner som PDF. Finns inte på nätet förrän en är publicerad. |

Räknarna behöver JavaScript. Allt annat går att läsa utan. Sidorna står i
`/sitemap.xml`, men aldrig utkast, se [Sökmotorer och Google](#sökmotorer-och-google).

**`/vanliga-fragor` är en kopia av frågorna på landningssidan.** Ändrar du en
fråga eller ett svar måste du ändra den på båda sidorna. Testet `(FOT19)` i
`tests/sidfot.test.js` faller om kopiorna skiljer sig.

**Löftet om svar inom en arbetsdag** står på `/kontakt` och `/villkor`. Det är
ett löfte om att en människa svarar på mejl, och inget i koden kan hålla det.

### Landningssidans meny och bilder

Menyn har länkarna **Funktioner**, **Pris**, **Artiklar**, **Räkna** och **FAQ**. På
smala skärmar ligger de bakom menyknappen, tillsammans med **Logga in**. Artiklar går
till `/artiklar` och Räkna till `/rakna`. De andra tre går till avsnitt på
landningssidan. Bara landningssidan har menyn.

Under **Så ser appen ut** står tre skärmbilder med påhittade uppgifter. Alla bilder
ligger i `src/web/bilder/`:

| Fil | Används till |
|---|---|
| `app-manad.webp`, `app-kategorier.webp`, `app-rakna.webp` | Skärmbilderna på landningssidan. |
| `hero.webp` | Bilden överst på landningssidan. |
| `hero.png` | Bilden som visas när någon delar landningssidan, en av sidorna om tjänsten eller en artikel utan egen bild. Den ska vara PNG och ha samma motiv som `hero.webp`. |
| `delning-<namn>.png` | Bilden som visas när någon delar en räknare, `/rakna`, `/raknare`, `/artiklar`, ordlistan eller checklistorna. 1200 × 630 bildpunkter och högst 150 000 byte. En artikels delningsbild ligger i `src/artiklar/`. |

**Så byter du en skärmbild:**

1. Starta appen lokalt med ett tomt konto (se
   [Var dina uppgifter sparas](#var-dina-uppgifter-sparas)) och lägg in påhittade
   uppgifter.
2. Ta bilden i ljust läge, utan sidomenyn och utan din e-postadress.
3. Gör om den till WebP i ett bildprogram: 1200 × 800 bildpunkter och högst
   200 000 byte. Projektet har inget eget verktyg för det.
4. Spara den med samma filnamn i `src/web/bilder/`.
5. Visar bilden andra uppgifter än förut: ändra `alt`-texten i `src/web/landning.html`.
6. Kör `npm test`. Testet `(SS2)` i `tests/startsida.test.js` prövar format, mått och
   storlek.

### Sidfoten

Varje sida i tabellen ovan har samma sidfot. Appen på `/app` har ingen sidfot.
Sidfoten innehåller:

- den vita loggan, en kort ingress och knappen **Skapa konto gratis**, som
  öppnar appen i läget Skapa konto (`/app?registrera`);
- tre kolumner med länkar: **Hem och Ekonomi** (Funktioner, Pris, Räkna,
  Artiklar), **Hjälp** (FAQ, Så fungerar det, Kontakt) och **Juridiskt** (Integritet,
  Cookies, Användarvillkor, Tillgänglighet). FAQ går till `/vanliga-fragor`,
  Kontakt till `/kontakt`, Räkna till `/rakna` och Artiklar till `/artiklar`.
  Funktioner, Så fungerar det och Pris går till avsnitten på landningssidan.
  Servern tar bort länken Artiklar när det inte finns någon artikel att visa;
- rubriken **Om tjänsten** med två korta stycken;
- länken **Om kakor**;
- sist raden `© <år> Hem & Ekonomi`.

Sidfoten är mörk i både ljust och mörkt läge.

**Om kakor** är ett `<details>`-element. Webbläsaren öppnar och stänger rutan
själv, så den fungerar utan JavaScript. Rutan säger att tjänsten bara använder
en kaka, `hemochekonomi_session`, som behövs för inloggningen, och länkar till
`/cookies`.

**Årtalet sätts av servern.** I filerna står platshållaren `{{YEAR}}` i stället
för ett årtal. Servern byter den mot innevarande år varje gång sidan hämtas.
Året tas ur serverns datum (`todayIso()` i `src/core/dates.js`), alltså i
serverns tidszon. Du behöver inte ändra något när året byts.

**Sidfoten står för hand i varje fil.** Ändrar du sidfoten måste du ändra den
likadant i alla HTML-filerna i tabellen och i `src/artiklar/mall.html`. Testet `(FOT5)` i `tests/sidfot.test.js`
jämför varje kopia med konstanten `SIDFOT` i samma testfil, som är samma text
som "Sidfoten, ordagrant" i `ARKITEKTUR.md` del 12, och faller om en fil
skiljer sig. Ändra därför `ARKITEKTUR.md` först, sedan testet och filerna.
Lägger du till en ny HTML-fil i `src/web/` faller testerna också, tills sidan
står i listan `PUBLIC_PAGES` i `tests/helpers/sidor.js`.

### Kontrollera sidfoten själv

Testerna läser bara HTML och CSS. De kan inte se hur sidfoten ser ut. Öppna en
av sidorna i tabellen ovan och kontrollera själv:

- på en **mobil** (smalare än 600 bildpunkter): allt står i en kolumn;
- på en **surfplatta** (600 till 959 bildpunkter): de tre länkkolumnerna står
  bredvid varandra, med loggan och knappen ovanför;
- på en **dator** (960 bildpunkter och bredare): loggan och knappen står till
  vänster och länkkolumnerna till höger;
- i **ljust och mörkt läge**, som du ställer in i datorns eller telefonens
  inställningar: texten ska gå att läsa i båda;
- att rutan **Om kakor** går att öppna och stänga med **musen** och med
  **tangentbordet**: tryck Tabb tills Om kakor är markerad och tryck Enter.

I webbläsarens utvecklarverktyg kan du ställa in bredden och det mörka läget
utan en annan enhet.

---

## De öppna räknarna

På `/rakna` finns räknare som alla kan använda utan konto. Länken **Räkna** i
landningssidans meny och i sidfoten leder dit. Det besökaren skriver sparas inte.

| Adress | Vad den räknar ut |
|---|---|
| `/rakna/ranta-pa-ranta` | Hur ett sparande kan växa. |
| `/rakna/lan` | Vad ett lån kostar, med löptid eller fast amortering. |
| `/rakna/valuta` | Kronor till andra valutor och tillbaka, med Riksbankens kurs. |
| `/rakna/elkostnad` | Fast mot rörligt elavtal, med besökarens egna priser. |
| `/rakna/bilkostnad` | Vad bilen kostar per mil, månad och år. |
| `/rakna/lon-efter-skatt` | Lönen efter skatt i en vald kommun. |
| `/rakna/bolan` | Hur dyr bostad pengarna räcker till. |
| `/rakna/rot-och-rut` | Avdraget och vad man betalar själv. |
| `/rakna/csn` | Ungefär vad man betalar tillbaka på studielånet per år. Gäller lån från 2022. |

På `/rakna` finns också ett kort till [räknaren som jämför två lån](#räknaren-för-lån-och-avbetalning).

### Visa en räknare på någon annans webbplats

Alla räknare i tabellen utom valutan går att bädda in på en annan sida:

1. Öppna räknaren och klicka **Visa räknaren på din egen webbplats**, längst ner.
2. Klicka i rutan med kod, så markeras allt. Kopiera koden.
3. Klistra in den i den andra sidans HTML.

Den inbäddade räknaren har adressen `/badda-in/<namn>`. Den sätter inga kakor, kan inte
läsa något från ett konto och räknas inte i [besöksstatistiken](#se-hur-många-som-besöker-sidorna).

### Byt årets värden

**Det här måste göras en gång om året, i december.** Fyra räknare bygger på regler och
belopp som ändras vid årsskiftet: lön efter skatt, bolån, rot och rut, och CSN. Nu finns
bara värdena för 2027.

**Om ingen gör det** fortsätter räknarna att fungera med det gamla årets värden. Från den
1 januari står det på sidan, till exempel:
`Vi har inte lagt in värdena för 2028 ännu. Räknaren använder värdena för 2027, så svaret kan vara fel.`

**Det är säkert att lägga in dem i förväg.** Servern väljer år efter dagens datum, så nya
värden börjar gälla av sig själva den 1 januari. En räknare byter år först när alla dess
värden finns, så två års värden blandas aldrig.

Det här gör du själv:

1. Titta i mitten av december om Skatteverket och CSN har publicerat nästa års belopp.
   CSN:s ränta för 2027 kom den 3 december 2026. Källorna står längst ner på varje räknare,
   under **Källor**.
2. Be någon som kan programmera att lägga in värdena, enligt listan nedan.
3. [Publicera](#publicera-en-ny-version) före nyår.
4. Öppna de fyra räknarna efter nyår. Överst ska det stå `Värdena gäller <årtalet>.`

Det här gör den som kan:

1. Läs varje värde på myndighetens egen sida. Gissa aldrig.
2. Lägg till en ny rad för det nya året för varje nyckel i `src/core/yearly-values.js`, med
   källans adress och dagen den lästes. Ändra inte raderna för det gamla året.
3. Lägg till en ny lista med kommunernas skattesatser i `src/core/municipalities.js`.
4. Kontrollera att reglerna räknas på samma sätt som förra året. Lönen efter skatt ska
   jämföras med Skatteverkets nya skattetabell.
5. Uppdatera testerna, bland dem `tests/yearly-values.test.js`, som i dag kräver att
   värdena för 2027 används också 2028. Kör `npm test`.

Så lästes värdena för 2027: `dokumentation/kallor/varden/varden.md`.

**Texterna har också årtal.** Sök efter det gamla året i `src/artiklar/`, `src/ordlista/`
och `src/checklistor/` vid samma tillfälle. Konsumentverkets siffror har en
[egen genomgång](#varje-år).

**Ändras en regel mitt i året**, till exempel taket för rotavdraget, måste någon rätta den
då. Filen har ett värde per år.

---

## Räknaren för lån och avbetalning

Räknaren finns på `/raknare`, och du hittar den från `/rakna`. Du behöver inget konto.
Den visar vad ett lån eller en avbetalning kostar per månad och totalt.

Det här är inte samma sak som [Räkna](#räkna) i appen, som kräver att du är
inloggad. Räknaren här tar med kontantinsats och avgifter och visar den effektiva
räntan. Lånekalkylatorn i Räkna gör inte det, men kan räkna med en fast
amortering per månad.

Sidan har två likadana kalkyler, **Lån A** och **Lån B**, så att du kan jämföra
två erbjudanden. Du kan använda bara den ena.

| Fält | Vad du skriver |
|---|---|
| **Pris eller lånebelopp (kr)** | Till exempel `10000`. |
| **Kontantinsats (kr, valfritt)** | Det du betalar direkt. Dras av från priset. |
| **Ränta per år (%)** | 0 till 50, till exempel `4,5`. Skriv `0` för en räntefri avbetalning. |
| **Löptid (månader)** | 1 till 360 hela månader. |
| **Uppläggningsavgift (kr, valfritt)** | Betalas en gång, i den första månaden. |
| **Avgift per månad (kr, valfritt)** | Till exempel en aviavgift. |

Skriv beloppen utan mellanslag och utan `kr`, som i
[resten av appen](#så-skriver-du-ett-belopp). Resultatet räknas om medan du
skriver:

- **Kostnad per månad**, **Totalt att betala** och **Ränta och avgifter**;
- **Effektiv ränta**: vad lånet kostar per år när både ränta och avgifter är
  inräknade;
- en text om den första eller sista betalningen skiljer sig från de andra;
- en ring som visar hur stor del som är lånebelopp och hur stor del som är ränta
  och avgifter;
- **Visa betalningsplanen**, en tabell med betalning, ränta, amortering, avgift
  och kvarvarande skuld för varje månad.

**Prova med ett exempel.** Skriv `10000` som pris, `8` som ränta och `10` som
löptid, och lämna de andra fälten tomma. **Kostnad per månad** ska bli
`1 037,03 kr`.

Räknaren visar ett räkneexempel. Långivarens egna villkor gäller, och deras
belopp kan skilja sig från exemplet.

### Lägg till i budgeten

Är du inloggad i samma webbläsare visas också delen **I din budget**. Den visar
hur stor del av den här månadens inkomster som kostnaden per månad motsvarar.

Skriv ett **Namn i budgeten**, kontrollera **Första månaden (ÅÅÅÅ-MM)** och
klicka **Lägg till i budgeten**. Då skapas en återkommande utgift varje månad i
kategorin Lån & krediter, från den första till den sista månaden. Du hittar den
under **Fast kostnad** i månadsvyn och kan ändra eller ta bort den där.

Budgeten får samma belopp varje månad. **Uppläggningsavgiften och en avvikande
första eller sista betalning kommer inte med.** Lägg in dem som egna poster om du
vill ha med dem.

När lånet är tillagt är knappen avslagen, så att samma lån inte läggs till två
gånger av misstag. Den går att använda igen när du har ändrat något i samma lån,
till exempel priset, namnet eller första månaden. Laddar du om sidan börjar den om
från början och minns inte vad du har lagt till.

---

## Artiklarna

Artiklarna handlar om privatekonomi och går att läsa utan konto. Besökaren ser dem
på tre ställen:

- **Populära artiklar** på landningssidan visar kort för de tre senast publicerade.
- `/artiklar` visar kort för alla artiklar, den senaste först.
- `/artiklar/<namn>` är själva artikeln, med bild, datum och ibland en räknare.

Finns ingen publicerad artikel visar den publika sajten varken Populära artiklar
eller länken Artiklar i menyn och sidfoten.

### Lägg till en artikel

En artikel är en textfil och en bild i `src/artiklar/`. Ingen annan fil behöver
ändras: sidan, listan, kortet på landningssidan och sitemapen följer med.

1. Skapa `src/artiklar/<namn>.md`. Namnet blir adressen: a till z, siffror och
   bindestreck mellan orden, högst 60 tecken. Spara filen som UTF-8.
2. Lägg bilden i samma katalog, se [Bilden](#bilden).
3. Kör `npm start`, öppna `http://127.0.0.1:3000/artiklar/<namn>` och läs. När du
   ändrar filen räcker det att ladda om sidan.
4. Kör `npm test`.
5. Publicera, se [Utkast och publicering](#utkast-och-publicering).

Så här ser en hel fil ut, till exempel `src/artiklar/bygg-en-buffert.md`:

```
---
title: Så bygger du en buffert
description: En buffert är pengar för det som inte går att planera. Läs hur du kommer igång och hur mycket du kan lägga undan.
category: SPARA
ingress: Pengar på ett eget konto gör en trasig tvättmaskin lättare att hantera.
image: bygg-en-buffert.svg
alt: En spargris bredvid en hög med mynt.
published: 2026-12-28
draft: true
---
En buffert är pengar du bara använder när något **oväntat** händer.

## Kom igång

1. Välj ett belopp du klarar varje månad.
2. Flytta pengarna samma dag som lönen kommer.

Så här växer 500 kr i månaden med 2 % om året:

::: rantaexempel
start: 0
monthly: 500
rate: 2
years: 5
:::

Du kan också [räkna själv i appen](/app?rakna).

::: knapp
text: Skapa konto gratis
href: /app?registrera
:::
```

Exemplet visar formen men är för kort: `npm test` kräver 500 till 900 ord.

**Huvudet** står mellan två rader med `---`. Varje rad är `nyckel: värde`:

| Nyckel | Vad du skriver |
|---|---|
| `title` | Rubriken, 10 till 70 tecken. |
| `description` | Texten i sökresultat, 70 till 160 tecken. |
| `category` | Ett ord med 2 till 20 versaler, till exempel `SPARA`. |
| `ingress` | Den korta texten på kortet och överst i artikeln, 40 till 160 tecken. |
| `image` | Bildens filnamn. |
| `alt` | Vad bilden visar, 10 till 200 tecken. |
| `share` | Valfri. PNG-bilden som visas när någon delar artikeln, 1200 x 630 bildpunkter, i samma katalog. Utan raden visas landningssidans bild, `hero.png`. |
| `published` | Datum som `ÅÅÅÅ-MM-DD`. |
| `updated` | Valfri. Datum, inte före `published`. |
| `order` | Valfri. 1 till 99. Ordningen mellan artiklar med samma `published`, lägst först. |
| `draft` | Valfri. Bara `true`. |

**Texten** skrivs i enkel Markdown. Det här går att använda:

- `## Rubrik` och `### Underrubrik`. Artikelns titel blir huvudrubriken.
- `**fet**` och `*kursiv*`.
- Punkter med `- ` och numrerade punkter med `1. `, `2. ` och så vidare. Fortsätter
  en punkt på nästa rad börjar den raden med två blanksteg.
- `[text](adress)`. Adressen är en egen sida, till exempel `/raknare`, en adress
  som börjar med `https://` eller `mailto:info@hemochekonomi.se`.

Lämna en tom rad mellan stycken, rubriker, listor och block. HTML, tabeller, citat,
kodtecken och bilder i texten stöds inte.

**Blocken** börjar med `::: namn` och slutar med `:::`. Varje block får stå en gång
per artikel:

| Block | Rader | Vad det visar |
|---|---|---|
| `kurs` | `currency` | Den senast sparade kursen för valutan, till exempel `currency: USD`. Kräver också `valutaraknare` med samma valuta. |
| `valutaraknare` | `currency` | En valutaräknare som börjar med den valutan. |
| `rantaexempel` | `start`, `monthly`, `rate`, `years` | Ett färdigt exempel på ränta på ränta. Samma gränser som i [Räkna](#ränta-på-ränta). Alla fyra raderna måste stå, men `start` eller `monthly` får vara `0`. |
| `rantaraknare` | inga | En räknare för ränta på ränta. |
| `knapp` | `text`, `href` | En gul knapp. Texten har 3 till 40 tecken, och `href` är en egen sida, till exempel `/app`. |

Valutorna är de som finns i listan `CURRENCIES` i `src/core/exchange.js`.

### Bilden

Filnamnet har a till z, siffror och bindestreck och slutar med `.svg` eller `.png`.
Bilden visas i formatet 16:9.

**SVG.** `npm test` kräver att filen

- börjar exakt med
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">`,
  och därefter har bakgrunden `<rect width="800" height="450" fill="#a3c6f2"/>`;
- bara har elementen `g`, `rect`, `circle`, `ellipse`, `path`, `line`, `polyline` och
  `polygon`, utan text, stilar, länkar och kommentarer;
- bara har färgerna `#0b2c63`, `#014085`, `#01529c`, `#0069b7`, `#8fc2f2`,
  `#a3c6f2`, `#d6deec`, `#eef1f7`, `#ffffff`, `#f7f5ef`, `#4a5875`, `#e3a21a` och
  `#feed7e`;
- bara har ASCII-tecken och är högst 20 000 byte.

Utgå gärna från en av bilderna som redan finns i katalogen.

**PNG.** Använd 1600 × 900 bildpunkter och högst 200 000 byte. Det prövas inte av
testerna.

### Utkast och publicering

Med raden `draft: true` är artikeln ett utkast. **Den syns när du kör appen på din
egen dator, märkt Utkast, men aldrig på nätet.** Där svarar adressen `404`. Du kan
alltså pusha ett utkast utan att det publiceras.

För att publicera: ta bort hela raden `draft: true`, sätt `published` till rätt
datum och följ [Publicera en ny version](#publicera-en-ny-version). Datumet styr inte när artikeln syns. Den syns så
snart den nya versionen är driftsatt.

De tre första artiklarna (`dollar-i-kronor`, `basta-sattet-att-budgetera` och
`ranta-pa-ranta`) måste ha samma `published`, annars faller testet `(AR9)`.

### Om något är fel i filen

Artikeln visas inte, och adressen svarar `404`. Resten av sajten fungerar som
vanligt. I terminalen, eller i Renders logg, står filen, raden och felet:

```
Artikeln bygg-en-buffert.md visas inte: rad 3: description ska ha 70–160 tecken.
```

Samma rad skrivs bara en gång tills servern startas om. `npm test` faller också, i
testet `(AR9)`. Rätta filen och ladda om sidan.

### Ordlistan, checklistorna och spartipsen

Texterna är Markdown-filer med ett huvud, precis som artiklarna, och raden `draft: true`
fungerar likadant: texten syns lokalt men finns inte på nätet förrän raden tas bort.

**Publicera i rätt ordning.** En publicerad text får inte länka till ett utkast, för då
leder länken ingenstans. Publicera därför orden först, eller samtidigt med artikeln.
Glömmer du det faller `tests/lankar.test.js`.

- **Ordlistan:** en fil per ord i `src/ordlista/`, med fälten `word` och `description`.
- **Checklistorna:** en textfil och en PDF per lista i `src/checklistor/`.
- **Månadens spartips på startsidan:** en fil per månad i `src/spartips/`, `01.md` till
  `12.md`. Finns inget tips för månaden visas ingenting.

Ändrar du en checklista måste PDF:en göras om. Starta appen lokalt och kör:

```
chrome --headless --no-pdf-header-footer --print-to-pdf=src/checklistor/flytt.pdf http://127.0.0.1:3000/checklistor/flytt
```

Skriv sedan in de nya kontrollsummorna i `tests/helpers/checklistor.json`. Testet
`tests/checklists.test.js` visar dem när det fallerar.

---

## Skapa konto och logga in

**Första gången skapar du ett konto:**

1. Gå till `/app`, på din egen dator `http://127.0.0.1:3000/app`, och klicka
   **Skapa konto**.
2. Skriv din **E-postadress** och välj ett lösenord på **minst 10 tecken**. En
   mening med flera ord är lätt att minnas och svår att gissa.
3. Klicka **Skicka kod**.
4. Hämta koden på sex siffror i mejlet, eller i terminalen om du kör appen på din
   egen dator. Koden visar att adressen är din.
5. Skriv den i fältet **Kod från mejlet** och klicka **Skapa konto**. Du är
   inloggad direkt.

**Därefter loggar du in med e-post och lösenord**, utan kod. Hade du redan ett
konto fortsätter det att fungera med samma lösenord.

- Du förblir inloggad i 30 dygn i samma webbläsare. **Logga ut** finns i
  sidomenyn. Då töms allt som hör till ditt konto från sidan. Uppgifterna finns
  kvar till nästa gång du loggar in.
- Är adressen eller lösenordet fel står `Fel e-postadress eller lösenord.` och under det
  `Är du ny här? Skapa konto`, oavsett om adressen har ett konto.
- Efter tio felaktiga försök med samma adress inom en kvart får du vänta en
  stund innan du kan försöka igen.

Bra att veta om koden för ett nytt konto:

- Den gäller i **15 minuter** och kan bara användas en gång.
- Skriv in den i samma flik som du bad om den i. Du kan ladda om sidan utan att
  börja om.
- **Skicka ny kod** mejlar en ny. Använd då den nya koden, den förra gäller inte
  längre på sidan.
- **Tillbaka och ändra adressen** låter dig rätta adressen. Lösenordet skriver du
  då igen.
- Du får **fem försök** per kod. Därefter måste du be om en ny.
- Har adressen redan ett konto kommer i stället ett mejl som säger det. Logga då
  in med ditt lösenord.
- Till samma adress från samma internetuppkoppling skickas högst 5 koder i timmen
  och 10 per dygn. Räknat på alla uppkopplingar får en adress högst 10 i timmen
  och 30 per dygn, och räknat på alla adresser får en uppkoppling högst 20
  mejl per dygn, med nytt lösenord och kontots andra mejl inräknade. När taket är nått står
  `För många koder har skickats. Vänta en stund och försök igen.`

### Glömt lösenord

Klicka **Glömt lösenordet?**, skriv din adress och klicka **Skicka länk**. Sidan
svarar alltid
`Om adressen har ett konto har vi skickat en länk dit. Den gäller i en timme. Titta också i skräpposten.`
Svaret är detsamma om adressen saknar konto, och också när mejlet inte gick att
skicka. Felet syns då bara i loggen, se [Om mejlet inte kommer](#om-mejlet-inte-kommer).

Länken öppnar **Välj ett nytt lösenord**. När du har sparat det nya lösenordet
loggas du ut överallt annars och in i den webbläsare du står i.

**Lokalt skickas inget mejl.** Länken skrivs i terminalen där `npm start` körs:

```
Länk för nytt lösenord till anna@exempel.se: http://127.0.0.1:3000/app?aterstall=…
```

På nätet mejlas länken via Resend, se [Miljövariabler](#miljövariabler).

---

## Testa att koden kommer fram

### På din egen dator

1. Starta med `npm start`, öppna `http://127.0.0.1:3000/app` och klicka
   **Skapa konto**.
2. Skriv en e-postadress och ett lösenord och klicka **Skicka kod**.
3. Titta i terminalen där `npm start` körs. Där står en rad som den här, med din
   adress och din kod:

   ```
   Kod för nytt konto till anna@exempel.se: 123456
   ```

   Har adressen redan ett konto står det i stället
   `Adressen anna@exempel.se har redan ett konto. Logga in: http://127.0.0.1:3000/app`
4. Skriv in koden på sidan och klicka **Skapa konto**.

Sidan säger att mejlet är skickat, men **inget mejl skickas** så länge
`RESEND_API_KEY` inte är satt. Startar du i stället med `npm run dev` och har
`RESEND_API_KEY` i din `.env` skickas ett riktigt mejl, och då står koden inte i
terminalen.

### På nätet

1. Öppna `https://hemochekonomi.se/app`, klicka **Skapa konto**, skriv en
   e-postadress som **inte har ett konto** och som du kan läsa mejl på, välj ett
   lösenord och klicka **Skicka kod**.
2. **På sidan** ska det stå `Skriv in koden` och
   `Vi har skickat ett mejl till <din adress>. Skriv in koden som står där. Den gäller i 15 minuter. Titta också i skräpposten.`
3. **I inkorgen** ska det komma ett mejl från **Hem och Ekonomi** med ämnet
   `Din kod till Hem och Ekonomi`. Titta i skräpposten om det inte syns. Är ämnet
   `Du har redan ett konto i Hem och Ekonomi` har adressen ett konto: logga in med
   lösenordet.
4. Skriv in koden och klicka **Skapa konto**. Ser du månadsvyn fungerar allt.

### Om mejlet inte kommer

Titta på de här ställena, i den här ordningen:

1. **Sidan.** Vad står det?

   | Text på sidan | Vad det betyder |
   |---|---|
   | `Vi har skickat ett mejl till …` | Resend tog emot mejlet. Titta i skräpposten och sedan i Resend, punkt 2. |
   | `Det gick inte att skicka mejlet. Försök igen om en stund.` | Inget mejl skickades. Orsaken står i Renders logg, punkt 3. |
   | `Mejltjänsten svarade inte, så vi vet inte om mejlet till … har skickats. …` | Resend svarade inte. Vänta några minuter och klicka annars **Skicka ny kod**. |
   | `För många koder har skickats. Vänta en stund och försök igen.` | Taket för antalet koder är nått. Inget mejl skickades. |

2. **Resend.** Logga in på [resend.com](https://resend.com). Under **Emails** står
   varje mejl och om det har levererats. Står det att mejlet studsade är adressen
   fel eller mottagarens mejltjänst sa nej. Under **Logs** står varje anrop från
   appen och vad Resend svarade. Finns det inget alls där har appen aldrig nått
   Resend.

3. **Renders logg.** Öppna webbtjänsten hos Render och välj **Logs**. Leta efter
   en av de här raderna:

   | Rad i loggen | Vad du gör |
   |---|---|
   | `Mejlet skickades inte: RESEND_API_KEY saknas.` | Lägg in `RESEND_API_KEY` hos Render. |
   | `Mejlet skickades inte: RESEND_API_KEY innehåller otillåtna tecken.` | Kopiera nyckeln från Resend igen, utan mellanslag och citattecken. |
   | `Mejlet skickades inte: RESEND_FROM saknas.` | Lägg in `RESEND_FROM` hos Render. |
   | `Mejlet skickades inte: RESEND_FROM är ingen giltig avsändare.` | Skriv bara adressen, `noreply@hemochekonomi.se`. |
   | `Mejlet skickades inte: taket för antalet mejl är nått (<sort>).` | Appens eget tak för antalet mejl är nått. Vänta: taket räknar de senaste 24 timmarna och de senaste 31 dagarna. Raden skrivs högst en gång i timmen, med antalet sedan förra raden. |
   | `Mejlet skickades inte: Resend svarade <nummer> (<felnamn>).` | Resend sa nej. Läs hela förklaringen under **Logs** i Resend. Kontrollera att nyckeln finns kvar, att domänen är verifierad och att kvoten för antal mejl inte är slut. |
   | `Oklart om mejlet skickades: inget svar från Resend (<felnamn>).` | Resend svarade inte inom 10 sekunder eller gick inte att nå. Försök igen om en stund. |
   | `Fel: <väg> (<feltyp>, <plats i koden>).` | Något gick fel i appen eller i databasen. Raden säger vilket anrop det gällde och var i koden det hände, aldrig vad användaren skrev. `Fel: <n> rader till skrevs inte ut.` betyder att samma fel kom många gånger. |

   När mejlet skickas som det ska skrivs ingen rad. **På nätet** innehåller loggen
   aldrig koden, länken eller e-postadressen, så du kan inte läsa koden där. Det
   gäller inte terminalen på din egen dator: utan `RESEND_API_KEY` skrivs de ut där.

Ett ändrat värde under **Environment** hos Render gäller först efter en ny publicering: välj
**Save, rebuild, and deploy** när du sparar, eller **Manual Deploy → Deploy latest commit**.
**Restart service** räcker inte, för den startar med de gamla värdena.

---

## Jämförelsen med Konsumentverket (avstängd)

Översikt har ett kort som jämför dina utgifter med Konsumentverkets beräkningar för
2027. Det är byggt men **syns inte**, eftersom ingen har jämfört siffrorna med
Konsumentverkets PDF ännu. De är hämtade med ett sökverktyg. Så länge kortet är avstängt
laddas siffrorna inte ner av appen, och servern svarar `404` på filen med dem.

### Siffrorna att jämföra

Öppna https://publikationer.konsumentverket.se/downloads/beraknade-hushallskostnader/2989/view
(Hushållskostnader 2027) och jämför varje tal nedan. Underlaget säger inte vilka sidor tabellerna står
på: den ena är per person och ålder, den andra per hushåll. Allt är kronor per månad.

**Per person**

| Post | 0 år | 1–3 år | 4–6 år | 7–10 år | 11–14 år | 15–17 år | 18–24 år | 25–50 år | 51–70 år | 71+ år |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Livsmedel, all mat lagas hemma | 1 050 | 1 120 | 1 730 | 2 160 | 2 680 | 3 090 | 2 870 | 2 760 | 2 530 | 2 480 |
| Livsmedel, utom lunch på vardagar | 720 | 840 | 1 340 | 1 670 | 2 070 | 2 390 | 2 220 | 2 130 | 1 950 | 1 920 |
| Kläder och skor | 1 090 | 1 070 | 1 170 | 1 150 | 1 020 | 970 | 880 | 840 | 800 | 730 |
| Fritid och lek | 130 | 240 | 420 | 470 | 410 | 530 | 640 | 620 | 610 | 570 |
| Mobiltelefon | – | – | – | 80 | 80 | 140 | 140 | 140 | 110 | 110 |
| Personlig hygien | 530 | 690 | 180 | 180 | 400 | 610 | 630 | 650 | 630 | 570 |
| Barn- och ungdomsförsäkring | 240 | 240 | 240 | 240 | 240 | 240 | – | – | – | – |
| Övrig barnutrustning | 1 040 | 580 | 20 | 20 | – | – | – | – | – | – |

**Per hushåll, efter antal personer**

| Post | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Förbrukningsvaror | 210 | 310 | 470 | 570 | 700 | 800 | 910 |
| Hemutrustning | 930 | 1 040 | 1 320 | 1 580 | 1 800 | 1 970 | 2 070 |
| Internet- och mobilabonnemang | 1 010 | 1 240 | 1 470 | 1 710 | 1 940 | 2 170 | 2 410 |
| Övriga medietjänster | 730 | 780 | 830 | 830 | 830 | 830 | 980 |
| Hushållsel | 500 | 660 | 880 | 1 090 | 1 270 | 1 440 | 1 610 |
| Vatten och avlopp | 230 | 460 | 690 | 930 | 1 140 | 1 380 | 1 610 |
| Hemförsäkring | 150 | 170 | 210 | 260 | 300 | 350 | 390 |

Kontrollera också:

- **Strecken.** Raderna med tomma rutor (mobiltelefon, barnförsäkring och barnutrustning)
  är de osäkraste.
- **Att två tal inte har bytt plats** mellan två rader i samma kolumn. Summorna stämmer
  ändå då.
- **Avdraget för barn under 8 år** på internet och mobil, 229 kr. Gäller det per barn?
  Tills det är klart visar appen ingen siffra för mobil och internet när någon är 10 år
  eller yngre.

**När allt stämmer** ber du någon som kan programmera att ändra `COMPARISON_VISIBLE` i
`src/core/comparison-visible.js` till `true`, och testet i `tests/consumer-costs.test.js`
som kräver `false`. Kortet syns när ändringen är [publicerad](#publicera-en-ny-version).

### Varje år

När Konsumentverket ger ut nya beräkningar: byt siffrorna, `year`, `page`, `url` och
`checked` i `src/core/consumer-costs.js` och i `utkast/varden/konsumentverket.json`, stäng av
kortet och jämför siffrorna på nytt. Källan och datumet ska alltid stå vid siffrorna, och
de får inte ingå i något man betalar för utan att Konsumentverket har tillfrågats.

---

## Recensionerna

Den som har ett konto kan skriva en recension i appen, se [Din recension](#din-recension).
Ingen visas förrän du som äger sajten har godkänt den. De godkända rör sig som små kort
nederst i bilden överst på startsidan. Där visas de tolv du har godkänt senast, oavsett
antalet stjärnor. Utan godkända recensioner syns ingen rad alls.

### Välj vem som godkänner

1. Skapa ditt eget konto i appen först, om du inte redan har ett.
2. Öppna webbtjänsten hos Render, välj **Environment** och lägg till
   `REVIEW_OWNER_EMAIL`. Värdet är adressen du loggar in i appen med, utan citattecken.
   Stora och små bokstäver spelar ingen roll.
3. Välj **Save, rebuild, and deploy** och vänta tills publiceringen är klar.
4. Ladda om appen och öppna **Mitt konto**. Nu finns kortet **Recensioner att granska**.

- Ta en adress som bara du kommer åt. Den som har kontot med den adressen avgör vad som
  visas på startsidan.
- Byter du e-postadress i appen måste du ändra variabeln också. Annars försvinner kortet.
- Skriv aldrig adressen i en fil i projektet. Koden ligger öppet på nätet.
- Ditt eget konto kan inte lämna en recension. Har det redan en visas den inte och går
  bara att ta bort.

Lokalt sätter du variabeln i terminalen innan du startar, på samma sätt som `PORT` i
[Starta](#starta).

### Godkänn, neka och ångra

När något väntar säger månadsvyn till, till exempel
`1 recension väntar på dig under Mitt konto.` Du får inget mejl. Öppna **Mitt konto** och
kortet **Recensioner att granska**:

| Lista | Knappar | Vad som händer |
|---|---|---|
| **Väntar** | **Godkänn**, **Neka** | En godkänd visas på startsidan. En nekad visas inte, och den som skrev den ser det i sitt kort och kan ändra och spara igen. |
| **Godkända** | **Ångra**, **Neka** | Båda tar bort den från startsidan. **Ångra** lägger den i **Väntar**. |
| **Nekade** | **Ångra**, **Godkänn** | **Ångra** lägger den i **Väntar**. **Godkänn** visar den på startsidan. |

En besökare som redan har startsidan öppen ser ändringen när sidan laddas om. Ändrar någon
sin recension kommer den tillbaka till **Väntar**. Hinner den ändras eller tas bort medan du
läser den säger appen ifrån och hämtar listan på nytt, så du godkänner aldrig en text du
inte har sett.

**Så här väljer du.** Reglerna står också på `/villkor`, och du måste följa dem:

- Godkänn både positiva och kritiska recensioner. Neka aldrig en för att den är kritisk
  eller har få stjärnor. Visas bara beröm blir startsidan vilseledande.
- Neka bara det som är kränkande, handlar om någon annan, är reklam eller inte handlar om
  appen.
- **Påhittade recensioner får aldrig förekomma.** Skriv ingen från ett annat konto, be ingen
  skriva åt dig och godkänn ingen från någon som står dig nära. Koden kan inte upptäcka det.

**Försvinner raden från startsidan** fast du har godkända recensioner kunde servern
troligen inte läsa databasen en stund. Öppna **Mitt konto**, så läses listan om, och ladda
sedan om startsidan. Efter en återställning av databasen ska listan alltid gås igenom, se
[Återställ databasen hos Neon](#återställ-databasen-hos-neon-bara-om-uppgifter-är-skadade).

---

## Mitt konto

Knappen **Mitt konto** i sidomenyn visar vilken adress du är inloggad med. Här kan
du:

- **Byta e-postadress.** Skriv den nya adressen och klicka **Skicka koder**. En kod
  går till din nuvarande adress och en till den nya. Skriv in båda och klicka **Byt
  adress**. Lösenordet är detsamma, och du loggas ut på alla andra enheter.
- **Logga ut från alla enheter**, också den du använder. Koder för att byta adress eller
  ta bort kontot slutar gälla, och en väntande partnerinbjudan dras tillbaka.
- **Ladda ner mina uppgifter.** Du får filen `hem-och-ekonomi.json` med det du har
  lagt in (bland annat poster, tak, räkningar och betalningar, sparmål, kategorier och
  din recension) och dina inloggningar.
- **Ladda ner som CSV.** Välj ett år och få filen `hemochekonomi-poster-<år>.csv`
  med en rad per post och månad, som appen visar dem. Den är gjord för Excel och
  andra kalkylprogram, på samma sätt som [rapportens fil](#rapport-och-csv-export).
- **Hämta in ett kontoutdrag**, se [nedan](#hämta-in-ett-kontoutdrag).
- **Bjuda in din partner**, se [Partner](#partner).
- **Lämna en recension av appen**, se [Din recension](#din-recension).
- **Ta bort kontot** och allt som hör till det för gott. Skriv lösenordet och klicka
  **Skicka kod**, och skriv sedan in koden från mejlet. Det går inte att ångra. Har du
  gemensamma utgifter med en partner finns de kvar hos partnern, utan din adress.

Koderna gäller i 15 minuter och för fem försök. Kommer du inte åt din nuvarande
e-post kan du inte byta adress själv. Lokalt skrivs koderna i terminalen.

Loggar någon in på ett annat konto i en annan flik säger appen ifrån vid nästa klick
och visar det konto som är inloggat. Inget sparas i fel konto.

### Partner

Två konton kan kopplas ihop, och var och en väljer om den andra får se budgeten.

1. Skriv din partners e-postadress i kortet **Partner** och klicka **Skicka inbjudan**.
   Partnern får ett mejl med en länk och svarar i appen, inloggad med den adressen.
2. Svara på **Får din partner se hela din budget?** med **Ja** eller **Nej** och klicka
   **Spara**. Svaret är Nej tills du ändrar det.

Med Ja ser partnern allt i din budget, också tidigare månader, men kan inte ändra
något. Du ser partnerns budget med knappen **Partner** i sidomenyn, om partnern har
svarat Ja. Ta bort kopplingen gör du i samma kort. Byter du lösenord med **Glömt
lösenordet?** blir ditt svar Nej.

**Gemensamma utgifter** finns i vyn **Partner**, oavsett om ni har svarat Ja eller Nej.

- En lista rymmer 2 000 rader, och var och en kan lägga in högst 100 rader per dygn.
- Klicka **+ Ny gemensam utgift** och lägg in det du själv har betalat, med hur många
  procent som är din partners del. Du kan hämta en utgift från din egen budget. Appen
  räknar ut vem som är skyldig vem.
- När du har betalat din partner lägger du in det med **Jag har betalat min partner**.
  Appen flyttar inga pengar.
- Raderna räknas inte in i någon av era budgetar. Du kan bara ta bort rader du själv
  har lagt in, och då försvinner de för er båda.
- Tar ni bort kopplingen finns listan kvar hos er båda men går inte att ändra. Var och
  en tar bort sin egen lista.

### Din recension

Alla med ett konto kan lämna en recension av appen, högst en per konto. Beröm och kritik
är lika välkomna.

1. Öppna **Mitt konto** och gå till kortet **Din recension**.
2. Välj 1 till 5 stjärnor, skriv **Namn som visas** (högst 30 tecken, till exempel ditt
   förnamn) och din **Recension** (10 till 80 tecken). Länkar och e-postadresser går inte
   att ha med.
3. Klicka **Spara recensionen**.

Recensionen visas inte förrän den som driver appen har godkänt den. Då syns stjärnorna,
namnet och texten öppet på startsidan, för alla. Din e-postadress visas aldrig. Kortet
säger om recensionen väntar, är godkänd eller inte godkändes.

- **Ändra:** skriv om i samma kort och klicka **Spara recensionen**. Den ändrade
  recensionen döljs tills den har godkänts igen. Det gäller också om du bara ändrar
  stjärnorna eller namnet.
- **Ta bort:** klicka **Ta bort recensionen** och svara på frågan. Den försvinner från
  startsidan. Den försvinner också om du tar bort kontot.

Kontot som godkänner recensionerna har inget formulär, se [Recensionerna](#recensionerna).

### Hämta in ett kontoutdrag

Ladda ner utdraget som CSV från din bank och klicka **Hämta in kontoutdrag** under
Mitt konto.

1. **Välj filen.** Den läses i webbläsaren och skickas aldrig till servern. Högst
   1 MB och 2 000 rader. En Excel-fil sparar du först som CSV.
2. **Kontrollera kolumnerna.** Appen läser bankens rubriker, till exempel
   `Bokföringsdag`, `Text` och `Belopp`, och visar hur de tre första raderna läses.
   Känner den inte igen rubrikerna väljer du kolumnerna själv. Har banken en egen
   kolumn för insättningar väljer du den också. Står köpen utan minus, som i en del
   kortutdrag, kryssar du i rutan under beloppet.
3. **Gå igenom en månad i taget** och klicka **Spara**. Högst 200 rader sparas på en gång.

- Kategorin märkt **Förslag** kommer från dina tidigare poster med samma namn, eller
  från vanliga ord som `ICA` och `Hyra`.
- En rad i en annan valuta läses inte. Lägg in den för hand i kronor.
- En rad märkt **Finns kanske redan** liknar en post du har i månaden och är inte
  ikryssad.
- Kryssa ur flyttar mellan dina egna konton. Annars räknas de som inkomst eller utgift.
- **En återbetalning blir en inkomst** om du tar med den, eftersom appen inte har
  negativa utgifter. Du kan i stället kryssa ur den och minska köpet för hand.
- Det du har sparat är vanliga poster som du kan ändra och ta bort i månaden. Stänger
  du vyn försvinner filen och raderna du inte har sparat.

Importen är provad med påhittade filer i Swedbanks, SEB:s, Handelsbankens, Nordeas,
ICA Bankens och Länsförsäkringars form, men inte med någon riktig fil från en bank.

### Installera appen på telefonen eller datorn

Öppna `/app` och välj:

| Webbläsare | Så gör du |
|---|---|
| Chrome på Android | Menyn, **Lägg till på startskärmen** eller **Installera app**. |
| Chrome och Edge på datorn | Installationsikonen i adressfältet, eller menyn och **Installera**. |
| Safari på iPhone och iPad | **Dela**, **Lägg till på hemskärmen**. |

Appen behöver internet också när den är installerad. Utan internet visas en sida som
säger det. Bara den sidan och dess utseende sparas på enheten, aldrig din budget.

**Stänga av service workern** (för dig som driftar appen): byt hela innehållet i
`src/web/sw.js` mot skriptet nedan och ta bort raden med `serviceWorker` i
`src/web/app.js`. Ta inte bara bort `sw.js`: då fortsätter den gamla att köras hos dem
som redan har den.

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) await caches.delete(name);
  await self.registration.unregister();
})()));
```

---

## Månadsvyn

Överst finns månadsväljaren med **Föregående** och **Nästa**. Vyn öppnar den
aktuella månaden.

Byter du månad töms månadens summor, poster, budget och diagram tills den nya
månaden har hämtats. Går den inte att hämta står ett felmeddelande under
månadsväljaren, och de delarna förblir tomma i stället för att visa en annan
månads siffror.

Under väljaren står summeringen, ett kort per belopp:

| Kort | Innehåll |
|---|---|
| **Kvar att leva på** | Inkomster minus utgifter minus sparande. Står först och störst. Beloppet är grönt, eller rött när det är negativt. |
| **Inkomster** | Månadens inkomster, i grönt. |
| **Utgifter** | Månadens utgifter, i orange. |
| **Sparande** | Månadens sparande, i lila. |

Under **Kvar att leva på** står också `Du ligger på plus.`, `Du ligger på minus.` eller
`Det går jämnt ut.`

Under summeringen står kortet [Spenderat och sparat](#spenderat-och-sparat).

Därefter kommer fyra sektioner: **Inkomst**, **Fast kostnad**, **Rörlig utgift**
och **Sparande**. Varje sektion har ett kort per kategori som har poster i
månaden. Har månaden inkomster visar kortet också hur stor del av inkomsterna
kategorin motsvarar, till exempel `12,5 % av inkomsterna`.

Varje sektion har en egen knapp som öppnar formuläret för en ny post:
**+ Ny inkomst**, **+ Ny fast kostnad**, **+ Ny utgift** och **+ Nytt sparande**.
Rubriken säger också vilken månad posten sparas i, till exempel `Ny utgift i januari`,
och följer med om du byter månad innan du sparar. Markören står
redan i första fältet:

| Fält | Vad du skriver |
|---|---|
| **Namn** | Fritext, 1 till 60 tecken. |
| **Belopp (kr)** | Till exempel `12000` eller `139,50`. Se [Så skriver du ett belopp](#så-skriver-du-ett-belopp). |
| **Kategori** | Sektionens kategorier. Se [Kategorier](#kategorier). |
| **Datum** | Valfritt. Dagen det hände, i en datumväljare. |
| **Kommentar** | Valfritt. Högst 200 tecken. |
| **Återkommande** | Kryssruta. Se [Återkommande poster](#återkommande-poster). |
| **Räkning** | Kryssruta, bara för utgifter. Se [Räkningar och påminnelser](#räkningar-och-påminnelser). |

Klicka **Spara**, eller **Avbryt** för att stänga formuläret utan att spara.
Slaget (inkomst, utgift eller sparande) bestäms av vilken knapp du klickade på,
och är inget fält.

När en ny post är sparad stängs formuläret och knappen du öppnade det med är
markerad igen. Tryck Enter för att lägga in nästa post direkt. Avbryt markerar också
knappen du kom från. Formulären för budgettak och sparmål fungerar likadant.

Varje post du har lagt in har knapparna **Ändra** och **Ta bort**. **Ta bort** på en
engångspost frågar först, till exempel `Ta bort Bio i oktober 2026?`. Vid ändring är rubriken
`Ändra post` och knappen heter **Spara ändring**.

En tom sektion visar en egen text med månadens namn, till exempel
`Inga fasta kostnader i oktober ännu - lägg till din första.`

Är något fel i formuläret visas ett svenskt felmeddelande vid fältet, och ingen
post skapas.

**Färgerna hjälper dig att hitta.** Varje sektion har sin egen färg: Inkomst är
grön, Fast kostnad blå, Rörlig utgift orange och Sparande lila. Varje
kategorikort har en kant och en ikon i kategorins färg. Färgen på en kategori
byter du under **Inställningar**, se [Kategorier](#kategorier). Appen följer
datorns eller telefonens inställning för ljust och mörkt läge. En vy tonar in när
du öppnar den, men inte om du har valt minskad rörelse på din enhet.

---

## Spenderat och sparat

Kortet **Spenderat och sparat** visar månadens inkomster uppdelade i två delar,
i procent och i kronor:

- **Spenderat** är månadens utgifter.
- **Sparat** är allt som blir över när utgifterna är betalda, alltså inkomster
  minus utgifter. Det är inte samma tal som kortet **Sparande** i summeringen, som
  bara räknar det du själv har lagt in som sparande. Det beloppet står här efter
  `varav planerat sparande`.

En stapel visar de två delarna bredvid varandra. Under den står hur stor del du
har spenderat jämfört med månaden före.

I vissa månader står en förklarande text:

- Inga inkomster: procenten kan inte räknas ut och visas som ett streck.
- `Utgifterna är större än inkomsterna.` Då är **Sparat** negativt.
- `Det planerade sparandet är större än det som blir över efter utgifterna.`

---

## Diagrammen i månadsvyn

**Ringen Utgifter per kategori** visar hur månadens utgifter fördelar sig, med
summan i mitten. Klicka på en kategori, i ringen eller i listan under den, för
att se vilka utgifter som ingår. Klicka igen för att dölja dem. Storleken på en
del visar andelen av *utgifterna*, medan procenttalet i listan är andelen av
*inkomsterna*, samma tal som på kategorins kort.

**Staplarna** under ringen visar samma utgifter per kategori, med den största
överst.

**De senaste sex månaderna** visar inkomster och utgifter bredvid varandra för de
sex månader som slutar med den månad du står på. Under diagrammet står en
sammanfattning:

- **Inkomster i snitt per månad** och **Utgifter i snitt per månad**. Månader
  helt utan inkomster och utgifter räknas inte med i snittet, och raden under
  talar om hur många månader som räknades.
- **Dyraste månaden**: den månad som hade högst utgifter, och beloppet.

Byter du månad ritas alla diagrammen om.

---

## Kategorier

Varje kategori har ett namn, en ikon och en färg, och hör till en av fyra typer:

| Typ | Kategorier från början |
|---|---|
| **Inkomst** | Lön, Barnbidrag, Underhåll, Bostadsbidrag, Övrig inkomst |
| **Fast kostnad** | Boende, El, Mobil, Internet, Bil/Transport, Försäkringar, Streaming & prenumerationer, Lån & krediter, Övrig fast kostnad |
| **Rörlig utgift** | Mat & dagligvaror, Restaurang & café, Kläder, Hälsa & apotek, Nöje, Hem & inredning, Barn, Övrigt |
| **Sparande** | Buffert, Sparmål, Pension & fonder, Övrigt sparande |

Du ändrar dem under **Inställningar** i sidomenyn:

- **+ Ny kategori** skapar en egen kategori i den typen. Namnet får ha högst 40
  tecken, och två kategorier kan inte ha samma namn.
- **Ändra** byter namn, ikon eller färg.
- **Dölj** tar bort kategorin ur valen för nya poster. Poster som redan finns
  står kvar och räknas som förut. **Visa** tar tillbaka den.
- **Ta bort** finns bara för kategorier du har skapat själv. Används kategorin
  väljer du vart posterna och budgettaken ska flyttas, och du får se vad som
  händer innan du bekräftar.

Övrig inkomst, Övrig fast kostnad, Övrigt, Övrigt sparande och Sparmål kan inte
döljas. Sparmål går inte att välja för en post: den fylls av insättningarna på
dina [sparmål](#sparmål).

---

## Återkommande poster

Kryssar du i **Återkommande** i formuläret visas de här fälten:

- **Intervall:** `Månadsvis`, `Kvartalsvis`, `Halvårsvis` eller `Årsvis`.
- **Till och med:** valfri sista månad som `ÅÅÅÅ-MM`. Tomt betyder tills vidare.
- **Bindningstid till (valfritt):** datumet då ett avtal inte längre är bundet. Finns bara
  för utgifter. Datumet står sedan på posten och används i [Avtal](#avtal).

Fälten **Datum** och **Kommentar** döljs, eftersom en återkommande post inte har
någon enskild dag eller kommentar.

Posten gäller från och med den månad du skapar den. En kvartalspost syns var
tredje månad räknat därifrån, en halvårspost var sjätte och en årspost var
tolfte. (För en räkning styr förfallodagen vilka månader det blir.) En
återkommande post är märkt med en pil i listan.

En post som inte dras varje månad visar också ungefär vad den motsvarar per
månad, till exempel `≈ 133,33 kr/mån` för 400 kr i kvartalet. Det är bara en
upplysning: summorna räknar hela beloppet i den månad posten dras.

**Ändra** och **Ta bort** på en återkommande post frågar först
`Vad ska ändras?` respektive `Vad ska tas bort?` och ger två val:

| Val | Ändra | Ta bort |
|---|---|---|
| **Bara <månad>** | Ändrar bara beloppet för den månaden. | Hoppar över posten den månaden. |
| **Från och med <månad>** | Ändrar posten från den månaden och framåt. | Avslutar posten från den månaden och framåt. |

**Tidigare månader ändras aldrig.** Bläddrar du bakåt ser du det som gällde då.

---

## Budget per kategori

Kortet **Budget** visar en rad per kategori som har ett tak den här månaden:
kategorin, taket och ordet `kvar` följt av det som återstår. Har du gått över
taket blir det kvarvarande beloppet negativt och visas i varningsfärg.

Bara **utgifter** räknas mot taket, inte inkomster eller sparande.

Klicka **+ Nytt budgettak**, välj **Kategori**, skriv **Tak (kr)** och klicka
**Spara**. Sätter du ett nytt tak för en kategori som redan har ett ersätts det
gamla.

**Ett tak gäller en enda månad.** Vill du ha samma tak varje månad måste du
sätta det i varje månad.

---

## Räkningar och påminnelser

En räkning är en utgift som har en förfallodag. Den räknas in i månadens utgifter
en gång, som alla andra utgifter, i den månad den förfaller.

Klicka **+ Ny räkning** i kortet **Kommande räkningar**. Samma formulär som för en
utgift öppnas med rutan **Räkning** ikryssad. Du kan också kryssa i rutan på en
utgift du lägger till eller ändrar. Då visas fälten:

| Fält | Vad du skriver |
|---|---|
| **Förfallodag** | I en datumväljare. För en återkommande räkning heter fältet **Första förfallodag**. |
| **Påminn mig ... dagar innan** | 0 till 30. Förvalt är 3. |
| **OCR-nummer eller bankgiro (valfritt)** | Högst 60 tecken. Visas med samma ord framför i **Kommande räkningar**. |

Kommer räkningen regelbundet kryssar du också i **Återkommande** och väljer
intervall. En återkommande räkning måste ha en kategori av typen Fast kostnad.

**Kommande räkningar** visar obetalda räkningar, sorterade efter förfallodag. En
återkommande räkning visas med sin nästa förfallodag, och dessutom med varje
tidigare förfallodag som inte är betald. Raden visar när räkningen förfaller:

- `Förföll <dag> <månad>`, till exempel `Förföll 25 okt`
- `Förfaller idag`
- `Förfaller imorgon`
- `Förfaller om <N> dagar`

**Påminnelsen visas i appen.** Har en räkning förfallit, eller är det dags enligt
antalet dagar du valde, står det överst i månadsvyn när du öppnar appen, till
exempel `1 räkning förfaller snart.` **Stäng** döljer påminnelsen tills du laddar
om sidan eller loggar in igen. Samma text står i vyn Översikt, och räkningarna är
markerade med färg i kortet. Appen skickar inga notiser utanför webbläsaren.
Påminnelser via mejl finns bara när den som driftar appen har slagit på dem, och
bara för den som själv väljer det i Mitt konto, se
[Mejl med påminnelser och månadsrapport](#6-mejl-med-påminnelser-och-månadsrapport).

Klicka **Markera som betald** i kortet eller på räkningens rad i månadsvyn:

- Räkningen försvinner ur **Kommande räkningar**. En återkommande räkning visas
  där med sin nästa förfallodag i stället. En räkning den 31:a förfaller på
  månadens sista dag i korta månader och den 31:a när månaden är lång nog.
- I månadsvyn står den kvar med texten `Betald`, också när du bläddrar tillbaka
  till en tidigare månad.

Det finns ingen knapp för att ångra en betalning.

---

## Sparmål

Klicka **+ Nytt sparmål** och fyll i **Namn**, **Målbelopp (kr)** och
**Slutdatum (valfritt)**. Varje mål visar hur mycket som är sparat av målet, en
stapel med procent och hur mycket som återstår. Har målet ett slutdatum står
också hur mycket du behöver spara i månaden för att nå det.

Knappen **+ Sätt in** på ett mål öppnar ett formulär i målets rad, med målets namn i
rubriken och dagens datum ifyllt. Visar du en annan månad är det den månadens första
dag. **Ett
negativt belopp är ett uttag.** Noll avvisas med
`Beloppet får inte vara 0 kr. Skriv ett minustecken framför för ett uttag.`

Ett mål har knapparna **Ändra** och **Ta bort**, och det har också varje insättning.
Budgettaken tar du bort på samma sätt i kortet **Budget**.

**En insättning räknas som sparande i månaden.** Den syns under **Sparande** i
kategorin Sparmål i den månad insättningen har datum, från och med den månad du
skapade kontot. (Konton som fanns före uppgraderingen räknas från den månad då
databasen uppgraderades.) Månaden, rapporten och målet uppdateras direkt när du
har sparat insättningen.

Lägger du in samma pengar både som en insättning och som en vanlig sparpost
räknas de två gånger. Har en sparpost samma belopp som en insättning samma månad
frågar appen därför om det gäller samma pengar. Välj **Det är olika pengar** eller
**Ta bort sparposten**.

**När nås målet?** Har du satt in pengar i minst två olika månader det senaste halvåret
räknar appen ut det ur din egen takt, till exempel
`I din takt, 2 000,00 kr i månaden, når du målet i juli 2027.` Uttag räknas av.

Ett nått mål visar `Målet är nått`. Ett mål vars slutdatum har passerat utan att
det nåtts visar `Slutdatumet har passerat`.

---

## Rapport och CSV-export

Kortet **Rapport** i månadsvyn visar vart pengarna gick över flera månader.

**Perioden** väljs med knapparna **3 mån**, **6 mån** och **12 mån**. När sidan
laddas visas **12 månader**. Perioden slutar med den månad som visas i
månadsväljaren, så byter du månad följer rapporten med.

Överst i kortet finns ett stapeldiagram över utgifterna per kategori för hela
perioden. Under det finns en tabell med en rad per slag och kategori:

| Kolumn | Innehåll |
|---|---|
| **Slag** | `Inkomst`, `Utgift` eller `Sparande`. |
| **Kategori** | Kategorins namn. |
| **Snitt per månad** | Räknas bara på månader med inkomster eller utgifter, precis som i Översikt. En mening ovanför tabellen säger hur många de är. En sådan månad utan belopp i kategorin räknas som noll. |
| **Summa** | Summan över hela perioden. |
| **Tak** | Taket i den **senaste** månaden med inkomster eller utgifter. Tom om den månaden saknar tak. |
| **Över taket** | `<n> av <m>`: i *n* av de *m* månader som hade både uppgifter och ett tak låg utgiften över månadens tak. Lika med taket räknas inte som över. Tom om ingen sådan månad finns. |

Tak finns bara för utgifter, så **Tak** och **Över taket** är alltid tomma för
inkomster och sparande. En kategori kommer med i tabellen om den har ett belopp
i någon månad eller ett tak i någon månad. Finns ingenting att visa står
`Inget att visa för perioden.`

**Hämta som CSV** laddar ned en fil för **samma period som visas**. Filen heter
`hemochekonomi-<ÅÅÅÅ-MM>.csv`, där `<ÅÅÅÅ-MM>` är periodens sista månad.

Filen är gjord för Excel och andra kalkylprogram:

- Semikolon mellan kolumnerna och UTF-8 med BOM, så att svenska tecken blir rätt
  i Excel på Windows.
- Rubrikraden är `Slag;Kategori;Månad;Belopp;Tak;Över tak`.
- **En rad per slag, kategori och månad**, inte en rad per kategori som på
  skärmen. Månaden skrivs som `ÅÅÅÅ-MM`.
- Belopp skrivs som tal utan `kr` och utan tusentalsavgränsare, till exempel
  `1234,50`.
- **Tak** är tomt för en månad utan tak. **Över tak** är `Ja`, `Nej` eller tomt
  när månaden saknar tak.
- Snitt och summa står inte i filen. Räkna fram dem i kalkylbladet.
- En text som börjar med `=`, `+`, `-`, `@`, ett tabbtecken eller en
  vagnretur (CR) får en apostrof framför sig, så att Excel inte tolkar ett
  postnamn som en formel. Belopp får ingen apostrof.

---

## Översikt över tolv månader

Knappen **Översikt** i sidomenyn visar de tolv månader som slutar med den månad
du står på. Överst står **Sparat hittills i år**, **Snitt kvar per månad** och
**Bästa månaden**. Under dem finns två stapeldiagram: ett över inkomster, utgifter
och sparande sida vid sida, och ett över *kvar att leva på* per månad, där en
månad som gick back ritas nedåt. Sist står en tabell med inkomst, utgift, sparande
och kvar för varje månad. På en telefon är varje månad ett eget block. En månad utan
uppgifter visar ett streck. **Tillbaka till månaden** tar dig tillbaka.

Månader helt utan inkomster och utgifter räknas inte med i **Snitt kvar per månad**
eller **Bästa månaden**, och raden under talar om hur många månader som räknades.

---

## Kalender

Knappen **Kalender** i sidomenyn visar när räkningarna kommer. Den är bara till för att
läsa. Du bläddrar mellan månaderna med egna knappar, och månadsvyn påverkas inte.

- **Återkommande utgifter i månaden** är summan för den månad du tittar på.
- **Rutnätet** visar hur många räkningar som förfaller varje dag.
- **Räkningar per dag** listar dem med namn och belopp, och med `Betald` eller `Förfallen`.
- **Utan förfallodag** är återkommande utgifter som inte är räkningar. Gör dem till
  [räkningar](#räkningar-och-påminnelser) om du vill ha dem på rätt dag.
- **Tolv månader framåt** visar summan per månad. `Tung månad` står vid en månad som är mer
  än 25 procent dyrare än snittet, med namnen på det som inte kommer varje månad.

---

## Avtal

Knappen **Avtal** i sidomenyn samlar dina återkommande poster i tre flikar.

### Abonnemang

Visar vad dina abonnemang kostar per år och per månad. Appen räknar återkommande utgifter i
kategorierna Streaming & prenumerationer, Mobil och Internet. Poster i egna kategorier
kommer inte med.

Varje abonnemang har en text om när det går att säga upp, räknad ur
[bindningstiden](#återkommande-poster). Uppsägningstiden står i ditt avtal och kommer
utöver den.

**Kvartalsfrågan.** En gång i kvartalet frågar appen `Har du använt den här?` Svarar du
**Nej** ser du hur mycket du sparar per år på att säga upp abonnemanget. Frågan ställs
första gången kvartalet efter att posten började. Bara ditt senaste svar sparas, och
**Ändra svaret** låter dig ändra det. Appen säger inte upp något åt dig.

### Tänk om

Kryssa ur poster du funderar på att ta bort och se vad som blir kvar per månad, per år och
på 5 år. **Inget ändras i din budget**, och kryssen är tillbaka nästa gång du öppnar vyn.
Engångsposter, insättningar på sparmål och ändringar för en enda månad är inte med.

### Prishistorik

Visar hur priset på en återkommande post har ändrats, till exempel
`Elavtalet har gått upp 18,0 % sedan januari 2025.` En ändring kommer med när du väljer
**Från och med** i frågan `Vad ska ändras?`. Ändrar du i samma månad som priset började
gälla räknas det som en rättelse, och **Bara** för en månad räknas inte som ett nytt pris.

---

## Räkna

Knappen **Räkna** i sidomenyn öppnar fem kalkylatorer. Du väljer en i taget med knapparna
överst: **Ränta på ränta**, **Lån**, **Sparmål**, **Valuta** och **Buffert**.
Resultatet räknas om medan du skriver, och det du har skrivit står kvar när du
byter kalkylator. Belopp skriver du som i
[resten av appen](#så-skriver-du-ett-belopp), högst 9999999,99.

Adressen `/app?rakna` öppnar Räkna direkt. Är du inte inloggad loggar du in först.

**Beräkningarna är förenklade och är inte finansiell rådgivning.** Under varje
kalkylator står hur den räknar, i rutan **Så räknar vi**.

### Ränta på ränta

Visar hur ett sparande växer.

| Fält | Vad du skriver |
|---|---|
| **Startbelopp (kr)** | Valfritt om du fyller i ett månadssparande. |
| **Sparande per månad (kr)** | Valfritt om du fyller i ett startbelopp. |
| **Årlig avkastning (%)** | 0 till 20, med högst två decimaler. |
| **Antal år** | 1 till 60 hela år. |

Du får se **Slutbelopp**, **Eget insatt** och **Avkastning**, ett diagram och en
tabell under **Visa år för år**. Månadssparandet räknas som insatt i slutet av
varje månad. Skatt, avgifter och inflation är inte med.

**Prova med ett exempel.** Skriv `100000` som startbelopp, `7` som avkastning och
`1` som antal år. **Slutbelopp** ska bli `107 000,00 kr`.

### Lån

| Fält | Vad du skriver |
|---|---|
| **Lånebelopp (kr)** | Till exempel `2000000`. |
| **Ränta (%)** | 0 till 50 per år, med högst två decimaler. |
| **Räkna med** | **Löptid** eller **Amortering per månad**. |
| **Löptid (månader)** | 1 till 360 hela månader. Du betalar lika mycket varje månad. |
| **Amortering per månad (kr)** | Högst hela lånet, och så mycket att lånet är betalt inom 200 år. Kostnaden sjunker när skulden minskar. |

Bara ett av de två sista fälten visas, beroende på vad du väljer i **Räkna med**.

Du får se kostnaden per månad (med amortering: kostnaden första månaden), hur
mycket av den första månaden som är ränta och amortering, räntan totalt och hur
lång tid lånet tar. **Visa plan per år** visar betalat, ränta, amortering och
kvarvarande skuld år för år. År 1 är de tolv första betalningarna, inte ett
kalenderår. Avgifter och ränteavdrag är inte med.

### Sparmål

Visar hur mycket du behöver spara i månaden. Fyll i **Mål (kr)**, **När ska du ha
sparat klart?** (från och med i dag, senast 2099-12-31) och, om du vill, **Redan
sparat (kr, valfritt)**.

Det som fattas delas på antalet månader. **Den här månaden och månaden för ditt
datum räknas båda med.** Beloppet avrundas uppåt till hela ören, så att pengarna
räcker. Ränta är inte med.

**Lägg till som sparande i min budget** skapar en återkommande sparpost, en gång i
månaden från och med den här månaden till och med månaden för ditt datum. Den får
kategorin **Övrigt sparande** och namnet du skriver i **Vad sparar du till?**, eller
`Sparande till mål` om fältet är tomt. Du hittar den under **Sparande** i
månadsvyn och kan ändra eller ta bort den där. När posten är tillagd är knappen
avslagen tills du ändrar något, så att den inte läggs till två gånger av misstag.

Knappen skapar inget mål i kortet [Sparmål](#sparmål). Sätter du in samma pengar
på ett sådant mål räknas de två gånger i månadens sparande.

### Valuta

Skriv ett **Belopp**, välj **Från svenska kronor** eller **Till svenska kronor**
och välj valuta. Under fälten står kursen, varifrån den kommer och vilket datum
den gäller, till exempel:

```
1 USD = 10,51086 kr. Källa: Sveriges riksbank, 23 december 2026.
```

Resultatet är ungefärligt. Kursen är en mittkurs, och banken och kortet använder
en annan kurs.

- **Kursen hämtas från Riksbanken högst en gång per dygn** och sparas i appens
  databas. Dygnet räknas i UTC. Hämtningen görs av servern, när någon öppnar
  Räkna eller en artikel med valutaräknare. Din webbläsare kontaktar aldrig Riksbanken, och inget om dig eller det du
  skriver skickas dit.
- **Svarar Riksbanken inte** används den senast sparade kursen, med sitt eget
  datum. Är den äldre än tio dagar står
  `Kursen är gammal och kan ha ändrats mycket sedan dess.`
- **Finns ingen sparad kurs** står
  `Det gick inte att hämta valutakurserna just nu. Försök igen om en stund.`
  De andra kalkylatorerna fungerar ändå.
- Servern försöker igen tidigast en timme efter ett misslyckat försök, nästa
  gång någon öppnar en av dem.

### Buffert

Visar hur stor din buffert bör vara: tre till sex månaders utgifter. Appen räknar själv ut
ditt snitt ur utgifterna i din budget, för de avslutade månaderna det senaste året. Har du
inga avslutade månader med utgifter används den här månaden, och det står i så fall under
resultatet.

Skriv vad du har i **Redan sparat till buffert (kr, valfritt)** om du vill se hur mycket som
är kvar och hur många månader pengarna räcker. Inget sparas i budgeten.

### För dig som driver eller utvecklar appen

- **Ingen nyckel och ingen miljövariabel behövs** för valutakurserna. Servern måste
  kunna nå `https://api.riksbank.se`, också när du kör appen på din egen dator.
- Går en hämtning fel skrivs en rad i terminalen, eller i Renders logg, som börjar
  med `Valutakurserna hämtades inte:` följt av orsaken. Servern väntar högst fyra
  sekunder på Riksbanken.
- `GET /api/valutakurser` svarar utan inloggning med källan och de sparade
  kurserna. Vyn använder samma väg, och ett anrop hämtar nya kurser när det är dags,
  aldrig oftare än gränserna ovan. Listan är tom när ingen kurs finns. `rateE5` är kronor för en enhet av
  valutan gånger 100 000:

  ```
  {"source":"Sveriges riksbank","rates":[{"currency":"USD","rateE5":1051086,"date":"2026-12-23"}]}
  ```

| Fil | Innehåll |
|---|---|
| `src/core/calc.js` | Beräkningarna för ränta på ränta, lån och sparmål. |
| `src/core/buffer.js` | Beräkningen för bufferten. |
| `src/core/exchange.js` | Listan över valutor, omräkningen och kurstexten. |
| `src/server/rates.js` | Hämtningen från Riksbanken och den sparade kursen. |
| `src/server/migration-exchange-rates.js` | Tabellen för kursen, databasversion 6. |
| `src/web/rakna.js` | Vyn i webbläsaren, och räknarna i artiklarna. Förväxla den inte med `raknare.js`, som hör till `/raknare`. |

---

## Så skriver du ett belopp

Det här är den vanligaste fällan i appen.

**Fungerar:**

- `12000`
- `139,50`, med komma som decimaltecken
- `139.50`, punkt fungerar också

**Fungerar inte:**

- `12 000`: mellanslag som tusentalsavgränsare **avvisas**
- `12000,555`: högst två decimaler
- `0` och negativa tal: beloppet måste vara större än 0 kr (utom vid en
  insättning i ett sparmål, se [Sparmål](#sparmål))
- Belopp över 9999999,99 kr

**Appen talar om hur du ska skriva.** Skriver du något som ser ut som ett belopp
men inte går att räkna på, till exempel `12 000`, `50 kr` eller `1 234,50 kr`,
svarar fältet:

`Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000 eller 139,50.`

Den kortare texten `Beloppet måste vara ett tal.` får du när inmatningen inte
alls ser ut som ett belopp, till exempel `abc`.

**Följden:** ett belopp som du kopierar från appen går inte att klistra in igen.
Appen visar belopp med ett hårt blanksteg (U+00A0) som tusentalsavgränsare och
`kr` efter talet, och den strängen avvisas som inmatning. Skriv `12000`.

---

## Var dina uppgifter sparas

**På din egen dator** ligger konton, poster, tak, räkningar och sparmål i en
lokal databaskatalog:

```
%APPDATA%\hemochekonomi\databas
```

Katalogen skapas automatiskt första gången appen startar. Vill du lägga
databasen någon annanstans, till exempel för att prova med ett tomt konto,
sätter du `HEMOCHEKONOMI_DB_FILE` till en katalogsökväg innan du startar.

PowerShell:

```
$env:HEMOCHEKONOMI_DB_FILE = "C:\temp\prov"; npm start
```

Bash:

```
HEMOCHEKONOMI_DB_FILE=/tmp/prov npm start
```

**På nätet** ligger allt i PostgreSQL-databasen som `DATABASE_URL` pekar på.
Allt du sparar hör till ditt konto, och den som är inloggad ser bara sina egna
uppgifter. Undantagen är det du delar med en [partner](#partner) och din
[recension](#din-recension): den läses av den som driver appen och visas öppet när den är
godkänd. Valutakurserna är gemensamma och hör inte till något konto.

### När databasen uppgraderas

En ny version av appen kan behöva ändra hur uppgifterna lagras. **Det sker
automatiskt när servern startar**, både lokalt och på nätet. Du behöver inte köra
något. Den här versionen använder databasversion 17.

En databas från en äldre version går igenom de steg den saknar vid första starten:

- **Version 3** ger posterna de nya kategorierna.
- **Version 4** gör räkningarna till vanliga utgifter i månadens budget.
- **Version 5 till 17** lägger till plats för nya funktioner. Det som redan är sparat
  ändras inte, och alla konton och lösenord fungerar som förut.

Steg 3 och 4 skriver var sin rad i terminalen, eller i Renders logg, som börjar med
`Migreringssteg`. Där står antal men inga namn eller belopp. Steg 5 till 17
skriver ingen rad. Den som hade ett tak
på den gamla kategorin Övrigt, eller vars räkningar blev nya utgifter, får en
notis om det i appen en gång. Misslyckas ett steg ångras det i sin helhet, och
servern startar inte. Bryts anslutningen till databasen under tiden försöker servern
en gång till av sig själv. Står det ändå
`Uppgraderingen av databasen avbröts. Inget är halvt sparat. Publicera igen. Hjälper det inte: se README.`
är adressen till databasen rätt. På din egen dator räcker det att starta om. På nätet: gör som under
[Om en publicering går fel](#om-en-publicering-går-fel).

**Uppgraderingen går inte att ångra.** Den förra versionen av appen startar inte mot
en uppgraderad databas, se
[Om en publicering går fel](#om-en-publicering-går-fel). Vill du ha en
säkerhetskopia av en lokal databas: stäng appen och kopiera hela katalogen `databas`
innan du startar den nya versionen. En databas på nätet kopierar du hos Neon, under
**Backup & Restore** *(kontrollera)*.

**En databas från en testversion.** Startar inte servern lokalt utan skriver
`Databasen kommer från en testversion av appen där lösenorden var borttagna, och den går inte att använda. Flytta undan databaskatalogen och starta igen, så skapas en ny.`
har du kört en testversion som aldrig publicerades. Flytta eller byt namn på
katalogen `%APPDATA%\hemochekonomi\databas` och starta igen. Inget i den raderas.

En gammal `hemochekonomi.sqlite` eller `entries.json` från tidigare versioner
av appen läses inte och flyttas inte över.

---

## Miljövariabler

Ingen av dem behöver sättas för att köra appen lokalt. `npm start` läser ingen
`.env`-fil; `.env.example` är en mall som visar vad som ska sättas i drift. Vill
du köra lokalt med värden ur en egen `.env` i projektroten använder du
`npm run dev`.

| Variabel | Vad den gör |
|---|---|
| `PORT` | Porten servern lyssnar på. Förval `3000`. Render sätter den själv. |
| `HOST` | Nätverksadressen servern lyssnar på. Förval `127.0.0.1` lokalt, alltså bara din egen dator, och `0.0.0.0` när `NODE_ENV` är `production`. Behöver normalt inte sättas. |
| `DATABASE_URL` | Adressen till PostgreSQL-databasen (Neon). **Krävs i drift** och måste börja med `postgres://` eller `postgresql://` i små bokstäver, annars startar servern inte, se nedan. Inte satt lokalt: appen sparar på din egen dator. |
| `HEMOCHEKONOMI_DB_FILE` | Katalog för den lokala databasen när `DATABASE_URL` inte är satt. Används inte i drift. |
| `APP_URL` | Appens publika adress: `https://`, domänen och inget mer. I drift `https://hemochekonomi.se`, utan snedstreck på slutet och utan sökväg. Den styr länkarna i mejlen och alla absoluta adresser som sökmotorer och delningskort läser: canonical-länken, Open Graph och `twitter:card`, den strukturerade datan (JSON-LD), raden `Sitemap:` i `/robots.txt` och adresserna i `/sitemap.xml`. **Krävs i drift**, se nedan. |
| `RESEND_API_KEY` | Nyckeln till Resend, som mejlar koden för ett nytt konto, länken för nytt lösenord och koderna i Mitt konto. **Krävs i drift** för nya konton, Glömt lösenord, byte av e-postadress och borttagning av kontot. Utan den kan den som redan har ett konto fortfarande logga in. Inte satt lokalt: koderna och länken skrivs i terminalen i stället. |
| `RESEND_FROM` | Adressen mejlet skickas från, `noreply@hemochekonomi.se`. Domänen måste vara verifierad i Resend. Appen lägger själv till namnet Hem och Ekonomi. **Krävs i drift**, och överallt där `RESEND_API_KEY` är satt. |
| `NODE_ENV` | `production` i drift: sätter `Secure` på inloggningscookien och låter servern lyssna på alla nätverkskort. Kräver giltiga värden i `APP_URL` och `DATABASE_URL`. **Sätt den inte lokalt**: över `http://127.0.0.1` skickar webbläsaren då aldrig tillbaka cookien, och du kan inte logga in. |
| `TRUST_PROXY` | Var besökarens IP-adress står när appen kör bakom en proxy, som på Render. `1` är det första värdet i `X-Forwarded-For`, och `sista:1` till `sista:5` räknar från slutet. Vilket som är rätt visar [provet av IP-adressen](#5-prova-ip-adressen-för-den-som-kan). Ett annat värde stoppar starten. Ska inte vara satt lokalt. |
| `MAILING_JOB_KEY` | Nyckeln som startar dagens mejl med påminnelser och månadsrapporter, 43 till 128 tecken. Inte satt: mejlen är avstängda och syns ingenstans i appen. Se [Mejl med påminnelser och månadsrapport](#6-mejl-med-påminnelser-och-månadsrapport). |
| `NEWSLETTER_OPEN` | `ja` öppnar anmälan till nyhetsbrevet. `stangt` tar inte emot nya anmälningar, men den som är med kan avsluta. Har nyhetsbrevet varit öppet: byt till `stangt`, ta inte bort variabeln, så länge någon adress finns kvar. Allt annat, och ingen variabel alls: nyhetsbrevet finns inte. **Sätt den inte än**: inget nyhetsbrev skickas. |
| `REVIEW_OWNER_EMAIL` | E-postadressen till kontot som godkänner recensioner, samma som ägaren loggar in med i appen. En enda adress. Inte satt: recensioner kan skrivas men ingen kan godkänna dem, så inga nya visas. Ägarens eget konto kan inte lämna en recension. Skriv aldrig adressen i en fil i projektet. Se [Recensionerna](#recensionerna). |

### När `APP_URL` saknas eller är fel

- **I drift** (`NODE_ENV=production`) startar servern inte utan ett giltigt
  `APP_URL`. Den skriver den här raden på stderr och avslutas med exitkod 1:

  ```
  APP_URL saknas eller är ingen giltig adress. Sätt den till appens adress med https:// först och inget efter domänen, och starta om.
  ```

  Hos Render gäller ett rättat värde först efter **Save, rebuild, and deploy**.

  Giltigt betyder här: börjar med `https://`, har inget efter domänen (ingen
  sökväg som `/app`, ingen frågesträng) och inget användarnamn eller lösenord.
  Ett enda snedstreck direkt efter domänen godtas och tas bort, så
  `https://hemochekonomi.se/` fungerar också, men `https://hemochekonomi.se//`
  gör det inte. Domänen skrivs om till gemener.
- **Lokalt, utan `APP_URL`,** startar servern som vanligt. Basadressen byggs då
  ur adressen du öppnar sidan med, till exempel `http://127.0.0.1:3000` eller
  `http://127.0.0.1:3100` om du har satt `PORT`.
- **Lokalt, med ett `APP_URL` som inte går att tolka,** startar servern inte
  heller, med samma rad som ovan. Lokalt godtas `http://` i `APP_URL`.

### När `DATABASE_URL` saknas eller är fel

I drift (`NODE_ENV=production`) startar servern inte utan en adress till
PostgreSQL. Den skriver den här raden på stderr och avslutas med exitkod 1:

```
DATABASE_URL saknas eller har fel form. Sätt den till databasens adress, som börjar med postgresql:// i små bokstäver, utan citattecken, och starta om.
```

Kopiera adressen från Neon igen enligt [Databasen hos Neon](#1-databasen-hos-neon),
klistra in bara den som `DATABASE_URL` och välj **Save, rebuild, and deploy**. Servern visar ett fel i
taget, så är `APP_URL` också fel står raden om den först.

---

## Lägga ut appen på nätet

Den här delen gör du en gång, när sajten sätts upp. Ska du bara lägga ut en ändring läser
du [Publicera en ny version](#publicera-en-ny-version). Du behöver ett GitHub-konto med
projektet uppladdat, och en domän om du vill ha en egen adress. Vad som kostar står i
[Det här kostar](#det-här-kostar).

### 1. Databasen hos Neon

1. Skapa ett konto på [neon.tech](https://neon.tech) och ett nytt projekt.
   Välj regionen **AWS Europe Central 1 (Frankfurt)**, så att databasen ligger
   inom EU.
2. Öppna **Connect** och kopiera anslutningssträngen. Den börjar med
   `postgresql://` och slutar med `?sslmode=require`. Det är din
   `DATABASE_URL`. Visar Neon ett helt kommando kopierar du bara adressen, utan
   `psql` framför och utan citattecken runt.

Tabellerna skapas automatiskt första gången appen startar.

### 2. Webbtjänsten hos Render

1. Skapa ett konto på [render.com](https://render.com) och logga in med GitHub.
2. Välj **New → Blueprint** och peka på ditt repo. Render läser `render.yaml` i
   projektroten och skapar en gratis webbtjänst som bygger med
   `npm ci && npm run check-deps` och startar med `npm start`. Är tjänsten skapad
   för hand skriver du själv in byggkommandot under **Settings → Build Command**, och
   du måste välja regionen **Frankfurt (EU Central)** när du skapar den. Förvalet är
   Oregon, och regionen går inte att ändra efteråt.
3. Render frågar efter de hemliga värdena. Fyll i `DATABASE_URL` från Neon och
   `APP_URL=https://hemochekonomi.se`. Är domänen inte kopplad än kan du
   tillfälligt sätta adressen tjänsten får, till exempel
   `https://hemochekonomi.onrender.com`, och byta i steg 4. Så länge pekar
   canonical och sitemap på den tillfälliga adressen, så lämna inte in någon
   sitemap till Google förrän `APP_URL` är `https://hemochekonomi.se`.
   `RESEND_API_KEY` och `RESEND_FROM` får du i
   [steg 3](#3-mejl-via-resend). Appen startar utan dem,
   och befintliga konton kan logga in, men inga nya konton kan skapas.
   `REVIEW_OWNER_EMAIL` kan du vänta med, se [Recensionerna](#recensionerna).
   `NODE_ENV=production` och `TRUST_PROXY=1` är redan satta av `render.yaml`.
4. När driftsättningen är klar svarar `https://<din-tjänst>.onrender.com/healthz`
   med `ok`. Render använder samma adress som hälsokontroll (`healthCheckPath`
   i `render.yaml`).

Saknas `APP_URL` eller `DATABASE_URL`, eller är någon av dem fel, startar servern
inte, och då svarar `/healthz` aldrig. Driftsättningen misslyckas, och i Renders
logg står en av de här raderna:

- `APP_URL saknas eller är ingen giltig adress. …`, se
  [När `APP_URL` saknas eller är fel](#när-app_url-saknas-eller-är-fel).
- `DATABASE_URL saknas eller har fel form. …`, se
  [När `DATABASE_URL` saknas eller är fel](#när-database_url-saknas-eller-är-fel).

Gratistjänsten vilar efter 15 minuter utan besök och vaknar vid nästa, vilket kan ta upp
till en minut. Uppgifterna påverkas inte, eftersom de ligger hos Neon.

### 3. Mejl via Resend

**Det här steget måste göras för att någon ska kunna skapa ett konto.** Koden för
ett nytt konto, länken för nytt lösenord och koderna i Mitt konto mejlas. Saknas
`RESEND_API_KEY` eller `RESEND_FROM`, eller är någon av dem fel, går det inte att
skapa konton, byta ett glömt lösenord, byta e-postadress eller ta bort kontot. Den som redan har ett konto loggar in som vanligt.

1. Skapa ett konto på [resend.com](https://resend.com) och lägg till din domän
   under **Domains**. Resend visar några DNS-poster som du lägger in hos din
   domänregistrar. Vänta tills Resend visar att domänen är verifierad.
2. Skapa en API-nyckel i Resend.
3. Öppna webbtjänsten hos Render, välj **Environment** och lägg in nyckeln som
   `RESEND_API_KEY` och adressen `noreply@hemochekonomi.se` som `RESEND_FROM`.
   Namnen måste skrivas exakt så. Har du en annan domän byter du ut den i
   adressen. Välj sedan **Save, rebuild, and deploy**. Med **Save only** gäller värdena inte.
4. När den nya versionen är igång: prova att skapa ett konto enligt
   [Testa att koden kommer fram](#testa-att-koden-kommer-fram).

### 4. Egen domän

1. Välj **Settings → Custom Domains** i Render och lägg till `hemochekonomi.se`
   och `www.hemochekonomi.se`.
2. Lägg in de DNS-poster Render visar hos din domänregistrar. Render ordnar
   HTTPS-certifikatet själv.
3. Sätt `APP_URL` till `https://hemochekonomi.se` och välj **Save, rebuild, and
   deploy**. Värdet gäller när den publiceringen är klar.

**Adressen utan www är den riktiga.** Sidornas canonical-länk och sitemap
pekar alltid på `https://hemochekonomi.se`. Ställ in att
`www.hemochekonomi.se` omdirigerar dit, i Renders inställningar för den egna
domänen eller hos din DNS-leverantör. Koden kan inte styra det. Omdirigeringen fungerade
när den provades den 28 december 2026. Så här kontrollerar du den igen.

PowerShell:

```
curl.exe -I https://www.hemochekonomi.se/
```

Bash:

```
curl -I https://www.hemochekonomi.se/
```

Svaret ska ha statuskoden `301` eller `308` och raden
`location: https://hemochekonomi.se/` (curl kan skriva `Location` med versal).
Får du `200` i stället visas sidan på båda adresserna. Canonical-länken pekar då
fortfarande ut adressen utan www för Google, men ställ ändå in omdirigeringen.

Appen skickar själv vidare från `https://<din-tjänst>.onrender.com` till adressen i
`APP_URL`, med sökvägen kvar. Bara `/healthz` svarar på båda adresserna, eftersom
Render använder den som hälsokontroll. Du kan också stänga onrender-adressen helt
under **Settings → Custom Domains → Render Subdomain: Disabled**. Då svarar den
`404`.

### 5. Prova IP-adressen (för den som kan)

**Varför det behövs.** Appen stoppar den som gissar lösenord eller begär många mejl, genom
att räkna försöken per internetuppkoppling (IP-adress). Läser appen fel adress händer ett av
två fel: angriparen kan låtsas komma från nya adresser hela tiden, eller så delar alla
besökare på samma gräns och vanliga användare får nej.

**Provet görs en gång efter den första publiceringen**, och igen om sajten flyttas från
Render. Det kräver kommandon och en fråga till databasen. Be någon som är van att göra det
tillsammans med dig. Det du ändrar är bara värdet på `TRUST_PROXY` hos Render.

Kör kommandona i Kommandotolken (`cmd`), eftersom PowerShell läser citattecknen annorlunda:

1. Läs din egen adress:

   ```
   curl.exe https://api.ipify.org
   ```

2. Gör en inloggning som misslyckas, med en påhittad adress i huvudet:

   ```
   curl.exe -X POST https://hemochekonomi.se/api/auth/logga-in -H "Content-Type: application/json" -H "X-Forwarded-For: 203.0.113.99" -d "{\"email\":\"prov@example.com\",\"password\":\"x\"}"
   ```

3. Läs vad appen sparade, i Neons **SQL Editor**:

   ```
   SELECT request_ip FROM login_attempts WHERE email = 'prov@example.com' ORDER BY created_at DESC LIMIT 1
   ```

4. Står din egen adress där är värdet rätt: behåll `1`. Står `203.0.113.99` där: ändra
   `TRUST_PROXY` till `sista:1` hos Render, välj **Save, rebuild, and deploy**, vänta tills
   publiceringen är klar och gör om punkt 2 och 3.
   Fortsätt med `sista:2` och så vidare tills din egen adress står där, både med och
   utan huvudet `X-Forwarded-For` i punkt 2.

### 6. Mejl med påminnelser och månadsrapport

**Mejlen är avstängda tills du själv slår på dem med nyckeln `MAILING_JOB_KEY`.** Utan
den syns varken kortet **Mejl från appen** i Mitt konto eller texterna om mejlen i
integritetspolicyn, och inget sådant mejl skickas. Arbetsflödet hos GitHub
(`.github/workflows/utskick.yml`) startar en gång om dagen också utan nyckeln, men skriver
då bara `Nyckeln är inte inlagd. Inget skickas.` och blir grönt.

Så slår du på dem, i den här ordningen:

1. Publicera. Ingenting syns eller skickas än. Mejl via Resend måste fungera, se
   [steg 3](#3-mejl-via-resend).
2. Skapa nyckeln på din dator. Klistra aldrig in den i en chatt eller en fil i projektet.

   ```
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

3. GitHub, ditt repo: **Settings → Secrets and variables → Actions → New repository
   secret**. Namnet är `MAILING_JOB_KEY`. Klistra in nyckeln utan radbrytning eller
   blanksteg efter.
4. Render, tjänsten: **Environment**, samma namn och värde. Välj **Save, rebuild, and
   deploy** och vänta tills publiceringen är klar. Nu syns kortet och policytexterna. Har nyckeln fel form står
   `Utskicken är avstängda: MAILING_JOB_KEY ska ha 43 till 128 tecken, …` i Renders logg.
5. GitHub: **Actions → Dagens utskick → Run workflow**. Jobbet ska bli grönt med
   `Servern svarade 204.`, och raden `Mejlen skickas inte just nu.` försvinner ur kortet
   nästa gång du öppnar Mitt konto.

Byter appen domän måste adressen ändras på två ställen i
`.github/workflows/utskick.yml`.

Båda valen är av för varje konto tills användaren slår på dem, och varje mejl har en
länk som stänger av dem utan inloggning.

**Om jobbet är rött** visar GitHub vad servern svarade:

| Text | Vad du gör |
|---|---|
| `Servern svarade 401.` | Nycklarna hos GitHub och Render är olika. |
| `Servern svarade 404.` | Nyckeln saknas hos Render eller har fel form. |
| `Servern svarade 502.` | Inget mejl skickades säkert: nyckeln eller avsändaren hos Resend är fel, dygnets mejl är slut eller Resend svarade inte som den ska. Se [Om mejlet inte kommer](#om-mejlet-inte-kommer). Rätta felet, **vänta tio minuter** och välj **Run workflow** igen: under den tiden svarar servern detsamma utan att försöka. |
| Ingen rad med `Servern svarade` | Appen vaknade inte eller svarar inte på adressen i `utskick.yml`. Titta på tjänsten hos Render och kör igen. |
| `Servern svarade 500.` eller `000.` | Något gick fel i appen, eller så svarade den inte i tid. Titta i Renders logg. |

Ett nej om en enda mottagare gör inte jobbet rött. Utskicken har alltid plats för 20 mejl
per dygn, och får skicka 40 när koderna och övriga mejl inte tar platsen.

Hur många mejl som skickades står bara i Renders logg, på raden som börjar med `Utskick:`.

**Slå på schemat igen.** Säger kortet `Mejlen skickas inte just nu.` har inget utskick
blivit klart på tre dygn. Öppna **Actions → Dagens utskick** hos GitHub. Är flödet
avstängt väljer du **Enable workflow** och sedan **Run workflow**. GitHub stänger av
scheman i öppna repon efter 60 dagar utan aktivitet, och du får kanske inget mejl om
det. Schemat kan också starta senare än klockslaget i filen.

**Pausa mejlen** gör du hos GitHub med **Disable workflow**, inte genom att ta bort nyckeln
hos Render. Då försvinner texterna i policyn fast användarnas val ligger kvar.

**Byt nyckel** genom att lägga in ett nytt värde i punkt 3 och 4. Jobbet blir rött med
`401` tills båda är bytta.

---

## Publicera en ny version

**Så hänger det ihop.** Projektets filer ligger på din dator och hos GitHub. Att *pusha* är
att skicka de sparade ändringarna från datorn till GitHub. Render bevakar grenen `main` hos
GitHub. Så fort `main` ändras bygger Render appen och byter ut den på nätet. **Det som
pushas till `main` är alltså på väg ut till användarna.** Andra grenar publiceras inte.

### Före

1. Välj en tid då du kan följa sajten i **6 timmar**. Så långt tillbaka kan databasen
   återställas.
2. Öppna en terminal i projektets katalog. Ligger ändringen på en egen gren slår du ihop den
   med `main`. Byt `<grenen>` mot grenens namn:

   ```
   git switch main
   git pull
   git merge <grenen>
   ```

   Får du ordet `CONFLICT` stannar du och ber någon som kan om hjälp.
3. Kör `npm test`. Nästan sist ska det stå `ℹ fail 0`. Står det något annat publicerar du
   inte.
4. **Skriv upp klockslaget i UTC.** UTC är svensk tid minus en timme på vintern och minus
   två på sommaren. Klockan 15.20 i december är alltså 14.20 UTC. Du behöver det exakta
   klockslaget om databasen måste återställas till läget före publiceringen.

### Publicera och titta i loggen

1. Skicka ändringen:

   ```
   git push origin main
   ```

2. Logga in hos Render, öppna webbtjänsten och välj **Logs**.
3. Vänta på de här raderna, i den här ordningen:

   | Rad i loggen | Vad den betyder |
   |---|---|
   | `Inga allvarliga kända sårbarheter i beroendena.` | Beroendena är kontrollerade. Andra texter förklaras i [Kontrollera beroendena](#kontrollera-beroendena). |
   | `Hem och Ekonomi kör på http://localhost:<port>` | Den nya versionen har startat, och databasen är uppgraderad. |

4. Öppna `https://hemochekonomi.se/`. Logga in, titta på månaden, lägg till en post och ta
   bort den igen.
5. Titta i loggen då och då de närmaste timmarna. Rader som börjar med `Fel:` betyder att
   något gick fel för en användare.

Blir bygget rött, eller startar inte den nya versionen, ligger den förra kvar på nätet
*(kontrollera att sajten svarar)*. Läs vidare nedan.

---

## Om en publicering går fel

**Säger loggen `Uppgraderingen av databasen avbröts.`?** Publicera igen direkt: välj
**Manual Deploy → Deploy latest commit** hos Render. Det som redan är klart görs inte om.
Vänta inte: den gamla versionen kan fortfarande svara, men tjänsten vilar efter 15 minuter
utan besök, och den gamla versionen startar inte mot en databas som har börjat uppgraderas.
Säger loggen samma sak igen: läs raden `Orsak:` och fortsätt nedan.

**Välj inte Restart service.** Den startar versionen som kördes senast, och efter en
misslyckad publicering är det den gamla.

**Klicka inte på Rollback hos Render direkt.** Rollback sätter tillbaka den gamla koden men
inte den gamla databasen. Har den nya versionen startat kan den ha uppgraderat databasen, och
då vägrar den gamla koden att starta. I stället för ett fel har du en sajt som är helt nere.
Den här versionen uppgraderar databasen till version 17. Rollback fungerar bara om båda
versionerna har samma databasversion.

### Vad du kan göra själv

1. Öppna sajten. Fungerar den, och loggen inte nämner uppgraderingen av databasen, ligger
   den förra versionen kvar och du kan ta det lugnt.
2. Läs de sista raderna under **Logs** hos Render:

   | Rad i loggen | Vad du gör |
   |---|---|
   | `APP_URL saknas …` eller `DATABASE_URL saknas …` | Rätta värdet under **Environment** och välj **Save, rebuild, and deploy**, se [Miljövariabler](#miljövariabler). |
   | `Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.` | Titta hos Neon om databasen är igång och om månadens timmar är slut. Samma rad kommer om en gammal version möter en uppgraderad databas. |
   | `<paket>: <allvar>, <adress>` | Ett beroende har en känd sårbarhet och bygget stoppades, se [Kontrollera beroendena](#kontrollera-beroendena). |
   | Mejlen går inte fram | Se [Om mejlet inte kommer](#om-mejlet-inte-kommer). |

3. Kopiera raderna och skicka dem till den som hjälper dig med koden. Skicka aldrig
   värdena under **Environment**: där står lösenord och nycklar.

### Rätta framåt (kräver någon som kan programmera)

Det är det normala sättet, och inga uppgifter går förlorade. Någon rättar felet i koden,
eller tar tillbaka ändringen, och du publicerar igen. **Det här kan du inte göra själv om du
inte programmerar.** Ta hjälp i stället för att prova dig fram.

Säg till den som hjälper dig: filerna `src/server/migration-*.js` och deras steg i
`MIGRATION_STEPS` i `src/server/db.js` måste vara kvar, även när en ändring tas tillbaka.

### Återställ databasen hos Neon (bara om uppgifter är skadade)

**Allt som användarna har sparat efter tidpunkten du väljer försvinner, också nya konton.**
Gör det bara om uppgifter är borta eller fel, och inom 6 timmar. Be gärna någon vara med.
Stegen följer Neons och Renders egna hjälpsidor den 30 december 2026, men är inte provade:

1. Logga in på [neon.tech](https://neon.tech) och öppna projektet.
2. Välj **Backup & Restore** i menyn till vänster.
3. Välj den gren som appen använder. Den heter oftast `production` eller `main`.
4. Ange dagen och klockslaget du skrev upp. Kontrollera om Neon visar UTC eller svensk tid.
   Du kan titta på tabellerna som de såg ut då innan du går vidare.
5. Klicka på **Restore**, läs vad Neon säger att det ska göra och bekräfta. Neon sparar läget
   före återställningen som en egen gren, så att det går att ångra.
6. **Därefter**, inte före: öppna webbtjänsten hos Render, hitta den förra versionen under
   **Events** och välj **Rollback**. Dröj inte. Startar den nya versionen om innan dess
   uppgraderar den databasen igen.
7. Logga in på sajten och kontrollera att uppgifterna är tillbaka.
8. Gamla godkännanden av recensioner gäller igen. Öppna **Mitt konto** direkt, gå igenom
   listan och välj **Ångra** eller **Neka** för det som inte ska visas. Saknas listan har
   versionen du gick tillbaka till inga recensioner. Gör det då när en nyare är publicerad.
9. Render stänger av automatisk publicering när du väljer Rollback. Slå på den igen under
   **Settings** när felet är rättat, annars publiceras inget nytt.

---

## Dagliga säkerhetskopior

Neon kan bara gå 6 timmar bakåt på gratisnivån. Därför finns färdiga filer för en krypterad
kopia varje natt, som sparas i 30 dagar och provas varje gång. **De är inte igång förrän du
lägger in dem i ett eget, privat repo hos GitHub.** Hela beskrivningen, steg för steg, står i
[sakerhetskopior/README.md](sakerhetskopior/README.md): sätta igång, vad du gör när en
körning blir röd, och hur du återställer till en ny, tom databas.

Tre saker att komma ihåg:

- Spara lösenordet till kopiorna i en lösenordshanterare. Utan det går de inte att öppna.
- Ett borttaget konto finns kvar i kopiorna i högst 30 dagar, och kommer tillbaka om du
  återställer. Integritetspolicyn ska säga att kopiorna finns, från samma dag.
- Prova en återställning två gånger om året.

---

## Sökmotorer och Google

### Vad som får indexeras

| Adress | Indexeras | Hur |
|---|---|---|
| `/`, landningssidan | ja | canonical-länk till `<APP_URL>/`, står i `/sitemap.xml` |
| `/integritet`, `/villkor`, `/cookies`, `/tillganglighet`, `/kontakt`, `/vanliga-fragor` och `/raknare` | ja | canonical-länk till sidans egen adress, står i `/sitemap.xml` |
| `/rakna` och de nio räknarna under den | ja | samma |
| `/artiklar`, `/ordlista` och `/checklistor` med varje publicerad text | ja | samma |
| Ett utkast | nej | på nätet svarar det `404`. Lokalt har svaret huvudet `X-Robots-Tag: noindex` |
| `/badda-in/<namn>`, de inbäddade räknarna | nej | svaret har huvudet `X-Robots-Tag: noindex` |
| `/app`, också `/app?registrera`, `/app?rakna` och `/app?aterstall=…` | nej | svaret har huvudet `X-Robots-Tag: noindex` |
| `/api` och allt under `/api/` | nej | `Disallow: /api` i `/robots.txt` |
| `/healthz` | nej | `Disallow: /healthz` i `/robots.txt` |

`/app` är avsiktligt **inte** spärrad i `robots.txt`. En spärrad sida hämtas
inte, och då ser Google aldrig `noindex`.

Landningssidan heter `Gratis budgetapp för hushållet | Hem och Ekonomi` i
sökresultaten. Alla sidor som indexeras har också ett delningskort (Open Graph och
`twitter:card`). Räknarna, `/rakna`, `/raknare`, listorna och de artiklar som har raden
`share` har en egen bild. Ordlistans sidor delar på en, och checklistornas på en. De andra
sidorna har `bilder/hero.png`.

Landningssidan har strukturerad data (JSON-LD) om appen och de vanliga frågorna. Varje
räknare, artikel och ord har strukturerad data om sig själv.

Med `APP_URL=https://hemochekonomi.se` blir `/robots.txt` enligt koden i
`src/server/seo.js`:

```
User-agent: *
Disallow: /api
Disallow: /healthz

Sitemap: https://hemochekonomi.se/sitemap.xml
```

`/sitemap.xml` räknar upp de sidor som indexeras, i den här ordningen:

```
https://hemochekonomi.se/
https://hemochekonomi.se/integritet
https://hemochekonomi.se/villkor
https://hemochekonomi.se/cookies
https://hemochekonomi.se/tillganglighet
https://hemochekonomi.se/kontakt
https://hemochekonomi.se/vanliga-fragor
https://hemochekonomi.se/raknare
https://hemochekonomi.se/rakna
https://hemochekonomi.se/rakna/ranta-pa-ranta
https://hemochekonomi.se/rakna/lan
https://hemochekonomi.se/rakna/valuta
https://hemochekonomi.se/rakna/elkostnad
https://hemochekonomi.se/rakna/bilkostnad
https://hemochekonomi.se/rakna/lon-efter-skatt
https://hemochekonomi.se/rakna/bolan
https://hemochekonomi.se/rakna/rot-och-rut
https://hemochekonomi.se/rakna/csn
```

Sist kommer artiklarna, ordlistan och checklistorna, i den ordningen, med det som är
publicerat.

Varje adress står i ett eget `<url><loc>…</loc></url>`. Båda filerna kan sparas
i en cache i en timme (`Cache-Control: public, max-age=3600`).

Lokalt kan du läsa samma filer på `http://127.0.0.1:3000/robots.txt` och
`http://127.0.0.1:3000/sitemap.xml`. Där är adresserna den lokala adressen.

### Kontrollera efter driftsättningen

PowerShell (`curl.exe`, inte `curl`, som i Windows PowerShell är ett annat
kommando):

```
curl.exe https://hemochekonomi.se/robots.txt
curl.exe https://hemochekonomi.se/sitemap.xml
curl.exe -I https://hemochekonomi.se/app
```

Bash: samma rader med `curl` i stället för `curl.exe`.

De två första ska visa adresser som börjar med `https://hemochekonomi.se`. Den
tredje ska ha raden `x-robots-tag: noindex`, eller `X-Robots-Tag: noindex`
beroende på curl och HTTP-version. Står en annan adress i filerna har
`APP_URL` fel värde.

### Google Search Console

1. Gå till [search.google.com/search-console](https://search.google.com/search-console)
   och logga in med ett Google-konto.
2. Lägg till en egendom av typen **Domän** och skriv `hemochekonomi.se`.
   Domänegendomen täcker både adressen med och utan www och både `http` och
   `https`.
3. Google visar en TXT-post. Lägg in den i DNS hos din domänregistrar och klicka
   **Verifiera**. Det kan ta en stund innan DNS-posten syns, så försök igen
   senare om verifieringen misslyckas.
4. Öppna **Webbplatskartor** (Sitemaps), lämna in
   `https://hemochekonomi.se/sitemap.xml` och skicka.
5. Om du vill att det ska gå fortare: skriv `https://hemochekonomi.se/` i fältet
   för URL-inspektion överst och välj **Begär indexering**.

Strukturerad data kan du pröva i Googles test för utökade resultat,
[search.google.com/test/rich-results](https://search.google.com/test/rich-results),
med adressen `https://hemochekonomi.se/`.

**Vad du kan och inte kan räkna med:**

- Ingen inställning i appen eller i Search Console kan garantera en placering i
  Google. Inlämnad sitemap betyder bara att Google vet att sidorna finns.
- Det kan ta dagar eller veckor innan sidan syns i sökresultaten.
- Utökade resultat visas sällan. Räkna inte med stjärnor i sökresultaten: de
  [godkända recensionerna](#recensionerna) syns på startsidan men ingår avsiktligt
  inte i den strukturerade datan. Utökade resultat för vanliga frågor
  visar Google i stort sett bara för myndigheter och vårdgivare. Den
  strukturerade datan är korrekt, men ger troligen inga
  utfällbara frågor i sökresultaten.

### Se hur många som besöker sidorna

Appen räknar själv hur många gånger de publika sidorna visas och hur många konton som
skapas, utan kakor. Så här läser du siffrorna:

1. Logga in hos Neon och öppna **SQL Editor** för din databas.
2. Klistra in hela innehållet i `scripts/statistik.sql` och kör.

Du får en rad per sida, och raden `konto skapat`, med summan för de senaste 7, 30 och 365
dagarna.

- Siffrorna är **visningar, inte personer**, och dina egna besök räknas med.
- Dagens siffror kan vara upp till en timme gamla.
- Siffrorna är en **underkant**. Servern vilar efter 15 minuter utan besök och kan startas
  om när som helst, och det som då inte hunnit skrivas försvinner. I en simulering
  tappades upp till en fjärdedel av visningarna vid 50 till 100 besök per dygn, och
  nästan inget vid 500.
- Får du en **tom tabell** har inget skrivits än. Den första skrivningen görs en halv
  minut efter det första besöket efter att servern har startat. Besök startsidan, vänta
  en minut och kör frågan igen.
- Vyerna i appen, utkast och räknare på andras sidor räknas inte.

Lokalt räknas dina besök på samma sätt, i din egen databas.

---

## Bra att veta

**Öppna inte appen i två flikar samtidigt.** Flikarna uppdaterar inte varandra.
Har du ändrat något i en annan flik: ladda om sidan.

**Räkningar och sparmål räknas mot dagens datum** när sidan laddas. Står sidan
öppen över midnatt: ladda om den.

**En felstavad adress visar `Sidan finns inte`.** En sidadress som inte finns, till
exempel `/apps`, svarar `404` med en kort sida som har länkar till startsidan och
appen. En fil som inte finns svarar `404` utan innehåll när en sida hämtar den, och
med samma sida när du öppnar adressen själv. En okänd väg under `/api/` svarar i
stället `404` med
`{"error":"Okänd adress."}`.

**Når sidan inte servern** står `Det gick inte att nå appens server. Försök igen.`
Lokalt: kontrollera att terminalen med `npm start` fortfarande kör.

**Beloppen räknas i hela ören.** Summorna räknas aldrig på kronor med decimaler.
Två kalkyler räknar med decimaler på vägen och avrundar till hela ören: den fasta
månadsbetalningen för ett lån och värdet i Ränta på ränta.

---

## Inte byggt

- **En gemensam budget.** Varje konto är en person. Partnern kan få se din budget, se
  [Partner](#partner), men inte lägga in något i den. Gemensamma utgifter är en egen lista.
- **Notiser i telefonen eller datorn.** Påminnelser syns i appen. Via mejl kommer de bara
  om de är påslagna, se
  [Mejl med påminnelser och månadsrapport](#6-mejl-med-påminnelser-och-månadsrapport).
- **Nyhetsbrevet.** Anmälan, bekräftelse och avslut är byggda (`src/server/newsletter.js`)
  men **stängda**: utan `NEWSLETTER_OPEN=ja` finns varken formulär, vägar eller text på
  sidorna, och ingen adress kan sparas. Själva utskicket är inte byggt.
- **Ångra en betald räkning.** Det finns ingen knapp för det.
- **Andra valutor än SEK i budgeten.** Valutaräknaren i [Räkna](#räkna) räknar bara
  om ett belopp och sparar inget.

---

## Projektets filer

```
src/core/      Beräkningar och regler. Körs både i Node och i webbläsaren.
src/server/    HTTP-server, API, inloggning, databas och artikelsidorna.
src/artiklar/  Artiklarnas texter och bilder, och mallen för sidorna.
src/ordlista/, src/checklistor/, src/spartips/   Texterna till ordlistan, checklistorna och tipsen.
dokumentation/kallor/   Källorna till artiklarna och räknarnas värden. Visas aldrig på nätet.
utkast/varden/   Konsumentverkets siffror, som ett test jämför med, och Resends gränser.
src/web/       Det webbläsaren får: landningssidan, appen, räknarna och sidorna om tjänsten.
tests/         Testsviten som npm test kör.
```

| Fil | Innehåll |
|---|---|
| `ARKITEKTUR.md` | Bindande beslut: datamodell, felmeddelanden, avrundnings- och datumregler. |
| `PLAN.md` | Arbetspaketen, del för del, med villkoren för när varje paket är klart. |
| `render.yaml` | Uppsättningen av webbtjänsten hos Render. |
| `src/server/calculators.js` | De öppna räknarna: listan, sidorna och inbäddningen. |
| `src/core/yearly-values.js`, `src/core/municipalities.js` | Värdena som [byts varje år](#byt-årets-värden). |
| `src/server/respond.js` | Cache och komprimering för sidor, stilmallar, skript och bilder. |
| `src/web/tema.css` | Färgerna och typsnitten, för både appen och de publika sidorna. |
| `src/web/typsnitt/plus-jakarta-sans.woff2` | Typsnittet. |
| `src/web/typsnitt/OFL.txt` | Typsnittets licens. Den måste följa med filen. |
| `src/web/bilder/` | Loggan, skärmbilderna och bilden överst på landningssidan. |
| `scripts/statistik.sql` | Frågan som visar [besöksstatistiken](#se-hur-många-som-besöker-sidorna). |
| `.github/workflows/utskick.yml` | Schemat som startar dagens mejl. Gör ingenting utan nyckeln. |
| `sakerhetskopior/` | Filerna för [dagliga säkerhetskopior](#dagliga-säkerhetskopior). De körs i ett eget, privat repo. |
| `scripts/check-deps.js` | Kontrollen av beroenden som `npm run check-deps` kör. |
| `audit-undantag.json` | Undantagen från den kontrollen. |
| `.env.example` | Mall för miljövariablerna i drift. |
| `LARDOMAR.md` | Projektets minne: varje fel som gjorts och regeln som ska hindra att det görs om. |
| `CLAUDE.md` | Projektreglerna för den som bygger vidare. |

### Typsnitt, cache och komprimering

- **Typsnittet är Plus Jakarta Sans** och ligger på appens egen server, så inget hämtas
  från Google eller någon annan. Licensen, SIL Open Font License 1.1, går att läsa på
  `/typsnitt/OFL.txt`. De publika sidornas sidhuvud och texten överst på landningssidan
  använder i stället ett typsnitt som redan finns på besökarens enhet.
- **Sidor, stilmallar, skript, bilder och typsnittet** skickas med
  `Cache-Control: no-cache` och en `ETag`. Webbläsaren frågar vid varje besök om filen
  har ändrats och får `304` utan innehåll om den inte har det. En ny version syns
  därför direkt efter en publicering.
- **`/app`, och `/raknare` för den som är inloggad,** skickas med `no-store`. Annars kan
  webbläsarens bakåtknapp en kort stund visa uppgifterna för den som var inloggad före.
  Bakåt laddar därför om de sidorna. Länkarna inne i appen öppnas i en ny flik, så att det
  som är ifyllt inte försvinner.
- **Allt under `/api/`**, alltså alla kontouppgifter, skickas med `no-store` och sparas
  aldrig av webbläsaren. Det är också förvalet för varje svar som inte har något annat.
- **HTML, CSS, JavaScript och SVG komprimeras** med Brotli eller gzip. Svaren från
  `/api/` komprimeras aldrig, eftersom längden då kan avslöja hemliga uppgifter.
