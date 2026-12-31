import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CATEGORY_TYPES, KIND_BY_CATEGORY_TYPE, resolveCategories } from '../../src/core/category.js';
import { setFrozenDay, snapshotFrozenDay } from './frozen-dates.js';

const APP_PATH = fileURLToPath(new URL('../../src/web/app.js', import.meta.url));
const ICONS_SPECIFIER = "'/ikoner.js'";
const ICONS_FILE_SPECIFIER = `'${new URL('../../src/web/ikoner.js', import.meta.url).href}'`;
const RAKNA_SPECIFIER = "'/rakna.js'";
const REGLER_SPECIFIER = "'/rakneregler.js'";
const RAKNA_PATH = fileURLToPath(new URL('../../src/web/rakna.js', import.meta.url));
// Vyerna i egna moduler, som laddas med dagens datum och /core/ ompekat.
const VIEW_MODULES = Object.freeze(['avtal', 'kalender', 'import', 'jamforelse', 'partner', 'gemensamt', 'recension']);
const RAKNARE_PATH = fileURLToPath(new URL('../../src/web/raknare.js', import.meta.url));
const WEB_PATH = fileURLToPath(new URL('../../src/web/', import.meta.url));
const RAKNARE_HTML_PATH = fileURLToPath(new URL('../../src/web/raknare.html', import.meta.url));
const INDEX_PATH = fileURLToPath(new URL('../../src/web/index.html', import.meta.url));
const CORE_DIR = new URL('../../src/core/', import.meta.url).href;
const CORE_SPECIFIER = "'/core/";
const CORE_DAY_SPECIFIER = `'${CORE_DIR}dates.js'`;
const FROZEN_DAY_SPECIFIER = `'${new URL('./frozen-dates.js', import.meta.url).href}'`;

let appLaddad = false;
let raknareLaddad = false;
let artikelLaddad = false;

function forvaldCreateObjectURL() {
  throw new Error('createObjectURL anropades utan attrapp');
}

class FakeElement {
  // Privat, så att ett fel som skriver ut ett element inte följer med upp till hela sidan.
  #parent = null;

  constructor(tagName, id = '') {
    this.tagName = tagName;
    this.id = id;
    this.className = '';
    this.textContent = '';
    this.value = '';
    this.type = '';
    this.disabled = false;
    this.checked = false;
    this.hidden = false;
    this.title = '';
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.fokusanrop = 0;
  }

  // Som i webbläsaren tar bara ett element som syns i sidan och är påslaget fokus.
  // fokusanrop räknar varje anrop.
  focus() {
    this.fokusanrop += 1;
    if (this.kanHaFokus()) {
      this.roten().fokus = this;
    }
  }

  roten() {
    return this.#parent === null ? this : this.#parent.roten();
  }

  get isConnected() {
    return this.roten().arSidan === true;
  }

