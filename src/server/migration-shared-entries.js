import { DATE_CHECK } from './sql-checks.js';

// Gemensamma utgifter, migreringssteg (ARKITEKTUR.md, "Etapp 6.6b"). Steget skapar en
// tabell och ett index och rör inget befintligt. Varje anrop av query är exakt en SQL-sats.

const VERSION = 13;

// Varje utgift är två rader med samma entry_id, en i vars och ens konto. user_id äger raden
// och är den enda som får läsa den. mine är 1 när ägaren betalade. link_id pekar inte på
// kopplingen: listan finns kvar när den tas bort.
const CREATE_SHARED_ENTRIES = `
CREATE TABLE shared_entries (
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_id           TEXT NOT NULL,
  link_id            TEXT NOT NULL,
  partner_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
  mine               SMALLINT NOT NULL CHECK (mine IN (0, 1)),
  kind               TEXT NOT NULL CHECK (kind IN ('expense', 'payment')),
  name               TEXT,
  amount_ore         INTEGER NOT NULL CHECK (amount_ore > 0),
  partner_share_ore  INTEGER NOT NULL CHECK (partner_share_ore > 0 AND partner_share_ore <= amount_ore),
  spent_on           TEXT COLLATE "C" NOT NULL CHECK (spent_on ${DATE_CHECK}),
  created_at         TEXT COLLATE "C" NOT NULL,
  PRIMARY KEY (user_id, entry_id),
  CHECK (partner_id <> user_id),
  CHECK ((kind = 'expense') = (name IS NOT NULL)),
  CHECK (kind = 'expense' OR partner_share_ore = amount_ore)
)`;

async function up(query) {
  await query(CREATE_SHARED_ENTRIES);
  await query('CREATE INDEX idx_shared_entries_partner ON shared_entries (partner_id)');
}

export const SHARED_ENTRIES_STEP = Object.freeze({ version: VERSION, up });
