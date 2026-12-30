import crypto from 'node:crypto';

import { stockholmDay } from '../core/dates.js';
import { readRows, write } from './db.js';
import { runDailyMailings } from './mailings.js';

// Dagens utskick, som startas utifrån med en nyckel (ARKITEKTUR.md, "Paket 5.8"). Nyckeln
// på servern är den enda inställningen: utan den finns varken vägen, kortet eller policytexterna.
export const MAILING_JOB_KEY_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
export const MAILING_JOB_PAUSE_MS = 600000;
export const MAILING_DELAY_MS = 259200000;
export const MAILING_KEY_WARNING = 'Utskicken är avstängda: MAILING_JOB_KEY ska ha 43 till 128 tecken, bara a-z, A-Z, 0-9, - och _.';

const JOB_NAME = 'mailings';
const SCHEME = 'Bearer ';

const SQL_SAVE_RUN = `
INSERT INTO job_runs (name, finished_at)
VALUES (?, ?)
    ON CONFLICT (name) DO UPDATE SET finished_at = excluded.finished_at`;

const SQL_READ_RUN = 'SELECT finished_at FROM job_runs WHERE name = ?';

function configuredKey(env) {
  return typeof env.MAILING_JOB_KEY === 'string' ? env.MAILING_JOB_KEY.trim() : '';
}

export function mailingJobKey(env = process.env) {
  const key = configuredKey(env);
  return MAILING_JOB_KEY_PATTERN.test(key) ? key : null;
}

export function isMailingOn(env = process.env) {
  return mailingJobKey(env) !== null;
}

export function isMailingKeyMalformed(env = process.env) {
  return configuredKey(env) !== '' && !isMailingOn(env);
}

function hash(text) {
  return crypto.createHash('sha256').update(text).digest();
}

// Hasharna är lika långa, så varken tiden eller längden säger något om nyckeln.
export function matchesJobKey(authorization, env = process.env) {
  const key = mailingJobKey(env);
  if (key === null || typeof authorization !== 'string' || !authorization.startsWith(SCHEME)) {
    return false;
  }
  return crypto.timingSafeEqual(hash(authorization.slice(SCHEME.length)), hash(key));
}

// Ger job(db, { now }) => 204 eller 502. Ett anrop under en körning får dess svar, och
// strax efter den ges samma svar igen. En körning som kastade minns inte.
export function createMailingJob({ run = runDailyMailings } = {}) {
  let running = null;
  let last = null;

  async function runOnce(db, now) {
    const { sent, unknown, refused, failed, skipped, stopped } = await run(db, { today: stockholmDay(now), now });
    // Ett nej om en mottagare räknas inte: det får inte säga till alla att mejlen står still.
    const status = sent === 0 && (stopped || failed + unknown > 0) ? 502 : 204;
    if (status === 204) {
      await write(db, SQL_SAVE_RUN, [JOB_NAME, now]);
    }
    const limitText = stopped ? ' Körningen stannade: ett tak nåddes eller mejltjänsten svarade inte som den ska. Resten tas vid nästa körning.' : '';
    console.log(`Utskick: ${sent} skickade, ${unknown} okända, ${refused} nekade, ${failed} misslyckade, ${skipped} hoppades över.${limitText}`);
    last = { time: Date.parse(now), status };
    return status;
  }

  return async function job(db, { now }) {
    if (running !== null) {
      return running;
    }
    // Beloppet: en klocka som ställs tillbaka långt får inte stoppa jobbet tills den hinner ikapp.
    if (last !== null && Math.abs(Date.parse(now) - last.time) < MAILING_JOB_PAUSE_MS) {
      return last.status;
    }
    running = runOnce(db, now);
    try {
      return await running;
    } finally {
      running = null;
    }
  };
}

export const runMailingJob = createMailingJob();

export async function areMailingsDelayed(db, { now }) {
  const [row] = await readRows(db, SQL_READ_RUN, [JOB_NAME]);
  return row === undefined || Date.parse(now) - Date.parse(row.finished_at) > MAILING_DELAY_MS;
}