  dold() {
    return this.hidden || (this.#parent !== null && this.#parent.dold());
  }

  kanHaFokus() {
    return this.isConnected && !this.disabled && !this.dold();
  }

  contains(element) {
    return element === this || (element.#parent !== null && this.contains(element.#parent));
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  // En nod kan också vara en textsträng, som inte har någon förälder.
  append(...nodes) {
    this.children.push(...nodes);
    for (const node of nodes.filter((child) => child instanceof FakeElement)) {
      node.#parent = this;
    }
  }

  before(node) {
    if (node.#parent !== null) {
      node.#parent.children = node.#parent.children.filter((barn) => barn !== node);
    }
    this.#parent.children.splice(this.#parent.children.indexOf(this), 0, node);
    node.#parent = this.#parent;
  }

  replaceChildren(...nodes) {
    for (const child of this.children.filter((node) => node instanceof FakeElement)) {
      child.#parent = null;
    }
    this.children = [];
    this.append(...nodes);
  }

  addEventListener(type, listener) {
    const lista = this.listeners.get(type) ?? [];
    lista.push(listener);
    this.listeners.set(type, lista);
  }

  utlos(type, event = {}) {
    const lista = this.listeners.get(type) ?? [];
    assert.notEqual(lista.length, 0, `ingen ${type}-lyssnare på #${this.id || this.tagName}`);
    if (type === 'click' && this.disabled) {
      return false;
    }
    for (const listener of lista) {
      listener(event);
    }
    return true;
  }

  // app.js håller sina element så länge processen lever. Utan band till varandra och utan
  // lyssnare tar de nästan inget minne efter testet.
  slapp() {
    for (const element of [this, ...this.attlingar()].filter((nod) => nod instanceof FakeElement)) {
      element.#parent = null;
      element.children = [];
      element.listeners.clear();
    }
  }

  attlingar() {
    const alla = [];
    for (const barn of this.children) {
      alla.push(barn, ...barn.attlingar());
    }
    return alla;
  }

  querySelector(selector) {
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return this.attlingar().find((element) => element.id === id) ?? null;
    }
    if (/^[a-z]+$/.test(selector)) {
      return this.attlingar().find((element) => element.tagName === selector) ?? null;
    }
    const attribut = /^([a-z]+)\[type="([a-z]+)"\]$/.exec(selector);
    if (attribut !== null) {
      const [, tagName, type] = attribut;
      return this.attlingar().find(
        (element) => element.tagName === tagName && element.type === type
      ) ?? null;
    }
    throw new Error(`DOM-attrappen stöder inte selektorn ${selector}`);
  }
}

class FakeForm extends FakeElement {
  constructor(id) {
    super('form', id);
    this.elements = Object.create(null);
    this.resetAnrop = 0;
  }

  registrera(name, element) {
    this.elements[name] = element;
  }

  reset() {
    this.resetAnrop += 1;
    for (const element of Object.values(this.elements)) {
      element.value = '';
    }
  }
}

const FALT = Object.freeze([
  { name: 'name', id: 'item-name', tagName: 'input' },
  { name: 'amountSek', id: 'item-amount', tagName: 'input' },
  { name: 'category', id: 'item-category', tagName: 'select' }
]);

const ATERKOMMANDE_FALT = Object.freeze([
  { name: 'interval', id: 'item-interval', tagName: 'select' },
  { name: 'toMonth', id: 'item-to-month', tagName: 'input' }
]);

const ENGANGSFALT = Object.freeze([
  { name: 'occurredOn', id: 'item-occurred-on', tagName: 'input' },
  { name: 'note', id: 'item-note', tagName: 'input' }
]);

// En sektion per typ i månadsvyn (ARKITEKTUR.md del 13, spec 13, paket 16).
const SEKTIONER = Object.freeze({
  income: '+ Ny inkomst',
  fixed: '+ Ny fast kostnad',
  variable: '+ Ny utgift',
  savings: '+ Nytt sparande'
});

export function createDom() {
  const registry = new Map();

  const skapa = (tagName, id, egenskaper = {}) => {
    const element = new FakeElement(tagName, id);
    Object.assign(element, egenskaper);
    registry.set(id, element);
    return element;
  };

  const loginView = skapa('section', 'login-view');
  const loginTabs = skapa('div', 'login-tabs', { className: 'login-tabs' });
  loginTabs.append(
    skapa('button', 'tab-login', { type: 'button', className: 'secondary', textContent: 'Logga in' }),
    skapa('button', 'tab-register', { type: 'button', className: 'secondary', textContent: 'Skapa konto' })
  );
  const loginForm = new FakeForm('login-form');
  registry.set('login-form', loginForm);
  const emailField = skapa('div', 'login-email-field', { className: 'field' });
  emailField.append(skapa('input', 'login-email', { type: 'email' }), skapa('p', 'error-email', { className: 'field-error' }));
  const passwordField = skapa('div', 'login-password-field', { className: 'field' });
  passwordField.append(
    skapa('label', 'login-password-label', { textContent: 'Lösenord' }),
    skapa('input', 'login-password', { type: 'password' }),
    skapa('p', 'password-hint', { className: 'field-hint', hidden: true }),
    skapa('p', 'error-password', { className: 'field-error' })
  );
  const codeField = skapa('div', 'login-code-field', { className: 'field', hidden: true });
  codeField.append(
    skapa('input', 'login-code', { type: 'text' }),
    skapa('p', 'error-code', { className: 'field-error' })
  );
  loginForm.append(
    emailField,
    passwordField,
    codeField,
    skapa('button', 'login-submit', { type: 'submit', className: 'primary', textContent: 'Logga in', disabled: true }),
    skapa('button', 'forgot-link', { type: 'button', className: 'link-button', textContent: 'Glömt lösenordet?' }),
    skapa('button', 'back-to-login', { type: 'button', className: 'link-button', hidden: true }),
    skapa('button', 'resend-code', { type: 'button', className: 'link-button', textContent: 'Skicka ny kod', hidden: true }),
    skapa('button', 'change-email', { type: 'button', className: 'link-button', textContent: 'Tillbaka och ändra adressen', hidden: true })
  );
  loginView.append(
    skapa('h2', 'login-title', { textContent: 'Logga in' }),
    loginTabs,
    skapa('p', 'login-intro', { className: 'lead', hidden: true }),
    loginForm,
    skapa('p', 'login-note', { className: 'lead' }),
    skapa('p', 'login-error', { className: 'form-error' }),
    skapa('p', 'login-new', { className: 'login-new', hidden: true }),
    skapa('button', 'login-new-register', { type: 'button', className: 'link-button', textContent: 'Skapa konto' })
  );

  const monthView = skapa('section', 'month-view', { hidden: true });
  monthView.append(
    skapa('span', 'user-email'),
    skapa('button', 'log-out', { type: 'button', textContent: 'Logga ut' }),
    skapa('button', 'month-prev', { type: 'button', textContent: 'Föregående' }),
    skapa('h2', 'month-label'),
    skapa('button', 'month-next', { type: 'button', textContent: 'Nästa' }),
    skapa('span', 'total-income', { className: 'summary-amount' }),
    skapa('span', 'total-expense', { className: 'summary-amount' }),
    skapa('span', 'total-saving', { className: 'summary-amount' }),
    skapa('span', 'total-left', { className: 'summary-amount' }),
    skapa('span', 'total-left-state', { className: 'summary-state' })
  );

  const noticeCard = skapa('div', 'notice-card', { className: 'card notice', hidden: true });
  noticeCard.setAttribute('role', 'status');
  noticeCard.append(
    skapa('ul', 'notice-list', { className: 'notice-list' }),
    skapa('button', 'notice-close', { type: 'button', className: 'secondary', textContent: 'Stäng' })
  );
  monthView.append(noticeCard);

  const reminderCard = skapa('div', 'reminder-card', { className: 'card reminder', hidden: true });
  reminderCard.setAttribute('role', 'status');
  reminderCard.append(
    skapa('p', 'reminder-text', { className: 'reminder-text' }),
    skapa('button', 'reminder-close', { type: 'button', className: 'secondary', textContent: 'Stäng' })
  );
  monthView.append(reminderCard);

  const reviewWaiting = skapa('p', 'review-waiting', { className: 'card', hidden: true });
  reviewWaiting.setAttribute('role', 'status');
  monthView.append(reviewWaiting);

  // Kortet Spenderat och sparat (del 13, spec delsteg 4, paket 25).
  const percentCard = skapa('section', 'percent-card', { className: 'card', hidden: true });
  percentCard.append(
    skapa('span', 'percent-spent-icon', { className: 'category-color-raspberry' }),
    skapa('span', 'percent-spent', { className: 'percent-value' }),
    skapa('span', 'percent-spent-amount', { className: 'percent-amount' }),
    skapa('span', 'percent-saved-icon', { className: 'category-color-teal' }),
    skapa('span', 'percent-saved', { className: 'percent-value' }),
    skapa('span', 'percent-saved-amount', { className: 'percent-amount' }),
    skapa('p', 'percent-planned', { className: 'percent-planned' }),
    skapa('div', 'percent-bar'),
    skapa('p', 'percent-change', { className: 'percent-change' }),
    skapa('p', 'percent-note')
  );
  monthView.append(percentCard);

  const formCard = skapa('section', 'item-form-card', { hidden: true });
  const form = new FakeForm('item-form');
  registry.set('item-form', form);
  form.append(skapa('p', 'month-only-note', { className: 'lead', hidden: true }));
  const faltblock = Object.freeze({ name: 'name-field', category: 'category-field' });
  for (const { name, id, tagName } of FALT) {
    const falt = skapa(tagName, id);
    const fel = skapa('p', `error-${name}`, { className: 'field-error' });
    if (Object.hasOwn(faltblock, name)) {
      const block = skapa('div', faltblock[name], { className: 'field' });
      // Förhandsvisningen av kategorins märke står direkt efter #item-category (del 13, paket 6).
      const forhandsvisning = name === 'category' ? [skapa('span', 'item-category-preview', { className: 'category-preview' })] : [];
      block.append(falt, ...forhandsvisning, fel);
      form.append(block);
    } else {
      form.append(falt, fel);
    }
    form.registrera(name, falt);
  }
  const singleFields = skapa('div', 'single-fields');
  singleFields.append(skapa('label', 'item-occurred-on-label', { textContent: 'Datum (valfritt)' }));
  for (const { name, id, tagName } of ENGANGSFALT) {
    const falt = skapa(tagName, id);
    const fel = skapa('p', `error-${name}`, { className: 'field-error' });
    singleFields.append(falt, fel);
    form.registrera(name, falt);
  }
  form.append(singleFields);
  const recurringField = skapa('div', 'recurring-field', { className: 'field field-checkbox' });
  recurringField.append(skapa('input', 'item-recurring', { type: 'checkbox' }));
  form.append(recurringField);
  const recurringFields = skapa('div', 'recurring-fields', { hidden: true });
  for (const { name, id, tagName } of ATERKOMMANDE_FALT) {
    const falt = skapa(tagName, id);
    const fel = skapa('p', `error-${name}`, { className: 'field-error' });
    recurringFields.append(falt, fel);
    form.registrera(name, falt);
  }
  const bindingField = skapa('div', 'binding-field', { className: 'field' });
  const bindingUntil = skapa('input', 'item-binding-until', { type: 'date' });
  bindingField.append(bindingUntil, skapa('p', 'error-bindingUntil', { className: 'field-error' }));
  form.registrera('bindingUntil', bindingUntil);
  recurringFields.append(bindingField);
  form.append(recurringFields);
  const billField = skapa('div', 'bill-field', { className: 'field field-checkbox', hidden: true });
  const isBill = skapa('input', 'item-is-bill', { type: 'checkbox' });
  billField.append(isBill, skapa('p', 'error-isBill', { className: 'field-error' }));
  form.registrera('isBill', isBill);
  const billFields = skapa('div', 'bill-fields', { hidden: true });
  const dueDateField = skapa('div', 'due-date-field', { className: 'field', hidden: true });
  const dueDate = skapa('input', 'item-due-date');
  dueDateField.append(dueDate, skapa('p', 'error-dueDate', { className: 'field-error' }));
  form.registrera('dueDate', dueDate);
  const remindDays = skapa('input', 'item-remind-days', { type: 'number' });
  form.registrera('remindDays', remindDays);
  const billReference = skapa('input', 'item-bill-reference');
  form.registrera('billReference', billReference);
  billFields.append(
    dueDateField,
    remindDays,
    skapa('p', 'error-remindDays', { className: 'field-error' }),
    billReference,
    skapa('p', 'error-billReference', { className: 'field-error' })
  );
  form.append(billField, billFields);
  form.append(
    skapa('p', 'item-form-error', { className: 'form-error' }),
    skapa('button', 'item-submit', { type: 'submit', textContent: 'Spara' }),
    skapa('button', 'item-cancel', { type: 'button', textContent: 'Avbryt' })
  );
  formCard.append(skapa('h3', 'item-form-title'), form);
  monthView.append(formCard);

  for (const [typ, knapptext] of Object.entries(SEKTIONER)) {
    const sektion = skapa('section', `section-${typ}`, { className: 'card type-section' });
    sektion.append(
      skapa('button', `add-${typ}`, { type: 'button', className: 'add', textContent: knapptext }),
      skapa('div', `cards-${typ}`, { className: 'section-cards' }),
      skapa('p', `empty-${typ}`, { className: 'empty-state' })
    );
    monthView.append(sektion);
  }

  // Raderna i varje kort i varje sektion vars typ har slaget, i CATEGORY_TYPES-ordning.
  const poster = (slag) => CATEGORY_TYPES
    .filter((typ) => KIND_BY_CATEGORY_TYPE[typ] === slag)
    .flatMap((typ) => registry.get(`cards-${typ}`).children)
    .flatMap((kort) => kort.children.filter((barn) => barn.className === 'item-list'))
    .flatMap((lista) => lista.children);

  const billCard = skapa('section', 'bill-card', { className: 'card' });
  billCard.append(
    skapa('button', 'add-bill', { type: 'button', className: 'add', textContent: '+ Ny räkning' }),
    skapa('ul', 'bill-list', { className: 'item-list' }),
    skapa('p', 'bill-empty', { className: 'empty-state' })
  );
  monthView.append(billCard);

  const budgetCard = skapa('section', 'budget-card', { className: 'card' });
  const budgetForm = new FakeForm('budget-form');
  budgetForm.hidden = true;
  registry.set('budget-form', budgetForm);
  const budgetCategory = skapa('select', 'budget-category');
  const budgetAmount = skapa('input', 'budget-amount');
  budgetForm.registrera('category', budgetCategory);
  budgetForm.registrera('amountSek', budgetAmount);
  budgetForm.append(
    budgetCategory,
    budgetAmount,
    skapa('p', 'budget-form-error', { className: 'form-error' }),
    skapa('button', 'budget-submit', { type: 'submit', textContent: 'Spara' }),
    skapa('button', 'budget-cancel', { type: 'button', textContent: 'Avbryt' })
  );
  budgetCard.append(
    skapa('button', 'add-budget', { type: 'button', className: 'add', textContent: '+ Nytt budgettak' }),
    budgetForm,
    skapa('ul', 'budget-list', { className: 'item-list' }),
    skapa('p', 'budget-empty', { className: 'empty-state' })
  );
  monthView.append(budgetCard);

  const goalCard = skapa('section', 'goal-card', { className: 'card', hidden: true });
  const goalForm = new FakeForm('goal-form');
  goalForm.hidden = true;
  registry.set('goal-form', goalForm);
  const goalFalt = Object.freeze([
    { name: 'name', id: 'goal-name', tagName: 'input' },
    { name: 'targetSek', id: 'goal-target', tagName: 'input' },
    { name: 'targetDate', id: 'goal-target-date', tagName: 'input' }
  ]);
  for (const { name, id, tagName } of goalFalt) {
    const falt = skapa(tagName, id);
    goalForm.append(falt);
    goalForm.registrera(name, falt);
  }
  goalForm.append(
    skapa('p', 'goal-form-error', { className: 'form-error' }),
    skapa('button', 'goal-submit', { type: 'submit', textContent: 'Spara' }),
    skapa('button', 'goal-cancel', { type: 'button', textContent: 'Avbryt' })
  );
  const depositForm = new FakeForm('deposit-form');
  depositForm.hidden = true;
  registry.set('deposit-form', depositForm);
  depositForm.append(skapa('h4', 'deposit-form-title'));
  const depositFalt = Object.freeze([
    { name: 'amountSek', id: 'deposit-amount', tagName: 'input' },
    { name: 'madeOn', id: 'deposit-date', tagName: 'input' }
  ]);
  for (const { name, id, tagName } of depositFalt) {
    const falt = skapa(tagName, id);
    depositForm.append(falt);
    depositForm.registrera(name, falt);
  }
  depositForm.append(
    skapa('p', 'deposit-form-error', { className: 'form-error' }),
    skapa('button', 'deposit-submit', { type: 'submit', textContent: 'Spara' }),
    skapa('button', 'deposit-cancel', { type: 'button', textContent: 'Avbryt' })
  );
  goalCard.append(
    skapa('button', 'add-goal', { type: 'button', className: 'add', textContent: '+ Nytt sparmål' }),
    goalForm,
    depositForm,
    skapa('ul', 'goal-list', { className: 'item-list' }),
    skapa('p', 'goal-empty', { className: 'empty-state' })
  );
  monthView.append(goalCard);

  const reportCard = skapa('section', 'report-card', { className: 'card', hidden: true });
  for (const count of [3, 6, 12]) {
    const knappen = skapa('button', `report-period-${count}`, { type: 'button', className: 'secondary', textContent: `${count} mån` });
    knappen.setAttribute('aria-pressed', 'false');
    reportCard.append(knappen);
  }
  reportCard.append(
    skapa('div', 'report-chart', { className: 'chart' }),
    skapa('p', 'report-chart-empty', { className: 'empty-state' }),
    skapa('p', 'report-average-note', { className: 'lead' }),
    skapa('tbody', 'report-rows'),
    skapa('p', 'report-empty', { className: 'empty-state' }),
    skapa('button', 'report-download', { type: 'button', className: 'secondary', textContent: 'Hämta som CSV' })
  );
  monthView.append(reportCard);
  monthView.append(skapa('p', 'report-error', { className: 'form-error' }));

  monthView.append(
    // Ringen med utgifterna per kategori (del 13, spec delsteg 5, paket 27).
    skapa('div', 'ring-chart', { className: 'ring' }),
    skapa('p', 'ring-hint', { className: 'ring-hint' }),
    skapa('ul', 'ring-legend', { className: 'ring-legend' }),
    skapa('table', 'ring-table', { hidden: true }),
    skapa('tbody', 'ring-rows'),
    skapa('p', 'ring-empty', { className: 'empty-state' }),
    skapa('div', 'chart', { className: 'chart' }),
    skapa('p', 'chart-empty', { className: 'empty-state' }),
    // De senaste sex månaderna (del 13, spec delsteg 5, paket 28).
    skapa('p', 'trend-key', { className: 'trend-key-row', hidden: true }),
    skapa('div', 'trend-chart', { className: 'chart' }),
    skapa('table', 'trend-table', { hidden: true }),
    skapa('tbody', 'trend-rows'),
    skapa('div', 'trend-summary', { hidden: true }),
    skapa('span', 'trend-average-income', { className: 'summary-amount' }),
    skapa('span', 'trend-average-expense', { className: 'summary-amount' }),
    skapa('span', 'trend-highest', { className: 'summary-amount' }),
    skapa('p', 'trend-note', { className: 'trend-note' }),
    skapa('p', 'trend-empty', { className: 'empty-state' }),
    skapa('p', 'month-error', { className: 'form-error' }),
    skapa('p', 'categories-error', { className: 'form-error' })
  );

  monthView.append(skapa('button', 'show-overview', { type: 'button', className: 'secondary', textContent: 'Översikt' }));

  monthView.append(skapa('button', 'show-account', { type: 'button', className: 'secondary', textContent: 'Mitt konto' }));

  monthView.append(skapa('button', 'show-settings', { type: 'button', className: 'secondary', textContent: 'Inställningar' }));

  const overviewView = skapa('section', 'overview-view', { hidden: true });
  const overviewBills = skapa('div', 'overview-bills', { className: 'card overview-bills', hidden: true });
  overviewBills.setAttribute('role', 'status');
  overviewBills.append(skapa('p', 'overview-bills-text', { className: 'overview-bills-text' }));
  overviewView.append(
    skapa('h2', 'overview-label'),
    skapa('button', 'back-to-month', { type: 'button', textContent: 'Tillbaka till månaden' }),
    overviewBills,
    skapa('span', 'overview-saved', { className: 'summary-amount' }),
    skapa('span', 'overview-average', { className: 'summary-amount' }),
    skapa('span', 'overview-average-note', { className: 'summary-state' }),
    skapa('span', 'overview-best', { className: 'summary-amount' }),
    skapa('div', 'overview-flows'),
    skapa('p', 'overview-flows-key', { className: 'flow-keys', hidden: true }),
    skapa('div', 'overview-chart', { className: 'chart' }),
    skapa('div', 'overview-chart-ticks', { className: 'month-ticks' }),
    skapa('div', 'overview-table-card', { className: 'card' }),
    skapa('tbody', 'overview-rows'),
    elementsFromHtml(comparisonCardHtml(), registry)
  );

  // Vyn Mitt konto ur index.html (ARKITEKTUR.md, "Etapp 1", "Mitt konto").
  const accountView = elementsFromHtml(accountViewHtml(), registry);
  const importView = elementsFromHtml(importViewHtml(), registry);

  // Vyn Inställningar med kortet Kategorier (del 13, paket 8).
  const settingsView = skapa('section', 'settings-view', { hidden: true });
  const dialog = skapa('div', 'category-dialog', { className: 'card', hidden: true });
  const targetField = skapa('div', 'category-dialog-target-field', { className: 'field', hidden: true });
  targetField.append(skapa('select', 'category-dialog-target'));
  const fel = skapa('p', 'error-target', { className: 'field-error' });
  fel.setAttribute('role', 'alert');
  dialog.append(
    skapa('p', 'category-dialog-text'),
    targetField,
    fel,
    skapa('button', 'category-dialog-confirm', { type: 'button', className: 'danger' }),
    skapa('button', 'category-dialog-cancel', { type: 'button', className: 'secondary', textContent: 'Avbryt' })
  );
  const kort = skapa('section', 'category-settings', { className: 'card' });
  const status = skapa('p', 'category-settings-status', { className: 'lead' });
  status.setAttribute('role', 'status');
  const installningsfel = skapa('p', 'category-settings-error', { className: 'form-error' });
  installningsfel.setAttribute('role', 'alert');
  kort.append(status, installningsfel, dialog, skapa('div', 'category-groups'));
  settingsView.append(
    skapa('h2', 'settings-title', { textContent: 'Inställningar' }),
    skapa('button', 'back-from-settings', { type: 'button', textContent: 'Tillbaka till månaden' }),
    kort
  );

  monthView.append(skapa('button', 'show-calc', { type: 'button', className: 'secondary', textContent: 'Räkna' }));
  const calcView = elementsFromHtml(calcViewHtml(), registry);

  monthView.append(skapa('button', 'show-calendar', { type: 'button', className: 'secondary', textContent: 'Kalender' }));
  const calendarView = elementsFromHtml(calendarViewHtml(), registry);
  monthView.append(skapa('button', 'show-contracts', { type: 'button', className: 'secondary', textContent: 'Avtal' }));
  const contractsView = elementsFromHtml(contractsViewHtml(), registry);
  monthView.append(skapa('button', 'show-partner', { type: 'button', className: 'secondary', textContent: 'Partner' }));
  const partnerView = elementsFromHtml(partnerViewHtml(), registry);

  const klick = [];

  // Sidan: elementet med fokus tappar det till body när det döljs, stängs av eller tas bort.
  const body = new FakeElement('body');
  body.arSidan = true;
  body.fokus = body;
  // Frågan ur länken i ett mejl, överst på sidan ("Etapp 5.7").
  const unsubscribeCard = elementsFromHtml(unsubscribeCardHtml(), registry);
  body.append(unsubscribeCard, loginView, monthView, partnerView, overviewView, accountView, importView, calcView, calendarView, contractsView, settingsView);

  const document = {
    body,
    get activeElement() {
      if (body.fokus !== body && !body.fokus.kanHaFokus()) {
        body.fokus = body;
      }
      return body.fokus;
    },
    querySelector(selector) {
      assert.equal(selector.startsWith('#'), true, `DOM-attrappen stöder inte selektorn ${selector}`);
      return registry.get(selector.slice(1)) ?? null;
    },
    createElement(tagName) {
      const element = new FakeElement(tagName, '');
      if (tagName === 'a') {
        element.href = '';
        element.download = '';
        element.click = () => {
          klick.push({ href: element.href, download: element.download });
        };
      }
      return element;
    },
    createElementNS(namespace, tagName) {
      const element = new FakeElement(tagName, '');
      element.namespace = namespace;
      return element;
    }
  };

  return {
    document,
    window: new FakeElement('window'),
    klick,
    form,
    loginView,
    monthView,
    overviewView,
    settingsView,
    calcView,
    ids: [...registry.keys()].sort(),
    falt: (id) => registry.get(id),
    faltfel: (field) => registry.get(`error-${field}`).textContent,
    rader: (id) => registry.get(id).children,
    poster,
    text: (element) => element.textContent
  };
}

export async function idsFranIndexHtml() {
  const html = await fs.readFile(INDEX_PATH, 'utf8');
  return [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]).sort();
}

// Vägen app.js hämtar kontots kategorier från (del 13, paket 5), och svaret ett
// nytt konto får: standardlistan.
export const KATEGORIVAG = '/api/kategorier';
// Svaret har från paket 8 också usage, en nyckel per kategori utan poster och tak.
export const KATEGORIER_200 = Object.freeze({
  status: 200,
  json: {
    categories: resolveCategories([], []),
    usage: Object.fromEntries(resolveCategories([], []).map((category) => [category.key, { posts: 0, budgetMonths: [] }]))
  }
});

// Anropen till KATEGORIVAG besvaras av kategorier(anropet, index) och sparas i
// kategorianrop, inte i anrop. Testerna före paket 5 räknar och numrerar sina
// anrop i anrop, och kategorihämtningen före månaden skulle annars flytta varje
// index; testerna för kategorierna läser kategorianrop.
// Vägarna för engångsnotiserna (del 13, paket 6) och svaret ett konto utan
// notiser får. Som för kategorierna sparas anropen i notisanrop och inte i
// anrop, så att testerna före paket 6 behåller sina index.
export const NOTISVAG = '/api/notiser';
export const NOTISER_TOMMA = Object.freeze({ status: 200, json: { notices: [] } });

// Partnerns vägar ("Etapp 6.6a") på samma sätt, med ett konto utan partner som förval.
const PARTNERVAG = '/api/partner';
export const PARTNER_TOM = Object.freeze({ status: 200, json: { partner: null, invite: null } });

// Recensionernas vägar på samma sätt, med ett konto utan recension som förval.
const RECENSIONSVAG = '/api/recension';
const RECENSIONSLISTA = '/api/recensioner';
const RECENSION_TOM = Object.freeze({ status: 200, json: { review: null } });

export function createFetch(plan, { kategorier = () => KATEGORIER_200, notiser = () => NOTISER_TOMMA, partner = () => PARTNER_TOM, recension = () => RECENSION_TOM } = {}) {
  const anrop = [];
  const kategorianrop = [];
  const notisanrop = [];
  const partneranrop = [];
  const recensionsanrop = [];

  const svarsobjekt = (svar) => ({
    status: svar.status,
    json: async () => {
      if (svar.json === undefined) {
        throw new SyntaxError('Unexpected token in JSON');
      }
      return svar.json;
    },
    blob: async () => {
      if (!(svar.blob instanceof Blob)) {
        throw new TypeError('svaret har ingen Blob');
      }
      return svar.blob;
    }
  });

  const fetchAttrapp = (url, init = {}) => {
    const post = {
      url,
      method: init.method ?? 'GET',
      body: init.body,
      headers: init.headers ?? {},
      svara: null,
      kasta: null
    };
    const kategori = post.method === 'GET' && url === KATEGORIVAG;
    const notis = url === NOTISVAG || url.startsWith(`${NOTISVAG}/`);
    const arPartner = url === PARTNERVAG || url.startsWith(`${PARTNERVAG}/`);
    const arRecension = url === RECENSIONSVAG || url === RECENSIONSLISTA || url.startsWith(`${RECENSIONSLISTA}/`);
    const lista = kategori ? kategorianrop : notis ? notisanrop : arPartner ? partneranrop : arRecension ? recensionsanrop : anrop;
    lista.push(post);

    let svar;
    if (kategori) {
      svar = kategorier(post, lista.length - 1);
    } else if (notis) {
      svar = notiser(post, lista.length - 1);
    } else if (arPartner) {
      svar = partner(post, lista.length - 1);
    } else if (arRecension) {
      svar = recension(post, lista.length - 1);
    } else {
      svar = plan(post, lista.length - 1);
    }
    if (svar === null) {
      return new Promise((resolve, reject) => {
        post.svara = (senare) => resolve(svarsobjekt(senare));
        post.kasta = reject;
      });
    }
    if (svar instanceof Error) {
      return Promise.reject(svar);
    }
    return Promise.resolve(svarsobjekt(svar));
  };

  return { fetch: fetchAttrapp, anrop, kategorianrop, notisanrop, partneranrop, recensionsanrop };
}

// Den öppnande taggen som HTML, för de element app.js och ikoner.js bygger: typ,
// klass, övriga attribut i den ordning de sattes, och hidden (del 13, paket 6).
export function oppningstagg(element) {
  const delar = [element.tagName];
  if (element.type !== '') {
    delar.push(`type="${element.type}"`);
  }
  if (element.className !== '') {
    delar.push(`class="${element.className}"`);
  }
  for (const [name, value] of element.attributes) {
    delar.push(`${name}="${value}"`);
  }
  if (element.hidden) {
    delar.push('hidden');
  }
  return `<${delar.join(' ')}>`;
}

// Ett varv i händelseslingan, utan fördröjning (ARKITEKTUR.md del 13, spec
// delsteg 1, "Ohanterade avvisningar i (KG7)"): Node rapporterar en ohanterad
// avvisning först när mikrotaskerna har tagit slut, och node:test lägger den då
// på det deltest som fortfarande kör.
export function ettMakrovarv() {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function flush(varv = 50) {
  for (let i = 0; i < varv; i += 1) {
    await Promise.resolve();
  }
}

// En tom sessionStorage per laddning. sparat är innehållet, som testet kan läsa och
// ändra som en senare sida i samma flik skulle göra.
export function createSessionStorage(sparat = {}) {
  const varden = new Map(Object.entries(sparat));
  return {
    varden,
    getItem: (key) => (varden.has(key) ? varden.get(key) : null),
    setItem: (key, value) => { varden.set(key, String(value)); },
    removeItem: (key) => { varden.delete(key); }
  };
}

// En modul per laddning, som en egen fil: en modul går inte att ladda ur, och med koden i
// adressen (data:) fick app.test.js slut på minne.
let moduleDir = null;

function moduleFile(source) {
  if (moduleDir === null) {
    moduleDir = mkdtempSync(path.join(os.tmpdir(), 'hemochekonomi-moduler-'));
    process.once('exit', () => rmSync(moduleDir, { recursive: true, force: true }));
  }
  const file = path.join(moduleDir, `${randomUUID()}.mjs`);
  writeFileSync(file, source);
  return pathToFileURL(file).href;
}

// rakna.js som en egen modul med /core/ ompekat, också för en sida utan app.js.
export async function raknaUrl() {
  return moduleUrl(RAKNA_PATH);
}

// konsumenttal är en annan adress för talen i consumer-costs.js, så att ett test ser när de laddas.
async function moduleUrl(modulePath, konsumenttal = null) {
  let kalla = await fs.readFile(modulePath, 'utf8');
  if (konsumenttal !== null) {
    assert.equal(kalla.split("import('/core/consumer-costs.js')").length, 2);
    kalla = kalla.replace("'/core/consumer-costs.js'", `'${konsumenttal}'`);
  }
  const medCore = kalla.replaceAll(CORE_SPECIFIER, `'${CORE_DIR}`);
  assert.notEqual(medCore, kalla, `${modulePath} importerar inget under ${CORE_SPECIFIER}…`);
  const kod = `${medCore}\n// ${randomUUID()}\n`;
  return moduleFile(kod);
}

// rakneregler.js importerar rakna.js, som ska vara samma instans som sidans.
async function rakneReglerUrl(rakna) {
  const kod = (await fs.readFile(`${WEB_PATH}rakneregler.js`, 'utf8'))
    .replaceAll(CORE_SPECIFIER, `'${CORE_DIR}`)
    .replace(RAKNA_SPECIFIER, `'${rakna}'`);
  return moduleFile(kod);
}

export async function loadApp(t, { document, window = new FakeElement('window'), fetch, idag, createObjectURL = forvaldCreateObjectURL, search = '', hash = '', sessionStorage = createSessionStorage(), visaJamforelse = false, konsumenttal = null }) {
  if (appLaddad) {
    throw new Error(
      'loadApp har redan en levande instans av src/web/app.js: ett andra anrop ger två instanser som delar globalThis och laddarens dag. Ett underordnat test har en egen testkontext men samma process.'
    );
  }
  if (raknareLaddad) {
    throw new Error('loadApp: en instans av src/web/raknare.js lever redan och delar globalThis och laddarens dag.');
  }

  if (artikelLaddad) {
    throw new Error('loadApp: en instans av src/web/artikel.js lever redan och delar globalThis och laddarens dag.');
  }

  let kalla = await fs.readFile(APP_PATH, 'utf8');
  if (visaJamforelse) {
    // Som när COMPARISON_VISIBLE är true.
    assert.equal(kalla.split('visible: COMPARISON_VISIBLE').length, 2);
    kalla = kalla.replace('visible: COMPARISON_VISIBLE', 'visible: true');
  }
  const antal = kalla.split(CORE_SPECIFIER).length - 1;
  assert.notEqual(
    antal,
    0,
    `src/web/app.js importerar inte längre något under ${CORE_SPECIFIER}… — ompekningen träffar ingenting`
  );

  const medCore = kalla.replaceAll(CORE_SPECIFIER, `'${CORE_DIR}`);
  const antalDagar = medCore.split(CORE_DAY_SPECIFIER).length - 1;
  assert.equal(
    antalDagar,
    1,
    `src/web/app.js ska importera dagens datum från /core/dates.js på exakt ett ställe, hittade ${antalDagar}`
  );

  const antalIkoner = medCore.split(ICONS_SPECIFIER).length - 1;
  assert.equal(antalIkoner, 1, `src/web/app.js ska importera ${ICONS_SPECIFIER} på exakt ett ställe, hittade ${antalIkoner}`);
  const medIkoner = medCore.replaceAll(ICONS_SPECIFIER, ICONS_FILE_SPECIFIER);

  const antalRakna = medIkoner.split(RAKNA_SPECIFIER).length - 1;
  assert.equal(antalRakna, 1, `src/web/app.js ska importera ${RAKNA_SPECIFIER} på exakt ett ställe, hittade ${antalRakna}`);
  let medRakna = medIkoner.replace(RAKNA_SPECIFIER, `'${await raknaUrl()}'`);
  for (const name of VIEW_MODULES) {
    const parts = medRakna.split(`'/${name}.js'`);
    assert.equal(parts.length, 2, `src/web/app.js ska importera /${name}.js på exakt ett ställe`);
    medRakna = parts.join(`'${await moduleUrl(fileURLToPath(new URL(`../../src/web/${name}.js`, import.meta.url)), name === 'jamforelse' ? konsumenttal : null)}'`);
  }

  const omskriven = `${medRakna.replaceAll(CORE_DAY_SPECIFIER, FROZEN_DAY_SPECIFIER)}\n// ${randomUUID()}\n`;

  const tidigareDocument = globalThis.document;
  const tidigareFetch = globalThis.fetch;
  const tidigareWindow = globalThis.window;
  const tidigareCreateObjectURL = URL.createObjectURL;
  const tidigareLocation = globalThis.location;
  const tidigareHistory = globalThis.history;
  const tidigareSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const aterstallDag = snapshotFrozenDay();
  t.after(() => {
    appLaddad = false;
    document.body?.slapp();
    globalThis.document = tidigareDocument;
    globalThis.fetch = tidigareFetch;
    globalThis.window = tidigareWindow;
    URL.createObjectURL = tidigareCreateObjectURL;
    globalThis.location = tidigareLocation;
    globalThis.history = tidigareHistory;
    if (tidigareSessionStorage === undefined) {
      delete globalThis.sessionStorage;
    } else {
      Object.defineProperty(globalThis, 'sessionStorage', tidigareSessionStorage);
    }
    aterstallDag();
  });
  appLaddad = true;
  globalThis.document = document;
  globalThis.fetch = fetch;
  globalThis.window = window;
  URL.createObjectURL = createObjectURL;
  const historik = [];
  globalThis.location = { search, hash };
  globalThis.history = {
    replaceState: (state, title, url) => {
      historik.push(url);
      const next = new URL(url, 'http://attrapp');
      Object.assign(globalThis.location, { search: next.search, hash: next.hash });
    }
  };
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true, writable: true });
  setFrozenDay(idag);

