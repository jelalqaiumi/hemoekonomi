import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { openDatabase, readRows, write } from '../src/server/db.js';
import { NOW, allRows, columnsByTable, fillEveryTable, insert, user } from './helpers/migration.js';

// ARKITEKTUR.md, "Dagliga säkerhetskopior", (SK1)-(SK5). Verktygen är utbytta mot små
// skript, och adresserna och lösenorden är påhittade.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const DAILY = read('sakerhetskopior/workflows/daglig-sakerhetskopia.yml');
const RESTORE = read('sakerhetskopior/workflows/aterstall-till-tom-databas.yml');
const count = (text, part) => text.split(part).length - 1;

test('(SK1) inget arbetsflöde i det öppna repot rör databasen eller kopiorna', () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, '.github/workflows')), ['utskick.yml']);
  assert.doesNotMatch(read('.github/workflows/utskick.yml'), /DATABASE_URL|BACKUP_PASSWORD|pg_dump|artifact/i);
  assert.equal(fs.existsSync(path.join(ROOT, 'sakerhetskopior/.github')), false);
});

test('(SK1) den dagliga kopian: utlösare, behörigheter, 30 dagar och bara den krypterade filen', () => {
  assert.match(DAILY, /^on:\n {2}schedule:\n {4}- cron: '(?!0 )\d+ \d+ \* \* \*'\n {2}workflow_dispatch:\n\npermissions: \{\}\n\nconcurrency:\n/m);
  assert.match(DAILY, /\n {4}timeout-minutes: 20\n {4}permissions:\n {6}contents: read\n {4}defaults:/);
  const upload = DAILY.slice(DAILY.indexOf('uses: actions/upload-artifact@'));
  assert.equal(upload.slice(upload.indexOf('\n')), `
        with:
          name: sakerhetskopia
          path: sakerhetskopia.dump.gpg
          retention-days: 30
          if-no-files-found: error
          compression-level: 0
`);
  assert.equal(count(DAILY, 'run: bash skript/kopiera.sh sakerhetskopia.dump.gpg\n'), 1);
});

test('(SK1) återställningen startas bara för hand, läser kopian från körningen och skriver inget hos GitHub', () => {
  assert.match(RESTORE, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}korning:\n/m);
  assert.match(RESTORE, /\npermissions: \{\}\n\nconcurrency:\n/);
  assert.match(RESTORE, /\n {4}permissions:\n {6}actions: read\n {6}contents: read\n {4}defaults:/);
  assert.match(RESTORE, /run-id: \$\{\{ steps\.kopia\.outputs\.id \}\}/);
  assert.equal(count(RESTORE, 'run: bash skript/aterstall.sh sakerhetskopia.dump.gpg\n'), 1);
});

