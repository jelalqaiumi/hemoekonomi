import { readUpcomingBills } from './bills.js';
import { getDatabase } from './db.js';

// Sömmen för påminnelser (ARKITEKTUR.md del 13, "Påminnelserna"): den enda
// funktion som samlar förekomsterna med påminnelse för ett konto. En
// e-posttjänst som läggs till senare anropar den och skriver ingen egen regel.

const REMINDER_STATUSES = Object.freeze(['paminnelse', 'forfallen']);

export async function collectReminders(userId, today, { db = getDatabase() } = {}) {
  return (await readUpcomingBills(userId, today, { db }))
    .filter((occurrence) => REMINDER_STATUSES.includes(occurrence.status))
    .map((occurrence) => ({
      key: occurrence.id,
      name: occurrence.name,
      amountOre: occurrence.amountOre,
      dueDate: occurrence.dueDate,
      status: occurrence.status,
      category: occurrence.category
    }));
}
