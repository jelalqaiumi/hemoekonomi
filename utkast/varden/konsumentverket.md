# Konsumentverkets beräkningar för 2027

- **År:** 2027. Publicerade 17 november 2026.
- **Källa:** Konsumentverket, Hushållskostnader 2027
- **Adress:** https://publikationer.konsumentverket.se/downloads/beraknade-hushallskostnader/2989/view
- **Läst:** 2026-12-29
- **Siffror i specens form:** `konsumentverket.json` (ören per månad). Kontroll: `node kontroll.mjs`, `fel: 0`, `EXIT=0`.

## Så lästes talen (viktig begränsning)

**Ingen har läst tabellen i själva PDF:en.** Källan svarar 403 på curl, WebFetch fick filen men kunde inte tolka den, ett skalkommando för att läsa den nekades, och läsverktyget saknar PDF-stöd här. Talen kommer från sökverktygets uttag ur PDF:ens text. Sökverktyget skrev att tre rader med tomma celler (mobiltelefon, försäkring, barnutrustning) placerades i åldersgrupper med hjälp av kontrollsumman. En senare sökning kunde inte läsa ut åldersraderna säkert.

Talen stämmer ändå med:

| Kontroll | Utfall |
|---|---|
| Tio kolumnsummor per åldersgrupp och sju per hushållsstorlek | alla stämmer |
| Livsmedel, båda raderna | samma tal ur ett annat dokument, Livsmedelskostnader 2027 |
| Källans exempel: två vuxna, barn 4–6 och 7–10 år, mat cirka 8 530 kr | 2 × 2 760 + 1 340 + 1 670 = 8 530 |
| Källans exempel: 20-åring, eget boende (500, 230, 210, 930, 1 010, 150) och fjärdedel av fyra personer (270, 230, 140, 400, 430, 70) | alla stämmer |

Summorna kommer från samma uttag som posterna. De utesluter inte att två tal bytt plats i samma kolumn i de individuella raderna utom livsmedel. **Före bygget ska en människa jämföra JSON-filen med PDF:en**, vilket (JF1) redan kräver.

## Per person, kronor per månad

Genomsnitt för kvinnor och män. Streck betyder ingen kostnad, i JSON `0`.

| Post | Nyckel | 0 år | 1–3 år | 4–6 år | 7–10 år | 11–14 år | 15–17 år | 18–24 år | 25–50 år | 51–70 år | 71+ år |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Livsmedel, all mat lagas hemma | `foodAllMeals` | 1 050 | 1 120 | 1 730 | 2 160 | 2 680 | 3 090 | 2 870 | 2 760 | 2 530 | 2 480 |
| Livsmedel, utom lunch på vardagar | `foodWithoutWeekdayLunch` | 720 | 840 | 1 340 | 1 670 | 2 070 | 2 390 | 2 220 | 2 130 | 1 950 | 1 920 |
| Kläder och skor | `clothing` | 1 090 | 1 070 | 1 170 | 1 150 | 1 020 | 970 | 880 | 840 | 800 | 730 |
| Fritid och lek | `leisure` | 130 | 240 | 420 | 470 | 410 | 530 | 640 | 620 | 610 | 570 |
| Mobiltelefon | `mobilePhone` | – | – | – | 80 | 80 | 140 | 140 | 140 | 110 | 110 |
| Personlig hygien | `hygiene` | 530 | 690 | 180 | 180 | 400 | 610 | 630 | 650 | 630 | 570 |
| Barn- och ungdomsförsäkring | `childInsurance` | 240 | 240 | 240 | 240 | 240 | 240 | – | – | – | – |
| Övrig barnutrustning | `childEquipment` | 1 040 | 580 | 20 | 20 | – | – | – | – | – | – |
| **Källans summa, utan livsmedel** |  | 3 030 | 2 820 | 2 030 | 2 140 | 2 150 | 2 490 | 2 290 | 2 250 | 2 150 | 1 980 |

## Per hushåll, kronor per månad, 1 till 7 personer

| Post | Nyckel | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Förbrukningsvaror | `consumables` | 210 | 310 | 470 | 570 | 700 | 800 | 910 |
| Hemutrustning | `homeEquipment` | 930 | 1 040 | 1 320 | 1 580 | 1 800 | 1 970 | 2 070 |
| Internet- och mobilabonnemang | `internetMobile` | 1 010 | 1 240 | 1 470 | 1 710 | 1 940 | 2 170 | 2 410 |
| Övriga medietjänster | `otherMedia` | 730 | 780 | 830 | 830 | 830 | 830 | 980 |
| Hushållsel | `electricity` | 500 | 660 | 880 | 1 090 | 1 270 | 1 440 | 1 610 |
| Vatten och avlopp | `water` | 230 | 460 | 690 | 930 | 1 140 | 1 380 | 1 610 |
| Hemförsäkring | `homeInsurance` | 150 | 170 | 210 | 260 | 300 | 350 | 390 |
| **Källans summa** |  | 3 760 | 4 660 | 5 870 | 6 970 | 7 980 | 8 940 | 9 980 |

## Justeringar som inte ryms i formen

- **Barn under 8 år:** internet- och mobilabonnemang minskas med 229 kr per månad. Uttaget: "För hushåll som har barn under 8 år minskas kostnaden för dessa med 229 kr per månad." Att det gäller per barn är min tolkning; varje extra person kostar 230–240 kr. Kontrollera i PDF:en. Gruppen 7–10 år innehåller både barn under och över gränsen.
- **Mobiltelefon** gäller från 8 år, så en 7-åring hamnar fel i gruppen 7–10.
- **Personlig hygien** minskas med 45 kr för 18–19 år och 25 kr för personer över 65 år. En av tre sökningar kunde inte bekräfta de två talen.

