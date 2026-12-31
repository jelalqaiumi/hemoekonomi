import {
  BILL_STATUSES,
  REMIND_DAYS_DEFAULT,
  REMIND_DAYS_MAX,
  REMIND_DAYS_MIN,
  billDaysText,
  billStatus,
  reminderNoticeText
} from '/core/bill.js';
import {
  CATEGORY_COLORS,
  CATEGORY_COLOR_LABELS,
  CATEGORY_ICONS,
  CATEGORY_ICON_LABELS,
  CATEGORY_TYPES,
  CATEGORY_TYPE_LABELS,
  GOALS_CATEGORY_KEY,
  KIND_BY_CATEGORY_TYPE,
  findCategory,
  itemSections,
  nextFreeColor,
  removalConfirmationText
} from '/core/category.js';
import { expenseSlices, largestFlowOre, leftSummary, trendSummary } from '/core/chart.js';
import {
  PARTIAL_DATE_TEXT,
  isValidIsoDate,
  monthLabel,
  monthName,
  monthOfIsoDate,
  overdueSinceText,
  shiftMonth,
  todayIso
} from '/core/dates.js';
import { approxMonthlyText } from '/core/cost.js';
import { INTERVAL_LABELS } from '/core/entry.js';
import { ITEM_KIND_LABELS } from '/core/item.js';
import { GOAL_STATUSES, PERCENT_FULL, PERCENT_MIN, goalForecast, goalForecastText } from '/core/goal.js';
import { formatSek, oreToSek } from '/core/money.js';
import {
  PERCENT_STATES,
  PERCENT_TENTHS_WHOLE,
  categoryPercentTenths,
  formatPercent,
  percentChangeText,
  totalsPercent
} from '/core/percent.js';
import { itemsFileName } from '/core/items-csv.js';
import { COMPARISON_VISIBLE } from '/core/comparison-visible.js';
import { reportFileName } from '/core/report-csv.js';
import { iconElement } from '/ikoner.js';
import { createContractsView } from '/avtal.js';
import { createImportView } from '/import.js';
import { createComparison } from '/jamforelse.js';
import { createCalendarView } from '/kalender.js';
import { createCalcView } from '/rakna.js';
import { createPartnerCard, createPartnerView } from '/partner.js';
import { createReviews } from '/recension.js';
import { createSharedView } from '/gemensamt.js';

const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const CHART_EMPTY_TEXT = 'Inga utgifter att visa i diagrammet ännu.';
const REPORT_EMPTY_TEXT = 'Inget att visa för perioden.';
const CHART_TITLE = 'Utgifter per kategori';
const RING_EMPTY_TEXT = 'Ringen visas när månaden har en utgift.';
const RING_HINT_TEXT = 'Välj en kategori för att se dess utgifter.';
const TREND_EMPTY_TEXT = 'Inga inkomster eller utgifter de senaste sex månaderna ännu.';
const TREND_UNKNOWN = '\u2013';
const NO_AMOUNT = '\u2013';
// Samma ord som formulärets fält.
const BILL_REFERENCE_LABEL = 'OCR-nummer eller bankgiro';
const RING_CENTER_LABEL = 'Utgifter';
const RING_TOTAL_LABEL = 'Totalt';
// Så många tusendelar för långt ritas sektorn som slutar vid 1000: Chrome slutar
// annars strax före cirkelns slut och lämnar en glipa.
const RING_END_OVERLAP = 10;
const RECURRING_MARK = '\u21bb';
const RECURRING_TITLE = 'Återkommande varje månad';
const LOGIN_MODES = Object.freeze({
  login: { title: 'Logga in', submit: 'Logga in', passwordLabel: 'Lösenord', autocomplete: 'current-password' },
  register: { title: 'Skapa konto', submit: 'Skicka kod', passwordLabel: 'Välj ett lösenord', autocomplete: 'new-password' },
  code: { title: 'Skriv in koden', submit: 'Skapa konto', passwordLabel: 'Lösenord', autocomplete: 'current-password' },
  forgot: { title: 'Glömt lösenord', submit: 'Skicka länk', passwordLabel: 'Lösenord', autocomplete: 'current-password' },
  reset: { title: 'Välj ett nytt lösenord', submit: 'Spara nytt lösenord', passwordLabel: 'Nytt lösenord', autocomplete: 'new-password' }
});
const RESET_SENT_TEXT = 'Om adressen har ett konto har vi skickat en länk dit. Den gäller i en timme. Titta också i skräpposten.';
const RESET_PARAM = 'aterstall';
const UNSUBSCRIBE_HASH = '#avregistrera=';
const PARTNER_HASH = '#partner=';
const PARTNER_KEY = 'hemochekonomi_partner';
const PARTNER_NOTE = 'Logga in eller skapa ett konto med adressen som fick inbjudan, så kan du svara.';
const REGISTER_PARAM = 'registrera';
const CALC_PARAM = 'rakna';
const CALC_ADDRESS = `/app?${CALC_PARAM}`;
const PENDING_LOGIN_KEY = 'hemochekonomi_inloggning';
const PENDING_ACCOUNT_KEY = 'hemochekonomi_konto';

const BUDGET_LEFT_PREFIX = 'kvar ';

function budgetLeftText(leftOre) {
  return `${BUDGET_LEFT_PREFIX}${formatSek(leftOre)}`;
}

const BILL_PAID_LABEL = 'Markera som betald';
const BILL_STATUS_PAID_TEXT = 'Betald';
const BILL_STATUS_UNPAID_TEXT = 'Obetald';
const BILL_EMPTY_TEXT = 'Inga obetalda räkningar.';
const DUE_DATE_LABEL = 'Förfallodag';
const DATE_LABEL = 'Datum (valfritt)';
const [BILL_PAID, BILL_OVERDUE] = BILL_STATUSES;

const SAVE_LABEL = 'Spara';
const SAVE_CHANGE_LABEL = 'Spara ändring';
const EDIT_LABEL = 'Ändra';
const EDIT_TITLE = 'Ändra post';
const NEW_BILL_TITLE = 'Ny räkning';
const NEW_ITEM_TITLES = Object.freeze({
  income: 'Ny inkomst',
  fixed: 'Ny fast kostnad',
  variable: 'Ny utgift',
  savings: 'Nytt sparande'
});
const REMOVE_LABEL = 'Ta bort';

const UNKNOWN_CATEGORY = 'Okänd kategori';
const DEPOSIT_TEXT = 'Insättning på sparmålet';
const EXPENSE_CATEGORY_TYPES = Object.freeze(['fixed', 'variable']);

// Inställningar och Kategorier (ARKITEKTUR.md del 13, "Gränssnittet, paket 8").
const HIDDEN_LABEL = 'Dold';
const HIDE_LABEL = 'Dölj';
const SHOW_LABEL = 'Visa';
const NEW_CATEGORY_LABEL = '+ Ny kategori';
const CANCEL_LABEL = 'Avbryt';
const CATEGORY_FIELD_LABELS = Object.freeze({ name: 'Namn', icon: 'Ikon', color: 'Färg' });

function hideWarningText(name) {
  return `Kategorin ${name} har poster. De finns kvar och räknas i summor, diagram och historik, men kategorin visas inte när du lägger till en ny post. Du kan visa den igen här.`;
}

function unusedRemovalText(name) {
  return `Vill du ta bort kategorin ${name}? Den används inte av någon post eller något budgettak.`;
}

function removedText(name) {
  return `Kategorin ${name} togs bort.`;
}

const OVERLAP_DIFFERENT_LABEL = 'Det är olika pengar';
const OVERLAP_REMOVE_LABEL = 'Ta bort sparposten';

function overlapText(goalName) {
  return `Gäller det här samma pengar som insättningen på sparmålet ${goalName}? Då räknas de två gånger.`;
}

const EDIT_QUESTION = 'Vad ska ändras?';
const REMOVE_QUESTION = 'Vad ska tas bort?';
function onlyMonthLabel(month) {
  return `Bara ${monthLabel(month).toLowerCase()}`;
}

function fromMonthLabel(month) {
  return `Från och med ${monthLabel(month).toLowerCase()}`;
}

function monthOnlyNoteText(month) {
  return `Ändrar bara beloppet för ${monthLabel(month).toLowerCase()}.`;
}

const EXPENSE = 'expense';

// Tomtexten per sektion (ARKITEKTUR.md del 13, spec 13, "Gränssnittet (paket 16)").
const SECTION_EMPTY_TEXTS = Object.freeze({
  income: (month) => `Inga inkomster i ${month} ännu - lägg till din första.`,
  fixed: (month) => `Inga fasta kostnader i ${month} ännu - lägg till din första.`,
  variable: (month) => `Inga rörliga utgifter i ${month} ännu - lägg till din första.`,
  savings: (month) => `Inget sparande i ${month} ännu - lägg till ditt första.`
});

const GOAL_EMPTY_TEXT = 'Inga sparmål ännu - lägg till ditt första.';

function budgetEmptyText(month) {
  return `Inget budgettak i ${month} ännu - lägg till ditt första.`;
}

// Texten under Kvar att leva på, så att plus och minus skiljer sig också utan färg.
function leftStateText(leftOre) {
  if (leftOre > 0) {
    return 'Du ligger på plus.';
  }
  return leftOre < 0 ? 'Du ligger på minus.' : 'Det går jämnt ut.';
}

// Kortet Spenderat och sparat och procenten på korten (ARKITEKTUR.md del 13,
// spec delsteg 4, "Gränssnittet (paket 25)").
const PERCENT_UNKNOWN = '\u2013';
const PERCENT_BAR_HEIGHT = 10;
const [PERCENT_NO_INCOME, PERCENT_OVER, PERCENT_PLANNED_OVER] = PERCENT_STATES;
const CATEGORY_PERCENT_SUFFIX = ' av inkomsterna';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const CHART_WIDTH = 100;
const CHART_ROW_HEIGHT = 14;
const CHART_BAR_HEIGHT = 5;
const CHART_TEXT_BASELINE = 5;
const CHART_BAR_TOP = 7;
const CHART_LABEL_LEFT = 6;

const OVERVIEW_CHART_WIDTH = 120;
const OVERVIEW_CHART_HALF = 20;
const OVERVIEW_BAR_GAP = 2;
const TREND_WIDTH = 120;
const TREND_BASELINE = 40;
const TREND_HEIGHT = 48;
const TREND_BAR_WIDTH = 8;
const OVERVIEW_CHART_TITLE = 'Kvar att leva på per månad';
const FLOW_CHART_TITLE = 'Inkomster, utgifter och sparande per månad';
const FLOW_EMPTY_TEXT = 'Inget att visa än. Lägg till inkomster och utgifter så visas de här.';
const FLOW_WIDTH = 120;
const FLOW_BASELINE = 40;
const FLOW_BAR_WIDTH = 2.6;
// Staplarna i en månad, i ordning från vänster.
const FLOWS = Object.freeze([
  Object.freeze({ field: 'incomeOre', className: 'flow-bar-income', label: 'inkomster' }),
  Object.freeze({ field: 'expenseOre', className: 'flow-bar-expense', label: 'utgifter' }),
  Object.freeze({ field: 'savingOre', className: 'flow-bar-saving', label: 'sparande' })
]);
const OVERVIEW_BAR_POSITIVE = 'overview-bar overview-bar-positive';
const OVERVIEW_BAR_NEGATIVE = 'overview-bar overview-bar-negative';

const LOGIN_VIEW = document.querySelector('#login-view');
const LOGIN_TITLE = document.querySelector('#login-title');
const LOGIN_TABS = document.querySelector('#login-tabs');
const TAB_LOGIN = document.querySelector('#tab-login');
const TAB_REGISTER = document.querySelector('#tab-register');
const LOGIN_INTRO = document.querySelector('#login-intro');
const LOGIN_FORM = document.querySelector('#login-form');
const LOGIN_EMAIL_FIELD = document.querySelector('#login-email-field');
const LOGIN_EMAIL = document.querySelector('#login-email');
const LOGIN_PASSWORD_FIELD = document.querySelector('#login-password-field');
const LOGIN_PASSWORD_LABEL = document.querySelector('#login-password-label');
const LOGIN_PASSWORD = document.querySelector('#login-password');
const PASSWORD_HINT = document.querySelector('#password-hint');
const LOGIN_CODE_FIELD = document.querySelector('#login-code-field');
const LOGIN_CODE = document.querySelector('#login-code');
const LOGIN_SUBMIT = document.querySelector('#login-submit');
const FORGOT_LINK = document.querySelector('#forgot-link');
const BACK_TO_LOGIN = document.querySelector('#back-to-login');
const RESEND_CODE = document.querySelector('#resend-code');
const CHANGE_EMAIL = document.querySelector('#change-email');
const LOGIN_NOTE = document.querySelector('#login-note');
const LOGIN_ERROR = document.querySelector('#login-error');
const LOGIN_NEW = document.querySelector('#login-new');
const LOGIN_NEW_REGISTER = document.querySelector('#login-new-register');
const LOGIN_FIELD_ERRORS = Object.freeze({
  email: document.querySelector('#error-email'),
  password: document.querySelector('#error-password'),
  code: document.querySelector('#error-code')
});

const MONTH_VIEW = document.querySelector('#month-view');
const MONTH_PREV = document.querySelector('#month-prev');
const MONTH_NEXT = document.querySelector('#month-next');
const MONTH_LABEL = document.querySelector('#month-label');
const MONTH_ERROR = document.querySelector('#month-error');
const CATEGORIES_ERROR = document.querySelector('#categories-error');
const NOTICE_CARD = document.querySelector('#notice-card');
const NOTICE_LIST = document.querySelector('#notice-list');
const NOTICE_CLOSE = document.querySelector('#notice-close');
const REMINDER_CARD = document.querySelector('#reminder-card');
const REMINDER_TEXT = document.querySelector('#reminder-text');
const REMINDER_CLOSE = document.querySelector('#reminder-close');
const USER_EMAIL = document.querySelector('#user-email');
const LOG_OUT = document.querySelector('#log-out');

const TOTAL_INCOME = document.querySelector('#total-income');
const TOTAL_EXPENSE = document.querySelector('#total-expense');
const TOTAL_SAVING = document.querySelector('#total-saving');
const TOTAL_LEFT = document.querySelector('#total-left');
const TOTAL_LEFT_STATE = document.querySelector('#total-left-state');
const TOTAL_ELEMENTS = Object.freeze([TOTAL_INCOME, TOTAL_EXPENSE, TOTAL_SAVING, TOTAL_LEFT, TOTAL_LEFT_STATE]);

const PERCENT_CARD = document.querySelector('#percent-card');
const PERCENT_SPENT_ICON = document.querySelector('#percent-spent-icon');
const PERCENT_SPENT = document.querySelector('#percent-spent');
const PERCENT_SPENT_AMOUNT = document.querySelector('#percent-spent-amount');
const PERCENT_SAVED_ICON = document.querySelector('#percent-saved-icon');
const PERCENT_SAVED = document.querySelector('#percent-saved');
const PERCENT_SAVED_AMOUNT = document.querySelector('#percent-saved-amount');
const PERCENT_PLANNED = document.querySelector('#percent-planned');
const PERCENT_BAR = document.querySelector('#percent-bar');
const PERCENT_CHANGE = document.querySelector('#percent-change');
const PERCENT_NOTE = document.querySelector('#percent-note');
const PERCENT_TEXT_ELEMENTS = Object.freeze([
  PERCENT_SPENT,
  PERCENT_SPENT_AMOUNT,
  PERCENT_SAVED,
  PERCENT_SAVED_AMOUNT,
  PERCENT_PLANNED,
  PERCENT_CHANGE,
  PERCENT_NOTE
]);
PERCENT_SPENT_ICON.replaceChildren(iconElement('receipt'));
PERCENT_SAVED_ICON.replaceChildren(iconElement('piggy-bank'));

const RING_CHART = document.querySelector('#ring-chart');
const RING_HINT = document.querySelector('#ring-hint');
const RING_LEGEND = document.querySelector('#ring-legend');
const RING_TABLE = document.querySelector('#ring-table');
const RING_ROWS = document.querySelector('#ring-rows');
const RING_EMPTY = document.querySelector('#ring-empty');
const CHART = document.querySelector('#chart');
const CHART_EMPTY = document.querySelector('#chart-empty');
const TREND_KEY = document.querySelector('#trend-key');
const TREND_CHART = document.querySelector('#trend-chart');
const TREND_TABLE = document.querySelector('#trend-table');
const TREND_ROWS = document.querySelector('#trend-rows');
const TREND_SUMMARY = document.querySelector('#trend-summary');
const TREND_AVERAGE_INCOME = document.querySelector('#trend-average-income');
const TREND_AVERAGE_EXPENSE = document.querySelector('#trend-average-expense');
const TREND_HIGHEST = document.querySelector('#trend-highest');
const TREND_NOTE = document.querySelector('#trend-note');
const TREND_EMPTY = document.querySelector('#trend-empty');
const TREND_TEXT_ELEMENTS = Object.freeze([
  TREND_AVERAGE_INCOME,
  TREND_AVERAGE_EXPENSE,
  TREND_HIGHEST,
  TREND_NOTE,
  TREND_EMPTY
]);

const OVERVIEW_VIEW = document.querySelector('#overview-view');
const SHOW_OVERVIEW = document.querySelector('#show-overview');
const BACK_TO_MONTH = document.querySelector('#back-to-month');
const OVERVIEW_LABEL = document.querySelector('#overview-label');
const OVERVIEW_BILLS = document.querySelector('#overview-bills');
const OVERVIEW_BILLS_TEXT = document.querySelector('#overview-bills-text');
const OVERVIEW_SAVED = document.querySelector('#overview-saved');
const OVERVIEW_AVERAGE = document.querySelector('#overview-average');
const OVERVIEW_AVERAGE_NOTE = document.querySelector('#overview-average-note');
const OVERVIEW_BEST = document.querySelector('#overview-best');
const OVERVIEW_FLOWS = document.querySelector('#overview-flows');
const OVERVIEW_FLOWS_KEY = document.querySelector('#overview-flows-key');
const OVERVIEW_CHART = document.querySelector('#overview-chart');
const OVERVIEW_CHART_TICKS = document.querySelector('#overview-chart-ticks');
const OVERVIEW_ROWS = document.querySelector('#overview-rows');

const ACCOUNT_VIEW = document.querySelector('#account-view');
const IMPORT_VIEW = document.querySelector('#import-view');
const SHOW_IMPORT = document.querySelector('#show-import');
const BACK_FROM_IMPORT = document.querySelector('#back-from-import');
const SHOW_ACCOUNT = document.querySelector('#show-account');
const BACK_FROM_ACCOUNT = document.querySelector('#back-from-account');
const ACCOUNT_EMAIL = document.querySelector('#account-email');
const EMAIL_FORM = document.querySelector('#email-form');
const EMAIL_NOTE = document.querySelector('#email-note');
const EMAIL_NEW_FIELD = document.querySelector('#email-new-field');
const EMAIL_NEW = document.querySelector('#email-new');
const EMAIL_CODES = document.querySelector('#email-codes');
const EMAIL_OLD_CODE = document.querySelector('#email-old-code');
const EMAIL_NEW_CODE = document.querySelector('#email-new-code');
const EMAIL_SUBMIT = document.querySelector('#email-submit');
const EMAIL_RESTART = document.querySelector('#email-restart');
const EMAIL_STATUS = document.querySelector('#email-status');
const LOGOUT_ALL = document.querySelector('#logout-all');
const LOGOUT_ALL_ERROR = document.querySelector('#logout-all-error');
const ACCOUNT_EXPORT = document.querySelector('#account-export');
const ACCOUNT_EXPORT_ERROR = document.querySelector('#account-export-error');
const ACCOUNT_CSV_YEAR = document.querySelector('#account-csv-year');
const ACCOUNT_CSV = document.querySelector('#account-csv');
const ACCOUNT_CSV_ERROR = document.querySelector('#account-csv-error');
const DELETE_FORM = document.querySelector('#delete-form');
const DELETE_PASSWORD_FIELD = document.querySelector('#delete-password-field');
const DELETE_PASSWORD = document.querySelector('#delete-password');
const DELETE_CODE_FIELD = document.querySelector('#delete-code-field');
const DELETE_CODE = document.querySelector('#delete-code');
const DELETE_NOTE = document.querySelector('#delete-note');
const DELETE_ERROR = document.querySelector('#delete-error');
const DELETE_SUBMIT = document.querySelector('#delete-submit');
const DELETE_RESTART = document.querySelector('#delete-restart');
const EMAIL_NOTE_TEXT = EMAIL_NOTE.textContent;

// Kortet Mejl från appen visas av loadMe när servern har utskicken på (ARKITEKTUR.md,
// "Paket 5.8"). Dolt hämtar det inga val.
const MAIL_CARD = document.querySelector('#mail-card');
const MAIL_DELAYED = document.querySelector('#mail-delayed');
const MAIL_FORM = document.querySelector('#mail-form');
const MAIL_LOADING = document.querySelector('#mail-loading');
const MAIL_REMINDERS = document.querySelector('#mail-reminders');
const MAIL_REPORT = document.querySelector('#mail-report');
const MAIL_SAVE = document.querySelector('#mail-save');
const MAIL_STATUS = document.querySelector('#mail-status');
const MAIL_ERROR = document.querySelector('#mail-error');

const UNSUBSCRIBE_CARD = document.querySelector('#unsubscribe-card');
const UNSUBSCRIBE_QUESTION = document.querySelector('#unsubscribe-question');
const UNSUBSCRIBE_SUBMIT = document.querySelector('#unsubscribe-submit');
const UNSUBSCRIBE_STATUS = document.querySelector('#unsubscribe-status');
const UNSUBSCRIBE_ERROR = document.querySelector('#unsubscribe-error');

// Korten Byt e-postadress och Ta bort kontot. fields är fälten per namn i serverns
// fieldErrors, med sin felrad; start och code är stegens första fält.
const ACCOUNT_CARDS = Object.freeze({
  email: {
    error: document.querySelector('#email-error'),
    fields: {
      email: { input: EMAIL_NEW, error: document.querySelector('#email-new-error') },
      oldCode: { input: EMAIL_OLD_CODE, error: document.querySelector('#email-old-code-error') },
      newCode: { input: EMAIL_NEW_CODE, error: document.querySelector('#email-new-code-error') }
    },
    start: EMAIL_NEW,
    code: EMAIL_OLD_CODE
  },
  delete: {
    error: DELETE_ERROR,
    fields: {
      password: { input: DELETE_PASSWORD, error: DELETE_ERROR },
      code: { input: DELETE_CODE, error: DELETE_ERROR }
    },
    start: DELETE_PASSWORD,
    code: DELETE_CODE
  }
});

