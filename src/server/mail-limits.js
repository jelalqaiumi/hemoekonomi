import { shiftIso } from './auth.js';
import { readRows } from './db.js';

// Taket som allt utom kontonas koder delar (ARKITEKTUR.md, "Mejltaken tillsammans"):
// utskicken, inbjudningarna till en partner och nyhetsbrevet. Koderna räknas med men
// stoppas aldrig, så de har alltid minst 44 av Resends 100 mejl per dygn, och 40 om dagen
// en hel månad inom de 3 000.
export const ALL_MAIL_PER_DAY = 56;

const DAY_MS = 24 * 60 * 60 * 1000;

// Bytet av adress skickar två mejl per begäran.
const SQL_ALL_MAIL = `
SELECT (SELECT COUNT(*) FROM mail_sends WHERE created_at > ?)
     + (SELECT COUNT(*) FROM login_codes WHERE created_at > ?)
     + (SELECT COALESCE(SUM(CASE WHEN purpose = 'email' THEN 2 ELSE 1 END), 0) FROM mail_requests WHERE created_at > ?) AS antal`;

// Anropas efter lockMailRequests, i transaktionen som bokför mejlet.
export async function isAllMailLimitReached(db, now) {
  const [{ antal }] = await readRows(db, SQL_ALL_MAIL, Array(3).fill(shiftIso(now, -DAY_MS)));
  return antal >= ALL_MAIL_PER_DAY;
}
