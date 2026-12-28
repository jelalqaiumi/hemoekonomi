# Uppdrag: utbyggnad av Hem & Ekonomi (användaren, 2026-12-28)

Användarens dokument, ordagrant. Startar när del 16 i `PLAN.md` är klar, en etapp i taget.

---

Kopiera hela dokumentet till agenten. Bygg ut Hem & Ekonomi (hemochekonomi.se, Node-app på Render, mejl via Resend) i etapperna längst ner, en etapp i taget.
Läget i dag
• Inloggning med engångskod via e-post fungerar (Resend, variablerna RESEND_API_KEY och RESEND_FROM på Render).
• Startsidan har sidhuvud med H&E-logga, meny (Funktioner, Pris, FAQ), Logga in, Registrera och en blå hero med mobilbild och våg.
• Appen har månadsvy med inkomster, utgifter, sparande och “kvar att leva på”.
Regler för hela uppdraget
1.  Läs befintlig kod först och bygg vidare på den. Börja inte om.
2.  Stäm av en plan med mig innan varje etapp och visa resultatet (skärmbilder på dator och mobil) innan driftsättning.
3.  Allt på svenska, med svenskt format (1 234,56 kr och 2026-12-28).
4.  Belopp lagras i ören. Varje användare ser bara sin egen data, kontrollerat på servern.
5.  Hemligheter ligger i miljövariabler, aldrig i koden eller i chatten.
6.  Kopiera aldrig texter eller bilder från andra sajter. Skriv egna texter och använd egna eller fria bilder (Unsplash, Pexels).
7.  Påstå inget som inte stämmer, till exempel antal användare.
8.  Skriv tester för all beräkningslogik och säkerhetskritisk kod.
9.  Om en funktion kräver ett konto hos en extern tjänst eller en betalning, fråga mig först.
Del 1: Kalkylatorer
Samla alla kalkylatorer under ett nytt menyval “Räkna”. Kalkylatorer märkta öppen ska även finnas som egna sidor utan inloggning, för att locka besökare via Google.
Kalkylator    Åtkomst    Indata    Visar
Ränta på ränta    Öppen    Startbelopp, månadssparande, avkastning %, antal år    Slutbelopp, eget insatt, avkastning, diagram över tid
Lön efter skatt    Öppen    Bruttolön, kommun, ålder    Nettolön per månad och år, skatt i kr och %
Lån och amortering    Öppen    Lånebelopp, ränta %, löptid eller amortering    Månadskostnad, total räntekostnad, amorteringsplan per år
Bolånekalkyl    Öppen    Inkomst, kontantinsats, ränta, övriga utgifter    Vad man har råd med, kostnad om räntan stiger 1–3 procentenheter
Valutaomräknare    Öppen    Belopp och valuta    Belopp i SEK och tvärtom, med dagens kurs
Elkostnad    Öppen    Förbrukning kWh, elpris, fast avgift    Kostnad per månad och år, fast mot rörligt avtal
Bilkostnad per mil    Öppen    Lån, försäkring, skatt, bränsle, värdeminskning, mil per år    Kostnad per mil och per månad
ROT och RUT    Öppen    Arbetskostnad, typ av tjänst    Avdrag och vad man betalar själv
CSN-återbetalning    Öppen    Studieskuld, ålder    Ungefärlig årlig återbetalning
Sparmål    Inloggad    Mål i kr, datum, startsumma    Sparande per månad, knapp “Lägg till i min budget”
Buffertkalkyl    Inloggad    Hämtas från budgeten    Rekommenderad buffert (3–6 månaders utgifter) och hur långt kvar
Krav
• Resultatet uppdateras direkt när en siffra ändras.
• Varje kalkylator har en kort ruta “Så räknar vi” med källa (Skatteverket, Riksbanken, Konsumentverket, CSN).
• Siffror som ändras varje år (skattesatser, schablonbelopp, ROT/RUT-tak) ligger i en egen inställningsfil med årtal, så att de är lätta att uppdatera.
• Växelkurser hämtas från en öppen källa, helst Riksbankens öppna API. Cacha dem en gång per dag och visa datum och källa.
• Under varje kalkylator: “Beräkningarna är förenklade och inte finansiell rådgivning.”
• Beräkningarna ligger i egna funktioner med tester.
Del 2: Funktioner i budgetappen
Allt här gäller inloggade användare och bygger på den befintliga månadsvyn.
1.  Påminnelser via mejl (via Resend, som redan är kopplat)
    ◦ Mejl några dagar innan en räkning förfaller.
    ◦ Mejl när en bindningstid eller ett avtal går ut. Lägg till fältet “bindningstid till” på utgifter.
    ◦ Användaren väljer själv vilka påminnelser som är på, och varje mejl har en länk för att stänga av dem.