  const url = moduleFile(omskriven);
  const modul = await import(url);
  return { modul, bytDag: setFrozenDay, historik };
}

// Elementen i en bit HTML, byggda ur filen, så att tagg, klass, typ, attribut och text
// alltid är filens. Varje id registreras, och varje fält i sitt formulär. Svarar med
// det första elementet.
// Taggar utan sluttagg. En tagg som slutar med /> har inte heller någon.
const TOMMA_TAGGAR = Object.freeze(['img', 'input']);

function elementsFromHtml(html, registry) {
  const rot = new FakeElement('body');
  const oppna = [rot];
  let form = null;

  for (const [, slut, tagName, attribut, text] of html.matchAll(/<(\/?)([a-z0-9]+)\b([^>]*)>([^<]*)/g)) {
    if (slut === '/') {
      oppna.pop();
      continue;
    }
    const element = tagName === 'form' ? new FakeForm('') : new FakeElement(tagName);
    for (const [, name, value = ''] of attribut.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) {
      if (name === 'id') {
        element.id = value;
      } else if (name === 'class') {
        element.className = value;
      } else if (name === 'type') {
        element.type = value;
      } else if (name === 'hidden') {
        element.hidden = true;
      } else if (name === 'disabled') {
        element.disabled = true;
      } else {
        element.setAttribute(name, value);
      }
    }
    element.textContent = text.trim();
    oppna.at(-1).append(element);
    if (element.id !== '' && !registry.has(element.id)) {
      registry.set(element.id, element);
    }
    if (tagName === 'form') {
      form = element;
    }
    if ((tagName === 'input' || tagName === 'select') && oppna.includes(form)) {
      form.registrera(element.getAttribute('name'), element);
    }
    if (tagName === 'option') {
      // Som i webbläsaren har väljaren sitt första alternativ från början.
      element.value = element.getAttribute('value');
      const select = oppna.at(-1);
      select.value = select.children.length === 1 ? element.value : select.value;
    }
    if (!TOMMA_TAGGAR.includes(tagName) && !attribut.endsWith('/')) {
      oppna.push(element);
    }
  }
  return rot.children[0];
}

