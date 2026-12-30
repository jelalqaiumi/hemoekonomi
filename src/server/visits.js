import { addMonthsClamped, nowIso, stockholmDay } from '../core/dates.js';
import { getDatabase, transaction, write } from './db.js';
import { logError } from './log.js';

// Räknar visningar av de publika sidorna och skapade konton, per dag i Sverige
// (ARKITEKTUR.md, "Paket 7.4"). Bara summor sparas. Räkningen sker i minnet, så att en
// besökare aldrig väntar på databasen, och skrivs sällan, så att databasen får vila.

export const FLUSH_FIRST_MS = 30000;
export const FLUSH_IDLE_MS = 600000;
export const FLUSH_MAX_MS = 3600000;
export const FLUSH_GAP_MS = 1800000;
export const MAX_PER_MINUTE = 120;
export const KEPT_MONTHS = 25;

const REGISTRATION_ITEM = 'konto skapat';

const SQL_DELETE_OLD = 'DELETE FROM visit_counts WHERE day < ?';
const insertSql = (rowCount) => `
INSERT INTO visit_counts (day, item, total) VALUES ${Array(rowCount).fill('(?, ?, ?)').join(', ')}
ON CONFLICT (day, item) DO UPDATE SET total = visit_counts.total + EXCLUDED.total`;

const order = (a, b) => (a < b ? -1 : Number(a > b));

// Bara en sida som webbläsaren öppnar själv räknas, inte en som hämtas i förväg, ligger i
// en ram eller läses av ett enkelt program. Hämtar service workern sidan (sw.js) skriver
// webbläsaren empty i stället för document, men mode är fortfarande navigate.
function isPageView(req) {
  const { 'sec-fetch-dest': dest, 'sec-fetch-mode': mode, 'sec-purpose': purpose } = req.headers;
  return req.method === 'GET' && (dest === 'document' || (dest === 'empty' && mode === 'navigate')) && purpose === undefined;
}

export function createVisitCounter({ now = nowIso, openDatabase = getDatabase, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  // dag -> (item -> antal)
  let waiting = new Map();
  let firstAt = null;
  let lastAt = null;
  let attemptedAt = null;
  let timer = null;
  let minute = null;
  let minuteTotals = new Map();
  let writing = Promise.resolve();

  function add(day, item, total) {
    if (!waiting.has(day)) {
      waiting.set(day, new Map());
    }
    const items = waiting.get(day);
    items.set(item, (items.get(item) ?? 0) + total);
  }

  function stopTimer() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function startTimer() {
    stopTimer();
    // Första gången skrivs det medan databasen ännu är vaken efter serverns start.
    const due = attemptedAt === null
      ? firstAt + FLUSH_FIRST_MS
      : Math.max(Math.min(lastAt + FLUSH_IDLE_MS, firstAt + FLUSH_MAX_MS), attemptedAt + FLUSH_GAP_MS);
    const delay = due - Date.parse(now());
    // Ställs datorns klocka om får väntan ändå aldrig bli längre än den längsta.
    timer = setTimer(flush, Math.min(Math.max(delay, 0), FLUSH_MAX_MS));
    timer.unref();
  }

  function count(item) {
    const timestamp = now();
    const currentMinute = timestamp.slice(0, 16);
    if (currentMinute !== minute) {
      minute = currentMinute;
      minuteTotals = new Map();
    }
    const total = minuteTotals.get(item) ?? 0;
    if (total >= MAX_PER_MINUTE) {
      return;
    }
    minuteTotals.set(item, total + 1);
    add(stockholmDay(timestamp), item, 1);
    lastAt = Date.parse(timestamp);
    firstAt ??= lastAt;
    startTimer();
  }

  async function writeWaiting() {
    stopTimer();
    if (waiting.size === 0) {
      return;
    }
    const timestamp = now();
    attemptedAt = Date.parse(timestamp);
    const batch = waiting;
    const batchFirstAt = firstAt;
    waiting = new Map();
    firstAt = null;
    const rows = [...batch].sort(([a], [b]) => order(a, b))
      .flatMap(([day, items]) => [...items].sort(([a], [b]) => order(a, b)).map(([item, total]) => [day, item, total]));
    try {
      const db = await openDatabase();
      await transaction(db, async () => {
        await write(db, insertSql(rows.length), rows.flat());
        await write(db, SQL_DELETE_OLD, [addMonthsClamped(stockholmDay(timestamp), -KEPT_MONTHS)]);
      });
    } catch (error) {
      for (const [day, item, total] of rows) {
        add(day, item, total);
      }
      firstAt = batchFirstAt;
      logError('statistik', error);
      startTimer();
    }
  }

  // Avvisas aldrig. Pågår en skrivning väntar den här på den och skriver sedan resten.
  function flush() {
    writing = writing.then(writeWaiting);
    return writing;
  }

  return {
    // Sökvägen är den som servern har hittat en publicerad sida för, utan frågedel.
    countPage(req, pathname) {
      if (isPageView(req)) {
        count(`sida ${pathname}`);
      }
    },
    countRegistration() {
      count(REGISTRATION_ITEM);
    },
    flush
  };
}

export const visits = createVisitCounter();
