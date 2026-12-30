import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';

import { MEMORY_PATH, MIGRATION_STEPS, openDatabase, readRows, write } from '../src/server/db.js';
import {
  MAILING_DELAY_MS,
  MAILING_JOB_PAUSE_MS,
  MAILING_KEY_WARNING,
  areMailingsDelayed,
  createMailingJob,
  isMailingKeyMalformed,
  isMailingOn,
  mailingJobKey,
  matchesJobKey
} from '../src/server/mailing-job.js';
import { allRows, fillEveryTable, newTarget, schema, stepsUpTo, version, withDatabase } from './helpers/migration.js';

// ARKITEKTUR.md, "Paket 5.8", (SU1)-(SU3) och (SU5)-(SU7). Inget test skickar ett mejl:
// utskicket är alltid utbytt. Nycklarna är påhittade.

const KEY = 'Ab_-'.repeat(10) + 'xyz';
const UP_TO_12 = stepsUpTo(12);
const env = (value) => ({ MAILING_JOB_KEY: value });

test('(SU1) steg 12 ger samma schema från version 2 och 11, och data i varje tabell står kvar', async (t) => {
  const target = await newTarget(t);
  const expected = await withDatabase(target, UP_TO_12, schema);
  assert.deepEqual(expected.version, [{ version: 12 }]);
  assert.deepEqual(expected.columns.filter(({ table_name: table }) => table === 'job_runs').map(({ column_name: name }) => name), ['finished_at', 'name']);
  for (const from of [2, 11]) {
    const older = await newTarget(t);
    const before = await withDatabase(older, stepsUpTo(from), from === 11 ? fillEveryTable : async () => ({}));
    await withDatabase(older, UP_TO_12, async (db) => {
      assert.deepEqual(await version(db), [{ version: 12 }]);
      assert.deepEqual(await allRows(db, Object.keys(before)), before);
      assert.deepEqual(await readRows(db, 'SELECT * FROM job_runs'), []);
    });
    assert.deepEqual(await withDatabase(older, UP_TO_12, schema), expected, `från version ${from}`);
  }
});

test('(SU2) nyckeln: 43 till 128 godkända tecken, blanksteg runt den spelar ingen roll', () => {
  assert.equal(KEY.length, 43);
  for (const [value, key] of [
    [KEY, KEY], [` ${KEY}\n`, KEY], ['a'.repeat(128), 'a'.repeat(128)],
    ['a'.repeat(42), null], ['a'.repeat(129), null], [`å${KEY}`, null], [`${KEY}å`, null], [`${KEY.slice(0, 20)}å${KEY.slice(20)}`, null], [`${KEY} ${KEY}`, null]
  ]) {
    assert.deepEqual([mailingJobKey(env(value)), isMailingOn(env(value)), isMailingKeyMalformed(env(value))], [key, key !== null, key === null], value);
  }
  for (const empty of [undefined, '', '  ']) {
    assert.deepEqual([mailingJobKey(env(empty)), isMailingOn(env(empty)), isMailingKeyMalformed(env(empty))], [null, false, false]);
  }
  assert.equal(MAILING_KEY_WARNING, 'Utskicken är avstängda: MAILING_JOB_KEY ska ha 43 till 128 tecken, bara a-z, A-Z, 0-9, - och _.');
});

