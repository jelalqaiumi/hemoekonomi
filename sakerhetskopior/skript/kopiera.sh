#!/usr/bin/env bash
# Kopierar databasen till en krypterad fil och provar att den går att återställa.
#   DATABASE_URL, BACKUP_PASSWORD, och filens namn som argument.
# Klartexten finns aldrig på disk: pg_dump skriver rakt in i gpg.
source "$(dirname "${BASH_SOURCE[0]}")/gemensamt.sh"

fil=${1:?Ange filens namn.}

starta_provserver() {
  local losenord
  losenord=$(openssl rand -hex 16)
  if [[ -n ${KOPIA_PG_BIN:-} ]]; then
    printf '%s' "$losenord" > "$arbete/prov-losenord"
    "$KOPIA_PG_BIN/initdb" --pgdata "$arbete/prov" --username postgres --auth scram-sha-256 --pwfile "$arbete/prov-losenord" \
      --encoding UTF8 --locale C > /dev/null 2> "$felfil" || return 1
    provserver=lokalt
    "$KOPIA_PG_BIN/pg_ctl" start --pgdata "$arbete/prov" --silent --log "$arbete/prov-logg" \
      --options "-p $provport -c listen_addresses=127.0.0.1" > /dev/null 2> "$felfil" || return 1
  else
    provserver=docker
    POSTGRES_PASSWORD=$losenord docker run --detach --rm --name kopia-prov --network host --env POSTGRES_PASSWORD \
      "postgres:$version" -c "port=$provport" -c listen_addresses=127.0.0.1 > /dev/null 2> "$felfil" || return 1
  fi
  anslut "postgresql://postgres:$losenord@127.0.0.1:$provport/postgres" PROV
  local forsok
  for ((forsok = 0; forsok < 60; forsok += 1)); do
    if fraga 'SELECT 1' > /dev/null; then
      return
    fi
    sleep 1
  done
  return 1
}

krav_losenord
anslut "${DATABASE_URL:-}" DATABASE_URL
valj_version 'Databasen gick inte att öppna'

# Raderna räknas i samma ögonblicksbild som pg_dump läser, så att talen är exakt kopians
# också när någon använder appen under tiden. Transaktionen hålls öppen tills kopian är klar.
coproc LAS { verktyg psql "${PSQL[@]}" --file - 2> "$arbete/fel-las"; }
las_in=${LAS[1]}
las_ut=${LAS[0]}
printf '%s\n' 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' 'SELECT pg_export_snapshot();' "$SQL_RAKNA \\gexec" '\echo SLUT' >&"$las_in"
ogonblick=
: > "$arbete/fore"
rad=
while IFS= read -r -t 300 rad <&"$las_ut"; do
  rad=${rad%$'\r'}
  [[ $rad != SLUT ]] || break
  if [[ -z $ogonblick ]]; then
    ogonblick=$rad
  else
    printf '%s\n' "$rad" >> "$arbete/fore"
  fi
done
[[ $rad == SLUT && $ogonblick =~ ^[0-9A-F-]+$ ]] || stoppa 'Databasen gick inte att läsa.'
[[ -s $arbete/fore ]] || stoppa 'Databasen har inga tabeller. Kontrollera att DATABASE_URL är appens databas.'

rm -f "$fil"
if ! verktyg pg_dump --format custom --no-owner --no-privileges --snapshot "$ogonblick" 2> "$felfil" | kryptera "$arbete/kopia"; then
  forklara_fel 'Kopian blev inte klar'
fi
printf '%s\n' 'COMMIT;' '\q' >&"$las_in"

starta_provserver || stoppa 'Provet av kopian gick inte att starta.'
aterstall_ur "$arbete/kopia" || forklara_fel 'Kopian gick inte att återställa, och den sparas inte'
rakna_rader > "$arbete/efter" || forklara_fel 'Kopian gick inte att prova, och den sparas inte'
cmp --silent "$arbete/fore" "$arbete/efter" || stoppa 'Kopian har inte samma antal rader som databasen, och den sparas inte.'

mv "$arbete/kopia" "$fil"
echo "Kopian är klar och provad: $(sammanfatta "$arbete/efter"), $(($(wc -c < "$fil") / 1024 + 1)) kB."
