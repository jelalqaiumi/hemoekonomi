import { readRows, write } from './db.js';

// Den enda platsen som avgör rätten att läsa ett annat kontos budget (ARKITEKTUR.md,
// "Etapp 6.6a", "Rätten att läsa").

// Kontot vars budget userId får läsa just nu, eller null. Ägarens egen rad avgör, aldrig
// läsarens. Anropas först i en transaktion: låset gör att ett Nej, en borttagen koppling
// och ett raderat konto väntar på läsningen, och att läsningar som börjar efteråt nekas.
export async function budgetOwnerFor(db, userId) {
  const rows = await readRows(db, 'SELECT user_id FROM partner_links WHERE partner_id = ? AND shares = 1 FOR SHARE', [userId]);
  return rows.length === 0 ? null : rows[0].user_id;
}

// Kontots eget svar blir Nej, och dess väntande inbjudan slutar gälla.
export async function closeSharing(db, userId) {
  await write(db, 'UPDATE partner_links SET shares = 0 WHERE user_id = ?', [userId]);
  await forgetInvite(db, userId);
}

export async function forgetInvite(db, userId) {
  await write(db, 'DELETE FROM partner_invites WHERE user_id = ?', [userId]);
}