const CALC_VIEW = document.querySelector('#calc-view');
const SHOW_CALC = document.querySelector('#show-calc');
const BACK_FROM_CALC = document.querySelector('#back-from-calc');
const CALENDAR_VIEW = document.querySelector('#calendar-view');
const SHOW_CALENDAR = document.querySelector('#show-calendar');
const BACK_FROM_CALENDAR = document.querySelector('#back-from-calendar');
const CONTRACTS_VIEW = document.querySelector('#contracts-view');
const SHOW_CONTRACTS = document.querySelector('#show-contracts');
const BACK_FROM_CONTRACTS = document.querySelector('#back-from-contracts');
const PARTNER_VIEW = document.querySelector('#partner-view');
const SHOW_PARTNER = document.querySelector('#show-partner');
const BACK_FROM_PARTNER = document.querySelector('#back-from-partner');

const SETTINGS_VIEW = document.querySelector('#settings-view');
const SHOW_SETTINGS = document.querySelector('#show-settings');
const SETTINGS_TITLE = document.querySelector('#settings-title');
const BACK_FROM_SETTINGS = document.querySelector('#back-from-settings');
const SETTINGS_STATUS = document.querySelector('#category-settings-status');
const SETTINGS_ERROR = document.querySelector('#category-settings-error');
const CATEGORY_DIALOG = document.querySelector('#category-dialog');
const CATEGORY_DIALOG_TEXT = document.querySelector('#category-dialog-text');
const CATEGORY_DIALOG_TARGET_FIELD = document.querySelector('#category-dialog-target-field');
const CATEGORY_DIALOG_TARGET = document.querySelector('#category-dialog-target');
const ERROR_TARGET = document.querySelector('#error-target');
const CATEGORY_DIALOG_CONFIRM = document.querySelector('#category-dialog-confirm');
const CATEGORY_DIALOG_CANCEL = document.querySelector('#category-dialog-cancel');
const CATEGORY_GROUPS = document.querySelector('#category-groups');

const VIEWS = Object.freeze([LOGIN_VIEW, MONTH_VIEW, OVERVIEW_VIEW, ACCOUNT_VIEW, IMPORT_VIEW, CALC_VIEW, CALENDAR_VIEW, CONTRACTS_VIEW, PARTNER_VIEW, SETTINGS_VIEW]);

const FORM_CARD = document.querySelector('#item-form-card');
const FORM = document.querySelector('#item-form');
const FORM_TITLE = document.querySelector('#item-form-title');
const FORM_ERROR = document.querySelector('#item-form-error');
const SUBMIT_BUTTON = document.querySelector('#item-submit');
const CANCEL_BUTTON = document.querySelector('#item-cancel');

const RECURRING_CHECKBOX = document.querySelector('#item-recurring');
const RECURRING_FIELDS = document.querySelector('#recurring-fields');
const INTERVAL_FIELD = document.querySelector('#item-interval');
const TO_MONTH_FIELD = document.querySelector('#item-to-month');
const BINDING_FIELD_BLOCK = document.querySelector('#binding-field');
const BINDING_FIELD = document.querySelector('#item-binding-until');

const BILL_FIELD_BLOCK = document.querySelector('#bill-field');
const IS_BILL_CHECKBOX = document.querySelector('#item-is-bill');
const BILL_FIELDS = document.querySelector('#bill-fields');
const DUE_DATE_FIELD_BLOCK = document.querySelector('#due-date-field');
const DUE_DATE_FIELD = document.querySelector('#item-due-date');
const REMIND_DAYS_FIELD = document.querySelector('#item-remind-days');
const BILL_REFERENCE_FIELD = document.querySelector('#item-bill-reference');

const NAME_FIELD_BLOCK = document.querySelector('#name-field');
const CATEGORY_FIELD_BLOCK = document.querySelector('#category-field');
const RECURRING_FIELD_BLOCK = document.querySelector('#recurring-field');
const MONTH_ONLY_NOTE = document.querySelector('#month-only-note');

const SINGLE_FIELDS = document.querySelector('#single-fields');
const OCCURRED_ON_FIELD = document.querySelector('#item-occurred-on');
const OCCURRED_ON_LABEL = document.querySelector('#item-occurred-on-label');
const NOTE_FIELD = document.querySelector('#item-note');

const BUDGET_LIST = document.querySelector('#budget-list');
const BUDGET_EMPTY = document.querySelector('#budget-empty');
const ADD_BUDGET = document.querySelector('#add-budget');
const BUDGET_FORM = document.querySelector('#budget-form');
const BUDGET_CATEGORY_FIELD = document.querySelector('#budget-category');
const ITEM_CATEGORY_FIELD = document.querySelector('#item-category');
const ITEM_CATEGORY_PREVIEW = document.querySelector('#item-category-preview');
const BUDGET_AMOUNT_FIELD = document.querySelector('#budget-amount');
const BUDGET_FORM_ERROR = document.querySelector('#budget-form-error');
const BUDGET_SUBMIT = document.querySelector('#budget-submit');
const BUDGET_CANCEL = document.querySelector('#budget-cancel');

const BILL_LIST = document.querySelector('#bill-list');
const ADD_BILL = document.querySelector('#add-bill');
const BILL_EMPTY = document.querySelector('#bill-empty');

const GOAL_CARD = document.querySelector('#goal-card');
const GOAL_LIST = document.querySelector('#goal-list');
const GOAL_EMPTY = document.querySelector('#goal-empty');
const ADD_GOAL = document.querySelector('#add-goal');
const GOAL_FORM = document.querySelector('#goal-form');
const GOAL_NAME_FIELD = document.querySelector('#goal-name');
const GOAL_TARGET_FIELD = document.querySelector('#goal-target');
const GOAL_TARGET_DATE_FIELD = document.querySelector('#goal-target-date');
const GOAL_FORM_ERROR = document.querySelector('#goal-form-error');
const GOAL_SUBMIT = document.querySelector('#goal-submit');
const GOAL_CANCEL = document.querySelector('#goal-cancel');

const REPORT_CARD = document.querySelector('#report-card');
const REPORT_CHART = document.querySelector('#report-chart');
const REPORT_CHART_EMPTY = document.querySelector('#report-chart-empty');
const REPORT_ROWS = document.querySelector('#report-rows');
const REPORT_EMPTY = document.querySelector('#report-empty');
const REPORT_AVERAGE_NOTE = document.querySelector('#report-average-note');
const REPORT_DOWNLOAD = document.querySelector('#report-download');
const REPORT_ERROR = document.querySelector('#report-error');

const REPORT_PERIODS = Object.freeze([3, 6, 12]);
const REPORT_DEFAULT_PERIOD = 12;
const REPORT_PERIOD_BUTTONS = new Map(
  REPORT_PERIODS.map((count) => [count, document.querySelector(`#report-period-${count}`)])
);

const DEPOSIT_FORM = document.querySelector('#deposit-form');
const DEPOSIT_TITLE = document.querySelector('#deposit-form-title');
const DEPOSIT_AMOUNT_FIELD = document.querySelector('#deposit-amount');
const DEPOSIT_DATE_FIELD = document.querySelector('#deposit-date');
const DEPOSIT_FORM_ERROR = document.querySelector('#deposit-form-error');
const DEPOSIT_SUBMIT = document.querySelector('#deposit-submit');
const DEPOSIT_CANCEL = document.querySelector('#deposit-cancel');

const FORM_FIELDS = [
  'name',
  'amountSek',
  'category',
  'occurredOn',
  'note',
  'interval',
  'toMonth',
  'bindingUntil',
  'isBill',
  'remindDays',
  'billReference',
  'dueDate'
];

const MODE_NEW = 'new';
const MODE_ITEM = 'item';
const MODE_MONTH = 'month';
const MODE_SERIES = 'series';

const TODAY = todayIso();
const THIS_YEAR = TODAY.slice(0, 4);
// Åren som posterna kan laddas ner för: i år och de fyra före.
const CSV_YEARS = 5;
const monthErrors = errorLine(MONTH_ERROR);
const settingsErrors = errorLine(SETTINGS_ERROR);
let currentMonth = monthOfIsoDate(TODAY);
// Månaden vars uppgifter månadsvyn visar.
let shownMonth = null;
let loginMode = 'login';
let resetToken = null;
let startInRegister = false;
// Länken Räkna själv i artiklarna. Flaggan överlever inloggningen (del 16 B).
let startInCalc = false;
// Koden som väntar på att skrivas in, { token, email } eller null (ARKITEKTUR.md del 14,
// "Gränssnittet").
let pendingLogin = null;
// Ökas när läget eller den väntande koden ändras: ett svar som kommer efteråt skrivs inte.
let loginStep = 0;
// Koderna i Mitt konto som väntar på att skrivas in, { account, purpose, token, newEmail,
// uncertain } eller null (ARKITEKTUR.md, "Etapp 1", "Mitt konto").
let pendingAccount = null;
// Ökas när steget i Mitt konto ändras och när vyn öppnas, som loginStep.
let accountStep = 0;
let accountRequestInProgress = false;
// Löftet för anropet i Mitt konto som pågår, eller null, och hur många som är färdiga
// ("401 medan kakan byts").
let accountRequest = null;
let accountRequests = 0;
// Kontot som sidan visar, ur GET /api/mig; skickas i X-Account.
let accountId = null;
let editingId = null;
let formKind = null;
let formMode = MODE_NEW;
let formSeriesId = null;
// Månaden formuläret öppnades i: en ändring av en mall gäller den, också om
// användaren byter månad med formuläret öppet.
let formMonth = null;
// Knappen som öppnade formuläret, och + Ny-knappen som får fokus när raden är borta.
let formOpener = null;
let formAdd = null;
// Rubriken utan månad; se updateFormTitle.
let formTitle = '';
let openQuestion = null;
// Öppningen av formuläret för en post; se formOpening.
let itemOpening = formOpening();
let loginSubmitInProgress = false;
let resendInProgress = false;
let budgetOpening = formOpening();
// Påminnelserna ur den senaste hämtningen av räkningarna, som markeringen i vyn
// Översikt läser (spec 9, "Markeringen i vyn Översikt"), och om användaren har
// stängt påminnelsen i månadsvyn sedan inloggningen.
let latestReminders = [];
let reminderClosed = false;
// Ökas vid varje kontobyte; ett svar som kommer efter en ökning hör till ett
// tidigare konto och skrivs inte (spec 9, "Svar för ett tidigare konto skrivs inte").
let accountEpoch = 0;
// Ökas vid varje byte av vy; den som väntar på ett svar innan den byter vy låter
// bli om användaren har gått någon annanstans under tiden (del 16 A).
let viewStep = 0;
// Sant när inloggningsvyn visas och inget svar på GET /api/mig väntas.
let signedOut = false;
// Ökas vid varje hämtning av månaden respektive rapporten: bara svaret på den
// senaste skrivs, så att ett äldre svar inte hamnar under en annan månads rubrik.
let latestMonthRequest = 0;
let latestReportRequest = 0;
let latestGoalsRequest = 0;
let latestBillsRequest = 0;
// Ökas när användaren trycker, skriver, rullar eller byter månad: då flyttar ett svar på en
// tidigare sparning inte fokus. Klicket eller Enter som skickar kommer före submit.
let userStep = 0;
let latestMailRequest = 0;
// Nyckeln ur länken i ett mejl, eller null.
let unsubscribeKey = null;
// Nyckeln ur en inbjudan från en partner, bara när webbläsaren nekar sessionStorage.
let partnerTokenInMemory = null;

let goalOpening = formOpening();
let depositOpening = formOpening();
let depositGoalId = null;
// Det formulären ändrar, null för nytt.
let editedGoalId = null;
let editedDepositId = null;
// Målet vars insättningar visas, och raderna i kortet som har en sådan lista.
let openDepositsGoalId = null;
let depositLists = [];
// Per mål: målet och elementet i raden som formuläret för en insättning ställs före.
let depositPlaces = new Map();
let goalOpener = null;
let depositOpener = null;
let monthOnlyLayout = false;
let reportCount = REPORT_DEFAULT_PERIOD;
let reportMonth = null;
let categories = [];
let categoryUsage = {};
// Det Dölj eller Ta bort i dialogen gör, och kategorin som tas bort.
let dialogAction = null;
let removalCategory = null;
// Felraderna i det formulär som är öppet i vyn, per fält.
let categoryFormErrors = {};
// Öppningen av kategoriformuläret, eller null. form, type och key säger var det står.
let categoryOpening = null;

function fieldErrorElement(field) {
  return document.querySelector(`#error-${field}`);
}

function clearFormErrors() {
  FORM_ERROR.textContent = '';
  for (const field of FORM_FIELDS) {
    fieldErrorElement(field).textContent = '';
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function generalText(body) {
  return typeof body.error === 'string' ? body.error : GENERAL_ERROR;
}

function showFormErrors(body) {
  clearFormErrors();

  const fieldErrors = Array.isArray(body.fieldErrors) ? body.fieldErrors : [];
  let showedFieldError = false;

  for (const field of FORM_FIELDS) {
    const fieldError = fieldErrors.find((candidate) => candidate.field === field);
    if (fieldError !== undefined) {
      fieldErrorElement(field).textContent = fieldError.message;
      showedFieldError = true;
    }
  }

  if (!showedFieldError) {
    FORM_ERROR.textContent = generalText(body);
  }
}

function fillOptions(selectId, labels) {
  const select = document.querySelector(selectId);
  for (const [value, label] of Object.entries(labels)) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
}

function calcInAddress() {
  return new URLSearchParams(location.search).has(CALC_PARAM);
}

// Adressen bär vyn Räkna, så att bakåtknappen och en omladdning visar den igen
// (ARKITEKTUR.md, "Etapp 3", "Adressen medan Räkna är öppen i appen").
function updateAddress(view) {
  if (view === CALC_VIEW) {
    if (!calcInAddress()) {
      history.replaceState(null, '', CALC_ADDRESS);
    }
  } else if (calcInAddress() && !startInCalc) {
    history.replaceState(null, '', '/app');
  }
}

function showView(view) {
  updateAddress(view);
  viewStep += 1;
  for (const candidate of VIEWS) {
    candidate.hidden = candidate !== view;
  }
}

function showLoginView() {
  accountEpoch += 1;
  signedOut = true;
  showView(LOGIN_VIEW);
  clearAccountView();
  pendingLogin = readStoredLogin();
  if (resetToken !== null) {
    setLoginMode('reset');
  } else if (pendingLogin !== null) {
    setLoginMode('code');
  } else if (startInRegister) {
    startInRegister = false;
    setLoginMode('register');
  } else {
    setLoginMode('login');
  }
}

// Allt som bär kontots uppgifter töms på ett ställe vid ett kontobyte
// (ARKITEKTUR.md del 13, spec delsteg 4, (KB1)).
function clearReport() {
  REPORT_CARD.hidden = true;
  REPORT_CHART.replaceChildren(); REPORT_CHART_EMPTY.textContent = '';
  REPORT_ROWS.replaceChildren(); REPORT_EMPTY.textContent = ''; REPORT_AVERAGE_NOTE.textContent = '';
  REPORT_ERROR.textContent = '';
  reportCount = REPORT_DEFAULT_PERIOD;
}

function clearOverview() {
  OVERVIEW_LABEL.textContent = '';
  OVERVIEW_SAVED.textContent = '';
  OVERVIEW_AVERAGE.textContent = '';
  OVERVIEW_AVERAGE_NOTE.textContent = '';
  OVERVIEW_BEST.textContent = '';
  OVERVIEW_FLOWS.replaceChildren();
  OVERVIEW_FLOWS_KEY.hidden = true;
  OVERVIEW_CHART.replaceChildren();
  OVERVIEW_CHART_TICKS.replaceChildren();
  OVERVIEW_ROWS.replaceChildren();
}

function clearSettings() {
  categoryOpening = null;
  CATEGORY_GROUPS.replaceChildren();
  SETTINGS_STATUS.textContent = '';
  settingsErrors.clear();
  ERROR_TARGET.textContent = '';
  hideCategoryDialog();
  CATEGORY_DIALOG_TEXT.textContent = '';
  CATEGORY_DIALOG_TARGET.replaceChildren();
}

function clearAccountView() {
  currentMonth = monthOfIsoDate(TODAY);
  MONTH_LABEL.textContent = ''; monthErrors.clear(); CATEGORIES_ERROR.textContent = '';
  clearMonthView(); clearBills();
  closeNotices();
  REMINDER_CARD.hidden = true; REMINDER_TEXT.textContent = ''; reminderClosed = false;
  latestReminders = []; renderOverviewBills();
  closeForm(); closeBudgetForm(); closeGoalForm(); closeDepositForm();
  ITEM_CATEGORY_FIELD.replaceChildren(); ITEM_CATEGORY_PREVIEW.replaceChildren(); BUDGET_CATEGORY_FIELD.replaceChildren();
  GOAL_CARD.hidden = true; GOAL_LIST.replaceChildren(); GOAL_EMPTY.textContent = ''; openDepositsGoalId = null; depositLists = []; depositPlaces = new Map();
  clearReport(); clearOverview(); clearSettings();
  calcView.clear();
  contractsView.clear();
  calendarView.clear();
  importView.clear();
  comparison.clear();
  partnerView.clear(); partnerCard.clear(); sharedView.clear();
  reviews.clear();
  renderUser(''); categories = []; accountId = null;
  pendingAccount = null; clearAccountCards(); clearMailCard(); MAIL_CARD.hidden = true; renderAccountSteps();
  LOGIN_EMAIL.value = '';
}

// Tillståndet i sessionStorage gör att kodsteget överlever att telefonen laddar om
// fliken. Webbläsaren kan neka åtkomst; då finns tillståndet bara i minnet.
function readStoredLogin() {
  let stored;
  try {
    stored = JSON.parse(sessionStorage.getItem(PENDING_LOGIN_KEY));
  } catch {
    return null;
  }
  const isText = (value) => typeof value === 'string' && value !== '';
  return isText(stored?.token) && isText(stored?.email) ? { token: stored.token, email: stored.email } : null;
}

function setPendingLogin(login) {
  loginStep += 1;
  pendingLogin = login;
  try {
    if (login === null) {
      sessionStorage.removeItem(PENDING_LOGIN_KEY);
    } else {
      sessionStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify(login));
    }
  } catch {
    // Tillståndet finns kvar i minnet.
  }
}

// Inbjudan från en partner överlever inloggningen och ett nytt konto i samma flik.
function readPartnerToken() {
  try {
    return sessionStorage.getItem(PARTNER_KEY) ?? partnerTokenInMemory;
  } catch {
    return partnerTokenInMemory;
  }
}

function setPartnerToken(token) {
  partnerTokenInMemory = null;
  try {
    if (token === null) {
      sessionStorage.removeItem(PARTNER_KEY);
    } else {
      sessionStorage.setItem(PARTNER_KEY, token);
    }
  } catch {
    partnerTokenInMemory = token;
  }
}

// Som readStoredLogin, för Mitt konto. Lösenord och koder sparas aldrig.
function readStoredAccount() {
  let stored;
  try {
    stored = JSON.parse(sessionStorage.getItem(PENDING_ACCOUNT_KEY));
  } catch {
    return null;
  }
  const isText = (value) => typeof value === 'string' && value !== '';
  if (!isText(stored?.token) || typeof stored?.uncertain !== 'boolean') {
    return null;
  }
  const { account, purpose, token, newEmail, uncertain } = stored;
  const isComplete = purpose === 'email' ? isText(newEmail) : purpose === 'delete' && newEmail === null;
  return isComplete ? { account, purpose, token, newEmail, uncertain } : null;
}

function setPendingAccount(pending) {
  accountStep += 1;
  pendingAccount = pending;
  try {
    if (pending === null) {
      sessionStorage.removeItem(PENDING_ACCOUNT_KEY);
    } else {
      sessionStorage.setItem(PENDING_ACCOUNT_KEY, JSON.stringify(pending));
    }
  } catch {
    // Tillståndet finns kvar i minnet.
  }
}

function loginNoteText(mode) {
  return (mode === 'login' || mode === 'register') && readPartnerToken() !== null ? PARTNER_NOTE : '';
}

function setLoginMode(mode) {
  loginStep += 1;
  loginMode = mode;
  const texts = LOGIN_MODES[mode];
  LOGIN_TITLE.textContent = texts.title;
  LOGIN_SUBMIT.textContent = texts.submit;
  LOGIN_PASSWORD_LABEL.textContent = texts.passwordLabel;
  LOGIN_PASSWORD.setAttribute('autocomplete', texts.autocomplete);
  LOGIN_PASSWORD.value = '';
  LOGIN_CODE.value = '';
  LOGIN_TABS.hidden = mode !== 'login' && mode !== 'register';
  TAB_LOGIN.setAttribute('aria-pressed', String(mode === 'login'));
  TAB_REGISTER.setAttribute('aria-pressed', String(mode === 'register'));
  LOGIN_INTRO.hidden = mode !== 'register';
  LOGIN_EMAIL_FIELD.hidden = mode === 'reset' || mode === 'code';
  LOGIN_PASSWORD_FIELD.hidden = mode === 'forgot' || mode === 'code';
  LOGIN_CODE_FIELD.hidden = mode !== 'code';
  PASSWORD_HINT.hidden = !(mode === 'register' || mode === 'reset');
  FORGOT_LINK.hidden = mode !== 'login';
  BACK_TO_LOGIN.hidden = !(mode === 'forgot' || mode === 'reset');
  RESEND_CODE.hidden = mode !== 'code';
  CHANGE_EMAIL.hidden = mode !== 'code';
  // Texten säger mejl och inte kod: den som redan har ett konto får ett annat mejl.
  LOGIN_NOTE.textContent = mode === 'code'
    ? `Vi har skickat ett mejl till ${pendingLogin.email}. Skriv in koden som står där. Den gäller i 15 minuter. Titta också i skräpposten.`
    : loginNoteText(mode);
  clearLoginErrors();
}

function openCodeStep(login, { uncertain, resent }) {
  setPendingLogin(login);
  setLoginMode('code');
  if (uncertain) {
    LOGIN_NOTE.textContent = `Mejltjänsten svarade inte, så vi vet inte om mejlet till ${login.email} har skickats. Kommer det inom några minuter skriver du in koden här. Annars klickar du på Skicka ny kod.`;
  } else if (resent) {
    LOGIN_NOTE.textContent = `Vi har skickat ett nytt mejl till ${login.email}. Skriv in koden som står i det nya mejlet.`;
  }
  LOGIN_CODE.focus();
}

function returnToRegister() {
  // Koden har just godtagits, och månaden är på väg.
  if (pendingLogin === null) {
    return;
  }
  const { email } = pendingLogin;
  setPendingLogin(null);
  setLoginMode('register');
  LOGIN_EMAIL.value = email;
  LOGIN_EMAIL.focus();
}

function updateLoginButtons() {
  LOGIN_SUBMIT.disabled = loginSubmitInProgress || resendInProgress;
  RESEND_CODE.disabled = resendInProgress;
  CHANGE_EMAIL.disabled = resendInProgress;
}

function clearLoginErrors() {
  LOGIN_ERROR.textContent = '';
  LOGIN_NEW.hidden = true;
  for (const element of Object.values(LOGIN_FIELD_ERRORS)) {
    element.textContent = '';
  }
}

function showLoginErrors(body) {
  const fieldErrors = Array.isArray(body?.fieldErrors) ? body.fieldErrors : [];
  let shown = false;
  for (const error of fieldErrors) {
    const element = LOGIN_FIELD_ERRORS[error?.field];
    if (element !== undefined && typeof error.message === 'string') {
      element.textContent = error.message;
      shown = true;
    }
  }
  if (!shown) {
    LOGIN_ERROR.textContent = generalText(body);
  }
}

function showMonthView() {
  showView(MONTH_VIEW);
}

function showOverviewView() {
  showView(OVERVIEW_VIEW);
  renderOverviewBills();
  OVERVIEW_LABEL.focus();
}

function showCalcView() {
  monthErrors.clear();
  showView(CALC_VIEW);
  // Den klickade knappen döljs, så fokus flyttas till vyns första knapp.
  BACK_FROM_CALC.focus();
  void calcView.open();
}

// Vyerna som hämtar allt på nytt när de öppnas.
function openView(view, backButton, open) {
  monthErrors.clear();
  showView(view);
  backButton.focus();
  void open();
}

function showSettingsView() {
  showView(SETTINGS_VIEW);
  SETTINGS_TITLE.focus();
}

function clearAccountErrors({ error, fields }) {
  error.textContent = '';
  for (const field of Object.values(fields)) {
    field.error.textContent = '';
  }
}

function clearAccountCard(purpose) {
  const card = ACCOUNT_CARDS[purpose];
  for (const { input } of Object.values(card.fields)) {
    input.value = '';
  }
  clearAccountErrors(card);
}

function clearAccountCards() {
  clearAccountCard('email');
  clearAccountCard('delete');
  EMAIL_STATUS.textContent = '';
  LOGOUT_ALL_ERROR.textContent = '';
  ACCOUNT_EXPORT_ERROR.textContent = '';
  ACCOUNT_CSV_YEAR.value = THIS_YEAR;
  ACCOUNT_CSV_ERROR.textContent = '';
}

function emailNoteText({ newEmail, uncertain }) {
  return uncertain
    ? 'Mejltjänsten svarade inte, så vi vet inte om båda mejlen har skickats. Kommer de inom några minuter skriver du in koderna här. Annars klickar du på Börja om.'
    : `Vi har skickat ett mejl till din nuvarande adress och ett till ${newEmail}. Skriv in koderna. De gäller i 15 minuter. Titta också i skräpposten.`;
}

function deleteNoteText({ account, uncertain }) {
  return uncertain
    ? 'Mejltjänsten svarade inte, så vi vet inte om mejlet har skickats. Kommer det inom några minuter skriver du in koden här. Annars klickar du på Börja om.'
    : `Vi har skickat en kod till ${account}. Den gäller i 15 minuter. När du klickar på Ta bort kontot försvinner allt för gott.`;
}

// Båda korten efter pendingAccount: bara ett av dem kan vara i steg 2.
function renderAccountSteps() {
  const changing = pendingAccount?.purpose === 'email';
  EMAIL_NEW_FIELD.hidden = changing;
  EMAIL_CODES.hidden = !changing;
  EMAIL_RESTART.hidden = !changing;
  EMAIL_SUBMIT.textContent = changing ? 'Byt adress' : 'Skicka koder';
  EMAIL_NOTE.textContent = changing ? emailNoteText(pendingAccount) : EMAIL_NOTE_TEXT;

  const deleting = pendingAccount?.purpose === 'delete';
  DELETE_PASSWORD_FIELD.hidden = deleting;
  DELETE_CODE_FIELD.hidden = !deleting;
  DELETE_RESTART.hidden = !deleting;
  DELETE_SUBMIT.textContent = deleting ? 'Ta bort kontot' : 'Skicka kod';
  DELETE_NOTE.textContent = deleting ? deleteNoteText(pendingAccount) : '';
}

function showAccountView({ isFromLink = false } = {}) {
  showView(ACCOUNT_VIEW);
  accountStep += 1;
  clearAccountCards();
  // Nekar webbläsaren åtkomst till sessionStorage finns steget bara i minnet.
  const pending = readStoredAccount() ?? pendingAccount;
  if (pending !== null && pending.account !== ACCOUNT_EMAIL.textContent) {
    setPendingAccount(null);
  } else {
    pendingAccount = pending;
  }
  renderAccountSteps();
  BACK_FROM_ACCOUNT.focus();
  void loadMailSettings();
  void partnerCard.open({ isFromLink });
  reviews.open();
}

function setMailDisabled(isDisabled) {
  for (const control of [MAIL_REMINDERS, MAIL_REPORT, MAIL_SAVE]) {
    control.disabled = isDisabled;
  }
}

function showMailLoading(isLoading) {
  MAIL_LOADING.hidden = !isLoading;
  MAIL_FORM.hidden = isLoading;
}

function clearMailCard() {
  latestMailRequest += 1;
  showMailLoading(false);
  MAIL_DELAYED.hidden = true;
  MAIL_REMINDERS.checked = false;
  MAIL_REPORT.checked = false;
  setMailDisabled(true);
  MAIL_STATUS.textContent = '';
  MAIL_ERROR.textContent = '';
}

// Hämtar eller sparar valen med rutorna och knappen avslagna. Svaret är true eller false,
// eller null när det hör till ett tidigare konto eller en tidigare öppning av vyn.
async function requestMailSettings(init) {
  latestMailRequest += 1;
  const mailRequest = latestMailRequest;
  const mailEpoch = accountEpoch;
  setMailDisabled(true);
  MAIL_STATUS.textContent = '';
  MAIL_ERROR.textContent = '';
  let response = null;
  try {
    response = await sendWithSession('/api/mig/utskick', init);
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? {} : await readJson(response);
  if (mailEpoch !== accountEpoch || mailRequest !== latestMailRequest) {
    return null;
  }
  if (response !== null && sessionExpired(response)) {
    return null;
  }
  if (response?.status !== 200) {
    MAIL_ERROR.textContent = generalText(body);
    return false;
  }
  MAIL_REMINDERS.checked = body.reminders === true;
  MAIL_REPORT.checked = body.monthlyReport === true;
  MAIL_DELAYED.hidden = body.delayed !== true;
  return true;
}

async function loadMailSettings() {
  if (MAIL_CARD.hidden) {
    return;
  }
  clearMailCard();
  showMailLoading(true);
  const isLoaded = await requestMailSettings();
  if (isLoaded === null) {
    return;
  }
  showMailLoading(false);
  if (isLoaded) {
    setMailDisabled(false);
  }
}

async function saveMailSettings() {
  const sentStep = userStep;
  const isSaved = await requestMailSettings({
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders: MAIL_REMINDERS.checked, monthlyReport: MAIL_REPORT.checked })
  });
  if (isSaved === null) {
    return;
  }
  setMailDisabled(false);
  if (isSaved) {
    MAIL_STATUS.textContent = 'Sparat.';
  } else if (ACCOUNT_VIEW.hidden) {
    monthErrors.add('save', `Valen för mejl sparades inte: ${MAIL_ERROR.textContent}`);
  }
  // Knappen tappade fokus när den slogs av.
  if (isFocusFree(MAIL_FORM, sentStep)) {
    MAIL_SAVE.focus();
  }
}

