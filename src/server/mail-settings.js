import { generateToken } from './auth.js';
import { getDatabase, readRows, write } from './db.js';

// Kontots val av mejl från appen (ARKITEKTUR.md, "Etapp 5.7"). Utan en rad är båda av.

const SQL_READ = `
SELECT reminders, monthly_report
  FROM mail_settings
 WHERE user_id = ?`;

// Nyckeln skapas med raden och ändras inte, så att länken i ett gammalt mejl fortsätter gälla.
const SQL_SAVE = `
INSERT INTO mail_settings (user_id, reminders, monthly_report, unsubscribe_key, last_mailed_at)
VALUES (?, ?, ?, ?, NULL)
    ON CONFLICT (user_id)
    DO UPDATE SET reminders = excluded.reminders, monthly_report = excluded.monthly_report`;

const SQL_UNSUBSCRIBE = `
UPDATE mail_settings
   SET reminders = 0, monthly_report = 0
 WHERE unsubscribe_key = ?`;

export async function readMailSettings(userId, { db = getDatabase() } = {}) {
  const [row] = await readRows(db, SQL_READ, [userId]);
  return { reminders: row?.reminders === 1, monthlyReport: row?.monthly_report === 1 };
}

export async function saveMailSettings(userId, { reminders, monthlyReport }, { db = getDatabase(), makeKey = generateToken } = {}) {
  await write(db, SQL_SAVE, [userId, reminders ? 1 : 0, monthlyReport ? 1 : 0, makeKey()]);
  return readMailSettings(userId, { db });
}

// Stänger av båda för kontot med nyckeln. Svaret är false för en okänd nyckel.
export async function unsubscribe(key, { db = getDatabase() } = {}) {
  const { changes } = await write(db, SQL_UNSUBSCRIBE, [key]);
  return changes === 1;
}
