#!/usr/bin/env bash
# Återställer en krypterad kopia till en ny, tom databas.
#   RESTORE_DATABASE_URL, DATABASE_URL, BACKUP_PASSWORD, och filens namn som argument.
# Skriver aldrig i en databas som har något i sig, och aldrig i den som DATABASE_URL pekar på.
source "$(dirname "${BASH_SOURCE[0]}")/gemensamt.sh"

fil=${1:?Ange filens namn.}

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
[[ $antal == 0 ]] || stoppa 'Databasen i RESTORE_DATABASE_URL är inte tom. Skapa en ny, tom databas. Inget är ändrat.'

aterstall_ur "$fil" || forklara_fel 'Återställningen avbröts, och den nya databasen är fortfarande tom'
rakna_rader > "$arbete/efter" || forklara_fel 'Kopian är återställd men gick inte att räkna'
# En inloggning som avslutats efter kopian skulle annars gälla igen.
fraga "DELETE FROM sessions" > /dev/null || forklara_fel 'Kopian är återställd, men de gamla inloggningarna gick inte att ta bort'
echo "Kopian är återställd: $(sammanfatta "$arbete/efter"). Alla är utloggade och får logga in igen."
