import { DATE_CHECK } from './sql-checks.js';

// Räkningen av sidvisningar och nya konton (ARKITEKTUR.md, "Paket 7.4"). Tabellen har
// bara summor per dag och ingen koppling till något konto. Steget är en enda SQL-sats.

const VERSION = 11;

const CREATE_VISIT_COUNTS = `
CREATE TABLE visit_counts (
  day    TEXT COLLATE "C" NOT NULL CHECK (day ${DATE_CHECK}),
  item   TEXT NOT NULL,
  total  INTEGER NOT NULL CHECK (total > 0),
  PRIMARY KEY (day, item)
)`;

async function up(query) {
  await query(CREATE_VISIT_COUNTS);
}

export const VISIT_COUNTS_STEP = Object.freeze({ version: VERSION, up });
