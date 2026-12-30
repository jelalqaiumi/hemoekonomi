// När ett schemalagt jobb senast blev klart, migreringssteg 12 (ARKITEKTUR.md, "Paket 5.8").
// Steget skapar bara tabellen och rör inget befintligt.

const VERSION = 12;

const CREATE_JOB_RUNS = `
CREATE TABLE job_runs (
  name         TEXT PRIMARY KEY,
  finished_at  TEXT COLLATE "C" NOT NULL
)`;

async function up(query) {
  await query(CREATE_JOB_RUNS);
}

export const JOB_RUNS_STEP = Object.freeze({ version: VERSION, up });
