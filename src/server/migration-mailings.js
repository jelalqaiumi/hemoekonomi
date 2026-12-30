// Mejlen med påminnelser och månadsrapport, migreringssteg 11 (ARKITEKTUR.md, "Etapp 5.7").
// Steget skapar bara tre tabeller och rör inget befintligt. Varje anrop av query är
// exakt en SQL-sats.

const VERSION = 11;

const CREATE_MAIL_SETTINGS = `
CREATE TABLE mail_settings (
  user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reminders        INTEGER NOT NULL CHECK (reminders IN (0, 1)),
  monthly_report   INTEGER NOT NULL CHECK (monthly_report IN (0, 1)),
  unsubscribe_key  TEXT NOT NULL UNIQUE,
  last_mailed_at   TEXT COLLATE "C"
)`;

const CREATE_MAILINGS = `
CREATE TABLE mailings (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_key    TEXT NOT NULL,
  created_at  TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (user_id, item_key)
)`;

// En rad per mejl av alla sorter, för taken i mail-limits.js. Har medvetet ingen koppling
// till kontot: taken ska gälla också när kontot har raderats.
const CREATE_MAIL_SENDS = `
CREATE TABLE mail_sends (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('code', 'mailing', 'invite', 'newsletter')),
  created_at  TEXT COLLATE "C" NOT NULL
)`;

async function up(query) {
  await query(CREATE_MAIL_SETTINGS);
  await query(CREATE_MAILINGS);
  await query(CREATE_MAIL_SENDS);
}

export const MAILINGS_STEP = Object.freeze({ version: VERSION, up });