2.  Månadsrapport via mejl
    ◦ Skickas den 1:a varje månad, till exempel “I november blev 3 200 kr över, 800 kr mer än i oktober”.
    ◦ Går att stänga av.
3.  Mål med förloppsindikator
    ◦ Exempel: resa, kontantinsats eller buffert.
    ◦ Visar procent klart och beräknat datum när målet nås.
4.  Abonnemangskoll
    ◦ Egen vy med alla prenumerationer och summan per år.
    ◦ Frågar en gång per kvartal “Har du använt den här?” och visar vad man sparar per år genom att säga upp.
5.  “Tänk om”-läge
    ◦ Stäng av poster tillfälligt och se direkt vad som blir kvar per månad, per år och på 5 år.
6.  Prishistorik
    ◦ När beloppet på en återkommande post ändras sparas det gamla.
    ◦ Visar till exempel “Elavtalet har gått upp 18 % på två år”.
7.  Kalender över förfallodagar
    ◦ Månadsvy som visar när varje räkning dras och vilka månader som blir tunga, till exempel kvartals- och årsavgifter.
8.  Jämför med snittet
    ◦ Jämför användarens kategorier med Konsumentverkets beräkningar för ett liknande hushåll. Ange källa och år.
9.  Dela budget med partner
    ◦ Bjud in en annan e-post till ett gemensamt hushåll.
    ◦ Visa vem som betalar vad och vem som är skyldig vem.
    ◦ Båda loggar in med egna konton.
10.  Export och import
    ◦ Exportera all data till CSV och Excel.
    ◦ Importera kontoutdrag (CSV från banken) med förslag på kategori per rad som användaren bekräftar.
11.  Installera som app (PWA)
    ◦ Ikon, manifest och offline-sida, så att sajten kan läggas på hemskärmen.
12.  Statistik över tid
    ◦ Diagram över inkomst, utgifter, sparande och “kvar” de senaste 12 månaderna.
    ◦ Totalt sparat i år.