test('(SK1) båda: låsta actions, inga hemligheter utom i sista skriptet och ingen inmatning i skalet', () => {
  for (const [name, text, action, secrets] of [
    ['kopia', DAILY, 'upload', ['DATABASE_URL', 'BACKUP_PASSWORD']],
    ['återställning', RESTORE, 'download', ['DATABASE_URL', 'RESTORE_DATABASE_URL', 'BACKUP_PASSWORD']]
  ]) {
    const uses = [...text.matchAll(/uses: (.+)/g)].map(([, value]) => value);
    assert.equal(uses.length, 1, name);
    assert.match(uses[0], new RegExp(`^actions/${action}-artifact@[0-9a-f]{40} # v\\d+\\.\\d+\\.\\d+$`), name);
    assert.deepEqual([...text.matchAll(/secrets\.(\w+)/g)].map(([, value]) => value), secrets, name);
    const step = text.split('      - name: ').filter((part) => part.includes('secrets.'));
    assert.equal(step.length, 1, name);
    assert.match(step[0], /run: bash skript\/(kopiera|aterstall)\.sh /);
    assert.doesNotMatch(text, /pull_request|push:|write|set -x|continue-on-error/, name);
    // Ett värde i ${{ }} direkt i skalet kan köra kod. Det ska gå genom env.
    for (const [, body] of text.matchAll(/\n {8}run: (?:\|\n((?: {10}.*\n)+)|.*\n)/g)) {
      assert.doesNotMatch(body ?? '', /\$\{\{/, name);
    }
    assert.doesNotMatch(text, /run: .*\$\{\{/, name);
  }
});

test('(SK1) README för kopiorna räknar upp varje fil', () => {
  const guide = read('sakerhetskopior/README.md');
  for (const file of fs.readdirSync(path.join(ROOT, 'sakerhetskopior/skript'))) {
    assert.ok(guide.includes(`| \`skript/${file}\` | \`skript/${file}\` |`), file);
  }
  for (const file of fs.readdirSync(path.join(ROOT, 'sakerhetskopior/workflows'))) {
    assert.ok(guide.includes(`| \`workflows/${file}\` | \`.github/workflows/${file}\` |`), file);
  }
});

// ---------------------------------------------------------------------------
// Skripten
// ---------------------------------------------------------------------------

const SCRIPT_TIMEOUT_MS = 60000;

// På Windows är bash i PATH ofta WSL:s. Den som följer med Git ligger bredvid git.
function findBash() {
  try {
    if (process.platform !== 'win32') {
      execFileSync('bash', ['--version'], { stdio: 'ignore', timeout: SCRIPT_TIMEOUT_MS });
      return 'bash';
    }
    const git = execFileSync('git', ['--exec-path'], { encoding: 'utf8', timeout: SCRIPT_TIMEOUT_MS }).trim();
    const bash = path.join(git, '../../../bin/bash.exe');
    return fs.existsSync(bash) ? bash : null;
  } catch {
    return null;
  }
}
const BASH = findBash();
const skip = BASH === null ? 'bash saknas' : false;

const PASSWORD = 'kopiornas-hemliga-lösenord';
const APP = 'postgresql://agaren:databas%2Fhemlis@ep-lugn-1-pooler.eu-central-1.aws.neon.tech/appen?sslmode=require';
const FRESH = 'postgresql://agaren:databas%2Fhemlis@ep-ny-2.eu-central-1.aws.neon.tech/appen?sslmode=require';
const SECRETS = [PASSWORD, 'hemlis', 'agaren', 'neon.tech', 'ep-lugn', 'ep-ny', 'anna@example.se'];
const LEAK = 'connection to server at "ep-lugn-1.neon.tech" failed for user "agaren": anna@example.se';

// Varje attrapp skriver namnet, argumenten och anslutningen i loggen. FEL väljer vem som misslyckas.
const FAKES = {
  psql: `case "$*" in
  *server_version_num*) echo 170008;;
  *'SELECT 1'*) echo 1;;
  *'DELETE FROM sessions'*) [[ \${FEL:-} != nollstall ]] || exit 1;;
  *'SELECT count(*)'*) echo "$EGET";;
  *'--file -'*)
    [[ \${FEL:-} != rakna ]] || exit 1
    while IFS= read -r rad; do
      case $rad in
        *pg_export_snapshot*) echo 00000003-1; export BILD=ja;;
        *'\\gexec'*) if [[ \${BILD:-} ]]; then printf '%b' "$FORE"; else printf '%b' "$EFTER"; fi;;
        '\\echo SLUT') echo SLUT;;
        COMMIT*) echo 'psql COMMIT' >> "$LOGG";;
      esac
    done;;
esac`,
  pg_dump: 'echo KLARTEXT',
  pg_restore: 'echo "läste $(cat)" >> "$LOGG"',
  initdb: ':',
  pg_ctl: ':',
  gpg: `hemligt=$(cat <&3); echo "lösenord \${#hemligt}" >> "$LOGG"
ut=; for a in "$@"; do [[ \${last:-} != --output ]] || ut=$a; last=$a; done
if [[ $* == *--symmetric* ]]; then { echo "LÅST"; cat; } > "$ut"; else [[ $(head -n 1 "$last") == LÅST ]] || exit 2; tail -n +2 "$last"; fi`,
  gh: `case "$*" in
  */artifacts*) [[ \${FEL:-} != artifacts ]] || exit 1; echo "\${KVAR-7}";;
  *) printf '%b' "$KORNINGAR";;
esac`
};

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kopior-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const slash = dir.replaceAll('\\', '/');
  fs.mkdirSync(path.join(dir, 'bin'));
  for (const [name, body] of Object.entries(FAKES)) {
    fs.writeFileSync(path.join(dir, 'bin', name), `#!/usr/bin/env bash
echo "${name} $(tr -s ' \\n' ' ' <<< "$*")[$PGHOST $PGSSLMODE]" >> "$LOGG"
if [[ \${FEL:-} == ${name} ]]; then echo '${LEAK}' >&2; exit 1; fi
${body}
`, { mode: 0o755 });
  }
  const run = (script, args, env = {}) => {
    fs.writeFileSync(path.join(dir, 'logg'), '');
    const { status, stdout, stderr } = spawnSync(BASH, ['-c', 'PATH="$(cd "$KOPIA_PG_BIN" && pwd):$PATH" exec bash "$0" "$@"', `${ROOT.replaceAll('\\', '/')}/sakerhetskopior/skript/${script}`, ...args], {
      cwd: dir, encoding: 'utf8', timeout: SCRIPT_TIMEOUT_MS,
      env: {
        ...process.env, KOPIA_PG_BIN: `${slash}/bin`, LOGG: `${slash}/logg`, GITHUB_ACTIONS: '', PGHOST: '', PGSSLMODE: '',
        DATABASE_URL: APP, RESTORE_DATABASE_URL: FRESH, BACKUP_PASSWORD: PASSWORD, EGET: '0',
        FORE: 'public.goals|2\\npublic.users|3\\n', EFTER: 'public.goals|2\\npublic.users|3\\n', ...env
      }
    });
    const log = fs.readFileSync(path.join(dir, 'logg'), 'utf8').trim().split('\n').filter(Boolean);
    // (SK4) gäller varje körning i filen.
    for (const secret of SECRETS) {
      assert.equal((stdout + stderr).includes(secret), false, `${secret} i utskriften: ${stdout}${stderr}`);
      if (!['neon.tech', 'ep-lugn', 'ep-ny'].includes(secret)) {
        assert.equal(log.join('\n').includes(secret), false, `${secret} bland argumenten`);
      }
    }
    return { status, out: (stdout + stderr).trim(), log, tools: log.map((line) => line.split(' ')[0]) };
  };
  return { dir, run, exists: (name) => fs.existsSync(path.join(dir, name)), save: (name, text) => fs.writeFileSync(path.join(dir, name), text) };
}

test('(SK2) kopian läses utan pooler, i samma ögonblicksbild som räkningen, provas och sparas krypterad', { skip }, (t) => {
  const { dir, run } = setup(t);
  const { status, out, log } = run('kopiera.sh', ['kopia.gpg']);
  assert.deepEqual([status, out], [0, 'Kopian är klar och provad: 2 tabeller och 5 rader, 1 kB.']);
  assert.equal(fs.readFileSync(path.join(dir, 'kopia.gpg'), 'utf8'), 'LÅST\nKLARTEXT\n');
  const find = (part) => log.findIndex((line) => line.includes(part));
  const dump = log[find('pg_dump ')];
  assert.equal(dump, 'pg_dump --format custom --no-owner --no-privileges --snapshot 00000003-1 [ep-lugn-1.eu-central-1.aws.neon.tech verify-full]');
  assert.match(log[find('--symmetric')], /--batch .*--passphrase-fd 3 --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 --output /);
  assert.ok(find('pg_dump ') < find('psql COMMIT'), 'transaktionen är öppen medan kopian görs');
  assert.match(log[find('pg_restore ')], /^pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname postgres \[127\.0\.0\.1 disable\]$/);
  assert.ok(log.includes('läste KLARTEXT'), 'provet läser den krypterade filen');
  assert.equal(log.at(-1).startsWith('pg_ctl stop'), true, 'provservern stoppas');
  assert.deepEqual([...new Set(log.filter((line) => line.startsWith('lösenord')))], [`lösenord ${[...PASSWORD].length}`]);
});

test('(SK2) inget sparas när kopian inte stämmer eller ett led misslyckas', { skip }, (t) => {
  const { run, exists } = setup(t);
  for (const [name, env, text] of [
    ['färre rader', { EFTER: 'public.goals|2\\npublic.users|2\\n' }, /inte samma antal rader/],
    ['en tabell saknas', { EFTER: 'public.users|3\\n' }, /inte samma antal rader/],
    ['tom databas', { FORE: '' }, /har inga tabeller/],
    ['psql', { FEL: 'psql' }, /gick inte att öppna: databasen svarade inte\./],
    ['pg_dump', { FEL: 'pg_dump' }, /blev inte klar/],
    ['gpg', { FEL: 'gpg' }, /blev inte klar/],
    ['initdb', { FEL: 'initdb' }, /gick inte att starta/],
    ['pg_restore', { FEL: 'pg_restore' }, /gick inte att återställa, och den sparas inte/]
  ]) {
    const { status, out } = run('kopiera.sh', ['kopia.gpg'], env);
    assert.equal(status, 1, name);
    assert.match(out, text, name);
    assert.equal(exists('kopia.gpg'), false, name);
  }
});

test('(SK2) fel i hemligheterna stoppar innan något verktyg körs', { skip }, (t) => {
  const { run } = setup(t);
  for (const [env, text] of [
    [{ BACKUP_PASSWORD: '' }, /BACKUP_PASSWORD saknas/],
    [{ BACKUP_PASSWORD: 'x'.repeat(19) }, /minst 20 tecken/],
    [{ BACKUP_PASSWORD: 'å'.repeat(19) }, /minst 20 tecken/],
    [{ BACKUP_PASSWORD: `${'x'.repeat(30)}\ny` }, /radbrytning/],
    [{ DATABASE_URL: '' }, /DATABASE_URL saknas/],
    [{ DATABASE_URL: ` ${APP}` }, /fel form/],
    [{ DATABASE_URL: `psql '${APP}'` }, /fel form/],
    [{ DATABASE_URL: APP.replace('postgresql', 'mysql') }, /fel form/]
  ]) {
    for (const script of ['kopiera.sh', 'aterstall.sh']) {
      const { status, out, log } = run(script, ['kopia.gpg'], env);
      assert.deepEqual([status, log], [1, []], out);
      assert.match(out, text);
    }
  }
  assert.equal(run('kopiera.sh', ['kopia.gpg'], { BACKUP_PASSWORD: 'å'.repeat(20) }).status, 0);
  assert.match(run('kopiera.sh', ['x'], { BACKUP_PASSWORD: '', GITHUB_ACTIONS: 'true' }).out, /^::error::Hemligheten/);
});

test('(SK2) bara en databas på den egna datorn slipper certifikatet', { skip }, (t) => {
  const { run } = setup(t);
  for (const [host, extra, mode] of [
    ['db.example.com', '', 'verify-full'], ['db.example.com', '?sslmode=disable', 'verify-full'], ['localhost.example.com', '', 'verify-full'],
    ['localhost', '', 'disable'], ['127.0.0.1:5433', '?sslmode=verify-full', 'verify-full']
  ]) {
    const { log } = run('kopiera.sh', ['x'], { DATABASE_URL: `postgres://a:b@${host}/appen${extra}`, FEL: 'pg_dump' });
    assert.ok(log[0].endsWith(` ${mode}]`), `${host}${extra}: ${log[0]}`);
  }
});

test('(SK3) kopian återställs i en transaktion, och samtycken och nycklar nollställs efter räkningen', { skip }, (t) => {
  const { run, save } = setup(t);
  save('kopia.gpg', 'LÅST\nKLARTEXT\n');
  const { status, out, log } = run('aterstall.sh', ['kopia.gpg']);
  assert.deepEqual([status, out], [0, 'Kopian är återställd: 2 tabeller och 5 rader. Alla är utloggade. Delning, mejl och nyhetsbrev är avslagna, och ingen recension är godkänd.']);
  const host = '[ep-ny-2.eu-central-1.aws.neon.tech verify-full]';
  assert.ok(log.includes(`pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname appen ${host}`));
  assert.ok(log.includes('läste KLARTEXT'));
  assert.match(log.at(-1), /^psql .*--command DO \$\$ .*DELETE FROM sessions.*\[ep-ny-2/);
  assert.match(log.at(-2), /^psql .*--file - /, 'raderna räknas före nollställningen');
  for (const [FEL, text] of [['nollstall', /^Stopp: Använd inte den nya databasen: gamla/], ['rakna', /^Stopp: Använd inte den nya databasen: raderna/]]) {
    const broken = run('aterstall.sh', ['kopia.gpg'], { FEL });
    assert.equal(broken.status, 1, FEL);
    assert.match(broken.out, text);
  }
  assert.equal(log.some((line) => line.includes('ep-lugn')), false, 'appens databas rörs aldrig');
});

// Skriptets egen SQL mot appens schema. Varje tabell ska vara bedömd: en ny tabell med ett
// samtycke eller en nyckel läggs i SQL_NOLLSTALL, här och i ARKITEKTUR.md.
const EMPTIED = ['account_codes', 'login_codes', 'newsletter_subscribers', 'partner_invites', 'password_resets', 'sessions'];
const SWITCHED_OFF = { mail_settings: ['reminders', 'monthly_report'], partner_links: ['shares'] };
const UNAPPROVED = 'reviews';
const KEPT = [
  'account_notices', 'bill_payments', 'bills', 'budgets', 'categories', 'category_settings', 'exchange_rate_cache', 'goal_counting_start', 'goal_deposits',
  'goals', 'job_runs', 'login_attempts', 'mail_requests', 'mail_sends', 'mailings', 'migration_log', 'month_items', 'overrides', 'save_requests',
  'saving_overlap_dismissals', 'schema_version', 'shared_entries', 'subscription_checks', 'templates', 'users', 'visit_counts'
];

test('(SK3) (RE8) nollställningen tar samtycken, nycklar och godkännanden av recensioner, rör inget annat och tål ett äldre schema', async (t) => {
  const script = read('sakerhetskopior/skript/aterstall.sh');
  const sql = /SQL_NOLLSTALL="\n([\s\S]*?)"\n/.exec(script)[1].replaceAll('\\$', '$');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kopior-db-'));
  const db = await openDatabase(path.join(dir, 'databas'), { log: () => undefined });
  t.after(async () => {
    await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const tables = [...(await columnsByTable(db)).keys(), 'schema_version'].sort();
  assert.deepEqual(tables, [...EMPTIED, ...Object.keys(SWITCHED_OFF), UNAPPROVED, ...KEPT].sort(), 'varje tabell är bedömd');
  const spec = read('ARKITEKTUR.md').split('**Det som nollställs.**')[1].split('**Tomt mål.**')[0];
  assert.deepEqual([...new Set(spec.split('\n').filter((line) => line.startsWith('| `')).flatMap((line) => line.split(' | ')[0].match(/\w+/g)))].sort(), tables);

  await fillEveryTable(db);
  await write(db, "UPDATE newsletter_subscribers SET confirmed_at = created_at");
  await write(db, 'UPDATE mail_settings SET reminders = 1, monthly_report = 1');
  await write(db, 'UPDATE partner_links SET shares = 1');
  // (RE8) Bredvid den godkända en nekad och en väntande.
  for (const [id, status, decidedAt] of [['cecilia', 'denied', '2026-12-29T10:00:00.000Z'], ['doris', 'waiting', null]]) {
    await insert(db, 'users', user(id));
    await insert(db, 'reviews', { user_id: id, id, stars: 1, name: id, body: 'Tio tecken eller mer', status, created_at: NOW, updated_at: NOW, decided_at: decidedAt });
  }
  const before = await allRows(db, tables);
  await write(db, sql);
  const after = await allRows(db, tables);
  for (const table of EMPTIED) {
    assert.ok(before[table].length > 0, table);
    assert.deepEqual(after[table], [], table);
  }
  for (const [table, columns] of Object.entries(SWITCHED_OFF)) {
    const expected = before[table].map((row) => JSON.stringify({ ...JSON.parse(row), ...Object.fromEntries(columns.map((column) => [column, 0])) }));
    assert.notDeepEqual(before[table], expected.sort(), table);
    assert.deepEqual(after[table], expected.sort(), table);
  }
  // Bara den godkända väntar på nytt. Allt annat står kvar.
  assert.deepEqual(before.reviews.map((row) => JSON.parse(row).status).sort(), ['approved', 'denied', 'waiting']);
  assert.deepEqual(after.reviews, before.reviews.map((row) => {
    const review = JSON.parse(row);
    return JSON.stringify(review.status === 'approved' ? { ...review, status: 'waiting', decided_at: null } : review);
  }).sort());
  for (const table of KEPT) {
    assert.deepEqual(after[table], before[table], table);
  }

  // En kopia från före partnern, nyhetsbrevet och recensionerna.
  for (const table of ['partner_links', 'newsletter_subscribers', 'reviews']) {
    await write(db, `DROP TABLE ${table}`);
  }
  await write(db, "INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES ('ny', 'anna', 'ny', '2026', '2027')");
  await write(db, sql);
  assert.deepEqual(await readRows(db, 'SELECT id FROM sessions'), []);
});

test('(SK3) samma databas som appens vägras i varje stavning, innan något verktyg körs', { skip }, (t) => {
  const { run, save } = setup(t);
  save('kopia.gpg', 'LÅST\nKLARTEXT\n');
  for (const target of [
    APP, APP.replace('-pooler', ''), APP.replace('ep-lugn', 'EP-Lugn'), APP.replace('.tech/', '.tech:5432/'), APP.replace('.tech/', '.tech:6543/'),
    APP.replace('agaren:databas%2Fhemlis', 'annan:lika'), APP.replace('/appen', '/%61ppen'), APP.replace('?sslmode=require', '')
  ]) {
    const { status, out, log } = run('aterstall.sh', ['kopia.gpg'], { RESTORE_DATABASE_URL: target });
    assert.deepEqual([status, log], [1, []], target);
    assert.match(out, /är samma databas som appen använder\./, target);
  }
  // En annan databas på samma server går bra.
  assert.equal(run('aterstall.sh', ['kopia.gpg'], { RESTORE_DATABASE_URL: APP.replace('/appen', '/appen2') }).status, 0);
});

test('(SK3) en databas som inte är tom, en skadad fil och ett avbrott återställer inget', { skip }, (t) => {
  const { run, save } = setup(t);
  save('kopia.gpg', 'LÅST\nKLARTEXT\n');
  save('trasig.gpg', 'SKRÄP\n');
  for (const [name, file, env, text, isUntouched] of [
    ['en tabell', 'kopia.gpg', { EGET: '1' }, /är inte tom/, false],
    ['skadad', 'trasig.gpg', {}, /Kopian är skadad/, true],
    ['saknas', 'nix.gpg', {}, /Filen med kopian saknas/, true],
    ['målet saknas', 'kopia.gpg', { RESTORE_DATABASE_URL: '' }, /RESTORE_DATABASE_URL saknas/, true],
    ['psql', 'kopia.gpg', { FEL: 'psql' }, /nya databasen gick inte att öppna/, false]
  ]) {
    const { status, out, tools } = run('aterstall.sh', [file], env);
    assert.equal(status, 1, name);
    assert.match(out, text, name);
    assert.equal(tools.includes('pg_restore'), false, name);
    assert.equal(tools.includes('psql'), !isUntouched, name);
  }
  const { status, out, log } = run('aterstall.sh', ['kopia.gpg'], { FEL: 'pg_restore' });
  assert.equal(status, 1);
  assert.match(out, /Återställningen avbröts, och den nya databasen är fortfarande tom/);
  assert.equal(log.some((line) => line.includes('DELETE')), false);
});

test('(SK4) skripten visar aldrig verktygens egna fel och slår aldrig på spårning', () => {
  for (const file of fs.readdirSync(path.join(ROOT, 'sakerhetskopior/skript'))) {
    const text = read(`sakerhetskopior/skript/${file}`);
    assert.doesNotMatch(text, /set -[a-z]*x|cat "\$felfil"|--passphrase |--password/, file);
  }
});

test('(SK5) numret efter # ger körningens id, och tomt ger den senaste', { skip }, (t) => {
  const { dir, run } = setup(t);
  const runs = '41 9000000041\\n40 9000000040\\n4 9000000004\\n';
  for (const [korning, id] of [['', '9000000041'], ['40', '9000000040'], ['#40', '9000000040'], ['4', '9000000004'], ['39', null], ['4; ls', null], ['abc', null]]) {
    fs.writeFileSync(path.join(dir, 'ut'), '');
    const { status, out, log } = run('hitta-korning.sh', [], {
      KORNING: korning, KORNINGAR: runs, GITHUB_REPOSITORY: 'a/b', GITHUB_OUTPUT: `${dir.replaceAll('\\', '/')}/ut`
    });
    assert.equal(status, id === null ? 1 : 0, `${korning}: ${out}`);
    assert.equal(fs.readFileSync(path.join(dir, 'ut'), 'utf8'), id === null ? '' : `id=${id}\n`, korning);
    assert.match(out, id === null ? /^::error::/ : /^Kopian från körning \d+ används\.$/);
    if (/[^#\d]/.test(korning)) {
      assert.deepEqual(log, [], 'GitHub frågas inte');
      assert.match(out, /Skriv bara körningens nummer/);
    }
    if (id !== null) {
      assert.match(log[1], new RegExp(`^gh api repos/a/b/actions/runs/${id}/artifacts --jq \\.artifacts\\[\\] \\| select\\(\\.name == "sakerhetskopia" and \\.expired == false\\)`));
      assert.match(log[0], /^gh api repos\/a\/b\/actions\/workflows\/daglig-sakerhetskopia\.yml\/runs\?status=success&per_page=100 --jq /);
    }
  }
});

test('(SK5) en kopia som är borttagen och ett avbrott hos GitHub ger en svensk text och inget id', { skip }, (t) => {
  const { dir, run } = setup(t);
  for (const [env, text] of [
    [{ KVAR: '' }, '::error::Kopian från körning 41 finns inte längre. Kopior sparas i 30 dagar. Välj en nyare körning.'],
    [{ FEL: 'artifacts' }, '::error::GitHub svarade inte. Kör igen.']
  ]) {
    fs.writeFileSync(path.join(dir, 'ut'), '');
    const { status, out } = run('hitta-korning.sh', [], {
      KORNING: '41', KORNINGAR: '41 9000000041\\n', GITHUB_REPOSITORY: 'a/b', GITHUB_OUTPUT: `${dir.replaceAll('\\', '/')}/ut`, ...env
    });
    assert.deepEqual([status, out, fs.readFileSync(path.join(dir, 'ut'), 'utf8')], [1, text, '']);
  }
});

test('(SK1) README säger vad som nollställs och låter ingen kopia bli äldre än 30 dagar', () => {
  const guide = read('sakerhetskopior/README.md').replace(/\s+/g, ' ');
  for (const text of ['svarar Ja igen under Mitt konto', 'slår på dem igen under Mitt konto', 'anmäler sig igen på startsidan', '**Kasta den inom 30 dagar**', '**Slå inte på Neon Auth**', 'lägger du tillbaka det gamla lösenordet',
    'Ingen recension är godkänd. Läs dem igen under Mitt konto. En recension som togs bort efter kopian kan ha kommit tillbaka.']) {
    assert.ok(guide.includes(text), text);
  }
  assert.doesNotMatch(guide, /utom den från provet|när du laddar ner nästa/);
});
