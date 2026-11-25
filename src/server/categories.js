import crypto from 'node:crypto';

import { resolveCategories } from '../core/category.js';
import { nowIso } from '../core/dates.js';
import { getDatabase, readRows, write } from './db.js';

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

export async function addCategory(userId, value, { db = getDatabase(), now = nowIso(), makeId = () => crypto.randomUUID() } = {}) {
  const id = makeId();
  await write(db, SQL_INSERT_CATEGORY, [id, userId, value.type, value.name, value.icon, value.color, now]);
  const categories = await readCategories(userId, { db });
  return categories.find((category) => category.key === id);
}
