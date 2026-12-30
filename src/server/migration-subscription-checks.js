// Svaret på kvartalsfrågan i Abonnemang, migreringssteg 10 (ARKITEKTUR.md, "Etapp 5:
// mål, avtal och kalender"). Steget skapar bara en tabell och rör inget befintligt.
// Varje anrop av query är exakt en SQL-sats.

import { DATE_CHECK } from './sql-checks.js';

const VERSION = 10;

// series_id har ingen REFERENCES: en serie är flera rader i templates.
const CREATE_SUBSCRIPTION_CHECKS = `
CREATE TABLE subscription_checks (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id   TEXT NOT NULL,
  used        SMALLINT NOT NULL CHECK (used IN (0, 1)),
  answered_on TEXT COLLATE "C" NOT NULL CHECK (answered_on ${DATE_CHECK}),
  created_at  TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (user_id, series_id)
)`;

async function up(query) {
  await query(CREATE_SUBSCRIPTION_CHECKS);
}

export const SUBSCRIPTION_CHECKS_STEP = Object.freeze({ version: VERSION, up });
