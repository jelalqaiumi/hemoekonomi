import { CATEGORY_TYPES, CATEGORY_TYPE_LABELS, KIND_BY_CATEGORY_TYPE } from '/core/category.js';
import { compareMonths, monthLabel, monthOfIsoDate } from '/core/dates.js';
import { validateMonthItemDraft } from '/core/item.js';
import { formatSek, oreToSek } from '/core/money.js';
import {
  STATEMENT_MAX_BYTES,
  STATEMENT_MESSAGES,
  dataRows,
  decodeStatement,
  fitsStatement,
  guessColumns,
  isMostlyIncome,
  markDuplicates,
  parseCsv,
  statementRows,
  suggestCategory
} from '/core/statement.js';

// Vyn Kontoutdrag (ARKITEKTUR.md, "Etapp 6.4: hämta in ett kontoutdrag"). Filen läses
// här och skickas aldrig. Det enda som skickas är raderna användaren har kryssat i, när
// hon klickar på Spara. Allt ur filen skrivs med textContent eller value, aldrig som HTML.

const COLUMN_FIELDS = Object.freeze({ date: 'import-date', text: 'import-text', amount: 'import-amount', amountIn: 'import-amount-in' });
const PREVIEW_ROWS = 3;
const MAX_COLUMNS = 50;
const MAX_CELL_TEXT = 40;
const MAX_SHOWN_ERRORS = 50;
const MAX_SAVED = 200;
const COLUMNS_TEXT = 'Välj en egen kolumn för datum, text och belopp.';
const NO_HEADER_TEXT = 'Vi hittade inga rubriker i filen. Välj kolumnerna själv och jämför med exemplen.';
const MANY_AMOUNTS_TEXT = 'Filen har flera kolumner med belopp. Välj den som är i kronor.';
const NO_ROWS_TEXT = 'Ingen rad gick att läsa. Kontrollera att rätt kolumner är valda.';
const NO_CATEGORY_TEXT = 'Välj kategori på varje rad du vill ta med.';
const NONE_CHOSEN_TEXT = 'Kryssa i minst en rad.';
const TOO_MANY_TEXT = 'Högst 200 rader kan sparas på en gång. Kryssa ur några och spara dem efteråt.';

function element(id) {
  return document.querySelector(`#${id}`);
}

function textElement(tagName, className, text) {
  const node = document.createElement(tagName);
  node.className = className;
  node.textContent = text;
  return node;
}

function optionElement(value, text) {
  const option = textElement('option', '', text);
  option.value = value;
  return option;
}

function shortText(text) {
  const characters = [...text.slice(0, 2 * MAX_CELL_TEXT + 1)];
  return characters.length > MAX_CELL_TEXT ? `${characters.slice(0, MAX_CELL_TEXT).join('')}\u2026` : text;
}

function rowCount(count) {
  return count === 1 ? '1 rad' : `${count} rader`;
}

function savedText(count, month) {
  const place = monthLabel(month).toLowerCase();
  return count === 1 ? `En post sparades i ${place}.` : `${count} poster sparades i ${place}.`;
}

function skippedText(count) {
  return count === 0 ? '' : `Filen har flera tabeller. Bara den första lästes, ${rowCount(count)} hoppades över.`;
}

function signText(flipped) {
  return `Nästan alla belopp är plus. Är det köp, kryssa ${flipped ? 'ur' : 'i'} rutan ovan.`;
}

function headerText(line, skipped) {
  const found = `Kolumnerna är valda efter rubrikerna på rad ${line}.`;
  if (skipped === 0) {
    return found;
  }
  return `${found} ${skipped === 1 ? 'En rad' : `${skipped} rader`} ovanför tas inte med.`;
}

