import { calendarItems } from '../core/calendar.js';
import { shiftMonth } from '../core/dates.js';
import { getDatabase } from './db.js';
import { readMonth } from './months.js';

const CALENDAR_MONTHS = 12;
const LAST_MONTH = '9999-12';

// Månadens räkningar och fasta kostnader, och summan för den och de elva följande.
// readMonth läses en gång per månad, så undantag, hoppade månader och betalningar följer med.
export async function readCalendar(userId, month, { db = getDatabase() } = {}) {
  const months = [];
  let firstItems = null;
  for (let current = month; ; current = shiftMonth(current, 1)) {
    const items = calendarItems((await readMonth(userId, current, { db })).items);
    firstItems ??= items;
    months.push({
      month: current,
      amountOre: items.reduce((sum, { amountOre }) => sum + amountOre, 0),
      irregular: items.filter(({ interval }) => interval !== 'monthly').map(({ name }) => name)
    });
    if (months.length === CALENDAR_MONTHS || current === LAST_MONTH) {
      return { month, items: firstItems, months };
    }
  }
}
