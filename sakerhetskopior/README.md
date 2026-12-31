# Dagliga säkerhetskopior

Varje natt gör GitHub en kopia av appens databas. Kopian låses med ett lösenord som bara du
har, provas och sparas i 30 dagar. Det kostar ingenting så länge databasen är liten.

**Ingenting här är igång förrän du har gjort stegen nedan.** De tar ungefär en halvtimme.

Kopiorna får inte ligga i det vanliga repot `hemochekonomi`. Det är öppet, och då kan vem som
helst som är inloggad på GitHub ladda ner dem. Därför skapar du ett eget, privat repo.

## Sätt igång

### 1. Hitta på lösenordet och spara det

Låt din lösenordshanterare skapa ett lösenord med minst 20 tecken, gärna 40, och spara det
där. Skriv också upp det på ett papper som du förvarar hemma.

**Utan lösenordet är kopiorna värdelösa.** Ingen kan öppna dem åt dig, inte heller GitHub.
Byter du lösenord senare ska du behålla det gamla i 30 dagar: äldre kopior öppnas bara med
det, se steg 3 under [Återställ från en kopia](#återställ-från-en-kopia).

### 2. Skapa det privata repot

1. Logga in på [github.com](https://github.com). Klicka på **+** uppe till höger och välj
   **New repository**.
2. Skriv `hemochekonomi-kopior` som namn.
3. **Välj Private.** Kontrollera det en gång till.
4. Slå på **Add README** och klicka på **Create repository**.

### 3. Lägg in filerna

Det är sex filer. Gör så här för varje rad i tabellen:

1. Öppna filen i det vanliga repot, under `sakerhetskopior`, och klicka på knappen
   **Copy raw file** (två rutor) ovanför texten.
2. Gå till det privata repot. Välj **Add file → Create new file**.
3. Skriv namnet i den högra kolumnen, precis som det står, med snedstreck och punkter.
4. Klistra in texten och klicka på **Commit changes** två gånger.

| Öppna den här filen | Namn i det privata repot |
|---|---|
| `skript/gemensamt.sh` | `skript/gemensamt.sh` |
| `skript/kopiera.sh` | `skript/kopiera.sh` |
| `skript/aterstall.sh` | `skript/aterstall.sh` |
| `skript/hitta-korning.sh` | `skript/hitta-korning.sh` |
| `workflows/daglig-sakerhetskopia.yml` | `.github/workflows/daglig-sakerhetskopia.yml` |
| `workflows/aterstall-till-tom-databas.yml` | `.github/workflows/aterstall-till-tom-databas.yml` |

### 4. Lägg in hemligheterna

I det privata repot: **Settings → Secrets and variables → Actions → New repository secret**.
Lägg in två, en i taget:

| Name | Secret |
|---|---|
| `DATABASE_URL` | Samma adress som hos Render, under **Environment**. Den börjar med `postgresql://`. |
| `BACKUP_PASSWORD` | Lösenordet från steg 1. |

Klistra aldrig in dem någon annanstans: inte i en fil, inte i en chatt och inte i en
felrapport.

### 5. Prova direkt

1. Välj **Actions** i det privata repot, sedan **Daglig säkerhetskopia** till vänster.
2. Klicka på **Run workflow** och på den gröna knappen.
3. Vänta ett par minuter och ladda om sidan. Körningen ska få en grön bock.
4. Klicka på körningen. Längst ner, under **Artifacts**, ligger `sakerhetskopia`.

Öppnar du **kopiera** och sedan **Kopiera, kryptera och prova** står det
`Kopian är klar och provad: 34 tabeller och … rader`. Den siffran är ett kvitto: kopian har
öppnats med ditt lösenord och återställts i en tillfällig databas, med lika många rader.

### 6. Se till att du får veta om det slutar fungera

GitHub mejlar den som lade in filen när en körning misslyckas. Kontrollera att det är på:
klicka på din bild uppe till höger, **Settings → Notifications → Actions**. Där ska
**Email** vara valt.

### 7. Lägg in stycket i integritetspolicyn

Samma dag som kopiorna slås på måste policyn säga att de finns. Texten är färdig. Be den som
hjälper dig med koden att lägga in den: den står i `ARKITEKTUR.md` under "Dagliga
säkerhetskopior", "Policytexten".

## Om en körning blir röd

Klicka på körningen. Raden under **Annotations** säger vad som är fel.

| Texten handlar om | Vad du gör |
|---|---|
| användaren eller lösenordet i adressen | Kopiera adressen från Render igen och byt hemligheten `DATABASE_URL`. |
| att databasen inte svarade, eller att verktygen inte gick att hämta | Ofta tillfälligt. Välj **Re-run all jobs**. |
| en gräns hos databasens leverantör | Logga in hos Neon och se om månadens timmar är slut. |
| antalet rader, eller att kopian inte gick att återställa | Kör igen. Händer det två gånger: ta hjälp. |
| `BACKUP_PASSWORD` eller `DATABASE_URL` | Lägg in hemligheten igen, på en rad och utan blanksteg. |

En röd natt gör inget. De tidigare kopiorna ligger kvar. Men efter 30 röda nätter finns
ingen kopia alls, så låt det inte vara.

Byter du databas eller databasens lösenord måste du byta `DATABASE_URL` både hos Render och
i det privata repot.

## Återställ från en kopia

Gör det bara om databasen är borta eller uppgifterna är förstörda. **Allt som har sparats
efter kopian försvinner**, också nya konton. Är det mindre än 6 timmar sedan felet är
[Neons egen återställning](../README.md#återställ-databasen-hos-neon-bara-om-uppgifter-är-skadade)
oftast bättre.

Återställningen skriver aldrig över databasen som appen använder. Den vägrar om databasen
inte är tom, så du kan inte förstöra något genom att klicka fel.

1. **Ny databas.** Logga in på [neon.tech](https://neon.tech) och skapa ett nytt projekt.
   Välj regionen **AWS Europe Central 1 (Frankfurt)** och samma eller en nyare
   Postgres-version. **Slå inte på Neon Auth** eller någon annan inloggningstjänst om Neon
   erbjuder det: då är databasen inte tom, och återställningen vägrar. Öppna **Connect** och kopiera adressen. Rör inte det gamla projektet.
2. **Adressen till den nya.** I det privata repot: **Settings → Secrets and variables →
   Actions → New repository secret**. Namnet är `RESTORE_DATABASE_URL`. Finns den redan:
   klicka på pennan och byt värdet.
3. **Välj kopia.** Under **Actions → Daglig säkerhetskopia** står alla körningar med datum
   och ett nummer, till exempel `#41`. Välj den senaste från *innan* det gick fel, och ingen som
   är äldre än 30 dagar: då är kopian borttagen. Har du bytt `BACKUP_PASSWORD` efter den
   körningen lägger du tillbaka det gamla lösenordet i hemligheten nu, och det nya när
   återställningen är klar.
4. **Kör.** Välj **Återställ till en tom databas** till vänster, **Run workflow**, skriv
   numret och klicka på den gröna knappen. Lämnar du rutan tom används den senaste.
5. **Kontrollera.** Körningen ska bli grön och säga `Kopian är återställd: … tabeller och
   … rader`. Siffrorna räknas innan något nollställs, så de
   ska vara desamma som i körningen du valde. **Blir körningen röd eller avbryts den: använd
   aldrig den nya databasen.** Ta bort projektet hos Neon och börja om från steg 1. Annars kan
   gamla val om delning och mejl gälla igen.
6. **Byt databas i appen.** Öppna webbtjänsten hos Render, **Environment**. Spara det gamla
   värdet på `DATABASE_URL` i lösenordshanteraren, klistra in det nya och välj **Save,
   rebuild, and deploy**.
7. **Titta.** Vänta tills sajten svarar och logga in. Den som har bytt lösenord efter kopian
   har sitt gamla igen. Berätta för användarna vad som är
   [nollställt](#det-här-är-nollställt-för-alla).
8. **Byt också hemligheten** `DATABASE_URL` i det privata repot, annars fortsätter kopiorna
   att göras av den gamla databasen. Ta bort `RESTORE_DATABASE_URL`.
9. Ta bort det gamla projektet hos Neon först när allt har fungerat i några dagar.

### Det här är nollställt för alla

Någon kan ha ångrat sig efter kopian, och det syns inte i den. Därför slår återställningen av
allt som kräver ett Ja. Var och en får göra det igen:

| Nollställt | Vad användaren gör |
|---|---|
| Inloggningarna på alla enheter | loggar in |
| Att partnern får se budgeten | svarar Ja igen under Mitt konto, båda två om båda delade |
| Inbjudningar till en partner som inte är besvarade | skickar en ny |
| Påminnelser och månadsrapport med mejl | slår på dem igen under Mitt konto |
| Koder och länkar i mejl som skickats | begär nya |
| Alla prenumerationer på nyhetsbrevet | anmäler sig igen på startsidan |

Den som tog bort sin partner efter kopian har kopplingen igen, men ingen ser den andras
budget. Den går att ta bort på nytt under Mitt konto.

Ingen recension är godkänd. Läs dem igen under Mitt konto. En recension som togs bort efter
kopian kan ha kommit tillbaka.

### Konton som var borttagna kommer tillbaka

Den som tog bort sitt konto efter kopian finns i databasen igen. Så gör du:

- Finns den gamla databasen kvar och går att öppna: be någon som kan jämföra kontona i de
  två, och ta bort dem som saknas i den gamla.
- Den som har mejlat och bett dig ta bort ett konto: gör det igen. Hos Neon, i det nya
  projektet: **SQL Editor**, klistra in raden, byt adressen och kör:

  ```sql
  DELETE FROM users WHERE email = 'adressen@example.se';
  ```

- Skriv till alla på startsidan eller via mejl att databasen är återställd från ett visst
  datum. Då kan den som saknar något, eller som ska vara borttagen, höra av sig.

## Två gånger om året: prova

En återställning som aldrig har provats är bara en förhoppning. Sätt en påminnelse i
kalendern, till exempel 1 februari och 1 augusti:

1. Gör steg 1 till 5 ovan. Stanna där: rör inget hos Render.
2. Öppna **Tables** hos Neon och se att tabellen `users` har rader.
3. Ta bort det nya projektet hos Neon och hemligheten `RESTORE_DATABASE_URL`.
4. Kontrollera att lösenordet fortfarande finns i lösenordshanteraren.
5. Ladda gärna ner den senaste kopian från **Artifacts** och lägg den på din dator. Då har du
   något kvar om GitHub-kontot försvinner de närmaste veckorna. Filen är låst med lösenordet.
   **Kasta den inom 30 dagar**: policyn lovar att inga kopior är äldre än så.

## Bra att veta

- **30 dagar.** Äldre kopior tas bort av GitHub och går inte att få tillbaka.
- **Borttagna konton** finns kvar i kopiorna i högst 30 dagar. Därför ska du inte spara
  nedladdade kopior längre än så.
- **Du kan förlora upp till ett dygn.** Kopian görs en gång per natt. GitHub kan starta den
  senare än klockan i filen, och någon enstaka natt inte alls.
- **Vem som kommer åt.** Den som kan logga in på ditt GitHub-konto kan ladda ner kopiorna men
  inte öppna dem, och kan byta skripten. Slå på tvåstegsinloggning hos GitHub.

### Vad det kostar

Kontrollerat mot GitHubs och Neons egna sidor den 31 december 2026, om inget annat sägs:

| | Fritt | Används |
|---|---|---|
| GitHub, minuter i privata repon | 2 000 i månaden *(inte läst på nytt)* | omkring 3 per natt, alltså runt 100 |
| GitHub, sparade filer | 500 MB | 30 kopior. Kopian får växa till ungefär **16 MB** |
| Neon, datatid | 100 CU-timmar per projekt | högst 10 minuter per natt, ungefär 1 CU-timme i månaden |
| Neon, trafik ut | 5 GB per projekt | det som läses varje natt. 16 MB per natt blir 0,5 GB |

Körningen skriver hur stor kopian är. En databas med påhittade uppgifter gav 13 kB. Närmar du
dig 16 MB: ändra `retention-days: 30` till ett lägre tal. Utan betalkort hos GitHub blir det
aldrig en räkning, utan kopiorna slutar när gränsen är nådd.
