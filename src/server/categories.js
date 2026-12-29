import crypto from 'node:crypto';

import {
  GOALS_CATEGORY_KEY,
  STANDARD_CATEGORIES,
  budgetRemovedText,
  checkCategoryNameFree,
  checkMoveTarget,
  findCategory,
  resolveCategories,
  validateCategoryChange
} from '../core/category.js';
import { isValidIsoDate, monthOfIsoDate, nowIso } from '../core/dates.js';
import { getDatabase, readRows, transaction, write } from './db.js';

// Kontots kategorier: standardkategorierna sammanslagna med kontots
// inställningar och egna kategorier (ARKITEKTUR.md del 13, spec delsteg 1).

const SQL_SETTINGS = `
SELECT category_key, hidden, name, icon, color
  FROM category_settings
 WHERE user_id = ?
 ORDER BY category_key`;

const SQL_CUSTOM = `
SELECT id, type, name, icon, color, hidden
  FROM categories
 WHERE user_id = ?
 ORDER BY id`;

// Kontots rad i users låses av addCategory och changeCategory, så att två
// samtidiga anrop som ger samma namn inte båda läser listan före den andras
// skrivning (beslut 45). En ny kategori har ingen egen rad att låsa.
const SQL_LOCK_USER = 'SELECT id FROM users WHERE id = ? FOR UPDATE';

const SQL_INSERT_CATEGORY = `
INSERT INTO categories (id, user_id, type, name, icon, color, hidden, created_at)
VALUES (?, ?, ?, ?, ?, ?, 0, ?)`;

export async function readCategories(userId, { db = getDatabase() } = {}) {
  const settings = await readRows(db, SQL_SETTINGS, [userId]);
  const custom = await readRows(db, SQL_CUSTOM, [userId]);
  return resolveCategories(
    settings.map((row) => ({
      key: row.category_key,
      hidden: row.hidden === 1,
      name: row.name,
      icon: row.icon,
      color: row.color
    })),
    custom.map((row) => ({
      id: row.id,
      type: row.type,
      name: row.name,
      icon: row.icon,
      color: row.color,
      hidden: row.hidden === 1
    }))
  );
}

// Bara en egen kategori: en standardkategori har ingen rad att läsa igen.
export async function readCategory(userId, categoryId, { db = getDatabase() } = {}) {
  const categories = await readCategories(userId, { db });
  return categories.find((category) => category.key === categoryId && !category.standard) ?? null;
}

export async function addCategory(userId, value, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  return await transaction(db, async () => {
    await readRows(db, SQL_LOCK_USER, [userId]);
    const categories = await readCategories(userId, { db });
    const free = checkCategoryNameFree(value.name, categories, null);
    if (free.message !== undefined) {
      return { status: 'invalid', errors: [{ field: 'name', message: free.message }] };
    }
    const id = makeId();
    await write(db, SQL_INSERT_CATEGORY, [id, userId, value.type, value.name, value.icon, value.color, now]);
    const category = (await readCategories(userId, { db })).find((candidate) => candidate.key === id);
    return { status: 'created', category };
  });
}

// Användningen per kategori (paket 7): posts är raderna i month_items plus
// antalet serier i templates, och budgetMonths är månaderna med ett tak.
const SQL_USAGE_ITEMS = `
SELECT category, COUNT(*) AS n
  FROM month_items
 WHERE user_id = ?
 GROUP BY category`;

const SQL_USAGE_SERIES = `
SELECT category, COUNT(DISTINCT series_id) AS n
  FROM templates
 WHERE user_id = ?
 GROUP BY category`;

const SQL_USAGE_BUDGETS = `
SELECT category, month
  FROM budgets
 WHERE user_id = ?
 ORDER BY month`;

export async function readCategoryUsage(userId, { db = getDatabase() } = {}) {
  const categories = await readCategories(userId, { db });
  const usage = {};
  for (const category of categories) {
    usage[category.key] = { posts: 0, budgetMonths: [] };
  }
  // En rad med en nyckel som inte finns i listan räknas inte.
  for (const sql of [SQL_USAGE_ITEMS, SQL_USAGE_SERIES]) {
    for (const row of await readRows(db, sql, [userId])) {
      if (Object.hasOwn(usage, row.category)) {
        usage[row.category].posts += row.n;
      }
    }
  }
  for (const row of await readRows(db, SQL_USAGE_BUDGETS, [userId])) {
    if (Object.hasOwn(usage, row.category)) {
      usage[row.category].budgetMonths.push(row.month);
    }
  }
  return usage;
}

// Kolumnerna en ändring kan skriva. Bara de som står i värdet från
// validateCategoryChange skrivs.
const CHANGE_COLUMNS = Object.freeze(['hidden', 'name', 'icon', 'color']);

// Värdena som de lagras: hidden som 1 eller 0, och för en standardkategori ett
// namn, en ikon eller en färg lika med standardvärdet som NULL, så att en
// framtida ändring av standardvärdet når den som inte har ändrat det.
function storedValues(value, standardRow) {
  const stored = {};
  for (const column of CHANGE_COLUMNS) {
    if (!Object.hasOwn(value, column)) {
      continue;
    }
    if (column === 'hidden') {
      stored.hidden = value.hidden ? 1 : 0;
    } else if (standardRow !== undefined && value[column] === standardRow[column]) {
      stored[column] = null;
    } else {
      stored[column] = value[column];
    }
  }
  return stored;
}

