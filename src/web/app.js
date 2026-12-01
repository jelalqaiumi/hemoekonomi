import {
  BILL_STATUSES,
  REMIND_DAYS_DEFAULT,
  REMIND_DAYS_MAX,
  REMIND_DAYS_MIN,
  billDaysText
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
  nextFreeColor,
  removalConfirmationText
} from '/core/category.js';
import { isValidIsoDate, monthLabel, monthName, monthOfIsoDate, shiftMonth, todayIso } from '/core/dates.js';
import { INTERVAL_LABELS } from '/core/entry.js';
import { ITEM_KINDS, ITEM_KIND_LABELS } from '/core/item.js';
import { GOAL_STATUSES, PERCENT_FULL, PERCENT_MIN } from '/core/goal.js';
import { divideRoundHalfUp, formatSek, oreToSek } from '/core/money.js';
import { reportFileName } from '/core/report-csv.js';
import { iconElement } from '/ikoner.js';

const GENERAL_ERROR = 'Det gick inte att nå appens server. Försök igen.';
const CHART_EMPTY_TEXT = 'Inga utgifter att visa i diagrammet ännu.';
const REPORT_EMPTY_TEXT = 'Inget att visa för perioden.';
const CHART_TITLE = 'Utgifter per kategori';
const RECURRING_MARK = '\u21bb';
const RECURRING_TITLE = 'Återkommande varje månad';
const LOGIN_MODES = Object.freeze({
  login: { title: 'Logga in', submit: 'Logga in', passwordLabel: 'Lösenord', autocomplete: 'current-password' },
  register: { title: 'Skapa konto', submit: 'Skapa konto', passwordLabel: 'Välj ett lösenord', autocomplete: 'new-password' },
  forgot: { title: 'Glömt lösenord', submit: 'Skicka länk', passwordLabel: 'Lösenord', autocomplete: 'current-password' },
  reset: { title: 'Välj ett nytt lösenord', submit: 'Spara nytt lösenord', passwordLabel: 'Nytt lösenord', autocomplete: 'new-password' }
});
const RESET_SENT_TEXT = 'Om adressen har ett konto har vi skickat en länk dit. Den gäller i en timme. Titta också i skräpposten.';
const RESET_PARAM = 'aterstall';
const REGISTER_PARAM = 'registrera';

const BUDGET_LEFT_PREFIX = 'kvar ';

function budgetLeftText(leftOre) {
  return `${BUDGET_LEFT_PREFIX}${formatSek(leftOre)}`;
}

const BILL_PAID_LABEL = 'Betald';
const BILL_ONE_TIME_LABEL = 'Engångs';

const SAVE_LABEL = 'Spara';
const SAVE_CHANGE_LABEL = 'Spara ändring';
const EDIT_LABEL = 'Ändra';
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
  return `Bara ${monthLabel(month)}`;
}

function fromMonthLabel(month) {
  return `Från och med ${monthLabel(month)}`;
}

function monthOnlyNoteText(month) {
  return `Ändrar bara beloppet för ${monthLabel(month)}.`;
}

const INCOME = 'income';
const EXPENSE = 'expense';
const SAVING = 'saving';

const LISTS = Object.freeze({
  [INCOME]: Object.freeze({
    list: '#income-list',
    empty: '#income-empty',
    add: '#add-income',
    emptyText: (month) => `Inga inkomster i ${month} ännu - lägg till din första.`
  }),
  [EXPENSE]: Object.freeze({
    list: '#expense-list',
    empty: '#expense-empty',
    add: '#add-expense',
    emptyText: (month) => `Inga utgifter i ${month} ännu - lägg till din första.`
  }),
  [SAVING]: Object.freeze({
    list: '#saving-list',
    empty: '#saving-empty',
    add: '#add-saving',
    emptyText: (month) => `Inget sparande i ${month} ännu - lägg till ditt första.`
  })
});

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
const OVERVIEW_CHART_TITLE = 'Kvar att leva på per månad';
const OVERVIEW_BAR_POSITIVE = 'overview-bar overview-bar-positive';
const OVERVIEW_BAR_NEGATIVE = 'overview-bar overview-bar-negative';

