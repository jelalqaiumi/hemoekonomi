# Gemensamt för skripten. Läses in med source.
#
# Verktygen (psql, pg_dump, pg_restore) körs ur dockerbilden postgres:<version>. Sätt
# KOPIA_PG_BIN till en katalog med verktygen för att köra utan docker.
#
# Ingen utskrift får innehålla adressen, lösenord eller något ur databasen. Därför går allt
# verktygen skriver på stderr till en fil, och bara förklara_fel avgör vad som visas.
set -euo pipefail
export LC_ALL=C.UTF-8
umask 077

arbete=$(mktemp -d)
felfil=$arbete/fel
version=17
provport=${KOPIA_PROV_PORT:-55439}
provserver=
forklarat=

readonly PSQL=(--no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1)
readonly MINSTA_LOSENORD=20

stada() {
  local status=$?
  trap - EXIT
  # Verktygen får inte ligga kvar och läsa när arbetskatalogen tas bort.
  if [[ $provserver == docker ]]; then
    docker rm --force kopia-prov > /dev/null 2>&1 || true
  elif [[ $provserver == lokalt ]]; then
    "$KOPIA_PG_BIN/pg_ctl" stop --pgdata "$arbete/prov" --mode immediate --silent > /dev/null 2>&1 || true
  fi
  rm -rf "$arbete"
  if ((status != 0)) && [[ -z $forklarat ]]; then
    skriv_fel 'Något gick fel, och inget är klart. Kör igen.'
  fi
  exit "$status"
}
trap stada EXIT

skriv_fel() {
  if [[ ${GITHUB_ACTIONS:-} == true ]]; then
    echo "::error::$1"
  else
    echo "Stopp: $1" >&2
  fi
}

stoppa() {
  forklarat=ja
  skriv_fel "$1"
  exit 1
}

# Stoppar med $1 och en orsak ur felfilen. Själva felet visas aldrig: det kan ha servernamnet,
# användaren eller en rad ur databasen.
forklara_fel() {
  local orsak='orsaken är okänd'
  if grep -qiE 'password authentication failed|role .* does not exist' "$felfil"; then
    orsak='användaren eller lösenordet i adressen är fel'
  elif grep -qiE 'quota|exceeded the' "$felfil"; then
    orsak='en gräns hos databasens leverantör är nådd'
  elif grep -qiE 'certificate|SSL' "$felfil"; then
    orsak='den krypterade anslutningen godkändes inte'
  elif grep -qiE 'could not translate|endpoint .* (not|could)|database .* does not exist' "$felfil"; then
    orsak='databasen finns inte på adressen'
  elif grep -qiE 'permission denied|must be owner' "$felfil"; then
    orsak='användaren i adressen får inte göra det'
  elif grep -qiE 'connection|timeout|timed out' "$felfil"; then
    orsak='databasen svarade inte'
  elif grep -qiE 'version mismatch|unsupported version' "$felfil"; then
    orsak='databasens version är äldre än kopians'
  elif grep -qiE 'manifest|pull|docker' "$felfil"; then
    orsak='verktygen gick inte att hämta'
  fi
  stoppa "$1: $orsak."
}

avkoda() {
  [[ $1 != *\\* ]] || return 1
  printf '%b' "${1//%/\\x}"
}

# Delar upp en adress i variablerna adress_*. $2 är hemlighetens namn, för felet.
las_adress() {
  local monster='^postgres(ql)?://([^:@/?#]+):([^:@/?#]+)@([^:@/?#,]+)(:([0-9]+))?/([^@/?#]+)(\?([^#]*))?$'
  [[ -n $1 ]] || stoppa "Hemligheten $2 saknas."
  [[ $1 =~ $monster ]] || stoppa "$2 har fel form. Den ska börja med postgresql:// och kopieras hel ur databasens sida, utan blanksteg eller radbrytning."
  local fraga=${BASH_REMATCH[9]:-}
  adress_port=${BASH_REMATCH[6]:-5432}
  adress_vard=${BASH_REMATCH[4],,}
  local delar=("${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[7]}")
  adress_anvandare=$(avkoda "${delar[0]}") || stoppa "$2 har fel form."
  adress_losenord=$(avkoda "${delar[1]}") || stoppa "$2 har fel form."
  adress_databas=$(avkoda "${delar[2]}") || stoppa "$2 har fel form."
  # pg_dump ska inte gå genom Neons poolade adress.
  if [[ $adress_vard =~ ^([^.]+)-pooler(\..+)$ ]]; then
    adress_vard=${BASH_REMATCH[1]}${BASH_REMATCH[2]}
  fi
  # Bara en databas på den egna datorn får svara utan ett godkänt certifikat.
  adress_ssl=verify-full
  if [[ $adress_vard =~ ^(localhost|127\.0\.0\.1)$ && $fraga != *sslmode=verify-full* ]]; then
    adress_ssl=disable
  fi
}

