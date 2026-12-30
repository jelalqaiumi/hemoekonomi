import crypto from 'node:crypto';

import { findCategory } from '../core/category.js';
import {
  AUTH_MESSAGES,
  NOT_LOGGED_IN_MESSAGE,
  UNKNOWN_IP,
  findUserById,
  generateToken,
  hashToken,
  isCodeToken,
  isSessionActive,
  isValidEmail,
  lockMailRequests,
  normalizeEmail,
  reserveMail,
} from './auth.js';
import { readUpcomingBills } from './bills.js';
import { readCategories } from './categories.js';
import { getDatabase, readRows, transaction, write } from './db.js';
import { readGoals } from './goals.js';
import { sendPartnerInviteMail } from './mail.js';
import { bookMails, isMailFull, releaseMails } from './mail-limits.js';
import { shiftIso } from './time.js';
import { readMonth } from './months.js';
import { budgetOwnerFor } from './partner-access.js';
import { readBalance } from './shared.js';

// Partner: inbjudan, kopplingen, det egna svaret och partnerns budget (ARKITEKTUR.md,
// "Etapp 6.6a"). userId kommer alltid ur sessionen.
//
// Låsordningen är mejltakens lås, sedan users, sedan övriga rader.
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const INVITE_TTL_MS = 7 * DAY_MS;

export const PARTNER_INVITE_LIMITS = Object.freeze({
  userHour: 3, userDay: 5, ipHour: 5, ipDay: 10, emailAndUserDay: 2, emailAndIpDay: 2, emailDay: 4
});

export const PARTNER_MESSAGES = Object.freeze({
  ownAddress: 'Det är din egen adress. Skriv din partners.',
  alreadyLinked: 'Du har redan en partner. Ta bort den kopplingen först.',
  tooManyInvites: 'För många inbjudningar har skickats. Vänta en stund och försök igen.',
  inviteGone: 'Inbjudan gäller inte längre. Be om en ny.',
  inviteOtherAddress: 'Inbjudan gäller en annan e-postadress än den du är inloggad med. Logga ut och logga in med adressen som fick mejlet.',
  linkGone: 'Kopplingen finns inte längre.'
});

const UNKNOWN_CATEGORY = 'Okänd kategori';

const INVITE_REQUESTS = "mail_requests WHERE purpose = 'invite'";
const INVITE_LIMIT_CHECKS = Object.freeze([
  { limit: PARTNER_INVITE_LIMITS.userHour, window: HOUR_MS, from: `${INVITE_REQUESTS} AND account_ref = ?`, keys: ['accountRef'] },
  { limit: PARTNER_INVITE_LIMITS.userDay, window: DAY_MS, from: `${INVITE_REQUESTS} AND account_ref = ?`, keys: ['accountRef'] },
  { limit: PARTNER_INVITE_LIMITS.ipHour, window: HOUR_MS, from: `${INVITE_REQUESTS} AND request_ip = ?`, keys: ['ip'] },
  { limit: PARTNER_INVITE_LIMITS.ipDay, window: DAY_MS, from: `${INVITE_REQUESTS} AND request_ip = ?`, keys: ['ip'] },
  { limit: PARTNER_INVITE_LIMITS.emailAndUserDay, window: DAY_MS, from: `${INVITE_REQUESTS} AND email = ? AND account_ref = ?`, keys: ['email', 'accountRef'] },
  { limit: PARTNER_INVITE_LIMITS.emailAndIpDay, window: DAY_MS, from: `${INVITE_REQUESTS} AND email = ? AND request_ip = ?`, keys: ['email', 'ip'] },
  { limit: PARTNER_INVITE_LIMITS.emailDay, window: DAY_MS, from: `${INVITE_REQUESTS} AND email = ?`, keys: ['email'] }
]);

const NOT_LOGGED_IN = Object.freeze({ status: 401, message: NOT_LOGGED_IN_MESSAGE });
const ALREADY_LINKED = Object.freeze({ status: 422, message: PARTNER_MESSAGES.alreadyLinked });
const INVITE_GONE = Object.freeze({ status: 410, message: PARTNER_MESSAGES.inviteGone });
const LINK_GONE = Object.freeze({ status: 404, message: PARTNER_MESSAGES.linkGone });
const DONE = Object.freeze({ status: 204 });

const SQL_LOCK_USERS = 'SELECT id, email FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE';
const SQL_OWN_LINK = 'SELECT partner_id, link_id FROM partner_links WHERE user_id = ?';
const SQL_INVITE = 'SELECT user_id, email, expires_at FROM partner_invites WHERE token_hash = ?';

function emailError(message) {
  return { status: 400, message, field: 'email' };
}

async function ownLink(db, userId) {
  return (await readRows(db, SQL_OWN_LINK, [userId]))[0] ?? null;
}