// Vyn Mitt konto ur index.html.
export function accountViewHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8').replaceAll('\r\n', '\n');
  return html.slice(html.indexOf('<section id="account-view"'), html.indexOf('<section id="import-view"'));
}

// Kortet med Konsumentverkets beräkningar ur index.html ("Etapp 6.5").
export function comparisonCardHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  const start = html.indexOf('<section class="card" id="comparison-card"');
  return html.slice(start, html.indexOf('</section>', start) + '</section>'.length);
}

// Vyn Kontoutdrag ur index.html ("Etapp 6.4: hämta in ett kontoutdrag").
export function importViewHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  return html.slice(html.indexOf('<section id="import-view"'), html.indexOf('<section id="calc-view"'));
}

// Kortet för länken som stänger av mejlen, ur index.html.
export function unsubscribeCardHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  return html.slice(html.indexOf('<section class="card" id="unsubscribe-card"'), html.indexOf('<section class="card" id="login-view"'));
}

// Vyn Räkna ur index.html (ARKITEKTUR.md del 16 A).
export function calcViewHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  return html.slice(html.indexOf('<section id="calc-view"'), html.indexOf('<section id="calendar-view"'));
}

// Vyn Partner ur index.html ("Etapp 6.6a").
export function partnerViewHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  return html.slice(html.indexOf('<section id="partner-view"'), html.indexOf('<section id="overview-view"'));
}

