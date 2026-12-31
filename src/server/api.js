import { findCategory, validateNewCategory } from '../core/category.js';
import { toCsv } from '../core/csv.js';
import { isValidIsoDate, isValidIsoMonth, monthOfIsoDate, nowIso, shiftMonth, todayIso } from '../core/dates.js';
import { isPlainObject } from '../core/entry.js';
import { RATE_SOURCE } from '../core/exchange.js';
import { validateDepositDraft, validateGoalDraft } from '../core/goal.js';
import {
  checkBillMonth,
  checkBillRules,
  validateBudgetDraft,
  validateMonthItemDraft,
  validateOverrideDraft,
  validateTemplateDraft
} from '../core/item.js';
import { itemsCsvRows, itemsFileName } from '../core/items-csv.js';
import { reportCsvRows, reportFileName } from '../core/report-csv.js';
import { REVIEW_STATUSES, validateReviewDraft } from '../core/review.js';
import { validateSharedDraft } from '../core/shared.js';
import { confirmEmailChange, deleteAccount, logOutEverywhere, requestDeleteCode, requestEmailChange, tellEmailChanged } from './account.js';
import {
  NOT_LOGGED_IN_MESSAGE,
  clearedSessionCookie,
  clientIp,
  confirmRegistration,
  logIn,
  logOut,
  readSessionToken,
  requestCode,
  requestPasswordReset,
  requireSession,
  resendCode,
  resetPassword,
  sessionCookie
} from './auth.js';
import { runInBackground } from './background.js';
import { markOccurrencePaid, readUpcomingBills } from './bills.js';
import { addCategory, changeCategory, readCategories, readCategory, readCategoryUsage, removeCategory } from './categories.js';
import { readCalendar } from './calendar.js';
import { readContracts, setUsage } from './contracts.js';
import { DatabaseError, getDatabase, readRows } from './db.js';
import { addDeposit, addGoal, dismissSavingOverlap, readDeposit, readGoal, readGoals, removeDeposit, removeGoal, updateDeposit, updateGoal } from './goals.js';
import { logError, routeLabel } from './log.js';
import { canEndNewsletter, confirmSubscription, endSubscription, isNewsletterOpen, requestSubscription } from './newsletter.js';
import { readMailSettings, saveMailSettings, unsubscribe } from './mail-settings.js';
import { areMailingsDelayed, isMailingOn, matchesJobKey, runMailingJob } from './mailing-job.js';
import {
  OVERVIEW_MAX_MONTHS,
  OVERVIEW_MIN_MONTHS,
  PostChangeRejected,
  addMonthItem,
  addTemplate,
  changeTemplateFrom,
  endTemplate,
  readEarlierTotals,
  readMonth,
  readMonthItem,
  readOverview,
  readTemplate,
  removeBudget,
  removeMonthItem,
  setBudget,
  setOverride,
  skipMonth,
  updateMonthItem
} from './months.js';
import { markNoticeShown, readNotices } from './notices.js';
import { PARTNER_MESSAGES, answerInvite, cancelInvite, readInvite, readPartner, readPartnerBudget, removeLink, requestInvite, setSharing } from './partner.js';
import { addEntry, readEntry, readPartnerId, readShared, removeEntry, removeList } from './shared.js';
import { publicBaseUrl } from './public-url.js';
import { readExchangeRates } from './rates.js';
import { collectReminders } from './reminders.js';
import { readReport } from './reports.js';
import {
  OWNER_CANNOT_WRITE,
  REVIEW_MESSAGES,
  isReviewOwner,
  judgeReview,
  readReview,
  readReviewsToJudge,
  refreshPublished,
  removeReview,
  saveReview
} from './reviews.js';
import { SAVE_ID_PATTERN, saveOnce } from './save-requests.js';
import { importItems, readCategoryHistory } from './statement-import.js';
import { visits } from './visits.js';

export const UNPARSABLE_MESSAGE = 'Kunde inte tolka anropet.';
export const UNEXPECTED_MESSAGE = 'Ett oväntat fel inträffade. Försök igen.';

const MESSAGES = Object.freeze({
  brokenUnsubscribeLink: 'Länken är inte hel. Öppna den från mejlet igen, eller stäng av mejlen under Mitt konto.',
  unknownPath: 'Okänd adress.',
  methodNotAllowed: 'Metoden stöds inte.',
  entryNotFound: 'Posten finns inte.',
  invalidMonth: 'Månaden måste anges som ÅÅÅÅ-MM.',
  importRejected: 'En av raderna går inte att spara. Kontrollera kategorierna och försök igen.',
  invalidToday: 'Dagens datum måste anges som ÅÅÅÅ-MM-DD.',
  billNotFound: 'Räkningen finns inte.',
  overdueItemLocked: 'En förfallen räkning kan inte ändras. Markera den som betald eller ta bort den.',
  goalNotFound: 'Sparmålet finns inte.',
  depositNotFound: 'Insättningen finns inte.',
  noticeNotFound: 'Notisen finns inte.',
  savingOverlapNotFound: 'Sparposten eller sparmålet finns inte.',
  categoryNotFound: 'Kategorin finns inte.',
  standardCategoryRemoval: 'Standardkategorier kan inte tas bort, bara döljas.',
  permanentCategoryRemoval: 'Den här kategorin kan varken tas bort eller döljas.',
  bodyTooLarge: 'Anropet är för stort.',
  otherAccount: 'Sidan visar ett annat konto än det du är inloggad på. Inget har ändrats. Ladda om sidan.',
  sharedListGone: 'Listan finns inte.',
  missingAppUrl: 'Servern saknar sin adress (APP_URL). Kontakta den som driftar appen.',
  invalidReportCount: `Antalet månader måste vara mellan ${OVERVIEW_MIN_MONTHS} och ${OVERVIEW_MAX_MONTHS}.`
});

// Svaren när id:t från sidan redan är använt (ARKITEKTUR.md, "Etapp 5", "Id:t på servern").
const SAVE_REJECTIONS = Object.freeze({
  changed: { status: 422, error: 'Ditt förra försök är redan sparat, med det du skrev då. Ändra eller ta bort det i appen om det blev fel.' },
  removed: { status: 410, error: 'Det du sparade har tagits bort. Spara igen om du vill lägga till det på nytt.' },
  signedOut: { status: 401, error: NOT_LOGGED_IN_MESSAGE }
});

const API_PREFIX = '/api/';

const CATEGORY_HISTORY_PATH = '/api/kategoriforslag';

const MONTH_PATH_PREFIX = '/api/manad/';
const IMPORT_SEGMENT = 'import';
// Så många rader ur ett kontoutdrag sparas på en gång: med de längsta namnen ryms de i MAX_BODY_BYTES.
const IMPORT_MAX_ITEMS = 200;
const IMPORT_FIELDS = Object.freeze(['kind', 'name', 'amountSek', 'category', 'occurredOn']);
// Den tidigaste månaden servern godtar; den har ingen månad före sig, så
// previousTotals är null för den (spec delsteg 4, "Servern").
const FIRST_MONTH = '0000-01';
const ITEM_PATH_PREFIX = '/api/poster/';

const OVERVIEW_PATH_PREFIX = '/api/oversikt/';
const OVERVIEW_MONTHS = 12;

const TEMPLATE_PATH_PREFIX = '/api/mallar/';
const ITEM_MONTH_SEGMENT = 'manad';

const BUDGET_PATH_PREFIX = '/api/budget/';

const BILLS_PATH = '/api/rakningar';
const BILL_PATH_PREFIX = '/api/rakningar/';
const BILL_PAID_SEGMENT = 'betald';

const GOALS_PATH = '/api/sparmal';
const GOAL_PATH_PREFIX = '/api/sparmal/';
const GOAL_DEPOSIT_SEGMENT = 'insattning';
const DEPOSIT_PATH_PREFIX = '/api/insattningar/';

const CONTRACT_PATH_PREFIX = '/api/avtal/';

const USAGE_SEGMENT = 'anvandning';

const CALENDAR_PATH_PREFIX = '/api/kalender/';

const REPORT_PATH_PREFIX = '/api/rapport/';
const CSV_SEGMENT = 'csv';
const REPORT_COUNT_PATTERN = /^(0|[1-9][0-9]*)$/;

const EXCHANGE_RATES_PATH = '/api/valutakurser';

const CATEGORIES_PATH = '/api/kategorier';
const CATEGORY_PATH_PREFIX = '/api/kategorier/';

