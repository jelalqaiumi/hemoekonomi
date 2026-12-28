// Koderna för nya konton, migreringssteg 5 (ARKITEKTUR.md del 14,
// "Migreringssteg 5"). Steget skapar bara en tabell och rör inget befintligt.
// Varje anrop av query är exakt en SQL-sats.

const VERSION = 5;

const CREATE_LOGIN_CODES = `
CREATE TABLE login_codes (
  id             TEXT PRIMARY KEY,
  token_hash     TEXT NOT NULL UNIQUE,
  email          TEXT NOT NULL,
  request_ip     TEXT NOT NULL,
  code_hash      TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  password_salt  TEXT NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at     TEXT COLLATE "C" NOT NULL,
  expires_at     TEXT COLLATE "C" NOT NULL,
  used_at        TEXT COLLATE "C"
)`;

async function up(query) {
  await query(CREATE_LOGIN_CODES);
  await query('CREATE INDEX idx_login_codes_email ON login_codes (email, created_at)');
  await query('CREATE INDEX idx_login_codes_ip ON login_codes (request_ip, created_at)');
}

export const LOGIN_CODES_STEP = Object.freeze({ version: VERSION, up });