// Funktionen slår aldrig upp om den inbjudna adressen har ett konto: svaret, satserna och
// mejlet är desamma.
export async function requestInvite(db, {
  userId,
  sessionToken,
  email: rawEmail,
  ip = UNKNOWN_IP,
  now,
  appUrl,
  makeId = () => crypto.randomUUID(),
  makeToken = generateToken,
  send = sendPartnerInviteMail
}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return emailError(AUTH_MESSAGES.invalidEmail);
  }
  const token = makeToken();
  const tokenHash = hashToken(token);
  const expiresAt = shiftIso(now, INVITE_TTL_MS);
  const { refused, inviter, mails } = await transaction(db, async () => {
    await lockMailRequests(db);
    const users = await readRows(db, 'SELECT email FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (users.length === 0 || !(await isSessionActive(db, { userId, sessionToken, now }))) {
      return { refused: NOT_LOGGED_IN };
    }
    if (email === users[0].email) {
      return { refused: emailError(PARTNER_MESSAGES.ownAddress) };
    }
    if (await ownLink(db, userId) !== null) {
      return { refused: ALREADY_LINKED };
    }
    const reserved = !await isMailFull(db, { kind: 'invite', now }) && await reserveMail(db, {
      id: makeId(), purpose: 'invite', accountRef: userId, email, ip, now, checks: INVITE_LIMIT_CHECKS
    });
    if (!reserved) {
      return { refused: { status: 429, message: PARTNER_MESSAGES.tooManyInvites } };
    }
    await write(db, 'DELETE FROM partner_invites WHERE user_id = ? OR expires_at <= ?', [userId, now]);
    await write(
      db,
      'INSERT INTO partner_invites (user_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      [userId, email, tokenHash, now, expiresAt]
    );
    return { inviter: users[0].email, mails: await bookMails(db, { kind: 'invite', now }) };
  });
  if (refused !== undefined) {
    return refused;
  }

  const outcome = await send(email, { inviter, link: `${appUrl}/app#partner=${token}` });
  if (outcome === 'failed') {
    await write(db, 'DELETE FROM partner_invites WHERE user_id = ? AND token_hash = ?', [userId, tokenHash]);
    await releaseMails(db, mails);
    return { status: 502, message: AUTH_MESSAGES.mailSendFailed };
  }
  const invite = { email, expiresAt };
  return outcome === 'unknown' ? { status: 202, invite, uncertain: true } : { status: 202, invite };
}

export async function cancelInvite(db, { userId }) {
  await write(db, 'DELETE FROM partner_invites WHERE user_id = ?', [userId]);
}

async function findInvite(db, token, { lock = false } = {}) {
  return (await readRows(db, lock ? `${SQL_INVITE} FOR UPDATE` : SQL_INVITE, [hashToken(token)]))[0] ?? null;
}

// Varför den inloggade inte får se eller besvara inbjudan, eller null. Både länken och
// adressen krävs.
function inviteRefusal(invite, { userId, email, now }) {
  if (invite === null || invite.expires_at <= now || invite.user_id === userId) {
    return INVITE_GONE;
  }
  if (invite.email !== email) {
    return { status: 403, message: PARTNER_MESSAGES.inviteOtherAddress };
  }
  return null;
}

export async function readInvite(db, { userId, token, now }) {
  if (!isCodeToken(token)) {
    return INVITE_GONE;
  }
  const invite = await findInvite(db, token);
  const user = await findUserById(db, userId);
  const refused = inviteRefusal(invite, { userId, email: user?.email, now });
  if (refused !== null) {
    return refused;
  }
  const inviter = await findUserById(db, invite.user_id);
  return inviter === null ? INVITE_GONE : { status: 200, email: inviter.email };
}

export async function answerInvite(db, { userId, sessionToken, token, accept, now, makeId = () => crypto.randomUUID() }) {
  if (!isCodeToken(token)) {
    return INVITE_GONE;
  }
  return transaction(db, async () => {
    const seen = await findInvite(db, token);
    if (seen === null) {
      return INVITE_GONE;
    }
    // Inbjudan läses igen under låsen: ett annat svar kan ha hunnit före.
    const users = await readRows(db, SQL_LOCK_USERS, [userId, seen.user_id]);
    if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
      return NOT_LOGGED_IN;
    }
    const invite = await findInvite(db, token, { lock: true });
    const refused = inviteRefusal(invite, { userId, email: users.find(({ id }) => id === userId)?.email, now });
    if (refused !== null) {
      return refused;
    }
    if (!accept) {
      await write(db, 'DELETE FROM partner_invites WHERE token_hash = ?', [hashToken(token)]);
      return DONE;
    }
    if (await ownLink(db, userId) !== null) {
      return ALREADY_LINKED;
    }
    const linkId = makeId();
    for (const [own, partner] of [[userId, invite.user_id], [invite.user_id, userId]]) {
      await write(
        db,
        'INSERT INTO partner_links (user_id, partner_id, link_id, shares, created_at) VALUES (?, ?, ?, 0, ?)',
        [own, partner, linkId, now]
      );
    }
    await write(db, 'DELETE FROM partner_invites WHERE user_id IN (?, ?)', [userId, invite.user_id]);
    return DONE;
  });
}

