import crypto from 'node:crypto';

import { NOT_LOGGED_IN_MESSAGE, isSessionActive, normalizeEmail } from './auth.js';
import { getDatabase, readRows, transaction, write } from './db.js';
import { logError } from './log.js';

// Recensionerna (ARKITEKTUR.md, "Recensioner"): kontots egen, ägarens lista och de godkända
// i minnet. userId och sessionToken kommer alltid ur sessionen, som prövas igen efter låset
// på users, liksom vem som är ägare: kroppen kan ha dröjt.

export const REVIEWS_SHOWN = 12;
export const REVIEWS_REREAD_MS = 180000;

const LISTED_PER_STATUS = 100;

export const REVIEW_MESSAGES = Object.freeze({
  ownerCannotWrite: 'Kontot som godkänner recensioner kan inte skriva en egen.',
  ownerCannotApprove: 'Du kan inte godkänna din egen recension.',
  notFound: 'Recensionen finns inte.',
  invalidStatus: 'Ogiltigt val.',
  changed: 'Recensionen har ändrats eller tagits bort. Listan är hämtad på nytt.'
});

const NOT_LOGGED_IN = Object.freeze({ status: 401, message: NOT_LOGGED_IN_MESSAGE });
// Utan message: hanteraren svarar som för en okänd väg.
const NOT_OWNER = Object.freeze({ status: 404 });
const DONE = Object.freeze({ status: 204 });

export const OWNER_CANNOT_WRITE = Object.freeze({ status: 403, message: REVIEW_MESSAGES.ownerCannotWrite });

const SQL_LOCK_USER = 'SELECT email FROM users WHERE id = ? FOR UPDATE';
const SQL_OWN_REVIEW = 'SELECT stars, name, body, status, updated_at FROM reviews WHERE user_id = ?';

const SQL_SAVE = `
INSERT INTO reviews (user_id, id, stars, name, body, status, created_at, updated_at, decided_at)
VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, NULL)
ON CONFLICT (user_id) DO UPDATE
  SET id = excluded.id, stars = excluded.stars, name = excluded.name, body = excluded.body,
      status = 'waiting', updated_at = excluded.updated_at, decided_at = NULL
  WHERE (reviews.stars, reviews.name, reviews.body) IS DISTINCT FROM (excluded.stars, excluded.name, excluded.body)`;

// Väntande äldst först, godkända och nekade senast avgjorda först. En enda sats, så att en
// recension aldrig står på två ställen.
const SQL_OWNER_LIST = `
SELECT id, stars, name, body, status, updated_at, total
  FROM (SELECT id, stars, name, body, status, updated_at,
               COUNT(*) OVER (PARTITION BY status)::int AS total,
               ROW_NUMBER() OVER (
                 PARTITION BY status
                 ORDER BY CASE WHEN status = 'waiting' THEN updated_at END, decided_at DESC, id
               ) AS place
          FROM reviews WHERE user_id <> ?) listed
 WHERE place <= ${LISTED_PER_STATUS}
 ORDER BY CASE status WHEN 'waiting' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, place`;

// Ägarens egen visas aldrig: ett konto kan bli ägare efter att recensionen godkändes.
const SQL_PUBLISHED = `
SELECT r.stars, r.name, r.body
  FROM reviews r JOIN users u ON u.id = r.user_id
 WHERE r.status = 'approved' AND u.email <> ?
 ORDER BY r.decided_at DESC, r.id
 LIMIT ${REVIEWS_SHOWN}`;

function ownerEmail(env) {
  return normalizeEmail(env.REVIEW_OWNER_EMAIL);
}

export function isReviewOwner(email, env = process.env) {
  const owner = ownerEmail(env);
  return owner !== '' && normalizeEmail(email) === owner;
}

export async function readReview(db, userId) {
  const rows = await readRows(db, SQL_OWN_REVIEW, [userId]);
  if (rows.length === 0) {
    return null;
  }
  const { updated_at: updatedAt, ...review } = rows[0];
  return { ...review, updatedAt };
}