export async function changeCategory(userId, key, change, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  return await transaction(db, async () => {
    await readRows(db, SQL_LOCK_USER, [userId]);
    const categories = await readCategories(userId, { db });
    const category = findCategory(categories, key);
    if (category === null) {
      return { status: 'notFound' };
    }
    const result = validateCategoryChange(change, category);
    if (!result.ok) {
      return { status: 'invalid', errors: result.errors };
    }
    if (Object.hasOwn(result.value, 'name')) {
      const free = checkCategoryNameFree(result.value.name, categories, key);
      if (free.message !== undefined) {
        return { status: 'invalid', errors: [{ field: 'name', message: free.message }] };
      }
    }

    const standardRow = STANDARD_CATEGORIES.find((row) => row.key === key);
    const stored = storedValues(result.value, standardRow);
    const columns = Object.keys(stored);
    if (standardRow !== undefined) {
      const inserted = { hidden: 0, name: null, icon: null, color: null, ...stored };
      await write(
        db,
        `INSERT INTO category_settings (id, user_id, category_key, hidden, name, icon, color, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, category_key) DO UPDATE SET ${columns.map((column) => `${column} = EXCLUDED.${column}`).join(', ')}`,
        [makeId(), userId, key, inserted.hidden, inserted.name, inserted.icon, inserted.color, now]
      );
    } else {
      await write(
        db,
        `UPDATE categories SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE user_id = ? AND id = ?`,
        [...columns.map((column) => stored[column]), userId, key]
      );
    }

    return { status: 'changed', category: findCategory(await readCategories(userId, { db }), key) };
  });
}

const SQL_LOCK_CATEGORIES = `
SELECT id
  FROM categories
 WHERE user_id = ?
   AND id IN (?, ?)
 ORDER BY id
   FOR UPDATE`;

const SQL_MOVE_MONTH_ITEMS = 'UPDATE month_items SET category = ? WHERE user_id = ? AND category = ?';
const SQL_MOVE_TEMPLATES = 'UPDATE templates SET category = ? WHERE user_id = ? AND category = ?';

// Målets tak i månaden, när både den borttagna kategorin och målet har tak där.
const SQL_CONFLICT_BUDGET = `
SELECT target.amount_ore
  FROM budgets target
  JOIN budgets removed
    ON removed.user_id = target.user_id
   AND removed.month = target.month
 WHERE target.user_id = ?
   AND target.category = ?
   AND removed.category = ?
   AND target.month = ?`;

// Den borttagnas tak tas bort i varje månad där målet har ett tak.
const SQL_DELETE_CONFLICTING_BUDGETS = `
DELETE FROM budgets
 WHERE user_id = ?
   AND category = ?
   AND month IN (SELECT month FROM budgets WHERE user_id = ? AND category = ?)`;

const SQL_MOVE_BUDGETS = 'UPDATE budgets SET category = ? WHERE user_id = ? AND category = ?';

const SQL_DELETE_CATEGORY = 'DELETE FROM categories WHERE user_id = ? AND id = ?';

export async function removeCategory(userId, key, target, today, { db = getDatabase() } = {}) {
  if (!isValidIsoDate(today)) {
    throw new RangeError(`removeCategory kräver today på formen ÅÅÅÅ-MM-DD, fick "${String(today)}".`);
  }
  return await transaction(db, async () => {
    // Raderna för den borttagna kategorin och ett eget mål låses i id-ordning.
    // Ett mål som inte är en sträng kan inte vara en rad i categories.
    await readRows(db, SQL_LOCK_CATEGORIES, [userId, key, typeof target === 'string' ? target : key]);

    const categories = await readCategories(userId, { db });
    const category = findCategory(categories, key);
    if (category === null) {
      return { status: 'notFound' };
    }
    if (category.reserve || category.key === GOALS_CATEGORY_KEY) {
      return { status: 'permanent' };
    }
    if (category.standard) {
      return { status: 'standard' };
    }

    let budgetNotice = null;
    const usage = (await readCategoryUsage(userId, { db }))[key];
    if (usage.posts > 0 || usage.budgetMonths.length > 0) {
      const checked = checkMoveTarget(target, category, categories);
      if (checked.message !== undefined) {
        return { status: 'invalid', errors: [{ field: 'target', message: checked.message }] };
      }
      const targetKey = checked.value;

      await write(db, SQL_MOVE_MONTH_ITEMS, [targetKey, userId, key]);
      await write(db, SQL_MOVE_TEMPLATES, [targetKey, userId, key]);

      const conflict = await readRows(db, SQL_CONFLICT_BUDGET, [userId, targetKey, key, monthOfIsoDate(today)]);
      await write(db, SQL_DELETE_CONFLICTING_BUDGETS, [userId, key, userId, targetKey]);
      await write(db, SQL_MOVE_BUDGETS, [targetKey, userId, key]);

      if (conflict.length > 0) {
        budgetNotice = budgetRemovedText(category.name, findCategory(categories, targetKey).name, conflict[0].amount_ore);
      }
    }

    await write(db, SQL_DELETE_CATEGORY, [userId, key]);
    return { status: 'removed', budgetNotice };
  });
}