const NOTICES_PATH = '/api/notiser';
const NOTICE_PATH_PREFIX = '/api/notiser/';
const NOTICE_SHOWN_SEGMENT = 'visad';

const SAVING_OVERLAP_PATH = '/api/sparvarning';
const SAVING_OVERLAP_POST_KEY = /^(series|item):[^\s]+$/;

const AUTH_REGISTER_PATH = '/api/auth/registrera';
const AUTH_RESEND_PATH = '/api/auth/ny-kod';
const AUTH_CONFIRM_PATH = '/api/auth/bekrafta';
const AUTH_FORGOT_PATH = '/api/auth/glomt-losenord';
const AUTH_RESET_PATH = '/api/auth/nytt-losenord';
const EXPORT_PATH = '/api/mig/export';
const ITEMS_CSV_PATH_PREFIX = '/api/mig/poster/';
const ITEMS_CSV_FIRST_YEAR = 2000;
const ITEMS_CSV_LAST_YEAR = 2100;
const AUTH_LOGIN_PATH = '/api/auth/logga-in';
const AUTH_LOGOUT_PATH = '/api/auth/logga-ut';
const ME_PATH = '/api/mig';
const DELETE_CODE_PATH = '/api/mig/radera-kod';
const EMAIL_CODE_PATH = '/api/mig/epost-kod';
const EMAIL_PATH = '/api/mig/epost';
const LOGOUT_EVERYWHERE_PATH = '/api/mig/logga-ut-alla';
const MAIL_SETTINGS_PATH = '/api/mig/utskick';
const NEWSLETTER_PATH = '/api/nyhetsbrev';
const NEWSLETTER_CONFIRM_PATH = '/api/nyhetsbrev/bekrafta';
const NEWSLETTER_END_PATH = '/api/nyhetsbrev/avsluta';
const UNSUBSCRIBE_PATH_PREFIX = '/api/avregistrera/';
const MAILING_JOB_PATH = '/api/jobb/utskick';
const PARTNER_PATH = '/api/partner';
const PARTNER_INVITE_PATH = '/api/partner/inbjudan';
const PARTNER_INVITE_SHOW_PATH = '/api/partner/inbjudan/visa';
const PARTNER_INVITE_ANSWER_PATH = '/api/partner/inbjudan/svar';
const PARTNER_BUDGET_PATH_PREFIX = '/api/partner/budget/';
const SHARED_PATH = '/api/partner/gemensamt';
const SHARED_PATH_PREFIX = '/api/partner/gemensamt/';
const SHARED_LIST_PATH_PREFIX = '/api/partner/gemensamt/listor/';
const REVIEW_PATH = '/api/recension';
const REVIEWS_PATH = '/api/recensioner';
const REVIEW_PATH_PREFIX = '/api/recensioner/';

const UNPARSABLE = Symbol('unparsable');

// Exakt så många byte godtas (ARKITEKTUR.md, "Etapp 1", "Kroppens storlek").
const MAX_BODY_BYTES = 100000;

class BodyTooLargeError extends Error {
  constructor() {
    super(MESSAGES.bodyTooLarge);
    this.name = 'BodyTooLargeError';
  }
}

function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    ...headers
  });
  res.end(text);
}

// Anropets etikett i loggen, per svar.
const routeLabels = new WeakMap();

// Bara ett DatabaseError har en fast text som får visas. Andra fel kan bära ett
// värde ur anropet eller databasen.
function sendFailure(res, error) {
  logError(routeLabels.get(res), error);
  sendJson(res, 500, { error: error instanceof DatabaseError ? error.message : UNEXPECTED_MESSAGE });
}

function sendCsv(res, filename, text) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': Buffer.byteLength(text)
  });
  res.end(text);
}

// Den enda vägen som läser en kropp. Avvisas med BodyTooLargeError, som fångas i
// handleApiRequest. Lyssnaren på error står kvar, så att ett avbrott aldrig kastar.
function readBody(req) {
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
    return Promise.reject(new BodyTooLargeError());
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const onEnd = () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        chunks.length = 0;
        req.off('data', onData);
        req.off('end', onEnd);
        req.pause();
        reject(new BodyTooLargeError());
        return;
      }
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', () => {
      resolve(null);
    });
  });
}

// PostgreSQL kan inte spara U+0000. Ett strängvärde med tecknet gör kroppen otolkbar.
function rejectNullCharacter(key, value) {
  if (typeof value === 'string' && value.includes('\u0000')) {
    throw new SyntaxError('U+0000');
  }
  return value;
}

function parseBody(text) {
  if (text === null) {
    return UNPARSABLE;
  }
  try {
    return JSON.parse(text, rejectNullCharacter);
  } catch {
    return UNPARSABLE;
  }
}

function segmentAfter(pathname, prefix) {
  if (!pathname.startsWith(prefix)) {
    return null;
  }
  const segment = pathname.slice(prefix.length);
  if (segment === '' || segment.includes('/')) {
    return null;
  }
  return segment;
}

