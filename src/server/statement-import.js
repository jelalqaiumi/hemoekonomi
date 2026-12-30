import { getDatabase, readRows, transaction } from './db.js';
import { addMonthItem } from './months.js';

// Posterna som användaren har valt ur ett kontoutdrag (ARKITEKTUR.md, "Etapp 6.4").
// Filen läses i webbläsaren och når aldrig servern.

// Så många av de senaste posterna räcker för förslagen på kategori.
const SQL_CATEGORY_HISTORY = `
SELECT name, kind, category
  FROM month_items
 WHERE user_id = ?
 ORDER BY created_at DESC, id DESC
 LIMIT 1000`;

export async function readCategoryHistory(userId, { db = getDatabase() } = {}) {
  const rows = await readRows(db, SQL_CATEGORY_HISTORY, [userId]);
  return rows.map(({ name, kind, category }) => ({ name, kind, category }));
}

// Alla eller ingen. Ger id:t på den första.
export async function importItems(userId, month, items, { db = getDatabase(), now } = {}) {
  return await transaction(db, async () => {
    let firstId = null;
    for (const item of items) {
      const { id } = await addMonthItem(userId, month, item, { db, now });
      firstId ??= id;
    }
    return firstId;
  });
}