// Länken i ett mejl fungerar utan inloggning, och först klicket stänger av något.
async function unsubscribeFromMail() {
  const key = unsubscribeKey;
  UNSUBSCRIBE_SUBMIT.disabled = true;
  UNSUBSCRIBE_ERROR.textContent = '';
  let isDone = false;
  let text = GENERAL_ERROR;
  try {
    const response = await fetch(`/api/avregistrera/${encodeURIComponent(key)}`, { method: 'POST' });
    isDone = response.status === 204;
    if (response.status === 404) { text = generalText(await readJson(response)); }
  } catch {
    // Samma text som för ett fel från servern.
  }
  // En annan länk har öppnats i fliken under tiden, och frågan gäller nu den.
  if (key !== unsubscribeKey) {
    return;
  }
  if (!isDone) {
    UNSUBSCRIBE_SUBMIT.disabled = false;
    UNSUBSCRIBE_ERROR.textContent = text;
    UNSUBSCRIBE_SUBMIT.focus();
    return;
  }
  UNSUBSCRIBE_QUESTION.hidden = true;
  UNSUBSCRIBE_STATUS.textContent = 'Mejlen är avstängda. Du kan slå på dem igen under Mitt konto.';
  UNSUBSCRIBE_STATUS.focus();
  // Rutorna i Mitt konto kan visa valen från före klicket.
  if (!ACCOUNT_VIEW.hidden) {
    void loadMailSettings();
  }
}

function accountHeaders() {
  return accountId === null ? {} : { 'X-Account': accountId };
}

// Som fetch, för varje anrop som kräver inloggning (ARKITEKTUR.md, "Etapp 1", "401 medan
// kakan byts"). Bytet av adress gör den gamla kakan ogiltig, så ett 401 kan bero på det:
// då väntas anropet i Mitt konto in, och samma anrop skickas en gång till.
async function sendWithSession(url, init = {}) {
  const sendEpoch = accountEpoch;
  const sendRequests = accountRequests;
  const request = { ...init, headers: { ...init.headers, ...accountHeaders() } };
  const response = await fetch(url, request);
  if (response.status !== 401) {
    return response;
  }
  await accountRequest;
  if (sendEpoch !== accountEpoch || sendRequests === accountRequests) {
    return response;
  }
  return fetch(url, request);
}

// Kakan hör till ett annat konto än det sidan visar: loadMe tömmer allt och laddar det kontot.
async function switchAccount(messageFor) {
  setPendingAccount(null);
  if (await loadMe()) {
    monthErrors.set('action', messageFor(USER_EMAIL.textContent));
  }
}

// Sant när svaret visar att sidans konto inte är inloggat längre (401) eller att någon
// annan är det (409).
function sessionExpired(response) {
  if (response.status === 409) {
    void switchAccount((email) => `Den här fliken visade ett annat konto. Du är inloggad som ${email}, och det kontot visas nu. Det du höll på med sparades inte.`);
    return true;
  }
  if (response.status !== 401) {
    return false;
  }
  setPendingAccount(null);
  showLoginView();
  return true;
}

// En felrad med en plats per källa, så att en lyckad hämtning bara tömmer sitt eget fel.
// Sparfelen gäller formulär som inte längre är öppna och står kvar tills användaren går vidare.
function errorLine(element) {
  // Ordningen är radernas: sparfelen först, sedan ändringarna och hämtningarna.
  const errors = new Map([['save', []], ['action', []]]);
  const set = (source, ...texts) => {
    errors.set(source, texts);
    element.textContent = [...errors.values()].flat().filter((text) => text !== '').join('\n');
  };
  const clearHandled = () => {
    set('save');
    set('action');
  };
  return {
    set,
    clearHandled,
    // Ett svar lägger till sitt fel: bara användarens nästa klick tömmer de som redan visas.
    add(source, text) {
      set(source, ...errors.get(source), text);
    },
    clear() {
      errors.clear();
      clearHandled();
    }
  };
}

// Felet från ett formulär som inte längre är öppet. Vid 422 och 410 är ett tidigare försök sparat.
function saveErrorText(what, response, answer) {
  const label = what.trim();
  return response !== null && isSaveIdSpent(response)
    ? `${label}: ${generalText(answer)}`
    : `${label} sparades inte: ${response === null ? GENERAL_ERROR : generalText(answer)}`;
}

// Felet från en ändring med en knapp. failed säger vad som inte gjordes, utan kolon.
function changeErrorText(failed, response, answer) {
  return `${failed}: ${response === null ? GENERAL_ERROR : generalText(answer)}`;
}

// Felraden användaren ser: månadens när Inställningar har lämnats.
function settingsErrorLine() {
  return SETTINGS_VIEW.hidden ? monthErrors : settingsErrors;
}

// Sant när datumet bara är delvis ifyllt. Då skickas inget, och fältet får fokus.
function isPartialDate(field, errorElement) {
  if (field.validity?.badInput !== true) {
    return false;
  }
  errorElement.textContent = PARTIAL_DATE_TEXT;
  field.focus();
  return true;
}

// Varje öppning av ett formulär har ett eget objekt. Ett svar stänger eller ändrar bara
// formuläret när öppningen är den som skickades. saveId är id:t för sparningen. Det behålls
// så länge det är okänt om sparningen gick igenom, så att samma sak inte sparas två gånger.
function formOpening(saveId = null) {
  return { saveId, pending: false };
}

function saveHeaders(saveId) {
  return { 'Content-Type': 'application/json', 'X-Save-Id': saveId };
}

// Id:t är förbrukat: ett tidigare försök med det är redan sparat (422), eller sparat
// och borttaget (410).
function isSaveIdSpent(response) {
  return response.status === 422 || response.status === 410;
}

function renderUser(email) {
  const text = typeof email === 'string' ? email : '';
  USER_EMAIL.textContent = text;
  ACCOUNT_EMAIL.textContent = text;
}

function cell(className, text, tagName = 'span') {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  return element;
}

// Bortser från det andra klicket i ett dubbelklick: sidan kan ha flyttat sig efter det första,
// så att det träffar en annan knapp. Ett klick med tangentbordet har detail 0.
function onSingleClick(button, listener) {
  // Annars tar det andra klicket fokus från det som det första öppnade, till exempel Avbryt.
  button.addEventListener('mousedown', (event) => {
    if (event.detail > 1) {
      event.preventDefault();
    }
  });
  button.addEventListener('click', (event) => {
    if (event.detail > 1) {
      return;
    }
    listener();
  });
}

function actionButton(className, label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  onSingleClick(button, () => {
    onClick(button);
  });
  return button;
}

function describedButton(className, label, description, onClick) {
  const button = actionButton(className, label, onClick);
  button.setAttribute('aria-label', description);
  return button;
}

function oreFromResponse(value) {
  return Number.isSafeInteger(value) ? value : 0;
}

// Kategorins namn ur kontots lista, eller texten för en kategori som inte finns
// i den.
function categoryName(key) {
  const category = findCategory(categories, key);
  return category === null ? UNKNOWN_CATEGORY : category.name;
}

// Märket med ikon och namn (ARKITEKTUR.md del 13, "Gränssnittet, paket 6").
// Färgen sitter bara på ikonen, och namnet står alltid bredvid.
function categoryBadge(key) {
  const category = findCategory(categories, key);
  const badge = document.createElement('span');
  if (category === null) {
    badge.className = 'category category-unknown';
    badge.append(cell('category-name', UNKNOWN_CATEGORY));
    return badge;
  }
  badge.className = `category category-color-${category.color}`;
  badge.append(iconElement(category.icon), cell('category-name', category.name));
  return badge;
}

function badgeCell(className, key, tagName = 'span') {
  const element = document.createElement(tagName);
  element.className = className;
  element.append(categoryBadge(key));
  return element;
}

function updateCategoryPreview() {
  if (ITEM_CATEGORY_FIELD.value === '') {
    ITEM_CATEGORY_PREVIEW.replaceChildren();
    return;
  }
  ITEM_CATEGORY_PREVIEW.replaceChildren(categoryBadge(ITEM_CATEGORY_FIELD.value));
}

function categoryOption(category) {
  const option = document.createElement('option');
  option.value = category.key;
  option.textContent = category.name;
  return option;
}

// De synliga kategorierna av typen, i listans ordning och utan Sparmål. En dold
// kategori som en ändrad post redan har läggs till sist, så att den förblir vald.
function categoryOptions(type, kept) {
  const shown = categories.filter(
    (category) => category.type === type && !category.hidden && category.key !== GOALS_CATEGORY_KEY
  );
  if (kept !== null && kept.hidden && kept.type === type) {
    shown.push(kept);
  }
  return shown.map(categoryOption);
}

function expenseCategoryGroups(kept) {
  return EXPENSE_CATEGORY_TYPES.map((type) => {
    const group = document.createElement('optgroup');
    group.label = CATEGORY_TYPE_LABELS[type];
    group.append(...categoryOptions(type, kept));
    return group;
  });
}

function fillItemCategories(kind, item, type = null) {
  const kept = item === null ? null : findCategory(categories, item.category);
  if (type !== null) { ITEM_CATEGORY_FIELD.replaceChildren(...categoryOptions(type, kept)); return; }
  if (kind === EXPENSE) {
    ITEM_CATEGORY_FIELD.replaceChildren(...expenseCategoryGroups(kept));
    return;
  }
  const kindType = Object.keys(KIND_BY_CATEGORY_TYPE).find((candidate) => KIND_BY_CATEGORY_TYPE[candidate] === kind);
  ITEM_CATEGORY_FIELD.replaceChildren(...categoryOptions(kindType, kept));
}

function fillBudgetCategories() {
  BUDGET_CATEGORY_FIELD.replaceChildren(...expenseCategoryGroups(null));
}

// Det radens Ta bort gör: för en engångspost frågan om den ska bort, för en
// mallförekomst frågan om bara månaden eller från och med den. Varningen om samma pengar
// anropar samma funktion (ARKITEKTUR.md del 13, "Varningen om samma pengar").
// add är + Ny-knappen, som får fokus när raden är borta.
function removeItem(item, question, opener, add) {
  if (item.recurring !== true) {
    const month = currentMonth;
    askRemoval(question, opener, `Ta bort ${item.name} i ${monthLabel(month).toLowerCase()}?`, (button) => {
      void sendChange(button, {
        failed: `${item.name} i ${monthName(month)} togs inte bort`,
        url: `/api/poster/${item.id}`,
        method: 'DELETE',
        body: null,
        okStatus: 204,
        isMissingDone: true,
        onDone: (sentStep) => {
          if (isFocusFree(question, sentStep)) { add.focus(); }
        }
      });
    });
    return;
  }
  showQuestion(question, REMOVE_QUESTION, [
    ['scope-month', onlyMonthLabel(currentMonth), (choice) => {
      void sendChange(choice, {
        failed: `${item.name} i ${monthName(currentMonth)} togs inte bort`,
        url: `/api/poster/${item.id}/manad/${currentMonth}`,
        method: 'PUT',
        body: { skipped: true },
        okStatus: 200,
        isMissingDone: true
      });
    }],
    ['scope-forward', fromMonthLabel(currentMonth), (choice) => {
      void sendChange(choice, {
        failed: `${item.name} togs inte bort från och med ${monthName(currentMonth)}`,
        url: `/api/mallar/${item.seriesId}/${currentMonth}`,
        method: 'DELETE',
        body: null,
        okStatus: 204,
        isMissingDone: true
      });
    }]
  ]);
}

function overlapWarning(item, question, overlap, add) {
  const warning = document.createElement('div');
  warning.className = 'overlap';
  warning.setAttribute('role', 'status');
  warning.append(
    cell('overlap-text', overlapText(overlap.goalName), 'p'),
    describedButton('secondary overlap-different', OVERLAP_DIFFERENT_LABEL, `${OVERLAP_DIFFERENT_LABEL}: ${item.name}`, (button) => {
      void sendChange(button, {
        failed: `Svaret om ${item.name} i ${monthName(currentMonth)} sparades inte`,
        url: '/api/sparvarning',
        method: 'POST',
        body: { postKey: overlap.postKey, goalId: overlap.goalId },
        okStatus: 204,
        reload: loadMonth
      });
    }),
    describedButton('danger overlap-remove', OVERLAP_REMOVE_LABEL, `${OVERLAP_REMOVE_LABEL} ${item.name}`, (button) => {
      removeItem(item, question, button, add);
    })
  );
  return warning;
}

// Statuscellen på en räknings rad i månadsvyn.
function billStatusCell(status, dueDate) {
  if (status === BILL_PAID) {
    return cell('bill-status bill-status-betald', BILL_STATUS_PAID_TEXT);
  }
  if (status === BILL_OVERDUE) {
    return cell('bill-status bill-status-forfallen', overdueSinceText(dueDate, TODAY));
  }
  return cell('bill-status bill-status-obetald', BILL_STATUS_UNPAID_TEXT);
}

// Förekomstens nyckel för betalvägen: månaden i vyn för en mallförekomst.
function occurrenceKey(item) {
  return item.recurring === true ? `series:${item.seriesId}:${currentMonth}` : `item:${item.id}`;
}

function bindingText(bindingUntil) {
  return bindingUntil >= TODAY ? `Bunden till ${bindingUntil}` : `Bindningstiden gick ut ${bindingUntil}`;
}