function itemMonthFromPath(pathname) {
  if (!pathname.startsWith(ITEM_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(ITEM_PATH_PREFIX.length).split('/');
  if (parts.length !== 3 || parts[1] !== ITEM_MONTH_SEGMENT) {
    return null;
  }
  if (parts[0] === '' || parts[2] === '') {
    return null;
  }
  return { itemId: parts[0], month: parts[2] };
}

function seriesMonthFromPath(pathname) {
  if (!pathname.startsWith(TEMPLATE_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(TEMPLATE_PATH_PREFIX.length).split('/');
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') {
    return null;
  }
  return { seriesId: parts[0], month: parts[1] };
}

function budgetCategoryFromPath(pathname) {
  if (!pathname.startsWith(BUDGET_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(BUDGET_PATH_PREFIX.length).split('/');
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') {
    return null;
  }
  return { month: parts[0], category: parts[1] };
}

function billPaidFromPath(pathname) {
  if (!pathname.startsWith(BILL_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(BILL_PATH_PREFIX.length).split('/');
  if (parts.length !== 2 || parts[0] === '' || parts[1] !== BILL_PAID_SEGMENT) {
    return null;
  }
  return parts[0];
}

function usageSeriesFromPath(pathname) {
  if (!pathname.startsWith(CONTRACT_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(CONTRACT_PATH_PREFIX.length).split('/');
  return parts.length === 2 && parts[0] !== '' && parts[1] === USAGE_SEGMENT ? parts[0] : null;
}

function goalDepositFromPath(pathname) {
  if (!pathname.startsWith(GOAL_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(GOAL_PATH_PREFIX.length).split('/');
  if (parts.length !== 2 || parts[0] === '' || parts[1] !== GOAL_DEPOSIT_SEGMENT) {
    return null;
  }
  return parts[0];
}

function noticeShownFromPath(pathname) {
  if (!pathname.startsWith(NOTICE_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(NOTICE_PATH_PREFIX.length).split('/');
  if (parts.length !== 2 || parts[0] === '' || parts[1] !== NOTICE_SHOWN_SEGMENT) {
    return null;
  }
  return parts[0];
}

function reportFromPath(pathname) {
  if (!pathname.startsWith(REPORT_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(REPORT_PATH_PREFIX.length).split('/');
  const csv = parts.length === 3 && parts[2] === CSV_SEGMENT;
  if (parts.length !== 2 && !csv) {
    return null;
  }
  if (parts[0] === '' || !REPORT_COUNT_PATTERN.test(parts[1])) {
    return null;
  }
  return { month: parts[0], count: Number(parts[1]), csv };
}

// Månaden i /api/manad/<månad>/import, eller null.
function importMonthFromPath(pathname) {
  const parts = pathname.startsWith(MONTH_PATH_PREFIX) ? pathname.slice(MONTH_PATH_PREFIX.length).split('/') : [];
  return parts.length === 2 && parts[0] !== '' && parts[1] === IMPORT_SEGMENT ? parts[0] : null;
}

// Året i /api/mig/poster/<år>/csv, eller null.
function itemsYearFromPath(pathname) {
  if (!pathname.startsWith(ITEMS_CSV_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(ITEMS_CSV_PATH_PREFIX.length).split('/');
  if (parts.length !== 2 || !/^\d{4}$/.test(parts[0]) || parts[1] !== CSV_SEGMENT) {
    return null;
  }
  const year = Number(parts[0]);
  return year < ITEMS_CSV_FIRST_YEAR || year > ITEMS_CSV_LAST_YEAR ? null : parts[0];
}

// Partnerns budget läses med månaden och dagens datum, som i webbläsaren.
function partnerBudgetFromPath(pathname) {
  if (!pathname.startsWith(PARTNER_BUDGET_PATH_PREFIX)) {
    return null;
  }
  const parts = pathname.slice(PARTNER_BUDGET_PATH_PREFIX.length).split('/');
  return parts.length === 2 && parts[0] !== '' && parts[1] !== '' ? { month: parts[0], today: parts[1] } : null;
}

export async function handleApiRequest(req, res, pathname, now = nowIso()) {
  if (pathname !== '/api' && !pathname.startsWith(API_PREFIX)) {
    return false;
  }
  routeLabels.set(res, routeLabel(req.method, pathname));
  try {
    return await routeApiRequest(req, res, pathname, now);
  } catch (error) {
    if (!(error instanceof BodyTooLargeError)) {
      throw error;
    }
    sendJson(res, 413, { error: error.message }, { Connection: 'close' });
    return true;
  }
}

async function routeApiRequest(req, res, pathname, now) {
  if (pathname === AUTH_REGISTER_PATH) {
    if (req.method === 'POST') {
      await handleRegister(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === AUTH_RESEND_PATH) {
    if (req.method === 'POST') {
      await handleResendCode(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === AUTH_CONFIRM_PATH) {
    if (req.method === 'POST') {
      await handleConfirmCode(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === AUTH_LOGIN_PATH) {
    if (req.method === 'POST') {
      await handleLogin(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === AUTH_LOGOUT_PATH) {
    if (req.method === 'POST') {
      await handleLogout(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === AUTH_FORGOT_PATH) {
    if (req.method === 'POST') {
      await handleForgotPassword(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === AUTH_RESET_PATH) {
    if (req.method === 'POST') {
      await handleResetPassword(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === DELETE_CODE_PATH) {
    if (req.method === 'POST') {
      await handleRequestDeleteCode(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === EMAIL_CODE_PATH) {
    if (req.method === 'POST') {
      await handleRequestEmailChange(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === EMAIL_PATH) {
    if (req.method === 'PUT') {
      await handleChangeEmail(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === LOGOUT_EVERYWHERE_PATH) {
    if (req.method === 'POST') {
      await handleLogOutEverywhere(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === MAIL_SETTINGS_PATH) {
    if (req.method === 'GET') {
      await handleReadMailSettings(req, res, now);
      return true;
    }
    if (req.method === 'PUT') {
      await handleSaveMailSettings(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === MAILING_JOB_PATH && isMailingOn()) {
    if (req.method === 'POST') {
      await handleMailingJob(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const unsubscribeKey = segmentAfter(pathname, UNSUBSCRIBE_PATH_PREFIX);
  if (unsubscribeKey !== null) {
    if (req.method === 'POST') {
      await handleUnsubscribe(res, unsubscribeKey);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === EXPORT_PATH) {
    if (req.method === 'GET') {
      await handleExport(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const itemsYear = itemsYearFromPath(pathname);
  if (itemsYear !== null) {
    if (req.method === 'GET') {
      await handleExportItemsCsv(req, res, now, itemsYear);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === ME_PATH) {
    if (req.method === 'GET') {
      await handleMe(req, res, now);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleDeleteAccount(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === CATEGORIES_PATH) {
    if (req.method === 'GET') {
      await handleReadCategories(req, res, now);
      return true;
    }
    if (req.method === 'POST') {
      await handleCreateCategory(req, res, now, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const categoryKey = segmentAfter(pathname, CATEGORY_PATH_PREFIX);
  if (categoryKey !== null) {
    if (req.method === 'PUT') {
      await handleChangeCategory(req, res, now, categoryKey);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleRemoveCategory(req, res, now, categoryKey);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === NOTICES_PATH) {
    if (req.method === 'GET') {
      await handleReadNotices(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === SAVING_OVERLAP_PATH) {
    if (req.method === 'POST') {
      await handleDismissSavingOverlap(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const shownNoticeKind = noticeShownFromPath(pathname);
  if (shownNoticeKind !== null) {
    if (req.method === 'POST') {
      await handleMarkNoticeShown(req, res, now, shownNoticeKind);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  // POST /api/rakningar (kompatibilitetsvägen i paket 11) togs bort i paket 12;
  // varje metod ger 405 (spec 9, HTTP-API).
  if (pathname === BILLS_PATH) {
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const paidBillKey = billPaidFromPath(pathname);
  if (paidBillKey !== null) {
    if (req.method === 'POST') {
      await handleMarkOccurrencePaid(req, res, now, paidBillKey);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const billSegment = segmentAfter(pathname, BILL_PATH_PREFIX);
  if (billSegment !== null) {
    if (req.method === 'GET') {
      await handleReadBills(req, res, now, billSegment);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === GOALS_PATH) {
    if (req.method === 'POST') {
      await handleCreateGoal(req, res, now, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const depositGoalId = goalDepositFromPath(pathname);
  if (depositGoalId !== null) {
    if (req.method === 'POST') {
      await handleCreateDeposit(req, res, now, depositGoalId, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const goalSegment = segmentAfter(pathname, GOAL_PATH_PREFIX);
  if (goalSegment !== null) {
    if (req.method === 'GET') {
      await handleReadGoals(req, res, now, goalSegment);
      return true;
    }
    if (req.method === 'PUT') {
      await handleUpdateGoal(req, res, now, goalSegment);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleDeleteGoal(req, res, now, goalSegment);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const depositId = segmentAfter(pathname, DEPOSIT_PATH_PREFIX);
  if (depositId !== null) {
    if (req.method === 'PUT') {
      await handleUpdateDeposit(req, res, now, depositId);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleDeleteDeposit(req, res, now, depositId);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const calendarMonth = segmentAfter(pathname, CALENDAR_PATH_PREFIX);
  if (calendarMonth !== null) {
    if (req.method === 'GET') {
      await handleReadCalendar(req, res, now, calendarMonth);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const usageSeriesId = usageSeriesFromPath(pathname);
  if (usageSeriesId !== null) {
    if (req.method === 'PUT') {
      await handleSetUsage(req, res, now, usageSeriesId);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const contractDay = segmentAfter(pathname, CONTRACT_PATH_PREFIX);
  if (contractDay !== null) {
    if (req.method === 'GET') {
      await handleReadContracts(req, res, now, contractDay);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const budgetCategory = budgetCategoryFromPath(pathname);
  if (budgetCategory !== null) {
    if (req.method === 'DELETE') {
      await handleDeleteBudget(req, res, now, budgetCategory.month, budgetCategory.category);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const budgetMonth = segmentAfter(pathname, BUDGET_PATH_PREFIX);
  if (budgetMonth !== null) {
    if (req.method === 'PUT') {
      await handleSetBudget(req, res, now, budgetMonth);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === CATEGORY_HISTORY_PATH) {
    if (req.method === 'GET') {
      await handleReadCategoryHistory(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const importMonth = importMonthFromPath(pathname);
  if (importMonth !== null) {
    if (req.method === 'POST') {
      await handleImportItems(req, res, now, importMonth, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const month = segmentAfter(pathname, MONTH_PATH_PREFIX);
  if (month !== null) {
    if (req.method === 'GET') {
      await handleReadMonth(req, res, now, month);
      return true;
    }
    if (req.method === 'POST') {
      await handleCreateMonthItem(req, res, now, month, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const overviewMonth = segmentAfter(pathname, OVERVIEW_PATH_PREFIX);
  if (overviewMonth !== null) {
    if (req.method === 'GET') {
      await handleReadOverview(req, res, now, overviewMonth);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const report = reportFromPath(pathname);
  if (report !== null) {
    if (req.method === 'GET') {
      await handleReadReport(req, res, now, report);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const templateMonth = segmentAfter(pathname, TEMPLATE_PATH_PREFIX);
  if (templateMonth !== null) {
    if (req.method === 'POST') {
      await handleCreateTemplate(req, res, now, templateMonth, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const seriesMonth = seriesMonthFromPath(pathname);
  if (seriesMonth !== null) {
    if (req.method === 'PUT') {
      await handleChangeTemplate(req, res, now, seriesMonth.seriesId, seriesMonth.month);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleEndTemplate(req, res, now, seriesMonth.seriesId, seriesMonth.month);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const itemMonth = itemMonthFromPath(pathname);
  if (itemMonth !== null) {
    if (req.method === 'PUT') {
      await handleSetMonthOverride(req, res, now, itemMonth.itemId, itemMonth.month);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const itemId = segmentAfter(pathname, ITEM_PATH_PREFIX);
  if (itemId !== null) {
    if (req.method === 'PUT') {
      await handleUpdateMonthItem(req, res, now, itemId);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleDeleteMonthItem(req, res, now, itemId);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === PARTNER_PATH) {
    if (req.method === 'GET') {
      await handleReadPartner(req, res, now);
      return true;
    }
    if (req.method === 'PUT') {
      await handleSetSharing(req, res, now);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleRemovePartner(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === PARTNER_INVITE_PATH) {
    if (req.method === 'POST') {
      await handleInvitePartner(req, res, now);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleCancelInvite(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === PARTNER_INVITE_SHOW_PATH) {
    if (req.method === 'POST') {
      await handleReadInvite(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === PARTNER_INVITE_ANSWER_PATH) {
    if (req.method === 'POST') {
      await handleAnswerInvite(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const partnerBudget = partnerBudgetFromPath(pathname);
  if (partnerBudget !== null) {
    if (req.method === 'GET') {
      await handleReadPartnerBudget(req, res, now, partnerBudget);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === SHARED_PATH) {
    if (req.method === 'GET') {
      await handleReadShared(req, res, now);
      return true;
    }
    if (req.method === 'POST') {
      await handleCreateShared(req, res, now, pathname);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const sharedListId = segmentAfter(pathname, SHARED_LIST_PATH_PREFIX);
  if (sharedListId !== null) {
    if (req.method === 'DELETE') {
      await handleDeleteSharedList(req, res, now, sharedListId);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const sharedEntryId = segmentAfter(pathname, SHARED_PATH_PREFIX);
  if (sharedEntryId !== null) {
    if (req.method === 'DELETE') {
      await handleDeleteShared(req, res, now, sharedEntryId);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === REVIEW_PATH) {
    if (req.method === 'GET') {
      await handleReadReview(req, res, now);
      return true;
    }
    if (req.method === 'PUT') {
      await handleSaveReview(req, res, now);
      return true;
    }
    if (req.method === 'DELETE') {
      await handleRemoveReview(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === REVIEWS_PATH) {
    if (req.method === 'GET') {
      await handleReadReviewsToJudge(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  const reviewId = segmentAfter(pathname, REVIEW_PATH_PREFIX);
  if (reviewId !== null) {
    if (req.method === 'PUT') {
      await handleJudgeReview(req, res, now, reviewId);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === NEWSLETTER_PATH && isNewsletterOpen()) {
    if (req.method === 'POST') {
      await handleSubscribe(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === NEWSLETTER_CONFIRM_PATH && isNewsletterOpen()) {
    if (req.method === 'POST') {
      await handleConfirmSubscription(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === NEWSLETTER_END_PATH && canEndNewsletter()) {
    if (req.method === 'POST') {
      await handleEndSubscription(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  if (pathname === EXCHANGE_RATES_PATH) {
    if (req.method === 'GET') {
      await handleReadExchangeRates(req, res, now);
      return true;
    }
    sendJson(res, 405, { error: MESSAGES.methodNotAllowed });
    return true;
  }

  sendJson(res, 404, { error: MESSAGES.unknownPath });
  return true;
}

// Utan session: kurserna hör inte till något konto.
async function handleReadExchangeRates(req, res, now) {
  let rates;
  try {
    rates = await readExchangeRates(getDatabase(), { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { source: RATE_SOURCE, rates });
}

// Sessionen, eller null när svaret redan är skickat. Kakan delas av alla flikar, så sidan
// talar i X-Account om vilket konto den visar (ARKITEKTUR.md, "Etapp 1", "Fel konto i en
// gammal flik"). Utan huvudet godtas anropet, utom på vägarna som ändrar själva kontot.
// Med ownerOnly får alla utom recensionernas ägare svaret för en okänd väg, före allt annat.
async function sessionOrNull(req, res, now, { requireAccount = false, ownerOnly = false } = {}) {
  let guard;
  try {
    guard = await requireSession(getDatabase(), { token: readSessionToken(req), now });
  } catch (error) {
    sendFailure(res, error);
    return null;
  }
  if (guard.unauthorized === true) {
    sendJson(res, 401, { error: guard.message });
    return null;
  }
  if (ownerOnly && !isReviewOwner(guard.session.email)) {
    sendJson(res, 404, { error: MESSAGES.unknownPath });
    return null;
  }
  const shown = req.headers['x-account'];
  if (shown === undefined ? requireAccount : shown !== guard.session.userId) {
    sendJson(res, 409, { error: MESSAGES.otherAccount });
    return null;
  }
  return guard.session;
}

async function sessionUserId(req, res, now) {
  const session = await sessionOrNull(req, res, now);
  return session === null ? null : session.userId;
}

// Skapar raden högst en gång per id från sidan. Svaret är { result }, eller null när
// anropet redan är besvarat. Utan huvudet X-Save-Id skapas raden som vanligt.
async function savedOrNull(req, res, { userId, pathname, value, now, alsoLock, sessionToken }, { create, find }) {
  const saveId = req.headers['x-save-id'] ?? null;
  if (saveId !== null && !SAVE_ID_PATTERN.test(saveId)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return null;
  }
  const db = getDatabase();
  let saved;
  try {
    saved = await saveOnce(db, { userId, saveId, pathname, value, now, alsoLock, sessionToken }, {
      create: () => create(db),
      find: (id) => find(db, id)
    });
  } catch (error) {
    sendFailure(res, error);
    return null;
  }
  if (saved.rejected !== undefined) {
    const { status, error } = SAVE_REJECTIONS[saved.rejected];
    sendJson(res, status, { error });
    return null;
  }
  return saved;
}

// Kontots kategorilista. Ett läsfel ger 500, som andra läsfel; svaret är då
// null och anropet är redan besvarat.
async function categoriesOrNull(res, userId) {
  try {
    return await readCategories(userId);
  } catch (error) {
    sendFailure(res, error);
    return null;
  }
}

async function handleReadCategories(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let categories;
  let usage;
  try {
    categories = await readCategories(userId);
    usage = await readCategoryUsage(userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { categories, usage });
}

async function handleCreateCategory(req, res, now, pathname) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateNewCategory(draft);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  const saved = await savedOrNull(req, res, { userId, pathname, value: result.value, now }, {
    create: async (db) => {
      const added = await addCategory(userId, result.value, { db, now });
      return { id: added.status === 'created' ? added.category.key : null, result: added };
    },
    find: async (db, id) => {
      const category = await readCategory(userId, id, { db });
      return category === null ? null : { status: 'created', category };
    }
  });
  if (saved === null) {
    return;
  }
  const created = saved.result;
  if (created.status === 'invalid') {
    sendJson(res, 400, { error: created.errors[0].message, fieldErrors: created.errors });
    return;
  }
  sendJson(res, 201, { category: created.category });
}

// Svaren från changeCategory och removeCategory.
function sendCategoryResult(res, result) {
  if (result.status === 'notFound') {
    sendJson(res, 404, { error: MESSAGES.categoryNotFound });
    return;
  }
  if (result.status === 'standard') {
    sendJson(res, 400, { error: MESSAGES.standardCategoryRemoval });
    return;
  }
  if (result.status === 'invalid') {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  if (result.status === 'changed') {
    sendJson(res, 200, { category: result.category });
    return;
  }
  sendJson(res, 200, { budgetNotice: result.budgetNotice });
}

async function handleChangeCategory(req, res, now, key) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const change = parseBody(await readBody(req));
  if (change === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await changeCategory(userId, key, change, { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendCategoryResult(res, result);
}

// Kroppen för DELETE är ett vanligt objekt med högst nyckeln target.
function isRemovalBody(body) {
  return isPlainObject(body) && Object.keys(body).every((key) => key === 'target');
}

async function handleRemoveCategory(req, res, now, key) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (!isRemovalBody(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await removeCategory(userId, key, body.target, todayIso());
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status === 'permanent') {
    sendJson(res, 400, { error: MESSAGES.permanentCategoryRemoval });
    return;
  }
  sendCategoryResult(res, result);
}

function isOverlapDismissal(body) {
  return (
    isPlainObject(body) &&
    typeof body.postKey === 'string' &&
    typeof body.goalId === 'string' &&
    SAVING_OVERLAP_POST_KEY.test(body.postKey)
  );
}

async function handleDismissSavingOverlap(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (!isOverlapDismissal(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let saved;
  try {
    saved = await dismissSavingOverlap(userId, body.postKey, body.goalId, { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!saved) {
    sendJson(res, 404, { error: MESSAGES.savingOverlapNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleReadNotices(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let notices;
  try {
    notices = await readNotices(userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { notices });
}

async function handleMarkNoticeShown(req, res, now, kind) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let marked;
  try {
    marked = await markNoticeShown(userId, kind, { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!marked) {
    sendJson(res, 404, { error: MESSAGES.noticeNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleReadMonth(req, res, now, month) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  let result;
  let previous;
  let earlier;
  try {
    result = await readMonth(userId, month);
    previous = month === FIRST_MONTH ? null : await readMonth(userId, shiftMonth(month, -1));
    earlier = await readEarlierTotals(userId, month);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, {
    items: result.items,
    totals: result.totals,
    budgets: result.budgets,
    overlaps: result.overlaps,
    previousTotals: previous === null ? null : previous.totals,
    trend: [...earlier, ...(previous === null ? [] : [{ month: shiftMonth(month, -1), ...previous.totals }]), { month, ...result.totals }]
  });
}

async function handleSetBudget(req, res, now, month) {
  const session = await sessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  const body = parseBody(await readBody(req));
  if (body === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const categories = await categoriesOrNull(res, session.userId);
  if (categories === null) {
    return;
  }
  const result = validateBudgetDraft(body, categories);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let budgets;
  try {
    await setBudget(session.userId, month, result.value.category, result.value.amountOre, { now });
    budgets = (await readMonth(session.userId, month)).budgets;
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { budgets });
}

async function handleDeleteBudget(req, res, now, month, category) {
  const session = await sessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  let removed;
  try {
    removed = await removeBudget(session.userId, month, category);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!removed) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleReadOverview(req, res, now, month) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  let result;
  try {
    result = await readOverview(userId, month, OVERVIEW_MONTHS);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { months: result.months, savedThisYear: result.savedThisYear });
}

async function handleReadReport(req, res, now, report) {
  const session = await sessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  if (!isValidIsoMonth(report.month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  if (report.count < OVERVIEW_MIN_MONTHS || report.count > OVERVIEW_MAX_MONTHS) {
    sendJson(res, 400, { error: MESSAGES.invalidReportCount });
    return;
  }
  let result;
  try {
    result = await readReport(session.userId, report.month, report.count);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (report.csv) {
    const categories = await categoriesOrNull(res, session.userId);
    if (categories === null) {
      return;
    }
    sendCsv(res, reportFileName(report.month), toCsv(reportCsvRows(result, categories)));
    return;
  }
  sendJson(res, 200, { months: result.months, countedMonths: result.countedMonths, rows: result.rows, largest: result.largest });
}

async function handleDeleteMonthItem(req, res, now, itemId) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let removed;
  try {
    removed = await removeMonthItem(userId, itemId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!removed) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleReadCategoryHistory(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let history;
  try {
    history = await readCategoryHistory(userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { history });
}

// Posten ur en rad i kontoutdraget, eller null när den inte går att spara i månaden.
function importedItem(draft, month, categories) {
  if (!isPlainObject(draft) || !Object.keys(draft).every((key) => IMPORT_FIELDS.includes(key))) {
    return null;
  }
  const result = validateMonthItemDraft(draft, categories);
  const isInMonth = result.ok && result.value.occurredOn !== null && monthOfIsoDate(result.value.occurredOn) === month;
  return isInMonth ? result.value : null;
}

async function handleImportItems(req, res, now, month, pathname) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  const body = parseBody(await readBody(req));
  const drafts = isPlainObject(body) && Array.isArray(body.items) ? body.items : [];
  if (drafts.length === 0 || drafts.length > IMPORT_MAX_ITEMS || req.headers['x-save-id'] === undefined) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const categories = await categoriesOrNull(res, userId);
  if (categories === null) {
    return;
  }
  const items = drafts.map((draft) => importedItem(draft, month, categories));
  if (items.includes(null)) {
    sendJson(res, 400, { error: MESSAGES.importRejected });
    return;
  }
  const saved = await savedOrNull(req, res, { userId, pathname, value: items, now }, {
    create: async (db) => ({ id: await importItems(userId, month, items, { db, now }), result: { saved: items.length } }),
    find: async () => ({ saved: items.length })
  });
  if (saved !== null) {
    sendJson(res, 201, saved.result);
  }
}

async function handleCreateMonthItem(req, res, now, month, pathname) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const categories = await categoriesOrNull(res, userId);
  if (categories === null) {
    return;
  }
  const result = validateMonthItemDraft(draft, categories);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  const monthError = checkBillMonth(result.value.isBill, result.value.occurredOn, month);
  if (monthError !== null) {
    sendJson(res, 400, { error: monthError.message, fieldErrors: [monthError] });
    return;
  }
  const saved = await savedOrNull(req, res, { userId, pathname, value: result.value, now }, {
    create: async (db) => {
      const item = await addMonthItem(userId, month, result.value, { db, now });
      return { id: item.id, result: item };
    },
    find: (db, id) => readMonthItem(userId, id, { db })
  });
  if (saved === null) {
    return;
  }
  sendJson(res, 201, { item: saved.result });
}

async function handleUpdateMonthItem(req, res, now, itemId) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const categories = await categoriesOrNull(res, userId);
  if (categories === null) {
    return;
  }
  const result = validateMonthItemDraft(draft, categories);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let item;
  try {
    item = await updateMonthItem(userId, itemId, result.value, { keptBillErrors: keptItemBillErrors(draft, result.value, categories) });
  } catch (error) {
    if (sendRejection(res, error)) {
      return;
    }
    sendFailure(res, error);
    return;
  }
  if (item === null) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  sendJson(res, 200, { item });
}

async function handleCreateTemplate(req, res, now, month, pathname) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const categories = await categoriesOrNull(res, userId);
  if (categories === null) {
    return;
  }
  const result = validateTemplateDraft(draft, month, categories);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  const saved = await savedOrNull(req, res, { userId, pathname, value: result.value, now }, {
    create: async (db) => {
      const template = await addTemplate(userId, month, result.value, { db, now });
      return { id: template.id, result: template };
    },
    find: (db, id) => readTemplate(userId, id, { db })
  });
  if (saved === null) {
    return;
  }
  sendJson(res, 201, { template: saved.result });
}

async function handleChangeTemplate(req, res, now, seriesId, month) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const categories = await categoriesOrNull(res, userId);
  if (categories === null) {
    return;
  }
  const result = validateTemplateDraft(draft, month, categories);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let template;
  try {
    template = await changeTemplateFrom(userId, seriesId, month, result.value, {
      now,
      keptBillError: keptTemplateBillError(result.value, categories)
    });
  } catch (error) {
    if (sendRejection(res, error)) {
      return;
    }
    sendFailure(res, error);
    return;
  }
  if (template === null) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  sendJson(res, 200, { template });
}

async function handleEndTemplate(req, res, now, seriesId, month) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  let ended;
  try {
    ended = await endTemplate(userId, seriesId, month);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!ended) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleSetMonthOverride(req, res, now, templateId, month) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  const body = parseBody(await readBody(req));
  if (body === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateOverrideDraft(body);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let changed;
  try {
    changed = result.value.skipped
      ? await skipMonth(userId, templateId, month, { now })
      : await setOverride(userId, templateId, month, result.value.amountOre, { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!changed) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  let result2;
  try {
    result2 = await readMonth(userId, month);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { items: result2.items, totals: result2.totals, budgets: result2.budgets });
}

// Felen som gäller för en engångspost när kroppen saknar isBill och radens
// is_bill behålls som på: checkBillRules och B8, i den ordningen, ur samma
// kropp med växeln på (spec 9, "Servern (paket 11)"). checkBillMonth prövas mot
// radens månad i updateMonthItem.
function keptItemBillErrors(draft, value, categories) {
  if (value.isBill !== null) {
    return [];
  }
  const withBill = validateMonthItemDraft({ ...draft, isBill: true }, categories);
  if (withBill.ok) {
    return [];
  }
  return withBill.errors.filter((error) => error.field === 'isBill' || error.field === 'occurredOn');
}

// Felet ur checkBillRules när kroppen saknar isBill och versionens is_bill
// behålls som på.
function keptTemplateBillError(value, categories) {
  if (value.isBill !== null) {
    return null;
  }
  return checkBillRules({
    isBill: true,
    kind: value.kind,
    categoryType: findCategory(categories, value.category).type,
    recurring: true
  });
}

function sendRejection(res, error) {
  if (!(error instanceof PostChangeRejected)) {
    return false;
  }
  if (error.fieldError === null) {
    sendJson(res, 400, { error: MESSAGES.overdueItemLocked });
  } else {
    sendJson(res, 400, { error: error.fieldError.message, fieldErrors: [error.fieldError] });
  }
  return true;
}

async function handleReadBills(req, res, now, today) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoDate(today)) {
    sendJson(res, 400, { error: MESSAGES.invalidToday });
    return;
  }
  let bills;
  let reminders;
  try {
    bills = await readUpcomingBills(userId, today);
    reminders = await collectReminders(userId, today);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { bills, reminders });
}

async function handleMarkOccurrencePaid(req, res, now, key) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let marked;
  try {
    marked = await markOccurrencePaid(userId, key, { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!marked) {
    sendJson(res, 404, { error: MESSAGES.billNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function goalSessionOrNull(req, res, now) {
  const session = await sessionOrNull(req, res, now);
  if (session === null) {
    return null;
  }
  return session;
}

async function handleReadGoals(req, res, now, today) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  if (!isValidIsoDate(today)) {
    sendJson(res, 400, { error: MESSAGES.invalidToday });
    return;
  }
  let goals;
  try {
    goals = await readGoals(session.userId, today);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { goals });
}

async function handleReadContracts(req, res, now, today) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoDate(today)) {
    sendJson(res, 400, { error: MESSAGES.invalidToday });
    return;
  }
  let contracts;
  try {
    contracts = await readContracts(userId, today);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { contracts });
}

async function handleReadCalendar(req, res, now, month) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  let calendar;
  try {
    calendar = await readCalendar(userId, month);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, calendar);
}

async function handleSetUsage(req, res, now, seriesId) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (typeof body?.used !== 'boolean') {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  if (!isValidIsoDate(body.today)) {
    sendJson(res, 400, { error: MESSAGES.invalidToday });
    return;
  }
  let saved;
  try {
    saved = await setUsage(userId, seriesId, body.used, body.today, { now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!saved) {
    sendJson(res, 404, { error: MESSAGES.entryNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleCreateGoal(req, res, now, pathname) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateGoalDraft(draft);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  const saved = await savedOrNull(req, res, { userId: session.userId, pathname, value: result.value, now }, {
    create: async (db) => {
      const goal = await addGoal(session.userId, result.value, { db, now });
      return { id: goal.id, result: goal };
    },
    find: (db, id) => readGoal(session.userId, id, { db })
  });
  if (saved === null) {
    return;
  }
  sendJson(res, 201, { goal: saved.result });
}

async function handleUpdateGoal(req, res, now, goalId) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateGoalDraft(draft);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let goal;
  try {
    goal = await updateGoal(session.userId, goalId, result.value);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (goal === null) {
    sendJson(res, 404, { error: MESSAGES.goalNotFound });
    return;
  }
  sendJson(res, 200, { goal });
}

async function handleDeleteGoal(req, res, now, goalId) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  let removed;
  try {
    removed = await removeGoal(session.userId, goalId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!removed) {
    sendJson(res, 404, { error: MESSAGES.goalNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleCreateDeposit(req, res, now, goalId, pathname) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateDepositDraft(draft);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  const saved = await savedOrNull(req, res, { userId: session.userId, pathname, value: result.value, now }, {
    create: async (db) => {
      const deposit = await addDeposit(session.userId, goalId, result.value, { db, now });
      return { id: deposit === null ? null : deposit.id, result: deposit };
    },
    find: (db, id) => readDeposit(session.userId, id, { db })
  });
  if (saved === null) {
    return;
  }
  if (saved.result === null) {
    sendJson(res, 404, { error: MESSAGES.goalNotFound });
    return;
  }
  sendJson(res, 201, { deposit: saved.result });
}

async function handleUpdateDeposit(req, res, now, depositId) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateDepositDraft(draft);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let deposit;
  try {
    deposit = await updateDeposit(session.userId, depositId, result.value);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (deposit === null) {
    sendJson(res, 404, { error: MESSAGES.depositNotFound });
    return;
  }
  sendJson(res, 200, { deposit });
}

async function handleDeleteDeposit(req, res, now, depositId) {
  const session = await goalSessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  let removed;
  try {
    removed = await removeDeposit(session.userId, depositId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!removed) {
    sendJson(res, 404, { error: MESSAGES.depositNotFound });
    return;
  }
  res.writeHead(204);
  res.end();
}

function sendAuthError(res, result) {
  const body = { error: result.message };
  if (Array.isArray(result.errors)) {
    body.fieldErrors = result.errors;
  } else if (typeof result.field === 'string') {
    body.fieldErrors = [{ field: result.field, message: result.message }];
  }
  sendJson(res, result.status, body);
}

function sendCodeResult(res, result) {
  if (result.status !== 202) {
    sendAuthError(res, result);
    return;
  }
  sendJson(res, 202, result.uncertain === true ? { token: result.token, uncertain: true } : { token: result.token });
}

async function handleRegister(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const appUrl = publicBaseUrl(req);
  if (appUrl === null) {
    sendJson(res, 500, { error: MESSAGES.missingAppUrl });
    return;
  }
  let result;
  try {
    result = await requestCode(getDatabase(), { email: body.email, password: body.password, ip: clientIp(req), now, appUrl });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendCodeResult(res, result);
}

async function handleResendCode(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const appUrl = publicBaseUrl(req);
  if (appUrl === null) {
    sendJson(res, 500, { error: MESSAGES.missingAppUrl });
    return;
  }
  let result;
  try {
    result = await resendCode(getDatabase(), { token: body.token, ip: clientIp(req), now, appUrl });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendCodeResult(res, result);
}

async function handleConfirmCode(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await confirmRegistration(getDatabase(), { token: body.token, code: body.code, now, today: todayIso() });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendAuthError(res, result);
    return;
  }
  res.writeHead(204, { 'Set-Cookie': sessionCookie(result.token) });
  res.end();
  visits.countRegistration();
}

async function handleLogin(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await logIn(getDatabase(), { email: body.email, password: body.password, ip: clientIp(req), now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendJson(res, result.status, { error: result.message });
    return;
  }
  res.writeHead(204, { 'Set-Cookie': sessionCookie(result.token) });
  res.end();
}

async function handleLogout(req, res, now) {
  try {
    await logOut(getDatabase(), { token: readSessionToken(req), now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  res.writeHead(204, { 'Set-Cookie': clearedSessionCookie() });
  res.end();
}

async function handleForgotPassword(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const url = publicBaseUrl(req);
  if (url === null) {
    sendJson(res, 500, { error: MESSAGES.missingAppUrl });
    return;
  }
  let result;
  try {
    result = await requestPasswordReset(getDatabase(), { email: body.email, ip: clientIp(req), now, appUrl: url });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 202) {
    sendJson(res, result.status, { error: result.message });
    return;
  }
  res.writeHead(202);
  res.end();
  // Efter svaret, så att varken svaret eller svarstiden visar om adressen har ett konto.
  runInBackground('glomt-losenord', result.finish);
}

async function handleResetPassword(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await resetPassword(getDatabase(), { token: body.token, password: body.password, now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendAuthError(res, result);
    return;
  }
  res.writeHead(204, { 'Set-Cookie': sessionCookie(result.token) });
  res.end();
}

async function handleMe(req, res, now) {
  const session = await sessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  sendJson(res, 200, {
    email: session.email,
    id: session.userId,
    mailings: isMailingOn(),
    ...(isReviewOwner(session.email) && { reviewOwner: true })
  });
}

// Efter en ändring som kan röra startsidans recensioner läses de om, också när ändringen
// kastar: den kan ha sparats fast svaret försvann.
async function withFreshReviews(work) {
  try {
    return await work();
  } finally {
    await refreshPublished(getDatabase());
  }
}

// Begäran om en kod för kontot: request är requestDeleteCode eller requestEmailChange.
async function answerAccountCode(req, res, now, request, field) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await request(getDatabase(), { userId: session.userId, sessionToken: readSessionToken(req), [field]: body[field], ip: clientIp(req), now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendCodeResult(res, result);
}

async function handleRequestDeleteCode(req, res, now) {
  await answerAccountCode(req, res, now, requestDeleteCode, 'password');
}

async function handleRequestEmailChange(req, res, now) {
  await answerAccountCode(req, res, now, requestEmailChange, 'email');
}

async function handleChangeEmail(req, res, now) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await withFreshReviews(() => confirmEmailChange(getDatabase(), {
      userId: session.userId,
      sessionToken: readSessionToken(req),
      token: body.token,
      oldCode: body.oldCode,
      newCode: body.newCode,
      now
    }));
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 200) {
    sendAuthError(res, result);
    return;
  }
  sendJson(res, 200, { email: result.email }, { 'Set-Cookie': sessionCookie(result.token) });
  runInBackground('epost-bytt', () => tellEmailChanged(getDatabase(), { email: result.previousEmail, now }));
}

async function handleLogOutEverywhere(req, res, now) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  try {
    await logOutEverywhere(getDatabase(), { userId: session.userId, now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  res.writeHead(204, { 'Set-Cookie': clearedSessionCookie() });
  res.end();
}

async function handleDeleteAccount(req, res, now) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await withFreshReviews(() => (
      deleteAccount(getDatabase(), { userId: session.userId, sessionToken: readSessionToken(req), token: body.token, code: body.code, now })
    ));
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendAuthError(res, result);
    return;
  }
  res.writeHead(204, { 'Set-Cookie': clearedSessionCookie() });
  res.end();
}

// Har något utskick blivit klart nyligen? Utan utskicken är frågan ointressant.
async function mailSettingsBody(settings, now) {
  return { ...settings, delayed: isMailingOn() && await areMailingsDelayed(getDatabase(), { now }) };
}

async function handleReadMailSettings(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let settings;
  try {
    settings = await mailSettingsBody(await readMailSettings(userId), now);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, settings);
}

function isMailSettings(body) {
  return isPlainObject(body)
    && Object.keys(body).length === 2
    && typeof body.reminders === 'boolean'
    && typeof body.monthlyReport === 'boolean';
}

async function handleSaveMailSettings(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const body = parseBody(await readBody(req));
  if (!isMailSettings(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let settings;
  try {
    settings = await mailSettingsBody(await saveMailSettings(userId, body), now);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, settings);
}

// Utan session: nyckeln i länken räcker, och den kan bara stänga av. Svaret är detsamma
// för en okänd nyckel.
async function handleUnsubscribe(res, key) {
  let isKnown;
  try {
    isKnown = await unsubscribe(key);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (!isKnown) {
    sendJson(res, 404, { error: MESSAGES.brokenUnsubscribeLink });
    return;
  }
  res.writeHead(204);
  res.end();
}

// Startas utifrån med nyckeln i MAILING_JOB_KEY, utan session. Svaret kommer när körningen är klar.
async function handleMailingJob(req, res, now) {
  let status = 401;
  if (matchesJobKey(req.headers.authorization)) {
    try {
      status = await runMailingJob(getDatabase(), { now });
    } catch (error) {
      sendFailure(res, error);
      return;
    }
  }
  res.writeHead(status, status === 204 ? undefined : { 'Content-Length': 0 });
  res.end();
}

async function handleReadPartner(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let partner;
  try {
    partner = await readPartner(getDatabase(), { userId, now });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, partner);
}

// Anropen som ändrar något hos partnern eller bär ett token. De kräver X-Account. isValid
// prövar kroppen, som är null för ett anrop utan kropp. run får sessionens token, som
// prövas igen i transaktionen, och svarar med { status, … }.
async function answerPartner(req, res, now, { isValid, run }) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  const body = isValid === null ? null : parseBody(await readBody(req));
  if (isValid !== null && !(isPlainObject(body) && isValid(body))) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await run(session.userId, body, readSessionToken(req));
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  const { status, message, ...answer } = result;
  if (message !== undefined) {
    sendAuthError(res, result);
    return;
  }
  if (status === 204) {
    res.writeHead(204);
    res.end();
    return;
  }
  sendJson(res, status, answer);
}

async function handleSetSharing(req, res, now) {
  await answerPartner(req, res, now, {
    isValid: ({ linkId, shares }) => typeof linkId === 'string' && typeof shares === 'boolean',
    run: (userId, { linkId, shares }, sessionToken) => setSharing(getDatabase(), { userId, sessionToken, linkId, shares, now })
  });
}

async function handleRemovePartner(req, res, now) {
  await answerPartner(req, res, now, {
    isValid: ({ linkId }) => typeof linkId === 'string',
    run: (userId, { linkId }, sessionToken) => removeLink(getDatabase(), { userId, sessionToken, linkId, now })
  });
}

async function handleInvitePartner(req, res, now) {
  await answerPartner(req, res, now, {
    isValid: () => true,
    run: (userId, { email }, sessionToken) => {
      const appUrl = publicBaseUrl(req);
      return appUrl === null
        ? { status: 500, message: MESSAGES.missingAppUrl }
        : requestInvite(getDatabase(), { userId, sessionToken, email, ip: clientIp(req), now, appUrl });
    }
  });
}

async function handleCancelInvite(req, res, now) {
  await answerPartner(req, res, now, {
    isValid: null,
    run: async (userId) => {
      await cancelInvite(getDatabase(), { userId });
      return { status: 204 };
    }
  });
}

async function handleReadInvite(req, res, now) {
  await answerPartner(req, res, now, {
    isValid: () => true,
    run: (userId, { token }) => readInvite(getDatabase(), { userId, token, now })
  });
}

async function handleAnswerInvite(req, res, now) {
  await answerPartner(req, res, now, {
    isValid: ({ accept }) => typeof accept === 'boolean',
    run: (userId, { token, accept }, sessionToken) => answerInvite(getDatabase(), { userId, sessionToken, token, accept, now })
  });
}

// Den enda vägen som lämnar ut uppgifter ur ett annat konto. Rätten avgörs i
// partner-access.js, och budget är null både utan partner och när partnern svarat Nej.
async function handleReadPartnerBudget(req, res, now, { month, today }) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  if (!isValidIsoMonth(month)) {
    sendJson(res, 400, { error: MESSAGES.invalidMonth });
    return;
  }
  if (!isValidIsoDate(today)) {
    sendJson(res, 400, { error: MESSAGES.invalidToday });
    return;
  }
  let budget;
  try {
    budget = await readPartnerBudget(userId, month, today);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { budget });
}

async function handleReadShared(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let shared;
  try {
    shared = await readShared(getDatabase(), userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, shared);
}

async function handleCreateShared(req, res, now, pathname) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  const { userId } = session;
  const draft = parseBody(await readBody(req));
  if (!isPlainObject(draft) || typeof draft.linkId !== 'string') {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const result = validateSharedDraft(draft);
  if (!result.ok) {
    sendJson(res, 400, { error: result.errors[0].message, fieldErrors: result.errors });
    return;
  }
  let partnerId;
  try {
    partnerId = await readPartnerId(getDatabase(), userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  const { linkId } = draft;
  const saved = await savedOrNull(req, res, { userId, pathname, value: { linkId, ...result.value }, now, alsoLock: partnerId, sessionToken: readSessionToken(req) }, {
    create: async (db) => {
      const added = await addEntry(db, { userId, linkId, value: result.value, now });
      return { id: added.entry?.id ?? null, result: added };
    },
    find: async (db, id) => {
      const entry = await readEntry(db, userId, id);
      return entry === null ? null : { entry };
    }
  });
  if (saved === null) {
    return;
  }
  const { entry, refused } = saved.result;
  if (refused !== undefined) {
    sendJson(res, refused.status, { error: refused.message });
    return;
  }
  if (entry === null) {
    sendJson(res, 404, { error: PARTNER_MESSAGES.linkGone });
    return;
  }
  sendJson(res, 201, { entry });
}

async function handleDeleteShared(req, res, now, entryId) {
  await answerPartner(req, res, now, {
    isValid: null,
    run: (userId, body, sessionToken) => removeEntry(getDatabase(), { userId, sessionToken, entryId, now })
  });
}

async function handleDeleteSharedList(req, res, now, linkId) {
  await answerPartner(req, res, now, {
    isValid: null,
    run: async (userId) => (await removeList(getDatabase(), { userId, linkId })
      ? { status: 204 }
      : { status: 404, message: MESSAGES.sharedListGone })
  });
}

async function handleReadReview(req, res, now) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  let review;
  try {
    review = await readReview(getDatabase(), userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, { review });
}

async function handleSaveReview(req, res, now) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  if (isReviewOwner(session.email)) {
    sendAuthError(res, OWNER_CANNOT_WRITE);
    return;
  }
  const draft = parseBody(await readBody(req));
  if (draft === UNPARSABLE) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const { ok, value, errors } = validateReviewDraft(draft);
  if (!ok) {
    sendJson(res, 400, { error: errors[0].message, fieldErrors: errors });
    return;
  }
  let result;
  try {
    result = await withFreshReviews(() => saveReview(getDatabase(), { userId: session.userId, sessionToken: readSessionToken(req), value, now }));
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 200) {
    sendAuthError(res, result);
    return;
  }
  sendJson(res, 200, { review: result.review });
}

async function handleRemoveReview(req, res, now) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true });
  if (session === null) {
    return;
  }
  let result;
  try {
    result = await withFreshReviews(() => removeReview(getDatabase(), { userId: session.userId, sessionToken: readSessionToken(req), now }));
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendAuthError(res, result);
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleReadReviewsToJudge(req, res, now) {
  const session = await sessionOrNull(req, res, now, { ownerOnly: true });
  if (session === null) {
    return;
  }
  await refreshPublished(getDatabase());
  let list;
  try {
    list = await readReviewsToJudge(getDatabase(), session.userId);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendJson(res, 200, list);
}

async function handleJudgeReview(req, res, now, reviewId) {
  const session = await sessionOrNull(req, res, now, { requireAccount: true, ownerOnly: true });
  if (session === null) {
    return;
  }
  // En kropp som inte går att tolka har inte heller någon status.
  const status = parseBody(await readBody(req))?.status;
  if (!REVIEW_STATUSES.includes(status)) {
    sendJson(res, 400, { error: REVIEW_MESSAGES.invalidStatus });
    return;
  }
  let result;
  try {
    result = await withFreshReviews(() => (
      judgeReview(getDatabase(), { userId: session.userId, sessionToken: readSessionToken(req), reviewId, status, now })
    ));
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendAuthError(res, { message: MESSAGES.unknownPath, ...result });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleSubscribe(req, res, now) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  const url = publicBaseUrl(req);
  if (url === null) {
    sendJson(res, 500, { error: MESSAGES.missingAppUrl });
    return;
  }
  let result;
  try {
    result = await requestSubscription(getDatabase(), { email: body.email, ip: clientIp(req), now, appUrl: url });
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 202) {
    sendJson(res, result.status, { error: result.message });
    return;
  }
  res.writeHead(202);
  res.end();
  // Efter svaret, så att varken svaret eller svarstiden visar om adressen redan är med.
  runInBackground('nyhetsbrev', result.finish);
}

// Bekräftelsen och avslutet: nyckeln i kroppen, och 204 eller ett fel med text.
async function answerSubscriptionToken(req, res, work) {
  const body = parseBody(await readBody(req));
  if (!isPlainObject(body)) {
    sendJson(res, 400, { error: UNPARSABLE_MESSAGE });
    return;
  }
  let result;
  try {
    result = await work(body.token);
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  if (result.status !== 204) {
    sendJson(res, result.status, { error: result.message });
    return;
  }
  res.writeHead(204);
  res.end();
}

async function handleConfirmSubscription(req, res, now) {
  await answerSubscriptionToken(req, res, (token) => confirmSubscription(getDatabase(), { token, now }));
}

async function handleEndSubscription(req, res, now) {
  await answerSubscriptionToken(req, res, (token) => endSubscription(getDatabase(), { token, now }));
}

// Tabell, kolumner och sortering. goal_counting_start har ingen kolumn id och
// en rad per konto.
const EXPORT_TABLES = Object.freeze([
  ['templates', 'id, series_id, kind, name, amount_ore, category, interval, start_date, from_month, to_month, created_at, is_bill, remind_days, bill_reference, binding_until', 'created_at, id'],
  ['month_items', 'id, month, kind, name, amount_ore, category, occurred_on, note, created_at, source, is_bill, remind_days, bill_reference, original_due_on', 'created_at, id'],
  ['overrides', 'id, template_id, month, amount_ore, skipped, created_at', 'created_at, id'],
  ['budgets', 'id, month, category, amount_ore, created_at', 'created_at, id'],
  ['bills', 'id, name, amount_ore, due_date, anchor_date, interval, remind_days, paid_at, created_at', 'created_at, id'],
  ['bill_payments', 'id, series_id, month_item_id, month, paid_at, created_at', 'created_at, id'],
  ['goals', 'id, name, target_ore, target_date, created_at', 'created_at, id'],
  ['goal_deposits', 'id, goal_id, amount_ore, made_on, created_at', 'created_at, id'],
  ['categories', 'id, type, name, icon, color, hidden, created_at', 'created_at, id'],
  ['category_settings', 'category_key, hidden, name, icon, color, created_at', 'created_at, id'],
  ['migration_log', 'version, table_name, kind, from_value, to_value, row_count, created_at', 'created_at, id'],
  ['account_notices', 'kind, month, shown_at, created_at', 'created_at, id'],
  ['goal_counting_start', 'from_month, created_at', 'created_at'],
  ['saving_overlap_dismissals', 'post_key, goal_id, created_at', 'created_at, id'],
  ['subscription_checks', 'series_id, used, answered_on, created_at', 'series_id'],
  ['mail_settings', 'reminders, monthly_report', 'user_id'],
  ['mailings', 'item_key, created_at', 'created_at, item_key'],
  ['partner_links', 'shares, created_at', 'created_at'],
  ['partner_invites', 'email, created_at, expires_at', 'created_at'],
  ['shared_entries', 'link_id, mine, kind, name, amount_ore, partner_share_ore, spent_on, created_at', 'created_at, entry_id'],
  ['reviews', 'stars, name, body, status, created_at, updated_at, decided_at', 'created_at'],
  ['sessions', 'created_at, expires_at, revoked_at', 'created_at, id']
]);

// Årets poster som appen visar dem, med undantag och insättningar (ARKITEKTUR.md, "Etapp 6.3").
async function handleExportItemsCsv(req, res, now, year) {
  const userId = await sessionUserId(req, res, now);
  if (userId === null) {
    return;
  }
  const categories = await categoriesOrNull(res, userId);
  if (categories === null) {
    return;
  }
  const months = [];
  try {
    for (let offset = 0; offset < 12; offset += 1) {
      const month = shiftMonth(`${year}-01`, offset);
      months.push({ month, items: (await readMonth(userId, month)).items });
    }
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  sendCsv(res, itemsFileName(year), toCsv(itemsCsvRows(months, categories)));
}

async function handleExport(req, res, now) {
  const session = await sessionOrNull(req, res, now);
  if (session === null) {
    return;
  }
  const data = { exportedAt: now, email: session.email };
  try {
    [data.account] = await readRows(getDatabase(), 'SELECT created_at FROM users WHERE id = ?', [session.userId]);
    for (const [table, columns, orderBy] of EXPORT_TABLES) {
      data[table] = await readRows(getDatabase(), `SELECT ${columns} FROM ${table} WHERE user_id = ? ORDER BY ${orderBy}`, [session.userId]);
    }
    // Nyhetsbrevet hör till adressen, inte till kontot.
    data.newsletter_subscribers = await readRows(
      getDatabase(),
      'SELECT created_at, confirmed_at FROM newsletter_subscribers WHERE email = ?',
      [session.email]
    );
    // Ett misslyckat försök kan vara någon annans, och då är IP-adressen den personens uppgift.
    data.login_attempts = await readRows(
      getDatabase(),
      `SELECT created_at, succeeded, CASE WHEN succeeded = 1 THEN request_ip END AS request_ip
         FROM login_attempts WHERE email = ? ORDER BY created_at, id`,
      [session.email]
    );
  } catch (error) {
    sendFailure(res, error);
    return;
  }
  const text = JSON.stringify(data, null, 2);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Content-Disposition': 'attachment; filename="hem-och-ekonomi.json"'
  });
  res.end(text);
}
