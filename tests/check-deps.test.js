import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { judgeAudit, runAudit } from '../scripts/check-deps.js';

// ARKITEKTUR.md, "Etapp 1", "Kontrollen av beroenden". Filerna under helpers är
// verkliga utskrifter från npm audit --json --omit=dev; audit-sarbar.json är avkortad.
const TODAY = '2026-12-28';
const CLEAN = { code: 0, lines: ['Inga allvarliga kända sårbarheter i beroendena.'] };
const NO_ANSWER = { code: 0, lines: ['Beroendena kunde inte kontrolleras: npm svarade inte. Bygget fortsätter.'] };
const UNKNOWN = { code: 1, lines: ['Beroendena kunde inte kontrolleras: npm audit gav ett okänt svar.'] };
const NEW_FORMAT = { code: 1, lines: ['npm audit har ett nytt format. Uppdatera scripts/check-deps.js.'] };
const BAD_EXCEPTION = {
  code: 1,
  lines: ['audit-undantag.json har fel form. Varje post ska ha url, reason och until, högst 90 dagar fram.']
};
const URLS = Object.freeze({
  lodashHigh: 'https://github.com/advisories/GHSA-35jh-r3h4-6jhm',
  lodashCritical: 'https://github.com/advisories/GHSA-jf85-cpcp-j695',
  minimist: 'https://github.com/advisories/GHSA-xvch-5gv4-984h'
});

// Hängningsspärren för en startad process, och tidsgränsen som skickas in i provet av den.
const CHILD_START_TIMEOUT_MS = 30000;
const HANGING_NPM_MS = 500;

const read = (name) => fs.readFile(new URL(name, import.meta.url), 'utf8');
const helper = (name) => read(`./helpers/audit-${name}.json`);

function report(vulnerabilities, auditReportVersion = 2) {
  return JSON.stringify({ auditReportVersion, vulnerabilities });
}

function advisory(severity, id = severity) {
  return { name: `paket-${id}`, severity, url: `https://exempel.test/${id}` };
}

function except(url, until = TODAY) {
  return { url, reason: 'Rör inte appen.', until };
}

test('(NA1) inga sårbarheter, nätfel och nådd tidsgräns ger 0', async () => {
  assert.deepEqual(judgeAudit(await helper('ren'), [], TODAY), CLEAN);
  assert.deepEqual(judgeAudit(await helper('natfel'), [], TODAY), NO_ANSWER);
  assert.deepEqual(judgeAudit(null, [], TODAY), NO_ANSWER);
});

// Orden är npm 10:s och npm 11:s egna, hämtade mot en lokal attrapp som svarade så.
test('(NA1) 429 och 5xx räknas som att npm inte svarade', () => {
  for (const message of [
    '503 Service Unavailable - POST https://exempel.test/-/npm/v1/security/advisories/bulk',
    '429 Too Many Requests - POST https://exempel.test/-/npm/v1/security/advisories/bulk - slow down',
    '500 Internal Server Error - POST https://exempel.test/-/npm/v1/security/advisories/bulk - x'
  ]) {
    assert.deepEqual(judgeAudit(JSON.stringify({ message }), [], TODAY), NO_ANSWER, message);
  }
});

test('(NA1) skriptet startat som process ger judgeAudits kod som exitkod', () => {
  const npm = fileURLToPath(new URL('./helpers/npm-attrapp.js', import.meta.url));
  const script = fileURLToPath(new URL('../scripts/check-deps.js', import.meta.url));
  const run = (svar) => {
    const { status, stdout } = spawnSync(process.execPath, [script], {
      encoding: 'utf8', timeout: CHILD_START_TIMEOUT_MS, env: { ...process.env, npm_execpath: npm, NPM_ATTRAPP: svar }
    });
    return { code: status, first: stdout.split('\n')[0] };
  };
  assert.deepEqual(run('sarbar'), { code: 1, first: `lodash: high, ${URLS.lodashHigh}` });
  assert.deepEqual(run('ren'), { code: 0, first: CLEAN.lines[0] });
  assert.deepEqual(run('natfel'), { code: 0, first: NO_ANSWER.lines[0] });
});

test('(NA1) ett npm som aldrig svarar avbryts vid tidsgränsen och ger null', (t) => {
  const { npm_execpath: before } = process.env;
  t.after(() => {
    delete process.env.NPM_ATTRAPP;
    delete process.env.npm_execpath;
    if (before !== undefined) {
      process.env.npm_execpath = before;
    }
  });
  process.env.npm_execpath = fileURLToPath(new URL('./helpers/npm-attrapp.js', import.meta.url));
  process.env.NPM_ATTRAPP = 'hanger';
  assert.equal(runAudit(HANGING_NPM_MS), null);
});