// add är + Ny-knappen i sektionen där raden står.
function renderItem(item, overlap, add) {
  const row = document.createElement('li');
  row.className = 'item';

  row.append(
    cell('item-name', item.name),
    badgeCell('item-category', item.category),
    cell('item-amount', formatSek(oreFromResponse(item.amountOre)))
  );
  if (item.recurring === true) {
    const mark = cell('item-recurring', RECURRING_MARK);
    mark.title = RECURRING_TITLE;
    row.append(mark);
  }
  const approx = item.interval === null ? null : approxMonthlyText(oreFromResponse(item.amountOre), item.interval);
  if (approx !== null) { row.append(cell('item-approx', approx)); }
  if (isValidIsoDate(item.bindingUntil)) { row.append(cell('item-binding', bindingText(item.bindingUntil))); }

  if (item.isBill === true) {
    const status = billStatus({ dueDate: item.dueDate, remindDays: item.remindDays, paidAt: item.paidAt }, TODAY);
    row.append(billStatusCell(status, item.dueDate));
    if (status !== BILL_PAID) {
      row.append(describedButton('bill-mark-paid', BILL_PAID_LABEL, `${BILL_PAID_LABEL}: ${item.name}`, (button) => {
        void payBill(occurrenceKey(item), item, button);
      }));
    }
  }

  if (item.goalId !== null) {
    row.append(cell('item-goal', DEPOSIT_TEXT));
    return row;
  }

  const question = questionBox();
  const editDescription = `${EDIT_LABEL} ${item.name}`;
  const remove = describedButton('remove', REMOVE_LABEL, `${REMOVE_LABEL} ${item.name}`, (button) => {
    removeItem(item, question, button, add);
  });
  if (typeof item.originalDueOn === 'string') {
    // En förfallen förekomst kan inte ändras, bara tas bort eller betalas.
    row.append(remove, question);
  } else if (item.recurring !== true) {
    row.append(
      describedButton('edit', EDIT_LABEL, editDescription, (button) => {
        openForm(item.kind, item, MODE_ITEM, { opener: button, add });
      }),
      remove,
      question
    );
  } else {
    row.append(
      describedButton('edit', EDIT_LABEL, editDescription, () => {
        showQuestion(question, EDIT_QUESTION, [
          ['scope-month', onlyMonthLabel(currentMonth), (choice) => {
            openForm(item.kind, item, MODE_MONTH, { opener: choice, add });
          }],
          ['scope-forward', fromMonthLabel(currentMonth), (choice) => {
            openForm(item.kind, item, MODE_SERIES, { opener: choice, add });
          }]
        ]);
      }),
      remove,
      question
    );
  }

  if (overlap !== undefined) {
    row.append(overlapWarning(item, question, overlap, add));
  }
  return row;
}

function showQuestion(question, text, choices) {
  if (openQuestion !== null && openQuestion !== question) {
    openQuestion.hidden = true;
  }
  question.replaceChildren(
    cell('question-text', text),
    ...choices.map(([className, label, onClick]) => actionButton(className, label, onClick))
  );
  question.hidden = false;
  openQuestion = question;
}

function questionBox() {
  const question = document.createElement('div');
  question.className = 'item-question';
  question.hidden = true;
  return question;
}

// Frågan före en borttagning. Avbryt står sist, får fokus och lämnar tillbaka det.
function askRemoval(question, opener, text, onConfirm) {
  showQuestion(question, text, [
    ['danger confirm-remove', REMOVE_LABEL, onConfirm],
    ['secondary confirm-cancel', CANCEL_LABEL, () => {
      question.hidden = true;
      opener.focus();
    }]
  ]);
  question.children[question.children.length - 1].focus();
}

// Beloppet i ett summeringskort. Ett långt följer kortets bredd (style.css), i stället för
// att brytas; 999 999,99 kr är 13 tecken och ryms i full storlek på 320 px.
function setCardAmount(element, text) {
  element.textContent = text;
  element.setAttribute('data-long', String(text.length > 13));
}

function renderTotals(totals) {
  setCardAmount(TOTAL_INCOME, formatSek(oreFromResponse(totals.incomeOre)));
  setCardAmount(TOTAL_EXPENSE, formatSek(oreFromResponse(totals.expenseOre)));
  setCardAmount(TOTAL_SAVING, formatSek(oreFromResponse(totals.savingOre)));

  const left = oreFromResponse(totals.leftOre);
  setCardAmount(TOTAL_LEFT, formatSek(left));
  TOTAL_LEFT.className = left < 0 ? 'summary-amount left-negative' : 'summary-amount left-positive';
  TOTAL_LEFT_STATE.textContent = leftStateText(left);
}

function plannedText(plannedOre, plannedTenths) {
  return `varav planerat sparande ${formatSek(plannedOre)} (${formatPercent(plannedTenths)})`;
}

function percentNoteText(state, month) {
  if (state === PERCENT_NO_INCOME) {
    return `Inga inkomster i ${monthName(month)} ännu, så andelen spenderat och sparat kan inte räknas ut.`;
  }
  if (state === PERCENT_OVER) {
    return 'Utgifterna är större än inkomsterna.';
  }
  if (state === PERCENT_PLANNED_OVER) {
    return 'Det planerade sparandet är större än det som blir över efter utgifterna.';
  }
  return '';
}

// Samma tal som renderTotals visar.
function percentTotals(totals) {
  return {
    incomeOre: oreFromResponse(totals.incomeOre),
    expenseOre: oreFromResponse(totals.expenseOre),
    savingOre: oreFromResponse(totals.savingOre)
  };
}

