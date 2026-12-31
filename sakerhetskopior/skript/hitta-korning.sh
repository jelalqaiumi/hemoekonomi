#!/usr/bin/env bash
# Skriver GitHubs id för körningen med numret KORNING (det efter #), eller för den senaste
# lyckade när KORNING är tomt. Bara körningar som blev klara har en kopia.
set -euo pipefail

stoppa() {
  echo "::error::$1"
  exit 1
}

nummer=${KORNING:-}
nummer=${nummer#\#}
if [[ -n $nummer && ! $nummer =~ ^[0-9]{1,9}$ ]]; then
  stoppa 'Skriv bara körningens nummer, till exempel 12. Lämna rutan tom för den senaste kopian.'
fi
lista=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/daglig-sakerhetskopia.yml/runs?status=success&per_page=100" \
  --jq '.workflow_runs[] | "\(.run_number) \(.id)"') || stoppa 'GitHub svarade inte. Kör igen.'
while read -r antal id; do
  if [[ -n $id && (-z $nummer || $antal == "$nummer") ]]; then
    kvar=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id/artifacts" \
      --jq '.artifacts[] | select(.name == "sakerhetskopia" and .expired == false) | .id') || stoppa 'GitHub svarade inte. Kör igen.'
    [[ -n $kvar ]] || stoppa "Kopian från körning $antal finns inte längre. Kopior sparas i 30 dagar. Välj en nyare körning."
    echo "Kopian från körning $antal används."
    echo "id=$id" >> "$GITHUB_OUTPUT"
    exit 0
  fi
done <<< "$lista"
stoppa 'Det finns ingen lyckad kopia med det numret. Titta i listan under Daglig säkerhetskopia.'
