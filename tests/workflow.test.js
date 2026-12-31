import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

const read = async (file) => (await fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');

// ARKITEKTUR.md, "Paket 5.8", "Arbetsflödet, ordagrant".
const WORKFLOW = `name: Dagens utskick

on:
  schedule:
    - cron: '17 6 * * *'
  workflow_dispatch:

permissions: {}

concurrency:
  group: utskick

jobs:
  utskick:
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - name: Starta dagens utskick
        env:
          MAILING_JOB_KEY: \${{ secrets.MAILING_JOB_KEY }}
        run: |
          if [ -z "$MAILING_JOB_KEY" ]; then
            echo "Nyckeln är inte inlagd. Inget skickas."
            exit 0
          fi
          curl --silent --show-error --fail --output /dev/null --max-time 60 \\
            --retry 10 --retry-delay 15 --retry-all-errors \\
            https://hemochekonomi.se/healthz
          status=$(curl --silent --output /dev/null --write-out '%{http_code}' \\
            --max-time 100 --retry 3 --retry-delay 30 \\
            --request POST --header "Authorization: Bearer $MAILING_JOB_KEY" \\
            https://hemochekonomi.se/api/jobb/utskick || true)
          echo "Servern svarade $status."
          [ "$status" = "204" ]
`;

test('(SU10) arbetsflödet är det i ARKITEKTUR.md, och bara det finns', async () => {
  assert.equal(await read('.github/workflows/utskick.yml'), WORKFLOW);
  assert.deepEqual(await fs.readdir(new URL('../.github/workflows/', import.meta.url)), ['utskick.yml']);
  for (const forbidden of ['uses:', 'pull_request', 'set -x', 'push:']) {
    assert.equal(WORKFLOW.includes(forbidden), false, forbidden);
  }
  // Skalets utskrifter nämner aldrig nyckeln.
  for (const line of WORKFLOW.split('\n').filter((row) => row.includes('echo'))) {
    assert.equal(line.includes('MAILING_JOB_KEY'), false, line);
  }
});

test('(SU10) vägen och nyckelns namn är serverns, och nyckeln har inget värde i projektets filer', async () => {
  const api = await read('src/server/api.js');
  const path = /const MAILING_JOB_PATH = '([^']+)';/.exec(api)[1];
  assert.equal(WORKFLOW.includes(`https://hemochekonomi.se${path} `), true, path);
  assert.equal((await read('src/server/mailing-job.js')).includes('env.MAILING_JOB_KEY'), true);
  assert.equal((await read('render.yaml')).includes('      - key: MAILING_JOB_KEY\n        sync: false\n'), true);
  assert.equal((await read('.env.example')).split('\n').includes('MAILING_JOB_KEY='), true);
});

// ARKITEKTUR.md, "Recensioner", "Ägaren".
test('adressen till den som godkänner recensioner har ett namn men inget värde i projektets filer', async () => {
  assert.equal((await read('src/server/reviews.js')).includes('env.REVIEW_OWNER_EMAIL'), true);
  assert.equal((await read('render.yaml')).includes('      - key: REVIEW_OWNER_EMAIL\n        sync: false\n'), true);
  assert.equal((await read('.env.example')).split('\n').includes('REVIEW_OWNER_EMAIL='), true);
});
