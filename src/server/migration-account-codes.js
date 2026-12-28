// Mejltaken och kontots koder, migreringssteg 7 (ARKITEKTUR.md, "Etapp 1",
// "Migreringssteg 7"). Steget skapar bara två tabeller och rör inget befintligt.
// Varje anrop av query är exakt en SQL-sats.

const VERSION = 7;

// Har medvetet ingen REFERENCES: taken ska gälla också när kontot har raderats.
const CREATE_MAIL_REQUESTS = `
CREATE TABLE mail_requests (
  id           TEXT PRIMARY KEY,
  purpose      TEXT NOT NULL CHECK (purpose IN ('reset', 'delete', 'email')),
  account_ref  TEXT,
  email        TEXT NOT NULL,
  request_ip   TEXT NOT NULL,
  created_at   TEXT COLLATE "C" NOT NULL,
  CHECK (purpose <> 'reset' OR account_ref IS NULL)
)`;

const CREATE_ACCOUNT_CODES = `
CREATE TABLE account_codes (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose        TEXT NOT NULL CHECK (purpose IN ('delete', 'email')),
  token_hash     TEXT NOT NULL UNIQUE,
  code_hash      TEXT NOT NULL,
  new_email      TEXT,
  new_code_hash  TEXT,
  attempts       INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at     TEXT COLLATE "C" NOT NULL,
  expires_at     TEXT COLLATE "C" NOT NULL,
  used_at        TEXT COLLATE "C",
  CHECK ((purpose = 'email') = (new_email IS NOT NULL)),
  CHECK ((new_email IS NULL) = (new_code_hash IS NULL))
)`;

async function up(query) {
  await query(CREATE_MAIL_REQUESTS);
  await query('CREATE INDEX idx_mail_requests_email ON mail_requests (email, created_at)');
  await query('CREATE INDEX idx_mail_requests_ip ON mail_requests (request_ip, created_at)');
  await query('CREATE INDEX idx_mail_requests_account ON mail_requests (account_ref, created_at)');
  await query(CREATE_ACCOUNT_CODES);
  await query('CREATE INDEX idx_account_codes_user ON account_codes (user_id, created_at)');
}

export const ACCOUNT_CODES_STEP = Object.freeze({ version: VERSION, up });
