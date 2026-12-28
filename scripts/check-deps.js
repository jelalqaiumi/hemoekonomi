import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { daysBetween, isValidIsoDate, todayIso } from '../src/core/dates.js';
import { isPlainObject } from '../src/core/entry.js';

// Stoppar bygget när ett beroende har en allvarlig känd sårbarhet (ARKITEKTUR.md,
// "Etapp 1", "Kontrollen av beroenden"). npm audits exitkod används inte, eftersom
// ett nätfel också ger 1.
const AUDIT_TIMEOUT_MS = 60000;
const MAX_OUTPUT_BYTES = 50000000;
const EXCEPTION_MAX_DAYS = 90;
const EXCEPTION_FIELDS = 'reason,until,url';
const SEVERITIES = Object.freeze(['info', 'low', 'moderate', 'high', 'critical']);
const STOPPING = Object.freeze(['high', 'critical']);
// npm fick inget svar, eller ett svar om att tjänsten inte kan svara just nu (429 och 5xx).
const NO_ANSWER = /^(?:request to \S+ failed, reason: |(?:429|5\d\d) .*- POST https?:\/\/)/;

const MESSAGES = Object.freeze({
  clean: 'Inga allvarliga kända sårbarheter i beroendena.',
  noAnswer: 'Beroendena kunde inte kontrolleras: npm svarade inte. Bygget fortsätter.',
  unknownAnswer: 'Beroendena kunde inte kontrolleras: npm audit gav ett okänt svar.',
  newFormat: 'npm audit har ett nytt format. Uppdatera scripts/check-deps.js.',
  invalidException: 'audit-undantag.json har fel form. Varje post ska ha url, reason och until, högst 90 dagar fram.'
});

function outcome(code, ...lines) {
  return { code, lines };
}

function parseOrNull(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isException(value, today) {
  return isPlainObject(value)
    && Object.keys(value).sort().join() === EXCEPTION_FIELDS
    && typeof value.url === 'string' && value.url.startsWith('https://')
    && typeof value.reason === 'string' && value.reason.trim() !== ''
    && isValidIsoDate(value.until)
    && daysBetween(today, value.until) <= EXCEPTION_MAX_DAYS;
}

function isAdvisory(value) {
  return isPlainObject(value) && typeof value.name === 'string' && typeof value.url === 'string' && SEVERITIES.includes(value.severity);
}

// Råden en gång per url, eller null när svaret inte har den kända formen.
function readAdvisories(vulnerabilities) {
  if (!isPlainObject(vulnerabilities)) {
    return null;
  }
  const packages = Object.values(vulnerabilities);
  const byUrl = new Map();
  for (const entry of packages) {
    if (!isPlainObject(entry) || !SEVERITIES.includes(entry.severity) || !Array.isArray(entry.via)) {
      return null;
    }
    for (const via of entry.via) {
      // En sträng är namnet på ett annat paket i listan, och rådet räknas där.
      if (typeof via === 'string') {
        continue;
      }
      if (!isAdvisory(via)) {
        return null;
      }
      byUrl.set(via.url, via);
    }
  }
  const advisories = [...byUrl.values()];
  const isStopping = ({ severity }) => STOPPING.includes(severity);
  return packages.some(isStopping) && !advisories.some(isStopping) ? null : advisories;
}

// text är npm audits utdata, eller null när tidsgränsen nåddes.
export function judgeAudit(text, exceptions, today) {
  if (!Array.isArray(exceptions) || !exceptions.every((exception) => isException(exception, today))) {
    return outcome(1, MESSAGES.invalidException);
  }
  if (text === null) {
    return outcome(0, MESSAGES.noAnswer);
  }
  const report = parseOrNull(text);
  if (!isPlainObject(report)) {
    return outcome(1, MESSAGES.unknownAnswer);
  }
  if (!Object.hasOwn(report, 'auditReportVersion')) {
    return typeof report.message === 'string' && NO_ANSWER.test(report.message)
      ? outcome(0, MESSAGES.noAnswer)
      : outcome(1, MESSAGES.unknownAnswer);
  }
  const advisories = report.auditReportVersion === 2 ? readAdvisories(report.vulnerabilities) : null;
  if (advisories === null) {
    return outcome(1, MESSAGES.newFormat);
  }
  const excepted = new Set(exceptions.filter(({ until }) => until >= today).map(({ url }) => url));
  const stopping = advisories.filter(({ severity, url }) => STOPPING.includes(severity) && !excepted.has(url));
  return stopping.length > 0
    ? outcome(1, ...stopping.map(({ name, severity, url }) => `${name}: ${severity}, ${url}`))
    : outcome(0, MESSAGES.clean);
}

// null när tidsgränsen nåddes.
export function runAudit(timeout = AUDIT_TIMEOUT_MS) {
  const result = spawnSync(process.execPath, [String(process.env.npm_execpath), 'audit', '--json', '--omit=dev'], {
    encoding: 'utf8',
    timeout,
    maxBuffer: MAX_OUTPUT_BYTES
  });
  return result.error?.code === 'ETIMEDOUT' ? null : String(result.stdout);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const exceptions = parseOrNull(fs.readFileSync(new URL('../audit-undantag.json', import.meta.url), 'utf8'));
  const { code, lines } = judgeAudit(runAudit(), exceptions, todayIso());
  for (const line of lines) {
    console.log(line);
  }
  process.exitCode = code;
}
