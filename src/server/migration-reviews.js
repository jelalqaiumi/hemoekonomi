// Recensioner, migreringssteg 17 (ARKITEKTUR.md, "Recensioner"). Steget skapar en tabell
// och rör inget befintligt.

const VERSION = 17;

// En rad per konto. id byts varje gång innehållet ändras, så att ett avgörande bara gäller
// den text ägaren såg.
const CREATE_REVIEWS = `
CREATE TABLE reviews (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  id          TEXT NOT NULL UNIQUE,
  stars       SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  name        TEXT NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('waiting', 'approved', 'denied')),
  created_at  TEXT COLLATE "C" NOT NULL,
  updated_at  TEXT COLLATE "C" NOT NULL,
  decided_at  TEXT COLLATE "C",
  CHECK ((status = 'waiting') = (decided_at IS NULL))
)`;

async function up(query) {
  await query(CREATE_REVIEWS);
}

export const REVIEWS_STEP = Object.freeze({ version: VERSION, up });