Del 3: Innehåll och artiklar
Bygg en artikeldel där nya artiklar läggs till som Markdown-filer i en mapp. Varje artikel får en egen sida (till exempel /artiklar/dollar-i-kronor) och ett kort på startsidan.
Startsidan: sektionen “Populära artiklar”
• Tre kort i rad (ett per rad på mobil). Varje kort har stor bild med rundade hörn, kategoribricka, rubrik, två rader ingress och “Läs mer →”.
• Länken “Se alla artiklar →” uppe till höger.
• Kortet lyfts lätt och får skugga vid hovring.
De tre första artiklarna (egna texter, 500–900 ord, enkel svenska)
Rubrik    Bricka    Innehåll
Hur mycket är en dollar i svenska kronor?    VALUTA    Dagens USD/SEK hämtad automatiskt (samma källa som valutaomräknaren), med datum och källa. En liten omräknare i artikeln. Vad som påverkar kursen och vad det betyder för resor, näthandel och fonder.
Bästa sättet att budgetera – så får du kontroll    BUDGET    Steg för steg: lista inkomster, fasta utgifter, rörliga utgifter, spara först, följ upp varje månad. Avsluta med knappen “Testa i appen – gratis”.
Hur fungerar ränta på ränta-effekten?    SPARA    Enkelt räkneexempel och diagram. Länk till kalkylatorn “Ränta på ränta”.
Fler artiklar att skriva efter hand
• Så sänker du din elräkning
• ISK eller sparkonto – vad passar dig?
• Så skapar du en buffert
• Checklista inför deklarationen
• Vad kostar det att ha barn?
• Så säger du upp abonnemang du inte använder
• Fast eller rörligt elavtal och bolån
Annat innehåll
• Ordlista: en sida per ord, till exempel amortering, ränteavdrag, ISK och KALP, med länkar från artiklar och kalkylatorer.
• Checklistor att ladda ner som PDF: flytt, första lägenheten och inför bolånet.
• Månadens spartips: en ruta på startsidan som byts ut varje månad via en fil.
• Nyhetsbrev: e-postfält med texten “Ingen spam. Avprenumerera när du vill.” Kräver bekräftelse via mejl (double opt-in) och en avregistreringslänk i varje utskick.
Krav på allt innehåll
• Korta stycken och mellanrubriker.
• Alt-text på bilder och fotograf angiven om licensen kräver det.
• Unik titel och metabeskrivning, och plats i sitemap.
• Visa varje artikel för mig innan publicering.
Del 4: Design
Startsidan ska bli mer livlig under hero-delen. Inspirationen kommer från designförslaget (en grön ekonomiblogg), men översatt till vår blå färg och till en app.
Behåll exakt som det är
• Sidhuvudet: H&E-loggan, menyn (Funktioner, Pris, FAQ), Logga in och Registrera. Lägg till “Artiklar” och “Räkna” i menyn.
• Hela den blå hero-delen: rubriken, ingressen, knapparna “Kom igång” och “Se hur det fungerar”, mobilbilden och vågen.
• Färgerna: mörkblå (rubriker och knappar), ljusblå (hero), beige eller off-white (bakgrund) och gult som liten accent (som i loggan). Hämta exakta värden från befintlig CSS och lägg dem som CSS-variabler. Inget grönt.
Gör om allt under vågen, i den här ordningen
1.  Fyra saker appen gör: kort i 2×2-rutnät med ikon i ljusblå cirkel, kort rubrik och två rader text. Rundade hörn, mjuk skugga och lätt lyft vid hovring.
2.  Så fungerar det: tre numrerade steg, “Skapa konto med e-post”, “Lägg in inkomst och fasta utgifter” och “Se vad som blir kvar”, med en linje eller pilar mellan.
3.  Visa appen: skärmbilder av månadsvyn och kalkylatorerna med kort text bredvid. Bild och text byter sida för varannan rad.
4.  Populära artiklar: enligt Del 3.
5.  Fördelar: tre punkter med ikon: Gratis, Ingen bankkoppling behövs, Din data är bara din.
6.  Avslutande ruta: mörkblå med rubriken “Kom igång på en minut” och en gul knapp “Skapa konto gratis”. Nyhetsbrevsfältet kan ligga här eller i sidfoten.
7.  FAQ: frågor som fälls ut med plus- och minusikon.
8.  Sidfot: mörkblå med logga, kort slogan, länkar (Funktioner, Pris, Artiklar, Räkna, FAQ, Integritet, Kontakt, Om oss) och © 2026 Hem & Ekonomi. Ikoner för sociala medier bara om kontona finns.
Stil
• Mer luft mellan sektionerna. Varannan sektion får gärna svagt ljusblå bakgrund.
• Gärna fler mjuka vågor som övergångar, i samma stil som under hero.
• En ikonfamilj överallt, till exempel Lucide eller Heroicons.
• Ett modernt, rundat sans serif-typsnitt som passar det nuvarande.
Inloggade sidor
• Samma färger, kort och knappar som startsidan, så att allt känns som samma produkt.
• “Kvar att leva på” och andra summeringar visas som stora kort överst, grönt om plus och rött om minus.
• Formulär för nya poster öppnas med knappen “+ Ny” i stället för att alltid ta plats.
• Tomma lägen har vänliga texter, till exempel “Inga utgifter i januari ännu – lägg till din första”.
• Mörkt läge som följer telefonens eller datorns inställning.
Krav
• Fungerar bra på mobil, surfplatta och dator.
• God kontrast (WCAG AA) och går att använda med tangentbord.
• Snabb laddning: komprimerade bilder (WebP) och lazy loading.
Del 5: Förtroende, säkerhet och juridik
Appen hanterar människors ekonomi, så den här delen ska vara klar innan sajten marknadsförs.
Sidor
• Integritetspolicy: vilken data som sparas, var den lagras (vilket land), hur länge, att den aldrig säljs och vilka tjänster som används (Render, databasen, Resend). Skriv på enkel svenska.
• Cookies: visa en cookie-banner bara om sajten använder icke-nödvändiga cookies, till exempel analys. Helst används analys som inte kräver cookies.
• Användarvillkor: kort och begripligt.
• Om oss: vem som står bakom sajten och varför den finns.
• Kontakt: e-postadress eller formulär.
Funktioner i kontot
• Radera mitt konto: tar bort all data permanent efter en bekräftelse via e-postkod.
• Ladda ner min data: all data som en fil (JSON eller CSV).
• Byt e-postadress: verifiering skickas till både gammal och ny adress.
• Logga ut från alla enheter.
Säkerhet
• HTTPS överallt: inklusive omdirigering från www och från onrender-adressen till hemochekonomi.se. Uppdatera APP_URL om det behövs.
• Säkerhetshuvuden: till exempel med helmet (CSP, HSTS, X-Frame-Options).
• Begränsa antal anrop på inloggning, nyhetsbrev och kontaktformulär.
• Säkerhetskopior av databasen: dagliga, och ett beskrivet sätt att återställa.
• Kontroll av beroenden: npm audit körs vid varje bygge.
• Felloggning: loggar som aldrig innehåller koder, nycklar eller personuppgifter i klartext.
Källor och ansvar
• Siffror som kommer utifrån visar källa och datum, till exempel Riksbanken, Skatteverket, Konsumentverket och CSN.
• Kalkylatorer och artiklar har texten “inte finansiell rådgivning”.
• Affiliatelänkar och annonser märks alltid tydligt som reklam.
Del 6: Tillväxt och intäkter
Bygg grunden nu, men aktivera inga betalningar eller annonser utan att fråga mig först.
Synlighet
• SEO: unika titlar, metabeskrivningar, strukturerad data (FAQ, artiklar och kalkylatorer), sitemap och robots.txt. Behåll det som redan finns.
• Delningsbilder: Open Graph-bild och text för varje sida, så att länkar ser bra ut när de delas.
• Integrerad analys: som inte kräver cookies, till exempel Plausible eller Umami. Mät besökare, registreringar och vilka kalkylatorer som används. Fråga mig innan något konto skapas.
• Inbäddningsbara kalkylatorer: andra sajter kan bädda in till exempel ränta på ränta-kalkylatorn med en länk tillbaka.
Intäkter, längre fram
• Premiumnivå: förbered en flagga i databasen för premium. Exempel på premiumfunktioner: delad budget, obegränsat antal mål, månadsrapporter och import av kontoutdrag. Grundbudgeten förblir gratis.
• Betalning: Stripe eller Swish via en betalleverantör, först när jag har bestämt pris.
• Affiliatelänkar: för till exempel elavtal och sparkonton, alltid märkta som annonslänkar.
Arbetsordning
Gör en etapp i taget. Visa resultatet och vänta på mitt klartecken innan du går vidare.
1.  Förtroende och säkerhet (Del 5): integritetssida, radera konto, ladda ner data, HTTPS och omdirigering, säkerhetshuvuden och säkerhetskopior.
2.  Design (Del 4): ny startsida under hero-delen, sidfot, gemensam stil för inloggade sidor och mörkt läge.
3.  Kalkylatorer (Del 1): ränta på ränta, lön efter skatt, valuta och lån först, sedan resten.
4.  Artiklar (Del 3): artikeldelen, de tre första artiklarna och korten på startsidan.
5.  Appfunktioner, del 1 (Del 2, punkt 1–7): påminnelser, månadsrapport, mål, abonnemangskoll, tänk om-läge, prishistorik och kalender.
6.  Appfunktioner, del 2 (Del 2, punkt 8–12): jämförelse, delad budget, export och import, PWA och statistik.
7.  Tillväxt (Del 6): SEO, delningsbilder och analys. Premium och betalning bara efter mitt beslut.
8.  Mer innehåll (Del 3): ordlista, checklistor, månadens spartips, nyhetsbrev och fler artiklar.
Efter varje etapp, visa mig
• Skärmbilder på dator och mobil.
• Vad som ändrats och hur jag testar det själv, steg för steg.
• Att alla tester går igenom.
• Om jag behöver göra något själv, till exempel lägga in en ny miljövariabel på Render.
Klart när
• Startsidan har kvar sidhuvud och blå hero men är livligare under vågen.
• Alla kalkylatorer fungerar och de öppna går att hitta via Google.
• De tre artiklarna ligger ute och dollarkursen uppdateras automatiskt.
• Påminnelser och månadsrapport kommer fram via mejl.
• Jag kan radera mitt konto och ladda ner min data.
• Sajten fungerar bra på mobil och går att installera på hemskärmen.
