import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

import { isValidIsoDate, nowIso, todayIso } from '../core/dates.js';
import { isPlainObject } from '../core/entry.js';
import { logError } from './log.js';
import { ACCOUNT_CODES_STEP } from './migration-account-codes.js';
import { BILLS_STEP } from './migration-bills.js';
import { CATEGORIES_STEP } from './migration-categories.js';
import { EXCHANGE_RATES_STEP } from './migration-exchange-rates.js';
import { JOB_RUNS_STEP } from './migration-job-runs.js';
import { LOGIN_CODES_STEP } from './migration-login-codes.js';
import { MAILINGS_STEP } from './migration-mailings.js';
import { NEWSLETTER_STEP } from './migration-newsletter.js';
import { PARTNER_STEP } from './migration-partner.js';
import { REVIEWS_STEP } from './migration-reviews.js';
import { SAVE_REQUESTS_STEP } from './migration-save-requests.js';
import { SHARED_ENTRIES_STEP } from './migration-shared-entries.js';
import { BINDING_STEP } from './migration-binding.js';
import { SUBSCRIPTION_CHECKS_STEP } from './migration-subscription-checks.js';
import { VISIT_COUNTS_STEP } from './migration-visit-counts.js';
import { getDatabaseFilePath } from './paths.js';
import { DATE_CHECK, MONTH_CHECK } from './sql-checks.js';

// Versionen för den frysta SCHEMA_SQL, och versionen för det första steget.
const BASE_SCHEMA_VERSION = 2;
const FIRST_STEP_VERSION = 3;

// Stegen efter SCHEMA_SQL, i stigande ordning. Varje steg är
// Object.freeze({ version, up }), där up(query, context) kör en SQL-sats per
// anrop av query.
export const MIGRATION_STEPS = Object.freeze([
  CATEGORIES_STEP,
  BILLS_STEP,
  LOGIN_CODES_STEP,
  EXCHANGE_RATES_STEP,
  ACCOUNT_CODES_STEP,
  SAVE_REQUESTS_STEP,
  BINDING_STEP,
  SUBSCRIPTION_CHECKS_STEP,
  MAILINGS_STEP,
  JOB_RUNS_STEP,
  PARTNER_STEP,
  NEWSLETTER_STEP,
  VISIT_COUNTS_STEP,
  SHARED_ENTRIES_STEP,
  REVIEWS_STEP
]);

export const SCHEMA_VERSION =
  MIGRATION_STEPS.length === 0 ? BASE_SCHEMA_VERSION : MIGRATION_STEPS.at(-1).version;

export const MEMORY_PATH = ':memory:';

export class DatabaseError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'DatabaseError';
  }
}

// Ett fel i schemat, i frågorna före första steget eller i ett steg, när databasen har svarat.
export class UpgradeError extends DatabaseError {
  constructor(cause) {
    super(DATABASE_MESSAGES.openFailed, { cause });
  }
}

export const DATABASE_MESSAGES = Object.freeze({
  openFailed: 'Databasen kunde inte öppnas. Kontakta den som driftar appen.',
  passwordsMissing: 'Databasen kommer från en testversion av appen där lösenorden var borttagna, och den går inte att använda. Flytta undan databaskatalogen och starta igen, så skapas en ny.',
  readFailed: 'Det gick inte att läsa dina uppgifter. Försök igen.',
  writeFailed: 'Det gick inte att spara. Försök igen.',
  constraintFailed: 'Uppgifterna kunde inte sparas: något värde är ogiltigt.'
});

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER NOT NULL
);

-- Ett konto. Skapas vid registrering. Lösenordet lagras aldrig i klartext:
-- password_hash bär scrypt(lösenord, salt, 64) som hex, och saltet står i
-- password_salt.
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  password_salt  TEXT NOT NULL,
  created_at     TEXT COLLATE "C" NOT NULL
);

