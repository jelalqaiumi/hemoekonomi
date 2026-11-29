import { compareMonths, isValidIsoMonth } from './dates.js';
import { isPlainObject } from './entry.js';

// Äger regeln för varningen om samma pengar (ARKITEKTUR.md del 13, "Varningen
// om samma pengar" och spec delsteg 1, "src/core/overlap.js"). En gissning, inte
// en kontroll: samma belopp i samma månad är den enda regeln.

const LIST_NAMES = Object.freeze(['items', 'deposits', 'goals', 'dismissals']);

function fail(what) {
  throw new RangeError(`savingOverlaps kräver ${what}.`);
}

function postKeyOf(item) {
  return item.recurring === true ? `series:${item.seriesId}` : `item:${item.id}`;
}

function compareGoals(a, b) {
  if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? -1 : 1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

export function savingOverlaps(input) {
  if (!isPlainObject(input)) {
    fail('ett objekt');
  }
  const { month, startMonth } = input;
  if (!isValidIsoMonth(month)) {
    fail('month på formen ÅÅÅÅ-MM');
  }
  if (!isValidIsoMonth(startMonth)) {
    fail('startMonth på formen ÅÅÅÅ-MM');
  }
  for (const name of LIST_NAMES) {
    if (!Array.isArray(input[name])) {
      fail(`${name} som en lista`);
    }
  }
  for (const name of LIST_NAMES) {
    const list = input[name];
    for (let i = 0; i < list.length; i += 1) {
      if (!isPlainObject(list[i])) {
        fail(`att element ${i} i ${name} är ett objekt`);
      }
    }
  }
  const { items, deposits, goals, dismissals } = input;
  const goalById = new Map(goals.map((goal) => [goal.id, goal]));
  for (const deposit of deposits) {
    if (!goalById.has(deposit.goalId)) {
      fail(`att insättningens sparmål finns i goals, fick "${String(deposit.goalId)}"`);
    }
  }

  if (compareMonths(month, startMonth) < 0) {
    return [];
  }

  const dismissed = new Set(dismissals.map((row) => `${row.postKey}\n${row.goalId}`));
  const overlaps = [];
  for (const item of items) {
    if (item.kind !== 'saving') {
      continue;
    }
    const postKey = postKeyOf(item);
    const candidates = deposits
      .filter((deposit) => deposit.amountOre === item.amountOre && !dismissed.has(`${postKey}\n${deposit.goalId}`))
      .map((deposit) => goalById.get(deposit.goalId))
      .sort(compareGoals);
    if (candidates.length === 0) {
      continue;
    }
    const goal = candidates[0];
    overlaps.push({ postKey, itemId: item.id, goalId: goal.id, goalName: goal.name });
  }
  return overlaps;
}
