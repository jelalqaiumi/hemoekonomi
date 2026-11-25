import { nowIso } from '../core/dates.js';
import { noticeText } from '../core/notice.js';
import { getDatabase, readRows, write } from './db.js';

// Engångsnotiserna per konto (ARKITEKTUR.md del 13, "Engångsnotisen om
// räkningarna", "Var visad sparas").

const SQL_UNSHOWN = `
SELECT kind, month
  FROM account_notices
 WHERE user_id = ?
   AND shown_at IS NULL
 ORDER BY created_at, id`;

const SQL_MARK_SHOWN = `
UPDATE account_notices
   SET shown_at = COALESCE(shown_at, ?)
 WHERE user_id = ?
   AND kind = ?`;

export async function readNotices(userId, { db = getDatabase() } = {}) {
  const rows = await readRows(db, SQL_UNSHOWN, [userId]);
  return rows.map((row) => ({ kind: row.kind, text: noticeText(row.kind, row.month) }));
}

export async function markNoticeShown(userId, kind, { db = getDatabase(), now = nowIso() } = {}) {
  const result = await write(db, SQL_MARK_SHOWN, [now, userId, kind]);
  return result.changes > 0;
}