-- Ett försök att logga in, lyckat eller inte. Används för att begränsa antalet
-- försök per e-postadress och per IP-adress.
CREATE TABLE IF NOT EXISTS login_attempts (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  request_ip  TEXT NOT NULL,
  created_at  TEXT COLLATE "C" NOT NULL,
  succeeded   SMALLINT NOT NULL CHECK (succeeded IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON login_attempts (email, created_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts (request_ip, created_at);

-- En begäran om nytt lösenord. Tokenet finns bara i länken i mejlet; tabellen
-- bär sha256(token) som hex.
CREATE TABLE IF NOT EXISTS password_resets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT COLLATE "C" NOT NULL,
  expires_at  TEXT COLLATE "C" NOT NULL,
  used_at     TEXT,
  request_ip  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_password_resets_ip ON password_resets (request_ip, created_at);

-- En inloggad session. Tokenet finns bara i användarens cookie; tabellen bär
-- sha256(token) som hex.
CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT COLLATE "C" NOT NULL,
  expires_at  TEXT COLLATE "C" NOT NULL,
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

-- En återkommande post, versionerad. En version gäller från from_month till och
-- med to_month; to_month = NULL betyder "gäller framåt utan slut". Alla
-- versioner av samma post delar series_id.
CREATE TABLE IF NOT EXISTS templates (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id   TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'saving')),
  name        TEXT NOT NULL,
  amount_ore  INTEGER NOT NULL CHECK (amount_ore > 0),
  category    TEXT NOT NULL,
  interval    TEXT NOT NULL CHECK (interval IN ('monthly', 'quarterly', 'semiannual', 'yearly')),
  start_date  TEXT COLLATE "C" NOT NULL CHECK (start_date ${DATE_CHECK}),
  from_month  TEXT COLLATE "C" NOT NULL CHECK (from_month ${MONTH_CHECK}),
  to_month    TEXT COLLATE "C" CHECK (to_month IS NULL OR to_month ${MONTH_CHECK}),
  created_at  TEXT COLLATE "C" NOT NULL,
  CHECK (to_month IS NULL OR to_month >= from_month)
);
CREATE INDEX IF NOT EXISTS idx_templates_user_period ON templates (user_id, from_month, to_month);
CREATE INDEX IF NOT EXISTS idx_templates_series ON templates (user_id, series_id, from_month);

CREATE TABLE IF NOT EXISTS month_items (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month       TEXT COLLATE "C" NOT NULL CHECK (month ${MONTH_CHECK}),
  kind        TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'saving')),
  name        TEXT NOT NULL,
  amount_ore  INTEGER NOT NULL CHECK (amount_ore > 0),
  category    TEXT NOT NULL,
  created_at  TEXT COLLATE "C" NOT NULL,
  occurred_on TEXT COLLATE "C" CHECK (occurred_on IS NULL OR occurred_on ${DATE_CHECK}),
  note        TEXT
);
CREATE INDEX IF NOT EXISTS idx_month_items_user_month ON month_items (user_id, month);

CREATE TABLE IF NOT EXISTS overrides (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id  TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  month        TEXT COLLATE "C" NOT NULL CHECK (month ${MONTH_CHECK}),
  amount_ore   INTEGER CHECK (amount_ore IS NULL OR amount_ore > 0),
  skipped      SMALLINT NOT NULL DEFAULT 0 CHECK (skipped IN (0, 1)),
  created_at   TEXT COLLATE "C" NOT NULL,
  CHECK ((skipped = 1 AND amount_ore IS NULL) OR (skipped = 0 AND amount_ore IS NOT NULL)),
  UNIQUE (template_id, month)
);
CREATE INDEX IF NOT EXISTS idx_overrides_user_month ON overrides (user_id, month);

CREATE TABLE IF NOT EXISTS budgets (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month       TEXT COLLATE "C" NOT NULL CHECK (month ${MONTH_CHECK}),
  category    TEXT NOT NULL,
  amount_ore  INTEGER NOT NULL CHECK (amount_ore > 0),
  created_at  TEXT COLLATE "C" NOT NULL,
  UNIQUE (user_id, month, category)
);