// linkId gör att en gammal flik som visar en tidigare partner inte kan svara Ja till en ny.
export async function setSharing(db, { userId, sessionToken, linkId, shares, now }) {
  return transaction(db, async () => {
    await readRows(db, 'SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
      return NOT_LOGGED_IN;
    }
    const { changes } = await write(
      db,
      'UPDATE partner_links SET shares = ? WHERE user_id = ? AND link_id = ?',
      [shares ? 1 : 0, userId, linkId]
    );
    return changes === 0 ? LINK_GONE : DONE;
  });
}

export async function removeLink(db, { userId, sessionToken, linkId, now }) {
  return transaction(db, async () => {
    await readRows(db, SQL_LOCK_USERS, [userId, (await ownLink(db, userId))?.partner_id ?? userId]);
    if (!(await isSessionActive(db, { userId, sessionToken, now }))) {
      return NOT_LOGGED_IN;
    }
    const { changes } = await write(
      db,
      'DELETE FROM partner_links WHERE link_id = ? AND (user_id = ? OR partner_id = ?)',
      [linkId, userId, userId]
    );
    return changes === 0 ? LINK_GONE : DONE;
  });
}

export async function readPartner(db, { userId, now }) {
  const links = await readRows(
    db,
    `SELECT own.link_id, own.shares, other.shares AS partner_shares, u.email
       FROM partner_links own
       JOIN partner_links other ON other.user_id = own.partner_id
       JOIN users u ON u.id = own.partner_id
      WHERE own.user_id = ?`,
    [userId]
  );
  const invites = await readRows(db, 'SELECT email, expires_at FROM partner_invites WHERE user_id = ? AND expires_at > ?', [userId, now]);
  return {
    partner: links.length === 0 ? null : {
      linkId: links[0].link_id,
      email: links[0].email,
      shares: links[0].shares === 1,
      partnerShares: links[0].partner_shares === 1,
      balanceOre: await readBalance(db, userId, links[0].link_id)
    },
    invite: invites.length === 0 ? null : { email: invites[0].email, expiresAt: invites[0].expires_at }
  };
}

// Partnerns budget för en månad, eller null när userId inte får läsa någon. Svaret byggs
// fält för fält: ett nytt fält i readMonth når inte partnern förrän någon skriver in det här.
export async function readPartnerBudget(userId, month, today, { db = getDatabase() } = {}) {
  return transaction(db, async () => {
    const ownerId = await budgetOwnerFor(db, userId);
    if (ownerId === null) {
      return null;
    }
    const { email } = await findUserById(db, ownerId);
    const categories = await readCategories(ownerId, { db });
    const { totals, items, budgets } = await readMonth(ownerId, month, { db });
    const bills = await readUpcomingBills(ownerId, today, { db });
    const goals = await readGoals(ownerId, today, { db });
    const categoryName = (key) => findCategory(categories, key)?.name ?? UNKNOWN_CATEGORY;
    return {
      email,
      month,
      totals: {
        incomeOre: totals.incomeOre,
        expenseOre: totals.expenseOre,
        savingOre: totals.savingOre,
        leftOre: totals.leftOre
      },
      items: items.map((item) => ({
        kind: item.kind,
        name: item.name,
        amountOre: item.amountOre,
        category: categoryName(item.category),
        occurredOn: item.occurredOn,
        dueDate: item.dueDate,
        note: item.note,
        recurring: item.recurring,
        interval: item.interval,
        toMonth: item.toMonth,
        bindingUntil: item.bindingUntil,
        isBill: item.isBill,
        paid: item.paidAt !== null,
        billReference: item.billReference,
        deposit: item.goalId !== null
      })),
      budgets: budgets.map((line) => ({
        category: categoryName(line.category),
        amountOre: line.amountOre,
        spentOre: line.spentOre,
        leftOre: line.leftOre
      })),
      bills: bills.map((bill) => ({
        name: bill.name,
        amountOre: bill.amountOre,
        category: categoryName(bill.category),
        dueDate: bill.dueDate,
        status: bill.status,
        billReference: bill.billReference
      })),
      goals: goals.map((goal) => ({
        name: goal.name,
        targetOre: goal.targetOre,
        savedOre: goal.savedOre,
        targetDate: goal.targetDate
      }))
    };
  });
}
