import { contractsFromVersions } from '../core/contract.js';
import { monthOfIsoDate } from '../core/dates.js';
import { getDatabase, readRows } from './db.js';

const SQL_VERSIONS = `
SELECT series_id, kind, name, amount_ore, category, interval, from_month, to_month, binding_until
  FROM templates
 WHERE user_id = ?
 ORDER BY series_id, from_month`;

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
    bindingUntil: row.binding_until
  };
}

// De återkommande posterna som gäller i dagens månad, med prishistoriken.
export async function readContracts(userId, today, { db = getDatabase() } = {}) {
  const rows = await readRows(db, SQL_VERSIONS, [userId]);
  return contractsFromVersions(rows.map(toVersion), monthOfIsoDate(today));
}
