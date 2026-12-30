// Kopplingen mellan två konton, migreringssteg 12 (ARKITEKTUR.md, "Etapp 6.6a"). Steget
// skapar två tabeller och vidgar villkoret på mail_requests. Inga rader ändras. Varje
// anrop av query är exakt en SQL-sats.

const VERSION = 12;

// En koppling är två rader med samma link_id, en per konto. shares är svaret från kontot
// i user_id: får partner_id se budgeten.
const CREATE_PARTNER_LINKS = `
CREATE TABLE partner_links (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  partner_id  TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  link_id     TEXT NOT NULL,
  shares      SMALLINT NOT NULL DEFAULT 0 CHECK (shares IN (0, 1)),
  created_at  TEXT COLLATE "C" NOT NULL,
  UNIQUE (user_id, partner_id),
  CHECK (user_id <> partner_id)
)`;

const CREATE_PARTNER_INVITES = `
CREATE TABLE partner_invites (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT COLLATE "C" NOT NULL,
  expires_at  TEXT COLLATE "C" NOT NULL
)`;

async function up(query) {
  await query(CREATE_PARTNER_LINKS);
  await query(CREATE_PARTNER_INVITES);
  await query('ALTER TABLE mail_requests DROP CONSTRAINT mail_requests_purpose_check');
  await query("ALTER TABLE mail_requests ADD CONSTRAINT mail_requests_purpose_check CHECK (purpose IN ('reset', 'delete', 'email', 'invite'))");
}

export const PARTNER_STEP = Object.freeze({ version: VERSION, up });