function percentBar(spentTenths) {
  const spentWidth = Math.min(spentTenths, PERCENT_TENTHS_WHOLE);
  const svg = svgElement('svg', { class: 'percent-bar-graphic', viewBox: `0 0 ${PERCENT_TENTHS_WHOLE} ${PERCENT_BAR_HEIGHT}`, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  svg.append(
    svgElement('rect', { class: 'percent-bar-spent', x: 0, y: 0, width: spentWidth, height: PERCENT_BAR_HEIGHT }),
    svgElement('rect', { class: 'percent-bar-saved', x: spentWidth, y: 0, width: PERCENT_TENTHS_WHOLE - spentWidth, height: PERCENT_BAR_HEIGHT })
  );
  return svg;
}

function renderPercent(totals, previousTotals) {
  const current = totalsPercent(percentTotals(totals ?? {}));
  const previous = previousTotals === null || previousTotals === undefined ? null : totalsPercent(percentTotals(previousTotals));
  const known = current.state !== PERCENT_NO_INCOME;
  PERCENT_SPENT.textContent = known ? formatPercent(current.spentTenths) : PERCENT_UNKNOWN;
  PERCENT_SPENT_AMOUNT.textContent = known ? formatSek(current.expenseOre) : '';
  PERCENT_SAVED.textContent = known ? formatPercent(current.savedTenths) : PERCENT_UNKNOWN;
  PERCENT_SAVED_AMOUNT.textContent = known ? formatSek(current.savedOre) : '';
  PERCENT_PLANNED.textContent = known ? plannedText(current.plannedOre, current.plannedTenths) : '';
  PERCENT_BAR.replaceChildren(...(known ? [percentBar(current.spentTenths)] : []));
  PERCENT_CHANGE.textContent = known && previous !== null ? percentChangeText(current.spentTenths, previous.spentTenths, shiftMonth(currentMonth, -1)) : '';
  PERCENT_NOTE.textContent = percentNoteText(current.state, currentMonth);
  PERCENT_CARD.hidden = false;
}

function clearPercent() {
  PERCENT_CARD.hidden = true;
  for (const element of PERCENT_TEXT_ELEMENTS) { element.textContent = ''; }
  PERCENT_BAR.replaceChildren();
}

// Ett kort per kategori i sektionen, med kategorins märke som titel och dess
// poster i listan (ARKITEKTUR.md del 13, spec 13, användarens beslut 54). Har
// månaden inkomster står kortets andel av dem under titeln (beslut 58 till 60).
function sectionCard(card, overlapByItemId, incomeOre, add) {
  const article = document.createElement('article');
  const category = findCategory(categories, card.key);
  article.className = `section-card category-color-${category === null ? 'slate' : category.color}`;
  const title = badgeCell('section-card-title', card.key, 'h4');
  const list = document.createElement('ul');
  list.className = 'item-list';
  list.append(...card.items.map((item) => renderItem(item, overlapByItemId.get(item.id), add)));
  const tenths = categoryPercentTenths(card.items.map((item) => oreFromResponse(item.amountOre)), incomeOre);
  article.append(title, ...(tenths === null ? [] : [cell('section-card-percent', `${formatPercent(tenths)}${CATEGORY_PERCENT_SUFFIX}`, 'p')]), list);
  return article;
}

function renderLists(items, overlaps, incomeOre) {
  const name = monthName(currentMonth);
  const overlapByItemId = new Map(overlaps.map((overlap) => [overlap.itemId, overlap]));
  for (const section of itemSections(items, categories)) {
    const cardsElement = document.querySelector(`#cards-${section.type}`);
    const emptyElement = document.querySelector(`#empty-${section.type}`);
    const add = document.querySelector(`#add-${section.type}`);
    cardsElement.replaceChildren(...section.cards.map((card) => sectionCard(card, overlapByItemId, incomeOre, add)));
    emptyElement.textContent = section.cards.length === 0 ? SECTION_EMPTY_TEXTS[section.type](name) : '';
  }
}

function expensesByCategory(items) {
  const sums = new Map();
  for (const item of items) {
    if (item.kind !== EXPENSE) {
      continue;
    }
    const earlier = sums.get(item.category) ?? 0;
    sums.set(item.category, earlier + oreFromResponse(item.amountOre));
  }
  return [...sums].map(([category, amountOre]) => ({ category, amountOre }));
}

function svgElement(name, attributes) {
  const element = document.createElementNS(SVG_NAMESPACE, name);
  for (const [attribute, value] of Object.entries(attributes)) {
    element.setAttribute(attribute, String(value));
  }
  return element;
}

function renderChart(chartElement, emptyElement, allBars) {
  chartElement.replaceChildren();

  const bars = allBars
    .filter((bar) => bar.amountOre > 0)
    .sort((a, b) => b.amountOre - a.amountOre);
  if (bars.length === 0) {
    emptyElement.textContent = CHART_EMPTY_TEXT;
    return;
  }
  emptyElement.textContent = '';

  const largest = bars[0].amountOre;
  const svg = svgElement('svg', {
    role: 'img',
    viewBox: `0 0 ${CHART_WIDTH} ${bars.length * CHART_ROW_HEIGHT}`
  });
  const title = svgElement('title', {});
  title.textContent = CHART_TITLE;
  svg.append(title);

  for (const [index, bar] of bars.entries()) {
    const top = index * CHART_ROW_HEIGHT;
    const category = findCategory(categories, bar.category);

    const label = svgElement('text', { class: 'chart-label', x: CHART_LABEL_LEFT, y: top + CHART_TEXT_BASELINE });
    label.textContent = categoryName(bar.category);

    const amount = svgElement('text', {
      class: 'chart-amount',
      x: CHART_WIDTH,
      y: top + CHART_TEXT_BASELINE,
      'text-anchor': 'end'
    });
    amount.textContent = formatSek(bar.amountOre);

    const rect = svgElement('rect', {
      class: category === null ? 'chart-bar' : `chart-bar category-color-${category.color}`,
      x: 0,
      y: top + CHART_BAR_TOP,
      height: CHART_BAR_HEIGHT,
      width: Math.round((bar.amountOre * CHART_WIDTH) / largest)
    });

    // Ikonen står till vänster om etiketten (ARKITEKTUR.md del 13, "Märket").
    if (category !== null) {
      const icon = svgElement('g', {
        class: `chart-icon category-color-${category.color}`,
        transform: `translate(0 ${top})`
      });
      // Chrome bortser från CSS-storleken för en svg inuti en svg.
      const drawing = iconElement(category.icon);
      drawing.setAttribute('width', '5');
      drawing.setAttribute('height', '5');
      icon.append(drawing);
      svg.append(icon);
    }
    svg.append(label, amount, rect);
  }

  chartElement.append(svg);
}

// Ringen med utgifterna per kategori, dess förklaring och den dolda tabellen
// (ARKITEKTUR.md del 13, spec delsteg 5, paket 27).
function clearRing() {
  RING_CHART.replaceChildren();
  RING_EMPTY.textContent = '';
  RING_HINT.textContent = '';
  RING_LEGEND.replaceChildren();
  RING_ROWS.replaceChildren();
  RING_TABLE.hidden = true;
}

// Sektorns storlek är andelen av utgifterna, men procenten är andelen av
// inkomsterna, som på kategorikortet (beslut 58).
function ringPercentText(slice) {
  return slice.tenths === null ? '' : `${formatPercent(slice.tenths)}${CATEGORY_PERCENT_SUFFIX}`;
}

function toggleRingItems(button, list) {
  list.hidden = !list.hidden;
  button.setAttribute('aria-expanded', String(!list.hidden));
}

function ringSlice(slice, onClick) {
  const category = findCategory(categories, slice.category);
  const circle = svgElement('circle', {
    class: category === null ? 'ring-slice ring-slice-unknown' : `ring-slice category-color-${category.color}`,
    cx: 21,
    cy: 21,
    r: 15.9,
    pathLength: 1000,
    'stroke-dasharray': `${slice.share + (slice.start + slice.share === 1000 ? RING_END_OVERLAP : 0)} 1000`,
    'stroke-dashoffset': `${-slice.start}`,
    transform: 'rotate(-90 21 21)'
  });
  const title = svgElement('title', {});
  title.textContent = `${categoryName(slice.category)}: ${formatSek(slice.amountOre)}`;
  circle.append(title);
  circle.addEventListener('click', onClick);
  return circle;
}

function ringText(className, y, text) {
  const element = svgElement('text', { class: className, x: 21, y, 'text-anchor': 'middle' });
  element.textContent = text;
  return element;
}

function ringItem(item) {
  const row = document.createElement('li');
  row.className = 'ring-item';
  row.append(cell('ring-item-name', item.name), cell('ring-item-amount', formatSek(item.amountOre)));
  return row;
}

function tableRow(texts) {
  const row = document.createElement('tr');
  row.append(...texts.map((text) => cell('', text, 'td')));
  return row;
}

function renderRing(items, totals) {
  clearRing();
  const cleaned = items.map((item) => ({ ...item, amountOre: oreFromResponse(item.amountOre) }));
  const { totalOre, slices } = expenseSlices(cleaned, oreFromResponse((totals ?? {}).incomeOre));
  if (slices.length === 0) { RING_EMPTY.textContent = RING_EMPTY_TEXT; return; }
  RING_HINT.textContent = RING_HINT_TEXT;
  RING_TABLE.hidden = false;

  const svg = svgElement('svg', { class: 'ring-graphic', viewBox: '0 0 42 42', 'aria-hidden': 'true', focusable: 'false' });
  for (const slice of slices) {
    const percentText = ringPercentText(slice);
    const list = document.createElement('ul');
    list.className = 'ring-items';
    list.hidden = true;
    list.append(...slice.items.map(ringItem));

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ring-legend-button';
    button.setAttribute('aria-expanded', 'false');
    button.append(
      categoryBadge(slice.category),
      cell('ring-legend-amount', formatSek(slice.amountOre)),
      ...(percentText === '' ? [] : [cell('ring-legend-percent', percentText)])
    );
    const toggle = () => toggleRingItems(button, list);
    button.addEventListener('click', toggle);

    const row = document.createElement('li');
    row.className = 'ring-legend-row';
    row.append(button, list);
    RING_LEGEND.append(row);
    svg.append(ringSlice(slice, toggle));
    RING_ROWS.append(tableRow([categoryName(slice.category), formatSek(slice.amountOre), percentText]));
  }
  svg.append(
    ringText('ring-center-label', 19.5, RING_CENTER_LABEL),
    ringText('ring-total', 23.5, formatSek(totalOre))
  );
  RING_CHART.append(svg);
  RING_ROWS.append(tableRow([RING_TOTAL_LABEL, formatSek(totalOre), '']));
}

// De senaste sex månadernas inkomster och utgifter, sammanfattningen och den
// dolda tabellen (ARKITEKTUR.md del 13, spec delsteg 5, paket 28).
function clearTrend() {
  TREND_CHART.replaceChildren();
  TREND_ROWS.replaceChildren();
  TREND_KEY.hidden = true;
  TREND_TABLE.hidden = true;
  TREND_SUMMARY.hidden = true;
  for (const element of TREND_TEXT_ELEMENTS) { element.textContent = ''; }
}

function trendBar(className, label, month, x, amountOre, largestOre) {
  const height = Math.round((amountOre * TREND_BASELINE) / largestOre);
  const bar = svgElement('rect', { class: className, x, y: TREND_BASELINE - height, width: TREND_BAR_WIDTH, height });
  const title = svgElement('title', {});
  title.textContent = `${monthLabel(month)}, ${label}: ${formatSek(amountOre)}`;
  bar.append(title);
  return bar;
}

function trendGraphic(months, largestOre) {
  const svg = svgElement('svg', { viewBox: `0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`, 'aria-hidden': 'true', focusable: 'false' });
  for (const [index, { month, incomeOre, expenseOre }] of months.entries()) {
    const left = (index * TREND_WIDTH) / months.length;
    const label = svgElement('text', { class: 'chart-label', x: left + 10, y: 46, 'text-anchor': 'middle' });
    label.textContent = monthLabel(month).slice(0, 3);
    svg.append(
      trendBar('trend-bar-income', 'inkomster', month, left + 2, incomeOre, largestOre),
      trendBar('trend-bar-expense', 'utgifter', month, left + 10, expenseOre, largestOre),
      label
    );
  }
  return svg;
}

function countedMonthsText(count) {
  return `Snittet räknas på ${count === 1 ? '1 månad' : `${count} månader`} med inkomster eller utgifter.`;
}

function renderTrend(rows) {
  clearTrend();
  const months = rows.map((row) => ({ month: row.month, incomeOre: oreFromResponse(row.incomeOre), expenseOre: oreFromResponse(row.expenseOre) }));
  const summary = trendSummary(months);
  if (summary === null) { TREND_EMPTY.textContent = TREND_EMPTY_TEXT; return; }
  TREND_AVERAGE_INCOME.textContent = formatSek(summary.averageIncomeOre);
  TREND_AVERAGE_EXPENSE.textContent = formatSek(summary.averageExpenseOre);
  TREND_HIGHEST.textContent = summary.highestMonth === null ? TREND_UNKNOWN : `${monthLabel(summary.highestMonth)}, ${formatSek(summary.highestExpenseOre)}`;
  TREND_NOTE.textContent = countedMonthsText(summary.countedMonths);
  TREND_KEY.hidden = false;
  TREND_TABLE.hidden = false;
  TREND_SUMMARY.hidden = false;
  TREND_CHART.append(trendGraphic(months, summary.largestOre));
  TREND_ROWS.append(...months.map((row) => tableRow([monthLabel(row.month), formatSek(row.incomeOre), formatSek(row.expenseOre)])));
}

function budgetRow(line) {
  const row = document.createElement('li');
  row.className = 'item';

  const left = oreFromResponse(line.leftOre);
  // Taket hör till månaden raden ritas för, också om en annan visas vid klicket.
  const month = currentMonth;
  const name = categoryName(line.category);
  const question = questionBox();
  row.append(
    badgeCell('budget-category', line.category),
    cell('budget-amount', formatSek(oreFromResponse(line.amountOre))),
    cell(left < 0 ? 'budget-left left-negative' : 'budget-left left-positive', budgetLeftText(left)),
    describedButton('remove', REMOVE_LABEL, `Ta bort taket för ${name}`, (opener) => {
      askRemoval(question, opener, `Ta bort taket för ${name} i ${monthLabel(month).toLowerCase()}? Utgifterna finns kvar.`, (button) => {
        void sendChange(button, {
          failed: `Taket för ${name} i ${monthName(month)} togs inte bort`,
          url: `/api/budget/${month}/${line.category}`,
          method: 'DELETE',
          body: null,
          okStatus: 204,
          reload: loadMonthAndReport,
          isMissingDone: true,
          onDone: (sentStep) => {
            if (isFocusFree(question, sentStep)) { ADD_BUDGET.focus(); }
          }
        });
      });
    }),
    question
  );
  return row;
}

function renderBudgets(budgets) {
  BUDGET_LIST.replaceChildren(...budgets.map(budgetRow));
  BUDGET_EMPTY.textContent = budgets.length === 0 ? budgetEmptyText(monthName(currentMonth)) : '';
}

function daysFromResponse(value) {
  return Number.isSafeInteger(value) ? value : 0;
}

function billClassName(status) {
  return BILL_STATUSES.includes(status) ? `item bill bill-${status}` : 'item bill';
}

function billRow(bill) {
  const row = document.createElement('li');
  row.className = billClassName(bill.status);

  row.append(
    badgeCell('bill-category', bill.category),
    cell('bill-name', bill.name),
    cell('bill-amount', formatSek(oreFromResponse(bill.amountOre))),
    cell('bill-due-date', bill.dueDate),
    cell(
      'bill-days',
      bill.status === BILL_OVERDUE ? overdueSinceText(bill.dueDate, TODAY) : billDaysText(daysFromResponse(bill.daysUntil))
    )
  );
  if (bill.billReference !== null) {
    const reference = cell('bill-reference', '');
    reference.append(cell('bill-reference-label', `${BILL_REFERENCE_LABEL}: `), cell('bill-reference-number', bill.billReference));
    row.append(reference);
  }
  row.append(
    describedButton('bill-paid', BILL_PAID_LABEL, `${BILL_PAID_LABEL}: ${bill.name}, ${bill.dueDate}`, (button) => {
      void payBill(bill.id, bill, button);
    })
  );
  return row;
}

function renderBills(bills) {
  BILL_LIST.replaceChildren(...bills.map(billRow));
  BILL_EMPTY.textContent = bills.length === 0 ? BILL_EMPTY_TEXT : '';
}

function clearBills() {
  BILL_LIST.replaceChildren();
  BILL_EMPTY.textContent = '';
}

// Påminnelsen vid inloggning (spec 9, "Påminnelsen vid inloggning").
function renderReminder(reminders) {
  if (reminderClosed) {
    return;
  }
  if (reminders.length === 0) {
    REMINDER_CARD.hidden = true;
    return;
  }
  REMINDER_TEXT.textContent = reminderNoticeText(reminders);
  REMINDER_CARD.hidden = false;
}

// Markeringen i vyn Översikt (spec 9, beslut 48): samma text som påminnelsen,
// ur den senaste hämtningen. Den hämtar ingenting själv.
function renderOverviewBills() {
  if (latestReminders.length === 0) {
    OVERVIEW_BILLS.hidden = true;
    OVERVIEW_BILLS_TEXT.textContent = '';
    return;
  }
  OVERVIEW_BILLS_TEXT.textContent = reminderNoticeText(latestReminders);
  OVERVIEW_BILLS.hidden = false;
}

const GOAL_BAR_WIDTH = 200;
const GOAL_BAR_HEIGHT = 6;

const GOAL_LEFT_PREFIX = 'Kvar ';

const GOAL_DEPOSIT_LABEL = '+ Sätt in';

const GOAL_NOTES = Object.freeze({
  klart: 'Målet är nått',
  forsenat: 'Slutdatumet har passerat'
});

function goalClassName(status) {
  return GOAL_STATUSES.includes(status) ? `item goal goal-${status}` : 'item goal';
}

function goalBarClassName(status) {
  return GOAL_STATUSES.includes(status) ? `goal-bar goal-bar-${status}` : 'goal-bar';
}

function percentFromResponse(value) {
  return Number.isSafeInteger(value) ? value : PERCENT_MIN;
}

function goalBarWidth(percent) {
  return Math.round(((percent - PERCENT_MIN) * GOAL_BAR_WIDTH) / (PERCENT_FULL - PERCENT_MIN));
}

function goalBar(percent, status) {
  const svg = svgElement('svg', {
    'aria-hidden': 'true',
    class: 'goal-chart',
    viewBox: `0 0 ${GOAL_BAR_WIDTH} ${GOAL_BAR_HEIGHT}`
  });
  svg.append(
    svgElement('rect', {
      class: 'goal-bar-track',
      x: 0,
      y: 0,
      width: GOAL_BAR_WIDTH,
      height: GOAL_BAR_HEIGHT
    }),
    svgElement('rect', {
      class: goalBarClassName(status),
      x: 0,
      y: 0,
      width: goalBarWidth(percent),
      height: GOAL_BAR_HEIGHT
    })
  );
  return svg;
}

function goalSavedText(goal) {
  return `${formatSek(oreFromResponse(goal.savedOre))} av ${formatSek(oreFromResponse(goal.targetOre))}`;
}

function goalPercentText(percent) {
  return `${percent} %`;
}

function goalLeftText(goal) {
  const left = `${GOAL_LEFT_PREFIX}${formatSek(oreFromResponse(goal.leftOre))}`;
  if (!isValidIsoDate(goal.targetDate) || !Number.isSafeInteger(goal.perMonthOre)) {
    return left;
  }
  const month = monthLabel(monthOfIsoDate(goal.targetDate)).toLowerCase();
  return `${left} - spara ${formatSek(goal.perMonthOre)} i månaden till ${month}`;
}

function goalNoteText(status) {
  return Object.hasOwn(GOAL_NOTES, status) ? GOAL_NOTES[status] : '';
}

// Stycket om när målet nås, eller inget när det redan är nått.
function goalForecastElements(goal, deposits) {
  const { targetOre } = goal;
  if (!Number.isSafeInteger(targetOre) || targetOre <= 0) {
    return [];
  }
  const targetDate = isValidIsoDate(goal.targetDate) ? goal.targetDate : null;
  const text = goalForecastText(goalForecast({ targetOre, savedOre: oreFromResponse(goal.savedOre), targetDate }, deposits, TODAY));
  if (text === '') {
    return [];
  }
  const paragraph = document.createElement('p');
  paragraph.className = 'goal-forecast';
  paragraph.textContent = text;
  return [paragraph];
}

function goalRemovalText(name, count) {
  const question = `Ta bort sparmålet ${name}?`;
  if (count === 0) {
    return question;
  }
  return count === 1
    ? `${question} Målets insättning tas också bort, och sparandet i den månaden räknas om.`
    : `${question} Målets ${count} insättningar tas också bort, och sparandet i de månaderna räknas om.`;
}

function depositRemovalText({ amountOre, madeOn }) {
  return amountOre < 0
    ? `Ta bort uttaget på ${formatSek(-amountOre)} från ${madeOn}?`
    : `Ta bort insättningen på ${formatSek(amountOre)} från ${madeOn}?`;
}

function removeGoal(goal, question, button) {
  void sendChange(button, {
    failed: `${goal.name} togs inte bort`,
    url: `/api/sparmal/${goal.id}`,
    method: 'DELETE',
    body: null,
    okStatus: 204,
    reload: reloadAfterDeposit,
    isMissingDone: true,
    onDone: (sentStep) => {
      const moveFocus = isFocusFree(question, sentStep);
      if (editedGoalId === goal.id) {
        closeGoalForm();
      }
      if (depositGoalId === goal.id) {
        closeDepositForm();
      }
      if (moveFocus) { ADD_GOAL.focus(); }
    }
  });
}

function removeDeposit(deposit, question, button) {
  void sendChange(button, {
    failed: depositRemovalText(deposit).replace(/^Ta bort (.*)\?$/, (_, what) => `${what[0].toUpperCase()}${what.slice(1)} togs inte bort`),
    url: `/api/insattningar/${deposit.id}`,
    method: 'DELETE',
    body: null,
    okStatus: 204,
    reload: reloadAfterDeposit,
    isMissingDone: true,
    onDone: (sentStep) => {
      const moveFocus = isFocusFree(question, sentStep);
      if (editedDepositId === deposit.id) {
        closeDepositForm();
      }
      if (moveFocus) { ADD_GOAL.focus(); }
    }
  });
}

function depositRow(goal, deposit) {
  const row = document.createElement('li');
  row.className = 'deposit-row';
  const question = questionBox();
  row.append(
    cell('deposit-date', deposit.madeOn),
    cell('deposit-amount', formatSek(oreFromResponse(deposit.amountOre))),
    describedButton('edit', EDIT_LABEL, `Ändra insättningen ${deposit.madeOn} på ${goal.name}`, (button) => {
      openDepositForm(goal.id, button, deposit);
    }),
    describedButton('remove', REMOVE_LABEL, `Ta bort insättningen ${deposit.madeOn} på ${goal.name}`, (opener) => {
      askRemoval(question, opener, depositRemovalText(deposit), (button) => {
        removeDeposit(deposit, question, button);
      });
    }),
    question
  );
  return row;
}

// Högst ett måls lista är öppen.
function updateDepositLists() {
  for (const { goalId, toggle, list } of depositLists) {
    const isOpen = goalId === openDepositsGoalId;
    toggle.setAttribute('aria-expanded', String(isOpen));
    list.hidden = !isOpen;
  }
}

// Knappen och listan med målets insättningar; inget för ett mål utan.
function depositElements(goal, deposits) {
  if (deposits.length === 0) {
    return [];
  }
  const label = `Insättningar (${deposits.length})`;
  const toggle = describedButton('secondary goal-toggle', label, `${label} på ${goal.name}`, () => {
    openDepositsGoalId = openDepositsGoalId === goal.id ? null : goal.id;
    updateDepositLists();
  });
  const list = document.createElement('ul');
  list.className = 'goal-deposits';
  list.append(...deposits.map((deposit) => depositRow(goal, deposit)));
  depositLists.push({ goalId: goal.id, toggle, list });
  return [toggle, list];
}

function goalRow(goal) {
  const row = document.createElement('li');
  row.className = goalClassName(goal.status);

  const percent = percentFromResponse(goal.percent);
  const deposits = Array.isArray(goal.deposits) ? goal.deposits : [];
  const question = questionBox();
  const afterButtons = [...depositElements(goal, deposits), question];
  depositPlaces.set(goal.id, { goal, next: afterButtons[0] });
  row.append(
    cell('goal-name', goal.name),
    cell('goal-saved', goalSavedText(goal)),
    goalBar(percent, goal.status),
    cell('goal-percent', goalPercentText(percent)),
    cell('goal-left', goalLeftText(goal)),
    cell('goal-note', goalNoteText(goal.status)),
    ...goalForecastElements(goal, deposits),
    describedButton('goal-deposit', GOAL_DEPOSIT_LABEL, `Sätt in på ${goal.name}`, (button) => {
      openDepositForm(goal.id, button);
    }),
    describedButton('edit', EDIT_LABEL, `Ändra sparmålet ${goal.name}`, (button) => {
      openGoalForm(button, goal);
    }),
    describedButton('remove', REMOVE_LABEL, `Ta bort sparmålet ${goal.name}`, (opener) => {
      askRemoval(question, opener, goalRemovalText(goal.name, deposits.length), (button) => {
        removeGoal(goal, question, button);
      });
    }),
    ...afterButtons
  );
  return row;
}

// Ställer det öppna formuläret i målets rad, med målets namn i rubriken.
function placeDepositForm() {
  const place = depositPlaces.get(depositGoalId);
  if (place === undefined) {
    GOAL_LIST.before(DEPOSIT_FORM);
    return;
  }
  place.next.before(DEPOSIT_FORM);
  DEPOSIT_TITLE.textContent = editedDepositId === null ? `Sätt in på ${place.goal.name}` : `Ändra insättningen på ${place.goal.name}`;
}

function renderGoals(goals) {
  // Raderna byts ut, så formuläret och fokus i det flyttas till den nya raden.
  const focused = DEPOSIT_FORM.contains(document.activeElement) ? document.activeElement : null;
  depositLists = [];
  depositPlaces = new Map();
  GOAL_LIST.replaceChildren(...goals.map(goalRow));
  placeDepositForm();
  focused?.focus();
  updateDepositLists();
  GOAL_EMPTY.textContent = goals.length === 0 ? GOAL_EMPTY_TEXT : '';
}

function showCard(card) {
  card.hidden = false;
}

async function loadGoals() {
  const goalsEpoch = accountEpoch;
  latestGoalsRequest += 1;
  const goalsRequest = latestGoalsRequest;
  let response = null;
  try {
    response = await sendWithSession(`/api/sparmal/${TODAY}`);
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? null : await readJson(response);

  if (goalsEpoch !== accountEpoch || goalsRequest !== latestGoalsRequest) {
    return;
  }

  if (response === null) {
    monthErrors.set('goals', GENERAL_ERROR);
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  if (response.status !== 200) {
    monthErrors.set('goals', generalText(body));
    return;
  }

  monthErrors.set('goals', '');
  renderGoals(Array.isArray(body.goals) ? body.goals : []);
  showCard(GOAL_CARD);
}

function reportRow(row) {
  const tr = document.createElement('tr');
  tr.className = 'report-row';
  tr.setAttribute('role', 'row');

  const amount = (ore) => (Number.isSafeInteger(ore) ? formatSek(ore) : '');
  tr.append(
    cell('report-kind', ITEM_KIND_LABELS[row.kind], 'td'),
    badgeCell('report-category', row.category, 'td'),
    ...[
      ['report-average', 'Snitt per månad', amount(row.averageOre)],
      ['report-total', 'Summa', formatSek(oreFromResponse(row.totalOre))],
      ['report-budget', 'Tak', amount(row.budgetOre)],
      ['report-over', 'Över taket', row.budgetMonths > 0 ? `${row.overBudgetMonths} av ${row.budgetMonths}` : '']
    ].map(([className, label, text]) => {
      const value = cell(className, text, 'td');
      value.setAttribute('data-label', label);
      return value;
    })
  );
  for (const child of tr.children) {
    child.setAttribute('role', 'cell');
  }
  return tr;
}

function renderReport(body, count) {
  const rows = Array.isArray(body.rows) ? body.rows : [];

  const bars = rows
    .filter((row) => row.kind === EXPENSE)
    .map((row) => ({ category: row.category, amountOre: oreFromResponse(row.totalOre) }));
  renderChart(REPORT_CHART, REPORT_CHART_EMPTY, bars);

  REPORT_ROWS.replaceChildren(...rows.map(reportRow));
  REPORT_EMPTY.textContent = rows.length === 0 ? REPORT_EMPTY_TEXT : '';
  REPORT_AVERAGE_NOTE.textContent = body.countedMonths > 0 ? countedMonthsText(body.countedMonths) : '';

  reportCount = count;
  reportMonth = currentMonth;
  for (const [period, button] of REPORT_PERIOD_BUTTONS) {
    button.setAttribute('aria-pressed', period === count ? 'true' : 'false');
  }
}

async function loadReport(count = reportCount) {
  latestReportRequest += 1;
  const reportRequest = latestReportRequest;
  const reportEpoch = accountEpoch;
  let response = null;
  try {
    response = await sendWithSession(`/api/rapport/${currentMonth}/${count}`);
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? null : await readJson(response);

  if (reportEpoch !== accountEpoch || reportRequest !== latestReportRequest) {
    return;
  }

  if (response === null) {
    REPORT_ERROR.textContent = GENERAL_ERROR;
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  if (response.status !== 200) {
    REPORT_ERROR.textContent = generalText(body);
    return;
  }

  REPORT_ERROR.textContent = '';
  renderReport(body, count);
  showCard(REPORT_CARD);
}

// Hämtningarna efter månaden startas inte om kontot byttes medan den väntade.
async function loadMonthAndReport() {
  const reloadEpoch = accountEpoch;
  await loadMonth();
  if (reloadEpoch !== accountEpoch) {
    return;
  }
  await loadReport();
}

async function changeReportPeriod(count, button) {
  button.disabled = true;
  try {
    await loadReport(count);
  } finally {
    button.disabled = false;
  }
}

// CSV-filen och exporten: en länk kan inte bära X-Account, så filen hämtas och sparas härifrån.
async function downloadFile(button, url, fileName, errorElement) {
  const downloadEpoch = accountEpoch;
  button.disabled = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(url);
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    let body = null;
    let blob = null;
    if (response !== null && response.status !== 200) {
      body = await readJson(response);
    } else if (response !== null) {
      try {
        blob = await response.blob();
      } catch {
        // Noteras; ett svar utan fil ger den allmänna texten nedan.
      }
    }

    if (downloadEpoch !== accountEpoch) {
      return;
    }

    if (response === null) {
      errorElement.textContent = GENERAL_ERROR;
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    if (response.status !== 200) {
      errorElement.textContent = generalText(body);
      return;
    }

    if (blob === null) {
      errorElement.textContent = GENERAL_ERROR;
      return;
    }

    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    link.click();
    errorElement.textContent = '';
  } finally {
    button.disabled = false;
  }
}

async function downloadReport(button) {
  await downloadFile(button, `/api/rapport/${reportMonth}/${reportCount}/csv`, reportFileName(reportMonth), REPORT_ERROR);
}

// Sant när den som sparade inte har gått vidare till något annat. En knapp som stängs
// av medan svaret väntar lämnar fokus på body. sentStep är userStep när det skickades.
function isFocusFree(form, sentStep) {
  if (sentStep !== userStep) {
    return false;
  }
  const focused = document.activeElement;
  return focused === null || focused === document.body || form.contains(focused);
}

// Knappen som öppnade formuläret kan ha byggts bort eller dolts medan det var öppet.
function focusOpener(opener, add) {
  opener.focus();
  if (document.activeElement !== opener) {
    add.focus();
  }
}

// goal är målet som ändras, eller null för ett nytt.
function openGoalForm(opener, goal = null) {
  goalOpener = opener;
  goalOpening = formOpening(crypto.randomUUID());
  GOAL_SUBMIT.disabled = false;
  editedGoalId = goal === null ? null : goal.id;
  GOAL_FORM.reset();
  if (goal !== null) {
    GOAL_NAME_FIELD.value = goal.name;
    GOAL_TARGET_FIELD.value = String(oreToSek(goal.targetOre));
    GOAL_TARGET_DATE_FIELD.value = goal.targetDate ?? '';
  }
  GOAL_SUBMIT.textContent = goal === null ? SAVE_LABEL : SAVE_CHANGE_LABEL;
  GOAL_FORM_ERROR.textContent = '';
  GOAL_FORM.hidden = false;
  GOAL_NAME_FIELD.focus();
}

// Flyttar aldrig fokus: den stängs också vid ett kontobyte.
function closeGoalForm() {
  goalOpening = formOpening();
  GOAL_SUBMIT.disabled = false;
  editedGoalId = null;
  GOAL_SUBMIT.textContent = SAVE_LABEL;
  GOAL_FORM.hidden = true;
  GOAL_FORM.reset();
  GOAL_FORM_ERROR.textContent = '';
}

async function submitGoal(button) {
  const submitGoalEpoch = accountEpoch;
  const opening = goalOpening;
  const sentStep = userStep;
  const isNew = editedGoalId === null;
  GOAL_FORM_ERROR.textContent = '';
  if (isPartialDate(GOAL_TARGET_DATE_FIELD, GOAL_FORM_ERROR)) {
    return;
  }

  const what = GOAL_NAME_FIELD.value.trim() || 'Sparmålet';
  monthErrors.clearHandled();
  button.disabled = true;
  opening.pending = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(isNew ? '/api/sparmal' : `/api/sparmal/${editedGoalId}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: isNew ? saveHeaders(opening.saveId) : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: GOAL_NAME_FIELD.value,
          targetSek: GOAL_TARGET_FIELD.value,
          targetDate: GOAL_TARGET_DATE_FIELD.value
        })
      });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null ? null : await readJson(response);

    if (submitGoalEpoch !== accountEpoch) {
      return;
    }

    const isOpen = opening === goalOpening;
    const showError = (text) => {
      if (isOpen) {
        GOAL_FORM_ERROR.textContent = text;
      } else {
        monthErrors.add('save', saveErrorText(what, response, answer));
      }
    };
    if (response === null) {
      showError(GENERAL_ERROR);
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    if (response.status !== (isNew ? 201 : 200)) {
      showError(generalText(answer));
      if (!isSaveIdSpent(response)) {
        return;
      }
      opening.saveId = crypto.randomUUID();
    } else if (isOpen) {
      const moveFocus = isFocusFree(GOAL_FORM, sentStep);
      closeGoalForm();
      if (moveFocus) { ADD_GOAL.focus(); }
    }
  } finally {
    opening.pending = false;
    if (opening === goalOpening) { button.disabled = false; }
  }
  // Knappen är på igen innan omhämtningen, så att nästa post går att spara direkt.
  // Månaden visar målets namn, så ett ändrat mål hämtar också om den.
  await (isNew ? loadGoals() : reloadAfterDeposit());
}

// deposit är insättningen som ändras, eller null för en ny.
function openDepositForm(goalId, opener, deposit = null) {
  depositGoalId = goalId;
  depositOpener = opener;
  depositOpening = formOpening(crypto.randomUUID());
  DEPOSIT_SUBMIT.disabled = false;
  editedDepositId = deposit === null ? null : deposit.id;
  DEPOSIT_FORM.reset();
  if (deposit === null) {
    // Visas en annan månad gäller insättningen den, från dess första dag.
    DEPOSIT_DATE_FIELD.value = currentMonth === monthOfIsoDate(TODAY) ? TODAY : `${currentMonth}-01`;
  } else {
    DEPOSIT_AMOUNT_FIELD.value = String(oreToSek(deposit.amountOre));
    DEPOSIT_DATE_FIELD.value = deposit.madeOn;
  }
  DEPOSIT_SUBMIT.textContent = deposit === null ? SAVE_LABEL : SAVE_CHANGE_LABEL;
  DEPOSIT_FORM_ERROR.textContent = '';
  placeDepositForm();
  DEPOSIT_FORM.hidden = false;
  DEPOSIT_AMOUNT_FIELD.focus();
}

// Flyttar aldrig fokus: den stängs också vid ett kontobyte.
function closeDepositForm() {
  depositOpening = formOpening();
  DEPOSIT_SUBMIT.disabled = false;
  depositGoalId = null;
  editedDepositId = null;
  DEPOSIT_SUBMIT.textContent = SAVE_LABEL;
  DEPOSIT_FORM.hidden = true;
  DEPOSIT_TITLE.textContent = '';
  placeDepositForm();
  DEPOSIT_FORM.reset();
  DEPOSIT_FORM_ERROR.textContent = '';
}

async function submitDeposit(button) {
  const submitDepositEpoch = accountEpoch;
  const opening = depositOpening;
  const sentStep = userStep;
  const isNew = editedDepositId === null;
  DEPOSIT_FORM_ERROR.textContent = '';
  if (isPartialDate(DEPOSIT_DATE_FIELD, DEPOSIT_FORM_ERROR)) {
    return;
  }

  const madeOn = DEPOSIT_DATE_FIELD.value;
  const what = isValidIsoDate(madeOn) ? `Insättningen i ${monthName(monthOfIsoDate(madeOn))}` : 'Insättningen';
  monthErrors.clearHandled();
  button.disabled = true;
  opening.pending = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(isNew ? `/api/sparmal/${depositGoalId}/insattning` : `/api/insattningar/${editedDepositId}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: isNew ? saveHeaders(opening.saveId) : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountSek: DEPOSIT_AMOUNT_FIELD.value,
          madeOn: DEPOSIT_DATE_FIELD.value
        })
      });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null ? null : await readJson(response);

    if (submitDepositEpoch !== accountEpoch) {
      return;
    }

    const isOpen = opening === depositOpening;
    const showError = (text) => {
      if (isOpen) {
        DEPOSIT_FORM_ERROR.textContent = text;
      } else {
        monthErrors.add('save', saveErrorText(what, response, answer));
      }
    };
    if (response === null) {
      showError(GENERAL_ERROR);
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    if (response.status !== (isNew ? 201 : 200)) {
      showError(generalText(answer));
      if (!isSaveIdSpent(response)) {
        return;
      }
      opening.saveId = crypto.randomUUID();
    } else if (isOpen) {
      const moveFocus = isFocusFree(DEPOSIT_FORM, sentStep);
      closeDepositForm();
      if (moveFocus) { ADD_GOAL.focus(); }
    }
  } finally {
    opening.pending = false;
    if (opening === depositOpening) { button.disabled = false; }
  }
  // Knappen är på igen innan omhämtningen, så att nästa post går att spara direkt.
  await reloadAfterDeposit();
}

// Tömmer allt som hör till en månad, så att inga tal står under en annan månads
// namn eller i ett annat kontos vy (ARKITEKTUR.md del 13, spec delsteg 4,
// "Medan en hämtning pågår: hela månadsvyn").
function clearMonthView() {
  for (const element of TOTAL_ELEMENTS) { element.textContent = ''; }
  TOTAL_LEFT.className = 'summary-amount';
  for (const type of Object.keys(SECTION_EMPTY_TEXTS)) {
    document.querySelector(`#cards-${type}`).replaceChildren();
    document.querySelector(`#empty-${type}`).textContent = '';
  }
  CHART.replaceChildren(); CHART_EMPTY.textContent = '';
  BUDGET_LIST.replaceChildren(); BUDGET_EMPTY.textContent = '';
  clearRing(); clearTrend(); clearPercent();
}

function renderMonth(body) {
  shownMonth = currentMonth;
  const items = Array.isArray(body.items) ? body.items : [];
  renderTotals(body.totals ?? {});
  renderLists(items, Array.isArray(body.overlaps) ? body.overlaps : [], oreFromResponse((body.totals ?? {}).incomeOre));
  renderRing(items, body.totals);
  renderChart(CHART, CHART_EMPTY, expensesByCategory(items));
  renderBudgets(Array.isArray(body.budgets) ? body.budgets : []);
  renderTrend(Array.isArray(body.trend) ? body.trend : []);
  renderPercent(body.totals, body.previousTotals);
}

// Den enda som hämtar och skriver kontots lista och användningen, också för
// vyn Inställningar (ARKITEKTUR.md del 13, "Att öppna och lämna vyn"). Svaret
// är null när fetch avvisas och annars { response, body }.
async function loadCategories() {
  const categoriesEpoch = accountEpoch;
  let response = null;
  try {
    response = await sendWithSession('/api/kategorier');
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? null : await readJson(response);

  if (categoriesEpoch !== accountEpoch) {
    return null;
  }

  if (response === null) {
    // Listan är tom efter ett misslyckande, också om ett tidigare konto hade
    // en lista (ARKITEKTUR.md del 13, "Gränssnittet, paket 5").
    categories = [];
    categoryUsage = {};
    CATEGORIES_ERROR.textContent = GENERAL_ERROR;
    return null;
  }

  if (response.status !== 200) {
    categories = [];
    categoryUsage = {};
    CATEGORIES_ERROR.textContent = generalText(body);
    return { response, body };
  }

  CATEGORIES_ERROR.textContent = '';
  categories = body.categories;
  categoryUsage = body.usage;
  return { response, body };
}

function hideCategoryDialog() {
  CATEGORY_DIALOG.hidden = true;
}

function showCategoryDialog(text, confirmLabel, action, targetCategory) {
  removalCategory = targetCategory;
  CATEGORY_DIALOG_TARGET_FIELD.hidden = targetCategory === null;
  CATEGORY_DIALOG_TEXT.textContent = text;
  CATEGORY_DIALOG_CONFIRM.textContent = confirmLabel;
  dialogAction = action;
  settingsErrors.set('action', '');
  ERROR_TARGET.textContent = '';
  CATEGORY_DIALOG.hidden = false;
}

// Felraderna och statusen töms när ett nytt anrop skickas ("Svaren").
function clearSettingsMessages() {
  settingsErrors.set('action', '');
  ERROR_TARGET.textContent = '';
  SETTINGS_STATUS.textContent = '';
  for (const element of Object.values(categoryFormErrors)) {
    element.textContent = '';
  }
}

function categoryRow(category) {
  const row = document.createElement('li');
  row.className = 'category-row';
  row.append(categoryBadge(category.key));
  if (category.hidden) {
    row.append(cell('category-hidden', HIDDEN_LABEL));
  }
  row.append(describedButton('edit', EDIT_LABEL, `${EDIT_LABEL} ${category.name}`, () => {
    openCategoryForm(category.type, category);
  }));
  if (!category.reserve && category.key !== GOALS_CATEGORY_KEY) {
    const toggleLabel = category.hidden ? SHOW_LABEL : HIDE_LABEL;
    row.append(describedButton('category-toggle', toggleLabel, `${toggleLabel} ${category.name}`, (button) => {
      toggleCategory(category, button);
    }));
  }
  if (!category.standard) {
    row.append(describedButton('remove', REMOVE_LABEL, `${REMOVE_LABEL} ${category.name}`, () => {
      openRemoval(category);
    }));
  }
  return row;
}

// Grupperna ur categories, utan anrop. Svaret ger varje grupps delar och
// raderna per nyckel, så att ett formulär kan sättas in i dem.
function renderCategoryGroups() {
  categoryOpening = null;
  const groups = new Map();
  const rows = new Map();
  const sections = CATEGORY_TYPES.map((type) => {
    const section = document.createElement('section');
    section.className = 'category-group';
    section.setAttribute('data-type', type);
    const heading = cell('', CATEGORY_TYPE_LABELS[type], 'h4');
    const list = document.createElement('ul');
    list.className = 'category-list';
    for (const category of categories.filter((candidate) => candidate.type === type)) {
      const row = categoryRow(category);
      rows.set(category.key, row);
      list.append(row);
    }
    const add = describedButton('add category-add', NEW_CATEGORY_LABEL, `${NEW_CATEGORY_LABEL} under ${CATEGORY_TYPE_LABELS[type]}`, () => {
      openCategoryForm(type, null);
    });
    section.append(heading, list, add);
    groups.set(type, { section, heading, list, add });
    return section;
  });
  CATEGORY_GROUPS.replaceChildren(...sections);
  return { groups, rows };
}

function selectFor(name, keys, labels, selected) {
  const select = document.createElement('select');
  select.name = name;
  select.append(...keys.map((key) => {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = labels[key];
    return option;
  }));
  select.value = selected;
  return select;
}

function formField(field, control) {
  const block = document.createElement('div');
  block.className = 'field';
  const label = document.createElement('label');
  label.textContent = CATEGORY_FIELD_LABELS[field];
  label.append(control);
  const error = cell('field-error', '', 'p');
  error.setAttribute('data-field', field);
  categoryFormErrors[field] = error;
  block.append(label, error);
  return block;
}

// Formuläret för att skapa (category === null) och ändra. Att öppna ritar
// först om grupperna, så att högst ett formulär är öppet.
function openCategoryForm(type, category) {
  const parts = renderCategoryGroups();

  const name = document.createElement('input');
  name.name = 'name';
  name.value = category === null ? '' : category.name;
  const reserve = categories.find((candidate) => candidate.type === type && candidate.reserve);
  const icon = selectFor('icon', CATEGORY_ICONS, CATEGORY_ICON_LABELS, category === null ? reserve.icon : category.icon);
  const color = selectFor(
    'color',
    CATEGORY_COLORS,
    CATEGORY_COLOR_LABELS,
    category === null ? nextFreeColor(type, categories) : category.color
  );

  const form = document.createElement('form');
  form.className = 'category-form';
  form.setAttribute('novalidate', '');
  const submit = cell('', SAVE_LABEL, 'button');
  submit.type = 'submit';
  const cancel = actionButton('secondary', CANCEL_LABEL, () => {
    renderCategoryGroups();
  });
  const opening = { ...formOpening(crypto.randomUUID()), form, type, key: category === null ? null : category.key };
  form.append(formField('name', name), formField('icon', icon), formField('color', color), submit, cancel);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (opening.pending) {
      return;
    }
    const fields = { name: name.value, icon: icon.value, color: color.value };
    const request = category === null
      ? { url: '/api/kategorier', method: 'POST', headers: saveHeaders(opening.saveId), body: { ...fields, type }, okStatus: 201 }
      : { url: `/api/kategorier/${category.key}`, method: 'PUT', body: fields, okStatus: 200 };
    void submitCategoryForm(submit, opening, request);
  });
  placeCategoryForm(parts, opening);
}

// Ett formulär för en kategori som inte längre finns i listan stängs.
function placeCategoryForm({ groups, rows }, opening) {
  if (opening.key === null) {
    const { section, heading, list, add } = groups.get(opening.type);
    section.replaceChildren(heading, list, opening.form, add);
  } else if (rows.has(opening.key)) {
    rows.get(opening.key).replaceChildren(opening.form);
  } else {
    return;
  }
  categoryOpening = opening;
}

// Ritar om grupperna med det öppna formuläret kvar. Elementet flyttas och tappar då fokus.
function renderGroupsKeepingForm() {
  const opening = categoryOpening;
  const focused = document.activeElement;
  const parts = renderCategoryGroups();
  if (opening !== null) {
    placeCategoryForm(parts, opening);
    if (categoryOpening === opening && opening.form.contains(focused)) { focused.focus(); }
  }
}

async function sendCategoryRequest(url, method, body, headers = { 'Content-Type': 'application/json' }) {
  clearSettingsMessages();
  try {
    return await sendWithSession(url, { method, headers, body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

async function submitCategoryForm(button, opening, { url, method, headers, body, okStatus }) {
  const submitCategoryFormEpoch = accountEpoch;
  const what = body.name.trim() || 'Kategorin';
  settingsErrors.clearHandled();
  opening.pending = true;
  button.disabled = true;
  try {
    const response = await sendCategoryRequest(url, method, body, headers);
    const answer = response === null ? null : await readJson(response);
    if (submitCategoryFormEpoch !== accountEpoch) {
      return;
    }
    const isOpen = opening === categoryOpening && !SETTINGS_VIEW.hidden;
    const showError = (text) => {
      if (isOpen) {
        settingsErrors.add('action', text);
      } else {
        settingsErrorLine().add('save', saveErrorText(what, response, answer));
      }
    };
    if (response === null) {
      showError(GENERAL_ERROR);
      return;
    }
    if (response.status === okStatus) {
      if (isOpen) { renderCategoryGroups(); }
      await refreshSettings({ keepForm: !isOpen });
      return;
    }
    if (sessionExpired(response)) {
      return;
    }
    if (response.status === 404 || isSaveIdSpent(response)) {
      hideCategoryDialog();
      if (isOpen) { renderCategoryGroups(); }
      if (!isOpen) { showError(generalText(answer)); }
      if (await refreshSettings({ keepForm: !isOpen }) && isOpen) { showError(generalText(answer)); }
      return;
    }
    if (isOpen && response.status === 400 && Array.isArray(answer.fieldErrors)) {
      for (const fieldError of answer.fieldErrors) {
        categoryFormErrors[fieldError.field].textContent = fieldError.message;
      }
      return;
    }
    showError(generalText(answer));
  } finally {
    opening.pending = false;
    button.disabled = false;
  }
}

async function sendHidden(category, hidden, button) {
  const sendHiddenEpoch = accountEpoch;
  const failed = `${category.name} ${hidden ? 'doldes inte' : 'kunde inte visas'}`;
  button.disabled = true;
  try {
    const response = await sendCategoryRequest(`/api/kategorier/${category.key}`, 'PUT', { hidden });
    const answer = response === null ? null : await readJson(response);
    if (sendHiddenEpoch !== accountEpoch) {
      return;
    }
    if (response === null) {
      hideCategoryDialog();
      settingsErrorLine().add('action', changeErrorText(failed, response, answer));
      return;
    }
    if (response.status === 200) {
      hideCategoryDialog();
      await refreshSettings();
      return;
    }
    if (sessionExpired(response)) {
      return;
    }
    hideCategoryDialog();
    if (response.status === 404) {
      if (await refreshSettings() || SETTINGS_VIEW.hidden) {
        settingsErrorLine().add('action', changeErrorText(failed, response, answer));
      }
      return;
    }
    settingsErrorLine().add('action', changeErrorText(failed, response, answer));
  } finally {
    button.disabled = false;
  }
}

// Dölj för en kategori med poster visar varningen först; Visa och Dölj utan
// poster skickar direkt.
function toggleCategory(category, button) {
  if (category.hidden) {
    void sendHidden(category, false, button);
    return;
  }
  if (categoryUsage[category.key].posts > 0) {
    showCategoryDialog(hideWarningText(category.name), HIDE_LABEL, (confirm) => sendHidden(category, true, confirm), null);
    return;
  }
  void sendHidden(category, true, button);
}

// Målen vid borttagning: typens reservkategori först, sedan varje annan synlig
// kategori av samma typ utom kategorin själv och Sparmål.
function removalTargets(category) {
  const reserve = categories.find((candidate) => candidate.type === category.type && candidate.reserve);
  const others = categories.filter(
    (candidate) =>
      candidate.type === category.type &&
      !candidate.reserve &&
      !candidate.hidden &&
      candidate.key !== category.key &&
      candidate.key !== GOALS_CATEGORY_KEY
  );
  return [reserve, ...others];
}

// Bekräftelsen för det mål som är valt: taket flyttas där målet saknar tak och
// tas bort där målet har ett.
function removalText(category, targetKey) {
  const usage = categoryUsage[category.key];
  const targetMonths = categoryUsage[targetKey].budgetMonths;
  return removalConfirmationText({
    name: category.name,
    targetName: findCategory(categories, targetKey).name,
    posts: usage.posts,
    movedMonths: usage.budgetMonths.filter((month) => !targetMonths.includes(month)),
    removedMonths: usage.budgetMonths.filter((month) => targetMonths.includes(month))
  });
}

function openRemoval(category) {
  const usage = categoryUsage[category.key];
  if (usage.posts > 0 || usage.budgetMonths.length > 0) {
    const targets = removalTargets(category);
    CATEGORY_DIALOG_TARGET.replaceChildren(...targets.map(categoryOption));
    CATEGORY_DIALOG_TARGET.value = targets[0].key;
    showCategoryDialog(removalText(category, targets[0].key), REMOVE_LABEL, (confirm) => (
      sendRemoval(category, { target: CATEGORY_DIALOG_TARGET.value }, confirm)
    ), category);
    return;
  }
  showCategoryDialog(unusedRemovalText(category.name), REMOVE_LABEL, (confirm) => sendRemoval(category, {}, confirm), null);
}

async function sendRemoval(category, body, button) {
  const sendRemovalEpoch = accountEpoch;
  const failed = `${category.name} togs inte bort`;
  button.disabled = true;
  try {
    const response = await sendCategoryRequest(`/api/kategorier/${category.key}`, 'DELETE', body);
    const answer = response === null ? null : await readJson(response);
    if (sendRemovalEpoch !== accountEpoch) {
      return;
    }
    if (response === null) {
      hideCategoryDialog();
      settingsErrorLine().add('action', changeErrorText(failed, response, answer));
      return;
    }
    if (sessionExpired(response)) {
      return;
    }
    if (response.status === 200) {
      hideCategoryDialog();
      await refreshSettings();
      if (accountEpoch !== sendRemovalEpoch) {
        return;
      }
      SETTINGS_STATUS.textContent = answer.budgetNotice !== null ? answer.budgetNotice : removedText(category.name);
      return;
    }
    if (response.status === 400 && Array.isArray(answer.fieldErrors) && !SETTINGS_VIEW.hidden && !CATEGORY_DIALOG.hidden) {
      ERROR_TARGET.textContent = answer.fieldErrors[0].message;
      return;
    }
    hideCategoryDialog();
    if (response.status === 404) {
      if (await refreshSettings() || SETTINGS_VIEW.hidden) {
        settingsErrorLine().add('action', changeErrorText(failed, response, answer));
      }
      return;
    }
    settingsErrorLine().add('action', changeErrorText(failed, response, answer));
  } finally {
    button.disabled = false;
  }
}

// Hämtningen i vyn. Grupperna står kvar tills svaret har kommit, och statusen
// rörs aldrig. Svaret är true exakt vid 200.
// keepForm: ett svar på ett formulär som inte längre är öppet rör inte det som är öppet nu.
async function refreshSettings({ keepForm = false } = {}) {
  const settingsEpoch = accountEpoch;
  const result = await loadCategories();
  if (settingsEpoch !== accountEpoch) {
    return false;
  }
  if (result === null) {
    if (!keepForm) { CATEGORY_GROUPS.replaceChildren(); }
    hideCategoryDialog();
    settingsErrors.set('load', GENERAL_ERROR);
    return false;
  }
  if (sessionExpired(result.response)) {
    return false;
  }
  if (result.response.status !== 200) {
    if (!keepForm) { CATEGORY_GROUPS.replaceChildren(); }
    hideCategoryDialog();
    settingsErrors.set('load', generalText(result.body));
    return false;
  }
  settingsErrors.set('load', '');
  hideCategoryDialog();
  if (keepForm) {
    renderGroupsKeepingForm();
  } else {
    renderCategoryGroups();
  }
  return true;
}

async function openSettings() {
  clearSettings();
  await refreshSettings();
}

async function backFromSettings() {
  showMonthView();
  fillBudgetCategories();
  await loadMonthAndReport();
}

function closeNotices() {
  NOTICE_CARD.hidden = true;
  NOTICE_LIST.replaceChildren();
}

// Engångsnotiserna (ARKITEKTUR.md del 13, "Notiskortet"). Ett fel visar ingen
// text: notisen är inte markerad som visad och visas igen vid nästa start.
async function loadNotices() {
  const noticesEpoch = accountEpoch;

  let response = null;
  try {
    response = await sendWithSession('/api/notiser');
  } catch {
    // Noteras; ett fel visar ingen text.
  }
  const body = response === null ? null : await readJson(response);

  if (noticesEpoch !== accountEpoch) {
    return;
  }

  if (response === null || response.status !== 200) {
    return;
  }
  const notices = Array.isArray(body.notices) ? body.notices : [];
  if (notices.length === 0) {
    return;
  }
  NOTICE_LIST.replaceChildren(...notices.map((notice) => cell('notice-text', notice.text, 'li')));
  NOTICE_CARD.hidden = false;

  for (const notice of notices) {
    if (accountEpoch !== noticesEpoch) {
      return;
    }
    try {
      await sendWithSession(`/api/notiser/${notice.kind}/visad`, { method: 'POST' });
    } catch {
      // Ett misslyckat anrop ändrar ingenting i vyn.
    }
  }
}

async function loadMonth() {
  latestMonthRequest += 1;
  const monthRequest = latestMonthRequest;
  const monthEpoch = accountEpoch;
  MONTH_LABEL.textContent = monthLabel(currentMonth);
  if (shownMonth !== currentMonth) { clearMonthView(); }

  let response = null;
  try {
    response = await sendWithSession(`/api/manad/${currentMonth}`);
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? null : await readJson(response);

  if (monthEpoch !== accountEpoch || monthRequest !== latestMonthRequest) {
    return;
  }

  if (response === null) {
    clearPercent(); monthErrors.set('month', GENERAL_ERROR);
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  if (response.status !== 200) {
    clearPercent(); monthErrors.set('month', generalText(body));
    return;
  }

  monthErrors.set('month', '');
  renderMonth(body);
}

async function loadBills() {
  const billsEpoch = accountEpoch;
  latestBillsRequest += 1;
  const billsRequest = latestBillsRequest;
  let response = null;
  try {
    response = await sendWithSession(`/api/rakningar/${TODAY}`);
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? null : await readJson(response);

  if (billsEpoch !== accountEpoch || billsRequest !== latestBillsRequest) {
    return;
  }

  if (response === null) {
    clearBills();
    REMINDER_CARD.hidden = true;
    REMINDER_TEXT.textContent = '';
    latestReminders = [];
    monthErrors.set('bills', GENERAL_ERROR);
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  if (response.status !== 200) {
    clearBills();
    REMINDER_CARD.hidden = true;
    REMINDER_TEXT.textContent = '';
    latestReminders = [];
    monthErrors.set('bills', generalText(body));
    return;
  }

  monthErrors.set('bills', '');
  renderBills(Array.isArray(body.bills) ? body.bills : []);
  latestReminders = Array.isArray(body.reminders) ? body.reminders : [];
  renderReminder(latestReminders);
  renderOverviewBills();
}

async function reloadAfterItemChange() {
  const reloadEpoch = accountEpoch;
  await loadMonthAndReport();
  if (reloadEpoch !== accountEpoch) {
    return;
  }
  await loadBills();
}

// En insättning räknas som sparande i månaden (spec 9, "Omhämtningen efter en
// insättning på ett sparmål"). Månaden hämtas först: loadMonth tömmer
// #month-error, som loadGoals skriver sitt fel i.
async function reloadAfterDeposit() {
  const reloadEpoch = accountEpoch;
  await loadMonthAndReport();
  if (reloadEpoch !== accountEpoch) {
    return;
  }
  await loadGoals();
}

async function reloadMonthAndBills() {
  const reloadEpoch = accountEpoch;
  await loadMonth();
  if (reloadEpoch !== accountEpoch) {
    return;
  }
  await loadBills();
}

// Markera som betald, i kortet och på postens rad (spec 9, "Markera som betald"):
// efter 204 hämtas månaden och listan om.
function payBill(occurrenceId, { name, dueDate }, button) {
  return sendChange(button, {
    failed: `${name} i ${monthName(monthOfIsoDate(dueDate))} markerades inte som betald`,
    url: `/api/rakningar/${occurrenceId}/betald`,
    method: 'POST',
    body: { today: TODAY },
    okStatus: 204,
    reload: reloadMonthAndBills
  });
}

async function changeMonth(month, button) {
  monthErrors.clearHandled();
  currentMonth = month;
  userStep += 1;
  updateFormTitle();
  button.disabled = true;
  try {
    await loadMonthAndReport();
  } finally {
    button.disabled = false;
  }
}

function setRecurring(checked) {
  RECURRING_CHECKBOX.checked = checked;
  RECURRING_FIELDS.hidden = !checked;
  updateSingleFields();
  updateBillFields();
}

function updateBillFields() {
  const billShown = formKind === EXPENSE && formMode !== MODE_MONTH;
  BILL_FIELD_BLOCK.hidden = !billShown;
  const fieldsShown = billShown && IS_BILL_CHECKBOX.checked;
  BILL_FIELDS.hidden = !fieldsShown;
  DUE_DATE_FIELD_BLOCK.hidden = !(fieldsShown && RECURRING_CHECKBOX.checked);
  OCCURRED_ON_LABEL.textContent = fieldsShown && !RECURRING_CHECKBOX.checked ? DUE_DATE_LABEL : DATE_LABEL;
  updateFormTitle();
}

// En ny post får månaden den sparas i.
function updateFormTitle() {
  const month = RECURRING_CHECKBOX.checked ? currentMonth : newItemMonth(itemDraft());
  FORM_TITLE.textContent = formMode === MODE_NEW ? `${formTitle} i ${monthName(month)}` : formTitle;
}

function updateSingleFields() {
  SINGLE_FIELDS.hidden = RECURRING_CHECKBOX.checked || monthOnlyLayout;
}

function setMonthOnlyLayout(monthOnly) {
  monthOnlyLayout = monthOnly;
  updateSingleFields();
  NAME_FIELD_BLOCK.hidden = monthOnly;
  CATEGORY_FIELD_BLOCK.hidden = monthOnly;
  RECURRING_FIELD_BLOCK.hidden = monthOnly;
  MONTH_ONLY_NOTE.hidden = !monthOnly;
  MONTH_ONLY_NOTE.textContent = monthOnly ? monthOnlyNoteText(currentMonth) : '';
}

function openForm(kind, item, mode, { opener, add = opener, title = EDIT_TITLE, type = null }) {
  clearFormErrors();
  formOpener = opener;
  formAdd = add;
  formTitle = title;
  formKind = kind;
  formMode = mode;
  editingId = item === null ? null : item.id;
  formSeriesId = item === null ? null : item.seriesId;
  formMonth = currentMonth;
  itemOpening = formOpening(crypto.randomUUID());
  SUBMIT_BUTTON.disabled = false;

  FORM.reset();
  fillItemCategories(kind, item, type);
  if (item !== null) {
    FORM.elements.name.value = item.name;
    FORM.elements.amountSek.value = String(oreToSek(item.amountOre));
    FORM.elements.category.value = item.category;
    INTERVAL_FIELD.value = item.interval === null ? '' : item.interval;
    TO_MONTH_FIELD.value = item.toMonth === null ? '' : item.toMonth;
    BINDING_FIELD.value = item.bindingUntil ?? '';
    OCCURRED_ON_FIELD.value = typeof item.occurredOn === 'string' ? item.occurredOn : '';
    NOTE_FIELD.value = typeof item.note === 'string' ? item.note : '';
    BILL_REFERENCE_FIELD.value = item.billReference ?? '';
    DUE_DATE_FIELD.value = (item.isBill === true ? item.startDate : item.dueDate) ?? '';
  }
  IS_BILL_CHECKBOX.checked = item !== null && item.isBill === true;
  REMIND_DAYS_FIELD.value = String((item === null ? null : item.remindDays) ?? REMIND_DAYS_DEFAULT);

  updateCategoryPreview();
  BINDING_FIELD_BLOCK.hidden = kind !== EXPENSE;
  setRecurring(mode === MODE_SERIES);
  setMonthOnlyLayout(mode === MODE_MONTH);

  SUBMIT_BUTTON.textContent = mode === MODE_NEW ? SAVE_LABEL : SAVE_CHANGE_LABEL;
  FORM_CARD.hidden = false;
  (mode === MODE_MONTH ? FORM.elements.amountSek : FORM.elements.name).focus();
}

function closeForm() {
  itemOpening = formOpening();
  SUBMIT_BUTTON.disabled = false;
  FORM_CARD.hidden = true;
  FORM.reset();
  setRecurring(false);
  setMonthOnlyLayout(false);
  clearFormErrors();
}

function sharedDraft() {
  return {
    kind: formKind,
    name: FORM.elements.name.value,
    amountSek: FORM.elements.amountSek.value,
    category: FORM.elements.category.value
  };
}

function billDraft() {
  return {
    isBill: BILL_FIELD_BLOCK.hidden ? false : IS_BILL_CHECKBOX.checked,
    remindDays: REMIND_DAYS_FIELD.value,
    billReference: BILL_REFERENCE_FIELD.value
  };
}

function itemDraft() {
  return { ...sharedDraft(), occurredOn: OCCURRED_ON_FIELD.value, note: NOTE_FIELD.value, ...billDraft() };
}

function templateDraft() {
  return {
    ...sharedDraft(),
    interval: INTERVAL_FIELD.value,
    toMonth: TO_MONTH_FIELD.value,
    bindingUntil: formKind === EXPENSE ? BINDING_FIELD.value : null,
    ...billDraft(),
    dueDate: DUE_DATE_FIELD.value
  };
}

// En ny engångsräkning sparas i den månad den förfaller (beslut 20).
function newItemMonth(draft) {
  return draft.isBill === true && isValidIsoDate(draft.occurredOn) ? monthOfIsoDate(draft.occurredOn) : currentMonth;
}

function formRequest() {
  if (formMode === MODE_MONTH) {
    return {
      url: `/api/poster/${editingId}/manad/${formMonth}`,
      method: 'PUT',
      body: { amountSek: FORM.elements.amountSek.value },
      okStatus: 200
    };
  }
  if (formMode === MODE_SERIES) {
    return {
      url: `/api/mallar/${formSeriesId}/${formMonth}`,
      method: 'PUT',
      body: templateDraft(),
      okStatus: 200
    };
  }
  if (formMode === MODE_ITEM) {
    return { url: `/api/poster/${editingId}`, method: 'PUT', body: itemDraft(), okStatus: 200 };
  }
  if (RECURRING_CHECKBOX.checked) {
    return { url: `/api/mallar/${currentMonth}`, method: 'POST', body: templateDraft(), okStatus: 201 };
  }
  const draft = itemDraft();
  return { url: `/api/manad/${newItemMonth(draft)}`, method: 'POST', body: draft, okStatus: 201 };
}

async function submitForm(button) {
  const submitFormEpoch = accountEpoch;
  const opening = itemOpening;
  const sentStep = userStep;
  clearFormErrors();

  const { url, method, body, okStatus } = formRequest();
  // Ett tomt datum betyder inget datum, så ett delvis ifyllt får inte skickas.
  for (const [name, field] of [['occurredOn', OCCURRED_ON_FIELD], ['dueDate', DUE_DATE_FIELD], ['bindingUntil', BINDING_FIELD]]) {
    if (body[name] === '' && isPartialDate(field, fieldErrorElement(name))) {
      return;
    }
  }

  const newMonth = RECURRING_CHECKBOX.checked ? currentMonth : newItemMonth(body);
  const what = `${FORM.elements.name.value.trim() || 'Posten'} i ${monthName(formMode === MODE_NEW ? newMonth : formMonth)}`;
  monthErrors.clearHandled();
  button.disabled = true;
  opening.pending = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(url, {
        method,
        headers: method === 'POST' ? saveHeaders(opening.saveId) : { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null ? null : await readJson(response);

    if (submitFormEpoch !== accountEpoch) {
      return;
    }

    const isOpen = opening === itemOpening;
    if (response === null) {
      if (isOpen) {
        FORM_ERROR.textContent = GENERAL_ERROR;
      } else {
        monthErrors.add('save', saveErrorText(what, response, answer));
      }
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    if (response.status !== okStatus) {
      if (isOpen) {
        showFormErrors(answer);
      } else {
        monthErrors.add('save', saveErrorText(what, response, answer));
      }
      if (!isSaveIdSpent(response)) {
        return;
      }
      opening.saveId = crypto.randomUUID();
    } else if (isOpen) {
      const moveFocus = isFocusFree(FORM, sentStep);
      closeForm();
      if (moveFocus) { formAdd.focus(); }
    }
  } finally {
    opening.pending = false;
    if (opening === itemOpening) { button.disabled = false; }
  }
  // Knappen är på igen innan omhämtningen, så att nästa post går att spara direkt.
  await reloadAfterItemChange();
}

function openBudgetForm() {
  budgetOpening = formOpening();
  BUDGET_SUBMIT.disabled = false;
  BUDGET_FORM.reset();
  BUDGET_FORM_ERROR.textContent = '';
  BUDGET_FORM.hidden = false;
  BUDGET_CATEGORY_FIELD.focus();
}

function closeBudgetForm() {
  budgetOpening = formOpening();
  BUDGET_SUBMIT.disabled = false;
  BUDGET_FORM.hidden = true;
  BUDGET_FORM.reset();
  BUDGET_FORM_ERROR.textContent = '';
}

async function submitBudget(button) {
  const submitBudgetEpoch = accountEpoch;
  const opening = budgetOpening;
  const sentStep = userStep;
  BUDGET_FORM_ERROR.textContent = '';

  const what = `Taket för ${categoryName(BUDGET_CATEGORY_FIELD.value)} i ${monthName(currentMonth)}`;
  monthErrors.clearHandled();
  button.disabled = true;
  opening.pending = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(`/api/budget/${currentMonth}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: BUDGET_CATEGORY_FIELD.value,
          amountSek: BUDGET_AMOUNT_FIELD.value
        })
      });
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null ? null : await readJson(response);

    if (submitBudgetEpoch !== accountEpoch) {
      return;
    }

    const isOpen = opening === budgetOpening;
    const showError = (text) => {
      if (isOpen) {
        BUDGET_FORM_ERROR.textContent = text;
      } else {
        monthErrors.add('save', saveErrorText(what, response, answer));
      }
    };
    if (response === null) {
      showError(GENERAL_ERROR);
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    if (response.status !== 200) {
      showError(generalText(answer));
      return;
    }

    if (isOpen) {
      const moveFocus = isFocusFree(BUDGET_FORM, sentStep);
      closeBudgetForm();
      if (moveFocus) { ADD_BUDGET.focus(); }
    }
  } finally {
    opening.pending = false;
    if (opening === budgetOpening) { button.disabled = false; }
  }
  // Knappen är på igen innan omhämtningen, så att nästa post går att spara direkt.
  await loadMonthAndReport();
}

// isMissingDone: ett 404 räknas som klart, eftersom webbläsaren kan ha skickat om en
// borttagning som lyckades. onDone körs när ändringen är klar, före omhämtningen.
async function sendChange(button, { failed, url, method, body, okStatus, reload = reloadAfterItemChange, isMissingDone = false, onDone = () => {} }) {
  const sendChangeEpoch = accountEpoch;
  const sentStep = userStep;
  monthErrors.set('action', '');
  button.disabled = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(
        url,
        body === null
          ? { method }
          : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      );
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const answer = response === null ? null : await readJson(response);

    if (sendChangeEpoch !== accountEpoch) {
      return;
    }

    if (response === null) {
      monthErrors.add('action', changeErrorText(failed, response, answer));
      return;
    }

    if (response.status === okStatus || (isMissingDone && response.status === 404)) {
      onDone(sentStep);
      await reload();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    monthErrors.add('action', changeErrorText(failed, response, answer));
  } finally {
    button.disabled = false;
  }
}

async function logOut(button) {
  monthErrors.set('action');
  button.disabled = true;
  try {
    try {
      await fetch('/api/auth/logga-ut', { method: 'POST' });
    } catch {
      monthErrors.add('action', GENERAL_ERROR);
      return;
    }
    setPendingAccount(null);
    showLoginView();
  } finally {
    button.disabled = false;
  }
}

// Status och kropp; ett avvisat anrop saknar båda och får den allmänna texten.
async function sendJson(method, url, body, headers = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  } catch {
    return { status: null, body: {} };
  }
  return { status: response.status, body: await readJson(response) };
}

function postLogin(url, body) {
  return sendJson('POST', url, body);
}

async function sendLogin(mode) {
  const email = LOGIN_EMAIL.value;
  const password = LOGIN_PASSWORD.value;
  const request = {
    login: { url: '/api/auth/logga-in', body: { email, password } },
    register: { url: '/api/auth/registrera', body: { email, password } },
    code: { url: '/api/auth/bekrafta', body: { token: pendingLogin?.token, code: LOGIN_CODE.value } },
    forgot: { url: '/api/auth/glomt-losenord', body: { email } },
    reset: { url: '/api/auth/nytt-losenord', body: { token: resetToken, password } }
  }[mode];

  const sendLoginStep = loginStep;
  const answer = await postLogin(request.url, request.body);
  // Kakan är satt, så månaden laddas också när läget har ändrats.
  if (answer.status === 204) {
    LOGIN_PASSWORD.value = '';
    if (mode === 'code') {
      setPendingLogin(null);
    }
    if (mode === 'reset') {
      resetToken = null;
      history.replaceState(null, '', '/app');
    }
    await loadMe();
    return;
  }
  if (sendLoginStep !== loginStep) {
    return;
  }
  if (mode === 'register' && answer.status === 202) {
    openCodeStep({ token: answer.body.token, email: email.trim() }, { uncertain: answer.body.uncertain === true, resent: false });
    return;
  }
  if (mode === 'forgot' && answer.status === 202) {
    LOGIN_NOTE.textContent = RESET_SENT_TEXT;
    return;
  }
  if (mode === 'code' && answer.status === 410) {
    returnToRegister();
  }
  showLoginErrors(answer.body);
  // Visas för varje nekad inloggning, så att den inte säger om adressen har ett konto.
  LOGIN_NEW.hidden = !(mode === 'login' && answer.status === 401);
}

async function submitLogin() {
  const mode = loginMode;
  clearLoginErrors();
  if (mode !== 'code') {
    LOGIN_NOTE.textContent = '';
  }
  loginSubmitInProgress = true;
  updateLoginButtons();
  try {
    await sendLogin(mode);
  } finally {
    loginSubmitInProgress = false;
    updateLoginButtons();
  }
}

async function resendCode() {
  // Som i returnToRegister: utan ett väntande steg finns ingen kod att byta ut.
  if (pendingLogin === null) {
    return;
  }
  const { token, email } = pendingLogin;
  const resendCodeStep = loginStep;
  resendInProgress = true;
  updateLoginButtons();
  try {
    const answer = await postLogin('/api/auth/ny-kod', { token });
    if (resendCodeStep !== loginStep) {
      return;
    }
    if (answer.status === 202) {
      openCodeStep({ token: answer.body.token, email }, { uncertain: answer.body.uncertain === true, resent: true });
      return;
    }
    if (answer.status === 410) {
      returnToRegister();
    }
    clearLoginErrors();
    LOGIN_ERROR.textContent = generalText(answer.body);
  } finally {
    resendInProgress = false;
    updateLoginButtons();
  }
}

// Två av anropen byter eller tar bort kakan, så inget av de andra får gå samtidigt.
function setAccountRequest(inProgress) {
  accountRequestInProgress = inProgress;
  for (const button of [EMAIL_SUBMIT, EMAIL_RESTART, DELETE_SUBMIT, DELETE_RESTART, LOGOUT_ALL, LOG_OUT]) {
    button.disabled = inProgress;
  }
}

// Ett eget fetch: sendWithSession skulle vänta på anropet som frågan gäller.
async function askAccount() {
  let response;
  try {
    response = await fetch('/api/mig');
  } catch {
    return { status: null, body: {} };
  }
  return { status: response.status, body: await readJson(response) };
}

// Ändringen kan vara gjord fast svaret inte kom fram. Bryts anslutningen efter svaret skickar
// webbläsaren själv om anropet, och den nya kakan eller koden är då redan förbrukad (401).
function isInterrupted({ status, body }) {
  return status === null || status === 401 || status >= 500 || (status === 200 && typeof body.email !== 'string');
}

// Svaret på frågan efter ett avbrutet anrop (ARKITEKTUR.md, "Etapp 1", "Ett avbrutet svar").
function showInterrupted({ status, body }, stepChanged, { unchanged, signedOut: signedOutText, unknown, changed, show }) {
  if (status === 401) {
    return leaveAccount(signedOutText);
  }
  const isKnown = status === 200 && typeof body.id === 'string' && typeof body.email === 'string';
  if (isKnown && body.id !== accountId) {
    void switchAccount((email) => `Du är nu inloggad som ${email}. Vi vet inte om ändringen av det förra kontot gjordes.`);
    return null;
  }
  if (isKnown && changed !== undefined && body.email !== ACCOUNT_EMAIL.textContent) {
    return changed(body.email, stepChanged);
  }
  return stepChanged ? null : show(isKnown ? unchanged : unknown);
}

// Skickar ett av anropen i Mitt konto. handle skriver svaret och svarar med elementet som
// ska få fokus; det får det när knapparna är på igen. interrupted har texterna för ett
// anrop som ändrar kontot och vars svar inte kom fram.
async function sendAccountRequest(method, url, body, handle, interrupted = null) {
  if (accountRequestInProgress) {
    return;
  }
  const requestEpoch = accountEpoch;
  const requestStep = accountStep;
  let focused = null;
  let finish;
  accountRequest = new Promise((resolve) => {
    finish = resolve;
  });
  setAccountRequest(true);
  try {
    const answer = await sendJson(method, url, body, accountHeaders());
    if (requestEpoch !== accountEpoch) {
      return;
    }
    // Ett 410 på bytet kan bero på samma sak: koden användes av det första anropet.
    const isUsedCode = answer.status === 410 && interrupted?.changed !== undefined;
    if (interrupted !== null && (isInterrupted(answer) || isUsedCode)) {
      const current = await askAccount();
      if (requestEpoch !== accountEpoch) {
        return;
      }
      const texts = isUsedCode ? { ...interrupted, show: () => handle(answer, false) } : interrupted;
      focused = showInterrupted(current, requestStep !== accountStep, texts);
    } else {
      const stepChanged = requestStep !== accountStep;
      // Adressen är bytt, kontot borta eller sessionerna återkallade: det gäller också
      // när vyn har öppnats igen.
      if (stepChanged && answer.status !== 200 && answer.status !== 204) {
        return;
      }
      if (sessionExpired(answer)) {
        return;
      }
      focused = handle(answer, stepChanged);
    }
  } finally {
    setAccountRequest(false);
    accountRequests += 1;
    accountRequest = null;
    finish();
  }
  focused?.focus();
}

function restartAccountCard(purpose) {
  if (pendingAccount?.purpose === purpose) {
    setPendingAccount(null);
  }
  clearAccountCard(purpose);
  renderAccountSteps();
  return ACCOUNT_CARDS[purpose].start;
}

function openAccountCode(purpose, { token, uncertain }, newEmail) {
  // Det andra kortet går till steg 1, och koderna i det är inte till någon nytta.
  if (pendingAccount !== null) {
    clearAccountCard(pendingAccount.purpose);
  }
  setPendingAccount({ account: ACCOUNT_EMAIL.textContent, purpose, token, newEmail, uncertain: uncertain === true });
  clearAccountCard(purpose);
  EMAIL_STATUS.textContent = '';
  renderAccountSteps();
  return ACCOUNT_CARDS[purpose].code;
}

// En text i kortets felrad; steget och fälten står kvar.
function showAccountError(purpose, text) {
  const card = ACCOUNT_CARDS[purpose];
  clearAccountErrors(card);
  card.error.textContent = text;
  return pendingAccount?.purpose === purpose ? card.code : card.start;
}

function showAccountErrors(purpose, answer) {
  if (answer.status === null) {
    return showAccountError(purpose, 'Anslutningen bröts. Har du fått ett mejl gäller koden i det inte. Försök igen.');
  }
  if (answer.status === 410) {
    const start = restartAccountCard(purpose);
    ACCOUNT_CARDS[purpose].error.textContent = generalText(answer.body);
    return start;
  }
  const card = ACCOUNT_CARDS[purpose];
  clearAccountErrors(card);
  const fieldErrors = Array.isArray(answer.body.fieldErrors) ? answer.body.fieldErrors : [];
  let first = null;
  for (const [name, field] of Object.entries(card.fields)) {
    const fieldError = fieldErrors.find((candidate) => candidate?.field === name);
    if (typeof fieldError?.message === 'string') {
      field.error.textContent = fieldError.message;
      first ??= field.input;
    }
  }
  return first ?? showAccountError(purpose, generalText(answer.body));
}

function leaveAccount(note) {
  setPendingAccount(null);
  showLoginView();
  LOGIN_NOTE.textContent = note;
  return LOGIN_EMAIL;
}

function showNewEmail(email, stepChanged) {
  renderUser(email);
  restartAccountCard('email');
  if (stepChanged) {
    return null;
  }
  EMAIL_STATUS.textContent = `Adressen är bytt till ${email}. Du är utloggad på alla andra enheter.`;
  return EMAIL_STATUS;
}

function submitEmail() {
  if (pendingAccount?.purpose !== 'email') {
    const email = EMAIL_NEW.value;
    return sendAccountRequest('POST', '/api/mig/epost-kod', { email }, (answer) => (
      answer.status === 202 ? openAccountCode('email', answer.body, email.trim()) : showAccountErrors('email', answer)
    ));
  }
  const { token, newEmail } = pendingAccount;
  const codes = { token, oldCode: EMAIL_OLD_CODE.value, newCode: EMAIL_NEW_CODE.value };
  return sendAccountRequest('PUT', '/api/mig/epost', codes, (answer, stepChanged) => (
    answer.status === 200 ? showNewEmail(answer.body.email, stepChanged) : showAccountErrors('email', answer)
  ), {
    unchanged: 'Anslutningen bröts. Adressen var inte bytt när vi kontrollerade. Försök igen.',
    signedOut: `Du är inte inloggad längre. Adressen kan vara bytt. Logga in med ${newEmail}, eller med ${ACCOUNT_EMAIL.textContent} om det inte går.`,
    unknown: 'Anslutningen bröts, så vi vet inte om adressen byttes. Kontrollera anslutningen och ladda om sidan.',
    changed: showNewEmail,
    show: (text) => showAccountError('email', text)
  });
}

function submitDelete() {
  if (pendingAccount?.purpose !== 'delete') {
    return sendAccountRequest('POST', '/api/mig/radera-kod', { password: DELETE_PASSWORD.value }, (answer) => (
      answer.status === 202 ? openAccountCode('delete', answer.body, null) : showAccountErrors('delete', answer)
    ));
  }
  return sendAccountRequest('DELETE', '/api/mig', { token: pendingAccount.token, code: DELETE_CODE.value }, (answer) => (
    answer.status === 204 ? leaveAccount('Kontot är borttaget.') : showAccountErrors('delete', answer)
  ), {
    unchanged: 'Anslutningen bröts. Kontot fanns kvar när vi kontrollerade. Försök igen.',
    signedOut: `Du är inte inloggad längre. Kontot kan vara borttaget. Går det att logga in med ${ACCOUNT_EMAIL.textContent} finns det kvar.`,
    unknown: 'Anslutningen bröts, så vi vet inte om kontot togs bort. Kontrollera anslutningen och ladda om sidan.',
    show: (text) => showAccountError('delete', text)
  });
}

function showLogoutAllError(text) {
  LOGOUT_ALL_ERROR.textContent = text;
  return LOGOUT_ALL;
}

function logOutEverywhere() {
  return sendAccountRequest('POST', '/api/mig/logga-ut-alla', {}, (answer) => (
    answer.status === 204 ? leaveAccount('Du är utloggad från alla enheter.') : showLogoutAllError(generalText(answer.body))
  ), {
    unchanged: 'Anslutningen bröts. Du var fortfarande inloggad när vi kontrollerade. Försök igen.',
    signedOut: 'Du är inte inloggad här längre. Vi vet inte om de andra enheterna loggades ut. Logga in och klicka på knappen igen om du är osäker.',
    unknown: 'Anslutningen bröts, så vi vet inte om du loggades ut. Kontrollera anslutningen och ladda om sidan.',
    show: showLogoutAllError
  });
}

function overviewHeadingText(month) {
  return `Översikt till och med ${monthLabel(month).toLowerCase()}`;
}

function largestLeftMagnitude(months) {
  let largest = 0;
  for (const row of months) {
    const magnitude = Math.abs(oreFromResponse(row.leftOre));
    if (magnitude > largest) {
      largest = magnitude;
    }
  }
  return largest;
}

function renderOverviewTotals(months, savedThisYear) {
  setCardAmount(OVERVIEW_SAVED, formatSek(oreFromResponse(savedThisYear)));
  const summary = leftSummary(months.map(({ month, incomeOre, expenseOre, leftOre }) => ({
    month,
    incomeOre: oreFromResponse(incomeOre),
    expenseOre: oreFromResponse(expenseOre),
    leftOre: oreFromResponse(leftOre)
  })));
  setCardAmount(OVERVIEW_AVERAGE, summary === null ? NO_AMOUNT : formatSek(summary.averageLeftOre));
  OVERVIEW_AVERAGE_NOTE.textContent = summary === null ? '' : countedMonthsText(summary.countedMonths);
  OVERVIEW_BEST.textContent = summary === null ? NO_AMOUNT : monthLabel(summary.bestMonth);
}

function flowBar({ className, label }, month, x, amountOre, largestOre) {
  // Ett belopp över noll syns alltid, hur litet det än är bredvid det största.
  const height = amountOre === 0 ? 0 : Math.max(1, Math.round((amountOre * FLOW_BASELINE) / largestOre));
  const bar = svgElement('rect', { class: className, x, y: FLOW_BASELINE - height, width: FLOW_BAR_WIDTH, height });
  const title = svgElement('title', {});
  title.textContent = `${monthLabel(month)}, ${label}: ${formatSek(amountOre)}`;
  bar.append(title);
  return bar;
}

// Månadernas namn under ett diagram. På en telefon ryms varannat, och den sista månaden har alltid sitt.
function monthTicks(months) {
  return months.map(({ month }, index) => {
    const isExtra = (months.length - 1 - index) % 2 === 1;
    return cell(isExtra ? 'month-tick month-tick-extra' : 'month-tick', monthLabel(month).slice(0, 3));
  });
}

function renderOverviewFlows(rows) {
  const months = rows.map((row) => ({
    month: row.month,
    incomeOre: oreFromResponse(row.incomeOre),
    expenseOre: oreFromResponse(row.expenseOre),
    savingOre: oreFromResponse(row.savingOre)
  }));
  const largestOre = largestFlowOre(months);
  OVERVIEW_FLOWS_KEY.hidden = largestOre === 0;
  if (largestOre === 0) {
    OVERVIEW_FLOWS.replaceChildren(cell('empty-state', FLOW_EMPTY_TEXT, 'p'));
    return;
  }

  const svg = svgElement('svg', { class: 'flow-graph', role: 'img', viewBox: `0 0 ${FLOW_WIDTH} ${FLOW_BASELINE}`, preserveAspectRatio: 'none' });
  const title = svgElement('title', {});
  title.textContent = FLOW_CHART_TITLE;
  svg.append(title);
  const monthWidth = FLOW_WIDTH / months.length;
  const barsLeft = (monthWidth - FLOWS.length * FLOW_BAR_WIDTH) / 2;
  for (const [index, row] of months.entries()) {
    const left = index * monthWidth;
    svg.append(...FLOWS.map((flow, place) => (
      flowBar(flow, row.month, left + barsLeft + place * FLOW_BAR_WIDTH, row[flow.field], largestOre)
    )));
  }
  const ticks = cell('month-ticks', '', 'div');
  ticks.setAttribute('aria-hidden', 'true');
  ticks.append(...monthTicks(months));
  OVERVIEW_FLOWS.replaceChildren(svg, ticks);
}

function renderOverviewChart(months) {
  OVERVIEW_CHART.replaceChildren();
  OVERVIEW_CHART_TICKS.replaceChildren(...monthTicks(months));
  if (months.length === 0) {
    return;
  }

  const svg = svgElement('svg', {
    role: 'img',
    viewBox: `0 0 ${OVERVIEW_CHART_WIDTH} ${2 * OVERVIEW_CHART_HALF}`
  });
  const title = svgElement('title', {});
  title.textContent = OVERVIEW_CHART_TITLE;
  svg.append(title);

  svg.append(svgElement('line', {
    class: 'overview-zero-line',
    x1: 0,
    y1: OVERVIEW_CHART_HALF,
    x2: OVERVIEW_CHART_WIDTH,
    y2: OVERVIEW_CHART_HALF
  }));

  const largest = largestLeftMagnitude(months);
  const columnWidth = OVERVIEW_CHART_WIDTH / months.length;
  for (const [index, row] of months.entries()) {
    const left = oreFromResponse(row.leftOre);
    const height = largest === 0 ? 0 : Math.round((Math.abs(left) * OVERVIEW_CHART_HALF) / largest);
    const negative = left < 0;
    const bar = svgElement('rect', {
      class: negative ? OVERVIEW_BAR_NEGATIVE : OVERVIEW_BAR_POSITIVE,
      x: index * columnWidth,
      y: negative ? OVERVIEW_CHART_HALF : OVERVIEW_CHART_HALF - height,
      width: columnWidth - OVERVIEW_BAR_GAP,
      height
    });
    const barTitle = svgElement('title', {});
    barTitle.textContent = `${monthLabel(row.month)}: ${formatSek(left)}`;
    bar.append(barTitle);
    svg.append(bar);
  }

  OVERVIEW_CHART.append(svg);
}

function overviewRow(row) {
  const tr = document.createElement('tr');
  tr.setAttribute('role', 'row');
  const month = cell('overview-month', monthLabel(row.month), 'th');
  month.setAttribute('scope', 'row');
  month.setAttribute('role', 'rowheader');
  const [income, expense, saving, left] = [row.incomeOre, row.expenseOre, row.savingOre, row.leftOre].map(oreFromResponse);
  const isEmpty = income === 0 && expense === 0 && saving === 0;
  const leftColor = left < 0 ? 'left-negative' : 'left-positive';
  tr.append(month, ...[
    ['overview-income', 'Inkomst', income],
    ['overview-expense', 'Utgift', expense],
    ['overview-saving', 'Sparande', saving],
    [isEmpty ? 'overview-left' : `overview-left ${leftColor}`, 'Kvar', left]
  ].map(([className, label, amountOre]) => {
    const amount = cell(className, isEmpty ? NO_AMOUNT : formatSek(amountOre), 'td');
    amount.setAttribute('role', 'cell');
    amount.setAttribute('data-label', label);
    return amount;
  }));
  return tr;
}

function renderOverviewRows(months) {
  OVERVIEW_ROWS.replaceChildren();
  for (const row of months) {
    OVERVIEW_ROWS.append(overviewRow(row));
  }
}

function renderOverview(body) {
  const months = Array.isArray(body.months) ? body.months : [];
  OVERVIEW_LABEL.textContent = overviewHeadingText(currentMonth);
  renderOverviewTotals(months, body.savedThisYear);
  renderOverviewFlows(months);
  renderOverviewChart(months);
  renderOverviewRows(months);
}

async function showOverview(button) {
  const overviewEpoch = accountEpoch;
  const overviewStep = viewStep;
  monthErrors.clear();
  button.disabled = true;
  try {
    let response = null;
    try {
      response = await sendWithSession(`/api/oversikt/${currentMonth}`);
    } catch {
      // Noteras; skrivs först efter kontrollen av kontot nedan.
    }
    const body = response === null ? null : await readJson(response);

    if (overviewEpoch !== accountEpoch) {
      return;
    }

    if (response !== null && sessionExpired(response)) {
      return;
    }

    // Användaren har gått till en annan vy medan svaret väntade.
    if (overviewStep !== viewStep) {
      return;
    }

    if (response === null) {
      monthErrors.add('action', GENERAL_ERROR);
      return;
    }

    if (response.status !== 200) {
      monthErrors.add('action', generalText(body));
      return;
    }

    renderOverview(body);
    showOverviewView();
    comparison.open();
  } finally {
    button.disabled = false;
  }
}

// Svarar sant när kontots månad visas. Inloggningsvyn syns medan den första frågan väntar,
// så någon kan logga in som ett annat konto innan svaret kommit: då gäller inget av det förra.
async function loadMe() {
  if (accountId !== null) {
    showLoginView();
  }
  accountEpoch += 1;
  const loadMeEpoch = accountEpoch;
  signedOut = false;
  let response = null;
  try {
    response = await sendWithSession('/api/mig');
  } catch {
    // Noteras; skrivs först efter kontrollen av kontot nedan.
  }
  const body = response === null ? null : await readJson(response);
  if (loadMeEpoch < accountEpoch) {
    return false;
  }
  if (response === null) {
    showLoginView();
    LOGIN_ERROR.textContent = GENERAL_ERROR;
    return false;
  }

  if (response.status === 200) {
    setPendingLogin(null);
    startInRegister = false;
    if (location.search !== '' && !startInCalc) {
      history.replaceState(null, '', '/app');
    }
    accountId = typeof body.id === 'string' ? body.id : null;
    renderUser(body.email);
    MAIL_CARD.hidden = body.mailings !== true;
    reviews.start(body.reviewOwner === true);
    showMonthView();
    if (startInCalc) {
      startInCalc = false;
      showCalcView();
    }
    if (readPartnerToken() !== null) {
      showAccountView({ isFromLink: true });
    }
    await loadCategories();
    if (loadMeEpoch !== accountEpoch) {
      return false;
    }
    fillBudgetCategories();
    await loadMonth();
    if (accountEpoch !== loadMeEpoch) {
      return false;
    }
    void loadNotices();
    void loadBills();
    void loadGoals();
    void loadReport();
    return true;
  }

  showLoginView();
  if (response.status === 401) {
    setPendingAccount(null);
  } else {
    LOGIN_ERROR.textContent = generalText(body);
  }
  return false;
}

const calcView = createCalcView({
  generalText,
  sessionExpired,
  send: sendWithSession,
  epoch: () => accountEpoch,
  today: todayIso,
  onAdded: () => {
    void loadMonthAndReport();
  }
});

const contractsView = createContractsView({
  onLateError: (text) => monthErrors.add('save', text),
  categories: () => categories,
  badge: categoryBadge,
  generalText,
  sessionExpired,
  send: sendWithSession,
  epoch: () => accountEpoch,
  today: todayIso,
  userStep: () => userStep,
  onSingleClick,
  setCardAmount
});

const importView = createImportView({
  categories: () => categories,
  loadCategories,
  saveHeaders,
  isSaveIdSpent,
  saveErrorText,
  onLateError: (text) => monthErrors.add('save', text),
  userStep: () => userStep,
  onSingleClick,
  generalText,
  sessionExpired,
  send: sendWithSession,
  epoch: () => accountEpoch,
  onSaved: () => {
    void loadMonthAndReport();
  }
});

const comparison = createComparison({
  visible: COMPARISON_VISIBLE,
  generalText,
  sessionExpired,
  send: sendWithSession,
  today: todayIso
});

const calendarView = createCalendarView({
  setCardAmount,
  categories: () => categories,
  generalText,
  sessionExpired,
  send: sendWithSession,
  epoch: () => accountEpoch,
  today: todayIso
});

const partnerView = createPartnerView({
  generalText,
  sessionExpired,
  send: sendWithSession,
  epoch: () => accountEpoch,
  today: todayIso,
  setCardAmount,
  depositText: DEPOSIT_TEXT
});

const sharedView = createSharedView({
  generalText,
  sessionExpired,
  askRemoval,
  questionBox,
  describedButton,
  cell,
  formOpening,
  saveHeaders,
  isSaveIdSpent,
  isFocusFree,
  send: sendWithSession,
  epoch: () => accountEpoch,
  today: todayIso,
  onPartner: partnerView.setPartner,
  month: partnerView.month,
  userStep: () => userStep,
  onLateError: (text) => monthErrors.add('save', text)
});

function openPartnerView() {
  openView(PARTNER_VIEW, BACK_FROM_PARTNER, () => {
    void sharedView.open();
    void partnerView.open(currentMonth);
  });
}

const partnerCard = createPartnerCard({
  generalText,
  sessionExpired,
  askRemoval,
  onLateError: (text) => monthErrors.add('save', text),
  userStep: () => userStep,
  send: sendWithSession,
  epoch: () => accountEpoch,
  token: readPartnerToken,
  forgetToken: () => setPartnerToken(null),
  showBudget: openPartnerView
});

const reviews = createReviews({
  generalText,
  sessionExpired,
  askRemoval,
  describedButton,
  cell,
  isFocusFree,
  onLateError: (text) => monthErrors.add('save', text),
  userStep: () => userStep,
  send: sendWithSession,
  epoch: () => accountEpoch
});

fillOptions('#item-interval', INTERVAL_LABELS);

REMIND_DAYS_FIELD.setAttribute('min', String(REMIND_DAYS_MIN));
REMIND_DAYS_FIELD.setAttribute('max', String(REMIND_DAYS_MAX));

ITEM_CATEGORY_FIELD.addEventListener('change', () => {
  updateCategoryPreview();
});

NOTICE_CLOSE.addEventListener('click', () => {
  closeNotices();
});

REMINDER_CLOSE.addEventListener('click', () => {
  REMINDER_CARD.hidden = true;
  reminderClosed = true;
});

IS_BILL_CHECKBOX.addEventListener('change', () => {
  updateBillFields();
});

OCCURRED_ON_FIELD.addEventListener('input', updateFormTitle);

RECURRING_CHECKBOX.addEventListener('change', () => {
  setRecurring(RECURRING_CHECKBOX.checked);
});

TAB_LOGIN.addEventListener('click', () => {
  setLoginMode('login');
});

TAB_REGISTER.addEventListener('click', () => {
  setLoginMode('register');
});

LOGIN_NEW_REGISTER.addEventListener('click', () => {
  setLoginMode('register');
  (LOGIN_EMAIL.value === '' ? LOGIN_EMAIL : LOGIN_PASSWORD).focus();
});

FORGOT_LINK.addEventListener('click', () => {
  setLoginMode('forgot');
  LOGIN_EMAIL.focus();
});

BACK_TO_LOGIN.addEventListener('click', () => {
  resetToken = null;
  history.replaceState(null, '', '/app');
  setLoginMode('login');
  LOGIN_EMAIL.focus();
});

RESEND_CODE.addEventListener('click', () => {
  void resendCode();
});

CHANGE_EMAIL.addEventListener('click', () => {
  returnToRegister();
});

LOGIN_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (loginSubmitInProgress) {
    return;
  }
  void submitLogin();
});
// Knappen är avslagen i index.html tills lyssnaren finns, så att webbläsaren aldrig
// skickar formuläret själv och lägger adressen och lösenordet i webbadressen.
updateLoginButtons();

EMAIL_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitEmail();
});

EMAIL_RESTART.addEventListener('click', () => {
  restartAccountCard('email').focus();
});

DELETE_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitDelete();
});

DELETE_RESTART.addEventListener('click', () => {
  restartAccountCard('delete').focus();
});

MAIL_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!MAIL_SAVE.disabled) {
    void saveMailSettings();
  }
});

UNSUBSCRIBE_SUBMIT.addEventListener('click', () => {
  void unsubscribeFromMail();
});

LOGOUT_ALL.addEventListener('click', () => {
  void logOutEverywhere();
});

ACCOUNT_EXPORT.addEventListener('click', () => {
  void downloadFile(ACCOUNT_EXPORT, '/api/mig/export', 'hem-och-ekonomi.json', ACCOUNT_EXPORT_ERROR);
});

for (let back = 0; back < CSV_YEARS; back += 1) {
  const year = String(Number(THIS_YEAR) - back);
  const option = document.createElement('option');
  option.value = year;
  option.textContent = year;
  ACCOUNT_CSV_YEAR.append(option);
}

ACCOUNT_CSV.addEventListener('click', () => {
  const year = ACCOUNT_CSV_YEAR.value;
  void downloadFile(ACCOUNT_CSV, `/api/mig/poster/${year}/csv`, itemsFileName(year), ACCOUNT_CSV_ERROR);
});

LOG_OUT.addEventListener('click', () => {
  void logOut(LOG_OUT);
});

CANCEL_BUTTON.addEventListener('click', () => {
  closeForm();
  focusOpener(formOpener, formAdd);
});

SHOW_OVERVIEW.addEventListener('click', () => {
  void showOverview(SHOW_OVERVIEW);
});

SHOW_ACCOUNT.addEventListener('click', () => {
  monthErrors.clear();
  showAccountView();
});

BACK_FROM_ACCOUNT.addEventListener('click', () => {
  showMonthView();
  SHOW_ACCOUNT.focus();
});

SHOW_IMPORT.addEventListener('click', () => {
  openView(IMPORT_VIEW, BACK_FROM_IMPORT, importView.open);
});

// Filen och raderna finns bara så länge vyn är öppen.
BACK_FROM_IMPORT.addEventListener('click', () => {
  importView.clear();
  showAccountView();
  SHOW_IMPORT.focus();
});

SHOW_CALC.addEventListener('click', () => {
  showCalcView();
});

BACK_FROM_CALC.addEventListener('click', () => {
  showMonthView();
  SHOW_CALC.focus();
});

SHOW_CALENDAR.addEventListener('click', () => {
  openView(CALENDAR_VIEW, BACK_FROM_CALENDAR, () => calendarView.open(currentMonth));
});

BACK_FROM_CALENDAR.addEventListener('click', () => {
  showMonthView();
  SHOW_CALENDAR.focus();
});

SHOW_CONTRACTS.addEventListener('click', () => {
  openView(CONTRACTS_VIEW, BACK_FROM_CONTRACTS, contractsView.open);
});

BACK_FROM_CONTRACTS.addEventListener('click', () => {
  showMonthView();
  SHOW_CONTRACTS.focus();
});

SHOW_PARTNER.addEventListener('click', openPartnerView);

BACK_FROM_PARTNER.addEventListener('click', () => {
  partnerView.clear();
  sharedView.clear();
  showMonthView();
  SHOW_PARTNER.focus();
});

SHOW_SETTINGS.addEventListener('click', () => {
  monthErrors.clear();
  showSettingsView();
  void openSettings();
});

BACK_FROM_SETTINGS.addEventListener('click', () => {
  void backFromSettings();
});

CATEGORY_DIALOG_CONFIRM.addEventListener('click', () => {
  void dialogAction(CATEGORY_DIALOG_CONFIRM);
});

CATEGORY_DIALOG_CANCEL.addEventListener('click', () => {
  hideCategoryDialog();
});

CATEGORY_DIALOG_TARGET.addEventListener('change', () => {
  if (removalCategory === null) {
    return;
  }
  CATEGORY_DIALOG_TEXT.textContent = removalText(removalCategory, CATEGORY_DIALOG_TARGET.value);
});

BACK_TO_MONTH.addEventListener('click', () => {
  showMonthView();
});

MONTH_PREV.addEventListener('click', () => {
  void changeMonth(shiftMonth(currentMonth, -1), MONTH_PREV);
});

MONTH_NEXT.addEventListener('click', () => {
  void changeMonth(shiftMonth(currentMonth, 1), MONTH_NEXT);
});

for (const type of CATEGORY_TYPES) {
  const add = document.querySelector(`#add-${type}`);
  onSingleClick(add, () => {
    openForm(KIND_BY_CATEGORY_TYPE[type], null, MODE_NEW, { opener: add, title: NEW_ITEM_TITLES[type], type });
  });
}

onSingleClick(ADD_BUDGET, () => {
  openBudgetForm();
});

BUDGET_CANCEL.addEventListener('click', () => {
  closeBudgetForm();
  ADD_BUDGET.focus();
});

onSingleClick(ADD_BILL, () => {
  openForm(EXPENSE, null, MODE_NEW, { opener: ADD_BILL, title: NEW_BILL_TITLE });
  IS_BILL_CHECKBOX.checked = true;
  updateBillFields();
});

onSingleClick(ADD_GOAL, () => {
  openGoalForm(ADD_GOAL);
});

GOAL_CANCEL.addEventListener('click', () => {
  closeGoalForm();
  focusOpener(goalOpener, ADD_GOAL);
});

for (const [count, button] of REPORT_PERIOD_BUTTONS) {
  button.addEventListener('click', () => {
    void changeReportPeriod(count, button);
  });
}

REPORT_DOWNLOAD.addEventListener('click', () => {
  void downloadReport(REPORT_DOWNLOAD);
});

GOAL_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (goalOpening.pending) {
    return;
  }
  void submitGoal(GOAL_SUBMIT);
});

DEPOSIT_CANCEL.addEventListener('click', () => {
  closeDepositForm();
  focusOpener(depositOpener, ADD_GOAL);
});

DEPOSIT_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (depositOpening.pending) {
    return;
  }
  void submitDeposit(DEPOSIT_SUBMIT);
});

BUDGET_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (budgetOpening.pending) {
    return;
  }
  void submitBudget(BUDGET_SUBMIT);
});

FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (itemOpening.pending) {
    return;
  }
  void submitForm(SUBMIT_BUTTON);
});

// Enda stället som läser nycklarna ur ett mejls länk. De ska inte stå kvar i adressen eller
// historiken. Svarar med länkens prefix när en nyckel lästes, annars null.
function readMailLink() {
  const link = [UNSUBSCRIBE_HASH, PARTNER_HASH].find((start) => location.hash.startsWith(start));
  if (link === undefined) {
    return null;
  }
  const key = location.hash.slice(link.length);
  history.replaceState(null, '', `/app${location.search}`);
  if (key === '') {
    return null;
  }
  if (link === PARTNER_HASH) {
    setPartnerToken(key);
    return link;
  }
  unsubscribeKey = key;
  UNSUBSCRIBE_CARD.hidden = false;
  UNSUBSCRIBE_QUESTION.hidden = false;
  UNSUBSCRIBE_SUBMIT.disabled = false;
  UNSUBSCRIBE_STATUS.textContent = '';
  UNSUBSCRIBE_ERROR.textContent = '';
  return link;
}

// Först av allt, före det första anropet.
readMailLink();

// En länk som öppnas i en flik där appen redan visas laddar inte om sidan.
window.addEventListener('hashchange', () => {
  const link = readMailLink();
  if (link === UNSUBSCRIBE_HASH) {
    UNSUBSCRIBE_SUBMIT.focus();
  } else if (link === null) {
    return;
  } else if (accountId !== null) {
    showAccountView({ isFromLink: true });
  } else if (LOGIN_NOTE.textContent === '') {
    LOGIN_NOTE.textContent = loginNoteText(loginMode);
  }
});

{
  const params = new URLSearchParams(location.search);
  const token = params.get(RESET_PARAM);
  if (typeof token === 'string' && token !== '') {
    resetToken = token;
  }
  startInRegister = params.has(REGISTER_PARAM);
  startInCalc = calcInAddress();
}

for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
  window.addEventListener(type, () => {
    userStep += 1;
  }, { passive: true });
}

// Bakåtcachen visar sidan som den var, också efter en utloggning (spec delsteg 4, (KB1)(d)).
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) {
    return;
  }
  if (signedOut && (loginMode !== 'code' || readStoredLogin()?.token === pendingLogin?.token)) {
    return;
  }
  // Läses före showLoginView, som annars tar bort Räkna ur adressen.
  startInCalc = calcInAddress();
  showLoginView();
  void loadMe();
});

if (resetToken !== null) {
  showLoginView();
} else {
  await loadMe();
}

// Sidan som visas utan internet (ARKITEKTUR.md, "Etapp 6.2"). Appen fungerar lika bra
// utan den, så ett fel visas inte.
navigator.serviceWorker?.register('/sw.js').catch(() => {});
