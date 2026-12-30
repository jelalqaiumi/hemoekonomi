// Prenumeranterna på nyhetsbrevet (ARKITEKTUR.md, "Etapp 8, paket 8.5"). Steget skapar en
// tabell och godtar ett nytt ändamål i mail_requests. Varje anrop av query är exakt en
// SQL-sats.

const VERSION = 14;

// Har medvetet ingen koppling till users: man kan prenumerera utan konto.
const CREATE_SUBSCRIBERS = `
CREATE TABLE newsletter_subscribers (
  id                  TEXT PRIMARY KEY,
  email               TEXT NOT NULL UNIQUE,
  confirm_token_hash  TEXT NOT NULL UNIQUE,
  confirm_expires_at  TEXT COLLATE "C" NOT NULL,
  unsubscribe_token   TEXT NOT NULL UNIQUE,
  created_at          TEXT COLLATE "C" NOT NULL,
  confirmed_at        TEXT COLLATE "C"
)`;

const ADD_PURPOSE_CHECK = `
ALTER TABLE mail_requests
  ADD CONSTRAINT mail_requests_purpose_check CHECK (purpose IN ('reset', 'delete', 'email', 'invite', 'newsletter'))`;

async function up(query) {
  await query(CREATE_SUBSCRIBERS);
  await query('ALTER TABLE mail_requests DROP CONSTRAINT mail_requests_purpose_check');
  await query(ADD_PURPOSE_CHECK);
}

export const NEWSLETTER_STEP = Object.freeze({ version: VERSION, up });