CREATE TABLE IF NOT EXISTS bills (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  amount_ore    INTEGER NOT NULL CHECK (amount_ore > 0),
  due_date      TEXT COLLATE "C" NOT NULL CHECK (due_date ${DATE_CHECK}),
  anchor_date   TEXT COLLATE "C" NOT NULL CHECK (anchor_date ${DATE_CHECK}),
  interval      TEXT CHECK (interval IS NULL OR interval IN ('monthly', 'quarterly', 'semiannual', 'yearly')),
  remind_days   INTEGER NOT NULL DEFAULT 3 CHECK (remind_days >= 0 AND remind_days <= 30),
  paid_at       TEXT,
  created_at    TEXT COLLATE "C" NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  target_ore  INTEGER NOT NULL CHECK (target_ore > 0),
  target_date TEXT COLLATE "C" CHECK (target_date IS NULL OR target_date ${DATE_CHECK}),
  created_at  TEXT COLLATE "C" NOT NULL
);

CREATE TABLE IF NOT EXISTS goal_deposits (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_id     TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  amount_ore  INTEGER NOT NULL CHECK (amount_ore <> 0),
  made_on     TEXT COLLATE "C" NOT NULL CHECK (made_on ${DATE_CHECK}),
  created_at  TEXT COLLATE "C" NOT NULL
);
`;

const INT8_OID = 20;
const NUMERIC_OID = 1700;
function parseNumber(value) {
  return value === null ? null : Number(value);
}

export function toPositional(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => {
    n += 1;
    return `$${n}`;
  });
}

function isConstraintError(error) {
  return typeof error?.code === 'string' && error.code.startsWith('23');
}

function asDatabaseError(error, fallbackMessage) {
  if (error instanceof DatabaseError) {
    return error;
  }
  const message = isConstraintError(error) ? DATABASE_MESSAGES.constraintFailed : fallbackMessage;
  return new DatabaseError(message, { cause: error });
}

const activeTransaction = new AsyncLocalStorage();

class Mutex {
  constructor() {
    this.tail = Promise.resolve();
  }

  run(job) {
    const result = this.tail.then(job, job);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

class Database {
  constructor(engine) {
    this.engine = engine;
    this.closed = false;
  }

  async run(sql, params) {
    if (this.closed) {
      throw new DatabaseError(DATABASE_MESSAGES.readFailed, { cause: new Error('databasen är stängd') });
    }
    const tx = activeTransaction.getStore();
    const query = tx !== undefined && tx.db === this ? tx.query : this.engine.query;
    return query(toPositional(sql), params);
  }

  async transaction(work) {
    const tx = activeTransaction.getStore();
    if (tx !== undefined && tx.db === this) {
      return work();
    }
    let workFailed = false;
    const tracked = async () => {
      try {
        return await work();
      } catch (error) {
        workFailed = true;
        throw error;
      }
    };
    try {
      return await this.engine.transaction((query) => activeTransaction.run({ db: this, query }, tracked));
    } catch (error) {
      if (workFailed) {
        throw error;
      }
      throw asDatabaseError(error, DATABASE_MESSAGES.writeFailed);
    }
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    await this.engine.close();
  }
}

async function queryBeforeSteps(engine, sql, params) {
  try {
    return await engine.query(sql, params);
  } catch (error) {
    throw new UpgradeError(error);
  }
}

async function migrate(engine, { steps, today, now, log }) {
  // Når eller nekar databasen inte härifrån är felet inget avbrott i uppgraderingen.
  await engine.query('SELECT 1', []);
  try {
    await engine.exec(SCHEMA_SQL, { timeout: STEP_QUERY_TIMEOUT_MS });
  } catch (error) {
    throw new UpgradeError(error);
  }
  const rows = (await queryBeforeSteps(engine, 'SELECT version FROM schema_version', [])).rows;
  let stored;
  if (rows.length === 0) {
    await queryBeforeSteps(engine, 'INSERT INTO schema_version (version) VALUES ($1)', [BASE_SCHEMA_VERSION]);
    stored = BASE_SCHEMA_VERSION;
  } else {
    stored = rows[0].version;
  }
  const highest = steps.length === 0 ? BASE_SCHEMA_VERSION : steps.at(-1).version;
  if (stored > highest) {
    throw new DatabaseError(DATABASE_MESSAGES.openFailed, {
      cause: new Error(`databasen har schemaversion ${stored}, koden känner högst ${highest}`)
    });
  }
  const passwordColumns = (await queryBeforeSteps(
    engine,
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'password_hash'`,
    []
  )).rows;
  if (passwordColumns.length === 0) {
    throw new DatabaseError(DATABASE_MESSAGES.passwordsMissing);
  }
  for (const step of steps) {
    // Raderna från context.log skrivs först när stegets transaktion har gått igenom.
    const buffer = [];
    try {
      await engine.transaction(async (raw) => {
        const query = (sql, params = []) => raw(toPositional(sql), params);
        const current = (await query('SELECT version FROM schema_version FOR UPDATE')).rows[0].version;
        if (current >= step.version) {
          return;
        }
        const context = Object.freeze({
          today,
          now,
          log: (line) => {
            buffer.push(String(line));
          }
        });
        await step.up(query, context);
        await query('UPDATE schema_version SET version = ?', [step.version]);
      }, { timeout: STEP_QUERY_TIMEOUT_MS });
    } catch (error) {
      throw new UpgradeError(error);
    }
    for (const line of buffer) {
      log(line);
    }
  }
}

