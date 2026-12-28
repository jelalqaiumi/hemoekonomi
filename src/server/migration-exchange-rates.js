// Cachen för valutakurserna, migreringssteg 6 (ARKITEKTUR.md del 16 A, "Kursen på
// servern"). Tabellen har en enda rad och hör inte till något konto. Steget är
// en enda SQL-sats och rör inget befintligt.

const VERSION = 6;

const CREATE_EXCHANGE_RATE_CACHE = `
CREATE TABLE exchange_rate_cache (
  id            SMALLINT PRIMARY KEY CHECK (id = 1),
  rates         TEXT,
  fetched_at    TEXT COLLATE "C",
  attempted_at  TEXT COLLATE "C" NOT NULL,
  CHECK ((rates IS NULL) = (fetched_at IS NULL))
)`;

async function up(query) {
  await query(CREATE_EXCHANGE_RATE_CACHE);
}

export const EXCHANGE_RATES_STEP = Object.freeze({ version: VERSION, up });
