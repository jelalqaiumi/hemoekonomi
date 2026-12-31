#!/usr/bin/env bash
# Återställer en krypterad kopia till en ny, tom databas.
#   RESTORE_DATABASE_URL, DATABASE_URL, BACKUP_PASSWORD, och filens namn som argument.
# Skriver aldrig i en databas som har något i sig, och aldrig i den som DATABASE_URL pekar på.
source "$(dirname "${BASH_SOURCE[0]}")/gemensamt.sh"

fil=${1:?Ange filens namn.}

# Det som kan ha tagits tillbaka eller förbrukats efter kopian får inte gälla igen. Tabellerna
# är genomgångna i ARKITEKTUR.md. En äldre kopia kan sakna några av dem.
readonly SQL_NOLLSTALL="
DO \$\$
DECLARE
  sats text[];
  satser text[] := ARRAY[
    ['sessions', 'DELETE FROM sessions'],
    ['password_resets', 'DELETE FROM password_resets'],
    ['login_codes', 'DELETE FROM login_codes'],
    ['account_codes', 'DELETE FROM account_codes'],
    ['partner_invites', 'DELETE FROM partner_invites'],
    ['partner_links', 'UPDATE partner_links SET shares = 0'],
    ['mail_settings', 'UPDATE mail_settings SET reminders = 0, monthly_report = 0'],
    ['newsletter_subscribers', 'DELETE FROM newsletter_subscribers'],
    ['reviews', 'UPDATE reviews SET status = ''waiting'', decided_at = NULL WHERE status = ''approved''']
  ];
BEGIN
  FOREACH sats SLICE 1 IN ARRAY satser LOOP
    IF to_regclass('public.' || sats[1]) IS NOT NULL THEN
      EXECUTE sats[2];
    END IF;
  END LOOP;
END
\$\$"

krav_losenord
las_adress "${DATABASE_URL:-}" DATABASE_URL
appens=$adress_vard/$adress_databas
anslut "${RESTORE_DATABASE_URL:-}" RESTORE_DATABASE_URL
[[ $adress_vard/$adress_databas != "$appens" ]] || stoppa 'RESTORE_DATABASE_URL är samma databas som appen använder. Skapa en ny, tom databas. Inget är ändrat.'

[[ -f $fil ]] || stoppa 'Filen med kopian saknas.'
# Hela filen läses innan databasen rörs: gpg upptäcker en skadad fil först i slutet.
if ! dekryptera "$fil" > /dev/null; then
  if grep -qi 'bad session key' "$arbete/fel-gpg"; then
    stoppa 'BACKUP_PASSWORD är inte lösenordet som kopian gjordes med. Inget är ändrat.'
  fi
  stoppa 'Kopian är skadad, eller så är lösenordet fel. Inget är ändrat. Prova en annan kopia.'
fi

valj_version 'Den nya databasen gick inte att öppna'
antal=$(fraga "SELECT count(*) $EGNA_TABELLER") || forklara_fel 'Den nya databasen gick inte att läsa'
[[ $antal == 0 ]] || stoppa 'Databasen i RESTORE_DATABASE_URL är inte tom. Skapa en ny, tom databas utan Neon Auth. Inget är ändrat.'

aterstall_ur "$fil" || forklara_fel 'Återställningen avbröts, och den nya databasen är fortfarande tom'
rakna_rader > "$arbete/efter" || forklara_fel 'Använd inte den nya databasen: raderna gick inte att räkna, och gamla inloggningar och samtycken är inte nollställda. Skapa en ny och kör igen'
# Efter räkningen, så att kvittot går att jämföra med kopians.
fraga "$SQL_NOLLSTALL" > /dev/null || forklara_fel 'Använd inte den nya databasen: gamla inloggningar och samtycken gick inte att nollställa. Skapa en ny och kör igen'
echo "Kopian är återställd: $(sammanfatta "$arbete/efter"). Alla är utloggade. Delning, mejl och nyhetsbrev är avslagna, och ingen recension är godkänd."