const OPTION_KEYS = Object.freeze(['steps', 'today', 'now', 'log']);

function isCallable(value) {
  return typeof value === 'function' && !/^class[\s{]/.test(Function.prototype.toString.call(value));
}

// Ingångsspärrarna i ARKITEKTUR.md del 13, "Ingångsspärrar i openDatabase".
// Första träff vinner, och alla körs innan något öppnas.
function checkOpenArguments(target, options) {
  if (typeof target !== 'string' || target === '') {
    throw new TypeError('openDatabase kräver en sökväg som en icke-tom sträng.');
  }
  if (!isPlainObject(options)) {
    throw new TypeError('openDatabase kräver alternativen som ett objekt.');
  }
  for (const key of Object.keys(options)) {
    if (!OPTION_KEYS.includes(key)) {
      throw new TypeError(`openDatabase känner inte alternativet "${key}".`);
    }
  }
  const steps = Object.hasOwn(options, 'steps') ? options.steps : MIGRATION_STEPS;
  if (!Array.isArray(steps)) {
    throw new TypeError('openDatabase kräver stegen som en lista.');
  }
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!isPlainObject(step)) {
      throw new TypeError(`openDatabase kräver att steg ${i} är ett objekt.`);
    }
    const keys = Object.keys(step).sort();
    if (keys.length !== 2 || keys[0] !== 'up' || keys[1] !== 'version') {
      throw new TypeError(`openDatabase kräver att steg ${i} har exakt fälten version och up.`);
    }
    if (!Number.isSafeInteger(step.version)) {
      throw new TypeError(`openDatabase kräver att steg ${i} har ett heltal som version, fick "${String(step.version)}".`);
    }
    if (step.version !== FIRST_STEP_VERSION + i) {
      throw new TypeError(`openDatabase kräver att steg ${i} har version ${FIRST_STEP_VERSION + i}, fick ${step.version}.`);
    }
    if (!isCallable(step.up)) {
      throw new TypeError(`openDatabase kräver att steg ${i} har en funktion som up.`);
    }
  }
  if (Object.hasOwn(options, 'today') && !isValidIsoDate(options.today)) {
    throw new TypeError(`openDatabase kräver today på formen ÅÅÅÅ-MM-DD, fick "${String(options.today)}".`);
  }
  if (Object.hasOwn(options, 'now')) {
    const now = options.now;
    if (typeof now !== 'string' || Number.isNaN(Date.parse(now)) || new Date(now).toISOString() !== now) {
      throw new TypeError(`openDatabase kräver now som en tidpunkt från nowIso, fick "${String(now)}".`);
    }
  }
  if (Object.hasOwn(options, 'log') && !isCallable(options.log)) {
    throw new TypeError('openDatabase kräver log som en funktion.');
  }
  return {
    steps,
    today: Object.hasOwn(options, 'today') ? options.today : todayIso(),
    now: Object.hasOwn(options, 'now') ? options.now : nowIso(),
    log: Object.hasOwn(options, 'log') ? options.log : (line) => process.stdout.write(`${line}\n`)
  };
}

// Så länge väntar ett anrop på en ledig eller ny anslutning och på svaret på en fråga
// (ARKITEKTUR.md, "Etapp 1: brutna anslutningar"). Neon vaknar på några sekunder.
export const CONNECTION_TIMEOUT_MS = 15000;
export const QUERY_TIMEOUT_MS = 20000;
// En sats i ett migreringssteg läser hela tabeller och kan vänta på en annan process som
// uppgraderar. Bröts den startade servern aldrig.
export const STEP_QUERY_TIMEOUT_MS = 600000;

