import { nowIso } from '../core/dates.js';

// Ägare av varje felrad utan personuppgifter (ARKITEKTUR.md, "Etapp 1", "Loggning").
// message, detail, SQL-parametrar, frågedelen, kroppen, huvudena, IP-adressen och
// hela stacken skrivs aldrig, eftersom de kan bära en adress eller ett belopp.
const UNKNOWN_ERROR = 'okänt fel';
const ERROR_NAME_PATTERN = /^[A-Za-z0-9_]{1,50}$/;
const STACK_LINE_PATTERN = /^\s*at .*[\\/]src[\\/](?:server|core)[\\/]([a-z0-9-]+\.js):(\d+):\d+\)?$/;

const PERIOD_MS = 60000;
const MAX_ROWS_PER_PERIOD = 20;
const MAX_SEGMENTS = 8;

// De fasta orden i vägarna i api.js och i STATIC_ROUTES, samt innehållets sidor. Allt annat
// i en sökväg blir *.
const KNOWN_SEGMENTS = Object.freeze([
  '',
  'api', 'auth', 'registrera', 'ny-kod', 'bekrafta', 'glomt-losenord', 'nytt-losenord', 'logga-in', 'logga-ut',
  'mig', 'export', 'radera-kod', 'epost-kod', 'epost', 'logga-ut-alla', 'utskick', 'manad', 'poster', 'oversikt', 'mallar', 'budget', 'rakningar', 'betald', 'sparmal', 'insattning', 'insattningar',
  'rapport', 'csv', 'valutakurser', 'kategorier', 'notiser', 'visad', 'sparvarning', 'avtal', 'anvandning', 'kalender', 'import', 'kategoriforslag', 'avregistrera', 'jobb',
  'partner', 'inbjudan', 'gemensamt', 'listor', 'visa', 'svar', 'recension', 'recensioner', 'nyhetsbrev', 'avsluta',
  'app', 'integritet', 'villkor', 'cookies', 'tillganglighet', 'kontakt', 'vanliga-fragor', 'raknare', 'rakna', 'badda-in', 'artiklar', 'ordlista', 'checklistor',
  'landning.css', 'tema.css', 'style.css', 'app.js', 'ikoner.js', 'raknare.js', 'rakna.js', 'avtal.js', 'kalender.js', 'import.js', 'jamforelse.js', 'partner.js', 'gemensamt.js', 'recension.js', 'nyhetsbrev.js', 'artikel.js', 'raknesida.js', 'rakneregler.js',
  'sw.js', 'app.webmanifest', 'offline.html', 'offline.css',
  'typsnitt', 'plus-jakarta-sans.woff2', 'OFL.txt'
]);

export function safeName(value) {
  return typeof value === 'string' && ERROR_NAME_PATTERN.test(value) ? value : UNKNOWN_ERROR;
}

export function routeLabel(method, pathname) {
  const segments = pathname.split('/').slice(0, MAX_SEGMENTS + 1);
  return `${safeName(method)} ${segments.map((segment) => (KNOWN_SEGMENTS.includes(segment) ? segment : '*')).join('/')}`;
}

export function requestLabel(req) {
  return routeLabel(req?.method, String(req?.url).split('?')[0]);
}

// Stackens första rad har felets message, som kan se ut som en stackrad. Den klipps bort.
function stackLines(error) {
  const { stack, message } = error;
  if (typeof stack !== 'string') {
    return [];
  }
  const header = stack.split('\n', 1)[0];
  const start = typeof message === 'string' ? stack.indexOf(message) : -1;
  return (start === -1 || start > header.length ? stack : stack.slice(start + message.length)).split('\n');
}

function errorPlace(error) {
  const places = stackLines(error).map((line) => STACK_LINE_PATTERN.exec(line)).filter((match) => match !== null);
  const place = places.find((match) => match[1] !== 'db.js') ?? places[0];
  return place === undefined ? null : `${place[1]}:${place[2]}`;
}

export function errorLabel(error) {
  const parts = [safeName(error?.name)];
  const code = error?.cause?.code ?? error?.code;
  if (code !== undefined && code !== null) {
    parts.push(safeName(code));
  }
  const place = error === null || typeof error !== 'object' ? null : errorPlace(error);
  if (place !== null) {
    parts.push(place);
  }
  return parts.join(', ');
}

// Gränsen ligger i minnet, så att den gäller också när databasen är nere.
let periodStart = null;
let written = new Set();
let rowCount = 0;
let heldBack = 0;

function writeRow(text) {
  rowCount += 1;
  console.error(text);
}

export function logError(where, error, { now = nowIso() } = {}) {
  try {
    const time = Date.parse(now);
    if (periodStart === null || time < periodStart || time >= periodStart + PERIOD_MS) {
      const held = heldBack;
      periodStart = time;
      written = new Set();
      rowCount = 0;
      heldBack = 0;
      if (held > 0) {
        writeRow(`Fel: ${held} rader till skrevs inte ut.`);
      }
    }
    const row = `Fel: ${where} (${errorLabel(error)}).`;
    if (written.has(row) || rowCount >= MAX_ROWS_PER_PERIOD) {
      heldBack += 1;
      return;
    }
    written.add(row);
    writeRow(row);
  } catch {
    // Ett fel som inte går att beskriva får inte stoppa svaret.
  }
}
