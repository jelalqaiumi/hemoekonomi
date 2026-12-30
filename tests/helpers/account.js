import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { todayIso } from '../../src/core/dates.js';
import { confirmRegistration, createSession, generateToken, logIn, requestCode, sessionCookie } from '../../src/server/auth.js';
import { readRows } from '../../src/server/db.js';

export const TEST_PASSWORD = 'ett-langt-losenord';

let ipCounter = 0;

// En egen adress per anrop, så att taken per IP-adress inte nås av en testfil.
function nextIp() {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

// Det gemensamma sättet att få ett inloggat konto (ARKITEKTUR.md del 14). Finns
// kontot loggas det in, annars skapas det med en kod. Rör varken fetch, console
// eller miljön.
export async function signIn(db, { email, now, today = todayIso(), ip = nextIp(), password = TEST_PASSWORD }) {
  const users = await readRows(db, 'SELECT id FROM users WHERE email = ?', [email.trim().toLowerCase()]);
  const signedIn = users.length > 0
    ? await logIn(db, { email, password, ip, now })
    : await createAccount(db, { email, password, ip, now, today });
  assert.equal(signedIn.status, 204, JSON.stringify(signedIn));
  return { token: signedIn.token, cookie: sessionCookie(signedIn.token).split(';')[0] };
}

// En ny session för ett konto som testet bara har id:t till.
export function sessionFor(db, userId, now) {
  return createSession(db, userId, now, randomUUID, generateToken);
}

async function createAccount(db, { email, password, ip, now, today }) {
  let code = null;
  const requested = await requestCode(db, {
    email,
    password,
    ip,
    now,
    send: async (_, sentCode) => {
      code = sentCode;
      return 'sent';
    }
  });
  assert.equal(requested.status, 202, JSON.stringify(requested));
  return confirmRegistration(db, { token: requested.token, code, now, today });
}
