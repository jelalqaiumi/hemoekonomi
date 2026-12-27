import assert from 'node:assert/strict';

import { todayIso } from '../../src/core/dates.js';
import { logIn, requestCode, sessionCookie } from '../../src/server/auth.js';

let ipCounter = 0;

// En egen adress per anrop, så att taken per IP-adress inte nås av en testfil.
function nextIp() {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

// Det gemensamma sättet att få ett inloggat konto (ARKITEKTUR.md del 14). Finns
// kontot loggas det in, annars skapas det. Rör varken fetch, console eller miljön.
export async function signIn(db, { email, now, today = todayIso(), ip = nextIp() }) {
  let code = null;
  const requested = await requestCode(db, {
    email,
    ip,
    now,
    send: async (_, sentCode) => {
      code = sentCode;
      return 'sent';
    }
  });
  assert.equal(requested.status, 202, JSON.stringify(requested));
  const loggedIn = await logIn(db, { token: requested.token, code, now, today });
  assert.equal(loggedIn.status, 204, JSON.stringify(loggedIn));
  return { token: loggedIn.token, cookie: sessionCookie(loggedIn.token).split(';')[0] };
}