## Vad posterna omfattar

Sammanfattat ur källan, inte ordagrant.

| Post | Omfattar | Omfattar inte |
|---|---|---|
| Livsmedel | matsedel för 30 dagar: frukost, lunch, middag och mellanmål, mest hemlagat | café och restaurang, extra kostnader vid storhelger, specialkost (60–240 kr till) |
| Livsmedel, utom lunch | samma, utan lunch på vardagar | lunchen ute |
| Kläder och skor | vardag, fritid och fest, även väska, klocka och paraply | |
| Fritid och lek | aktiviteter, leksaker, böcker, cykel, föreningsavgifter | semester |
| Mobiltelefon | själva telefonen | abonnemanget |
| Personlig hygien | tvål, tandkräm, blöjor, hårklippning, ett tandläkarbesök om året för vuxna | övrig tand- och sjukvård |
| Barn- och ungdomsförsäkring | 0–17 år | |
| Övrig barnutrustning | innehållet hittades inte beskrivet | |
| Förbrukningsvaror | tvätt- och rengöringsmedel, hushållspapper | |
| Hemutrustning | möbler, husgeråd, tv, dator, surfplatta | vitvaror som disk- och tvättmaskin |
| Internet- och mobilabonnemang | bredband och mobilabonnemang (familjeabonnemang) | telefonen |
| Övriga medietjänster | e-tidning, dataspel, streaming av film, serier och musik | |
| Hushållsel | belysning och apparater i lägenheten | uppvärmning nämns inte |
| Vatten och avlopp | ingen närmare beskrivning hittad | |
| Hemförsäkring | lägenhet | villa |

**Hela beräkningen** täcker cirka 40 procent av hushållets kostnader och gäller ett hushåll i lägenhet. Den är en uppskattning, inte statistik. Utanför står boende, transporter, vård, barnomsorg, hemtjänst, semester, hotell, café och restaurang, utbildning och gåvor.

## Specens tabell mot de verkliga posterna

| Specens rad | Bedömning | Förslag |
|---|---|---|
| Mat hemma: `groceries` ↔ livsmedel | **Stämmer inte helt.** Appens kategori heter Mat & dagligvaror, och Livsmedel saknar disk- och tvättmedel, papper och hygien. | `groceries` ↔ livsmedel + förbrukningsvaror, etikett `Mat och dagligvaror`. Säg i vyn att hygien inte ingår i jämförelsen. |
| Kläder: `clothing` ↔ kläder och skor | **Stämmer.** | Barnkläder som lagts i Barn räknas inte med. |
| Mobil och internet ↔ "mobil och medietjänster" | **Posten finns inte.** | `mobile` + `internet` ↔ internet- och mobilabonnemang, med avdraget på 229 kr. Mobiltelefon (köpet) lämnas utanför. |
| El: `electricity` ↔ hushållsel | **Stämmer för lägenhet.** Missvisande i hus med elvärme. | Text i vyn om att beloppet gäller en lägenhet. |
| Hem: `home` ↔ förbrukningsvaror och hemutrustning | **Stämmer till hälften.** Kategorin heter Hem & inredning. | `home` ↔ bara hemutrustning. |
| *saknas* | Streaming & prenumerationer motsvarar ungefär övriga medietjänster. | Ny rad: `subscription` ↔ övriga medietjänster. |

**Jämförs inte:** hemförsäkring och barnförsäkring (Försäkringar i appen kan också ha bil), vatten (ingen egen kategori), hygien (delas mellan dagligvaror och Hälsa & apotek), fritid (Nöje är smalare), barnutrustning (Barn är bredare).

## Får materialet återges?

- Användningssidan, https://publikationer.konsumentverket.se/anvandning: materialet får kopieras och spridas på villkor. Citat: "Materialet får inte utan tillstånd mångfaldigas för att säljas." och "Ange källa och datum när materialet är hämtat." Det får inte heller användas så att det kan missförstås.
- https://www.konsumentverket.se/om-oss/spridning-av-vart-material/ säger samma sak om webbplatsens texter.
- Regeln "Den får fritt kopieras, mångfaldigas och spridas vidare" (https://statistik.konsumentverket.se/vagledning) gäller statistik över konsumentkontakter, inte de här beräkningarna.

**Slutsats:** siffrorna kan visas med källa och datum. **Oklart:** visas jämförelsen bara i en betald plan kan det räknas som att sälja materialet. Fråga då Konsumentverkets webbredaktion först, eller håll den gratis. Det här är ingen juridisk bedömning.

Källrad: `Källa: Konsumentverket, Hushållskostnader 2027, hämtad 2026-12-29.`

## Vad specen behöver ändra

1. Tabellen `COMPARISONS` enligt ovan.
2. **Livsmedel har två varianter.** Källans familjeexempel räknar alla mål för vuxna men barnen utan vardagslunch. Med alla mål för alla blir samma familj 9 410 i stället för 8 530 kr. Arkitekten väljer regel: förslagsvis samma som källans, eller en fråga om lunch. De två posterna får aldrig summeras.
3. **Avdraget på 229 kr** behöver ett eget fält.
4. **(JF1)** kräver ett tal över 0 för varje grupp. Tre poster har grupper utan kostnad, så 0 måste tillåtas eller posterna utelämnas.
5. `maxHousehold` är **7**. Listorna i vyn går till 8.
6. **Lägenhet** ska nämnas i vyn.
7. Ingressen säger "rimlig nivå". Sökuttaget ger "leva ett bra vardagsliv". Kontrollera ordvalet i PDF:en.
8. Fram till årsskiftet är `year` 2027 och året 2026, och då visas texten att 2026 års siffror saknas.