test('(NA1) ENOLOCK, tom utdata och varje annat okänt svar ger 1', async () => {
  for (const text of [
    await helper('enolock'), '', 'npm error', '[]', 'null', '{}', '"request to x failed, reason: y"',
    JSON.stringify({ message: 'Invalid response: request to x failed, reason: y' }),
    JSON.stringify({ message: 5 }), ...[
      '403 Forbidden - POST https://exempel.test/bulk', '404 Not Found - POST https://exempel.test/bulk',
      '428 X - POST https://exempel.test/bulk', '4290 X - POST https://exempel.test/bulk', '503 Service Unavailable',
      'x 503 Service Unavailable - POST https://exempel.test/bulk',
      'invalid json response body at https://exempel.test/bulk reason: Unexpected token'
    ].map((message) => JSON.stringify({ message }))
  ]) {
    assert.deepEqual(judgeAudit(text, [], TODAY), UNKNOWN, text);
  }
});

test('(NA1) varje allvarligt råd ger en rad, också genom ett paket som bara pekar på ett annat', async () => {
  const text = await helper('sarbar');
  const lines = [
    `lodash: high, ${URLS.lodashHigh}`,
    `lodash: critical, ${URLS.lodashCritical}`,
    `minimist: critical, ${URLS.minimist}`
  ];
  assert.deepEqual(judgeAudit(text, [], TODAY), { code: 1, lines });
  assert.deepEqual(judgeAudit(text, [except(URLS.lodashHigh), except(URLS.minimist)], TODAY), { code: 1, lines: [lines[1]] });
  assert.deepEqual(judgeAudit(text, Object.values(URLS).map((url) => except(url)), TODAY), CLEAN);
});

test('(NA1) lägre nivåer stoppar inte, och samma råd genom två paket ger en rad', () => {
  const lower = report({ a: { severity: 'moderate', via: ['info', 'low', 'moderate'].map((severity) => advisory(severity)) } });
  assert.deepEqual(judgeAudit(lower, [], TODAY), CLEAN);
  const high = advisory('high');
  const twice = report({ a: { severity: 'high', via: [high] }, b: { severity: 'high', via: [high, 'a'] } });
  assert.deepEqual(judgeAudit(twice, [], TODAY), { code: 1, lines: ['paket-high: high, https://exempel.test/high'] });
});

test('(NA1) ett nytt format ger 1', () => {
  for (const text of [
    report({}, 3), report({}, '2'), report({}, null), report([]), report(undefined),
    report({ a: null }), report({ a: { severity: 'high' } }), report({ a: { severity: 'allvarlig', via: [] } }),
    report({ a: { severity: 'high', via: ['b'] }, b: { severity: 'high', via: [advisory('low')] } }),
    report({ a: { severity: 'low', via: [5] } }),
    report({ a: { severity: 'high', via: [{ ...advisory('high'), url: undefined }] } }),
    report({ a: { severity: 'low', via: [{ ...advisory('low'), severity: 'allvarlig' }] } })
  ]) {
    assert.deepEqual(judgeAudit(text, [], TODAY), NEW_FORMAT, text);
  }
});

test('(NA1) ett undantag gäller till och med until, högst 90 dagar fram, och fel form ger alltid 1', async () => {
  const text = report({ a: { severity: 'high', via: [advisory('high')] } });
  const { url } = advisory('high');
  const stopped = { code: 1, lines: [`paket-high: high, ${url}`] };
  assert.deepEqual(judgeAudit(text, [except(url, '2026-12-28')], TODAY), CLEAN);
  assert.deepEqual(judgeAudit(text, [except(url, '2026-12-27')], TODAY), stopped);
  assert.deepEqual(judgeAudit(text, [except(url, '2027-03-28')], TODAY), CLEAN);
  assert.deepEqual(judgeAudit(text, [except(url, '2027-03-29')], TODAY), BAD_EXCEPTION);
  const clean = await helper('ren');
  for (const exceptions of [
    null, {}, ['x'], [null], [{ url, reason: 'x' }], [{ ...except(url), extra: 1 }], [{ ...except(url), reason: ' ' }],
    [{ ...except(url), reason: 5 }], [except(url, '2026-02-30')], [except('')], [except(5)], [except(url), {}]
  ]) {
    assert.deepEqual(judgeAudit(clean, exceptions, TODAY), BAD_EXCEPTION, JSON.stringify(exceptions));
    assert.deepEqual(judgeAudit(null, exceptions, TODAY), BAD_EXCEPTION, JSON.stringify(exceptions));
  }
});

test('(NA2) bygget kör kontrollen, och projektet har bara sina två beroenden', async () => {
  const pkg = JSON.parse(await read('../package.json'));
  assert.equal(pkg.scripts['check-deps'], 'node scripts/check-deps.js');
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['@electric-sql/pglite', 'pg']);
  assert.equal(pkg.devDependencies, undefined);
  assert.match(await read('../render.yaml'), /^ {4}buildCommand: npm ci && npm run check-deps\r?$/m);
  assert.deepEqual(JSON.parse(await read('../audit-undantag.json')), []);
});
