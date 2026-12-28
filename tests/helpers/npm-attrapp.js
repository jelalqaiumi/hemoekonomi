// Står i stället för npm i tests/check-deps.test.js. Skriver en av utskrifterna i
// den här katalogen, eller ingenting alls och avslutas inte (hanger).
import fs from 'node:fs';

const svar = process.env.NPM_ATTRAPP;
if (process.argv.slice(2).join(' ') === 'audit --json --omit=dev') {
  if (svar === 'hanger') {
    setInterval(() => undefined, 1000);
  } else {
    process.stdout.write(fs.readFileSync(new URL(`./audit-${svar}.json`, import.meta.url)));
    process.exitCode = 1;
  }
}
