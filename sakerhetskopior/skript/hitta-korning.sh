#!/usr/bin/env bash
# Skriver GitHubs id för körningen med numret KORNING (det efter #), eller för den senaste
# lyckade när KORNING är tomt. Bara körningar som blev klara har en kopia.
set -euo pipefail

nummer=${KORNING:-}
nummer=${nummer#\#}
if [[ -n $nummer && ! $nummer =~ ^[0-9]{1,9}$ ]]; then
  echo '::error::Skriv bara körningens nummer, till exempel 12. Lämna rutan tom för den senaste kopian.'
  exit 1
fi
lista=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/daglig-sakerhetskopia.yml/runs?status=success&per_page=100" \
  --jq '.workflow_runs[] | "\(.run_number) \(.id)"')
while read -r antal id; do
  if [[ -n $id && (-z $nummer || $antal == "$nummer") ]]; then
    echo "Kopian från körning $antal används."
    echo "id=$id" >> "$GITHUB_OUTPUT"
    exit 0
  fi
done <<< "$lista"
echo '::error::Det finns ingen lyckad kopia med det numret. Titta i listan under Daglig säkerhetskopia.'
exit 1