// Kontots adress efter låset, eller null när sessionen inte gäller längre.
async function lockedEmail(db, { userId, sessionToken, now }) {
  const users = await readRows(db, SQL_LOCK_USER, [userId]);
  return users.length === 1 && await isSessionActive(db, { userId, sessionToken, now }) ? users[0].email : null;
}

export async function saveReview(db, { userId, sessionToken, value, now, makeId = () => crypto.randomUUID() }) {
  return transaction(db, async () => {
    const email = await lockedEmail(db, { userId, sessionToken, now });
    if (email === null) {
      return NOT_LOGGED_IN;
    }
    if (isReviewOwner(email)) {
      return OWNER_CANNOT_WRITE;
    }
    await write(db, SQL_SAVE, [userId, makeId(), value.stars, value.name, value.body, now, now]);
    return { status: 200, review: await readReview(db, userId) };
  });
}

export async function removeReview(db, { userId, sessionToken, now }) {
  return transaction(db, async () => {
    if (await lockedEmail(db, { userId, sessionToken, now }) === null) {
      return NOT_LOGGED_IN;
    }
    const { changes } = await write(db, 'DELETE FROM reviews WHERE user_id = ?', [userId]);
    return changes === 0 ? { status: 404, message: REVIEW_MESSAGES.notFound } : DONE;
  });
}

export async function readReviewsToJudge(db, ownerId) {
  const rows = await readRows(db, SQL_OWNER_LIST, [ownerId]);
  return {
    waiting: rows.find(({ status }) => status === 'waiting')?.total ?? 0,
    reviews: rows.map(({ id, stars, name, body, status, updated_at: updatedAt }) => ({ id, stars, name, body, status, updatedAt }))
  };
}

export async function judgeReview(db, { userId, sessionToken, reviewId, status, now }) {
  return transaction(db, async () => {
    const email = await lockedEmail(db, { userId, sessionToken, now });
    if (email === null) {
      return NOT_LOGGED_IN;
    }
    if (!isReviewOwner(email)) {
      return NOT_OWNER;
    }
    const rows = await readRows(db, 'SELECT user_id FROM reviews WHERE id = ? FOR UPDATE', [reviewId]);
    if (rows.length === 0) {
      return { status: 409, message: REVIEW_MESSAGES.changed };
    }
    if (rows[0].user_id === userId && status === 'approved') {
      return { status: 403, message: REVIEW_MESSAGES.ownerCannotApprove };
    }
    await write(db, 'UPDATE reviews SET status = ?, decided_at = ? WHERE id = ?', [status, status === 'waiting' ? null : now, reviewId]);
    return DONE;
  });
}

// De godkända i minnet: ett besök på startsidan läser aldrig databasen.
let published = [];
let started = 0;
let applied = 0;

export function publishedReviews() {
  return published;
}

export function readPublished(db) {
  return readRows(db, SQL_PUBLISHED, [ownerEmail(process.env)]);
}

// Kastar aldrig. Ett fel ger en tom lista, så att en borttagen recension inte ligger kvar.
// Löpnumret hindrar ett äldre svar från att skriva över ett nyare.
export async function refreshPublished(db) {
  const mine = ++started;
  let rows = [];
  try {
    rows = await readPublished(db);
  } catch (error) {
    logError('recensioner', error);
  }
  if (mine > applied) {
    applied = mine;
    published = rows;
  }
}

// En omläsning en stund efter starten: när en ny version tar över kör två processer samtidigt,
// och en ändring i den gamla når inte den nyas minne. Svaret är funktionen som stänger av den.
export function scheduleReread({ openDatabase = getDatabase, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const timer = setTimer(() => refreshPublished(openDatabase()), REVIEWS_REREAD_MS);
  timer.unref();
  return () => clearTimer(timer);
}
