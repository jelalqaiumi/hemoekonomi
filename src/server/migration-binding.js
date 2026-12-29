// Bindningstiden på återkommande utgifter, migreringssteg 9 (ARKITEKTUR.md, "5.4
// Bindningstid och prishistorik"). Befintliga rader får NULL: inget är ifyllt.
// Varje anrop av query är exakt en SQL-sats.

import { DATE_CHECK } from './sql-checks.js';

const VERSION = 9;

async function up(query) {
  await query('ALTER TABLE templates ADD COLUMN binding_until TEXT COLLATE "C"');
  await query(`
ALTER TABLE templates ADD CONSTRAINT templates_binding_check
  CHECK (binding_until IS NULL OR (kind = 'expense' AND binding_until ${DATE_CHECK}))`);
}

export const BINDING_STEP = Object.freeze({ version: VERSION, up });