// Vyn Avtal ur index.html ("Etapp 5: mål, avtal och kalender").
export function contractsViewHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  return html.slice(html.indexOf('<section id="contracts-view"'), html.indexOf('<section id="settings-view"'));
}

// Vyn Kalender ur index.html.
export function calendarViewHtml() {
  const html = readFileSync(INDEX_PATH, 'utf8');
  return html.slice(html.indexOf('<section id="calendar-view"'), html.indexOf('<section id="contracts-view"'));
}

// Elementen i <main> på /raknare (ARKITEKTUR.md del 13, spec delsteg 6). De byggs
// ur raknare.html, så att tagg, klass, typ, attribut och text alltid är filens.
export function createRaknareDom() {
  return createMainDom(readFileSync(RAKNARE_HTML_PATH, 'utf8'));
}

// Elementen i <main> på en renderad artikelsida (ARKITEKTUR.md del 16 B).
export function createArtikelDom(html) {
  return createMainDom(html);
}

function createMainDom(html) {
  const main = html.slice(html.indexOf('<main '), html.indexOf('</main>'));
  const registry = new Map();
  elementsFromHtml(main, registry);

  const document = {
    querySelector(selector) {
      assert.equal(selector.startsWith('#'), true, `DOM-attrappen stöder inte selektorn ${selector}`);
      return registry.get(selector.slice(1)) ?? null;
    },
    createElement: (tagName) => new FakeElement(tagName),
    createElementNS(namespace, tagName) {
      const element = new FakeElement(tagName);
      element.namespace = namespace;
      return element;
    }
  };

  return { document, window: new FakeElement('window'), ids: [...registry.keys()], falt: (id) => registry.get(id) };
}

