// Inloggningen med engångskod, migreringssteg 5 (ARKITEKTUR.md del 14,
// "Migreringssteg 5"). Varje anrop av query är exakt en SQL-sats. Steget går
// inte att backa: lösenorden finns inte kvar efteråt.

const VERSION = 5;

const CREATE_LOGIN_CODES = `
CREATE TABLE login_codes (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL,
  request_ip  TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at  TEXT COLLATE "C" NOT NULL,
  expires_at  TEXT COLLATE "C" NOT NULL,
  used_at     TEXT COLLATE "C"
)`;

async function up(query) {
  await query('ALTER TABLE users DROP COLUMN password_hash, DROP COLUMN password_salt');
  await query('DROP TABLE password_resets');
  await query('DROP TABLE login_attempts');
  await query(CREATE_LOGIN_CODES);
  await query('CREATE INDEX idx_login_codes_email ON login_codes (email, created_at)');
  await query('CREATE INDEX idx_login_codes_ip ON login_codes (request_ip, created_at)');
}

export const LOGIN_CODES_STEP = Object.freeze({ version: VERSION, up });
