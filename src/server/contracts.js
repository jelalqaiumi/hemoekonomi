import { contractsFromVersions } from '../core/contract.js';
import { monthOfIsoDate, nowIso } from '../core/dates.js';
import { getDatabase, readRows, write } from './db.js';

const SQL_VERSIONS = `
SELECT series_id, kind, name, amount_ore, category, interval, from_month, to_month, binding_until, start_date, is_bill
  FROM templates
 WHERE user_id = ?
 ORDER BY series_id, from_month`;

const SQL_CHECKS = `
SELECT series_id, used, answered_on
  FROM subscription_checks
 WHERE user_id = ?`;

const SQL_UPSERT_CHECK = `
INSERT INTO subscription_checks (user_id, series_id, used, answered_on, created_at)
SELECT t.user_id, t.series_id, ?::smallint, ?, ?
  FROM templates t
 WHERE t.user_id = ?
   AND t.series_id = ?
   AND t.kind = 'expense'
 LIMIT 1
    ON CONFLICT (user_id, series_id)
    DO UPDATE SET used = excluded.used, answered_on = excluded.answered_on, created_at = excluded.created_at`;

function toVersion(row) {
  return {
    seriesId: row.series_id,
    kind: row.kind,
    name: row.name,
    category: row.category,
    amountOre: row.amount_ore,
    interval: row.interval,
    fromMonth: row.from_month,
    toMonth: row.to_month,
    bindingUntil: row.binding_until,
    startDate: row.start_date,
    isBill: row.is_bill === 1
  };
}

// De återkommande posterna som gäller i dagens månad, med prishistoriken och det
// senaste svaret på kvartalsfrågan.
export async function readContracts(userId, today, { db = getDatabase() } = {}) {
  const rows = await readRows(db, SQL_VERSIONS, [userId]);
  const checks = new Map((await readRows(db, SQL_CHECKS, [userId])).map((row) => [
    row.series_id,
    { used: row.used === 1, answeredOn: row.answered_on }
  ]));
  return contractsFromVersions(rows.map(toVersion), monthOfIsoDate(today))
    .map((contract) => ({ ...contract, usage: checks.get(contract.seriesId) ?? null }));
}

// Ger false när kontot inte har någon utgift med serien.
export async function setUsage(userId, seriesId, used, answeredOn, { db = getDatabase(), now = nowIso() } = {}) {
  const result = await write(db, SQL_UPSERT_CHECK, [used ? 1 : 0, answeredOn, now, userId, seriesId]);
  return result.changes > 0;
}