# Miljövariabler syns inte bland datorns processer, till skillnad från argument.
anslut() {
  las_adress "$1" "$2"
  export PGHOST=$adress_vard PGPORT=$adress_port PGUSER=$adress_anvandare PGPASSWORD=$adress_losenord PGDATABASE=$adress_databas
  export PGSSLMODE=$adress_ssl PGSSLROOTCERT=${KOPIA_CA:-/etc/ssl/certs/ca-certificates.crt} PGCONNECT_TIMEOUT=30 PGCLIENTENCODING=UTF8
}

hamta_verktyg() {
  if [[ -z ${KOPIA_PG_BIN:-} ]]; then
    docker pull --quiet "postgres:$version" > /dev/null 2> "$felfil" || forklara_fel 'Verktygen för databasen saknas'
  fi
}

verktyg() {
  local namn=$1
  shift
  if [[ -n ${KOPIA_PG_BIN:-} ]]; then
    "$KOPIA_PG_BIN/$namn" "$@"
    return
  fi
  docker run --rm --interactive --network host \
    --env PGHOST --env PGPORT --env PGUSER --env PGPASSWORD --env PGDATABASE \
    --env PGSSLMODE --env PGSSLROOTCERT --env PGCONNECT_TIMEOUT --env PGCLIENTENCODING \
    --volume "$PGSSLROOTCERT:$PGSSLROOTCERT:ro" \
    "postgres:$version" "$namn" "$@"
}

fraga() {
  verktyg psql "${PSQL[@]}" --command "$1" 2> "$felfil" | tr -d '\r'
}

# Väljer verktyg av samma version som servern.
valj_version() {
  local nummer
  hamta_verktyg
  nummer=$(fraga 'SHOW server_version_num') || forklara_fel "$1"
  [[ $nummer =~ ^[0-9]{6}$ ]] || stoppa "$1: svaret gick inte att läsa."
  version=$((nummer / 10000))
  hamta_verktyg
}

krav_losenord() {
  [[ -n ${BACKUP_PASSWORD:-} ]] || stoppa 'Hemligheten BACKUP_PASSWORD saknas.'
  [[ $BACKUP_PASSWORD != *[[:cntrl:]]* ]] || stoppa 'BACKUP_PASSWORD har en radbrytning. Lägg in det igen på en rad.'
  ((${#BACKUP_PASSWORD} >= MINSTA_LOSENORD)) || stoppa "BACKUP_PASSWORD är för kort. Det ska ha minst $MINSTA_LOSENORD tecken."
}

# gpg läser lösenordet ur fil 3, så att det aldrig står bland argumenten.
gpg_med_losenord() {
  mkdir -p "$arbete/gpg"
  gpg --homedir "$arbete/gpg" --batch --quiet --yes --no-tty --pinentry-mode loopback --passphrase-fd 3 "$@" \
    3< <(printf '%s' "$BACKUP_PASSWORD")
}

kryptera() {
  gpg_med_losenord --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 --output "$1" 2> "$arbete/fel-gpg"
}

dekryptera() {
  gpg_med_losenord --decrypt "$1" 2> "$arbete/fel-gpg"
}

# Allt eller inget: ett fel mitt i rullar tillbaka hela återställningen.
aterstall_ur() {
  dekryptera "$1" | verktyg pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname "$PGDATABASE" > /dev/null 2> "$felfil"
}

# Allt som inte hör till PostgreSQL självt eller till ett tillägg.
readonly EGNA_TABELLER="FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')"
# Ger en fråga per tabell. Svaret är en rad per tabell: namnet, ett lodstreck och antalet rader.
readonly SQL_RAKNA="SELECT format('SELECT %L, count(*) FROM ONLY %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname) $EGNA_TABELLER AND c.relkind = 'r' ORDER BY (n.nspname || '.' || c.relname) COLLATE \"C\""

rakna_rader() {
  printf '%s \\gexec\n' "$SQL_RAKNA" | verktyg psql "${PSQL[@]}" --file - 2> "$felfil" | tr -d '\r'
}

# Bara summan skrivs ut: antalet tabeller och rader, aldrig något ur dem.
sammanfatta() {
  awk -F '|' '{ rader += $NF } END { printf "%d tabeller och %d rader", NR, rader }' "$1"
}