const LOGIN_VIEW = document.querySelector('#login-view');
const LOGIN_TITLE = document.querySelector('#login-title');
const LOGIN_TABS = document.querySelector('#login-tabs');
const TAB_LOGIN = document.querySelector('#tab-login');
const TAB_REGISTER = document.querySelector('#tab-register');
const LOGIN_FORM = document.querySelector('#login-form');
const LOGIN_EMAIL_FIELD = document.querySelector('#login-email-field');
const LOGIN_EMAIL = document.querySelector('#login-email');
const LOGIN_PASSWORD_FIELD = document.querySelector('#login-password-field');
const LOGIN_PASSWORD_LABEL = document.querySelector('#login-password-label');
const LOGIN_PASSWORD = document.querySelector('#login-password');
const PASSWORD_HINT = document.querySelector('#password-hint');
const LOGIN_SUBMIT = document.querySelector('#login-submit');
const FORGOT_LINK = document.querySelector('#forgot-link');
const BACK_TO_LOGIN = document.querySelector('#back-to-login');
const LOGIN_NOTE = document.querySelector('#login-note');
const LOGIN_ERROR = document.querySelector('#login-error');
const LOGIN_FIELD_ERRORS = Object.freeze({
  email: document.querySelector('#error-email'),
  password: document.querySelector('#error-password')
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
const USER_EMAIL = document.querySelector('#user-email');
const LOG_OUT = document.querySelector('#log-out');

const TOTAL_INCOME = document.querySelector('#total-income');
const TOTAL_EXPENSE = document.querySelector('#total-expense');
const TOTAL_SAVING = document.querySelector('#total-saving');
const TOTAL_LEFT = document.querySelector('#total-left');

const CHART = document.querySelector('#chart');
const CHART_EMPTY = document.querySelector('#chart-empty');

const OVERVIEW_VIEW = document.querySelector('#overview-view');
const SHOW_OVERVIEW = document.querySelector('#show-overview');
const BACK_TO_MONTH = document.querySelector('#back-to-month');
const OVERVIEW_LABEL = document.querySelector('#overview-label');
const OVERVIEW_SAVED = document.querySelector('#overview-saved');
const OVERVIEW_AVERAGE = document.querySelector('#overview-average');
const OVERVIEW_BEST = document.querySelector('#overview-best');
const OVERVIEW_CHART = document.querySelector('#overview-chart');
const OVERVIEW_ROWS = document.querySelector('#overview-rows');

const ACCOUNT_VIEW = document.querySelector('#account-view');
const SHOW_ACCOUNT = document.querySelector('#show-account');
const BACK_FROM_ACCOUNT = document.querySelector('#back-from-account');
const ACCOUNT_EMAIL = document.querySelector('#account-email');
const DELETE_FORM = document.querySelector('#delete-form');
const DELETE_PASSWORD = document.querySelector('#delete-password');
const DELETE_ERROR = document.querySelector('#delete-error');
const DELETE_SUBMIT = document.querySelector('#delete-submit');

const SETTINGS_VIEW = document.querySelector('#settings-view');
const SHOW_SETTINGS = document.querySelector('#show-settings');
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

const FORM_CARD = document.querySelector('#item-form-card');
const FORM = document.querySelector('#item-form');
const FORM_ERROR = document.querySelector('#item-form-error');
const SUBMIT_BUTTON = document.querySelector('#item-submit');
const CANCEL_BUTTON = document.querySelector('#item-cancel');

const RECURRING_CHECKBOX = document.querySelector('#item-recurring');
const RECURRING_FIELDS = document.querySelector('#recurring-fields');
const INTERVAL_FIELD = document.querySelector('#item-interval');
const TO_MONTH_FIELD = document.querySelector('#item-to-month');

const NAME_FIELD_BLOCK = document.querySelector('#name-field');
const CATEGORY_FIELD_BLOCK = document.querySelector('#category-field');
const RECURRING_FIELD_BLOCK = document.querySelector('#recurring-field');
const MONTH_ONLY_NOTE = document.querySelector('#month-only-note');

const SINGLE_FIELDS = document.querySelector('#single-fields');
const OCCURRED_ON_FIELD = document.querySelector('#item-occurred-on');
const NOTE_FIELD = document.querySelector('#item-note');

const BUDGET_LIST = document.querySelector('#budget-list');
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
const BILL_FORM = document.querySelector('#bill-form');
const BILL_NAME_FIELD = document.querySelector('#bill-name');
const BILL_AMOUNT_FIELD = document.querySelector('#bill-amount');
const BILL_DUE_DATE_FIELD = document.querySelector('#bill-due-date');
const BILL_INTERVAL_FIELD = document.querySelector('#bill-interval');
const BILL_REMIND_DAYS_FIELD = document.querySelector('#bill-remind-days');
const BILL_FORM_ERROR = document.querySelector('#bill-form-error');
const BILL_SUBMIT = document.querySelector('#bill-submit');
const BILL_CANCEL = document.querySelector('#bill-cancel');

const GOAL_CARD = document.querySelector('#goal-card');
const GOAL_LIST = document.querySelector('#goal-list');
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
const REPORT_DOWNLOAD = document.querySelector('#report-download');
const REPORT_ERROR = document.querySelector('#report-error');

const REPORT_PERIODS = Object.freeze([3, 6, 12]);
const REPORT_DEFAULT_PERIOD = 12;
const REPORT_PERIOD_BUTTONS = new Map(
  REPORT_PERIODS.map((count) => [count, document.querySelector(`#report-period-${count}`)])
);

const DEPOSIT_FORM = document.querySelector('#deposit-form');
const DEPOSIT_AMOUNT_FIELD = document.querySelector('#deposit-amount');
const DEPOSIT_DATE_FIELD = document.querySelector('#deposit-date');
const DEPOSIT_FORM_ERROR = document.querySelector('#deposit-form-error');
const DEPOSIT_SUBMIT = document.querySelector('#deposit-submit');
const DEPOSIT_CANCEL = document.querySelector('#deposit-cancel');

const FORM_FIELDS = ['name', 'amountSek', 'category', 'occurredOn', 'note', 'interval', 'toMonth'];

const MODE_NEW = 'new';
const MODE_ITEM = 'item';
const MODE_MONTH = 'month';
const MODE_SERIES = 'series';

const TODAY = todayIso();
let currentMonth = monthOfIsoDate(TODAY);
let loginMode = 'login';
let resetToken = null;
let startInRegister = false;
let editingId = null;
let formKind = null;
let formMode = MODE_NEW;
let formSeriesId = null;
let openQuestion = null;
let submitInProgress = false;
let budgetSubmitInProgress = false;
let billSubmitInProgress = false;

let goalSubmitInProgress = false;
let depositSubmitInProgress = false;
let depositGoalId = null;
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

function showLoginView() {
  LOGIN_VIEW.hidden = false;
  MONTH_VIEW.hidden = true;
  OVERVIEW_VIEW.hidden = true;
  ACCOUNT_VIEW.hidden = true;
  SETTINGS_VIEW.hidden = true;
  if (resetToken !== null) {
    setLoginMode('reset');
  } else if (startInRegister) {
    startInRegister = false;
    setLoginMode('register');
  } else {
    setLoginMode('login');
  }
}

function setLoginMode(mode) {
  loginMode = mode;
  const texts = LOGIN_MODES[mode];
  LOGIN_TITLE.textContent = texts.title;
  LOGIN_SUBMIT.textContent = texts.submit;
  LOGIN_PASSWORD_LABEL.textContent = texts.passwordLabel;
  LOGIN_PASSWORD.setAttribute('autocomplete', texts.autocomplete);
  LOGIN_PASSWORD.value = '';
  LOGIN_TABS.hidden = mode === 'forgot' || mode === 'reset';
  TAB_LOGIN.setAttribute('aria-pressed', String(mode === 'login'));
  TAB_REGISTER.setAttribute('aria-pressed', String(mode === 'register'));
  LOGIN_EMAIL_FIELD.hidden = mode === 'reset';
  LOGIN_PASSWORD_FIELD.hidden = mode === 'forgot';
  PASSWORD_HINT.hidden = !(mode === 'register' || mode === 'reset');
  FORGOT_LINK.hidden = mode !== 'login';
  BACK_TO_LOGIN.hidden = !(mode === 'forgot' || mode === 'reset');
  LOGIN_NOTE.textContent = '';
  clearLoginErrors();
}

function clearLoginErrors() {
  LOGIN_ERROR.textContent = '';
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
  LOGIN_VIEW.hidden = true;
  MONTH_VIEW.hidden = false;
  OVERVIEW_VIEW.hidden = true;
  ACCOUNT_VIEW.hidden = true;
  SETTINGS_VIEW.hidden = true;
}

function showOverviewView() {
  LOGIN_VIEW.hidden = true;
  MONTH_VIEW.hidden = true;
  OVERVIEW_VIEW.hidden = false;
  ACCOUNT_VIEW.hidden = true;
  SETTINGS_VIEW.hidden = true;
}

function showSettingsView() {
  LOGIN_VIEW.hidden = true;
  MONTH_VIEW.hidden = true;
  OVERVIEW_VIEW.hidden = true;
  ACCOUNT_VIEW.hidden = true;
  SETTINGS_VIEW.hidden = false;
}

function showAccountView() {
  LOGIN_VIEW.hidden = true;
  MONTH_VIEW.hidden = true;
  OVERVIEW_VIEW.hidden = true;
  ACCOUNT_VIEW.hidden = false;
  SETTINGS_VIEW.hidden = true;
  DELETE_PASSWORD.value = '';
  DELETE_ERROR.textContent = '';
}

function sessionExpired(response) {
  if (response.status !== 401) {
    return false;
  }
  showLoginView();
  return true;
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

function actionButton(className, label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', () => {
    onClick(button);
  });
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

function fillItemCategories(kind, item) {
  const kept = item === null ? null : findCategory(categories, item.category);
  if (kind === EXPENSE) {
    ITEM_CATEGORY_FIELD.replaceChildren(...expenseCategoryGroups(kept));
    return;
  }
  const type = Object.keys(KIND_BY_CATEGORY_TYPE).find((candidate) => KIND_BY_CATEGORY_TYPE[candidate] === kind);
  ITEM_CATEGORY_FIELD.replaceChildren(...categoryOptions(type, kept));
}

function fillBudgetCategories() {
  BUDGET_CATEGORY_FIELD.replaceChildren(...expenseCategoryGroups(null));
}

// Det radens Ta bort gör: för en engångspost anropet, för en mallförekomst
// frågan om bara månaden eller från och med den. Varningen om samma pengar
// anropar samma funktion (ARKITEKTUR.md del 13, "Varningen om samma pengar").
function removeItem(item, question, button) {
  if (item.recurring !== true) {
    void sendChange(button, {
      url: `/api/poster/${item.id}`,
      method: 'DELETE',
      body: null,
      okStatus: 204
    });
    return;
  }
  showQuestion(question, REMOVE_QUESTION, [
    ['scope-month', onlyMonthLabel(currentMonth), (choice) => {
      void sendChange(choice, {
        url: `/api/poster/${item.id}/manad/${currentMonth}`,
        method: 'PUT',
        body: { skipped: true },
        okStatus: 200
      });
    }],
    ['scope-forward', fromMonthLabel(currentMonth), (choice) => {
      void sendChange(choice, {
        url: `/api/mallar/${item.seriesId}/${currentMonth}`,
        method: 'DELETE',
        body: null,
        okStatus: 204
      });
    }]
  ]);
}

function overlapWarning(item, question, overlap) {
  const warning = document.createElement('div');
  warning.className = 'overlap';
  warning.setAttribute('role', 'status');
  warning.append(
    cell('overlap-text', overlapText(overlap.goalName), 'p'),
    actionButton('secondary overlap-different', OVERLAP_DIFFERENT_LABEL, (button) => {
      void sendChange(button, {
        url: '/api/sparvarning',
        method: 'POST',
        body: { postKey: overlap.postKey, goalId: overlap.goalId },
        okStatus: 204,
        reload: loadMonth
      });
    }),
    actionButton('danger overlap-remove', OVERLAP_REMOVE_LABEL, (button) => {
      removeItem(item, question, button);
    })
  );
  return warning;
}

function renderItem(item, overlap) {
  const row = document.createElement('li');
  row.className = 'item';

  row.append(
    cell('item-name', item.name),
    badgeCell('item-category', item.category),
    cell('item-amount', formatSek(oreFromResponse(item.amountOre)))
  );

  if (item.goalId !== null) {
    row.append(cell('item-goal', DEPOSIT_TEXT));
    return row;
  }

  if (item.recurring === true) {
    const mark = cell('item-recurring', RECURRING_MARK);
    mark.title = RECURRING_TITLE;
    row.append(mark);
  }

  let question = null;
  if (item.recurring !== true) {
    row.append(
      actionButton('edit', EDIT_LABEL, () => {
        openForm(item.kind, item, MODE_ITEM);
      }),
      actionButton('remove', REMOVE_LABEL, (button) => {
        removeItem(item, question, button);
      })
    );
  } else {
    question = document.createElement('div');
    question.className = 'item-question';
    question.hidden = true;
    row.append(
      actionButton('edit', EDIT_LABEL, () => {
        showQuestion(question, EDIT_QUESTION, [
          ['scope-month', onlyMonthLabel(currentMonth), () => {
            openForm(item.kind, item, MODE_MONTH);
          }],
          ['scope-forward', fromMonthLabel(currentMonth), () => {
            openForm(item.kind, item, MODE_SERIES);
          }]
        ]);
      }),
      actionButton('remove', REMOVE_LABEL, (button) => {
        removeItem(item, question, button);
      }),
      question
    );
  }

  if (overlap !== undefined) {
    row.append(overlapWarning(item, question, overlap));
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

function renderTotals(totals) {
  TOTAL_INCOME.textContent = formatSek(oreFromResponse(totals.incomeOre));
  TOTAL_EXPENSE.textContent = formatSek(oreFromResponse(totals.expenseOre));
  TOTAL_SAVING.textContent = formatSek(oreFromResponse(totals.savingOre));

  const left = oreFromResponse(totals.leftOre);
  TOTAL_LEFT.textContent = formatSek(left);
  TOTAL_LEFT.className = left < 0 ? 'summary-amount left-negative' : 'summary-amount left-positive';
}

function renderLists(items, overlaps) {
  const name = monthName(currentMonth);
  const overlapByItemId = new Map(overlaps.map((overlap) => [overlap.itemId, overlap]));
  for (const kind of ITEM_KINDS) {
    const config = LISTS[kind];
    const list = document.querySelector(config.list);
    const empty = document.querySelector(config.empty);
    const rows = items.filter((item) => item.kind === kind);

    list.replaceChildren();
    for (const item of rows) {
      list.append(renderItem(item, overlapByItemId.get(item.id)));
    }
    empty.textContent = rows.length === 0 ? config.emptyText(name) : '';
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
      icon.append(iconElement(category.icon));
      svg.append(icon);
    }
    svg.append(label, amount, rect);
  }

  chartElement.append(svg);
}

function budgetRow(line) {
  const row = document.createElement('li');
  row.className = 'item';

  const left = oreFromResponse(line.leftOre);
  row.append(
    badgeCell('budget-category', line.category),
    cell('budget-amount', formatSek(oreFromResponse(line.amountOre))),
    cell(left < 0 ? 'budget-left left-negative' : 'budget-left left-positive', budgetLeftText(left))
  );
  return row;
}

function renderBudgets(budgets) {
  BUDGET_LIST.replaceChildren(...budgets.map(budgetRow));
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
    cell('bill-name', bill.name),
    cell('bill-amount', formatSek(oreFromResponse(bill.amountOre))),
    cell('bill-due-date', bill.dueDate),
    cell('bill-days', billDaysText(daysFromResponse(bill.daysUntil))),
    actionButton('bill-paid', BILL_PAID_LABEL, (button) => {
      void payBill(bill.id, button);
    })
  );
  return row;
}

function renderBills(bills) {
  BILL_LIST.replaceChildren(...bills.filter((bill) => bill.paidAt === null).map(billRow));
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

function goalRow(goal) {
  const row = document.createElement('li');
  row.className = goalClassName(goal.status);

  const percent = percentFromResponse(goal.percent);
  row.append(
    cell('goal-name', goal.name),
    cell('goal-saved', goalSavedText(goal)),
    goalBar(percent, goal.status),
    cell('goal-percent', goalPercentText(percent)),
    cell('goal-left', goalLeftText(goal)),
    cell('goal-note', goalNoteText(goal.status)),
    actionButton('goal-deposit', GOAL_DEPOSIT_LABEL, () => {
      openDepositForm(goal.id);
    })
  );
  return row;
}

function renderGoals(goals) {
  GOAL_LIST.replaceChildren(...goals.map(goalRow));
}

function showCard(card) {
  card.hidden = false;
}

async function loadGoals() {
  let response;
  try {
    response = await fetch(`/api/sparmal/${TODAY}`);
  } catch {
    MONTH_ERROR.textContent = GENERAL_ERROR;
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  const body = await readJson(response);

  if (response.status !== 200) {
    MONTH_ERROR.textContent = generalText(body);
    return;
  }

  renderGoals(Array.isArray(body.goals) ? body.goals : []);
  showCard(GOAL_CARD);
}

function reportRow(row) {
  const tr = document.createElement('tr');
  tr.className = 'report-row';

  const budgets = Array.isArray(row.budgetPerMonthOre) ? row.budgetPerMonthOre : [];
  const lastBudget = budgets[budgets.length - 1];
  const monthsWithBudget = budgets.filter((budget) => Number.isSafeInteger(budget)).length;

  tr.append(
    cell('report-kind', ITEM_KIND_LABELS[row.kind], 'td'),
    badgeCell('report-category', row.category, 'td'),
    cell('report-average', formatSek(oreFromResponse(row.averageOre)), 'td'),
    cell('report-total', formatSek(oreFromResponse(row.totalOre)), 'td'),
    cell('report-budget', Number.isSafeInteger(lastBudget) ? formatSek(lastBudget) : '', 'td'),
    cell('report-over', monthsWithBudget === 0 ? '' : `${row.overBudgetMonths} av ${monthsWithBudget}`, 'td')
  );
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

  reportCount = count;
  reportMonth = currentMonth;
  for (const [period, button] of REPORT_PERIOD_BUTTONS) {
    button.setAttribute('aria-pressed', period === count ? 'true' : 'false');
  }
}

async function loadReport(count = reportCount) {
  let response;
  try {
    response = await fetch(`/api/rapport/${currentMonth}/${count}`);
  } catch {
    REPORT_ERROR.textContent = GENERAL_ERROR;
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  const body = await readJson(response);

  if (response.status !== 200) {
    REPORT_ERROR.textContent = generalText(body);
    return;
  }

  REPORT_ERROR.textContent = '';
  renderReport(body, count);
  showCard(REPORT_CARD);
}

async function loadMonthAndReport() {
  await loadMonth();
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

async function downloadReport(button) {
  button.disabled = true;
  try {
    let response;
    try {
      response = await fetch(`/api/rapport/${reportMonth}/${reportCount}/csv`);
    } catch {
      REPORT_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    if (response.status !== 200) {
      const body = await readJson(response);
      REPORT_ERROR.textContent = generalText(body);
      return;
    }

    let blob;
    try {
      blob = await response.blob();
    } catch {
      REPORT_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = reportFileName(reportMonth);
    link.click();
    REPORT_ERROR.textContent = '';
  } finally {
    button.disabled = false;
  }
}

function openGoalForm() {
  GOAL_FORM.reset();
  GOAL_FORM_ERROR.textContent = '';
  GOAL_FORM.hidden = false;
}

function closeGoalForm() {
  GOAL_FORM.hidden = true;
  GOAL_FORM.reset();
  GOAL_FORM_ERROR.textContent = '';
}

async function submitGoal(button) {
  GOAL_FORM_ERROR.textContent = '';

  button.disabled = true;
  goalSubmitInProgress = true;
  try {
    let response;
    try {
      response = await fetch('/api/sparmal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: GOAL_NAME_FIELD.value,
          targetSek: GOAL_TARGET_FIELD.value,
          targetDate: GOAL_TARGET_DATE_FIELD.value
        })
      });
    } catch {
      GOAL_FORM_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (response.status === 201) {
      closeGoalForm();
      await loadGoals();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    GOAL_FORM_ERROR.textContent = generalText(await readJson(response));
  } finally {
    button.disabled = false;
    goalSubmitInProgress = false;
  }
}

function openDepositForm(goalId) {
  depositGoalId = goalId;
  DEPOSIT_FORM.reset();
  DEPOSIT_FORM_ERROR.textContent = '';
  DEPOSIT_FORM.hidden = false;
}

function closeDepositForm() {
  DEPOSIT_FORM.hidden = true;
  DEPOSIT_FORM.reset();
  DEPOSIT_FORM_ERROR.textContent = '';
}

async function submitDeposit(button) {
  DEPOSIT_FORM_ERROR.textContent = '';

  button.disabled = true;
  depositSubmitInProgress = true;
  try {
    let response;
    try {
      response = await fetch(`/api/sparmal/${depositGoalId}/insattning`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountSek: DEPOSIT_AMOUNT_FIELD.value,
          madeOn: DEPOSIT_DATE_FIELD.value
        })
      });
    } catch {
      DEPOSIT_FORM_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (response.status === 201) {
      closeDepositForm();
      await loadGoals();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    DEPOSIT_FORM_ERROR.textContent = generalText(await readJson(response));
  } finally {
    button.disabled = false;
    depositSubmitInProgress = false;
  }
}

function renderMonth(body) {
  const items = Array.isArray(body.items) ? body.items : [];
  renderTotals(body.totals ?? {});
  renderLists(items, Array.isArray(body.overlaps) ? body.overlaps : []);
  renderChart(CHART, CHART_EMPTY, expensesByCategory(items));
  renderBudgets(Array.isArray(body.budgets) ? body.budgets : []);
}

// Den enda som hämtar och skriver kontots lista och användningen, också för
// vyn Inställningar (ARKITEKTUR.md del 13, "Att öppna och lämna vyn"). Svaret
// är null när fetch avvisas och annars { response, body }.
async function loadCategories() {
  let response;
  try {
    response = await fetch('/api/kategorier');
  } catch {
    // Listan är tom efter ett misslyckande, också om ett tidigare konto hade
    // en lista (ARKITEKTUR.md del 13, "Gränssnittet, paket 5").
    categories = [];
    categoryUsage = {};
    CATEGORIES_ERROR.textContent = GENERAL_ERROR;
    return null;
  }

  const body = await readJson(response);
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
  SETTINGS_ERROR.textContent = '';
  ERROR_TARGET.textContent = '';
  CATEGORY_DIALOG.hidden = false;
}

// Felraderna och statusen töms när ett nytt anrop skickas ("Svaren").
function clearSettingsMessages() {
  SETTINGS_ERROR.textContent = '';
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
  row.append(actionButton('edit', EDIT_LABEL, () => {
    openCategoryForm(category.type, category);
  }));
  if (!category.reserve && category.key !== GOALS_CATEGORY_KEY) {
    row.append(actionButton('category-toggle', category.hidden ? SHOW_LABEL : HIDE_LABEL, (button) => {
      toggleCategory(category, button);
    }));
  }
  if (!category.standard) {
    row.append(actionButton('remove', REMOVE_LABEL, () => {
      openRemoval(category);
    }));
  }
  return row;
}

// Grupperna ur categories, utan anrop. Svaret ger varje grupps delar och
// raderna per nyckel, så att ett formulär kan sättas in i dem.
function renderCategoryGroups() {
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
    const add = actionButton('add category-add', NEW_CATEGORY_LABEL, () => {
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
  const { groups, rows } = renderCategoryGroups();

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
  form.append(formField('name', name), formField('icon', icon), formField('color', color), submit, cancel);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = { name: name.value, icon: icon.value, color: color.value };
    const request = category === null
      ? { url: '/api/kategorier', method: 'POST', body: { ...fields, type }, okStatus: 201 }
      : { url: `/api/kategorier/${category.key}`, method: 'PUT', body: fields, okStatus: 200 };
    void submitCategoryForm(submit, request);
  });

  if (category === null) {
    const { section, heading, list, add } = groups.get(type);
    section.replaceChildren(heading, list, form, add);
  } else {
    rows.get(category.key).replaceChildren(form);
  }
}

async function sendCategoryRequest(url, method, body) {
  clearSettingsMessages();
  try {
    return await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    return null;
  }
}

async function submitCategoryForm(button, { url, method, body, okStatus }) {
  button.disabled = true;
  try {
    const response = await sendCategoryRequest(url, method, body);
    if (response === null) {
      SETTINGS_ERROR.textContent = GENERAL_ERROR;
      return;
    }
    if (response.status === okStatus) {
      renderCategoryGroups();
      await refreshSettings();
      return;
    }
    if (sessionExpired(response)) {
      return;
    }
    const answer = await readJson(response);
    if (response.status === 404) {
      hideCategoryDialog();
      renderCategoryGroups();
      if (await refreshSettings()) {
        SETTINGS_ERROR.textContent = generalText(answer);
      }
      return;
    }
    if (response.status === 400 && Array.isArray(answer.fieldErrors)) {
      for (const fieldError of answer.fieldErrors) {
        categoryFormErrors[fieldError.field].textContent = fieldError.message;
      }
      return;
    }
    SETTINGS_ERROR.textContent = generalText(answer);
  } finally {
    button.disabled = false;
  }
}

async function sendHidden(category, hidden, button) {
  button.disabled = true;
  try {
    const response = await sendCategoryRequest(`/api/kategorier/${category.key}`, 'PUT', { hidden });
    if (response === null) {
      hideCategoryDialog();
      SETTINGS_ERROR.textContent = GENERAL_ERROR;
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
    const answer = await readJson(response);
    hideCategoryDialog();
    if (response.status === 404) {
      if (await refreshSettings()) {
        SETTINGS_ERROR.textContent = generalText(answer);
      }
      return;
    }
    SETTINGS_ERROR.textContent = generalText(answer);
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
  button.disabled = true;
  try {
    const response = await sendCategoryRequest(`/api/kategorier/${category.key}`, 'DELETE', body);
    if (response === null) {
      hideCategoryDialog();
      SETTINGS_ERROR.textContent = GENERAL_ERROR;
      return;
    }
    if (sessionExpired(response)) {
      return;
    }
    const answer = await readJson(response);
    if (response.status === 200) {
      hideCategoryDialog();
      await refreshSettings();
      SETTINGS_STATUS.textContent = answer.budgetNotice !== null ? answer.budgetNotice : removedText(category.name);
      return;
    }
    if (response.status === 400 && Array.isArray(answer.fieldErrors)) {
      ERROR_TARGET.textContent = answer.fieldErrors[0].message;
      return;
    }
    hideCategoryDialog();
    if (response.status === 404) {
      if (await refreshSettings()) {
        SETTINGS_ERROR.textContent = generalText(answer);
      }
      return;
    }
    SETTINGS_ERROR.textContent = generalText(answer);
  } finally {
    button.disabled = false;
  }
}

// Hämtningen i vyn. Grupperna står kvar tills svaret har kommit, och statusen
// rörs aldrig. Svaret är true exakt vid 200.
async function refreshSettings() {
  const result = await loadCategories();
  if (result === null) {
    CATEGORY_GROUPS.replaceChildren();
    hideCategoryDialog();
    SETTINGS_ERROR.textContent = GENERAL_ERROR;
    return false;
  }
  if (sessionExpired(result.response)) {
    return false;
  }
  if (result.response.status !== 200) {
    CATEGORY_GROUPS.replaceChildren();
    hideCategoryDialog();
    SETTINGS_ERROR.textContent = generalText(result.body);
    return false;
  }
  SETTINGS_ERROR.textContent = '';
  hideCategoryDialog();
  renderCategoryGroups();
  return true;
}

async function openSettings() {
  CATEGORY_GROUPS.replaceChildren();
  SETTINGS_STATUS.textContent = '';
  SETTINGS_ERROR.textContent = '';
  ERROR_TARGET.textContent = '';
  hideCategoryDialog();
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
  closeNotices();

  let response;
  try {
    response = await fetch('/api/notiser');
  } catch {
    return;
  }
  if (response.status !== 200) {
    return;
  }
  const body = await readJson(response);
  const notices = Array.isArray(body.notices) ? body.notices : [];
  if (notices.length === 0) {
    return;
  }
  NOTICE_LIST.replaceChildren(...notices.map((notice) => cell('notice-text', notice.text, 'li')));
  NOTICE_CARD.hidden = false;

  for (const notice of notices) {
    try {
      await fetch(`/api/notiser/${notice.kind}/visad`, { method: 'POST' });
    } catch {
      // Ett misslyckat anrop ändrar ingenting i vyn.
    }
  }
}

async function loadMonth() {
  MONTH_LABEL.textContent = monthLabel(currentMonth);

  let response;
  try {
    response = await fetch(`/api/manad/${currentMonth}`);
  } catch {
    MONTH_ERROR.textContent = GENERAL_ERROR;
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  const body = await readJson(response);
  if (response.status !== 200) {
    MONTH_ERROR.textContent = generalText(body);
    return;
  }

  MONTH_ERROR.textContent = '';
  renderMonth(body);
}

async function loadBills() {
  let response;
  try {
    response = await fetch(`/api/rakningar/${TODAY}`);
  } catch {
    MONTH_ERROR.textContent = GENERAL_ERROR;
    return;
  }

  if (sessionExpired(response)) {
    return;
  }

  const body = await readJson(response);
  if (response.status !== 200) {
    MONTH_ERROR.textContent = generalText(body);
    return;
  }

  renderBills(Array.isArray(body.bills) ? body.bills : []);
}

function payBill(billId, button) {
  return sendChange(button, {
    url: `/api/rakningar/${billId}/betald`,
    method: 'POST',
    body: { today: TODAY },
    okStatus: 200,
    reload: loadBills
  });
}

async function changeMonth(month, button) {
  currentMonth = month;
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

function openForm(kind, item, mode) {
  clearFormErrors();
  formKind = kind;
  formMode = mode;
  editingId = item === null ? null : item.id;
  formSeriesId = item === null ? null : item.seriesId;

  FORM.reset();
  fillItemCategories(kind, item);
  if (item !== null) {
    FORM.elements.name.value = item.name;
    FORM.elements.amountSek.value = String(oreToSek(item.amountOre));
    FORM.elements.category.value = item.category;
    INTERVAL_FIELD.value = item.interval === null ? '' : item.interval;
    TO_MONTH_FIELD.value = item.toMonth === null ? '' : item.toMonth;
    OCCURRED_ON_FIELD.value = typeof item.occurredOn === 'string' ? item.occurredOn : '';
    NOTE_FIELD.value = typeof item.note === 'string' ? item.note : '';
  }

  updateCategoryPreview();
  setRecurring(mode === MODE_SERIES);
  setMonthOnlyLayout(mode === MODE_MONTH);

  SUBMIT_BUTTON.textContent = mode === MODE_NEW ? SAVE_LABEL : SAVE_CHANGE_LABEL;
  FORM_CARD.hidden = false;
}

function closeForm() {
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

function itemDraft() {
  return { ...sharedDraft(), occurredOn: OCCURRED_ON_FIELD.value, note: NOTE_FIELD.value };
}

function templateDraft() {
  return { ...sharedDraft(), interval: INTERVAL_FIELD.value, toMonth: TO_MONTH_FIELD.value };
}

function formRequest() {
  if (formMode === MODE_MONTH) {
    return {
      url: `/api/poster/${editingId}/manad/${currentMonth}`,
      method: 'PUT',
      body: { amountSek: FORM.elements.amountSek.value },
      okStatus: 200
    };
  }
  if (formMode === MODE_SERIES) {
    return {
      url: `/api/mallar/${formSeriesId}/${currentMonth}`,
      method: 'PUT',
      body: templateDraft(),
      okStatus: 200
    };
  }
  if (formMode === MODE_ITEM) {
    return { url: `/api/poster/${editingId}`, method: 'PUT', body: itemDraft(), okStatus: 200 };
  }
  return RECURRING_CHECKBOX.checked
    ? { url: `/api/mallar/${currentMonth}`, method: 'POST', body: templateDraft(), okStatus: 201 }
    : { url: `/api/manad/${currentMonth}`, method: 'POST', body: itemDraft(), okStatus: 201 };
}

async function submitForm(button) {
  clearFormErrors();

  const { url, method, body, okStatus } = formRequest();

  button.disabled = true;
  submitInProgress = true;
  try {
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      FORM_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (response.status === okStatus) {
      closeForm();
      await loadMonthAndReport();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    showFormErrors(await readJson(response));
  } finally {
    button.disabled = false;
    submitInProgress = false;
  }
}

function openBudgetForm() {
  BUDGET_FORM.reset();
  BUDGET_FORM_ERROR.textContent = '';
  BUDGET_FORM.hidden = false;
}

function closeBudgetForm() {
  BUDGET_FORM.hidden = true;
  BUDGET_FORM.reset();
  BUDGET_FORM_ERROR.textContent = '';
}

async function submitBudget(button) {
  BUDGET_FORM_ERROR.textContent = '';

  button.disabled = true;
  budgetSubmitInProgress = true;
  try {
    let response;
    try {
      response = await fetch(`/api/budget/${currentMonth}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: BUDGET_CATEGORY_FIELD.value,
          amountSek: BUDGET_AMOUNT_FIELD.value
        })
      });
    } catch {
      BUDGET_FORM_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (response.status === 200) {
      closeBudgetForm();
      await loadMonthAndReport();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    BUDGET_FORM_ERROR.textContent = generalText(await readJson(response));
  } finally {
    button.disabled = false;
    budgetSubmitInProgress = false;
  }
}

function openBillForm() {
  BILL_FORM.reset();
  BILL_REMIND_DAYS_FIELD.value = String(REMIND_DAYS_DEFAULT);
  BILL_FORM_ERROR.textContent = '';
  BILL_FORM.hidden = false;
}

function closeBillForm() {
  BILL_FORM.hidden = true;
  BILL_FORM.reset();
  BILL_FORM_ERROR.textContent = '';
}

async function submitBill(button) {
  BILL_FORM_ERROR.textContent = '';

  button.disabled = true;
  billSubmitInProgress = true;
  try {
    let response;
    try {
      response = await fetch('/api/rakningar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: BILL_NAME_FIELD.value,
          amountSek: BILL_AMOUNT_FIELD.value,
          dueDate: BILL_DUE_DATE_FIELD.value,
          interval: BILL_INTERVAL_FIELD.value,
          remindDays: BILL_REMIND_DAYS_FIELD.value
        })
      });
    } catch {
      BILL_FORM_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (response.status === 201) {
      closeBillForm();
      await loadBills();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    BILL_FORM_ERROR.textContent = generalText(await readJson(response));
  } finally {
    button.disabled = false;
    billSubmitInProgress = false;
  }
}

async function sendChange(button, { url, method, body, okStatus, reload = loadMonthAndReport }) {
  button.disabled = true;
  try {
    let response;
    try {
      response = await fetch(
        url,
        body === null
          ? { method }
          : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      );
    } catch {
      MONTH_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (response.status === okStatus) {
      await reload();
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    MONTH_ERROR.textContent = generalText(await readJson(response));
  } finally {
    button.disabled = false;
  }
}

async function logOut(button) {
  button.disabled = true;
  try {
    try {
      await fetch('/api/auth/logga-ut', { method: 'POST' });
    } catch {
      MONTH_ERROR.textContent = GENERAL_ERROR;
      return;
    }
    showLoginView();
  } finally {
    button.disabled = false;
  }
}

async function submitLogin(button) {
  clearLoginErrors();
  LOGIN_NOTE.textContent = '';
  const email = LOGIN_EMAIL.value;
  const password = LOGIN_PASSWORD.value;
  const request = {
    login: { url: '/api/auth/logga-in', body: { email, password } },
    register: { url: '/api/auth/registrera', body: { email, password } },
    forgot: { url: '/api/auth/glomt-losenord', body: { email } },
    reset: { url: '/api/auth/nytt-losenord', body: { token: resetToken, password } }
  }[loginMode];

  button.disabled = true;
  try {
    let response;
    try {
      response = await fetch(request.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request.body)
      });
    } catch {
      LOGIN_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (loginMode === 'forgot' && response.status === 202) {
      LOGIN_NOTE.textContent = RESET_SENT_TEXT;
      return;
    }

    if (response.status === 204 || response.status === 201) {
      LOGIN_PASSWORD.value = '';
      if (loginMode === 'reset') {
        resetToken = null;
        history.replaceState(null, '', '/app');
      }
      await loadMe();
      return;
    }

    showLoginErrors(await readJson(response));
  } finally {
    button.disabled = false;
  }
}

async function deleteAccountRequest(button) {
  DELETE_ERROR.textContent = '';
  button.disabled = true;
  try {
    let response;
    try {
      response = await fetch('/api/mig', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: DELETE_PASSWORD.value })
      });
    } catch {
      DELETE_ERROR.textContent = GENERAL_ERROR;
      return;
    }
    if (sessionExpired(response)) {
      return;
    }
    if (response.status === 204) {
      DELETE_PASSWORD.value = '';
      showLoginView();
      LOGIN_NOTE.textContent = 'Kontot är borttaget.';
      return;
    }
    DELETE_ERROR.textContent = generalText(await readJson(response));
  } finally {
    button.disabled = false;
  }
}

function overviewHeadingText(month) {
  return `Översikt till och med ${monthLabel(month)}`;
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

function bestMonth(months) {
  let best = null;
  for (const row of months) {
    if (best === null || oreFromResponse(row.leftOre) > oreFromResponse(best.leftOre)) {
      best = row;
    }
  }
  return best;
}

function averageLeftOre(months) {
  if (months.length === 0) {
    return 0;
  }
  let sum = 0;
  for (const row of months) {
    sum += oreFromResponse(row.leftOre);
    if (!Number.isSafeInteger(2 * sum + months.length)) {
      return 0;
    }
  }
  return divideRoundHalfUp(sum, months.length);
}

function renderOverviewTotals(months, savedThisYear) {
  OVERVIEW_SAVED.textContent = formatSek(oreFromResponse(savedThisYear));
  OVERVIEW_AVERAGE.textContent = formatSek(averageLeftOre(months));
  const best = bestMonth(months);
  OVERVIEW_BEST.textContent = best === null ? '' : monthLabel(best.month);
}

function renderOverviewChart(months) {
  OVERVIEW_CHART.replaceChildren();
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
  const left = oreFromResponse(row.leftOre);
  tr.append(
    cell('overview-month', monthLabel(row.month), 'td'),
    cell('overview-income', formatSek(oreFromResponse(row.incomeOre)), 'td'),
    cell('overview-expense', formatSek(oreFromResponse(row.expenseOre)), 'td'),
    cell('overview-saving', formatSek(oreFromResponse(row.savingOre)), 'td'),
    cell(left < 0 ? 'overview-left left-negative' : 'overview-left left-positive', formatSek(left), 'td')
  );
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
  renderOverviewChart(months);
  renderOverviewRows(months);
}

async function showOverview(button) {
  button.disabled = true;
  try {
    let response;
    try {
      response = await fetch(`/api/oversikt/${currentMonth}`);
    } catch {
      MONTH_ERROR.textContent = GENERAL_ERROR;
      return;
    }

    if (sessionExpired(response)) {
      return;
    }

    const body = await readJson(response);
    if (response.status !== 200) {
      MONTH_ERROR.textContent = generalText(body);
      return;
    }

    MONTH_ERROR.textContent = '';
    renderOverview(body);
    showOverviewView();
  } finally {
    button.disabled = false;
  }
}

async function loadMe() {
  let response;
  try {
    response = await fetch('/api/mig');
  } catch {
    showLoginView();
    LOGIN_ERROR.textContent = GENERAL_ERROR;
    return;
  }

  if (response.status === 200) {
    startInRegister = false;
    if (location.search !== '') {
      history.replaceState(null, '', '/app');
    }
    renderUser((await readJson(response)).email);
    showMonthView();
    await loadCategories();
    fillBudgetCategories();
    await loadMonth();
    void loadNotices();
    void loadBills();
    void loadGoals();
    void loadReport();
    return;
  }

  showLoginView();
  if (response.status !== 401) {
    LOGIN_ERROR.textContent = generalText(await readJson(response));
  }
}

fillOptions('#item-interval', INTERVAL_LABELS);
fillOptions('#bill-interval', { '': BILL_ONE_TIME_LABEL, ...INTERVAL_LABELS });

BILL_REMIND_DAYS_FIELD.setAttribute('min', String(REMIND_DAYS_MIN));
BILL_REMIND_DAYS_FIELD.setAttribute('max', String(REMIND_DAYS_MAX));

ITEM_CATEGORY_FIELD.addEventListener('change', () => {
  updateCategoryPreview();
});

NOTICE_CLOSE.addEventListener('click', () => {
  closeNotices();
});

RECURRING_CHECKBOX.addEventListener('change', () => {
  setRecurring(RECURRING_CHECKBOX.checked);
});

TAB_LOGIN.addEventListener('click', () => {
  setLoginMode('login');
});

TAB_REGISTER.addEventListener('click', () => {
  setLoginMode('register');
});

FORGOT_LINK.addEventListener('click', () => {
  setLoginMode('forgot');
});

BACK_TO_LOGIN.addEventListener('click', () => {
  resetToken = null;
  history.replaceState(null, '', '/app');
  setLoginMode('login');
});

let loginSubmitInProgress = false;
LOGIN_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (loginSubmitInProgress) {
    return;
  }
  loginSubmitInProgress = true;
  void submitLogin(LOGIN_SUBMIT).finally(() => {
    loginSubmitInProgress = false;
  });
});

let deleteInProgress = false;
DELETE_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (deleteInProgress) {
    return;
  }
  deleteInProgress = true;
  void deleteAccountRequest(DELETE_SUBMIT).finally(() => {
    deleteInProgress = false;
  });
});

LOG_OUT.addEventListener('click', () => {
  void logOut(LOG_OUT);
});

CANCEL_BUTTON.addEventListener('click', () => {
  closeForm();
});

SHOW_OVERVIEW.addEventListener('click', () => {
  void showOverview(SHOW_OVERVIEW);
});

SHOW_ACCOUNT.addEventListener('click', () => {
  MONTH_ERROR.textContent = '';
  showAccountView();
});

BACK_FROM_ACCOUNT.addEventListener('click', () => {
  showMonthView();
});

SHOW_SETTINGS.addEventListener('click', () => {
  MONTH_ERROR.textContent = '';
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

for (const kind of ITEM_KINDS) {
  const add = document.querySelector(LISTS[kind].add);
  add.addEventListener('click', () => {
    openForm(kind, null, MODE_NEW);
  });
}

ADD_BUDGET.addEventListener('click', () => {
  openBudgetForm();
});

BUDGET_CANCEL.addEventListener('click', () => {
  closeBudgetForm();
});

ADD_BILL.addEventListener('click', () => {
  openBillForm();
});

BILL_CANCEL.addEventListener('click', () => {
  closeBillForm();
});

ADD_GOAL.addEventListener('click', () => {
  openGoalForm();
});

GOAL_CANCEL.addEventListener('click', () => {
  closeGoalForm();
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
  if (goalSubmitInProgress) {
    return;
  }
  void submitGoal(GOAL_SUBMIT);
});

DEPOSIT_CANCEL.addEventListener('click', () => {
  closeDepositForm();
});

DEPOSIT_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (depositSubmitInProgress) {
    return;
  }
  void submitDeposit(DEPOSIT_SUBMIT);
});

BILL_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (billSubmitInProgress) {
    return;
  }
  void submitBill(BILL_SUBMIT);
});

BUDGET_FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (budgetSubmitInProgress) {
    return;
  }
  void submitBudget(BUDGET_SUBMIT);
});

FORM.addEventListener('submit', (event) => {
  event.preventDefault();
  if (submitInProgress) {
    return;
  }
  void submitForm(SUBMIT_BUTTON);
});

{
  const params = new URLSearchParams(location.search);
  const token = params.get(RESET_PARAM);
  if (typeof token === 'string' && token !== '') {
    resetToken = token;
  }
  startInRegister = params.has(REGISTER_PARAM);
}

if (resetToken !== null) {
  showLoginView();
} else {
  await loadMe();
}
