import crypto from 'node:crypto';

import { isSessionActive } from './auth.js';
import { readRows, transaction, write } from './db.js';

// Enda ägaren av tabellen save_requests (ARKITEKTUR.md, "Etapp 5", "Id:t på
// servern"): webbläsaren kan skicka om ett POST vars svar tappades, och samma id
// får bara ge en rad.

export const SAVE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const KEPT_MS = 7 * 24 * 60 * 60 * 1000;

const SQL_LOCK_USER = 'SELECT id FROM users WHERE id = ? FOR UPDATE';

const SQL_LOCK_USERS = 'SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE';

const SQL_DELETE_OLD = 'DELETE FROM save_requests WHERE user_id = ? AND created_at < ?';

const SQL_SAVE_REQUEST = 'SELECT content_hash, row_id FROM save_requests WHERE user_id = ? AND save_id = ?';

const SQL_INSERT_SAVE_REQUEST = `
INSERT INTO save_requests (user_id, save_id, content_hash, row_id, created_at)
VALUES (?, ?, ?, ?, ?)`;

// create: async () => { id, result }, där id är null när ingen rad skapades.
// find: async (id) => result | null, i samma form som result ovan.
// alsoLock är ett andra konto som create skriver i. Båda låses då i samma ordning, så att två
// partner som sparar samtidigt väntar på varandra i stället för att låsa fast sig.
// sessionToken skickas när create skriver i en annans konto: sessionen prövas då igen under låset,
// också utan saveId.
// Ger { result }, { rejected: 'changed' }, { rejected: 'removed' } eller { rejected: 'signedOut' }.
export async function saveOnce(db, { userId, saveId, pathname, value, now, alsoLock = null, sessionToken = null }, { create, find }) {
  if (saveId === null && sessionToken === null) {
    return { result: (await create()).result };
  }
  const contentHash = crypto.createHash('sha256').update(`${pathname}\n${JSON.stringify(value)}`).digest('hex');
  return await transaction(db, async () => {
    // Låset är först: två samtidiga anrop med samma id väntar på varandra, och två
    // nya kategorier kan inte låsa varandra genom främmande nyckeln till users.
    if (alsoLock === null) {
      await readRows(db, SQL_LOCK_USER, [userId]);
    } else {
      await readRows(db, SQL_LOCK_USERS, [userId, alsoLock]);
    }
    if (sessionToken !== null && !(await isSessionActive(db, { userId, sessionToken, now }))) {
      return { rejected: 'signedOut' };
    }
    if (saveId === null) {
      return { result: (await create()).result };
    }
    await write(db, SQL_DELETE_OLD, [userId, new Date(Date.parse(now) - KEPT_MS).toISOString()]);
    const earlier = await readRows(db, SQL_SAVE_REQUEST, [userId, saveId]);
    if (earlier.length > 0) {
      if (earlier[0].content_hash !== contentHash) {
        return { rejected: 'changed' };
      }
      const result = await find(earlier[0].row_id);
      return result === null ? { rejected: 'removed' } : { result };
    }
    const { id, result } = await create();
    if (id !== null) {
      await write(db, SQL_INSERT_SAVE_REQUEST, [userId, saveId, contentHash, id, now]);
    }
    return { result };
  });
}