function oväntadOmladdning() {
  throw new Error('raknare.js laddade om sidan');
}

export async function loadRaknare(t, { document, window, fetch, idag, reload = oväntadOmladdning }) {
  if (raknareLaddad) {
    throw new Error('loadRaknare: en instans av src/web/raknare.js lever redan och delar globalThis och laddarens dag.');
  }
  if (appLaddad) {
    throw new Error('loadRaknare: en instans av src/web/app.js lever redan och delar globalThis och laddarens dag.');
  }

  if (artikelLaddad) {
    throw new Error('loadRaknare: en instans av src/web/artikel.js lever redan och delar globalThis och laddarens dag.');
  }

  const kalla = await fs.readFile(RAKNARE_PATH, 'utf8');
  const medCore = kalla.replaceAll(CORE_SPECIFIER, `'${CORE_DIR}`);
  assert.notEqual(medCore, kalla, `src/web/raknare.js importerar inget under ${CORE_SPECIFIER}…`);
  assert.equal(
    medCore.split(CORE_DAY_SPECIFIER).length - 1,
    1,
    'src/web/raknare.js ska importera /core/dates.js på exakt ett ställe'
  );

  const tidigareDocument = globalThis.document;
  const tidigareWindow = globalThis.window;
  const tidigareFetch = globalThis.fetch;
  const tidigareLocation = globalThis.location;
  const aterstallDag = snapshotFrozenDay();
  t.after(() => {
    raknareLaddad = false;
    globalThis.location = tidigareLocation;
    globalThis.document = tidigareDocument;
    globalThis.window = tidigareWindow;
    globalThis.fetch = tidigareFetch;
    aterstallDag();
  });
  raknareLaddad = true;
  globalThis.document = document;
  globalThis.window = window;
  globalThis.fetch = fetch;
  globalThis.location = { reload };
  setFrozenDay(idag);

  const kod = `${medCore.replace(CORE_DAY_SPECIFIER, FROZEN_DAY_SPECIFIER)}\n// ${randomUUID()}\n`;
  return import(moduleFile(kod));
}