test('(SU3) huvudet ska vara exakt Bearer och nyckeln, och hasharna jämförs i jämn tid', async () => {
  for (const [header, expected] of [
    [`Bearer ${KEY}`, true],
    [`Bearer ${'b'.repeat(43)}`, false], [`Bearer ${KEY.slice(1)}`, false], [`Bearer ${KEY}x`, false], ['Bearer ', false],
    [`bearer ${KEY}`, false], [`Bearer  ${KEY}`, false], [KEY, false], ['', false], [undefined, false], [[`Bearer ${KEY}`], false]
  ]) {
    assert.equal(matchesJobKey(header, env(KEY)), expected, String(header));
  }
  assert.equal(matchesJobKey(`Bearer ${KEY}`, env(` ${KEY} `)), true);
  for (const [header, value] of [['Bearer ', ''], ['Bearer undefined', undefined], ['Bearer null', undefined], ['Bearer kort', 'kort']]) {
    assert.equal(matchesJobKey(header, env(value)), false, header);
  }
  const source = (await fs.readFile(new URL('../src/server/mailing-job.js', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const start = source.indexOf('export function matchesJobKey(');
  const body = source.slice(start, source.indexOf('\n}\n', start));
  assert.match(body, /return crypto\.timingSafeEqual\(/);
  assert.deepEqual(body.match(/.{0,8}[!=]==.{0,8}/g), ['if (key === null ||', 'ization !== \'string']);
});

const NOW = '2026-12-20T06:17:00.000Z';
const at = (ms) => new Date(Date.parse(NOW) + ms).toISOString();
const COUNTS = Object.freeze({ sent: 2, unknown: 4, refused: 5, failed: 1, skipped: 3, stopped: false });
const FAILED = Object.freeze({ sent: 0, unknown: 0, refused: 0, failed: 1, skipped: 0, stopped: false });
const REFUSED = Object.freeze({ sent: 0, unknown: 0, refused: 1, failed: 0, skipped: 0, stopped: false });
const FULL = Object.freeze({ sent: 0, unknown: 0, refused: 0, failed: 0, skipped: 5, stopped: true });
const UNKNOWN = Object.freeze({ sent: 0, unknown: 3, refused: 0, failed: 0, skipped: 0, stopped: true });
const NOTHING = Object.freeze({ sent: 0, unknown: 0, refused: 0, failed: 0, skipped: 5, stopped: false });

async function open(t) {
  const lines = [];
  t.mock.method(console, 'log', (line) => lines.push(line));
  const db = await openDatabase(MEMORY_PATH, { log: () => undefined });
  t.after(() => db.close());
  return { db, lines, runs: () => readRows(db, 'SELECT * FROM job_runs') };
}

// Utskicket utbytt: outcomes är svaren i tur och ordning, eller fel som kastas.
function fakeRun(...outcomes) {
  const calls = [];
  const run = async (db, args) => {
    calls.push(args);
    const outcome = outcomes[Math.min(calls.length, outcomes.length) - 1];
    if (outcome instanceof Error) {
      throw outcome;
    }
    return outcome;
  };
  return { run, calls };
}

test('(SU5) två samtidiga anrop ger en körning och samma svar, också när den kastar', async (t) => {
  const { db } = await open(t);
  for (const outcome of [COUNTS, new Error('avbrott')]) {
    let finish;
    const gate = new Promise((resolve) => { finish = resolve; });
    let started = 0;
    const job = createMailingJob({
      run: async () => {
        started += 1;
        await gate;
        if (outcome instanceof Error) {
          throw outcome;
        }
        return outcome;
      }
    });
    const both = Promise.allSettled([job(db, { now: NOW }), job(db, { now: at(5000) })]);
    finish();
    const expected = outcome instanceof Error ? { status: 'rejected', reason: outcome } : { status: 'fulfilled', value: 204 };
    assert.deepEqual(await both, [expected, expected]);
    assert.equal(started, 1);
  }
});

test('(SU5) inom tio minuter efter 204 och 502 ges samma svar utan ny körning', async (t) => {
  const { db } = await open(t);
  assert.equal(MAILING_JOB_PAUSE_MS, 600000);
  for (const [outcome, status] of [[COUNTS, 204], [NOTHING, 204], [REFUSED, 204], [{ ...COUNTS, stopped: true }, 204], [FULL, 502], [FAILED, 502], [UNKNOWN, 502], [{ ...NOTHING, unknown: 1 }, 502]]) {
    const { run, calls } = fakeRun(outcome);
    const job = createMailingJob({ run });
    for (const [ms, runs] of [[0, 1], [0, 1], [599999, 1], [600000, 2], [600001 + 599998, 2]]) {
      assert.equal(await job(db, { now: at(ms) }), status);
      assert.equal(calls.length, runs, `${status} efter ${ms} ms`);
    }
  }
});

test('(SU5) en körning som kastade minns inte, och en klocka som ställs tillbaka stoppar inte jobbet', async (t) => {
  const { db, runs } = await open(t);
  const { run, calls } = fakeRun(new Error('avbrott'), COUNTS);
  const job = createMailingJob({ run });
  await assert.rejects(() => job(db, { now: NOW }), { message: 'avbrott' });
  assert.deepEqual(await runs(), []);
  assert.equal(await job(db, { now: NOW }), 204);
  assert.equal(calls.length, 2);
  assert.equal(await job(db, { now: at(-5) }), 204);
  assert.equal(calls.length, 2, 'ett anrop med en lite äldre tidpunkt gav en ny körning');
  assert.equal(await job(db, { now: at(-600000) }), 204);
  assert.equal(calls.length, 3);
});

test('(SU6) dagen är Sveriges dag, och raden på stdout har bara antalen', async (t) => {
  const { db, lines } = await open(t);
  for (const [now, today] of [
    ['2027-07-01T21:30:00.000Z', '2027-07-01'], ['2027-07-01T22:30:00.000Z', '2027-07-02'],
    ['2026-12-30T22:30:00.000Z', '2026-12-30'], ['2026-12-30T23:30:00.000Z', '2026-12-31']
  ]) {
    const { run, calls } = fakeRun(COUNTS);
    await createMailingJob({ run })(db, { now });
    assert.deepEqual(calls, [{ today, now }]);
  }
  lines.length = 0;
  await createMailingJob(fakeRun(COUNTS))(db, { now: NOW });
  await createMailingJob(fakeRun({ ...COUNTS, stopped: true }))(db, { now: NOW });
  assert.deepEqual(lines, [
    'Utskick: 2 skickade, 4 okända, 5 nekade, 1 misslyckade, 3 hoppades över.',
    'Utskick: 2 skickade, 4 okända, 5 nekade, 1 misslyckade, 3 hoppades över. Körningen stannade: ett tak nåddes eller mejltjänsten svarade inte som den ska. Resten tas vid nästa körning.'
  ]);
});

test('(SU7) utskicken står still utan en färdig körning på tre dygn, och 502 och kast räknas inte', async (t) => {
  const { db, runs } = await open(t);
  assert.equal(MAILING_DELAY_MS, 3 * 24 * 60 * 60 * 1000);
  assert.equal(await areMailingsDelayed(db, { now: NOW }), true);
  await write(db, "INSERT INTO job_runs (name, finished_at) VALUES ('annat', ?)", [NOW]);
  assert.equal(await areMailingsDelayed(db, { now: NOW }), true);
  await write(db, 'DELETE FROM job_runs');

  await createMailingJob(fakeRun(FAILED))(db, { now: NOW });
  await createMailingJob(fakeRun(UNKNOWN))(db, { now: NOW });
  await createMailingJob(fakeRun(FULL))(db, { now: NOW });
  await assert.rejects(() => createMailingJob(fakeRun(new Error('avbrott')))(db, { now: NOW }));
  assert.deepEqual(await runs(), []);

  await createMailingJob(fakeRun(COUNTS))(db, { now: at(-1000) });
  await createMailingJob(fakeRun(REFUSED))(db, { now: NOW });
  assert.deepEqual(await runs(), [{ name: 'mailings', finished_at: NOW }]);
  await createMailingJob(fakeRun(FAILED))(db, { now: at(1000) });
  assert.deepEqual(await runs(), [{ name: 'mailings', finished_at: NOW }]);
  for (const [ms, expected] of [[0, false], [MAILING_DELAY_MS, false], [MAILING_DELAY_MS + 1, true]]) {
    assert.equal(await areMailingsDelayed(db, { now: at(ms) }), expected, `${ms} ms`);
  }
});