async function openPostgres(connectionString) {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(INT8_OID, parseNumber);
  pg.types.setTypeParser(NUMERIC_OID, parseNumber);
  const local = /@(localhost|127\.0\.0\.1)(:|\/)/.test(connectionString);
  const pool = new pg.Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    ssl: local ? false : { rejectUnauthorized: true }
  });
  pool.on('error', (error) => logError('databasen', error));
  // pool.on('error') gäller bara lediga anslutningar. Bryts en utlånad utan lyssnare
  // avslutas processen. Felet når anropet genom frågan.
  pool.on('connect', (client) => client.on('error', () => {}));
  const engine = {
    query: async (sql, params) => {
      const result = await pool.query(sql, params);
      return { rows: result.rows, rowCount: result.rowCount ?? 0 };
    },
    exec: async (sql, { timeout = QUERY_TIMEOUT_MS } = {}) => {
      await pool.query({ text: sql, query_timeout: timeout });
    },
    transaction: async (work, { timeout = QUERY_TIMEOUT_MS } = {}) => {
      const client = await pool.connect();
      // Felet som gjorde anslutningen oanvändbar: brott eller tidsgräns, inte ett nej från
      // databasen. Då skickas inget mer på den, och poolen kastar den.
      let broken;
      const query = async (sql, params) => {
        if (broken !== undefined) {
          throw broken;
        }
        try {
          const result = await client.query({ text: sql, values: params, query_timeout: timeout });
          return { rows: result.rows, rowCount: result.rowCount ?? 0 };
        } catch (error) {
          if (!(error instanceof pg.DatabaseError)) {
            broken = error;
          }
          throw error;
        }
      };
      try {
        await query('BEGIN');
        const value = await work(query);
        await query('COMMIT');
        return value;
      } catch (error) {
        try {
          await query('ROLLBACK');
        } catch (rollbackError) {
          // Också FATAL, som databasen svarar när den själv avslutar anslutningen.
          broken ??= rollbackError;
        }
        throw error;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end()
  };
  return engine;
}

async function createPglite(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  return PGlite.create(dataDir, { parsers: { [INT8_OID]: parseNumber, [NUMERIC_OID]: parseNumber } });
}

function pgliteEngine(pglite, { prefix = '', onClose = () => pglite.close() } = {}) {
  const mutex = new Mutex();
  const raw = async (sql, params) => {
    if (prefix !== '') {
      await pglite.exec(prefix);
    }
    const result = await pglite.query(sql, params);
    return { rows: result.rows, rowCount: result.affectedRows ?? 0 };
  };
  return {
    query: (sql, params) => mutex.run(() => raw(sql, params)),
    exec: (sql) =>
      mutex.run(async () => {
        await pglite.exec(`${prefix}${sql}`);
      }),
    transaction: (work) =>
      mutex.run(async () => {
        await pglite.exec(`${prefix}BEGIN;`);
        try {
          const value = await work(raw);
          await pglite.exec('COMMIT;');
          return value;
        } catch (error) {
          try {
            await pglite.exec('ROLLBACK;');
          } catch {
          }
          throw error;
        }
      }),
    close: onClose
  };
}

let sharedMemory = null;
let memoryCounter = 0;

async function openMemory() {
  if (sharedMemory === null) {
    sharedMemory = createPglite(undefined).then((pglite) => ({ pglite, mutex: new Mutex() }));
  }
  const { pglite, mutex } = await sharedMemory;
  memoryCounter += 1;
  const schema = `test_${process.pid}_${memoryCounter}`;
  const prefix = `SET search_path TO ${schema};`;
  const raw = async (sql, params) => {
    await pglite.exec(prefix);
    const result = await pglite.query(sql, params);
    return { rows: result.rows, rowCount: result.affectedRows ?? 0 };
  };
  await mutex.run(() => pglite.exec(`CREATE SCHEMA ${schema};`));
  return {
    query: (sql, params) => mutex.run(() => raw(sql, params)),
    exec: (sql) => mutex.run(() => pglite.exec(`${prefix}${sql}`)),
    transaction: (work) =>
      mutex.run(async () => {
        await pglite.exec(`${prefix}BEGIN;`);
        try {
          const value = await work(raw);
          await pglite.exec('COMMIT;');
          return value;
        } catch (error) {
          try {
            await pglite.exec('ROLLBACK;');
          } catch {
          }
          throw error;
        }
      }),
    close: () => mutex.run(() => pglite.exec(`DROP SCHEMA IF EXISTS ${schema} CASCADE;`))
  };
}

async function openPgliteDirectory(dataDir) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch (error) {
    throw new DatabaseError(DATABASE_MESSAGES.openFailed, { cause: error });
  }
  const pglite = await createPglite(dataDir);
  return pgliteEngine(pglite);
}