// Nyhetsbrevet (ARKITEKTUR.md, "Etapp 8, paket 8.5"). Skriptet importerar inget. location
// och history finns inte i Node, och Object.assign räcker för att ta bort dem efteråt.
export async function loadNyhetsbrev(t, { document, location, history, fetch, window }) {
  const tidigare = { window: globalThis.window, document: globalThis.document, location: globalThis.location, history: globalThis.history, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, tidigare));
  Object.assign(globalThis, { document, location, history, fetch, window });
  const kod = `${await fs.readFile(`${WEB_PATH}nyhetsbrev.js`, 'utf8')}\n// ${randomUUID()}\n`;
  return import(moduleFile(kod));
}

// Startar artikel.js, eller raknesida.js på en av räknarnas sidor.
export async function loadArtikel(t, { document, window, fetch, idag, fil = 'artikel.js' }) {
  if (artikelLaddad || appLaddad || raknareLaddad) {
    throw new Error('loadArtikel: en instans av artikel.js, app.js eller raknare.js lever redan och delar globalThis och laddarens dag.');
  }

  const medCore = (await fs.readFile(`${WEB_PATH}${fil}`, 'utf8')).replaceAll(CORE_SPECIFIER, `'${CORE_DIR}`);
  for (const [vad, specifier] of [['/core/dates.js', CORE_DAY_SPECIFIER], ['/rakna.js', RAKNA_SPECIFIER]]) {
    assert.equal(medCore.split(specifier).length - 1, 1, `src/web/${fil} ska importera ${vad} på exakt ett ställe`);
  }

  const tidigare = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  const aterstallDag = snapshotFrozenDay();
  t.after(() => {
    artikelLaddad = false;
    Object.assign(globalThis, tidigare);
    aterstallDag();
  });
  artikelLaddad = true;
  Object.assign(globalThis, { document, window, fetch });
  setFrozenDay(idag);

  const rakna = await raknaUrl();
  const medFiler = medCore
    .replace(CORE_DAY_SPECIFIER, FROZEN_DAY_SPECIFIER)
    .replace(RAKNA_SPECIFIER, `'${rakna}'`)
    .replace(REGLER_SPECIFIER, `'${await rakneReglerUrl(rakna)}'`);
  const kod = `${medFiler}\n// ${randomUUID()}\n`;
  return import(moduleFile(kod));
}
