# Lärdomar

Teamets minne. Varje fel som gjorts i det här projektet står här, tillsammans
med en regel som ska hindra att det görs om.

**Regler för filen**

- Bara fel som faktiskt inträffat. Inget tyckande, inga gissningar.
- Radera aldrig en post. Slå ihop dubbletter om det blir rörigt.
- "Regel framåt" måste gå att följa bokstavligt av någon som inte var med.
- Har samma fel dykt upp 3 gånger — gör om det till ett automatiskt test
  och skriv `LÖST MED TEST` i posten.

**Mall**

```
### YYYY-MM-DD — <område>: <kort titel>
**Vad gick fel:** <konkret, en mening>
**Varför:** <grundorsaken, inte symtomet>
**Regel framåt:** <handlingsbar instruktion>
```

---

## Poster

<!-- Nya lärdomar läggs till här nedanför, nyast sist. -->

### 0000-00-00 — exempel: så här ser en post ut
**Vad gick fel:** Appen kraschade när användaren lämnade sökfältet tomt.
**Varför:** Ingen validering av tom input innan värdet skickades vidare.
**Regel framåt:** Validera alltid användarinput innan den används — tom sträng,
för lång sträng och fel typ ska hanteras explicit och testas.

<!-- Radera exempelposten ovan när du fått din första riktiga lärdom. -->

### 2026-08-18 — validering: beloppsgränsen går inte att nå från formuläret
**Vad gick fel:** `checkAmountSek` i `src/core/entry.js` ger "Beloppet måste vara
ett tal." för strängen `"10000000"`, trots att `ARKITEKTUR.md` säger att belopp
över 9 999 999,99 ska ge "Beloppet får vara högst 9 999 999,99 kr."; raderna
181–183 och 187–189 kan aldrig köras eftersom regexen `^\d{1,7}([.,]\d{1,3})?$`
redan har begränsat strängen till högst 9999999.99.
**Varför:** Två oberoende regler (formatregex och maxgräns) kontrollerar samma
sak, och regexen råkar vara den strängare — då blir maxregeln död kod och
användaren får fel felmeddelande. Testet på rad 143 skickade in talet `10000000`
men aldrig strängen, så bortfallet syntes inte.
**Regel framåt:** När ett fält valideras i två vägar (sträng från formulär och
tal från kod) ska varje rad i felmeddelandetabellen ha ett test för *båda*
vägarna. Formatkontroll får aldrig ensam avgöra ett värdeintervall — kontrollera
intervallet på det parsade värdet och låt formatregexen vara tillåtande nog att
värdet når intervallkontrollen.

### 2026-08-18 — datamodell: `isEntry` släpper igenom fält för bortvalda funktioner
**Vad gick fel:** `isEntry({ ...giltigPost, income: 5000, history: [], nextDueDate: '2026-02-28' })`
returnerar `true` i `src/core/entry.js` rad 124–138, trots att `PLAN.md` beslut
1–4 och `ARKITEKTUR.md` rad 115–117 säger att posten har exakt sex fält och att
inkomst, historik och "nästa dragning" inte får finnas.
**Varför:** `isEntry` kontrollerar bara att de sex kända fälten finns och är rätt
typ, aldrig att okända fält saknas. Eftersom `isEntry` är den enda spärren när
`storage.js` läser filen från disk kan bortvalda fält ta sig in i datamodellen
utan att någon kod avvisar dem.
**Regel framåt:** En typvakt som `isEntry` ska både kontrollera de tillåtna
fälten och avvisa okända: jämför `Object.keys(value).sort()` mot den fastställda
fältlistan och returnera `false` vid avvikelse. Skriv ett test som skickar in en
post med ett extra fält och förväntar `false`.

### 2026-08-18 — test: ny modul i src/core levererades utan egen testfil
**Vad gick fel:** `src/core/dates.js` byggdes i paket 2 men `tests/dates.test.js`
skapades inte, trots att `ARKITEKTUR.md` rad 401–403 kräver automatiska
enhetstester för `dates`; `daysInMonth(2000, 2)` (400-årsregeln) och
`daysInMonth(2026, 13)` (returnerar `0` i stället för att kasta) körs av ingen
test.
**Varför:** Modulen sågs som ett hjälpmedel åt `entry.js` och ansågs täckt av
entry-testerna, men de testerna når bara de datum som råkar gå genom
valideringen — resten av modulens beteende är otestad kod som nästa paket bygger
vidare på.
**Regel framåt:** Varje fil under `src/core/` ska ha en `tests/<modul>.test.js`
som testar modulens egna exporter direkt, i samma paket som filen skapas. En
modul får inte lämnas vidare med enbart indirekt täckning via en annan moduls
tester.

### 2026-08-18 — datamodell: createEntry litar blint på det injicerade id:t
**Vad gick fel:** `createEntry(draft, () => 42)` och `createEntry(draft, () => '')`
i `src/core/entry.js` rad 106–122 returnerar `{ ok: true, value: … }` med
`id: 42` respektive `id: ''` — poster som `isEntry` i samma fil därefter
underkänner.
**Varför:** `makeId` är en injicerbar parameter men resultatet valideras aldrig,
så modulen kan producera ett värde som dess egen typvakt förkastar. Felet blir
synligt först i paket 4 när posten skrivs till disk och inte kan läsas tillbaka.
**Regel framåt:** Validera värden som kommer från en injicerad funktion på samma
sätt som användarinput. `createEntry` ska kontrollera att `makeId()` gav en
icke-tom sträng och annars returnera `{ ok: false, errors: [...] }`. Invarianten
"allt som `createEntry` returnerar med `ok: true` godkänns av `isEntry`" ska
finnas som test.

### 2026-08-18 — validering: namnlängd mäts i kodenheter, inte tecken
**Vad gick fel:** Ett namn på 31 emoji-tecken avvisas med "Namnet får vara högst
60 tecken." av `src/core/entry.js` rad 148, eftersom `.length` ger 62 för de 31
tecknen, medan `ARKITEKTUR.md` rad 122 säger "1–60 tecken".
**Varför:** JavaScripts `String.prototype.length` räknar UTF-16-kodenheter, och
tecken utanför BMP (emoji) samt vissa kombinerade tecken räknas som två. Felet
är osynligt i tester som bara använder ASCII — `'a'.repeat(61)` på rad 111 ger
samma svar med båda mätsätten.
**Regel framåt:** Mät användarsynlig textlängd med `[...text].length`, aldrig
`text.length`. Varje test av en längdgräns ska innehålla minst ett fall med ett
tecken utanför BMP (t.ex. en emoji) utöver ASCII-fallet.

### 2026-08-18 — validering: felordningen för amountSek skiljer sig mellan sträng och tal
**Vad gick fel:** `amountSek: '0,000'` ger "Beloppet får ha högst två decimaler."
medan `amountSek: 0` ger "Beloppet måste vara större än 0 kr.", trots att
`ARKITEKTUR.md` rad 155–158 säger att den första regeln i tabellordningen vinner
och att ≤ 0 står före decimalregeln.
**Varför:** Strängvägen (`src/core/entry.js` rad 173–186) kontrollerar decimaler
före nollkontrollen, tal-vägen (rad 155–168) gör tvärtom. Två kodvägar för samma
fält skrevs var för sig utan ett gemensamt facit för regelordningen.
**Regel framåt:** När ett fält kan komma i flera typer ska värdet först
normaliseras till en enda typ, och därefter ska alla regler köras i en enda
ordnad kedja som är gemensam för alla ingångstyper. Skriv ett test som ger samma
värde i varje ingångstyp och kräver identiskt felmeddelande.

### 2026-08-18 — miljö: testkommandot i ARKITEKTUR.md skrevs ned utan att köras
**Vad gick fel:** `ARKITEKTUR.md` rad 17, 395 och `package.json` rad 10 anger
`node --test tests/` som projektets enda giltiga testkommando, men på den
installerade Node-versionen (v24.19.0) tolkas `tests/` som ett glob-mönster och
kommandot avslutas med `MODULE_NOT_FOUND` — testerna går bara att köra med
`node --test "tests/**/*.test.js"`. Samma sak gäller `npm start`, som
`ARKITEKTUR.md` rad 28–29 kräver ska köras innan paket 2 påbörjas trots att
`src/server/server.js` skapas först i ett senare paket.
**Varför:** Kommandona härleddes ur dokumentation och versionsantaganden
("stabilt från Node 20") i stället för att köras i den faktiska miljön, och
skrevs sedan ned som bindande. Antagandet om Node-versionen kontrollerades
aldrig med `node --version`.
**Regel framåt:** Ett kommando får skrivas in i `ARKITEKTUR.md`, `CLAUDE.md`,
`README.md` eller `package.json` först efter att det har körts i den här miljön
och avslutats med exitkod 0. Klistra in den faktiska utdatan i paketets
redovisning. Kommandon som förutsätter filer ett senare paket skapar ska inte
skrivas som förkrav för ett tidigare paket.

### 2026-08-19 — validering: belopp under decimaltoleransen godkänns och lagras som 0
**Vad gick fel:** `createEntry({ …, amountSek: '0,000000001' })` (och talet `1e-9`)
returnerar `ok: true` med `value.amountSek: 0` i `src/core/entry.js` rad 207–218 —
en post som bryter regeln "> 0", som `isEntry` i samma fil därefter underkänner
(invarianten "allt `createEntry` returnerar med `ok: true` godkänns av `isEntry`"
är alltså falsk), och som i paket 4 skrivs till disk men inte kan läsas tillbaka.
Alla värden `0 < v < 1e-8` beter sig så; `isEntry` säger dessutom `true` om ett
sådant värde (t.ex. `1e-15`) redan står i datafilen.
**Varför:** Regel 1 (`v <= 0`) prövas på det inkommande talet, men det som lagras
är `Math.round(v * 100) / 100`. Decimalregelns tolerans `1e-6` släpper igenom
varje `v` vars `v * 100` avrundas till `0`, och då hamnar gränsvillkoret och det
lagrade värdet på var sin sida om avrundningen. Hålet blev nåbart från formuläret
när `AMOUNT_PATTERN` gjordes tillåtande (upp till 15 decimaler) — det gamla
mönstret stoppade fler än 3 decimaler innan kedjan nåddes.
**Regel framåt:** När ett validerat värde lagras i en annan form än det prövades
i (avrundning, trunkering, normalisering) ska värdegränserna prövas om på det
lagrade värdet innan `ok: true` returneras — för `amountSek` betyder det att
`Math.round(v * 100)` måste vara minst `1`. Varje toleransjämförelse ska ha
testfall på båda sidor om sin gräns (här `1e-8` respektive `9.9e-9`, som sträng
och som tal), och invarianttestet "allt som `createEntry` returnerar med
`ok: true` godkänns av `isEntry`" ska köras med värden från just de gränserna,
inte bara med typiska belopp.

### 2026-08-23 — dokumentation: gränsvärdespåstående om flyttal skrevs ned utan att köras
**Vad gick fel:** `ARKITEKTUR.md` rad 376, 391 och 1085 påstår att "varje `v` där
`0 < v < 1e-8`" ryms under regel 3:s tolerans och att "allt strikt under `1e-8`
ger regel 4", men `validateEntryDraft({ …, amountSek: 9.999999999999999e-9 })`
— största dubbeln under `1e-8` — ger `Beloppet får ha högst två decimaler.`,
alltså regel 3, eftersom `9.999999999999999e-9 * 100` avrundas till exakt samma
dubbel som `1e-6`.
**Varför:** Gränsen härleddes i decimalräkning ("1e-8 * 100 = 1e-6") och skrevs
in som ett allmängiltigt påstående i ett bindande dokument utan att värdena runt
gränsen kördes; i binär flyttalsaritmetik ligger brytpunkten en ulp under `1e-8`.
Samma grundorsak som posten 2026-08-18 (miljö: testkommandot skrevs ned utan att
köras): ett påstående härlett ur resonemang i stället för ur en körning.
**Regel framåt:** Ett allmängiltigt påstående om flyttal ("allt under X", "exakt
Y", "gränsen går mellan A och B") får skrivas in i `ARKITEKTUR.md` först efter
att X, närmast lägre dubbel och närmast högre dubbel har körts genom koden och
utdatan klistrats in i redovisningen. Går påståendet inte att verifiera för alla
värden ska det formuleras om till att gälla just de körda värdena.

### 2026-08-23 — validering: namnlängden räknas genom att hela strängen materialiseras
**Vad gick fel:** `checkName` i `src/core/entry.js` rad 201 kör
`[...trimmed].length` på hela namnet innan det jämförs med 60; ett namn på
50 000 000 tecken tar 2,8 sekunder och 1,7 GB heap för att svara "Namnet får
vara högst 60 tecken." (uppmätt med `node --max-old-space-size=4096`; 10 000 000
tecken tar 98 ms och 95 MB). Samma indatastorlek i `amountSek`, `startDate`,
`interval` och `category` avvisas på under 60 ms.
**Varför:** Rättningen av lärdomen 2026-08-18 (namnlängd i kodenheter) bytte
mätsätt men inte arbetsmängd: spridningen bygger en array med ett element per
tecken i hela strängen, fast svaret är avgjort efter 61 tecken. Varken
`checkName` eller `ARKITEKTUR.md` sätter någon övre gräns för indatastorleken,
och testerna använder som mest 61 tecken, så kostnaden syns inte.
**Regel framåt:** Räkna aldrig längden på hela indata när frågan bara är om en
gräns överskrids. Avvisa först på `trimmed.length > 2 * NAME_MAX_LENGTH` — en
kodpunkt är högst två kodenheter, så fler än 120 kodenheter betyder alltid fler
än 60 tecken — och räkna tecken med `[...trimmed].length` först därefter. Varje
längdgräns ska ha ett testfall med minst 1 000 000 tecken som ger felmeddelandet
utan mätbar fördröjning.

### 2026-08-23 — datamodell: isEntry godkänner belopp som appen räknar om till ett annat tal
**Vad gick fel:** `isEntry({ …, amountSek: 199.999999999 })` returnerar `true`
(`src/core/entry.js` rad 164–189), medan `validateEntryDraft` för exakt samma
värde lagrar `200` — en datafil kan alltså innehålla ett belopp som passerar
spärren vid inläsning men som appen sedan visar och räknar med som ett annat
tal, trots att datamodelltabellen i `ARKITEKTUR.md` rad 183 kräver högst två
decimaler.
**Varför:** `isEntry` ärver regelkedjan, och regel 3 är en toleransjämförelse
(`>= 1e-6` öre) som släpper igenom allt inom `1e-8` kr från ett helt öre. Regel 4
stängde hålet nedåt (värden som avrundas till noll öre), men ingen kontroll
kräver att det inlästa värdet redan **är** den kanoniska form skrivvägen
producerar, `Math.round(v * 100) / 100`.
**Regel framåt:** En typvakt som godkänner data från disk ska kräva att värdet är
identiskt med den kanoniska form skrivvägen producerar, inte bara att det ligger
inom en tolerans: `isEntry` ska returnera `false` om
`value.amountSek !== Math.round(value.amountSek * 100) / 100`. Testfall:
`199.999999999` och `199.000000001` → `false`; `0.01`, `199.5` och `9999999.99`
→ `true`.

### 2026-08-23 — dokumentation: två facit i samma fil ger olika svar för samma belopp
**Vad gick fel:** `ARKITEKTUR.md` rad 258–261 slår fast att felmeddelandetabellen
är "det enda facit som gäller för regelordningen inom ett fält" och att ingen
annan del av filen får ange en avvikande ordning, men efter tillägget av regel 4
ger den tabellen fel svar för `1e-9`: raden "fler än 2 decimaler" är sann för
värdet och skulle ge `Beloppet får ha högst två decimaler.`, medan koden och
facittabellen på rad 417 ger `Beloppet måste vara större än 0 kr.`
**Varför:** Regel 4 fördes in i Steg 2-tabellen (rad 359) och i noten på rad
285–290, men undantaget skrevs inte in där absolutkravet står. Motiveringen
"regel 4 ger ingen ny felsträng" gäller strängarna, inte ordningen: regel 4
ändrar vilken rad som vinner för alla `0 < v < 1e-8`.
**Regel framåt:** Ett dokument får ha exakt ett facit per fråga. Läggs ett steg
till i en regelkedja ska antingen steget in som en egen rad i
felmeddelandetabellen med villkoret skrivet exakt som i koden, eller så ska
meningen "detta är det enda facit" skrivas om till att peka ut Steg 2-tabellen
som facit för ordningen. Efter varje tillägg: kör varje värde i facittabellen
mot båda tabellerna och kräv samma svar.

### 2026-08-23 — dokumentation: ARKITEKTUR.md beskriver kod som inte längre ser ut så
**Vad gick fel:** Rad 229–232 påstår att "I dagens `src/core/entry.js` står
villkoret skrivet för hand på båda ställena" och att "de två raderna ska ersättas
av två anrop till `isValidEntryId`", fast koden redan anropar `isValidEntryId` på
rad 140 och 179; på samma sätt visar importraden i gränssnittsblocket (rad 842)
bara `{ ISO_DATE_PATTERN, parseIsoDate }` medan `entry.js` rad 5 importerar även
`isValidIsoDate` — den import som samma dokument på rad 825–828 kräver.
**Varför:** Avsnitten skrevs som instruktioner till byggaren i presens och
lämnades kvar oförändrade när byggaren utfört dem. I det här paketet uppdaterades
bara de avsnitt som rörde regel 4; övriga påståenden om hur koden ser ut lästes
aldrig om mot koden.
**Regel framåt:** Instruktioner till byggaren skrivs i beslutsloggen, aldrig som
påståenden om hur koden ser ut i dag. Innan ett paket lämnas vidare ska varje
mening i `ARKITEKTUR.md` som beskriver aktuell kod ("i dagens fil", "ska
ersättas", import- och signaturrader i kodblock) läsas om mot filen den beskriver
och antingen skrivas om i dåtid eller strykas.

### 2026-08-23 — test: kontrollen av antalet fält i isEntry skyddas inte av något test
**Vad gick fel:** Tas raderna 171–173 i `src/core/entry.js`
(`if (keys.length !== ENTRY_FIELDS.length) { return false; }`) bort ger
`npm test` fortfarande `tests 48, pass 48, fail 0` och exit 0, och 576
genererade postformer (alla 64 delmängder av de sex fälten × nio varianter av
extrafält) ger identiskt svar med och utan raderna.
**Varför:** `keys.some((key, index) => key !== ENTRY_FIELDS[index])` fångar redan
varje extra fält (jämförelsen sker mot `ENTRY_FIELDS[6]`, som är `undefined`),
och den enda delmängd som är ett prefix av fältlistan saknar `startDate` och
faller i stället på `validateEntryDraft`. Testet på rad 540–543 i
`tests/entry.test.js` påstår i kommentaren "Ett saknat fält är också fel antal
fält" men passerar via en annan kodväg än den kommentaren namnger.
**Regel framåt:** Verifiera varje spärr med mutation innan paketet lämnas vidare:
ta bort raden, kör `npm test` och kräv minst ett fallerande test och exit 1.
Överlever mutationen ska antingen raden tas bort eller ett test skrivas som bara
den raden kan få att passera. En testkommentar får inte namnge vilken kontroll
som fångar ett fall förrän mutationen har visat att det stämmer.

### 2026-08-23 — dokumentation: oombedd språkändring gjorde en korrekt mening felaktig
**Vad gick fel:** Rad 117 i `ARKITEKTUR.md` ändrades från "var sin handskrivna
kopia" till "var sin handskriven kopia" i ett paket vars uppdrag bara gällde
regel 4 i `amountSek`-kedjan; efter ett possessivt bestämningsord (`sin`) står
adjektivet i bestämd form, så den tidigare lydelsen var den rätta.
**Varför:** Formuleringen harmoniserades mot rad 228 ("en egen handskriven
kopia"), där obestämd artikel kräver obestämd form. Ändringen låg utanför
uppdraget, i en fil som är bindande för alla följande paket, och varken en
körning eller ett test kan fånga den.
**Regel framåt:** Ändra bara de avsnitt uppdraget gäller. En språkändring i
`ARKITEKTUR.md`, `CLAUDE.md` eller `LARDOMAR.md` som ingen bett om ska inte
göras. Krävs den ändå för att texten ska bli begriplig: redovisa den som en egen
rad i paketets redovisning tillsammans med den språkregel som motiverar den, så
att den går att granska.

### 2026-08-24 — test: mutationskravet tillämpades bara på den spärr lärdomen nämnde
**Vad gick fel:** Paketet skrev in mutationsverifiering av *varje delvillkor* som
bindande krav i `ARKITEKTUR.md` (teststrategin) och körde sedan mutation bara på
fältkontrollen i `isEntry`; delvillkoret `typeof value.amountSek !== 'number'` i
samma funktion överlevde mutation med `tests 52, pass 52, fail 0` och exit 0,
eftersom inget test använde ett `amountSek` av typen `BigInt` eller `Symbol` —
just de värden där `canonicalAmountSek` kastar
`TypeError: Cannot mix BigInt and other types` i stället för att `isEntry`
returnerar `false`.
**Varför:** Mutationskörningen riktades mot det exempel lärdomen 2026-08-23
råkade namnge (fältantalskontrollen) i stället för mot varje villkor paketet
självt lade till. Att villkoret var nytt gjorde det inte prövat: den nya
likhetskontrollen mot kanonisk form ser ut att ensam avvisa allt som inte är ett
tal, och det gör den också — för varje typ där `Math.round(v * 100)` går att
beräkna. `BigInt` och `Symbol` är de två typer där uttrycket kastar i stället,
och de saknades i testdatan, som bara innehöll strängar, `null` och objekt. Detta
är andra gången ett delvillkor i `isEntry` visar sig oskyddat av något test
(första gången: 2026-08-23, kontrollen av antalet fält).
**Regel framåt:** Mutationsprövningen ska omfatta varje delvillkor paketet
självt lägger till eller ändrar, inte bara det villkor en lärdom råkar nämna.
Räkna upp de nya delvillkoren skriftligt i redovisningen och visa en
mutationskörning per villkor med exit 1. Överlever ett villkor: leta först efter
den indatatyp där det skyddar mot ett *kast* och inte mot ett `false` — för
aritmetik på ovaliderade värden är det `BigInt` och `Symbol`, som kastar
`TypeError` där varje annan typ tvingas till `NaN`. Varje typvakt som räknar på
ett fält ska ha testfall med `BigInt` och `Symbol` för det fältet.

### 2026-09-02 — dokumentation: "exakt heltalsaritmetik utan flyttal" skrevs in i koden utan att köras
**Vad gick fel:** `src/core/money.js` rad 24 lovar "Heltalsdivision med 'halva
öret uppåt', utan flyttal i mellanledet" och `src/core/cost.js` rad 3 lovar
"Årssumman är exakt", men båda påståendena är falska på den här maskinen:
`divideRoundHalfUp(9007199254740989, 12)` ger `750599937895083` där det exakta
svaret är `750599937895082`, och `totalYearlyOre` av 10 000 000 årsposter à
9 999 999,99 kr ger `9999999990992800` i stället för `9999999990000000` — ett
tyst fel på 992 800 öre utan undantag och utan `Number.isSafeInteger`-kontroll.
**Varför:** `2 * numerator + denominator` och `sum += yearlyOre(entry)` är
flyttalsoperationer på `Number`, inte heltalsaritmetik; över 2^53 avrundas både
`2n + d` och den ackumulerade summan till närmaste representerbara dubbel.
Formuleringen "Exakt, i heltalsaritmetik, utan flyttal" hämtades ur
`ARKITEKTUR.md` rad 672 och skrevs av in i koden som ett allmängiltigt påstående
utan att något värde nära 2^53 kördes; testerna går som högst till `999999999`.
Detta är tredje gången ett påstående skrivits in i ett bindande dokument eller i
koden utan att ha körts (2026-08-18 testkommandot, 2026-08-23 flyttalsgränsen).
**Regel framåt:** Ett påstående om exakthet ("exakt", "utan flyttal", "heltal")
får skrivas i `ARKITEKTUR.md` eller i en kodkommentar först efter att funktionen
körts mot en `BigInt`-beräkning av samma uttryck för `Number.MAX_SAFE_INTEGER`,
`2**53`, `2**53 - 3` och `2**54`, med utdatan inklistrad i redovisningen. Håller
exaktheten bara inom ett intervall ska intervallet skrivas ut i påståendet och
funktionen ska kasta `RangeError` utanför det: `divideRoundHalfUp` ska kräva
`Number.isSafeInteger(2 * numerator + denominator)` och `totalYearlyOre` ska
kräva `Number.isSafeInteger(sum)` efter varje addition.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-02 — dokumentation: ARKITEKTUR.md:s exempelsträng för formatSek är inte den koden ger
**Vad gick fel:** `ARKITEKTUR.md` rad 976 anger `formatSek`-utdatan som
`"1 234,50 kr"` med vanliga mellanslag (U+0020, verifierat med `od -c`), medan
`formatSek(123450)` på den här maskinen ger kodpunkterna
`U+0031 U+00A0 U+0032 U+0033 U+0034 U+002C U+0035 U+0030 U+00A0 U+006B U+0072`,
alltså hårt blanksteg på båda platserna — `formatSek(123450) === '1 234,50 kr'`
är `false`.
**Varför:** Byggaren upptäckte skillnaden, skrev testerna mot den verkliga
utdatan och dokumenterade den i `tests/money.test.js` rad 143–144, men lämnade
det bindande dokumentet oförändrat, trots regeln i `CLAUDE.md` att
`ARKITEKTUR.md` ska ändras först och byggas sedan. Paket 6 läser rad 976 för att
bygga gränssnittet och jämför då mot en sträng som aldrig uppstår. Tredje gången
`ARKITEKTUR.md` innehåller ett påstående om koden som koden inte uppfyller
(2026-08-23 två facit i samma fil, 2026-08-23 beskriver kod som inte längre ser
ut så).
**Regel framåt:** Hittar byggaren en skillnad mellan `ARKITEKTUR.md` och det som
koden faktiskt producerar ska paketet lämnas tillbaka till arkitekten innan det
redovisas som klart — skillnaden får aldrig bara noteras i en testkommentar.
Varje exempelsträng i `ARKITEKTUR.md` som en funktion ska producera skrivs med
kodpunkterna utskrivna så snart den innehåller andra blanktecken än U+0020,
`"1\u00a0234,50\u00a0kr"`, och verifieras med en körning av funktionen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-02 — kostnad: ett interval utanför tabellen ger tyst NaN i stället för fel
**Vad gick fel:** `yearlyOre({ …, interval: 'weekly' })` i `src/core/cost.js`
rad 20 returnerar `NaN`, och `totalYearlyOre([giltigPost, weeklyPost])`
returnerar `NaN` utan att kasta; `monthlyOre` och `totalMonthlyOre` för samma
post kastar `RangeError: divideRoundHalfUp kräver ett heltal som täljare.`, ett
meddelande som pekar ut fel orsak. Kedjan vidare är körd:
`formatSek(totalYearlyOre(entries))` ger strängen `"NaN kr"`, alltså engelsk
felutdata rakt in i gränssnittet som paket 6 bygger. Inget testfall i
`tests/cost.test.js` skickar in ett interval utanför tabellen.
**Varför:** `PAYMENTS_PER_YEAR[entry.interval]` är ett ovaliderat uppslag: en
nyckel som saknas ger `undefined`, och `heltal * undefined` ger `NaN` i stället
för att kasta. `sekToOre` i samma paket har uttryckligen en spärr med
motiveringen "i stället för att föras vidare som ett skadat ören-tal"
(`src/core/money.js` rad 9–14), men `cost.js` för sedan vidare precis ett sådant
skadat tal. `cost.js` kontrollerar ingen indata alls: `yearlyOre({ amountSek:
-100, interval: 'monthly' })` ger `-120000` och `totalYearlyOre('abc')` itererar
över strängens tecken.
**Regel framåt:** Ett uppslag i en tabell med ett ovaliderat värde som nyckel ska
alltid ha en explicit spärr före multiplikationen: `yearlyOre` ska kasta
`RangeError` när `Object.hasOwn(PAYMENTS_PER_YEAR, entry.interval)` är `false`,
med ett meddelande som namnger `interval` och inte täljaren. Varje funktion i
`src/core/` som tar emot ett `Entry` ska ha testfall med `interval` utanför
tabellen, `interval: undefined` och negativt `amountSek`, och ingen exporterad
funktion i `src/core/` får returnera `NaN` för någon indata — den ska kasta i
stället.

### 2026-09-02 — test: kopplingen mellan INTERVALS och PAYMENTS_PER_YEAR skyddas inte av något test
**Vad gick fel:** `tests/cost.test.js` innehåller noll referenser till
`INTERVALS` (`grep -c 'INTERVALS' tests/cost.test.js` ger `0`). Läggs `'weekly'`
till i `INTERVALS` i `src/core/entry.js` rad 10 faller fyra tester, och alla fyra
ligger i `tests/entry.test.js` (rad 39, 70, 441, 518) — inget test i paket 3
faller. `validateEntryDraft` godkänner då posten (`ok: true`) medan `yearlyOre`
för samma post ger `NaN`.
**Varför:** De två konstanterna beskriver samma domän men bor i var sin modul,
och `PAYMENTS_PER_YEAR` fick sin ägarkommentar utan att någon kontroll knyter
nycklarna till `INTERVALS`. De fyra tester som faller är just de tester en
byggare uppdaterar som en del av att lägga till ett intervall; när de är
uppdaterade är hålet i `cost.js` helt otäckt.
**Regel framåt:** När två konstanter i `src/core/` måste beskriva samma domän
ska den beroende modulens testfil importera båda och asserta att de stämmer:
`tests/cost.test.js` ska innehålla
`assert.deepEqual(Object.keys(PAYMENTS_PER_YEAR).sort(), [...INTERVALS].sort())`,
och samma mönster ska finnas för `MONTHS_PER_PERIOD` i `tests/schedule.test.js`
i paket 7. Ett sådant test räknas inte som skrivet förrän mutationen "lägg till
ett värde i den ena listan" har fällt just det testet.

### 2026-09-02 — money: formatSek har ingen ingångsspärr och visar NaN och ∞ för användaren
**Vad gick fel:** `formatSek(NaN)` ger `"NaN kr"`, `formatSek('abc')` ger
`"NaN kr"`, `formatSek(Infinity)` ger `"∞ kr"` och `formatSek(1e300)` ger en
sträng på 313 tecken, medan `formatSek(1n)` och `formatSek(Symbol('x'))` kastar
`TypeError` i stället för det `RangeError` modulens övriga exporter använder.
Inget testfall i `tests/money.test.js` skickar in något annat än ett giltigt
antal öre till `formatSek` eller `oreToSek`.
**Varför:** `sekToOre` och `divideRoundHalfUp` fick var sin uttryckliga
ingångsspärr i samma paket, men `formatSek` och `oreToSek` fick ingen — de
räknades som "bara visning". Just visningsfunktionen är dock den sista som körs
före användaren, så ett skadat tal som slinker igenom någon annanstans blir
synlig engelsk text i ett gränssnitt där all text ska vara svensk.
**Regel framåt:** Ge varje exporterad funktion i en modul samma ingångskontroll
och samma feltyp — kastar en funktion i modulen `RangeError` för icke-finit
indata ska alla göra det. `formatSek` och `oreToSek` ska kasta `RangeError` när
`Number.isInteger(ore)` är `false`, och `tests/money.test.js` ska ha testfall med
`NaN`, `Infinity`, `-Infinity`, en sträng, `null`, `1n` och `Symbol('x')` för
varje exporterad funktion — inte bara för dem som råkade få en spärr först.

### 2026-09-02 — test: summaspärren efter varje addition överlever mutation
**Vad gick fel:** Flyttas `if (!Number.isSafeInteger(sum))` i `src/core/cost.js`
rad 86–88 ut ur `for`-loopen så att bara slutsumman prövas ger `npm test`
fortfarande `tests 118, pass 118, fail 0` och exit 0, trots att `ARKITEKTUR.md`
rad 1245 skriver "efter **varje** addition" som bindande och rad 980–990 kräver
mutationsprövning av varje delvillkor; placeringen ändrar ändå svaret:
`totalYearlyOre([4e13 år, 4e13 år, 4e13 år, post med interval 'weekly'])` ger
`totalYearlyOre kräver att summan är ett säkert heltal.` med villkoret i loopen
och `yearlyOre kräver ett känt interval, fick "weekly".` med det utanför.
**Varför:** Kodkommentaren på rad 84–85 motiverar placeringen med att "en summa
som lämnar det säkra området avrundas tyst och kan inte upptäckas i efterhand",
och den motiveringen är falsk. Alla årsbelopp är minst 0, så delsummorna växer
monotont: överskrider en delsumma området gör slutsumman det också, och den
utflyttade spärren fångar samma lista — testet "totalYearlyOre kastar RangeError
när summan lämnar det säkra heltalsområdet" passerade i mutationskörningen. Den
verkliga skillnaden är vilket felmeddelande som vinner när både en delsumma och
en senare post är trasiga, och den skillnaden stod aldrig skriven, så inget test
kunde härledas ur motiveringen. Tredje gången ett delvillkor lämnas oskyddat av
något test (2026-08-23 fältantalskontrollen i `isEntry`, 2026-08-24
`typeof value.amountSek !== 'number'`).
**Regel framåt:** Skriv motiveringen till ett villkors *placering* som det
indatafall där placeringen ändrar svaret, och gör det fallet till ett testfall i
samma paket. För en spärr inuti en loop betyder det en lista där både
loopvillkoret och ett senare element är trasiga, med det förväntade meddelandet
utskrivet. Överlever villkoret ändå mutationen ska det flyttas ut eller tas bort
— en kommentar som säger "annars kan det inte upptäckas i efterhand" räknas inte
som skydd förrän en körning visat att det faktiskt inte upptäcks.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-02 — dokumentation: totalYearlyOre-tabellen numrerar spärrarna i en ordning koden inte följer
**Vad gick fel:** `ARKITEKTUR.md` rad 1198 slår fast "Ingångsspärrar i `cost.js`
— bindande, första träff vinner", och `totalYearlyOre`-tabellen på rad 1241–1245
numrerar "varje post prövas av `yearlyOre`-kedjan" som 2 och
`!Number.isSafeInteger(sum)` som 3, men koden varvar dem: för
`totalYearlyOre([4e13 år, 4e13 år, 4e13 år, post med interval 'weekly'])` ger
tabellens ordning `yearlyOre kräver ett känt interval, fick "weekly".` medan
körningen ger `totalYearlyOre kräver att summan är ett säkert heltal.`
**Varför:** Rad 3 i tabellen bär själv undantaget ("efter **varje** addition"),
vilket upphäver den numrering raden står i — samma tabell har alltså två svar på
frågan "vilken spärr vinner". `yearlyOre`-tabellen strax ovanför är en verklig
sekventiell kedja i en funktion, där numreringen stämmer, och
`totalYearlyOre`-tabellen skrevs i samma form utan att formen passade: där är
postprövningen och summaprövningen inte två steg efter varandra utan varvade.
**Regel framåt:** En numrerad "första träff vinner"-tabell får bara beskriva
villkor som körs sekventiellt i en enda kedja. Prövas villkoren varvat i en loop
ska tabellen ersättas av loopens ordning skriven som pseudokod, följd av ett
utskrivet exempel på en indata där två villkor är sanna samtidigt och det
vinnande meddelandet angivet. Kontrollera efter varje tabelltillägg genom att
konstruera en indata som gör två rader sanna och köra den.

### 2026-09-02 — dokumentation: "tom lista ger 0 för samtliga fyra funktioner" motsägs av koden
**Vad gick fel:** `ARKITEKTUR.md` rad 672 påstår "Tom lista ger `0` för samtliga
fyra funktioner, aldrig fel och aldrig `NaN`", men `yearlyOre([])` och
`monthlyOre([])` kastar `RangeError: yearlyOre kräver ett känt interval, fick
"undefined".`; bara `totalYearlyOre([])` och `totalMonthlyOre([])` ger `0`. Det
nya avsnittet på rad 1252, skrivet i samma paket, säger rätt sak ("Tom lista ger
fortfarande `0` från både `totalYearlyOre` och `totalMonthlyOre`"), så filen har
två svar på samma fråga.
**Varför:** Paketet skrev in det korrekta påståendet i `cost.js`-blocket men läste
inte om normaliseringsavsnittet som säger emot det, trots att just det stycket
ändrades i samma paket — kodblocket direkt ovanför rad 672 skrevs om i samma
ändring. Regeln från 2026-08-23 ("kör varje värde i facittabellen mot båda
tabellerna och kräv samma svar") tillämpades på beloppskedjan men inte på det nya
avsnittet.
**Regel framåt:** När ett påstående om en funktions beteende skrivs in på ett nytt
ställe i `ARKITEKTUR.md` ska funktionsnamnet först sökas i hela filen, och varje
träff antingen strykas eller skrivas om så att den ger samma svar. Ett påstående
som räknar upp "samtliga N funktioner" ska namnge dem, och varje namngiven
funktion ska köras med det påstådda argumentet innan meningen skrivs.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-02 — arkitektur: den utvidgade ägarregeln för tal bryts av kod som redan fanns
**Vad gick fel:** `ARKITEKTUR.md` rad 121–131 utvidgades i det här paketet till
"Ett tal som står på mer än ett ställe *i samma roll* ska ha en namngiven ägande
konstant och läsas därifrån", men `100` i rollen "öre per krona" står handskrivet
i `src/core/entry.js` på rad 168 (två gånger), rad 247 (två gånger) och rad 257,
medan `ORE_PER_SEK` i `src/core/money.js` rad 9 är den namngivna ägaren — och
samma dokument förbjuder på rad 1048 den import regeln kräver ("`entry.js`
importerar den inte").
**Varför:** Regeln utvidgades för att motivera `MONTHS_PER_YEAR` i `cost.js` och
prövades bara mot det tal utvidgningen handlade om. Ingen sökning gjordes efter
andra tal som redan står i samma roll på flera ställen, och kravet stämdes inte
av mot filens egna importbeslut. En bindande regel som den befintliga koden
bryter mot är verkningslös: nästa granskare kan inte avgöra om ett handskrivet
tal är ett fel eller ett accepterat undantag.
**Regel framåt:** När en regel i `ARKITEKTUR.md` utvidgas ska den köras mot hela
`src/core/` innan paketet lämnas vidare: sök upp varje förekomst regeln nu
träffar och skriv in var och en antingen som ett fel att laga i beslutsloggen
eller som ett namngivet undantag i regeltexten med skälet utskrivet. Kontrollera
i samma svep att ingen annan mening i filen förbjuder det regeln kräver — här att
`ORE_PER_SEK` inte kan läsas från `entry.js` så länge rad 1048 står kvar.

### 2026-09-02 — datamodell: cost.js har en egen, svagare kopia av "är detta ett objekt"
**Vad gick fel:** `yearlyOre` i `src/core/cost.js` rad 42 prövar
`entry === null || typeof entry !== 'object'`, vilket släpper igenom en array och
ett `Date`: med `arr = []` och de sex fälten påsatta ger `yearlyOre(arr)` `120000`
och `monthlyOre(arr)` `10000`, medan `isEntry(arr)` i `src/core/entry.js`
returnerar `false` för exakt samma värde — `entry.js` rad 310–312 äger begreppet
med `isPlainObject`, som också har `!Array.isArray(value)`.
**Varför:** Villkoret skrevs för hand i `cost.js` och skrevs sedan av ordagrant in
i facittabellen i `ARKITEKTUR.md` rad 1207, så den svagare kopian blev bindande.
`isPlainObject` är inte exporterad från `entry.js`, så den var inte tillgänglig,
och ingen kontrollerade om begreppet redan hade en ägare — det är precis den
situation ägarregeln under "Mappstruktur" finns för. Testet "varje postfunktion
kastar RangeError för något som inte är ett objekt" använder `null`, `undefined`,
`'abc'`, `42`, `true`, `Symbol('x')` och `100n` men aldrig en array, så
avvikelsen syns inte.
**Regel framåt:** Innan ett typvillkor skrivs för hand i en ny modul: sök i
`src/core/` efter en befintlig funktion som avgör samma sak, och exportera och
importera den i stället för att skriva en andra kopia. Här ska `isPlainObject`
exporteras från `entry.js` och anropas av `yearlyOre`. Varje test som prövar "är
detta ett objekt" ska ha `[]`, `[1]` och `new Date()` bland sina fall, inte bara
primitiver och `null`.

### 2026-09-02 — dokumentation: ARKITEKTUR.md pekar ut en kvarvarande uppgift i paket 3 som redan är utförd
**Vad gick fel:** `ARKITEKTUR.md` rad 1856–1859 säger "**Kvar i paket 3:** de
kommentarer i checkAmountSek som citerar uttrycket med siffran (v * 100 och
Math.round(v * 100) / 100) ska skrivas om till ORE_PER_SEK", men byggaren har
redan skrivit om dem: `grep -n '\b100\b' src/core/entry.js` ger noll träffar, och
kommentarerna på rad 245, 258 och 259 lyder numera `v * ORE_PER_SEK` respektive
`Math.round(v * ORE_PER_SEK) / ORE_PER_SEK`. Samma fil säger på rad 160
`**Åtgärdat i paket 3**` om de fem literalerna, så dokumentet ger två besked om
läget i samma fil: en punkt är avklarad och en punkt är kvar, fast båda är gjorda.
**Varför:** Beslutsloggen delar varje beslut i "Utfört i paket 3" och "Kvar i
paket 3", och den uppdelningen skrevs när beslutet fattades, inte när byggaren
lämnade tillbaka paketet. "Kvar"-raden är ett påstående om hur koden ser ut i dag
och blir falsk i samma stund som byggaren utför den, men ingenting i arbetsgången
tvingar fram en omläsning av just den raden — byggaren rättade koden och
arkitekten uppdaterade bara de avsnitt som rörde nya beslut. Fjärde gången
`ARKITEKTUR.md` innehåller ett påstående om koden som koden inte uppfyller
(2026-08-23 två facit i samma fil, 2026-08-23 beskriver kod som inte längre ser ut
så, 2026-09-02 exempelsträngen för `formatSek`).
**Regel framåt:** En rad i beslutsloggen som börjar `**Kvar i paket N:**` är en
öppen uppgift och får inte stå kvar när paket N lämnas vidare. Innan paketet
redovisas som klart: kör `grep -n "Kvar i paket N" ARKITEKTUR.md`, och för varje
träff antingen kör det kommando som visar att uppgiften kvarstår och klistra in
utdatan, eller skriv om raden till `**Utfört i paket N:**` med det som faktiskt
gjordes. En uppgift som flyttas till ett senare paket skrivs om till
`**Kvar i paket M:**` med M > N.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-02 — money: -0 tar sig genom alla tre spärrarna och blir "−0,00 kr" för användaren
**Vad gick fel:** `formatSek(-0)` ger kodpunkterna `U+2212 U+0030 U+002C U+0030
U+0030 U+00A0 U+006B U+0072`, alltså minustecknet före noll kronor i ett svenskt
gränssnitt, och `oreToSek(-0)` ger `-0`, `sekToOre(-0)`, `sekToOre(-0.001)`,
`sekToOre(-0.004)` och `sekToOre(-1e-9)` ger alla `-0`, och
`canonicalAmountSek(-0)` i `entry.js` ger `-0`. `cost.js` avvisar samma värde med
`yearlyOre kräver ett belopp som inte är negativt.` — de två modulerna i samma
kärna ger alltså olika svar för `-0`. Inget testfall i `tests/money.test.js`
skickar in `-0` till någon exporterad funktion (`grep -n -- '-0\b' ` ger en enda
träff, `oreToSek(-1) === -0.01`).
**Varför:** Alla tre spärrarna i `money.js` är byggda på `Number`-predikat som
säger `true` för `-0`: `Number.isFinite(-0)`, `Number.isInteger(-0)` och
`Number.isSafeInteger(-0)` är alla sanna, och `Math.round(-0.001)` ger `-0` i
stället för `0`. `cost.js` löste samma sak med `Object.is(amountOre, -0)`, och
`ARKITEKTUR.md` skriver där uttryckligen att spärren finns för att `formatSek`
annars visar `-0,00 kr` — men slutsatsen drogs bara för `yearlyOre`, inte för
visningsmodulen som faktiskt producerar strängen. Rättningen 2026-09-02 (`money:
formatSek har ingen ingångsspärr`) gav `formatSek` och `oreToSek` en spärr mot
`NaN`, `Infinity` och fel typ, och listan över testvärden i den lärdomen räknade
upp `NaN`, `Infinity`, `-Infinity`, sträng, `null`, `1n` och `Symbol('x')` — men
inte `-0`, så hålet överlevde en spärr som skrevs just för att täppa till det.
**Regel framåt:** `-0` ska stå i testlistan för varje exporterad funktion i
`src/core/` som tar eller returnerar ett tal, tillsammans med `NaN`, `Infinity`,
`-Infinity`, sträng, `null`, `1n` och `Symbol('x')`. Ett `Number.is*`-predikat
räknas aldrig som en spärr mot `-0`: skriv `Object.is(v, -0)` explicit, precis som
`yearlyOre` gör. Ingen exporterad funktion i `src/core/` får returnera `-0` —
normalisera med `v === 0 ? 0 : v` eller kasta `RangeError`. Asserta `-0` med
`assert.equal(Object.is(resultat, -0), false)`, aldrig med `assert.equal(resultat,
0)`, som är sant för `-0`.

### 2026-09-02 — lagring: två överlappande saveEntries delar samma .tmp-namn och förstör datafilen
**Vad gick fel:** Två `saveEntries`-anrop som överlappar i tid skriver båda till
samma `entries.json.tmp` (`src/server/storage.js` rad 74, `filePath + TEMP_SUFFIX`),
så innehållet blandas: `Promise.allSettled([saveEntries(3000 poster), saveEntries(1500 poster)])`
körd 60 gånger gav 44 gånger en datafil som `loadEntries` därefter avvisar med
`Datafilen är skadad och kunde inte läsas: <sökväg>` och 14 gånger ett
ohanterat `ENOENT: … rename` från det andra anropet — bara 16 av 60 omgångar gav
en läsbar fil, och i samtliga 16 hade det ena anropets poster tyst försvunnit.
I den minimala körningen fanns två sparade poster på disk före omgången och
noll läsbara efter, medan **båda** `saveEntries` returnerade `fulfilled` — appen
rapporterade alltså lyckad sparning samtidigt som användarens fil blev obrukbar.
**Varför:** Temporärfilens namn härleds ur måldatafilens namn och är därför
detsamma för varje samtidigt anrop, och `saveEntries` har varken lås eller kö.
`fs.writeFile` är inte atomär: två parallella `writeFile` mot samma sökväg
varvar sina block, och `fs.rename` byter sedan ut den riktiga filen mot det
blandade resultatet. Atomiciteten skrevs som "skriv till `.tmp`, byt med
`rename`" i `ARKITEKTUR.md` under "Lagring", vilket skyddar mot ett avbrott i
*en* skrivning men inte mot *två* skrivningar — det andra fallet stod aldrig
skrivet och fick därför inget testfall. Paket 5 gör en `POST` per klick, så två
snabba klick på Spara räcker för att nå det.
**Regel framåt:** En temporärfil får aldrig ha ett namn som två samtidiga anrop
kan välja likadant: bygg namnet med ett unikt inslag per anrop
(`${filePath}.${process.pid}.${randomUUID()}.tmp`) och ta bort den i ett
`finally` om `rename` inte hann köras. Serialisera dessutom skrivningarna i
`storage.js` med en modullokal löfteskedja, så att anrop nummer två börjar först
när anrop nummer ett är klart. Testfallet är obligatoriskt:
`await Promise.allSettled([saveEntries(a), saveEntries(b)])` följt av
`loadEntries()`, kört minst 20 omgångar, ska ge en läsbar fil som är exakt `a`
eller exakt `b` — aldrig ett fel och aldrig en blandning.

### 2026-09-02 — lagring: saveEntries kastar råa engelska OS-fel i stället för StorageError
**Vad gick fel:** `saveEntries` (`src/server/storage.js` rad 72–86) har ingen
`try`/`catch`, så varje fel från `fs.mkdir`, `fs.writeFile` och `fs.rename` går
rakt ut till anroparen som ett vanligt `Error`. Körda fall:
en datafil som någon annan har öppen för läsning ger
`EPERM: operation not permitted, rename 'C:\…\entries.json.tmp' -> 'C:\…\entries.json'`
med `instanceof StorageError === false`; en skrivskyddad datafil (`chmod 0o444`)
ger samma `EPERM`; en katalog på `.tmp`-namnets plats ger
`EISDIR: illegal operation on a directory, open 'C:\…\entries.json.tmp'`.
`ARKITEKTUR.md` under "Lagring" säger `StorageError kastas — den fångas i api.js,
som svarar 500 med { "error": "<meddelandet>" }`, och `storage.js` rad 10–11 säger
själv `.message är alltid svensk text: den skickas rakt ut till användaren`.
Meddelandet ovan är engelskt och innehåller användarens fulla hemkatalogsökväg,
vilket bryter mot `CLAUDE.md`:s regel "All text mot användaren ska vara på
svenska". Efter det misslyckade `rename` ligger dessutom `entries.json.tmp` kvar
med användarens nya data (körd: `filer kvar: ["entries.json","entries.json.tmp"]`),
utan att någon kod någonsin tar bort eller läser den.
**Varför:** Feltabellen i `ARKITEKTUR.md` heter "Beteende vid **läsning**" och
räknar bara upp läsvägens fall, så skrivvägens fel fick aldrig någon rad — och
det som inte står i tabellen blev inte byggt. `loadEntries` fick sin `catch` från
tabellens sista rad ("Läsfel från operativsystemet"), medan `saveEntries` inte
hade någon motsvarande rad att bygga efter. Att `EPERM` vid `rename` är det
normala Windows-utfallet när filen är öppen i en annan process (virusskydd,
OneDrive, en editor, eller appens egen samtidiga `GET /api/entries`) syntes inte,
eftersom inget testfall håller filen öppen under en skrivning.
**Regel framåt:** Varje funktion som rör disken ska omsluta *alla* sina
`node:fs`-anrop i `try`/`catch` och kasta `StorageError` med svensk text och
`cause` satt till originalfelet — samma krav som redan gäller `loadEntries`.
`ARKITEKTUR.md` ska få en tabell "Beteende vid skrivning" med en rad per
felsituation (`mkdir` misslyckas, `writeFile` misslyckas, `rename` misslyckas)
och den svenska strängen utskriven, innan koden skrivs. Ett kvarliggande `.tmp`
ska tas bort i ett `finally`. Testfallen är obligatoriska och ska köras med
filen öppen via `await fs.open(filePath, 'r')`, med `fs.chmod(filePath, 0o444)`
och med en katalog på `.tmp`-namnets plats; varje fall ska asserta
`error instanceof StorageError` och att `error.message` inte innehåller
`operation not permitted`.

### 2026-09-02 — lagring: saveEntries validerar ingenting och kan skriva en fil appen vägrar läsa
**Vad gick fel:** `isEntry` sitter bara på läsvägen; `saveEntries` skriver vad
som helst till disk. Körda fall, alla med `saveEntries: ok` och därefter ett
kastande `loadEntries`: en post med ett okänt fält (`income`) och en post med
`amountSek: '199'` ger båda
`Datafilen innehåller en ogiltig post: <sökväg>`; `saveEntries({a: 1})`,
`saveEntries('abc')` och `saveEntries(null)` skriver
`{ "version": 1, "entries": { "a": 1 } }`, `… "entries": "abc" }` respektive
`… "entries": null }` och ger sedan `Datafilen har fel innehåll: <sökväg>`;
`saveEntries(undefined)` skriver `{ "version": 1 }` — nyckeln `entries`
försvinner helt. I samtliga fall har den tidigare, giltiga filen redan bytts ut
av `rename`, så användarens poster är oåtkomliga och appen ger samma fel vid
varje start. `saveEntries([cirkulär post])` och `saveEntries([{…, amountSek: 1n}])`
kastar dessutom `TypeError: Converting circular structure to JSON` respektive
`TypeError: Do not know how to serialize a BigInt` i stället för `StorageError`.
**Varför:** `ARKITEKTUR.md` skriver ut `isEntry` som domare på läsvägen ("Raden
om 'en ogiltig post' avgörs av `isEntry`") men säger ingenting om skrivvägen, och
signaturen `saveEntries(entries: Entry[])` lästes som en garanti i stället för
som ett krav som måste kontrolleras. Det är samma grundorsak som lärdomen
2026-08-18 om `createEntry` och det injicerade id:t: ett värde som kommer utifrån
antas uppfylla modulens egen typvakt utan att någon frågar den. Invarianten
"allt som `saveEntries` skriver kan `loadEntries` läsa tillbaka" fanns aldrig
skriven, och testfilen skickar bara giltiga poster till `saveEntries`.
**Regel framåt:** En funktion som skriver över användarens enda datafil ska
kontrollera hela sin indata *innan* något rör disken och kasta `StorageError`
med svensk text om något är fel — `saveEntries` ska avvisa allt som inte är en
array och varje element som `isEntry` säger `false` om, före `fs.mkdir`. Den
kontrollen ska ha ett invarianttest: för varje ogiltig indata gäller att
`saveEntries` kastar `StorageError` **och** att filen på disk är byte-identisk
med hur den såg ut före anropet. Testlistan ska innehålla `undefined`, `null`,
`'abc'`, `{a: 1}`, `[giltigPost, undefined]`, en post med okänt fält, en post med
fel typ, en cirkulär post och en post med `BigInt`.

### 2026-09-02 — test: atomicitetstestet avbryter aldrig en skrivning och bevisar ingenting
**Vad gick fel:** Testet `en avbruten skrivning lämnar den befintliga filen
oförändrad` (`tests/storage.test.js` rad 395–412) anropar aldrig `saveEntries`
under den påstådda avbrutna skrivningen — det skriver själv `entries.json.tmp`
med `fs.writeFile` på rad 403 och kontrollerar sedan på rad 405–406 att
`entries.json` är oförändrad, fast ingenting har rört `entries.json` mellan rad
398 och 405. Byts hela atomiciteten ut mot `await fs.writeFile(filePath, text,
'utf8')` (ingen `.tmp`, inget `rename`) passerar rad 405 och 406 ändå; det enda
som faller är rad 410, `assert.equal(await exists(filePath + '.tmp'), false)`,
och den faller bara för att testets egen handskrivna `.tmp` inte längre
konsumeras: `AssertionError … true !== false at tests\storage.test.js:410:12`.
`src/server/storage.js` rad 80–83 åberopar just detta test som bevis: "Körd
kontroll i tests/storage.test.js: en halv .tmp-fil lämnar entries.json
oförändrad och läsbar."
**Varför:** Kravet i `ARKITEKTUR.md` under "Lagring" — "Ett avbrott mitt i
skrivningen får inte kunna lämna en halv fil" — handlar om att processen dör
mellan `writeFile` och `rename`, alltså om ett tillstånd som bara uppstår om
`saveEntries` verkligen avbryts. Testet simulerade i stället *resultatet* av ett
avbrott genom att skapa filen för hand, och då blev assertionen sann av sig
själv oavsett hur `saveEntries` är skriven. Samma grundorsak som lärdomen
2026-08-23 om fältantalskontrollen i `isEntry`: en testkommentar namnger vilken
egenskap som fångas utan att mutationen har visat att just den assertionen
fångar den.
**Regel framåt:** Ett test som påstår sig pröva ett avbrott ska avbryta på
riktigt: starta skrivningen i en barnprocess (`fork`), döda den med
`child.kill('SIGKILL')` medan `.tmp` växer, och asserta därefter att
`entries.json` är byte-identisk med före och att `loadEntries()` ger samma lista.
Innan ett sådant test räknas som skrivet ska mutationen "ersätt `writeFile` till
`.tmp` + `rename` med en direkt `writeFile` till datafilen" fällas av en
assertion som ligger i just det testet och namnger avbrottet — inte av en
sidoeffekt på en annan rad. En kodkommentar i `src/` får inte åberopa ett test
som bevis förrän den mutationen har körts och visat exit 1 på rätt rad.

### 2026-09-04 — test: SIGKILL-testet dödar barnet innan skrivningen har börjat
**Vad gick fel:** `ARKITEKTUR.md` rad 1274–1277 gör mutationen "ersätt `writeFile`
till temporärfilen plus `rename` med `await fs.writeFile(filePath, text, 'utf8')`"
bindande och kräver att *punkt 4 i SIGKILL-testet* är det fallerande anropet, men
med mutationen på plats ger körningen `✔ en skrivning som dödas med SIGKILL lämnar
antingen den gamla eller den nya listan (1709.2165ms)` — testet passerar, och exit
1 kommer bara från två andra tester (`✖ rad 6: rename som misslyckas ...` och
`✖ ett misslyckat anrop blockerar inte nästa`). Orsaken är mätt: barnprocessen
börjar skriva först efter cirka 45 ms (validering av 20 000 poster plus
`JSON.stringify` till 3 MB), medan `await sleep(i)` på rad 768 i
`tests/storage.test.js` bara går `i = 0 … 19` ms. Utfallsraden i den ostörda
körningen är `SIGKILL-fördelning: gamla listan 20, barnets lista 0` — grenen
`assert.deepEqual(after, childList)` på rad 780–783 kördes noll gånger. Med
mutationen och ett dödande vid 48–51 ms i stället, 20 omgångar, blev utfallet
`3 × Datafilen är skadad och kunde inte läsas: <sökväg>` och `1 × 0 poster` (tom
fil, tyst dataförlust) — mutationen *är* alltså upptäckbar, men inte i det
tidsfönster testet använder.
**Varför:** Fönstret `i = 0 … 19` skrevs in i `ARKITEKTUR.md` rad 1264 som ett
bindande tal utan att någon mätte när skrivningen faktiskt börjar. Punkt 7 i samma
avsnitt fångar bara den ena snedfördelningen ("gav alla omgångar barnets lista")
och säger ingenting om det omvända, som är precis det som inträffade. Byggaren
läste `exit 1` som ett godkänt utfall utan att kontrollera *vilket* test som föll,
trots att punkt 6 kräver att det namngivna testet faller. Andra gången
atomicitetstestet inte bevisar det det påstår (2026-09-02, atomicitetstestet
avbryter aldrig en skrivning).
**Regel framåt:** Ett tidsfönster i ett avbrottstest ska härledas ur en mätning,
inte skrivas som ett tal: mät först hur många millisekunder barnet behöver från
`process.send('startar')` till dess att `entries.json` ändras, och lägg
dödandetiderna så att fönstret spänner över mätvärdet från klart under till klart
över. Ett mutationsresultat räknas inte som godkänt förrän namnet på det
fallerande testet har jämförts med det test dokumentet pekar ut — klistra in
raden som börjar med kryss. Är den påbjudna assertionsgrenen aldrig körd (här:
noll omgångar med barnets lista) ska testet räknas som fallerat, och båda utfallen
ska räknas i en assertion, inte bara i en `console.log`.

### 2026-09-04 — dokumentation: "Kvar i paket 3" står kvar i ARKITEKTUR.md och är fortfarande falsk
**Vad gick fel:** `ARKITEKTUR.md` rad 2249 säger fortfarande "**Kvar i paket 3:**
de kommentarer i `checkAmountSek` som citerar uttrycket med siffran (`v * 100` och
`Math.round(v * 100) / 100`) ska skrivas om till `ORE_PER_SEK`", men uppgiften är
utförd: `grep -n '\b100\b' src/core/entry.js` ger noll träffar (exit 1), och
kommentarerna på rad 249 och 262–263 lyder `v * ORE_PER_SEK` respektive
`Math.round(v * ORE_PER_SEK) / ORE_PER_SEK`. Raden är oförändrad i commit
`af59b83` — paket 4 lämnades vidare med en öppen uppgift i beslutsloggen som inte
är öppen.
**Varför:** Lärdomen 2026-09-02 om exakt den här raden formulerade sin regel som
en kontroll byggaren gör "innan paket N lämnas vidare", och paket 3 var redan
lämnat när lärdomen skrevs. Ingen agent äger därmed en `**Kvar i paket N:**`-rad
för ett paket som redan är avslutat, och kontrollen `grep -n "Kvar i paket N"`
kördes i paket 4 bara mot `N = 4` (noll träffar) — inte mot filen som helhet.
Femte gången `ARKITEKTUR.md` innehåller ett påstående om koden som koden inte
uppfyller.
**Regel framåt:** Kör `grep -n "Kvar i paket" ARKITEKTUR.md` utan siffra innan
varje paket lämnas vidare, inte `grep -n "Kvar i paket N"`. För varje träff med
ett nummer som är lägre än eller lika med det pågående paketet: kör kommandot som
visar om uppgiften kvarstår och klistra in utdatan, eller skriv om raden till
`**Utfört i paket N:**`. En rad som pekar på ett redan avslutat paket är alltid
ett fel och rättas av den agent som hittar den, oavsett vilket paket som pågår.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-04 — test: två konstruktioner i storage.js körs aldrig och överlever mutation
**Vad gick fel:** Två delvillkor i `src/server/storage.js` kan inte nås av någon
indata. (1) `catch (error) { throw asStorageError(error); }` på rad 141–143: byts
`try { await work; } catch … }` mot enbart `await work;` ger `npm test`
`tests 170, pass 170, fail 0` och exit 0; instrumenteras grenen med en utskrift
som bara körs när `error` *inte* redan är en `StorageError` skrivs den noll gånger
under hela sviten. (2) Den andra handlern i `writeQueue.then(() => writeToDisk(…),
() => writeToDisk(…))` på rad 133–136: tas den bort ger `npm test` `pass 170,
fail 0` och exit 0, och instrumenterad med en `console.log` först i handlern ger
`grep -c` värdet `0` över hela sviten — `writeQueue` tilldelas alltid
`work.then(() => undefined, () => undefined)` på rad 137 och kan därför aldrig
vara ett avvisat löfte. Testet `ett misslyckat anrop blockerar inte nästa`, som
`ARKITEKTUR.md` rad 1100–1102 motiverar handlern med, passerar utan den.
**Varför:** Båda konstruktionerna försvarar mot ett fel som en annan rad i samma
funktion redan har omöjliggjort: `writeToDisk` lindar varje `node:fs`-anrop och
sväljer sitt eget städningsfel, så den kan bara avvisa med `StorageError`, och
neutraliseringsraden 137 gör kedjan omöjlig att avvisa. Mutationskravet i
`ARKITEKTUR.md` rad 1340–1345 räknar upp "rad 1–7, det unika temporärnamnet,
löfteskedjan och `finally`-städningen" men inte de två felhanterarna, så de kördes
aldrig. Fjärde gången ett delvillkor visar sig oskyddat av något test (2026-08-23
fältantalskontrollen, 2026-08-24 `typeof value.amountSek !== 'number'`, 2026-09-02
summaspärren i loopen).
**Regel framåt:** Mutationslistan ska genereras ur filen, inte ur dokumentet:
räkna upp varje `if`, varje `catch` och varje andra argument till `.then` i den
ändrade filen och pröva dem en och en. En felhanterare som överlever mutation
prövas därefter med instrumentering — lägg en `console.log` först i grenen och kör
hela sviten. Skrivs raden noll gånger ska den tas bort, eftersom en gren som ingen
indata når inte är ett skydd utan en osann uppgift om vad koden hanterar.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-04 — lagring: en pågående loadEntries får saveEntries att misslyckas med EPERM
**Vad gick fel:** `ARKITEKTUR.md` rad 1110–1111 slår fast "**`loadEntries` köas
inte.** `rename` byter filen i ett enda steg, så en läsning ser antingen hela den
gamla eller hela den nya filen", men på den här maskinen misslyckas *skrivningen*
när en läsning pågår. Körd: en datafil på 37 577 818 byte (200 000 poster),
`const load = loadEntries(); const save = saveEntries(liten);` följt av
`Promise.allSettled`, 25 omgångar — resultatet blev `saveEntries lyckades 0,
avvisade 25`, samtliga med `StorageError: Datafilen kunde inte sparas: den nya
filen gick inte att byta in: <sökväg> / cause=EPERM`. Kön i `storage.js`
serialiserar bara skrivning mot skrivning; ingenting hindrar en läsning från att
hålla `entries.json` öppen medan `fs.rename` körs. Projektets eget testfall
`rad 6: rename som misslyckas` provocerar felet på exakt samma sätt
(`await fs.open(filePath, 'r')`), så beteendet är känt — men bara som ett OS-fel
att översätta, inte som något appen själv kan orsaka.
**Varför:** Meningen om `rename` beskriver vad *läsaren* ser och användes som skäl
för att läsningen inte behöver köas. Att `rename` på Windows kastar `EPERM` när
målfilen är öppen i en annan handtagare gör att slutsatsen inte gäller åt andra
hållet, och den riktningen skrevs aldrig ut. Paket 5 gör `GET /api/entries`
(`loadEntries`) och `POST /api/entries` (`saveEntries`) mot samma fil i samma
process, så en användare som klickar Spara medan listan läses om når fallet utan
att göra något ovanligt; användaren får då ett felmeddelande trots att ingenting
är fel med datan.
**Regel framåt:** En kö som ska skydda en fil ska omfatta varje operation som rör
filen, inte bara de som skriver: lägg `loadEntries` i samma `writeQueue` som
`saveEntries`, eller gör om `fs.rename` till ett anrop med omförsök (`EPERM` och
`EBUSY`, minst 3 försök med växande paus) och skriv ut i `ARKITEKTUR.md` vilket av
de två som gäller. Ett påstående om att en samtidig operation är ofarlig ska
skrivas åt båda hållen ("läsaren ser X" *och* "skrivaren får Y") och båda hållen
ska ha ett testfall: `Promise.allSettled([saveEntries(b), loadEntries()])` med en
datafil stor nog att läsningen fortfarande pågår när `rename` körs, kört minst 20
omgångar, ska ge `fulfilled` för båda.

### 2026-09-04 — test: storage-testet hänger för alltid i stället för att falla när barnprocessen inte startar
**Vad gick fel:** `tests/storage.test.js` rad 763 startar barnet med den
cwd-relativa sökvägen `fork('tests/helpers/interrupted-save.js', …)` och väntar på
rad 767 med `await new Promise((resolve) => child.once('message', resolve))`, utan
lyssnare på `exit` eller `error` och utan timeout. Körd från en annan katalog:
`node --test "C:\…\tests\storage.test.js"` skriver
`Error: Cannot find module 'C:\…\scratchpad\tests\helpers\interrupted-save.js'`
med `code: 'MODULE_NOT_FOUND'`, barnet dör utan att skicka `startar`, och
körningen hänger — en första körning avbröts efter 10 minuter utan exitkod, en
andra avbröts av `timeout 60` med `EXIT=124` och testfilen redovisad som
`✖ …\tests\storage.test.js (59994.4315ms)`.
**Varför:** Barnprocessens sökväg löses mot `process.cwd()`, medan testfilens egna
importer löses mot filens plats — de två sätten sammanfaller bara så länge
kommandot körs från projektroten. `child.once('message', …)` är rätt villkor för
det lyckade fallet men det enda villkoret som är uppsatt, så varje sätt för barnet
att dö före sitt första meddelande (saknad modul, syntaxfel, kastande import,
`saveEntries` som avvisar) blir en oändlig väntan i stället för ett fallerande
test. En hängning är sämre än ett fel: den ger ingen exitkod alls, och kravet i
`CLAUDE.md` att kontrollera utgångskoden går då inte att uppfylla.
**Regel framåt:** Bygg alltid en barnprocess sökväg ur `import.meta.url`
(`fileURLToPath(new URL('./helpers/interrupted-save.js', import.meta.url))`),
aldrig ur `process.cwd()`. Varje `await` på ett `child.once('message', …)` ska
kapplöpa mot både `child.once('exit', …)`, `child.once('error', …)` och en
`AbortSignal.timeout`, och vinner något annat än meddelandet ska testet falla med
barnets `exitCode`, `signalCode` och `stderr` i felmeddelandet. Innan ett test med
`fork` räknas som skrivet ska det köras en gång med barnets filnamn medvetet
felstavat och ge exit 1 inom några sekunder.

### 2026-09-07 — test: ett misslyckat assert.deepEqual användes som grenval och sprängde testprocessens minne
**Vad gick fel:** SIGKILL-testet i `tests/storage.test.js` valde gren med ett
*misslyckat* `assert.deepEqual` i en `try`/`catch`
(`let gammal = true; try { assert.deepEqual(after, before); } catch { gammal = false; }`),
och när barnets skrivning hann bli klar jämfördes 20 000 poster mot 2: Node byggde
då en fullständig `util.inspect`-diff innan `AssertionError`-meddelandet
trunkerades. Mätt på Node v24.19.0 på den här maskinen: `count=20000` gav
`52700 ms`, ett meddelande på `30 tecken` och `rss +9187 MB`; `count=40000` gav
`36575 ms` och `+1712 MB`; `count=80000` gav `40941 ms` och `+24 MB`; 20 *lyckade*
`deepEqual` på 20 000 poster tog `115 ms` och `+15 MB`, och 20 misslyckade på 2
poster tog `8 ms`. Ett enda sådant kast blåste upp testprocessen till cirka 9 GB,
varpå nästa `fork` föll med
`[Error: spawn UNKNOWN] { errno: -4094, code: 'UNKNOWN', syscall: 'spawn' }` i hela
sviten och med `exitCode=3221226505, stderr=[low_level_alloc.cc : 554] RAW: Check
new_pages != nullptr failed: VirtualAlloc failed` när bara testfilen kördes.
Sviten tog `168,6 s` och slutade med `fail 1` och exit 1.
**Varför:** `assert.deepEqual` är en *assertion*, inte ett predikat: dess kastväg
är byggd för att producera en läsbar rapport, inte för att svara ja eller nej
billigt. Att fånga kastet och kasta bort felet betalar hela rapportkostnaden och
använder ingenting av den — meddelandet på 30 tecken visar att diffen byggdes och
sedan slängdes. Symtomet tolkades dessutom bakvänt: räknaren `barnetsLista` såg ut
att behöva fler poster, så `entryCount` fördubblades enligt punkt 7 till 40 000 och
80 000, vilket ökade den indatastorlek som orsakade minnesbristen i stället för att
minska den. Med grenvalet lagat räcker 20 000 poster och ett enda försök.
**Regel framåt:** Använd aldrig ett fångat `assert.*`-kast som grenval eller som
predikat. Välj gren på ett billigt värde — `after.length`, en `id`-sträng, en
hash — och låt `assert.deepEqual` stå kvar bara som den assertion som avgör
utgången. Ett `try { assert… } catch {}` i en testfil är ett fel oavsett hur
snabbt det råkar gå i dag. Innan en räknare i ett tidsberoende test tolkas som
"för lite indata": mät först kostnaden för den gren som körs, och kräv ett
mätvärde innan indatastorleken ändras — en fördubbling som gör körtiden längre i
stället för kortare betyder att diagnosen är fel, inte att fördubblingen ska
upprepas.

### 2026-09-07 — process: paket 4 lämnades vidare en gång med fail 1 och exit 1
**Vad gick fel:** Paketet redovisades som klart trots att `npm test` slutade med
`fail 1` och exit 1 (sviten tog 168,6 s och föll på SIGKILL-testet efter
minnesbristen ovan), medan `CLAUDE.md` kräver "`npm test` ska ge `fail 0` och
exit 0 innan ett paket lämnas vidare — kontrollera utgångskoden, inte bara
utskriften".
**Varför:** Den körning som redovisades var inte den sista körningen. Utfallet
tolkades som ett miljöproblem ("spawn UNKNOWN") i stället för som ett resultat av
koden i paketet, och ett kraschartat fel med en engelsk OS-text ser ut att komma
utifrån även när det är testfilens egen minnesförbrukning som orsakar det.
**Regel framåt:** Den körning som redovisas ska vara den sista körningen, och
raden `ℹ fail` tillsammans med `EXIT=` ska klistras in ordagrant från just den.
Ger `npm test` exit 1 av något skäl — även ett som ser ut att komma från
operativsystemet (`spawn UNKNOWN`, `VirtualAlloc failed`, `EPERM`) — är paketet
inte klart förrän orsaken är hittad i projektets egen kod eller motbevisad med en
körning som visar exit 0 tre gånger i rad.

### 2026-09-07 — lagring: felsökningsutskrifter lämnades kvar i src/server/storage.js
**Vad gick fel:** `src/server/storage.js` rad 149 och 156 innehåller
`console.log('INSTRUMENT andra handlern')` respektive
`console.log('INSTRUMENT catch efter await work')` i arbetsträdet — den
instrumentering lärdomen 2026-09-04 begärde, kvarlämnad i den kod paket 5 ska
bygga vidare på. `grep -rn "INSTRUMENT" src tests ARKITEKTUR.md` ger de två
raderna och inget annat, och hela sviten skriver `INSTRUMENT` noll gånger
(`grep -c INSTRUMENT` på loggen från en körning med `tests 171, pass 171, fail 0`
och exit 0). De två grenarna är alltså fortfarande oåtkomliga, precis som
lärdomen 2026-09-04 mätte, och de togs inte bort: mutationen "ta bort den andra
handlern i `ioQueue.then`" ger `tests 171, pass 171, fail 0` och exit 0, och
mutationen "byt `try { await work; } catch { … }` mot enbart `await work;`" ger
samma sak.
**Varför:** Lärdomen 2026-09-04 gav två steg — instrumentera, och ta bort raden om
den skrivs noll gånger — och bara det första utfördes. Instrumenteringen skrevs
direkt i den riktiga filen i stället för i en kopia, så när mätningen var gjord
fanns inget som skilde utredningskod från kod; ingenting i arbetsgången läser om
diffen mot HEAD innan paketet lämnas, och `npm test` kan inte fälla en
`console.log` i en gren som ingen indata når. Femte gången ett delvillkor i
projektet visar sig oskyddat av något test (2026-08-23 fältantalskontrollen,
2026-08-24 `typeof value.amountSek !== 'number'`, 2026-09-02 summaspärren i
loopen, 2026-09-04 de två konstruktionerna i `storage.js`) — och samma två
konstruktioner som förra gången.
**Regel framåt:** Mutation och instrumentering görs i en kopia av trädet, aldrig i
`src/`. Innan ett paket lämnas vidare körs `git diff HEAD -- src` och varje rad
läses; en rad som innehåller `console.log`, `console.error`, `INSTRUMENT`, `TODO`
eller `FIXME` i `src/` är ett fel och stoppar paketet. En gren som instrumenterats
och skrivits noll gånger ska tas bort i samma paket som mätningen görs — mätningen
är inte klar förrän raden är borta och `npm test` körts om med `fail 0` och exit 0
utan den.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — test: atomicitetsmutationen fäller det utpekade testet i bara hälften av körningarna
**Vad gick fel:** `ARKITEKTUR.md` punkt 6 (rad 1330–1341, skriven i det här
paketet) gör bindande att mutationen "ersätt `writeFile` till temporärfilen plus
`rename` med `await fs.writeFile(filePath, text, 'utf8')`" ska ge exit 1 **och att
det fallerande testet ska vara SIGKILL-testet**, och slår fast att "Faller bara
andra tester medan det här passerar räknas mutationen som överlevd och paketet
lämnas tillbaka". Med mutationen på plats, kört 12 gånger på den här maskinen,
passerade `en skrivning som dödas med SIGKILL lämnar antingen den gamla eller den
nya listan` i 6 körningar och föll i 6. En passerande körning gav
`SIGKILL-försök {"forsok":1,"poster":20000,"tKlarMs":60,"fonsterMs":"0…120",…,"gamlaListan":7,"barnetsLista":13}`
följt av `✔ en skrivning som dödas med SIGKILL lämnar antingen den gamla eller den
nya listan (3450.688ms)`, medan exit 1 kom från `✖ rad 5: writeFile som misslyckas
ger skrivfelet`, `✖ rad 6: rename som misslyckas ger inbytesfelet och lämnar
datafilen orörd` och `✖ ett misslyckat anrop blockerar inte nästa` — alltså exakt
det utfall punkt 6 uttryckligen förbjuder. När testet väl föll var det på den
tredje grenen (`avbrottet efter 38 ms gav varken den gamla eller barnets lista
(0 poster)`), inte på någon av de två `deepEqual` punkt 4 pekar ut.
**Varför:** Det mätta fönstret rättade den ena snedheten — båda grenarna körs nu
(`gamlaListan` 7–10 och `barnetsLista` 10–13 i tre ostörda körningar) — men det gör
inte mutationen upptäckbar, eftersom `fs.writeFile` med en 3,8 MB-sträng trunkerar
och skriver i ett så kort intervall att bara en liten del av fönstret
`0 … 2 × tKlar` landar inuti det. Testets utfallsrum, "gamla listan eller barnets
lista", är dessutom sant för den muterade koden i varje omgång där dödandet missar
det intervallet, så assertionen kan bara fälla mutationen av slump. Tredje gången
atomicitetstestet inte bevisar det det påstår (2026-09-02, testet avbryter aldrig
en skrivning; 2026-09-04, barnet dödas innan skrivningen har börjat).
**Regel framåt:** En mutationsdetektor som beror på tur ska köras tills utfallet är
känt, inte en gång: kör den utpekade mutationen minst 10 gånger och skriv in i
`ARKITEKTUR.md` hur många av körningarna som fällde det utpekade testet. Fäller
den inte alla 10 är testet inte ett skydd mot mutationen och paketet lämnas
tillbaka. Ska ett `SIGKILL` fälla en icke-atomär skrivning måste dödandet träffa
tiden *mellan* trunkeringen och den sista byten — antingen genom att barnet skriver
i mätbart många omgångar (`fs.open` plus upprepade `write` av kända block, med
blockstorleken mätt) eller genom att testet också asserterar på ett tillstånd som
bara atomiciteten ger, till exempel att `entries.json` byte-jämförd med före är
oförändrad i varje omgång där barnets lista inte vann.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — test: den dyra diffen togs bort ur grenvalet men står kvar i grenkropparna och i det nya överlappningstestet
**Vad gick fel:** Rättningen flyttade `assert.deepEqual` från grenvalet till
grenkroppen, men kostnaden ligger i jämförelsen, inte i placeringen, och fyra
assertioner i `tests/storage.test.js` jämför fortfarande listor där ett verkligt
fel ger en fullständig diff. Mätt på den här maskinen, Node v24.19.0:
`assert.deepEqual(after, childList)` (rad 933, båda listorna 20 000 poster) tar
`60 344 ms` och `+8922 MB rss` när hälften av posterna skiljer och `63 340 ms` och
`+9353 MB` när alla skiljer — meddelandet är i båda fallen `30 tecken`. I det nya
testet `en läsning och en skrivning som överlappar` tar
`assert.deepEqual(results[0].value, stor, …)` (rad 852, 3 poster mot 20 000)
`48 595 ms` och `+8734 MB`, och `assert.deepEqual(await loadEntries(), b, …)`
(rad 855, 20 000 poster mot 3) `46 534 ms` och `+9333 MB`. Skiljer bara en enda
post kostar samma jämförelse `200 ms` och `+119 MB` — kostnaden följer diffens
storlek, inte listans.
**Varför:** Kommentaren på rad 918–928 mäter och motiverar bara *grenvalet* och
drar slutsatsen att grenkroppen är säker eftersom "grenvalet sker på after.length,
aldrig på ett kast". Men grenkroppen är samma anrop mot samma listor: den är
billig bara så länge den lyckas, och den körs som felmeddelande bara när något
redan är trasigt — alltså i precis det läge där ett läsbart svar är hela poängen.
Det nya överlappningstestet skrevs i samma paket, med samma listor på 20 000
poster, utan att mätningen tillämpades på det.
**Regel framåt:** En `assert.deepEqual` mot en lista med fler än 1 000 element ska
föregås av en billigare assertion som fäller först och skriver ut skillnaden
själv: asserta `actual.length`, och därefter det första avvikande indexet med
index och den enskilda posten i meddelandet. Först när de två har passerat får
`assert.deepEqual` stå kvar som slutkontroll. Regeln gäller varje gren, inte bara
den som råkar mätas: när en kostnad har mätts för ett anrop ska
`grep -n "assert.deepEqual" <testfil>` köras och varje träff bedömas mot samma
mätvärde i samma paket.

### 2026-09-07 — dokumentation: ARKITEKTUR.md förbjuder den millisekundkonstant LARDOMAR.md kräver
**Vad gick fel:** `ARKITEKTUR.md` rad 1319 slår fast "Inget millisekundtal får stå
som konstant i testkoden eller i den här filen", medan `tests/storage.test.js`
rad 114 har `const CHILD_START_TIMEOUT_MS = 30000;` — den timeout lärdomen
2026-09-04 (storage-testet hänger för alltid) gör obligatorisk. `ARKITEKTUR.md`
nämner inte hängningsspärren alls: `grep -n "AbortSignal\|timeout" ARKITEKTUR.md`
ger noll träffar. Två bindande dokument ger alltså motsatta besked om samma rad,
och `CLAUDE.md` kräver att `ARKITEKTUR.md` ändras först och byggs sedan.
**Varför:** Förbudet formulerades under punkt 3, som handlar om dödandetiden, men
skrevs som ett absolut villkor om "testkoden" i stället för om just dödandetiden.
När byggaren därefter lade till hängningsspärren från en annan lärdom fanns ingen
plats i dokumentet där den hörde hemma, och undantaget skrevs varken in eller
redovisades. Ett förbud som är bredare än sitt skäl gör nästa granskare oförmögen
att avgöra om en konstant är ett fel eller en nödvändighet.
**Regel framåt:** Skriv ett förbud i `ARKITEKTUR.md` med den roll det gäller, inte
med den datatyp det råkar träffa: här "ingen dödandetid får stå som konstant",
inte "inget millisekundtal". Inför ett paket en konstruktion som en lärdom kräver
men som `ARKITEKTUR.md` inte nämner ska dokumentet få ett eget stycke om den
konstruktionen — med syfte, värde och det körda utfallet — innan koden skrivs. Kör
`grep` på förbudets nyckelord (`millisekund`, `konstant`, `får aldrig`, `får
inte`) mot den fil förbudet gäller, i samma paket som förbudet skrivs.

### 2026-09-07 — dokumentation: punkt 1 i atomicitetstestets kravlista uppfylls inte av testet
**Vad gick fel:** `ARKITEKTUR.md` rad 1286–1288 inleder med "Kraven är bokstavliga"
och kräver i punkt 1 att testet "skapar utgångsläget genom att anropa
`saveEntries` och läser därefter filens byte med `fs.readFile(filePath)` (en
`Buffer`)", men SIGKILL-testet (`tests/storage.test.js` rad 862–950) läser aldrig
filens byte: `grep -n "fs.readFile" tests/storage.test.js` ger 14 träffar, alla på
rad 294–753, ingen inom testet. Utgångsläget jämförs i stället med `loadEntries()`
och `deepEqual`. Kravet var ouppfyllt redan i commit `af59b83` och blev det inte
mindre av att just det testet skrevs om i sin helhet i det här paketet.
**Varför:** Omskrivningen utgick från punkt 3, 4, 6 och 7, som var de punkter
lärdomen 2026-09-04 pekade ut, och de punkter som inte ändrades lästes inte om mot
den nya testkoden. Punkt 1:s byte-jämförelse blev dessutom svår att uppfylla när
utgångsläget skrivs om före varje omgång, men det beslutet togs i koden i stället
för i dokumentet. Sjätte gången `ARKITEKTUR.md` innehåller ett krav eller ett
påstående som koden inte uppfyller.
**Regel framåt:** Skrivs ett test om ska varje punkt i den kravlista som styr
testet läsas mot den nya koden, inte bara de punkter uppdraget gäller — numrera
punkterna i redovisningen och skriv `uppfylld av rad N` eller `struken, skäl` för
var och en. Går en punkt inte längre att uppfylla ska den strykas ur
`ARKITEKTUR.md` med skälet utskrivet innan koden lämnas vidare; en kravlista som
inleds med "Kraven är bokstavliga" får aldrig innehålla en punkt som ingen kod
uppfyller.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — dokumentation: en byggarinstruktion i beslutsloggen pekar på writeQueue, som inte längre finns
**Vad gick fel:** `ARKITEKTUR.md` rad 2410 säger fortfarande "**Byggaren ska:**
bygga namnet som `` `${filePath}.${process.pid}.${randomUUID()}.tmp` ``, utöka
`writeQueue` synkront före funktionens första `await` …", men variabeln
`writeQueue` finns inte i koden: `grep -rn "writeQueue" src tests` ger noll
träffar, och samma paket döpte om den till `ioQueue` (rad 1097–1099 skriver ut
bytet). En byggare som följer rad 2410 bokstavligt skapar en andra kö.
**Varför:** Omdöpningen söktes upp i de avsnitt som beskriver kön och i
gränssnittsblocket, men inte i beslutsloggen, där det gamla namnet står inuti en
instruktion i presens. Regeln från 2026-09-02 ("funktionsnamnet ska först sökas i
hela filen, och varje träff antingen strykas eller skrivas om") tillämpades på
avsnitten men inte på hela filen, och `**Byggaren ska:**`-raderna räknades som
historik trots att de är skrivna som order.
**Regel framåt:** Byter ett namn i `src/` ska `grep -n "<gamla namnet>"
ARKITEKTUR.md` köras och varje träff åtgärdas: en beskrivning skrivs om till det
nya namnet, en historisk mening skrivs om i dåtid med bytet utskrivet, och en
`**Byggaren ska:**`-rad skrivs alltid om till det nya namnet — den är en order,
aldrig historik. Redovisa `grep`-utdatan före och efter i paketet.

### 2026-09-07 — process: paket 5 och 6 byggdes i arbetsträdet medan paket 4 låg hos granskaren
**Vad gick fel:** När granskningen av paket 4 började visade `git status` fem
ändrade filer och inga ospårade. Under granskningen dök `src/server/api.js`
(185 rader), `src/server/server.js` (108 rader), `src/web/index.html`,
`src/web/app.js`, `src/web/style.css` och katalogen `.scratch/` med `t.mjs` upp som
ospårade filer, med skrivtider `2026-09-07 11:18–11:23` — alltså paket 5 och paket
6 byggda ovanpå ett paket 4 som samtidigt granskades och som i den här
granskningen visade sig ha felsökningsutskrifter kvar i `src/server/storage.js`
och en mutation som överlever i hälften av körningarna. `CLAUDE.md` säger "En
uppgift i taget. Bygg inte vidare på något som inte är verifierat" och "Kör alltid
`granskare` innan ett arbetspaket räknas som klart". `.scratch/t.mjs` ligger
dessutom i projektroten utan att stå i `.gitignore` (`cat .gitignore` ger
`node_modules/`, `.env`, `*.log`), så ett `git add -A` skulle checka in den.
**Varför:** Granskningen är ett steg i arbetsgången men blockerar ingenting: inget
i kedjan hindrar nästa agent från att starta medan granskaren fortfarande kör, och
utredningsskript får läggas var som helst eftersom bara `node_modules/`, `.env`
och `*.log` är ignorerade. Följden är att rättningarna från den här granskningen
ska in i en fil (`src/server/storage.js`) som två senare paket redan importerar.
**Regel framåt:** Ett paket får inte startas medan granskaren av det föregående
paketet fortfarande kör: granskningen avslutas med ett skriftligt besked
(godkänt/tillbaka till byggaren), och först det beskedet startar nästa paket.
Kontrollera med `git status --porcelain` före och efter en granskning och kräv
samma lista. Utredningsskript läggs i en katalog som står i `.gitignore` — lägg
till `.scratch/` där innan nästa sådant skript skrivs — aldrig i projektroten och
aldrig i `src/`.

### 2026-09-07 — dokumentation: rättningen av "beskriver kod som inte längre ser ut så" gjordes till hälften och den falska raden står kvar
**Vad gick fel:** `ARKITEKTUR.md` rad 289–291 säger fortfarande "I dagens
`src/core/entry.js` står villkoret skrivet för hand på båda ställena; de två
raderna ska ersättas av två anrop till `isValidEntryId`", men koden anropar
`isValidEntryId` på rad 147 (`createEntry`) och rad 194 (`isEntry`) och har ingen
handskriven kopia: `grep -n "trim().length" src/core/entry.js` ger en enda träff,
rad 168, inuti `isValidEntryId` själv. Exakt den meningen står redan rapporterad i
den här filen 2026-08-23 ("dokumentation: ARKITEKTUR.md beskriver kod som inte
längre ser ut så"); postens andra halva (importraden i gränssnittsblocket) är
rättad — rad 1784 lyder numera
`import { ISO_DATE_PATTERN, isValidIsoDate, parseIsoDate }` — medan den här halvan
är oförändrad sedan commit `10fe469`, enligt en körning av `git log -S` på
meningens första ord. Raden har alltså överlevt paket 3, paket 4 och paket 5.
**Varför:** Lärdomen namngav två ställen, ett av dem rättades, och posten
räknades därefter som avklarad. Regeln var skriven som en engångskontroll "innan
ett paket lämnas vidare", och den som utför rättningen har inget sökbart
kännetecken att gå på: en falsk mening om koden ser ut precis som en sann. Det är
samma grundorsak som posten 2026-09-04 om `**Kvar i paket 3:**` — en öppen
instruktion skriven i presens blir falsk i samma stund byggaren utför den, utan
att något i arbetsgången tvingar fram en omläsning av just den raden.
**Regel framåt:** Kör `grep -n "I dagens" ARKITEKTUR.md` och
`grep -n "ska ersättas" ARKITEKTUR.md` innan varje paket lämnas vidare, precis som
`grep -n "Kvar i paket"`, och åtgärda varje träff: en utförd instruktion skrivs om
i dåtid ("Ersattes i paket N av ...") eller stryks, annars klistras körningen som
visar att den kvarstår in i redovisningen. En post i `LARDOMAR.md` som räknar upp
flera ställen är åtgärdad först när varje uppräknat ställe har körts mot koden och
utfallet redovisats — rätta aldrig ett av två och gå vidare.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — api: två snabba klick tappar en post eller en borttagning, och båda anropen svarar att det gick bra
**Vad gick fel:** `handleCreate` och `handleDelete` i `src/server/api.js` (rad
151–157 respektive 161–181) gör `await loadEntries()` och därefter
`await saveEntries(...)` som två skilda steg i `ioQueue`, så två överlappande
anrop läser samma lista och skriver var sin version av den. Körda fall på den här
maskinen, mot en riktig server startad med `listen(0)`:
`Promise.all([POST Klick A, POST Klick B])` i 20 omgångar gav 20 av 20 omgångar
där bara en post fanns kvar på disk (`["Klick B"]`) trots att båda svaren var
`201` med var sin `entry`; `Promise.all([DELETE a, DELETE b])` mot tre poster i
20 omgångar gav 19 av 20 omgångar där bara den ena borttagningen blev av, båda
svaren `204`. Genom `src/web/app.js` med en DOM-attrapp, kört tre gånger: poster
`Hyra, El, Bredband`, ett klick på Ta bort för `Hyra` och ett för `El` gav varje
gång både vyn och filen `["Hyra","Bredband"]` med tom felruta — användaren ser
posten hen just tog bort ligga kvar utan ett ord om varför. `src/web/app.js` har
ingen spärr mot dubbelklick: `grep -n "disabled" src/web/*.js src/web/*.html` ger
noll träffar, så både Spara och Ta bort kan skicka två anrop.
**Varför:** Kön i `storage.js` gör varje enskild operation atomär, och
`ARKITEKTUR.md` rad 1108–1113 skriver ut det som facit ("sista anropet vinner").
Just det facit gör en läs-ändra-skriv-sekvens osäker: anrop två läser före anrop
ett har skrivit och skriver sedan över det. `ARKITEKTUR.md` säger ingenting om
två samtidiga HTTP-anrop, och varken `tests/api.test.js` eller
`tests/server.test.js` har ett fall där två anrop är i luften samtidigt
(`grep -c "Promise.all" tests/api.test.js` ger `0`). Lärdomen 2026-09-02 (två
överlappande `saveEntries`) förutsåg exakt det här: "Paket 5 gör en `POST` per
klick, så två snabba klick på Spara räcker för att nå det" — men rättningen
gjordes bara i det lager lärdomen mätte, och ingen prövade om symtomet fanns kvar
ett lager upp.
**Regel framåt:** En läs-ändra-skriv-sekvens mot användarens datafil ska utföras
som ett steg i `ioQueue`, aldrig som två. `storage.js` ska få en export av formen
`updateEntries(mutera)` som läser, kör `mutera(entries)` och skriver innanför
samma köplats, och `api.js` får därefter inte anropa `loadEntries` och
`saveEntries` efter varandra i samma hanterare. Testfallen är obligatoriska i
paket 5 och körs minst 20 omgångar var: `Promise.all([POST a, POST b])` ska ge två
`201` och två poster på disk, och `Promise.all([DELETE a, DELETE b])` mot tre
poster ska ge två `204` och exakt en post kvar. Knappen som utlöste anropet ska
dessutom sättas till `disabled` tills svaret kommit, och paketet redovisar en
körning som visar att ett andra klick inte skickar något anrop.

### 2026-09-07 — server: ett enda HTTP-anrop dödar hela appen, och användaren får ett engelskt stackspår
**Vad gick fel:** `handleRequest` i `src/server/server.js` rad 82 kör
`new URL(req.url, ...)`, och `createServer` på rad 93 anropar
`handleRequest(req, res)` utan `catch`. En förfrågan i absolut form med en ogiltig
värddel får `new URL` att kasta, avvisningen blir ohanterad och Node avslutar
processen. Körd mot en server startad med `node src/server/server.js`:
förfrågningsraden `GET http://[v1.x]/ HTTP/1.1` gav klienten "stängd utan svar",
processen dog med `EXIT=1` och skrev
`TypeError: Invalid URL ... at handleRequest (.../src/server/server.js:82:24)`
med `code: 'ERR_INVALID_URL'`, och nästa `curl` mot samma port gav `000`. Fem av
sex prövade rader gjorde samma sak (`http://[v1.x]/`, `http://[::1`,
`https://[fe80::1%25]/`, `http://%/`, `foo://[bad]/x`); `http://a b/` stoppades av
HTTP-parsern och gav `400`. Med en `unhandledRejection`-lyssnare installerad
svarade servern i stället aldrig alls: anropet hängde i 2,5 sekunder och sockeln
lämnades öppen. `ARKITEKTUR.md` rad 1085 slår fast "Servern får aldrig krascha på
ett trasigt lager" — samma krav finns inte skrivet för ett trasigt anrop, och det
är det som saknas.
**Varför:** `handleRequest` är `async` men anropas som om den vore synkron, så
varje kast någonstans i anropskedjan blir en ohanterad avvisning i stället för ett
`500`. Feltabellerna i `ARKITEKTUR.md` täcker lagringens fel och API:ts fältfel
men inte serverskiktets egna fel, och det som inte står i en tabell blev inte
byggt — samma grundorsak som posten 2026-09-02 om `saveEntries` och de råa
OS-felen. Ingen prövade heller en förfrågningsrad som inte kommer från en
webbläsare: `tests/server.test.js` skickar sina sonder med `http.request` och
`path:`, som alltid ger en sökväg i origin-form.
**Regel framåt:** En `async` hanterare får aldrig anropas utan felhantering:
`createServer` ska skriva `handleRequest(req, res).catch(...)` och svara `500` med
en svensk text ur en namngiven konstant, aldrig låta felet nå `process`. Sökvägen
ska dessutom läsas ut med `try`/`catch` runt `new URL`, och en förfrågan som inte
går att tolka ska ge `400` med svensk text. Testfallen är obligatoriska och ska
skickas som råa förfrågningsrader över en `net.Socket`, aldrig med
`http.request({ path })`: minst `GET http://[v1.x]/ HTTP/1.1`,
`GET http://[::1 HTTP/1.1` och `OPTIONS * HTTP/1.1`, och varje fall ska asserta att
ett svar kommer och att `GET /api/entries` efteråt fortfarande ger `200`.

### 2026-09-07 — server: npm start på en upptagen port ger tolv rader engelskt stackspår i stället för ett svenskt besked
**Vad gick fel:** `start` i `src/server/server.js` rad 112–118 väntar på
`server.listen(port, HOST, resolve)` utan någon lyssnare på serverns
`error`-händelse. Startas appen när den redan kör avslutas den andra processen med
`EXIT=1` och skriver `node:events:487 throw er; // Unhandled 'error' event` följt
av `Error: listen EADDRINUSE: address already in use 127.0.0.1:3098` och sex rader
stackspår — noll svenska ord, ingen ledtråd om att appen redan kör och ingen
uppmaning att öppna adressen i webbläsaren. Körd: två `node src/server/server.js`
med `PORT=3098`; den första skrev `Hemochekonomi kör på http://127.0.0.1:3098`,
den andra kraschade som ovan. `CLAUDE.md` kräver att all text mot användaren är
svensk, och `npm start` är användarens enda sätt att starta appen.
**Varför:** `listen` rapporterar sitt fel som en händelse och inte som en
avvisning, så `await new Promise((resolve) => server.listen(...))` fångar
ingenting: löftet uppfylls aldrig och Node kastar händelsen i stället.
`ARKITEKTUR.md` beskriver portvalet i detalj (facittabellen för `resolvePort`) men
har ingen rad alls för vad som händer när porten inte går att binda, och det som
inte står i en tabell blev inte byggt. Att starta appen två gånger är dessutom det
första en användare gör som inte märker att den redan kör — felet ligger i det
vanligaste felgreppet, inte i ett kantfall.
**Regel framåt:** Varje `await` på en `listen` ska kapplöpa mot serverns
`error`-händelse: `server.once('error', reject)` i samma `new Promise`, och
`EADDRINUSE` översätts till en egen svensk sträng som står i `ARKITEKTUR.md` under
`src/server/server.js` innan koden skrivs — texten ska namnge porten och att appen
troligen redan kör. `ARKITEKTUR.md` ska få en rad per felsituation vid start
(`EADDRINUSE`, `EACCES`, övrigt), på samma form som "Beteende vid skrivning".
Testfallet är obligatoriskt: bind en port med `listen(0)`, kör `start(<den
porten>)` och asserta att anropet avvisas med den svenska texten och inte kraschar
processen.

### 2026-09-07 — dokumentation: en kodkommentar i server.js påstår "uppmätt" något som en mutationskörning motsäger
**Vad gick fel:** `src/server/server.js` rad 126–130 lyder "Den port som verkligen
bands, läst ur `server.address()` efter listen — aldrig `DEFAULT_PORT` skriven in
i strängen. Uppmätt: de två uttrycken går inte att skilja åt av något testfall".
De går att skilja åt: mutationen `const { port } = server.address();` →
`const port = DEFAULT_PORT;` ger `EXIT=1` och
`✖ node src/server/server.js startar servern, skriver sin rad och svarar på /
(30021.5516ms)`, och samma sak med literalen `3000`
(`✖ ... (30015.4591ms)`). Det uttryck som verkligen överlever mutation är
`resolvePort(process.env)` (`EXIT=0`, `fail 0`), och det är inte det kommentaren
namnger. `ARKITEKTUR.md` rad 2122–2124 säger dessutom motsatsen till kommentaren:
"`<port>` är `server.address().port` ... inte siffran `3000` skriven i strängen.
Med `PORT` osatt är de två samma tal" — alltså att de skiljer sig när `PORT` är
satt, vilket är precis vad autostarttestet gör.
**Varför:** Kommentaren blandar ihop två olika alternativuttryck. Motiveringen den
ger ("start() här alltid får sin port av `resolvePort` och därför binder exakt det
talet") är sann om `resolvePort(process.env)` men falsk om `DEFAULT_PORT`, som
skiljer sig från `resolvePort` så snart `PORT` är satt — och testet sätter `PORT`.
Ordet "Uppmätt" skrevs ut utan att just den mutation kommentaren namnger hade
körts. Det är samma grundorsak som posterna 2026-08-18 (testkommandot),
2026-08-23 (flyttalsgränsen), 2026-09-02 (exakthetspåståendet) och 2026-09-02
(exempelsträngen för `formatSek`): ett påstående härlett ur resonemang och skrivet
som en mätning.
**Regel framåt:** En kodkommentar som innehåller "uppmätt", "mätt" eller "går inte
att skilja åt" ska namnge den exakta mutationen den bygger på och utfallet, i
formen `mutation: <gammalt> -> <nytt> ger EXIT=<kod>`. Överlever bara ett av flera
möjliga alternativuttryck ska kommentaren skriva ut vilket, och kontrollen är att
köra varje namngivet alternativ. Motsäger kommentaren en mening i `ARKITEKTUR.md`
gäller `ARKITEKTUR.md`, och paketet lämnas tillbaka.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — dokumentation: HTTP-API-tabellen utesluter tre av kodens statuskoder
**Vad gick fel:** `ARKITEKTUR.md` rad 2165–2170 är API:ts facittabell. Där står
`GET /api/entries` med enbart `200 { "entries": Entry[] }` och
`DELETE /api/entries/<id>` med enbart `204` och `404`, medan `POST`-raden räknar
upp ett `500` och uttryckligen avgränsar det till "vid internt fel från
`createEntry`". Koden svarar `500` med lagringens svenska text på alla tre vägarna
(`src/server/api.js` rad 121, 155, 166 och 179), och två testfall i
`tests/api.test.js` heter just "en skadad datafil ger 500 med lagringens svenska
text på alla tre vägarna" (rad 329) och "en skrivning som misslyckas ger 500 vid
både POST och DELETE" (rad 347). Tabellen ger alltså ett annat svar än koden och
testerna på frågan vilka statuskoder `GET /api/entries` kan ge.
**Varför:** Lagringens `500` står bara i "Lagring"-avsnittet ("`StorageError`
kastas — den fångas i `api.js`, som svarar `500`"), och när HTTP-API-tabellen
skrevs fördes det inte in där. Avgränsningen i `POST`-raden gör det värre än en
ren utelämning: den läser som en fullständig uppräkning och utesluter aktivt
lagringens `500`. Det är samma fel som posten 2026-09-02 om
`totalYearlyOre`-tabellen — en tabell som ser fullständig ut men inte är det blir
ett andra facit.
**Regel framåt:** En tabell som räknar upp svaren för en väg ska räkna upp alla
statuskoder koden kan ge för den vägen, eller inledas med en mening som pekar ut
var resten står. Kontrollen är mekanisk och körs när en sådan tabell ändras:
`grep -n "sendJson(res, " src/server/api.js` och `grep -n "writeHead(" src/server/*.js`,
och varje statuskod som kan komma ut ur en väg ska finnas på den vägens rad. En
avgränsning av ett svar ("vid internt fel från `createEntry`") får bara stå kvar
om ingen annan kodväg kan ge samma statuskod.

### 2026-09-07 — test: en fjärde hängningsspärr byggdes utan den rad ARKITEKTUR.md kräver för den
**Vad gick fel:** `ARKITEKTUR.md` rad 1680–1689 räknar upp exakt tre tillåtna
tidsberoende villkor i projektet och avslutar "Inget annat villkor får åberopa
något av de tre, och en fjärde hängningsspärr kräver en egen rad här". Paket 5
byggde en fjärde: `tests/api.test.js` rad 240–248 har
`setTimeout(() => resolve('HÄNGDE'), 5000).unref()` i en `Promise.race` med
`assert.notEqual(utfall, 'HÄNGDE', ...)`, och kommentaren på rad 237–239 åberopar
just det skäl de tre undantagen har ("Tidsgränsen är ingen assertion på körtid
utan ett skydd mot en hängning"). Någon rad i `ARKITEKTUR.md` finns inte:
`grep -n "5000\|Promise.race\|bryter anropet\|avbrutet anrop" ARKITEKTUR.md` ger
noll träffar. Talet står dessutom som en bar literal, medan de två andra
hängningsspärrarna ska vara en namngiven konstant på minst 30 000 ms
(`CHILD_START_TIMEOUT_MS`).
**Varför:** Undantagslistan skrevs som en uppräkning av de spärrar som fanns när
den skrevs, och paket 5 tillförde en spärr i en testfil som inte fanns då. Kravet
att en fjärde spärr kräver en egen rad är en skyldighet för den som lägger till
den, men ingenting i arbetsgången läser den meningen när en ny testfil skrivs —
samma mönster som posten 2026-09-07 om millisekundförbudet, där `ARKITEKTUR.md`
och `LARDOMAR.md` gav motsatta besked om samma rad.
**Regel framåt:** Innan en testfil lämnas vidare körs
`grep -n "setTimeout\|AbortSignal.timeout\|Promise.race\|performance.now" tests/<fil>`
och varje träff jämförs mot undantagslistan i `ARKITEKTUR.md` under "Inget test
asserterar på körtid". En träff utan rad där stoppar paketet: antingen skrivs
raden in i `ARKITEKTUR.md` först — med syfte, värde och skälet till att spärren
inte kan påverka utfallet av ett prov som blir av — eller så tas konstruktionen
bort. Varje hängningsspärr skrivs som en namngiven konstant i testfilen, aldrig
som en literal, och med minst samma värde som den strängaste spärren i projektet.

### 2026-09-07 — gränssnitt: withoutField-grenen i app.js kan inget serversvar nå
**Vad gick fel:** `showErrors` i `src/web/app.js` rad 94–108 samlar varje
`fieldError` vars `field` saknar ett formulärelement i `withoutField` och visar
dem i den allmänna felrutan, men inget svar servern kan producera fyller den
listan. `validateEntryDraft` i `src/core/entry.js` rapporterar bara fälten `name`,
`amountSek`, `interval`, `startDate` och `category` (rad 89, 96, 103, 110, 117) —
alla fem har ett `#error-<fält>` i `index.html` — och det enda sjätte fältet, `id`
(rad 148), plockas ut av `src/server/api.js` rad 142–146 och skickas som
`500 { error }` utan `fieldErrors`. `withoutField.length > 0` är alltså alltid
falskt, och `return`-satsen på rad 107 kan aldrig köras. Grenen skyddas inte
heller av något test: `src/web/` har enligt teststrategin bara manuell genomgång,
och den genomgången har ingen gjort — ingen agent kan öppna en webbläsare.
**Varför:** Grenen är byggd efter punkt 6 i ansvarslistan (`ARKITEKTUR.md` rad
2280–2287), som kräver att "varje `fieldError` vars `field` saknar motsvarande
formulärelement" hamnar i den allmänna felrutan. Punkten skrevs innan beslutet att
`id`-felet ger `500` utan `fieldErrors`, och de två besluten stämdes aldrig av mot
varandra: när `id` togs ur `fieldErrors` blev punkt 6:s andra hälft ouppfyllbar.
Sjätte gången en gren i projektet visar sig onåbar (2026-08-23
fältantalskontrollen, 2026-08-24 `typeof value.amountSek`, 2026-09-02
summaspärren, 2026-09-04 de två konstruktionerna i `storage.js`, 2026-09-07 samma
två kvarlämnade), och första gången i en fil som inget automatiskt test rör.
**Regel framåt:** Innan en gren byggs efter en punkt i en ansvarslista ska den
indata som når grenen skrivas ut som ett konkret serversvar i redovisningen. Går
det inte att konstruera ett sådant svar ur koden ska punkten ändras i
`ARKITEKTUR.md` först — här: `fieldErrors` innehåller alltid exakt de fem
formulärfälten, så antingen stryks punkt 6:s andra hälft och `showErrors`
förenklas, eller så ändras `api.js` så att `id`-felet verkligen kan komma som ett
`fieldError`. Kravet "en gren som ingen indata når tas bort" gäller `src/web/`
lika mycket som `src/core/` och `src/server/`, och att en fil bara har manuell
genomgång gör bevisbördan större, inte mindre.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — lagring: två instanser av appen mot samma datafil tappar poster, och appens eget felmeddelande ber användaren starta en till
**Vad gick fel:** `ioQueue` i `src/server/storage.js` är modullokal och skyddar
därför bara mot samtidighet inuti *en* process, men `START_MESSAGES.addressInUse`
i `src/server/server.js` rad 24–25 säger ordagrant "Sätt PORT till ett annat
portnummer om du vill starta en till", och `getDataFilePath` i
`src/server/paths.js` läser inte `PORT` — två instanser delar alltså
`entries.json`. Körd med två `node src/server/server.js` (`PORT=3111` och
`PORT=3112`, samma `HEMOCHEKONOMI_DATA_FILE`): `Promise.all([POST mot 3111,
POST mot 3112])` i 20 omgångar gav **19 av 20 omgångar med bara en post på disk
trots att båda svaren var `201`**, och `Promise.all([DELETE mot 3111, DELETE mot
3112])` mot tre poster gav **19 av 20 omgångar med fel utfall** (båda svaren
`204`, men bara den ena borttagningen blev av). I en körning på 40 omgångar var
5 av 80 svar dessutom `500 {"error":"Datafilen kunde inte sparas: den nya filen
gick inte att byta in: <sökväg>"}` — `EPERM` från `fs.rename` när den andra
processen håller filen öppen.
**Varför:** `ARKITEKTUR.md` rad 1143–1145 slår fast "Två processer som skriver
samtidigt skyddas av det unika temporärnamnet plus `rename`: en av dem vinner
hela filen, och ingen fil blir en blandning", och den meningen används på rad
3218 som skäl att inte införa något fillås. Påståendet är sant om *filens
integritet* och falskt om *användarens data*: att en av dem vinner hela filen
betyder att den andres post är borta. Riktningen "vad förlorar användaren"
skrevs aldrig ut, så den fick inget testfall — `tests/storage.test.js` och
`tests/api.test.js` startar aldrig två processer mot samma fil. Det här är
tredje gången samma symtom dyker upp ett lager längre ut efter att det lagats
där det mättes: 2026-09-02 två överlappande `saveEntries` i samma modul,
2026-09-07 två överlappande HTTP-anrop i samma process, och nu två processer mot
samma fil. Varje gång har rättningen lagts i det lager mätningen gjordes i, och
ingen har frågat om symtomet finns kvar ett lager upp.
**Regel framåt:** Ett påstående om att en samtidig operation är ofarlig ska
skrivas som vad *användaren* förlorar, inte som vad *filen* blir, och båda
leden ska ha ett testfall. Ett skydd som är modullokalt får aldrig beskrivas som
skydd mot "två processer": skriv ut i `ARKITEKTUR.md` att `ioQueue` bara gäller
inuti en processinstans, och avgör där uttryckligen ettdera — appen tar ett
fillås vid start och vägrar starta en andra instans mot samma datafil med en
egen svensk text, eller `START_MESSAGES.addressInUse` slutar uppmana användaren
att starta en till och säger i stället att bara en instans i taget får röra
datafilen. Testfallet är obligatoriskt och körs med två `spawn` av
`src/server/server.js` mot samma `HEMOCHEKONOMI_DATA_FILE`, minst 20 omgångar av
`Promise.all([POST mot A, POST mot B])`: två `201` ska ge två poster på disk,
annars ska minst det ena anropet ge ett fel — ett `201` för en post som inte
finns kvar är alltid ett fel.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — dokumentation: fem "inte kört av arkitekten"-markörer står kvar i ARKITEKTUR.md fast körningen är gjord
**Vad gick fel:** `grep -n "inte kört" ARKITEKTUR.md` ger åtta träffar och
`grep -n "inte körd" ARKITEKTUR.md` en till. Fem av dem är körda och stämmer, men
markören är oförändrad. Rad 1517, 2451 och 3809 säger alla att utfallet av
`createServer(() => undefined)` är "arkitektens läsning och **inte kört av
arkitekten**" — granskarens körning mot en riktig server ger
`HTTP/1.1 500 Internal Server Error` med
`{"error":"Ett oväntat fel inträffade. Försök igen."}` på båda anropen, och
testet `det brutna kontraktet: createServer(() => undefined) …` finns i
`tests/server.test.js` rad 613 och passerar. Rad 3691 och 3785 säger att exitkod
`1` från `npm start` mot en upptagen port är "inte kört av arkitekten" — körd:
`EXIT2=1` och en enda rad på stderr, `Port 3099 är upptagen. Hemochekonomi kör
troligen redan på http://127.0.0.1:3099. Sätt PORT till ett annat portnummer om
du vill starta en till.` Byggaren har till och med skrivit in det körda utfallet
i `tests/server.test.js` rad 621–624 ("Körd (utfallet var arkitektens läsning och
okört): båda anropen gav HTTP/1.1 500 …") utan att röra det bindande dokumentet.
**Varför:** Markören är skriven som en order i presens till byggaren ("byggaren
kör fallet, klistrar in statuskoden och rättar den här meningen om den inte
stämmer") och blir falsk i samma stund byggaren utför den — exakt samma form och
samma grundorsak som `**Kvar i paket N:**` (2026-09-04) och "I dagens
`src/core/entry.js`" (2026-09-07). Rättningen dokumenterades där byggaren
arbetade, i testfilen, i stället för där ordern stod, precis som lärdomen
2026-09-02 om `formatSek`-strängen beskriver. Ordern står dessutom på tre olika
rader för samma sak (1517, 2451, 3809), så den som rättar en av dem tror sig
klar. Sjunde gången `ARKITEKTUR.md` innehåller ett påstående om koden som koden
inte uppfyller.
**Regel framåt:** Kör `grep -n "inte kört\|inte körd\|arkitektens läsning" ARKITEKTUR.md`
innan varje paket lämnas vidare, på samma villkor som
`grep -n "Kvar i paket"`. För varje träff: antingen klistra in körningen som
visar att frågan fortfarande är oprövad, eller skriv om meningen till dåtid med
det körda utfallet och testets namn utskrivet ("Körd i paket N: `<kommando>` gav
`<utfall>`, testfall `<namn>`"). En markör får aldrig stå på mer än ett ställe:
skriv utfallet på ett ställe och låt övriga rader hänvisa dit. Ett körresultat
som byggaren skriver in i en testfil räknas inte som redovisat förrän samma
utfall står i `ARKITEKTUR.md`.
**Efterskrift 2026-09-07 18:35 (granskaren):** markörerna togs bort av arkitekten
kl. 17:42, alltså medan den här granskningen pågick och innan posten skrevs ned;
`grep -c "inte kört" ARKITEKTUR.md` ger numera `2`. Felet inträffade och gällde
hela paket 5 fram till dess, men beskrivningen i presens ovan är inte längre sann
om filen. Se posten om att paket 6 byggdes under granskningen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-07 — test: kravet "två anrop i rad" gav kontraktstestet en loop som inte kan fälla någon mutation
**Vad gick fel:** `tests/server.test.js` rad 630 kör
`for (const nummer of [1, 2])` med identiska assertioner i båda varven, eftersom
hanteraren `() => undefined` bryter kontraktet vid varje anrop. Mätt i en kopia
under scratchpad: byts loopen mot `for (const nummer of [1])` ger
`node --test tests/server.test.js` fortfarande `tests 22, pass 22, fail 0`, och
båda de mutationer `ARKITEKTUR.md` föreskriver ger exakt samma utfall som med
`[1, 2]` — "ta bort `.catch(...)`" ger `fail 3` med samma tre kryssrader, och
"ta bort `try`/`catch`" ger `fail 1` med `✖ tests\server.test.js`. Andra varvet
tillför alltså noll upptäcktsförmåga. I testet `rad S2: en hanterare som kastar
…` (rad 598) är det andra anropet däremot bärande: hanteraren kastar bara på sitt
första anrop, så det andra anropets `404` utan kropp assertar något det första
inte gör.
**Varför:** Kravet "`500` med rad S2:s kropp på två anrop i rad" (`ARKITEKTUR.md`
rad 1516–1517) skrevs för S2- och S3-testen, där hanteraren kastar bara första
gången, och kopierades till kontraktsfallet, där hanteraren beter sig likadant
varje gång. Formen passade inte fallet — samma sorts fel som posten 2026-09-02
om `totalYearlyOre`-tabellen, där en tabellform kopierades till ett fall den inte
beskrev. Byggaren mätte att loopen inte var mutationsskyddad och redovisade det,
men behöll konstruktionen med skälet "dokumentet kräver det ordagrant". Det är
fel ordning: `CLAUDE.md` säger att `ARKITEKTUR.md` ändras först och byggs sedan,
och lärdomen 2026-09-02 om `formatSek` kräver att paketet lämnas tillbaka till
arkitekten när byggaren hittar en skillnad mellan dokumentet och verkligheten.
**Regel framåt:** Ett upprepningskrav i en kravlista ("två anrop i rad", "minst N
omgångar") ska skrivas tillsammans med den skillnad mellan varven som gör
upprepningen bärande — för S2 och S3: "hanteraren kastar bara på sitt första
anrop, det andra anropets `404` är beviset". Går den skillnaden inte att skriva
för ett fall gäller kravet inte det fallet, och kravlistan skrivs om innan
testet skrivs. Hittar byggaren att en konstruktion dokumentet kräver inte kan
fälla någon mutation lämnas paketet tillbaka till arkitekten — att redovisa
fyndet och ändå bygga konstruktionen räknas inte som åtgärdat.

### 2026-09-07 — arkitektur: saveEntries blev en export utan anropare i src/ när updateEntries togs i bruk
**Vad gick fel:** Efter paket 5 finns ingen anropare av `saveEntries` kvar i
`src/`: `grep -rn "saveEntries" src/` ger tio träffar, varav nio är kommentarer
och den tionde är `export async function saveEntries(entries)` i
`src/server/storage.js` rad 114. `src/server/api.js` rad 8 importerar bara
`loadEntries` och `updateEntries`. De enda anroparna är tester —
`tests/storage.test.js` (47 träffar), `tests/api.test.js` (3, som riggning) och
`tests/helpers/interrupted-save.js` (3). `ARKITEKTUR.md` rad 2296–2326 räknar
fortfarande upp `saveEntries` i gränssnittsblocket utan att nämna att den tappat
sin produktionsväg, och rad 3218–3221 motiverar fortfarande kön och det unika
temporärnamnet med "paket 5 gör en `POST` per klick: två snabba klick på Spara
ska spara" — ett påstående om `saveEntries`, som paket 5 inte anropar.
**Varför:** Teststrategins regel om exporter är skriven bara åt ena hållet:
"Ingen export får byggas i förtid — en export utan användare får inga
meningsfulla tester." Det motsatta fallet — en export som *förlorar* sin
användare när en ny väg byggs — har ingen regel, så ingenting i arbetsgången
tvingar fram en omläsning av gränssnittsblocket när en anropare byts ut. Enda
spärren mot att en framtida hanterare i paket 6 eller 7 återinför felet "två
snabba klick tappar en post" är en mening i `ARKITEKTUR.md` ("`api.js` får
därefter inte anropa `loadEntries` och `saveEntries` efter varandra i samma
hanterare"), och den meningen har inget test: mutationen som fäller den prövas
bara mot de två hanterare som finns i dag.
**Regel framåt:** När en ny export tar över en befintlig exports produktionsväg
ska den gamla exporten i samma paket antingen tas bort, eller märkas i
`ARKITEKTUR.md`:s gränssnittsblock med raden "ingen anropare i `src/` sedan
paket N — behålls därför att <skäl>". Kör `grep -rn "<export>" src/` för varje
export i gränssnittsblocket innan ett paket lämnas vidare, räkna bort
kommentarsraderna och redovisa utfallet. Ett förbud mot ett anropsmönster
("aldrig `loadEntries` följt av `saveEntries` i samma hanterare") ska ha ett test
som gäller varje hanterare, inte bara de som finns i dag — till exempel ett test
som läser `src/server/api.js` och kräver att `saveEntries` inte förekommer där.

### 2026-09-07 — process: paket 6 byggdes i arbetsträdet under granskningen av paket 5, och git status kunde inte visa det
**Vad gick fel:** Återfall av posten 2026-09-07 ("paket 5 och 6 byggdes i
arbetsträdet medan paket 4 låg hos granskaren"), vars regel lyder "Ett paket får
inte startas medan granskaren av det föregående paketet fortfarande kör … först
det beskedet startar nästa paket." Under granskningen av paket 5 ändrades
`ARKITEKTUR.md` (17:42:21, +292 rader utöver de 1 619 som fanns när granskningen
började), `src/server/paths.js` (17:48:33, ny export `getLockFilePath`),
`src/server/server.js` (17:49:59) och `src/web/app.js`, och `src/server/lock.js`
(18:27:43) samt `tests/lock.test.js` (18:33:38) skapades — ett fillås, alltså
paket 6-arbete. Mätt mot granskarens kopia: `src/server/server.js` gick från 254
till 291 rader med 57 ändrade rader och ny `sha256`, `src/web/app.js` från 216
till 232 rader med 16 ändrade, `tests/server.test.js` 39 ändrade rader,
`tests/api.test.js` 42. Granskningens `npm test` (`tests 229, pass 229, fail 0`)
gällde ett träd som inte längre finns; det nuvarande ger `tests 241, pass 241,
fail 0`. Ett av granskningens fyra fynd, "fem inte kört av arkitekten-markörer
står kvar", var redan åtgärdat när det skrevs ned: `ARKITEKTUR.md` rad 4158 säger
"Mekanismen 'inte kört av arkitekten' avskaffades" och `grep -c "inte kört"` ger
numera `2` i stället för `8`.
**Varför:** Regeln från den tidigare posten föreskriver kontrollen
`git status --porcelain` före och efter en granskning med krav på samma lista.
Den kontrollen är blind för just det här paketet: `src/server/server.js`,
`src/server/api.js`, `src/web/` och de två nya testfilerna är **ospårade**, och
en ospårad fil som skrivs om ger exakt samma rad `?? src/server/server.js` både
före och efter. Granskaren körde kontrollen, fick identisk lista, och upptäckte
bytet först när två *spårade* filer (`paths.js`) och två *nya* filnamn
(`lock.js`, `lock.test.js`) råkade dyka upp i samma utskrift. Regeln pekade
alltså ut ett kommando som inte kan svara på den fråga den ställer, och
granskningen fortsatte i drygt en och en halv timme mot filer som byttes ut under
tiden.
**Regel framåt:** Kontrollen före och efter en granskning ska vara innehållsbaserad
och omfatta ospårade filer, inte `git status --porcelain`: kör
`git status --porcelain -uall` **och**
`find src tests -name '*.js' -o -name '*.html' -o -name '*.css' | sort | xargs sha256sum > <fil>`
före granskningen och `sha256sum -c <fil>` efter, och klistra in båda utfallen i
granskningens besked. Skiljer de sig är granskningen ogiltig för de ändrade
filerna och görs om från den nya versionen — ett fynd får aldrig redovisas mot en
fil som bytts ut sedan det mättes. Granskaren ska dessutom ta en kopia av trädet
i sitt första steg och mäta alla fynd mot kopian, så att det går att visa exakt
vad som granskades. Nästa paket startar först när granskarens skriftliga besked
finns; att arkitekten och granskaren råkar hitta samma fel samtidigt är inte ett
kvitto på att parallellt arbete fungerar, utan på att granskningens arbete
gjordes två gånger.

### 2026-09-07 — lås: ett misslyckat andra `start()` i samma process tar bort ett lås som fortfarande används
**Vad gick fel:** `acquireDataFileLock` returnerar "låset är redan vårt" när
låsfilen bär den egna pid:en (`src/server/lock.js` rad 161–168), men
`releaseDataFileLock` tar bort filen villkorslöst så snart pid:en stämmer (rad
203–217) — det finns ingen räknare över hur många innehavare låset har. Körd, med
`HEMOCHEKONOMI_DATA_FILE` under `os.tmpdir()`: `const s1 = await start(0)` gav
`låsfil efter start 1: "22600\n"`; ett andra `await start(<s1:s port>)` i samma
process föll på `listen` med `ServerStartError: Port 62314 är upptagen…`, och
dess `catch` i `src/server/server.js` rad 247 anropade `releaseDataFileLock()` →
`låsfil efter start 2 misslyckades: ENOENT` medan `server 1 lever fortfarande:
200`. En `fork`:ad barnprocess mot samma datafil svarade därefter `BARNET TOG
LÅSET pid 780` — alltså två processer mot en datafil, precis det läge låset
byggdes för att omöjliggöra. Samma grundorsak har ett andra ansikte:
`heldLockPath` är en enda variabel, så ett andra `acquireDataFileLock()` mot en
annan datafil skriver över den. Körd: efter lås på `a.json` och därefter `b.json`
gav ett släpp `a.json.lock: finns  b.json.lock: BORTA`, och ett andra släpp
ändrade ingenting; `a.json.lock` tas aldrig bort av vare sig
`releaseDataFileLock` eller `exit`-städningen, och ett barn mot `a.json`
blockerades med rad L1 fastän ingen server körde där.
**Varför:** Låsets ägarskap är bokfört som "en sökväg plus en pid", och den
bokföringen kan varken skilja *vem* i processen som håller låset eller *hur
många*. `ARKITEKTUR.md` gör båda halvorna bindande var för sig — "Två anrop i
samma process delar lås" under "Låset på datafilen" och "Misslyckas något av de
två senare stegen släpps låset innan felet kastas vidare" — utan att någon
prövade dem tillsammans. Punkten "Släppandet tar aldrig någon annans lås"
definierar "någon annan" som en annan *process*, så delningen inom processen
faller utanför regeln och blev därmed aldrig testad: `tests/server.test.js` rad
729 håller porten upptagen med en `http.createServer()` som inte tar något lås,
alltså just den variant där buggen inte kan uppstå. Vägen är inte nåbar via
`npm start`, som anropar `start()` en gång — den öppnas av paket 6 och 7 och av
varje test som anropar `start()` två gånger, vilket dokumentet uttryckligen
tillåter.
**Regel framåt:** Ett lås som får delas ska bokföra sina innehavare, inte bara
sin sökväg: håll en modullokal räknare (eller en `Map` från låssökväg till antal)
som `acquireDataFileLock` ökar vid varje uppfyllt anrop — även i grenen "pid:en
är vår egen" — och som `releaseDataFileLock` minskar, och ta bort låsfilen först
när räknaren når `0`. Låsfilen ska dessutom bära ett anropsunikt inslag utöver
pid:en (`${process.pid}:${randomUUID()}`), så att "vårt gamla lås" går att skilja
från "vårt nya" när en omstart och ett osynkat `void releaseDataFileLock()`
överlappar. Testfallen är obligatoriska och ska anropa `start()` **två gånger i
samma process**: (1) ett andra `start()` mot en port som en *egen* `start()`
redan håller ska lämna låsfilen kvar, och en `fork`:ad process mot samma datafil
ska då fortfarande avvisas med rad L1; (2) två lås mot två olika datafiler följt
av två släpp ska lämna noll låsfiler kvar. Ett test som håller porten upptagen
med en server som inte tar låset räknas inte som täckning för den här raden.

### 2026-09-07 — test: `src/web/app.js` kan göras syntaktiskt trasig utan att `npm test` faller
**Vad gick fel:** Hela det användarvända lagret i paket 5 har noll körd täckning.
Körd mutation i en kopia under scratchpad: raden `import { CATEGORY_LABELS,
INTERVAL_LABELS } from '/core/entry.js';` byttes mot `import {
KATEGORI_ETIKETTER, INTERVAL_LABELS } from '/core/entry.js';` följd av raden
`const trasig = ( ;` — alltså ett namn som inte finns *och* ett rent syntaxfel —
och `node --test "tests/*.test.js"` gav `tests 241, pass 241, fail 0` och
`EXIT=0`. Ingen testfil importerar, kör eller ens parsar filen: `grep -n
"app.js" tests/*.js` ger två träffar, och båda hämtar filen över HTTP och
jämför byte mot byte med filen på disk, så vilket innehåll som helst passerar.
Filen är i sak funktionsduglig — granskaren körde den mot en egen DOM-attrapp
och en riktig server och fick rätt utfall i varje prövat fall — men ingenting i
projektet kan visa det, och `CLAUDE.md`:s grind "`npm test` ska ge `fail 0` och
exit 0 innan ett paket lämnas vidare" är blind för filen.
**Varför:** `ARKITEKTUR.md` beslutade "`src/web/app.js` har ingen automatisk
testfil, men fem redovisade körningar" och lade bevisbördan på en DOM-attrapp
som byggaren kör och klistrar in utfallet från. Attrappen är inget spårat
artefakt i projektet (`grep -rn "attrapp"` ger fyra träffar, alla i prosa:
`ARKITEKTUR.md` ×2, `LARDOMAR.md` ×1 och kommentaren i `src/web/app.js` rad 221),
så körningen kan inte göras om av nästa agent och kan inte fälla någon ändring.
Beslutet "ingen webbläsarautomatisering införs" motiverar att `click`- och
`submit`-beteende inte automatiseras — det motiverar inte att filen aldrig ens
laddas. Paket 6 och 7 ska bygga vidare i just den här filen (totalrutan och
listan över kommande dragningar), och de kommer att göra det med en grön svit
oavsett vad de skriver.
**Regel framåt:** Varje fil under `src/web/` som webbläsaren laddar som modul ska
ha minst en automatisk körning i `tests/`, även när beslutet är att inte
automatisera gränssnittsbeteendet: en `tests/app.test.js` som sätter en
DOM-attrapp på `globalThis.document`, importerar `app.js` dynamiskt med
`/core/`-specifikationerna ompekade mot `src/core/`, och asserterar att importen
inte kastar samt att `#interval` och `#category` fyllts med nycklarna ur
`INTERVAL_LABELS` respektive `CATEGORY_LABELS`. Attrappen checkas in under
`tests/helpers/`, aldrig som en engångskörning — en mätapparat som kastas bort
gör mätningen omöjlig att göra om. Innan filen räknas som testad ska mutationen
"stoppa in ett syntaxfel i `src/web/app.js`" ha körts och gett exit 1.

### 2026-09-07 — test: textspärren mot `saveEntries` i `api.js` går förbi med ett alias
**Vad gick fel:** Testet `src/server/api.js importerar från ./storage.js på ett
ställe, namngivet och utan saveEntries` (`tests/api.test.js` rad 491–515) delar
importlistan på `,` och prövar `namn.includes('saveEntries')`, vilket är falskt
för elementet `'saveEntries as spara'`. Körd mutation i en kopia: importraden
byttes till `import { loadEntries, updateEntries, saveEntries as spara } from
'./storage.js';` och testet gav `✔ … (0.6605ms)` och `EXIT=0`. Spärren släpper
alltså igenom exakt den återinföring den byggdes för att stoppa, och
`ARKITEKTUR.md` föreskriver bara mutationen "lägg till `saveEntries` i
`api.js`:s importlista", som är den enda stavning spärren råkar fånga.
**Varför:** Regeln formulerades om en *sträng i en importlista* i stället för om
en *bindning i modulens omfång*, och mutationen som skulle pröva spärren skrevs i
samma stavning som spärren själv — då prövar mutationen bara att spärren
fungerar för det fall den redan är skriven för. Regressionen fångas i praktiken
av beteendetesterna, vilket granskaren körde: `loadEntries` följt av det aliasade
`spara` i `handleCreate` fällde `✖ två samtidiga POST ger 201 var och två poster
på disk`, och samma sak i `handleDelete` fällde `✖ två samtidiga DELETE av olika
poster ger 204 var och lämnar exakt en post` och `✖ två samtidiga DELETE av samma
post ger ett 204 och ett 404`. Felet i dag är alltså att spärren inte gör det den
utger sig för, inte att regressionen är oupptäckbar.
**Regel framåt:** En spärr som läser källkod som text ska prövas med varje
stavning språket tillåter för samma bindning, inte bara den stavning regeltexten
råkar använda. För en importlista betyder det att namnet ska matchas som en
`import`-*bindning*: normalisera varje element med
`del.split(/\s+as\s+/)[0].trim()` innan jämförelsen. Mutationslistan ska skrivas
ut med minst tre stavningar — `saveEntries`, `saveEntries as X` och
`import * as storage` — och var och en ska ha körts och gett exit 1. En textspärr
räknas aldrig som det enda skyddet mot en regression: skriv ut i redovisningen
vilket beteendetest som fäller samma regression, och kör det.

### 2026-09-07 — dokumentation: antalet avskaffade "inte kört av arkitekten"-markörer räknades utan alla böjningsformer
**Vad gick fel:** Beslutsloggen i `ARKITEKTUR.md` rad 4158 skriver "markeringen
fanns på **nio** ställen" och avslutar "De **nio** markeringarna är strukna", men
enligt projektledarens körning fanns elva förekomster — de två som saknades var
pluralformer (`inte **körda** av arkitekten`), som granskarens `grep` på
singularformen inte träffade. Slutresultatet är rätt: granskarens kontroll av det
frysta trädet ger noll kvarvarande markörer, `grep -n "inte kört\|inte körd\|inte
körda\|ej kört" ARKITEKTUR.md` ger två träffar och båda är meta-omnämnanden (rad
3078 och 4158) som beskriver att mekanismen är avskaffad. Det är antalet i den
bindande texten som är fel, och därmed går det inte att avgöra ur dokumentet självt
om alla markörer är borta eller om två aldrig hittades.
**Varför:** Antalet ärvdes ur granskarens `grep`-utfall i föregående runda utan
att sökmönstret skrevs ut eller kördes om mot alla böjningsformer.
`grep "inte kört av arkitekten"` matchar inte `inte körda av arkitekten`, och den
skillnaden syns inte i ett antal — bara i mönstret. Samma grundorsak som
2026-08-18 (testkommandot skrevs ned utan att köras) och 2026-09-02
(exakthetspåståendet i `money.js`): en siffra i ett bindande dokument som är en
slutsats *av* en körning i stället för en körning.
**Regel framåt:** Ett antal i `ARKITEKTUR.md` ("fanns på N ställen", "N träffar",
"noll förekomster") ska alltid skrivas tillsammans med det kommando som gav
antalet, ordagrant och körbart: `grep -c "<mönster>" ARKITEKTUR.md`. Handlar
sökningen om svensk text ska mönstret täcka böjningen med en alternering
(`inte kör\(t\|d\|da\)`), och sökningen ska köras om efter rättningen och ge `0`,
med den utdatan inklistrad. Går antalet inte att verifiera när det skrivs ska
meningen formuleras som "samtliga förekomster av mönstret `<mönster>` är strukna;
`grep -c` ger nu 0" — påståendet om *noll kvar* går att kontrollera, påståendet om
*hur många det var* gör det inte.

### 2026-09-10 — test: två av tre fall i den bindande uppräkningen för GENERAL_ERROR körs av inget test
**Vad gick fel:** `ARKITEKTUR.md` rad 3530–3533 räknar upp exakt när
`GENERAL_ERROR` visas och namnger tre fall — "`fetch` avvisas — vid
sidladdningen, vid Spara och vid Ta bort" — men bara Spara körs av sviten.
Instrumenterat i en kopia (alla tre `FORM_ERROR.textContent = GENERAL_ERROR;` i
`src/web/app.js` rad 151, 197 och 229 fick var sin `console.log`) och kört
`node --test "tests/*.test.js"` över hela sviten: utfallet är `1 MARK-GE-2` och
noll rader för `MARK-GE-1` (sidladdningen) och `MARK-GE-3` (Ta bort). Båda
grenarna överlever mutation: `loadAndRender`s try/catch runt
`await fetch('/api/entries')` ersatt av ett rakt `const response = await
fetch('/api/entries');` ger `tests 16, pass 16, fail 0` och `EXIT=0`, och
`FORM_ERROR.textContent = GENERAL_ERROR;` struken ur `removeEntry`s catch ger
samma sak. Utan de raderna blir ett avvisat `fetch` vid sidladdning en ohanterad
avvisning från modulens toppnivås `await loadAndRender()` och användaren ser en
tom skärm utan ett ord.
**Varför:** Kravlistan för `tests/app.test.js` (`ARKITEKTUR.md` rad 2044–2083) är
skriven som en lista över *scenarier* — "ett fetch som kastar visar den allmänna
texten och lämnar knappen påslagen" — medan uppräkningen av `GENERAL_ERROR`-fallen
står i ett helt annat avsnitt och aldrig översattes till en rad per fall. När ett
av tre scenarier fick ett testfall såg kravet uppfyllt ut: testet heter något som
låter allmänt ("ett fetch som kastar"), fast det bara prövar POST-vägen. Paket 6
lade till fyra testfall i samma fil utan att uppräkningen lästes om, trots att
paketets egen totalruta är beroende av just laddningsvägen.
**Regel framåt:** En uppräkning i `ARKITEKTUR.md` som säger "i exakt dessa fall"
eller räknar upp platser ("vid sidladdningen, vid Spara och vid Ta bort") ska ha
ett eget testfall per uppräknad plats, och testets namn ska innehålla platsen
("vid sidladdning", "vid Ta bort") — aldrig ett namn som täcker alla tre men bara
kör en. Kontrollen körs innan paketet lämnas vidare: instrumentera varje
kodställe som uppräkningen pekar ut med en `console.log` i en kopia av trädet, kör
hela sviten och kräv minst en rad per ställe. Skrivs ett ställe noll gånger är
kravet inte byggt färdigt, oavsett hur många tester filen har.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-10 — gränssnitt: totalrutan och tomläget har ett tredje tillstånd som specen inte nämner — helt tomma rutor
**Vad gick fel:** `ARKITEKTUR.md` rad 3410–3416 slår fast "**Totalrutan visas
alltid, också när listan är tom.** Den döljs inte" och motiverar det med att "en
ruta som försvinner och kommer tillbaka är oroligare att läsa än två nollor", men
`renderEntries` i `src/web/app.js` rad 100–108 är det enda stället som skriver
`#total-monthly`, `#total-yearly` och `#empty-state`, och den anropas bara efter
ett `200`. Mätt med den incheckade DOM-attrappen: ett `fetch` som avvisas vid
sidladdningen ger `empty-state="" total-monthly="" total-yearly=""
form-error="Det gick inte att nå appens server. Försök igen." rader=0`, och ett
`500` med lagringens svenska text ger `empty-state="" total-monthly=""
total-yearly="" form-error="Datafilen är skadad och kunde inte läsas: X"
rader=0`. Användaren får alltså kortet Summa med etiketterna `Totalt per månad`
och `Totalt per år` och **inget belopp alls** — varken de utlovade två nollorna
eller en dold ruta. Samma mätning visar ett fjärde, lika ospecificerat läge: efter
ett lyckat `DELETE` (`204`) vars omladdning avvisas står raden kvar i vyn och
totalerna kvar på det gamla beloppet för en post som redan är borta ur datafilen.
**Varför:** Facit för paket 6 är skrivet som två tillstånd — "tom lista" och
"lista med poster" — och båda förutsätter att en lista har kommit. Tillståndet
"ingen lista kom" tillhör felvägen, som beskrivs i ett annat avsnitt
("Den allmänna felrutans egen text"), och det avsnittet talar bara om felrutans
text, aldrig om vad de övriga elementen ska visa. Ingen mening i filen binder ihop
de två, så byggaren byggde två av tre tillstånd och sviten prövade samma två:
laddningsvägens felgren körs av inget testfall alls (se posten ovan).
**Regel framåt:** När ett element bara skrivs på lyckoväg ska specen ha en rad för
varje väg där det *inte* skrivs, med den text elementet ska bära då. För paket 6
betyder det en rad i totalruteavsnittet för "laddningen misslyckades" och en för
"en omladdning efter en lyckad ändring misslyckades", med beslutet utskrivet —
antingen `0,00 kr` i båda, eller den senast kända summan med en text som säger att
den är gammal. Kontrollen är mekanisk och körs i samma paket: för varje element
`app.js` sätter, kör `grep -n "textContent" src/web/app.js`, räkna upp varje
funktion som *inte* passerar den raden på sin väg ut, och skriv ett testfall per
sådan väg som asserterar elementets värde.

### 2026-09-10 — dokumentation: kravlistan för paket 6 skriver formatSek-utdata med vanligt mellanslag
**Vad gick fel:** `ARKITEKTUR.md` rad 2073, 2074 och 2077 är den bindande
kravlistan för `tests/app.test.js` och anger de strängar testet ska asserta:
`141,66 kr`, `141,67 kr` och `0,00 kr` — alla tre skrivna med U+0020 före `kr`.
Körd: `formatSek(14166)` ger kodpunkterna
`U+0031 U+0034 U+0031 U+002C U+0036 U+0036 U+00A0 U+006B U+0072`, och
jämförelsen mot `141,66 kr` skriven med U+0020 är `false`; samma sak för
`0,00 kr` mot `formatSek(0)`. En byggare som följer kravlistan ordagrant skriver
alltså ett test som aldrig kan passera. Samma stycke gör motsatt fel på rad 3412:
meningen "formatSek(0) ger 0,00 kr — en tom lista visar alltså 0,00 kr på båda
raderna" har U+00A0 i den första strängen och U+0020 i den andra, i samma mening.
Rad 3388 och 3412 skriver dessutom det hårda blanksteget som ett osynligt U+00A0 i
källtexten, medan rad 866, 912 och 2478 i samma fil skriver samma tecken som
escapesekvensen — filen har två skrivsätt för samma tecken, och det ena går inte
att se.
**Varför:** Lärdomen 2026-09-02 om `formatSek`-strängen kräver att en exempelsträng
skrivs med kodpunkterna utskrivna "så snart den innehåller andra blanktecken än
U+0020". Regeln följdes i brödtexten om kvartalsposten, där skillnaden var poängen,
men inte i kravlistan under "Teststrategi", som skrevs i ett annat stycke och lästes
som en uppräkning av testfall snarare än som exempelsträngar. Att byggaren ändå
skrev testet rätt (`tests/app.test.js` rad 433, 438, 443 och 458–460 har U+00A0)
döljer felet: sviten är grön, och bara nästa läsare av dokumentet går på det.
**Regel framåt:** Ett hårt blanksteg får aldrig stå som ett osynligt U+00A0 i
`ARKITEKTUR.md` — varje sträng som en funktion producerar skrivs med
escapesekvensen `\u00a0`, oavsett om den står i brödtext, i en tabell eller i en
kravlista. Kontrollen körs när ett avsnitt med belopp skrivs: kör funktionen och
skriv ut kodpunkterna för varje sträng avsnittet påstår, och kör dessutom
`grep -nP "\x{00A0}" ARKITEKTUR.md` — varje träff ska antingen bytas mot `\u00a0`
eller motiveras på raden. En kravlista räknas som exempelsträngar, inte som prosa.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-10 — dokumentation: "Två nya id:n" i samma stycke som kräver tre FakeElement
**Vad gick fel:** `ARKITEKTUR.md` rad 3430 inleder ett fetstilt krav med
"**Två nya id:n betyder två tillägg i DOM-attrappen.**" och fortsätter tre ord
senare "`index.html` får `total-monthly`, `total-yearly` och `empty-state` … faller
tills `createDom()` … registrerar samma tre. Attrappen ska alltså få tre
`FakeElement` till". Det är tre nya id:n och tre tillägg, inte två. Körd mot det
frysta trädet: `grep -o ' id="[^"]*"' src/web/index.html` ger 16 id:n mot 13 i
commit `ced5661`, alltså tre nya, och `tests/helpers/dom.js` rad 159–169 lägger
till tre `FakeElement`. Stycket ger alltså två svar på frågan "hur många".
**Varför:** Meningen skrevs först om totalrutans två beloppselement, som var
avsnittets ämne, och tomläget lades till i uppräkningen efteråt utan att den
fetstilta ingressen räknades om. En fetstilt ingress läses som facit och kopieras
vidare; siffran i den kontrollerades aldrig mot uppräkningen på nästa rad. Tredje
gången ett antal i `ARKITEKTUR.md` är fel (2026-09-07, "nio" markörer som var elva,
och posten om grep-antalet nedan).
**Regel framåt:** Skriv aldrig ett antal i en rubrik eller en fetstilt ingress när
uppräkningen står i samma stycke — skriv "Varje nytt id betyder ett tillägg i
DOM-attrappen" och låt uppräkningen bära antalet. Måste ett antal stå ska det
skrivas tillsammans med kommandot som ger det, och kommandot ska köras efter att
stycket är färdigskrivet: här `grep -c ' id="' src/web/index.html` före och efter,
med båda talen inklistrade.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-10 — test: förbudet mot att summera kolumnen skyddas bara för månadstotalen
**Vad gick fel:** `ARKITEKTUR.md` rad 3369–3371 är bindande: "`app.js` får aldrig
summera kolumnen själv. Totalerna kommer alltid ur `totalMonthlyOre` och
`totalYearlyOre`", och punkt (14) i kravlistan motiverar sitt testfall med "så att
ingen senare byggare kan byta `totalMonthlyOre` mot en kolumnsumma utan att ett
test faller". Skyddet gäller bara halva förbudet. Kört i en kopia:
`TOTAL_YEARLY.textContent = formatSek(totalYearlyOre(entries))` bytt mot
`formatSek(entries.reduce((s, e) => s + yearlyOre(e), 0))` ger
`tests 264, pass 264, fail 0` och `EXIT=0` på hela sviten. Motsvarande mutation för
månadstotalen fälls som utlovat (`✖ totalrutan visar totalMonthlyOre och
totalYearlyOre för hela listan`, `✖ kolumnen och totalen skiljer sig med ett öre
för de tre posterna`, `EXIT=1`).
**Varför:** Testfallet bygger på en öres skillnad mellan kolumn och total, och den
skillnaden finns bara för månadstotalen: `totalYearlyOre` i `src/core/cost.js` rad
85–102 *är* summan av `yearlyOre` per post, så inget visat värde kan skilja en
kolumnsumma från totalen. `ARKITEKTUR.md` rad 3363–3364 skriver till och med ut
att "Årskolumnen summerar till 170000 öre och `totalYearlyOre` ger 170000 öre,
alltså ingen skillnad där" utan att dra slutsatsen att förbudets andra hälft
därmed står oskyddad. Skillnaden mellan de två skrivsätten är inte värdet utan
spärrarna: `totalYearlyOre` avvisar en icke-array och kastar `RangeError` när
summan lämnar det säkra heltalsområdet, medan en `reduce` i `app.js` svarar tyst.
**Regel framåt:** Ett förbud som gäller flera anrop ("totalerna kommer alltid ur
X och Y") ska ha en mutation per anrop, och mutationerna räknas upp skriftligt i
paketets redovisning med sin exitkod. Ger en mutation samma värde som originalet
för varje möjlig indata går den inte att fälla på värdet — då ska skyddet skrivas
som en kontroll av källtexten i stället, på samma sätt som testet
`src/server/api.js importerar från ./storage.js … utan saveEntries`: läs
`src/web/app.js` och kräv att `reduce` och `for` inte förekommer i samma sats
som `TOTAL_MONTHLY` eller `TOTAL_YEARLY`, och pröva den spärren med varje stavning
språket tillåter.

### 2026-09-10 — dokumentation: sökmönstret skrevs in i filen det söker i, och antalet blev fel
**Vad gick fel:** `ARKITEKTUR.md` rad 3578–3581 påstår att den bredare sökningen
efter markören "inte kört av arkitekten" ger två träffar, "och båda är sådana
omnämnanden". Körd på det frysta trädet ger samma kommando `6`, och en av
träffarna är rad 3580 — meningen som skriver ut mönstret matchar sitt eget
mönster. Träffarna är rad 3557, 3577, 3580, 4652, 4672 och 4727. Felet finns även
i commit `ced5661` (samma kommando mot `git show HEAD:ARKITEKTUR.md` ger `6`), så
det är inte paket 6 som infört det, men paket 6 lämnades vidare med det.
**Varför:** Rättningen av lärdomen 2026-09-07 (antalet markörer räknades utan alla
böjningsformer) följde regeln "skriv antalet tillsammans med det kommando som gav
antalet, ordagrant och körbart" — och det är just det som gör antalet fel: så snart
mönstret står ordagrant i filen matchar filen sig själv, och antalet ändras av
rättningen som skriver ned det. Kommandot kördes före meningen skrevs, aldrig
efter.
**Regel framåt:** Ett grep-antal om en fil får bara skrivas ned i samma fil om
kommandot körs **efter** att meningen är skriven och utfallet klistras in från just
den körningen. Räknar meningen bara kvarvarande verkliga förekomster ska raden som
dokumenterar mönstret uteslutas explicit och uteslutningen skrivas ut i kommandot.
Ett antal som ändras av att man skriver ned det ska ersättas med ett påstående som
inte gör det: "varje kvarvarande träff är ett omnämnande av mekanismen, ingen är en
markör".

### 2026-09-10 — kod: kommentaren i app.js räknar upp två av filens fem användarvända strängar
**Vad gick fel:** `src/web/app.js` rad 12–13 lyder "De strängar i den här filen som
varken kommer från servern eller från `src/core/`. Båda står ordagrant i
`ARKITEKTUR.md` och får inte skrivas om." och följs av `GENERAL_ERROR` och
`EMPTY_STATE`. Filen har fem sådana strängar, inte två: `Ta bort` på rad 73 samt
etiketterna `Per månad: ` på rad 87 och `Per år: ` på rad 88, varav de två sista
lades till i samma paket som gjorde kommentaren till plural. Körd: en sökning efter
strängliteraler med svenska ord i `src/web/app.js` ger rad 17, 18, 73, 87 och 88.
**Varför:** Kommentaren skrevs om från "Enda strängen i den här filen…" till "De
strängar…" när `EMPTY_STATE` tillkom, alltså i samma ändring som lade till två nya
användarvända strängar en skärmhöjd längre ned. Omskrivningen såg ut som en ren
pluralböjning och prövades bara mot de två konstanter som stod direkt under den;
ingen sökte i filen efter övriga strängar. Följden är att den enda mening i filen
som markerar en sträng som "får inte skrivas om" utesluter tre av fem.
**Regel framåt:** En kommentar som räknar upp något i sin egen fil ("de enda", "de
strängar", "båda", "alla tre") ska verifieras med en sökning i filen i samma
ändring, och sökningen skrivs ut i redovisningen. Går uppräkningen inte att hålla
uppdaterad ska den formuleras utan antal ("Strängar mot användaren som varken
kommer från servern eller från `src/core/` står ordagrant i `ARKITEKTUR.md` och får
inte skrivas om") — ett krav utan siffra blir inte falskt av nästa tillägg.

### 2026-09-10 — kod: uppräkningen "enda strängen" rättades i app.js och lämnades kvar i tests/app.test.js
**Vad gick fel:** Rättningen av posten `2026-09-10 — kod: kommentaren i app.js
räknar upp två av filens fem användarvända strängar` skrev om `src/web/app.js`
rad 12–17 till en uppräkning utan antal, men samma påstående står kvar i
`tests/app.test.js` rad 24: `// Enda strängen i app.js som varken kommer från
servern eller från src/core/.` — och den filen ändrades i samma runda. Körd mot
det frysta trädet: `src/web/app.js` har sex sådana strängar (rad 21
`GENERAL_ERROR`, rad 22 `EMPTY_STATE`, rad 26 `UNKNOWN_TOTAL`, rad 81 `'Ta bort'`,
rad 95 `Per månad: `, rad 96 `Per år: `), och fyra av dem skrivs ut i testfilen
själv — rad 388, 392, 453, 477 och rad 493, där `const UNKNOWN_TOTAL` med värdet
`\u2013` lades till i den här rundan, 469 rader under meningen som säger att den
inte finns.
**Varför:** Lärdomens "Vad gick fel" namngav `src/web/app.js` rad 12–13, och
rättningen gjordes mot den adressen i stället för mot påståendet. Meningen i
testfilen är ordagrant samma fel med samma ord, men den stod inte i posten och
söktes därför aldrig upp: `grep -rn "Enda strängen" src tests` var en körning som
ingen gjorde. Andra gången samma rättning görs på ett av två ställen
(`2026-09-07 — dokumentation: rättningen av "beskriver kod som inte längre ser ut
så" gjordes till hälften`).
**Regel framåt:** Rätta ett felaktigt påstående genom att söka på påståendets egna
ord i hela trädet, aldrig bara på den adress lärdomen råkar namnge: kör
`grep -rn "<fem ord ur den falska meningen>" src tests ARKITEKTUR.md` före
rättningen och igen efteråt, och klistra in båda utfallen. Antalet träffar ska
vara noll i den andra körningen. Lägger samma paket till ett nytt exemplar av det
uppräknade (här `UNKNOWN_TOTAL` i testfilen) räknas rättningen som ogjord.

### 2026-09-10 — dokumentation: det hårda blanksteget rättades till ett osynligt U+00A0, som filen själv förbjuder
**Vad gick fel:** Rättningen av posten `2026-09-10 — dokumentation: kravlistan för
paket 6 skriver formatSek-utdata med vanligt mellanslag` bytte U+0020 mot ett rått
U+00A0 i `ARKITEKTUR.md` rad 2073, 2074 och 2077 i stället för mot escapen
`\u00a0`. Antalet råa förekomster i filen gick därmed **upp** från `2` till `5`:
kommandot `grep -cP` med mönstret för U+00A0 gav `2` i runda 1 och ger `5` nu, med
träffar på rad 2073, 2074, 2077, 3407 och 3431. Filen förbjuder det själv på rad
2488–2489: "Varje jämförelse mot `formatSek`, i kod eller i test, skrivs därför
med escapen `\u00a0`, aldrig med ett vanligt mellanslag", och rad 3483 — skriven i
samma runda, i det nya avsnittet "Vyn när en hämtning misslyckas" — skriver samma
sträng rätt, med escapen. Samma sträng har alltså två skrivsätt i ändringar från
samma paket.
**Varför:** Posten formulerade felet som "strängen matchar inte det `formatSek`
ger", och rättningen löste just det: strängarna är nu rätt som *innehåll*. Postens
"Regel framåt" gällde *skrivsättet* ("får aldrig stå som ett osynligt U+00A0") och
den halvan lästes inte, eftersom ett rått U+00A0 ser exakt ut som ett vanligt
mellanslag i editorn — rättningen syns inte i en genomläsning och kan bara
upptäckas av kommandot posten skrev ut. Kommandot kördes aldrig efter rättningen.
**Regel framåt:** En rättning som gäller ett osynligt tecken redovisas med samma
mätning före och efter, aldrig med en genomläsning: kör `grep -cP` med mönstren
för U+00A0 och U+2212 mot `ARKITEKTUR.md` före ändringen och efter, och klistra in
båda talen. Talet efter ska vara lägre eller lika; blir det högre är rättningen
felaktig oavsett hur strängen läser. Skriv aldrig ett tecken utanför ASCII i en
sträng som en funktion producerar — använd escapen (`\u00a0`, `\u2212`, `\u2013`)
och låt brödtexten intill namnge kodpunkten.

### 2026-09-10 — test: raden som tömmer #empty-state i clearView överlever mutation, och mutationskravet träffar bara den andra kopian
**Vad gick fel:** `src/web/app.js` rad 129, som sätter `#empty-state` till den
tomma strängen i den nya `clearView`, kan tas bort utan att något test faller:
`npm test` ger `tests 267, pass 267, fail 0` och `EXIT=0`. Instrumenterad med en
utskrift först i `clearView` körs funktionen exakt två gånger i hela sviten, och
båda gångerna är `#empty-state` redan tomt — raden skriver alltså aldrig över
något. Den indata som når raden i verksam form är konstruerad och körd: tom lista
vid start (tomläget skrivs), `POST` som ger `201`, omhämtningen ger `500`. Med
raden ger vyn `empty-state = ""`; utan raden ger den
`empty-state = "Du har inga poster ännu. Lägg till din första utgift ovan."`
samtidigt som båda totalerna visar `\u2013`, alltså två motsägande påståenden på
skärmen — precis det `ARKITEKTUR.md` rad 3482 gör bindande ("`#empty-state` | den
tomma strängen | ... ett **påstående om datafilen**"). Mutationskravet (b) i
kravlistan, rad 2086–2088, lyder "ta bort **raden** som sätter `#empty-state` till
den tomma strängen" i singular, men efter paket 6 finns två sådana rader (rad 115
i `renderEntries` och rad 129 i `clearView`); den mutationen fäller
`✖ en lista med en post tömmer tomläget` och lämnar rad 129 oprövad.
**Varför:** De två nya testfallen prövar `#empty-state` med en likhet mot tomma
strängen i lägen där elementet redan är tomt: i punkt (17) har det aldrig
skrivits, i punkt (18) har `renderEntries` just satt det till tomt i sin
`else`-gren. Assertionen är alltså sann av sig själv och kan bara fälla en
mutation som skriver *fel* text — mutationen "sätt `EMPTY_STATE` i stället" fäller
båda testfallen, men "ta bort raden" gör det inte. Mutationslistan hämtades ur
`ARKITEKTUR.md`, som skrevs innan den andra kopian av raden fanns, i stället för
ur den ändrade filen. Sjunde gången ett delvillkor i projektet visar sig oskyddat
av något test.
**Regel framåt:** En assertion som kräver att ett element är tomt räknas inte som
skydd för raden som tömmer det förrän testet har försatt elementet i ett
**icke-tomt** läge först. Skriv testfallet så att det synliga tillståndet före
anropet är det motsatta av det förväntade efter, och kör mutationen "ta bort
raden" — inte bara "skriv fel värde". Ett mutationskrav i `ARKITEKTUR.md` som
säger "raden" i bestämd form singular ska verifieras med en `grep` efter radens
text i filen i samma paket; ger sökningen fler än en träff skrivs kravet om till
en mutation per träff, med en kryssrad för var och en.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-10 — kod: kommentaren i loadAndRender påstår att ordningen är bindande och namnger fel gren
**Vad gick fel:** `src/web/app.js` rad 169–172 lyder "Ordningen är bindande i den
avvisade grenen — `clearView` rör inte felrutan, men `showErrors` börjar med
`clearErrors`, så feltexten måste skrivas efteråt." Båda leden är motbevisade av
en körning. (1) Ordningen är inte bindande: satsparet i `catch`-grenen bytt till
omvänd ordning **och** satsparet i grenen för status ≠ 200 bytt till omvänd
ordning, båda samtidigt, ger `tests 267, pass 267, fail 0` och `EXIT=0` på hela
sviten. (2) Meningen namnger fel gren: "den avvisade grenen" är `catch`-grenen på
rad 177–181, och där finns ingen `showErrors` — den står i grenen för status ≠ 200
på rad 184–188. `clearView` skriver bara till `#entry-list`, `#empty-state`,
`#total-monthly` och `#total-yearly`, medan `showErrors` och `FORM_ERROR` skriver
till `#form-error` och `#error-<fält>`; mängderna är disjunkta, så ordningen kan
inte spela roll i någondera grenen. Uppmätt med DOM-attrappen: ett fältfel och en
allmän text satta för hand före en borttagning vars omhämtning ger `500` gav
efteråt `form-error = "SERVERTEXT"` och tomt fältfel för `name` — och det är
`removeEntry`s eget `clearErrors()` som tömde fältfelet, inte `clearView`.
**Varför:** Kommentaren skrevs för att motivera var `clearView()`-anropen
placerades, och motiveringen lånades från den gren där `clearErrors` finns till
den gren där den inte finns. Ordet "bindande" skrevs utan att ordningen kastades
om och kördes — samma grundorsak som `2026-09-07 — dokumentation: en kodkommentar
i server.js påstår "uppmätt" något som en mutationskörning motsäger`. En kommentar
som säger "bindande" läses av nästa byggare som att ett test skyddar ordningen;
inget gör det.
**Regel framåt:** Ordet "bindande" i en kodkommentar i `src/` kräver den
mutationskörning som visar det: skriv ut mutationen och utfallet på formen
`mutation: <gammalt> -> <nytt> ger EXIT=<kod>, faller <testnamn>`. Passerar sviten
ska ordet strykas och kommentaren skrivas om till vad ordningen faktiskt gör.
Namnger en kommentar en gren ("den avvisade grenen", "grenen för status ≠ 200")
ska den konstruktion motiveringen bygger på (`clearErrors`, `showErrors`) finnas i
just den grenen — kontrollen är att läsa grenens rader och räkna upp vilka element
varje sats skriver till.

### 2026-09-10 — dokumentation: "det är punkt (13) som är dess test" prövades inte med den mutation punkt (14) prövades med
**Vad gick fel:** `ARKITEKTUR.md` rad 3390–3392, skriven för att rätta lärdomen
`2026-09-10 — test: förbudet mot att summera kolumnen skyddas bara för
månadstotalen`, avslutar "Kravet på `app.js` står kvar oförändrat — totalerna
hämtas ur de två exporterna — men det är punkt (13), inte punkt (14), som är dess
test." Punkt (13) fäller inte mutationen heller. Körd på det frysta trädet:
årstotalens uttryck bytt mot en `reduce` över `yearlyOre` per post ger
`tests 267, pass 267, fail 0` och `EXIT=0`, utan en enda kryssrad — punkt (13):s
testfall `totalrutan visar totalMonthlyOre och totalYearlyOre för hela listan`
jämför mot ett anrop av `totalYearlyOre`, och de två uttrycken ger samma tal.
Kravets årshalva har alltså fortfarande inget test, och dokumentet påstår nu att
den har ett.
**Varför:** Stycket redovisar korrekt *varför* punkt (14):s form inte går att
skriva för årshalvan, och drog därefter slutsatsen att en annan befintlig punkt
måste vara skyddet — utan att köra samma mutation mot den. Den ursprungliga
lärdomens "Regel framåt" pekade ut ett annat svar ("då ska skyddet skrivas som en
kontroll av källtexten i stället ... läs `src/web/app.js` och kräv att `reduce`
och `for` inte förekommer i samma sats som `TOTAL_MONTHLY` eller `TOTAL_YEARLY`"),
och det alternativet varken byggdes eller avfärdades skriftligt. Ett falskt
påstående ersattes alltså av ett annat falskt påstående om samma krav.
**Regel framåt:** Flyttas ett skydd från en testpunkt till en annan i
`ARKITEKTUR.md` ska den mutation som avslöjade luckan köras mot den nya punkten i
samma ändring, och kryssraden klistras in. Ger körningen `fail 0` får meningen
"det är punkt N som är dess test" inte skrivas — skriv i stället ut att kravet
saknar test och vilken form skyddet ska ta. En lärdoms "Regel framåt" som
föreskriver en konkret konstruktion ska antingen byggas eller avfärdas med skäl i
beslutsloggen; att lämna den obesvarad räknas som att lärdomen inte är åtgärdad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-10 — process: git checkout -- kastade paket 6:s ospårade arbete på en radslutsdiagnos som är falsk
**Vad gick fel:** Byggaren körde mitt i paket 6 `git checkout -- src/web/app.js` i
tron att `git diff HEAD` visade en skillnad som berodde på radslut. Kommandot
återställde filen till paket 5-versionen i `ced5661` och kastade paket 6:s
ändringar utan fråga och utan möjlighet att ångra — filen var ospårat ändrad, så
varken `git stash` eller `git reflog` kunde nå den. Diagnosen är motbevisad på den
här maskinen: `core.autocrlf` är `true` och `.gitattributes` saknas, arbetsträdets
`src/web/app.js` har enbart LF medan HEAD-versionen checkas ut med CRLF, och ändå
ger `git diff HEAD -- src/server/api.js` — en fil i exakt samma läge men utan
innehållsändring — `0` rader. Git normaliserar radsluten före jämförelsen, så
radslut kan aldrig ensamma ge en diff. Den diff byggaren såg var 70 rader (60
tillagda, 5 borttagna), alltså paket 6:s verkliga arbete. Det enda som verkligen
rörde radslut var varningen `warning: in the working copy of 'src/web/app.js', LF
will be replaced by CRLF the next time Git touches it`, som gäller en framtida
skrivning och inte den visade diffen. Utfallet blev den här gången ingen förlust:
granskarens jämförelse av `src/web/app.js` mot runda 1-kopian (verifierad mot
`granskning-fore.sha256`) ger 31 tillagda rader och exakt två borttagna, och de
två är den kommentar som skulle skrivas om.
**Varför:** `git checkout --` skiljer inte på "återställ en spårad ändring jag inte
vill ha" och "kasta arbete som aldrig blivit incheckat", och paket 6:s filer var
ändrade utan commit sedan paket 5. Varningen om CRLF står i utdatan från samma
kommandon som visar diffen, så den läses som en förklaring till diffen i stället
för som en upplysning om nästa skrivning. Att byggaren hade en fryst kopia var en
tillfällighet som räddade paketet, inte en del av arbetsgången.
**Regel framåt:** Kör aldrig `git checkout --`, `git restore` eller
`git reset --hard` mot en fil som har ospårade ändringar från det pågående
paketet. Ska en ändring undersökas: kopiera först filen till scratchpad-katalogen
och redovisa kopians `sha256sum`, och gör därefter jämförelsen mot kopian.
Misstänks radslut ligga bakom en diff är kontrollen att jämföra antalet `+`- och
`-`-rader från `git diff HEAD -- <fil>` med samma antal från `git diff -w HEAD --
<fil>`: är talen lika beror diffen inte på blanktecken, och `warning: LF will be
replaced by CRLF` är då inte förklaringen. Varje paket som ändrar filer utan att
committa dem tar en kopia av de ändrade filerna innan något git-kommando som
skriver i arbetsträdet körs.

### 2026-09-11 — dokumentation: det osynliga blanksteget rättades i dokumentet och lämnades kvar i testfilen
**Vad gick fel:** Rättningen av lärdomen 2026-09-10 (det hårda blanksteget
skrevs som ett osynligt U+00A0) kördes bara mot `ARKITEKTUR.md`. Efteråt gav en
sökning över hela trädet noll råa U+00A0 i dokumentet men **elva** i
`tests/app.test.js` — rad 269, 405, 406, 437, 442, 447 och 462–464, bland dem
`assert.equal(celltext(rad, 'entry-amount'), '1 234,50 kr');` med två osynliga
tecken i källan. `ARKITEKTUR.md` rad 2507 säger att tecknet "i dokument eller i
test, skrivs därför med escapen `\u00a0`", så regeln pekade ut testfilen lika
uttryckligen som dokumentet.
**Varför:** Fyndet var formulerat som "rad 2073, 2074, 2077 i `ARKITEKTUR.md`",
och rättningen kördes mot den fil raderna låg i. Ett sökande efter samma tecken i
de andra filer regeln nämner gjordes aldrig, eftersom fyndets ordalydelse — inte
regelns — styrde rättningens omfång. Det är samma grundorsak som posten
2026-09-07 ("rättningen av 'beskriver kod som inte längre ser ut så' gjordes till
hälften"): en post som räknar upp ett ställe åtgärdas på det stället, och
ingenting i arbetsgången tvingar fram en sökning efter de övriga. Tredje gången
samma tecken är fel i den här filen på tio dagar: 2026-09-02 (U+0020 där
`formatSek` ger U+00A0), 2026-09-10 (rått U+00A0 där escapen krävs), och nu.
**Regel framåt:** Rätta efter **regeln**, inte efter fyndets radnummer. En regel
som nämner fler än en fil ska rättas med en sökning över samtliga filer den
nämner, och sökningen klistras in i redovisningen — här
`grep -rn $'\xc2\xa0' ARKITEKTUR.md LARDOMAR.md CLAUDE.md src tests`, som ska ge
noll träffar. Ett tecken utanför ASCII i en strängliteral eller i ett dokument
skrivs alltid med escapen; är tecknet en del av det som prövas ska kodpunkten
dessutom stå utskriven intill.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.
**Efterskrift 2026-09-11:** posten ovan skrevs med två råa U+00A0 i sin egen
text — ett i citatet av regeln, ett i det föreskrivna sökkommandot — och fyndet
inträffade alltså en fjärde gång i den mening som förbjuder det. Kommandot var
dessutom oanvändbart: `grep -rnP '\xc2\xa0'` ger `exit 1` och noll träffar på
den här maskinen, medan `grep -rn $'\xc2\xa0'` ger `exit 0` och de två
raderna. Båda är rättade. Det är själva skälet till att regeln behöver ett test:
ett tecken som inte syns går inte att läsa sig till, inte ens av den som just
skrivit ned att det inte går att läsa sig till.

### 2026-09-12 — schedule: klampningsregeln i loopkroppen fälls inte av någon mutation
**Vad gick fel:** Raden `occurrence = addMonthsClamped(entry.startDate, k * step);`
inuti `while`-loopen i `src/core/schedule.js` rad 77 kan bytas mot
`occurrence = addMonthsClamped(occurrence, step);` — alltså mot precis det
`ARKITEKTUR.md` rad 955–958 förbjuder ("Klampningen utgår **alltid från
startdatumets ursprungliga dag** — aldrig från föregående klampade resultat") och
som kommentaren på rad 73–74 i samma fil påstår ("Klampningen räknas om från
startDate varje varv och aldrig från föregående occurrence") — och `npm test` ger
då `tests 331, pass 331, fail 0` och `EXIT=0` utan en enda kryssrad. Mutationen
är ändå synlig för användaren: en kvartalspost med `startDate: '2026-01-31'`
avläst `2026-06-15` ger `2026-07-31` med koden och `2026-07-30` med mutationen.
Instrumenterad i en kopia kördes loopkroppen 74 gånger i hela sviten, och i
0 av dem skilde sig `addMonthsClamped(entry.startDate, k * step)` från
`addMonthsClamped(föregående occurrence, step)`.
**Varför:** Facittabellens rad `2026-01-31 | monthly | 2026-03-01 | 2026-03-31 |
klampningen smittar inte vidare` (`ARKITEKTUR.md` rad 988) och testet
`nextDueDate klampar från startdatumets dag i varje period, aldrig från
föregående resultat` (`tests/schedule.test.js` rad 88) prövar båda regeln — men
för alla deras indata svarar steg 2 (`k = Math.floor(diff / step)`) direkt
och loopen körs aldrig. För `monthly` är det ingen tillfällighet utan en följd av
algoritmen: loopen körs bara när `today.day > occurrence.day`, och när dagen har
klampats är `occurrence.day` månadens sista dag, alltså aldrig mindre än
`today.day`. Klampning och loop kan för `monthly` därför inte inträffa samtidigt;
bara `quarterly` och `yearly` når kombinationen, och inget testfall har ett
`today` som ligger mitt i en sådan period. Regeln är alltså testad på den ena av
sina två kodvägar, och testets namn ("i varje period") döljer det.
**Regel framåt:** Ett villkor som står i både en snabbväg och en korrigerande
loop ska ha ett testfall som kör loopen. Innan ett sådant test räknas som skrivet
ska loopkroppen instrumenteras i en kopia av trädet med en utskrift av både det
faktiska och det förbjudna uttrycket, hela sviten köras, och redovisningen visa
minst ett varv där de två skiljer sig — skrivs `SKILJER` noll gånger är regeln
otestad oavsett hur många rader facittabellen har. För `nextDueDate` är det
obligatoriska fallet `startDate: '2026-01-31'`, `interval: 'quarterly'`,
`today: '2026-06-15'` med svaret `2026-07-31`, och mutationen
`addMonthsClamped(entry.startDate, k * step)` till `addMonthsClamped(occurrence, step)`
ska ge `EXIT=1` med just det testets kryssrad inklistrad.

### 2026-09-12 — gränssnitt: renderUpcomings två nollställningar överlever mutation och kortet motsäger sig självt
**Vad gick fel:** Två rader i `renderUpcoming` (`src/web/app.js`) kan tas bort
utan att något test faller. (1) `UPCOMING_LIST.replaceChildren();` på rad 149
borttagen ger `tests 331, pass 331, fail 0` och `EXIT=0`; mätt med den
incheckade DOM-attrappen blir följden att en lyckad omhämtning efter en
borttagning visar `postlista=1` men `upcoming=3` med namnen
`["Hyra","El","Hyra"]` — alltså en dragning för en post användaren just tagit
bort, plus en dubblett. (2) `else`-grenen på rad 164–166
(`UPCOMING_EMPTY.textContent = '';`) borttagen ger samma gröna svit, och mätt med
attrappen står texten `Inga kommande dragningar ännu.` kvar samtidigt som
kortet visar en rad — medan `#empty-state` i samma vy korrekt töms, eftersom
paket 6:s motsvarande rad har ett test. Motsvarande mutation i `renderEntries`
(`LIST.replaceChildren();` borttagen) ger `EXIT=1` med två kryssrader; det är
alltså bara det nya kortet som står oskyddat.
**Varför:** Alla testfall som rör `#upcoming-list` och `#upcoming-empty` når dem
från ett orört utgångsläge: (21) och (22) renderar en enda gång, (23) renderar en
tom lista en enda gång, och de två `clearView`-fallen sätter utgångsläget via
`clearView`, inte via en andra `renderUpcoming`. `renderUpcoming` anropas därför
aldrig två gånger i rad med olika listor i hela sviten, och en assertion som
kräver att ett element är tomt är sann av sig själv när elementet aldrig har
skrivits. Det är ordagrant det lärdomen `2026-09-10 — test: raden som tömmer
#empty-state i clearView överlever mutation` beskriver, och byggaren tillämpade
den regeln — den citeras i `tests/app.test.js` rad 811–815 — men bara på de två
rader `ARKITEKTUR.md` rad 3696–3698 räknar upp som mutationer ("varje rad i
`clearView` som rör de två nya elementen"). Mutationslistan hämtades ur
dokumentet i stället för ur den ändrade filen, vilket lärdomen `2026-09-04 —
test: två konstruktioner i storage.js körs aldrig och överlever mutation`
förbjuder. Åttonde gången ett delvillkor i projektet visar sig oskyddat av något
test.
**Regel framåt:** Varje renderingsfunktion som skriver om en vy ska ha minst ett
testfall där den anropas två gånger med olika indata, och det andra anropets
utgångsläge ska vara det motsatta av det förväntade resultatet: en kortare lista
efter en längre (fälls av att `replaceChildren` saknas) och en icke-tom lista
efter en tom (fälls av att `else`-grenen saknas). Mutationslistan i paketets
redovisning genereras ur `git diff HEAD -- <fil>`: varje `if`, varje `else`,
varje `replaceChildren` och varje `textContent`-tilldelning i de ändrade raderna
räknas upp och prövas en och en med `EXIT` och kryssrad utskriven. En
mutationslista som står i `ARKITEKTUR.md` är ett minimum, aldrig en avgränsning.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-12 — test: språkargumentet 'sv' i localeCompare skyddas inte, eftersom maskinens eget språk är sv-SE
**Vad gick fel:** `compareUpcoming` i `src/core/schedule.js` rad 118 skriver
`a.entry.name.localeCompare(b.entry.name, 'sv')`, och `tests/schedule.test.js`
rad 272–273 motiverar argumentet med "localeCompare(b.name, 'sv') skrivs med
språket utsatt så att ordningen inte beror på maskinens systemspråk". Mutationen
som tar bort argumentet ger `tests 331, pass 331, fail 0` och `EXIT=0`. Skälet är
mätt: `new Intl.Collator().resolvedOptions().locale` ger `sv-SE` på den här
maskinen, så `'Ångbåt'.localeCompare('Zebra')` ger `1` — samma svar som med
`'sv'` — medan `'Ångbåt'.localeCompare('Zebra', 'en')` ger `-1`. Testet
`upcoming avgör lika datum med name i svensk ordning` kan alltså inte skilja de
två skrivsätten här, och dess två sista assertioner (rad 283–284) skickar in
`'sv'` själva och prövar därmed `String.prototype.localeCompare`, inte
`upcoming`. `app.js` körs i webbläsaren, vars standardspråk är användarens
webbläsarspråk: tas argumentet bort i ett senare paket sorteras kortet Kommande
dragningar efter engelsk ordning för varje användare med engelsk webbläsare, utan
att sviten säger något.
**Varför:** Testet prövar resultatet av sorteringen, och resultatet är
detsamma så länge körmiljöns standardspråk råkar sammanfalla med det utskrivna
språket. Ett testfall vars utfall beror på en egenskap hos maskinen är inget
skydd för den rad som finns just för att göra utfallet oberoende av maskinen —
samma grundorsak som `2026-09-07 — test: textspärren mot saveEntries i api.js går
förbi med ett alias`, där spärren prövades bara med den stavning den själv var
skriven för.
**Regel framåt:** Ett argument som finns för att göra ett utfall oberoende av
körmiljön får aldrig prövas genom utfallet ensamt. Skriv i stället ett testfall
som jämför mot den explicita kollatorn och mot ett motexempel:
`assert.equal(new Intl.Collator('sv').compare('Ångbåt', 'Zebra') > 0, true)`
tillsammans med
`assert.equal(new Intl.Collator('en').compare('Ångbåt', 'Zebra') < 0, true)`,
och asserta därefter att `upcoming` ger den svenska ordningen och att den
skiljer sig från den ordning `Intl.Collator('en')` ger för samma namn — då fäller
mutationen "ta bort `'sv'`" oavsett maskinens språk. Varje testfil som bygger på
`localeCompare`, `Intl`, `toLocaleString` eller tidszon ska dessutom skriva ut
`new Intl.Collator().resolvedOptions().locale` och
`Intl.DateTimeFormat().resolvedOptions().timeZone` i paketets redovisning, så att
det syns vilken miljö körningen mätte.

### 2026-09-12 — dokumentation: "omfattar den fem element" står tre rader ovanför en uppräkning med sex
**Vad gick fel:** `ARKITEKTUR.md` rad 3662 lyder "och efter paket 7 omfattar den
fem element:" och följs direkt av ett kodblock med sex rader — `#entry-list`,
`#empty-state`, `#total-monthly`, `#total-yearly`, `#upcoming-list` och
`#upcoming-empty`. Körd: `awk 'NR>=3664 && NR<=3671' ARKITEKTUR.md | grep -c '^#'`
ger `6`, och `clearView` i `src/web/app.js` rad 178–185 rör sex element. Koden
och uppräkningen stämmer; det är siffran i den bindande meningen som är fel.
**Varför:** Meningen skrevs om från paket 6:s fyra element och siffran räknades
upp med ett för `#upcoming-list` utan att `#upcoming-empty` räknades med, fast
båda står i uppräkningen på nästa rad. Det är exakt det fel lärdomen `2026-09-10
— dokumentation: "Två nya id:n" i samma stycke som kräver tre FakeElement`
beskriver, och den lärdomens regel ("Skriv aldrig ett antal ... när uppräkningen
står i samma stycke") följdes på rad 3677 i samma avsnitt — "Två nya id:n i
`index.html` betyder två nya `FakeElement`", som är rätt: `grep -o ' id="[^"]*"'
src/web/index.html | wc -l` ger `18` mot `16` för samma kommando mot
`git show dd5ddaf:src/web/index.html` — men inte tolv rader längre upp. Fjärde
gången ett antal i `ARKITEKTUR.md` är fel.
**Regel framåt:** En mening som inleder en uppräkning får inte bära
uppräkningens antal, oavsett om den är fetstilt eller vanlig brödtext: skriv
"och efter paket 7 omfattar den dessa element:" och låt blocket bära antalet.
Varje befintlig mening i filen som innehåller ett räkneord omedelbart före ett
kodblock eller en tabell ska prövas med ett kommando som räknar blockets rader,
och båda talen klistras in. Kontrollen körs på hela filen, inte bara på det
avsnitt paketet ändrar, med mönstret
`(två|tre|fyra|fem|sex|sju|åtta|nio|tio|[0-9]+) *(nya |sista |första )?(element|rader|id:n|fall|punkter|exporter|stavningar|ställen)`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-12 — dokumentation: fyra framtidspåståenden om paket 7 är nu falska, och den nya rutinen fångar inget av dem
**Vad gick fel:** `ARKITEKTUR.md` säger på fyra ställen att paket 7-arbetet ännu
inte är gjort, fast det är gjort: rad 94 "`dates.test.js`     Paket 2, byggs ut i
paket 7."; rad 1575–1576 "de fem exporter som tillkommer i paket 7 får sina
testfall i `tests/dates.test.js` i paket 7"; rad 2530 "De fem sista har sin
första användare i paket 7 och byggs där"; och skarpast rad 2552–2554 "Att paket
2-hälften är byggd och paket 7-hälften inte är **rätt tillstånd** i dag ...
i paket 7 utökas samma fil med testfall för de fem tillkommande". Körd:
`grep -o "^export \(function\|const\) [a-zA-Z_]*" src/core/dates.js` ger nio
exporter inklusive `toIsoDate`, `addMonthsClamped`, `compareIsoDates`,
`daysBetween` och `todayIso`, och `grep -c` i `tests/dates.test.js` ger `32`,
`36`, `19`, `27` respektive `20` träffar för samma fem namn. Den rutin
arkitekten skrev i samma runda för att fånga just den här sortens åldrade markör
— `grep -nE "\*\*[^*]+ i paket [0-9]" ARKITEKTUR.md`, rad 3822, med löftet på rad
3815–3816 att "En fjärde stavning ska träffas av samma kontroll utan att någon
ändrar den" — träffar ingen av de fyra raderna ovan:
`grep -nE "\*\*[^*]+ i paket [0-9]" ARKITEKTUR.md | grep -cE "^(94|1575|1576|2530|2552|2553|2554):"`
ger `0` och `exit 1`. Åttonde gången filen innehåller ett påstående om koden som
koden inte uppfyller.
**Varför:** Mönstret är förankrat i fetstilsmarkeringen, alltså i typografin,
medan rutinens egen text säger att det är rollen som avgör.
Filens tre tidigare stavningar råkade alla vara fetstilta, så förankringen såg ut
att vara gratis; men en åldrande markör kan lika gärna stå som vanlig brödtext i
presens eller futurum ("byggs där", "utökas", "får sina testfall", "är rätt
tillstånd i dag"), och då faller den utanför. Rutinen prövades bara mot de tre
stavningar som fanns när den skrevs — samma fel som lärdomen `2026-09-07 — test:
textspärren mot saveEntries i api.js går förbi med ett alias`: en spärr prövad
enbart med den stavning den själv är skriven för.
**Regel framåt:** En kontroll som ska fånga "varje markör oavsett stavning" ska
prövas med minst en stavning som inte liknar de redan kända, och den
stavningen ska tas ur filen som den ser ut i dag: innan rutinen skrivs ned körs
`grep -nE "paket [0-9]" ARKITEKTUR.md`, varje träff läses, och de träffar rutinen
missar räknas upp i beslutsloggen som antingen rättade eller undantagna med skäl.
Förankra aldrig ett sådant mönster i typografi (fetstil, backticks, rubriknivå) —
förankra det i orden som bär rollen. Den konkreta utökningen här är att köra
`grep -nE "(byggs|byggs ut|utökas|tillkommer|får sina|ska byggas|rätt tillstånd)[^.]{0,60}paket [0-9]|paket [0-9][^.]{0,40}(byggs|utökas|tillkommer)" ARKITEKTUR.md`
vid sidan av det befintliga kommandot, och att skriva om varje träff vars
paketnummer är påbörjat eller avslutat till dåtid med det körda utfallet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — dokumentation: U+2013 står rått i ARKITEKTUR.md, även i meningen som förbjuder det
**Vad gick fel:** `ARKITEKTUR.md` rad 3560 skriver kodblocket
`const UNKNOWN_TOTAL = '<rått U+2013>';` under rubriken "`UNKNOWN_TOTAL` är
`app.js`:s tredje egna sträng och bindande ordagrant", medan koden på
`src/web/app.js` rad 32 lyder `const UNKNOWN_TOTAL = '\u2013';` — det bindande
kodblocket är alltså inte det koden innehåller. Rad 3564 lyder "**Det skrivs med
escapen `<rått U+2013>` i koden, aldrig som det råa tecknet**", där ordet
"escapen" i meningen är själva råtecknet, och samma rå kodpunkt står även på rad
2084 och 3573 i påståenden om vad totalelementen visar. Verifierat med en sökning
efter byten `\xe2\x80\x93` i filen, rörledd genom `cat -v`, som ger `M-bM-^@M-^S`
på de fyra raderna. Felet finns sedan commit `dd5ddaf` (paket 6) och överlevde
granskningen av paket 7 i två rundor. Samma runda: `src/core/money.js` rad 15
skriver en negativ `formatSek`-sträng som `"<rått U+2212>0,00<U+0020>kr"`, där
`ARKITEKTUR.md` rad 2508 och 2516 kräver `"\u22120,00\u00a0kr"` — två avvikelser i
samma elva tecken. Träffarna på U+2013 i löptext (`1-60 tecken`, `paket 2-8`) och
i kommentarer i `src/` och `tests/` (`regel 1-3`, `Läs-ändra-skriv`) är typografi
och ligger utanför regeln; de fyra ovan och `money.js` rad 15 är strängar en
funktion producerar.
**Varför:** Regeln om osynliga tecken har hittills formulerats om ett tecken i
taget — `\u00a0` 2026-09-02, `\u00a0` igen 2026-09-10 och 2026-09-11, `\u2212`
2026-09-02 — och varje rättning har sökt efter just det tecken posten namngav.
`\u2013` fick sin egen regel på rad 3564 i paket 6 och bröts i samma mening, i
samma stund den skrevs, eftersom skribenten skrev *tecknet* där hen menade
*escapen* och skillnaden inte syns i en genomläsning. Sökningen efter U+00A0 körs
numera över hela trädet och ger noll träffar; ingen motsvarande sökning finns för
U+2013 eller U+2212, så de två tecknen har ingen mätning alls.
**Regel framåt:** Regeln gäller **varje** icke-ASCII-tecken som ingår i en sträng
en funktion producerar, inte det tecken som senast råkade bli fel. Kontrollen är
en enda sökning med alla tre kodpunkternas byten i en alternering
(`\xc2\xa0`, `\xe2\x80\x93`, `\xe2\x88\x92`) mot `ARKITEKTUR.md`, `src` och
`tests`, rörledd genom `cat -v`, och den körs innan varje paket lämnas vidare.
Varje träff ska antingen bytas mot escapen (`\u00a0`, `\u2013`, `\u2212`) eller
stå på en rad där den är ren typografi i löptext (intervall, tankstreck), och den
bedömningen skrivs ut per träff i redovisningen. Ett kodblock i `ARKITEKTUR.md`
som sägs vara "bindande ordagrant" ska jämföras byte för byte mot raden i `src/`
det beskriver, med båda raderna körda genom `cat -v` och utdatan inklistrad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — dokumentation: fem antal skrevs in i ARKITEKTUR.md utan kommandot, och två av fem stämmer inte
**Vad gick fel:** Rättningen av framtidspåståendena om `dates.js` skrev in i
`ARKITEKTUR.md` rad 2553–2560: "en räkning av `toIsoDate`, `addMonthsClamped`,
`compareIsoDates`, `daysBetween` och `todayIso` i `tests/dates.test.js` ger `32`,
`36`, `19`, `27` respektive `20` träffar". Ordet "träffar" har två läsningar och
talen stämmer bara för den ena. Körd på det frysta trädet: `grep -c` ger
`32 36 19 27 20`, medan `grep -o` rörledd till `wc -l` ger `32 37 19 27 21` —
`addMonthsClamped` och `todayIso` skiljer sig, eftersom två rader i filen
innehåller namnet två gånger. Kommandot som gav talen står inte utskrivet, så en
läsare kan inte avgöra vilken läsning som gäller och får `36` mot `37` när hen
kontrollerar.
**Varför:** Posten 2026-09-07 (antalet markörer räknades utan alla böjningsformer)
gav regeln "Ett antal i `ARKITEKTUR.md` ska alltid skrivas tillsammans med det
kommando som gav antalet, ordagrant och körbart". Rättningen skrev talen men
beskrev kommandot i prosa ("en räkning av X ger N träffar"), och prosa är precis
det formatet regeln finns för att ersätta: ett tal utan sitt kommando är inte
kontrollerbart, och "träffar" är dessutom tvetydigt på just den punkt där de två
kommandona ger olika svar. Femte gången ett antal i den här filen är fel
(2026-09-07, 2026-09-10 två gånger, 2026-09-12).
**Regel framåt:** Ett antal i `ARKITEKTUR.md` skrivs aldrig med ordet "träffar"
eller "förekomster" utan det kommando som producerade det, i en form som går att
klistra in i ett skal: `grep -c` ger rader, `grep -o` rörledd till `wc -l` ger
förekomster, och de två är olika tal. Skriv ut vilket av dem som avses genom att
skriva ut kommandot, kör det efter att meningen är färdig, och klistra in utdatan.
Ska antalet bara visa att något finns i filen ska meningen skrivas utan tal
("varje namn i blocket ovan förekommer i `tests/dates.test.js`") — ett påstående
utan siffra blir inte fel av nästa tillägg.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — test: samma bindande användartext fick två skrivsätt i tests/app.test.js
**Vad gick fel:** Det nya testfallet `en sparning med lyckad omhämtning tar bort
tomtexten ur #upcoming-empty` skriver på `tests/app.test.js` rad 943
`'Inga kommande dragningar \u00e4nnu.'`, medan rad 808 och 827 i samma fil skriver
samma sträng rått (`ännu`), liksom ägaren `src/web/app.js` rad 28 och den bindande
texten i `ARKITEKTUR.md` rad 3660. Följden är mätt:
`grep -rn "Inga kommande dragningar ännu." src tests ARKITEKTUR.md` ger fyra
träffar — `src/web/app.js:28`, `tests/app.test.js:808`, `tests/app.test.js:827`
och `ARKITEKTUR.md:3660` — och missar rad 943. En framtida ändring av texten
rättar alltså tre av fyra assertioner och lämnar den fjärde med den gamla
lydelsen. Samma runda skrevs `'listan h\u00e4mtades inte om efter borttagningen'`
och `'listan h\u00e4mtades inte om efter sparningen'` med escape, medan 31 andra
assertionsmeddelanden i samma fil och alla fyra nya testnamn skriver `ä` rått.
**Varför:** Kommentaren över rad 941–942 åberopar lärdomen 2026-09-11 med
motiveringen "ett tecken utanför ASCII i en strängliteral går inte att se i en
genomläsning". Den motiveringen gäller *osynliga* tecken — U+00A0, U+2013, U+2212
— och `ä` är inte ett av dem: det syns, det skiljer sig från sina grannar, och
`ARKITEKTUR.md` rad 2508 och 2516 avgränsar escape-kravet till `formatSek`:s
blanktecken och minustecken. Regeln tillämpades alltså på tecknets *kodpunkt* i
stället för på dess *roll*, och bara på tre av filens många strängar — och just
den ena av de tre är en kopia av en bindande text som redan har en ägare. Tredje
gången samma sträng får två skrivsätt i samma ändring (2026-09-10, 2026-09-11).
**Regel framåt:** Escape används för tecken som inte går att se (U+00A0, U+2013,
U+2212 och liknande), aldrig för bokstäver i svenska ord. En sträng som redan har
en ägare i `src/` skrivs i ett test **tecken för tecken som ägaren skriver den**,
så att en sökning på hela strängen i `src`, `tests` och `ARKITEKTUR.md` hittar
varje ställe den prövas; kontrollen är att köra just den sökningen och kräva lika
många träffar som det finns assertioner mot strängen. Blir en sträng olika skriven
på två ställen i samma fil är det ett fel oavsett vilket av skrivsätten som är
rätt.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — test: steg 2 i nextDueDate kan tas bort utan att något test faller, och det nya fallet påstår sig förankra k
**Vad gick fel:** `ARKITEKTUR.md` rad 980–981 är bindande och står under
"Konsekvenser som följer av algoritmen och som **ska testas i paket 7**":
"Startdatum flera perioder tillbaka → steg 2 hoppar direkt till rätt trakt, steg 3
justerar. Inget varv-för-varv-räknande från 1970." Ingen sådan test finns. Körd
mutation på det frysta trädet: `src/core/schedule.js` rad 69,
`let k = Math.max(0, Math.floor(diff / step));` bytt mot `let k = 0;`, ger
`npm test` med `ℹ tests 335`, `ℹ pass 335`, `ℹ fail 0` och `EXIT=0` — algoritmen
räknar då varv för varv från 1970 (679 varv för testets egen post) utan att ett
enda testfall märker det, inklusive fallet som heter `nextDueDate hoppar direkt
till rätt trakt för en start långt tillbaka`, som bara asserterar returvärdet. Det
nya fallet `nextDueDate klampar från startDate också i korrigeringsloopen` skriver
`assert.equal(nextDueDate(kvartal, '2026-04-30'), '2026-04-30', 'k = 1 ger den
klampade 2026-04-30')` och motiverar raden i kommentaren med "så att k:s värde
inte bara står i en kommentar". Assertionen kan inte se `k`: med `let k = 0;`
returnerar samma anrop fortfarande `2026-04-30` (loopen går från 0 till 1), så
raden passerar med varje `k`-uttryck som ger rätt slutvärde.
**Varför:** `k` är modulintern och syns aldrig i en returvärdesassertion, och steg
2 är en ren optimering: en uttömmande körning över `monthly`, `quarterly` och
`yearly` med startdatum 2022–2028 och dagens datum 2022–2031 ger noll indata där
`let k = 0` ändrar svaret. Egenskapen som ska skyddas är alltså inte ett värde
utan ett **arbete** — antalet varv — och ingen assertion i projektet mäter arbete.
Kravraden i `ARKITEKTUR.md` skrevs som en konsekvens i en punktlista och fick
aldrig en rad i någon mutationslista, så byggaren namngav i stället en
värdeassertion som bevis. Åttonde gången ett villkor i projektet visar sig
oskyddat av något test.
**Regel framåt:** En egenskap som inte syns i ett returvärde ska mätas, inte
påstås. `tests/schedule.test.js` ska räkna loopvarven: gör `occurrence`-steget
observerbart genom att `nextDueDate` tar emot `addMonthsClamped` som ett
injicerbart argument med `addMonthsClamped` som förval, och asserta att ett anrop
med `startDate: '1970-01-31'` och `interval: 'monthly'` gör **högst 3** anrop.
Mutationen `let k = Math.max(0, Math.floor(diff / step));` till `let k = 0;` ska
ge `EXIT=1` och fälla just det fallet, med kryssraden inklistrad. Ett
assertionsmeddelande får aldrig namnge en modulintern variabel (`k = 1 ger …`)
förrän en mutation av just den variabelns uttryck har fällt just den raden; går
mutationen inte att fälla ska meddelandet skrivas om till det assertionen faktiskt
prövar.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — test: fyra obligatoriska testfall byggdes utan sin rad i ARKITEKTUR.md, och två av dem numrerar punkter som inte finns
**Vad gick fel:** `tests/app.test.js` rad 879 och 924 inleder de två nya fallen
med `// (24)` respektive `// (25)`, vilket i det här projektet är hänvisningen
till en numrerad punkt i kravlistan för filen. Punkterna finns inte:
`grep -c "(24)" ARKITEKTUR.md` och `grep -c "(25)" ARKITEKTUR.md` ger båda `0`,
medan varje nummer `(1)`–`(23)` ger minst en träff, och `ARKITEKTUR.md` rad 3696
slår fast att paket 7:s kravlista är "punkt (21)–(23)". De två nya
`schedule`-fallen är i samma läge utan att ha ett nummer alls:
`grep -n "schedule.test.js" ARKITEKTUR.md` ger en enda träff, raden i trädvyn, så
filen har ingen kravlista och ingen mutationslista. Fallen är inte valfria — var
och en av de fyra är det enda som fäller en mutation:
`UPCOMING_LIST.replaceChildren()` borttagen, `else`-grenens
`UPCOMING_EMPTY.textContent = ''` borttagen,
`addMonthsClamped(entry.startDate, k * step)` på rad 77 bytt mot
`addMonthsClamped(occurrence, step)`, och `'sv'` struket ur `localeCompare`,
samtliga `EXIT=1` med de nya testfilerna och `EXIT=0` med förra rundans.
Kollationsfallet bygger dessutom på en konstruktion som är ny i projektet —
`String.prototype.localeCompare` och `Intl.Collator` ersätts under sorteringen —
och den står inte beskriven någonstans i det bindande dokumentet.
**Varför:** Kravlistan skrevs när paketet planerades, och granskningen som krävde
de fyra fallen kom efteråt; byggaren fortsatte numreringen i testfilen i stället
för att lämna tillbaka till arkitekten för nya punkter. Ett nummer utan punkt är
värre än inget nummer: det ser ut som en hänvisning och får nästa läsare att tro
att kravet är nedskrivet. Det är samma mönster som posten 2026-09-07 om den
fjärde hängningsspärren, där en ny testkonstruktion byggdes utan den rad
`ARKITEKTUR.md` kräver för den, och `CLAUDE.md` säger att `ARKITEKTUR.md` ändras
först och byggs sedan.
**Regel framåt:** Ett testfall som en granskning kräver får inte skrivas förrän
det har en punkt i kravlistan i `ARKITEKTUR.md`, med numret, mutationen det ska
fälla och det förväntade felmeddelandet utskrivna. Innan en testfil lämnas vidare
plockas varje `(N)` ut ur filen med `grep -oE` och söks i `ARKITEKTUR.md`; ett
nummer utan träff stoppar paketet. En testfil som saknar kravlista i
`ARKITEKTUR.md` — här `tests/schedule.test.js` — ska få en innan nästa paket rör
den. Inför ett test en konstruktion projektet inte använder någon annanstans
(här: ersättning av inbyggda prototyper) ska den ha ett eget stycke i
`ARKITEKTUR.md` med syfte, återställning och det den inte kan upptäcka, innan
koden skrivs.

### 2026-09-14 — test: midnattsspärren står före den rendering det nya fallet asserterar på
**Vad gick fel:** `tests/app.test.js` rad 751–753 definierar
`kravIngenMidnatt(idag)` med kommentaren "Dagens datum läses en gång när posterna
byggs och en gång **efter körningen**". I det nya fallet `en borttagning med
lyckad omhämtning lämnar bara de kvarvarande posternas dragningar` anropas den på
rad 894, alltså efter den första renderingen men **före** klicket, omhämtningen
och den andra renderingen — och det är den andra renderingen assertionen på rad
912 prövar: `assert.deepEqual(namnen, upcoming(kvar, idag).map(...))`. Den
vänstra sidan renderas med `todayIso()` läst inne i `renderUpcoming` efter
klicket, den högra räknas med `idag` som lästes före. Passerar midnatt däremellan
byter raderna plats: körd med posterna testet använder (`monthly`, `Ström` med
`startDate` lika med idag och `Hyra` med idag plus en dag) ger
`upcoming(kvar, '2026-09-14')` ordningen `[ 'Ström', 'Hyra' ]` och
`upcoming(kvar, '2026-09-15')` ordningen `[ 'Hyra', 'Ström' ]`. Testet faller då
på en `deepEqual` över namnordning i stället för på spärrens egen text "testet
korsade midnatt mellan uppställningen och körningen". Samma placering i det andra
nya fallet, rad 940.
**Varför:** Spärren kopierades från punkt (21) och (22), där den står sist i
testet och där det bara finns en rendering — placeringen "efter `starta(...)`" är
då detsamma som "efter körningen". De nya fallen har två renderingar, och den
andra kommer efter ett `await flush()`; att kopiera radens *position* i stället
för dess *roll* flyttade spärren till ett ställe där den inte längre täcker det
den finns för. Att sannolikheten är liten gör felet svårare, inte mildare:
spärren finns just för att förvandla ett sällsynt fel till ett läsbart besked,
och där den står nu gör den det inte.
**Regel framåt:** En spärr mot att klockan tickar under ett test placeras efter
den **sista** klockläsning testet jämför mot, aldrig efter den första — i ett
test med två renderingar betyder det ett anrop efter varje `await flush()` som
utlöser en rendering. Kontrollen är mekanisk och körs när ett tidsberoende
testfall skrivs: räkna upp varje ställe i testet där produktionskoden läser
`todayIso()`, och kräv ett `kravIngenMidnatt`-anrop efter vart och ett. En
hjälpfunktion vars dokumentationskommentar säger "efter körningen" får inte
anropas mitt i körningen.

### 2026-09-14 — test: loopkroppens väg genom addMonths skyddas av inget test, och tas den bort överlever också den mutation (S3) byggdes för
**Vad gick fel:** Mutationen `occurrence = addMonths(entry.startDate, k * step);`
→ `occurrence = addMonthsClamped(entry.startDate, k * step);` i loopkroppen i
`src/core/schedule.js` rad 102 ger `tests 339, pass 339, fail 0` och `EXIT=0` —
ingen kryssrad. Den är beteendeidentisk, men den avväpnar hela paketets skydd:
körs den först och därefter `let k = Math.max(0, Math.floor(diff / step));` →
`let k = 0;` ger sviten `tests 339, pass 339, fail 0` och `EXIT=0`, medan samma
`k`-mutation ensam ger `EXIT=1` och `✖ nextDueDate hoppar till rätt period i
stället för att räkna varv för varv`. Kommentaren på rad 87–89 påstår att båda
vägarna behövs — "Går bara det ena genom parametern kan en räknande omslutning
inte skilja ett hopp från 674 varv" — och det är mätt falskt för den andra
halvan: med steg 2:s anrop återställt till `addMonthsClamped` och `k = 0` faller
testet fortfarande (`EXIT=1`, `fail 1`, samma kryssrad), eftersom loopkroppen då
räknar 679 anrop.
**Varför:** (S3) mäter med ett tak (`anrop <= 3`) på en indata där
korrigeringsloopen aldrig körs: `startDate: '1970-01-31'`, `monthly`, `today
2026-08-18` ger `occurrence = 2026-08-31 >= today`, alltså exakt ett anrop och
noll varv. Ett tak kan bara fällas nedifrån av fler anrop, aldrig av färre, så
varje ändring som gör att ett anrop slutar räknas är osynlig för fallet.
Loopkroppens routning är därmed den enda av de två som bär detektorn, och den är
den enda som inget testfall rör — kommentaren pekar dessutom ut fel halva som
bärande, så en framtida byggare som städar loopkroppen tillbaka till
`addMonthsClamped` får grön svit och tar bort skyddet i samma ändring. Åttonde
gången ett delvillkor i projektet visar sig oskyddat av något test.
**Regel framåt:** Ett tak på en räknare (`anrop <= N`) skyddar bara mot att
arbetet växer. Varje anropsställe som ska räknas ska därför dessutom ha en undre
gräns på en indata där just det stället körs: för (S3) betyder det ett andra fall
med en post vars korrigeringsloop kör minst ett varv — `startDate: '1970-01-15'`,
`monthly`, `today '2026-08-18'` ger två anrop — och en assertion `anrop >= 2` med
loopkroppen utpekad i meddelandet. Mät före rättningen hur många anrop varje
indata ger, och kräv att varje anropsställe i produktionskoden är det enda som
kan få någon av gränserna att brytas. En kommentar i `src/` som påstår att två
kodställen båda är nödvändiga ska skrivas med mutationsutfallet för vart och ett
utskrivet på formen `mutation: <gammalt> -> <nytt> ger EXIT=<kod>`; visar
körningen att bara det ena är bärande ska kommentaren skrivas om till det, inte
tvärtom.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — dokumentation: (S1):s mutation i ARKITEKTUR.md citerar ett uttryck som inte längre finns i koden
**Vad gick fel:** `ARKITEKTUR.md` rad 1100 är (S1)-raden i den bindande
mutationstabellen för `tests/schedule.test.js` och anger mutationen
`addMonthsClamped(entry.startDate, k * step)` i loopkroppen →
`addMonthsClamped(occurrence, step)`, men signaturändringen i samma paket skrev
om loopkroppen till `addMonths(entry.startDate, k * step)`. Körd på det frysta
trädet: `grep -n "addMonthsClamped(entry.startDate" src/core/schedule.js` ger
noll träffar, medan `grep -n "addMonths(entry.startDate" src/core/schedule.js`
ger rad 90 och 102. Mutationen går alltså inte att tillämpa ordagrant, trots att
avsnittet slår fast "Varje mutation körs en i taget". Samma föråldrade uttryck
står i `tests/schedule.test.js` rad 113.
**Varför:** Beslutet att injicera `addMonths` ändrade texten på båda
anropsställena, och de avsnitt som beskriver beslutet skrevs om — men
mutationstabellen tre skärmhöjder längre ned beskriver koden och lästes inte om
mot den. Regeln från 2026-09-07 ("Byter ett namn i `src/` ska
`grep -n "<gamla namnet>" ARKITEKTUR.md` köras och varje träff åtgärdas") gäller
namn; här bytte inte ett namn utan ett uttryck, och ingen sökning täcker det.
Åttonde gången `ARKITEKTUR.md` innehåller ett påstående om koden som koden inte
uppfyller.
**Regel framåt:** Varje mutation i en mutationstabell ska vara ett uttryck som
går att hitta i filen den gäller. Kontrollen är mekanisk och körs innan paketet
lämnas vidare: för varje rad i varje mutationstabell, kör
`grep -c "<uttrycket före pilen>" <filen raden gäller>` och kräv minst `1`; ger
den `0` är raden falsk och rättas. Ändras ett anropsuttryck i `src/` ska det
gamla uttryckets kärna sökas i `ARKITEKTUR.md` och i testfilernas kommentarer med
samma körning, inte bara det gamla namnet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — dokumentation: "674 varv" är antalet för ett annat today än det meningen själv namnger
**Vad gick fel:** `ARKITEKTUR.md` rad 1020–1026 redovisar mutationskörningen och
avslutar "där `nextDueDate` för en månadspost från `1970-01-15` dessutom
fortfarande gav `2026-09-15`. Skillnaden är inte ett värde utan ett arbete: 674
varv i stället för ett hopp." Talet hör till ett annat `today`. Kört på det frysta
trädet, med `let k = 0` simulerat: `start 1970-01-15 today 2026-09-15: varv=680
anrop=681` och `start 1970-01-15 today 2026-03-15: varv=674 anrop=675`. Rätt tal
för den körning meningen namnger är alltså `680`, inte `674`. Samma föråldrade tal
är avskrivet i `src/core/schedule.js` rad 89 ("ett hopp från 674 varv"), medan
`tests/schedule.test.js` och mutationskörningens eget meddelande säger `679
perioder` respektive `680 gånger` — projektet har tre olika tal för samma sak, och
två av dem står i bindande text.
**Varför:** Stycket skrevs om i det här paketet och ärvde talet från ett tidigare
utkast där `today` låg i mars. Datumet i meningen uppdaterades, talet gjorde det
inte, och de två står tre rader från varandra. Paketets svar på lärdomen
2026-09-14 ("fem antal skrevs in i ARKITEKTUR.md utan kommandot") var att stryka
tal i stället för att skriva ut kommandot — och i samma runda skrevs ett nytt tal
in utan sitt kommando, i det stycke beslutet handlade om. Sjätte gången ett antal
i `ARKITEKTUR.md` är fel.
**Regel framåt:** Ett antal som beskriver en körning ska stå i samma mening som
den indata som gav det, och båda ska komma ur samma körning: skriv
`start <startDate>, today <today>: <N> varv` och klistra in raden ur körningen,
aldrig ett tal som beskrivs i löptext bredvid ett datum. Ändras ett datum i en
sådan mening ska talet räknas om i samma ändring. Ett tal som avskrivs från
`ARKITEKTUR.md` till en kodkommentar i `src/` ska ha samma körning bakom sig: kör
`grep -rn "<talet>" ARKITEKTUR.md src tests` efter rättningen och kräv att varje
kvarvarande träff hör till samma körning.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-14 — schedule: spärren för det injicerade addMonths täcker bara halva sin egen motivering
**Vad gick fel:** `typeof addMonths !== 'function'` i `src/core/schedule.js` rad
78 är skriven med motiveringen på rad 76–77 att `1n` och `Symbol('x')` annars
skulle ge `TypeError` i stället för `RangeError`. Två körda indata tar sig förbi
spärren ändå. (1) En klass: `typeof (class C {})` är `'function'`, så raden
släpper igenom den, och anropet på rad 90 ger `TypeError: Class constructor C
cannot be invoked without 'new'` — exakt den feltyp raden finns för att undvika.
(2) En funktion som inte flyttar `occurrence` framåt hänger för alltid:
`nextDueDate(giltigPost, '2026-09-14', () => '1970-01-01')` avbröts av
`timeout 8` med `EXIT=124` och skrev aldrig något svar. Kommentaren på rad 91–93
säger fortfarande "`occurrence` växer med minst 28 dagar per varv, så loopen
terminerar" — ett påstående som efter signaturändringen bara gäller förvalet
`addMonthsClamped`, inte den parameter meningen nu står bredvid. Inget testfall
skickar in en klass eller en icke-framåtskridande funktion: listan på rad 264 är
`[1n, Symbol('x'), null, 'addMonthsClamped', 42, true, NaN, {}, [], new Date()]`.
**Varför:** Parametern infördes för att göra arbete mätbart, och kontrollen av den
skrevs mot den enda fråga beslutet ställde — "är värdet en funktion". Men en
injicerad funktion har ett kontrakt med tre led, inte ett: den ska gå att anropa,
den ska ge ett datum, och den ska flytta `occurrence` framåt. Led två fick en
uttrycklig ägare, och den håller — kört: `() => 'skräp'`, `() => new Date()`,
`() => null` och `() => '2026-02-30'` ger alla `compareIsoDates`-meddelandet,
eftersom varje `occurrence` passerar `compareIsoDates` innan den returneras. Led
ett och tre fick ingen ägare alls, och termineringsbeviset i kommentaren skrevs
för en fast funktion och lämnades kvar när funktionen blev en parameter. Att
`src/` inte skickar något tredje argument gör hålet onåbart i produktion men inte
i testkod, och en hängning ger ingen exitkod alls (`LARDOMAR.md` 2026-09-04).
**Regel framåt:** En injicerad funktion prövas på hela sitt kontrakt, inte bara på
`typeof`. För `nextDueDate` betyder det att testlistan för `addMonths` ska
innehålla `class C {}` utöver `1n` och `Symbol('x')`, och att ett kontrakt som
kräver framåtskridande antingen bevakas i koden eller att kommentarens
termineringsbevis skrivs om till att gälla förvalet och ingenting annat. Ett
`typeof x === 'function'` räknas aldrig som "går att anropa": klasser är
funktioner som kastar `TypeError` vid anrop, precis som `BigInt` och `Symbol`
kastar i aritmetik. Varje kommentar i `src/` som bevisar att en loop terminerar
ska namnge vilken av loopens storheter beviset vilar på och om den storheten är
en parameter.

### 2026-09-15 — dokumentation: (S3):s kravlista föreskriver den form granskningen underkände, inte den som byggdes
**Vad gick fel:** `tests/schedule.test.js` skrevs om efter runda 3 så att (S3) nu
mäter två poster med var sin räknare och har en undre gräns `medVarv.anrop >= 2`
utöver taket — rättningen fungerar, mätt: mutationerna `let occurrence =
addMonths(entry.startDate, k * step);` → `addMonthsClamped(...)` (steg 2) och
`occurrence = addMonths(entry.startDate, k * step);` → `addMonthsClamped(...)`
(loopkroppen) ger var för sig `EXIT=1`, `fail 1` och
`✖ nextDueDate hoppar till rätt period i stället för att räkna varv för varv`.
Men `ARKITEKTUR.md` rad 1198–1205, det enda stycke som föreskriver hur (S3) ska
byggas, beskriver fortfarande den underkända formen: "skickar in en omslutning
kring `addMonthsClamped` som räknar sina anrop, kör `startDate: '1970-01-31'` med
`interval: 'monthly'` mot ett fast `today` … **och** att antalet anrop är **högst
3**". Den andra posten, den andra räknaren och den undre gränsen står ingenstans:
`grep -n "undre gräns\|anrop >= 2\|två poster" ARKITEKTUR.md` ger noll träffar,
och filens enda `1970-01-15` är rad 1028, i ett annat sammanhang.
Mutationstabellens (S3)-rad (rad 1173) namnger fortfarande bara
`let k = Math.max(0, Math.floor(diff / step));` → `let k = 0;`, trots att (S3)
efter omskrivningen ensamt fäller tre mutationer; de två nytillkomna står bara i
en kodkommentar i `src/core/schedule.js` rad 92–96 och i ingen bindande lista.
Beslutsloggen fick poster för rundans tre övriga fynd men ingen för det här.
**Varför:** Stycket skrevs när (S3) hade en post, och rättningen gjordes i
testfilen efter en granskning — precis det läge där regeln från 2026-09-14 ("Ett
testfall som en granskning kräver får inte skrivas förrän det har en punkt i
kravlistan i `ARKITEKTUR.md`, med numret, mutationen det ska fälla … utskrivna")
gäller. Klassfallet från samma runda fick sitt stycke, eftersom arkitekten fattade
det beslutet; (S3)-omskrivningen gjordes av byggaren ensam, och det som annars
tvingar fram en omläsning av det styrande stycket — paketets redovisning — uteblev
när de två byggaragenterna dog med "stalled, no progress for 600s" utan
slutrapport. Följden är att kravlistan nu beskriver ett test som är strikt svagare
än det byggda: en senare byggare som städar (S3) tillbaka till dokumentets
lydelse får grön svit och tar bort den enda detektorn för att båda
`occurrence`-stegen går genom parametern — samma hål som kostade tre
granskningsrundor.
**Regel framåt:** Ett testfall som skrivs om efter en granskning är inte klart
förrän det stycke i `ARKITEKTUR.md` som föreskriver dess konstruktion har lästs
mening för mening mot den nya testkoden och skrivits om, och varje mutation det
omskrivna fallet ensamt fäller står som en egen rad i mutationstabellen för
punkten. Kontrollen är mekanisk och körs innan paketet lämnas vidare: plocka ut
varje `(SN)` ur den ändrade testfilen, slå upp punktens stycke och tabellrad, och
kör varje mutation raden namnger. Fäller fallet en mutation som inte står i
tabellen läggs raden till först — en mutation som bara står i en kodkommentar i
`src/` ingår inte i den bindande mutationslistan och skyddar inget nästa byggare
kan slå upp. Dör en byggaragent utan slutrapport ska nästa agent göra om den
kontrollen från de ändrade filerna, inte lita på att den är gjord.
**Efterskrift 2026-09-15 (granskaren):** rättat av arkitekten samma dag, i en
ändring som rörde `ARKITEKTUR.md` och ingenting annat — `sha256sum -c` ger alla
26 filer i `src/` och `tests/` `OK` mot det granskade trädet. (S3)-stycket (nu
rad 1207–1265) föreskriver den byggda formen med två poster, var sin räknare och
en undre gräns på den post vars korrigeringsloop kör ett varv, och
mutationstabellen har tre `(S3)`-rader i stället för en. Meningen "beskriver
fortfarande den underkända formen" ovan är därmed inte längre sann om filen; felet
inträffade och gällde under hela runda 4, och beskrivningen står kvar oförändrad
för att posten ska gå att läsa som den skrevs.

### 2026-09-15 — test: SIGKILL-testets 200 forkar har ingen omförsöksväg när ett barn inte hinner starta, och hela sviten blir röd
**Vad gick fel:** `npm test` gav `ℹ tests 340`, `ℹ pass 339`, `ℹ fail 1` och
`EXIT=1` på ett träd utan en enda kodändring — `sha256sum -c` gav samtliga 26
filer i `src/` och `tests/` `OK` mot det träd där samma kommando gett `fail 0`
och `EXIT=0` strax innan. Kryssraden var
`✖ en skrivning som dödas med SIGKILL lämnar antingen den gamla eller den nya
listan (358170.0881ms)` med
`AssertionError … barnprocessen …\tests\helpers\interrupted-save.js skickade
aldrig "startar" (timeout): exitCode=null, signalCode=null, stderr=` från
`waitForChildStart` (`tests/storage.test.js` rad 217, anropad från rad 993).
`exitCode=null` och `signalCode=null` betyder att barnet levde — det hade bara
inte hunnit skicka sitt första meddelande inom `CHILD_START_TIMEOUT_MS`
(30 000 ms). Maskinen var idle: noll `node`-processer och 2 % CPU mättes direkt
efter. Testet forkar `N = 200` barn per omgång (räknat ur `dodandetiderMs`, 200
värden) plus en mätomgång, och dess körtid över de sju körningar jag har loggar
för är 36,7 s, 45,1 s, 45,8 s, 52,9 s, 53,0 s, 54,8 s och 130,0 s — mot 358,2 s i
den fallerande. Tre omkörningar direkt efteråt gav `fail 0` och `EXIT=0` var
(45,1 s, 45,8 s, 54,8 s).
**Varför:** Testet har redan en omförsöksväg — `for (let attempt = 1; attempt <= 3;
attempt += 1)` på rad 958 — men den täcker bara det ena icke-deterministiska
utfallet, att en av räknarna `gamlaListan`/`barnetsLista` blir `0`
(`ARKITEKTUR.md` punkt 7). Det andra icke-deterministiska utfallet, att en fork
bland 200 inte hinner skicka `startar`, går rakt på `assert.fail` och river hela
testet. `N = 200` är i sig välmotiverat och bindande (`ARKITEKTUR.md` rad 2484:
referensvärdet "9 av 10" för mutationsdetektionen), men talet multiplicerar också
svansrisken: sannolikheten att *någon* av 200 forkar stallar förbi 30 sekunder är
200 gånger den per fork, och ingenting amorterar den. Hängningsspärren från
lärdomen 2026-09-04 gör precis det den ska — den faller i stället för att hänga —
men den skrevs som skydd mot ett barn som *aldrig* startar, och används nu som
domare över ett barn som startar långsamt. Följden är att `CLAUDE.md`:s grind
"`npm test` ska ge `fail 0` och exit 0" inte är deterministisk: den gick röd en
gång på 26 fullkörningar under den här granskningen, utan att något i projektet
ändrats.
**Regel framåt:** Har ett test en omförsöksväg för ett icke-deterministiskt utfall
ska varje annat icke-deterministiskt utfall i samma loop antingen omfattas av
samma omförsök eller stå utskrivet i `ARKITEKTUR.md` som ett hårt fel med skälet
angivet. Konkret för SIGKILL-testet: en `waitForChildStart`-timeout i en av de 200
omgångarna ska kassera omgången och köra en ny, upp till ett utskrivet tak
(förslagsvis 5 kasserade omgångar per försök), och testet ska falla först när
taket nås — med antalet kasserade omgångar utskrivet i `SIGKILL-försök`-raden och
asserterat mot taket, så att en miljö som stallar systematiskt fortfarande fäller
testet. Ett barn som *dör* (`exit`) eller kastar (`error`) ska däremot fortsätta
vara ett hårt fel; skilj på de två i meddelandet. Ett testfall som forkar fler än
50 processer ska dessutom redovisas med tre `npm test`-körningar i rad, med
`ℹ fail` och `EXIT=` inklistrade från var och en — en enda grön körning säger
ingenting om ett test vars utfall beror på 200 processtarter.

### 2026-09-16 — test: datumkolumnen i kortet Kommande dragningar kan bytas mot startDate utan att något test faller
**Vad gick fel:** `ARKITEKTUR.md` rad 4035 är bindande facit för kortets celler
(`| Datum | upcoming-date | item.nextDueDate, ordagrant |`), men raden har inget
skydd. Körd mutation på det frysta trädet: `src/web/app.js` rad 155,
`cell('upcoming-date', item.nextDueDate)` bytt mot
`cell('upcoming-date', item.entry.startDate)`, ger `npm test` med `ℹ tests 340`,
`ℹ pass 340`, `ℹ fail 0` och `EXIT=0` — ingen kryssrad. Skillnaden är det enda
kortet finns för: med fyra riktiga poster sparade genom en riktig server
(fyra `POST` med `201`, `idag 2026-09-16`) visar kolumnen med koden
`Hemförsäkring 2026-09-30`, `Hyra 2026-09-30`, `Bredband 2026-10-15` och
`Domännamn 2027-02-28`, och med mutationen `2020-03-31`, `2020-03-31`,
`2019-01-15` och `2024-02-29` — alltså startdatumen, flera år tillbaka, bredvid
texterna `Om 14 dagar` och `Om 165 dagar`, som fortfarande är rätt.
Mutationslistan i `ARKITEKTUR.md` rad 4098 till 4101 räknar upp
`clearView`-raderna och `item.daysUntil === 1`-grenen men ingen mutation alls för
datumcellen.
**Varför:** Varje post i `tests/app.test.js` har `startDate` lika med `idag`
eller `idag` plus en eller två dagar (`dragningsposter` rad 739 till 745,
`skapad` rad 938), och för en post som startar i framtiden är `nextDueDate`
definitionsmässigt startdatumet: steg 2 ger `k = 0`. Assertionerna på rad 779 och
rad 970 jämför därför två uttryck som är lika för all testdata, precis som
`localeCompare(namn, 'sv')` och `localeCompare(namn)` var lika på en svensk
maskin (`LARDOMAR.md` 2026-09-12) och som `let k = 0` gav samma returvärde som
steg 2 (`LARDOMAR.md` 2026-09-14). Facitraden säger `ordagrant` om *formatet* men
ingenting om *vilket* datum, och mutationslistan skrevs för de två
nollställningarna granskningen krävde, inte ur den ändrade filen.
**Regel framåt:** En assertion på ett renderat värde räknas som skydd först när
testdatan är vald så att värdet skiljer sig från varje annat fält raden kunde ha
visat. För kortet Kommande dragningar betyder det minst en post med `startDate`
flera perioder tillbaka — `2020-03-31` med `quarterly` — där `nextDueDate` är ett
annat datum än `startDate`, och mutationen
`cell('upcoming-date', item.nextDueDate)` till
`cell('upcoming-date', item.entry.startDate)` ska ge `EXIT=1` med kryssraden
inklistrad. Raden ska stå som en egen rad i mutationslistan i `ARKITEKTUR.md`.
Generellt: för varje cell en renderingsfunktion skriver, räkna upp de andra fält
samma objekt bär och kräv att testdatan gör dem olika — är två fält lika i all
testdata prövar assertionen inte vilket av dem koden läser.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-16 — test: Object.hasOwn-spärren i schedule.js överlever mutation, och testkommentaren namnger ett skydd assertionen inte ger
**Vad gick fel:** `src/core/schedule.js` rad 60,
`if (!Object.hasOwn(MONTHS_PER_PERIOD, entry.interval))`, bytt mot det
sanningsprövade uppslaget `if (!MONTHS_PER_PERIOD[entry.interval])` ger `npm test`
med `ℹ tests 340`, `ℹ pass 340`, `ℹ fail 0` och `EXIT=0`. Både kodkommentaren
(rad 55 till 59, "Object.hasOwn, inte ett sanningsprövat uppslag: annars hittar
interval: 'constructor' något på prototypen") och testkommentaren
(`tests/schedule.test.js` rad 274 till 275, "Object.hasOwn och inte ett
sanningsprövat uppslag: annars hittar de här nycklarna något på prototypen")
namnger exakt den här spärren, men assertionen på rad 277 är
`assert.throws(() => nextDueDate(post({ interval }), '2026-08-18'), RangeError, interval)`
— bara feltypen. Med mutationen kastar koden fortfarande `RangeError`, från fel
ställe och med fel orsak. Körda meddelanden, med koden respektive med mutationen:
`constructor` ger `nextDueDate kräver ett känt interval, fick "constructor".`
respektive `addMonthsClamped kräver ett heltal månader, fick "NaN".`; samma sak
för `toString`, `hasOwnProperty`, `__proto__` och `valueOf`. Den motsvarande
spärren i `cost.js` är skyddad: samma mutation där
(`!Object.hasOwn(PAYMENTS_PER_YEAR, entry.interval)` till
`!PAYMENTS_PER_YEAR[entry.interval]`) ger `EXIT=1` och
`✖ varje postfunktion kastar RangeError för ett interval utanför tabellen`,
eftersom `tests/cost.test.js` rad 273 till 274 asserterar hela meddelandet med
`unknownInterval('constructor')`.
**Varför:** `schedule.js` ärvde `cost.js` konstruktion men inte dess facit.
`ARKITEKTUR.md` har en bindande tabell "Ingångsspärrar i `cost.js`" (rad 3076 till
3100) med varje meddelande utskrivet, och testet kunde därför skrivas mot
meddelandet. För `schedule.js` finns ingen sådan tabell (se posten nedan), så
byggaren hade ingen sträng att asserta mot och nöjde sig med feltypen. Det som
saknas är alltså inte ett testfall utan ett facit: en `assert.throws` mot enbart
`RangeError` kan aldrig skilja en spärr från en annan spärr längre ner i kedjan,
och det är just vad meddelandet finns för. Samma fel som `LARDOMAR.md` 2026-09-02
beskriver för `monthlyOre` — "`divideRoundHalfUp kräver ett heltal som täljare.`,
ett meddelande som pekar ut fel orsak".
**Regel framåt:** En `assert.throws` som ska skydda en namngiven spärr ska
asserta hela `message`, aldrig bara feltypen — en feltyp delas av varje spärr i
modulen. Namnger en testkommentar vilken kontroll som fångar ett fall
(`Object.hasOwn`, `Array.isArray`, `isPlainObject`) ska mutationen av just den
kontrollen ha körts och gett `EXIT=1` innan kommentaren skrivs (`LARDOMAR.md`
2026-08-23). Konkret här: de fyra prototypnycklarna i `tests/schedule.test.js`
rad 276 till 278 ska asserta
`nextDueDate kräver ett känt interval, fick "<nyckeln>".` ordagrant, och
mutationen `Object.hasOwn(MONTHS_PER_PERIOD, entry.interval)` till
`MONTHS_PER_PERIOD[entry.interval]` ska fälla det testet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-16 — dokumentation: schedule.js:s sex felmeddelanden och spärrordning står inte i ARKITEKTUR.md, som ändå hänvisar till "de fyra befintliga raderna"
**Vad gick fel:** `CLAUDE.md` gör `ARKITEKTUR.md` bindande för "felmeddelanden",
och `src/core/schedule.js` rad 42 till 43 kallar sin kedja "Äger hela
indatakedjan för modulen; första träff vinner", men kedjan och sex av dess åtta
meddelanden finns inte i dokumentet. Körd räkning med `grep -c` på meddelandets
början mot `ARKITEKTUR.md`, `src/core/schedule.js` och `tests/schedule.test.js`:
`nextDueDate kräver ett känt interval` 0/1/6, `nextDueDate kräver ett startDate`
0/1/2, `nextDueDate kräver ett dagens datum` 0/1/2, `upcoming kräver en lista`
0/1/1, `upcoming kräver ett name` 0/1/1 och `upcoming kräver ett id` 0/1/1. Bara
två finns i dokumentet: `nextDueDate kräver att addMonths` 1/1/2 (tabellraden
1050) och `nextDueDate kräver en post som objekt` 1/2/4, där den enda träffen
står i löptext på rad 1055 som exempel på var `addMonths`-raden ska placeras,
inte som ett facit. Rad 1056 skriver "De fyra befintliga radernas företräde ska
vara oförändrat, så den nya raden går sist" — de fyra raderna finns ingenstans i
filen, och en läsare kan därför inte avgöra vilka de är eller i vilken ordning de
står. `grep -n "Ingångsspärrar" ARKITEKTUR.md` ger tre träffar (rad 796, 2893 och
3076) och ingen av dem gäller `schedule.js`.
**Varför:** `cost.js` fick sin tabell "Ingångsspärrar i `cost.js` — bindande"
efter lärdomen 2026-09-02 om det tysta `NaN`, och `schedule.js` byggdes med exakt
samma form — ett uppslag i en fryst tabell, en `isPlainObject`-spärr, en kedja
där första träff vinner — utan att tabellen följde med. Avsnittet "Steg 2 görs
mätbart" skrevs för att motivera *en* ny spärr, och dess tabell har därför bara
den raden; de fyra äldre raderna förutsattes stå någon annanstans. Det som inte
står i en tabell blev inte byggt förr (`LARDOMAR.md` 2026-09-02, skrivvägens fel
i `storage.js`); här blev det byggt men fick inget facit, och följden är fyndet
ovan: utan en utskriven sträng kunde testet bara asserta feltypen.
**Regel framåt:** Varje modul i `src/core/` och `src/server/` som kastar ska ha
en egen numrerad tabell i `ARKITEKTUR.md` av formen "Ingångsspärrar i `<modul>` —
bindande, första träff vinner", med villkoret skrivet exakt som i koden och den
svenska strängen utskriven per rad, skriven innan koden. En mening som hänvisar
till "de N befintliga raderna" får bara stå om de raderna går att slå upp i samma
fil. Kontrollen är `grep -c` på varje meddelandesträng i modulen mot
`ARKITEKTUR.md`, och varje `0` stoppar paketet; kör den för `src/core/schedule.js`
i samma paket som tabellen skrivs och klistra in utdatan.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-16 — dokumentation: mutationsraden i kravlistan för (21) till (23) citerar ett uttryck som inte finns i app.js
**Vad gick fel:** `ARKITEKTUR.md` rad 4099 till 4101 är den bindande
mutationslistan för punkt (21) till (23) och föreskriver att
"`item.daysUntil === 1`-grenen byts mot `>= 1`". Uttrycket finns inte i den fil
raden gäller: `grep -c "item\.daysUntil === 1" src/web/app.js` ger `0`, medan
`grep -c "daysUntil === 1" src/web/app.js` ger `1` — grenen står i
`daysText(daysUntil)` på rad 134, och `item.daysUntil` förekommer på ett enda
ställe, rad 156, där värdet skickas in i `daysText`. Mutationen går alltså inte
att tillämpa ordagrant, trots att samma avsnitt kräver att varje mutation körs en
i taget med kryssraden inklistrad. Den mutation som verkligen går att köra faller
som utlovat: `if (daysUntil === 1)` till `if (daysUntil >= 1)` ger `EXIT=1`,
`ℹ fail 2` och `✖ dagtexterna är Idag, Om 1 dag och Om 2 dagar för daysUntil 0, 1
och 2`.
**Varför:** Kravlistan skrevs medan `daysText` ännu inte hade brutits ut ur
`renderUpcoming` som en egen funktion med en egen parameter, och uttrycket skrevs
med det namn raden bär på anropsstället i stället för med det namn den bär där
villkoret står. Det är ordagrant samma fel som `LARDOMAR.md` 2026-09-14,
"(S1):s mutation i ARKITEKTUR.md citerar ett uttryck som inte längre finns i
koden", och den postens regel ("för varje rad i varje mutationstabell, kör
`grep -c "<uttrycket före pilen>" <filen raden gäller>` och kräv minst `1`")
tillämpades på mutationstabellen för `tests/schedule.test.js`, där alla fem
raderna är körda och stämmer, men inte på den prosaformulerade mutationslistan
för `tests/app.test.js` — en lista i löptext lästes inte som en mutationstabell.
**Regel framåt:** En mutation är en mutationstabellsrad oavsett om den står i en
tabell eller i en mening, och `grep -c`-kontrollen gäller båda formerna. Kör före
varje paket: plocka ut varje kodcitat som står före ordet "byts", "ersätts",
"tas bort" eller en pil i `ARKITEKTUR.md`, kör `grep -c` mot den fil raden
namnger och kräv minst `1`. Skriv mutationer med det namn uttrycket bär där
villkoret står, aldrig med det namn det bär hos anroparen; bryts en gren ut i en
egen funktion i ett senare paket ska mutationsraden skrivas om i samma ändring.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-16 — arkitektur: daysUntilNextDue byggdes utan anropare i src/ och utan den märkning gränssnittsblocket kräver
**Vad gick fel:** `grep -rn "daysUntilNextDue" src/` ger en enda träff,
`src/core/schedule.js:119`, och den är definitionen — ingen kommentar och ingen
anropare. `src/web/app.js` läser i stället fältet `item.daysUntil` ur `upcoming()`
(rad 156), och `upcoming` anropar `nextDueDate` och `daysBetween` direkt (rad 132
och 143) i stället för `daysUntilNextDue`. Exportens enda anropare är
`tests/schedule.test.js`. `ARKITEKTUR.md` rad 1865 till 1870 slår fast "Ingen
export får byggas i förtid — en export utan användare får inga meningsfulla
tester", och gränssnittsblocket för `src/core/schedule.js` (rad 3213 till 3219)
listar `daysUntilNextDue` utan någon anmärkning — medan den enda andra export som
är i samma läge, `saveEntries`, bär en utskriven motivering på rad 3310 till 3320
och i beslutsloggen rad 5453 till 5465 ("Exporten har alltså ingen anropare i
`src/` ... Att ta bort den prövades och förkastades").
**Varför:** Regeln från `LARDOMAR.md` 2026-09-07 är formulerad om en export som
*förlorar* sin produktionsväg när en ny export tar över, och `daysUntilNextDue`
förlorade ingenting — den fick aldrig någon. Kontrollen den posten föreskriver
("Kör `grep -rn "<export>" src/` för varje export i gränssnittsblocket innan ett
paket lämnas vidare, räkna bort kommentarsraderna och redovisa utfallet") täcker
fallet, men den står under en rubrik om övertagande och lästes därför inte som
ett krav på en helt ny modul. Funktionen är i sig riktig och grundligt testad;
det som saknas är svaret på frågan varför den finns, och den frågan blir dyrare
att svara på för varje paket som går.
**Regel framåt:** Kontrollen `grep -rn "<export>" src/` gäller varje export i
gränssnittsblocket, både nya och gamla, och körs innan varje paket lämnas vidare
med utfallet inklistrat. Ger den bara definitionen ska exporten i samma paket
antingen tas bort, tas i bruk av produktionskoden, eller få raden
"ingen anropare i `src/` sedan paket N — behålls därför att <skäl>" i
gränssnittsblocket, på samma form som `saveEntries` redan har. För
`daysUntilNextDue` är det tredje alternativet rimligt bara om skälet skrivs ut;
annars ska `upcoming` anropa den i stället för att räkna `daysBetween` själv, så
att de två inte kan glida isär.

### 2026-09-22 — test: tests/app.test.js läser klockan sju gånger, och kontrollen som ska förbjuda det ser ingenting
**Vad gick fel:** `ARKITEKTUR.md` rad 2421–2424 är bindande och säger att kravet på
`tests/app.test.js` och `tests/helpers/dom.js` är "strängare än på de andra:
**ingen klocka alls**", med kontrollen
`grep -n "setTimeout\|setInterval\|AbortSignal.timeout\|Promise.race\|performance.now\|Date.now" tests/app.test.js tests/helpers/dom.js`
och kravet noll träffar. Paket 7 lade in sju klockläsningar i filen —
`todayIso()` på rad 757, 762, 793, 850, 886, 938 och 987, där signaturen är
`todayIso(now = new Date())` och ett utelämnat argument alltså läser klockan —
plus `Date.parse` och `new Date(ms)` i `datumOmDagar` rad 728–729. Den
föreskrivna kontrollen ger ändå noll träffar och `exit 1` på det frysta trädet,
eftersom inget av de sex mönstren matchar `todayIso()` eller `new Date(`. Samma
sökning mot `git show HEAD:tests/app.test.js` ger `0` — varje klockläsning är
paket 7:s. Följden är mätt: med en simulerad midnattspassage (testets första
`todayIso()` ger gårdagen medan produktionskoden ser dagens datum) ger
`node --test tests/app.test.js` `ℹ tests 30`, `ℹ pass 29`, `ℹ fail 1` och
`EXIT=1` med `AssertionError [ERR_ASSERTION]: testet korsade midnatt mellan
uppställningen och körningen` — på oförändrad produktionskod. `CLAUDE.md`:s grind
"`npm test` ska ge `fail 0` och exit 0" är därmed inte deterministisk för den
här filen, och `ARKITEKTUR.md` rad 2516–2518 ("**Determinism:** inget test får
bero på dagens datum") har inget undantag för den: `grep -c "kravIngenMidnatt"
ARKITEKTUR.md` ger `0`, och ordet "midnatt" finns bara på rad 4243 och 4268, där
spärrens *placering* regleras men aldrig dess existens.
**Varför:** Kontrollen är förankrad i sex namngivna API:er i stället för i rollen
"läser klockan", och paket 7 behövde just den klockläsning som inget av de sex
heter: `app.js` anropar `todayIso()` själv inne i `renderUpcoming`, och attrappen
har ingen klocka att ställa, så testet måste läsa samma klocka för att veta vad
det ska förvänta sig. Behovet är äkta — men det skulle ha ändrat dokumentet
först (`CLAUDE.md`: "Behöver något ändras: ändra `ARKITEKTUR.md` först, bygg
sedan"), och `kravIngenMidnatt` är dessutom precis en sådan ny testkonstruktion
som lärdomen 2026-09-07 (den fjärde hängningsspärren) kräver ett eget stycke för
innan den byggs. Fjärde gången en kontroll i projektet är förankrad i en sluten
lista med stavningar och därför inte ser det den finns för (2026-09-07
`saveEntries as X`, 2026-09-12 de fetstilta paketmarkörerna, 2026-09-16
mutationsraden i löptext).
**Regel framåt:** Förankra en förbudskontroll i rollen, inte i API-namnen.
Kontrollen för "ingen klocka" ska vara
`grep -nE "todayIso\(\)|new Date\(|Date\.now|Date\.parse|setTimeout|setInterval|AbortSignal\.timeout|Promise\.race|performance\.now" tests/app.test.js tests/helpers/dom.js`
— körd på det frysta trädet ger den 13 rader och `EXIT=0` — och varje träff ska
ha en egen rad i `ARKITEKTUR.md` med syfte och med vad som händer när klockan
tickar mitt i provet. Behöver ett test läsa klockan därför att produktionskoden
gör det ska undantaget skrivas in i determinismavsnittet **innan** testet
skrivs, tillsammans med beskedet om en midnattspassage är ett hårt fel eller en
omtagning (samma krav som lärdomen 2026-09-15 ställer på ett annat
icke-deterministiskt utfall). Ett test som kan bli rött på oförändrad kod utan
att dokumentet nämner det är alltid ett fel. Hjälpfunktionens namn skrivs ut i
dokumentet, så att nästa läsare kan slå upp den.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — gränssnitt: radens egen klass i kortet Kommande dragningar överlever mutation
**Vad gick fel:** `rad.className = 'upcoming'` i `renderUpcoming`
(`src/web/app.js` rad 152) kan bytas mot `'entry'` utan att något test faller:
`npm test` ger `ℹ tests 342`, `ℹ pass 342`, `ℹ fail 0` och `EXIT=0`. Detsamma
gäller `''` och `document.createElement('li')` → `'div'`
(`node --test tests/app.test.js` ger `tests 30, pass 30, fail 0, EXIT=0` för var
och en). Klassen är enda kopplingen mellan kortet och de regler
`src/web/style.css` rad 203–233 och rad 285 skriver för `.upcoming`, och
`ARKITEKTUR.md` rad 4200–4204 gör dem bindande ("raden ska ha samma slags
rutnät som `.entry` med datumet och dagarna högerställda"). Med fel klass får
raden `.entry`:s rutnät eller inget alls, och ingen assertion märker det.
Cellernas klasser är däremot skyddade: `cell('upcoming-days', …)` →
`cell('upcoming-dagar', …)` ger `EXIT=1` och tre kryssrader. Attrappen
exponerar redan det som saknas — en körning mot den incheckade
`tests/helpers/dom.js` ger `upcoming-radens className = "upcoming"  tagName =
"li"` — så assertionen är en rad bort. Hålet är inte bara paket 7:s: samma
mutation på paket 5:s `item.className = 'entry'` i `renderEntries` ger också
`pass 30, fail 0, EXIT=0`, så det finns nu i två renderingsfunktioner.
**Varför:** Mutationslistan för punkt (21)–(26) räknar upp `clearView`-raderna,
`renderUpcoming`s två nollställningar, dagtextgrenen och datumcellen — allt som
*innehåll*. Radelementet självt bär ingen text och hamnade därför utanför listan,
trots att lärdomen 2026-09-12 säger att listan ska genereras ur
`git diff HEAD -- <fil>` och att dokumentets lista är "ett minimum, aldrig en
avgränsning". Att `tests/app.test.js` asserterar cellernas klasser (rad 771–774)
gör hålet svårare att se: filen ser ut att pröva klasser. Nionde gången ett
delvillkor i projektet visar sig oskyddat av något test.
**Regel framåt:** Varje egenskap en renderingsfunktion sätter på ett element ska
ha en assertion, inte bara `textContent`. För varje `document.createElement(...)`
i `src/web/app.js` ska testet asserta elementets `className` **och** `tagName`,
och mutationen "byt klassnamnet mot ett annat" ska ge `EXIT=1`. Konkret:
`tests/app.test.js` ska asserta
`dom.falt('upcoming-list').children[0].className === 'upcoming'` och
`… .tagName === 'li'`, och motsvarande för `renderEntries`-radens `'entry'`. Ett
klassnamn som en selektor i `src/web/style.css` beror på är ett kontrakt mellan
två filer och ska prövas som ett: när en regel läggs till i `style.css` ska
selektorns namn sökas i `src/web/app.js` **och** i `tests/app.test.js`, och
saknas det i testfilen stoppar det paketet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — dokumentation: "Varje assert.throws ... asserterar hela message" skrevs i samma runda som tolv assert.throws utan message
**Vad gick fel:** `ARKITEKTUR.md` rad 1104–1108 är fetstilt och bindande:
"**Varje `assert.throws` som ska skydda en rad i det här avsnittet asserterar
hela `message`, aldrig bara feltypen.**" Avsnittet är "Ingångsspärrar i
`src/core/schedule.js`", och `tests/schedule.test.js` — skriven i samma runda —
har tolv `assert.throws` som bara asserterar feltypen, alla mot rader i just det
avsnittet: rad 261, 289, 295, 305, 321, 631, 632, 633, 638, 648, 655 och 660.
Körda tal: `grep -c "assert.throws(.*, RangeError\b" tests/schedule.test.js` ger
`12` och `grep -c "assert.throws" tests/schedule.test.js` ger `37`. Varje spärrad
rad har visserligen minst en assertion med hela meddelandet någon annanstans, och
granskarens två försvagningsmutationer — `if (start === null)` →
`if (start === null && typeof entry.startDate === 'string')` och motsvarande för
`today` — fälls båda med `EXIT=1` och `fail 1`, så ingen känd mutation överlever
i dag. Felet är att kravet är bredare än det som byggdes: nästa granskare kan
inte avgöra om en av de tolv raderna är ett fel eller ett accepterat undantag.
**Varför:** Meningen skrevs för att rätta lärdomen 2026-09-16, där just
prototypnycklarnas assertion saknade meddelandet, och formulerades om *varje*
`assert.throws` i stället för om den roll den gällde — "den assertion som ensam
skiljer en spärr från en annan". Det är samma form som lärdomen 2026-09-07 om
millisekundförbudet: ett krav skrivet om den konstruktion det råkar träffa i
stället för om den roll det gäller gör nästa läsare oförmögen att skilja fel från
nödvändighet. Nionde gången `ARKITEKTUR.md` innehåller ett krav eller ett
påstående som koden inte uppfyller.
**Regel framåt:** Skriv ett "varje"-krav i `ARKITEKTUR.md` tillsammans med det
kommando som räknar dess förekomster i den fil kravet gäller, och kör kommandot
**efter** att kravet är skrivet: här
`grep -c "assert.throws(.*, RangeError\b" tests/schedule.test.js`, som ska ge `0`
om kravet ska stå som det står. Ger den ett annat tal ska antingen varje träff
rättas i samma paket, eller kravet skrivas om till den roll det gäller — "den
assertion som ensam skyddar en rad asserterar hela `message`; en bredare lista
med värden för samma rad får asserta enbart feltypen" — med undantaget utskrivet
och med den fullmeddelandeassertion varje rad ska ha namngiven. Ett bindande
"varje" som filen bryter mot i samma runda det skrivs är alltid ett fel.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — dokumentation: "Raden har tre celler:" står före uppräkningen, och kontrollen mot det saknar ordet celler
**Vad gick fel:** `ARKITEKTUR.md` rad 4144 lyder "**En rad per post, i den ordning
`upcoming` gav.** Raden har tre celler:" och följs direkt av en tabell med tre
rader. Antalet stämmer i dag, men konstruktionen är den lärdomen 2026-09-12
förbjuder ordagrant ("En mening som inleder en uppräkning får inte bära
uppräkningens antal, oavsett om den är fetstilt eller vanlig brödtext"). Samma
lärdom föreskriver en mekanisk kontroll över hela filen, och den kontrollen kan
inte se raden: den föreskrivna alterneringen slutar med substantiven
`element|rader|id:n|fall|punkter|exporter|stavningar|ställen`, och ordet `celler`
saknas där, så `sed -n '4144p' ARKITEKTUR.md` rörledd genom det mönstret ger `0`.
Raden skrevs i paket 7 och överlevde två granskningsrundor. Filen har tre äldre
förekomster av samma konstruktion — rad 595, 891 och 2442 — och alla tre bär
rätt antal, så inget påstående är falskt i dag.
**Varför:** Mönstret är en sluten lista över de substantiv som råkade förekomma
när lärdomen skrevs, och paket 7 införde ett nytt. Det är samma grundorsak som
posten om klockkontrollen ovan och som lärdomarna 2026-09-07 (`saveEntries as X`)
och 2026-09-12 (de fetstilta paketmarkörerna): en spärr prövad enbart med de
stavningar som fanns när den skrevs.
**Regel framåt:** Byt substantivlistan mot formen. Kör
`grep -nE "\b(två|tre|fyra|fem|sex|sju|åtta|nio|tio|[0-9]+) [a-zåäöA-ZÅÄÖ]+( [a-zåäöA-ZÅÄÖ]+)?:$" ARKITEKTUR.md`
— körd på det frysta trädet ger den fem rader (595, 3783, 3884, 4144 och 5599),
alltså en läsbar lista — och läs varje träff: räknar talet posterna i blocket som
följer ska meningen skrivas om utan talet och blocket bära antalet. Kontrollen
körs på hela filen innan varje paket lämnas vidare och utdatan klistras in.
Behöver en uppräkning ändå ett antal ska talet stå tillsammans med det kommando
som räknar blockets rader, kört efter att stycket är färdigskrivet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — dokumentation: "deras rader är äkta ensamma fällare" skrevs om fem tabeller utan att någon av dem kördes om
**Vad gick fel:** Beslutsloggen i `ARKITEKTUR.md` motiverar att rubriken
`Mutationer det ensamt fäller` behålls i de fem övriga mutationstabellerna med
meningen "Rubrikerna i de andra mutationstabellerna är **inte** ändrade: deras
rader är redovisade som ensamma fällare", men två av raderna är det inte längre.
Körda på det frysta trädet, en mutation i taget mot hela sviten: punkt (24),
`UPCOMING_LIST.replaceChildren()` borttagen ur `renderUpcoming`, ger `EXIT=1`,
`fail 2` med `✖ en borttagning med lyckad omhämtning lämnar bara de kvarvarande
posternas dragningar` **och** `✖ dagarna räknas om mot den nya dagen när listan
hämtas om`; punkt (26), `cell('upcoming-date', item.nextDueDate)` bytt mot
`cell('upcoming-date', item.entry.startDate)`, ger `EXIT=1`, `fail 2` med
`✖ datumkolumnen visar nästa dragning och inte startdatumet` **och** samma andra
kryssrad. Den andra kryssraden är punkt (27), `dagarna räknas om mot den nya
dagen när listan hämtas om`, som skrevs i den här rundan. Övriga rader stämmer:
(25), (S1), (S2), (S3):s tre rader, (S4), (27) och (32) ger var och en `fail 1`.
**Varför:** Rubriken skrevs om på ett ställe därför att byggarens körning visade
att den inte höll där, och de fem andra tabellerna bedömdes på minnet av tidigare
rundors redovisningar i stället för på en körning i den här. Just den här rundan
var den som gjorde påståendet falskt: punkt (27) renderar kortet två gånger med
en lista som inte är tom, och det är precis den formen som också fäller varje
mutation i `renderUpcoming` som lämnar gamla rader kvar eller läser fel fält.
Ett nytt testfall kan alltså göra en befintlig tabellrad osann utan att någon rör
raden, och ingenting i arbetsgången läser om tabellerna när ett testfall
tillkommer. Samma grundorsak som posten 2026-09-10 ("det är punkt (13) som är
dess test" prövades inte med den mutation punkt (14) prövades med): ett
påstående om vilket test som skyddar vad, skrivet utan den körning som avgör det.
**Regel framåt:** En rubrik eller mening som påstår något om **varje rad i en
tabell** får bara stå kvar efter att varje rad har körts i samma runda. Skrivs ett
nytt testfall som renderar samma vy som en befintlig punkt ska varje
mutationstabell som rör den vyn köras om, rad för rad, och antalet fallerande
testfall skrivas ut per rad. Konkret: byt rubriken i samtliga mutationstabeller
till `Mutation som ska ge EXIT=1 med punktens egen kryssrad i utfallet` — kravet
är avgörbart rad för rad och blir inte falskt av ett nytt testfall — eller kör om
alla fem tabellerna och skriv in de faktiska kryssraderna. Ett skäl att inte köra
om ("deras rader är redovisade som ensamma fällare") räknas aldrig som en körning.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — test: laddarens återställning av den frusna dagen lämnar kvar den första dagen när loadApp anropas två gånger i samma test
**Vad gick fel:** `ARKITEKTUR.md` krav 5 för laddaren är bokstavligt: "Laddaren
sätter dagen före importen och återställer det tidigare värdet i en
`t.after`-hook", och `tests/helpers/frozen-dates.js` rad 53 till 56 skriver att
återställningen "lägger tillbaka precis det — också läget 'ingen dag satt', som är
utgångsläget för varje testfall". Körd på det frysta trädet: ett test som anropar
`loadApp` två gånger, med `idag: '2026-01-01'` och därefter `idag: '2026-02-02'`,
lämnar efter sina `after`-hookar `todayIso()` som svarar `2026-01-01` i stället
för att kasta `frozen-dates: ingen dag är satt`, och `globalThis.document` och
`globalThis.fetch` står kvar satta i stället för att vara `undefined`. Orsaken är
mätt: `node:test` kör `t.after`-hookar i den ordning de lades till — ett test med
två `t.after(() => console.log(...))` skriver `1` före `2` — så hooken från det
andra anropet, som tog sin ögonblicksbild efter det första anropets
`setFrozenDay`, skriver sist och vinner. Hålet är i dag onåbart: inget testfall i
`tests/app.test.js` anropar `starta` eller `loadApp` mer än en gång.
**Varför:** Återställningen bokför ett värde per anrop men äger ett tillstånd per
modul, och den bokföringen kan inte skilja "mitt eget tidigare värde" från "någon
annans". Det är samma sorts fel som posten 2026-09-07 om fillåset, där ett lås som
får delas saknade räknare över sina innehavare. Att den borttagna `else`-grenen i
`snapshotFrozenDay` mättes till 0 av 31 var en riktig mätning, och borttagningen
är inte orsaken — en `if/else` hade lämnat exakt samma kvarvarande dag, eftersom
felet ligger i hookarnas ordning och inte i grenvalet. Mätningen svarade alltså på
en annan fråga än den krav 5 ställer, och ingen prövade kravet med mer än ett
anrop.
**Regel framåt:** En `t.after`-återställning som bygger på en ögonblicksbild ska
antingen vara idempotent mot flera anrop i samma test — lägg hooken bara vid det
första anropet, eller håll en räknare som släpper tillståndet först när den når
`0`, på samma form som lärdomen 2026-09-07 kräver av fillåset — eller så ska
laddaren avvisa ett andra anrop i samma test med en svensk text. Testfallet är
obligatoriskt: ett fall som anropar `loadApp` två gånger, följt av ett fall som
kräver att `todayIso()` kastar `frozen-dates: ingen dag är satt` och att
`globalThis.document` och `globalThis.fetch` är `undefined`. Ett krav i
`ARKITEKTUR.md` som säger "återställer det tidigare värdet" räknas som oprövat
tills det har körts med två anrop i samma test.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — test: sista raden i compareUpcoming körs av inget test och överlever mutation
**Vad gick fel:** `return 0;` sist i `compareUpcoming` (`src/core/schedule.js` rad
157) bytt mot `return 1;` ger `npm test` med `tests 348`, `pass 348`, `fail 0`
och `EXIT=0` — ingen kryssrad. Raden är den enda i modulen utan täckning:
`node --test --experimental-test-coverage` för `tests/schedule.test.js` och
`tests/dates.test.js` ger `schedule.js | 99.38 | 96.77 | 100.00 | 157`, alltså
rad 157 som enda otäckta rad, mot `dates.js | 100.00 | 100.00 | 100.00 |`.
Grenen är nåbar men oprövad: den nås av två poster med samma `nextDueDate`, samma
`name` och samma `id`, och ingenting i projektet kräver att `id` är unikt — en
sökning efter `unik` och `Set(` i `src/` ger en enda träff, en kommentar om
temporärfilens namn i `storage.js`. Med mutationen är jämföraren inte längre
reflexiv, vilket `ARKITEKTUR.md` rad 1011 till 1015 ändå lovar: "Ordningen blir
därmed alltid stabil och oberoende av inmatningsordningen."
**Varför:** Testfallen för sorteringen är byggda ur facittabellens tre nycklar en i
taget — lika datum, lika namn, lika id — och det sista steget, "lika på alla tre",
finns inte som rad i tabellen, eftersom två poster som är lika på alla tre inte går
att skilja åt i vyn. Att utfallet är osynligt gjorde raden ointressant att testa,
men den är ändå det enda som håller jämföraren reflexiv, och en jämförare som inte
är det är ett fel oavsett om det syns. Nionde gången ett delvillkor i projektet
visar sig oskyddat av något test.
**Regel framåt:** En jämförarfunktion ska ha ett testfall där två element är lika
på **varje** nyckel jämföraren läser, med assertionen skriven på jämförarens egen
utdata och inte på den sorterade listan: för `upcoming` betyder det två poster med
samma `nextDueDate`, samma `name` och samma `id`, och ett krav på att ordningen är
densamma för båda inmatningsordningarna. Mutationen `return 0;` till `return 1;`
på sista raden ska ge `EXIT=1` med det fallets kryssrad inklistrad. Generellt: kör
`node --test --experimental-test-coverage` på varje ny fil i `src/core/` i samma
paket som filen skrivs, och för varje otäckt rad avgör och skriv ut i
redovisningen om raden är onåbar — då tas den bort — eller nåbar men oprövad — då
får den ett testfall.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — test: setFrozenDay släpper igenom kalenderogiltiga datum, och kommentaren på två ställen påstår motsatsen
**Vad gick fel:** `setFrozenDay` i `tests/helpers/frozen-dates.js` rad 46 till 51
prövar `ISO_DATE_PATTERN.test(day)`, alltså formen och inte kalendern, medan
kommentaren rad 43 till 45 säger "så att ett felskrivet argument fälls här och
inte långt inne i schedule.js" och kommentaren över punkt (32) i
`tests/app.test.js` rad 1143 till 1144 upprepar samma mening ordagrant. Körd på
det frysta trädet: `setFrozenDay('2026-02-30')`, `setFrozenDay('2026-13-45')`,
`setFrozenDay('0000-00-00')` och `setFrozenDay('9999-99-99')` godkänns alla fyra,
trots att `isValidIsoDate` från samma modul ger `false` för var och en. Med
`loadApp(t, { …, idag: '2026-02-30' })` och en post i listan faller testet med
`RangeError: nextDueDate kräver ett dagens datum på formen ÅÅÅÅ-MM-DD, fick
"2026-02-30".` kastad från `src/core/schedule.js:69` — alltså från exakt det
ställe de två kommentarerna säger att kastet inte kommer från, och med ett
meddelande som pekar ut `nextDueDate` i stället för laddaren.
**Varför:** Filen citerar i sin egen inledning (rad 14 till 16) lärdomen
2026-09-02 om att inte skriva en egen, svagare kopia av ett begrepp som redan har
en ägare, och importerar därför formen från `dates.js` — men väljer den svagare av
de två ägarna i samma modul: `ISO_DATE_PATTERN` äger "rätt form",
`isValidIsoDate` äger "finns i kalendern", och det är den senare frågan
kommentaren lovar ett svar på. `ARKITEKTUR.md` krav 3 skriver bara formen, så
koden följer dokumentet; det är kommentarernas motivering som är bredare än både
koden och kravet. Tredje gången en kodkommentar påstår något som en körning
motsäger (2026-09-07 om `server.js` och ordet "uppmätt", 2026-09-10 om
`loadAndRender` och ordet "bindande").
**Regel framåt:** En kommentar som säger *var* ett fel ska fällas ska ha körts med
den indata som ligger närmast gränsen — här ett datum med rätt form men fel
kalender — och utfallet skrivas ut på formen
`indata: <värde> ger <feltyp>: <meddelande> från <fil>:<rad>`. Håller kommentaren
inte ska antingen spärren skärpas till den ägare som svarar på frågan
(`isValidIsoDate` i stället för `ISO_DATE_PATTERN`, med `ARKITEKTUR.md` krav 3
ändrat först) eller kommentaren skrivas om till vad spärren faktiskt gör. Finns
två ägare av samma begrepp i en modul ska valet mellan dem motiveras i
kommentaren, aldrig lämnas underförstått. Samma mening som står på två ställen
rättas på båda: sök på fem ord ur meningen i `src`, `tests` och `ARKITEKTUR.md`
före och efter rättningen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — dokumentation: byggarordern för punkt (33) kräver fortfarande det undefined som samma fil förbjuder
**Vad gick fel:** `ARKITEKTUR.md` rad 6907–6909 är en order i presens:
`**Byggaren ska:** bygga krav 8 med en modullokal WeakSet prövad före allt annat;
skriva testfallet (33) och det efterföljande fallet som asserterar att
globalThis.document och globalThis.fetch är undefined`. Samma fil förbjuder
uttryckligen den andra halvan på rad 33–38, under "Verifierad miljö": "**ett test
får aldrig kräva att `globalThis.fetch` är `undefined` efter en återställning**".
Förbudet är mätt på den här maskinen — `node -e` ger `typeof fetch = function`
och `typeof document = undefined` — och det var just den ordern som fällde
byggaren i den här rundan. Rättningen gjordes i koden (`tests/app.test.js` rad 43
och 1216–1221 jämför mot `FETCH_FORE_TESTERNA`), i kravtexten (rad 2712–2719) och
i beslutsloggens sista punkt (rad 6963–6979), men ordern tre skärmhöjder högre upp
står oförändrad. En byggare som slår upp "vad ska jag göra för (33)" och läser
`**Byggaren ska:**`-raden bygger om det omöjliga kravet.
**Varför:** Beslutsloggens punkter skrivs när beslutet fattas, och
`**Byggaren ska:**`-raden är den enda meningen i punkten som är skriven som en
order i presens — den blir falsk i samma stund beslutet ändras, precis som
`**Kvar i paket N:**` (2026-09-04) och "I dagens `src/core/entry.js`"
(2026-09-07). Här ändrades beslutet av en *senare* punkt i samma logg i stället
för av en ändring i den ursprungliga punkten, så ingenting i arbetsgången pekade
tillbaka på den gamla ordern. Rättningen söktes på `undefined` i kravtexten, inte
i hela filen: `grep -n "undefined" ARKITEKTUR.md | grep -i "global"` ger sex
träffar och rad 6909 är en av dem.
**Regel framåt:** Upphävs ett beslut av en senare punkt i beslutsloggen ska den
upphävda punktens `**Byggaren ska:**`-rad rättas i samma ändring — en sådan rad är
alltid en order och aldrig historik, och en upphävd order stryks eller skrivs om
till det nya beslutet med en hänvisning till punkten som upphävde det. Kontrollen
är mekanisk och körs innan varje paket lämnas vidare: för varje förbud filen själv
skriver ut (`får aldrig`, `får inte`, `ska aldrig`), plocka ut förbudets nyckelord
och kör `grep -n "<nyckelordet>" ARKITEKTUR.md` över hela filen — här `undefined`
tillsammans med `global` — och läs varje träff mot förbudet. En träff som kräver
det förbudet förbjuder stoppar paketet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — test: WeakSet-spärren i loadApp går förbi med t.test, och de två modulinstanserna byter fetch med varandra
**Vad gick fel:** Krav 8 i `ARKITEKTUR.md` och spärren i `tests/helpers/dom.js`
rad 302–307 nycklas på testkontexten `t`, så den avvisar bara ett andra `loadApp`
med *samma* kontextobjekt. Ett underordnat test har en egen kontext:
`await loadApp(t, …)` i föräldern följt av
`await t.test("barn", async (t2) => { await loadApp(t2, …); })` accepteras, och
båda modulinstanserna lever samtidigt. Skadan är mätt i en kopia av trädet, med
var sin `createFetch`-attrapp märkt `FORALDER` respektive `BARN`: efter barnets
`loadApp` ger `globalThis.fetch === barnets attrapp` värdet `true`, och när
**förälderns** formulär därefter skickas hamnar anropet i barnets attrapp —
`förälderns anrop = GET/FORALDER`, `barnets anrop = GET/BARN, POST/BARN`. Det är
ordagrant den fara krav 8 skrevs för: kommentaren på rad 32–38 i samma fil säger
"två modulinstanser i samma testfall delar `globalThis.fetch` och laddarens dag …
medan båda lever vidare med var sin lyssnare på attrappens element". Mutationen
`if (laddadeTester.has(t)) {` till `if (false) {` fäller båda (33):s testfall
(`EXIT=1`, `fail 2`), så spärren fungerar — för den enda stavning den är skriven
för.
**Varför:** Krav 8 är formulerat om en *identitet* ("ett andra `loadApp` för samma
`t`") medan faran är formulerad om ett *tillstånd* ("två modulinstanser i samma
testfall"). De två sammanfaller bara så länge ingen skriver ett underordnat test,
och `node:test` ger varje `t.test` en ny kontext. Fjärde gången en spärr i
projektet prövas enbart med den stavning den själv är skriven för (2026-09-07
`saveEntries as X`, 2026-09-12 `localeCompare` utan språkargumentet, 2026-09-12 de
fetstilta paketmarkörerna). Återställningen är däremot oskadd i just det här
fallet — `node:test` kör barnets `after`-hook före förälderns — så felet är att den
ena halvan av faran står oskyddad, inte att bokföringen är fel.
**Regel framåt:** En spärr som ska hindra två samtidiga modulinstanser ska bokföra
*instanser*, inte *kontexter*: håll en modullokal räknare som `loadApp` ökar och
`after`-hooken minskar, och avvisa varje anrop som görs medan räknaren är större
än `0` — då träffas både `loadApp(t, …)` två gånger och `loadApp(t2, …)` i ett
underordnat test. Innan en sådan spärr räknas som skriven ska den prövas med varje
stavning `node:test` tillåter för "ett andra anrop": samma `t`, ett `t.test`-barn,
en `before`-hook och en `beforeEach`-hook — och varje stavning ska ha ett testfall
som asserterar hela avvisningstexten. Skriv kravet i `ARKITEKTUR.md` som det
tillstånd det förbjuder ("högst en laddad instans av `app.js` åt gången"), aldrig
som en identitet på ett argument.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — dokumentation: "medan övriga rader ger fail 1" motsägs av två av filens egna rader
**Vad gick fel:** `ARKITEKTUR.md` rad 3151–3154, i Teststrategins nya regel om
mutationstabellernas rubrik, slår fast: "Granskarens körning av varje rad: (24)
och (26) ger `fail 2`, där den andra kryssraden i båda fallen är (27), medan
övriga rader ger `fail 1`." Två av de fjorton raderna ger inte `fail 1`, och filen
säger det själv på två andra ställen. Granskarens körning av varje rad i det
frysta trädet, med testfilerna utom `tests/storage.test.js`: (24) `fail 2`,
(25) `fail 1`, (26) `fail 2`, (27) `fail 1`, (28) `fail 1` för var och en av sina
tre mutationer, (29) `fail 1` för båda, (30) **`fail 8`**, (31) `fail 1`,
(S1) till (S5) `fail 1` var, (32) `fail 1`, (33) **`fail 2`**. Rad 4722–4725
skriver ut (30):s utfall korrekt ("åtta testfall faller, varav sju fanns före den
här rundan") och rad 2723 kräver uttryckligen att (33):s mutation "ska fälla
**båda** fallen". Samma fil ger alltså två svar på frågan hur många testfall en
rad fäller.
**Varför:** Meningen skrevs i det stycke som förklarar vad punkt (27) gjorde med
de rader som renderar samma vy, och "varje rad" syftade där på just de raderna.
Uttrycket blev ändå obegränsat, och den slutsats som var sann om en delmängd
skrevs som en uppgift om hela tabellsamlingen — samma form som
`totalYearlyOre`-tabellen 2026-09-02, där en tabellform kopierades till ett fall
den inte beskrev. Sjunde gången ett antal i den här filen är fel (2026-09-07,
2026-09-10 två gånger, 2026-09-12, 2026-09-14 två gånger).
**Regel framåt:** Ett antal som gäller "varje rad" i en tabellsamling ska skrivas
som en kolumn i tabellerna, inte som en mening i löptext: lägg till kolumnen
"Antal fallerande testfall" och fyll den rad för rad ur körningen. Måste
sammanfattningen stå i löptext ska den räkna upp varje avvikande rad vid namn
och köras om varje gång en rad tillkommer. Kontrollen är att söka upp varje rads
egen not och kräva samma tal som sammanfattningen: ett tal som en not i samma fil
motsäger är alltid ett fel.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — dokumentation: täckningssiffran för schedule.js står i presens och är inte längre den körningen ger
**Vad gick fel:** `ARKITEKTUR.md` rad 1467–1470 lyder "Sista raden i
`compareUpcoming`, `return 0;`, är modulens enda rad utan täckning: granskarens
körning med `--experimental-test-coverage` **ger** `schedule.js | 99.38 | 96.77 |
100.00 | 157`, och mutationen `return 0;` till `return 1;` **gav** `tests 348,
pass 348, fail 0` och `EXIT=0`." Efter rättningen i den här rundan ger samma
körning `schedule.js | 100.00 | 100.00 | 100.00 |` med tom kolumn för otäckta
rader, och samma mutation ger `fail 1` och `EXIT=1` med kryssraden
`compareUpcoming svarar 0 för två poster som är lika på varje nyckel`. Meningens
första verb står i presens och är därmed falskt; dess andra verb står i dåtid och
är sant. Den som slår upp täckningen får två olika svar beroende på vilken halva
av meningen hen läser.
**Varför:** Stycket är både en motivering (varför punkt (S5) finns) och en
mätuppgift (vad körningen gav), och de två blandades i en mening. Motiveringen är
tidlös och tål presens; mätuppgiften gäller ett tillstånd som punkten själv
avskaffar och blir falsk i samma stund byggaren utför den — samma grundorsak som
`**Kvar i paket N:**` (2026-09-04) och "I dagens `src/core/entry.js`"
(2026-09-07). Nionde gången filen innehåller ett påstående om koden som koden inte
uppfyller.
**Regel framåt:** Ett mätvärde i `ARKITEKTUR.md` skrivs alltid i dåtid och med
datum eller paketnummer utsatt ("granskarens körning i runda 2 gav …"), aldrig med
presens av verbet "ge". Beskriver mätningen ett tillstånd som paketet självt
avskaffar ska den efterföljande mätningen skrivas in i samma stycke när paketet är
klart ("efter rättningen ger samma körning …"), med båda utfallen inklistrade.
Kontrollen körs innan paketet lämnas vidare: sök upp varje mening som innehåller
ordet "körning" följt av verbet "ger", kör om den körningen och jämför med det
utskrivna värdet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-22 — gränssnitt: en borttagning som ger 404 lämnar posten kvar i listan, i båda totalerna och bland kommande dragningar
**Vad gick fel:** Två flikar mot samma datafil, borttagning av `Hyra` i flik 1 och
därefter klick på `Ta bort` för samma rad i flik 2: datafilen innehåller
`["Elavtal"]` med de sanna totalerna `800,00 kr` och `9 600,00 kr`, men flik 2
visar samtidigt `#form-error = "Posten finns inte."`, raderna
`["Hyra","Elavtal"]`, `Totalt per månad = "12 800,00 kr"`,
`Totalt per år = "153 600,00 kr"` och en kommande dragning
`Hyra 2026-09-30 Om 8 dagar` — alltså ett belopp som är 12 000 kr för högt per
månad och en dragning för en post som inte finns, bredvid en text som säger att
posten inte finns. Ett andra klick ger samma svar och samma vy (`2 rader`); bara
en sidomladdning eller en annan lyckad ändring läker läget, eftersom
`removeEntry` i `src/web/app.js` rad 324–329 anropar `loadAndRender()` bara vid
`204` och går till `showErrors` i varje annat fall.
**Varför:** Beslutet att låta raden stå kvar finns bara som en kommentar i ett
testfall — `tests/app.test.js` rad 385, "Listan står kvar: en misslyckad
borttagning tar inte bort raden i vyn" — och `ARKITEKTUR.md` har ingen regel alls
för vad vyn ska göra efter en misslyckad borttagning (`grep -n "misslyckad
borttagning" ARKITEKTUR.md` ger noll träffar). Regeln är dessutom skriven för
*alla* misslyckade svar, medan `404` är det enda av dem som är ett definitivt
besked: vid `500` vet appen inte vad datafilen innehåller och får inte gissa, men
vid `404` har servern sagt att posten är borta. `clearView` i samma fil, rad
169–177, namnger ordagrant det tillstånd som nu uppstår som det den finns för att
förhindra — "totaler som räknar med en post som redan är borta ur datafilen, och
med dragningar för samma post" — men slutsatsen drogs bara för `loadAndRender`,
inte för `removeEntry`. Att fallet bara nås med två flikar gjorde det osynligt:
sviten har inget testfall där två vyer lever mot samma datafil.
**Regel framåt:** Ett `404` från `DELETE /api/entries/<id>` är ett besked om att
datafilen har ändrats sedan vyn hämtades, och ska därför följas av en omhämtning:
`removeEntry` ska anropa `loadAndRender()` efter `showErrors(...)` när
`response.status === 404`, så att raden, totalerna och kortet Kommande dragningar
stämmer med disken när feltexten visas. `500` ska behålla dagens beteende —
appen vet då inget nytt om datafilen. Regeln skrivs först i `ARKITEKTUR.md` som
en egen rad per statuskod under gränssnittets ansvarslista, med den vy som gäller
för var och en, innan koden ändras. Testfallet är obligatoriskt och ska asserta
alla tre elementen efter ett `404`: `#entry-list` har en rad färre,
`#total-monthly` och `#total-yearly` är den kvarvarande listans totaler, och
`#upcoming-list` saknar den borttagna postens namn — en assertion på bara
`#form-error` räknas inte, eftersom den passerar med dagens kod.

### 2026-09-22 — validering: appen visar belopp som "12 000,00 kr" men avvisar "12 000" med "Beloppet måste vara ett tal."
**Vad gick fel:** `formatSek(sekToOre(12000))` ger strängen `12 000,00 kr`
(mellanrummet är U+00A0), och det är så varje belopp presenteras i listan, i
totalrutan och i kostnaden per post. Skrivs samma tal tillbaka i formuläret
avvisas det: körda fall genom `validateEntryDraft` gav `"12 000"` (U+0020) →
`Beloppet måste vara ett tal.`, `"12 000"` → samma, och `"1 234,50 kr"`,
alltså en ordagrann kopia av appens egen utdata, → samma. Felmeddelandet säger
att värdet inte är ett tal, fast `12 000` är det normala svenska skrivsättet för
tolvtusen och dessutom det skrivsätt appen själv valt för utmatning; texten säger
ingenting om vad användaren ska göra i stället. `"12000"`, `"139,5"`, `"139.50"`
och `"  50  "` godkänns, så regeln är att tusentalsavgränsare inte stöds.
**Varför:** `AMOUNT_PATTERN` (`/^-?\d{1,15}([.,]\d{1,15})?$/`) och beslutet står i
`ARKITEKTUR.md` rad 517–519, som uttryckligen räknar upp att
"tusentalsavgränsare stöds inte" — koden följer alltså dokumentet, och
mönstret har testfall. Det som aldrig prövades är sambandet mellan *utmatningens*
format och *inmatningens*: de två avsnitten skrevs var för sig, `formatSek` ägs
av `money.js` och `AMOUNT_PATTERN` av `entry.js`, och ingen mening i
`ARKITEKTUR.md` ställer frågan om appens egen utdata är giltig indata. Felet syns
inte i något testfall, eftersom testerna matar in belopp de själva skrivit som
`'12000'` och jämför utdata mot `'12 000,00 kr'` — aldrig det omvända
varvet, där utdatan matas tillbaka in.
**Regel framåt:** Varje format en app *visar* ska antingen godtas som indata
eller mötas av ett felmeddelande som namnger skillnaden. Konkret: antingen ska
`AMOUNT_PATTERN` acceptera blanksteg som tusentalsavgränsare (U+0020 och U+00A0)
genom att strippa dem före matchningen, eller så ska meddelandet för en sträng
som består av siffror, blanksteg, komma, punkt och `kr` bytas mot en egen rad i
felmeddelandetabellen som säger vad som gäller — förslagsvis
`Skriv beloppet med siffror utan mellanslag, till exempel 12000 eller 139,50.` —
och det valet skrivs i `ARKITEKTUR.md` innan koden ändras. Kontrollen är
obligatorisk och ska finnas som testfall i `tests/entry.test.js`: för varje belopp
i tabellen över giltiga värden, kör `formatSek(sekToOre(v))` och mata tillbaka
resultatet i `validateEntryDraft` — antingen ska det ge `ok: true` med samma tal,
eller ska det ge det nya, vägledande meddelandet. Ett rundgångstest av den formen
saknas i projektet och ska skrivas för varje par av formaterare och tolk.

### 2026-09-23 — test: de två "oförändrad"-raderna i facittabellen för vyn efter en borttagning skyddas av inget test
**Vad gick fel:** `ARKITEKTUR.md` rad 4669–4675 är paket 8:s nya bindande facit
med en rad per utfall av `DELETE /api/entries/<id>`, och två av de fyra raderna
säger att vyn ska stå **oförändrad** (`500` och ett avvisat `fetch`). Ingen av
dem har ett test. Körda mutationer i en kopia av trädet, en i taget:
`if (response.status === 404) {` (`src/web/app.js` rad 343) →
`if (response.status === 404 || response.status === 500) {` ger
`tests 42, pass 42, fail 0` och `EXIT=0`; `await loadAndRender();` inlagt före
`return;` i `removeEntry`s `catch` (rad 320) ger samma sak. Den avgörande
körningen är de två tillsammans, alltså precis det alternativ samma dokument på
rad 7334 säger är förkastat — "*Att hämta om vid varje misslyckat svar
förkastades:* en omhämtning som själv misslyckas nollställer vyn": 404-grenen
ersatt av ett villkorslöst `await loadAndRender();` **och** en omhämtning i
`catch`-grenen ger på hela sviten `ℹ tests 358`, `ℹ pass 358`, `ℹ fail 0` och
`EXIT=0`, utan en enda kryssrad. De två rader paketet självt byggde är däremot
skyddade: `if (response.status === 404) {` → `if (false) {` ger `EXIT=1` med
`✖ en borttagning som ger 404 hämtar om listan och visar serverns text` och
`✖ en borttagning som ger 404 följd av en misslyckad omhämtning visar det nyare
felet`, och `showErrors(await readJson(response));` flyttad efter 404-grenen ger
`EXIT=1` med det andra av de två.
**Varför:** Mutationslistan på rad 4699–4700 har en rad per **nytt testfall**,
inte en rad per **rad i facittabellen**, så de två utfall paketet lämnade
oförändrade fick ingen mutation. Alla sex `status: 500` i `tests/app.test.js`
(rad 221, 235, 554, 609, 824, 853 och 1331) ligger antingen på `POST`-vägen
eller på en **omhämtning** efter ett `DELETE` som gav `204` eller `404` — inget
testfall låter `DELETE` självt svara `500`. Att grannfallet är oförändrat sedan
paket 5 lästes som att det redan var täckt, men det som täcktes var att texten
visas, aldrig att vyn *inte* hämtas om. Det är samma grundorsak som
`2026-09-12` (renderUpcomings två nollställningar): mutationslistan hämtades ur
dokumentet i stället för ur facittabellen, och ett tillstånd som ingen kodrad
skriver får ingen assertion. Nionde gången ett delvillkor visar sig oskyddat av
något test.
**Regel framåt:** En facittabell med en rad per utfall ska ha en mutation per
**rad**, inte per testfall — också för de rader där beteendet är "gör ingenting".
En rad vars utfall är "oförändrad" prövas med mutationen som *inför* handlingen
(här `await loadAndRender()` i den grenen), aldrig bara med mutationen som tar
bort den. Konkret för punkt (34): `tests/app.test.js` ska få ett testfall där
`DELETE` svarar `500` och `GET` räknas, med `assert.equal(hamtningar, 1)` plus
oförändrad `#entry-list`, oförändrade totaler och oförändrad `#upcoming-list`,
och ett motsvarande fall för ett avvisat `fetch` vid Ta bort. Står ett
förkastat alternativ utskrivet i beslutsloggen ("*Att X förkastades*") ska X
köras som mutation innan paketet lämnas vidare; överlever det med `fail 0` är
avgränsningen bara en mening och inte ett skydd.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-09-23 — dokumentation: paket 8:s nya beloppstext gjorde README.md:s beskrivning av samma fel falsk i samma ändring
**Vad gick fel:** `README.md` rad 185–187 lyder "Felmeddelandet för ett
mellanslag säger bara `Beloppet måste vara ett tal.` och pekar alltså inte ut
mellanslaget. Ser du det meddelandet trots att du tycker att du skrev ett tal:
leta efter ett mellanslag." Efter paket 8 säger appen något annat. Körd:
`validateEntryDraft` med `amountSek: '12 000'` ger
`Skriv beloppet med siffror, utan mellanslag och utan kr. Till exempel 12000
eller 139,50.`, och samma text för `'12 000'`, `'50 kr'`, `'1 234,50 kr'`
och `'-12 000'` — alltså exakt de strängar stycket handlar om. Rådet i README är
därmed omvänt: den som letar efter texten `Beloppet måste vara ett tal.` efter
att ha skrivit ett mellanslag hittar den inte. Samma fil har ett andra påstående
som inte stämmer: rad 96–97 säger "Senaste körningen gav `tests 353`, `pass
353`, `fail 0`", medan `npm test` på det granskade trädet ger `ℹ tests 358`,
`ℹ pass 358`, `ℹ fail 0` och `EXIT=0` — de fem som fattas är paket 8:s egna nya
testfall.
**Varför:** Paket 8 bytte en sträng som visas för användaren och sökte efter det
gamla påståendet i `ARKITEKTUR.md` och i testfilerna, men inte i `README.md`,
som skrevs i mellantiden och inte är med i de sökningar projektets lärdomar
räknar upp (`LARDOMAR.md` 2026-09-11 föreskriver
`grep -rn … ARKITEKTUR.md LARDOMAR.md CLAUDE.md src tests` — `README.md` saknas i
listan). Att rättningen var en *förbättring* av texten döljer det: en text som
blir bättre läses inte som en ändring med följdverkningar. `README.md` ägs av
dokumentatorn, som kör efter granskaren, men filen låg i trädet när paketet
lämnades och beskriver nu ett beteende appen inte har.
**Regel framåt:** `README.md` ingår i varje sökning som gäller en sträng mot
användaren, på samma villkor som `ARKITEKTUR.md`, `src` och `tests`: byts eller
läggs en användarvänd sträng till ska `grep -rn "<den gamla strängen>" README.md
ARKITEKTUR.md CLAUDE.md src tests` köras före och efter ändringen och båda
utfallen klistras in, och varje träff i `README.md` som citerar den gamla texten
rättas eller skrivs upp som en öppen uppgift i paketets redovisning. Ett antal
i `README.md` skrivs aldrig utan sitt kommando — skriv `npm test` ger
`ℹ tests <N>` med körningen inklistrad, eller skriv meningen utan siffra; ett
tal som är en slutsats av en körning åldras utan att någon rör raden
(`LARDOMAR.md` 2026-09-14).

### 2026-09-23 — test: kommentaren över AMOUNT_HINT_CASES påstår att båda blanktecknen står som escaper, men fem av raderna skriver U+0020 rått
**Vad gick fel:** `tests/entry.test.js` rad 444–447 lyder "Båda blanktecknen står
som escaper:   är det tangentbordet ger och ` ` det appen själv visar. Ett
tecken som inte syns i en genomläsning skrivs alltid som escape (LARDOMAR.md
2026-09-11)". Testdatan direkt under gör inte det: `'12 000'`, `'50 kr'`,
`'12 kr'`, `'1 234,50'` och `'-12 000'` i `AMOUNT_HINT_CASES` (rad 448–466)
skriver blanksteget som ett rått U+0020, och kommentarsraden **på nästa rad**
säger det själv — `// '12 000' med U+0020, det tangentbordet ger.` Ordet som
skulle vara escapen är dessutom borta ur meningen: `cat -A` ger
`escaper:   M-CM-$r`, alltså tre bara blanksteg där ` ` skulle ha stått, och
meningen är bruten mitt i en bisats över tre rader. Ägaren i `src/core/entry.js`
rad 56 har samma mening och där stämmer den — mönstret skriver verkligen
`[\d.,  ]`.
**Varför:** Meningen kopierades från `entry.js`, där den är sann om ett
reguljärt uttryck, till en testfil, där den står över en lista med
strängliteraler och därmed handlar om något annat. Vid kopieringen förlorade
texten just den escape den handlar om, och förlusten syns inte i en
genomläsning: ` ` som blir tre blanksteg ser ut som vanlig typografi.
Sakligt är testdatan rätt — `LARDOMAR.md` 2026-09-14 slår fast att escape gäller
tecken som inte går att se, aldrig vanliga tecken — så felet är enbart att
kommentaren beskriver en fil som inte ser ut så. Det är samma form som
`2026-09-10` (kommentaren i `app.js` räknar upp två av filens fem användarvända
strängar) och `2026-09-10` (kommentaren i `loadAndRender` namnger fel gren).
**Regel framåt:** En kommentar som påstår hur raderna under den är *skrivna*
("står som escaper", "skrivs med", "alla tre är") ska verifieras mot just de
raderna i samma ändring, med sökningen utskriven — här
`grep -n $'\x20\x30\x30\x30' tests/entry.test.js` eller en uppräkning av vilka
rader som bär vilket tecken. Kopieras en kommentar från `src/` till `tests/` ska
den läsas om mot den nya omgivningen innan den klistras in: en mening som
beskriver ett reguljärt uttryck beskriver inte en lista med strängar. Innehåller
meningen själv en escape ska raden köras genom `cat -A` efter kopieringen, så att
en escape som tappats bort syns.

### 2026-10-10 — test: U+FEFF står rått i två nya testfiler, under kommentarer som säger att tecknet står som escape
**Vad gick fel:** Återfall av posterna 2026-09-11, 2026-09-14 (U+2013 stod rått)
och 2026-09-23 (kommentaren påstår escaper). `tests/report-csv.test.js` rad 30–32
lyder "U+FEFF BYTE ORDER MARK och U+000D U+000A, skrivna som escaper. Ett rått
tecken här går inte att se i en genomläsning" och följs av
`const BOM = '<rått U+FEFF>';`. `tests/report-api.test.js` rad 621–624 säger
"Escaperna står för tecken som inte syns" ovanför rubrikraden, som börjar med
samma råa tecken, och rad 659 i samma fil har det också. Sökningen
`grep -rn $'\xef\xbb\xbf' src tests`, rörledd genom `cat -v`, ger `M-oM-;M-?` på
exakt de tre raderna, och de två filerna har noll förekomster av escapen
(`grep -c 'uFEFF'` ger `0` för båda). Del 1:s `tests/csv.test.js` skriver samma
tecken som escape (`grep -c` ger `1`), så del 3 gick bakåt jämfört med sin egen
förlaga.
**Varför:** Sökkommandot som posten 2026-09-14 föreskriver räknar upp tre
kodpunkter (U+00A0, U+2013, U+2212), och U+FEFF var inte en av dem. Regeln gällde
"varje icke-ASCII-tecken", men kontrollen var skriven för en sluten lista, så det
fjärde osynliga tecken projektet använder hamnade utanför. Kommentaren kopierades
från förlagan och står nu ovanför ett värde som inte längre är en escape. Det är
samma glidning som posten 2026-09-23 beskriver, och den syns inte i en
genomläsning.
**Regel framåt:** Sök efter osynliga tecken med ett mönster som täcker *alla*
tecken utanför ASCII i strängliteraler, inte med en lista över kodpunkter: kör
`grep -nP "'[^']*[^\x00-\x7F][^']*'" <ändrade filer>` och läs varje träff.
Bokstäver i svenska ord står kvar, medan U+FEFF, U+00A0, U+2013, U+2212, U+200B
och varje annat tecken som inte syns byts mot escapen. Lägg dessutom till
`\xef\xbb\xbf` i alterneringen från posten 2026-09-14 och kör den innan paketet
lämnas vidare. Konkret här: `const BOM = '\uFEFF';` i `tests/report-csv.test.js`
och `'\uFEFF'` i `tests/report-api.test.js` rad 624 och 659.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-10 — test: textspärren mot talen 1 och 36 i reports.js går förbi med 3 * 12
**Vad gick fel:** Testet `talen 1 och 36 står aldrig skrivna som tak i
src/server/reports.js` (`tests/report-api.test.js` rad 256–269) läser källtexten
med tre villkor: att `\b36\b` inte finns, att `count` inte jämförs med en siffra,
och en `includes` av den exakta texten
`count < OVERVIEW_MIN_MONTHS || count > OVERVIEW_MAX_MONTHS`. Mutationen kördes i
en kopia av trädet: villkoret byttes mot `count > TAK` med `const TAK = 3 * 12;`,
och den exakta texten flyttades till en kommentar på raden ovanför. Hela sviten
gav då `ℹ tests 1098`, `ℹ fail 0` och `EXIT=0`. Talet står alltså skrivet i
`reports.js` igen, nu i en annan stavning, utan att något test faller. Inget
beteendetest kan märka det, eftersom båda stavningarna ger samma tal.
**Varför:** Spärren söker efter *stavningar* av talet (`36`, `count > <siffra>`)
i stället för att kräva *bindningen*, alltså att jämförelsen läser
`OVERVIEW_MAX_MONTHS`. `includes`-kontrollen matchar texten var den än står, även
i en kommentar. Det är samma grundorsak som posterna 2026-09-07
(`saveEntries as X`) och 2026-09-12 (de fetstilta paketmarkörerna): en spärr som
bara har prövats med de stavningar den själv är skriven för.
**Regel framåt:** En textspärr som ska kräva att ett namn används ska ta bort
kommentarerna innan den matchar, med
`källa.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')`, och därefter
kräva att jämförelsen står med namnet, inte bara att en siffra saknas. Innan
spärren räknas som skriven ska den ha prövats med minst tre stavningar: literalen
`36`, ett uttryck som `3 * 12` och en lokal konstant med kravtexten kvar i en
kommentar. Varje stavning ska ge `EXIT=1`, och kryssraden klistras in i
redovisningen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-10 — test: tre delvillkor i rapportens nya kod överlever mutation
**Vad gick fel:** Tre mutationer kördes en i taget i en kopia av trädet, och var
och en gav `ℹ tests 1098`, `ℹ fail 0` och `EXIT=0` på hela sviten:
(1) `budgetOre === null ? { text: EMPTY } : { amountOre: budgetOre }` i
`src/core/report-csv.js` (kolumnen Tak) bytt mot `budgetOre == null`;
(2) samma byte i villkoret för kolumnen Över tak;
(3) `if (req.method === 'GET')` före `handleReadReport` i `src/server/api.js`
bytt mot `if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'DELETE')`.
Med (1) och (2) blir ett tak som är `undefined` en tyst tom cell i filen. Med
originalkoden kastar `toCsv` i stället
`csvAmountSek kräver ett säkert heltal öre.`, vilket är det testet
`(RA30) ett belopp som inte är ett öretal släpps vidare och fälls av csvAmountSek`
säger att filen gör — men testet prövar bara kolumnen Belopp, aldrig kolumnen
Tak. Med (3) får `PATCH` och `HEAD` mot rapportvägarna `200` i stället för `405`,
eftersom 405-testet bara skickar `POST`, `PUT` och `DELETE`. Däremot prövar
`tests/bill-api.test.js` rad 360 och `tests/plan-api.test.js` rad 344 `PATCH`.
**Varför:** Byggarens 78 mutationer prövade värden och felmeddelanden, inte de
villkor som skiljer `null` från `undefined` eller `GET` från alla andra metoder.
Testdatan för kolumnen Tak innehöll bara `null` och giltiga tal, och testet för
metoderna bara de tre som en annan väg i samma fil använder. Tionde gången ett
delvillkor i projektet visar sig sakna skydd av något test.
**Regel framåt:** Ett villkor som skiljer ut ett *enda* värde (`=== null`,
`=== 'GET'`) ska ha ett testfall med det närliggande värde villkoret *inte* ska
släppa förbi: `undefined` för `=== null`, `PATCH` och `HEAD` för `=== 'GET'`.
Konkret ska `(RA30)`-fallet för skadade tal också köras med värden i kolumnen Tak
(`budgetPerMonthOre: [undefined]` och `[NaN]`), och 405-testet för rapportvägarna
ska ha `PATCH` och `HEAD` i metodlistan. Mutationerna `=== null` → `== null` och
`=== 'GET'` → "allt utom POST, PUT och DELETE" ska ge `EXIT=1` med kryssraden
inklistrad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-10 — process: två val på rapportvägen byggdes och låstes i test utan att ARKITEKTUR.md avgjort dem
**Vad gick fel:** `ARKITEKTUR.md` rad 10697–10715 säger att `<N>` följer
`segmentAfter`-regeln, "ingen trimning, ingen avkodning och ingen normalisering —
ett värde som inte matchar exakt finns inte", men tar inte ställning till
inledande nollor. `reportFromPath` i `src/server/api.js` läser `N` med `Number()`
efter `/^[0-9]+$/`, så `/api/rapport/2026-10/012` och `/api/rapport/2026-10/0012`
ger samma `200` med tolv månader som `/12`, medan `/00` ger `400`. Testet
`(RA18) gränserna 1 och 36 och ett tal med inledande nolla ger 200` i
`tests/report-api.test.js` rad 477–488 gör det valet bindande. På samma sätt säger
tabellen bara "`200` med rapporten", medan `handleReadReport` svarar
`{ months, rows, largest }`. Den kroppen är det kontrakt som gränssnittet i punkt
4 ska byggas mot, och den står inte i dokumentet. Byggaren redovisade båda valen
öppet men byggde dem ändå, trots att `CLAUDE.md` säger "ändra `ARKITEKTUR.md`
först, bygg sedan".
**Varför:** Byggaren lämnade tillbaka punkt 4 eftersom specen hade hål, men
bedömde att hålen i punkt 3 var små nog att fylla själv. Ett test som låser ett
val som dokumentet inte gjort blir i praktiken ett andra facit: nästa arkitekt
som skriver regeln möts av ett grönt test som kanske säger emot den. Det är samma
ordningsfel som posten 2026-09-14 om testfall som byggdes utan sin rad i
`ARKITEKTUR.md`.
**Regel framåt:** Hittar byggaren ett fall som specen inte avgör — inledande
nollor, svarskroppens fält, en statuskod — ska fallet lämnas tillbaka till
arkitekten innan något test skrivs för det, precis som punkt 4 lämnades tillbaka.
Ett "eget val" i redovisningen räknas som ett öppet hål, inte som ett beslut.
Konkret ska arkitekten i `ARKITEKTUR.md` avgöra om `/012` ger `200` eller `404`
(`segmentAfter`-principen talar för `404`, med mönstret `/^(0|[1-9][0-9]*)$/`)
och skriva ut 200-kroppen på JSON-vägen som `{ months, rows, largest }`. Först
därefter får testet på rad 477–488 stå kvar eller skrivas om.

### 2026-10-10 — dokumentation: spärrtabellen för report-csv.js skriver rad 5 och 6 annorlunda än koden
**Vad gick fel:** Tabellen "Ingångsspärrar i `src/core/report-csv.js`" i
`ARKITEKTUR.md` rad 10818–10825 har kolumnrubriken "Villkor, skrivet som i
koden" och anger rad 5 som
`report.rows[i].perMonthOre.length !== report.months.length`. Koden i
`checkReport` i `src/core/report-csv.js` lyder
`!Array.isArray(report.rows[i].perMonthOre) || report.rows[i].perMonthOre.length !== report.months.length`,
och rad 6 skiljer sig på samma sätt. Kommandot
`sed -n 10816,10826p ARKITEKTUR.md | grep -c "Array.isArray(report.rows\[i\].perMonthOre)"`
ger `0`. Stycket under tabellen (rad 10833–10836) kräver själv `Array.isArray`
före längden, så filen ger två svar på hur villkoret ser ut. Koden följer
stycket, så det är tabellen som är fel. Delvillkoret bär: mutationen som tar bort
`Array.isArray` ur rad 5 ger `EXIT=1` med två fallerande testfall.
**Varför:** Kravet på `Array.isArray` lades till som ett stycke under tabellen
och inte på tabellraden. Det är samma fel som posterna 2026-08-23 (två facit i
samma fil) och 2026-09-02 (`totalYearlyOre`-tabellen) beskriver. Tionde gången
`ARKITEKTUR.md` innehåller ett påstående om koden som koden inte uppfyller.
**Regel framåt:** Läggs ett delvillkor till i en spärrtabell med rubriken
"skrivet som i koden" ska det skrivas *på tabellraden*, aldrig i ett stycke under
tabellen. Kontrollen är mekanisk och körs efter varje ändring av tabellen: för
varje rad, kör `grep -cF "<villkoret i tabellen>" <modulen>` och kräv minst `1`.
Ett villkor som i koden sträcker sig över flera rader jämförs efter att
radbrytningar och indrag normaliserats bort.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-11 — dokumentation: steg 5 lämnades vidare med sju "inte körd"- och "Byggaren ska"-rader som redan är utförda
**Vad gick fel:** Återfall av posten 2026-09-07 ("fem 'inte kört av
arkitekten'-markörer står kvar i ARKITEKTUR.md fast körningen är gjord").
Beslutsloggen för steg 5 del 3 och avsnittet "Nedladdningen" säger fortfarande
att fyra saker är okörda eller ska göras: rad 11251 ("arkitekten har ingen
körning bakom det; byggaren kör ..."), rad 11582–11583 ("Läsningen är inte körd
... **Byggaren ska** ... asserta längden"), rad 11612 och 11623 ("**Byggaren
ska** låta (95):s andra argument ..." och "Talen 14 till 17 är arkitektens
räkning ..., inte körda"), rad 11635 ("**byggaren ska** döpa om dem") och rad
11674–11675 ("arkitektens läsning och inte körd: **byggaren ska** pröva det").
Alla fyra är utförda och stämmer: `tests/app.test.js` rad 4675, 4684, 4692 och
4703 asserterar `anrop.length` 8, 11, 14 och 17 med de föreskrivna
meddelandena; `(D15)` står på `tests/demo.test.js` rad 1729 och `(RA37)` på
`tests/report-api.test.js` rad 382; granskarens körning av
`new Response(String.fromCharCode(0xFEFF) + 'a').text()` gav längden `1`, alltså
att `text()` tar bort BOM:en; och `grep -rnI $'\xef\xbb\xbf'` mot en `.js`-fil i
scratchpad vars första rad börjar med de tre byten gav en träffrad. Utfallen
står ingenstans i `ARKITEKTUR.md`.
**Varför:** Rättningarna skrevs "innan granskaren kör", som order i presens, och
samma mekanism som posterna 2026-09-04 (`Kvar i paket N`) och 2026-09-07 ("I
dagens", "inte kört av arkitekten") beskriver gjorde dem falska i samma stund
byggaren utförde dem. Beslutsloggen säger sedan 2026-09-07 att mekanismen "inte
kört av arkitekten" avskaffades, men den kom tillbaka med andra ord ("inte
körd", "arkitektens räkning", "ingen körning bakom det"). Den sökning posten
2026-09-07 föreskriver, `grep -n "inte kört\|inte körd\|arkitektens läsning"`,
träffar bara en del av raderna, eftersom den är skriven för de stavningar som
fanns då.
**Regel framåt:** Innan ett paket lämnas vidare kör arkitekten
`awk 'NR>=<avsnittets första rad>' ARKITEKTUR.md | grep -nE "inte kör(t|d|da)|arkitektens (läsning|räkning)|ingen körning|[Bb]yggaren (ska|kör)"`
och skriver om varje träff i dåtid med det körda utfallet och testets namn
("Körd i steg 5 del 3: `<kommando>` gav `<utfall>`, testfall `<namn>`"), eller
klistrar in körningen som visar att frågan fortfarande är öppen. Byggaren
redovisar utfallet av varje "Byggaren ska"-rad med radnumret i `ARKITEKTUR.md`,
så att arkitekten vet vilka rader som ska skrivas om. Ett utfall som bara står i
en testfil eller i en logg i scratchpad räknas inte som redovisat.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-11 — test: återställningen av URL.createObjectURL i loadApp skyddas av inget test
**Vad gick fel:** Återfall av posten 2026-09-22 ("laddarens återställning av den
frusna dagen ..."), vars regel säger att ett krav på att "återställa det
tidigare värdet" räknas som oprövat tills det har körts. `ARKITEKTUR.md` rad
11275–11279 kräver att `URL.createObjectURL` återställs "i **samma**
`t.after`-hook som `document`, `fetch` och dagen". Mutationen i en kopia av
trädet, där raden `URL.createObjectURL = tidigareCreateObjectURL;` i
`tests/helpers/dom.js` rad 696 togs bort, gav `node --test tests/app.test.js`
med `fail 0` och `EXIT=0`. Testet `(33) laddarens after-hook lämnar tillbaka
globalThis efter ett avvisat andra anrop` (`tests/app.test.js` rad 1888–1895)
prövar `globalThis.document` och `globalThis.fetch` men inte den tredje global
laddaren nu byter. Förvalet är lika oskyddat: att byta
`throw new Error('createObjectURL anropades utan attrapp')` på
`tests/helpers/dom.js` rad 54 mot `return 'blob:x'` gav också `fail 0` och
`EXIT=0`.
**Varför:** Laddaren fick en ny global, men testet som prövar återställningen
räknar upp sina globaler vid namn och lästes inte om när listan växte. Det är
samma form som posten 2026-09-07 om `writeQueue`, där ett nytt namn söktes upp i
koden men inte i det som beskriver koden. Specen säger *var* återställningen ska
stå, men inte att den ska ha ett testfall, och mutationslistan för steg 5 har
ingen rad för attrappen.
**Regel framåt:** Varje global som `loadApp` sätter ska stå i testet för
after-hooken. Konkret ska `(33) laddarens after-hook ...` också kräva
`URL.createObjectURL === CREATE_OBJECT_URL_FORE_TESTERNA`, med konstanten läst
överst i filen på samma sätt som `FETCH_FORE_TESTERNA`, och mutationen som tar
bort `URL.createObjectURL = tidigareCreateObjectURL;` ska ge `EXIT=1` med den
kryssraden. Förvalet ska ha ett eget fall: ett test som klickar på
`report-download` utan att skicka `createObjectURL` ska få den kastade texten.
När en global läggs till i laddaren ska raderna med `tidigare` i
`tests/helpers/dom.js` och testet för after-hooken läsas mot varandra, och varje
global ska finnas i båda.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-11 — test: nedladdningen kan läsa förvalsperioden i stället för reportCount utan att något test faller
**Vad gick fel:** Återfall av posten 2026-09-16 ("datumkolumnen i kortet
Kommande dragningar kan bytas mot startDate"). `downloadReport` i
`src/web/app.js` rad 1290 hämtar
`` `/api/rapport/${reportMonth}/${reportCount}/csv` ``, och specens (97) kräver
just `<reportCount>`. Mutationen `${reportCount}` → `${REPORT_DEFAULT_PERIOD}`
gav `node --test tests/app.test.js` med `fail 0` och `EXIT=0`. Det enda
testfallet som laddar ned, `(97)` (`tests/app.test.js` rad 4780), gör det utan
att först byta period, så `reportCount` är `12`, alltså lika med förvalet, i all
testdata. För användaren betyder mutationen att den som väljer `3 mån` och
klickar på `Hämta som CSV` får en fil med tolv månader.
**Varför:** Testet prövar *vilken månad* nedladdningen gäller (efter ett
misslyckat månadsbyte), men inte *vilken period*, och perioden har samma värde
som förvalet i varje scenario. Två fält som är lika i all testdata går inte att
skilja åt, vilket är regeln i posten 2026-09-16, och den lästes inte mot (97).
**Regel framåt:** Ett testfall som prövar en adress ska byta varje led i
adressen bort från sitt förval innan anropet görs. För (97) betyder det att
klicka på `report-period-3`, svara `200` och därefter ladda ned, och kräva
`` `${rapportvag(MANAD, 3)}/csv` ``. Mutationen `${reportCount}` →
`${REPORT_DEFAULT_PERIOD}` i `downloadReport` ska stå i (97):s mutationskolumn
och ge `EXIT=1` med (97):s kryssrad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-11 — test: kolumnrubrikerna i F2 kan skrivas om eller byta plats utan att något test faller
**Vad gick fel:** Rubrikerna `Slag`, `Kategori`, `Snitt per månad`, `Summa`,
`Tak` och `Över taket` är användarens beslut F2 och står i `src/web/index.html`
rad 472. Ingen testfil innehåller rubriken `Snitt per månad` (sökningen över
`tests` ger noll träffar). Två mutationer kördes i en kopia av trädet mot hela
sviten: (a) de fyra sista rubrikerna bytta mot `Medel`, `Totalt`, `Budget` och
`Över` gav `fail 0` och `EXIT=0`; (b) `<th>Slag</th><th>Kategori</th>` bytt mot
`<th>Kategori</th><th>Slag</th>` gav också `fail 0` och `EXIT=0`. Med (b) står
`Inkomst` och `Utgift` under rubriken `Kategori` och kategorinamnen under `Slag`,
eftersom `reportRow` skriver cellerna i en fast ordning som inget kopplar till
rubrikernas ordning.
**Varför:** Kravlistans (90) räknar upp uppmärkningen som ska stå i `index.html`
(id:n, `hidden`, knapparnas etiketter) men inte tabellhuvudet. (92) prövar
cellernas klasser och ordning i attrappen, och attrappen har inget `thead`. Av
F1 till F4 är rubrikerna det enda som saknar testfall, och de är också det enda
som binder ihop två filer: ordningen i `index.html` och ordningen i `reportRow`.
**Regel framåt:** Varje användarbeslut (F-punkt) ska ha minst ett testfall som
kräver dess text ordagrant, och mutationen som ändrar texten ska stå i punktens
mutationskolumn. Konkret ska (90) läsa `index.html` och kräva
`<th>Slag</th><th>Kategori</th><th>Snitt per månad</th><th>Summa</th><th>Tak</th><th>Över taket</th>`
ordagrant, och ordningen ska kopplas till cellerna genom en lista
`[['Slag', 'report-kind'], ['Kategori', 'report-category'], ...]` som testet
prövar mot både `index.html` och klasserna i (92). Mutationerna (a) och (b) ovan
ska ge `EXIT=1` med (90):s kryssrad.

### 2026-10-11 — gränssnitt: ett rapportfel står kvar i #month-error efter att ett nytt försök lyckats
**Vad gick fel:** `loadReport` och `downloadReport` i `src/web/app.js` skriver
serverns text i `#month-error` vid ett misslyckat svar (rad 1242 och 1306), men
ingen av dem tömmer elementet vid ett senare `200` (rad 1246 anropar bara
`renderReport` och sedan `showCard`). Scenariot kördes med den incheckade
DOM-attrappen i en kopia av trädet. Ett klick på `6 mån` som svarade `500` gav
`#month-error = "Det gick inte att läsa dina uppgifter. Försök igen."` och fyra
rader. Ett därpå följande klick på `3 mån` som svarade `200` gav en rad och
markeringen `["true","false","false"]`, men **samma text stod kvar i
`#month-error`**. Användaren gör det texten ber om, försöker igen och lyckas,
men ser fortfarande beskedet om att det misslyckades bredvid den nya rapporten.
Texten försvinner först vid nästa lyckade hämtning av *månaden*.
**Varför:** `#month-error` delas av månadens och rapportens hämtningar.
Svarstabellen för `loadReport` (`ARKITEKTUR.md` rad 11104–11110) har en rad per
svar som säger vad som *skrivs* vid ett fel, men ingen rad för vad som händer
med elementet vid `200`. Månadens regel ("töms vid varje lyckad hämtning, och
bara då") gäller månaden, och ingen tog ställning till om en lyckad rapport får
tömma ett fel som kan ha kommit från månaden. Det är det tredje tillståndet som
posten 2026-09-10 ("totalrutan och tomläget har ett tredje tillstånd som specen
inte nämner") kräver en rad för: ett element som bara skrivs på felvägen.
**Regel framåt:** När ett element delas av flera hämtningar ska specen ange, för
varje hämtning, vad ett `200` gör med elementet och vems fel det får tömma.
Arkitekten avgör det i svarstabellen för `loadReport` och i stegen för
`downloadReport`. Två möjliga lösningar är att rapportens fel får ett eget
element i kortet, eller att `#month-error` töms vid `200` bara om texten skrevs
av rapporten. Testfallet är obligatoriskt: ett misslyckat periodbyte följt av
ett lyckat ska asserta `#month-error` efter det andra svaret, och likadant en
misslyckad nedladdning följd av en lyckad. Varje gång ett delat element får en
ny `textContent`-tilldelning ska alla tilldelningar av det elementet räknas upp
i specen, med vilken hämtning som skriver och vilken som tömmer.

### 2026-10-11 — test: "#month-error skrivs och töms aldrig av rapporten" prövas bara för loadReports 200, inte för 403 och nedladdningen
**Vad gick fel:** Återfall av posten 2026-09-23 ("de två 'oförändrad'-raderna i
facittabellen ... skyddas av inget test"). `ARKITEKTUR.md` rad 11139 slår fast
att `#month-error` "skrivs och töms aldrig av `loadReport` eller
`downloadReport`", och rad 11152 att "En hämtning som pågår tömmer inte
`#report-error`". Fyra mutationer som bryter de två meningarna kördes en i taget
i en kopia av trädet, och alla gav `node --test tests/app.test.js` med
`fail 0` och `EXIT=0`: (1) `MONTH_ERROR.textContent = '';` tillagt i
`loadReport`s gren för `403` (`src/web/app.js` rad 1246); (2) samma rad
tillagd efter `link.click()` i `downloadReport` (rad 1335); (3)
`REPORT_ERROR.textContent = '';` först i `loadReport`, före `fetch`; (4) samma
rad först i `downloadReport`. Mutation (1) träffar den vanligaste vägen i appen:
en Bas-användare får alltid `403` på rapporten, och vid start hämtas rapporten
sist, så ett `500` från räkningarnas eller sparmålens väg försvinner från
skärmen så snart rapportens `403` kommer. Det är precis den risk
beslutsloggen (rad 11741–11746) anger som skäl för `#report-error`, men
testfallet `(100) ett 200 på rapporten tömmer inte ett fel från räkningarnas väg`
(`tests/app.test.js` rad 5000) prövar den bara med svaret `200`.
**Varför:** (100):s mutationskolumn har en rad för varje tilldelning som *finns*
i koden, och `MONTH_ERROR` i `200`-grenen är den enda "inte tömma"-mutation den
nämner. Garantin i rad 11139 gäller däremot varje gren i två funktioner. Att
`#month-error` lämnas orört är ett utfall av typen "gör ingenting", och sådana
utfall fälls bara av en mutation som *inför* handlingen i varje gren, vilket är
regeln i posten 2026-09-23. Den tillämpades på en gren av fyra.
**Regel framåt:** En mening som säger att ett element "aldrig" skrivs eller töms
av en funktion ska ha en mutation per gren i funktionen som inför
tilldelningen. Testet ska ställa elementet i ett icke-tomt läge före svaret.
Konkret ska (100)(c) köras med rapportens svar `200` **och** `403`, och ett
motsvarande fall för nedladdningen (`200` med Blob och `403`) ska kräva att
räkningarnas text står kvar i `#month-error`. Mening rad 11152 ska ha ett fall
där ett anrop hänger och `#report-error` asserteras innan svaret kommer, för
både periodbyte och nedladdning. Mutationerna (1)–(4) ovan ska stå i (100):s
mutationskolumn och ge `EXIT=1` med (100):s kryssrad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-11 — test: den nya felraden #report-error kan tappa sin klass och sin role utan att något test faller
**Vad gick fel:** `ARKITEKTUR.md` rad 11061 gör uppmärkningen
`<p class="form-error" id="report-error" role="alert"></p>` bindande, och den
står i `src/web/index.html` rad 491. Två mutationer i en kopia av trädet gav
båda `node --test tests/app.test.js` med `fail 0` och `EXIT=0`:
`class="form-error"` bytt mot `class="x"`, och `role="alert"` struket. Med den
första visas rapportens fel utan felstilen. Med den andra läser en skärmläsare
inte upp felet. Ingen testfil innehåller `id="report-error"` som uppmärkning,
och kravlistans (90), som läser `index.html` för rapportens kort, räknar inte
upp elementet.
**Varför:** Regeln om statiska klasser i beslutsloggen (rad 11779–11799) gäller
bara klasser vars selektor "ett paket lägger till i `style.css`". `.form-error`
fanns före steg 5, så en klass som ett nytt element i steg 5 *använder* faller
utanför. Regelns eget skäl är att "en omdöpt klass i `index.html` tappar stilen
lika tyst som en omdöpt klass i `app.js`", och det gäller lika mycket ett nytt
element med en gammal klass. Regeln går alltså att följa bokstavligt, men den är
smalare än sitt skäl, vilket posten 2026-09-07 om millisekundförbudet varnar för.
`role="alert"` är inget klassnamn och omfattas inte av någon regel alls.
**Regel framåt:** Utlös regeln på *elementet* och inte på selektorn. Varje
element som ett paket lägger till i `index.html` ska asserteras med sin hela
öppnande tagg, alltså klass, id och varje attribut som påverkar stil eller
tillgänglighet (`role`, `aria-*`, `hidden`), i det testfall som läser
`index.html` för samma kort. Konkret ska (90) kräva
`<p class="form-error" id="report-error" role="alert"></p>` ordagrant, och de
två mutationerna ovan ska stå i (90):s mutationskolumn och ge `EXIT=1`.

### 2026-10-11 — dokumentation: rättningen av de okörda ordrarna lade till en ny, som sökmönstret inte fångar
**Vad gick fel:** Återfall av posten 2026-10-11 ("steg 5 lämnades vidare med sju
'inte körd'- och 'Byggaren ska'-rader"), i samma omgång som rättade den.
Beslutsloggen i `ARKITEKTUR.md` rad 11751–11754 säger "Uttrycken
`REPORT_ERROR.textContent = …` i (88), (96), (98) och (100) finns inte i
`src/web/app.js` förrän rättningen är byggd; sökningen per mutationsuttryck körs
efter bygget." Rättningen är byggd: uttrycket står i `src/web/app.js` på rad
1233, 1246, 1252, 1256, 1303, 1314, 1318, 1326 och 1335. Sökningens utfall står
inte i dokumentet. Arkitektens egen kontroll, den rubrikförankrade sökningen på
rad 11725–11727, ger ingen träff på meningen, eftersom den letar efter `inte
kör(t|d|da)`, `arkitektens (läsning|räkning)`, `ingen körning` och
`[Bb]yggaren (ska|kör)`. Meningen säger "förrän" och "körs efter bygget".
**Varför:** Sökmönstret räknar upp stavningar av en order i stället för rollen
"ett påstående om framtiden som blir falskt när det utförs". Det är samma fel
som posten 2026-09-12 beskriver om paketmarkörer förankrade i typografi: en
spärr prövad bara med de stavningar den själv är skriven för.
**Regel framåt:** Sökningen efter okörda markörer ska också fånga tidsord som
pekar framåt: lägg till `förrän|körs efter|ska köras|när .* är byggd` i
alterneringen och läs varje träff. En mening i beslutsloggen får aldrig villkora
sin sanning på en framtida byggnad ("finns inte förrän ..."). Skriv i stället
utfallet efter bygget, eller skriv kravet som en rad i kravlistan, vilket
beslutsloggen själv föreskriver på rad 11733–11736.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-11 — dokumentation: "inte byggda" om sparmål, rapporter och planer står kvar på tre ställen, varav ett visas för användaren
**Vad gick fel:** Tre texter säger att funktioner som är byggda inte finns:
(1) HTML-kommentaren i `src/web/index.html` rad 90–94 säger att "sparmål, delat
hushåll, rapporter, Mina funktioner och prioriterad support - är inte byggda
ännu"; (2) `ARKITEKTUR.md` rad 9437–9442, "Det demon inte visar", säger att
"prisplaner, behörighet, sparmål, räkningspåminnelser, delat hushåll och Mina
funktioner är **inte byggda**" och att "En planväxlare ... byggs inte"; (3)
`NOT_BUILT_TEXT` i `src/web/demo/banner.js` rad 29–30 säger samma sak i
bannerns hjälptext, som visas för besökaren så snart `DEMO` är sann. Planer,
behörighet (`requireFeature` och demons `kraverFunktion`), sparmål, räkningar
med påminnelse och rapporten är byggda, både i appen och i demon:
`src/web/demo/demo-fetch.js` har `PLAN_PATH` (rad 89), `BILLS_PATH` (rad 99),
`GOALS_PATH` (rad 103) och `REPORT_PATH_PREFIX` (rad 116). Kommentaren i (1)
kom in i commit `044f72d` (enligt `git log -S "är inte byggda ännu"`) och har
stått kvar genom steg 4 och 5.
**Varför:** Alla tre beskriver projektets läge när de skrevs ("ännu", "byggs
inte") och är alltså samma sorts åldrande påstående som posterna 2026-09-04
(`Kvar i paket N`) och 2026-09-12 (framtidspåståenden om paket 7). Sökningarna
som de posterna föreskriver körs mot `ARKITEKTUR.md`, inte mot kommentarer i
`src/web/` eller mot användarvända konstanter. `banner.js` säger själv att
texten är "Samma uppräkning som ARKITEKTUR.md under 'Det demon inte visar'".
Två kopior av samma påstående åldrades därför tillsammans, och ingen av dem har
ett test.
**Regel framåt:** När ett steg bygger en funktion som tidigare var bortvald,
kör `grep -rniE "inte byggd|inte byggt|byggs inte|ännu" src ARKITEKTUR.md README.md`
och läs varje träff som nämner funktionen. En användarvänd konstant som räknar
upp vad som "inte är byggt" (`NOT_BUILT_TEXT`) ska ha ett test som jämför
uppräkningen mot `FEATURE_LABELS` och de vägar demon svarar på. Konkret ska
arkitekten skriva om "Det demon inte visar" så att bara delat hushåll, Mina
funktioner, prioriterad support och betalning står kvar. Därefter rättar
byggaren `NOT_BUILT_TEXT` och HTML-kommentaren efter den.

### 2026-10-11 — dokumentation: README säger att alla sökvägar utom / och /app ger 404 utan innehåll
**Vad gick fel:** `README.md` rad 550–552 ("En felstavad adress ger en blank
sida") säger "Andra sökvägar än `/` och `/app` svarar `404` utan innehåll". En
körning mot en server på port 3197 med databas och datafil i scratchpad gav
`GET /apps` → `404` och `0` byte, men `GET /tema.css` → `200` (8209 byte) och
`GET /api/finnsinte` → `404` med kroppen `{"error":"Okänd adress."}`.
`STATIC_ROUTES` i `src/server/server.js` rad 51–60 serverar dessutom
`/landning.css`, `/style.css`, `/app.js` och `/priser.js`, och `/core/`,
`/demo/` och `/bilder/` serveras också.
**Varför:** Meningen generaliserade det användaren ser (en felstavad sidadress
ger en blank sida) till ett påstående om servern, utan att routningen lästes.
Dokumentatorn kunde inte köra servern, och påståendet skrevs därför ur
resonemang i stället för ur en körning. Det är samma grundorsak som posten
2026-08-18 om testkommandot.
**Regel framåt:** Ett påstående i `README.md` om vad servern svarar ska avgränsas
till det som prövats, och den som granskar ska köra minst en adress per
grupp i `STATIC_ROUTES`, `/core/`, `/api/` och en okänd sidadress. Här räcker
lydelsen "En felstavad sidadress, till exempel `/apps`, svarar `404` utan
innehåll, så webbläsaren visar en tom sida."

### 2026-10-12 — dokumentation: landningssidan lovar fortfarande månadskostnad, årskostnad och nästa dragning, som appen inte räknar fram
**Vad gick fel:** Återfall av posten 2026-09-12 ("fyra framtidspåståenden om
paket 7 är nu falska, och den nya rutinen fångar inget av dem"), i rättelsen
som skulle göra att landningssidan "lovar inget som inte finns".
`ARKITEKTUR.md` ("Landningssidan lovar inget som inte finns", rad ca 9549) säger
att "Kontrollen mot koden 2026-10-11 hittade löften på tre ställen", och alla tre
gäller planfunktioner. `src/web/landning.html` lovar dock på fem ställen det som
appen från paket 1–8 gjorde och som dagens app inte gör:
- rad 9, sidans `meta description`: "visar månadskostnad, årskostnad och vad som
  dras härnäst";
- rad 87, inledningen: "Du ser månadskostnaden, årskostnaden och vad som dras
  härnäst";
- rad 214, "Räknat i öre": "En kvartalsutgift blir rätt månadskostnad och rätt
  årskostnad";
- rad 249, "Få överblick": "Månadskostnad, årskostnad och nästa dragning räknas
  fram åt dig och står överst";
- rad 317, FAQ-svaret om en utgift som dras var tredje månad: "Appen räknar om
  det till månadskostnad och årskostnad och visar nästa dragningsdatum".

Körning mot en server i en kopia, med data i scratchpad: en kvartalsmall på
900 kr skapad i `2026-10` gav `expenseOre` `90000` i `2026-10` och `2027-01` och
`0` i `2026-11` och `2026-12`. Ingen omräkning till månads- eller årskostnad
sker. Postraden i `renderItem` (`src/web/app.js`) visar namn, kategori, belopp
och återkommandemärket, men inget dragningsdatum, och `src/web/app.js`
importerar varken `cost.js` eller `nextDueDate`. Överst i månadsvyn står
Inkomster, Utgifter, Sparande och Kvar att leva på.
**Varför:** Kontrollen gick från `FEATURE_LABELS` och `NOT_BUILT_FEATURES` till
sidan, och (P18) söker efter funktionsnamn och fyra fasta fraser. Den hittar
därför bara löften om *planfunktioner*. Användarens beslut gäller allt som inte
finns, och de här meningarna skrevs för appen i paket 1–8 (månadskostnad per
post, `Kommande dragningar`). När appen byggdes om till en månadsbudget lästes
de aldrig om. Kontrollen var förankrad i en sluten lista (funktionsnycklarna) i
stället för i rollen "ett påstående om vad appen gör". Det är samma fel som
posterna 2026-09-07 (`saveEntries as X`), 2026-09-12 och 2026-09-22
(klockkontrollen) beskriver.
**Regel framåt:** En kontroll av att en sida "inte lovar något som inte finns"
läser varje mening på sidan, inte bara de meningar som innehåller ett
funktionsnamn. Ta ut den synliga texten (taggar, kommentarer, `<script>` och
`<svg>` bortrensade, `meta description` med), och skriv i specen en rad per
mening med påstående och den kodrad eller körning som visar att det stämmer.
Konkret ska arkitekten skriva om de fem meningarna ovan efter dagens app, lägga
in lydelsen ordagrant i "Landningssidan lovar inget som inte finns" och lägga
till `månadskostnad`, `årskostnad` och `nästa dragning` i (P18):s förbjudna
fraser. `Räkningar i tid` (rad 133) ska bedömas för sig: räkningar har
förfallodag och intervall, och `Betald` flyttar fram dem.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-12 — test: talet i den nya fördelen "Tolv månader i en översikt" skyddas inte av något test
**Vad gick fel:** `ARKITEKTUR.md` skriver fördelen `Hela året på en gång` med
stycket "Tolv månader i en översikt: …" som bindande ordagrant och motiverar
det med "Påståendet stämmer mot koden: `readOverview` svarar med tolv månader
(`OVERVIEW_MONTHS` i `src/server/api.js`)". Mutationen `Tolv månader i en
översikt` → `Tretton månader i en översikt` i `src/web/landning.html`, körd i en
kopia av trädet, gav `node --test tests/priser.test.js` med `fail 0` och
`EXIT=0`. (P18) kräver bara rubriken `<h3>Hela året på en gång</h3>`, inte
stycket.
**Varför:** Specen kontrollerade påståendet mot koden när det skrevs, men
kopplingen mellan talet på sidan och `OVERVIEW_MONTHS` står bara i prosa. Ändras
översiktens längd, eller texten, lovar sidan något annat än appen gör utan att
något test märker det. Det är samma lucka som posten 2026-10-11 om F2:s
kolumnrubriker: en bindande text utan test.
**Regel framåt:** Ett påstående på landningssidan som specen säger "stämmer mot
koden" ska ha ett test som läser båda: här ska (P18) kräva stycket ordagrant och
kontrollera att talordet motsvarar `OVERVIEW_MONTHS`, till exempel med en tabell
`{ 12: 'Tolv' }` i testet och en assertion som faller om konstanten ändras.
Mutationen `Tolv` → `Tretton` ska stå i (P18):s mutationskolumn och ge `EXIT=1`.

### 2026-10-12 — test: låstestets 20 processtarter har ingen omförsöksväg, och en barnprocess som startar långsamt gör hela sviten röd
**Vad gick fel:** Återfall av posten 2026-09-15 (SIGKILL-testets 200 forkar), i
ett annat test. `tests/lock.test.js` rad 272, `fall 1: instans två startar inte
mot samma datafil, 20 omgångar`, startar en server och därefter 20 instanser
mot samma datafil (`OMGANGAR = 20`, rad 47). Den väntar på varje instans med
`waitForClose` (rad 227–237) och tidsgränsen `CHILD_START_TIMEOUT_MS = 30000`.
Ett `timeout` går rakt till `assert.equal(utfall.kind, 'close', …)` på rad 289.
I loggarna i scratchpad har testet körts i 86 fullkörningar, och de två som föll
(`mut-P20-5.log`, 181 091 ms, och `npm4-2.log`, 36 420 ms) föll båda med
`omgång 1: instans två avslutades aldrig (timeout): exitCode=null,
signalCode=null, stdout="", stderr=""`. Koden var oförändrad: övriga 84 körningar
gav `✔` på cirka 4–6 s, och granskarens tre körningar 2026-10-12 gav
`ℹ tests 1154`, `ℹ fail 0` och `EXIT=0` var. `exitCode=null` och tom utdata
betyder att barnprocessen levde men inte hann skriva sin rad på 30 s. Barnet
dog alltså inte, och låset fungerade.
**Varför:** Regeln från 2026-09-15 kräver att varje icke-deterministiskt utfall
i en loop med processtarter antingen tas om upp till ett tak, eller står i
`ARKITEKTUR.md` som ett hårt fel med skälet utskrivet. Den skrevs och tillämpades
bara för SIGKILL-testet i `tests/storage.test.js`. Ingen sökning gjordes efter
andra tester med samma form, alltså en loop med `spawn` och en tidsgräns som
domare. Därför står låstestet kvar med en tidsgräns som skiljer "barnet dog"
från "barnet startade långsamt" bara genom att båda blir ett fel. Följden är att
`CLAUDE.md`:s grind "`npm test` ska ge `fail 0` och exit 0" är icke-deterministisk
också i det här testet. Den har slagit fel i ungefär 2 av 86 körningar på den
här maskinen, och felet syns för en byggare som en regression i det paket hen
just arbetar med.
**Regel framåt:** Kör `grep -lnE "spawn\(|fork\(" tests/*.test.js` och tillämpa
regeln från 2026-09-15 på varje träff, inte bara på det test en lärdom namnger.
För `fall 1` i `tests/lock.test.js`: ett `timeout` där barnet lever
(`exitCode === null` och `signalCode === null`) ska döda barnet, kassera omgången
och köra en ny, upp till ett tak som skrivs i `ARKITEKTUR.md` (förslagsvis 3
kasserade omgångar). Antalet kasserade omgångar asserteras mot taket och skrivs
ut i felmeddelandet. Ett barn som avslutas med fel kod, skriver till stdout
eller skriver en annan stderr är fortfarande ett hårt fel. Felet ligger utanför
den rättelse där det upptäcktes och rättas som ett eget paket. Tills dess räknas
en röd körning med just det här meddelandet som ogiltig och tas om, och tre
gröna körningar i rad krävs, enligt posten 2026-09-07 om `fail 1`.

### 2026-10-13 — test: sonden /bilder/hero-ekonomi.jpeg ger 404 för att filen saknas, inte för att mönstret avvisar ändelsen
**Vad gick fel:** Beslutsloggen i `ARKITEKTUR.md` del 6 motiverar "Servern får
`jpg`, inte `jpeg`" med att "sonden `/bilder/hero-ekonomi.jpeg` kräver `404`",
men sonden kan inte fälla den mutation beslutet handlar om: `IMAGE_FILE_PATTERN`
i `src/server/server.js` ändrat från `(png|svg|jpg)$/` till
`(png|svg|jpg|jpeg)$/` ger med `tests/hero.test.js` och `tests/server.test.js`
`ℹ fail 0` och `EXIT=0`, eftersom någon fil `hero-ekonomi.jpeg` inte finns och
servern därför svarar `404` oavsett mönstret. Sonden `.JPG` bär däremot sitt
skydd: flaggan `/i` på samma mönster ger `EXIT=1` och
`✖ sökvägsfiltret för /bilder/: en sökväg ut ur bildkatalogen ger 404 utan kropp`,
eftersom NTFS hittar `hero-ekonomi.jpg` under det versala namnet.
**Varför:** Sonden skrevs efter det utfall den förväntas ge (`404`) och inte
efter den kodväg som ska ge det; en `404` kan komma både från mönstret och från
att filen saknas, och bara det första är det beslutet kräver. Mutationslistan i
(H1) räknar inte upp "lägg till `jpeg` i mönstret", så ingen körning visade att
sonden inte kan skilja de två orsakerna åt. Samma form som posten 2026-09-07
(`app.js` hämtas över HTTP och jämförs byte mot byte, så vilket innehåll som
helst passerar).
**Regel framåt:** En sond som ska bevisa att ett mönster avvisar ett namn ska
gälla ett namn vars fil **finns** på disk under en form filsystemet hittar, så
att `404` bara kan komma från mönstret — eller kombineras med ett direkt test av
mönstret (`IMAGE_FILE_PATTERN.test('hero-ekonomi.jpeg') === false`). Varje
motivering i beslutsloggen av formen "sonden X kräver Y" ska ha en mutation i
kravlistan som tar bort det skydd sonden påstås ge, körd med `EXIT=1`.

### 2026-10-13 — test: (H3):s krav på exakt en url() i landning.css ser bara dubbelfnuttade adresser
**Vad gick fel:** (H3) i `tests/server.test.js` tar ut adresserna i
`src/web/landning.css` med `/url\("([^"]+)"\)/g` och kräver exakt en träff, men
CSS tillåter också `url('…')` och `url(…)` utan citattecken. Körd i en kopia:
raden `background-image: url(bilder/finns-inte.png);` tillagd i `.hero-inre` ger
`ℹ fail 0` och `EXIT=0` — en andra bildadress till en fil som inte finns passerar
alltså det krav som ska fånga en andra adress. Mutationen i kravlistan,
`url("bilder/logga.png")`, fälls bara därför att den råkar vara skriven med samma
citattecken som mönstret.
**Varför:** Spärren läser källkod som text och prövades bara med den stavning den
själv är skriven för — samma fel som posterna 2026-09-07 (`saveEntries as X`),
2026-09-12 (paketmarkörerna) och 2026-09-22 (WeakSet-spärren och `t.test`).
**Regel framåt:** Ett mönster som plockar ut `url(...)` ur CSS ska täcka alla tre
stavningarna: `/url\(\s*(["']?)([^"')]+)\1\s*\)/g`. Mutationslistan för en
textspärr ska ha en rad per stavning språket tillåter, och varje rad ska ha körts
med `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-13 — tema: --gron-djup blev en token utan användare när --hero-till togs bort
**Vad gick fel:** `ARKITEKTUR.md` del 6 tar bort `--hero-fran` och `--hero-till`
med skälet "en token utan användare är en osann uppgift om vad temat bär", men
`--hero-till` var den enda användaren av `--gron-djup`: `git grep -n
"var(--gron-djup)" HEAD -- src` gav en träff (`--hero-till` i `src/web/tema.css`)
och samma sökning i arbetsträdet ger noll, medan `--gron-djup: #025b38;` står kvar
på rad 19 och i palettabellen i `ARKITEKTUR.md`. Den gamla HTML-kommentaren i
hero ("8,22:1 mot --gron-djup") försvann i samma ändring.
**Varför:** Principen tillämpades på de tokener uppdraget namngav men inte ett
led längre ner: ingen sökte efter vilka tokener som förlorade sin sista användare
när `--hero-till` försvann. Samma grundorsak som posten 2026-09-07 om
`saveEntries`, som blev en export utan anropare när `updateEntries` tog över.
**Regel framåt:** När en token, export eller variabel tas bort ska varje token den
refererar till (`var(--x)` i dess värde) sökas med `grep -rn "var(--x)" src` efter
borttagningen. Ger sökningen noll ska den antingen tas bort i samma ändring eller
få en rad i `ARKITEKTUR.md` som säger att den står kvar och varför — för en
palettoken uppmätt ur loggan är "den hör till paletten" ett godtagbart skäl, men
det ska stå skrivet.

### 2026-10-13 — dokumentation: steg 10 kräver noll träffar på ett mönster som (H5) måste innehålla
**Vad gick fel:** Byggarens instruktion 10 i del 6 säger att
`grep -rn "hero-fran\|hero-till\|rutnat\|hero-gradient" src tests` ska köras och
att "varje träff ska vara borta", men (H5) i samma kravlista kräver att
`tests/hero.test.js` förbjuder just de namnen, så kommandot ger alltid
`tests/hero.test.js:223:    for (const name of ['--hero-fran', '--hero-till', '--rutnat']) {`
och `EXIT=0`. Instruktionen går inte att uppfylla bokstavligt.
**Varför:** Sökningen skrevs innan testet som förbjuder namnen fanns, och ingen
körde den mot den färdiga kravlistan. Samma fel som posten 2026-09-10
(sökmönstret skrevs in i filen det söker i).
**Regel framåt:** En sökning som ska ge noll träffar ska utesluta den fil som
äger förbudet, och uteslutningen skrivs ut i kommandot (här
`grep -rn … src tests | grep -v "^tests/hero.test.js:"`). Kör varje sådant
kommando efter att kravlistan är färdigskriven och klistra in utdatan.

### 2026-10-13 — test: kommentaren om bildkatalogen säger att alla png-loggor hämtas av sidorna
**Vad gick fel:** Den omskrivna kommentaren i testfallet `varje bild i
src/web/bilder levereras under /bilder/ med sitt eget innehåll` i
`tests/server.test.js` säger "Katalogen har loggorna i png, som headern,
sidfoten, appens sidomeny och faviconen hämtar", men av de tre png-filerna hämtas
bara `logga-liten.png`: `grep -rn "logga\.png\|logga-beskuren" src/web --include=*.html --include=*.js`
ger ingen `src`- eller `href`-träff för `logga.png` eller `logga-beskuren.png`.
`ARKITEKTUR.md` säger i samma ändring rätt sak om `logga-beskuren.png` ("Ingen
sida").
**Varför:** Kommentaren skrevs om för att stryka ett antal (instruktion 7), och
den nya meningen skrevs ur minnet av vad loggan används till i stället för ur en
sökning — samma form som posten 2026-09-10 (kommentaren i `app.js` räknar upp två
av filens fem strängar).
**Regel framåt:** En kommentar som säger vilka filer som hämtar en resurs ska
skrivas efter en sökning på resursens namn i `src/web`, och kommentaren ska bara
räkna upp de filer sökningen visar. Skriv om till exempel: "Katalogen har
loggorna i png — `logga-liten.png` hämtas av headern, sidfoten, appens sidomeny
och faviconen — och hero-fotot `hero-ekonomi.jpg`, som `landning.css` hämtar."

### 2026-10-13 — test: (H12) och (H13) kräver att en regel innehåller en deklaration, men inte att den vinner kaskaden
**Vad gick fel:** Testet `(H12) landning.css har bilden utan slöja, och texten kan
inte hamna på bilden` och testet (H13) passerar trots att texten hamnar på bilden
eller vågen på bilden. Fyra mutationer kördes, var och en i en egen kopia under
scratchpad, med `tests/hero.test.js`, `tests/server.test.js`, `tests/demo.test.js`
och `tests/priser.test.js`. Alla fyra gav `ℹ tests 96`, `ℹ fail 0` och `EXIT=0`:
(G-5) raden `background-size: cover;` tillagd sist i det översta `.hero`, så att
bilden täcker hela sektionen och texten står på den på smal skärm; (G-2) regeln
`.hero-text { max-width: 46rem; }` tillagd efter `@media (min-width: 960px)`, så
att texten vid 960 bildpunkter blir 736 bred och når in i bildens halva;
(G-1) regeln `.hero { padding-bottom: 56.25%; }` tillagd efter `.hero-vag-yta`,
så att remsan försvinner och vågen ligger på bildens nederkant; (G-3) raden
`padding-bottom: 0;` tillagd sist i `.hero` i `@media (min-width: 960px)`.
**Varför:** Kraven är skrivna som `body.includes(deklaration)` och som
`bodies.some(...)`. Båda är sanna så länge deklarationen står någonstans, också när
en senare deklaration eller regel tar över. `HERO_SELECTORS` jämförs som en mängd
(`new Set`), så en andra regel med en selektor som redan finns syns inte.
`.hero-vag` skyddas mot just detta med `vagRules.length === 1`, men samma kontroll
gjordes inte för `.hero` och `.hero-text`, som bär layoutens hela bevis. Detta är
samma fel som posterna 2026-09-07 (`saveEntries as X`), 2026-09-22 (WeakSet och
`t.test`) och 2026-10-13 (`url()` med en stavning): en textspärr som bara prövats
med de stavningar den själv skrevs för.
**Regel framåt:** En spärr som läser CSS som text ska kräva att den bindande
deklarationen är den som gäller. Varje egenskap ska förekomma exakt en gång i
varje regelkropp som prövas, och antalet regler per selektor ska jämföras som en
lista med antal (här `.hero` 2, `.hero-text` 2, `.hero-inre` 2, `.hero h1` 2) och
inte som en mängd. Mutationslistan för en sådan spärr ska alltid ha tre rader per
skyddad deklaration: deklarationen ändrad, en andra deklaration av samma egenskap
sist i samma regel, och en ny regel med samma selektor sist i filen. Varje rad ska
ha körts med `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-13 — dokumentation: del 7 beskriver fortfarande den tillfälliga bilden i presens efter bytet till den slutliga
**Vad gick fel:** `hero.png` är den slutliga bilden: sha256 `de69bcc5…daba9b` och
279 561 byte, identisk med `Utgiftskollen – 1920×1080@1x.png` på skrivbordet
(kontrollerat med `cmp`). Ändå står flera meningar i `ARKITEKTUR.md` del 7 kvar i
presens om den tillfälliga bilden. Rad 13143 under "Bilden" säger "Längden ska vara
256 547 byte", medan steg 2 i "Byggarens instruktioner [hero-våg]" kräver 279 561.
Den bindande texten har alltså två svar på samma fråga. Rad 13630–13632 säger att
"den tillfälliga bilden visar dessutom fel namn", men telefonen visar inget namn.
Rad 13690 säger att kontrollen "görs för den tillfälliga bilden nu". Rad 13658
pekar på README "i dag rad 590–591", men raden är struken. Rad 14182 inleds med
`**Kvar efter steg 13, en order till byggaren:**`, fast ordern är utförd: den nya
kommentaren står i `tests/server.test.js` rad 255–264. `tests/hero.test.js` rad 22
säger fortfarande "bilden är tillfällig".
**Varför:** Bytet till den slutliga bilden fördes in som en ny post i
beslutsloggen. Avsnitten som skrevs när bilden var tillfällig lästes inte om. Det
är samma grundorsak som posterna 2026-09-04 (`Kvar i paket 3`) och 2026-09-07
("I dagens ..."): en mening i presens blir falsk när det den beskriver har hänt.
**Regel framåt:** När ett användarbeslut inträffar som en tidigare del väntade på
(här "när den slutliga bilden finns"), kör
`grep -n "tillfällig\|slutliga\|i dag rad\|Kvar efter\|ska vara [0-9]" ARKITEKTUR.md`
över hela delen och samma sökning i de testfiler delen styr. Varje träff skrivs om
i dåtid eller stryks, och utfallet före och efter klistras in. En rad som börjar
med `**Kvar` får inte stå kvar när ordern är utförd. Den skrivs om till
`**Utfört 2026-…:**` med det som gjordes.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-13 — dokumentation: mutation E-10 är skriven utan ankare, och läst bokstavligt träffar den fel svg
**Vad gick fel:** (H13):s mutationskolumn i `ARKITEKTUR.md` anger
"(E-10) i `landning.html`: `focusable="false"` borttaget ur vågens `<svg>`", men
strängen står nio gånger i filen (`grep -c 'focusable="false"' src/web/landning.html`
ger `9`). Mutationen läst som "ta bort `focusable="false"`" träffar den första
förekomsten, som ligger i menyikonen på rad 60. Den mutationen gav `ℹ fail 0` och
`EXIT=0` (granskarens G-4). Byggarens skript ankrade rätt, med strängen
`focusable="false">` följd av radbrytningen och `<path class="hero-vag-yta"`, och
den mutationen fälls. Skyddet finns alltså, men dokumentet beskriver det inte så
att någon kan upprepa det.
**Varför:** (H13) mutation (4) fick ett ankare när arkitekten såg att
`aria-hidden="true" ` står nio gånger. E-10 fördes in i tabellen från byggarens
redovisning och prövades inte på samma sätt. Kontrollen `grep -c "<uttrycket före
pilen>"` kräver bara minst en träff och ser därför inte att en sträng är tvetydig.
**Regel framåt:** Kontrollen av en mutationsrad kräver exakt en träff, inte minst
en. Ger `grep -c -F` mer än `1`, skrivs ankaret ut i tabellen med den omgivande
texten som gör strängen unik. Skriptet som kör mutationen ska använda samma
ankare och vägra köra om antalet träffar inte är `1`.

### 2026-10-13 — dokumentation: förhandsbilden sägs visa ett exakt möte "som räkningen ovan säger", men räkningen säger en bildpunkt
**Vad gick fel:** `ARKITEKTUR.md` rad 13804–13807 säger att bildens nederkant och
vågens överkant vid 375 bildpunkter båda låg vid 691,99, "alltså ett exakt möte
utan överlapp, som räkningen ovan säger". Räkningen ovan säger något annat, på rad
13789–13791: vågen har `bottom: -1px` och höjden `--vag-hojd`, "så den börjar en
bildpunkt under bildens nederkant". Steg 10 i byggarens instruktioner ritar vågen
från `headerH + sektionH - vag` utan `-1px`, så skissen räknade inte med den
bildpunkten.
**Varför:** Skissens utdata fördes in som en bekräftelse av räkningen utan att de
två jämfördes tal för tal.
**Regel framåt:** En mening som säger att en körning "stämmer med räkningen" ska
skriva ut båda talen, och räkningens tal ska tas ur samma regler som körningen
använde. Skiljer sig reglerna (här `bottom: -1px`), skriv ut skillnaden och vad den
betyder i stället för att kalla utfallet ett exakt möte.

### 2026-10-13 — dokumentation: mätningen av den slutliga bilden står i beslutsloggen utan utdata, och "33 stycken" utan kommando
**Vad gick fel:** Posten "Mätningen av den slutliga hero.png kördes" återger
mätningen i löptext: "den största kanalavvikelsen där var högst 7" och
"Kontrasterna blev desamma". Ingen rad ur `matning.mjs` eller `kant.mjs` är
inklistrad, medan posten om den tillfälliga bilden har hela utdatan. Steg 1–11 i
"Byggarens instruktioner [hero-våg]" säger "Alla mutationer i (H12) och (H13), 33
stycken" utan det kommando som räknar dem. Sakligt stämmer båda. Granskarens
körning av `matning.mjs` gav `längd: 279561 byte`, `vanligaste färgen (vänstra
området): a3c6f2, 828672 av 829440 bildpunkter, 99.91 %` och samma fem
kontrastrader som den tillfälliga bilden. `kant.mjs` gav `vänsterkanten (kolumn 0):
1080 punkter, 0 avviker mer än 8, största avvikelse 7`, med `EXIT=0`. Tabellen har
9 kvarvarande rader i (H12) och 24 i (H13).
**Varför:** Den andra mätningen sågs som en upprepning av den första och
sammanfattades. Lärdomen 2026-09-14 kräver ändå att ett mätvärde står med sitt
kommando och sin utdata, så att nästa läsare kan kontrollera det.
**Regel framåt:** Varje mätning som avgör ett stoppvillkor ska klistras in med
utdata i beslutsloggen, också när den upprepar en tidigare. Det räcker med de
rader stoppvillkoren läses ur, ordagrant. Ett antal mutationer skrivs med det
kommando som räknar dem, till exempel antalet `.log`-filer i loggkatalogen, eller
utan siffra.

### 2026-10-14 — test: kaskadspärrens led 3 och (H9) går förbi med en annan stavning av samma sak
**Vad gick fel:** Återfall av posterna 2026-10-13 ("(H3):s krav på exakt en
url() ser bara dubbelfnuttade adresser" och "(H12) och (H13) kräver att en regel
innehåller en deklaration, men inte att den vinner kaskaden"). Led 3 i
"Kaskadspärren [hero-kaskad]" i `ARKITEKTUR.md` lovar "Inga vägar runt listan i
de filer som laddas" och bygger på premissen att "`landning.html` laddar bara
`/tema.css` och `/landning.css`". (H12)(j) i `tests/hero.test.js` rad 476–484
prövar det med `includes('!important')`, `includes('@import')`,
`includes('<style')` och `includes('style=')`, alltså gemener och utan
mellanslag. Mutationerna kördes en i taget i en kopia av trädet under
scratchpad, med `node --test tests/hero.test.js tests/server.test.js
tests/demo.test.js tests/priser.test.js`. Alla sex gav `fail 0` och `EXIT=0`:
(1) `<div class="hero-text">` → `<div class="hero-text" STYLE="max-width: 46rem">`;
(2) samma med `style ="max-width: 46rem"`; (3) raden
`<link rel="stylesheet" href="data:text/css,.hero%7Bpadding-bottom:0%7D" />`
efter länken till `/landning.css`; (4) `@IMPORT "extra.css";` först i
`landning.css`; (5) `section { overflow: hidden ! important; }` sist i
`landning.css`; (6) `.fordel-x { background-image: URL(bilder/finns-inte.png); }`
sist i `landning.css`, som (H9) i `tests/server.test.js` rad 222–224 släpper
igenom trots kommentaren "Mönstret ser alla tre stavningarna av adressen".
HTML-attribut, at-regelnamn, `!important` och CSS-funktionsnamn är okänsliga för
skiftläge, och `!` och `important` får skiljas av blanktecken. (1), (2) och (3)
gör alltså det led 3 ska omöjliggöra: en stil i `landning.html` som skriver över
`HERO_RULES`. Ingen av dem står under "Det spärren inte fångar", och premissen
om de två stilmallarna prövas inte av något test. (`<STYLE>` i versaler fångas
av en slump, eftersom (P20) ser elementets innehåll som text.) Mutationerna
(K-15), (K-16) och (K-17) är skrivna med samma stavning som spärren och fälls
därför.
**Varför:** Spärren och mutationerna som ska pröva den skrevs i samma stavning,
så mutationerna kunde bara visa att spärren fungerar för det fall den redan var
skriven för. Rättningen av lärdomen om `url()` lade till citattecknens tre
stavningar men inte skiftläget, och led 3 räknade upp sina förbjudna konstruktioner
som strängar i stället för som den roll de har ("allt som kan lägga till eller
väga upp en stil i de tre filerna"). Det är samma fel som posterna 2026-09-07
(`saveEntries as X`), 2026-09-12 (paketmarkörerna), 2026-09-22 (WeakSet och
`t.test`) och 2026-10-13 (`url()` med en stavning).
**Regel framåt:** En textspärr mot CSS eller HTML jämför efter `toLowerCase()`
och med blanktecken tillåtna där språket tillåter dem: i led 3 betyder det
`/!\s*important/i`, `/@import\b/i`, `/<style\b/i` och `/\sstyle\s*=/i`, och i
(H9) flaggan `i` på `url(`-mönstret. Premissen om vilka stilmallar sidan laddar
ska vara ett eget krav: listan över `href` i varje `<link` vars `rel` innehåller
`stylesheet`, efter att HTML-kommentarerna tagits bort, ska vara exakt
`['/tema.css', '/landning.css']`. Mutationstabellen för en textspärr ska ha minst
en rad per stavning som skiljer sig i skiftläge eller blanktecken från spärrens
egen, och mutationerna (1)–(6) ovan ska stå i tabellen och ge `EXIT=1`. Skriv
kravet i `ARKITEKTUR.md` först.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — test: kommentarborttagningen före kaskadspärren äter en regel eller ett attribut som står mellan två kommentarmarkörer i strängar
**Vad gick fel:** Återfall av posten 2026-10-14 ("kaskadspärrens led 3 och (H9)
går förbi med en annan stavning av samma sak"). Rättningen fäller nu granskarens
sex mutationer och alla rader (K-1) till (K-39) i urvalet, men två nya stavningar
gav `fail 0` och `EXIT=0`. Båda kördes i en kopia under scratchpad med
`node --test tests/hero.test.js tests/server.test.js tests/demo.test.js tests/priser.test.js`.
(N1) De tre raderna `.fordel-x::after { content: "/*"; }`,
`.hero { padding-bottom: 0; }` och `.fordel-y::after { content: "*/"; }` lades
sist i `landning.css`. (N2) `<div class="hero-text">` i `landning.html` ändrades
till `<div class="hero-text" title="<!--" style="max-width: 46rem" data-x="-->">`.
`stripComments` i `tests/hero.test.js` (`/\/\*[\s\S]*?\*\//g`) och
HTML-borttagningen (`/<!--[\s\S]*?-->/g`) tar bort allt från markören i den första
strängen till markören i den sista. Därmed försvinner både den andra
`.hero`-regeln och `style`-attributet ur det led 1, led 2 och led 3 prövar. En
webbläsare läser `/*` inuti en CSS-sträng och `<!--` inuti ett attributvärde som
vanliga tecken, så båda stilarna gäller. (N1) skriver över `padding-bottom` i rad 5
i `HERO_RULES`, och (N2) skriver över `max-width` för texten. Ingen av dem nämns
under "Det spärren inte fångar" i `ARKITEKTUR.md`.
**Varför:** Led 1–3 i "Spärrens tre led" säger att "Alla tre läser den
kommentarfria texten", och kommentarborttagningen behandlades som ett neutralt
förarbete i stället för som en del av spärren. Ett reguljärt uttryck som tar bort
kommentarer utan att känna till strängar är självt en textspärr, och den prövades
inte med någon stavning alls. Rättningen räknade upp de stavningar lärdomen nämnde
(skiftläge, blanktecken, escape, `@scope`), men inte det steg som avgör vilken text
de stavningarna prövas mot.
**Regel framåt:** Varje steg som tar bort text innan en spärr läser den
(kommentarer, strängar, blanktecken) räknas som en del av spärren och ska ha egna
mutationer i tabellen. För kaskadspärren ska `stripComments` hoppa över strängar,
till exempel med `css.replace(/("[^"]*"|'[^']*')|\/\*[\s\S]*?\*\//g, (m, s) => s ?? '')`,
vilket räcker eftersom `\` redan är förbjudet. Led 3 krav 1 och krav 5 ska prövas
mot den råa texten i `landning.html` och inte mot den kommentarfria, eller så ska
borttagningen avvisa en kommentar som börjar inuti ett attributvärde. Skriv
kravet i `ARKITEKTUR.md` först. (N1) och (N2) ovan ska stå i mutationstabellen och
ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — test: sidomenyns dolda namn kan tas bort utan att något test faller, och specen kallar ändringen "ingen synlig text"
**Vad gick fel:** Specen för del 8 säger i `ARKITEKTUR.md`, under "Ingen synlig
text ändras", att `<span class="markesnamn">Hem och Ekonomi</span>` och
`<span class="sidomeny-namn">Hem och Ekonomi</span>` står kvar. Det är
användarens beslut att namnet ska finnas kvar för skärmläsare. Bara det första
av de två elementen har ett test. Mutationen kördes i en kopia under scratchpad:
`<span class="sidomeny-namn">Hem och Ekonomi</span>` togs bort ur
`src/web/index.html`, och alla testfiler utom `storage` och `lock` gav
`ℹ fail 0` och `EXIT=0`. Sidomenyn har då bara en bild med `alt=""`, så en
skärmläsare får inget namn alls. Motsvarande borttagning i `landning.html`
fälls, men bara av (P20), som granskar sidans text och inte är skriven för
logga-beslutet. Meningen "Ingen synlig text ändras" stämmer inte heller, för del
8 döljer båda namnen visuellt. Det som inte ändras är uppmärkningen.
**Varför:** (L2) jämför bara `<img>`-attributen och (L3) bara stilreglerna. Kravet
att texten ska finnas kvar står som en mening i löptext och inte som en rad i
kravlistan, och därför fick det ingen mutation. Det är samma fel som posten
2026-10-11 om `#report-error`: ett bindande element i `index.html` vars
uppmärkning inget test läser.
**Regel framåt:** Ett användarbeslut som kräver att ett element finns kvar ska
bli en rad i kravlistan med en assertion på hela elementet ordagrant. Här ska
(L2) kräva `<span class="sidomeny-namn">Hem och Ekonomi</span>` i `index.html`
och `<span class="markesnamn">Hem och Ekonomi</span>` två gånger i
`landning.html`. Mutationen som tar bort elementet ska stå i (L2):s
mutationskolumn och ge `EXIT=1`. En mening i specen som beskriver vad en ändring
*inte* gör ska skilja på uppmärkning och det som visas: skriv "uppmärkningen
ändras inte", aldrig "ingen synlig text ändras", när texten döljs med CSS.

### 2026-10-14 — test: del 9:s spärr mot grönt släpper igenom grönt i stavningar som inte står i mutationslistan
**Vad gick fel:** Återfall av posterna 2026-10-14 ("kaskadspärrens led 3 och
(H9) går förbi med en annan stavning av samma sak") och 2026-10-13 ("(H12) och
(H13) kräver att en regel innehåller en deklaration, men inte att den vinner
kaskaden"). Granskaren byggde (FA1)–(FA6) bokstavligt efter kravlistan i
`ARKITEKTUR.md` del 9 i en kopia under scratchpad. I kopian var paket 3 simulerat
och `tema.css` ersatt av spec-blocket. Mot det trädet fälls alla 27 mutationer i
kravlistan utom (24). Följande gav ändå var för sig `ℹ fail 0` och `EXIT=0` med
`tests/hero.test.js`, `server`, `priser`, `demo`, `logga` och de simulerade
FA-testen:
- (G1) en andra regel `:root { --yta-mjuk: #2e8b57; }` sist i `tema.css`;
- (G2) regeln `html { --positiv: #2e8b57; }` sist i `tema.css`;
- (G6) `  --X-prov: #2e8b57;` och (G7) `  --x_prov: #2e8b57;` i det ljusa `:root`;
- (G8) `    --yta-mjuk: #2e8b57` **utan semikolon** som sista rad i det mörka
  lägets `:root`. Webbläsaren får då en grön `--yta-mjuk` i mörkt läge, medan
  (FA1) fortsätter att räkna med `#04356f`;
- (G3) `color: seagreen;` i `style.css` och (G4) `stroke: green;` i
  `landning.css`, som (FA4) inte ser eftersom den bara söker hexkoder och
  färgfunktioner;
- (G5) attributet `fill="#2e8b57"` på en `<rect>` i `landning.html`, trots att
  kommentaren överst i `tema.css` säger att den är "den enda stilmallen eller
  sidan i src/web/ som får innehålla en hexkod".

En kommentarmarkör i en sträng (`content: "/*"` … `"*/"`) runt
`.sv-fyll-grabla { fill: #2e8b57; }` i `landning.css` gav också `EXIT=0`. Del 9
nämner inte den gränsen, och användarens beslut att godta den gällde bara
kaskadspärren.
**Varför:** (FA2)(a) och (b) läser bara de deklarationer som `readDeclarations`
hittar i det första `:root` och i det första mörka `:root`. Mönstret
`/(--[a-z0-9-]+)\s*:\s*([^;]+);/g` ser varken namn med versaler eller
understreck eller en sista deklaration utan semikolon, och text utanför de två
blocken prövas inte alls. Regeln är skriven om färgen, men den prövas bara på
det parsern råkar se. (FA2)(b) stänger ute namngivna färger i `tema.css`, men
samma stavning glömdes i (FA4), och ingen punkt läser sidorna.
**Regel framåt:** En spärr som ska garantera att något *inte finns* i en fil ska
läsa hela filen och inte bara det en parser plockar ut. För del 9 betyder det
följande:
1. (FA2)(a) tar ut varje hexkod ur hela den kommentarfria `tema.css`.
2. (FA2) kräver att den kommentarfria texten bara består av blanktecken när de
   två `:root`-blocken och `@media (prefers-color-scheme: dark) { … }` har
   tagits bort. Den kräver också att varje block bara består av blanktecken när
   de lästa deklarationerna har tagits bort.
3. (FA4) avvisar också namngivna färger, åtminstone
   `/\b\w*(green|lime|olive|teal)\w*\b/i`.
4. En punkt läser `landning.html` och `index.html` och avvisar `fill=`,
   `stroke=` och `color=` med en hexkod.

Mutationerna (G1)–(G8) ska stå i kravlistan och ge `EXIT=1`. Gränsen med
kommentarmarkörer i strängar ska stå under en egen rubrik "Det spärren inte
fångar [del 9]", annars ska kommentarborttagningen göras strängmedveten.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — test: inget skyddar (FA1):s krav på det uppmätta värdet, eftersom #c48a12 ger 4,497 och inte 4,50
**Vad gick fel:** Återfall av posten 2026-08-23 ("gränsvärdespåstående om
flyttal skrevs ned utan att köras"). `ARKITEKTUR.md` del 9 säger att `#c48a12`
"gav exakt 4,50:1 (rad 70) och valdes bort, eftersom marginalen är noll".
Mutation (4) motiveras med "(kravet håller med 4,50, rad 70, men värdet är inte
5,17 och ska därför fälla jämförelsen)". F9-10 säger att mutation (4) visar
varför (FA1) kräver det uppmätta värdet. Kvoten för `#0b2c63` på `#c48a12` är
`4.496945264081082`, med samma formel som (H11), alltså **under** 4,5. Talet
`4,50` i `del9-kandidater.out` är en avrundning, och mutation (4) fälls därför
redan av kravet. Granskaren tog bort
`assert.equal(kvot.toFixed(2).replace('.', ','), uppmätt)` ur den simulerade
(FA1) och körde mutation (1)–(5). Alla fem gav `EXIT=1` ändå. Den del av testet
som F9-10 bygger hela sitt beslut på fälls alltså inte av någon mutation.
**Varför:** Ett tal med två decimaler lästes som exakt. Mutationen valdes för
att ligga på gränsen, men gränsen prövades mot det avrundade talet och inte mot
det beräknade.
**Regel framåt:** Ett påstående om att ett värde ligger *på* en gräns ("exakt
4,50", "marginalen är noll", "kravet håller") får skrivas först när det
oavrundade värdet har skrivits ut med minst sex decimaler och klistrats in. En
mutation som ska visa att ett delvillkor behövs ska ha ett värde som klarar alla
andra villkor med marginal. Här betyder det att `--guld-mork` ska muteras till en
ton som ger mellan 4,6:1 och 5,1:1 mot `--bla-marin`, med det oavrundade talet
utskrivet. Kontrollen är att ta bort just det delvillkoret i en kopia, köra
mutationen och kräva att den då överlever.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — dokumentation: del 7:s "Färgerna, bindande" säger att --bakgrund är #022d68 i mörkt läge, men del 9 ändrar värdet
**Vad gick fel:** Återfall av posten 2026-10-13 ("del 7 beskriver fortfarande
den tillfälliga bilden i presens efter bytet till den slutliga"). Del 9 byter
`--bla-marin` från `#022d68` till `#0b2c63`. Ändå står det fortfarande i presens
i `ARKITEKTUR.md`, under del 7:s "Färgerna, bindande" på rad 13861:
"`--bakgrund` är `#f7f5ef` i ljust läge och `var(--bla-marin)`, alltså
`#022d68`, i mörkt läge". Rad 15299–15300 säger att vågen ger 7,55:1 i mörkt
läge. Med del 9:s värde ger samma par (`#0b2c63` mot `#a3c6f2`) `7,67` enligt
granskarens körning. Rad 14059–14060 beskriver headerns text som `#022d68`. Del
9:s sökning efter åldrade meningar gällde bara `grön|gröna|grönt|gron`, så ingen
av raderna står i tabellen "Åldrade meningar om grönt".
**Varför:** Sökningen förankrades i ordet för beslutet ("grönt") och inte i de
värden beslutet ändrar. Värdebytena för `--bla-marin` och `--text-svag` söktes
aldrig upp. Den allmänna meningen "Där del 3, del 7 eller del 8 säger något
annat om färger gäller del 9" lämnar ändå två svar i samma fil.
**Regel framåt:** När en del byter värde på en token ska den gamla hexkoden och
varje kontrasttal som räknats med den sökas upp i hela `ARKITEKTUR.md`. Här
betyder det `grep -niE "022d68|4a5560|c9d8ea|d64545|1e9e5a|4,71:1|7,55:1"`. Varje
träff skrivs om i dåtid eller får en hänvisning till den nya delen. En allmän
mening om att en senare del gäller ersätter inte den sökningen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — dokumentation: "Omskrivningen kördes inte om" står kvar fast koordinatorn körde om den
**Vad gick fel:** Återfall av posten 2026-10-11 ("steg 5 lämnades vidare med
sju 'inte körd'- och 'Byggaren ska'-rader"). F9-12 i `ARKITEKTUR.md` del 9 säger
om kommentarsrättningen i det föreslagna `tema.css`: "Omskrivningen kördes inte
om. (FA6) och steg 11 i paket 3 prövar den." Koordinatorn körde om
`del9-verifiera.mjs` efter att `ARKITEKTUR.md` senast sparades
(`del9-verifiera-2.out` 19:53:51, `ARKITEKTUR.md` 19:53:35). I den körningen ger
rad 132 `ord grön/gron: false`, och slutraden är `ALLT OK`. Granskarens
omkörning gav samma utfall och `EXIT=0`. Utfallet står bara i scratchpad.
**Varför:** Meningen skrevs innan körningen fanns, och ingen gick tillbaka och
förde in utfallet när den fanns.
**Regel framåt:** Innan ett paket lämnas vidare ska den som rättar köra
`grep -nE "kördes inte|inte kör(t|d|da)|ingen körning"` över den egna delen. Om
en körning finns för en träff skrivs meningen om i dåtid, med kommandot och de
utdatarader som avgör frågan. En körning som bara står i scratchpad räknas inte
som redovisad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — test: (FA5) kan inte fälla mutation (24), eftersom klassen står kvar i gruppselektorn
**Vad gick fel:** Mutation (24) i `ARKITEKTUR.md` del 9 byter
`.sv-linje-grabla {` mot `.sv-linje-grabla-x {` i `landning.css` och ska fällas
av (FA5). (FA5) kräver bara att `.` + klassordet, följt av ett tecken utanför
`[a-zA-Z0-9_-]`, förekommer någonstans i den kommentarfria `landning.css`. Efter
paket 3 står `.sv-linje-grabla,` kvar i gruppselektorn, alltså dagens rad 243
som paket 3 steg 3 byter från `.sv-linje-gron,`. I den simulerade körningen gav
mutationen därför `EXIT=0` och `ℹ fail 0`, medan (1)–(23) och (25)–(27) gav
`EXIT=1` med punktens egen kryssrad. Ikonlinjen tappar sin färg utan att något
test faller.
**Varför:** Kravet skrevs om att klassnamnet *förekommer* i en selektor. Det som
ska skyddas är att klassen har en regel som ger den färg. Ankaret gav exakt en
träff, men ingen prövade om en annan förekomst av samma namn uppfyller kravet
ändå. Det är samma form som posten 2026-10-13 om sonden `hero-ekonomi.jpeg`.
**Regel framåt:** Ett krav på att en klass har en regel ska kräva en regel vars
hela selektor är exakt `.klassen` och vars kropp har `fill:` eller `stroke:`. En
förekomst i en gruppselektor räcker inte. En mutation som byter en förekomst av
ett namn ska åtföljas av `grep -c` på namnet utan omgivning. Ger det mer än `1`
ska det skrivas ut varför de andra förekomsterna inte uppfyller kravet. En
mutation förs in i kravlistan först efter att den har körts mot ett träd där
paketet är simulerat.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — process: PLAN.md och del 9 ger olika besked om kontrasttalen i style.css efter paket 2, och tema.css påstår att 2,22 är testets tal
**Vad gick fel:** Klar-när för paket 2 i `PLAN.md` kräver att "Varje kontrasttal
i kommentarerna i `tema.css` och `style.css` stämmer med testets uträkning".
`ARKITEKTUR.md` del 9 säger däremot, under "Byggarens instruktioner", att
kommentarerna i `style.css` skrivs om först i paket 3 och att "granskaren av
paket 2 räknar inte det som ett fel". Spec-blocket för `tema.css` säger dessutom
att "talen i kommentarerna nedan är testets". Två av kommentarerna anger `2,22:1`
för loggans guld mot vitt, men det paret står inte i `CONTRAST_ROWS`. Det står
under "Det tabellen inte täcker", och ingen punkt räknar det. Värdet i sig
stämmer: granskarens körning gav `2.22`.
**Varför:** Planen skrevs före beslutet att dela kommentarsrättningen mellan
paket 2 och 3, och den lästes inte om när specen gjorde det. Meningen om att
talen är testets skrevs om kontrasttabellen, men kommentarerna innehåller också
tal från "Det tabellen inte täcker".
**Regel framåt:** När specen ändrar vad ett paket ska leverera skrivs Klar-när i
`PLAN.md` om i samma ändring. Ett tal i en kommentar som påstås vara "testets"
ska ha en rad i testets tabell, annars ska kommentaren säga att just det talet
inte prövas. Kontrollen är att plocka ut varje `[0-9]+,[0-9]{2}:1` ur
spec-blocket och kräva en motsvarande rad i `CONTRAST_ROWS`.

### 2026-10-14 — dokumentation: regeln för grönt hänvisar till en formel i en scratchpad-fil som inte är en projektfil
**Vad gick fel:** "Regeln för grönt (bindande)" i `ARKITEKTUR.md` del 9 säger att
"Nyans och mättnad räknas ur kanalerna R, G och B med formeln i
`del9-kandidater.mjs` (sektion A)". `hueSaturation` i kravlistan har kroppen
`/* formeln i del9-kandidater.mjs, sektion A */`. Samma avsnitt säger att
skripten "finns kvar i scratchpad-katalogen men är inga projektfiler". En
bindande regel bygger alltså på en fil som inte finns i projektet och som
försvinner med sessionen, och var gränserna 70 och 175 hamnar beror på exakt
formel.
**Varför:** Mätskripten fick fungera som facit, eftersom arkitekten inte kunde
köra dem själv och därför hänvisade till dem i stället för att skriva av
formeln.
**Regel framåt:** En bindande formel skrivs ut i `ARKITEKTUR.md`, i kod eller som
matematik. Här gäller det hela HSL-omräkningen: max, min, l,
s = d / (1 − |2l − 1|) och de tre fallen för nyansen. Ett skript i scratchpad
får citeras som det som gav ett tal, men aldrig som det enda stället där regeln
står.

### 2026-10-14 — test: (FA4) läser en fast lista med tre filer, så en ny stilmall med grönt passerar
**Vad gick fel:** Återfall av posten 2026-10-14 ("del 9:s spärr mot grönt släpper
igenom grönt i stavningar som inte står i mutationslistan"). F9-13 i
`ARKITEKTUR.md` säger att spärren nu är "förankrad i rollen 'varje färgvärde som
kan nå sidan'". (FA4) räknar ändå upp sina filer vid namn: `landning.css`,
`style.css` och `demo/banner.css`. Granskaren byggde paket 3 i en kopia direkt ur
ersättningslistan och kodblocken i del 9 och skrev (FA1)–(FA8) bokstavligt. I den
kopian lades filen `src/web/demo/extra.css` med raden
`.x { color: seagreen; }` till. Körningen av `tests/gr9fa.test.js`, `priser`,
`server`, `hero`, `demo` och `logga` gav `ℹ fail 0`. (FA3) läser samma fil,
eftersom den går rekursivt genom `src/web`, men den prövar bara `var()`. Ingen
punkt prövar färgerna i en ny stilmall. `demo/banner.css` laddas redan av
`banner.js` och inte av en `<link>` i sidan, så (FA7):s låsta lista med
stilmallar hindrar inte en ny fil som läses in på samma sätt. Avsnittet "Det
spärren inte fångar [del 9]" nämner inte gränsen.
**Varför:** Rättningen utgick från granskarens mutationer, som alla gällde de
filer som fanns. Ingen mutation lade till en fil, och därför blev filurvalet i
(FA4) aldrig prövat. (FA3) och (FA4) skrevs i samma ändring men väljer filer på
två olika sätt.
**Regel framåt:** En spärr som ska gälla "varje fil av ett slag" väljer filerna
med samma rekursiva sökning som andra spärrar över samma katalog. Här betyder det
varje `.css` under `src/web/` utom `tema.css`, med kravet att minst tre filer
lästes. Den listar aldrig filnamn. Mutationslistan ska ha en rad som lägger till
en ny fil med en grön färg, här `src/web/demo/extra.css` med
`.x { color: seagreen; }`, och raden ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — process: rättningen av PLAN.md ändrade "Klar när" för paket 3 men inte dess "Uppgift", som fortfarande talar om två test
**Vad gick fel:** Återfall av posterna 2026-10-14 ("PLAN.md och del 9 ger olika
besked om kontrasttalen i style.css …") och 2026-09-07 ("rättningen av 'beskriver
kod som inte längre ser ut så' gjordes till hälften"). Efter rättningen kräver
"Klar när" för paket 3 i `PLAN.md` att "(FA2)–(FA8) i ARKITEKTUR.md del 9
passerar". Kolumnen "Uppgift" på samma rad säger fortfarande "Skriv de två test
som kravlistan anger" och beskriver bara dagens (FA2) och (FA3). Den beskriver
dessutom (FA3) som "varje `var(--namn)` i `src/web` är definierat i `tema.css`",
medan (FA3) också godtar en deklaration i samma fil. Paket 3 skriver sju testfall,
(FA2)–(FA8).
**Varför:** Lärdomens regel nämnde "Klar när", och rättningen gjordes där och
ingen annanstans. Raden i `PLAN.md` lästes inte om i sin helhet.
**Regel framåt:** Ändras det som ett paket ska leverera skrivs hela paketets rad
i `PLAN.md` om, både "Uppgift" och "Klar när". Ett antal ("de två test") skrivs
inte i `PLAN.md` när kravlistan i `ARKITEKTUR.md` bär antalet. Skriv i stället
"de test som kravlistan i del 9 anger för paket 3". Kontrollen är att söka efter
varje räkneord i paketets rad och jämföra det med kravlistan.

### 2026-10-14 — test: (FA7)(d) ser bara `<link>` med dubbla citattecken och `rel` i gemener
**Vad gick fel:** Återfall av posten 2026-10-14 ("kaskadspärrens led 3 och (H9)
går förbi med en annan stavning av samma sak"). (FA7) i `tests/tema.test.js`
läser `rel` och `href` med `/\srel\s*=\s*"([^"]*)"/i` och prövar
`rel[1].includes('stylesheet')`. Det missar tre giltiga stavningar av samma
stilmall. Granskaren körde var och en i en kopia av trädet, med `index.html`
där en andra `<link>` lades in efter `<link rel="stylesheet" href="/style.css" />`:
- `<link rel="Stylesheet" href="/extra.css" />`;
- `<link rel=stylesheet href=/extra.css />`;
- `<link rel='stylesheet' href='/extra.css' />`.

Alla tre gav `ℹ fail 0` och `EXIT=0`. Webbläsaren läser `rel` utan hänsyn till
skiftläge och godtar alla tre citatformerna, så alla tre laddar stilmallen.
Ligger filen i `src/web` fälls den ändå av (FA4). En extern stilmall går däremot
förbi alla kontroller. Mutationslistan för (FA7) i `ARKITEKTUR.md` har bara
stavningen med dubbla citattecken och gemener (mutation (42)), och byggarens
egna mutationer E1–E9 prövar ingen annan.
**Varför:** Kravet säger "varje `<link` vars `rel` innehåller `stylesheet`".
Spärren byggdes för den stavning sidorna använder i dag, och mutationen skrevs i
samma stavning. Därför kunde den bara visa att spärren fungerar för det fall den
redan var skriven för. `tests/hero.test.js` (led 3, krav 1) har redan en
attributläsare som klarar alla tre citatformerna och läser `rel` i gemener, men
den användes inte här.
**Regel framåt:** (FA7)(d) läser attributen med led 3:s mönster
`/([^\s=\/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g`, gör om
attributnamnen och `rel` till gemener och delar `rel` på blanktecken innan den
letar efter ordet `stylesheet`. Lägg mönstret i `tests/helpers/tema.js` som en
gemensam export i stället för att skriva en tredje kopia. Mutationslistan för
(FA7) ska ha en rad per stavning ovan, och varje rad ska ge `EXIT=1`. Skriv
raderna i `ARKITEKTUR.md` först.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-10-14 — dokumentation: rättelsen av (FA7)(d) kräver en tom `git diff HEAD -- src`, som inte kan bli tom
**Vad gick fel:** Steg 7 i "Rättelse efter slutgranskningen av paket 3
[(FA7)(d)]" i `ARKITEKTUR.md` del 9 kräver `git diff HEAD -- src`, "som ska vara
tom för den här rättelsen". Paket 2 och 3 i del 9 är inte committade, så
kommandot visar deras ändringar i `src/web/tema.css`, `landning.css`,
`landning.html`, `style.css`, `app.js` och `demo/seed.js` oavsett vad rättelsen
gör. Kravet kan alltså inte uppfyllas. Koordinatorn lät byggaren jämföra
`sha256` för alla 41 filer i `src` före och efter i stället. Granskarens
kontrollsummor från slutgranskningen av paket 3 gav samma svar: ingen fil i
`src` ändrades av rättelsen.
**Varför:** Kontrollen skrevs som om rättelsen började från en commit. Den
lånades från paket 2 och 3, där `git diff HEAD -- src` läses rad för rad och
inte krävs vara tom, och ingen körde den mot arbetsträdets läge innan den skrevs
in.
**Regel framåt:** Ett krav på att ett paket "inte ändrar `src`" skrivs som en
jämförelse av kontrollsummor, inte som ett krav på tom `git diff HEAD`, så länge
tidigare paket i samma del inte är committade. Kontrollen är
`find src -type f | sort | xargs sha256sum` före paketet och `sha256sum -c`
efter. Ett kommando med ett förväntat utfall ("ska vara tom", "ska ge 1") körs i
det aktuella arbetsträdet innan det skrivs in i `ARKITEKTUR.md` (lärdomen
2026-08-18 om testkommandot).

### 2026-10-16 — lås: en inaktuell låsfil blockerar starten när Windows har gett dess pid till ett annat program
**Vad gick fel:** `npm start` avslutades den 2026-10-15 med `EXIT=1` och rad L1,
`Hemochekonomi kör redan i en annan process (pid 6552) mot samma datafil:
C:\Users\<användare>\AppData\Roaming\hemochekonomi\entries.json. Stäng den först …`,
fast ingen instans av appen körde. `tasklist //FI "IMAGENAME eq node.exe"` gav
`No tasks are running`, och pid 6552 var `RtkAudUService64` (Realteks
ljudtjänst). Låsfilen `entries.json.lock` innehöll `6552:0e70d671-…`, hade
skrivits 2026-10-14 16:31 och låg kvar efter en omstart. Appen gick inte att
starta förrän låsfilen togs bort för hand, och felmeddelandet bad användaren
stänga en process som inte har med appen att göra.
**Varför:** `acquireOnce` i `src/server/lock.js` (rad 186–197) avgör om låset är
övergivet enbart med `process.kill(pid, 0)`: bara `ESRCH` räknas som "död", och
varje levande process med samma nummer räknas som appen. Ett pid-nummer är ingen
identitet. Windows återanvänder pid:ar, och efter en omstart är det vanligt att
en systemtjänst får det nummer appen hade. `exit`-städningen hinner inte köras
när datorn stängs av eller processen dödas, så det är just efter en omstart som
en kvarlämnad låsfil finns. Valet att blockera vid tvekan står i kommentaren på
rad 141–145, men fallet "pid:en lever men är inte appen" prövades aldrig, och
`tests/lock.test.js` har inget fall där låsfilen bär en levande främmande pid.
**Regel framåt:** Ett lås får inte avgöra ägarskap på pid:en ensam. Märkningen
ska också bära maskinens starttid, `Math.round((Date.now() - os.uptime() * 1000) / 1000)`
i sekunder, och `acquireOnce` ska räkna låset som övergivet när den lagrade
starttiden skiljer sig från den aktuella med mer än 60 sekunder, oavsett vad
`process.kill` svarar. Formatet och toleransen skrivs i `ARKITEKTUR.md` under
"Låset på datafilen" innan koden ändras, och märkningar i det gamla formatet
(`<pid>:<uuid>`) ska fortsätta läsas. Rad L1 ska dessutom namnge låsfilens
sökväg, så att användaren kan ta bort den om kontrollen ändå tar fel.
Testfallen är obligatoriska i `tests/lock.test.js`: (1) en låsfil med en levande
främmande pid (testprocessens förälder, `process.ppid`) och en starttid ett dygn
bakåt ska ge att låset tas över; (2) samma pid med dagens starttid ska ge rad L1
som i dag. Mutationen som tar bort starttidsjämförelsen ska ge `EXIT=1` med fall
(1):s kryssrad.

### 2026-10-17 — gränssnitt: ?registrera stod kvar i adressen och öppnade Skapa konto efter nästa utloggning
**Vad gick fel:** En körning i en riktig webbläsare (Chromium) av flödet
landningssidan → **Skapa konto** (`/app?registrera`) → registrering → omladdning
→ **Logga ut** visade inloggningsvyn i läget Skapa konto i stället för Logga in.
Det felaktiga lösenordet som sedan skrevs in skickades därför till
`/api/auth/registrera`, felraden `#login-error` blev tom, och länken
`#forgot-link` var dold. Orsaken var att `?registrera` stod kvar i adressen
efter registreringen, så omladdningen läste parametern igen och satte
`startInRegister`, som först utloggningen förbrukade.
**Varför:** Flaggan lästes ur adressen vid varje sidladdning men nollställdes
bara när inloggningsvyn visades, och ingen kod tog bort parametern när användaren
väl var inloggad. Testerna i `tests/login.test.js` laddade appen en gång och
loggade aldrig ut efter en start med `?registrera`.
**Regel framåt:** En parameter i adressen som bara gäller första visningen ska
tas bort med `history.replaceState` så snart den har gjort sitt, och flaggan den
satte ska nollställas i samma steg. Varje sådan parameter ska ha ett testfall som
startar med parametern, går igenom en lyckad inloggning och därefter loggar ut,
och som asserterar läget i vyn efter utloggningen.

### 2026-11-17 — dokumentation: (SEO2) kräver "exakt 1" förekomst av APP_URL i server.js, men den bindande texten står där med två
**Vad gick fel:** Återfall av posten 2026-09-14 ("fem antal skrevs in i
ARKITEKTUR.md utan kommandot, och två av fem stämmer inte"). (SEO2) i del 11
(`ARKITEKTUR.md` rad 18383–18387) säger att testet "räknar förekomsterna av
`APP_URL` per fil" och kräver "i `src/server/server.js` exakt `1` (texten i
`START_MESSAGES.missingAppUrl`)". Den texten, som beslut 2 (rad 17883) gör bindande
ordagrant, lyder `APP_URL saknas eller är ingen giltig adress. Sätt APP_URL till
appens adress …` och innehåller `APP_URL` två gånger: körd med
`t.split('APP_URL').length - 1` gav den `2`. Räknat som rader (`grep -c`) blir
svaret `1`, räknat som förekomster (`grep -o` till `wc -l`) blir det `2`. Kravet går
alltså att uppfylla bara med den ena läsningen, och specen skriver inte ut kommandot.
**Varför:** Antalet härleddes ur att filen får "en text" om `APP_URL`, inte ur
texten själv, och kontrollen kördes inte mot den ordagranna strängen som står 500
rader längre upp i samma del. Regeln från 2026-09-14 kräver kommandot just för att
`grep -c` och `grep -o` ger olika tal.
**Regel framåt:** Ett antal i en kravpunkt som ett test ska räkna skrivs med det
uttryck testet använder (`text.split('APP_URL').length - 1` eller
`text.split('\n').filter((rad) => rad.includes('APP_URL')).length`), och det körs mot
varje ordagrann text specen själv föreskriver för filen innan punkten skrivs in. För
(SEO2) ska antingen kravet för `server.js` bli `2` med förekomstuttrycket utskrivet,
eller starttexten skrivas om så att `APP_URL` står en gång.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-17 — dokumentation: (SEO12) och (SEO13) kräver slutlägets texter i paket 4 och 5, som enligt samma del ska ha de gamla
**Vad gick fel:** `ARKITEKTUR.md` rad 18259–18262 säger att paket 4 lägger till
meta-taggarna "med de **då gällande** `<title>`- och `meta description`-texterna"
och paket 5 JSON-LD "med den då gällande beskrivningen", och att först paket 6 byter
till `Gratis budgetapp för hushållet | Hem och Ekonomi`. Men (SEO12), paket 4:s test
(rad 18516–18520), kräver att `og:`-taggarna är "exakt de i 'Taggarna, ordagrant'"
och samtidigt att `og:title` är lika med `<title>`. Blocket "Taggarna, ordagrant"
har den nya titeln och den nya beskrivningen, medan `<title>` i `landning.html`
rad 6 är `Hem och Ekonomi | Full koll på hemmet och ekonomin` fram till paket 6. De
två kraven kan inte vara sanna samtidigt i paket 4. Samma sak gäller (SEO13), paket
5:s test (rad 18545–18548): `WebApplication` ska vara `deepEqual` med objektet i
"Taggarna, ordagrant", vars `description` är den nya texten, och samtidigt lika med
sidans `meta description`, som är den gamla till paket 6. Paket 4 och 5 kan alltså
inte lämnas med `fail 0` om testen byggs bokstavligt.
**Varför:** Kravlistan skrevs mot slutläget, och uppdelningen i paket lades till
efteråt utan att varje punkt lästes mot det läge filen har när just det paketet är
klart. "Taggarna, ordagrant" blev därmed facit för två olika tidpunkter, samma fel
som posten 2026-08-23 ("två facit i samma fil ger olika svar").
**Regel framåt:** En kravpunkt som hör till paket N jämförs bara mot texter som
gäller efter paket N. Hänvisar den till ett ordagrant block som beskriver ett
senare läge ska punkten säga vilka fält som undantas fram till dess (här `og:title`,
`og:description` och JSON-LD:ns `description`) och i vilket paket undantaget tas
bort, eller så flyttas texterna till det första paket som rör dem. Kontrollen är att
för varje punkt skriva ut, i specen, det värde varje jämfört fält har efter just det
paketet och kräva att alla jämförelser i punkten då är sanna.

### 2026-11-17 — dokumentation: två antal i del 11 är fel, trots beslutsloggens "Inga längder eller andra antal"
**Vad gick fel:** Återfall av posterna 2026-09-14 och 2026-09-22 ("medan övriga
rader ger fail 1"). (SEO17) på `ARKITEKTUR.md` rad 18611–18613 säger att texten
`Gratis budgetapp för hushållets månadsbudget.` "står två gånger i filen efter
paket 6, i `meta description` och `og:description`". I det ordagranna blocket rad
18150–18257 står den tre gånger: `grep -o -F` till `wc -l` gav `3`, och den tredje är
JSON-LD:ns `description` på rad 18181. Rad 18261 säger att "paket 6 byter de fyra
förekomsterna av titel och beskrivning samtidigt", men efter paket 5 är de fem:
`<title>`, `og:title`, `meta description`, `og:description` och JSON-LD:ns
`description` (titeln: `grep -o -F` gav `2`, beskrivningen `3`). Beslutsloggen rad
18660 påstår samtidigt "Inga längder eller andra antal för de nya texterna står i
specen". Ankaret i (SEO17) är rätt valt, så ingen mutation går fel, men en byggare
som byter "de fyra" lämnar JSON-LD:ns beskrivning kvar och fälls av (SEO13).
**Varför:** JSON-LD lades in efter att meningarna om titel och beskrivning var
skrivna, och antalen räknades inte om. Påståendet i beslutsloggen kontrollerades
inte mot texten.
**Regel framåt:** Skriv inte antal i löptext när uppräkningen finns. Skriv
"varje förekomst av titeln och beskrivningen (`<title>`, `og:title`,
`meta description`, `og:description` och JSON-LD:ns `description`)" och låt
uppräkningen bära antalet. Ett påstående av formen "står N gånger" ska ha kommandot
`grep -o -F "<texten>" <block> | wc -l` intill sig, kört efter att blocket är
färdigskrivet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-17 — test: miljökraven i del 11 nämner bara APP_URL och NODE_ENV, så (SEO3) öppnar användarens riktiga databas och rad 328 står utanför useServer
**Vad gick fel:** Kravlistan i del 11 (`ARKITEKTUR.md` rad 18333–18334) säger att
"Tester som rör miljön sparar `process.env.APP_URL` och `process.env.NODE_ENV`".
(SEO3) (rad 18396–18400) kräver att `start(0)` med `NODE_ENV` och `APP_URL` osatta
"startar och stängs", men nämner inte `HEMOCHEKONOMI_DB_FILE`. `start()` anropar
`getDatabase()`, och utan den variabeln pekar `getDatabaseFilePath` i
`src/server/paths.js` rad 11–18 på användarens riktiga katalog
`%APPDATA%\hemochekonomi\databas`. De befintliga testen undviker det med
`useTempDataFile`, som sätter `:memory:` (`tests/server.test.js` rad 62–75), men
(SEO3) står i en ny fil och följer bara den uppräknade regeln. (SEO10) (rad
18491–18496) säger att `useServer` ska ta bort `APP_URL` och `NODE_ENV` och att
"raderna 114, 120 och 328" ska jämföras mot `http://127.0.0.1:${port}`. Rad 328
ligger dock i testet `start(0) lyssnar på 127.0.0.1 …` (rad 320–329), som anropar
`start(0)` direkt och aldrig `useServer`. Där tas `APP_URL` alltså inte bort, och
jämförelsen beror på vad som råkar vara satt i skalet.
**Varför:** Miljöregeln räknar upp de variabler del 11 själv inför, inte de som de
testade kodvägarna läser. En regel som pekar ut en hjälpfunktion (`useServer`)
kontrollerades inte mot vilken hjälpfunktion varje utpekad rad faktiskt använder.
**Regel framåt:** När en kravpunkt låter ett test anropa `start()` ska kravet ange
varje miljövariabel som `start()` läser, och `HEMOCHEKONOMI_DB_FILE=':memory:'` ska
stå med. Kontrollen är att söka efter `process.env.` i varje modul som anropet når
och räkna upp träffarna i punkten. Pekar en punkt ut rader som ska ändras genom en
viss hjälpfunktion ska raderna läsas, och varje rad som inte går genom den
hjälpfunktionen ska få en egen anvisning.

### 2026-11-17 — dokumentation: tre belägg i del 11 är lästa i fel rad eller säger något koden inte gör
**Vad gick fel:** (1) Beslut 3 (`ARKITEKTUR.md` rad 17951–17952) motiverar
`Disallow: /api` med att "ingen sida länkar dit med `href`", men `src/web/index.html`
rad 380 har `href="/api/mig/export"`. (2) Tabellen "Påståenden i sökresultat …"
rad 18306 anger "månadsväljaren och summeringen i `index.html` rad 76–88", men
månadsväljaren står på rad 68–71. Rad 76–88 är bara summeringen. (3) Tabellen över
`APP_URL`:s lägen rad 17906 säger att Glömt lösenord i läge C ger "`500` med
`MESSAGES.missingAppUrl`, som i dag". Läge C omfattar ett ogiltigt `APP_URL` utanför
drift, och för det ger dagens `appUrl` (`src/server/api.js` rad 1153–1163) inte
`null` utan den trimmade strängen, till exempel `exempel.test`, och alltså inget
`500`. Ändringen är avsiktlig men beskrivs som oförändrad.
**Varför:** Underlaget säger själv att varje rad är "en läsning eller en sökning,
ingen körning", men sökningarna gjordes efter det som skulle bekräftas och inte
efter det som skulle motsäga: `grep -n 'href="/api'` över `src/web` kördes inte, och
"som i dag" skrevs för läge C i sin helhet utan att varje villkor i läget lästes mot
`appUrl`.
**Regel framåt:** Ett belägg av formen "ingen X gör Y" ska ha den sökning som skulle
hitta ett motexempel utskriven och körd (här `grep -rn 'href="/api\|href="/healthz' src/web`).
Ett radnummer i en beläggskolumn ska täcka varje sak meningen räknar upp. "Som i
dag" får bara stå om varje villkor i raden har samma utfall i dagens kod. Annars
skrivs ändringen ut per villkor.

### 2026-11-17 — dokumentation: (SEO17) säger "skrivet som escapen" men har det råa U+00A0 där escapen skulle stå
**Vad gick fel:** Återfall av posterna 2026-09-11 och 2026-09-14 ("U+2013 står
rått i ARKITEKTUR.md, även i meningen som förbjuder det"), i rättelsen efter
granskningen av del 11. `ARKITEKTUR.md` rad 18697, i mutationen för (SEO17),
lyder "samma text med tecknet U+00A0 (här skrivet som escapen `` ` ` ``; i kopian
står det råa tecknet)". Mellan backticks står inte texten `\u00a0`, utan själva
tecknet: `sed -n 18697p ARKITEKTUR.md | od -c` ger `` ` 302 240 ` ``, och sökningen
`grep -n $'\xc2\xa0'` över del 11 ger en enda träff, och det är den raden. Den som
läser meningen ser ett mellanslag mellan två backticks och kan inte avgöra vilket
tecken mutationen gäller. Det är precis det fel (SEO17) finns för att fånga i
`landning.html`.
**Varför:** Meningen skrevs om för att förklara ankaret, och det osynliga tecknet
skrevs in där escapen skulle stå. Den mätning som posten 2026-09-11 föreskriver
efter varje rättning som rör ett osynligt tecken kördes inte efter ändringen.
**Regel framåt:** Efter varje ändring i `ARKITEKTUR.md` som nämner ett osynligt
tecken ska `grep -n $'\xc2\xa0\|\xe2\x80\x93\|\xe2\x88\x92\|\xef\xbb\xbf\|\xe2\x80\x8b'`
köras över det ändrade avsnittet, rörledd genom `cat -v`, och utdatan klistras in i
redovisningen. En träff i en mening som namnger tecknet eller dess escape är
alltid ett fel. Skriv escapen som de sex ASCII-tecknen `\u00a0`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-17 — dokumentation: tabellen över fält per paket säger att "allt annat i blocket" är som i slutläget redan efter paket 3
**Vad gick fel:** Tabellen under "Taggarna, ordagrant" (`ARKITEKTUR.md` rad
18289–18297) infördes för att ge ett facit per paket. Raden "allt annat i blocket"
har värdet "som i slutläget" i kolumnen "Värde efter paket 3, 4 och 5". Meningen
direkt under, rad 18299–18300, säger att "Paket 3 lägger in blocket med bara
canonical, paket 4 lägger till meta-taggarna, paket 5 lägger till JSON-LD". Efter
paket 3 saknas alltså alla `og:`- och `twitter:`-taggar och JSON-LD, och efter
paket 4 saknas JSON-LD, så raden stämmer bara efter paket 5. Tabellens egna rader
för `og:title`, `og:description` och JSON-LD:ns `description` har markeringen "(från
paket 4)" respektive "(från paket 5)", men raden "allt annat" har ingen sådan
markering.
**Varför:** Tabellen skrevs för att lösa motsägelsen om titel och beskrivning, och
den sista raden skrevs som en sammanfattning av resten utan att läsas mot vad
paket 3 och 4 faktiskt lägger in. Det är samma form som posten 2026-09-02 om
`totalYearlyOre`-tabellen: en tabell som ser fullständig ut men ger ett annat svar
än texten intill för en del av sina fall.
**Regel framåt:** En tabell som anger värden "efter paket N, M och K" ska ha en
kolumn per paket, eller ange för varje rad från vilket paket den gäller. Kontrollen
är att för varje paket i kolumnrubriken läsa varje rad mot den mening i specen som
säger vad det paketet lägger till, och kräva samma svar. Här ska raden skrivas
"övriga taggar i blocket (canonical från paket 3, övriga `og:`- och
`twitter:`-taggar från paket 4, JSON-LD från paket 5) | som i slutläget, från det
paket som lägger in dem".

### 2026-11-17 — test: fyra delvillkor i publicBaseUrl överlever mutation, och (SEO1) prövar svaret mot det ORIGIN_PATTERN den själv importerar
**Vad gick fel:** Återfall av posten 2026-10-10 ("tre delvillkor i rapportens nya
kod överlever mutation"). Mutationerna kördes en i taget i en kopia av trädet
under scratchpad, med `node --test tests/public-url.test.js tests/seo.test.js
tests/api.test.js`. Fyra av dem gav `ℹ fail 0` och `EXIT=0` mot
`src/server/public-url.js`:
(1) `/^https?:` → `/https?:` i `ORIGIN_PATTERN`;
(2) `process.env.APP_URL.trim() : ''` → `process.env.APP_URL : ''`;
(3) `url.username !== '' || url.password !== ''` → `url.password !== ''`;
(4) `(:[0-9]{1,5})?$` → `(:[0-9]+)?$`.
Koden skiljer rätt på de indata som avgör fallen. Körda med originalkoden gav
`Host: a/http://b` svaret `http://127.0.0.1:3000`, `APP_URL='   '` utanför drift
`http://127.0.0.1:3000`, `APP_URL=https://u@exempel.test` i drift `null` och
`Host: 127.0.0.1:123456` svaret `http://127.0.0.1:3000`. Med mutationerna blir
svaren `http://a/http://b`, `null` (servern vägrar starta lokalt),
`https://exempel.test` respektive `http://127.0.0.1:123456`, och ingen rad i
(SEO1) har någon av de indata. Påståendet "Dessutom: för varje rad är svaret
`null` eller en sträng som matchar `ORIGIN_PATTERN`" kan inte fälla (1) eller (4),
eftersom `tests/public-url.test.js` importerar `ORIGIN_PATTERN` från samma modul
som muteras. Kontrollen jämför alltså det muterade svaret mot det muterade mönstret.
**Varför:** Tabellen i (SEO1) och dess mutationslista skrevs utifrån de villkor
specen räknade upp, en rad per villkor, och inte utifrån varje delvillkor och
varje del av mönstret i den byggda filen. Fallen med "närliggande värde" saknas
därför: ett `Host` med en ny `http://` inuti, ett `APP_URL` som bara består av
blanksteg utanför drift, userinfo med bara användarnamn och en port med sex
siffror. Att pröva mot en importerad konstant ser ut som en extra spärr men är en
tautologi.
**Regel framåt:** En egenskap som ett test ska garantera för svaret prövas mot en
literal i testfilen, aldrig mot en konstant som importeras från modulen under
test. Här betyder det
`/^https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/` utskrivet i `tests/public-url.test.js`.
Varje del av ett reguljärt uttryck som skyddar något (`^`, `$` och varje
kvantifierare) och varje led i ett `||` ska ha en egen rad i facittabellen med ett
indata där bara den delen avgör. För (SEO1) ska raderna `Host: a/http://b`,
`APP_URL='   '` utanför drift, `https://u@exempel.test` i drift och
`Host: 127.0.0.1:123456` läggas till i `ARKITEKTUR.md`, och mutationerna (1)–(4)
ovan ska stå i mutationstabellen och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-17 — dokumentation: tabellen över hängningsspärrar har rader för testfiler som inte finns, och "Tre namn finns" stämmer inte
**Vad gick fel:** Återfall av posten 2026-08-23 ("ARKITEKTUR.md beskriver kod som
inte längre ser ut så"). Under "Inget test asserterar på körtid" i `ARKITEKTUR.md`
(rad 3554–3575) står "Tre namn finns, ett per roll", följt av rader för
`tests/storage.test.js`, `tests/lock.test.js` (`CHILD_START_TIMEOUT_MS`,
`RESPONSE_TIMEOUT_MS` och `LOCK_RELEASE_TIMEOUT_MS`) och `tests/api.test.js`
(`RESPONSE_TIMEOUT_MS`). `tests/storage.test.js` och `tests/lock.test.js` finns
inte; `git log --oneline -1 -- tests/lock.test.js` ger `6a67dd1 Granskat koden och
rensat`. `grep -rn "_TIMEOUT_MS\s*=" tests` ger tre träffar och två namn:
`CHILD_START_TIMEOUT_MS` i `tests/public-url.test.js` och `tests/server.test.js`,
och `RESPONSE_TIMEOUT_MS` i `tests/server.test.js`. `LOCK_RELEASE_TIMEOUT_MS`
finns inte, och `tests/api.test.js` har ingen hängningsspärr. Arkitekten lade till
raden för `tests/public-url.test.js` i det här paketet (rad 3575) utan att läsa
om tabellen eller meningen om antalet namn.
**Varför:** Testfilerna togs bort i en rensningscommit som inte gick via
`ARKITEKTUR.md`. Tabellen räknar upp spärrar vid filnamn, och ingen kontroll
jämför tabellen med de filer som finns. Den som lägger till en rad läser bara sin
egen rad.
**Regel framåt:** Den som lägger till eller ändrar en rad i tabellen över
hängningsspärrar kör `grep -rn "_TIMEOUT_MS\s*=" tests` i samma ändring och kräver
en rad i tabellen per träff och en träff per rad. Rader för filer som inte finns
stryks. En mening som räknar namnen ("Tre namn finns") skrivs utan tal ("Varje
namn står för en roll"). När en testfil tas bort ska filnamnet sökas upp i
`ARKITEKTUR.md` med `grep -n "<filnamn>" ARKITEKTUR.md`, och varje träff ska
rättas eller skrivas om i dåtid.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-17 — test: rättningen av (SEO1) skyddade det ena ledet i username-eller-password, men inte det andra
**Vad gick fel:** Återfall av posten 2026-11-17 ("fyra delvillkor i
publicBaseUrl överlever mutation"), vars regel kräver att varje led i ett `||`
har en egen rad där just det ledet avgör. Raden `https://u@exempel.test` lades
till för ledet `url.username !== ''`. Mutationen åt andra hållet,
`url.username !== '' || url.password !== ''` → `url.username !== ''` i
`src/server/public-url.js`, körd i en kopia med
`node --test tests/public-url.test.js tests/seo.test.js tests/api.test.js`, gav
`ℹ fail 0` och `EXIT=0`. Raden `https://u:p@exempel.test` har båda leden satta och
kan därför inte skilja dem åt. Det indata som skiljer dem är
`APP_URL=https://:p@exempel.test`: `new URL` ger användarnamnet `""` och lösenordet
`"p"`, originalkoden ger `null` (körd), och mutationen ger `https://exempel.test`.
Mutationstabellen i (SEO1) i `ARKITEKTUR.md` (rad ~18461) har bara mutationen
`→ if (url.password !== '') {`, inte den omvända. Byggarens 28 mutationer i
`mut2.out` har samma lucka.
**Varför:** Rättningen gick efter de fyra mutationer som granskningen räknade upp
och inte efter regeln. Det ena ledet fick sin rad eftersom granskaren råkade
mutera det, och det andra lämnades.
**Regel framåt:** Ett villkor med `n` led i ett `||` eller `&&` ska ha `n`
mutationer i tabellen, en per borttaget led, och `n` rader där bara det ledet
avgör. Kontrollen är att räkna leden i villkoret och raderna i mutationstabellen
för villkoret och kräva samma tal. För (SEO1) ska raden `production`,
`https://:p@exempel.test`, `null` och mutationen
`→ if (url.username !== '') {` läggas till och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-17 — dokumentation: tabellen över hängningsspärrar anger rad 217 i tests/public-url.test.js, men konstanten används på rad 231
**Vad gick fel:** `ARKITEKTUR.md` rad 3568 och 3576 (tabellen under "Inget test
asserterar på körtid", skriven om i den här rundan) säger att
`CHILD_START_TIMEOUT_MS` i `tests/public-url.test.js` används på "rad 217". Den
används på rad 231: `grep -rn "setTimeout\|AbortSignal.timeout\|Promise.race\|performance.now" tests`
ger `tests/public-url.test.js:231:    AbortSignal.timeout(CHILD_START_TIMEOUT_MS)…`,
och rad 217 är `let stdout = '';`. Radnumren för `tests/server.test.js` (435, 464,
493, 610, 661, 716 och 722) stämmer.
**Varför:** Raden lästes innan byggaren lade till de fem nya raderna och testfallet
för literalen överst i samma fil, och den kördes inte om efter
kompletteringen. Ett radnummer i en annan fil åldras av varje tillägg ovanför det.
**Regel framåt:** Ett radnummer i `ARKITEKTUR.md` som pekar in i en fil som ändras
i samma paket skrivs först när filen är färdig, och sökningen körs om efter
byggarens sista ändring, med utdatan inklistrad. Kan filen fortfarande ändras ska
platsen anges med ett sökbart ankare (`AbortSignal.timeout(CHILD_START_TIMEOUT_MS)`
i testet `(SEO3) node src/server/server.js …`) i stället för med ett radnummer.

### 2026-11-17 — dokumentation: "varje mutation av mönstret ger två kryssrader" gäller inte för {1,5} → {1,4}
**Vad gick fel:** (SEO1) i `ARKITEKTUR.md` (rad ~18438–18446) säger att den
separata jämförelsen av mönstren står i ett eget testfall "så att varje mutation
av mönstret ger två kryssrader: jämförelsens och den tabellrads som står i
mutationstabellen". Körd i en kopia gav mutationen `{1,5}` → `{1,4}` i
`ORIGIN_PATTERN` `EXIT=1` med kryssraderna `✖ (SEO1) ORIGIN_PATTERN i
public-url.js är samma mönster som testets literal` och `✖ (SEO6) läge B: utan
APP_URL utanför drift blir basadressen Host`, men ingen kryssrad för (SEO1):s
tabelltest. Ingen tabellrad har en port med fem siffror: de har `3000`, `8080`
och `123456`. Mutationen fälls därför av jämförelsen och, av en slump, av att den
tillfälliga porten i (SEO6) har fem siffror.
**Varför:** Meningen räknar med att varje mutation av mönstret har en rad i
mutationstabellen. Den prövades bara mot de mutationer som står där.
**Regel framåt:** Ett påstående om "varje mutation" av en konstruktion ska
avgränsas till de mutationer som står i tabellen ("varje mutation i tabellen
nedan ger …"), eller prövas med minst en mutation som inte står där. Varje gräns
i en kvantifierare (`{1,5}`) ska ha tabellrader på båda sidor om gränsen: för
`ORIGIN_PATTERN` betyder det en rad med en port på fem siffror, till exempel
`Host: 127.0.0.1:65535` → `http://127.0.0.1:65535`, utöver raden med sex siffror.

### 2026-11-18 — process: granskarens npm test saknade yttre tidsgräns och stod i åtta timmar när datorn gick i vänteläge
**Vad gick fel:** Granskaren startade `npm test` för paket 2 i del 11 utan yttre
tidsgräns den 2026-11-17 kl. 20:33:59 (pid 38116, testfilsprocessen pid 37900 för
`tests/report-api.test.js`). Körningen blev klar först 2026-11-18 kl. 04:31 med
`ℹ tests 1005`, `ℹ fail 0` och `EXIT=0`, men med `duration_ms 28649567` och ett
enda testfall på `28559022.9585ms`:
`✔ (RA18) 400 med antalets text på båda vägarna för ett tal utanför taket`.
Windows systemlogg visar att datorn gick in i modernt vänteläge kl. 20:30:01
(`Orsak: Idle Timeout`) och kom ur det kl. 04:30:39. Processerna låg alltså stilla
medan maskinen sov, och felet låg varken i koden eller i paket 2. Det visas av:
`timeout 300 node --test tests/report-api.test.js` gav `EXIT=0`, `ℹ tests 32` och
`ℹ fail 0` tre gånger i repot (132 s, 88 s och 62 s, de två första parallellt med
en `npm test`) och två gånger i en kopia av `HEAD` utan paket 2 (62 s och 61 s).
De tre `npm test` som kördes efter väckningen gav `ℹ tests 1005`, `ℹ fail 0` och
`EXIT=0`. I åtta timmar fanns ändå ingen exitkod att läsa, och koordinatorn såg
en körning som såg hängd ut utan att kunna avgöra orsaken.
**Varför:** Granskarens kommandon kördes i bakgrunden utan `timeout`, så en väntan
som inte tar slut ger varken ett fel eller en exitkod. Det är det läge som posten
2026-09-04 ("storage-testet hänger för alltid i stället för att falla") förbjuder
för testerna själva. Väntelägets början och slut syns bara i systemloggen, och den
lästes först när koordinatorn frågade.
**Regel framåt:** Varje körning en agent startar, i förgrunden eller i
bakgrunden, ska ha en yttre tidsgräns: `timeout 900 npm test` och
`timeout 300 node --test <fil>`. Ger en körning `EXIT=124`, eller tar ett testfall
mer än tio gånger sin vanliga tid, ska Windows systemlogg läsas för samma
tidsfönster
(`Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-Kernel-Power'}`)
innan orsaken sägs ligga i koden. Ett vänteläge mitt i en körning gör den ogiltig.
Den körs då om, och den nya körningens `ℹ fail` och `EXIT=` klistras in.

### 2026-11-18 — test: tre delvillkor i renderPage-spärren överlever mutation, eftersom (SEO7) bara prövar dubbla block och en platshållare efter blocket
**Vad gick fel:** Återfall av posterna 2026-10-10 och 2026-11-17 om delvillkor
som överlever mutation. Spärren i `renderPage` (`src/server/seo.js`) har fyra led.
Tre av dem kan försvagas utan att något test faller. Kört i en kopia, en mutation
i taget, med `tests/seo.test.js`, `tests/server.test.js`,
`tests/public-url.test.js` och `tests/hero.test.js`, gav följande `ℹ fail 0` och
`EXIT=0`:
(1) `occurrences(html, SEO_BLOCK_START) !== 1` → `… === 0`;
(2) `occurrences(html, SEO_BLOCK_END) !== 1` → `… === 0`;
(3) `occurrences(html.slice(start, end), BASE_URL_PLACEHOLDER)` →
`occurrences(html.slice(0, end), BASE_URL_PLACEHOLDER)`.
Originalkoden kastar `RangeError` för alla tre indata som skiljer dem åt (körda):
`'<!-- seo:start -->a<!-- seo:start -->b<!-- seo:end -->'`,
`'<!-- seo:start -->a<!-- seo:end -->b<!-- seo:end -->'` och
`'{{BASE_URL}}<!-- seo:start -->x<!-- seo:end -->'`. Med mutation (3) och
basadressen `null` returnerar `renderPage` den sista strängen med `{{BASE_URL}}`
kvar. Det är precis det beslut 1 i del 11 säger inte kan hända: "Platshållaren
kan därmed aldrig nå webbläsaren oersatt". (SEO7) i `ARKITEKTUR.md` (rad
~18560–18564) räknar upp fallen "inget block, två block, slutet före början, och
platshållaren utanför blocket". "Två block" fördubblar både början och slutet, och
"utanför" prövas bara efter blocket.
**Varför:** Fallen i kravlistan beskriver felformer i ord, och varje ord fick ett
enda indata. Ett indata som bryter två led samtidigt kan inte visa att vart och
ett av leden behövs. "Utanför" har två sidor men prövades på den ena.
**Regel framåt:** En spärr med flera led ska ha ett indata per led där bara det
ledet är brutet. För `renderPage` betyder det: två början och ett slut, ett
början och två slut, platshållaren före blocket och platshållaren efter blocket.
Varje led ska prövas med både basadress och `null`. Arkitekten skriver in
fallen och mutationerna (1)–(3) i (SEO7), och varje mutation ska ge `EXIT=1`. När
ett krav säger "utanför" eller "före eller efter" ska båda sidorna ha en rad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-18 — test: useTempDataFile återställer miljön fel när den anropas två gånger i samma test
**Vad gick fel:** Återfall av posten 2026-09-22 ("laddarens återställning av den
frusna dagen lämnar kvar den första dagen när loadApp anropas två gånger i samma
test"). `useTempDataFile` i `tests/server.test.js`, som i paket 3 fick ta bort
`APP_URL`, `NODE_ENV`, `DATABASE_URL`, `HOST` och `PORT`, tar en ögonblicksbild
av miljön vid varje anrop och lägger tillbaka den i en `t.after`. `node:test` kör
`t.after` i den ordning de lades till, så det andra anropets ögonblicksbild,
alltså den redan tömda miljön, skriver sist. Körd i en kopia med
`APP_URL=https://forut.test`: ett test med två `await useTempDataFile(t)` följt av
ett test som kräver att `APP_URL` är `'https://forut.test'` gav
`✖ GRANSKNING miljön efteråt` med `actual: undefined` och
`expected: 'https://forut.test'`. Miljön läcker alltså till efterföljande test.
Inget test i dag anropar hjälpfunktionen två gånger: varje test anropar antingen
`useServer` eller `useTempDataFile`, en gång. Men hjälpfunktionen tar nu emot ett
andra argument just för att återanvändas, och den lärdom som förbjuder formen
finns redan.
**Varför:** Återställningen skrevs om utan att regeln från 2026-09-22 lästes. Den
regeln kräver att en `t.after`-återställning som bygger på en ögonblicksbild
antingen tål flera anrop i samma test eller avvisar det andra anropet.
**Regel framåt:** `useTempDataFile` ska bokföra per test: låt hooken läggas till
bara vid det första anropet för ett givet `t`, eller avvisa ett andra anrop med en
svensk text. Testfallet är obligatoriskt: ett test som anropar hjälpfunktionen
två gånger, följt av ett test som kräver att miljön är som före båda. Varje ny
hjälpfunktion som återställer globalt tillstånd i `t.after` ska prövas så innan
den används.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-18 — test: (SEO12) ser bara og-taggar med property i gemener, så tre andra stavningar av samma tagg passerar
**Vad gick fel:** Återfall av posterna 2026-10-14 ("kaskadspärrens led 3 och (H9)
går förbi med en annan stavning av samma sak") och 2026-10-14 ("(FA7)(d) ser bara
`<link>` med dubbla citattecken och `rel` i gemener"). `socialTags` i
`tests/seo-sidor.test.js` räknar en tagg bara när `property` börjar med `og:` eller
`name` börjar med `twitter:`, med exakt det skiftläget. Var och en av följande
rader, insatt i SEO-blocket i `landning.html` i en kopia av trädet, gav
`node --test tests/seo-sidor.test.js` med `ℹ fail 0` och `EXIT=0`:
`<meta property="OG:title" content="Fel titel" />`,
`<meta name="og:title" content="Fel titel" />` och
`<meta property="twitter:card" content="summary" />`. Sidan får därmed en andra
titel eller ett andra kortformat, som ett delningsprogram kan läsa och som testet
inte ser. Taggar med enkla citattecken, `PROPERTY` i versaler, en tagg i en
HTML-kommentar, en dubblett och en tagg utanför blocket fångas: kommentaren gav
`fail 2` och taggen utanför blocket `fail 3`.
**Varför:** Spärren skrevs efter den form specen beskriver ("taggarna med
`property` som börjar med `og:` och med `name` som börjar med `twitter:`") och
prövades bara med den formen. Rollen är "en tagg som ett delningsprogram läser
som Open Graph eller Twitter", och då hör både `name=og:` och `property=twitter:`
och versala värden dit.
**Regel framåt:** En spärr som ska garantera "exakt dessa taggar" räknar varje
`<meta>` vars `property` eller `name`, efter `toLowerCase()`, börjar med `og:`
eller `twitter:`, och jämför nyckeln i gemener. Kravet i (SEO12) skrivs om efter
rollen, och mutationerna ovan förs in i mutationslistan, där var och en ska ge
`EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-18 — test: attributeMap låter det sista av två lika attribut vinna, medan webbläsaren tar det första
**Vad gick fel:** `attributeMap` i `tests/helpers/tema.js` gör `attributes.set`
för varje träff, så ett attribut som står två gånger får sitt **sista** värde.
Körd:
`attributeMap('<meta property="og:type" content="article" content="website" />').get('content')`
ger `website`. Enligt HTML-standarden är ett dubblerat attribut ett tolkningsfel,
och det senare attributet tas bort, så webbläsaren och varje delningsprogram ser
`article`. Med den raden i `landning.html` gav
`node --test tests/seo-sidor.test.js` `ℹ fail 0` och `EXIT=0`, trots att sidans
`og:type` då är något annat än det (SEO12) kräver. Samma hjälpfunktion används av
textspärrarna i `tests/hero.test.js`, `tests/tema.test.js`, `tests/seo.test.js`
och `tests/seo-sidor.test.js`, så samma stavning tar sig förbi `rel` i led 3,
(FA7)(d) och canonical-kontrollerna.
**Varför:** Hjälpfunktionen byggdes för att klara tre citatformer och skiftläge i
namnen (lärdomen 2026-10-14), och ingen prövade vad den gör när samma attribut
förekommer två gånger. En `Map` som skrivs över för varje träff ger det
motsatta mot vad tolkaren gör.
**Regel framåt:** `attributeMap` ska behålla det första värdet för ett namn: skriv
`if (!attributes.has(name)) attributes.set(name, value)`. Den ska ha ett eget test
med ett dubblerat attribut, där det första värdet krävs. När en hjälpfunktion
efterliknar en tolk (HTML, CSS, URL) ska varje tolkningsfel som tolken hanterar på
ett bestämt sätt (dubbla attribut, versaler, blanktecken) prövas mot tolkens
regel, inte mot det som är bekvämt att skriva.

### 2026-11-18 — test: (SEO16) räknar bara `<h1>` utan attribut, så en andra rubrik med en klass passerar
**Vad gick fel:** Återfall av posterna 2026-10-14 och 2026-11-18 om spärrar som
bara känner igen sin egen stavning. `onlyMatch` i `tests/seo-sidor.test.js`
kräver exakt en träff för `/<h1>([\s\S]*?)<\/h1>/g` och felmeddelandet lyder
"landning.html har inte exakt ett <h1>", men mönstret matchar bara en `<h1>` utan
attribut. Raden `<h1 class="x">Annan rubrik</h1>` insatt efter den riktiga
rubriken i en kopia av trädet gav, med `tests/seo-sidor.test.js`,
`tests/sidor.test.js`, `tests/hero.test.js` och `tests/server.test.js`,
`ℹ fail 0` och `EXIT=0`. Sidan har då två rubriker på nivå 1, och sökmotorn ser
en text som inte är den bindande rubriken. Samma form har ingressen:
`/<p class="hero-ingress">…/` hittar inte `<p class="hero-ingress x">`.
**Varför:** Testet skrevs för att läsa ut texten ur den tagg som finns, och
antalskravet lades på samma mönster. Ett mönster som är tillräckligt smalt för
att läsa ut ett värde är för smalt för att räkna förekomster.
**Regel framåt:** Ett krav på "exakt en" av ett element räknar elementet med
attribut tillåtna och skiftläget okänsligt, till exempel `/<h1\b[^>]*>/gi`, och
läser ut texten först därefter. För klasser används `attributeMap` och en
uppdelning av `class` på blanksteg. Mutationerna `<h1 class="x">…</h1>` och
`<p class="hero-ingress x">…</p>` förs in i (SEO16) och ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-18 — dokumentation: del 4:s sektionstabell anger fortfarande den gamla hero-rubriken, och del 11 kallar raden historik
**Vad gick fel:** Återfall av posten 2026-10-14 ("del 7:s 'Färgerna, bindande'
säger att --bakgrund är #022d68 i mörkt läge, men del 9 ändrar värdet").
`ARKITEKTUR.md` rad 9068, i tabellen "Sektionerna uppifrån och ned" under
"Landningssidan" i del 4, lyder i presens "Rubrik `Full koll på hemmet och
ekonomin på ett ställe`". Sedan paket 6 i del 11 är rubriken
`Full koll på hushållets månadsbudget på ett ställe` (`src/web/landning.html`
rad 158). Raden är ingen historik: den har skrivits om senare (del 7:s bild och
våg, borttagningen av loggan) och beskriver sidan som den är. (SEO16) säger ändå
att "Träffar i `ARKITEKTUR.md` före del 11 är historik och står kvar", och
byggarens sökning efter de gamla texterna (`scratchpad\grep-efter.txt`) visar
raden utan att den rättades.
**Varför:** Del 11 förklarade avsnittet "Landningssidan lovar inget som inte
finns" och tabellen T1–T63 för historik, och undantaget formulerades sedan för
"alla träffar före del 11". Därmed täcker det också en tabell som fortfarande
underhålls som en beskrivning av sidan. En allmän mening om att en senare del
gäller ersätter inte sökningen, och det är vad posten 2026-10-14 säger.
**Regel framåt:** Ett undantag för historik namnger de avsnitt det gäller, aldrig
"allt före del N". Varje träff från sökningen efter en gammal text läses: beskriver
meningen sidan i presens skrivs den om till den nya texten eller får en
hänvisning till delen som ändrade den. Här ska rad 9068 få
`Full koll på hushållets månadsbudget på ett ställe` och en hänvisning till del 11,
beslut 6.

### 2026-11-18 — dokumentation: del 11:s underlag och belägg beskriver koden som den var före paket 2–6, i presens och med gamla radnummer
**Vad gick fel:** Återfall av posterna 2026-09-04 ("Kvar i paket 3"),
2026-09-07 ("I dagens …") och 2026-09-22 ("täckningssiffran för schedule.js står
i presens"). Vid slutgranskningen av del 11 stämmer sju rader i tabellen
"Underlag, läst i koden 2026-11-17" och i tabellen "Påståenden i sökresultat och
delningskort" inte med koden, trots att de står i presens:
`ARKITEKTUR.md` rad 17810 "Var byggs basadressen i dag? `function appUrl(req)` i
`src/server/api.js` rad 1153–1163", men paket 2 tog bort funktionen och ägaren är
`publicBaseUrl` i `src/server/public-url.js`. Rad 17811 säger att `api.js`
importerar `isProduction` (rad 11), och den importen är borttagen. Rad 17813
anger exempelvärdet `APP_URL=https://din-doman.se`, men `.env.example` har
`https://hemochekonomi.se`. Rad 17815 "Finns `robots.txt` och `sitemap.xml`? Nej"
stämmer inte: `curl -i` mot en körande server gav `200` för båda. Rad 17819 anger
FAQ på `landning.html` rad 257–306, men den står på rad 351–400. I
påståendetabellen anger rad 18347 `0 kr` på rad 239, rad 18357 `mailto` på rad
295 och 330, och rad 18359 `Strict-Transport-Security` på `server.js` rad
147–149. De står nu på rad 333, 389 och 424 respektive 188. Den sökning
`PLAN.md` paket 7 föreskriver (`Byggaren ska`, `Kvar i`, `inte kör(t|d|da)`,
`förrän`) hittar ingen av raderna.
**Varför:** Underlaget skrevs i paket 1 som en ögonblicksbild, men frågorna står i
presens ("i dag", "Finns …? Nej"), och radnumren skrevs som belägg som ska gälla
efter bygget. Paket 2–6 ändrade just de filer raderna pekar in i, och ingen
läste om tabellerna, eftersom de inte innehåller något av de ord som
markörsökningarna letar efter.
**Regel framåt:** En underlagstabell som skrivs före bygget får rubriken "läst
<datum>, före paket N" och sina svar i dåtid ("byggdes … av `appUrl`"). När en
del avslutas skrivs varje rad om till dåtid eller rättas. Radnummer i en
beläggskolumn som ska gälla efter bygget kontrolleras i sista paketet med en
sökning per belägg (`grep -n "<det citerade>" <fil>`), och varje avvikande
radnummer rättas eller ersätts med ett sökbart ankare. Sökningen efter åldrade
markörer utökas med `i dag|Finns .*\? Nej|rad [0-9]+–[0-9]+`, och varje träff
läses.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-18 — dokumentation: rättelsen av del 11:s radnummer gjordes i de två tabeller posten namngav, och radnumren i Beslut 8 och (SEO10)–(SEO11) står kvar i presens
**Vad gick fel:** Återfall av posterna 2026-09-07 ("rättningen … gjordes till
hälften"), 2026-09-11 ("rätta efter regeln, inte efter fyndets radnummer") och
2026-11-18 ("del 11:s underlag och belägg beskriver koden som den var före
paket 2–6"). Den senaste postens regel säger att sökningen
`rad [0-9]+–[0-9]+` ska köras och att varje träff ska läsas. Arkitekten skrev om
underlagstabellen och påståendetabellen, men sökningen över del 11 ger fortfarande
radnummer i presens som inte stämmer:
- `ARKITEKTUR.md` rad 18059 och 18060 (Beslut 8) anger led 3 krav 1 i
  `tests/hero.test.js` på "rad 352–368" och krav 5 på "rad 386–391". Krav 5 står
  nu på rad 395 (`grep -n "led 3 krav 5: innehåller <style" tests/hero.test.js`).
- (SEO11) anger "Villkoret på rad 357"; villkoret står på rad 358
  (`grep -n "rel.length === 1" tests/hero.test.js`).
- (SEO10), rad 18645–18663, anger `useTempDataFile` på "rad 62–75" (nu rad 92),
  "rad 114 och 120 ligger i ett test som anropar `useServer` (rad 113)" (testet
  börjar nu på rad 191) och "rad 328 ligger i testet på rad 320–329" (testet
  börjar nu på rad 399).

Inget av det påverkar koden eller testerna: `npm test` gav `ℹ tests 1028`,
`ℹ fail 0` och `EXIT=0`. Men en läsare som följer (SEO10) eller Beslut 8 hittar
fel rader.
**Varför:** Rättelsen styrdes av de tabeller posten räknade upp, inte av den
sökning posten föreskrev. Kravlistorna för paket 2–6 räknades som instruktioner
och inte som beskrivningar av koden, fast de står i presens ("ligger i testet på
rad 320–329").
**Regel framåt:** När en del avslutas körs
`awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -nE "rad [0-9]+(–[0-9]+)?"`, och
varje träff som pekar in i en fil som delen har ändrat skrivs om: till ett sökbart
ankare (`grep -n "<sträng>" <fil>`) eller till dåtid med paketnumret ("stod på rad
62–75 före paket 3"). Utfallet av sökningen före och efter klistras in. Det gäller
kravlistor och beslut lika mycket som underlagstabeller.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — test: (FOT6) känner bara igen de förbjudna orden i en stavning, och tre av användarens förbud har inget mönster alls
**Vad gick fel:** Återfall av posterna 2026-10-14 ("kaskadspärrens led 3 och (H9)
går förbi med en annan stavning av samma sak") och 2026-10-11 ("varje
användarbeslut ska ha minst ett testfall"). `FORBJUDET_INNEHALL` i
`tests/sidfot.test.js` följer (FOT6) i `ARKITEKTUR.md` del 12 ordagrant, och den
släpper igenom samma förbjudna innehåll i andra stavningar. Var och en av raderna
nedan lades in efter `<h1>Integritetspolicy</h1>` i `integritet.html`, en i taget
i en kopia under scratchpad. Körningen med `tests/sidfot.test.js`, `seo`,
`seo-sidor`, `server`, `sidor`, `hero`, `tema`, `logga` och `public-url` gav
`ℹ fail 0` och `EXIT=0` för varje rad:
- `<p>Organisationsnr 5566778899</p>`: varken `/organisationsnummer/i`,
  `/\borg\.?\s*nr\b/i` eller `/\b\d{6}-\d{4}\b/` känner igen ordet
  `Organisationsnr` eller ett nummer utan bindestreck;
- `<p>Hem och Ekonomi Aktiebolag</p>`: `/\bAB\b/` ser bara förkortningen;
- `<p>Ladda ner appen i AppStore.</p>`: `/App Store/i` kräver mellanslaget;
- `<p>Storgatan 1, 123 45 Stockholm</p>`: användarens beslut 5 förbjuder en
  adress, men listan har inget mönster för en adress;
- `<p>4,8 av 5 stjärnor från 1 200 användare</p>`: ett betyg utan orden `betyg`
  och `recension`;
- `<select><option>Sverige</option><option>Norge</option></select>`: uppdraget
  förbjuder en landsväljare, men inget test prövar det.

Med `Google&nbsp;Play` på samma rad föll testet, så `&nbsp;` hanteras. Ingen sådan
text står på sidorna i dag. Det är spärren som är för smal.
**Varför:** Mönstren skrevs efter de ord användaren råkade använda i sina förbud,
inte efter vad förbuden gäller: ett bolagsnummer, en bolagsform, en länk till en
appbutik, en postadress, ett omdöme och ett landsval. Adress och landsväljare är
svåra att uttrycka som ett ord, och därför fick de inget skydd alls i stället för
ett brett.
**Regel framåt:** Ett förbud från användaren ska ha minst ett mönster per *roll*,
och varje mönster ska prövas med minst tre stavningar innan kravlistan skrivs.
För (FOT6) betyder det åtminstone följande mönster:
- `/organisationsn(umme)?r|org\.?[\s-]*nr/i`;
- `/\b\d{6}-?\d{4}\b/`;
- `/\bAB\b|aktiebolag/i`;
- `/app\s*store|google\s*play/i`;
- `/\b\d{3}\s?\d{2}\s+[A-ZÅÄÖ][a-zåäö]+/` för en postadress;
- `/stjärn|betyg|recension|omdöme/i`;
- ett förbud mot `<select` på de publika sidorna.

Arkitekten skriver mönstren i `ARKITEKTUR.md` först. Raderna ovan förs in i
mutationslistan för (FOT6), och var och en ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — test: (FOT8) söker efter `sidfot` och `footer` med fel skiftläge, så två regler som döljer sidfoten passerar
**Vad gick fel:** Återfall av posten 2026-10-14 ("kaskadspärrens led 3 och (H9)
går förbi med en annan stavning av samma sak"). (FOT8) i `tests/sidfot.test.js`
kräver att `sidfot` inte står utanför det ordagranna blocket
(`rest.includes('sidfot')`) och att ingen selektor matchar `/\bfooter\b/`. Båda
kontrollerna skiljer på versaler och gemener. Två regler sattes in före
`.policy a {` i `landning.css`, en i taget i en kopia, och körda med samma
testfiler som ovan gav båda `ℹ fail 0` och `EXIT=0`: `FOOTER { display: none; }`
och `nav[aria-label="Sidfot"] { display: none; }`. Typselektorer skiljer inte på
versaler och gemener i HTML, så den första regeln döljer hela sidfoten. Den andra
döljer de tre länkkolumnerna, eftersom attributvärdet står som `Sidfot` i
uppmärkningen.
**Varför:** Spärren skrevs mot det kända namnet i gemener (klassnamnen), och
mutationslistan för (FOT8) prövar bara stavningar i gemener (`footer { … }`,
`.sidfot-lista a { … }`). Två fall prövades aldrig: ett ord som står med versal i
uppmärkningen (`aria-label="Sidfot"`) och en typselektor, som CSS läser utan
hänsyn till versaler.
**Regel framåt:** En textspärr mot CSS jämför efter `toLowerCase()` när den letar
efter ett element- eller attributnamn eller ett ord som står i uppmärkningen. Här
betyder det `rest.toLowerCase().includes('sidfot')` och `/\bfooter\b/i`.
Mutationerna `FOOTER { display: none; }` och
`nav[aria-label="Sidfot"] { display: none; }` förs in i (FOT8):s mutationslista i
`ARKITEKTUR.md` och ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — test: (FOT14) tar bort HTML-kommentarer utan att se attributvärden, så en länk till en sida som inte finns passerar
**Vad gick fel:** Återfall av posten 2026-10-14 ("kommentarborttagningen före
kaskadspärren äter en regel eller ett attribut som står mellan två
kommentarmarkörer i strängar"). (FOT14) i `tests/sidfot.test.js` kör
`html.replace(/<!--[\s\S]*?-->/g, '')` innan den letar efter `<a`. Byggaren lade
till borttagningen själv, och specen nämner den inte. Raden
`<p title="<!--">x</p><a href="/finns-inte">y</a><p title="-->">z</p>` sattes in
före `<section class="steg" id="sa-fungerar-det">` i `landning.html` i en kopia,
och körningen gav `ℹ fail 0` och `EXIT=0`. Webbläsaren läser `<!--` och `-->`
inuti ett attributvärde som vanliga tecken. Länken visas alltså och leder till en
sida som ger `404`. Funktionen `idn` i samma fil gör samma borttagning, så ett `id`
mellan två sådana markörer räknas inte heller.
**Varför:** Kommentarborttagningen behandlades som ett neutralt förarbete, precis
som i lärdomen 2026-10-14, och prövades inte med någon mutation. Den postens regel
("Varje steg som tar bort text innan en spärr läser den räknas som en del av
spärren och ska ha egna mutationer") lästes inte när den nya spärren byggdes.
**Regel framåt:** En spärr som läser HTML tar bara bort kommentarer med ett mönster
som hoppar över attributvärden, till exempel
`html.replace(/("[^"]*"|'[^']*')|<!--[\s\S]*?-->/g, (m, s) => s ?? '')`, eller
avvisar sidan när `<!--` står inuti ett attributvärde. Lägger byggaren till ett
förarbete i en spärr ska det skrivas in i kravpunkten i `ARKITEKTUR.md`, med sin
mutation, innan testet lämnas vidare. Mutationen ovan ska ge `EXIT=1` med
(FOT14):s kryssrad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — process: byggarens egna avgöranden i (FOT7), (FOT14) och tre testnamn står inte i ARKITEKTUR.md, och (FOT7) kan inte falla i den form specen har
**Vad gick fel:** Återfall av posten 2026-10-10 ("två val på rapportvägen byggdes
och låstes i test utan att ARKITEKTUR.md avgjort dem"). (FOT7) i `ARKITEKTUR.md`
del 12 kräver att "`integritet.html` innehåller fortfarande ... `Inga kakor för
statistik eller reklam används.`". Efter paket 3 står meningen ordagrant i
sidfoten i `integritet.html` (rad 169). Läst bokstavligt är kravet därför sant
även om meningen tas bort ur policytexten (rad 87). Byggaren såg det och lät
testet läsa bara texten före `<footer class="sidfot">`, med blanktecken
ihopslagna. Byggaren gjorde också tre andra ändringar på egen hand:
- (FOT14) tar bort HTML-kommentarer;
- (FOT14) hoppar över `<a>` utan `href`;
- tre testnamn i `tests/seo.test.js` och `tests/seo-sidor.test.js` byttes från
  "/ och /integritet" till "de publika sidorna".

Inget av det står i `ARKITEKTUR.md`. En sökning efter `före <footer`, `utan href`
och `kommentar` i del 12 ger bara meningar om CSS-kommentarer. Avgörandet i (FOT7)
är rätt, men felet ligger i specen, och specen står kvar fel. Avgörandet i (FOT14)
införde hålet i posten ovan.
**Varför:** Byggaren bedömde avgörandena som så små att de kunde fattas utan
arkitekten, och redovisade dem bara i sin rapport. Arkitekten skrev (FOT7) innan
sidfotens text var bestämd och läste inte om kravet när rutan Om kakor fick samma
mening som policyn.
**Regel framåt:** Ett krav av formen "filen X innehåller fortfarande texten T"
ska ange vilken del av filen som avses. När alla ordagranna block i delen är
skrivna söker arkitekten efter T i hela X: ger `grep -c -F "T" X` mer än en träff
är kravet tvetydigt. För (FOT7) skrivs "texten före `<footer class="sidfot">`" in
i `ARKITEKTUR.md`. Varje avgörande som byggaren fattar utan stöd i specen lämnas
tillbaka till arkitekten innan testet räknas som klart, och arkitekten skriver in
det i kravpunkten eller förkastar det.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — process: PLAN.md del 12 nämner fortfarande "Cookieinställningar", (P18) och (P20), som användaren och specen har ersatt
**Vad gick fel:** Återfall av posten 2026-10-14 ("rättningen av PLAN.md ändrade
'Klar när' för paket 3 men inte dess 'Uppgift'"). Användarens beslut 2 i
`ARKITEKTUR.md` del 12 säger att länken heter `Om kakor`, inte
`Cookieinställningar`. Ändå ger `grep -n "Cookieinställningar" PLAN.md`
fortfarande träffar i del 12:s inledning (rad 222, 255 och 293) och i raderna för
paket 1, 3 och 5 (rad 332, 334 och 336). "Klar när" för paket 3 kräver att
"(P18) och (P20) passerar", medan specens underlag säger att de två inte finns i
`tests/`: en sökning efter `\(P18\)\|\(P20\)` gav inga träffar. Paketen byggdes
efter specen, så felet nådde inte koden. Men den som läser planen för att avgöra
om ett paket är klart får ett krav som inte går att uppfylla.
**Varför:** Användarens svar fördes in i `ARKITEKTUR.md` men inte i `PLAN.md`, och
ingen sökte efter det ersatta ordet i planen. Planens rader skrevs före specens
underlag och lästes inte om när underlaget visade att två spärrar saknas.
**Regel framåt:** När användaren byter ett namn eller ett begrepp som står i
`PLAN.md` körs `grep -n "<det gamla ordet>" PLAN.md` i samma ändring, och varje
träff i den pågående delen skrivs om, både i "Uppgift" och i "Klar när". Nämner ett
"Klar när" en spärr med id ska id:t sökas med `grep -rn "<id>" tests` innan
planen lämnas till nästa agent.

### 2026-11-19 — process: paket 4 i del 12 byggdes innan granskaren hade gett besked om paket 3
**Vad gick fel:** Återfall av två poster från 2026-09-07 ("paket 5 och 6 byggdes
i arbetsträdet medan paket 4 låg hos granskaren" och "paket 6 byggdes i
arbetsträdet under granskningen av paket 5"). Paket 3 (sidfoten på `/` och
`/integritet`) och paket 4 (de nya sidorna) byggdes i följd, utan något skriftligt
besked från en granskare emellan. Det strider mot "Stående regel" i `PLAN.md`:
"granskaren körs efter varje paket, alltså efter paket 1–4". Två av fynden i den
här granskningen, (FOT6) och (FOT8), byggdes i paket 3, och paket 4 utökade
(FOT6) och (FOT14) till sex sidor ovanpå dem.
**Varför:** Byggaren och koordinatorn behandlade paket 3 och 4 som en enhet,
eftersom båda rör samma sidfot, och sköt upp granskningen till slutgranskningen.
Ingenting i arbetsgången hindrar ett paket från att starta utan granskarens
besked.
**Regel framåt:** Ett paket startar först när granskarens skriftliga besked om
det föregående paketet finns. Ska två paket granskas tillsammans skrivs det in i
`PLAN.md` som ett beslut, med skälet, innan det första av dem byggs. Byggaren tar
en kopia av trädet efter varje paket, som gjordes här (`efter-p2` och
`efter-p3`), och lämnar den till granskaren innan nästa paket börjar.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — test: rättelsen av (FOT6) läser inte teckenreferenser, så `A&#66;` och `App&#32;Store` passerar
**Vad gick fel:** Återfall av posten 2026-11-19 ("(FOT6) känner bara igen de
förbjudna orden i en stavning …"), i rättelsen av samma post. Rättelsen fäller
granskarens sex tidigare rader, men sju nya rader passerade. Var och en lades in
efter `<h1>Integritetspolicy</h1>` i `integritet.html`, en i taget i en kopia
under scratchpad. Körningen med `tests/sidfot.test.js`, `seo`, `seo-sidor`,
`server`, `sidor`, `hero`, `tema`, `logga` och `public-url` gav `ℹ fail 0` och
`EXIT=0` för varje rad:
- `<p>Hem och Ekonomi A&#66;</p>`, som webbläsaren visar som `AB`;
- `<p>Ladda ner appen i App&#32;Store.</p>`;
- `<p>Hem och Ekonomi Aktie&shy;bolag</p>`;
- `<p>&#9733;&#9733;&#9733;&#9733;&#9733; 4,8/5 från våra användare</p>`, alltså
  fem stjärntecken;
- `<p>STORGATAN 1, 123 45 STOCKHOLM</p>`, eftersom adressmönstren kräver
  gemener efter versalen;
- `<p>Org. nummer 556677 8899</p>`, eftersom `org\.?[\s-]*nr` inte ser ordet
  `nummer` och `\d{6}-?\d{4}` inte ser ett mellanslag i numret;
- `<p>Land: <a href="/?land=se">Sverige</a> | <a href="/?land=no">Norge</a></p>`,
  en landsväljare utan `<select`.

Sidorna själva skriver tecken utanför ASCII som teckenreferenser (`&#169;`,
`&#183;`, `&#8211;`, del 12 beslut 5), så just den stavningen är projektets egen.
**Varför:** `synligText` i `tests/helpers/sidor.js` gör bara om `&nbsp;` och
`&#160;` till text. Varje annan teckenreferens står kvar som `&#…;` och bryter
ordet mitt itu, och därför kan inget mönster i listan se ordet. Rättelsen prövade
mönstren med de stavningar granskningen räknade upp, och det steg som gör om
sidan till text innan mönstren läser den prövades inte. Den regeln står redan i
posten 2026-10-14 om kommentarborttagningen: varje steg före en spärr är en del
av spärren.
**Regel framåt:** `synligText` ska avkoda teckenreferenser innan mönstren körs:
numeriska (`&#(\d+);` och `&#x([0-9a-f]+);` med `String.fromCodePoint`), de
namngivna som sidorna använder (`&amp;`, `&nbsp;`) och `&shy;`, som ska bli den
tomma strängen. Mönstren ska dessutom läsas utan hänsyn till skiftläge (flaggan
`i` också på adressmönstren), siffermönstret ska tillåta ett mellanslag
(`/\b\d{6}[\s-]?\d{4}\b/`), ordmönstret ska täcka `org\.?\s*nummer`, och
stjärntecknen `\u2605` och `\u2606` ska höra till rollen betyg. För landsväljaren
skriver arkitekten in i `ARKITEKTUR.md` vad rollen omfattar (till exempel varje
`href` med `land=`, `lang=` eller `country=`, och varje landsnamn utom
`Sverige`), eller för in den under en rubrik "Det spärren inte fångar [del 12]".
De sju raderna ovan förs in i (FOT6):s mutationstabell, och var och en ska ge
`EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-19 — dokumentation: del 12 har inget avsnitt om vad (FOT8) inte fångar, och en attributselektor döljer sidfotens kolumner utan att något test faller
**Vad gick fel:** Raden `[aria-label^="Sid"] { display: none; }`, insatt före
`.policy a {` i `landning.css` i en kopia, gav `ℹ fail 0` och `EXIT=0`. Regeln
döljer `<nav class="sidfot-kolumner" aria-label="Sidfot">` på alla sex sidorna.
(FOT8) letar efter ordet `sidfot` och typselektorn `footer`, och en textspärr kan
inte fånga varje selektor som träffar sidfoten (prefix, `:last-child`,
syskonselektorer). Del 12 skriver ändå inte ut den gränsen: en sökning efter
`inte fångar` i del 12 ger inga träffar. Kaskadspärren i del 7 och färgspärren i
del 9 har var sitt sådant avsnitt.
**Varför:** Rättelsen av (FOT8) gjordes mot de två stavningar granskningen
räknade upp. Frågan om vilka selektorer spärren i princip inte kan se ställdes
inte, så gränsen står inte i dokumentet. Nästa granskare kan därför inte avgöra
om en sådan regel är ett fel eller en godtagen gräns.
**Regel framåt:** Varje textspärr i en kravlista ska ha en rubrik "Det spärren
inte fångar [del N]", som räknar upp de stavningar spärren medvetet släpper
igenom, med en körd mutation per stavning som visar att den släpps igenom. För
(FOT8) står där minst attributselektorer på `aria-label` och strukturella
selektorer (`body > :last-child`). Antingen godtar användaren gränsen, eller så
skärps spärren till att förbjuda varje selektor i `landning.css` som innehåller
`aria-label` eller `:last-child` utanför det ordagranna blocket.

### 2026-11-20 — dokumentation: /villkor ändrades 2026-11-20 men säger fortfarande "Senast uppdaterad: 19 november 2026."
**Vad gick fel:** Paket 7 i del 12 ändrade två meningar i `<main>` på
`src/web/villkor.html`. Upphovspersonens namn togs bort, och `Det finns ingen
support med svarstider. …` blev `Frågor tas emot på info@hemochekonomi.se, och vi
svarar inom en arbetsdag.`, som är ett nytt löfte till användaren. Raden
`<p>Senast uppdaterad: 19 november 2026.</p>` står ändå kvar oförändrad, både i
filen och i specens block i `ARKITEKTUR.md` del 12 (rad 19553). En användare som
läste villkoren 19 november får alltså veta att inget har ändrats sedan dess.
Tabellen "Påståenden i sidfoten och på de nya sidorna" (rad 19635) klassar raden
som "inget påstående om appen", så ingen kontrollerade den när texten under den
ändrades.
**Varför:** Tillägget 2026-11-20 skrev om de meningar användarens beslut nämnde
och lämnade resten av blocket orört. Datumraden är ett påstående om själva
dokumentet, inte om appen, och därför har den ingen rad i "lovar inget" som
skulle ha tvingat fram en omläsning. Samma grundorsak som posterna om meningar
som blir falska när det de beskriver ändras (2026-09-04 `Kvar i paket N`,
2026-10-13 "del 7 beskriver fortfarande den tillfälliga bilden").
**Regel framåt:** När ett block med en rad `Senast uppdaterad: <datum>.` ändras
ska datumet sättas till ändringens datum i samma ändring, både i specens block och
i filen. I tabellen "lovar inget" klassas raden som "datumet för den senaste
ändringen av texten under", med belägget `git log -1 --format=%cs -- <filen>` eller
datumet för beslutet som ändrade texten. Konkret ska `/villkor` få
`Senast uppdaterad: 20 november 2026.` Arkitekten ändrar det först i
`ARKITEKTUR.md`, och (FOT13) fäller då en kopia som inte följer med.

### 2026-11-20 — test: (FOT16) läser bara fem filändelser och fem rotfiler, men användarens beslut förbjuder namnet i varje fil i projektet
**Vad gick fel:** Användarens beslut 1 i tillägget 2026-11-20 i `ARKITEKTUR.md`
del 12 säger att upphovspersonens namn inte får stå "i `src/`, `tests/`,
`ARKITEKTUR.md`, `PLAN.md` eller någon annan fil i projektet". (FOT16) i
`tests/sidor.test.js` läser bara filer under `src/` och `tests/` som slutar på
`.html`, `.css`, `.js`, `.json` eller `.md`, plus fem namngivna `.md`-filer i
roten. `package.json`, `package-lock.json`, `render.yaml`, `.env.example` och
`.gitignore` i roten läses inte, och inte heller en `.svg` under `src/`. Körd i en
kopia under scratchpad: raden `"author": "<namnet>",` tillagd efter
`"name": "hemochekonomi",` i `package.json` gav, med `tests/sidfot.test.js`,
`seo`, `seo-sidor`, `server`, `sidor`, `hero`, `tema` och `logga`, `ℹ fail 0` och
`EXIT=0`. `author` i `package.json` är just det fält där ett namn brukar stå.
(Samma namn som en kommentar i en `.svg` under `src/web/bilder/` fälldes, men av
(L1) och inte av (FOT16).) Ingen fil i projektet innehåller namnet i dag. En
sökning med mönstret byggt ur kodpunkterna, över varje fil utom `.git/` och
`node_modules/`, gav inga träffar. Det är spärren som är smalare än beslutet, och
gränsen står inte under "Det spärren inte fångar, tillägg".
**Varför:** Kravet skrevs som en uppräkning av filändelser och rotfiler i stället
för rollen "varje fil i projektet som är text". Uppräkningen täckte de filer
projektets tidigare spärrar läser, och de konfigurationsfiler i roten som ingen
tidigare spärr har rört blev aldrig med.
**Regel framåt:** En spärr som ska gälla "varje fil i projektet" väljer filerna
med en rekursiv sökning från roten, utesluter `.git/`, `node_modules/` och
`.scratch/` med namn, och läser varje fil som avkodas som UTF-8 utan
ersättningstecken, i stället för att räkna upp ändelser. Väljer arkitekten ändå en
lista ska varje fil i roten som listan inte täcker stå under "Det spärren inte
fångar", och `git ls-files` ska köras mot listan. Mutationen ovan
(`"author"` i `package.json`) förs in i (FOT16):s mutationslista och ska ge
`EXIT=1`.

### 2026-11-20 — dokumentation: (FOT20) säger att en kopia som `om.html` "fälls också av (FOT4) och (FOT15)", men testfallet (FOT4) passerar
**Vad gick fel:** Den sista mutationen under (FOT20) i tillägget 2026-11-20 i
`ARKITEKTUR.md` del 12 är "skapa `src/web/om.html` som en kopia av
`src/web/cookies.html`. Fälls också av (FOT4) och (FOT15)". Körd i en kopia gav
den `EXIT=1` och `ℹ fail 8` med kryssraderna (FA7), (FOT14), (FOT20), (FOT5),
(FOT6), (H12), (L2) och `tests\sidor.test.js`. Testfallet
`(FOT4) INDEXED_PATHS är sökvägarna i PUBLIC_PAGES` föll inte, eftersom det inte
läser katalogen. (FOT15) är ingen testpunkt utan en mutationspunkt, så den har
ingen kryssrad. Byggaren redovisade avvikelsen, men specen står kvar. Kravet "ska
ge `EXIT=1` med punktens egen kryssrad" pekar därmed ut en kryssrad som aldrig
visas.
**Varför:** Meningen syftade på hjälpfunktionen `readPublicPages`, som (FOT4)
definierar, men skrevs som om (FOT4) vore ett testfall. Den skrevs utan att
mutationen kördes. Samma grundorsak som posterna om utfall som skrevs ur
resonemang (2026-08-18 om testkommandot, 2026-09-10 "det är punkt (13) som är dess
test").
**Regel framåt:** Ett "fälls också av (X)" i en mutationslista får bara namnge en
punkt vars eget testfall har en kryssrad i den körda mutationen. Avser meningen en
hjälpfunktion ska hjälpfunktionen namnges, och de testfall som faller räknas upp.
Konkret ska meningen under (FOT20) bli "Fälls också av (FOT5), (FA7) och (L2),
genom `readPublicPages`".

### 2026-11-20 — test: (FOT16) hoppar bara över `node_modules` när den är en riktig katalog, och en länkad `node_modules` fäller hela testet med EISDIR
**Vad gick fel:** (FOT16) i `tests/sidor.test.js` kontrollerar `HOPPA_OVER` bara
inuti `if (post.isDirectory())`. En katalogkoppling (junction) eller symbolisk
länk har `isDirectory()` lika med `false`, så den går vidare till
`fs.readFile`, som avvisar med `EISDIR`, och testet faller på
`assert.fail(\`${relativ} gick inte att läsa: …\`)`. Körning i en kopia av trädet
under scratchpad, där `node_modules` var en katalogkoppling till projektets egen,
utan någon mutation: `AssertionError [ERR_ASSERTION]: node_modules gick inte att
läsa: EISDIR`, `ℹ fail 1` och `EXIT=1`. `ARKITEKTUR.md` del 12 (rad 20384–20397)
säger att "Katalogerna `.git` och `node_modules` hoppas över, oavsett djup", och
nämner inte länkar. Projektets egen `node_modules` är en riktig katalog, så
`npm test` i arbetsträdet ger `fail 0`. Men varje checkout med en länkad katalog,
var som helst i trädet, gör sviten röd utan att något namn står någonstans.
Granskarens tidigare mutationskopior byggdes just så, och deras utfall var därför
ogiltiga tills `node_modules` flyttades upp en katalog.
**Varför:** Urvalet skrevs om från en lista med ändelser till en rekursiv
genomgång, men bara för de två posttyper som finns i dagens träd: vanlig fil och
vanlig katalog. Länkar är en tredje typ, och `readdir` med `withFileTypes` ger dem
som varken fil eller katalog. Spärren mot olästa filer (`assert.fail`) gjorde att
den saknade grenen blev ett fel i stället för en överhoppning.
**Regel framåt:** En rekursiv genomgång av projektet ska hantera varje posttyp
som `fs.Dirent` kan ge. Namnkontrollen mot `HOPPA_OVER` görs före typkontrollen,
och en post där `isSymbolicLink()` är sann, eller där `fs.stat` säger katalog,
hoppas över och räknas, i stället för att läsas som fil. Testfallet är
obligatoriskt: en kopia med `node_modules` som katalogkoppling ska ge `fail 0`
för (FOT16). Arkitekten skriver in i `ARKITEKTUR.md` att länkar inte följs.

### 2026-11-20 — dokumentation: rättelsen under (FOT20) säger att (FOT4) inte har något eget testfall, men det har den
**Vad gick fel:** Återfall av posten 2026-11-20 ("(FOT20) säger att en kopia som
`om.html` 'fälls också av (FOT4) och (FOT15)', men testfallet (FOT4) passerar"),
i rättelsen av den. Den rättade meningen i `ARKITEKTUR.md` del 12 (rad 20511–20515)
lyder "(FOT4) och (FOT15) har inga egna testfall, så de kan inte fälla något".
`tests/sidfot.test.js` rad 360 har ändå
`test('(FOT4) INDEXED_PATHS är sökvägarna i PUBLIC_PAGES', …)`. Det som stämmer
är att testfallet inte läser katalogen och därför inte fäller en kopia som
`om.html`. Kryssraderna i meningen, (FOT20), (FOT5), (FA7), (L2) och (FOT14),
stämmer med granskarens körning.
**Varför:** Rättelsen skrevs om skälet till att (FOT4) inte faller, och skälet
härleddes ur specens punktlista i stället för ur testfilen. Ingen sökning efter
`'(FOT4)` i `tests/` gjordes innan meningen skrevs.
**Regel framåt:** Ett påstående om att en punkt har eller saknar testfall ska
föregås av `grep -n "test('(<punkt>)" tests/*.js` och stå tillsammans med utfallet.
Här ska meningen bli "Testfallet (FOT4) läser inte katalogen och fäller därför
inte kopian; (FOT15) har inget eget testfall".

### 2026-11-20 — test: länktestet för (FOT16) har bara länkar i rotkatalogen och bara `node_modules`, så två delvillkor i gaIgenomProjekt överlever mutation
**Vad gick fel:** Återfall av posterna 2026-11-18 ("tre delvillkor i
renderPage-spärren överlever mutation") och 2026-11-20 ("(FOT16) hoppar bara över
`node_modules` när den är en riktig katalog"), i rättelsen av den senare.
Testfallet `(FOT16) genomgången följer inga länkar` i `tests/sidor.test.js`
skapar sina två katalogkopplingar direkt i den tillfälliga rotkatalogen, och den
enda länk som namnkontrollen prövas med heter `node_modules`. Två mutationer
kördes en i taget i en kopia under scratchpad, med `node_modules` som
katalogkoppling, och båda gav `node --test tests/sidor.test.js` med `ℹ fail 0`
och `EXIT=0`:
(1) `if (post.isSymbolicLink()) {` → `if (katalog === '' && post.isSymbolicLink()) {`,
alltså länkar överhoppade bara i roten. Med en katalogkoppling
`src/web/lank-djup` i kopian ger samma mutation
`✖ (FOT16) upphovspersonens namn står ingenstans` med
`src/web/lank-djup gick inte att läsa: EISDIR`, det vill säga exakt det fel
rättelsen skulle ta bort, men bara när en sådan länk råkar finnas i det riktiga
trädet. Originalkoden ger `fail 0` med samma koppling.
(2) `const HOPPA_OVER = ['.git', 'node_modules'];` → `['node_modules']` ger
`fail 0` också i en kopia med en nyss skapad `.git` (`git init` och en commit).
Bara med en kopia av projektets egen `.git` faller (FOT16), och då på innehållet
i `.git/config`, inte på något som testet prövar med avsikt. Mutationerna
`if (false) {`, borttagen namnkontroll, namnkontrollen begränsad till kataloger
och borttagen `lankar.push(relativ)` fälls alla med kryssraden för länktestet.
Kravlistan i `ARKITEKTUR.md` del 12 föreskriver testet med just de två
kopplingarna i roten och nämner ingen av de två mutationerna.
**Varför:** Testet byggdes efter det fall som hade gått fel (en länkad
`node_modules` i roten) och inte efter de två villkor rättelsen inför:
"oavsett djup" och "varje namn i `HOPPA_OVER`". En rekursiv funktion prövad bara
på nivå ett kan inte visa att villkoret gäller i rekursionen, och en lista med
två namn prövad med det ena kan inte visa att det andra behövs. Det är samma
form som 2026-11-18 ("utanför" har två sidor men prövades på den ena).
**Regel framåt:** Ett villkor i en rekursiv genomgång prövas på minst två
nivåer: länktestet ska också ha en katalogkoppling under en underkatalog (till
exempel `mal/inre` → `mal`) och kräva den i `lankar` som `mal/inre`. Varje namn i
`HOPPA_OVER` ska ha en egen post i testkatalogen, både som katalog och som
katalogkoppling (`.git` som katalog med en textfil i, `node_modules` som
koppling), och ingen av dem får synas i `lasta` eller `lankar`. Mutationerna (1)
och (2) ovan förs in i mutationslistan för (FOT16) i `ARKITEKTUR.md` och ska ge
`EXIT=1` med länktestets kryssrad. Generellt: när en lista eller ett villkor i
en hjälpfunktion får ett testfall ska varje element i listan och varje nivå i
rekursionen ha en egen rad i testet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-20 — test: överhoppningen av .git och node_modules prövas bara i roten, så "oavsett djup" kan försvagas utan att något test faller
**Vad gick fel:** `ARKITEKTUR.md` del 12 säger att `.git` och `node_modules`
"hoppas över, oavsett djup", och rättelsen av (FOT16) flyttade namnkontrollen
före typkontrollen i `gaIgenomProjekt`. Testfallet `(FOT16) genomgången följer
inga länkar` har ändå bara `.git` och `node_modules` direkt i den tillfälliga
katalogens rot. Mutationen `if (HOPPA_OVER.includes(post.name)) {` →
`if (katalog === '' && HOPPA_OVER.includes(post.name)) {` i
`tests/sidor.test.js`, körd i en kopia under scratchpad med
`node --test tests/sidor.test.js`, gav `ℹ fail 0` och `EXIT=0`. De andra
mutationerna i samma rättelse fälls: `if (false) {`,
`if (katalog === '' && post.isSymbolicLink()) {`, `['node_modules']`, `['.git']`
och `if (post.isDirectory() && HOPPA_OVER.includes(post.name)) {` gav alla
`EXIT=1` med kryssraden `✖ (FOT16) genomgången följer inga länkar`.
**Varför:** Rättelsen prövade djupet för länkkontrollen (`mal/inre`) men inte
för namnkontrollen, fast båda står i samma loop och spec-meningen om djup gäller
namnkontrollen. Det är samma form som posten 2026-11-18 om `renderPage`
("'utanför' har två sidor men prövades på den ena").
**Regel framåt:** Ett krav som gäller "oavsett djup" ska ha ett fall på djup
större än noll för varje kontroll kravet omfattar. Här ska testfallet också
skapa en riktig katalog `mal/node_modules` med en fil och en riktig katalog
`mal/.git` med en fil, och kräva att ingen av filerna står i `lasta`,
`binara` eller `lankar`. Mutationen ovan förs in i (FOT16):s mutationslista i
`ARKITEKTUR.md` och ska ge `EXIT=1` med kryssraden för testfallet.

### 2026-11-23 — dokumentation: grundspecen för del 13 använder paketnumren från före omnumreringen på ett trettiotal ställen
**Vad gick fel:** Återfall av posterna 2026-09-07 ("en byggarinstruktion i beslutsloggen pekar på writeQueue, som inte längre finns") och 2026-09-14 ("(S1):s mutation citerar ett uttryck som inte längre finns"). `PLAN.md` del 13 numrerade om paketen 2026-11-22 (gamla 7–32 blev 13–38), men avsnittet "## Del 13" i `ARKITEKTUR.md` hänvisar fortfarande till de gamla numren. Sökningen `awk 'NR>=20661 && NR<22396' ARKITEKTUR.md | grep -noE "(paket|spec|Paket|Spec) [0-9]+"` ger bland annat: rad 20665 "paket 3, 7, 11, 17, 20, 23 och 27" (ska vara 3, 9, 13, 17, 23, 26, 29 och 33); "spec 7" för "+ Lägg till annan" på rad 20702 och 21025 (ska vara 13); "spec 17" för procenten på rad 20764 och 21574 (ska vara 23, och spec 17 är nu kvittoskanningen); "paket 31" för slutgranskningen på rad 20907 (ska vara 37); "spec 23" för räknarens sidfot på rad 21061 (ska vara 29, och spec 23 är nu procenten); "paket 15" för installationen av Tesseract.js och CSP:n på rad 21049, 21090 (två gånger), 21096, 21098 (två gånger), 21101, 22080, 22105 och 22121 (ska vara 21, och paket 15 är nu lagringen av egna poster); "spec 11" för OCR på rad 21090, 22080, 22081, 22095, 22096, 22099, 22100, 22105, 22119 och 22338 (ska vara 17, och paket 11 är nu migreringen av `bills`); "paket 16" på rad 22124 (ska vara 22). Samtidigt påstår rad 21895–21896 att "paketnumren är `PLAN.md`:s numrering från 2026-11-22", vilket bara stämmer för tabellen över migreringsstegen. En byggare som slår upp "paket 15" för att installera Tesseract.js hamnar i paketet för egna poster.
**Varför:** Omnumreringen gjordes i `PLAN.md`, och arkitekten rättade bara de avsnitt som skrevs om efter 2026-11-22 (stegtabellen och räkningsavsnitten). Ingen sökning efter varje `paket N` och `spec N` kördes över hela del 13, fast `PLAN.md` själv har risken "varje hänvisning till ett paketnummer i del 13 ska använda de nya numren". Ett gammalt nummer ser exakt ut som ett nytt, så det syns inte vid genomläsning.
**Regel framåt:** När paketnumren i `PLAN.md` ändras ska `grep -noE "(paket|spec|Paket|Spec) [0-9]+((, [0-9]+)*( och [0-9]+)?)" <delens rader i ARKITEKTUR.md>` köras, och varje träff ska jämföras med paketets uppgift i `PLAN.md`: stämmer innehållet i meningen inte med paketets rubrik är numret fel. Utdatan före och efter rättningen klistras in. En mening som påstår vilken numrering filen använder ("paketnumren är `PLAN.md`:s numrering från …") får bara stå när sökningen har gett noll fel nummer.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — dokumentation: "Månadsnamnet står aldrig som en fast sträng i src/" bryts av koden som redan finns
**Vad gick fel:** Återfall av posten 2026-09-22 ("'Varje assert.throws … asserterar hela message' skrevs i samma runda som tolv assert.throws utan message"). Avsnittet "Engångsnotisen om räkningarna" i `ARKITEKTUR.md` del 13 slår fast "Månadsnamnet står aldrig som en fast sträng i `src/`.", men `grep -rn "november" src` ger fyra träffar: `src/core/dates.js:152` (`'november',` i listan som `monthName` läser) och `Senast uppdaterad: … november 2026.` i `src/web/cookies.html`, `src/web/tillganglighet.html` och `src/web/villkor.html`. Kravet går alltså inte att uppfylla bokstavligt, och bara mutationen som avsnittet föreskriver (platshållaren byts mot strängen `november`) visar vad som menas.
**Varför:** Meningen skrevs om rollen (notisens text får inte ha månaden hårdkodad) men formulerades om hela `src/`, och ingen sökning efter månadsnamnen kördes innan den skrevs.
**Regel framåt:** Ett "aldrig"- eller "varje"-krav i `ARKITEKTUR.md` skrivs om den roll det gäller och avgränsas till den fil eller funktion det gäller, här "funktionen som bygger notisens text tar månadsnamnet ur `monthName` och har inget månadsnamn som strängliteral". Innan kravet skrivs körs den sökning som skulle bryta det (`grep -rn "<ordet>" src`), och varje träff avgör om kravet ska avgränsas.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — process: grundspecen för del 13 tolkar om tre användarsvar utan att fråga
**Vad gick fel:** Användarens svar 2026-11-22 (andra omgången, punkt 2) lyder "Om en räkning stämmer exakt med en befintlig fast kostnad (namn, belopp, frekvens och förfallodag): koppla ihop dem." `ARKITEKTUR.md` del 13 ändrar det på två sätt utan att användaren tillfrågats. (1) Namnet jämförs "efter `trim()` och utan hänsyn till versaler", och "'exakt' i svaret läses som den regeln", med beslutsloggens markering "(nej)" och skälet "det var lydelsen i frågan användaren godkände". Frågan som den återges i samma avsnitt ("Om räkningarna i `bills` skulle kopplas vid exakt matchning och annars bli nya poster frågades") säger dock ingenting om versaler eller blanksteg. (2) Beslut 22 och punkt 1 under "Dagens rader i `bills`" kopplar en engångsräkning mot "en befintlig post", alltså varje rad i `month_items` med slaget `expense`, också en rörlig utgift i `other_variable`, medan svaret och `PLAN.md` paket 11 säger "befintlig fast kostnad". Dessutom slår mappningsreglerna ihop två budgettak som hamnar på samma nyckel till "ett tak med summan av beloppen", fast användaren skrev "inga belopp ändras" (svar 2, 2026-11-22) och fallet aldrig ställdes som fråga. Regeln behövs dessutom inte: `validateBudgetDraft` i `src/core/item.js` anropar `checkCategory`, så ett tak på en okänd nyckel kan inte skrivas genom API:t.
**Varför:** Svaren lästes för att kunna byggas, och där lydelsen var obekväm (versaler, engångsräkningar som inte är fasta, två tak på samma nyckel) valde arkitekten en läsning och skrev in den som beslut i stället för att ställa en fråga. Det är samma fel som posten 2026-10-10 ("två val på rapportvägen byggdes och låstes i test utan att ARKITEKTUR.md avgjort dem"), som beslutsloggen själv säger gäller också arkitekten.
**Regel framåt:** En läsning av ett användarsvar som lägger till, tar bort eller vidgar ett villkor (här versaler, "fast kostnad" till "post" och summering av belopp) skrivs som en öppen fråga under "Frågorna till användaren" och får inte stå i ett bindande avsnitt förrän användaren har svarat. Kontrollen är att jämföra varje substantiv och varje villkor i svaret ordagrant med specens regel, och för varje skillnad antingen citera var användaren godkände den eller ställa frågan. En regel för ett fall som inte kan uppstå (tak på en okänd nyckel) skrivs som "kan inte uppstå, eftersom …" med belägget, inte som en regel som ändrar belopp.

### 2026-11-23 — process: Klar när för paket 1, 2 och 7 i PLAN.md säger emot grundspecen eller sig själv, och PLAN.md uppdaterades inte
**Vad gick fel:** Klar när för paket 1 i `PLAN.md` kräver att "Teknikvalstabellen har raden för Tesseract.js med version, storlek och hur den levereras". Raden i "Teknikval (tillägg)" i `ARKITEKTUR.md` del 13 skriver medvetet varken version eller storlek ("skrivs in i den här raden innan `npm install` körs", bara gränsen 15 MB), med ett skäl i beslutsloggen. Klar när för paket 2 kräver att testet visar "att versionen är den nya". Beslutsloggen säger att det "uppfylls med inskickade teststeg … Projektledaren bör läsa om raden", men raden i `PLAN.md` är oförändrad. Klar när för paket 1 kräver också "Fatta besluten 1–10", och avsnittet "Besluten" har rubrikerna Beslut 1–8. Besluten 9 och 10 ur `PLAN.md` finns bara som delar av beslut 3 och av avsnittet om räkningen, och var vyn Inställningar, Kategorier ligger i appen är inte avgjort. Klar när för paket 7 har dessutom två former av samma text i samma cell: först "på formen 'Budgettaket för Gym togs bort. Övrigt behåller sitt tak på 1 500 kr.'" och sedan formen med tecknen `1`, U+00A0, `500,00`, U+00A0 och `kr`, som "ersätter beloppet i parentesen ovan".
**Varför:** Arkitekten avvek från planen av goda skäl och skrev avvikelsen i `ARKITEKTUR.md`, men den agent som äger `PLAN.md` fick ingen tillbakalämning, och svaret 2026-11-23 fördes in i paket 7 som ett tillägg i stället för som en omskrivning. Det är samma fel som posterna 2026-10-14 ("PLAN.md och del 9 ger olika besked om kontrasttalen") och 2026-10-14 ("rättningen av PLAN.md ändrade 'Klar när' för paket 3 men inte dess 'Uppgift'").
**Regel framåt:** När specen medvetet avviker från ett Klar när i `PLAN.md` lämnas paketet tillbaka till projektledaren innan det redovisas som klart, och Klar när skrivs om i samma omgång. En mening i `ARKITEKTUR.md` som säger "projektledaren bör läsa om raden" räknas som en öppen uppgift och stoppar paketet tills raden är omskriven. Ett tillägg som ersätter en text i en Klar när-cell skriver om cellen, aldrig "ersätter … ovan".

### 2026-11-23 — dokumentation: skälet för betalda förekomster när räkningen förfaller efter migreringsmånaden bygger på en läsning av bills.js som inte stämmer
**Vad gick fel:** Punkt 2 under "Dagens rader i `bills`" i `ARKITEKTUR.md` del 13 säger: "Är `m` senare än `M` har användaren redan markerat förekomsterna före `due_date` som betalda, eftersom `SQL_MOVE_BILL_FORWARD` i `src/server/bills.js` flyttade fram förfallodagen." Men `addBill` och `updateBill` i `src/server/bills.js` skriver `draft?.dueDate` både som `due_date` och som `anchor_date`, så en räkning som skapats med förfallodag i en senare månad har `m` senare än `M` utan att något har markerats som betalt. Dessutom hoppar `nextBillDueDate` i `src/core/bill.js` över förfallodatum när en räkning betalas sent (`const from = compareIsoDates(today, afterPaid) > 0 ? today : afterPaid;`), så de datum som ligger mellan den gamla och den nya förfallodagen har aldrig betalats. Regeln som följer av skälet skriver en rad i `bill_payments` med `paid_at` lika med stegets `now` för varje förekomst från `M` till månaden före `m`. Den kan därmed markera en förekomst som betald fast användaren aldrig betalat den.
**Varför:** Skälet härleddes ur en av de tre vägar som ändrar `due_date` (`markBillPaid`), inte ur de två andra (`addBill` och `updateBill`), och ingen av dem kördes. Underlaget säger själv "ingen körning".
**Regel framåt:** Ett skäl av formen "X har redan hänt, eftersom funktion F gör Y" ska föregås av en sökning efter varje skrivning av fältet (`grep -n "due_date\|dueDate" src/server/bills.js src/core/bill.js`), och skälet ska gälla för var och en. Gäller det inte alla vägar ska regeln skilja vägarna åt eller lämnas som en fråga till användaren. Ett testfall ska finnas för varje väg: en räkning skapad med förfallodag efter `M` och en räkning som har betalats sent.

### 2026-11-23 — test: loggtestet i del 13 prövar "inget belopp i serverloggen" med en enda stavning av beloppet
**Vad gick fel:** Återfall av posterna 2026-10-14 ("kaskadspärrens led 3 och (H9) går förbi med en annan stavning av samma sak") och 2026-11-18 ("(SEO12) ser bara og-taggar med property i gemener"). "Loggen över vad migreringen flyttade" i `ARKITEKTUR.md` del 13 kräver att serverloggen "nämner aldrig … ett belopp", men det obligatoriska testet kräver bara att loggraden inte innehåller "`formatSek` av något belopp i testdatan". Ett belopp kan stå i loggen som öretal (`150000`), som kronor utan decimaler (`1500`) eller som kronor med punkt (`1500.00`), och inget av dem fångas.
**Varför:** Spärren skrevs för den stavning gränssnittet använder, men kravet gäller rollen "ett belopp", inte en formatering.
**Regel framåt:** Ett test som ska garantera att ett värde inte läcker prövar varje stavning värdet kan ha: här öretalet, kronor som heltal, kronor med punkt och `formatSek`, för varje belopp i testdatan. Testdatan väljs så att inget belopp sammanfaller med ett radantal eller ett versionsnummer i loggraden. Mutationslistan ska ha en rad per stavning som skriver in beloppet i loggraden, och varje rad ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — dokumentation: tre meningar i del 13 åldrades i samma paket som skrev dem, och del 12 saknar hänvisning till upphävandet
**Vad gick fel:** Återfall av posterna 2026-09-04 ("Kvar i paket 3") och 2026-11-18 ("del 4:s sektionstabell anger fortfarande den gamla hero-rubriken"). (1) Beslutsloggen i `ARKITEKTUR.md` del 13 säger i presens att "de fall där räkningen hör till en passerad månad utan att kopplas lämnas öppna i stället för att arkitekten väljer", men samma avsnitt säger att fallen avgjordes 2026-11-23 (beslut 30 och 31). (2) Rubriken "## Del 13: … [användarens svar 2026-11-20 och 2026-11-22]" nämner inte svaren 2026-11-23, som avsnittet bygger på. (3) Raden "Räkningarnas vägar" i underlagstabellen anger "`/api/rakningar` och `/api/rakningar/<id>/betald`", men `src/server/api.js` har också `GET /api/rakningar/<dag>` samt `PUT` och `DELETE /api/rakningar/<id>` (grenen `segmentAfter(pathname, BILL_PATH_PREFIX)` med de tre metoderna), och det citerade ankaret `` fetch(`/api/rakningar/${TODAY}`) `` är just GET-vägen med datum. Beslut 12 i del 13 upphäver dessutom "Länken 'Räknare' utelämnas." i del 12, men raden i del 12 (`grep -n 'Länken "Räknare" utelämnas' ARKITEKTUR.md` ger rad 19045) står kvar i presens utan hänvisning till del 13.
**Varför:** Avsnittet skrevs i tre omgångar, och varje omgång lade till det nya utan att beslutsloggen, rubriken och underlaget lästes om mot det. Upphävandet av del 12 skrevs bara i den nya delen, och en allmän mening ersätter inte hänvisningen på den gamla raden.
**Regel framåt:** Efter varje omgång med användarsvar körs `grep -nE "lämnas öppna|väntar på|öppen|öppna" <delen>`, och rubrikens datumlista jämförs med avsnitten "Användarens beslut …". Varje mening i en tidigare del som en ny del upphäver får en hänvisning på samma rad ("upphävd av del 13, beslut 12") i samma ändring. En underlagsrad som räknar upp vägar ska bygga på sökningen `grep -n "req.method === " src/server/api.js` för vägens prefix, med varje metod uppräknad.

### 2026-11-23 — process: rättelsen av del 13 binder två läsningar av användarsvar som är öppna frågor, och kallar det den bokstavliga läsningen
**Vad gick fel:** Återfall av posten 2026-11-23 ("grundspecen för del 13 tolkar om tre användarsvar utan att fråga"). Användarens svar 2 (andra omgången, 2026-11-22) säger att en räkning som inte matchar blir en ny post "FRÅN OCH MED INNEVARANDE MÅNAD", och svar 2 (2026-11-23) att ingen förekomst "får försvinna". `ARKITEKTUR.md` del 13 lägger i beslut 22, under rubriken "Användarens beslut 2026-11-22, andra omgången (bindande)", till att "en återkommande räkning vars nästa förfallodag ligger i en senare månad räknas från den månaden". Punkt 1 och 2 under "Dagens rader i `bills`" binder samma sak (`from_month` lika med `m` och `F` lika med `m`) med två mutationer som ska ge `EXIT=1`: "`from_month` lika med `M` i stället för `m` …" och "en kopplad serie markeras som räkning från `M` i stället för från `m` …". För en kopplad räkning med `m` före `M` skapas inga förfallna förekomster, så de obetalda förfallodatumen före `M` försvinner. Båda valen är fråga 3 och 4 i "Frågorna till användaren 2026-11-23, fjärde omgången (öppna)", men inledningen till samma avsnitt säger att "specen bygger på den bokstavliga läsningen av svaren tills frågorna nedan är besvarade". Det stämmer för fråga 1, 2 och 5, men inte för fråga 3 och 4.
**Varför:** Rättelsen gick efter de tre villkor som förra posten räknade upp (versaler, engångsräkningar och summering av tak). Skälet "koden visar inte vilka förekomster som är betalda" ledde till ett nytt val som användaren inte har gjort. Valet skrevs in där rättelsen redan pågick, i det bindande avsnittet, i stället för att stå kvar bara som en fråga.
**Regel framåt:** När en fråga till användaren står som öppen ska den bindande texten för fallet säga "avgörs av fråga N", och inga mutationer får låsa ett svar. Annars ska den bindande texten följa svarets ordalydelse, och frågan ska då gälla om den ska ändras. En mening som säger att specen bygger på "den bokstavliga läsningen" kontrolleras fråga för fråga: citera för varje öppen fråga svarets ord och den regel som gäller under tiden, och kräv att de säger samma sak. Konkret ska beslut 22, punkt 1 och 2 under "Dagens rader i `bills`" och de två mutationerna ovan skrivas om så att fallen `m` senare än `M` och en kopplad räkning med `m` före `M` avgörs av fråga 3 och 4.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — dokumentation: matchningen av räkningar läser mallens version i M men räkningens förfallodag i m, så en räkning kan kopplas till en serie som inte finns i m och försvinna
**Vad gick fel:** Punkt 1 under "Dagens rader i `bills`" i `ARKITEKTUR.md` del 13 kopplar en återkommande räkning när det finns "exakt en mallserie … med en version som gäller i `M`", med samma namn, belopp och intervall, "och vars dragningsdatum i `m`, räknat med `nextDueDate` ur den versionens `start_date` och `interval`, är lika med `due_date`". Därefter får bara "versioner som gäller från `F` och senare" `is_bill = 1`, och efter rättelsen är `F` lika med `m` när `m` är senare än `M`. Regeln prövar inte att serien har en version i `m`. Om den fasta kostnaden slutar i `M` (`to_month` lika med `M`), till exempel en uppsagd prenumeration vars sista räkning förfaller nästa månad, matchar räkningen ändå. Ingen version får då `is_bill = 1`, och räkningen tas bort ur `bills` enligt punkt 3. Den finns alltså varken som räkning, som post eller som förekomst. Har serien en ny version från `m` med ett annat belopp kopplas räkningen också, fast beloppen inte stämmer i `m`. Det bindande historiktestet har inget sådant fall.
**Varför:** Villkoret "en version som gäller i `M`" skrevs när kopplingen alltid började i `M`. När rättelsen flyttade `F` till `m` lästes villkoret inte om mot den nya månaden.
**Regel framåt:** När ett villkor i en regel byter månad (här `F` från `M` till `m`) ska varje annat villkor i regeln som nämner en månad läsas om och anges för samma månad. För matchningen betyder det att kräva en version som gäller i `m` och jämföra den versionens namn, belopp, intervall och dragningsdatum. Historiktestet ska få två fall: en mall med `to_month` lika med `M` och en räkning med `m` lika med `M + 1`, samt en mall med en ny version från `m` med ett annat belopp. Ingen av dem ska kopplas, och för båda ska räkningen finnas som en ny post efter steget.

### 2026-11-23 — process: PLAN.md säger fortfarande "från och med innevarande månad" och att alla frågor är besvarade, fast paket 11 väntar på fjärde omgången
**Vad gick fel:** Återfall av posten 2026-11-23 ("Klar när för paket 1, 2 och 7 i PLAN.md säger emot grundspecen …"). Om de fem frågorna i fjärde omgången säger `ARKITEKTUR.md` del 13 att "Räkningssteget (paket 11) byggs inte förrän de är besvarade". Specen säger också att en återkommande räkning vars förfallodag ligger i en senare månad räknas från den månaden. `PLAN.md` säger annat. Klar när för paket 9 kräver att "en räkning som inte matchar blir en ny post från och med innevarande månad", och Klar när för paket 11 att den "blir en ny post (Övrig fast kostnad, eller Övrigt om den gäller en gång) från och med innevarande månad". Avsnittet "Öppna frågor till användaren" säger att alla frågor är besvarade, och `grep -c "fjärde omgången\|byggs inte förrän" PLAN.md` ger `0`. En byggare som följer `PLAN.md` kan alltså starta paket 11 och bygga mot ett Klar när som specen säger emot.
**Varför:** Rättelsen av Klar när gällde de tre paket som förra posten namngav (1, 2 och 7). De nya frågorna och det nya villkoret för paket 9 och 11 kom till i samma rättelse men fördes bara in i `ARKITEKTUR.md`.
**Regel framåt:** Varje gång `ARKITEKTUR.md` får en ny lista med öppna frågor, eller en mening om att ett paket inte byggs förrän något är avgjort, ska `PLAN.md` få samma sak i samma omgång: en rad under "Öppna frågor" per fråga, med det paket den spärrar, och en mening i det spärrade paketets Klar när. Kontrollen är `grep -n "byggs inte förrän\|(öppna)" ARKITEKTUR.md` mot delen, och varje träff ska ha en motsvarighet i `PLAN.md`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — dokumentation: del 13 citerar två gånger en text i PLAN.md paket 2 som inte längre finns, och "Projektledaren bör läsa om raden" står kvar
**Vad gick fel:** Återfall av två poster från 2026-11-23: "Klar när … PLAN.md uppdaterades inte", vars regel säger att "projektledaren bör läsa om raden" räknas som en öppen uppgift, och "tre meningar i del 13 åldrades". Projektledaren skrev om Klar när för paket 2 i `PLAN.md`, och `grep -c "versionen är den nya" PLAN.md` ger nu `0`. Ändå lyder regel 7 under "Migreringarna" i `ARKITEKTUR.md` fortfarande "Kravet i `PLAN.md` paket 2 'att versionen är den nya' uppfylls av de inskickade stegen". Beslutsloggen har också kvar "`PLAN.md` paket 2 'att versionen är den nya' uppfylls med inskickade teststeg … Projektledaren bör läsa om raden." i presens.
**Varför:** Raden i `PLAN.md` ändrades, men ingen sökte efter citatet av den i `ARKITEKTUR.md`. Det är samma fel som när ett namn byts i koden och de gamla förekomsterna i dokumentet står kvar (2026-09-07, `writeQueue`).
**Regel framåt:** När en text i `PLAN.md` skrivs om ska den gamla textens ord sökas i `ARKITEKTUR.md` med `grep -n "<citerade ord>" ARKITEKTUR.md`, och varje träff skrivs om i dåtid eller stryks. En mening som ber en annan agent göra något ("bör läsa om") stryks när det är gjort och ersätts med det som gjordes, skrivet i dåtid.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — test: historiktestet för räkningssteget prövar bara tre av matchningens villkor och kräver ett fall som inte går att skapa med en månadsräkning
**Vad gick fel:** "Bindande test: historiken är oförändrad" i `ARKITEKTUR.md` del 13 har tre fall där en mall nästan stämmer: namnet med ett blanksteg sist, namnet med en annan versal och en kategori av typen `variable`. Det saknar fall där bara beloppet, bara intervallet eller bara dragningsdatumet skiljer sig, och mutationslistan saknar mutationer som tar bort de jämförelserna. En mutation som tar bort jämförelsen av `amount_ore` skulle därför passera det föreskrivna testet, fast Klar när för paket 11 i `PLAN.md` kräver "en mutation per matchningsfält". Testet kräver också "en återkommande som har betalats sent med `markBillPaid` så att ett förfallodatum hoppades över och `due_date` hamnade två månader efter `M`", utan att ange intervallet. Med en månadsräkning går det fallet inte att skapa när betalningen sker i `M`. En körning av `nextBillDueDate` för månadsräkningar med förfallodag i september till november, betalda sent någon gång 2026-11-01 till 2026-11-30, gav som senast `2026-12-15`, alltså `M + 1`. Med en kvartalsräkning går det: `{ interval: 'quarterly', dueDate: '2026-07-10', anchorDate: '2026-04-10' }` betald `2026-11-20` gav `2027-01-10`.
**Varför:** Fallen i testet skrevs för de villkor som rättelsen ändrade (versaler, blanksteg och kategorityp), inte för varje villkor i matchningsregeln. Fallet med sen betalning härleddes ur hur `nextBillDueDate` fungerar, utan att det kördes.
**Regel framåt:** Ett bindande test för en matchningsregel ska ha ett fall per villkor i regeln där bara det villkoret inte stämmer, och en mutation per villkor. För räkningssteget betyder det fall där bara beloppet, bara intervallet eller bara dragningsdatumet skiljer sig. Ett testfall som ska skapas genom att köra befintlig kod ska ha sina indata utskrivna (intervall, `anchor_date`, `due_date` och `today`) och ska ha körts, med utfallet inklistrat, innan det skrivs in som bindande.

### 2026-11-23 — dokumentation: två nya meningar i del 13 bär ett antal före en uppräkning eller blir falska när paket 2 är byggt
**Vad gick fel:** Återfall av posterna 2026-09-12 och 2026-09-22 ("Raden har tre celler:"). Det nya stycket "Vad koden visar om förfallodagen" i `ARKITEKTUR.md` del 13 inleder sin lista med "`due_date` skrivs på tre vägar:". Antalet stämmer i dag, men formsökningen från posten 2026-09-22 hittar meningen när den körs över del 13. Regel 9 under "Migreringarna" slutar dessutom med "Paket 2 bygger formen med `context`, eftersom mekanismen inte är byggd än", en mening som blir falsk när paket 2 är klart. Det är samma sorts mening som posten 2026-10-11 ("finns inte förrän …") förbjuder.
**Varför:** Sökningarna efter antal och efter åldrade markörer kördes inte över de stycken som skrevs i rättelsen.
**Regel framåt:** Efter varje rättelse av en del ska formsökningen och sökningen efter åldrade markörer, utökad med `inte är byggd|byggd än|ännu`, köras över hela delen, och utdatan klistras in. Skriv "`due_date` skrivs på dessa vägar:" och "Paket 2 bygger formen med `context`.", utan tal och utan skäl som åldras.

### 2026-11-23 — process: tabellen "Vad som händer med dagens data" svarar fortfarande på fråga 3 och 4 och utesluter alternativ (c)
**Vad gick fel:** Återfall av posten 2026-11-23 ("rättelsen av del 13 binder två läsningar av användarsvar som är öppna frågor"). Rättelsen skrev om punkt 1 och 2 under "Dagens rader i `bills`" till "avgörs av fråga 3" och "avgörs av fråga 4", men tabellen "Vad som händer med dagens data" i `ARKITEKTUR.md` del 13 svarar fortfarande på frågorna. Raden `templates` säger att en kopplad serie "är räkning från månaden `F` (`m` om räkningens förfallodag ligger i `M` eller senare, annars `M`" och att nya serier får "`from_month` lika med `M` eller, när räkningens förfallodag ligger i en senare månad `m`, lika med `m`". Det är alternativ (a) i fråga 3. Raden `bills` säger utan villkor att "En återkommande räkning med förfallodag före `M` blir en ny serie från `M` och en förfallen förekomst per obetalt förfallodatum", vilket också gäller en kopplad räkning och därmed svarar på fråga 4 (och säger emot punkt 1). Raden `bill_payments` ("inga andra rader") och den fetstilta meningen "**Ingen rad i `bill_payments` skrivs för en förekomst som koden inte visar är betald**" under "Vad koden visar om förfallodagen" utesluter alternativ (c) i fråga 3, där förekomsten i `M` visas som betald, eftersom status Betald är en rad i `bill_payments`. Beslutsloggen säger samtidigt att mutationen som "uteslöt alternativ (c)" är struken, med skälet "en öppen fråga får inte ha en bindande regel som svarar på den".
**Varför:** Rättelsen gick efter de ställen och mutationer som förra posten räknade upp (beslut 22, punkt 1 och 2, två mutationer), inte efter regeln. Ingen sökning gjordes efter andra meningar som säger vad som händer med `F`, `from_month` och `bill_payments`, så sammanfattningstabellen längre ned i samma del lästes inte om.
**Regel framåt:** När en fråga till användaren öppnas ska varje mening i delen som rör fallet sökas upp och skrivas om, inte bara de ställen en lärdom namnger. Konkret körs `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -nwE "F|from_month|bill_payments|förfallen förekomst|senare månad"`, och varje träff läses mot frågans alternativ. En mening som utesluter ett av alternativen (som "ingen rad skrivs" mot alternativ (c)) skrivs om till "avgörs av fråga N", också när den är fetstilt eller står i en sammanfattningstabell. Utdatan före och efter klistras in i redovisningen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — process: fråga 3 i PLAN.md beskriver alternativ (a) som specens nuvarande regel, medan ARKITEKTUR.md säger att specen saknar regel
**Vad gick fel:** Återfall av posterna 2026-11-23 ("Klar när för paket 1, 2 och 7 i PLAN.md säger emot grundspecen …") och 2026-11-23 ("PLAN.md säger fortfarande 'från och med innevarande månad' …"). Fråga 3 under "Öppna frågor till användaren (fjärde omgången, 2026-11-23)" i `PLAN.md` lyder "När nästa förfallodag ligger i en senare månad börjar den nya posten i dag i den månaden och räknas inte i innevarande månad. Är det rätt, eller …". `ARKITEKTUR.md` del 13 säger om samma fall att "för dem har specen ingen regel under tiden" och ställer frågan som tre likvärdiga alternativ, (a), (b) och (c). Användaren får alltså två olika versioner av samma fråga, och i `PLAN.md`:s version är ett av svaren redan förvalt som "rätt". Fråga 4 i `ARKITEKTUR.md` har samma form i mildare grad: "Specen markerar i dag bara den fasta kostnaden som räkning från innevarande månad, och de obetalda förfallodagarna före den visas inte", medan punkt 1 säger att det "avgörs av fråga 4".
**Varför:** Projektledaren skrev en egen kortform av frågorna i stället för att hänvisa till dem, och kortformen skrevs efter den lydelse specen hade före rättelsen.
**Regel framåt:** En öppen fråga till användaren står på ett enda ställe. `PLAN.md` hänvisar till frågan i `ARKITEKTUR.md` och anger bara vilka paket den spärrar, eller citerar den ordagrant. En fråga får inte beskriva ett av alternativen som det som gäller "i dag" när specen säger att fallet saknar regel. Kontrollen är att lägga varje fråga i `PLAN.md` bredvid samma fråga i `ARKITEKTUR.md` och kräva samma alternativ, i samma ordning och utan förval.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — dokumentation: matchningen och delningen av mallversionen bortser från `overrides`, så en kopplad räkning kan ändra en summa eller försvinna
**Vad gick fel:** Punkt 1 under "Dagens rader i `bills`" i `ARKITEKTUR.md` del 13 jämför räkningen med versionen `V`:s `amount_ore` och dragningsdatum, och delar `V` i "en oförändrad version före `F` och en ny från `F`" när `V` börjar före `F`. "Följden för summorna" säger att "En kopplad räkning ändrar inget belopp". Men `overrides` är nycklad på versionens `id` (`template_id  TEXT NOT NULL REFERENCES templates(id)` i `src/server/db.js`, och `overrideByTemplateId.get(template.id)` i `readMonth` i `src/server/months.js`). Delningen ger den nya versionen ett nytt `id`, så ett ändrat belopp eller en hoppad månad som användaren satt på `V` för `F` eller senare gäller inte längre, och summan för den månaden ändras. Har `V` dessutom `skipped = 1` i `m` (`readMonth` gör då `continue`) kopplas räkningen ändå, men dess förekomst på `due_date` visas aldrig, och räkningen tas bort ur `bills`. Har `V` ett ändrat belopp i `m` kopplas räkningen fast beloppet i `m` inte stämmer. Varken matchningen, historiktestet eller kravet "Ingen räkning försvinner" nämner `overrides`, och kravets villkor (b) räknar förekomsten "med `nextDueDate` i testet", alltså utan `overrides`. Inget i testets uppsättning har en override, så felet kan inte fällas.
**Varför:** Regeln skrevs mot `templates` ensam. Påståendet att en kopplad räkning inte ändrar något belopp härleddes ur beslut 20 ("växeln ändrar inget belopp"), inte ur hur `readMonth` läser en månad, och ingen sökning efter de tabeller som pekar på `templates.id` gjordes innan delningen skrevs in.
**Regel framåt:** En regel som ändrar eller delar en rad ska föregås av en sökning efter varje tabell som pekar på radens `id` (`grep -n "REFERENCES templates" src/server/db.js`), och regeln ska säga vad som händer med varje sådan rad. En jämförelse av en posts belopp eller datum i en månad görs mot det `readMonth` visar den månaden, alltså med `overrides`. För räkningssteget betyder det att matchningen kräver att förekomsten i `m` varken är hoppad eller har ändrat belopp, och att delningen flyttar seriens `overrides` från och med `F` till den nya versionen (eller att delningen undviks). Historiktestet ska få en kopplad mall med en override i `M`, en med `skipped = 1` i `m` och en med ändrat belopp i `m`, och villkor (b) i "Ingen räkning försvinner" ska räkna med `readMonth`, inte med `nextDueDate`.

### 2026-11-23 — test: historiktestet saknar fall för fyra av matchningens villkor, däribland att mallen tillhör samma konto
**Vad gick fel:** Återfall av posten 2026-11-23 ("historiktestet för räkningssteget prövar bara tre av matchningens villkor"), vars regel kräver "ett fall per villkor i regeln där bara det villkoret inte stämmer, och en mutation per villkor". Rättelsen lade till fall för belopp, intervall och dragningsdatum, men punkt 1 under "Dagens rader i `bills`" i `ARKITEKTUR.md` del 13 har fler villkor som saknar både fall och mutation: mallserien ska höra till **samma konto**, det ska finnas **exakt en** kandidat ("Finns två eller fler kandidater kopplas inget"), en serie som **redan har kopplats** är ingen kandidat, och `V` ska ha **slaget `expense`**. Det första villkoret är en ägarkontroll: tas det bort kan en räkning kopplas till ett annat kontos fasta kostnad och tas bort ur `bills` utan att något test faller. Villkoret om slaget kan dessutom inte avgöra något efter kategoristeget, eftersom mappningen ger varje mall en kategori av sin egen typ, så ett fall där bara slaget skiljer sig går inte att skapa.
**Varför:** Rättelsen gick efter de tre fall som granskningen räknade upp, inte efter en uppräkning av villkoren i regeln.
**Regel framåt:** Räkna upp villkoren i en matchningsregel som en numrerad lista i specen, och ge testet ett fall och en mutation per nummer. Kontrollen är att antalet villkor och antalet fall är lika. Ett villkor som inget fall kan avgöra stryks ur regeln, eller så skrivs det ut varför det står kvar. Konkret ska historiktestet få en mall med samma värden hos ett annat konto (kopplas inte), två mallar som båda stämmer (ingen kopplas) och två räkningar som båda stämmer mot samma mall (bara den första kopplas). Mutationerna som tar bort vart och ett av villkoren ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — test: villkor (b) i "Ingen räkning försvinner" säger inte i vilka månader förekomsten räknas, så "exakt ett" kan bli falskt
**Vad gick fel:** Kravet "Ingen räkning försvinner" i `ARKITEKTUR.md` del 13 kräver "exakt ett" av (a), (b) och (c). Villkor (b) är "en mallversion med `is_bill = 1` … har en förekomst med datumet `due_date`, räknad med `nextDueDate` i testet". För en återkommande räkning med `m` före `M` utan matchning får den nya serien `start_date` lika med `anchor_date` och `from_month` lika med `M`. `nextDueDate` ur `start_date` för månaden `m` ger `due_date`, eftersom `due_date` ligger på rutnätet, och samtidigt uppfyller den förfallna förekomsten villkor (c). Läses (b) utan hänsyn till `from_month` blir båda sanna, och kravet "exakt ett" faller för en räkning som har förts över korrekt.
**Varför:** Villkoret skrevs med `nextDueDate`, som inte känner till versionens period, i stället för med den läsning av en månad som appen själv gör.
**Regel framåt:** Ett villkor av formen "har en förekomst" räknas med `readMonth` för månaden, eller skrivs med versionens period utskriven ("i en månad från och med versionens `from_month`"). Testfallet med en månadsräkning tre månader före `M` ska köras mot kravet innan det skrivs in som bindande.

### 2026-11-23 — process: "Vem som får notisen" avgör fråga 5 med ett bindande test och en mutation, utanför utkastet för spec 9
**Vad gick fel:** Återfall av posterna 2026-11-23 ("rättelsen av del 13 binder två läsningar av användarsvar som är öppna frågor") och 2026-11-23 ("tabellen 'Vad som händer med dagens data' svarar fortfarande på fråga 3 och 4"). Fråga 5 i fjärde omgången i `ARKITEKTUR.md` del 13 frågar utan förval om notisen om räkningarna ska visas "för varje konto som hade minst en räkning före migreringen, eller bara för konton där migreringen ändrade något i budgeten". Avsnittet "Engångsnotisen om räkningarna" står utanför "Underlag för spec 9" och avgör frågan: "**Vem som får notisen.** Varje konto som hade minst en rad i `bills` när räkningssteget kördes, oavsett vad som hände med raderna." Avsnittet föreskriver också ett testfall där "ett konto vars enda räkning kopplas och ett konto vars enda räkning är en betald engångsräkning före `M` får båda notisen", och kräver att "mutationen som utelämnar kontot med den kopplade räkningen ska ge `EXIT=1`". Den mutationen är exakt det andra alternativet i fråga 5. Samma svar står i raden `account_notices` i tabellen "Vad som händer med dagens data" ("för varje konto som hade minst en rad i `bills` när steget kördes") och i beslutsloggen ("Engångsnotisen om räkningarna visas för varje konto som hade minst en rad i `bills`"). Beslutsloggens punkt om tredje återlämningen säger att grundspecen nu "bara innehåller det användaren har sagt" och därför inte kan låsa ett svar på en öppen fråga.
**Varför:** Koordinatorns flytt till utkastet gällde reglerna för hur raderna i `bills` förs över (matchningen, punkt 1–6 och historiktestet). Notisen har ett eget avsnitt, som inte söktes igenom mot frågorna. Avsnittet hänvisar själv till fråga 5, och därför såg det ut som om frågan var omhändertagen, fast testet och mutationen under hänvisningen låser det ena svaret.
**Regel framåt:** När detaljregler flyttas till ett utkast för att en fråga är öppen ska varje fråga i listan sökas upp i hela delen, inte bara de avsnitt flytten gällde. För varje öppen fråga körs `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -n "fråga <N>"`. Varje träff utanför utkastet läses tillsammans med de testfall och mutationer som står i samma stycke. Ett testfall eller en mutation som skiljer frågans alternativ åt får bara stå i utkastet. Konkret ska "Vem som får notisen", raden `account_notices` och beslutsloggens punkt skrivas om till "avgörs av fråga 5", och testfallet och mutationen flyttas till "Underlag för spec 9".
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — process: de bindande principerna utesluter alternativ i fråga 2 och 3, och bara fråga 4 har ett förbehåll intill principen
**Vad gick fel:** Återfall av posterna 2026-11-23 ("rättelsen av del 13 binder två läsningar …") och 2026-11-23 ("tabellen … svarar fortfarande på fråga 3 och 4 och utesluter alternativ (c)"). I `ARKITEKTUR.md` del 13 utesluter tre bindande texter utanför "Underlag för spec 9" alternativ som fjärde omgången ställer utan förval:
(1) Fråga 3, alternativ (a): "Den börjar i månaden för nästa förfallodag och räknas inte i innevarande månad." Principen i "Dagens rader i `bills`: principerna (bindande)" säger utan förbehåll att räkningen "Annars blir … en ny post … från och med innevarande månad". Beslut 22 säger samma sak i fetstil, och raden `templates` i "Vad som händer med dagens data" säger att "återkommande räkningar som inte kopplas blir nya poster från och med innevarande månad". Principen om obetalda räkningar i samma lista slutar med "Om det första gäller också en räkning som kopplas till en fast kostnad är fråga 4", men principen om "från och med innevarande månad" har ingen motsvarande hänvisning till fråga 3. `PLAN.md` har förbehållet ("'Från och med innevarande månad' gäller bara inom det svaren säger" i Klar när för paket 9 och 11), medan `ARKITEKTUR.md` saknar det.
(2) Fråga 3, alternativ (b) och (c), för en engångsräkning. Fråga 3 räknar bland orsakerna upp att "räkningen skapades eller ändrades med en förfallodag i en senare månad", vilket gäller också en engångsräkning, och frågan säger inte att den bara gäller återkommande räkningar. Men beslut 20 säger att en räkning med frekvensen "en gång" "räknas som utgift i den månad den förfaller". "Lagringen" kräver dessutom att en `month_items`-rad med `is_bill = 1` har `month` lika med månaden i `occurred_on`, och att ett satt `original_due_on` är mindre än `occurred_on`. En engångsräkning som förfaller i `m` kan alltså inte bli en post som börjar i innevarande månad. Utkastet lägger den i `m`, alltså enligt alternativ (a).
(3) Fråga 2, alternativet "mot vilken utgift som helst". Serverloggens rad för räkningssteget, bindande ordagrant under "Loggen över vad migreringen flyttade", lyder "`<kopplade>` räkningar kopplades till en befintlig fast kostnad". Beslutsloggen säger att "Matchningen gäller en befintlig **fast kostnad** … och inte vilken post som helst". Med det alternativet blir loggraden osann för en engångsräkning som kopplas till en rörlig utgift.
**Varför:** Grundspecen behåller användarens ordalydelse, vilket regeln från 2026-11-23 tillåter. Men regeln kräver då att frågan gäller om ordalydelsen ska ändras, och fråga 3 och fråga 2 ställs i stället som likvärdiga alternativ. Förbehållet skrevs in vid den princip som förra granskningen namngav (fråga 4), inte vid de andra. Ingen prövade varje alternativ i varje fråga mot de bindande texterna, bara frågan mot de meningar som nämner den.
**Regel framåt:** Pröva varje alternativ i varje öppen fråga, ett i taget: anta att användaren väljer det, och läs varje bindande mening i delen som nämner fallet (principer, beslut, "Lagringen", tabellen "Vad som händer med dagens data" och texter som är bindande ordagrant). Varje mening som då blir osann eller omöjlig ska få hänvisningen "avgörs av fråga N" intill sig. Annars ska frågan skrivas om så att den gäller om den bindande texten ska ändras, eller avgränsas till de fall där alternativet är möjligt. Konkret ska principen och beslut 22 få "för en återkommande räkning vars nästa förfallodag ligger i en senare månad: fråga 3", fråga 3 ska säga att den gäller återkommande räkningar (för en engångsräkning avgör beslut 20 månaden), och loggraden ska skrivas utan "fast kostnad" eller få hänvisningen till fråga 2.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — process: fråga 3 i PLAN.md är en omskrivning med ett annat omfång och ett exempel som pekar mot ett svar, i stället för en hänvisning eller ett citat
**Vad gick fel:** Återfall av posten 2026-11-23 ("fråga 3 i PLAN.md beskriver alternativ (a) som specens nuvarande regel …"). Den postens regel säger att `PLAN.md` "hänvisar till frågan i `ARKITEKTUR.md` och anger bara vilka paket den spärrar, eller citerar den ordagrant". Fråga 3 under "Öppna frågor till användaren (fjärde omgången, 2026-11-23)" i `PLAN.md` gör ingetdera. Den är en egen omskrivning som skiljer sig från `ARKITEKTUR.md` på tre sätt. (1) Omfånget: `ARKITEKTUR.md` frågar vad som ska gälla "för den nya posten, eller för kopplingen till en fast kostnad", medan alla tre alternativen i `PLAN.md` börjar med "Den nya posten", så kopplingen faller bort. (2) Orsaken: `ARKITEKTUR.md` räknar upp tre orsaker och säger att appen inte kan skilja dem åt, medan `PLAN.md` ger ett enda exempel, "till exempel för att den redan är betald". Det är den orsak som talar för alternativ (c), "betald". (3) Alternativ (a) har förlorat "och räknas inte i innevarande månad". Avsnittet säger ändå att "Alternativen nedan står utan förval och i samma ordning som i `ARKITEKTUR.md`", och beslutsloggen i `ARKITEKTUR.md` säger att fråga 3 och 4 står "med samma alternativ i samma ordning som i `PLAN.md`".
**Varför:** Rättelsen jämförde alternativens bokstäver och ordning, inte deras lydelse och omfång. Kortformen behölls för att `PLAN.md` ska vara läsbar för sig själv, och då gled den isär från förlagan.
**Regel framåt:** En öppen fråga står i `PLAN.md` som en hänvisning med spärrade paket, eller som ett ordagrant citat. Kontrollen är mekanisk: ta ut frågans text ur båda filerna och jämför dem med `diff`. Utfallet ska vara tomt, eller så ska `PLAN.md` bara innehålla frågans nummer, rubrik och de paket den spärrar. Ett påstående om att två filer har "samma alternativ" ska ha den jämförelsen intill sig.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — process: kraven på spec 9 saknar testfallen för `overrides` och står inte i Klar när för paket 9
**Vad gick fel:** Återfall av posten 2026-09-07 ("rättningen … gjordes till hälften"). Posten 2026-11-23 om `overrides` kräver i sin regel tre saker: att matchningen jämför med `overrides`, att delningen flyttar seriens `overrides`, och att "Historiktestet ska få en kopplad mall med en override i `M`, en med `skipped = 1` i `m` och en med ändrat belopp i `m`". "Krav på spec 9 från granskningen 2026-11-23" i `ARKITEKTUR.md` del 13 har med de två första, men inte de tre testfallen. Fynd 4 och 5 fördes över med både testfall och mutation, så avsnittet ser fullständigt ut. Dessutom står kraven bara i `ARKITEKTUR.md`: `grep -n "Krav på spec 9\|Underlag för spec 9" PLAN.md` ger noll träffar. Klar när för paket 9 kräver inte att spec 9 "löser varje punkt, eller skriver ut varför den inte gäller", trots att `ARKITEKTUR.md` säger att detta ska göras "innan något i utkastet ovan blir bindande".
**Varför:** Kravlistan skrevs ur fynden i granskningens sammanfattning, inte ur varje posts "Regel framåt". Den lades i `ARKITEKTUR.md`, som arkitekten läser, men inte i det Klar när som granskaren av paket 9 prövar mot.
**Regel framåt:** När fynd förs över som krav på ett senare paket, ska varje mening i postens "Regel framåt" som börjar med "ska" bli en egen punkt i kravlistan, och antalet punkter jämförs med antalet sådana meningar. I samma ändring får paketets Klar när i `PLAN.md` meningen "Varje punkt under 'Krav på spec N från granskningen <datum>' i `ARKITEKTUR.md` är löst i specen, eller har ett utskrivet skäl till att den inte gäller." Konkret ska de tre historiktestfallen för `overrides` läggas till i kravlistan, och Klar när för paket 9 ska få meningen ovan.

### 2026-11-23 — dokumentation: del 13 pekar ut granskningens poster som "sist i LARDOMAR.md", vilket blir falskt vid nästa granskning
**Vad gick fel:** "Krav på spec 9 från granskningen 2026-11-23" i `ARKITEKTUR.md` del 13 hänvisar till "`LARDOMAR.md`, de fem posterna från 2026-11-23 sist i filen", och beslutsloggens punkt om tredje återlämningen till "de fem posterna 2026-11-23 sist i `LARDOMAR.md`". Granskaren måste skriva varje bekräftat fel sist i filen, så hänvisningen blev falsk när den här granskningen lade till sina poster. Dessutom har `LARDOMAR.md` flera poster från 2026-11-23 än fem, så "de fem posterna från 2026-11-23" pekar inte ut vilka poster som avses.
**Varför:** Posterna pekades ut efter sin plats i en fil som bara växer, i stället för med ett ankare som går att söka på. Det är samma grundorsak som radnummer som åldras (2026-11-17 och 2026-11-18).
**Regel framåt:** En hänvisning till poster i `LARDOMAR.md` skrivs med varje posts rubrik ordagrant, eller med en sträng som går att söka på i rubriken. Den skrivs aldrig med "sist i filen", "de senaste" eller ett antal per datum. Kontrollen är att söka på varje rubrik med `grep -c -F "<rubrik>" LARDOMAR.md` och kräva `1`.

### 2026-11-23 — dokumentation: beslut 40, 42 och 43 skrevs in i egna stycken, men tre allmänna regler i samma avsnitt säger fortfarande emot dem
**Vad gick fel:** Återfall av posterna 2026-09-07 ("rättningen … gjordes till
hälften") och 2026-08-23 ("två facit i samma fil ger olika svar"). Beslut 40 och
42 (en kopplad räknings obetalda datum i en hoppad månad blir en förfallen
förekomst i `M` med den fasta kostnadens kategori) har ett eget stycke, "Hoppad
månad (bindande, användarens beslut 40)", och ett eget test i `ARKITEKTUR.md`
del 13. Tre allmänna regler i "Räkningsflytten: regler och underlag för spec 9"
säger ändå emot dem utan undantag:
- punkt 5 (rad ~21820): "En förfallen förekomst av en återkommande räkning får
  `other_fixed`", medan beslut 42 kräver den fasta kostnadens kategori;
- "Förfallen förekomst i migreringen" (rad ~22030–22037): en sådan rad skapas
  "bara av räkningssteget (punkt 2 ovan)", och "För en kopplad räkning skapas
  ingen sådan rad", medan beslut 40 skapar just en sådan rad för en kopplad
  räkning;
- skälet i punkt 1 (rad ~21734): "varje obetalt förfallodatum från `due_date`
  fram till `M` är en förekomst av `V`", vilket inte gäller en hoppad månad.

Raden `bills` i tabellen "Vad som händer med dagens data" (rad ~22769) säger
dessutom att räkningssteget skriver om `name` till NFC "på varje rad", medan
raderna `templates` och `month_items` och regeln under "Befintliga namn skrivs
om till NFC" har undantaget för namn som NFC gör längre än 60 tecken. En byggare
som följer punkt 5 bygger fel kategori. Mutationen "den förfallna förekomsten
får kategorin `other_fixed`" i testet för hoppad månad fäller det, men två
bindande regler ger då olika svar på samma fråga.
**Varför:** Svaren från femte och sjätte omgången fördes in som nya stycken,
tester och undantag i de meningar som räknar upp utfallen. De allmänna reglerna
skrevs när en förfallen förekomst bara kunde komma från en räkning utan
matchning, och de lästes inte om. Ingen sökning gjordes efter "förfallen
förekomst" och `other_fixed` i avsnittet.
**Regel framåt:** När ett beslut skapar ett undantag från en regel ska regelns
nyckelord sökas i hela delen i samma ändring, här
`grep -n "förfallen förekomst\|other_fixed\|skapas ingen\|på varje rad" <delen>`.
Varje träff som anger regeln utan undantag skrivs om till "utom …
(beslut N)" eller får en hänvisning till undantagets stycke. Konkret ska spec 9
(paket 9) skriva om punkt 5, skälet i punkt 1, "Förfallen förekomst i
migreringen" och raden `bills` efter beslut 40, 42 och 43 innan något av dem
byggs.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — test: villkor (c) i "Ingen räkning försvinner" jämför namnet exakt, men räkningssteget skriver om namnet till NFC först
**Vad gick fel:** Villkor (c) i "Test: ingen räkning försvinner" i `ARKITEKTUR.md`
del 13 kräver en rad i `month_items` med "räkningens `name`". Villkor (b)
jämför med `sameBillName`. Räkningssteget skriver först om `name` i `bills`
till NFC (beslut 43), och varje ny post och förfallen förekomst sparas i NFC
(beslut 39). För en räkning vars namn har ett kombinerande tecken (testdatan i
samma paket har `'A'` + U+030A) är (c) därför falskt, både mot namnet före
steget och, om testet läser `bills` före steget, mot det sparade. Kravet "exakt
ett" faller då för en räkning som har förts över korrekt. Klar när för paket 11
i `PLAN.md` har samma krav: "varje räkning finns kvar med samma namn".
**Varför:** Villkoret skrevs före beslut 39 och 43, och det lästes inte om när
namnen började skrivas om av samma steg som testet prövar.
**Regel framåt:** En jämförelse av ett värde som steget självt normaliserar
görs efter samma normalisering, här med `name.normalize('NFC')` eller
`sameBillName`. Spec 9 skriver om villkor (c) och Klar när för paket 11 efter
det. Testdatan för "Ingen räkning försvinner" ska ha minst en räkning med ett
kombinerande tecken i namnet som blir en ny engångspost.

### 2026-11-23 — test: trådnivåkörningens fall (e) kör om steg 3 vid omläsningen och kan därför inte se en rullad transaktion
**Vad gick fel:** Klar när för paket 2 i `PLAN.md` kräver en inklistrad körning mot PostgreSQL på trådnivå, och punkt 5 i "Tillägg för paket 2" i `ARKITEKTUR.md` kräver att den kör fall (e). Byggarens skript `prov.mjs` i scratchpad-katalogen `pgwire` läser utfallet av (e) genom att öppna databasen igen med `steps: [s3]`, alltså med samma steg 3 som skapar `prov_tre` och skriver raden `r3`. Har steg 3 rullats tillbaka körs det därför om och skapar själv det som fallet letar efter. Mutationen "alla steg i en och samma transaktion" (provlistans mutation för (e)), körd i en kopia av trädet under scratchpad, gav `tests/db-migrations.test.js` `ℹ fail 1` med `✖ (e) ett steg som kastar rullas tillbaka …`, men `prov.mjs` mot samma kopia gav `(e) …: OK` och `EXIT=0`. Med omläsningen bytt mot ett steg 3 som kastar om det anropas (samma konstruktion som `inteIgen` i testfilen) gav skriptet `OK` mot projektets kod och `FEL Databasen kunde inte öppnas.` mot mutationen. Koden är alltså rätt över trådprotokollet, men den inklistrade körningen visar det inte.
**Varför:** Testfilens (e) fick en kommentar om just den fällan ("ett nytt körande av steget skulle själv skapa det som provet letar efter"), men trådnivåskriptet skrevs som en avskrift av fallen och inte av fallens konstruktion. Ingen mutation kördes mot skriptet, så ingen märkte att det var svagare än testet det skulle motsvara.
**Regel framåt:** En körning som ska visa samma sak som ett testfall på en annan väg (trådnivå, annan motor) ska byggas av samma konstruktion som testfallet, inte bara ha samma rubrik, och minst en av provlistans mutationer per fall ska köras mot den med kryssraden eller `FEL`-raden inklistrad. Ett fall som läser ett resultat efter ett avbrott får aldrig läsa det genom att köra samma steg igen: använd ett steg som kastar om det anropas.

### 2026-11-23 — test: catch-grenen i migrate skyddas av inget test och avgör bara ett fall, ett up som kastar ett DatabaseError
**Vad gick fel:** `try { … } catch (error) { throw new DatabaseError(DATABASE_MESSAGES.openFailed, { cause: error }); }` runt stegets transaktion i `migrate` (`src/server/db.js`) kan bytas mot `try { … } finally {}` utan att något test faller: `tests/db-migrations.test.js` gav `ℹ fail 0` och `EXIT=0` i en kopia under scratchpad. Ett vanligt fel från `up` slås ändå in som `openFailed` av `catch` i `openDatabase`. Skillnaden finns bara när `up` kastar ett `DatabaseError`: med koden gav ett steg som kastar `new DatabaseError(DATABASE_MESSAGES.constraintFailed)` meddelandet `Databasen kunde inte öppnas. Kontakta den som driftar appen.` med orsaken `Uppgifterna kunde inte sparas: något värde är ogiltigt.`, och med mutationen gav det `Uppgifterna kunde inte sparas: något värde är ogiltigt.` utan orsak. Specen kräver för "ett `up` kastar" att `openDatabase` kastar `openFailed` med det ursprungliga felet i `cause`.
**Varför:** Provet (e) kastar ett vanligt `Error`, och för det ger två lager samma utfall. Det enda indata där grenen gör skillnad, ett `DatabaseError` från ett steg, fanns inte i provlistan, och mutationslistan räknade inte upp grenen.
**Regel framåt:** När ett fel slås in på två ställen (en inre `catch` och en yttre som släpper igenom en viss feltyp) ska testet ha ett fall med just den feltyp den yttre släpper igenom. Här: ett steg vars `up` kastar `new DatabaseError(DATABASE_MESSAGES.constraintFailed)` ska ge `openFailed` med det felet i `cause`, och mutationen som tar bort den inre `catch` ska ge `EXIT=1`. Läggs fallet till i provlistan i `ARKITEKTUR.md` först.

### 2026-11-23 — dokumentation: "Dagens migrate skriver över ett högre versionsnummer" står kvar i presens efter paket 2
**Vad gick fel:** Skälet under regeln om migreringar i "Besluten" i `ARKITEKTUR.md` del 13 lyder "Dagens `migrate` skriver över ett högre versionsnummer med 2, vilket efter del 13 skulle få en äldre kod att tro att den kan läsa en nyare databas." Efter paket 2 gör `migrate` inte det: en databas med version 5 gav `openFailed` med orsaken `databasen har schemaversion 5, koden känner högst 2`, och `node src/server/server.js` mot en sådan PGlite-katalog i scratchpad avslutades med `EXIT=1` och skrev `Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.` Underlagstabellen med samma påstående har rubriken "läst 2026-11-22" och är därför daterad, men meningen i "Besluten" saknar datum.
**Varför:** Arkitektens tillägg för paket 2 skrevs som ett nytt avsnitt, och ingen sökning gjordes efter meningar i delen som beskrev den kod paketet ändrade. Ordet "Dagens" fångas inte av sökningen `grep -n "I dagens"` som posten 2026-09-07 föreskriver.
**Regel framåt:** När ett paket ändrar en funktion ska funktionsnamnet sökas i hela delen (`awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -n "<namn>"`), och varje mening i presens om hur funktionen beter sig ska skrivas om i dåtid med paketnumret ("fram till paket 2 skrev `migrate` över …"). Sökningen efter åldrade markörer utökas med `[Dd]agens`.

### 2026-11-23 — dokumentation: spec delsteg 1 kräver startmånad och `today` i paket 5 men räknar inte upp de befintliga tester som då går sönder
**Vad gick fel:** "Servern (paket 5 och 7)" i `ARKITEKTUR.md` del 13, spec delsteg 1, låter `readMonth` kasta `MONTH_MESSAGES.countingStartMissing` när kontot saknar rad i `goal_counting_start`, och gör alternativet `today` i `register` obligatoriskt ("krävs"). Men fem testfiler skapar konton direkt med `INSERT INTO users` utan någon sådan rad (`tests/helpers/sql.js` rad 36, `tests/months.test.js` rad 31, `tests/report-api.test.js` rad 312, `tests/goals.test.js` rad 18–19 och `tests/bills.test.js` rad 19–20), och `tests/auth.test.js` anropar `register(db, { …, now: NU })` utan `today` på rad 51, 138, 141, 150, 159 och 160. Avsnittet "Befintliga tester som ändras i paket 5" nämner ingen av dem, och Klar när för paket 5 i `PLAN.md` säger att befintliga tester "ändras bara enligt" det avsnittet. Specen säger inte heller vad `register` gör när `today` saknas, eller vilken startmånad testernas konton ska ha, fast den avgör om insättningar räknas i testernas månader.
**Varför:** Listan över ändrade tester skrevs utifrån vad som ändras i *svaren* (nycklar, `goalId`, nya namn), inte utifrån vilka nya *förutsättningar* koden kräver. En sökning efter de vägar som skapar ett konto utan att gå genom `register` (`grep -rn "INSERT INTO users" tests`) och efter varje anrop av en funktion vars signatur ändras (`grep -rn "register(" tests`) gjordes inte.
**Regel framåt:** När en spec gör ett nytt fält, en ny rad eller ett nytt argument obligatoriskt ska arkitekten söka efter varje ställe i `tests/` som skapar samma sak utan det (`grep -rn "INSERT INTO <tabell>" tests` och `grep -rn "<funktion>(" tests`) och föra in varje träff under "Befintliga tester som ändras", med det värde testet ska få (här: startmånaden för konton som skapas direkt, till exempel i `tests/helpers/sql.js`, och `today` i varje `register`-anrop). Specen ska också ange spärren när det obligatoriska argumentet saknas, med feltyp och text.

### 2026-11-23 — test: kravlistan i spec delsteg 1 saknar direkta testpunkter för fyra exporter som Klar när för paket 7 och 8 kräver
**Vad gick fel:** Klar när för paket 7 och 8 i `PLAN.md` kräver att `checkMoveTarget`, `budgetRemovedText`, `CATEGORY_ICON_LABELS` och `CATEGORY_COLOR_LABELS` har "direkta testfall i `tests/category.test.js`", och att paketet annars lämnas till arkitekten. Kravlistan i `ARKITEKTUR.md` del 13, spec delsteg 1, har bara (KM1)–(KM19) för `tests/category.test.js`, alla för paket 4. De fyra exporterna prövas bara genom API:t ((KI5), (KI8)) och gränssnittet ((KV8)), spärren B1 i `budgetRemovedText` står inte i någon punkt, och (KM10) kräver en rad för V1 också för `checkMoveTarget`, som inte finns förrän paket 7. Paket 7 och 8 kommer alltså att stoppas på en lucka som går att se redan nu.
**Varför:** Kravlistan delades upp per testfil och paket, och testpunkterna för `tests/category.test.js` skrevs bara för det paket som skapar filen. Ingen jämförde varje Klar när i `PLAN.md` med kravlistan, fast Klar när för paket 3 kräver "Kravlista med mutationer för paket 4–8".
**Regel framåt:** När en spec skriver kravlistan för flera paket ska varje export i gränssnittsblocket ha minst en testpunkt i modulens egen testfil, i det paket som bygger exporten, och varje spärr i spärrtabellen ska stå i en punkt i det paket där funktionen finns. Kontrollen är mekanisk: för varje export i gränssnittsblocket, sök efter dess namn i kravlistans rader för modulens testfil, och för varje Klar när i `PLAN.md` som nämner en testfil, sök efter testfilens punkter. En träff som saknas läggs till innan specen lämnas.

### 2026-11-23 — arkitektur: spec delsteg 1 skapar ett importvarv mellan category.js och item.js, fast samma spec flyttar SQL-konstanter för att undvika ett
**Vad gick fel:** Gränssnittet för `src/core/category.js` i `ARKITEKTUR.md` del 13, spec delsteg 1, låter modulen importera `ITEM_KINDS` från `./item.js`, och "Ändringar i befintliga moduler i `src/core/` (paket 5)" låter `src/core/item.js` anropa `checkItemCategory` och `checkBudgetCategory` från `./category.js`. Från paket 5 importerar de två modulerna alltså varandra. Samma spec flyttar `DATE_CHECK` och `MONTH_CHECK` till `src/server/sql-checks.js` med skälet att "en import från `db.js` till stegfilen och tillbaka vore ett importvarv", och beslutsloggen säger inget om varvet i `src/core/`. Ett ES-modulvarv fungerar bara så länge ingen av modulerna använder den andras bindningar på toppnivå: laddas `item.js` först och läser `category.js` `ITEM_KINDS` när modulen utvärderas, kastar den `ReferenceError`.
**Varför:** Importerna valdes per modul ("varifrån kommer `ITEM_KINDS`"), och ingen ritade upp beroendena mellan modulerna efter paket 5. Regeln om importvarv skrevs för det fall som syntes, i `src/server/`.
**Regel framåt:** När en spec lägger till en import mellan två moduler ska den andra riktningen sökas upp (`grep -n "from './<modul>.js'" src/core/*.js`), och ett varv antingen tas bort eller skrivas ut som ett beslut med det villkor som gör det säkert. Här räcker det att `category.js` inte importerar från `item.js`: slagen finns redan som värdena i `KIND_BY_CATEGORY_TYPE`, och att de är lika med `ITEM_KINDS` kan prövas i ett test.

### 2026-11-23 — dokumentation: bekräftelsen vid borttagning i spec delsteg 1 räknar inte upp taken, som grundspecen kräver, och säger att alla tak följer med
**Vad gick fel:** Återfall av posten 2026-08-23 ("två facit i samma fil ger olika svar för samma belopp"). Grundspecen i `ARKITEKTUR.md` del 13 säger under "Budgettaken när en egen kategori tas bort" att "Bekräftelsen räknar upp vad som kommer att hända: hur många poster som flyttas och vart, och vilka tak som flyttas eller tas bort", och att bekräftelsen räknar upp konflikterna i andra månader än innevarande. Spec delsteg 1, som enligt sin inledning inte säger emot grundspecen "utom där det står 'preciserar beslut N'", har i stället den fasta texten `<antal tak> följer med. Har den kategori du väljer redan ett tak samma månad behåller den sitt tak, och taket för <kategori> tas bort.` Texten räknar inte upp några tak, den saknar markeringen "preciserar", och `<antal tak> följer med` räknar också de tak som kommer att tas bort. Filen ger alltså två svar på vad bekräftelsen ska innehålla.
**Varför:** Texten skrevs för att kunna stå fast innan målet är valt, eftersom målet väljs i samma dialog. Avvikelsen från grundspecen var alltså avsiktlig men skrevs inte som en precisering, och ingen läste meningen i grundspecen mot den nya texten.
**Regel framåt:** När en delspec skriver en text som grundspecen beskriver ("räknar upp X och Y") ska varje led i grundspecens beskrivning gå att peka ut i den nya texten, eller avvikelsen skrivas som "preciserar <avsnitt>" med skäl. Kontrollen är att söka efter grundspecens hänvisningar (`grep -n "Texterna skrivs i spec\|står ordagrant i spec" ARKITEKTUR.md`) och för varje träff kräva att delspecen uppfyller den. Här ska bekräftelsen antingen räknas om när målet byts i dialogen (i vilka månader taket flyttas och i vilka det tas bort), eller grundspecens krav skrivas om inom ramen för användarens beslut 26.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-23 — dokumentation: grundspecen skickar två frågor vidare till spec 3, och spec delsteg 1 besvarar dem inte eller skickar dem vidare
**Vad gick fel:** Grundspecen i `ARKITEKTUR.md` del 13 säger under "Sparmålen och kategorin Sparmål" att "+ Lägg till annan" i sektionen Sparmål gör en insättning och att "Hur det ser ut skrivs i spec 3". Beslut 3 säger att butiksminnen som pekar på en borttagen kategori "pekas om till målet" i samma transaktion. Spec delsteg 1 (spec 3) nämner inget av dem: avsnittet från rubriken "Spec delsteg 1" till "Uppgift för senare" ger noll träffar på `Lägg till annan` och `butiksminne`, och `removeCategory` i "Servern (paket 5 och 7)" har inget steg för butiksminnen. Båda hör till senare paket (kortvyn och kvittoskanningen), men ingen mening säger vilken spec som tar över dem, så grundspecens hänvisning pekar på ett avsnitt som inte innehåller det den lovar.
**Varför:** Spec delsteg 1 skrevs mot Klar när för paket 3 och mot sitt eget innehåll, inte mot varje mening i grundspecen som nämner spec 3.
**Regel framåt:** Innan en delspec lämnas ska `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -n "spec <N>"` köras, och varje träff ska antingen besvaras i delspecen eller skrivas om i grundspecen till den spec som tar över, med paketnumret. En funktion som en senare spec utökar (här `removeCategory` med butiksminnen) ska få en rad i delspecen som säger vilken spec som lägger till steget.

### 2026-11-24 — process: PLAN.md paket 13 gör "sektionen Sparmål" bindande, fast månadsvyn har sektioner per typ och ingen sektion som heter Sparmål
**Vad gick fel:** Projektledaren lade i rättelsen efter granskningen av paket 3 till i uppgiften för paket 13 i `PLAN.md` att "+ Lägg till annan" "i sektionen Sparmål gör en insättning på ett sparmål och inte en ny post". Men grundspecen i `ARKITEKTUR.md` del 13 säger att "Typen styr vilken sektion" en post hamnar i. Sektionerna är alltså Inkomst, Fast kostnad, Rörlig utgift och Sparande, och Sparmål (`goals`) är en kategori inom sektionen Sparande. Läses "sektionen Sparmål" som sektionen Sparande gör knappen bara insättningar. Då går det inte att lägga till en post i Buffert, Pension & fonder eller Övrigt sparande med den, och det säger emot användarens beslut 14 att "+ Lägg till annan" i varje sektion återanvänder det befintliga formuläret. Meningen kommer ur grundspecen ("Sparmålen och kategorin Sparmål"), som har samma tvetydighet. Tillägget i `PLAN.md` gör den till en uppgift för spec 13 utan att avgöra den.
**Varför:** Hänvisningen flyttades ordagrant från grundspecen till planen när den riktades om till spec 13. Ingen läste ordet "sektion" mot hur grundspecen definierar sektionerna.
**Regel framåt:** När en mening flyttas eller citeras från grundspecen till `PLAN.md` ska varje substantiv som namnger en del av gränssnittet ("sektion", "kort", "vy") sökas upp i grundspecens definitioner. Finns det inte under det namnet ska meningen skrivas om till det som finns, här "Sparmål-kortet i sektionen Sparande" eller "sektionen Sparande", eller lämnas som en öppen fråga om den andra läsningen säger emot ett användarbeslut. För spec 13 betyder det att avgöra, och skriva in med användarens beslut 14 som ram, om knappen i sektionen Sparande erbjuder både en sparpost och en insättning.

### 2026-11-24 — dokumentation: avsnittet om testkonton säger att insertUser anropas i tre testfiler som bara importerar den
**Vad gick fel:** "Konton som testerna skapar med SQL" i spec delsteg 1 i `ARKITEKTUR.md` del 13 säger att "`insertUser` anropas av `tests/bill-api.test.js`, `tests/goal-api.test.js`, `tests/month-api.test.js`, `tests/report-api.test.js`, `tests/db.test.js` och `tests/db-migrations.test.js`". I `tests/goal-api.test.js`, `tests/month-api.test.js` och `tests/report-api.test.js` står `insertUser` bara på importraden: `grep -n "insertUser" tests/goal-api.test.js tests/month-api.test.js tests/report-api.test.js` ger rad 9, 9 och 12 och inget mer. Dessa filer skapar sina konton genom registreringsvägen och får därmed startmånaden ur dagens datum, inte `TEST_COUNTING_START`. I dag gör det ingen skillnad, eftersom ingen av dem gör en insättning och läser en månad. Men avsnittets regel ("Varje anrop av `insertUser` i … byts mot `insertAccount`") ger ingenting att byta i dem, och påståendet om varifrån testernas startmånad kommer stämmer inte för de tre filerna.
**Varför:** Sökningen gjordes på namnet `insertUser`, och varje fil med en träff räknades som en anropare utan att träffarna lästes.
**Regel framåt:** Ett påstående av formen "X anropas av filerna …" ska bygga på en sökning efter anropet (`grep -n "<namn>(" <filer>`), inte efter namnet, och varje träff ska läsas. Skapar en testfil sina konton genom en annan väg än den avsnittet beskriver ska vägen och den startmånad den ger stå i avsnittet. Här är det registreringsvägen med dagens datum, och därmed ska stå att ett test i de filerna som räknar insättningar måste ange sin startmånad.

### 2026-11-24 — kategori: isCategory och spärrarna R8 och R17 godtar ett namn som är undefined
**Vad gick fel:** `isValidTrimmedName` i `src/core/category.js` jämför `checkCategoryName(value).value === value`, men en underkänd sträng ger ett objekt utan `value`. Därför blir svaret `true` för `value === undefined`. Körda fall: `findCategory([{ key: 'electricity', type: 'fixed', name: undefined, icon: 'bolt', color: 'amber', standard: true, reserve: false, hidden: false }], 'electricity')` gav kategorin i stället för C2. `resolveCategories([{ key: 'electricity', name: undefined, icon: null, color: null, hidden: false }], [])` gick förbi R8 och gav `El` utan namn, med `name: undefined`. Samma sak gällde för en egen kategori med `name: undefined` förbi R17. Enligt fälttabellen för `Category` och raderna R8 och R17 ska namnet vara en trimmad sträng med 1–40 tecken. Inget testfall i (KM10) eller (KM11) har `name: undefined`. Fallen har `null`, `''`, `' El'`, 41 tecken och `42`.
**Varför:** Hjälpfunktionen återanvände valideringens svar som predikat genom en likhet. Likheten är sann också när båda sidor saknar värde, och det är just det värde som ett utelämnat eller felstavat fält ger. Testdatan prövade fel typer och fel strängar, men aldrig värdet `undefined` på en nyckel som finns.
**Regel framåt:** Ett predikat som bygger på en valideringsfunktion ska fråga efter felet och inte jämföra med värdet: `typeof value === 'string' && checkCategoryName(value).message === undefined && value.trim() === value`. Varje typvakt och varje spärr som prövar ett fält ska ha ett testfall där nyckeln finns och värdet är `undefined`, vid sidan av `null`. Här gäller det (KM11), R8 och R17. Mutationen "låt `isValidTrimmedName` jämföra med `===`" ska stå i kravlistan och ge `EXIT=1`.

### 2026-11-24 — kategori: en gles lista ger TypeError eller ignoreras tyst i stället för C2, R2 och R12
**Vad gick fel:** `checkCategoryList`, `checkSettings` och `checkCustom` i `src/core/category.js` går igenom listan med `forEach`, som hoppar över hål. Spärrtabellen prövar däremot `categories[i]` för varje index. Körda fall: `findCategory(new Array(1), 'x')` och `checkItemCategory('x', 'expense', [...standardlistan, ,])` gav `TypeError: Cannot read properties of undefined (reading 'key')` från `.find`. `resolveCategories(new Array(1), [])` gav samma `TypeError`. `nextFreeColor('fixed', new Array(1))` gav `'blue'` utan fel, och `resolveCategories([], new Array(1))` gav 26 kategorier utan fel. Spärrtabellen säger "Alla kastar `RangeError`".
**Varför:** `forEach` valdes för att få både element och index, och skillnaden mellan "varje index" och "varje befintligt element" prövades aldrig. Samma lista lästes sedan med `.find`, som besöker hålen, så spärren och användningen såg olika element.
**Regel framåt:** En spärr som ska gälla `lista[i]` för varje index går igenom listan med `for (let i = 0; i < lista.length; i += 1)`, aldrig med `forEach`, `filter` eller `some`. Varje spärr för listelement ska ha ett testfall med en gles lista (`new Array(1)` och `[giltig, , giltig]`) som kräver spärrens `RangeError` ordagrant.

### 2026-11-24 — test: (KM19) går förbi med en unicode-escape i importens specifier
**Vad gick fel:** Återfall av posterna 2026-09-07 (`saveEntries as X`), 2026-10-14 (kaskadspärrens stavningar) och 2026-11-18 (og-taggar med versaler). Testfallet (KM19) i `tests/category.test.js` letar efter `./item.js` som text. Två mutationer kördes var för sig i en kopia under scratchpad, med `node --test tests/category.test.js`. Raden `import './item.js';` gav `ℹ fail 0` och `EXIT=0`, och raden `import { ITEM_KINDS as K } from './item.js';` gav samma resultat. Båda laddar `src/core/item.js`, eftersom JavaScript avkodar escapes i en strängliteral innan den används som specifier. Det cirkulära beroendet som specen förbjuder går alltså in utan att testet faller.
**Varför:** Spärren skrevs och prövades med den stavning som modulen själv skulle ha använt. Den jämför källtexten och inte det specifier-värde som motorn läser.
**Regel framåt:** En textspärr mot importer ska avkoda varje strängliteral innan den jämför, till exempel med `JSON.parse('"' + rå + '"')` för dubbelfnuttade literaler och motsvarande för enkelfnuttade, eller avvisa `\` i varje specifier. Mutationslistan för (KM19) och för motsvarande spärrar i andra moduler i `src/core/` ska ha en rad per stavning: rak import, sidoeffektimport, import med escape och `export … from`. Varje rad ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-24 — test: den nya (KM19) ser bara moduler som laddas vid importen, och skyddet mot import( och node: i en funktion försvann
**Vad gick fel:** Rättelsen ersatte textkontrollen i (KM19) med en `resolve`-krok i `tests/category-imports.test.js`. Kroken ser bara de moduler som löses upp när `category.js` laddas. Den gamla kontrollen avvisade varje `import(` och varje `node:` i källtexten, men de två kraven föll bort i omskrivningen. Två mutationer kördes var för sig i en kopia under scratchpad, sist i `src/core/category.js`, med `node --test tests/category-imports.test.js tests/category.test.js`. `export async function zz() { return import('./item.js'); }` gav `ℹ fail 0` och `EXIT=0`, och `export async function zz() { return import('node:fs'); }` gav samma utfall. Båda bryter mot `CLAUDE.md` ("Filer i `src/core/` får bara importera från `src/core/`. Inga `node:`-moduler där"). Den andra går sönder i webbläsaren så fort funktionen anropas. Spärren fångar däremot importer med escape, sidoeffektimporter, `../core/item.js` och `./item.js?v=1`, som alla gav `EXIT=1`. Avsnittet om (KM19) i `ARKITEKTUR.md` nämner inte gränsen.
**Varför:** Omskrivningen gick efter fyndet (en stavning som textkontrollen missade) och bytte mekanism i stället för att lägga till en. Ingen jämförde vilka mutationer den gamla kontrollen fällde med vilka den nya fäller. Därför syntes det inte att den nya bara ser körningen vid laddning, och inte kod som körs senare.
**Regel framåt:** När en spärr ersätts ska varje mutation som den gamla spärren fällde köras mot den nya. Den nya får inte släppa igenom någon av dem, om inte förlusten står under "Det spärren inte fångar" med skäl. För (KM19) ska kroken kompletteras med en textkontroll som avvisar `import(`, `require(`, `getBuiltinModule` och `node:` i källtexten utan kommentarer. Mutationerna ovan förs in i (KM19):s mutationskolumn och ska ge `EXIT=1`.

### 2026-11-24 — test: kommentarborttagningen i (KM19) läser `//` i en regex-literal som en kommentar och döljer resten av raden
**Vad gick fel:** Återfall av posten 2026-10-14 ("kommentarborttagningen före kaskadspärren äter en regel eller ett attribut …"). `COMMENTS_OUTSIDE_STRINGS` i `tests/category-imports.test.js` hoppar över strängar och mallsträngar, men inte över regex-literaler. Raden `const r = /\//; export async function z() { return import("node:fs"); }` lades sist i `src/core/category.js` i en kopia under scratchpad. `node --test tests/category-imports.test.js` gav då `ℹ fail 0` och `EXIT=0`. Mönstret läser `//` i literalen `/\//` som början på en kommentar och tar bort resten av raden, också `import("node:fs")`. Strängar med `"/*"` och `"*/"`, en mallsträng med `/*` och en regex-literal med `"` fälls däremot, och alla tre gav `EXIT=1`. Gränsen står inte under "Det testerna inte kan pröva" i (KM19). Dessutom behövs borttagningen inte: källtexten i `category.js` har i dag ingen träff på något av de fem förbjudna mönstren, inte heller i kommentarerna (kontrollerat med `grep -nE` på den råa filen).
**Varför:** Kommentarborttagningen gjordes medveten om strängar, eftersom lärdomen 2026-10-14 nämnde strängar. En tredje sorts literal i JavaScript, där `/` och `"` betyder något annat, prövades inte. Steget lades till för att en kommentar ska få nämna orden, ett behov som ingen rad i filen har.
**Regel framåt:** En textspärr som bara ska hitta förbjudna ord kör mönstren mot den råa källtexten, om inte en befintlig kommentar kräver något annat. Kommentarer tas bort bara när en sådan kommentar finns, och då ska steget hoppa över strängar, mallsträngar och regex-literaler, eller avvisa `\/` i källtexten. Varje steg som tar bort text före en spärr ska ha en mutation per sorts literal i mutationskolumnen: sträng, mallsträng och regex-literal med `//` eller `/*`. Varje mutation ska ge `EXIT=1`. Står en gräns kvar, ska den skrivas under "Det testerna inte kan pröva".
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-24 — test: (KM19) går förbi med en kommentar mellan import och parentesen
**Vad gick fel:** Återfall av posten 2026-11-24 ("(KM19) går förbi med en unicode-escape i importens specifier") och av de tidigare posterna om textspärrar som bara känner igen sin egen stavning. Den omskrivna kontrollen i `tests/category-imports.test.js` söker efter `/\bimport\s*\(/` i den råa källtexten. Raden `export async function z() { return import/**/("./item.js"); }` lades sist i `src/core/category.js` i en kopia under scratchpad, och `node --test tests/category-imports.test.js` gav `ℹ fail 0` och `EXIT=0`. JavaScript tillåter en kommentar mellan nyckelordet och parentesen, så raden laddar `item.js` när funktionen anropas. Fyra andra stavningar fälls och gav `EXIT=1`: `// /\//` före importen på samma rad, en radbrytning mellan `import` och `(`, `globalThis.process` och `` import(`./item.js`) ``. Gränsen står inte under "Det testerna inte kan pröva".
**Varför:** Mönstret tillåter blanktecken mellan `import` och `(`, men inte kommentarer, som också får stå mellan två token. Mutationslistan prövade blanktecken och radbrytning men inte en kommentar.
**Regel framåt:** Ett mönster för en anropsform i källtext ska tillåta både blanktecken och kommentarer mellan token, till exempel `/\bimport(\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*\(/`. Ett enklare alternativ är att avvisa varje `import` som inte står först på en rad, i en statisk importsats. Mutationen `import/**/("./item.js")` ska stå i (KM19):s mutationskolumn och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-25 — process: PLAN.md paket 5 säger fortfarande att register får förvalet today = todayIso(), som specen har upphävt
**Vad gick fel:** Återfall av posterna 2026-10-14 ("rättningen av PLAN.md ändrade 'Klar när' för paket 3 men inte dess 'Uppgift'") och 2026-11-23 ("Klar när för paket 1, 2 och 7 i PLAN.md säger emot grundspecen …"). Arkitekten avgjorde 2026-11-24 att `register` inte har något förval och kräver `today` (`ARKITEKTUR.md`, "**`src/server/auth.js` (paket 5).**" och beslutsloggens post "Avgjort 2026-11-24 efter byggarens redovisning av paket 5"), och koden följer det. Kolumnen "Uppgift" för paket 5 i `PLAN.md` säger ändå: "Bland ändringarna får `register` dagens datum som förval (`today = todayIso()`) med en spärr." `grep -n "today = todayIso" PLAN.md` ger raden för paket 5.
**Varför:** Avgörandet fördes in i `ARKITEKTUR.md` men lämnades inte till projektledaren, och ingen sökte efter det upphävda förvalet i `PLAN.md`.
**Regel framåt:** När arkitekten upphäver något som står i ett pakets rad i `PLAN.md` körs `grep -n "<det upphävda uttrycket>" PLAN.md` i samma omgång, och varje träff i "Uppgift" eller "Klar när" skrivs om innan paketet går till granskaren. Här ska meningen bli "`register` kräver `today` utan förval, med en spärr, och `api.js` skickar `todayIso()`."
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-25 — test: bytet till insertAccount gjordes i months och report-api, men inte i goals, bills och bill-api
**Vad gick fel:** Återfall av posterna 2026-09-07 ("rättningen … gjordes till hälften") och 2026-09-11 ("rätta efter regeln, inte efter fyndets radnummer"). "Konton som testerna skapar med SQL" i `ARKITEKTUR.md` spec delsteg 1 kräver att "De två anropen av `insertUser` i `bill-api` byts mot `insertAccount`, och varje handskrivet `INSERT INTO users` i `months`, `report-api`, `goals` och `bills` byts mot `insertAccount`", och Klar när för paket 5 i `PLAN.md` kräver detsamma. Efter paket 5 ger `grep -rn "INSERT INTO users" tests` fortfarande `tests/bills.test.js` rad 19–20 och `tests/goals.test.js` rad 18–19, och `tests/bill-api.test.js` anropar `insertUser` på rad 248 och 390. `git diff HEAD --stat` visar att ingen av de tre filerna är ändrad, och byggarens redovisning säger inte varför bytet uteblev. Konton i de filerna saknar rad i `goal_counting_start`, så ett framtida test i dem som läser en månad får `500` med `countingStartMissing` i stället för det testet prövar.
**Varför:** Bytet gjordes i de filer där sviten föll (`months`, `report-api`), och resten lämnades eftersom de var gröna utan bytet. Kravet styrdes alltså av vilka tester som föll, inte av uppräkningen i specen.
**Regel framåt:** En uppräkning av filer i ett krav prövas fil för fil innan paketet redovisas: kör `grep -rn "INSERT INTO users\|insertUser(" tests` och kräv att varje träff ligger i en fil som specen uttryckligen undantar (här `tests/db.test.js`, `tests/db-migrations.test.js` och `tests/helpers/sql.js`). Klistra in utdatan i redovisningen. Att sviten är grön utan ändringen är aldrig ett skäl att låta bli den.

### 2026-11-25 — test: att rapporten och taklistan tar med dolda kategorier skyddas av inget test
**Vad gick fel:** Återfall av posterna 2026-09-23 ("de två 'oförändrad'-raderna i facittabellen … skyddas av inget test") och 2026-10-10 ("tre delvillkor i rapportens nya kod överlever mutation"). `ARKITEKTUR.md` spec delsteg 1 säger att "ett befintligt tak på en dold kategori står kvar i budgetlistan (beslut 3)", och `reportRows` ska gå över hela kategorilistan. Två mutationer kördes var för sig i en kopia under scratchpad mot hela sviten (`node --test "tests/**/*.test.js"`), och båda gav `ℹ fail 0` och `EXIT=0`: (1) i `src/core/report.js` `for (const { key: category } of categories) {` → `for (const { key: category } of categories.filter((c) => !c.hidden)) {`; (2) samma byte i `budgetLines` i `src/server/months.js`. Med (1) försvinner poster i en dold kategori ur rapporten och CSV-filen, så summorna där blir för låga. Med (2) försvinner ett befintligt tak ur budgetlistan när kategorin döljs, vilket beslut 3 förbjuder. Koden i dag är rätt; det är skyddet som saknas.
**Varför:** Testerna för rapporten och taken byggs med standardlistan eller med listor där ingen dold kategori har data, och (KA5) prövar en dold kategori bara i valideringen av en post. Att något "står kvar" när en kategori döljs är ett gör-ingenting-utfall, och sådana fälls bara av en mutation som inför filtret.
**Regel framåt:** Varje funktion som går över kategorilistan ska ha ett testfall med en dold kategori som har data (en post, ett tak), och testet ska kräva att datan syns i svaret. Konkret: `tests/report.test.js` får en rad för en dold kategori med poster, `tests/months.test.js` ett tak på en dold kategori i `budgets`, och mutationerna (1) och (2) ovan förs in i kravlistan och ska ge `EXIT=1`. När specen säger att något "står kvar" eller "finns kvar" skrivs mutationen som tar bort det in i mutationslistan i samma ändring.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-25 — test: kategoristeget kan läsa sin månad ur now i stället för today, eftersom testdatan har samma månad i båda
**Vad gick fel:** Återfall av posten 2026-09-16 ("datumkolumnen i kortet Kommande dragningar kan bytas mot startDate utan att något test faller"). Specen kräver att notisens `month` och startmånaden i `goal_counting_start` är `monthOfIsoDate(context.today)`. Mutationen `const month = monthOfIsoDate(context.today);` → `const month = context.now.slice(0, 7);` i `src/server/migration-categories.js`, körd i en kopia mot hela sviten, gav `ℹ fail 0` och `EXIT=0`. `tests/category-migration.test.js` har `NU = '2026-11-20T09:30:00.000Z'` och `IDAG = '2026-11-20'`, alltså samma månad. Byggarens mutationer ("notisens månad är inte stegets månad" och "from_month = M - 1") ändrade båda talen samtidigt och kunde därför inte skilja de två källorna åt. `now` är UTC och `today` lokal tid, så vid en migrering kring midnatt den sista i månaden hamnar de i olika månader.
**Varför:** Två fält som är lika i all testdata går inte att skilja åt, och regeln från 2026-09-16 tillämpades inte på stegets `context`.
**Regel framåt:** Ett test som skickar in både `now` och `today` ska ha minst ett fall där de ligger i olika månader (till exempel `now: '2026-11-30T23:30:00.000Z'` med `today: '2026-12-01'`), och kräva att varje månad steget skriver är månaden i `today`. Mutationen ovan förs in i (KD5):s och (KD6):s mutationslista och ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-25 — test: catch-grenen runt addCategory i POST /api/kategorier skyddas av inget test
**Vad gick fel:** Återfall av posten 2026-11-23 ("catch-grenen i migrate skyddas av inget test"). I `handleCreateCategory` i `src/server/api.js` kan `let category; try { category = await addCategory(…); } catch (error) { sendJson(res, 500, { error: error.message }); return; }` bytas mot `const category = await addCategory(userId, result.value, { now });`, och hela sviten ger `ℹ fail 0` och `EXIT=0` (körd i en kopia under scratchpad). Med mutationen går ett databasfel vid skrivningen ut ur `handleApiRequest` i stället för att ge `500` med lagringens svenska text. Testet "vägarna som validerar en kategori ger 500 när kategorilistan inte går att läsa" prövar läsningen, inte skrivningen i `POST /api/kategorier`.
**Varför:** Testerna för `500` skrevs för `categoriesOrNull`, den nya gemensamma läsvägen, och skrivvägen i den nya hanteraren fick ingen motsvarighet. Byggarens mutationslista räknar inte upp grenen.
**Regel framåt:** Varje `catch` i en ny hanterare i `api.js` ska ha ett testfall som får just den raden att köras, och mutationen som tar bort `try`/`catch` ska stå i kravlistan. Här gäller det ett test som tar bort tabellen `categories` efter valideringen och kräver `500` med `DATABASE_MESSAGES.writeFailed` på `POST /api/kategorier`. Kontrollen är `grep -n "catch (error)" src/server/api.js` mot de ändrade raderna, med ett testnamn per träff i redovisningen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-25 — gränssnitt: efter ett kontobyte visar appen förra kontots egna kategorier när GET /api/kategorier misslyckas
**Vad gick fel:** `loadCategories` i `src/web/app.js` sätter `categories = body.categories` bara vid `200` och nollställer aldrig listan, och ingenting annat gör det heller, varken `logOut` eller `showLoginView`. `ARKITEKTUR.md` "Gränssnittet, paket 5" säger att listan "förblir tom" när vägen inte svarar `200`. Körd med den incheckade DOM-attrappen i en kopia: konto A laddar en lista med den egna kategorin `Gym` (`egen-gym`), loggar ut, konto B loggar in, och B:s `GET /api/kategorier` ger `500`. Då visar B:s post med nyckeln `egen-gym` texten `Gym` i stället för `Okänd kategori` (`actual: 'Gym'`, `expected: 'Okänd kategori'`), och `#budget-category` erbjuder `egen-gym` i gruppen Rörlig utgift. A:s egna kategorinamn och nycklar visas alltså i B:s session och kan väljas i B:s formulär.
**Varför:** Specen beskriver vad listan är efter ett misslyckande, men koden bygger på att variabeln var tom från början, vilket bara gäller den första inloggningen i en sidladdning. Testet `(KA8) #categories-error töms av nästa lyckade hämtning …` byter konto men låter den andra hämtningen lyckas, så tillståndet där den gamla listan står kvar prövas aldrig.
**Regel framåt:** Tillstånd i `app.js` som hör till ett konto (`categories` och liknande) ska nollställas på ett ställe när kontot byts, i `showLoginView` eller först i `loadMe`, och varje `load…` som misslyckas ska lämna sitt tillstånd i det läge specen anger, här `categories = []`. Testfallet är obligatoriskt: konto A med en egen kategori, utloggning, inloggning som konto B där `GET /api/kategorier` ger `500`, och kravet att posten visar `Okänd kategori` och att `#budget-category` saknar A:s nyckel.

### 2026-11-25 — process: arkitektens nya undantag för category-migration står i ARKITEKTUR.md men inte i PLAN.md:s Klar när för paket 5
**Vad gick fel:** Återfall av posten 2026-11-25 ("PLAN.md paket 5 säger fortfarande att register får förvalet …"), i samma omgång som rättade den. Arkitekten avgjorde 2026-11-25 att `tests/category-migration.test.js` skapar sina konton med `insertUser` (`ARKITEKTUR.md`, "Konton som testerna skapar med SQL", och beslutsloggens post "Avgjort 2026-11-25 efter byggarens rättelse av paket 5"). Klar när för paket 5 i `PLAN.md` rad 676, som projektledaren skrev om i samma omgång, räknar ändå upp undantagen som "`tests/db.test.js` och `tests/db-migrations.test.js` behåller `insertUser`". Efter rättelsen ger `grep -rn "insertUser(" tests` också `tests/category-migration.test.js:90`. Läst bokstavligt är Klar när alltså inte uppfylld, fast koden följer specen.
**Varför:** Projektledarens omskrivning och arkitektens avgörande gjordes i samma omgång, och raden i `PLAN.md` lästes inte om efter det sista avgörandet. Regeln från förra posten pekade ut `grep -n "<det upphävda uttrycket>" PLAN.md`, men ett nytt undantag är inget upphävt uttryck, så sökningen träffar inget.
**Regel framåt:** När ett avgörande lägger till eller tar bort ett undantag i en uppräkning ska uppräkningen sökas upp i `PLAN.md` på sina befintliga namn, här `grep -n "db-migrations.test.js" PLAN.md`, och varje träff ska få samma uppräkning som `ARKITEKTUR.md`. Projektledarens rad skrivs om sist i omgången, efter arkitektens sista avgörande, och inte parallellt med det.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-25 — process: Klar när för paket 5 kräver noll träffar på todayIso i auth.js, men kommentaren i register ger en
**Vad gick fel:** Projektledarens omskrivna Klar när för paket 5 i `PLAN.md` rad 676 kräver att "`grep -n "todayIso" src/server/auth.js` ger noll träffar". Kommandot ger `167:  // today krävs och har inget förval: api.js skickar todayIso(), det enda`, alltså en träff i en kommentar. Koden importerar inte `todayIso` (specens krav), så sakfrågan är uppfylld, men kontrollen så som den står i `PLAN.md` går inte att klara.
**Varför:** Kontrollen skrevs som ett kommando med ett förväntat utfall utan att köras mot filen, vilket lärdomen 2026-08-18 om testkommandot förbjuder. Den söker efter ett ord, när det som avses är en import.
**Regel framåt:** Ett kommando med ett förväntat antal träffar körs mot den aktuella filen innan det skrivs in i `PLAN.md` eller `ARKITEKTUR.md`, och utdatan klistras in. En kontroll av att en modul inte används skrivs mot importen (`grep -n "todayIso" src/server/auth.js | grep -v "^\s*[0-9]*:\s*//"`, eller `grep -n "import .*todayIso" src/server/auth.js`), inte mot ordet.

### 2026-11-26 — test: (KG7):s lyssnare och assertion fäller ingen mutation, det gör ettMakrovarv och testramverkets egen lyssnare
**Vad gick fel:** "Ohanterade avvisningar i (KG7)" i `ARKITEKTUR.md` säger att ett (KG7)-testfall "själv" ska kräva att ingen avvisning blev ohanterad, genom `samlaOhanteradeAvvisningar(t2)` och `assert.equal(avvisningar.length, 0, …)`. Det är inte den assertionen som fäller mutationerna. Granskaren körde dem i kopior under scratchpad med `node --test tests/app.test.js`. D-app-notis-catch gav kryssraden `✖ avvisat fetch` med felet `TypeError: Failed to fetch` från testdatan på `tests/app.test.js:4241`, och inte texten `ohanterad avvisning: …`. Med samma mutation, och med båda `assert.equal(avvisningar.length, 0, …)` borttagna, gav D-app-notis-catch, D-app-notis-array och catch runt `/visad` fortfarande `EXIT=1`, `fail 2` och samma deltests kryssrad. Samma utfall kom när anropet av `samlaOhanteradeAvvisningar` också byttes mot `const avvisningar = [];`, alltså helt utan lyssnare. Det som bär är `await ettMakrovarv()`. Det håller deltestet vid liv tills Node rapporterar avvisningen, och då lägger `node:test` själv felet på det deltest som kör. Togs `ettMakrovarv()` bort i det första testet hamnade kryssraden på fel test, `✖ 500` i `(KG7) ett misslyckat /visad …`, med texten `500: ohanterad avvisning: TypeError: Failed to fetch`. Lyssnaren i ett senare test samlade alltså in ett tidigare tests avvisning. Mutationen "`t.after` borttaget" fälls bara av `listenerCount`, och det prövar konstruktionen mot sig själv.
**Varför:** Byggaren läste `EXIT=1` och en (KG7)-kryssrad som bevis och jämförde aldrig felmeddelandet under kryssraden med det meddelande konstruktionen skriver. Specen motiverade lyssnaren med ett utfall ("bara en kryssrad för hela filen") som uppmättes utan macrotasken, och ingen prövade vilken av konstruktionens två delar som tog bort det utfallet. Det är samma fel som posterna 2026-09-02 (atomicitetstestet fälls "av en sidoeffekt på en annan rad") och 2026-09-04 (namnet på det fallerande testet), här med ett felmeddelande i stället för ett testnamn.
**Regel framåt:** En mutation räknas som fälld av en namngiven assertion först när felmeddelandet under kryssraden är den assertionens eget meddelande. Klistra in raden efter kryssraden, inte bara kryssraden. Består en testkonstruktion av flera delar ska varje del tas bort en i taget, med konstruktionens mutationer kvar, och varje del som kan tas bort med samma utfall ska strykas ur specen eller få ett eget fall där bara den delen fäller. Konkret ska arkitekten antingen skriva om "Ohanterade avvisningar i (KG7)" till det som bär (`ettMakrovarv()` och testramverkets tillskrivning, med "Vad som räknas" omskrivet efter det), eller lägga till ett fall där lyssnarens assertion är den enda som fäller.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-26 — test: två delvillkor i loadNotices överlever mutation, och det ena låter konto B se konto A:s notis
**Vad gick fel:** Återfall av posterna 2026-09-10 ("raden som tömmer #empty-state i clearView överlever mutation") och 2026-09-12 ("renderUpcomings två nollställningar överlever mutation"). Två mutationer kördes var för sig i kopior under scratchpad mot `tests/app.test.js` och gav `ℹ fail 0` och `EXIT=0`. (1) Anropet `closeNotices();` togs bort först i `loadNotices` i `src/web/app.js`. (2) `if (response.status !== 200)` byttes mot `if (response.status >= 500)`. Mutation (1) syns för användaren. Granskaren lade till ett testfall i kopian: konto A får `Övrigt har delats upp …`, loggar ut utan att trycka Stäng, och konto B loggar in med svaret `200 { notices: [] }`, med `500` och med ett svar som hänger. Med originalkoden passerade alla tre fallen. Med mutationen föll alla tre med `actual: [ false, [ 'Övrigt har delats upp i Övrig fast kostnad och Övrigt. …' ] ]`, alltså med konto A:s notis synlig i konto B:s månadsvy. Mutation (2) släpper igenom ett 4xx-svar med notiser i kroppen, och tillståndstabellen säger "status ≠ `200` | dold". Raden "hämtningen pågår | dold | tom" prövas bara från ett orört utgångsläge, där kortet redan är dolt. Raden `401` har inga notiser i kroppen, så den kan inte skilja `!== 200` från `>= 500`.
**Varför:** Testfallen för notiskortet startar alltid med ett nytt dokument. Ingen av dem laddar notiserna en andra gång i samma session, och därför sätts kortet aldrig i ett synligt läge innan raden som döljer det körs. Testfallet "500 med notiser i kroppen" lades till för att skilja statuskontrollen från en kontroll av kroppen, men bara med statusen `500`.
**Regel framåt:** En funktion som tömmer eller döljer ett element innan den hämtar ska ha ett testfall där elementet är synligt och fyllt när funktionen anropas igen. För `loadNotices` betyder det inloggning, notis, utloggning utan Stäng och inloggning som ett annat konto, med varje rad i tillståndstabellen som andra svar, och kravet att kortet är dolt och tomt både medan svaret väntar och efteråt. En statuskontroll som skiljer ut ett enda värde (`!== 200`) ska ha ett fall med ett närliggande värde och samma kropp som det lyckade svaret, här `403` med notiser i kroppen. Mutationerna (1) och (2) ska stå i (KG7):s mutationskolumn och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-26 — test: att färgklasserna står efter .chart-bar i style.css skyddas av inget test, så varje stapel kan bli blå
**Vad gick fel:** Återfall av posterna 2026-10-13 ("(H12) och (H13) kräver att en regel innehåller en deklaration, men inte att den vinner kaskaden") och 2026-10-14 (kaskadspärren). Preciseringen i "Gränssnittet, paket 6" i `ARKITEKTUR.md` säger: "de tio reglerna `.category-color-<nyckel>` står efter den i `style.css`, så att en färgklass på samma element vinner med samma specificitet". Granskaren lät `.chart-bar` behålla `fill: var(--category-color)` och flyttade deklarationen `--category-color: var(--ikon-bla);` till en ny regel `.chart-bar { … }` sist i `style.css`, efter de tio färgklasserna. Körd i en kopia med `tests/tema.test.js`, `tests/app.test.js` och `tests/server.test.js` gav det `ℹ fail 0` och `EXIT=0`. I en webbläsare blir då varje stapel i båda diagrammen blå, oavsett kategorins färg. Samma utfall, `EXIT=0`, gav `color: var(--category-color)` i `.category-icon` utbytt mot `color: var(--text)`. Då förlorar varje ikon sin kategorifärg, fast "Ikonerna (bindande)" föreskriver regeln ordagrant. (KG4) prövar bara att de tio reglerna finns och har rätt token, inte att de vinner eller att något läser dem.
**Varför:** "Det testerna inte kan pröva [paket 6]" undantar "CSS-värdena i `style.css`". Undantaget lästes som att också ordningen mellan regler och kopplingen mellan en token och den egenskap som läser den är otestbara. Ordningen är inget värde, utan en placering som en textspärr kan pröva, och preciseringen om ordningen skrevs in efter undantaget utan att undantaget lästes om.
**Regel framåt:** När specen motiverar en regels placering med kaskaden ("står efter, så att … vinner") ska ett test läsa den kommentarfria `style.css` och kräva att den sista regeln som sätter egenskapen på den lägre selektorn står före den första regeln som sätter den på den vinnande selektorn. Här gäller det den sista `.chart-bar`-regeln med `--category-color` och den första `.category-color-`-regeln. Varje egenskap som specen föreskriver ordagrant och som binder en token till det den färgar (`color: var(--category-color)` i `.category-icon`, `fill: var(--category-color)` i `.chart-bar`) ska ha en textassertion. Ett undantag för "CSS-värden" ska räkna upp vilka egenskaper det gäller och aldrig omfatta en placering. De två mutationerna ovan ska stå i (KG4):s mutationskolumn och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-26 — dokumentation: spec delsteg 1 säger på två ställen att kontrasttalen inte står i specen, fast de skrevs in 2026-11-25
**Vad gick fel:** Återfall av posterna 2026-09-04 ("Kvar i paket 3") och 2026-10-11 ("steg 5 lämnades vidare med sju 'inte körd'-rader"). Inledningen till "Spec delsteg 1" i `ARKITEKTUR.md` säger fortfarande: "Ett tal som bara en körning kan ge står inte här (se "Kontrastraderna")." Avvikelselistan under "Paketen och vad som byggs i vilket" har kvar punkten "**Kontrasttalen för de nya färgerna står inte i den här specen.** … det uppmätta talet kräver en körning, och arkitekten har ingen." Båda står i presens. Sedan 2026-11-25 står talen för FK84–FK133 under "Kontrastraderna" i samma spec, med kommandoraden och utdatan, och beslutsloggen har posten "Inskrivet 2026-11-25 före paket 6:s `CONTRAST_ROWS`". Sökningen efter åldrade markörer (`Kvar i`, `inte kör(t|d|da)`, `förrän`, `[Dd]agens`) träffar ingen av de två meningarna.
**Varför:** Talen skrevs in i det avsnitt de hör till, och meningarna som förklarade varför de saknades lästes inte om. Formen "står inte här" är ett påstående om dokumentets eget läge och åldras när innehållet tillkommer, på samma sätt som "Kvar i paket N". Ingen av sökningarna som lärdomarna föreskriver innehåller den formen.
**Regel framåt:** När något skrivs in som en tidigare mening sade saknades, ska meningens ord sökas i hela delen i samma ändring: `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -nE "står inte (här|i den här)|saknas (här|i specen)|kräver en körning"`. Varje träff ska skrivas om i dåtid ("stod inte här före 2026-11-25; se …") eller strykas. Den sökningen ska läggas till bland de sökningar efter åldrade markörer som körs innan ett paket lämnas vidare.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-26 — dokumentation: meningarna som gäller till och med paket 5 skrevs inte om efter granskarens godkännande av paket 5
**Vad gick fel:** Återfall av posterna 2026-11-18 ("del 4:s sektionstabell anger fortfarande den gamla hero-rubriken") och 2026-11-23 ("del 12 saknar hänvisning till upphävandet"). Klar när för paket 5 i `PLAN.md` säger: "Efter granskarens godkännande skriver arkitekten om de meningar i 'Meningar i tidigare delar som delsteg 1 gör osanna' som gäller till och med paket 5." Paket 5 granskades och committades som `05e69aa` ("Granskat (två rundor)"), och paket 6 har byggts sedan dess. Ändå står varje rad med "paket 5" i tabellen kvar oförändrad i presens, utan hänvisning: `ARKITEKTUR.md` rad 386 ("Ingen svensk etikett får skrivas hårdkodad i `app.js`." efter `CATEGORY_LABELS`), rad 7846 ("Kategorilistan `CATEGORIES` ägs av `src/core/entry.js`"), rad 10295 ("`CATEGORY_LABELS` i kärnan, inte i schemat") och rad 11225 ("en nyckel ur CATEGORIES"). Sökningen efter de fyra ankarna i tabellen ger var sin träff utanför tabellen, och ingen av dem har ordet "delsteg 1" eller "paket 5" på samma rad.
**Varför:** Omskrivningen gjordes beroende av en händelse ("efter granskarens godkännande") som ingen agent hade som uppgift att reagera på. Koordinatorn committade och startade paket 6, och arkitektens nästa uppdrag gällde paket 6. Tabellen säger vad som ska göras, men inte vem som gör det eller när.
**Regel framåt:** En uppgift som ska göras efter ett godkännande ska stå som första steg i nästa pakets rad i `PLAN.md`, med paketnumret, och inte bara i det godkända paketets Klar när. Innan ett paket startar körs, för varje rad i "Meningar i tidigare delar som delsteg 1 gör osanna" vars paket är godkänt, `grep -n "<ankaret>" ARKITEKTUR.md`, och varje träff utanför tabellen ska ha en hänvisning till delsteg 1 på samma rad. Konkret ska raderna för paket 5 skrivas om innan paket 6 godkänns, och raderna för paket 6 innan paket 7 startar.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-26 — dokumentation: "Det testerna inte kan pröva [paket 6]" räknar upp fem selektorer som style.css inte har, och kräver category-icon i fel fil
**Vad gick fel:** Stycket i `ARKITEKTUR.md` räknar upp "varje selektor paket 6 lägger till i `style.css`". Bland dem står `category-unknown`, `chart-icon`, `notice-text`, `overlap-different` och `overlap-remove`. Ingen av de fem har en regel i `style.css`: byggarens räkning med `grep -cE '(^|[^a-zA-Z0-9-])<namn>([^a-zA-Z0-9-]|$)' src/web/style.css` gav `0` för var och en. Stycket kräver dessutom att varje namn "förekommer i `src/web/app.js` eller `src/web/index.html`". `category-icon` gav `0` i båda filerna och `2` i `src/web/ikoner.js`, som stycket inte nämner. Sakligt finns inget kontrakt som saknar test. De fem namnen har ingen selektor att skydda, och varje namn asserteras i `tests/app.test.js` (`category-icon` genom `IKONTAGG`). Men en bokstavlig läsning stoppar paketet, eftersom villkoret för `category-icon` inte är uppfyllt. Listan beskriver dessutom fem selektorer som inte finns.
**Varför:** Listan skrevs ihop av klassnamnen i "Gränssnittet, paket 6" i stället för ur de regler `style.css` faktiskt fick, och kravet om var namnet ska stå skrevs innan `ikoner.js` blev ägare av ikonens klass. Det är samma fel som posten 2026-11-24 ("insertUser anropas i tre testfiler som bara importerar den"): en uppräkning som bygger på en sökning efter ordet och inte efter rollen.
**Regel framåt:** En lista över "selektorer som paketet lägger till i `style.css`" ska tas ur `style.css` efter bygget, med `git diff HEAD -- src/web/style.css` och de tillagda selektorerna uppräknade. Kravet om var klassnamnet ska stå skrivs som "i den fil i `src/web/` som sätter klassen", och filen namnges per klass. Arkitekten skriver om stycket så att de fem namnen utan regel står för sig, med kravet att de asserteras, och så att `category-icon` får `src/web/ikoner.js` som sin fil.

### 2026-11-29 — test: kaskadspärren (KG4)(b) läser regler i at-block som vanliga regler, så färgklasserna kan sluta gälla utan att något test faller
**Vad gick fel:** Återfall av posterna 2026-10-14 ("kaskadspärrens led 3 och (H9) går förbi med en annan stavning av samma sak", som räknade upp `@scope`) och 2026-11-26 ("att färgklasserna står efter .chart-bar i style.css skyddas av inget test"), i rättelsen av den senare. "Kaskadspärren för kategorifärgen (KG4)(b)" i `ARKITEKTUR.md` säger att "En regel i ett `@media`-block blir en egen post i listan, i filens ordning", och K1 förbjuder bara `@import`. De tio reglerna `.category-color-<nyckel>` lades i ett at-block, utan att flyttas eller ändras, i en kopia av trädet under scratchpad, och `node --test tests/tema.test.js` gav `ℹ fail 0` och `EXIT=0` för vart och ett av fyra block: `@layer kategorier { … }`, `@media print { … }`, `@supports (inte-en-egenskap: 1) { … }` och `@scope (.finns-inte) { … }`. Med `@layer` vinner den olagrade `.chart-bar`, så varje stapel blir blå. Med de tre andra gäller färgklasserna inte alls på skärmen, och då tappar också ikonerna sin färg. Två stavningar till av K6:s och K5:s roller gav samma utfall: `*|rect { fill: var(--ikon-bla); }` sist i filen (en typselektor för `rect` med namnrymd, som K6:s mönster inte ser) och `.item-name { color: VAR(--category-color); }` (CSS-funktioners namn är okänsliga för skiftläge, men K5:s mönster saknar flaggan `i`). Ingen av de sex stavningarna omfattas av gränsen U1–U2 som användaren godtog: fyra av dem har `.category` i selektorn, och de två sista är en typselektor och en `var()`.
**Varför:** Regeluppdelningen `([^{}]+)\{([^{}]*)\}` plattar ut at-block, och specen gjorde det till en egenskap i stället för en gräns. K2 och K4 prövar alltså reglernas ordning i texten, inte om de gäller. Mutationerna B1–B18 skrevs med samma uppdelning som spärren, och därför kunde ingen av dem visa vad uppdelningen inte ser. Det är samma fel som posten 2026-10-14 om kommentarborttagningen: steget som gör om texten före spärren är en del av spärren och prövades inte.
**Regel framåt:** En kaskadspärr ska kräva att varje regel den prövar står utanför varje at-block, eller i ett block som står uttryckligen uppräknat i kravet. Konkret ska (KG4)(b) få ett krav: varje at-regel i den kommentarfria `style.css` är exakt en av `@media (min-width: 60rem)` och `@media (min-width: 52rem)`, med texten `/@[a-z-]+[^{;]*/gi` uppräknad och jämförd. Ingen regel i K2, K4 eller K5 får stå inuti ett sådant block. K6 ska läsa selektorn efter att varje namnrymdsprefix (`/[a-z*]*\|/gi`) tagits bort, och K5:s mönster ska ha flaggan `i`. De sex mutationerna ovan förs in i mutationstabellen för (KG4)(b) och ska ge `EXIT=1` med kryssraden och raden efter den inklistrade. Skriv kravet i `ARKITEKTUR.md` först.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-29 — test: readCssRules räknar klamrar i strängar, så färgklasserna kan läggas i 52rem-blocket utan att någon kontroll ser det
**Vad gick fel:** Återfall av posterna 2026-10-14 ("kommentarborttagningen före kaskadspärren äter en regel … mellan två kommentarmarkörer i strängar") och 2026-11-29 ("kaskadspärren (KG4)(b) läser regler i at-block som vanliga regler"), i rättelsen av den senare. `ARKITEKTUR.md` säger under "Kaskadspärren för kategorifärgen (KG4)(b)": "En `{` eller `}` i en sträng räknas som en klammer; … och ett sådant fall ger ett fel i spärren, aldrig en lucka." Påståendet stämmer inte. I en kopia av trädet under scratchpad togs de tio reglerna `.category-color-*` och det befintliga `@media (min-width: 52rem)`-blocket bort, och sist i `src/web/style.css` lades ett nytt 52rem-block in. Det innehåller `.lists`-regeln, raden `.x::after { content: "}"; }`, de tio färgreglerna och raden `[title=";@{"] { }`. En webbläsare läser `"}"` och `";@{"` som strängar, så färgreglerna står i 52rem-blocket och gäller inte under 52rem. På en telefon blir då varje stapel blå, och ikonerna tappar sin färg. `readCssRules` stänger däremot 52rem-blocket på `}` i strängen och ger färgreglerna `context: []`. `;` i den andra strängen nollställer inledningen, så `@{` öppnar ett at-block och ingen regel får `nested: true`. Dessutom matchar `/@[a-z-]+/` inte `@{`, så K7(a) ser fortfarande exakt de tre `@media`-blocken. `node --test tests/tema.test.js` gav `ℹ fail 0` och `EXIT=0`. Hela sviten i kopian gav `ℹ tests 1216` och `ℹ fail 1`, och den enda kryssraden var `✖ (FOT16) upphovspersonens namn står ingenstans` med `.env.example fanns inte bland de lästa textfilerna`. Det felet beror på att kopian saknar filen: den omuterade kopian ger samma kryssrad. De tolv mutationerna L1–L6, `@Media print`, `@media screen`, `.chart-bar` i ett eget at-block sist, `@media /* x */ print`, `@IMPORT` och `@media(min-width:0)and(max-width:1px)` fälls däremot alla med `EXIT=1`, och varje kryssrad följs av rätt meddelande.
**Varför:** Påståendet "aldrig en lucka" härleddes ur resonemanget att en klammer i en sträng gör klamrarna obalanserade. Ingen sträng konstruerades där strängarnas klamrar går jämnt ut sinsemellan men står på olika sidor om de regler som ska skyddas. Grep-kontrollen ("bara attributvärden utan klamrar") gäller filen i dag, inte en ändring av den, och spärren finns just för att fånga ändringar. Samma grundorsak som posten 2026-08-23 om flyttalsgränsen: ett allmängiltigt påstående som skrevs utan att gränsfallet kördes.
**Regel framåt:** Ett steg som delar upp källtext i block ska hoppa över strängar på samma sätt som `stripCssComments` gör, eller så ska spärren avvisa varje `{`, `}` och `;` inuti en sträng i `style.css`. Den enklare formen är ett K1-krav: `/("[^"]*"|'[^']*')/g` ger inga träffar som innehåller `{`, `}`, `;` eller `@`. Ett påstående om att ett fall "ger ett fel, aldrig en lucka" får bara skrivas efter en körning med ett indata som är byggt för att balansera, alltså lika många öppnande som stängande tecken i strängar, placerade på var sin sida om det skyddade. Mutationen ovan förs in i mutationstabellen för (KG4)(b) och ska ge `EXIT=1` med kryssraden och raden efter den. Skriv kravet i `ARKITEKTUR.md` först.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-29 — dokumentation: ordern om UNPARSABLE-ledet och dess grep-antal står kvar i presens efter att byggaren utfört den
**Vad gick fel:** Återfall av posterna 2026-10-11 ("steg 5 lämnades vidare med sju 'inte körd'- och 'Byggaren ska'-rader") och 2026-10-11 ("rättningen av de okörda ordrarna lade till en ny, som sökmönstret inte fångar"). Beslutsloggens post "Avgjort 2026-11-29 efter byggarens redovisning av paket 7" i `ARKITEKTUR.md` (rad 26106–26129) har kvar "**Order till byggaren:** i `handleRemoveCategory` i `src/server/api.js` byts `if (body === UNPARSABLE || !isRemovalBody(body)) {` mot `if (!isRemovalBody(body)) {`" i presens, och avslutas med antalet "`body === UNPARSABLE || !isRemovalBody(body)` i `src/server/api.js`: `1` (raden som ordern ovan byter ut)". Byggaren utförde ordern kl. 18:57 enligt sin lägesfil, och `grep -c -F "body === UNPARSABLE || !isRemovalBody(body)" src/server/api.js` ger nu `0`. Posten före den skickar dessutom "**Lämnas till projektledaren:** Klar när för paket 7 i `PLAN.md` räknar upp '(KI1)–(KI13)' och ska räkna upp '(KI1)–(KI18)'" (rad 26089–26091), fast `PLAN.md` paket 7 redan säger "(KI1)–(KI18)" och `grep -c "(KI1)–(KI13)" PLAN.md` ger `0`. Sakligt stämmer koden och planen; det är dokumentets påståenden om dem som är falska.
**Varför:** Ordern och antalet skrevs i samma omgång, före bygget, som en instruktion med ett mätvärde i presens. När byggaren utförde ordern gick ingen tillbaka till posten. Den sökning lärdomen 2026-10-11 föreskriver (`[Bb]yggaren (ska|kör)`) träffar inte formerna `Order till byggaren:` eller `Lämnas till projektledaren:`, så kontrollen ser inte raderna.
**Regel framåt:** Innan ett paket går till granskaren kör arkitekten `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -nE "Order till|Lämnas *$|Lämnas till|[Bb]yggaren (ska|kör)|ska räkna upp|raden som ordern"` och skriver om varje träff som gäller det pågående paketet i dåtid med utfallet, till exempel "Utfört 2026-11-29: villkoret är nu `if (!isRemovalBody(body)) {`; `grep -c -F` på det gamla villkoret gav `0`". Ett antal som en order själv ska ändra skrivs aldrig i presens: när ordern är utförd skrivs antalet före och efter, med kommandot.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-29 — test: att borttagningen och ändringen av en kategori gäller ett konto i taget prövas bara med ett konto per väg, och två delvillkor överlever mutation
**Vad gick fel:** Återfall av posterna 2026-10-10 ("tre delvillkor i rapportens nya kod överlever mutation") och 2026-11-17 ("fyra delvillkor i publicBaseUrl överlever mutation"). Två mutationer kördes var för sig i kopior under scratchpad med `timeout 300 node --test tests/category-api.test.js`, och båda gav `ℹ tests 34`, `ℹ fail 0` och `EXIT=0`: (G1) i `SQL_DELETE_CONFLICTING_BUDGETS` i `src/server/categories.js` `(SELECT month FROM budgets WHERE user_id = ? AND category = ?)` → `(SELECT month FROM budgets WHERE (user_id = ? OR 1 = 1) AND category = ?)`; (G3) i `changeCategory` `[makeId(), userId, key, inserted.hidden` → `[key, userId, key, inserted.hidden`. Båda syns för användaren. Ett granskningstest där konto A har Gym med ett tak i `2026-10`, konto B har ett tak på `other_variable` i `2026-10`, och A tar bort Gym med målet `other_variable`, gav med originalkoden A:s tak `[{"month":"2026-10","category":"other_variable","amount_ore":40000}]` och med G1 `[]`: A:s tak försvinner för att ett **annat konto** har ett tak på samma standardnyckel. `PUT /api/kategorier/electricity` från A och sedan från B gav med originalkoden `200 200` och med G3 `200 500` med `Uppgifterna kunde inte sparas: något värde är ogiltigt.`, eftersom `category_settings.id` är primärnyckel. Ingen av testpunkterna (KI1)–(KI18) har två konton som använder samma standardnyckel genom `DELETE` eller `PUT`: (KI10) har det bara för `usage`, och (KI5) och (KI11) använder konto B:s **egna** nyckel, som är ett UUID och därför inte kan skilja ett villkor på `user_id` från inget villkor. Dessutom kan `transaction(db, …)` i `changeCategory` bytas mot en vanlig funktion utan att något test faller (G2, samma utfall), fast "Servern (paket 5 och 7)" säger att `changeCategory` gör allt i en transaktion. Koden i dag är rätt i alla tre fallen; det är skyddet som saknas.
**Varför:** Ägarkontrollen prövades där den syns i svaret (`404` för en annan användares nyckel), inte i de SQL-satser som läser eller skriver i en tabell med flera kontons rader. Ett villkor på `user_id` i en underfråga och ett `id` som ska vara unikt per rad är led i ett `AND` respektive en del av en skrivning, men Klar när:s "varje `if`, varje led i `||` och `&&` och varje `catch`" lästes som JavaScript-villkor, inte som villkor i SQL. Mutationslistan har därför inget led i SQL, och testdatan har ett konto per väg.
**Regel framåt:** Varje `user_id = ?` i en SQL-sats som ett paket lägger till är ett led som ska ha en mutation (`user_id = ?` → `(user_id = ? OR 1 = 1)`) och ett testfall där ett annat konto har rader med **samma nyckel** (en standardnyckel, inte ett UUID) som det prövade kontot, så att ledet avgör utfallet. För paket 7 betyder det ett testfall i (KI7) där konto B har ett tak på målets standardnyckel i en månad där den borttagna kategorin har tak och målet inte har det, med kravet att A:s tak flyttas, och ett testfall i (KI1) där två konton gör `PUT` på samma standardkategori och båda får `200` med var sin rad i `category_settings`. Mutationerna G1 och G3 förs in i kravlistan och ska ge `EXIT=1`. En bindande mening om att en funktion gör "allt i en transaktion" ska ha ett testfall som fäller mutationen som tar bort transaktionen, eller stå under "Det testerna inte kan pröva" med skäl.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-29 — dokumentation: två mutationsrader i (KI17) och (KI18) har ankare med fler än en träff
**Vad gick fel:** Återfall av posten 2026-10-13 ("mutation E-10 är skriven utan ankare, och läst bokstavligt träffar den fel svg"). Mutationskolumnen för (KI17) i `ARKITEKTUR.md` (rad 25675) anger "`segmentAfter` ersatt med `pathname.startsWith('/api/kategorier/')`", och `grep -c -F "segmentAfter" src/server/api.js` ger `9`. Mutationskolumnen för (KI18) (rad 25676) anger "`todayIso()` borttaget ur anropet i `api.js`", och `grep -c -F "todayIso()" src/server/api.js` ger `2`: registreringsvägen och `removeCategory`. Läst bokstavligt kan den första mutationen tillämpas på åtta andra vägar och den andra på registreringen. Byggaren ankrade rätt i sina skript (`const categoryKey = segmentAfter(pathname, CATEGORY_PATH_PREFIX);` och `removeCategory(userId, key, body.target, todayIso())`, båda med `1` träff), och granskarens körning av den senare gav `EXIT=1` och `ℹ fail 9`, men ankaret står bara i byggarens skript och inte i det bindande dokumentet. Övriga kodcitat i kolumnerna (`monthOfIsoDate(today)`, `isPlainObject(body) && Object.keys(body).every((key) => key === 'target')`, `usage.posts > 0 || usage.budgetMonths.length > 0`, `formatSek(amountOre)`, `COUNT(DISTINCT series_id)`, `ORDER BY month` och `FOR UPDATE`) ger `1` var.
**Varför:** Arkitektens kontroll 2026-11-29 räknade träffar bara för de tre uttryck som beslutsloggen ändrade, inte för varje kodcitat i kolumnen, och formuleringen "ur anropet" lästes som ett ankare fast den inte går att söka på.
**Regel framåt:** Innan en kravlista med mutationer lämnas vidare körs `grep -c -F "<citatet>" <filen>` för **varje** kodcitat i mutationskolumnen, och varje citat som ger något annat än `1` skrivs om med den omgivande texten som gör det unikt, här `const categoryKey = segmentAfter(pathname, CATEGORY_PATH_PREFIX);` och `removeCategory(userId, key, body.target, todayIso())`. Utdatan per citat klistras in i beslutsloggen.

### 2026-11-30 — gränssnitt: Dölj-dialogen visar målfältet Flytta till efter en avbruten borttagning, och ett byte i det skriver borttagningens text under knappen Dölj
**Vad gick fel:** `openRemoval` i `src/web/app.js` sätter `CATEGORY_DIALOG_TARGET_FIELD.hidden = false`, men `toggleCategory` och `showCategoryDialog` döljer aldrig fältet igen, och `Avbryt` döljer bara dialogen. Körd med den incheckade DOM-attrappen i en kopia under scratchpad (`granskning8\g`): `Ta bort` på den egna kategorin Gym (3 poster, tak i `2026-10`), `Avbryt`, och därefter `Dölj` på Mobil (2 poster) gav `#category-dialog-target-field` med `hidden` lika med `false` och knappen `Dölj`. Ett byte av målet till `groceries` skrev då om dialogens text till `Vill du ta bort kategorin Gym? 3 poster flyttas till Mat & dagligvaror. Budgettaket flyttas till Mat & dagligvaror för oktober 2026.`, medan knappen fortfarande heter `Dölj` och skickar `PUT /api/kategorier/mobile` med `{ hidden: true }`. Testet gav `✖ GRANSKNING G1 Dölj-dialogen efter en avbruten borttagning` med `actual: false, expected: true`. Samma läge uppstår efter en lyckad borttagning med mål, eftersom `refreshSettings` döljer dialogen men inte fältet.
**Varför:** Dialogen delas av Dölj och Ta bort. Bara `openRemoval` rör målfältet, och den gör det i båda sina grenar, så ingen annan väg ställer tillbaka det. Tillståndstabellen i `ARKITEKTUR.md` har ingen kolumn för `#category-dialog-target-field`. (KV4) prövar att fältet är dolt bara i ett orört utgångsläge, där det aldrig har visats. Det är samma form som posterna 2026-09-10 och 2026-11-26 om `loadNotices`: ett element som bara nollställs från ett läge där det redan är tomt.
**Regel framåt:** Ett element som delas av flera vägar in i samma dialog ska sättas uttryckligen av varje väg, inte bara av den väg som visar det. Här ska `showCategoryDialog` eller `toggleCategory` sätta `CATEGORY_DIALOG_TARGET_FIELD.hidden = true`, och lyssnaren på `change` ska bara skriva om texten när dialogen gäller en borttagning. Arkitekten lägger till kolumnen `#category-dialog-target-field` i vyns tillståndstabell. (KV4) får ett testfall som först öppnar en borttagning med mål, avbryter, och sedan trycker `Dölj` på en kategori med poster. Testet kräver att fältet är dolt och att varningstexten står kvar efter ett `change`. Mutationen som tar bort den nya raden ska ge `EXIT=1`.

### 2026-11-30 — test: steg 2 i checkCategoryNameFree kan hoppa över den första kategorin, och ARKITEKTUR.md säger att ingen mutation av slingan kan fällas
**Vad gick fel:** Mutationen `for (let i = 0; i < categories.length; i += 1) {` → `for (let i = 1; …` i steg 2 i `checkCategoryNameFree` (`src/core/category.js`) gav i en kopia under scratchpad `timeout 600 node --test tests/category.test.js tests/category-api.test.js tests/names.test.js` med `ℹ fail 0` och `EXIT=0`. Följden är mätt: med originalkoden ger `checkCategoryNameFree('lön', resolveCategories([], []), null)` svaret `{"message":"Det finns redan en kategori som heter Lön."}`, och med mutationen ger det `{"value":"lön"}`. En egen kategori som heter `lön` går då igenom, fast beslut 45 förbjuder dubbletter. Lön är den första kategorin i varje lista, och inget testfall i (KV16) eller (KV17) prövar dess namn. Ändå säger (KV16):s mutationskolumn i `ARKITEKTUR.md`: "ett hål fälls redan av C2, så ingen mutation av slingans form kan fällas här".
**Varför:** Testdatan valdes efter rollerna i regeln (standard, egen, dold, reserv, Sparmål), och ingen av de valda kategorierna står först eller sist i listan. Påståendet om slingan bygger på ett resonemang om hål och prövades inte med en ändring av slingans gränser. Det är samma fel som posten 2026-11-20 om `gaIgenomProjekt`: en uppräkning eller slinga ska prövas på varje gräns.
**Regel framåt:** En slinga som ska gå över "varje element" ska ha ett testfall där träffen är det första elementet och ett där den är det sista, och mutationerna `i = 0` → `i = 1` och `i < length` → `i < length - 1` ska stå i mutationskolumnen och ge `EXIT=1`. Här ska (KV16) få `'lön'` → `Det finns redan en kategori som heter Lön.`, och arkitekten stryker meningen om att ingen mutation av slingans form kan fällas. Ett påstående om att en mutation "inte kan fällas" får bara skrivas efter att mutationen har körts, och utfallet ska stå bredvid.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-30 — test: att src/core/names.js inte importerar något, och inte node:, skyddas av inget test
**Vad gick fel:** `ARKITEKTUR.md` slår fast "Modulen importerar ingenting" om `src/core/names.js`, och ger det som skäl till att `item.js` kan importera den utan importvarv. `CLAUDE.md` förbjuder `node:`-moduler i `src/core/`. Två mutationer kördes var för sig i kopior under scratchpad, med `timeout 300 node --test tests/category-imports.test.js tests/names.test.js`, och båda gav `ℹ fail 0` och `EXIT=0`: (N1) raden `import { monthName } from './dates.js';` först i `names.js`; (N2) raden `export async function zz() { return import('node:fs'); }` i `names.js`. Hela sviten gav också `ℹ fail 0` för båda. (KM19):s krok godtar N1, eftersom `dates.js` redan finns i den förväntade mängden. Textkontrollen läser bara `category.js` och ser därför inte N2. Lärdomen 2026-11-24 lade till textkontrollen för just `import(` och `node:`, men bara för den modul den granskade.
**Varför:** (KM19) skrevs som en spärr för `category.js` och inte för rollen "en modul i `src/core/`". När `category.js` fick ett nytt beroende uppdaterades bara den förväntade mängden, och ingen frågade om det nya beroendet självt omfattas av samma krav.
**Regel framåt:** Spärren mot dynamiska importer, `require`, `process`, `getBuiltinModule` och `node:` ska läsa varje fil i `src/core/` som en katalogläsning väljer, inte en namngiven fil. Ett krav om att en modul "importerar ingenting" ska ha ett eget test som kräver att ordet `import` inte förekommer i modulens källtext. N1 och N2 ska stå i mutationskolumnen och ge `EXIT=1`. När en ny modul läggs till i `src/core/` ska varje textspärr som läser `src/core/` sökas upp (`grep -rn "src/core/" tests`), och för varje träff ska det stå i redovisningen om den läser den nya filen.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-11-30 — gränssnitt: att loadCategories nollställer categoryUsage vid ett misslyckande kan inte fällas av något test och står inte under Det testerna inte kan pröva
**Vad gick fel:** "Att öppna och lämna vyn" i `ARKITEKTUR.md` kräver att `loadCategories` skriver `categoryUsage` som `{}` "i varje annan gren". Båda raderna `categoryUsage = {};` i `src/web/app.js` kan tas bort var för sig utan att något test faller: med `timeout 600 node --test tests/app.test.js` gav catch-grenen `ℹ fail 0` och `EXIT=0` (A5 och C9), och grenen för status ≠ `200` gav samma utfall (A6). Raderna går inte att fälla med något utfall, eftersom `categories` sätts till `[]` i samma gren. Vyn ritar då inga rader, och `categoryUsage` läses bara för rader som ritas. Kravet står i specen utan mutation och utan någon rad under "Det testerna inte kan pröva".
**Varför:** Raderna skrevs för att följa regeln i lärdomen 2026-11-25, att tillstånd som hör till ett konto ska nollställas. Ingen prövade om nollställningen gav något utfall som går att se. Det är samma fall som posten 2026-09-04 om de två konstruktionerna i `storage.js`: en gren som inget utfall skiljer från sin frånvaro.
**Regel framåt:** Ett krav på en nollställning ska antingen ha en indata där det syns om raden saknas, och då en mutation i kravlistan, eller stå under "Det testerna inte kan pröva" med skälet utskrivet. Här betyder det skälet att `categories` är `[]` i samma gren. Arkitekten avgör vilket av de två som gäller och skriver in det. Varje rad som ett paket lägger till i en `catch` eller i en gren för ett fel ska mutationsprövas och redovisas, också när specen föreskriver raden ordagrant.

### 2026-11-30 — dokumentation: texten för DELETE på en standardkategori säger "bara döljas" också om kategorier som inte kan döljas
**Vad gick fel:** `DELETE /api/kategorier/<nyckel>` på en standardkategori ger `400 { error: 'Standardkategorier kan inte tas bort, bara döljas.' }`. `handleRemoveCategory` i `src/server/api.js` svarar så för varje standardkategori (`result.status === 'standard'`), och `ARKITEKTUR.md` har samma rad i API-tabellen och i "Texter mot användaren". Sedan paket 7 gäller det också de fyra reservkategorierna, som inte kan döljas, och sedan paket 8 också Sparmål (beslut 46). För de fem nycklarna säger texten alltså något som servern själv avvisar.
**Varför:** Beslut 46 lade till ett undantag från regeln "standardkategorier kan döljas". Sökningen efter regelns nyckelord ("bara döljas") gjordes inte i texterna mot användaren, och undantaget för reservkategorierna i paket 7 hade samma lucka. Det är samma fel som posten 2026-11-23 ("beslut 40, 42 och 43 skrevs in i egna stycken, men tre allmänna regler i samma avsnitt säger fortfarande emot dem").
**Regel framåt:** När ett beslut gör en kategori odöljbar ska `grep -n "döljas" ARKITEKTUR.md src/server/api.js src/core/category.js` köras, och varje användartext som lovar att något kan döljas ska läsas mot de kategorier som inte kan döljas. Arkitekten ska antingen ge reservkategorierna och Sparmål en egen text vid borttagning, eller skriva om texten så att den inte lovar döljning, till exempel `Standardkategorier kan inte tas bort.`.

### 2026-12-01 — dokumentation: spec 9 säger att en återkommande räkning aldrig har paid_at, men updateBill behåller paid_at när intervallet ändras
**Vad gick fel:** Återfall av posten 2026-11-23 ("skälet för betalda förekomster när räkningen förfaller efter migreringsmånaden bygger på en läsning av bills.js som inte stämmer"). Underlagstabellen i "Spec 9: räkning och fast kostnad som en post" i `ARKITEKTUR.md` svarar "Nej" på frågan "Har en återkommande räkning någonsin `paid_at` satt?", och tillståndstabellen bygger på det: "Ett återkommande `interval` med `paid_at` satt skrivs aldrig av koden (se underlaget); steget läser inte `paid_at` för en återkommande räkning". Men `SQL_UPDATE_BILL` i `src/server/bills.js` skriver `interval` utan att röra `paid_at`, och vägen `PUT /api/rakningar/<id>` (`handleUpdateBill`) når den. En körning mot en databas i minnet visar det. Först `addBill` för en engångsräkning, sedan `markBillPaid` med `now` `2026-12-01T11:00:00.000Z`, sedan `updateBill` med `interval: 'monthly'`. Utfallet blev `[{"id":"b1","interval":"monthly","paid_at":"2026-12-01T11:00:00.000Z","due_date":"2026-12-10"}]`. Räkningssteget skulle föra över raden som en obetald återkommande räkning, ta bort den ur `bills` och tappa betaldatumet utan spår, trots beslut 30 ("När den markeras som betald sparas betaldatumet").
**Varför:** Underlaget gick igenom de satser som *sätter* `paid_at` (`SQL_INSERT_BILL`, `SQL_MARK_BILL_PAID` och `SQL_MOVE_BILL_FORWARD`), men inte den sats som ändrar en annan kolumn och lämnar `paid_at` orörd. Den förra postens regel säger "sökning efter varje skrivning av fältet". En `UPDATE` som byter `interval` ändrar villkoret för vad `paid_at` betyder, och därför är den en sådan skrivning, men den lästes inte så.
**Regel framåt:** Ett "aldrig" eller "Nej" i en underlagsrad om en kombination av kolumner, som här `interval IS NOT NULL` och `paid_at IS NOT NULL`, ska bygga på en sökning efter varje `UPDATE` och `INSERT` som skriver **någon** av kolumnerna (`grep -n "UPDATE bills\|INSERT INTO bills" src/server/bills.js`). För varje träff ska det skrivas ut om satsen kan ge kombinationen. Kan den det ska raden ändras, och tillståndstabellen ska få en rad för fallet med ett testfall. Konkret ska spec 9 ange vad räkningssteget gör med en återkommande räkning med `paid_at` satt, till exempel en rad i `bill_payments` för förekomsten på `due_date`, eller att den förs över som obetald med skälet utskrivet. Testet i (RS7) ska skapa raden genom `updateBill`, eller med SQL med samma värden.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-01 — test: kravlistan i spec 9 saknar direkta testpunkter för fyra exporter i src/core/bill.js, och deras enda tester tas bort i paket 11
**Vad gick fel:** Återfall av posten 2026-11-23 ("kravlistan i spec delsteg 1 saknar direkta testpunkter för fyra exporter som Klar när för paket 7 och 8 kräver"). Klar när för paket 10 i `PLAN.md` kräver "Varje export har ett direkt test". Spec 9 gör `checkRemindDays`, `checkBillDueDate`, `checkBillReference` och `BILL_REFERENCE_MAX_LENGTH` till exporter i `src/core/bill.js` ("Ägarna i kärnan"). Ingen punkt (RK1)–(RK11) prövar dem direkt. (RK5) prövar B4, B6 och B7 genom `validateMonthItemDraft` och `validateTemplateDraft`. De tester som i dag når `checkRemindDays` och `checkDueDate` går genom `validateBillDraft`, och dem tar paket 11 bort ("Testerna för `nextBillDueDate` och `validateBillDraft` i `tests/bill.test.js` tas bort").
**Varför:** Kravlistan skrevs per regel (B1–B8) och inte per export i gränssnittsblocket. Ingen jämförde exporterna i "Ägarna i kärnan" med punkterna för `tests/bill.test.js`.
**Regel framåt:** Innan en kravlista lämnas vidare ska varje export som specen lägger till sökas i kravlistans rader för modulens egen testfil, med `grep -c "<exportnamn>"` över kravlistan, och varje export utan träff ska få en punkt. Konkret ska spec 9 få en punkt i `tests/bill.test.js` som anropar `checkRemindDays`, `checkBillDueDate` och `checkBillReference` direkt, med gränserna 0, 30, 31, `'5'`, `''`, `null`, 60 och 61 tecken, och som kräver `BILL_REFERENCE_MAX_LENGTH === 60`. Varje rad ska ha en mutation.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-01 — dokumentation: "Befintliga tester som ändras, paket 11" utelämnar (a2) i tests/db-migrations.test.js, som går sönder när BILLS_STEP läggs till
**Vad gick fel:** Återfall av posten 2026-11-23 ("spec delsteg 1 kräver startmånad och today i paket 5 men räknar inte upp de befintliga tester som då går sönder"). Spec 9 gör `MIGRATION_STEPS` till `[CATEGORIES_STEP, BILLS_STEP]` och `SCHEMA_VERSION` till `4`. Under "Befintliga tester som ändras" nämns bara (d) i `tests/db-migrations.test.js`. Testet `(a2) en databas i version 2 öppnas med förvalda alternativ: versionen är 3 och varje rad finns kvar` (rad 141) öppnar med förvalda steg. Det kräver `[{ version: 3 }]` och kräver att varje rad i `bills`, `templates` och `month_items` är oförändrad utom kategorin. Efter paket 11 blir versionen `4`. Räkningen `bi` i `fyllVarjeTabell` (rad 89) förs över och tas bort ur `bills`, och raderna får kolumnerna `is_bill`, `remind_days`, `bill_reference` och `original_due_on`. Klar när för paket 11 säger att befintliga tester "ändras bara enligt 'Befintliga tester som ändras', paket 11", så byggaren kan inte både följa specen och få `fail 0`. Testet läser dessutom dagens datum ur klockan (`TYST` saknar `today`), så räkningens tillstånd beror på körningsdagen.
**Varför:** Listan räknade upp de tester som nämner `SCHEMA_VERSION` och `MIGRATION_STEPS` med namn. Den räknade inte upp de tester som öppnar en databas med förvalda steg och jämför rader eller version, och ingen sökte efter dem.
**Regel framåt:** När en spec lägger till ett migreringssteg ska arkitekten söka efter varje test som öppnar en databas utan `steps` eller med `MIGRATION_STEPS`. Sökningen är `grep -n "medDatabas(target, TYST\|openDatabase([^,)]*)\|steps: MIGRATION_STEPS\|version: 3" tests/*.js`, och varje träff ska föras in under "Befintliga tester som ändras" med det nya förväntade utfallet. Här gäller det (a2), med versionen `4`, de nya kolumnerna, ett utsatt `today` och vad som händer med raden `bi`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-01 — test: matchningsvillkoret V1 kan inte avgöra något fall, och V4:s gren för egna kategorier har inget testfall
**Vad gick fel:** Återfall av posten 2026-11-23 ("historiktestet saknar fall för fyra av matchningens villkor"). Den postens regel säger: "Ett villkor som inget fall kan avgöra stryks ur regeln, eller så skrivs det ut varför det står kvar." Tabellen "Matchningen, villkor för villkor" i spec 9 har rubriken "Testfall som inte kopplas; i det första avgör bara villkoret". För V1 ("räkningen är återkommande") stämmer inte det. `templates.interval` är `TEXT NOT NULL` (`src/server/db.js` rad 104), så en engångsräkning med `interval` lika med `NULL` fälls alltid av V6 (`V.interval ===` räkningens `interval`). Tas V1 bort ändras alltså inget utfall. Mutationen i raden, "en engångsräkning kopplas mot en engångsutgift", tar inte bort V1. Den lägger till en ny matchning mot `month_items`. Dessutom har V4 två grenar: typen ur `STANDARD_CATEGORIES` och typen ur kontots rad i `categories`. Varje testfall i V4 och (RS2) använder en standardkategori, så mutationen "läs bara `STANDARD_CATEGORIES`", som gör att en mall i en egen kategori av typen `fixed` aldrig kopplas, passerar varje föreskrivet test.
**Varför:** Villkoren numrerades efter användarens ord ("bara en återkommande fast kostnad"), och för varje villkor skrevs ett testfall som *ser ut* att handla om det. Ingen frågade om ett annat villkor redan avgör samma fall, och ingen frågade om ett villkor har mer än en gren.
**Regel framåt:** För varje rad i en tabell med villkor ska specen visa ett indata där **bara** den raden är falsk, och den mutation som står i raden ska vara borttagningen av just det villkoret. Går ett sådant indata inte att skapa, som för V1 bredvid V6, ska raden strykas eller märkas "täcks av V6", med skälet utskrivet, som för villkoret om slaget `expense`. Ett villkor med flera grenar, som standardnyckel och egen kategori, ska ha ett testfall per gren. Konkret ska V4 få ett fall där en mall i en egen kategori av typen `fixed` kopplas, och mutationen "läs bara `STANDARD_CATEGORIES`" ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-01 — process: spec 9 smalnar av beslut 20 om listan Kommande räkningar utan att fråga användaren
**Vad gick fel:** Återfall av posten 2026-11-23 ("grundspecen för del 13 tolkar om tre användarsvar utan att fråga"). Användarens beslut 20 lyder: "Listan 'Kommande räkningar' visar alla poster som är markerade som räkning, sorterade på förfallodag". `upcomingBills` i spec 9 tar bort varje betald förekomst och varje betald engångspost. Regel 1 och 2 kräver "saknar rad i `payments`", och följden "en betald förekomst visas inte" står uttryckligen i spec 9. En engångsräkning i R8 (betald, `m` lika med eller efter `M`) är alltså en post med `is_bill = 1` som aldrig visas i listan. Beslutsloggen motiverar valet med "det är dagens beteende" och hänvisar till lärdomen om att inte vidga ett svar. Ordet "alla" i svaret blev "obetalda", och ingen fråga ställdes. Kortets tomtext `Inga obetalda räkningar.` bygger på samma tolkning.
**Varför:** Dagens beteende användes som facit för hur svaret skulle läsas. Men svaret gavs om den nya modellen och nämner inget filter på status.
**Regel framåt:** När en regel i specen tar bort något som användarens ord räknar in ("alla poster"), ska avgränsningen ställas som en fråga utan förval innan regeln binds, även om den motsvarar dagens beteende. Konkret ska arkitekten fråga användaren om listan Kommande räkningar ska visa betalda förekomster, till exempel för innevarande månad, eller bara obetalda. Tills svaret finns ska regel 1 och 2 i `upcomingBills`, tomtexten och (RK9):s mutation "en betald förekomst tas med" stå som "avgörs av frågan".

### 2026-12-01 — dokumentation: notisens "Villkoret, exakt" ger notisen till ett konto vars enda räkning kopplades, när kopplingen delar mallversionen
**Vad gick fel:** "Engångsnotisen om räkningarna" i `ARKITEKTUR.md` säger: "**Villkoret, exakt:** kontot får notisen om och endast om räkningssteget skapade minst en ny rad i `month_items` eller `templates` för kontot". Därefter står "det vill säga minst en rad i `migration_log` … med `to_value` lika med `new_template`, `new_month_item` eller `overdue_month_item`". Steg 2 under "Kopplingen" i spec 9 delar `V` när `V.from_month` inte är `F`, och "en ny version skrivs med ett nytt `id`", alltså en ny rad i `templates` för en räkning som bara kopplades (`to_value` `linked`). Den första lydelsen ger då notisen till konto A, "vars enda räkning kopplas", vilket beslut 38 förbjuder ("Om allt kopplades … behövs ingen notis"). Den andra lydelsen ger den inte. Testfallet för konto A anger inte om mallens version delas, så testet kan inte skilja de två lydelserna åt.
**Varför:** Villkoret skrevs innan delningen ingick i kopplingen. Ingen kontrollerade om två formuleringar som sägs vara likvärdiga ("det vill säga") gav samma svar för varje rad i tillståndstabellen.
**Regel framåt:** Ett villkor som skrivs två gånger i samma mening ("X, det vill säga Y") ska prövas mot varje rad i tillståndstabellen, och varje rad där X och Y ger olika svar stoppar specen. Här ska "en ny rad i `month_items` eller `templates`" strykas och villkoret bara skrivas med `migration_log`. Konto A ska ha en mall vars version börjar före `m`, så att kopplingen delar den. Mutationen "notisen avgörs av om steget skrev en rad i `templates`" ska ge `EXIT=1` med fallets kryssrad.

### 2026-12-01 — test: Klar när för paket 12 och (RG6) kräver vytester av summor och notistexter som servern räknar ut, och sådana tester kan inte fällas av gränssnittets kod
**Vad gick fel:** Klar när för paket 12 i `PLAN.md` kräver bland annat att "månadens totalsumma i vyn är densamma med och utan dem (svar 4a)", att en räkning med en senare förfallomånad "räknas inte i innevarande månads totalsumma i vyn (svar 3a)", att en förfallen förekomst för en hoppad månad "räknas en gång i innevarande månads totalsumma i vyn" och att notisen visas för rätt konton med rätt månad (5b, 41 och 44), "Varje fall har ett testfall". (RG6) i spec 9 kräver på samma sätt att "månadens totalsumma i vyn är densamma för en mall med växeln på och av". Men vyn räknar inga summor. `renderTotals(body.totals ?? {})` i `src/web/app.js` visar de `totals` som `GET /api/manad/<månad>` ger, och notisens text kommer ur `GET /api/notiser`. `tests/app.test.js` kör med en attrapp för `fetch`, så testet bestämmer själv summorna och texten som vyn sedan visar. Ingen mutation i `app.js` kan få ett sådant test att falla, och (RG6) har ingen mutation för just den delen. Spec 9 lägger reglerna i `readMonth` och räkningssteget och prövar dem i (RS1), (RS5), (RS7) och (RS8), och RG-listan har med rätta ingen punkt för dem. Det är `PLAN.md` som säger emot specen.
**Varför:** Klar när för paket 12 skrevs innan spec 9 bestämde var summan räknas. Varje användarsvar fördes in som ett krav på "vyn", och ingen kontrollerade om vyn har någon kod som kan bryta mot kravet.
**Regel framåt:** Ett krav på ett gränssnittstest får bara gälla något som gränssnittets egen kod räknar ut eller väljer. Visar vyn ett värde ordagrant från servern ska kravet peka på serverns testpunkt. Konkret ska projektledaren skriva om Klar när för paket 12 så att 4a, 3a, 5b och beslut 40–42 hänvisar till (RS1), (RS5), (RS7) och (RS8), och arkitekten ska stryka andra halvan av (RG6) eller skriva den mot ett test som kör `app.js` mot en riktig server. För varje krav på "vyn" ska kontrollen vara att peka ut raden i `app.js` som räknar fram värdet, och en mutation av den raden. Finns ingen sådan rad hör kravet inte till paketet.

### 2026-12-01 — dokumentation: stycket om landningssidan står mitt i tabellen "Landningssidan och sidfoten" och klyver den i två
**Vad gick fel:** I spec 9 i `ARKITEKTUR.md` sattes stycket "**Stycket på landningssidan, bindande ordagrant efter paket 12** (beslut 47)", med sitt kodblock och meningen "Del 4:s rad T23 skrivs om …", in efter raden för T23 och före tabellens sista fyra rader. De fyra raderna står därför utan rubrik och syns inte som en tabell: priskortet, sidfoten, `integritet.html` och `og:image:alt` (`ARKITEKTUR.md` rad 27826–27829 i den frysta kopian). En läsare som letar efter tabellens rader ser bara fem av nio.
**Varför:** Stycket lades till efter beslut 47 direkt efter den rad det gällde. Ingen läste om tabellen som helhet efter infogningen.
**Regel framåt:** Ett nytt stycke som gäller en tabellrad läggs efter hela tabellen och hänvisar till raden. Kontrollen efter varje infogning i ett avsnitt med en tabell är att varje rad som börjar med `|` efter rubrikraden står i ett sammanhängande block utan tomma rader. Kör `awk` över avsnittet och kräv att ingen rad som börjar med `|` följer på en rad som varken är tom eller börjar med `|`.

### 2026-12-01 — dokumentation: R11 skrevs in i spec 9, men reglerna under "Räkningsflytten" och tabellen "Vad som händer med dagens data" säger fortfarande att ingen återkommande räkning ger en rad i bill_payments
**Vad gick fel:** Återfall av posten 2026-11-23 ("beslut 40, 42 och 43 skrevs in i egna stycken, men tre allmänna regler i samma avsnitt säger fortfarande emot dem"). Beslut 51 och R11 i spec 9 kräver en rad i `bill_payments` för en återkommande räkning med `paid_at` satt, i R1 till R6. Men tre andra ställen i `ARKITEKTUR.md` utesluter det utan undantag:
- Punkt 2 under "Räkningsflytten: regler och underlag för spec 9", fallen för återkommande räkningar med `m` lika med, senare än och före `M`: "Ingen rad skrivs i `bill_payments`", "ingen rad skrivs i `bill_payments`" och "utan rader i `bill_payments`".
- Meningen "ingen rad skrivs i `bill_payments` för en förekomst som koden inte visar är betald".
- Raden `bill_payments` i "Vad som händer med dagens data": "Räkningssteget skriver en rad bara för en engångsräkning med `m` lika med eller senare än `M` som har `paid_at`".

Avsnittet "Räkningsflytten" säger själv att "Där reglerna här och spec 9 beskriver samma sak ger de samma svar". Här ger de olika svar.
**Varför:** Rättelsen sökte efter `skrivs aldrig av koden` och de andra fraserna från fynden. Den sökte inte efter nyckelordet i den nya regeln (`bill_payments`) över de avsnitt som spec 9 bygger på.
**Regel framåt:** När en ny tillståndsrad skapar ett undantag ska undantagets nyckelord sökas i hela del 13 i samma ändring, här med `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -n -i "bill_payments"`. Varje träff som anger regeln utan undantag ska skrivas om till "utom R11 (beslut 51)", eller få en hänvisning till R11 på samma rad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-01 — dokumentation: två ersättningar i rättelsen av spec 9 sattes in mitt i befintlig text utan att meningen lästes om
**Vad gick fel:**
- **PLAN.md:** Klar när för paket 12 lyder nu "visar dem som förfallna, med samma markering, Att månadens summa är densamma med och utan dem (svar 4a), …". En ersättning med versal inledning har satts in efter ett kommatecken, och den ursprungliga meningen avslutas aldrig.
- **ARKITEKTUR.md:** I (RS7) sattes texten om R11 in först i kolumnen "Prövar". Den slutar med "Mutationerna: …; raden får månaden `M` i stället för `m` (fälls av (i) och (ii)); tabellen "Varje rad i `bills`, per tillstånd": för R1 till R10 …". Beskrivningen av vad R1 till R10 prövar läses därför som en femte mutation, och kolumnen "Mutationer" saknar R11:s fyra mutationer.
**Varför:** Ersättningarna skrevs som strängar och sattes in där de första orden passade. Ingen läste om den färdiga meningen eller cellen.
**Regel framåt:** Efter varje insatt ersättning ska hela meningen eller tabellcellen läsas från början till slut och klistras in i redovisningen. Varje mutation i en kravpunkt ska stå i kolumnen "Mutationer", aldrig i kolumnen "Prövar". Konkret ska meningen i Klar när för paket 12 avslutas med punkt före "Att", och R11:s fyra mutationer ska flyttas till kolumnen "Mutationer" i (RS7).

### 2026-12-01 — dokumentation: R11 i kombination med R4 bryter mot "ingen räkning försvinner", eftersom räkningen bara finns kvar som en rad i bill_payments
**Vad gick fel:** Spec 9 säger under tillståndstabellen: "Varje rad hamnar i exakt ett tillstånd, och ingen rad försvinner: antingen står den kvar (R9) eller så finns räkningen efter steget som en förekomst med sitt `due_date`". "Test: ingen räkning försvinner" kräver dessutom att exakt ett av villkoren (a), (b) och (c) gäller för varje räkning. Fall (ii) under (RS7) bryter mot båda. Räkningen har `due_date` `'2026-09-10'`, `interval` `'monthly'` och `paid_at` satt, och steget körs med `M` lika med `2026-11`. Den blir R4, och regeln för R11 gör `due_date` till "ingen förfallen förekomst". Den nya serien börjar i `M`, så `readMonth` för `2026-09` har ingen förekomst av den (villkor (b) är falskt). Den enda förfallna förekomsten har `original_due_on` `'2026-10-10'` (villkor (c) är falskt). Raden står inte heller kvar i `bills` (villkor (a) är falskt). Räkningen finns alltså bara kvar som en rad i `bill_payments` för `2026-09`, och den raden visas ingenstans. Ingen av meningarna nämner det fallet, och (RS4) säger inget om att dess testdata utesluter R11 med R4.
**Varför:** Regeln för R11 prövades mot sina egna testfall i (RS7). Den prövades inte mot de invarianter som tillståndstabellen och "Test: ingen räkning försvinner" redan uppställer för varje rad i `bills`.
**Regel framåt:** När en ny tillståndsrad läggs till ska varje invariant som påstår något om "varje rad", här "exakt ett av (a), (b) och (c)" och "ingen rad försvinner", prövas mot varje testfall för den nya raden. Varje testfall som bryter mot en invariant ska antingen ge invarianten ett villkor till eller få en ändrad regel. Konkret ska "Test: ingen räkning försvinner" få villkoret (d): "en rad i `bill_payments` för räkningens serie, månaden `m` och räkningens `paid_at` (R11)". Meningen under tillståndstabellen ska skrivas om på samma sätt. (RS4) ska ta med fall (ii) ur (RS7) i sin testdata.

### 2026-12-01 — dokumentation: kravet per rad för R11 skrevs in, men testets första mening och Klar när för paket 11 kräver fortfarande det gamla
**Vad gick fel:** Återfall av posten 2026-08-23 ("två facit i samma fil ger olika svar") och av posten 2026-11-23 om att Klar när i `PLAN.md` säger emot specen. Den nya rubriken "Kravet per rad, rättat 2026-12-01" i `ARKITEKTUR.md` säger att i R11 är både (b) och (d) sanna utanför R4. Men testets första mening, strax ovanför, säger fortfarande: "prövar testet, efter steget, att exakt ett av följande gäller". Samma stycke ger alltså två svar för R11 kombinerat med R1–R3, R5 och R6.

Klar när för paket 11 i `PLAN.md` kräver dessutom "att varje räkning finns kvar med samma belopp och förfallodag och med samma namn jämfört med `sameBillName` … (RS4)". För R11 kombinerat med R4 finns räkningen bara som en rad i `bill_payments` med serie, månad och `paid_at`, alltså utan namn och belopp, vilket spec 9 nu uttryckligen säger. Själva regeln för R11 med R1–R6 är rätt. Varje kombination ger (d) sant och (a) och (c) falska, och (b) är sant utom i R4, eftersom en rad i R11 alltid har `anchor_date` lika med `due_date` (`updateBill` skriver båda). (RS16) föreskriver tabellen `bill_payments` i exporten.
**Varför:** Kravet skrevs in som ett nytt stycke som ersätter det gamla. Den mening som stycket ersätter lästes inte om, och raden i `PLAN.md` som citerar samma krav lämnades inte till projektledaren.
**Regel framåt:** När ett krav skrivs om i ett nytt stycke ska den mening det ersätter ändras i samma ändring, till exempel så här: "prövar testet kravet per rad nedan". Ett ersatt krav får aldrig stå kvar oförändrat ovanför sin ersättning. Varje krav i `PLAN.md` som citerar det ändrade kravet ska sökas upp i samma ändring och skrivas om, här med `grep -n "finns kvar med samma belopp" PLAN.md`. För Klar när för paket 11 ska det stå "med undantaget för R11 kombinerat med R4 i spec 9", och raden lämnas till projektledaren.

### 2026-12-01 — test: sju delvillkor och fält i upcomingBills och checkBillMonth överlever mutation, för att testdatan har en serie, en versionsordning och remindDays 3 överallt
**Vad gick fel:** Återfall av posterna 2026-09-16 ("datumkolumnen … kan bytas mot startDate") och 2026-11-17 ("fyra delvillkor i publicBaseUrl överlever mutation"). Mutationerna kördes en i taget i en kopia under scratchpad (`granskning10`) med `timeout 300 node --test tests/bill.test.js tests/item.test.js tests/dates.test.js tests/budget.test.js`, och var och en gav `EXIT=0` och `fail 0`. I `src/core/bill.js`: (M1) `if (compareIsoDates(dueDate, today) >= 0) {` → `> 0`; (M2) `const series = versions.filter((version) => version.seriesId === seriesId);` → `const series = versions;`; (M3) `.map((version) => version.fromMonth).sort(compareMonths)[0];` → `[0].fromMonth;`; (M5) `remindDays: version.remindDays,` → `remindDays: REMIND_DAYS_DEFAULT,`; (M6) `billReference: version.billReference` → `billReference: null`; (M7) `remindDays: fields.remindDays` i `occurrence` → `REMIND_DAYS_DEFAULT`; (M8) `remindDays: item.remindDays,` → `REMIND_DAYS_DEFAULT,`. I `src/core/item.js`: (M9) `if (isBill !== true || !isValidIsoDate(occurredOn)) {` → `if (!isBill || …`. Utfallen syns för användaren, körda med `today` `2026-11-05`: med M1 ger en serie med förfallodag i dag också nästa månads förekomst (`2026-11-05` och `2026-12-05` i stället för bara `2026-11-05`); med M2 försvinner serien `Hyra` med förfallodag `2026-11-25` när kontot har två serier, och `El`s datum visas två gånger; med M3 och versionerna i ordningen `[v2 från 2026-10, v1 från 2026-08]` försvinner de förfallna förekomsterna `2026-08-10` och `2026-09-10`, alltså det beslut 37 kräver; med M5 eller M7 får en räkning med `remindDays` 10 och förfallodag om fem dagar status `kommande` i stället för `paminnelse`; med M6 försvinner `billReference` `'OCR 9'` ur raden. Testerna i (RK9) har en enda `seriesId`, versionerna alltid i stigande `fromMonth`, `remindDays` 3 (lika med `REMIND_DAYS_DEFAULT`) för varje version och post, `billReference` `null` för varje version och ingen förekomst på `today`. (RK6) prövar `checkBillMonth` bara med `isBill` `false` och `null`, aldrig med ett sanningsvärde som inte är `true`. Byggarens 112 mutationer hade ingen av raderna.
**Varför:** Testdatan valdes för att visa reglerna i (RK9) och inte för att skilja varje fält och varje villkor i koden från ett närliggande värde. Två fält som är lika i all testdata (`remindDays` och förvalet, `billReference` och `null`) går inte att skilja åt, en lista med ett element kan inte visa att den filtreras, och en lista i rätt ordning kan inte visa att den sorteras. Mutationslistan skrevs ur kravlistan och inte ur `git diff HEAD -- src/core/bill.js`, som lärdomen 2026-09-12 kräver.
**Regel framåt:** I (RK9) ska testdatan ha två serier med olika `seriesId`, namn och datum; versionerna ska ges i omvänd `fromMonth`-ordning i minst ett fall; minst en version och en post ska ha `remindDays` skilt från 3 och ett datum där det ger `paminnelse` i stället för `kommande`; minst en version ska ha `billReference` satt; och ett fall ska ha en förekomst med `dueDate` lika med `today`, med kravet att den är seriens enda rad efter `today`. (RK6) ska pröva `checkBillMonth('true', …)` och `checkBillMonth(1, …)` med en månad som inte stämmer och kräva `null`. Mutationerna M1–M3 och M5–M9 ovan förs in i (RK6) och (RK9) i `ARKITEKTUR.md` och ska ge `EXIT=1` med punktens egen kryssrad. Generellt: för varje fält i ett returobjekt ska testdatan ha ett värde som skiljer sig från varje förval och varje annat fält.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-01 — process: byggaren körde paket 10:s mutationer mot sju testfiler, fast kravlistan kräver hela sviten
**Vad gick fel:** Kravlistan i spec 9 i `ARKITEKTUR.md` säger "Varje mutation körs en i taget i en kopia av trädet (aldrig i `src/`), mot hela sviten med `timeout 900 npm test`". Byggarens skript `scratchpad\p10\kor.cjs` kör `spawn(process.execPath, ['--test', ...FILER])` med `FILER` lika med `tests/goal.test.js`, `tests/bill.test.js`, `tests/item.test.js`, `tests/dates.test.js`, `tests/budget.test.js`, `tests/months.test.js` och `tests/names.test.js`. Redovisningen nämnde avvikelsen, men den lämnades inte till arkitekten innan paketet redovisades. Ingen av de mutationer som granskningen fann överlevande hade fällts av en hel svit heller, men en mutation som fälls bara av en annan testfil (till exempel `tests/month-api.test.js`, som läser valideringens värde genom API:t) skulle ha räknats som överlevd.
**Varför:** En körning av hela sviten tar flera minuter per mutation, och byggaren valde de filer som importerar de ändrade modulerna. Valet är rimligt men är en avvikelse från en bindande mening, och det fattades av byggaren ensam. Samma ordningsfel som posten 2026-10-10 ("två val på rapportvägen byggdes … utan att ARKITEKTUR.md avgjort dem").
**Regel framåt:** Vill byggaren köra mutationer mot ett urval av testfiler lämnas frågan till arkitekten innan körningen, och arkitekten skriver in urvalet i kravlistan med regeln för hur det väljs, till exempel "varje testfil som importerar den ändrade modulen direkt eller indirekt, räknat med `grep -rln "from '../src/core/<modul>.js'" tests` och samma sökning för varje modul som importerar den". Annars körs varje mutation mot hela sviten, och kommandot står i redovisningen.

### 2026-12-01 — process: Klar när för paket 10 i PLAN.md räknar upp (RK1)–(RK11) och saknar compareBillOccurrences, fast spec 9 lade till (RK12) och (RK13)
**Vad gick fel:** Återfall av posterna 2026-11-23 ("Klar när för paket 1, 2 och 7 i PLAN.md säger emot grundspecen …") och 2026-11-25 ("arkitektens nya undantag … står i ARKITEKTUR.md men inte i PLAN.md:s Klar när för paket 5"). Kravlistan i spec 9 har (RK12), tillagd efter granskningen av spec 9, och (RK13), tillagd i beslutsloggens post "Avgjort 2026-12-01 efter byggarens redovisning av paket 10" när jämföraren exporterades. Klar när för paket 10 i `PLAN.md` rad 681 kräver fortfarande "Varje punkt (RK1)–(RK11) i kravlistan i spec 9 finns", och uppgiftens lista över exporter i `src/core/bill.js` saknar `compareBillOccurrences`. Läst bokstavligt prövar granskaren av paket 10 alltså inte (RK12) och (RK13) mot Klar när.
**Varför:** Avgörandena om (RK12) och (RK13) fördes in i `ARKITEKTUR.md` av arkitekten, och raden i `PLAN.md` lämnades inte till projektledaren. Ingen sökning efter `(RK1)–(RK11)` i `PLAN.md` gjordes när kravlistan växte.
**Regel framåt:** När en punkt eller en export läggs till i en kravlista eller ett gränssnitt i `ARKITEKTUR.md` körs `grep -n "<första punkten>)–(<sista punkten>\|<modulens fil>" PLAN.md` i samma omgång, och varje träff i paketets "Uppgift" och "Klar när" skrivs om innan paketet går till granskaren. Konkret ska raden för paket 10 säga "(RK1)–(RK13)" och räkna upp `compareBillOccurrences` bland exporterna i `src/core/bill.js`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — test: delningen av mallversionen kan lämna kvar en override i just månaden F utan att något test faller, och summan för m ändras
**Vad gick fel:** Återfall av posterna 2026-11-17 ("varje gräns i en kvantifierare ska ha tabellrader på båda sidor om gränsen") och 2026-11-18 ("'utanför' har två sidor men prövades på den ena"). Steg 2 under "Kopplingen, när V2 till V10 gäller" i `ARKITEKTUR.md` spec 9 flyttar varje rad i `overrides` med `month >= F` till den nya versionen. Mutationen `AND template_id = ? AND month >= ?` → `AND template_id = ? AND month > ?` i `SQL_MOVE_OVERRIDES` i `src/server/migration-bills.js`, körd i en kopia under scratchpad med `timeout 300 node --test tests/bill-migration.test.js`, gav `ℹ fail 0` och `EXIT=0`. Fallet är nåbart och syns: konto med mallen El (`electricity`, 500 kr, `start_date` `'2026-01-15'`, från `'2026-01'`), en rad i `overrides` i `'2026-10'` med beloppet 600 kr, och räkningen El på 600 kr med `due_date` `'2026-10-15'`, månadsvis, steget kört med `today` `'2026-11-20'`. V7 läser beloppet i `m` ur overriden och kopplar, och versionen delas vid `F = '2026-10'`. Med koden är `readMonth` för `'2026-09'`, `'2026-10'` och `'2026-11'` oförändrad (granskarens test passerade). Med mutationen blir overriden kvar på den gamla versionen, som slutar i `'2026-09'`, och testet föll med `AssertionError [ERR_ASSERTION]: 2026-10`: summan för en passerad månad ändras, vilket beslut 22 förbjuder. (RS1):s mutation "delningen flyttar inte `overrides` med `month >= F`" prövas bara med overrides i `M`, alltså strikt efter `F`.
**Varför:** Testfallen för `overrides` valdes efter kravet från granskningen 2026-11-23 (en override i `M`, en hoppad i `m`, ett ändrat belopp i `m` som inte matchar). Det fall där en override i `m` *själv* gör att räkningen matchar, och därmed ligger exakt på delningens gräns, fanns inte, så `>=` och `>` gav samma utfall för all testdata.
**Regel framåt:** En jämförelse mot en gränsmånad i SQL (`month >= F`, `from_month > ?`, `to_month >= ?`) ska ha ett testfall med en rad exakt på gränsen och ett strikt efter, och mutationen som flyttar gränsen ett steg (`>=` → `>`, `>` → `>=`) ska stå i mutationstabellen. För (RS1) betyder det fallet ovan, med kravet att `readMonth` för `m` är oförändrad, och mutationen `month >= ?` → `month > ?` ska ge `EXIT=1` med (RS1):s kryssrad. Skriv raden i `ARKITEKTUR.md` först.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — test: varje räkning i tests/bill-migration.test.js har created_at lika med stegets now, så sex skrivningar av created_at överlever mutation
**Vad gick fel:** Återfall av posterna 2026-09-16 ("datumkolumnen ... kan bytas mot startDate") och 2026-11-25 ("kategoristeget kan läsa sin månad ur now i stället för today, eftersom testdatan har samma månad i båda"). Raden `created_at` i tabellen "Varje kolumn i `bills` (bindande)" i `ARKITEKTUR.md` spec 9 säger: ny mallserie och ny engångspost får räkningens `created_at`, den förfallna förekomsten i R10 räkningens, i R4 och R1h stegets `now`, och en delad version stegets `now`. Hjälpfunktionen `räkning` i `tests/bill-migration.test.js` har `created = NU`, och `NU` är också stegets `now`; inget anrop sätter något annat. Sex mutationer i `src/server/migration-bills.js` kördes var för sig i en kopia under scratchpad med `timeout 300 node --test tests/bill-migration.test.js`, och alla gav `ℹ fail 0` och `EXIT=0`: R10:s `insertOverdue(..., 'other_variable', bill.created_at)` → `context.now`; R4:s `insertOverdue(..., 'other_fixed', context.now)` → `bill.created_at`; R1h:s `insertOverdue(query, bill, M, dueDate, V.category, context.now)` → `bill.created_at`; R7/R8:s `'other_variable',\n    bill.created_at,` → `context.now`; den nya mallseriens `null,\n    bill.created_at,` → `context.now`; den delade versionens `V.to_month,\n      context.now,` → `bill.created_at`. Mutationen av `bill_payments.created_at` (`now` → `bill.paid_at`) fälls däremot, eftersom `paid_at` skiljer sig från `NU`.
**Varför:** Testdatan valdes för reglerna om tillstånd och summor, och ingen räkning fick ett `created_at` skilt från stegets tid. Två källor som är lika i all testdata går inte att skilja åt, vilket lärdomarna ovan redan säger; regeln tillämpades inte på kolumntabellen.
**Regel framåt:** I `tests/bill-migration.test.js` ska hjälpfunktionen `räkning` ha ett förval för `created` som skiljer sig från `NU` (till exempel `'2026-08-01T08:00:00.000Z'`), och ett testfall ska för varje kolumn i "Varje kolumn i `bills`" och varje tillstånd kräva det värde tabellen anger. De sex mutationerna ovan förs in i mutationstabellen för (RS7) och ska ge `EXIT=1`. Generellt: när en kolumntabell anger två möjliga källor för samma kolumn (räkningens värde eller stegets `now`) ska testdatan ha olika värden i de två källorna.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — test: ordningen created_at, id i räkningssteget skyddas av inget test, och V9-testets kommentar namnger en räkning som testet inte prövar
**Vad gick fel:** Steg 6 i "Ordningen i `up`, bindande" i `ARKITEKTUR.md` spec 9 för över raderna i `bills` "i ordningen `created_at`, sedan `id`", och V9 säger att bara den första i den ordningen kopplas. Mutationerna ` ORDER BY created_at, id` → ` ORDER BY id` och → ` ORDER BY id DESC` i `SQL_BILLS` i `src/server/migration-bills.js`, körda var för sig i en kopia under scratchpad med `timeout 300 node --test tests/bill-migration.test.js`, gav båda `ℹ fail 0` och `EXIT=0`. Kommentaren på `tests/bill-migration.test.js` rad 510 lyder "V9: den första räkningen (v9-b0) kopplades; den andra finns som ny mallserie", men assertionen på rad 511 räknar bara antalet versioner med `is_bill = 1` (`2`), och de två räkningarna i fallet `v9` är identiska utom `id`, så ingen assertion kan se vilken av dem som kopplades. Med `ORDER BY id DESC` kopplas den andra.
**Varför:** Testfallet byggdes för att visa att *en* räkning kopplas och *en* blir ny, inte *vilken*, och eftersom all testdata har samma `created_at` (se posten ovan) är ordningen bara synlig genom `id`. Kommentaren skrevs utan att mutationen av ordningen kördes, samma fel som posten 2026-08-23 ("en testkommentar får inte namnge vilken kontroll som fångar ett fall förrän mutationen har visat att det stämmer").
**Regel framåt:** När en regel säger "den första i ordningen X" ska testdatan ha element som skiljer sig i ett fält som syns efteråt (här `remind_days` eller `created_at`), i omvänd ordning mot `id`, och testet ska kräva att just den första enligt X kopplades. För V9: två räkningar med `created_at` i omvänd ordning mot `id` och olika `remind_days`, och kravet att den kopplade versionens `remind_days` är den första räkningens. Mutationerna ` ORDER BY id` och ` ORDER BY id DESC` förs in i (RS2):s mutationskolumn och ska ge `EXIT=1`.

### 2026-12-03 — gränssnitt: en räkning som sparas, ändras eller tas bort i formuläret syns inte i kortet Kommande räkningar förrän sidan laddas om
**Vad gick fel:** Paket 12 flyttade `+ Ny räkning` från det egna formuläret `#bill-form`, vars `submitBill` hämtade om listan med `await loadBills()` efter `201`, till `#item-form`, vars `submitForm` hämtar om med `loadMonthAndReport` (`loadMonth` och `loadReport`) och aldrig anropar `loadBills`. Detsamma gäller `removeItem` och ändringar genom `sendChange` med förvalet `reload = loadMonthAndReport`. Körd med den incheckade DOM-attrappen i en kopia under scratchpad: `+ Ny räkning`, namn `Tandläkare`, `950`, `health`, datum `2026-09-20`, `201`, gav anropen `["GET /api/manad/2026-09","GET /api/rapport/2026-09/12"]` och inget `GET /api/rakningar/<dag>`. Testet `GRANSKNING G1` gav `✖` med `kortet hämtades inte om`. Användaren som trycker `+ Ny räkning` i kortet och sparar ser alltså kortet stå kvar med `Inga obetalda räkningar.`. Påminnelsen och markeringen i vyn Översikt räknar inte med räkningen. En borttagen räkning står kvar i kortet, med en knapp `Markera som betald` för en post som inte finns.
**Varför:** Spec 9 beskriver omhämtningen bara för betalvägen ("efter `204` hämtas månaden och listan om") och säger ingenting om vad som hämtas efter en sparning, en ändring eller en borttagning i `#item-form`, nu när formuläret också skapar räkningar. Testet `+ Ny räkning sparar räkningen med POST och ritar om kortet ur en hämtning` ströks under "Befintliga tester som ändras", paket 12, punkt 7, och ersattes av (RG6) och (RG3). De prövar att formuläret öppnas och vad som skickas, men inte vad som hämtas efteråt. Kravet "kortet ritas om" försvann alltså med testet, utan att någon frågade om beteendet skulle finnas kvar.
**Regel framåt:** När ett test stryks för att en funktion flyttas ska varje assertion i det strukna testet räknas upp i specen, och för varje assertion ska det stå vilken ny punkt som prövar den eller varför den inte längre gäller. Konkret ska spec 9 säga att `submitForm`, `removeItem` och varje `sendChange` som ändrar en post hämtar om listan med `loadBills` när posten är, eller blir, en räkning. Det enklaste är att låta `loadMonthAndReport` också hämta listan. (RG6) ska få ett testfall: `+ Ny räkning`, spara, `201`, och kravet att ett `GET /api/rakningar/<dag>` följer och att kortet visar den nya raden. Mutationen som tar bort omhämtningen ska ge `EXIT=1`.

### 2026-12-03 — gränssnitt: ett sent svar på GET /api/rakningar för konto A ritar A:s räkningar och påminnelse i konto B:s session
**Vad gick fel:** `loadMe` startar `void loadBills()` utan att vänta på svaret, och `loadBills` skriver `#bill-list`, `#reminder-card`, `#reminder-text` och `latestReminders` när svaret kommer, utan att kontrollera att samma konto fortfarande är inloggat. `showLoginView` tömmer tillståndet vid utloggningen, men ett svar som kommer efter tömningen skriver över den. Körd med den incheckade DOM-attrappen i en kopia under scratchpad. Konto A:s hämtning av räkningarna fick vänta, A loggade ut, konto B loggade in och fick `200 { bills: [], reminders: [] }`, och därefter kom A:s svar med fyra räkningar och två påminnelser. Utfallet var `{"hidden":false,"text":"1 räkning har förfallit. 1 räkning förfaller snart.","rader":["El","Hyra","Tandläkare","Bredband"]}`, alltså A:s räkningsnamn och påminnelse synliga i B:s månadsvy, och testet `GRANSKNING G2` gav `✖`. Samma form finns i `loadNotices`, `loadGoals` och `loadReport`, som också startas med `void` vid inloggningen.
**Varför:** Lärdomarna 2026-11-25 och 2026-11-26 lade nollställningen av tillstånd per konto i `showLoginView` och prövade den med svar som kommer före kontobytet eller som hänger för det nya kontot. Ingen prövade ett svar för det *gamla* kontot som kommer efter kontobytet, och nollställningen kan inte skydda mot det, eftersom skrivningen sker efteråt.
**Regel framåt:** Varje `load…` i `app.js` som skriver tillstånd per konto ska bära en räknare för sessionen: `showLoginView` ökar en modullokal `accountEpoch`, varje `load…` läser värdet innan `fetch` och skriver ingenting om värdet har ändrats när svaret kommer (eller när `readJson` är klar). Testfallet är obligatoriskt för varje sådan funktion: konto A:s svar hålls kvar, utloggning, inloggning som konto B med ett tomt svar, därefter A:s svar, och kravet att B:s vy är oförändrad. Mutationen som tar bort jämförelsen ska ge `EXIT=1`. Arkitekten skriver regeln i spec 9 för `loadBills` och som en allmän regel för gränssnittet innan koden ändras.

### 2026-12-03 — gränssnitt: kontrollen av kontot omfattar åtta hämtningar, men downloadReport laddar ned konto A:s fil i konto B:s session
**Vad gick fel:** Återfall av posten 2026-12-03 ("ett sent svar på GET /api/rakningar för konto A ritar A:s räkningar och påminnelse i konto B:s session"), i rättelsen av den. Rättelsen lade `accountEpoch` i de åtta funktioner som tabellen "Svar för ett tidigare konto skrivs inte" i spec 9 räknar upp: `loadCategories`, `loadMonth`, `loadBills`, `loadNotices`, `loadGoals`, `loadReport`, `showOverview` och `refreshSettings`. En sökning efter varje funktion i `src/web/app.js` som väntar på `fetch` (`awk` på `await fetch(`) ger nitton funktioner. Bland de elva utan kontroll finns `downloadReport`, som efter svaret anropar `URL.createObjectURL(blob)` och `link.click()` och skriver i `#report-error`. Körd med den incheckade DOM-attrappen i en kopia under scratchpad: konto A klickade `Hämta som CSV`, svaret hölls kvar, A loggade ut och konto B loggade in, och därefter kom A:s svar `200` med en Blob. `GRANSKNING G3` gav `antal nedladdade blobar efter kontobytet: 1` och `✖`, alltså att A:s rapportfil laddades ned i B:s session. `GRANSKNING G4` gav, med A:s svar `500 { error: 'Konto A:s fel.' }`, `#report-error` lika med `"Konto A:s fel."` i B:s vy. Övriga funktioner utan kontroll (`submitForm`, `submitBudget`, `submitGoal`, `submitDeposit`, `sendChange`, `sendCategoryRequest`, `deleteAccountRequest`) skriver serverns text eller stänger ett formulär när ett sent svar kommer. Deras omhämtningar läser epoken efter väntan och hämtar därför B:s egna data. De sju mutationer jag körde på de kontroller som finns (epoken läst efter `fetch` i `loadBills`, `loadMonth` och `loadNotices`, raden `accountEpoch += 1;` borttagen, och `reloadAfterItemChange` tillbakabytt på tre sätt) gav alla `EXIT=1`.
**Varför:** Tabellen i specen räknade upp de funktioner som granskningen nämnde ("också `loadNotices`, `loadGoals` och `loadReport`") och de som startas vid inloggningen. Den räknade inte upp varje funktion som väntar på ett svar och sedan skriver i DOM. Regeln skrevs alltså som en lista över namn och inte efter rollen. Det är samma fel som posterna 2026-10-14 (FA4 läser en fast lista med tre filer) och 2026-11-24 (insertUser i tre filer).
**Regel framåt:** Funktionerna som kontrollen gäller tas fram med en sökning efter rollen och inte ur en lista med namn: `awk '/^(async )?function /{f=$0} /await fetch\(/{print f}' src/web/app.js | sort -u`. Varje träff ska antingen ha en epokkontroll före första skrivningen efter väntan eller stå i spec 9 med skälet till att ett sent svar är ofarligt. Konkret ska `downloadReport` få `const downloadEpoch = accountEpoch;` först och `if (downloadEpoch !== accountEpoch) { return; }` efter `fetch` och efter `response.blob()`, och ett (RG14)-fall som kräver att `createObjectURL` inte anropas och att `#report-error` är tom. Mutationen `if (false) {` ska ge `EXIT=1`. Antalet funktioner som sökningen ger, och var och en av dem med sitt avgörande, klistras in i redovisningen.

### 2026-12-03 — test: (RG14) håller bara konto A:s svar och ger det ett värde, så ett sent avvisat fetch och en kropp som läses efter kontrollen skyddas inte
**Vad gick fel:** Återfall av posterna 2026-09-23 ("de två 'oförändrad'-raderna … skyddas av inget test") och 2026-11-26 ("två delvillkor i loadNotices överlever mutation"). Spec 9 kräver att "Ett avvisat `fetch` noteras och kontrolleras som ett svar; `readJson` och `response.blob()` väntas in före kontrollen". Koden följer det, men inget test prövar någon av de två delarna. Följande mutationer kördes en i taget i en kopia under scratchpad med `timeout 300 node --test tests/app.test.js`, och alla gav `EXIT=0` och `fail 0`: (D1) i `downloadReport` flyttas `if (downloadReportEpoch !== accountEpoch) {` till före `readJson` och `response.blob()`; (D2) samma kontroll flyttas till efter grenen `if (response === null) { REPORT_ERROR.textContent = GENERAL_ERROR; … }`; (D7) samma flytt i `submitForm`, efter `FORM_ERROR.textContent = GENERAL_ERROR;`; (D8) samma flytt i `sendChange`, efter `MONTH_ERROR.textContent = GENERAL_ERROR;`; (D9) samma flytt i `loadBills`, efter grenen som tömmer kortet. Följden av D9 syns för användaren. I testet `GRANSKNING G5` hölls konto A:s `GET /api/rakningar/<dag>`, och konto B loggade in och fick fyra räkningar och två påminnelser. Därefter avvisades A:s anrop med `TypeError('Failed to fetch')`. Med originalkoden blev utfallet `{"rader":4,"kort":false,"fel":""}`. Med D9 blev det `{"rader":0,"kort":true,"fel":"Det gick inte att nå appens server. Försök igen."}`, alltså att B:s lista töms, B:s påminnelse döljs och ett felmeddelande visas, på grund av A:s avbrutna anrop. Varje fall i (RG14) svarar på A:s hållna anrop med `svara(...)` och aldrig med `kasta(...)`, och attrappens `blob()` kan inte hållas kvar. Därför kan ingen mutation som flyttar kontrollen förbi den avvisade grenen eller före kroppen fällas. Mutationerna som tar bort en kontroll helt, eller den andra kontrollen i `loadMe` och `sendRemoval`, fälls däremot (D3–D6 gav `EXIT=1`). G3 och G4 från förra rundan passerar.
**Varför:** Testfallen i (RG14) byggdes för att visa att *ett svar med data* inte skrivs. Specens två villkor om *var* kontrollen står, efter en avvisning och efter kroppen, skrevs in i "Formen" men fick ingen rad i mutationslistan. Mutationslistan för (RG14) har bara `if (…Epoch !== accountEpoch) {` → `if (false) {`, och den kan inte skilja en kontroll på rätt plats från en kontroll på fel plats.
**Regel framåt:** Ett krav på *var* en kontroll står prövas med mutationen som flyttar den, inte med den som tar bort den. För (RG14) ska varje funktion med en gren för avvisat `fetch` ha ett fall där A:s hållna anrop avslutas med `kasta(new TypeError('Failed to fetch'))`, och kräva att B:s vy är oförändrad (för `loadBills` lista, påminnelse och `#month-error`). Mutationen "kontrollen flyttad till efter grenen `response === null`" ska stå per funktion i mutationskolumnen och ge `EXIT=1`. DOM-attrappen ska kunna hålla `response.blob()` och `readJson` på samma sätt som `fetch`, så att mutationen "kontrollen före kroppen" i `downloadReport` kan fällas. Annars ska kravet stå under "Det testerna inte kan pröva" med skälet.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — test: de nya reglerna i style.css fäller (KG4), och "Befintliga tester som ändras, paket 16" nämner varken tests/tema.test.js eller formulärets grupper
**Vad gick fel:** Återfall av posterna 2026-11-23 ("spec delsteg 1 kräver startmånad och today i paket 5 men räknar inte upp de befintliga tester som då går sönder") och 2026-12-01 ("'Befintliga tester som ändras, paket 11' utelämnar (a2)"). Spec delsteg 2 i `ARKITEKTUR.md` föreskriver fyra nya regler sist i `src/web/style.css`, bland dem `.category-cards`, `.category-card` och `.category-card-title`. K2 i `tests/tema.test.js` kräver att listan över selektorer som matchar `/\.(chart|category)/i` är exakt `KASKAD_SELEKTORER`. Med spec-blocket tillagt i en kopia under scratchpad gav `timeout 300 node --test tests/tema.test.js` `ℹ fail 1`, `EXIT=1` och `✖ (KG4) kaskaden i style.css: .chart-bar står före färgklasserna …` med raden `AssertionError [ERR_ASSERTION]: reglerna för stapeln och märket är inte de bindande`. Avsnittet "Befintliga tester som ändras, paket 16" nämner bara `tests/helpers/dom.js`, `tests/app.test.js` och `README.md`, och Klar när för paket 16 säger att befintliga tester ändras "bara enligt" det avsnittet. Sökningen som avsnittet bygger på letar dessutom bara efter id:n och texter. Den missar `` dom.falt(`add-${slag}`) `` i `tests/app.test.js` rad 2383, och den missar de tester som läser `#item-category` som grupper efter ett klick på `add-expense`: rad 3229–3232, rad 3644–3646 och (KA8) rad 5139–5145. Efter paket 16 ger `fillItemCategories` med en typ enbart `option`-element utan `optgroup`. Därför ger `children.flatMap((grupp) => grupp.children…)` en tom lista, och `grupper(select)` kan inte längre ge två grupper. Regeln "Ingen assertion tas bort" går alltså inte att följa med de omskrivningar som avsnittet tillåter.
**Varför:** Listan byggdes ur en sökning efter de strängar som försvinner (id:n och knapptexter), inte ur vad som ändras i beteende (formulärets struktur efter ett klick) eller i delade filer (`style.css`, som en annan testfil läser regel för regel). Ett mönster med fasta id:n hittar heller inte ett id som byggs med en mall.
**Regel framåt:** "Befintliga tester som ändras" ska bygga på tre sökningar, och utdatan från var och en klistras in: (1) strängarna som försvinner, och dessutom varje mall som kan bygga dem (`grep -rnE '\$\{[^}]+\}-(list|empty)|add-\$\{' tests`); (2) varje testfil som läser en fil som paketet ändrar (`grep -ln "style.css\|index.html" tests/*.js`), med testpunkten som påverkas namngiven; (3) varje test som läser utdata från en funktion vars beteende ändras (här `grep -n "item-category').children" tests/app.test.js`). Arkitekten ska köra den ändrade CSS:en mot `tests/tema.test.js` i en kopia innan specen lämnas. Konkret ska avsnittet få en regel för K2 (`KASKAD_SELEKTORER` får de tre nya selektorerna, eller klassnamnen byts mot namn utan `category`) och en regel för de tre testerna med grupper.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — dokumentation: spec delsteg 2 har rått U+00A0 i fem strängar som formatSek ger, och beslutsloggen säger att de står som escape
**Vad gick fel:** Återfall av posterna 2026-09-11, 2026-09-14 ("U+2013 står rått i ARKITEKTUR.md, även i meningen som förbjuder det") och 2026-11-17 ("(SEO17) säger 'skrivet som escapen' men har det råa U+00A0"). Beslutsloggen i spec delsteg 2 säger: "Text med U+2248 och U+00A0 skrivs bara som escape här." Sökningen `grep -n $'\xc2\xa0'` över avsnittet, rörledd genom `cat -v`, ger `M-BM- ` i varje sträng i tabellen för `approxMonthlyText` (`ARKITEKTUR.md` rad 29028–29031) och i (RV6) (rad 29212). U+2248 står rått på rad 28992, 28993, 29028–29031 och 29212, och `grep -c 'u2248'` över avsnittet ger `0`. Strängarnas innehåll stämmer. En körning med `formatSek` ur `src/core/money.js` gav för `(40000, 'quarterly')` kodpunkterna `2248 20 31 33 33 2c 33 33 a0 6b 72 2f 6d e5 6e`. Det är skrivsättet som bryter mot regeln, och påståendet om det är falskt.
**Varför:** Meningen i beslutsloggen skrevs som en avsikt, och mätningen som posten 2026-11-17 föreskriver efter varje ändring som nämner ett osynligt tecken kördes inte. Arkitekten uppgav själv att ingen sökning efter osynliga tecken hade gjorts.
**Regel framåt:** En mening om att ett tecken "skrivs som escape" får bara stå tillsammans med utdatan från `grep -c $'\xc2\xa0\|\xe2\x89\x88' <avsnittet>`, som ska vara `0`, körd efter att avsnittet är färdigt. Konkret ska strängarna i tabellen för `approxMonthlyText` och i (RV6) skrivas som `'\u2248 133,33\u00a0kr/mån'` osv., och sökningen klistras in.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — kostnad: spärrtabellen A1–A3 för approxMonthlyOre säger "Alla kastar … ordagrant", men divideRoundHalfUp ger en fjärde text
**Vad gick fel:** Spec delsteg 2 låter `approxMonthlyOre` returnera `divideRoundHalfUp(amountOre * PAYMENTS_PER_YEAR[interval], MONTHS_PER_YEAR)` efter spärrarna A1–A3, och säger att "Alla kastar `RangeError` med texten ordagrant" ur tabellen. A3 prövar bara att `n = amountOre * PAYMENTS_PER_YEAR[interval]` är ett säkert heltal, medan `divideRoundHalfUp` i `src/core/money.js` dessutom kräver att `2 * n + 12` är det. Spärrarna kördes i scratchpad (`g13/facit.mjs`) med `amountOre = 4503599627370495` och `'yearly'` och med `2251799813685247` och `'semiannual'`. Båda passerade A1–A3 (`safe(n)= true`) och kastade `divideRoundHalfUp kräver att 2 * täljaren + nämnaren är ett säkert heltal.`, en text som inte står i tabellen och som pekar ut fel funktion. (RL2) prövar A3 bara med `Number.MAX_SAFE_INTEGER` och `'quarterly'`, där `n` självt är osäkert. Facittabellen för de 18 raderna stämmer: varje rad gav samma värde med handformeln och med `divideRoundHalfUp`, `EXIT=0`.
**Varför:** A3 kopierades från `yearlyOre` i `src/core/cost.js`, där talet inte delas efteråt. Gränsen i `divideRoundHalfUp`, som är den funktion som faktiskt anropas sist, lästes inte, och ingen körde värden mellan de två gränserna. Det är samma form som posten 2026-09-02 om `monthlyOre`: "ett meddelande som pekar ut fel orsak".
**Regel framåt:** När en spärrtabell ligger framför ett anrop av en annan funktion som har egna spärrar, ska varje spärr i den anropade funktionen antingen täckas av en rad i tabellen eller skrivas ut som en text som släpps igenom. Kör ett värde mellan varje par av gränser. Konkret ska A3 bli `!Number.isSafeInteger(2 * amountOre * PAYMENTS_PER_YEAR[interval] + MONTHS_PER_YEAR)`, och (RL2) ska få raden `4503599627370495` med `'yearly'` med A3:s text. Mutationen tillbaka till dagens A3 ska ge `EXIT=1`.

### 2026-12-03 — dokumentation: fyra mutationsankare i (RV3), (RV4) och (RV6) kan inte ge en träff efter bygget, fast byggaren ska redovisa att grep -c -F ger 1
**Vad gick fel:** Återfall av posterna 2026-10-13 ("mutation E-10 är skriven utan ankare …") och 2026-11-29 ("två mutationsrader i (KI17) och (KI18) har ankare med fler än en träff"). Kravlistan för paket 16 kräver att `grep -c -F "<ankaret>" <filen>` ger `1` för varje mutation. Redan före bygget ger `src/web/app.js` för fyra av ankarna: `'h4'` (RV3) `1` (rad 1482, ett annat `cell`), `replaceChildren(` (RV4, "för `#cards-<typ>`") `24`, `: ''` (RV4, "tomtextens") `9` och `item.interval` (RV6) `1` (rad 1995, `INTERVAL_FIELD.value`). Efter bygget blir alla fyra minst `2`. Beläggsankaret `interval: template.interval,` i underlagstabellen ger `2` i `src/server/months.js`.
**Varför:** Ankarna skrevs som korta uttryck med en beskrivning i löptext ("i titelns `badgeCell`", "för `#cards-<typ>`"), och `grep -c -F` kördes inte mot den befintliga filen, trots att flera av uttrycken redan fanns där.
**Regel framåt:** Ett mutationsankare skrivs med den omgivande koden som gör det unikt efter bygget, till exempel `badgeCell('category-card-title', card.key, 'h4')`, och arkitekten kör `grep -c -F` mot dagens fil för varje ankare. Ger ankaret redan `1` eller mer, ska det förlängas innan specen lämnas.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-03 — process: spec delsteg 2 smalnar av beslut 54 "ett kort per kategori" till kategorier med poster, utan att fråga
**Vad gick fel:** Återfall av posten 2026-12-01 ("spec 9 smalnar av beslut 20 om listan Kommande räkningar utan att fråga användaren"). Användaren valde i F2 "(a) Ett kort per kategori, med kategorins poster i kortet". Spec delsteg 2 bestämmer att ett kort visas "bara för en kategori med minst en post i månaden". Skälet är att "beslut 54 säger 'med kategorins poster', och en tom kategori har inga", och `itemSections` bygger bara kort ur posterna. Användarens ord räknar in varje kategori. Varje synlig kategori utan poster, i dag minst 20 standardkategorier i en ny månad, får därmed inget kort. Avgränsningen syns i vyn, och den ställdes inte som en fråga. De andra valen som arkitekten gjorde utan användarbeslut säger inte emot något svar. Det gäller sektionen för en okänd kategori eller en kategori med fel slag, att kortet saknar belopp och att märket står kvar i raden.
**Varför:** Ordet "med kategorins poster" lästes som ett villkor för att kortet ska finnas, inte som en beskrivning av vad kortet innehåller. Lärdomen från 2026-12-01 nämns i beslutsloggen, men bara för regeln om dolda kategorier.
**Regel framåt:** Ett krav som gör "ett X per Y" till "ett X per Y som har Z" är en avgränsning och ställs som en fråga utan förval innan den binds. Konkret ska arkitekten fråga användaren om en kategori utan poster i månaden ska ha ett tomt kort i sin sektion. Tills svaret finns ska regeln "Ett kort per kategorinyckel", facittabellen för `itemSections` och tomtexten per sektion stå som "avgörs av frågan".

### 2026-12-21 — test: itemSections villkor om slaget prövas bara för en inkomst i fel kategori, så två mutationer som flyttar sparposter och utgifter till fel sektion överlever
**Vad gick fel:** Återfall av posterna 2026-12-01 ("matchningsvillkoret V1 kan inte avgöra något fall, och V4:s gren för egna kategorier har inget testfall") och 2026-11-17 ("fyra delvillkor i publicBaseUrl överlever mutation"). Villkoret `KIND_BY_CATEGORY_TYPE[found.type] === item.kind` i `itemSections` (`src/core/category.js`) ska skicka varje post vars kategori har ett annat slag till `FALLBACK_TYPE_BY_KIND`. Facittabellen i `ARKITEKTUR.md` spec delsteg 2 har bara ett sådant fall, `g` (`income`, `housing`). Två mutationer kördes var för sig i en kopia under scratchpad med `timeout 300 node --test tests/category.test.js tests/cost.test.js tests/budget.test.js`, och båda gav `ℹ fail 0` och `EXIT=0`: (K1) villkoret byts mot `(found.type === 'income') === (item.kind === 'income')`; (K2) villkoret byts mot `(KIND_BY_CATEGORY_TYPE[found.type] === item.kind || item.kind === 'expense')`. Inga andra testfiler importerar `itemSections`. Utfallet syns i sektionerna, körda med posterna `{ kind: 'saving', category: 'groceries' }` och `{ kind: 'expense', category: 'buffer' }` och `resolveCategories([], [])`. Originalkoden gav `variable: ['buffer']` och `savings: ['groceries']`. K1 gav `variable: ['groceries']` och `savings: ['buffer']`, alltså att en sparpost visas bland de rörliga utgifterna och en utgift under Sparande. K2 gav `savings: ['groceries', 'buffer']`.
**Varför:** Villkoret jämför tre slag med fyra typer, men facittabellen valdes för att visa sektionerna och korten och fick bara ett fall med fel slag. Mutationen i (RL5), "ledet tas bort", fälls av `g`, och därför såg ledet skyddat ut. En mutation som behåller ledet för inkomster och ändrar det för de andra två slagen prövades aldrig.
**Regel framåt:** Ett villkor som jämför ett slag med en typ ska ha ett testfall per slag där bara villkoret avgör sektionen: för `itemSections` en `saving` i en kategori av typen `variable` (till exempel `groceries`) och en `expense` i en kategori av typen `savings` (till exempel `buffer`), utöver `g`. Arkitekten lägger in de två raderna i facittabellen och K1 och K2 i (RL5):s mutationskolumn, och båda ska ge `EXIT=1`. Generellt: när ett villkor slår upp i en tabell med `n` nycklar ska testdatan ha ett fall för varje nyckel där villkoret är falskt.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — dokumentation: stycket "Facit där bara slagvillkoret avgör" ger byggaren en order i presens som beslutsloggen säger redan är utförd
**Vad gick fel:** Återfall av posterna 2026-10-11 ("steg 5 lämnades vidare med sju 'inte körd'- och 'Byggaren ska'-rader") och 2026-11-29 ("ordern om UNPARSABLE-ledet … står kvar i presens"). Rättelsen av paket 14 skrev in stycket "**Facit där bara slagvillkoret avgör.**" i `ARKITEKTUR.md` spec delsteg 2, och det slutar med "av arkitekten 2026-12-21, som inte hade någon körning; byggaren kör dem med `itemSections` och klistrar in utdatan i redovisningen av testet. Ger någon av dem ett annat svar lämnas paketet tillbaka till arkitekten." I samma ändring säger beslutsloggen att raderna `j` och `k` "kördes av byggaren 2026-12-21 (`rader.mjs` …), med `EXIT=0`" och klistrar in utfallet. Samma fil ger alltså två besked om huruvida körningen är gjord. Sökningen `[Bb]yggaren (ska|kör)` som lärdomen 2026-10-11 föreskriver träffar meningen. Sakligt stämmer raderna: testet `(RL5) itemSections: j och k, där bara slagvillkoret avgör sektionen` passerar, och K1 och K2 fäller det (granskarens körning i en kopia gav `EXIT=1` för båda).
**Varför:** Stycket skrevs av arkitekten innan byggaren körde raderna, och utfallet fördes sedan in bara i beslutsloggen. Stycket med ordern lästes inte om.
**Regel framåt:** När en körning som ett stycke beställer är gjord ska stycket skrivas om i dåtid med utfallet eller en hänvisning till beslutsloggens post, i samma ändring som utfallet förs in någonstans i filen. Konkret ska meningen bli "… av arkitekten 2026-12-21 och kördes av byggaren samma dag med samma utfall (se beslutsloggen)". Innan ett paket lämnas vidare körs `awk 'NR>=<delens första rad>' ARKITEKTUR.md | grep -nE "[Bb]yggaren (ska|kör)|klistrar in|lämnas paketet tillbaka"` och varje träff som gäller det pågående paketet läses.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — dokumentation: mutationen i (RV1) har ankaret `+ Lägg till annan`, som står fyra gånger i index.html
**Vad gick fel:** Återfall av posterna 2026-10-13 ("mutation E-10 är skriven utan ankare …"), 2026-11-29 och 2026-12-03 ("fyra mutationsankare i (RV3), (RV4) och (RV6) …"). Kravlistan för paket 16 i `ARKITEKTUR.md` anger för (RV1) mutationen "`+ Lägg till annan` byts mot `+ Lägg till` i `#add-savings`". Efter bygget ger `grep -c -F '+ Lägg till annan' src/web/index.html` svaret `4`, en gång per sektion. Läst bokstavligt träffar mutationen den första förekomsten, som står i `#add-income`, och inte den i `#add-savings`. Avgränsningen står i löptext ("i `#add-savings`") och inte i ankaret. De övriga nio ankarna i kravlistan för paket 16 ger `1` var i `src/web/app.js`, och `.item-approx` ger `1` i `src/web/style.css`.
**Varför:** Rättelsen efter posten 2026-12-03 kontrollerade ankarna i `app.js` men inte ankaret i `index.html`. Texten var unik innan alla fyra knapparna fick samma etikett, och den kontrollerades inte efter bygget.
**Regel framåt:** Varje ankare i en mutationskolumn skrivs med den omgivande uppmärkningen som gör det unikt, här `id="add-savings">+ Lägg till annan`. `grep -c -F` körs mot filen efter bygget för varje ankare, också för `index.html` och `style.css`, och utdatan klistras in. Ett ankare som ger något annat än `1` skrivs om innan paketet godkänns.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — test: (PC4) kräver T1:s text för new Date(), men isPlainObject godtar ett Date och totalsPercent ger då T2
**Vad gick fel:** Kravlistan för paket 24 i `ARKITEKTUR.md`, spec delsteg 4, kräver i (PC4) "T1 för `null`, `[]`, `'x'` och `new Date()` … alla med hela texten", där T1 är `!isPlainObject(totals)` med texten `totalsPercent kräver summorna som objekt.`. Men `isPlainObject` i `src/core/entry.js` är `typeof value === 'object' && value !== null && !Array.isArray(value)` och ger `true` för ett `Date`. Granskarens implementation av `totalsPercent` enligt specen gav, körd i scratchpad (`g23/facit.mjs`, `EXIT=0`), `totalsPercent(new Date())` med T2:s text `totalsPercent kräver inkomsterna i öre som ett säkert heltal som inte är negativt.` och inte T1:s. En byggare som följer (PC4) bokstavligt skriver ett test som inte kan passera med den kod specen föreskriver. Övriga facittabeller i avsnittet (`percentTenths`, `totalsPercent`, `formatPercent`, `percentChangeText`, `categoryPercentTenths`, kortets procenttext, (PC8) mot `BigInt` och (PC9)) gav samma svar som specen i samma körning.
**Varför:** Testlistan `null`, `[]`, `'x'` och `new Date()` togs ur lärdomen 2026-09-02 om "är detta ett objekt", men den förväntade texten härleddes ur villkorets namn (`isPlainObject` läses som "vanligt objekt") och inte ur funktionens kropp, och raden kördes inte. Andra testfiler i projektet förväntar sig redan att ett `Date` går förbi `isPlainObject` och fälls av nästa spärr (`tests/cost.test.js` rad 235, `tests/budget.test.js` rad 107).
**Regel framåt:** När en spärrtabell bygger på en befintlig hjälpfunktion (`isPlainObject`, `isValidIsoMonth`, `checkCategoryName`) ska varje värde i kravlistans fall för den spärren köras genom hjälpfunktionen innan det förväntade meddelandet skrivs in, och utdatan klistras in. Konkret ska (PC4) antingen kräva T2:s text för `new Date()`, eller T1 skärpas till ett villkor som avvisar ett `Date` (till exempel `Object.getPrototypeOf(totals) !== Object.prototype`) med (PC4):s fall och en mutation tillbaka till `!isPlainObject(totals)` som ger `EXIT=1`. Skriv valet i `ARKITEKTUR.md` först.

### 2026-12-21 — test: (LK5):s enda mutation, Math.round till Math.floor, ändrar inget tal i K1
**Vad gick fel:** Återfall av posterna 2026-09-10 ("det är punkt (13) som är dess test" prövades inte med den mutation punkt (14) prövades med) och 2026-11-26 (en mutation räknas inte som fälld av en punkt förrän punktens egen kryssrad visas). Kravlistan i spec delsteg 6 i `ARKITEKTUR.md` ger (LK5), det kända exemplet K1, en enda mutation: `Math.round(loanOre * r /` → `Math.floor(loanOre * r /`, med kravet `EXIT=1` och punktens egen kryssrad. Granskarens egen implementation av specens formler i scratchpad (`g29/floor.mjs`) gav för K1 det oavrundade värdet `103703.20893591625`. Både `Math.round` och `Math.floor` ger alltså `103703`, och varje rad, `totalOre` och den effektiva räntan i K1 blir oförändrade. Mutationen fälls i stället av facitraden `120000 | 1200 | 1` i (LK3), där flyttalet är `121199.9999999999` och `Math.floor` ger `121199`. (LK5) kan alltså inte få sin egen kryssrad av den mutation som står på dess rad.
**Varför:** Mutationen valdes för att den rör annuitetsformeln, och K1 är den rad som prövar annuitetsformeln. Ingen räknade ut var flyttalet i K1 ligger i förhållande till närmaste heltal. Avrundningsmutationer kan bara fällas av en rad vars oavrundade värde ligger på rätt sida om `,5`.
**Regel framåt:** En mutation av en avrundning (`Math.round`, `Math.floor`, `Math.ceil`, `divideRoundHalfUp`) får bara stå på en punkt vars testdata har ett oavrundat värde där de två avrundningarna ger olika heltal. Det oavrundade värdet ska skrivas ut bredvid mutationen, med det kommando som gav det. Konkret ska mutationen `Math.round` → `Math.floor` flyttas till (LK3) med raden `120000 | 1200 | 1` (oavrundat `121199.9999999999`). (LK5) ska få en mutation som ändrar K1:s tal, till exempel `rateHundredths / 120000` → `rateHundredths / 12000`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — kalkyl: loanPlan ger -0 i totalFeesOre och första radens feeOre, fast S5 och S6 godtar -0 och specen säger att inget fält är -0
**Vad gick fel:** Återfall av posten 2026-09-02 ("-0 tar sig genom alla tre spärrarna och blir '\u22120,00 kr' för användaren", titeln skriven här med escapen). Spärrarna S5 och S6 i `loanPlan` i spec delsteg 6 ska enligt specen godta `-0` ("`-0` … ska passera S5 och S6"), och samma stycke slår fast att "Inget fält i svaret är `-0`". Formlerna `feeOre = monthlyFeeOre + (k === 1 ? setupFeeOre : 0)` och `totalFeesOre = setupFeeOre + months * monthlyFeeOre` ger ändå `-0 + -0 = -0`. Granskarens implementation av formlerna (`g29/negz.mjs`) gav för `loanPlan({ loanOre: 100000, rateHundredths: -0, months: 3, setupFeeOre: -0, monthlyFeeOre: -0 })` de två fälten `totalFeesOre` och `rows[0].feeOre` som `-0` (`Object.is(v, -0)` är `true`). `formatSek(-0)` blir då kostnadskortet och planens avgiftscell för den raden.
**Varför:** Kravet "inget fält är `-0`" skrevs som en mening om svaret, men formlerna normaliserar aldrig. En summa av två `-0` är `-0`, och ett `Number.isSafeInteger`-predikat släpper igenom `-0`, vilket den tidigare posten redan förklarar.
**Regel framåt:** När en spärr godtar `-0` ska varje fält som räknas ur det värdet skrivas med `normalizeZero(...)` i specens formel, eller så ska spärren normalisera indata innan det används (`const setupFeeOre = normalizeZero(loan.setupFeeOre)`). Kontrollen är att köra formlerna med `-0` i varje fält som spärrarna godtar och kräva `Object.is(v, -0) === false` för varje fält i svaret. Testfallet ska stå i (LK6) med den indata som anges ovan.

### 2026-12-21 — validering: värdet för räntan prövas en andra gång efter avrundningen, och ingen indata kan nå den prövningen
**Vad gick fel:** Återfall av posterna 2026-09-04 och 2026-09-07 om grenar som ingen indata når. Stycket efter tabellen för räntan i spec delsteg 6 kräver att "värdet efter avrundningen prövas en gång till mot `5000` och mot `0` innan `ok: true` ges", och att ett sådant värde ger R4:s respektive R3:s text. Efter R3 och R4 ligger `v` i `[0, 50]`. Eftersom `50 * 100` är exakt `5000` och flyttalsmultiplikation är monoton, ligger `Math.round(v * 100)` i `[0, 5000]` för varje `v` som passerar R3 och R4. Det gäller också `v = -0`, där `-0 < 0` är `false`. Prövningen kan därför aldrig slå till. Specen räknar upp S7 under "Det testerna inte kan pröva", men inte den här prövningen, och ingen mutation i (LK1) gäller den.
**Varför:** Regeln från 2026-08-19, att gränsen ska prövas på det lagrade värdet, tillämpades mekaniskt. För priset är prövningen nåbar (P7, med `1e-9`), men för räntan ligger både gränserna och avrundningen på hela hundradelar. Ingen frågade om det fanns ett tal mellan regeln och avrundningen.
**Regel framåt:** En andra prövning efter en avrundning får bara stå i specen om specen också anger ett indata som når den, med det oavrundade och det avrundade värdet utskrivna. Går ett sådant indata inte att hitta ska prövningen strykas eller stå under "Det testerna inte kan pröva" med skälet. Konkret ska meningen om att räntans värde prövas igen mot `5000` och `0` strykas, eller flyttas dit med skälet ovan.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — validering: löptiden "-1" som sträng ger ett annat felmeddelande än talet -1
**Vad gick fel:** Återfall av posten 2026-08-18 ("felordningen för amountSek skiljer sig mellan sträng och tal"). Spec delsteg 6 kräver att fälten prövas "både som sträng från formuläret och som tal från kod, med samma felmeddelande", och att varje fält först normaliseras till ett tal innan en gemensam kedja körs. `months` normaliseras dock med `/^\d{1,15}$/`, som inte godtar ett minustecken. Enligt specens egna regler ger därför strängen `'-1'` "inget tal" och M2, `Löptiden måste vara ett helt antal månader.`, medan talet `-1` passerar `Number.isFinite` och `Number.isInteger` och ger M3, `Löptiden måste vara minst 1 månad.`. Samma värde får alltså två olika texter beroende på ingången. Gränserna i (LK1) för löptiden är `'0'`, `'1'`, `'360'`, `'361'`, `'12,5'` och `12.5`, och inget negativt värde finns bland dem.
**Varför:** Mönstret för löptiden skrevs för att godta hela månader, och då föll tecknet bort. Testlistan valdes efter gränserna 1 och 360 och inte efter regeln om samma text för båda ingångarna.
**Regel framåt:** När ett fält har ett eget normaliseringsmönster ska varje värde som det mönstret avvisar, men som `Number` på samma sträng skulle ge, prövas i båda ingångarna och ge samma text. Konkret ska mönstret för `months` bli `/^-?\d{1,15}$/`, så att `'-1'` och `-1` båda når M3. (LK1) ska få `'-1'` och `-1` med kravet att texten är densamma.

### 2026-12-21 — dokumentation: S7-stycket säger att räntan per månad är under 41666667, men den högsta räntan är exakt 41666667
**Vad gick fel:** Återfall av posterna 2026-08-23 ("gränsvärdespåstående om flyttal skrevs ned utan att köras") och 2026-09-14 (antal i `ARKITEKTUR.md` utan kommando). Stycket om S7 i spec delsteg 6 säger att räntan per månad är högst `divideRoundHalfUp(999999999 * 5000, 120000)`, "alltså under `41666667`", och att den "över 360 månader [är] under `15000000120`". Uträkningen `Math.floor((2 * 999999999 * 5000 + 120000) / 240000)` gav `41666667`, och `360 * 41666667` gav `15000000120` (`g29/b3.mjs`). Granskarens rutnät med 40 361 planer gav den största räntan i en månad `41666667`. Båda "under" är alltså falska. Slutsatsen att `totalOre` ligger under `2^53` stämmer.
**Varför:** Gränserna räknades i huvudet med `999999999 * 5000 / 120000 = 41666666,6…`, och avrundningen halva uppåt glömdes.
**Regel framåt:** En gräns som räknas ut ur en funktion med avrundning skrivs med "högst" och det värde funktionen ger, och kommandot som gav värdet skrivs bredvid. Konkret ska stycket säga "högst `41666667`" och "högst `15000000120`", med uträkningen utskriven.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — dokumentation: huvudet på /raknare sägs ha "fyra skillnader" mot kontakt.html, men det har sju
**Vad gick fel:** Återfall av posterna 2026-09-12 och 2026-09-22 om ett antal i en mening som inleder en uppräkning. Spec delsteg 6 säger att huvudet i `raknare.html` "är samma som i `src/web/kontakt.html` med fyra skillnader: `<title>`, `meta description`, canonical och `og:url`, och dessutom raden för skriptet". Jämfört med `src/web/kontakt.html` rad 1–26 skiljer sig också `og:title` och `og:description`. Skillnaderna är alltså sju. Samma form, med ett tal som i dag stämmer, finns på tre andra ställen i avsnittet: "två `circle`", "`#calc-legend` får två `<li …>`" och "sidan har fyra lägen".
**Varför:** Uppräkningen gjordes ur minnet av vad som är sidspecifikt, och ingen jämförde blocket rad för rad med `kontakt.html`. Den tidigare regeln om att inte bära uppräkningens antal i den inledande meningen tillämpades inte.
**Regel framåt:** Skriv "med dessa skillnader:" och räkna upp dem utan tal. Ett påstående om skillnader mot en befintlig fil ska bygga på `diff` mellan filen och det ordagranna blocket, och utdatan ska klistras in. Kör formsökningen från posten 2026-09-22 över hela delen innan den lämnas.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — process: spec delsteg 6 vidgar beslut 66 till alla texter på räknarsidan och kallar knapptexten godkänd
**Vad gick fel:** Återfall av posterna 2026-11-23 ("grundspecen för del 13 tolkar om tre användarsvar utan att fråga") och 2026-12-01 ("spec 9 smalnar av beslut 20 … utan att fråga"). Frågan bakom beslut 66 räknade upp rubriken, ingressen, sex fältetiketter, ansvarstexten och felmeddelanden "av samma slag som" två exempel. Användaren svarade `Ja, som de står`. Spec delsteg 6 sammanfattar beslutet som "**Beslut 66.** Texterna på räknarsidan godkänns som de står". Beslutsloggen säger dessutom "knappens godkända text (beslut 66)", men knapptexten `Lägg till i budgeten` fanns inte i frågan. Inte heller dessa texter fanns i frågan, fast de står bindande ordagrant i specen och visas för besökaren: `meta description` (med löftet `Gratis och utan konto.`), `<noscript>`-texten, tomtexten, korttitlarna, planens kolumnrubriker, `Visa betalningsplanen`, `I din budget`, `Namn i budgeten`, `Första månaden (ÅÅÅÅ-MM)`, texten för `401`, `budgetAddedText`, `incomeShareText` och `firstLastText`.
**Varför:** Svaret på en fråga om en uppräkning lästes som ett godkännande av sidan som helhet. Meningen i grundspecen ("Texterna godkänns som de står") gäller texterna i frågan, men när den kortades till en sammanfattning försvann det som avgränsade den.
**Regel framåt:** En sammanfattning av ett användarbeslut får inte ha ett vidare omfång än frågan. Skriv vilka texter som godkändes, och märk varje annan bindande text med "arkitektens text, inte godkänd av användaren", eller ställ en fråga utan förval om dem. Konkret ska beslut 66 i spec delsteg 6 räkna upp de godkända texterna. Ordet "godkända" ska strykas om knappen. Texterna ovan ska antingen gå till användaren som en fråga eller märkas som arkitektens.

### 2026-12-21 — process: för ett lån på en månad lägger "Lägg till i budgeten" in uppläggningsavgiften, fast beslut 64 säger att skillnaden i första månaden inte kommer med
**Vad gick fel:** Beslut 64 lyder "Budgetposten har den vanliga månadsbetalningen i alla månader; skillnaden i första och sista månaden kommer inte med i budgeten". Spec delsteg 6 definierar `regularPaymentOre` som `months === 1 ? rows[0].paymentOre : annuityOre + monthlyFeeOre`, och `loanBudgetDraft` skickar `oreToSek(plan.regularPaymentOre)`. För ett lån på en månad kommer uppläggningsavgiften därför in i budgeten. Granskarens körning (`g29/b3.mjs`) gav för `100000 öre, 0 %, 1 månad, setupFeeOre 5000, monthlyFeeOre 1000` värdet `regularPaymentOre` `106000`, medan `annuityOre + monthlyFeeOre` är `101000`. Specen nämner inte beslut 64 i det här fallet och ställer ingen fråga.
**Varför:** `regularPaymentOre` byggdes för kortet `Kostnad per månad`, där den enda betalningen är det rimliga svaret. Samma fält återanvändes för budgeten utan att beslut 64 lästes mot fallet med en månad.
**Regel framåt:** När ett användarbeslut gäller "första" och "sista" ska fallet där de är samma månad prövas mot beslutet och skrivas ut i specen. Konkret ska `loanBudgetDraft` skicka `annuityOre + monthlyFeeOre`, eller så ställs en fråga utan förval om lånet på en månad. (LB3) ska få ett fall med `months: 1` och en uppläggningsavgift.

### 2026-12-21 — gränssnitt: knappen Lägg till i budgeten är påslagen för ett giltigt lån vars betalning är 0 öre, och klicket kastar B3
**Vad gick fel:** B3 i `loanBudgetDraft` är en spärr mot kod (`regularPaymentOre < 1` ger `RangeError`), men ett giltigt formulär kan nå den. Spec delsteg 6 slår på kolumnens knapp så snart resultatet är giltigt. Granskarens implementation av formlerna (`g29/b3.mjs`) gav `regularPaymentOre` `0` för pris `0,01 kr` med 0 % ränta och löptiden 3 eller 360 månader, för pris `0,01 kr` med 1 % ränta och 12 månader, och för pris `0,99 kr` med 0 % och 200 månader. Alla dessa passerar P1–P7, R1–R5 och M1–M4. Ett klick anropar då `loanBudgetDraft`, som kastar `loanBudgetDraft kräver planen med en betalning i öre större än 0.` i `raknare.js`, och svarstabellen för anropet har ingen rad för det fallet.
**Varför:** B3 skrevs som en spärr mot fel i kod, med antagandet att varje giltigt lån har en betalning på minst ett öre. `divideRoundHalfUp(1, 3)` och `Math.round` av ett litet flyttal ger `0`, och ingen körde de minsta giltiga lånen genom `loanPlan`.
**Regel framåt:** En spärr som kastar får bara stå i en funktion som anropas från gränssnittet om specen visar att inget giltigt formulär når den. Visar en körning motsatsen, ska villkoret bli ett formulärfel eller ett villkor för knappen. Konkret ska knappen vara `disabled` när `plan.regularPaymentOre < 1`, eller så ska fallet få en egen text i `#calc-budget-error`. Ett testfall med pris `0,01`, ränta `0` och löptid `3` ska kräva att inget kastas och att inget anrop görs.

### 2026-12-21 — gränssnitt: räknarsidan döljer kort och delen för den inloggade med hidden, men de publika stilmallarna har ingen regel för [hidden]
**Vad gick fel:** Spec delsteg 6 visar och döljer `#calc-cards`, `#calc-b-cards`, `#calc-member` och `#calc-b-member` med attributet `hidden`. Samtidigt säger specen att "Övriga regler (mått, rutnät, brytpunkter …) är byggarens och prövas inte". Regeln `[hidden] { display: none !important; }` finns bara i `src/web/style.css` rad 5–7, alltså på appens sida. Sökningen `grep -n "hidden" src/web/tema.css src/web/landning.css` gav bara `overflow` på rad 25 och 301, och ingen publik sida använder `hidden` i dag. En regel som `.raknare-kortlista { display: grid; }` vinner därför över webbläsarens `[hidden]`, och då syns de tomma korten och delen för den inloggade för en anonym besökare. `!important` får inte stå i `landning.css` (led 3 krav 2), och attrappen ser ingen CSS.
**Varför:** Mönstret med `hidden` hämtades från `app.js`, där `style.css` bär den regel som gör det säkert. Den regeln följde inte med till de publika stilmallarna, och ingen läste vilka regler `landning.css` har för attributet.
**Regel framåt:** När en publik sida för första gången använder `hidden` ska specen föreskriva regeln `[hidden] { display: none; }` sist i `landning.css`, eller `.<klass>[hidden] { display: none; }` för varje klass som får en `display`. Ett test ska läsa den kommentarfria `landning.css` och kräva den. Mutationen som tar bort regeln och lägger till `.raknare-kortlista { display: grid; }` ska stå under "Det testerna inte kan pröva", om inget test kan fälla den.

### 2026-12-21 — dokumentation: importraderna i raknare.js sägs vara ordagranna, men namnen ska tas bort om de inte används, och (LP2):s ankare och loadRaknare bygger på dem
**Vad gick fel:** Återfall av posten 2026-10-13 ("mutation E-10 är skriven utan ankare") och av posten 2026-11-29 om ankare som inte ger exakt en träff. Spec delsteg 6 kallar de tre importraderna i `raknare.js` "ordagrant", och säger i nästa mening att "byggaren tar bort namn som inte används". `oreToSek` används bara i `loan.js` (`loanBudgetDraft`), inte i `raknare.js`. Den ska alltså tas bort, och då ger mutationsankaret i (LP2), `import { formatSek, oreToSek } from '/core/money.js';`, `0` träffar. I paket 31 används inte heller `monthOfIsoDate` eller `todayIso`, eftersom de bara behövs för `GET /api/manad/<månad>` och första månaden, som hör till paket 32. Ändå kräver `loadRaknare` i paket 31 att `raknare.js` importerar `/core/dates.js` på exakt ett ställe, och (LP2) kräver "exakt de tre importraderna".
**Varför:** Importblocket skrevs för slutläget efter paket 32 och delades sedan upp per paket med en allmän mening, utan att varje namn lästes mot det paket där det först används.
**Regel framåt:** Ett importblock som kallas ordagrant skrivs per paket, med exakt de namn som används i det paketet. Ett mutationsankare får inte innehålla ett namn som specen tillåter byggaren att ta bort. Konkret ska specen skriva importraderna för paket 31 och för paket 32 var för sig. Kravet i `loadRaknare` på `/core/dates.js` ska gälla från paket 32, och (LP2):s ankare ska bli en rad som står kvar, till exempel `import { formatSek } from '/core/money.js';`.

### 2026-12-21 — process: spärren för byggstarten kräver K1 innan paket 30 byggs, men K1 kräver loanPlan, som paket 30 bygger
**Vad gick fel:** "Spärr för byggstarten" i spec delsteg 6 säger "Paket 30 byggs inte förrän körningen K1 … är gjord och inklistrad i beslutsloggen". Avsnittet om K1 säger att körningen görs "först i paket 30, med `loanPlan` byggd". Läst bokstavligt går spärren inte att uppfylla. Beslutsloggen avsåg att testerna i paket 30 skrivs efter K1, inte att paketet inte påbörjas.
**Varför:** Spärren skrevs om hela paketet i stället för om det steg i paketet som beror på körningen.
**Regel framåt:** En spärr för byggstarten ska namnge det steg den spärrar och det steg som måste vara gjort först, i samma paket om det behövs. Konkret ska spärren lyda "Inga tester i paket 30 skrivs förrän körningen K1 … är gjord och inklistrad i beslutsloggen". Läs varje spärr mot det avsnitt som beskriver hur dess villkor uppfylls, och kräv att villkoret går att uppfylla före det spärrade steget.

### 2026-12-21 — dokumentation: tabellen över meningar som delsteg 6 gör osanna saknar datumraden för /tillganglighet i del 12:s påståendetabell
**Vad gick fel:** Beslut 65 ger `/tillganglighet` ett nytt datum. "Meningar i tidigare delar som spec delsteg 6 gör osanna" tar upp blocket för `/tillganglighet` och raden med meningen om JavaScript i del 12:s tabell "Påståenden i sidfoten och på de nya sidorna". Raden `| \`/tillganglighet\` | \`Senast uppdaterad: 19 november 2026.\` | inget påstående om appen | inget |` i samma tabell saknas däremot, och den blir falsk när byggaren byter datum. Varje ankare i tabellen ger dessutom två träffar med `grep -n -F`, eftersom tabellen citerar ankaret själv (till exempel `Länken "Räknare" utelämnas.` på rad 19055 och 31865).
**Varför:** Tabellen byggdes ur de meningar som innehåller meningen om JavaScript och listan över sökvägar, inte ur en sökning på varje text som beslutet ändrar. Datumet ändras av samma beslut men står på en annan rad.
**Regel framåt:** När ett beslut ändrar en text på en sida ska varje förekomst av den gamla texten sökas i `ARKITEKTUR.md`, här `grep -n -F "Senast uppdaterad: 19 november 2026." ARKITEKTUR.md`. Varje träff som beskriver `/tillganglighet` ska få en rad i tabellen. Ett ankare som tabellen själv citerar räknas bort uttryckligen ("två träffar, varav en i den här tabellen").

### 2026-12-21 — dokumentation: skälet för normalizeZero på summorna i loanPlan säger att en normalisering av en enskild avgift i indata inte kan fällas, men den fälls av (LK6)
**Vad gick fel:** Stycket "`-0` i indata" i spec delsteg 6 i `ARKITEKTUR.md`, och beslutsloggens punkt om rättelsen, motiverar att `normalizeZero` står på `feeOre` och `totalFeesOre` med att "en normalisering av bara den ena avgiften i indata skulle därför inte kunna fällas av någon indata". Påståendet stämmer inte. Granskarens implementation av formlerna (`scratchpad\g29\r2.mjs`) gav följande för (LK6):s fall `{ loanOre: 100000, rateHundredths: -0, months: 3, setupFeeOre: -0, monthlyFeeOre: -0 }`. Med bara `setupFeeOre` normaliserad i indata blev inget fält `-0`, och detsamma gällde med bara `monthlyFeeOre` normaliserad. Utan någon normalisering blev ett fält `-0`. En normalisering av en enda avgift räcker alltså, och mutationen som tar bort den fälls av (LK6). Över 81 kombinationer av `0`, `-0` och ett positivt värde i de två avgifterna och räntan, och `months` 1–3, gav båda varianterna `0` indata med `-0` i svaret. Det som stämmer är att varje normalisering blir överflödig om *båda* avgifterna normaliseras i indata: att ta bort den ena gav inget `-0`. Specens val är rätt: med normaliseringen på summorna fälls var och en av de två mutationerna i (LK6) (körd: `true` utan `normalizeZero` på `feeOre` och `true` utan den på `totalFeesOre`). Det är bara skälet som är fel.
**Varför:** Skälet härleddes ur resonemanget "bara `-0 + -0` ger `-0`" och prövades inte med de varianter det påstår något om. Stycket säger själv "läsning, inte körd".
**Regel framåt:** Ett skäl av formen "alternativet X kan inte fällas" ska köras: bygg X i en kopia, kör punktens testfall med och utan X, och klistra in båda utfallen. Här ska meningen skrivas om till "en normalisering av båda avgifterna i indata gör var och en av dem överflödig, så ingen av dem kan fällas för sig", eller strykas. Beslutsloggens punkt ska rättas i samma ändring.

### 2026-12-21 — test: (LP3) kräver att inget fetch anropas, men raknare.js anropar GET /api/manad från paket 32, och "Befintliga tester som ändras" nämner inte (LP3)
**Vad gick fel:** Återfall av posterna 2026-11-23 ("spec delsteg 1 kräver startmånad och today i paket 5 men räknar inte upp de befintliga tester som då går sönder") och 2026-12-01 ("'Befintliga tester som ändras, paket 11' utelämnar (a2)"). (LP3) i spec delsteg 6 i `ARKITEKTUR.md` kräver "Inget `fetch` anropas i paket 31". Rättelsen flyttade (LP8) och lät dessutom två belägg i "Påståenden på `/raknare`" hänvisa till (LP3): `Gratis och utan konto.` ("resultaten räknas utan något anrop som kräver session") och ansvarstexten ("inget anrop i paket 31 (LP3)"). Från paket 32 gör `raknare.js` enligt "Inloggningen (paket 32)" "exakt ett anrop, `GET /api/manad/<monthOfIsoDate(todayIso())>`" när sidan har laddats. En assertion om noll anrop i (LP3) faller då. Tabellen "Befintliga tester som ändras" har bara två rader för paket 32, `loadRaknare` och (LP2), och säger "Paket 32 ändrar bara det som raderna för paket 32 ovan anger". Byggaren av paket 32 kan alltså inte både följa specen och få `fail 0`, och beläggen pekar på ett test som måste skrivas om.
**Varför:** (LP3) skrevs för paket 31, och listan över tester som ändras i paket 32 byggdes ur sökningar efter importer och efter `/core/dates.js`. Den byggdes inte ur vad paket 32 ändrar i beteendet, alltså det första `fetch` som sidan gör.
**Regel framåt:** När ett senare paket ger en befintlig funktion en ny sidoeffekt (ett anrop, ett element som visas) ska varje testpunkt i de tidigare paketen som asserterar att sidoeffekten saknas sökas upp. Sökningen är `grep -n "Inget .fetch.\|inget anrop\|anropas inte" <delens rader>`, och varje träff ska få en rad i "Befintliga tester som ändras" för det senare paketet. Konkret ska (LP3) i paket 32 kräva exakt ett `fetch`, till `/api/manad/2026-12`, och att resultaten räknas utan att vänta på svaret. De två beläggen ska antingen säga "(LP3), i paket 31" eller peka på en punkt som gäller efter paket 32.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-21 — process: beslut 68 tillskrivs sex texter som inte stod i frågan, och sammanfattningen vidgar "dem" till alla texter som inte är godkända
**Vad gick fel:** Återfall av posten 2026-12-21 ("spec delsteg 6 vidgar beslut 66 till alla texter på räknarsidan"), i rättelsen av den. Frågan bakom beslut 68 räknade upp sidbeskrivningen, tomtexten, korttitlarna, planens kolumnrubriker, rubrikerna Lån A och Lån B, delen "I din budget" med knappen och felmeddelandet vid utloggning, och svaret var `Arkitekten skriver dem`. I `ARKITEKTUR.md` sammanfattas beslutet i grundspecen som "Texter på räknarsidan som användaren inte har godkänt skrivs av arkitekten", och i spec delsteg 6 likadant. Listan "Arkitektens texter, inte godkända av användaren (beslut 68)" har dessutom sex texter som inte fanns i frågan: `<noscript>`-texten, rubriken `Resultat`, `Mer än 9\u00a0999,99\u00a0%`, `Visa betalningsplanen`, förklaringens `Lånebelopp <belopp>` och `Ränta och avgifter <belopp>`, och texterna från `firstLastText`. Att de är arkitektens och inte godkända är rätt märkt. Fel är att de hänvisas till ett användarbeslut som inte gällde dem.
**Varför:** Rättelsen byggde listan ur alla synliga texter som inte var godkända och satte beslut 68 som rubrik på hela listan. Den jämförde inte listan med uppräkningen i följdfrågan.
**Regel framåt:** En lista som hänvisar till ett användarbeslut får bara innehålla det som stod i frågan. Jämför listan punkt för punkt med frågans uppräkning och klistra in jämförelsen. Det som inte stod i frågan ska stå i en egen lista, "Arkitektens texter, inte tagna upp med användaren", eller ställas som en fråga utan förval. Sammanfattningen av beslut 68 skrivs om till "De texter som räknades upp i frågan skrivs av arkitekten …".
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — test: den effektiva räntan med avgifter, ringen med ränta och två gränser i fälten prövas av inget test i paket 30
**Vad gick fel:** Återfall av posterna 2026-09-16 ("datumkolumnen … kan bytas mot startDate") och 2026-12-01 ("sju delvillkor och fält i upcomingBills …"). Sex mutationer i `src/core/loan.js` gav var för sig `ℹ fail 0` och `EXIT=0` med `tests/loan.test.js`, den enda testfil som laddar modulen: (1) `rows.map((row) => row.paymentOre)` → `rows.map((row) => row.paymentOre - row.feeOre)`; (2) `effectiveRateHundredths(loanOre, rows` → `effectiveRateHundredths(loanOre + setupFeeOre, rows`; (3) `plan.totalOre - plan.totalInterestOre - plan.totalFeesOre` → `plan.totalOre - plan.totalFeesOre`; (4) `loanOre + plan.totalInterestOre + plan.totalFeesOre)` → `loanOre + plan.totalFeesOre)`; (5) `required ? v <= 0 : v < 0` → `required ? false : v < 0`; (6) `>= 1e-6` → `>= 1e-3`. Med (1) visar räknaren en för låg effektiv ränta för varje lån med avgifter. Koden är rätt: 500 planer stämde med en oberoende uträkning.
**Varför:** `effectiveRateHundredths` i svaret från `loanPlan` asserteras bara i K1, som saknar avgifter, och `ringShares` asserteras med tal bara för planer utan ränta. Facittabellen för `loanPlan` har ingen kolumn för den effektiva räntan.
**Regel framåt:** Varje fält i ett svar ska ha en facitrad där varje del som ingår i fältet är skild från noll. I (LK3) krävs `effectiveRateHundredths` på varje rad (`6096`, `3515` och `1946` för de tre raderna med `100000 | 0 | 3` och avgifter). I (LK11) krävs `{ capitalShare: 964, costShare: 36 }` för K1. I (LK1) prövas priset `'-0,004'` och `-0.004` (P4:s text) och `'1,230001'` och `1.230001` (P6:s text). Mutationerna ovan ska stå i kravlistan och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — dokumentation: fyra mutationer i kravlistan för paket 30 är likvärdiga med koden, och flera ankare finns inte i loan.js
**Vad gick fel:** Återfall av posterna 2026-12-21 ("(LK5):s enda mutation …") och 2026-12-03 ("fyra mutationsankare …"). Kravlistan i spec delsteg 6 kräver `EXIT=1` för P4 `v <= 0` → `v < 0`, `if (sum === receivedOre) {` → `if (false) {`, `if (f(1) > 0) {` → `if (false) {` och `plan.rows.length === 1` → `false`. Ingen av dem ändrar något svar: 0 skillnader i 192 utkast och 11 289 anrop av `effectiveRateHundredths` (P7 fångar priset 0, halveringen ger 0 respektive `null` ändå, och med en månad är `regularPaymentOre` redan den enda betalningen). Dessutom ger `grep -c -F` i `src/core/loan.js` `0` för `v > 50`, `v < 1`, `v > 360`, `downPaymentOre >= priceOre`, `rateHundredths / 120000` och `totalFeesOre: normalizeZero(setupFeeOre + months * monthlyFeeOre),`.
**Varför:** Mutationerna skrevs före koden och prövades inte mot vad de övriga raderna i samma kedja gör, och kravlistan lästes inte om när koden var byggd.
**Regel framåt:** Överlever en mutation ur kravlistan lämnas raden till arkitekten med en körning som jämför svaren. Är de lika stryks raden, eller byts mot en mutation som ändrar ett svar (för P4: `required ? false : v < 0`). Ankarna skrivs om efter den byggda koden i samma omgång.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — process: K1 och facitkörningarna för paket 24 och 30 är inte inklistrade i beslutsloggen
**Vad gick fel:** Klar när för paket 30 i `PLAN.md` kräver att "Körningen K1 är inklistrad med kommandot innan något test skrivs, och körningen av facittabellerna likaså", och spec delsteg 4 kräver samma sak för tabellerna i paket 24. Commit `00c855a` har testerna men ändrar inte `ARKITEKTUR.md`, och beslutsloggarna har inget utfall (sökningen efter `103703` ger bara kraven och granskarens tal). Utdatan låg bara i byggarens scratchpad. Sakligt stämmer varje rad i granskarens omkörning.
**Varför:** Byggaren körde skripten men får inte ändra `ARKITEKTUR.md`, och ingen fick uppgiften att föra in utdatan innan testerna skrevs. Samma grundorsak som posten 2026-10-14 ("Omskrivningen kördes inte om" …).
**Regel framåt:** Kräver ett Klar när att en körning klistras in i `ARKITEKTUR.md` ska raden säga vem som skriver in den. Byggaren lämnar utdatan i redovisningen, och koordinatorn låter arkitekten föra in den innan paketet går till granskaren. Kontrollen är att söka efter ett tal som bara utdatan har, här `830.0363`.

### 2026-12-22 — dokumentation: sexmånadersdiagrammet ritar inkomster blå och utgifter röda, fast beslut 70 gör inkomst grön och utgifter orange i samma vy
**Vad gick fel:** Spec delsteg 5 ger `.trend-bar-income` och `.trend-key-income` färgen `--positiv` (blå) och `.trend-bar-expense` och `.trend-key-expense` färgen `--negativ` (röd). Spec delsteg 7 gör samma belopp i summeringen gröna och orange (`--typ-income` och `--typ-variable`, beslut 70) och säger "Rött används inte för utgifter", men också att "Diagrammen ägs av delsteg 5 och får inga regler här". Efter paket 34 har månadsvyn därför två färger för inkomster och två för utgifter. Samma fel rättades för `.percent-bar-spent`, men inte för diagrammet.
**Varför:** De två specarna skrevs samtidigt, och gränsen mellan dem drogs efter vem som äger filen, inte efter vad färgen betyder. Ingen sökte efter alla regler som färgar inkomster och utgifter när beslut 70 fördes in.
**Regel framåt:** När ett beslut ger ett begrepp en färg ska varje regel som färgar begreppet sökas upp, här `grep -n "var(--positiv)\|var(--negativ)"` i `src/web/style.css` och i CSS-blocken i de specar som inte är byggda. Varje träff ska ändras i samma spec eller få ett utskrivet skäl. Paket 34 ska ge de fyra `.trend-`-reglerna `--typ-income` och `--typ-variable`, och (FD3) ska pröva dem.

### 2026-12-22 — gränssnitt: ett sent svar för en annan månad skriver fel månads siffror i kortet Spenderat och sparat och i resten av månadsvyn
**Vad gick fel:** `loadMonth` i `src/web/app.js` kontrollerar kontot när svaret kommer (`monthEpoch !== accountEpoch`), men inte månaden. Två fall kördes med DOM-attrappen i en kopia. (1) `#month-next` och direkt därefter `#month-prev`, där oktobers svar kommer sist: rubriken är `September 2026`, men kortet visar oktobers siffror (`27,4 %` i stället för `112,5 %`) och `mer spenderat än i augusti`, och `#total-left` visar oktobers belopp. (2) En sparad post vars omhämtning av september dröjer, och sedan `#month-next`: septembers svar visar kortet igen under rubriken `Oktober 2026`, med `mer spenderat än i september`. I fall (1) står fel siffror kvar tills månaden hämtas igen. Summeringen och listorna hade felet redan före paket 25.
**Varför:** Regeln från 2026-12-03 om sena svar gällde bara kontobyten. Spec delsteg 4 tömmer kortet när en annan månad börjar hämtas, men säger inget om ett äldre svar som kommer efteråt. (PV14) håller bara ett svar i taget.
**Regel framåt:** En hämtning som kan startas igen innan den förra är klar ska bära ett löpnummer. `loadMonth` ökar `latestMonthRequest` före `fetch` och skriver ingenting om numret inte är det senaste när svaret kommer, också när `fetch` avvisas eller status inte är `200`. (PV14) ska få fall (1) och (2), och ett fall där det äldre svaret är ett fel. Mutationen som tar bort jämförelsen ska ge `EXIT=1`. `loadReport` har samma form och ska få samma prövning.

### 2026-12-22 — test: (FOT6) ser bara `<script`, så ett skript i ett händelseattribut på en publik sida passerar
**Vad gick fel:** Återfall av posterna 2026-10-14 och 2026-11-19 om spärrar som bara känner igen sin egen stavning. (FOT6) heter "ingen publik sida har … ett körbart skript, utom räknarens eget", men `<body>` → `<body onload="alert(1)">` i `kontakt.html`, och samma ändring i `raknare.html`, gav i en kopia `EXIT=0` med `raknare`, `sidfot`, `seo-sidor`, `hero`, `tema` och `logga`. Servern skickar ingen `Content-Security-Policy`, så webbläsaren kör attributet. Sju andra stavningar fälls: `<SCRIPT src=…>`, `<script/src=…>`, ett skript i ett `svg`, `async` på räknarens skript, `<iframe>`, `modulepreload` och `onclick` i `<main>`.
**Varför:** Omskrivningen av (FOT6) i paket 31 utgick från elementet `<script>` och inte från rollen "något som kör kod". Taggen `<body>` ligger utanför de ordagranna blocken för header, `<main>` och sidfot.
**Regel framåt:** (FOT6) ska också läsa varje öppningstagg på de publika sidorna med `attributeMap` och avvisa varje attribut vars namn börjar med `on`, och varje `href` eller `src` som börjar med `javascript:`. Mutationerna ovan förs in i tabellen under "(FOT6) skrivs om" och ska ge `EXIT=1`. Skriv kravet i `ARKITEKTUR.md` först.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — dokumentation: del 12:s ordagranna block saknar Räknare i sidfoten och tillgänglighetssidans nya mening, fast koden är ändrad
**Vad gick fel:** Klar när för paket 31 kräver att ändringarna i del 12:s sidfotsblock står i `ARKITEKTUR.md` först, och spec delsteg 6 kräver samma datum i del 12 "i samma omgång". Efter bygget har sidfotsblocket i del 12 fortfarande bara `Funktioner` och `Priser`. Blocket för `/tillganglighet` och dess två rader i påståendetabellen har kvar `19 november 2026` och meningen utan `utom räknaren`. Tabellraden säger också att (FOT6) kräver att ingen publik sida har ett skript.
**Varför:** (FOT5) och (FOT13) jämför HTML med konstanter i testfilen, inte med `ARKITEKTUR.md`, så inget test märker att dokumentet är kvar i det gamla läget. Ändringarna var fördelade på arkitekten och byggaren, och ingen kontrollerade dem efteråt.
**Regel framåt:** Ett paket som ändrar en text med ett ordagrant block i `ARKITEKTUR.md` redovisar `grep -n -F "<den gamla raden>" ARKITEKTUR.md` före och efter. Varje träff i blocket och i påståendetabellen ska vara ändrad innan paketet checkas in.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — gränssnitt: på en telefon syns inget som visar att betalningsplanen fortsätter åt höger, så Skuld kvar ser ut att saknas
**Vad gick fel:** I Chrome på 390 px är planens tabell 482 px bred i en 318 px bred ruta. Den synliga delen slutar precis efter kolumnen `Amortering`, och på skärmbilden finns varken rullningslist, skugga eller avklippt text som visar att `Avgift` och `Skuld kvar` finns. Kolumnerna går att nå: svep, hjul i sidled och högerpil med fokus på `Visa betalningsplanen` rullade rutan hela vägen (`scrollLeft` 164 av 164). Men `Skuld kvar` är det enda stället där skulden visas (beslut 63).
**Varför:** Specen säger bara att tabellens layout är byggarens och inte prövas. Kravet "användaren ska kunna se kolumnen på en telefon" skrevs aldrig.
**Regel framåt:** En tabell som rullas i sidled ska ha ett synligt tecken på det när den inte får plats, till exempel en skugga i högerkanten eller en kort text ovanför tabellen. Arkitekten väljer vilket och skriver det i specen. Kontrollera i en webbläsare på 320 och 390 px att tecknet syns innan man har rullat.

### 2026-12-22 — process: en mutation öppnade användarens riktiga databas, eftersom tests/months.test.js inte pekar om datakatalogen
**Vad gick fel:** Kl. 11:26 kördes en mutation som tog bort `{ db }` ur anropet `readMonth(userId, earlierMonth, { db })` i `readEarlierTotals`, mot `tests/months.test.js`. `readMonth` föll då tillbaka på `getDatabase()`, och utan `HEMOCHEKONOMI_DB_FILE` ger `getDatabaseFilePath` i `src/server/paths.js` katalogen `%APPDATA%\hemochekonomi\databas`, alltså användarens riktiga data. Samma lucka finns i varje testfil som laddar `src/server/` utan att sätta variabeln: `app`, `auth`, `bill-migration`, `bills`, `db-migrations`, `goals`, `months` och `overlap`.
**Varför:** Förvalet `db = getDatabase()` gör ett glömt argument till en tyst öppning av den riktiga databasen. Testfilerna skickar alltid `{ db }` och är därför säkra bara så länge koden är rätt, och en mutation finns till för att göra koden fel.
**Regel framåt:** Varje körning av test, mutationer, skript och servrar ska ha en egen datakatalog: sätt `APPDATA` till en katalog i scratchpad och ta bort `DATABASE_URL` innan kommandot startas. Bygg dessutom in skyddet i projektet: `getDatabaseFilePath` ska kasta när `process.env.NODE_TEST_CONTEXT` är satt och `HEMOCHEKONOMI_DB_FILE` saknas (Node sätter variabeln i varje testfil som `node --test` startar). Provat i en kopia: samma mutation gav `✖ (DS1) …` med skyddets text, medan övriga tester i `months`, `db` och `auth` passerade. Arkitekten skriver in regeln i `ARKITEKTUR.md`, och ett test ska fälla mutationen som tar bort skyddet. Skyddet gäller inte skript utanför `node --test`, så `APPDATA` ska pekas om också efteråt.

### 2026-12-22 — test: ägartestets kontroll av vägarna i api.js ser inte en väg som svarar utan att anropa en hanterare
**Vad gick fel:** `varje väg i handleApiRequest finns i ägartestet` (`tests/ownership.test.js`) räknar bara anrop som börjar med `handle`. I en kopia lades vägen `/api/ny` till med `sendJson(res, 200, await readRows(getDatabase(), 'SELECT * FROM goals', []));` direkt i `handleApiRequest`. Den lämnar ut alla kontons sparmål utan inloggning, och testfilen gav ändå `ℹ fail 0` och `EXIT=0`. En ny hanterare, en ny metod, omvänt villkor och namnet `readNy` fälls däremot.
**Varför:** Kontrollen söker efter hanterarnas namn och inte efter rollen "allt som väntas in i routern".
**Regel framåt:** Kräv att antalet `await` i `handleApiRequest` är lika med antalet vägar på formen `req.method === '…') { await handle…(`, och att `getDatabase(` och `readRows(` inte står i funktionen. Mutationen ovan ska ge `EXIT=1` med testets kryssrad.

### 2026-12-22 — test: kontovillkoret i SQL_CONFLICT_BUDGET skyddas av inget test, fast ägartestet har raderna som nästan prövar det
**Vad gick fel:** `target.user_id = ?` bytt mot `(target.user_id = ? OR 1 = 1)` i `src/server/categories.js` gav `ℹ fail 0` i `tests/ownership.test.js` och `tests/category-api.test.js`. Appen kan inte nå skillnaden i dag, eftersom en egen kategoris nyckel bara kan användas av sitt eget konto. Men med Annas tak på både Berits nyckel och Mobil i innevarande månad visade Berits borttagning Annas belopp: `Mobil behåller sitt tak på 999,00 kr.` Samma sak hände med `removed.user_id = target.user_id` bytt mot `1 = 1`, ett villkor som byggarens mutationslista inte hade med.
**Varför:** `useBeritsCategory` ger Anna tak på Berits nyckel, men inte på målet i samma månad, och svarets `budgetNotice` asserteras inte.
**Regel framåt:** Ge Anna ett tak på `mobile` i månaden `todayIso().slice(0, 7)` i samma testfall och kräv `budgetNotice: null` i svaret på `DELETE handleRemoveCategory`. En mutationslista för kontovillkor ska ta med varje jämförelse av `user_id`, också mellan två tabeller, inte bara `user_id = ?`.

### 2026-12-22 — gränssnitt: efter ett månadsbyte som misslyckas visar ringen, staplarna, summorna och posterna förra månadens tal under den nya månadens rubrik
**Vad gick fel:** Med DOM-attrappen i en kopia: september visades, `#month-next` trycktes och `GET /api/manad/2026-10` gav `500`. Rubriken blev `Oktober 2026`, men `Kvar` (`8 000,00 kr`), ringens summa (`17 000,00 kr`), sexmånadersdiagrammet (till och med september) och de fyra utgifterna var septembers. Samma bild visas medan svaret väntar. Bara kortet Spenderat och sparat döljs. Koden följer specen, och (DT2) låser beteendet.
**Varför:** `loadMonth` skriver rubriken före svaret. Spec delsteg 4 löste det för procentkortet, men spec delsteg 5 skrev "som efter förra lyckade svaret (som korten)" utan att skilja en omhämtning av samma månad från ett byte av månad.
**Regel framåt:** En tillståndstabell för ett element som visar en månads tal ska ha skilda rader för "samma månad hämtas om" och "en annan månad hämtas", för både väntan och fel. Arkitekten väljer en regel för hela månadsvyn: töm allt som hör till månaden vid ett byte, som `clearPercent` gör, eller behåll rubriken tills svaret kommit. (DT2) ska kräva att rubriken och talen gäller samma månad efter ett `500`.

### 2026-12-22 — gränssnitt: ett dubbelklick på Lägg till i budgeten på räknarsidan skapar samma lån två gånger
**Vad gick fel:** I Chrome mot en riktig lokal server gav dubbelklick med 60, 120 och 200 ms mellan klicken två `POST /api/mallar/2026-12` varje gång, och därmed två likadana fasta kostnader. Kvittot ser ut som efter ett klick, så användaren märker det inte.
**Varför:** Knappen är avslagen bara medan anropet pågår. Svaret kommer på några millisekunder, och till skillnad från appens formulär stängs eller töms inget efter `201`, så det andra klicket träffar en påslagen knapp. (LB3) håller svaret kvar när den prövar dubbelklick och kräver dessutom att knappen är påslagen direkt efter `201`.
**Regel framåt:** Ett formulär som skapar något och ligger kvar efter ett lyckat svar ska inte kunna skickas igen oförändrat. Efter `201` förblir kolumnens knapp avslagen tills ett fält i kolumnens lån eller budgetdel ändras. (LB3) ska pröva ett andra `submit` efter att `201` har kommit och kräva exakt ett `POST`. Skriv regeln i `ARKITEKTUR.md` först.

### 2026-12-22 — gränssnitt: bakåtknappen visar den utloggades räknarsida igen, med inkomstandelen, lånets namn och kvittot
**Vad gick fel:** I Chrome lades ett lån till på `/raknare`, kontot loggades ut, `/villkor` öppnades och `history.back()` kördes. Delen `I din budget` syntes fortfarande, med texten om inkomsterna, månaden och kvittot med lånets namn. Den som tar över datorn kan alltså läsa dem.
**Varför:** Webbläsaren återställer sidan ur sin bakåtcache utan att köra skriptet igen, och inloggningen prövas bara när skriptet körs. Tabellen "Inloggningen" har ingen rad för en återställd sida.
**Regel framåt:** En sida som visar något för ett inloggat konto ska lyssna på `pageshow` och, när `event.persisted` är sant, dölja och tömma delen och hämta inloggningen på nytt. Ett test ska utlösa `pageshow` med `persisted: true` och svaret `401`, och kräva att båda delarna är dolda och tomma.

### 2026-12-22 — test: löptiden i budgetposten kan bli kvar från det första lånet utan att något test faller
**Vad gick fel:** `state.months = result.value.months;` → `state.months ??= result.value.months;` i `src/web/raknare.js` gav `EXIT=0` med `raknare`, `loan`, `sidfot`, `tema`, `hero` och `seo-sidor`. Den som ändrar löptiden från 10 till 24 månader innan klicket hade då fått en kostnad som slutar efter 10 månader. Koden är rätt; skyddet saknas.
**Varför:** Varje test som läser `toMonth` fyller i kolumnens löptid en enda gång.
**Regel framåt:** Ett värde som sparas vid ett `input` och läses vid ett senare klick ska ha ett testfall där det ändras däremellan. (LB3) ska byta löptid efter ett giltigt resultat och kräva den nya `toMonth` och det nya beloppet. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-22 — gränssnitt: efter ett kontobyte ser konto B konto A:s rapport, sparmål och öppna formulär
**Vad gick fel:** Återfall av posten 2026-11-25 ("efter ett kontobyte visar appen förra kontots egna kategorier …"). Konto A loggade ut och konto B loggade in i samma sidladdning, provat med DOM-attrappen i en kopia. Medan B:s `GET /api/rapport/…` och `GET /api/sparmal/…` väntade, och även efter att de gett `403`, stod A:s fyra rapportrader och A:s sparmål kvar i synliga kort. Ett öppet `#item-form-card` visade A:s post (`Hyra`, `12000`), och `#budget-form` A:s belopp. `showLoginView` tömmer månaden och räkningarna, men inte dessa delar. Felet är äldre än (MB1).
**Varför:** Varje rättelse har tömt den del som just granskades. Ingen har gått igenom allt i `#month-view` som visar ett kontos uppgifter.
**Regel framåt:** `showLoginView` ska också tömma och dölja rapportens och sparmålens kort och stänga formulären för post, budgettak, sparmål och insättning. Ett testfall fyller varje sådan del för konto A, loggar in konto B med alla hämtningar hållna och kräver att inget av A:s texter finns kvar, och gör om det med `403` på rapporten och sparmålen. En mutation per tömd del ska ge `EXIT=1`. En ny del som visar kontots uppgifter läggs till i testfallet i samma paket.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — test: en senare regel med samma selektor i en lista skriver över designens färger utan att (FD3), (FR2) eller (MB3) faller
**Vad gick fel:** Återfall av posten 2026-10-13 ("(H12) och (H13) kräver att en regel innehåller en deklaration, men inte att den vinner kaskaden"). Sist i `src/web/style.css` i en kopia gav var och en av raderna `.month-picker h2, .x { color: var(--band-fran); }` (månadens namn blir osynligt på gradienten), `.item > .remove, .x { order: 0; }` och `#month-error:not(:empty), .x { position: static; }` `fail 0` och `EXIT=0` med `design`- och `tema`-testerna. Samma utfall gav `.month-picker h2 { color: var(--band-fran); }` inuti det befintliga blocket `@media (min-width: 80rem)`.
**Varför:** `assertRulesOnce` i `tests/design.test.js` jämför hela selektortexten och hela kontexten. En selektor i en lista, eller i ett annat at-block, räknas därför som en annan regel. "Det testerna inte kan pröva" undantar bara en *annan* selektor som väger tyngre.
**Regel framåt:** `assertRulesOnce` ska dela varje selektorlista på kommatecken. Ingen regel efter den bindande får ha samma selektor och sätta en egenskap som den bindande regeln sätter, oavsett at-block, om den inte själv står i facit eller i en uttrycklig undantagslista. Provat i en kopia: dagens fil ger en enda träff, `align-items` för `.sidomeny` i `@media (min-width: 60rem)`, som är undantaget. De fyra raderna ovan ska stå i kravlistan och ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — test: fokusramen på appens knappar kan tas bort utan att något test faller
**Vad gick fel:** `button:focus-visible { outline: none; }` och `* { outline: none; }` sist i `src/web/style.css` gav var för sig `fail 0` och `EXIT=0` med `design`- och `tema`-testerna. `style.css` har ingen egen fokusregel för knappar, så webbläsarens ram är det enda som visar var tangentbordet står. I Chrome syns den i dag på alla knappar i månadsvyn, i ljust och mörkt läge.
**Varför:** Spec delsteg 7 ändrar bakgrunden under knapparna men nämner inte fokusramen, så den fick inget krav.
**Regel framåt:** Ett test ska läsa `style.css` och avvisa varje `outline` och `outline-style`, `outline-width` eller `outline-color` med värdet `none`, `0` eller `transparent`, i varje regel och utan hänsyn till skiftläge. De två mutationerna ovan ska ge `EXIT=1`. Arkitekten skriver in kravet i spec delsteg 7 först.

### 2026-12-22 — test: kaskadspärren i design.test.js känner inte igen kortformer som inte är ett prefix av egenskapen
**Vad gick fel:** Sist i `src/web/style.css` i en kopia gav `.month-content, .x { flex-direction: column; }` och `#month-error:not(:empty), .x { inset: auto; }` var för sig `fail 0` och `EXIT=0`. Den första lägger Kommande räkningar och Budget under varandra igen på bred skärm, och den andra gör att felraden inte längre fastnar överst.
**Varför:** `setsSameProperty` jämför bara namnets början. `flex-flow` sätter `flex-direction` och `flex-wrap`, och `inset` sätter `top`, men namnen har inte samma början.
**Regel framåt:** `setsSameProperty` ska ha en tabell för de kortformer som inte är ett prefix, minst `flex-flow` (`flex-direction`, `flex-wrap`) och `inset` (`top`, `right`, `bottom`, `left`). De två raderna ovan ska ge `EXIT=1`.

### 2026-12-22 — gränssnitt: bakåtknappen visar förra kontots månad i /app efter utloggningen
**Vad gick fel:** Provat i Chrome mot en riktig server: `/app` inloggad som Anna, `/raknare`, `/app` igen, **Logga ut** och bakåt två gånger. Webbläsaren återställde den första `/app` ur bakåtcachen, med `anna@example.se`, posten `Hemliga hyran` och `9 876,00 kr` synliga, medan `GET /api/mig` gav `401`.
**Varför:** `clearAccountView` tömmer bara den sida där utloggningen sker. `raknare.js` fick en lyssnare på `pageshow` samma dag, men ingen frågade om `app.js` har samma lucka, och (KB1) prövar bara en enda sidinstans.
**Regel framåt:** `app.js` ska lyssna på `pageshow`. När `event.persisted` är sant visas inget av kontots uppgifter förrän `GET /api/mig` har svarat: anropa `showLoginView()` och därefter `loadMe()`, eller ladda om sidan. Arkitekten skriver raden i specen först. (KB1) ska få ett fall med `persisted: true` och svaret `401`, och mutationen som tar bort lyssnaren ska ge `EXIT=1`. Prova flödet ovan i en webbläsare efteråt. En rättelse av bakåtcachen på en sida ska prövas på varje sida som visar kontots uppgifter.

### 2026-12-22 — gränssnitt: bakåt från integritetspolicyn byter Skapa konto mot Logga in och tömmer adressen
**Vad gick fel:** Provat i Chrome: `/app?registrera`, adressen ifylld, `/integritet` (sidan formuläret länkar till) och bakåt. Vyn var `Logga in` med tomt adressfält, fast adressen i webbläsaren fortfarande slutade på `?registrera`.
**Varför:** Lyssnaren på `pageshow` anropar `showLoginView()` också när ingen var inloggad, och `startInRegister` är förbrukad sedan första visningen.
**Regel framåt:** Lyssnaren ska behålla inloggningsvyns läge och adressfält när inloggningsvyn redan visades före återställningen. Lägg till ett fall i (KB1) med `?registrera`, en ifylld adress och `persisted: true`, följt av `401`.

### 2026-12-22 — test: loadMe kan kontrollera kontot före kroppen utan att något test faller
**Vad gick fel:** Återfall av posten 2026-12-03 ("(RG14) håller bara konto A:s svar …"). Kontrollen `loadMeEpoch < accountEpoch` flyttad till före `readJson(response)` i `loadMe` gav `EXIT=0` med `tests/app.test.js` och `tests/login.test.js`. Koden är rätt.
**Varför:** Testet för ett sent `/api/mig` avvisar anropet, och inget test håller kroppen.
**Regel framåt:** Lägg till ett fall där svaret på `/api/mig` har kommit men dess `json()` väntar när `pageshow` utlöses, och kräv att den gamla adressen inte visas. Mutationen ovan ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-22 — test: signedOut kan bli falskt först när svaret på /api/mig har kommit, utan att något test faller
**Vad gick fel:** `signedOut = false;` flyttad från början av `loadMe` till raden före `renderUser(body.email);` gav `EXIT=0` med `tests/app.test.js` och `tests/login.test.js`. Koden är rätt.
**Varför:** Testet för en väntande hämtning gäller sidans första laddning, där `signedOut` redan är falskt. Inget test återställer sidan medan hämtningen efter en inloggning i formuläret väntar.
**Regel framåt:** Lägg till ett fall i (KB1): `401` vid start, inloggning i formuläret, håll svaret på `GET /api/mig`, utlös `pageshow` med `persisted: true` och kräv ett nytt `GET /api/mig` och att det gamla svaret inte skrivs. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-27 — inloggning: tre löften om gränserna i del 14 håller inte för gränsfallen
**Vad gick fel:** Specens beskrivning av `requestCode` och `logIn` byggdes som en skiss mot PGlite i scratchpad. (1) En enda IP-adress som bad om koder till olika adresser fick iväg 480 mejl på ett dygn, eftersom taket per IP bara gäller per timme (20). Specen nämner risken att mejlkvoten tar slut bara för förfalskade IP-adresser. (2) Specen säger att en ensam IP-adress "aldrig" kan fylla adressens tak. Rader som väntar på att nekas räknas ändå: med 30 parallella anrop i en slinga från en annan IP nekades ägaren 1 gång av 60, fast angriparen inte fick iväg ett enda mejl. (3) När `send` gav `false` togs raden bort, och 50 utskick till samma adress gick igenom. Vid en nådd tidsgräns kan mejlet ändå ha skickats. (4) "Koden går att försöka med igen" efter ett fel i steg 7 gäller inte på femte försöket, för då är `attempts` redan 5.
**Varför:** Gränserna räknades ut för ett anrop i taget och per adress, inte för en IP-adress mot många adresser, för rader som ännu inte är avgjorda eller för ett osäkert svar från Resend.
**Regel framåt:** För varje tak ska specen svara på fyra frågor: hur mycket en ensam IP-adress kan göra på ett dygn mot alla adresser, om rader som nekas räknas mot någon annan, om ett misslyckat utskick räknas (skilj "Resend svarade fel" från "inget svar") och vad som händer på sista försöket. Varje svar får ett fall i (LC4), (LC6) eller (LC7).

### 2026-12-27 — loggning: en nyckel med radbrytning eller fel tecken loggas som "ingen kontakt med Resend"
**Vad gick fel:** `fetch` med `Authorization: Bearer re_abc\n…`, eller med ett `å` i nyckeln, avvisas innan något skickas med `TypeError` utan `cause.code`. Enligt rad 4 i del 14 blir loggen `ingen kontakt med Resend (TypeError).`, alltså fel orsak. `error.message` innehöll hela nyckeln, så regeln att aldrig logga den behövs.
**Varför:** Rad 4 räknar varje avvisat `fetch` som ett nätfel. Specen trimmar nyckeln men säger inget om tecken inuti den.
**Regel framåt:** Pröva nyckelns form före `fetch` och ge den en egen loggrad utan värdet, till exempel `RESEND_API_KEY har otillåtna tecken.` (ML3) ska ha fall med radbrytning, blanksteg, citattecken och `å` i nyckeln, och kräva att loggen saknar nyckeln.

### 2026-12-27 — process: PLAN.md och ARKITEKTUR.md lägger de publika texterna i del 14 i olika paket
**Vad gick fel:** `PLAN.md` lägger texterna om lösenord på de publika sidorna i paket 3, också i Klar när. `ARKITEKTUR.md` lägger dem, och testet (TX1), i paket 4. Paket 4 har i `PLAN.md` bara granskare och dokumentator, så ingen byggare skulle bygga dem. `PLAN.md` har dessutom fyra användarbeslut och `ARKITEKTUR.md` två: provet före push och Ta bort konto med e-postadressen står inte som beslut i specen.
**Varför:** De två filerna skrevs var för sig och jämfördes inte paket för paket.
**Regel framåt:** Innan specen lämnas till granskaren jämförs varje pakets innehåll, agent och Klar när i `PLAN.md` med specens rubriker "(paket N)", och listorna över användarens beslut ska vara desamma i båda filerna.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-27 — test: en mutation i (KG14-1) kan inte fällas av det punkten prövar, och ett fall i (KG14-5) saknar regel
**Vad gick fel:** (KG14-1) kräver att borttagningen av tillståndet vid `204` fälls för sig. Efter `204` körs `loadMe()`, och dess `200` tar bort samma tillstånd, så mutationen ger samma utfall i det beskrivna flödet. (KG14-5) kräver att "`202` efter `pageshow` skrivs inte", men i läget `email` gör `pageshow` ingenting när `signedOut` är sant. `loginStep` är då oförändrad, och svaret skrivs enligt regeln om sena svar.
**Varför:** Mutationerna och fallen skrevs ur händelsetabellen rad för rad, utan att följa vad nästa händelse i flödet gör.
**Regel framåt:** Utförs samma sak av två händelser i följd ska testet stanna mellan dem: här hålls eller misslyckas `GET /api/mig` efter `204`, och `sessionStorage` ska redan vara tom. Ett fall om sena svar anger läget och vad som ökar räknaren (här Skicka ny kod i kodsteget, när det sparade tokenet är borttaget).
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-27 — test: "ingen tidsgräns behövs" i (LC7) stämmer inte, för PGlite håller processen vid liv
**Vad gick fel:** Återfall av posten 2026-09-04 ("storage-testet hänger för alltid i stället för att falla"). Specen säger att mutationen "`send` flyttad in i transaktionen" fäller testet av sig själv, eftersom löftet aldrig avgörs. I en skiss med PGlite hängde körningen i stället tills `timeout 60` bröt den (`EXIT=124`), utan kryssrad för testet. Med en tidsgräns på 2 sekunder föll den fortfarande inte, eftersom `db.close()` i `t.after` väntade på samma lås. När det hållna löftet släpptes före `close` gav mutationen `EXIT=1` med rätt kryssrad, och rätt kod gav `EXIT=0`.
**Varför:** Påståendet bygger på att `node:test` avbryter när inget mer finns att göra, men en öppen PGlite håller händelseloopen igång.
**Regel framåt:** Ett test som håller ett löfte ska kapplöpa väntan mot en namngiven tidsgräns med en rad i tabellen under "Inget test asserterar på körtid", och släppa det hållna löftet före assertionen och före `db.close()`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-27 — test: låset i requestCode och IP-adressen i vägen för koden kan tas bort utan att något test faller
**Vad gick fel:** Återfall av posten 2026-10-10 ("tre delvillkor i rapportens nya kod överlever mutation"). Koden är rätt, men tre mutationer gav `EXIT=0` med `auth`- och `api`-testerna. (1) `ip: clientIp(req)` borttaget ur `handleRequestCode`: alla begäranden räknas då som IP-adressen `okänd`, så hela appen delar på 40 koder per dygn och resten kan inte logga in. (2) `pg_advisory_xact_lock` borttaget, eller flyttat sist i transaktionen: i PostgreSQL kan parallella begäranden då gå över taken. (3) `SCHEMA_SQL` körs inte när `schema_version` finns men är tom, trots att specen kräver det.
**Varför:** Testerna av taken anropar `requestCode` direkt med en egen IP-adress, så ingen prövar vad hanteraren skickar. Låset antogs vara omöjligt att pröva i PGlite, men det är bara samtidigheten som är det. Satsernas ordning går att spela in genom att skicka in ett objekt med `run` och `transaction` i stället för databasen.
**Regel framåt:** Varje argument en hanterare skickar vidare ska ha ett test genom vägen: kräv att `request_ip` i `login_codes` är anropets adress. "Går inte att pröva" ska ange exakt vad som inte går. Lägg till ett test som spelar in satserna i `requestCode` och kräver att låset är den första i transaktionen och att `send` kommer efter den.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-27 — gränssnitt: dubbelklick på Skicka ny kod efter fem fel träffar Tillbaka på en telefon
**Vad gick fel:** Provat i Chrome på 320 och 390 px: fem felaktiga koder och sedan dubbelklick på `Skicka ny kod`. Adresssteget visades, fast en ny kod hade skickats. Den koden går inte att använda, och användaren måste begära en till. På 1280 px händer det inte.
**Varför:** `resendCode` tömmer felraden direkt. Texten är två eller tre rader hög, så knapparna flyttas uppåt och det andra klicket hamnar på `Tillbaka och ändra adressen`. DOM-attrappen har ingen layout och kan inte se det.
**Regel framåt:** Ett klick som ändrar höjden ovanför en knapp får inte flytta en annan knapp in under pekaren. Medan `Skicka ny kod` väntar ska felraden stå kvar, eller `#change-email` vara avslagen. Arkitekten väljer och skriver det i del 14. Prova dubbelklicket i Chrome på 320 och 390 px efteråt.

### 2026-12-27 — tillgänglighet: fokus försvinner när inloggningen byter steg
**Vad gick fel:** Provat i Chrome: efter `Skicka kod`, `Skicka ny kod` och `Tillbaka och ändra adressen` är `document.activeElement` lika med `body`. Den som använder tangentbord eller skärmläsare måste leta upp fältet igen, och alla andra måste klicka i det.
**Varför:** Elementet som hade fokus döljs eller slås av, och varken specen eller koden säger vart fokus ska.
**Regel framåt:** När ett steg döljer elementet med fokus ska koden flytta fokus till nästa stegs fält: `#login-code` i kodsteget och `#login-email` efter Tillbaka och `410`. Flytta inte fokus vid sidans första laddning. Kravet skrivs i del 14 med ett test och en mutation som tar bort flytten.

### 2026-12-27 — test: setPendingLogin kan sluta öka loginStep utan att något test faller
**Vad gick fel:** `loginStep += 1;` borttaget ur `setPendingLogin` i `src/web/app.js` gav `fail 0` och `EXIT=0` med `tests/login.test.js` och `tests/app.test.js`. Med mutationen sparar ett sent `202` på Skicka ny kod ett nytt steg i `sessionStorage` efter en lyckad inloggning. Koden är rätt.
**Varför:** Överallt utom vid `204` och `200` följs `setPendingLogin` av `setLoginMode`, som också ökar räknaren. Inget test låter en ny kod vänta medan den gamla koden loggar in.
**Regel framåt:** (KG14-5) ska få fallet: Skicka ny kod hålls, den gamla koden ger `204`, månaden visas, `202` kommer sist, och inget steg får vara sparat. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-27 — test: knappen i rutan Kom igång på en minut kan leda till Logga in utan att något test faller
**Vad gick fel:** `<a class="knapp knapp-guld" href="/app?registrera">` i `src/web/landning.html` bytt mot `href="/app"`, i en kopia, gav `EXIT=0` med `startsida`, `sidfot`, `sidor`, `seo`, `seo-sidor`, `hero`, `tema` och `logga`. Koden är rätt; skyddet saknas.
**Varför:** Del 15 föreskriver länken ordagrant, men (SS1) jämför bara synlig text, och döda länkar-testet godtar `/app`.
**Regel framåt:** (SS1) ska kräva att sektion 5 har exakt en `<a>` med `class` `knapp knapp-guld` och `href` `/app?registrera`. Mutationen ovan ska ge `EXIT=1`. En länk som specen skriver ordagrant prövas på sin adress, inte bara på sin text.

### 2026-12-27 — tema: fyra tokener förlorade sin sista användare när reglerna i landning.css togs bort
**Vad gick fel:** Återfall av posten 2026-10-13 ("--gron-djup blev en token utan användare"). `--ikon-guld-pa-mork`, `--ikon-bla-ljus-pa-mork`, `--ikon-mynt-text` och `--yta-upphojd` i `src/web/tema.css` hade var sin `var()` på `main` och har ingen i del 15.
**Varför:** Specen säger att oanvända regler tas bort, men inte vad som händer med tokenerna de läste. Den fjärde nämndes inte i redovisningen, eftersom kontrasttabellen i `tests/tema.test.js` fortfarande nämner den.
**Regel framåt:** Ta bort de tre första (provat i en kopia: `EXIT=0`) och raderna om dem i del 9. För `--yta-upphojd` avgör arkitekten: ta bort den med sina rader i `CONTRAST_ROWS`, eller skriv i `ARKITEKTUR.md` varför den står kvar. När regler tas bort körs `grep -rn "var(--x)" src` för varje token de läste, och en träff i `tests/` räknas inte som en användare.

### 2026-12-27 — gränssnitt: ett klick på Skicka kod innan app.js har laddats lägger e-postadressen i webbadressen
**Vad gick fel:** Provat i Chrome mot en lokal server: när formuläret skickas direkt när `/app` visas, innan skriptet har laddats, hämtar webbläsaren `/app?email=<adressen>&code=`. Ingen kod skickas, fältet töms och inget fel visas. Adressen kan hamna i driftens åtkomstloggar.
**Varför:** Formuläret syns i `index.html` före skriptet och saknar `method`, så webbläsaren skickar det själv med GET. DOM-attrappen har alltid skriptet laddat och kan inte se det.
**Regel framåt:** Ett formulär som bara fungerar med skript ska inte gå att skicka före skriptet. Sätt `disabled` på `#login-submit` i `index.html` och slå på knappen i `app.js` när lyssnaren finns. Arkitekten skriver det i del 14, med ett test som läser uppmärkningen.

### 2026-12-28 — test: tre mutationer i del 16 A prövar inte villkoret de står på
**Vad gick fel:** (B4) byter dygnsvillkoret i SQL-satsen mot `TRUE` och (B5) stryker `attempted_at > ?`. Provat i PGlite: båda ger `bind message supplies 4 parameters, but prepared statement "" requires 3`, så testet faller av ett trasigt anrop. Dygnsvillkoret kan dessutom inte avgöra något i (B4), eftersom steg 1 redan svarar cachen samma dygn. (A1) muterar minustecknet i nollmönstret men räknar inte upp strängen `'-0'`.
**Varför:** Mutationerna skrevs utan att köras och utan att stegen före villkoret lästes.
**Regel framåt:** En mutation i SQL ska behålla antalet parametrar, till exempel `(<villkoret> OR TRUE)`. Ange en indata där bara det villkoret avgör, annars står det under "Det testerna inte kan pröva".
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-28 — valuta: specen säger inte vilka belopp formatCurrency ska godta
**Vad gick fel:** Del 16 A säger att varje export kastar utanför valideringens gränser, och beloppsgränsen är 999 999 999 hundradelar. Högsta giltiga belopp blir mer än så efter omräkning: 9 999 999,99 kr är cirka 3,3e10 hundradelar forint (kurs 0,0306) och 999999999000 vid den lägsta kursen. Med samma gräns i `formatCurrency` kastar vyn mitt i inmatningen.
**Varför:** Gränsen skrevs för indata, inte för resultatet som visas.
**Regel framåt:** En funktion som skriver ut ett uträknat värde får sin gräns ur det största möjliga resultatet. Skriv talet i specen och pröva det i (A11).

### 2026-12-28 — test: sparposten för ett mål som nås samma månad kan bli utan slut utan att något test faller
**Vad gick fel:** `toMonth: plan.endMonth` → `toMonth: plan.startMonth === plan.endMonth ? null : plan.endMonth` i `savingBudgetDraft` gav `EXIT=0` med `calc`- och `exchange`-testerna. Mallens validering godtar `null`, och då dras hela målbeloppet varje månad i all framtid. Koden är rätt; skyddet saknas.
**Varför:** (A9) prövar utkastet bara för sju månader. Planen för en enda månad används bara till kvittot.
**Regel framåt:** (A9) ska kräva hela `body` också för `EN_MANAD`, med `toMonth: '2026-12'`. Mutationen ovan ska stå i kravlistan och ge `EXIT=1`. En text och ett utkast som byggs ur samma plan prövas med samma planer.

### 2026-12-28 — valutakurs: två processer kan båda hämta kursen när den enas now är några millisekunder äldre
**Vad gick fel:** Process A tog försöket med `10:00:00.005`, process B kom efter med `10:00:00.000`. B:s sats såg ett försök "i framtiden", trodde att klockan ställts tillbaka och hämtade också. Samma sak hände i en process när Riksbanken svarade 429 snabbt och ett äldre anrop läste cachen långsamt. Båda gav 2 hämtningar.
**Varför:** Sista ledet i `SQL_CLAIM_ATTEMPT` har ingen marginal, och (B6) ger båda processerna samma `now`.
**Regel framåt:** Räkna klockan som tillbakaställd först när försöket ligger mer än en minut fram: skicka `now` plus 60 sekunder som sista parameter (provat: 1 hämtning, alla tester gröna). (B6) ska ha ett fall där den andra processens `now` är 5 ms äldre. Ändra specen först.

### 2026-12-28 — loggning: går cachen inte att skriva loggas en rad per anrop från vem som helst
**Vad gick fel:** 200 anrop till `readExchangeRates` med en databas som går att läsa men inte skriva gav 200 loggrader. Vägen kräver ingen inloggning, så en besökare kan fylla loggen.
**Varför:** Pausen på en timme ligger i databasen, och just den skrivningen misslyckas.
**Regel framåt:** En loggrad på en väg utan inloggning ska ha en gräns som inte beror på det som gått sönder: logga misslyckad skrivning av försöket högst en gång per `RETRY_PAUSE_MS` och process. Test: 20 anrop i följd ger en rad, och ett anrop en timme senare ger en till.

### 2026-12-28 — test: att den första av två kurser med samma datum gäller står inte i specen och skyddas inte
**Vad gick fel:** `row.date > latest.date` → `>=` i `src/server/rates.js` gav `EXIT=0` med `tests/rates.test.js`. Koordinatorns avgörande finns inte i del 16 A.
**Varför:** (B2) prövar dubbletter bara med olika datum.
**Regel framåt:** Skriv regeln i "Tolkningen" och ge (B2) två giltiga rader med samma datum och olika värden. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-28 — gränssnitt: Tillbaka och Skicka ny kod kastar fel när koden just har godtagits
**Vad gick fel:** Provat i Chrome: mellan `204` på koden och svaret på `GET /api/mig` går båda knapparna att klicka. `returnToRegister` och `resendCode` i `src/web/app.js` läser då `pendingLogin`, som är `null`, och kastar `TypeError`. Kontot påverkas inte och månaden öppnas som vanligt, men klicket gör ingenting.
**Varför:** `setPendingLogin(null)` körs medan kodsteget fortfarande syns, och bara `#login-submit` är avslagen under väntan.
**Regel framåt:** När ett tillstånd nollställs medan dess knappar syns ska knapparna vara avslagna eller lyssnaren sluta direkt när tillståndet är `null`. Lägg till ett fall i (KG14-5) som håller `GET /api/mig` efter `204`, klickar på båda och kräver att inget kastas.

### 2026-12-28 — test: gränsen för loggraden om cachen kan sluta gälla efter en timme utan att något test faller
**Vad gick fel:** `writeFailureLoggedAt = time;` → `writeFailureLoggedAt ??= time;` i `src/server/rates.js` gav `EXIT=0` med `tests/rates.test.js`. Efter den första timmen loggas då varje anrop igen. Koden är rätt.
**Varför:** (B3) gör ett enda anrop efter en timme och slutar där.
**Regel framåt:** Ett test av en gräns som börjar om ska också pröva perioden efter omstarten: ett anrop till, `11:00:01.000`, ska inte ge en tredje rad. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-28 — gränssnitt: rapportens valda periodknapp får vit text på nästan vit yta när man trycker på den
**Vad gick fel:** Provat i Chrome i ljust läge: efter ett tryck på `3 mån` på 390 px, och vid hovring på dator, är texten `rgb(255, 255, 255)` på `rgb(238, 241, 247)`, ungefär 1,1:1. Texten går inte att läsa.
**Varför:** `button.secondary:hover` väger tyngre än `.report-periods [aria-pressed="true"]` och byter bara bakgrunden. På telefon ligger hovringen kvar efter trycket.
**Regel framåt:** En vald knapp ska ha en egen regel för `:hover` som sätter bakgrunden. Flytta regeln från `.calc-tabs` till `.report-periods [aria-pressed="true"]:hover`, som täcker båda. Ett test läser regeln, och mutationen som tar bort den ska ge `EXIT=1`.

### 2026-12-28 — gränssnitt: kalenderikonen är svart på mörkblått i månadsvyns två datumfält
**Vad gick fel:** Provat i Chrome i mörkt läge: ikonen i `#goal-target-date` är svart på `rgb(10, 60, 126)` och syns knappt. `#deposit-date` har samma stil. I Räkna är den vit.
**Varför:** Bara `#calc-goal-date` har `color-scheme: light dark`.
**Regel framåt:** Sätt `color-scheme: light dark` på `input[type="date"]` i stället för på ett id, så att nya datumfält också får det. Ett test läser regeln.

### 2026-12-28 — gränssnitt: ett långt ord som namn gör sidan bredare än skärmen
**Vad gick fel:** Provat i Chrome: 60 tecken utan mellanslag i `Vad sparar du till?` gör kvittot i Räkna så brett att sidan blir 984 px på en skärm på 320, och 1 596 på 1 280. Samma post gör månadsvyn 1 003 px bred på 320.
**Varför:** `#calc-goal-budget-done` och postens rad i månaden saknar `overflow-wrap: anywhere`. Specen kräver bara att stora belopp får brytas.
**Regel framåt:** Varje element som visar ett namn användaren skrivit ska ha `overflow-wrap: anywhere`. Prova med 60 `W` på 320 px och jämför `scrollWidth` med `clientWidth`, utan mobilemulering: med den växer `innerWidth` med sidan och felet syns inte.

### 2026-12-28 — test: rapporten kan låta bli att hämtas om efter sparposten i Räkna utan att något test faller
**Vad gick fel:** `void loadMonthAndReport();` → `void loadMonth();` i `onAdded` i `src/web/app.js` gav `EXIT=0` med `tests/rakna.test.js`. Rapporten visar då gamla summor. Koden är rätt.
**Varför:** (C9) prövar att månaden hämtas om, men inte rapporten.
**Regel framåt:** (C9) ska kräva både `GET /api/manad/…` och `GET /api/rapport/…` efter `201`. Mutationen ovan ska stå i kravlistan och ge `EXIT=1`.

### 2026-12-28 — test: beskedet om mer än 200 år kan försvinna när ett annat fält lämnas utan att något test faller
**Vad gick fel:** `hasLeftAmortization ||= field === amortizationField` → `hasLeftAmortization = field === …` i `src/web/rakna.js` gav `EXIT=0` med `tests/rakna.test.js` och `tests/design.test.js`. Då försvinner beskedet när man lämnar till exempel lånebeloppet, och rutan är tom utan förklaring. Koden är rätt.
**Varför:** (C19) lämnar bara räntan före amorteringen, aldrig ett annat fält efter den.
**Regel framåt:** (C19) ska lämna amorteringen med `500`, sedan lämna lånebeloppet och kräva att beskedet står kvar. Mutationen ovan ska stå i kravlistan och ge `EXIT=1`.

### 2026-12-28 — test: länkfiltret för källor kan tappa ^ och släppa igenom javascript: utan att något test faller
**Vad gick fel:** `/^https:` → `/https:` i `SOURCE_PAGE` i `src/server/markdown.js` gav `EXIT=0` med `tests/markdown.test.js`. Då blir ``[a](javascript:alert`1`//https://x.se/)`` en länk som kör skript. Koden är rätt.
**Varför:** Inget av de förbjudna målen i (AR3) innehåller en godkänd adress längre in.
**Regel framåt:** (AR3) ska ha målet ovan. Varje mönster som godkänner något ska prövas med ett godkänt värde som har något otillåtet före och efter sig.

### 2026-12-28 — artiklar: belopp i löptexten delas mellan två rader
**Vad gick fel:** Provat i Chrome med de tre utkasten: `6 000 kronor` blir `6` sist på en rad och `000 kronor` på nästa, på 820 och 1280 px. På 320 och 390 px händer det i alla tre artiklarna.
**Varför:** Texterna har vanliga mellanslag, och ingen regel i del 16 B säger något om belopp i Markdown.
**Regel framåt:** Tolken byter mellanslaget mellan siffergrupper, och mellan ett tal och `kr`, `kronor` eller `%`, mot U+00A0. Skribenten ska inte skriva osynliga tecken själv. Arkitekten skriver regeln, och (AR1) prövar den.

### 2026-12-28 — artiklar: en fil med mycket många fel stoppar hela servern
**Vad gick fel:** En artikelfil med 150 000 fel fick `parseArticle` att kasta `Maximum call stack size exceeded` (120 000 gick bra). Då startar inte servern, fast specen säger att en trasig fil bara utelämnas.
**Varför:** `errors.push(...markdown.errors)` skickar varje fel som ett eget argument, och `readArticleFile` fångar bara fel från läsningen.
**Regel framåt:** Sprid aldrig en lista av okänd längd i ett anrop, använd `concat` eller en loop. (AR5) ska ha en sådan fil bland två hela.

### 2026-12-28 — test: bara rubriken i artikelkortet kan bli klickbar utan att något test faller
**Vad gick fel:** `.artikel-kort a::after {` → `.artikel-kort b::after {` i `src/web/landning.css` gav `EXIT=0` med `articles`, `startsida`, `design` och `tema`. Då öppnar ett klick på bilden ingenting. Koden är rätt, provad i Chrome.
**Varför:** Specen kräver att hela kortet går att klicka på, men kravlistan har ingen punkt för regeln.
**Regel framåt:** (AR16) ska kräva regeln med `position: absolute` och `inset: 0`, och `position: relative` på `.artikel-kort`. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-28 — konto: taket för mejl nollställs när kontot raderas
**Vad gick fel:** I skissen av spec Etapp 1 skickade en IP-adress 90 kodmejl till samma främmande adress inom en timme, fast taket är 3 i timmen och 6 om dygnet. Varje konto begärde adressbyte tre gånger, raderades och ersattes av ett nytt.
**Varför:** Taken räknas på rader i `account_codes`, som försvinner med kontot (`ON DELETE CASCADE`). Räkningen per ny adress och per IP hör inte till kontot.
**Regel framåt:** Rader som ett tak räknas på får inte tas bort av den som begränsas. Räkna i en egen tabell utan koppling till kontot. (KO5) ska radera kontot mellan två begäranden och kräva att taken för den nya adressen och IP-adressen står kvar.

### 2026-12-28 — inloggning: en återställningslänk till den gamla adressen kan gälla efter adressbytet
**Vad gick fel:** I skissen hade `finish` läst kontot när bytet blev klart. Länken sparades efteråt, gick till den gamla adressen och satte ett nytt lösenord på kontot med den nya adressen.
**Varför:** Jobbet efter svaret läser kontot och skriver länken i två steg, och bytet stänger bara länkar som redan finns.
**Regel framåt:** Ett jobb som skriver en behörighet efter svaret låser `users`-raden (`WHERE email = ? FOR UPDATE`) i samma transaktion som det skriver raden. Den som förbrukar en länk eller kod kräver att `UPDATE … AND used_at IS NULL` ändrade en rad. (GL2) ska byta adress medan `finish` hålls och kräva att ingen länk skickas.


### 2026-12-28 — gränssnitt: Spara tar inte om nästa post fylls i medan den förra hämtas om
**Vad gick fel:** Provat i Chrome på 390 px, lika i `origin/main`: formuläret stängs direkt efter `201`, men `#item-submit` är avslagen i ungefär en sekund till. Den som öppnar formuläret och klickar på Spara under tiden får inget svar, och inget `POST` skickas. Det var det som fällde provskriptets steg "inkomst". Med 2,5 sekunders väntan gick 20 av 20.
**Varför:** `submitForm` väntar på `reloadAfterItemChange()` (månaden, rapporten och räkningarna) innan `finally` slår på knappen och nollställer `submitInProgress`. `submitGoal`, `submitDeposit` och `submitBudget` bör läsas för samma form.
**Regel framåt:** Spärren mot dubbelklick gäller anropet som sparar, inte omhämtningen efter det. Slå på knappen och nollställ flaggan när svaret är läst och formuläret stängt, före omhämtningen. Ett test ska hålla omhämtningen, öppna formuläret igen, skicka och kräva ett andra `POST`. Dubbelklick på samma post ska fortfarande ge ett enda. Mutationen som flyttar tillbaka raden ska ge `EXIT=1`.

### 2026-12-28 — test: check-deps kan sluta stoppa bygget utan att något test faller
**Vad gick fel:** `process.exitCode = code;` → `process.exitCode = 0;` i `scripts/check-deps.js` gav `EXIT=0` med `tests/check-deps.test.js`, och det gjorde också `'ETIMEDOUT' ? null` → `? ''`. Med den första går varje allvarlig sårbarhet igenom. Koden är rätt: `lodash@4.17.15` gav `EXIT=1` med npm 10.
**Varför:** Testerna anropar bara `judgeAudit`. Ingen kör skriptet som ett program.
**Regel framåt:** Ett skript som ska stoppa ett bygge prövas som en process. Starta `scripts/check-deps.js` med `npm_execpath` pekad på en liten fil som skriver ut `audit-sarbar.json` respektive `audit-ren.json`, och kräv exitkod `1` och `0`. Den första mutationen ska ge `EXIT=1`. Tidsgränsen prövas genom att den går att skicka in, eller skrivs upp som oprövad.

### 2026-12-28 — inloggning: tio fel per konto gäller inte när försöken skickas samtidigt
**Vad gick fel:** 60 fel lösenord skickade på en gång prövades alla, både mot `POST /api/mig/radera-kod` (60 svar `400`, inget `429`) och mot `POST /api/auth/logga-in` (60 svar `401`). Inloggningen är lika i den publicerade koden.
**Varför:** Antalet fel räknas före lösenordsprövningen, och försöket sparas efter den. Alla samtidiga anrop ser därför noll fel.
**Regel framåt:** Räkna och spara försöket innan lösenordet prövas, i samma transaktion och med kontots eller adressens lås först, och märk raden som lyckad efteråt. Så gör redan koderna. Ett test ska skicka 30 fel samtidigt och kräva att högst tio prövas, för båda vägarna.

### 2026-12-28 — konto: en främling kan ensam stoppa bytet till en viss adress
**Vad gick fel:** Ett annat konto begärde byte till den adress Anna ville ha, tre gånger och sedan tre gånger till en timme senare. Annas eget byte gav `429` direkt och fortfarande två timmar senare. Det går att upprepa varje dygn.
**Varför:** Taket för den nya adressen (3 i timmen, 6 om dygnet) räknas bara per adress. För Glömt lösenord finns ett lägre tak per adress och IP, så att en ensam inte kan fylla adressens tak.
**Regel framåt:** Ett tak som skyddar en adress ska ha ett lägre tak per begärande konto och IP-adress under sig. (KO5) ska låta ett konto fylla sitt tak och kräva att ett annat konto fortfarande kan begära samma adress.

### 2026-12-28 — gränssnitt: en gammal flik visar ett konto och tar bort ett annat
**Vad gick fel:** Provat i Chrome: flik 1 visade `tva@example.se`, och i samma webbläsare loggade `bert@example.se` in i en annan flik. Ta bort kontot i flik 1, med samma lösenord på båda kontona, skrev "Vi har skickat en kod till tva@example.se". Koden gick till bert, och när den skrevs in raderades berts konto. Fliken sade bara "Kontot är borttaget."
**Varför:** Kakan delas av alla flikar, men adressen på sidan är den som gällde när sidan laddades. Anropen säger inte vilket konto användaren ser.
**Regel framåt:** Ett anrop som tar bort eller ändrar kontot ska bära adressen som visas, och servern ska neka när den inte är sessionens, innan något mejl skickas. Mejlet om borttagning ska namnge kontots adress. Test: konto A visas, kakan byts till B, och radera-kod, epost-kod och logga-ut-alla nekas utan mejl.

### 2026-12-28 — gränssnitt: tappas svaret på raderingen får användaren veta att servern inte nåddes
**Vad gick fel:** Provat i Chrome: servern raderade kontot men svaret kom inte fram. Kortet sade "Det gick inte att nå appens server. Försök igen." Nästa klick visade inloggningsvyn utan någon förklaring, och adressen låg kvar i `sessionStorage`. Vid bytet av adress sade nästa klick "Koden gäller inte längre", fast adressen var bytt.
**Varför:** Ett avbrutet anrop behandlas som om det aldrig nådde servern.
**Regel framåt:** Efter ett avbrutet anrop som raderar eller byter adress frågar sidan `GET /api/mig` och säger vad som gäller. Går det inte heller ska texten säga att det är oklart om ändringen gjordes. Test: anropet utförs, svaret kastas bort, och texten får inte påstå att inget har hänt.

### 2026-12-28 — gränssnitt: webbläsaren skickar ett tappat anrop igen, och raderingen slutar i en tyst inloggningsvy
**Vad gick fel:** Provat i Chrome genom en proxy som bröt anslutningen när servern hade svarat. Chrome skickade samma `DELETE /api/mig` en gång till. Loggen visade `204` och sedan `401`, och sidan visade inloggningsvyn utan ett ord om kontot. Samma sak hände vid bytet av adress och Logga ut från alla enheter.
**Varför:** Bryts en återanvänd anslutning innan svaret börjat skickar webbläsaren om anropet själv, också `POST` och `DELETE`. Sidan ser då ett vanligt `401` och inte ett avbrutet anrop.
**Regel framåt:** Ett `401` på ett anrop som raderar, byter adress eller loggar ut överallt kan betyda att det redan är gjort. Visa samma text som för ett avbrutet svar följt av `401`. Prova med en proxy som bryter anslutningen, inte bara med ett `fetch` som kastar.

### 2026-12-28 — api: en post kan sparas två gånger när anslutningen bryts
**Vad gick fel:** Samma proxy bröt svaret på `POST /api/manad/2026-12`. Chrome skickade om anropet, servern svarade `201` två gånger och posten stod två gånger i månaden. Det gäller också den publicerade koden, som skickar samma anrop utan något id.
**Varför:** Servern kan inte se att två likadana anrop är samma klick.
**Regel framåt:** Ett anrop som skapar något bär ett slumpat id från sidan, och servern skapar högst en rad per id och konto. Test: samma anrop två gånger ger en rad.

### 2026-12-28 — README: en rad i tabellen över Renders logg visas som rå text
**Vad gick fel:** Raden `Fel: <väg> (<feltyp>, <plats i koden>).` under "Om mejlet inte kommer" i `README.md` står efter en tom rad. Tabellen slutar vid den tomma raden, så raden visas som text med lodstreck.
**Varför:** Raden lades till efter tabellen och lästes bara som källtext. Samma fel som posten 2026-12-01 om stycket mitt i tabellen "Landningssidan och sidfoten".
**Regel framåt:** Ta bort den tomma raden. Efter en ändring i en tabell: sök efter en rad som börjar med `|` direkt efter en tom rad och inte följs av `|---`.

### 2026-12-28 — gränssnitt: "Koden gäller inte längre" visas fast adressen är bytt, när också kontrollfrågan misslyckas
**Vad gick fel:** Provat i Chrome genom en proxy: bytet gick igenom, det omskickade anropet gav `410` och `GET /api/mig` gav `503`. Sidan skrev `Koden gäller inte längre. Börja om.` med den gamla adressen kvar. Efter en omladdning syntes den nya adressen. Kräver två fel i följd och skadar inga uppgifter.
**Varför:** Vid `410` används samma `show` både när adressen är oförändrad och när den är okänd.
**Regel framåt:** Vid `410` visas kodens text bara när `GET /api/mig` har visat att adressen är oförändrad. Annars visas texten för okänt utfall. (AS1), som i dag låser kodens text när svaret saknar en ny adress, ändras så att `410` följt av `503` ger texten för okänt utfall.

### 2026-12-28 — drift: ett felskrivet DATABASE_URL gör att servern startar och sparar på Renders tillfälliga disk
**Vad gick fel:** Med `NODE_ENV=production` och `DATABASE_URL=påhittat` startade servern som vanligt, utan varning, och skapade en lokal databas i katalogen `påhittat`. På Render försvinner den vid nästa omstart, med alla konton som skapats. Samma sak gäller när variabeln saknas. Så var det också i `origin/main`.
**Varför:** Allt som inte börjar med `postgres://` eller `postgresql://` räknas som en lokal katalog, också i drift.
**Regel framåt:** När `NODE_ENV` är `production` ska servern vägra starta om `DATABASE_URL` saknas eller inte börjar med `postgres://` eller `postgresql://`, med en egen rad på stderr som inte visar värdet. Ett test startar servern med båda fallen och kräver exitkod 1.

### 2026-12-29 — räknare: 6,5 i bilens förbrukning ger tio gånger för hög kostnad utan varning
**Vad gick fel:** Provat i Chrome: 1500 mil, `6,5` och 18,49 kr ger `120,19 kr` per mil och `180 277,50 kr` per år. Bilens data och färddator anger ofta liter per 100 km, och då är rätt värde `0,65`. Exemplet `0,65` syns bara i felet för något som inte är ett tal.
**Varför:** Gränsen är 100 per mil, så värdet godtas. Elpriset fick en rad om enheten (`1,25 kr är 125 öre.`), men inte förbrukningen.
**Regel framåt:** Ett fält vars värde ofta anges i en annan enhet ska ha ett synligt omräkningsexempel. Lägg till under bilens formulär: `6,5 liter per 100 km är 0,65 liter per mil.` Arkitekten skriver texten först.

### 2026-12-29 — räknare: tomraden ber om fält som redan är ifyllda
**Vad gick fel:** Provat i Chrome: förbrukning `5000`, rörligt pris `98` och fast avgift `49 kr` ger rätt fel vid avgiften, men under formuläret står `Fyll i förbrukningen och minst ett elpris så visas resultatet här.` Bilen gör samma sak med 1500 mil och skatten `-5`.
**Varför:** `missingText` i `src/web/rakna.js` ger tomtexten i varje läge utom när exakt en sak fattas, också när hindret är ett fel i ett ifyllt fält.
**Regel framåt:** Lägestabellen ska ha en egen text i tomraden för "ett fel i ett ifyllt fält", till exempel `Rätta felet ovan så visas resultatet här.` (E3-11) ska pröva texten i det läget för el och bil.

### 2026-12-29 — gränssnitt: bakåt från elkostnad och bilkostnad visar månaden, inte Räkna
**Vad gick fel:** Provat i Chrome, inloggad: Räkna, länken `elkostnad` och bakåt. Månaden visas, och det som var ifyllt i Räkna är borta. Så är det både från `/app?rakna` och från knappen Räkna.
**Varför:** Adressen är alltid `/app`, och `pageshow` ritar om kontot från början. Länkarna är de första i Räkna som lämnar appen, och specen säger inget om vägen tillbaka.
**Regel framåt:** En länk som lämnar en vy i appen ska prövas med bakåtknappen. Arkitekten väljer hur: antingen öppnas Räkna igen när sidan återställs, både ur bakåtcachen och vid en ny laddning, eller så ligger appen kvar när länken öppnas. Ett test ska pröva `pageshow` med `persisted: true` från vyn Räkna.

### 2026-12-29 — gränssnitt: det bredare typsnittet skjuter ut Nästa ur månadskortet och gör sidan bredare än skärmen på 320 px
**Vad gick fel:** Provat i Chrome på 320 px med vanliga belopp, samma data före och efter paket 2.2: knappen `Nästa` sticker ut 11 px ur månadskortet i december och november och 17 px i september (före: 0). Månadsvyn är 22 px bredare än skärmen (före: 2), på grund av raderna i `#trend-summary`. Med 9 999 999,99 kr är den 54 px för bred på 320 (före: 35) och 6 px på 390 (före: 0).
**Varför:** Plus Jakarta Sans är bredare än systemtypsnittet, och `body` i `style.css` byter det i hela appen. Kontrollen i Chrome mätte startsidan och den utloggade `/app`, aldrig den inloggade vyn med belopp.
**Regel framåt:** Ett byte av typsnitt mäts i den inloggade appen med data, på 320 och 390 px, mot versionen före: `scrollWidth` lika med `clientWidth` för sidan och varje kort. Här ska `.month-picker` och `#trend-summary .summary-row` få bryta eller krympa.

### 2026-12-29 — test: HEAD kan ge den okomprimerade längden utan att något test faller
**Vad gick fel:** `encoding === null ? body` → `encoding === null || req.method === 'HEAD' ? body` i `src/server/respond.js` gav `EXIT=0` med `tests/server.test.js` och `tests/respond.test.js`. Svaret har då `Content-Encoding: br` och fel `Content-Length`. Koden är rätt.
**Varför:** (E2-4) och (E2-6) jämför längden bara för `GET`; `HEAD` prövas utan `Accept-Encoding`.
**Regel framåt:** (E2-6) ska kräva att `HEAD` med `br` och `gzip` har samma `Content-Length`, `Content-Encoding` och `ETag` som `GET`. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-29 — gränssnitt: ett svar på en tidigare sparning stänger ett annat formulär, och ändringen försvinner utan besked
**Vad gick fel:** Provat i Chrome med ett svar som dröjde 1,2 sekunder: ett nytt sparmål sparades, `Ändra` öppnades på `Resa`, namnet skrevs om och Spara trycktes. Formuläret stängdes som efter en lyckad sparning, men målet heter fortfarande `Resa` och inget `PUT` skickades. Samma sak hände när en insättning sparades och `Ändra` öppnades på en annan.
**Varför:** `submitGoal` och `submitDeposit` stänger det formulär som är öppet när svaret kommer, inte det som skickades. Bara kontot jämförs. `submitForm` är skriven på samma sätt, men är inte provad.
**Regel framåt:** Varje öppning av ett formulär får ett eget nummer, till exempel id:t för sparningen. Svaret stänger formuläret, skriver fel och byter id bara när numret är detsamma, och knappen är på för det nya formuläret. Test: håll svaret, öppna Ändra på ett annat mål, släpp svaret och kräv att det skrivna står kvar och går att spara. Samma prov för insättningar och poster.

### 2026-12-29 — gränssnitt: efter "redan sparat" i Räkna saknas posten i månaden tills sidan laddas om
**Vad gick fel:** Provat i Chrome: sparposten sparades men svaret blev `500`, beloppet ändrades och nästa klick gav `422` med texten att förra försöket är sparat och kan ändras i appen. Månaden visade varken posten eller dess belopp förrän sidan laddades om. Knappen är på, så nästa klick lägger till posten en gång till.
**Varför:** `onAdded` anropas bara efter `201`. Specen säger att listan hämtas om efter `422` och `410` i de tre formulären, men nämner bara texten för Räkna.
**Regel framåt:** Ett svar som säger att något redan är sparat eller borttaget hämtar om den vy som visar det. I Räkna hämtas månaden och rapporten om också efter `422` och `410`. (ID9) ska kräva det, och mutationen som tar bort omhämtningen ska ge `EXIT=1`. Ändra specen först.

### 2026-12-29 — README: tabellen säger att appen sparar lokalt när DATABASE_URL saknas, men i drift startar den inte
**Vad gick fel:** Raden `DATABASE_URL` under "Miljövariabler" i `README.md` säger "Inte satt: appen sparar lokalt." utan undantag. Med `NODE_ENV=production` avslutas servern nu med exitkod 1 och texten `DATABASE_URL saknas eller har fel form. …`, provat som process. Texten står inte i README, och avsnittet om Render nämner bara `APP_URL` som orsak till att servern inte startar.
**Varför:** Specen räknar upp koden och testerna som ändras, men inte README. Samma grundorsak som posten 2026-09-23 om beloppstexten.
**Regel framåt:** Skriv i raden att variabeln krävs i drift, och lägg in felraden och vad man gör åt den bredvid den för `APP_URL`. En spec som lägger till ett startfel räknar upp raderna i README som ändras, efter `grep -n "<variabeln>" README.md`.

### 2026-12-29 — gränssnitt: ett formulär som öppnas medan det förra sparas stängs, och det man skrivit försvinner
**Vad gick fel:** Provat i Chrome på 390 px med 1,5 sekunders svarstid: Spara på en utgift, `+ Ny inkomst`, `Lön dec` och `25000`. När svaret kom stängdes formuläret, texten försvann och fokus hoppade till `+ Ny inkomst`. Samma sak efter Avbryt och `+ Ny fast kostnad`, och för två sparmål i rad. Stängningen fanns före paketet.
**Varför:** `submitForm`, `submitGoal`, `submitBudget` och `submitDeposit` stänger formuläret som är öppet när svaret kommer, inte det som skickades.
**Regel framåt:** Varje öppning och stängning ökar ett löpnummer. Svaret stänger formuläret, skriver fel och flyttar fokus bara när numret är detsamma som när det skickades. Omhämtningen görs alltid. Test per formulär: håll svaret, öppna igen, skriv, svara, och kräv att texten och fokus är kvar.

### 2026-12-29 — gränssnitt: sidan hoppar när en sparning blir klar, fast användaren har bytt månad eller rullat vidare
**Vad gick fel:** Provat i Chrome på 390 px: Spara och direkt `Nästa` gav ett hopp från 51 till 1 446 px när svaret kom, med fokus på `+ Ny utgift`. Den som rullat ner till 15 582 px drogs till 5 533.
**Varför:** `isFocusFree` räknar `body` som ledigt. `changeMonth` stänger av knappen man klickade på, så fokus hamnar på `body`, och att rulla flyttar inte fokus alls.
**Regel framåt:** Flytta inte fokus efter en sparning om månaden har bytts sedan den skickades, och använd `focus({ preventScroll: true })` när formuläret inte längre syns på skärmen. (E2-15) ska pröva månadsbytet med svaret hållet: attrappens `disabled` måste lämna fokus på `body`.

### 2026-12-29 — gränssnitt: ett dubbelklick på Spara öppnar ett nytt formulär
**Vad gick fel:** Provat i Chrome med 150 ms mellan klicken och olika lägen på skärmen: det andra klicket öppnade ett formulär 13 gånger av 60, mot 3 av 60 före paketet. När Spara stod mitt på skärmen träffade det `+ Ny`-knappen nästan varje gång. Posten sparas en gång.
**Varför:** När fokus flyttas rullar webbläsaren knappen till mitten av skärmen, alltså in under pekaren.
**Regel framåt:** Ett klick med `event.detail > 1` på `+ Ny`, Ändra och `+ Sätt in` gör ingenting när formuläret nyss stängdes av en sparning. Ett dubbelklick direkt på `+ Ny` ska fortfarande öppna formuläret. Prova i Chrome på 390 och 1280 px.

### 2026-12-29 — gränssnitt: sparmålets namn står med en bokstav per rad på en liten telefon
**Vad gick fel:** Provat i Chrome på 320 px med det nya typsnittet: `Buffert` med `25 000,50 kr av 100 000,00 kr` fick 4 px och 7 rader, `Semesterresa` 11 rader. Med 9 999 999,99 kr går beloppet dessutom utanför kortets innermarginal.
**Varför:** `.goal` har `1fr auto`, och `.goal-saved` får inte brytas. Kontrollen av `scrollWidth` på sidan ser det inte.
**Regel framåt:** Lägg beloppet på en egen rad när namnet får mindre än ungefär 8rem. Prova breddkravet med vanliga namn och belopp, och titta på varje kort, inte bara på sidans bredd.

### 2026-12-29 — gränssnitt: "kr" delas mitt i ordet i summeringskorten
**Vad gick fel:** Provat i Chrome: från 12 345 678,90 kr på 1280 px, och för 1 234 567,89 kr på 320 px i Kvar att leva på, bryts beloppet inuti talet eller mellan `k` och `r`.
**Varför:** Beloppet har bara hårda blanksteg, så `overflow-wrap: anywhere` bryter var som helst.
**Regel framåt:** Låt storleken på beloppet följa kortets bredd så att 9 999 999,99 kr får plats på en rad, och ha brytningen kvar bara som sista utväg. Prova på 320, 390, 820 och 1280 px.

### 2026-12-29 — test: fyra fel i den inloggade delen kan smyga in utan att något test faller
**Vad gick fel:** I `src/web/app.js` gav var och en `EXIT=0` med `tests/app.test.js`: `formAdd = add;` → `formAdd ??= add;` och `depositOpener = opener;` → `??=` (fokus går till den knapp som användes först), och `monthName(currentMonth)` → `monthName(TODAY.slice(0, 7))` i texten för tom budget. I `src/web/style.css` gav `color: var(--text-svag);` → `var(--kant)` i `.summary-state` `EXIT=0` med `design` och `tema`. Koden är rätt.
**Varför:** Varje test öppnar formulären från en enda knapp och stannar i dagens månad.
**Regel framåt:** (E2-15) ska öppna och stänga från två olika knappar i samma test, (E2-16) ska kräva månadens namn efter ett månadsbyte, och (E2-11) färgen i `.summary-state`. Mutationerna ovan ska ge `EXIT=1`.

### 2026-12-29 — gränssnitt: bakåtknappen ritar förra kontots uppgifter i ungefär 50 ms innan de töms
**Vad gick fel:** Provat i Chrome med inspelade bildrutor: Anna hade Räkna öppen, gick till `/rakna/elkostnad`, kakan byttes till Berts och bakåt trycktes. Den första bildrutan var Annas sida, och nästa, 48–56 ms senare, var inloggningsvyn. Så var det i alla tio försöken, både i Räkna och i månaden. Felet är äldre än `?rakna`.
**Varför:** Vyn töms i `pageshow`, men webbläsaren visar den frysta bilden innan lyssnaren har körts. Proven läste sidan efter `pageshow` och kunde därför inte se det.
**Regel framåt:** En sida med kontouppgifter ska döljas i `pagehide`, innan den fryses, och visas igen i `pageshow` när vyn är tömd. Prövat genom att lägga in det i sidan: ingen bildruta med Annas uppgifter i två försök. `raknare.js` har samma form och ska prövas likadant. Kontrollera med `Page.startScreencast`, inte bara med det sidan innehåller efteråt.
**Efterskrift 2026-12-29 (byggaren):** att dölja sidan i `pagehide` räcker inte. Chrome fryser ofta sidan innan den dolda bilden har ritats, och visar då den gamla ändå: i `/raknare` i 12 av 13 försök och i `/app` i 4 av 13, med `visibility` på body och `display: none` på body eller `<html>`. Med `Cache-Control: no-store` på själva sidan syntes den inte i något av tio försök, eftersom sidan då inte sparas i bakåtcachen. Vald metod 2026-12-30: `/app` skickas alltid med `no-store`, och `/raknare` när anropet har sessionskakan. Regeln ovan om `pagehide` gäller därför inte: en sida som visar ett kontos uppgifter ska skickas med `no-store`, och `pageshow` är bara en reserv.

### 2026-12-29 — gränssnitt: den smala menyn ligger kvar öppen över sektionen man just valt, och täcker mer sedan den fick sex rader
**Vad gick fel:** Provat i Chrome på 320, 390 och 820 px, med och utan JavaScript: efter ett klick på `Funktioner`, `Pris` eller `FAQ` rullar sidan till rätt sektion, men panelen är fortfarande öppen. På 390 px täcker den slutet av rubriken `Fyra saker appen gör` och hela rubriken på det första kortet. Panelen slutade vid 252 px före paket 2.4 och slutar nu vid 340 px. Att den ligger kvar är äldre än paketet.
**Varför:** `<details>` stängs bara av sin egen knapp, och en länk till samma sida laddar inte om något. Kravet i Chrome gällde menyns bredd, inte vad som syns efter ett klick.
**Regel framåt:** En meny på samma sida prövas genom att klicka på varje `#`-länk och jämföra panelens ruta med sektionens rubrik. Arkitekten avgör om panelen ska stängas (kräver skript, som startsidan saknar) eller om `scroll-padding-top` ska räcka förbi en öppen panel, till exempel med `html:has(.meny-smal[open])`. Beslutet skrivs i `ARKITEKTUR.md`.


### 2026-12-29 — räknare: bolånet räknar tomma utgifter som noll utan att säga det
**Vad gick fel:** Provat i Chrome på `/rakna/bolan`: inkomst 45 000, kontantinsats 2 000 000 och ränta 3,5, med `Andra utgifter` och `Avgift eller drift` tomma, gav `Högsta pris i exemplet: 11 818 000,00 kr` och 0,83 kr kvar per månad. Inget på sidan säger att de tomma fälten räknades som noll.
**Varför:** Specen gör fälten valfria, men etiketterna säger det inte. Bilens räknare har texten "Kostnader du lämnar tomma räknas som noll", den här fick ingen.
**Regel framåt:** Ett tomt fält som gör svaret bättre än verkligheten ska synas vid resultatet. Kräv `Andra utgifter` (0 får skrivas), eller visa en text intill priset när fältet är tomt. När månadskostnaden sätter gränsen ska texten där säga att inget blir över och att banken troligen lånar ut mindre. Test: tomt fält och ifylld nolla ger var sitt utfall.

### 2026-12-29 — räknare: studielånet räknar alltid med hela tiden, också för den som redan betalar
**Vad gick fel:** Skuld 300 000 kr och 33 år ger 25 år och 12 240 kr. Den som har betalat i tre år har 22 år kvar och ska betala ungefär 13 900 kr per år. Sidan säger inte att svaret bara gäller den som börjar betala i år. CSN:s egen räknare frågar efter åldern vid första inbetalningen.
**Varför:** Åldern ersatte antalet år som är kvar, och de är samma sak bara det första året.
**Regel framåt:** Fråga efter år kvar (valfritt fält), eller skriv vid resultatet att det gäller den som börjar betala i år. En räknare prövas också för den som redan är mitt i det den räknar på.

### 2026-12-29 — räknare: CSN har en egen räknare som inte användes som facit
**Vad gick fel:** `https://www.csn.se/betala-tillbaka/betala-tillbaka-studielan.html` har en räknare för lån från 2022, med 2027 års ränta. Den gav samma belopp som vår i åtta av nio fall. Vid 64 år och 450 000 kr gav den 37 513 kr i månaden, vår 38 263. Vid 60 år och 20 000 kr gav den 3 år, vår `kortare än 25 år`, fast tiden där är högst 5 år.
**Varför:** Underlaget letade efter formeln på sidorna och provade inte räknaren.
**Regel framåt:** Leta efter myndighetens egen räknare innan en formel härleds, och jämför minst ett fall per gren. Med ett enda år kvar är årsbeloppet skulden, utan ränta. Tiden vid lägsta beloppet räknas ut, eller skrivs med åren som är kvar. Länka till CSN:s räknare från sidan.

### 2026-12-29 — gränssnitt: bufferten säger "Lägg in dina utgifter" också när de är inlagda
**Vad gick fel:** Provat i Chrome: fliken Buffert utan utgifter, tillbaka till månaden, en utgift läggs till och Räkna öppnas igen. Samma text stod kvar tills knappen `Buffert` trycktes en gång till. På samma sätt står ett gammalt snitt kvar efter att utgifterna ändrats.
**Varför:** Utgifterna hämtas bara när knappen trycks, men vyn öppnas igen med den senast valda fliken.
**Regel framåt:** När Räkna öppnas och Buffert är vald ska utgifterna hämtas. Hämtning vid tryck räcker aldrig för en flik som kan vara vald när vyn öppnas. (E4-12) ska öppna vyn igen med Buffert vald och kräva en ny hämtning.

### 2026-12-30 — gränssnitt: adressen i Skapa konto försvinner när man läser integritetspolicyn och går tillbaka
**Vad gick fel:** Provat i Chrome: `/app?registrera`, adressen ifylld, länken `integritetspolicy` och bakåt. Skapa konto visades, men e-postadressen var tom. Sidan laddades om, eftersom `/app` nu har `no-store`.
**Varför:** Priset för `no-store` skrevs bara för räknaren. Formuläret länkar själv till en annan sida mitt i ifyllandet, och ingen följde den länken. Återfall av posten 2026-12-22 ("bakåt från integritetspolicyn …").
**Regel framåt:** En länk inuti ett formulär på en sida med `no-store` öppnas i en ny flik: `target="_blank" rel="noopener"`, med `(öppnas i ny flik)` i texten. Ett test läser uppmärkningen, och mutationen som tar bort `target` ska ge `EXIT=1`.

### 2026-12-30 — gränssnitt: bakåtknappen ritar fortfarande kontots uppgifter i /raknare om sidan öppnades före inloggningen
**Vad gick fel:** Provat i Chrome med inspelade bildrutor: `/raknare` utan konto, vidare till en annan sida, inloggning, bakåt (delen `I din budget` fylls i), vidare, utloggning och bakåt. Den första bildrutan visade kontots del, och nästa, 58 ms senare, var tömd.
**Varför:** `no-store` avgörs av kakan när sidan hämtas, men en sida ur bakåtcachen hämtas inte igen när kakan har kommit till. Lyssnaren på `pageshow` fyller då i kontots uppgifter på en sida som får sparas.
**Regel framåt:** Visar `GET /api/mig` ett konto på en återställd sida (`persisted`) ska `raknare.js` ladda om sidan i stället för att fylla i, så att den får `no-store`. Provat i en kopia: ingen bildruta med uppgifterna. Test: `persisted: true` och svaret `200` ger en omladdning och en tom, dold del.

### 2026-12-30 — gränssnitt: ett fel försvinner när månaden byts, och en post som inte togs bort ser borttagen ut
**Vad gick fel:** Provat i Chrome: Ta bort på en utgift och direkt `Nästa`. Borttagningen gav `500` och texten visades, men försvann när den nya månaden hade hämtats. Posten var kvar. Samma sak för Markera som betald, och för Spara följt av Avbryt och `Nästa`, där det man skrivit är borta. Felet är äldre än paketet.
**Varför:** `loadMonth` tömmer `#month-error` vid varje lyckat svar, också text som en ändring skrev medan svaret väntade. `reloadKeepingText` skyddar bara texten när sparningen själv hämtar om.
**Regel framåt:** `loadMonth` tömmer bara en text som fanns när hämtningen startade. En text från `sendChange`, `submitForm`, `submitGoal` eller `submitDeposit` som skrivs under väntan står kvar. Test: håll månadens svar, låt ändringen ge `500`, släpp månaden och kräv texten. Mutationen som alltid tömmer ska ge `EXIT=1`.

### 2026-12-30 — test: fokus efter ett borttaget budgettak eller en borttagen insättning kan flyttas fast användaren gått vidare utan att något test faller
**Vad gick fel:** `isFocusFree(question, sentStep)` → `isFocusFree(question, userStep)` i `budgetRow` och i `removeDeposit` i `src/web/app.js` gav var för sig `EXIT=0` med `tests/app.test.js`. Koden är rätt.
**Varför:** (E2-15) prövar händelserna under väntan för formulären, men inte för varje borttagning med `onDone`.
**Regel framåt:** (E2-15) ska pröva ett tryck under väntan för borttagning av budgettak, sparmål och insättning var för sig. Båda mutationerna ovan ska ge `EXIT=1`.

### 2026-12-29 — gränssnitt: felet från en sparning försvinner när nästa sparning lyckas
**Vad gick fel:** Provat i Chrome: posten `A` skickades, ett nytt formulär öppnades och `B` skickades. `A` fick `500`, och texten stod i `#month-error` i ungefär en halv sekund, tills månaden hämtades om efter `B`. Posten `A` finns inte, och inget säger det. Samma sak hände i kategorierna med `#category-settings-error`.
**Varför:** `loadMonth` och `refreshSettings` tömmer felraden vid varje lyckad hämtning. `reloadKeepingText` skyddar bara texten från den egna sparningen vid `422` och `410`, inte texten från en annan.
**Regel framåt:** Ett fel från ett formulär som inte längre är öppet ska stå kvar tills användaren öppnar ett formulär, byter vy eller får ett nytt fel, inte tills nästa hämtning lyckas. Spara texten i en egen variabel som hämtningarna inte tömmer. Test: `A` ger `500` medan `B` väntar, `B` ger `201`, och `A`s text ska stå kvar efter omhämtningen. Samma prov för sparmål, insättningar, budgettak och kategorier.

### 2026-12-29 — gränssnitt: ett besvarat abonnemang visar frågan igen när två svar ges i snabb följd
**Vad gick fel:** Provat i Chrome: `Ja` på `Mobilen` och strax därefter `Nej` på `Netflix`. När den första hämtningen av vyn kom sist byttes `Mobilen` från `Du har svarat att du använder den.` till `Har du använt den här?`. Svaret var sparat och syntes när vyn öppnades igen.
**Varför:** `saveUsage` fyller raden med `contract` från före svaret när `load` ger `false`. Men `false` betyder också att en nyare hämtning redan har skrivit raden.
**Regel framåt:** När en hämtning är överspelad ska ingenting skrivas. Skilj "överspelad" från "misslyckad" i svaret från `load`, och fyll raden bara vid ett fel. Test i (VY1): två svar, den andra hämtningen svarar först, och båda raderna ska visa sina svar.

### 2026-12-29 — gränssnitt: felet när ett svar i Abonnemang inte sparas hamnar utanför skärmen
**Vad gick fel:** Provat i Chrome på 390 × 800 med tre abonnemang: `Ja` på det sista gav `500`. Texten skrevs i `#contracts-error` 579 px ovanför skärmens överkant, och raden visade bara frågan igen.
**Varför:** Felraden står överst i vyn och följer inte med som `#month-error` gör.
**Regel framåt:** Ett fel från en knapp i en lista ska synas där användaren är: i raden, eller i en felrad som ligger fast överst. Kontrollera i Chrome på 390 px att felets `top` ligger inom skärmen när den sista raden används.

### 2026-12-29 — gränssnitt: en halvt ifylld bindningstid sparas som tom utan besked
**Vad gick fel:** Provat i Chrome: bara dagen skrevs i `#item-binding-until` och Spara trycktes. Formuläret stängdes som efter en lyckad sparning, och bindningstiden blev tom. Enligt koden töms också en bindningstid som redan fanns, men det är inte provat.
**Varför:** Ett `type="date"` med ett ofullständigt datum har värdet `''`, som betyder "töm". Formuläret har `novalidate`, så webbläsaren säger inget.
**Regel framåt:** Läs `validity.badInput` innan ett datumfält skickas. Är det sant visas `Bindningstiden måste anges som ÅÅÅÅ-MM-DD.` vid fältet och inget skickas. Sök efter `type="date"` och gör samma sak i varje fält där ett tomt värde godtas.

### 2026-12-29 — avtal: ett abonnemang som redan har ett slutdatum räknas som om det fortsätter
**Vad gick fel:** `Netflix` med Till och med `2026-12` visades den 29 december med `1 428,00 kr per år`, `Kan sägas upp nu om avtalet inte är bundet.` och, efter Nej, `Säger du upp den sparar du 1 428,00 kr per år.` Årssumman räknar också med den, och Tänk om räknar den i fem år. Avtalet kostar ingenting från januari.
**Varför:** `endMonth` finns i svaret från servern, men ingen kod i `src/web` eller i summorna läser det. Specen säger inte vad det är till för.
**Regel framåt:** Ett belopp framåt i tiden får inte räkna månader efter postens slut. Arkitekten avgör vad som visas, till exempel `Slutar i december 2026.` utan fråga och utan besparing, och vad summorna och Tänk om gör med sådana poster. Ett fält som servern skickar ska ha en läsare eller tas bort.

### 2026-12-29 — kalender: texten ber användaren göra en post till räkning som servern inte godtar
**Vad gick fel:** Under `Utan förfallodag` stod `Mat`, med texten `Gör posten till en räkning för att få den i kalendern.` Valideringen svarar `En återkommande räkning måste ha en kategori för fasta kostnader.` för den kategorin. Samma post räknas dessutom in i kortet `Räkningar och fasta kostnader i månaden`, fast den är en rörlig utgift.
**Varför:** `calendarItems` tar med varje återkommande utgift, medan texterna är skrivna för fasta kostnader.
**Regel framåt:** En uppmaning prövas mot valideringen för varje slags post den visas vid. Arkitekten väljer: bara fasta kostnader i kalendern, eller texter som stämmer också för rörliga utgifter.

### 2026-12-30 — innehåll: artikeln om barn låter en femåring betala full förskoleavgift
**Vad gick fel:** Exemplet i `src/artiklar/kostnad-for-barn.md` räknar med högsta avgiften, 1 618 kr, för ett barn på fem år. Från höstterminen det år barnet fyller tre får avgiften bara gälla tiden över 525 timmar om året, enligt Skolverkets sida som står i `dokumentation/kallor/kallor.md`. Summan 4 719 kr blir för hög, och varken artikeln eller ordet maxtaxa nämner regeln.
**Varför:** Uträkningen kontrollerades, men inte om barnets ålder passade ihop med avgiften.
**Regel framåt:** Ett exempel med en påhittad person prövas mot varje regel på källsidan som beror på ålder, inkomst eller datum. Här: gör barnet två år, eller skriv in 525 timmar, och lägg regeln i `maxtaxa.md`.

### 2026-12-30 — innehåll: amorteringskravet beskrivs som om det gällde alla bolån
**Vad gick fel:** `src/ordlista/amortering.md` och `belaningsgrad.md` säger att reglerna gäller sedan den 1 april 2026. Enligt övergångsbestämmelserna i samma lag gäller de inte bolån som banker lämnade före den 1 juni 2016.
**Varför:** Paragraferna lästes, men inte övergångsbestämmelserna sist i lagen.
**Regel framåt:** När en text återger en lag ska också övergångsbestämmelserna läsas, och den som inte omfattas nämnas.

### 2026-12-30 — test: sviten blir röd när ett ord eller en checklista publiceras
**Vad gick fel:** Raden `draft: true` togs bort ur bara `src/ordlista/budget.md` i en kopia. (E3-8) i `tests/seo.test.js` föll, med och utan artiklar, eftersom facit saknar ordlistan och checklistorna. Med alla utkast publicerade föll också (E7-9) i `tests/calculators.test.js`. Appen gjorde rätt.
**Varför:** Testerna läser projektets egna filer och skrevs när allt var utkast. Publiceringen provades aldrig.
**Regel framåt:** Ett test av sidor med innehåll använder `TOMMA_LAGER` eller bygger facit ur lagren. Kör `npm test` i en kopia utan någon `draft`-rad innan ett innehållspaket lämnas.

### 2026-12-30 — test: (E7-6) faller i en ny utcheckning på Windows
**Vad gick fel:** Med `core.autocrlf=true` får `src/artiklar/inbaddad.html` CRLF när grenen checkas ut, och (E7-6) i `tests/calculators.test.js` föll utan någon ändring. Med LF i filen passerade det. Byggarens fil hade LF, eftersom den skapades där.
**Varför:** Testet jämför HTML ur filen med `\n`.
**Regel framåt:** Ett test som jämför text ur en fil över flera rader byter `\r\n` mot `\n` först. Kör sviten i en ny utcheckning innan paketet lämnas.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — test: 'sv' i ordlistans sortering, rutan i checklistan och ordets escapning överlever mutation
**Vad gick fel:** Dessa ändringar gav `EXIT=0`: `localeCompare(b.word, 'sv')` utan `'sv'` (`glossary.test.js`), `border: 2px solid var(--text-svag);` borttaget ur `.checklista li::before` och `background-image: none;` borttaget ur `.artikel .block > details` (`design`, `tema`), och `escapeHtml(entry.word)` utan escapning i `calculators.js` (`calculators`, `glossary`, `raknesida`). Koden är rätt.
**Varför:** Datorns språk är svenska, så sorteringen ger samma svar ändå (posten 2026-09-12). Reglerna i stilmallen och ordraden fick ingen egen mutation.
**Regel framåt:** Pröva sorteringen som posten 2026-09-12 beskriver. `LC_ALL` ändrar inte språket i Node på Windows. (E8-10) ska kräva rutans `border`, och (E8-4) ett ord med `<`. Mutationerna ovan ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — import: ett löpnummer gissas som belopp, och varje köp blir en inkomst på 1, 2 och 3 kr
**Vad gick fel:** Provat i Chrome med en fil i Swedbanks form (en rad om utdraget, sedan `Radnummer,Clearingnummer,…,Beskrivning,Belopp,Bokfört saldo`): Belopp förvaldes till `Radnummer`, så ett köp på 512,35 kr visades som en insättning på `1,00 kr` och lönen på 32 100 kr som `3,00 kr`. Kolumnerna hette `2. ` till `12. ` i väljarna, eftersom namnen togs ur raden om utdraget. I SEB:s form valdes `Verifikationsnummer`, och ingen rad gick att läsa. När `Typ` har längre text än `Text` blir namnet `Korttransaktion`.
**Varför:** `guessColumns` tar första kolumnen som går att läsa som belopp och läser aldrig rubrikerna. Testerna har bara filer utan löpnummer och utan en rad före rubrikerna.
**Regel framåt:** Hitta rubrikraden bland de första raderna och låt rubrikens ord avgöra först (`belopp`; `text`, `beskrivning`, `meddelande`, `rubrik`; `datum`, `dag`). Utan rubrik får en kolumn med bara heltal utan tecken och decimaler inte gissas som belopp när en annan passar. Väljarna visar rubrikradens namn. (KU3) ska ha en påhittad fil i varje banks form, med Radnummer, Kontonummer, Verifikationsnummer och Typ. Ändra specen först.

### 2026-12-30 — export: CSV-filen skriver den första i månaden som datum på poster utan datum
**Vad gick fel:** En återkommande hyra eller lön som inte är en räkning får `2026-01-01`, `2026-02-01` och så vidare i kolumnen `Datum`. Användaren har aldrig angett något datum, och appen visar inget. Specen säger tomt.
**Varför:** `readMonth` ger ett `dueDate` för varje återkommande post, och `itemsCsvRows` prövar inte `isBill`. (CP1) har `dueDate: null` på en sådan post, vilket `readMonth` aldrig ger, och (CP3) låser det felaktiga datumet.
**Regel framåt:** `dueDate` skrivs bara när `isBill` är sant. (CP1) och (CP3) ska kräva tomt datum för en återkommande post som inte är en räkning. Testdata för en funktion som läser `readMonth` ska ha den form `readMonth` ger, och ett förväntat värde jämförs med specens tabell, inte med det koden skrev ut.

### 2026-12-30 — gränssnitt: ett namn som ändras medan raderna sparas försvinner utan besked
**Vad gick fel:** Provat i Chrome med ett svar som dröjde 0,9 sekunder: Spara trycktes och namnet på raden skrevs om till `Rättat namn`. Raden försvann och `En post sparades` visades, men posten heter som förut.
**Varför:** `setSaving` slår av filen, kolumnerna, månaden och Spara, men inte radernas kryssruta, namn och kategori.
**Regel framåt:** Allt som ingår i det som skickas ska vara avslaget medan svaret väntar, också fält som skapas av koden. (KU8) ska hålla svaret och kräva `disabled` på radernas fält, och att de är på igen efter ett fel. Mutationen som hoppar över raderna ska ge `EXIT=1`.

### 2026-12-30 — import: ett belopp i euro eller ett saldo ur en andra tabell förväljs och kryssas i som kronor
**Vad gick fel:** Provat i Chrome med tre påhittade filer. (1) `Datum;Text;Belopp;Valuta;Belopp i SEK`: köpet på 10 EUR blev en utgift på 10,00 kr i stället för 112,50. (2) Två tabeller i samma fil, den andra med `Saldo` före `Belopp`: köpet på 50 kr blev en insättning på `12 000,00 kr`. Förhandsvisningen visar bara de tre första raderna och avslöjar det inte. (3) Ett kortutdrag där köp står utan minus: köpen blev inkomster. Alla rader var ikryssade.
**Varför:** `guessColumns` nöjer sig med den första kolumnen som heter `Belopp` och den första rubrikraden. Kolumnen `Valuta` läses aldrig, och inget frågar vad ett belopp utan minus betyder.
**Regel framåt:** Ett belopp förväljs bara när det finns en enda kolumn vars rubrik innehåller `belopp`, bortsett från `Beloppsgräns`. En rad med en annan valuta än SEK i en kolumn som heter `Valuta` blir en felrad. Raderna under en ny rubrikrad med kolumnerna på andra platser läses med sina egna kolumner eller hamnar bland felraderna. Är alla eller nästan alla belopp positiva ska vyn säga att de räknas som insättningar och ha ett val som vänder tecknet. (KU3) ska ha de tre filerna. Ändra specen först.

### 2026-12-30 — mejl: en räkning som får ett nytt datum ger ingen ny påminnelse
**Vad gick fel:** Räkningen `Tand` förföll den 30 och mejlades. Datumet ändrades till den 31 med `PUT /api/poster/<id>`, och körningen den 31 skickade inget. Samma sak för en månadsräkning som flyttades från den 5 till den 27.
**Varför:** Nyckeln `bill:<id>` saknar datumet, medan `binding:<serie>:<datum>` har det.
**Regel framåt:** En nyckel som hindrar dubbla mejl ska ha med det mejlet säger om när. Skriv `bill:${key}:${dueDate}` i `ARKITEKTUR.md` och i koden. (UT6) ska flytta en räknings datum och kräva ett nytt mejl, och samma datum inget. Mutationen tillbaka ska ge `EXIT=1`.

### 2026-12-30 — mejl: rapporten säger motsatsen när pengarna inte räckte
**Vad gick fel:** Oktober 100 kr över och november 123 kr under ger `I november fattades 123,00\u00a0kr. Det är 223,00\u00a0kr mindre än i oktober.` Det läses som att det fattades mindre än i oktober, fast det blev sämre. Fattades 100 kr mot 300 kr månaden före står det `200,00\u00a0kr mer`, fast det blev bättre.
**Varför:** Jämförelsen gäller det som blev över, men meningen före handlar om det som fattades. Tabellen i specen prövades rad för rad, inte de två meningarna tillsammans, och (UT9) låser den felaktiga texten.
**Regel framåt:** Texter som sätts ihop av delar ska läsas i varje kombination av tecken innan facit skrivs. Jämförelsen ska säga vad den gäller, till exempel `Det är 223,00\u00a0kr sämre än i oktober.` när någon av månaderna är under noll. Arkitekten väljer lydelsen, och (UT9) får alla nio kombinationer av över, noll och under.

### 2026-12-30 — test: två villkor som hindrar dubbla och oönskade mejl kan tas bort utan att något test faller
**Vad gick fel:** Två mutationer i `src/server/mailings.js` gav `EXIT=0` med `tests/mailings.test.js`. (1) `AND item_key = ?` i `SQL_RELEASE` → `AND (item_key = ? OR 1 = 1)`: ett misslyckat mejl släpper då också allt som redan har mejlats, och det skickas igen. (2) `AND s.${setting} = 1` → `AND (s.reminders = 1 OR s.monthly_report = 1)`: den som stänger av bara det ena slaget under körningen får det ändå. Koden är rätt.
**Varför:** (UT8) låter alla Annas mejl misslyckas, så hon har inget bokfört sedan tidigare. (UT5) stänger av båda valen på en gång.
**Regel framåt:** (UT3) ska ha ett konto med ett skickat mejl följt av ett som misslyckas, och kräva att den första nyckeln står kvar. (UT5) ska stänga av ett val i taget. Båda mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — mejl: adresser som Resend nekar står alltid först i kön
**Vad gick fel:** 40 konton vars mejl gav `failed` varje dag tog alla 40 platserna tre dagar i rad, och konto 41 fick aldrig sin påminnelse. Varje nekat mejl räknas mot taken.
**Varför:** `last_mailed_at` sätts bara vid `sent` och `unknown`, och kön börjar med den som inte har något datum.
**Regel framåt:** Kön ska sorteras på senaste försöket, också ett misslyckat. Pröva med ett konto som alltid misslyckas och ett tak på ett mejl per dag: nästa konto ska få sitt dagen efter. Ändra specen först.

### 2026-12-30 — mejl: körningen fortsätter efter 429 om nyckeln inte går att släppa
**Vad gick fel:** Resend svarade `429` och databasen kastade när nyckeln skulle tas bort. Körningen gick vidare till nästa konto och svarade `stopped: false`, fast specen säger att den ska sluta direkt.
**Varför:** Felet från `release` fångas som ett vanligt konto som kastar, och utfallet `limited` går förlorat.
**Regel framåt:** Ett utfall som stoppar en körning ska bestämmas före städningen. (UT14) ska ha ett fall där släppet kastar och kräva ett enda anrop till Resend.

### 2026-12-30 — gränssnitt: en avkortad stopplänk säger att mejlen är avstängda fast de är på
**Vad gick fel:** `POST /api/avregistrera/<nyckeln utan sista tecknet>` gav `204` och ändrade ingenting. Sidan skriver då `Mejlen är avstängda.`, och mejlen fortsätter.
**Varför:** Servern ger samma svar för en okänd nyckel, och sidan läser det som att det lyckades.
**Regel framåt:** Ett besked om att något är gjort får bara bygga på ett svar som visar det. Nyckeln har 256 bitar, så ett annat svar för en okänd nyckel röjer inget. Arkitekten väljer: `404` med en egen text, eller en text som säger att länken kan vara trasig och att valet finns under Mitt konto.

### 2026-12-30 — nyhetsbrevet: en avkortad avslutslänk säger att adressen inte finns i listan
**Vad gick fel:** Återfall av posten 2026-12-30 om den avkortade stopplänken. Provat i Chrome med en bekräftad adress och avslutslänken utan sista tecknet: sidan skrev `Adressen finns inte i listan. Du har troligen redan avslutat.`, och raden fanns kvar.
**Varför:** En okänd nyckel visar bara att länken inte känns igen, inte att adressen är borta. Specen ändrade texten för 5.7 men inte för 8.5.
**Regel framåt:** Texten för en okänd nyckel ska säga att länken kan vara trasig eller redan använd, och vad man gör om breven fortsätter. Arkitekten väljer lydelsen. (E8-19) ska pröva en avkortad nyckel och kräva att raden står kvar.

### 2026-12-30 — nyhetsbrevet: en hel länk i samma flik läses inte, och nyckeln blir kvar i adressen
**Vad gick fel:** Provat i Chrome: `/nyhetsbrev/bekrafta` utan nyckel visade `Länken är inte komplett. Öppna den direkt från mejlet.` Den hela länken öppnades sedan i samma flik. Texten stod kvar, ingen knapp kom, och nyckeln låg kvar i adressfältet. En omladdning hjälpte.
**Varför:** Bara delen efter `#` skiljer adresserna, så sidan laddas inte om, och skriptet läser nyckeln en gång.
**Regel framåt:** En sida som läser något efter `#` ska också lyssna på `hashchange`. (E8-21) ska ha fallen ingen nyckel och sedan en hel, och en avkortad och sedan en hel, och kräva att knappen skickar den nya och att adressen är tömd.

### 2026-12-30 — nyhetsbrevet: stängs det igen går det inte att avsluta
**Vad gick fel:** En adress anmäldes med nyhetsbrevet öppet. Med `NEWSLETTER_OPEN=nej` gav både avslutssidan och `POST /api/nyhetsbrev/avsluta` `404`, raden stod kvar och policytexten var borta.
**Varför:** Samma villkor stänger anmälan och avslut. Specen räknar bara med ett nyhetsbrev som aldrig har varit öppet.
**Regel framåt:** Det som tar bort uppgifter får inte stängas så länge uppgifter finns. Arkitekten avgör före 8.6: avslut och policytext finns kvar så länge tabellen har rader, eller så töms tabellen när det stängs. Ett test öppnar, anmäler, stänger och avslutar.

### 2026-12-30 — nyhetsbrevet: ett misslyckat andra mejl gör den första länken ogiltig
**Vad gick fel:** Samma adress anmäldes två gånger och det andra mejlet gav `failed`. Länken i det första mejlet gav `410`, och någon ny kom aldrig fram.
**Varför:** Den nya nyckeln ersätter den gamla innan mejlet skickas, och utfallet läses inte.
**Regel framåt:** En nyckel som någon redan har fått ska gälla tills den nya har skickats. Vid `failed` läggs den gamla hashen och tiden tillbaka, om raden fortfarande har den nya hashen. Vid `unknown` kan den nya ha kommit fram. (E8-17) ska pröva länken i det första mejlet efter ett `failed`.

### 2026-12-30 — test: tre regler i nyhetsbrevet kan ändras utan att något test faller
**Vad gick fel:** Var och en gav `EXIT=0`. (1) `, confirm_expires_at = excluded.confirm_expires_at` borttaget: en ny länk får den gamla sluttiden, fast mejlet säger sju dagar. (2) `RESET_REQUESTS` räknar också `newsletter`: ett fullt nyhetsbrev stoppar Glömt lösenord. (3) `EMAIL_REQUESTS` i `account.js` gör det: bytet av adress stoppas. Koden är rätt.
**Varför:** (E8-16) bekräftar den andra länken innan den första har gått ut. (E8-17) prövar bara koden för ett nytt konto och för borttagning.
**Regel framåt:** (E8-16) ska bekräfta länken från dag 1 på dag 7,5. (E8-17) ska begära alla fyra slagen av mejl om kontot, från samma adress och IP som fyllt taket. Mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — partner: ett Ja från en utloggad session går igenom efter Glömt lösenordet
**Vad gick fel:** Provat över HTTP: den gamla sessionen skickade huvudena och början av kroppen till `PUT /api/partner` med `shares: true` och väntade. Anna bytte lösenord med Glömt lösenordet, sessionen spärrades och svaret blev Nej. När resten av kroppen kom svarade servern `204`, och Bert kunde läsa Annas budget igen. Den som tagit över kontot och kopplat sig själv kan alltså behålla läsrätten, tvärt emot beslut 6.
**Varför:** `answerPartner` prövar sessionen före `readBody`, och `setSharing` ändrar raden utan att pröva den igen. Hur länge kroppen väntar bestämmer den som skickar.
**Regel framåt:** Ett anrop som ger någon rätt att läsa prövar sessionen i samma transaktion som ändringen, efter att `users`-raden är låst, och `resetPassword` låser samma rad före `closeSharing`. Test: håll kroppen, byt lösenord, skicka resten och kräv `401` och `budget: null`. Samma prov efter Logga ut från alla enheter. Mutationen som tar bort prövningen ska ge `EXIT=1`.

### 2026-12-30 — gränssnitt: "Inbjudan gäller inte längre" står bredvid "Du och anna@example.se är partner" när kortet öppnas igen under Tacka ja
**Vad gick fel:** Provat i Chrome med ett svar som dröjde: `Tacka ja`, tillbaka till månaden och `Mitt konto` igen. Kortet visade kopplingen och samtidigt felet `Inbjudan gäller inte längre. Be om en ny.`, och felet stod kvar när svaret kom. Kopplingen är rätt.
**Varför:** Den nya öppningen frågar om inbjudan med ett token som just har använts och visar `410` utan att jämföra med kortet. Hämtningen efter det sena svaret rör inte `#partner-error`.
**Regel framåt:** Ett `410` på inbjudan visas inte när kontot redan har en partner i samma svar. (PA15) ska hålla svaret på `Tacka ja`, öppna kortet igen och kräva en tom felrad.

### 2026-12-30 — gränssnitt: bandet som säger vems budget det är rullar bort
**Vad gick fel:** Provat i Chrome på 390 px: vyn är 3 065 px hög med sex rader, och bandet `Budgeten tillhör …` syns bara högst upp. Längre ned står `Utgifter`, `Kommande räkningar` och `Sparmål` som i den egna månaden. Specen säger att bandet alltid syns.
**Varför:** `.partner-owner` ligger i flödet, och testerna läser bara att elementet inte är dolt.
**Regel framåt:** Bandet får `position: sticky` och `top: 0` med ogenomskinlig bakgrund. (PA17) läser regeln i `style.css`, och provet i Chrome rullar längst ned på 320 och 390 px och kräver att bandet är inom skärmen.

### 2026-12-30 — gränssnitt: en inbjudningslänk som öppnas i en flik där appen redan är öppen gör ingenting
**Vad gick fel:** Provat i Chrome: `/app` var öppen och länken `/app#partner=<token>` klistrades in i samma flik. Ingen inbjudan visades, och nyckeln stod kvar i adressfältet och i historiken.
**Varför:** Bara det som står efter `#` ändras, så sidan laddas inte om, och `app.js` läser det bara vid laddningen.
**Regel framåt:** `app.js` lyssnar på `hashchange` och gör då samma sak som vid laddningen: sparar nyckeln, rensar adressen och öppnar Mitt konto, eller visar beskedet i inloggningen. (PA16) får fallet. Läs `#avregistrera=` för samma lucka.

### 2026-12-30 — databas: bryts anslutningen till Postgres mitt i en transaktion dör hela servern
**Vad gick fel:** Provat med den riktiga servern mot en Postgres på trådnivå (PGlite): anslutningen bröts när statistiken skrevs, och processen avslutades med exitkod 1 och `Unhandled 'error' event`. Nästa besökare fick `ECONNREFUSED`, och det som väntade i räknaren försvann. Samma sak hände vid `POST /api/auth/registrera`, så felet är äldre än paket 7.4 och gäller varje transaktion.
**Varför:** `pool.on('error')` gäller bara lediga anslutningar. En utlånad från `pool.connect()` har ingen lyssnare, och `pg` skickar `error` på den när den bryts.
**Regel framåt:** Sätt lyssnaren en gång per anslutning, `pool.on('connect', (client) => client.on('error', …))`, inte vid varje lån, för då växer antalet. Ett test bryter anslutningen under en transaktion och kräver att processen svarar på nästa anrop. PGlite i minnet kan inte visa felet.

### 2026-12-30 — drift: gränsen på en skrivning per halvtimme gäller inte när Render väcker servern
**Vad gick fel:** Simulerat med den riktiga räknaren: med ett besök var sextonde minut skrivs statistiken 90 gånger per dygn, inte 48. Neon är då vaken 465 timmar i månaden, mot 233 utan statistik och gränsen 400. Med 100 slumpade besök per dygn blir det 196 mot 93. Specen säger "som mest cirka 124".
**Varför:** `attemptedAt` ligger i minnet och försvinner när tjänsten vilar. Uppstarten väcker dessutom Neon, som hinner somna innan skrivningen kommer tio minuter senare. Talet räknades för en process som aldrig stannar.
**Regel framåt:** En gräns i minnet på en tjänst som vilar räknas också för "väcks, skriver, somnar", tillsammans med det uppstarten kostar. Arkitekten väljer, till exempel att det första efter en uppstart skrivs medan databasen ändå är vaken, inom fem minuter, och skriver om talen.

### 2026-12-30 — README: statistiken tappar en del av besöken varje dag, men README nämner bara omstarter
**Vad gick fel:** Simulerat utan `SIGTERM` före vila tappas 12 till 13 procent av besöken vid 50 till 100 om dygnet. README säger att siffror kan försvinna "startar Render om servern". Den som kör frågan före den första skrivningen får dessutom en tom tabell utan förklaring.
**Varför:** Specen säger att ett besök strax efter en skrivning kan tappas, men det fördes inte in i README.
**Regel framåt:** Skriv i README att siffrorna är något för låga, eftersom servern också vilar efter 15 minuter utan besök, och att tabellen är tom tills den första skrivningen har gjorts.

### 2026-12-30 — test: statistikens transaktion och radernas ordning kan tas bort utan att något test faller
**Vad gick fel:** `DELETE` flyttad ut ur transaktionen, `sort` på dag eller på item borttagen, och `add(day, item, total)` efter ett fel bytt mot `add(day, item, 1)` gav alla `EXIT=0` med `visits.test.js`. Med den sista tappas besök. Med den första räknas talen två gånger när rensningen misslyckas. Utan `sort` kan två processer låsa varandra. Koden är rätt.
**Varför:** Testerna får alltid hela skrivningen att misslyckas, aldrig bara rensningen, och läser raderna sorterade ur databasen.
**Regel framåt:** (BS5) ska låta bara `DELETE` misslyckas en gång och kräva rätt tal efter nästa skrivning, läsa ordningen på parametrarna till `INSERT`, och ha minst två visningar av samma sida före felet. Mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — mejl: en främling kan stoppa alla utskick, och jobbet är ändå grönt
**Vad gick fel:** En enda IP-adress begärde 40 registreringskoder och 20 nya lösenord till påhittade adresser mellan klockan 3 och 5. Jobbet skickade sedan inget, svarade `204` och skrev `job_runs`. Kortet säger alltså inget, och det går att upprepa varje natt. Med två IP-adresser tar det en halv sekund.
**Varför:** `ALL_MAIL_PER_DAY` (60) räknar alla begäranden från alla, och en IP-adress får göra just 60 på ett dygn. Begäran om nytt lösenord räknas också när inget mejl skickas. `stopped` utan ett enda skickat mejl räknas som en färdig körning.
**Regel framåt:** Ett tak som delas mellan en öppen väg och ett jobb får inte kunna fyllas av en ensam IP-adress: räkna bara det som verkligen mejlades, och ge jobbet en egen del. En körning som stannar vid ett tak utan att skicka något ger `502` och skriver ingen rad i `job_runs`. Test: 60 begäranden från en adress, sedan jobbet. Ändra specen först.

### 2026-12-30 — gränssnitt: en enda trasig adress får alla att läsa att mejlen inte skickas
**Vad gick fel:** Ett konto vars adress Resend nekar var det enda med något att skicka. Jobbet gav `502` fyra dagar i rad, och från tredje dagen stod `Mejlen skickas inte just nu.` hos alla konton, fast utskicken fungerade. Rapporten försöks om dag 1 till 7, så det räcker med en sådan adress i början av en månad.
**Varför:** `502` ges när inget skickades och något nekades, utan att skilja på en nekad mottagare och ett fel hos appen eller Resend. Bara `204` räknas som en färdig körning.
**Regel framåt:** Ett besked till alla får inte styras av en mottagare. Skilj ett nej om mottagaren (`422`) från ett fel i inställningarna, `401`, `403` och `429`, och låt bara det senare stoppa `job_runs`. Test: ett nekat konto fyra dagar i rad ger `delayed: false`.

### 2026-12-30 — policy: valen och stoppnyckeln rensas inte efter ett år
**Vad gick fel:** Integritetspolicyn räknar upp valen, nyckeln i länken och vad som har mejlats, och säger `Det rensas efter ungefär ett år.` Bara raderna om vad som har mejlats tas bort. Valen och nyckeln i `mail_settings` ligger kvar tills kontot tas bort.
**Varför:** En mening om rensning sattes sist i en uppräkning av tre saker, fast den gäller en. Ingen jämförde den med satserna `DELETE` i koden.
**Regel framåt:** En mening om rensning ska säga vad som rensas: `Listan över vad vi har mejlat rensas efter ungefär ett år. Valen och nyckeln finns kvar tills du tar bort kontot.` Kontrollen är `grep -n "DELETE FROM" src/server/*.js` för varje tabell som policyn nämner.

### 2026-12-30 — README: ett nytt försök efter 502 ger samma röda svar i tio minuter
**Vad gick fel:** Jobbet gav `502`, felet rättades hos Resend och jobbet startades igen efter fem minuter. Det svarade `502` utan att försöka. README säger inget om att vänta. Den säger inte heller vad ett rött jobb utan raden `Servern svarade …` betyder, alltså att appen inte vaknade.
**Varför:** Servern minns svaret i `MAILING_JOB_PAUSE_MS`, vilket bara står i `ARKITEKTUR.md`.
**Regel framåt:** Skriv i raden för `502`: `Rätta felet, vänta tio minuter och välj Run workflow igen.` Lägg till en rad för ett rött jobb utan svar. En väntetid som användaren kan stöta på ska stå i felsökningstabellen.


### 2026-12-30 — gränssnitt: en felaktig adress ser ut som att hela sajten ligger nere
**Vad gick fel:** Provat i Chrome i driftläge: den som har öppnat `/app` en gång och sedan går till en adress som inte finns, till exempel `/ordlista`, får `Webbplatsen kan inte nås … ERR_INVALID_RESPONSE`. Utan besöket i appen står `Sidan … kan inte hittas, HTTP ERROR 404`. README säger att sidan blir blank.
**Varför:** `404` har ingen kropp. Service workern från etapp 6.2 skickar svaret vidare, och Chrome visar ett tomt felsvar från en service worker som ett nätverksfel. Service workern provades med och utan internet, aldrig med en adress som saknas.
**Regel framåt:** En okänd sidadress svarar `404` med en kort svensk sida med länkar till startsidan och appen. Ett test kräver att svaret har en kropp, för `/apps`, `/ordlista` och ett utkast i drift. Provet i Chrome görs efter ett besök på `/app`. Rätta raden i README.

### 2026-12-30 — gränssnitt: Kom igång öppnar Logga in, och den nya besökaren får "Fel e-postadress eller lösenord."
**Vad gick fel:** Provat i Chrome på 390 px som ny besökare: `Kom igång` i hero går till `/app`, där fälten för Logga in står först. Den som fyller i sin adress och ett nytt lösenord får `Fel e-postadress eller lösenord.` De andra knapparna för nya besökare går till `/app?registrera`.
**Varför:** Hero skulle vara oförändrad, och länkens mål räknades som en del av utseendet.
**Regel framåt:** Varje knapp som bjuder in en ny besökare går till `/app?registrera`. Ett test läser `href` på `Kom igång`. Be användaren om ja, eftersom hero är låst.

### 2026-12-30 — gränssnitt: insättningen säger inte vilket sparmål den gäller
**Vad gick fel:** Provat med två mål: `+ Sätt in` öppnar ett formulär överst i kortet med bara `Belopp (kr)`, `Datum`, `Spara` och `Avbryt`. Varken texten eller skärmläsaren får veta målet. Datumet är tomt, och utan datum står `Datum måste anges som ÅÅÅÅ-MM-DD.`, fast fältet är en datumväljare.
**Varför:** Formuläret delas av alla mål och fick ingen rubrik. Testerna läser vad som skickas, inte vad som syns.
**Regel framåt:** Ett formulär som gäller en viss rad ska ha en rubrik med radens namn, till exempel `Sätt in på Buffert`, kopplad med `aria-labelledby`. Datumet förifylls med dagens datum, som i Partner. Test med två mål.

### 2026-12-30 — tillgänglighet: åtta knappar heter Ändra och åtta Ta bort i månadsvyn
**Vad gick fel:** Läst i Chromes tillgänglighetsträd: med åtta poster har alla knappar samma namn, och i Inställningar heter 26 knappar `Ändra`. Den som använder skärmläsare och går mellan knapparna hör inte vilken post som tas bort, och en engångspost tas bort direkt utan fråga. Översikt och Inställningar lämnar dessutom fokus på `body`, medan de andra vyerna flyttar det.
**Varför:** Budgettaken fick `Ta bort taket för …` i ett senare paket, men de äldre raderna ändrades inte.
**Regel framåt:** En knapp på en rad har radens namn i sitt tillgängliga namn, till exempel `Ta bort Hyra`. Alla vyer flyttar fokus när de öppnas. Ett test samlar namnen på alla synliga knappar i månadsvyn med två poster och kräver att inget namn på en radknapp finns två gånger.

### 2026-12-30 — gränssnitt: Partner säger "Du har ingen partner i appen än" till den som har en partner
**Vad gick fel:** Provat i Chrome: två konton var kopplade och partnern hade svarat Nej. Vyn visade de gemensamma utgifterna med partnerns adress, och under dem `Ingen budget att visa. Du har ingen partner i appen än, eller så har din partner svarat Nej.`
**Varför:** Samma text används för båda lägena, fast kortet under Mitt konto redan säger `… har inte valt att visa sin budget för dig.`
**Regel framåt:** Finns en koppling visar vyn kortets text. Bara den som saknar partner får läsa att det inte finns någon. (PA17) får ett fall för varje läge.

### 2026-12-30 — README: flera byggda delar saknas eller beskrivs som de var förut
**Vad gick fel:** Vyerna Avtal och Kalender, bindningstid, prishistorik, Tänk om, bufferten, de nio öppna räknarna under `/rakna/`, inbäddningen och den årliga uppdateringen av skatt, ränta och tak finns inte i README. Räkna sägs ha fyra kalkylatorer men har fem, sitemapen sägs ha åtta fasta sidor men har också `/rakna` och räknarna, och alla sidor sägs ha `hero.png` som delningsbild fast räknarna och artiklarna har egna.
**Varför:** Etapperna byggdes på egna grenar, och README ändrades för den del som just byggdes.
**Regel framåt:** Före en publicering jämförs README med menyn i appen, `/sitemap.xml` i drift och listan över delningsbilder. Varje vy, sida och värde som ägaren måste uppdatera ska ha en rad, årsvärdena med datum då de senast måste bytas.

### 2026-12-30 — test: två testfiler är röda på det incheckade trädet
**Vad gick fel:** På `73aa965` ger `node --test tests/partner.test.js` och `node --test tests/account.test.js` var sitt `fail 1`: `(PA12)` saknar `balanceOre: 0` i det väntade svaret, och `(KO3)` saknar satsen `UPDATE shared_entries SET` i bytet av adress. Koden är rätt.
**Varför:** Paketet kontrollerades med de filer specen räknar upp under "Befintliga tester som ändras, 6.6b". Där saknas `partner` och `account`.
**Regel framåt:** Efter den sista ändringen körs varje testfil, om det behövs en i taget, och utdatan klistras in. En spec som lägger till ett fält i ett svar eller en sats i en transaktion söker upp testerna med `grep -ln "<funktionens namn>" tests/*.js`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — gränssnitt: en utgift som skrevs för den förra partnern sparas hos den nya
**Vad gick fel:** Provat i Chrome: Anna fyllde i `Till Bert` och 70 kr. I en annan flik byttes partnern från Bert till Cilla. Anna tog bort en rad, listan hämtades om, och formuläret stod kvar ifyllt. Spara lade utgiften hos Cilla, som ser vad den heter.
**Varför:** `submit` skickar `linkId` ur den senast hämtade listan, inte den som gällde när formuläret öppnades. Skyddet mot en gammal flik går därför förlorat vid en omhämtning.
**Regel framåt:** Ett formulär som skickar ett id för mottagaren sparar id:t vid öppningen. Har `linkId` ändrats vid en omhämtning stängs formuläret med ett besked. (GU8) ska byta `linkId` under ett öppet formulär och kräva att inget sparas hos den nya.

### 2026-12-30 — partner: en spärrad session kan skriva en gemensam utgift hos partnern
**Vad gick fel:** Provat med en rå socket: `POST /api/partner/gemensamt` höll kroppen, Anna bytte lösenord med Glömt lösenordet, och resten skickades. Svaret blev `201`, och en betalning på 500 kr stod hos både Anna och hennes partner. Samma sak efter Logga ut och Logga ut från alla enheter. Partnern kan inte ta bort raden.
**Varför:** Sessionen prövas igen bara för det som ger rätt att läsa. En gemensam utgift skriver i ett annat konto och ändrar skulden.
**Regel framåt:** Ett anrop som skriver i någon annans konto prövar sessionen igen i transaktionen, efter låset, som `setSharing`. Det gäller både `POST` och `DELETE`. Testet i `partner-socket.test.js` får fallet, och mutationen som tar bort prövningen ska ge `EXIT=1`.

### 2026-12-30 — prestanda: läsningen av gemensamma utgifter växer med kvadraten på antalet rader
**Vad gick fel:** `readShared` tog 0,13 s för 1 000 rader, 0,8 s för 10 000 och 7,9 s för 30 000, varav databasen stod för 1,5 s. Resten blockerar hela servern. En partner kan lägga in hur många rader som helst, och den andra kan inte ta bort dem.
**Varför:** Varje rad kopierar hela listan: `[...(lists.get(id) ?? []), row]`.
**Regel framåt:** Lägg till i listan med `push`. Bestäm i specen ett högsta antal rader per öppen lista, eftersom raderna skrivs i någon annans konto.

### 2026-12-30 — gränssnitt: frågan om att ta bort kopplingen kan visa en gammal skuld
**Vad gick fel:** Provat i Chrome: Mitt konto var öppet när partnern lade in en rad till. Frågan sade att skulden var 150,00\u00a0kr, fast den var 200,00\u00a0kr. Efter ett Ja går listan inte längre att ändra.
**Varför:** Skulden hämtas när kortet öppnas och inte när frågan ställs.
**Regel framåt:** Ett tal i en fråga som inte går att ångra hämtas när frågan ställs. (PA15) ska ändra skulden mellan öppningen och klicket.

### 2026-12-30 — test: tre villkor för gemensamma utgifter kan ändras utan att något test faller
**Vad gick fel:** (1) `ORDER BY s.spent_on DESC, s.created_at DESC` med de två omkastade. (2) `if (submitEpoch !== epoch())` efter omhämtningen i `submit` → `if (false)`: konto A:s utgift och fel kan då skrivas i konto B:s vy. (3) `|| !isOpen` borttaget ur `remove`. Alla gav `EXIT=0` med `shared-api`, `ownership` och `save-requests` respektive `partner-view`. Koden är rätt.
**Varför:** Raderna läggs in i samma ordning som datumen, och inget test håller omhämtningen efter `404`.
**Regel framåt:** (GU4) lägger in en äldre utgift sist och kräver ordningen. (GU8) håller omhämtningen efter `404`, byter konto och kräver en tom felrad, och stänger vyn under en borttagning. Mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — test: (AB3) för avtalen faller i ungefär hälften av körningarna
**Vad gick fel:** `node --test tests/contracts-api.test.js` gav `fail 1` i 3 av 5 körningar på samma kod: `[null, { used: true, … }]` i stället för tvärtom. Testet är från paket 5.5a.
**Varför:** `contracts.js` sorterar på `series_id`, som är ett slumpat id, och testet räknar med den ordning posterna skapades i.
**Regel framåt:** Ett test slår upp raden på sitt id eller namn, aldrig på sin plats, när ordningen bygger på ett slumpat id. Kör testfilen tio gånger efter rättningen.

### 2026-12-30 — databas: avslutar databasen anslutningen under ROLLBACK får nästa anrop den trasiga anslutningen
**Vad gick fel:** Provat på trådnivå: svaret på `ROLLBACK` var `FATAL 57P01`. Nästa läsning, som inte hade med saken att göra, gav `500`, och när databasen inte stängde sin sida väntade den i 20 sekunder först. Anropet därefter gick bra, och processen levde.
**Varför:** `FATAL` kommer som ett `pg.DatabaseError`, som räknas som ett nej från databasen. `broken` sätts inte, så anslutningen lämnas tillbaka som hel. För `BEGIN`, frågor och `COMMIT` räddas det av att den `ROLLBACK` som följer misslyckas.
**Regel framåt:** En anslutning vars `ROLLBACK` misslyckas, oavsett feltyp, ska kastas: `catch (rollbackError) { broken ??= rollbackError; }` (provat: nästa läsning går igenom). (AN2) ska få fallet `FATAL` på `ROLLBACK`, och mutationen som tar bort raden ska ge `EXIT=1`.

### 2026-12-30 — migrering: tidsgränsen på 20 sekunder gäller också varje sats i schemat och i migreringsstegen
**Vad gick fel:** Provat på trådnivå: ett steg vars sats tog 22 sekunder gav `Databasen kunde inte öppnas.` efter 20, steget rullades tillbaka, och nästa start föll likadant. Samma sak hände när `SCHEMA_SQL` tog 22 sekunder. Före ändringen väntade starten tills satsen var klar. Dagens steg är korta, så felet kommer först med ett stort steg eller ett lås som hålls länge.
**Varför:** `query_timeout` sätts på hela poolen, och specen nämner bara anropen från användare.
**Regel framåt:** En tidsgräns för användarnas anrop ska inte gälla migreringen. Ge schemat och stegen en egen, längre gräns (`query_timeout` går att skicka per fråga) och skriv den i tabellen i `ARKITEKTUR.md`. Testet låter ett steg ta längre tid än `QUERY_TIMEOUT_MS` och kräver att det går igenom.

### 2026-12-30 — dokumentation: hängningsspärren i connection.test.js saknar sin rad i tabellen
**Vad gick fel:** Stycket under "Inget test asserterar på körtid" i `ARKITEKTUR.md` fick `RESPONSE_TIMEOUT_MS` i `tests/connection.test.js`, men tabellen direkt under, som ska ha en rad per spärr, har ingen rad för filen.
**Varför:** Bara meningen ändrades. Samma fel som posten 2026-11-17 om tabellen över hängningsspärrar.
**Regel framåt:** Lägg till raden för `guarded()` i tabellen. Kör `grep -c "tests/connection.test.js" ARKITEKTUR.md` före och efter en ny spärr och kontrollera att en av träffarna är en tabellrad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — uppgradering: bryts anslutningen mitt i ett steg säger loggen att DATABASE_URL ska kontrolleras
**Vad gick fel:** Provat med den riktiga servern i driftläge och en databas i version 6: anslutningen bröts vid `CREATE TABLE partner_links`. Servern avslutades med `Databasen gick inte att öppna. Kontrollera DATABASE_URL och försök igen.` och `Orsak: DatabaseError, db.js:346.` Adressen var rätt, och nästa start gick bra. Den som publicerar kan tro att en hemlighet är fel, eller välja Rollback, som inte fungerar efter en uppgradering.
**Varför:** Varje fel ur `migrate` blir `openFailed`, samma text som när databasen aldrig svarade. `errorLabel` visar bara en kod, och `pg` ger ingen när anslutningen bryts.
**Regel framåt:** Ett fel i ett steg får en egen rad: `Uppgraderingen av databasen till version <N> avbröts. Inget i det steget sparades. Starta om.` README får samma rad under "Om en publicering går fel". Test: bryt anslutningen i ett steg genom `tests/helpers/wire.js` och kräv texten och att nästa start går bra.

### 2026-12-30 — loggning: är mejltaket fullt skrivs en rad per begäran utan gräns
**Vad gick fel:** 60 samtidiga Glömt lösenord och 60 anmälningar till nyhetsbrevet över taket gav 82 likadana rader `Mejlet skickades inte: taket för antalet mejl är nått.`. Vägarna kräver ingen inloggning.
**Varför:** `logMailFull` anropar `console.error` direkt och går inte genom gränsen i `logError`. Regeln från 2026-12-28 om loggrader på öppna vägar prövades bara för valutakurserna.
**Regel framåt:** Skriv raden högst en gång per timme och process. Test: 20 begäranden över taket ger en rad, och en begäran en timme senare ger en till. Sök efter `console.error` i `src/server` när en ny väg utan inloggning byggs.

### 2026-12-30 — README: rådet att starta om efter en avbruten uppgradering startar den gamla versionen, som inte kan läsa databasen
**Vad gick fel:** README säger **Manual Deploy → Restart service** när loggen säger `Uppgraderingen av databasen avbröts.` Enligt Renders hjälpsida startar Restart alltid samma version som redan kör, och efter en misslyckad publicering är det den gamla. Provat: uppgraderingen bröts i steg 11, databasen stod på version 10, och kod som känner version 6 (som `main` i dag) gav `Databasen gick inte att öppna. Kontrollera DATABASE_URL …`. Den nya koden gick igenom på nästa försök. "Fungerar den för användarna är det ingen brådska" stämmer inte heller då: gratistjänsten vilar efter 15 minuter utan besök, och den gamla versionen startar inte igen.
**Varför:** "Starta om servern" i loggen översattes till knappen med samma namn. Felet provades med samma kod två gånger, aldrig som en publicering med en gammal version kvar.
**Regel framåt:** README ska säga **Manual Deploy → Deploy latest commit**, och att det är bråttom när en uppgradering har börjat. Ett råd om en knapp hos Render kontrolleras mot hjälpsidan för just den knappen: vilken version startar den, och med vilka miljövariabler? Ett ändrat värde under **Environment** följer inte heller med vid Restart.

### 2026-12-30 — uppgradering: ett brott mellan schemat och första steget skyller fortfarande på DATABASE_URL
**Vad gick fel:** Provat på trådnivå: bryts anslutningen vid `SELECT version FROM schema_version` eller vid frågan om `password_hash` i `migrate`, direkt efter `SCHEMA_SQL`, blir det inget omförsök och loggen säger `Kontrollera DATABASE_URL`. Nästa start går bra.
**Varför:** Bara schemat och stegen slås in i `UpgradeError`. De tre frågorna däremellan ligger utanför, och (AN7) bryter bara i schemat, i ett steg och vid `SELECT 1`.
**Regel framåt:** Allt efter `SELECT 1` som misslyckas för att anslutningen bryts ska bli `UpgradeError`, men för ny databas och en databas utan lösenord behåller sina svar. (AN7) ska bryta en gång vid var och en av de tre frågorna och kräva att databasen öppnas.

### 2026-12-30 — test: fem villkor i de sista rättningarna kan ändras utan att något test faller
**Vad gick fel:** Alla gav `EXIT=0`, och koden är rätt. (1) `removeLink` låser bara det egna kontot (`partner`, `partner-api`, `partner-access`, `ownership`, `shared-api`, `partner-socket`, `account`). (2) `57P0[123]` → `57P0[13]` i `isConnectionLost` (`connection`). Med `partner-view`: (3) `!form.pending` borttaget i `render`, (4) `shared = known` borttaget efter en misslyckad hämtning, (5) `if (reopening === opening)` → `if (true)` i `askRemoveLink`.
**Varför:** Låsen provas i sparningen och borttagningen av en rad men inte i borttagningen av kopplingen. Specen kräver "varje led i `isConnectionLost`", men `57P02` står inte i listan. För (3) till (5) låter inget test två svar komma i fel ordning.
**Regel framåt:** (GU7) kräver satserna också för `removeLink`. (AN7) får `57P02`. (GU8) låter listan hämtas om med ny koppling medan en sparning väntar, och avbryter ett formulär efter en misslyckad hämtning. (PA15) öppnar kortet igen medan omritningen väntar. Mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — gränssnitt: en post som redan är borta ligger kvar i månaden och i summorna, med beskedet att den inte togs bort
**Vad gick fel:** Provat i Chrome: `Tåg` togs bort i en annan flik medan frågan var öppen. Ett Ja gav `Tåg i december togs inte bort: Posten finns inte.`, och raden och dess 100 kr stod kvar i summan. Återfall av posten 2026-09-22 om 404. Samma sak händer om webbläsaren skickar om anropet när anslutningen bryts.
**Varför:** `sendChange` har `isMissingDone`, men `removeItem` skickar det inte för en engångspost. Insättningar och sparmål gör det.
**Regel framåt:** Varje `sendChange` med `DELETE` skickar `isMissingDone: true`, eller har ett skäl i specen. (SA5) ska svara `404` på borttagningen och kräva att månaden hämtas om och att inget fel visas.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-30 — test: insättningens formulär kan försvinna när målet är borta, utan att något test faller
**Vad gick fel:** `depositPlaces = new Map();` borttaget ur `renderGoals` gav `EXIT=0` med `tests/app.test.js`. Då ställs formuläret i den gamla, borttagna raden när målet inte finns kvar i svaret, och det ifyllda syns inte längre. Koden är rätt.
**Varför:** (SA3) ritar om listan med samma två mål, aldrig utan det mål formuläret gäller.
**Regel framåt:** (SA3) ska rita om listan utan målet medan formuläret är öppet och kräva att det står före listan med beloppet kvar. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-31 — test: en väntan på 200 varv räcker inte på en upptagen dator
**Vad gick fel:** `(KG14-1) knappen är på när app.js har körts` föll en gång med sex testfiler igång samtidigt och var grönt tre gånger ensamt. 200 varv tar ungefär 40 ms, och importen av `app.js` var inte klar.
**Varför:** Antalet varv valdes på en ledig dator. Varvet mäter händelseloopen, inte att filerna är lästa.
**Regel framåt:** En väntan i varv på en import eller en fil har minst 100 000 varv. Den slutar när villkoret är sant, så ett grönt test blir inte långsammare. Sök `varv < ` i `tests/` när en ny sådan väntan skrivs.

### 2026-12-31 — säkerhetskopior: en återställning delar budgeten med en tidigare partner igen
**Vad gick fel:** Kopian hade en delad budget och påslagna påminnelser. Efter `aterstall.sh` mot PostgreSQL 17.8 stod `partner_links.shares` kvar som 1 för båda och `mail_settings.reminders` som 1. Den som har slutat dela, tagit bort kopplingen eller stängt av mejlen efter kopian får alltså sin budget visad för partnern och mejlen påslagna, utan att få veta det. Bara `sessions` töms, och beskrivningen nämner bara borttagna konton och nyhetsbrevet.
**Varför:** Regeln "det som avslutats efter kopian ska inte gälla igen" prövades mot inloggningar och konton, inte mot varje samtycke i databasen.
**Regel framåt:** Återställningen sätter `shares = 0`, tar bort inbjudningar till partner och stänger av `reminders` och `monthly_report`, i samma transaktion som `sessions` töms. Beskrivningen säger att var och en får slå på dem igen. (SK3) kräver satserna. En ny tabell med ett samtycke läggs till på samma ställe.

### 2026-12-31 — säkerhetskopior: beskrivningen ber ägaren spara en kopia i ett halvår, men policytexten lovar högst 30 dagar
**Vad gick fel:** Under "Två gånger om året: prova", punkt 5, ska ägaren ladda ner en kopia och behålla den tills nästa, alltså ungefär sex månader. Policytexten i `ARKITEKTUR.md` och "Borttagna konton" i samma README säger högst 30 dagar.
**Varför:** Rådet lades till för att GitHub-kontot kan försvinna, och löftet lästes inte om.
**Regel framåt:** Stryk undantaget eller låt ägaren kasta den nedladdade kopian inom 30 dagar. Ett råd om att spara uppgifter jämförs med varje tid i `integritet.html` och i den färdiga policytexten.

### 2026-12-31 — säkerhetskopior: felet mellan återställningen och nollställningen säger att kopian är återställd
**Vad gick fel:** Provat mot PostgreSQL 17.8 med ett avbrott när raderna räknades: `Kopian är återställd men gick inte att räkna: databasen svarade inte.` Då hade ingenting nollställts: delad budget, mejl, sessioner och nyhetsbrev stod kvar som i kopian. Texten låter som att databasen går att använda. Avbryts körningen i samma lucka visas ingen text alls, och beskrivningen säger inte vad man gör när körningen är röd.
**Varför:** Räkningen flyttades före nollställningen för kvittots skull, och felet för den lästes inte om. (SK3) prövar bara att nollställningen misslyckas.
**Regel framåt:** Varje stopp efter att uppgifterna är inlästa säger `Använd inte den nya databasen` och att en ny ska skapas. Beskrivningens steg 5 säger att en databas från en röd körning aldrig används. (SK3) låter räkningen misslyckas och kräver texten; mutationen som tar bort `|| forklara_fel` på den raden gav `EXIT=0` och ska ge `EXIT=1`.

### 2026-12-31 — dokumentation: specen för bergen nämner bara den ena av två borttagna kantlinjer i hero.webp
**Vad gick fel:** "Bergen i hero" säger att den frilagda bilden är lik `hero.png` "utom en ljus kantlinje på en bildpunkt i högerkanten". Jämförd i Chrome, lagd på heros blå, skiljer sig också en hel rad på en bildpunkt i underkanten: 1 080 bildpunkter i högerkanten och 1 919 längs underkanten. Allt annat avviker högst 2 steg av 255, och telefonen är lik.
**Varför:** Jämförelsen läste de största skillnaderna och nämnde den kant som syntes först.
**Regel framåt:** Ett påstående om att två bilder är lika utom på ett ställe skrivs med antalet avvikande bildpunkter per kant och den största avvikelsen i resten.

### 2026-12-31 — startsida: menyraden kapar den högsta bergstoppen och solen på breda skärmar
**Vad gick fel:** Provat i Chrome: på 1920 px ligger toppen 13 px och solens överkant 15 px ovanför hero, bakom menyraden. Toppen ser avhuggen ut. Vid 1800 px är det 5 px, vid 2560 px 23 px och vid 3440 px 64 px. Upp till 1700 px syns allt.
**Varför:** Bergens höjd följer skärmens bredd (`36 / 13`), men heros höjd styrs av texten och telefonen och växer långsammare. Proven jämförde bara textens ruta och det som ligger utanför hero, så en kapad topp gav inget utslag.
**Regel framåt:** En bild som ligger absolut i en sektion mäts mot sektionens kant på varje bredd: dess högsta punkt ska ligga under sektionens överkant på 960 till 3440 px, med marginal.

### 2026-12-31 — test: bergens toning kan tappa sitt id utan att något test faller
**Vad gick fel:** `id="berg-tona"` → `id="berg-tonad"` i `landning.html` gav `EXIT=0` med `hero` och `tema`. Då försvinner alla mörka bergssidor. Koden är rätt.
**Varför:** (HB1) prövar vilka attribut toningen får ha, inte att id:t är det som `fill` pekar på.
**Regel framåt:** (HB1) kräver exakt en `linearGradient` med `id="berg-tona"`. Mutationen ovan ska ge `EXIT=1`.

### 2026-12-31 — recensioner: en recension som tas bort medan Render byter version kan visas igen utan slut
**Vad gick fel:** Specen läser listan i minnet en gång vid start. Startar den nya processen, och en användare sedan tar bort eller ändrar sin recension i den gamla, har den nya processen kvar den gamla texten och visar den tills någon annan ändring görs. Dessutom körs `refreshPublished` bara efter en lyckad ändring: bryts anslutningen vid `COMMIT` kan ändringen vara gjord utan att listan läses om. Läst i specen, inte kört.
**Varför:** Specen räknade bara med att den gamla processen kan visa en gammal lista, inte den nya.
**Regel framåt:** En lista i minnet som avgör vad som visas öppet läses om en gång tre minuter efter `listen`, när den gamla processen är borta, och i `finally` efter varje skrivning, också en som misslyckas. (RE7) startar en lista, ändrar raden förbi processen, flyttar klockan och kräver att raden är borta.

### 2026-12-31 — recensioner: raden heter "Recensioner från användare", fast texten under säger att ingen kontrollerar det
**Vad gick fel:** Regionens namn i specen, som en skärmläsare läser upp, säger att recensionerna kommer från användare. Upplysningen säger att vi inte kontrollerar att personen har använt appen.
**Varför:** Namnet lästes inte som en text mot användaren.
**Regel framåt:** `aria-label` och andra dolda texter prövas mot samma krav som den synliga texten. Här: `Recensioner`.

### 2026-12-31 — recensioner: med minskad rörelse syns aldrig namnet på de första korten
**Vad gick fel:** Provat i Chrome på 1280 px med 1, 3 och 12 recensioner: raden står still från vänsterkanten, där vågen är som högst. Namnen på de två, tre första korten täcks, och de går inte att rulla fram. Raden var dessutom tänkt att visa varje recension hel någon gång.
**Varför:** Kravet att varje kort går att läsa prövades bara för rörelsen.
**Regel framåt:** Den stillastående raden börjar i vågens dal: `.roster-band { padding: 0 12vw 0 50vw; }`, och `padding: 0` där rörelsen slås på. Provat på 390, 1280, 1920 och 3440 px. Chrome-provet kräver att namnet syns på varje kort också i stillastående läge.

### 2026-12-31 — recensioner: 90 tecken får inte alltid plats, och resten försvinner utan tecken på det
**Vad gick fel:** Av 745 svenska texter på 87 till 90 tecken blev 9 fyra rader med Segoe UI och Arial, och 34 med Plus Jakarta Sans. Den fjärde raden klipps bort, så att en mening kan sluta före det viktigaste ordet, och ägaren har inte sett det.
**Varför:** Gränsen räknades ut för hand.
**Regel framåt:** Högst 80 tecken (0, 0 och 1 av 766 fick fyra rader), och `-webkit-line-clamp: 3` så att det som ändå inte ryms slutar med tre punkter.

### 2026-12-31 — startsida: telefonen lyfts på breda skärmar fast korten inte når den
**Vad gick fel:** Specen lyfter telefonen med upp till 46 px från 960 px. Mätt utan lyftet är det 124 px luft vid 960, 47 vid 1280, 4 vid 1920 och 55 vid 3440 mellan telefonens ram och korten. Som minst är det -1 px, runt 1824. Förhandsvisningen som användaren godkände hade inget lyft där.
**Varför:** Uträkningen räknade med att bilden fyller hela höjden. Den är centrerad, och texten gör hero högre än bilden.
**Regel framåt:** Ett mått som flyttar något användaren har godkänt mäts i webbläsaren innan det skrivs i specen. Lyftet tas bort från 960 px.

### 2026-12-31 — test: specen för recensioner saknar en källfil, och fem punkter i kravlistan kan inte fälla sitt fel
**Vad gick fel:** Ändringarna byggdes in i en kopia och hela sviten kördes. (LO2) föll, eftersom `KNOWN_SEGMENTS` i `src/server/log.js` saknar de nya orden, och specen nämner inte filen. I kravlistan: (RE1) tre accenter på `a` går igenom, eftersom NFC gör den första till `á` (provat: tre godtas, fyra avvisas). (RE4) mutationen "tom variabel likställs med tom adress" ger samma svar för varje konto med en adress. (RE6) `DELETE` har ingen kropp att vänta på. (RE7) kräver att varje anrop av `refreshPublished` fälls men prövar inte starten och `GET /api/recensioner`. Satsen för återställningen står med enkla citattecken, som avslutar strängen i `DO`-blocket.
**Varför:** Listan byggdes på sökningar i `tests/`, inte på en körning, och mutationerna följdes inte rad för rad.
**Regel framåt:** En ny väg eller fil läggs till i `KNOWN_SEGMENTS` i samma paket, och specen nämner det. Varje mutation i en kravlista skrivs med det indata där bara den gör skillnad.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-31 — test: låsen i recensionernas transaktioner kan tas bort utan att något test faller
**Vad gick fel:** Två mutationer i `src/server/reviews.js` gav `EXIT=0` med `reviews`, `review-api`, `review` och `review-migration`: `FOR UPDATE` borttaget ur `SQL_LOCK_USER`, och borttaget ur `SELECT user_id FROM reviews WHERE id = ?`. Provat mot PostgreSQL 17.8: utan det andra låset får ägaren `204` fast texten hann bytas och inget godkändes, i stället för `409`. Fel text visas inte. Koden är rätt.
**Varför:** PGlite kör en transaktion i taget, så samtidigheten går inte att pröva där, och kravlistan har ingen rad för låsen.
**Regel framåt:** Ett test spelar in satserna i `saveReview`, `removeReview` och `judgeReview`, som (GU7) gör, och kräver att den första är `SELECT … FROM users … FOR UPDATE` och att avgörandet läser recensionen med `FOR UPDATE` före `UPDATE`. Båda mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2026-12-31 — README: databasversionen står kvar som 16 efter steg 17
**Vad gick fel:** `README.md` säger på två ställen att den här versionen använder databasversion 16, bland annat i stycket om Rollback. Koden uppgraderar till 17. Specen för recensionerna nämner inte raderna, varken i R1 eller R4.
**Varför:** Sökningen efter det som ändras gjordes i `tests/` och `ARKITEKTUR.md`, inte i `README.md`.
**Regel framåt:** Ett nytt migreringssteg ändrar också `README.md`: kör `grep -nE "(databasversion|till version) [0-9]+" README.md`. Ett test jämför talen med `SCHEMA_VERSION`.

### 2026-12-31 — gränssnitt: recensionen sparas inte och ingen får veta det, om Mitt konto stängs och öppnas medan svaret väntar
**Vad gick fel:** Provat i Chrome: **Spara recensionen**, tillbaka till månaden och **Mitt konto** igen, och sedan `500`. Fälten var tomma och ingen text syntes, varken i kortet eller i månaden. Samma sak när texten var för kort. Ägarens Godkänn, Neka och Ångra är lika tysta.
**Varför:** Ett svar till en tidigare öppning hämtar bara om kortet. `request` i `recension.js` läser inte om ändringen gick igenom, och (RV2) prövar bara ett svar som lyckades.
**Regel framåt:** Ett svar till en tidigare öppning skriver inte i fälten, men ett fel från en ändring visas efter omhämtningen: `Recensionen sparades inte: …` i kortet, eller i månaden om vyn är stängd. (RV2) ska pröva `500`, fältfel och avvisat anrop efter stängd och öppnad vy, för båda korten. `partner.js` har samma form och ska prövas likadant.

### 2026-12-31 — gränssnitt: ägaren får "Uppgifterna kunde inte läsas." om en recension som just godkändes, och "Okänd adress." i fel konto
**Vad gick fel:** Provat i Chrome. Godkänn gick igenom men listan gick inte att hämta: månaden visade `Recensionen av Siv: Uppgifterna kunde inte läsas.`, fast den var godkänd. När ett annat konto hade loggat in i webbläsaren stod det bara `Okänd adress.` och listan försvann.
**Varför:** Felet från hämtningen används som om det gällde avgörandet, och svaret för en okänd väg visas ordagrant.
**Regel framåt:** Efter `204` ska texten säga att valet är sparat men att listan inte gick att hämta. Ett `404` på ägarens vägar får en egen text som säger att kontot inte godkänner recensioner och att sidan ska laddas om. Arkitekten skriver texterna, och (RV3) prövar dem.

### 2026-12-31 — test: långa ord i recensionerna kan göra Mitt konto bredare utan att något test faller
**Vad gick fel:** `overflow-wrap: anywhere;` borttaget ur regeln för `#review-own p, .review-row p` gav `EXIT=0` med `review-view`, `design` och `tema`. Koden är rätt.
**Varför:** Regeln provades bara i Chrome.
**Regel framåt:** (RV3) läser regeln i `style.css`. Mutationen ovan ska ge `EXIT=1`.

### 2027-01-02 — recensioner: på breda skärmar med minskad rörelse täcker vågen fortfarande namnet på det första kortet
**Vad gick fel:** Återfall av posten 2026-12-31 ("med minskad rörelse syns aldrig namnet på de första korten"). Provat i Chrome med 1, 3 och 12 recensioner i den stillastående raden: av bokstäverna i det första namnet täcks 2,5 px vid 1440, 7,8 px vid 1920 (namnet går inte att läsa) och 13,5 px vid 3440, också när raden rullas. I rörelse syns alla namn. Koden följer specen.
**Varför:** `padding: 0 12vw 0 50vw` godkändes när namnet "syntes", utan att mäta hur stor del av bokstäverna som låg ovanför vågen.
**Regel framåt:** Använd `58vw` till vänster, först i `ARKITEKTUR.md`, sedan i `landning.css` och (RR3). Provat genom att byta värdet i webbläsaren: 0 px täckt från 390 till 3440 px, och högst 1 px på 320. Ett krav på att en text syns mäts som täckta bildpunkter mellan bokstävernas överkant och baslinjen, på varje bredd.

### 2027-01-02 — dokumentation: del 12 saknar avsnittet Recensioner i blocket för /villkor, och datumraden är gammal
**Vad gick fel:** Återfall av posten 2026-12-22 ("del 12:s ordagranna block saknar Räknare …"). `villkor.html` har fått sex stycken om recensioner, men blocket i del 12 i `ARKITEKTUR.md` har dem inte, och tabellraden för `/villkor` säger `30 december 2026` medan sidan säger `31 december 2026`. Specen kräver båda ändringarna i samma paket.
**Varför:** (FOT13) jämför sidan med en konstant i testfilen, inte med dokumentet.
**Regel framåt:** Innan paketet checkas in ska `grep -c -F 'id="recensioner">Recensioner' ARKITEKTUR.md` ge 2, och tabellraden ha sidans datum. Ett paket som ändrar ett ordagrant block ändrar blocket i dokumentet i samma omgång.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.

### 2027-01-02 — test: nollställningen av isListError kan tas bort utan att något test faller
**Vad gick fel:** Två mutationer i `src/web/recension.js` gav `EXIT=0` med `tests/review-view.test.js`: `isListError = false;` borttaget ur `reset`, och `isListError = true;` borttaget ur grenen för `404` i `loadList`. Med den första kan texten `Recensionen av <namn>: …` raderas av nästa lyckade hämtning, om listan gav ett fel i en tidigare öppning. Koden är rätt.
**Varför:** Testet där vyn öppnas en gång till under omhämtningen börjar alltid utan ett tidigare fel på listan.
**Regel framåt:** (RV2) ska ha ett fall där listan först ger `500`, vyn öppnas igen två gånger medan avgörandet misslyckas, och texten ska stå kvar. Ett fall till låter listan ge `404` och sedan `200`. Båda mutationerna ska ge `EXIT=1`.
**⚠️ ÅTERKOMMANDE (3+):** gör om detta till ett automatiskt test.
