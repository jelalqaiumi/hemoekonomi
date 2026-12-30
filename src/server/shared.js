import crypto from 'node:crypto';

import { sharedSummary } from '../core/shared.js';
import { readRows, transaction, write } from './db.js';

// Gemensamma utgifter (ARKITEKTUR.md, "Etapp 6.6b"). All SQL mot shared_entries finns här,
// utom steget och exporten. En lista är öppen när kontots koppling har samma link_id.

const SQL_OWN_ENTRIES = `
SELECT s.entry_id, s.link_id, s.mine, s.kind, s.name, s.amount_ore, s.partner_share_ore, s.spent_on, s.created_at, u.email
  FROM shared_entries s LEFT JOIN users u ON u.id = s.partner_id
 WHERE s.user_id = ?
 ORDER BY s.spent_on DESC, s.created_at DESC, s.entry_id DESC`;

const SQL_OWN_LINK = `
SELECT l.link_id, l.partner_id, u.email FROM partner_links l JOIN users u ON u.id = l.partner_id WHERE l.user_id = ?`;

// Kopplingen har en rad åt varje håll, så satsen ger två rader eller ingen.
const SQL_INSERT_ENTRY = `
INSERT INTO shared_entries (user_id, partner_id, link_id, mine, entry_id, kind, name, amount_ore, partner_share_ore, spent_on, created_at)
SELECT l.user_id, l.partner_id, l.link_id, CASE WHEN l.user_id = ? THEN 1 ELSE 0 END, ?, ?, ?, ?, ?, ?, ?
  FROM partner_links l
 WHERE l.link_id = ? AND (l.user_id = ? OR l.partner_id = ?)`;

// Bådas rader, men bara i den öppna listan och bara den utgift kontot själv har betalat.
const SQL_DELETE_ENTRY = `
DELETE FROM shared_entries
 WHERE entry_id = ? AND link_id IN (SELECT link_id FROM partner_links WHERE user_id = ?)
   AND entry_id IN (SELECT entry_id FROM shared_entries WHERE user_id = ? AND mine = 1)`;

const SQL_DELETE_LIST = `
DELETE FROM shared_entries
 WHERE user_id = ? AND link_id = ? AND link_id NOT IN (SELECT link_id FROM partner_links WHERE user_id = ?)`;

const SQL_FORGET_FORMER = `
UPDATE shared_entries SET partner_id = NULL
 WHERE partner_id = ? AND link_id NOT IN (SELECT link_id FROM partner_links WHERE user_id = ?)`;

const SQL_LOCK_USERS = 'SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE';

// Den enda läsningen av tabellen.
async function readOwnEntries(db, userId) {
  return readRows(db, SQL_OWN_ENTRIES, [userId]);
}

async function readOwnLink(db, userId) {
  return (await readRows(db, SQL_OWN_LINK, [userId]))[0] ?? null;
}

function toEntry(row) {
  return {
    id: row.entry_id,
    mine: row.mine === 1,
    kind: row.kind,
    name: row.name,
    amountOre: row.amount_ore,
    partnerShareOre: row.partner_share_ore,
    spentOn: row.spent_on
  };
}

function toList(linkId, email, rows) {
  const entries = rows.map(toEntry);
  return { linkId, email, summary: sharedSummary(entries), entries };
}

// shared är listan med den nuvarande partnern, eller null. former är de avslutade listorna,
// den med senast tillagda rad först.
export async function readShared(db, userId) {
  const link = await readOwnLink(db, userId);
  const lists = new Map();
  for (const row of await readOwnEntries(db, userId)) {
    lists.set(row.link_id, [...(lists.get(row.link_id) ?? []), row]);
  }
  // Tiden för senast tillagda rad, och link_id så att ordningen alltid är densamma.
  const sortKey = ([linkId, rows]) => `${rows.map((row) => row.created_at).sort().at(-1)} ${linkId}`;
  const former = [...lists.entries()]
    .filter(([linkId]) => linkId !== link?.link_id)
    .sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))
    .map(([linkId, rows]) => toList(linkId, rows[0].email, rows));
  return { shared: link === null ? null : toList(link.link_id, link.email, lists.get(link.link_id) ?? []), former };
}

// Saldot i den öppna listan.
export async function readBalance(db, userId, linkId) {
  const rows = await readOwnEntries(db, userId);
  return sharedSummary(rows.filter((row) => row.link_id === linkId).map(toEntry)).balanceOre;
}

export async function readEntry(db, userId, entryId) {
  const row = (await readOwnEntries(db, userId)).find((candidate) => candidate.entry_id === entryId);
  return row === undefined ? null : toEntry(row);
}

// Partnern ur kontots egen koppling: båda kontona låses innan något skrivs.
export async function readPartnerId(db, userId) {
  return (await readOwnLink(db, userId))?.partner_id ?? null;
}

// Svarar med kontots egen rad, eller null när kopplingen med linkId inte är kontots.
// value är svaret från validateSharedDraft.
export async function addEntry(db, { userId, linkId, value, now, makeId = () => crypto.randomUUID() }) {
  const entryId = makeId();
  const { changes } = await write(db, SQL_INSERT_ENTRY, [
    userId, entryId, value.kind, value.name, value.amountOre, value.partnerShareOre, value.spentOn, now, linkId, userId, userId
  ]);
  return changes === 0 ? null : readEntry(db, userId, entryId);
}

export async function removeEntry(db, { userId, entryId }) {
  return transaction(db, async () => {
    await readRows(db, SQL_LOCK_USERS, [userId, await readPartnerId(db, userId) ?? userId]);
    const { changes } = await write(db, SQL_DELETE_ENTRY, [entryId, userId, userId]);
    return changes > 0;
  });
}

// Bara kontots egen lista, och bara en avslutad.
export async function removeList(db, { userId, linkId }) {
  const { changes } = await write(db, SQL_DELETE_LIST, [userId, linkId, userId]);
  return changes > 0;
}

// En tidigare partner får inte se kontots nya adress.
export async function forgetFormerPartner(db, userId) {
  await write(db, SQL_FORGET_FORMER, [userId, userId]);
}
