import crypto from 'node:crypto';

import { sharedSummary } from '../core/shared.js';
import { NOT_LOGGED_IN_MESSAGE, isSessionActive } from './auth.js';
import { readRows, transaction, write } from './db.js';
import { shiftIso } from './time.js';

// Gemensamma utgifter (ARKITEKTUR.md, "Etapp 6.6b"). All SQL mot shared_entries finns här,
// utom steget och exporten. En lista är öppen när kontots koppling har samma link_id.

// Raderna skrivs också i partnerns konto, så båda taken gäller den som lägger in.
export const SHARED_LIMITS = Object.freeze({ listRows: 2000, ownRowsPerDay: 100 });

const DAY_MS = 24 * 60 * 60 * 1000;

const NOT_LOGGED_IN = Object.freeze({ status: 401, message: NOT_LOGGED_IN_MESSAGE });
const DONE = Object.freeze({ status: 204 });
const ENTRY_GONE = Object.freeze({ status: 404, message: 'Raden går inte att ta bort längre.' });
const LIST_FULL = Object.freeze({
  status: 400,
  message: 'Listan är full. Ta bort rader som du har lagt in, men tänk på att skulden räknas om. Eller börja med en tom lista: ta bort kopplingen och bjud in igen. Den gamla listan går att läsa, men skulden följer inte med.'
});
const TOO_MANY_TODAY = Object.freeze({ status: 429, message: 'Du har lagt in 100 rader det senaste dygnet. Försök igen senare.' });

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

const SQL_COUNT_ENTRIES = `
SELECT COUNT(CASE WHEN link_id = ? THEN 1 END) AS in_list, COUNT(CASE WHEN mine = 1 AND created_at > ? THEN 1 END) AS own_today
  FROM shared_entries WHERE user_id = ?`;

// Kontot, partnern och de tidigare partnerna, vars rader ändras när kontot tas bort eller byter adress.
const SQL_LOCK_WITH_PARTNERS = `
SELECT id, email FROM users
 WHERE id = ? OR id IN (SELECT user_id FROM partner_links WHERE partner_id = ?)
    OR id IN (SELECT user_id FROM shared_entries WHERE partner_id = ?)
 ORDER BY id FOR UPDATE`;

const SQL_LOCK_USER = 'SELECT id FROM users WHERE id = ? FOR UPDATE';

const SQL_LOCK_USERS = 'SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE';

// Den enda läsningen av raderna. Utöver den räknar addEntry dem.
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
    if (!lists.has(row.link_id)) {
      lists.set(row.link_id, { rows: [], latest: '' });
    }
    const list = lists.get(row.link_id);
    list.rows.push(row);
    if (row.created_at > list.latest) {
      list.latest = row.created_at;
    }
  }
  // Tiden för senast tillagda rad, och link_id så att ordningen alltid är densamma.
  const sortKey = ([linkId, { latest }]) => `${latest} ${linkId}`;
  const former = [...lists.entries()]
    .filter(([linkId]) => linkId !== link?.link_id)
    .sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1))
    .map(([linkId, { rows }]) => toList(linkId, rows[0].email, rows));
  return { shared: link === null ? null : toList(link.link_id, link.email, lists.get(link.link_id)?.rows ?? []), former };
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

// Låser kontot och alla som har rader om det, i id-ordning, så att två konton som ändrar i
// varandras rader väntar på varandra. Svaret är kontonas id och adress.
export async function lockWithPartners(db, userId) {
  return readRows(db, SQL_LOCK_WITH_PARTNERS, [userId, userId, userId]);
}

// Anropas under låsen i saveOnce. Svaret är { entry }, kontots egen rad, { refused } när ett tak
// är nått, eller { entry: null } när kopplingen med linkId inte är kontots. value är svaret från
// validateSharedDraft.
export async function addEntry(db, { userId, linkId, value, now, makeId = () => crypto.randomUUID() }) {
  const [count] = await readRows(db, SQL_COUNT_ENTRIES, [linkId, shiftIso(now, -DAY_MS), userId]);
  if (Number(count.in_list) >= SHARED_LIMITS.listRows) {
    return { refused: LIST_FULL };
  }
  if (Number(count.own_today) >= SHARED_LIMITS.ownRowsPerDay) {
    return { refused: TOO_MANY_TODAY };
  }
  const entryId = makeId();
  const { changes } = await write(db, SQL_INSERT_ENTRY, [
    userId, entryId, value.kind, value.name, value.amountOre, value.partnerShareOre, value.spentOn, now, linkId, userId, userId
  ]);
  return { entry: changes === 0 ? null : await readEntry(db, userId, entryId) };
}

export async function removeEntry(db, { userId, sessionToken, entryId, now }) {
  return transaction(db, async () => {
    await readRows(db, SQL_LOCK_USERS, [userId, await readPartnerId(db, userId) ?? userId]);
    if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
      return NOT_LOGGED_IN;
    }
    const { changes } = await write(db, SQL_DELETE_ENTRY, [entryId, userId, userId]);
    return changes === 0 ? ENTRY_GONE : DONE;
  });
}

// Bara kontots egen lista, och bara en avslutad.
export async function removeList(db, { userId, linkId }) {
  return transaction(db, async () => {
    // En tidigare partner som tar bort sitt konto ändrar i samma rader.
    await readRows(db, SQL_LOCK_USER, [userId]);
    const { changes } = await write(db, SQL_DELETE_LIST, [userId, linkId, userId]);
    return changes > 0;
  });
}

// En tidigare partner får inte se kontots nya adress.
export async function forgetFormerPartner(db, userId) {
  await write(db, SQL_FORGET_FORMER, [userId, userId]);
}