export function createImportView({ send, sessionExpired, epoch, generalText, saveHeaders, isSaveIdSpent, saveErrorText, categories, loadCategories, onSaved, onLateError, userStep, onSingleClick }) {
  // Ökas när filen, kolumnerna eller månaden byts och när vyn töms: ett svar från ett
  // tidigare läge skrivs inte.
  let step = 0;
  let fileRows = [];
  // Rubrikradens index i fileRows, eller null.
  let header = null;
  // Sant när nästan alla belopp är plus: då är ingen rad ikryssad från början.
  let isSignUncertain = false;
  // Månaderna i filen, var och en { rows, saveId }. Ändringarna i en lämnad månad finns kvar här.
  let months = new Map();

  const shownMonth = () => months.get(element('import-month').value) ?? null;
  const chosenRows = () => (shownMonth()?.rows ?? []).filter((row) => row.included);

  const setSaving = (value) => {
    for (const id of ['import-file', ...Object.values(COLUMN_FIELDS), 'import-flipped', 'import-continue', 'import-month', 'import-save']) {
      element(id).disabled = value;
    }
    for (const row of shownMonth()?.rows ?? []) {
      for (const field of Object.values(row.fields ?? {})) {
        field.disabled = value;
      }
    }
  };

  const updateSave = () => {
    const count = chosenRows().length;
    element('import-save').textContent = count === 1 ? 'Spara 1 post' : `Spara ${count} poster`;
    element('import-save-error').textContent = '';
  };

  const hideRows = () => {
    element('import-rows').replaceChildren();
    element('import-month-content').hidden = true;
    element('import-load-error').textContent = '';
    element('import-retry').hidden = true;
    element('import-save-error').textContent = '';
  };

  const clearMonths = () => {
    step += 1;
    months = new Map();
    element('import-month').replaceChildren();
    element('import-month').value = '';
    element('import-months').hidden = true;
    element('import-sign-note').textContent = '';
    element('import-errors').hidden = true;
    element('import-skipped').textContent = '';
    element('import-error-list').replaceChildren();
    element('import-columns-error').textContent = '';
    element('import-status').textContent = '';
    hideRows();
  };

  // De valda kolumnerna, eller null när någon saknas eller är vald två gånger.
  const chosenColumns = () => {
    const values = Object.values(COLUMN_FIELDS).map((id) => element(id).value);
    const [date, text, amount, amountIn] = values;
    const chosen = values.filter((value) => value !== '');
    if ([date, text, amount].includes('') || new Set(chosen).size !== chosen.length) {
      return null;
    }
    return { header, flipped: element('import-flipped').checked, date: Number(date), text: Number(text), amount: Number(amount), amountIn: amountIn === '' ? null : Number(amountIn) };
  };

  // Värden ur varje vald kolumn och de första raderna som de kommer att läsas, så att en
  // fel kolumn syns före Fortsätt.
  const showPreview = () => {
    const rows = dataRows(fileRows, header);
    for (const id of Object.values(COLUMN_FIELDS)) {
      const { value } = element(id);
      const examples = value === '' ? [] : rows.map(({ cells }) => (cells[Number(value)] ?? '').trim()).filter((text) => text !== '').slice(0, PREVIEW_ROWS);
      element(`${id}-example`).textContent = examples.length === 0 ? '' : `Till exempel: ${examples.map(shortText).join(' · ')}`;
    }
    const columns = chosenColumns();
    element('import-preview-content').hidden = columns === null;
    const { entries, errors } = columns === null ? { entries: [], errors: [] } : statementRows(fileRows, columns);
    const first = [...entries, ...errors].sort((a, b) => a.line - b.line).slice(0, PREVIEW_ROWS);
    element('import-preview').replaceChildren(...first.map(({ line, message, date, name, amountOre }) => {
      const item = document.createElement('li');
      item.className = 'contract-row import-row';
      if (message !== undefined) {
        item.append(textElement('span', '', `Rad ${line}: ${message}`));
      } else {
        item.append(textElement('span', 'calendar-date', date), textElement('span', 'import-name', name), textElement('span', 'item-amount', formatSek(amountOre)));
      }
      return item;
    }));
  };

  const clearFile = () => {
    clearMonths();
    fileRows = [];
    element('import-columns').hidden = true;
    for (const id of Object.values(COLUMN_FIELDS)) {
      element(id).replaceChildren();
      element(id).value = '';
    }
    showPreview();
    element('import-flipped').checked = false;
    element('import-header').textContent = '';
    element('import-file-error').textContent = '';
  };

  const clear = () => {
    clearFile();
    element('import-file').value = '';
    setSaving(false);
  };

  const showErrors = (errors, skipped) => {
    const lines = errors.slice(0, MAX_SHOWN_ERRORS).map(({ line, message }) => `Rad ${line}: ${message}`);
    if (errors.length > MAX_SHOWN_ERRORS) {
      lines.push(`Och ${errors.length - MAX_SHOWN_ERRORS} till.`);
    }
    element('import-error-list').replaceChildren(...lines.map((line) => textElement('li', '', line)));
    element('import-skipped').textContent = skippedText(skipped);
    element('import-errors').hidden = errors.length === 0 && skipped === 0;
  };

  const showColumns = () => {
    const width = Math.min(MAX_COLUMNS, fileRows.reduce((widest, { cells }) => Math.max(widest, cells.length), 0));
    const guess = guessColumns(fileRows);
    header = guess.header;
    const names = header === null ? [] : fileRows[header].cells;
    const labels = Array.from({ length: width }, (_, index) => shortText((names[index] ?? '').trim()) || `Kolumn ${index + 1}`);
    for (const [column, id] of Object.entries(COLUMN_FIELDS)) {
      element(id).replaceChildren(
        optionElement('', column === 'amountIn' ? 'Ingen' : 'Välj kolumn'),
        ...labels.map((label, index) => optionElement(String(index), label))
      );
      element(id).value = guess[column] === null || guess[column] >= width ? '' : String(guess[column]);
    }
    element('import-header').textContent = header === null
      ? NO_HEADER_TEXT
      : [headerText(fileRows[header].line, header), ...(guess.amount === null ? [MANY_AMOUNTS_TEXT] : [])].join(' ');
    showPreview();
    element('import-columns').hidden = false;
  };

  const readFile = async (file) => {
    clearFile();
    const readStep = step;
    let result = { error: STATEMENT_MESSAGES.tooLarge };
    if (file.size <= STATEMENT_MAX_BYTES) {
      try {
        result = decodeStatement(new Uint8Array(await file.arrayBuffer()));
      } catch {
        // Filen kan ha flyttats eller tagits bort sedan den valdes.
        result = { error: STATEMENT_MESSAGES.unreadable };
      }
    }
    if (readStep !== step) {
      return;
    }
    const { rows, error } = result.error === undefined ? parseCsv(result.text) : result;
    if (error !== undefined) {
      element('import-file-error').textContent = error;
      return;
    }
    fileRows = rows;
    showColumns();
  };

  const categoryField = (row) => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Kategori för rad ${row.entry.line}`);
    const fitting = categories().filter((category) => fitsStatement(category, row.entry.amountOre));
    const groups = CATEGORY_TYPES.map((type) => {
      const group = document.createElement('optgroup');
      group.label = CATEGORY_TYPE_LABELS[type];
      group.append(...fitting.filter((category) => category.type === type).map(({ key, name }) => optionElement(key, name)));
      return group;
    });
    select.append(optionElement('', 'Välj kategori'), ...groups.filter((group) => group.children.length > 0));
    select.value = row.category;
    return select;
  };

  const rowElement = (row) => {
    const { entry } = row;
    const include = document.createElement('input');
    include.type = 'checkbox';
    include.checked = row.included;
    include.setAttribute('aria-label', `Ta med rad ${entry.line}`);
    include.addEventListener('change', () => {
      row.included = include.checked;
      row.isPicked = true;
      updateSave();
    });
    const pick = document.createElement('label');
    pick.className = 'import-pick';
    pick.append(include, textElement('span', '', 'Ta med'));

    const name = document.createElement('input');
    name.type = 'text';
    name.value = row.name;
    name.setAttribute('aria-label', `Namn på rad ${entry.line}`);
    name.setAttribute('autocomplete', 'off');
    name.addEventListener('input', () => {
      row.name = name.value;
    });

    const suggestion = textElement('p', 'calendar-status', 'Förslag');
    suggestion.hidden = !row.isSuggested;
    const select = categoryField(row);
    select.addEventListener('change', () => {
      row.category = select.value;
      row.isSuggested = false;
      row.isCategoryChosen = true;
      suggestion.hidden = true;
      element('import-save-error').textContent = '';
    });

    const fields = document.createElement('div');
    fields.className = 'field import-fields';
    fields.append(name, select);
    const item = document.createElement('li');
    item.className = 'contract-row import-row';
    item.append(pick, textElement('span', 'calendar-date', entry.date), textElement('span', 'item-amount', formatSek(entry.amountOre)), fields, suggestion);
    if (row.isDuplicate) {
      item.append(textElement('p', 'calendar-status', 'Finns kanske redan'));
    }
    row.fields = { include, name, select };
    return item;
  };

  const renderRows = (items, history) => {
    const { rows } = shownMonth();
    const duplicates = markDuplicates(rows.map(({ entry }) => entry), items);
    rows.forEach((row, index) => {
      row.isDuplicate = duplicates[index];
      if (!row.isPicked) {
        row.included = !row.isDuplicate && !isSignUncertain;
      }
      if (!row.isCategoryChosen) {
        row.category = suggestCategory(row.entry, history, categories())?.category ?? '';
        row.isSuggested = row.category !== '';
      }
    });
    element('import-rows').replaceChildren(...rows.map(rowElement));
    element('import-month-content').hidden = false;
    updateSave();
  };

  const fetchJson = async (url) => {
    try {
      const response = await send(url);
      return { response, body: (await response.json()) ?? {} };
    } catch {
      return { response: null, body: {} };
    }
  };

  // Månadens poster hämtas på nytt varje gång, så att dubbletterna stämmer.
  const loadMonth = async () => {
    step += 1;
    const loadStep = step;
    const loadEpoch = epoch();
    hideRows();
    if (categories().length === 0) {
      await loadCategories();
    }
    const answers = await Promise.all([
      fetchJson(`/api/manad/${element('import-month').value}`),
      fetchJson('/api/kategoriforslag')
    ]);
    if (loadEpoch !== epoch() || loadStep !== step || answers.some(({ response }) => response !== null && sessionExpired(response))) {
      return;
    }
    const [{ body: { items } }, { body: { history } }] = answers;
    const failed = answers.find(({ response }) => response?.status !== 200);
    if (failed !== undefined || !Array.isArray(items) || !Array.isArray(history) || categories().length === 0) {
      element('import-load-error').textContent = generalText(failed?.body ?? {});
      element('import-retry').hidden = false;
      return;
    }
    renderRows(items, history);
  };

  const showMonths = () => {
    const sorted = [...months.keys()].sort((a, b) => compareMonths(b, a));
    const month = element('import-month');
    const kept = months.has(month.value) ? month.value : sorted[0];
    month.replaceChildren(...sorted.map((key) => optionElement(key, `${monthLabel(key)}, ${rowCount(months.get(key).rows.length)}`)));
    month.value = kept;
    element('import-months').hidden = false;
  };

  const continueToMonths = () => {
    clearMonths();
    const columns = chosenColumns();
    if (columns === null) {
      element('import-columns-error').textContent = COLUMNS_TEXT;
      return;
    }
    const { entries, errors, skipped } = statementRows(fileRows, columns);
    showErrors(errors, skipped);
    if (entries.length === 0) {
      element('import-columns-error').textContent = NO_ROWS_TEXT;
      return;
    }
    isSignUncertain = isMostlyIncome(entries);
    element('import-sign-note').textContent = isSignUncertain ? signText(columns.flipped) : '';
    for (const entry of entries) {
      const key = monthOfIsoDate(entry.date);
      const month = months.get(key) ?? { rows: [], saveId: null };
      month.rows.push({ entry, name: entry.name, category: '', included: false, isPicked: false, isCategoryChosen: false, isSuggested: false, isDuplicate: false, fields: null });
      months.set(key, month);
    }
    showMonths();
    void loadMonth();
    element('import-month').focus();
  };

  const draftOf = ({ entry, name, category }) => ({
    kind: KIND_BY_CATEGORY_TYPE[categories().find(({ key }) => key === category).type],
    name,
    amountSek: oreToSek(Math.abs(entry.amountOre)),
    category,
    occurredOn: entry.date
  });

  // Raderna som går att skicka, eller null när ett fel visas i stället.
  const checkedDrafts = (rows) => {
    const fail = (message, field) => {
      element('import-save-error').textContent = message;
      field?.focus();
      return null;
    };
    if (rows.length === 0) {
      return fail(NONE_CHOSEN_TEXT);
    }
    if (rows.length > MAX_SAVED) {
      return fail(TOO_MANY_TEXT);
    }
    const uncategorized = rows.find(({ category }) => category === '');
    if (uncategorized !== undefined) {
      return fail(NO_CATEGORY_TEXT, uncategorized.fields.select);
    }
    const drafts = rows.map(draftOf);
    for (const [index, draft] of drafts.entries()) {
      const result = validateMonthItemDraft(draft, categories());
      if (!result.ok) {
        return fail(`Rad ${rows[index].entry.line}: ${result.errors[0].message}`, rows[index].fields.name);
      }
    }
    return drafts;
  };

  const save = async () => {
    element('import-status').textContent = '';
    element('import-save-error').textContent = '';
    const key = element('import-month').value;
    const month = shownMonth();
    const rows = chosenRows();
    const items = checkedDrafts(rows);
    if (items === null) {
      return;
    }
    // Id:t behålls tills det är känt om raderna sparades, så att de inte sparas två gånger.
    month.saveId ??= crypto.randomUUID();
    const saveStep = step;
    const saveEpoch = epoch();
    const sentStep = userStep();
    setSaving(true);
    let response = null;
    let body = {};
    try {
      response = await send(`/api/manad/${key}/import`, { method: 'POST', headers: saveHeaders(month.saveId), body: JSON.stringify({ items }) });
      body = (await response.json()) ?? {};
    } catch {
      // Ett avvisat anrop och en kropp som inte är JSON ger den allmänna texten nedan.
    }
    if (saveEpoch !== epoch()) {
      return;
    }
    const isSaved = response?.status === 201;
    if (isSaved) {
      onSaved();
    }
    if (saveStep === step) {
      setSaving(false);
    }
    if (response !== null && sessionExpired(response)) {
      return;
    }
    if (saveStep !== step) {
      // Vyn är lämnad: felet visas i månaden, med vad det gäller.
      if (!isSaved) {
        onLateError(saveErrorText(`Kontoutdraget för ${monthLabel(key).toLowerCase()}`, response, body));
      }
      return;
    }
    if (!isSaved) {
      if (response !== null && isSaveIdSpent(response)) {
        // Ett tidigare försök är sparat: posterna hämtas igen, så att raderna märks.
        month.saveId = null;
        for (const row of month.rows) {
          row.isPicked = false;
        }
        onSaved();
        await loadMonth();
        if (saveEpoch === epoch() && shownMonth() === month) {
          element('import-save-error').textContent = generalText(body);
        }
        return;
      }
      element('import-save-error').textContent = generalText(body);
      return;
    }
    month.saveId = null;
    month.rows = month.rows.filter((row) => !rows.includes(row));
    if (month.rows.length === 0) {
      months.delete(key);
    }
    element('import-status').textContent = savedText(rows.length, key);
    // Den som redan har gått vidare till något annat störs inte.
    const next = months.size === 0 ? 'import-file' : 'import-month';
    if (sentStep === userStep()) {
      element(next).focus();
    }
    if (months.size === 0) {
      element('import-months').hidden = true;
      hideRows();
      return;
    }
    showMonths();
    await loadMonth();
  };

  element('import-file').addEventListener('change', () => {
    const [file] = element('import-file').files;
    if (file === undefined) {
      clearFile();
      return;
    }
    void readFile(file);
  });
  for (const id of [...Object.values(COLUMN_FIELDS), 'import-flipped']) {
    element(id).addEventListener('change', () => {
      clearMonths();
      showPreview();
    });
  }
  onSingleClick(element('import-continue'), continueToMonths);
  element('import-month').addEventListener('change', () => {
    element('import-status').textContent = '';
    void loadMonth();
  });
  element('import-retry').addEventListener('click', () => {
    void loadMonth();
  });
  onSingleClick(element('import-save'), () => {
    void save();
  });

  return { open: clear, clear };
}
