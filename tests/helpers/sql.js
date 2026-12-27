import { INTERNAL, readRows, write } from '../../src/server/db.js';

function bind(text, args) {
  if (args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    const values = args[0];
    const names = [];
    const sql = text.replace(/(?<![:\w]):([A-Za-z_]\w*)/g, (_, name) => {
      names.push(name);
      return '?';
    });
    return { sql, params: names.map((name) => values[name]) };
  }
  return { sql: text, params: args };
}

export function prepare(db, text) {
  return {
    async run(...args) {
      const { sql, params } = bind(text, args);
      return write(db, sql, params);
    },
    async all(...args) {
      const { sql, params } = bind(text, args);
      return readRows(db, sql, params);
    },
    async get(...args) {
      const { sql, params } = bind(text, args);
      return (await readRows(db, sql, params))[0];
    }
  };
}

export async function insertUser(db, id, email, createdAt) {
  await write(db, 'INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)', [id, email, createdAt]);
}

// Ett konto i en databas i version 2 till 4, där users har lösenordskolumnerna.
export async function insertVersion2User(db, id, email, createdAt) {
  await write(
    db,
    "INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, '', '', ?)",
    [id, email, createdAt]
  );
}

// Startmånaden för sparmålen för konton som testerna skapar med SQL. Den ligger
// efter varje månad testerna läser, så att ingen insättning räknas i deras
// månader. Ett test som prövar att insättningar räknas anger sin egen.
export const TEST_COUNTING_START = '2099-12';

export async function insertAccount(db, id, email, createdAt, countingStart = TEST_COUNTING_START) {
  await insertUser(db, id, email, createdAt);
  await write(
    db,
    'INSERT INTO goal_counting_start (user_id, from_month, created_at) VALUES (?, ?, ?)',
    [id, countingStart, createdAt]
  );
}

export function tableSchema(name) {
  const start = INTERNAL.SCHEMA_SQL.indexOf(`CREATE TABLE IF NOT EXISTS ${name} (`);
  if (start === -1) {
    throw new Error(`tabellen ${name} finns inte i schemat`);
  }
  const end = INTERNAL.SCHEMA_SQL.indexOf('\n);', start);
  return INTERNAL.SCHEMA_SQL.slice(start, end + 3);
}
