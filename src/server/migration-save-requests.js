// Id:n för sparningar, migreringssteg 8 (ARKITEKTUR.md, "Etapp 5",
// "Migreringssteg 8"). Steget skapar bara en tabell och rör inget befintligt.
// Varje anrop av query är exakt en SQL-sats.

const VERSION = 8;

// row_id har medvetet ingen REFERENCES: den pekar på en av fem tabeller.
const CREATE_SAVE_REQUESTS = `
CREATE TABLE save_requests (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  save_id       TEXT NOT NULL CHECK (length(save_id) = 36),
  content_hash  TEXT NOT NULL,
  row_id        TEXT NOT NULL,
  created_at    TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (user_id, save_id)
)`;

async function up(query) {
  await query(CREATE_SAVE_REQUESTS);
}

export const SAVE_REQUESTS_STEP = Object.freeze({ version: VERSION, up });