// Samma mönster avgör vad som öppnas och vad start() godtar i drift.
const POSTGRES_URL = /^postgres(ql)?:\/\//;

// pg ger ingen kod när anslutningen bryts, bara en text.
function isConnectionLost(error) {
  return /^(08...|57P0[123]|ECONNRESET|EPIPE)$/.test(error?.code) || String(error?.message).startsWith('Connection terminated');
}

// Ett brott mitt i uppgraderingen får ett försök till. Steg som är klara hoppas över.
async function migrateWithRetry(engine, migration) {
  try {
    await migrate(engine, migration);
  } catch (error) {
    if (!(error instanceof UpgradeError) || !isConnectionLost(error.cause)) {
      throw error;
    }
    try {
      await migrate(engine, migration);
    } catch (again) {
      throw again instanceof UpgradeError ? again : error;
    }
  }
}

export async function openDatabase(target, options = {}) {
  const migration = checkOpenArguments(target, options);
  let engine;
  try {
    if (target === MEMORY_PATH) {
      engine = await openMemory();
    } else if (POSTGRES_URL.test(target)) {
      engine = await openPostgres(target);
    } else {
      engine = await openPgliteDirectory(target);
    }
    await migrateWithRetry(engine, migration);
  } catch (error) {
    if (engine !== undefined) {
      try {
        await engine.close();
      } catch {
      }
    }
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw new DatabaseError(DATABASE_MESSAGES.openFailed, { cause: error });
  }
  return new Database(engine);
}

export async function readRows(db, sql, params = []) {
  try {
    const database = await db;
    return (await database.run(sql, params)).rows;
  } catch (error) {
    throw asDatabaseError(error, DATABASE_MESSAGES.readFailed);
  }
}

export async function exec(db, sql) {
  try {
    const database = await db;
    await database.run(sql, []);
  } catch (error) {
    throw asDatabaseError(error, DATABASE_MESSAGES.writeFailed);
  }
}

export async function write(db, sql, params = []) {
  try {
    const database = await db;
    const result = await database.run(sql, params);
    return { changes: result.rowCount };
  } catch (error) {
    throw asDatabaseError(error, DATABASE_MESSAGES.writeFailed);
  }
}

export async function transaction(db, work) {
  const database = await db;
  return database.transaction(work);
}

function readDatabaseUrl(env) {
  return typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL.trim() : '';
}

export function hasPostgresUrl(env = process.env) {
  return POSTGRES_URL.test(readDatabaseUrl(env));
}

export function resolveDatabaseTarget(env = process.env) {
  const url = readDatabaseUrl(env);
  return url === '' ? getDatabaseFilePath() : url;
}

let sharedDatabase = null;

export function getDatabase() {
  if (sharedDatabase === null) {
    const opening = openDatabase(resolveDatabaseTarget());
    opening.catch(() => {
      if (sharedDatabase === opening) {
        sharedDatabase = null;
      }
    });
    sharedDatabase = opening;
  }
  return sharedDatabase;
}

export async function closeDatabase() {
  if (sharedDatabase !== null) {
    const opening = sharedDatabase;
    sharedDatabase = null;
    let database;
    try {
      database = await opening;
    } catch {
      return;
    }
    try {
      await database.close();
    } catch (error) {
      throw new DatabaseError(DATABASE_MESSAGES.writeFailed, { cause: error });
    }
  }
}

export const INTERNAL = Object.freeze({ SCHEMA_SQL });
