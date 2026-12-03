import { isValidIsoMonth, monthName } from './dates.js';
import { isPlainObject } from './entry.js';
import { formatSek } from './money.js';
import { normalizeName } from './names.js';

// Äger kategoriernas namn, typ, ikon, färg, reservkategorierna,
// sammanslagningen med kontots inställningar och valideringen av en kategori
// (ARKITEKTUR.md del 13, spec delsteg 1). Importerar aldrig från ./item.js:
// item.js importerar från den här modulen, och ett varv mellan två moduler i
// kärnan ger ReferenceError så snart en av dem läser den andras bindning på
// toppnivå. Slagen läses därför som värdena i KIND_BY_CATEGORY_TYPE.

export const CATEGORY_TYPES = Object.freeze(['income', 'fixed', 'variable', 'savings']);

export const CATEGORY_TYPE_LABELS = Object.freeze({
  income: 'Inkomst',
  fixed: 'Fast kostnad',
  variable: 'Rörlig utgift',
  savings: 'Sparande'
});

export const KIND_BY_CATEGORY_TYPE = Object.freeze({
  income: 'income',
  fixed: 'expense',
  variable: 'expense',
  savings: 'saving'
});

export const GOALS_CATEGORY_KEY = 'goals';

// Sektionen för en post vars kategori saknas eller har ett annat slag.
const FALLBACK_TYPE_BY_KIND = Object.freeze({ income: 'income', expense: 'variable', saving: 'savings' });

export const CATEGORY_COLORS = Object.freeze([
  'blue', 'green', 'teal', 'amber', 'orange', 'raspberry', 'purple', 'indigo', 'brown', 'slate'
]);

function standard(name, type, key, reserve, icon, color) {
  return Object.freeze({ key, type, name, icon, color, reserve });
}

export const STANDARD_CATEGORIES = Object.freeze([
  standard('Lön', 'income', 'salary', false, 'briefcase', 'green'),
  standard('Barnbidrag', 'income', 'child_benefit', false, 'stroller', 'teal'),
  standard('Underhåll', 'income', 'maintenance', false, 'handshake', 'indigo'),
  standard('Bostadsbidrag', 'income', 'housing_allowance', false, 'house-coin', 'amber'),
  standard('Övrig inkomst', 'income', 'other_income', true, 'coins', 'slate'),
  standard('Boende', 'fixed', 'housing', false, 'house', 'blue'),
  standard('El', 'fixed', 'electricity', false, 'bolt', 'amber'),
  standard('Mobil', 'fixed', 'mobile', false, 'phone', 'purple'),
  standard('Internet', 'fixed', 'internet', false, 'wifi', 'indigo'),
  standard('Bil/Transport', 'fixed', 'transport', false, 'car', 'orange'),
  standard('Försäkringar', 'fixed', 'insurance', false, 'shield', 'teal'),
  standard('Streaming & prenumerationer', 'fixed', 'subscription', false, 'play', 'raspberry'),
  standard('Lån & krediter', 'fixed', 'loan', false, 'bank', 'brown'),
  standard('Övrig fast kostnad', 'fixed', 'other_fixed', true, 'receipt', 'slate'),
  standard('Mat & dagligvaror', 'variable', 'groceries', false, 'basket', 'green'),
  standard('Restaurang & café', 'variable', 'restaurants', false, 'cup', 'orange'),
  standard('Kläder', 'variable', 'clothing', false, 'shirt', 'purple'),
  standard('Hälsa & apotek', 'variable', 'health', false, 'pill', 'raspberry'),
  standard('Nöje', 'variable', 'entertainment', false, 'ticket', 'amber'),
  standard('Hem & inredning', 'variable', 'home', false, 'sofa', 'brown'),
  standard('Barn', 'variable', 'children', false, 'teddy', 'teal'),
  standard('Övrigt', 'variable', 'other_variable', true, 'tag', 'slate'),
  standard('Buffert', 'savings', 'buffer', false, 'umbrella', 'blue'),
  standard('Sparmål', 'savings', 'goals', false, 'target', 'amber'),
  standard('Pension & fonder', 'savings', 'investments', false, 'chart-up', 'indigo'),
  standard('Övrigt sparande', 'savings', 'other_savings', true, 'piggy-bank', 'slate')
]);

export const CATEGORY_ICONS = Object.freeze(STANDARD_CATEGORIES.map((row) => row.icon));

const CATEGORY_NAME_MAX_LENGTH = 40;

const STANDARD_KEYS = Object.freeze(STANDARD_CATEGORIES.map((row) => row.key));
const RESERVE_KEYS = Object.freeze(STANDARD_CATEGORIES.filter((row) => row.reserve).map((row) => row.key));
const ITEM_KIND_VALUES = Object.freeze([...new Set(Object.values(KIND_BY_CATEGORY_TYPE))]);
const MIGRATION_TABLES = Object.freeze(['templates', 'month_items', 'budgets']);

const CATEGORY_FIELDS = JSON.stringify(['color', 'hidden', 'icon', 'key', 'name', 'reserve', 'standard', 'type']);
const SETTING_FIELDS = JSON.stringify(['color', 'hidden', 'icon', 'key', 'name']);
const CUSTOM_FIELDS = JSON.stringify(['color', 'hidden', 'icon', 'id', 'name', 'type']);
const CHANGE_KEYS = Object.freeze(['name', 'icon', 'color', 'hidden']);

const NAME_COLLATOR = new Intl.Collator('sv');

const MESSAGES = Object.freeze({
  nameEmpty: 'Kategorin måste ha ett namn.',
  nameTooLong: `Kategorins namn får vara högst ${CATEGORY_NAME_MAX_LENGTH} tecken.`,
  type: 'Välj en typ: inkomst, fast kostnad, rörlig utgift eller sparande.',
  icon: 'Välj en ikon i listan.',
  color: 'Välj en färg i listan.',
  change: 'Ange vad som ska ändras: namn, ikon, färg eller om kategorin är dold.',
  hidden: 'Ange dold som sant eller falskt.',
  hiddenReserve: 'Den här kategorin används när ingen annan passar och kan inte döljas.',
  hiddenGoals: 'Den här kategorin visar dina sparmål och insättningar och kan inte döljas.',
  category: 'Välj en giltig kategori.',
  goals: 'Sparande till ett sparmål läggs in som en insättning på sparmålet.',
  kindMismatch: 'Kategorin passar inte för den här sortens post.',
  budgetType: 'Budgettak kan bara sättas på en utgiftskategori.',
  moveTargetMissing: 'Välj vart posterna ska flyttas.',
  moveTargetUnknown: 'Välj en kategori att flytta till.',
  moveTargetSame: 'Välj en annan kategori än den som tas bort.',
  moveTargetType: 'Posterna kan bara flyttas till en kategori av samma typ.',
  moveTargetGoals: 'Poster kan inte flyttas till Sparmål.',
  moveTargetHidden: 'Posterna kan inte flyttas till en dold kategori.'
});

function isStandardKey(key) {
  return STANDARD_KEYS.includes(key);
}

function isReserveKey(key) {
  return RESERVE_KEYS.includes(key);
}

// Namnreglerna i validateNewCategory: en sträng som efter trim() har 1 till 40
// tecken. Den snabba gränsen på kodenheter avvisar ett långt namn innan det
// byggs om till en lista (LARDOMAR.md 2026-08-23).
function checkCategoryName(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { message: MESSAGES.nameEmpty };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 2 * CATEGORY_NAME_MAX_LENGTH || [...trimmed].length > CATEGORY_NAME_MAX_LENGTH) {
    return { message: MESSAGES.nameTooLong };
  }
  return { value: trimmed };
}

// "Ett giltigt, redan trimmat namn". Kravet på en sträng står först, så att
// undefined inte godtas genom att båda leden i likheten blir undefined.
function isValidTrimmedName(value) {
  return typeof value === 'string' && checkCategoryName(value).value === value;
}

function isCategory(value) {
  if (!isPlainObject(value)) {
    return false;
  }
  if (JSON.stringify(Object.keys(value).sort()) !== CATEGORY_FIELDS) {
    return false;
  }
  if (typeof value.key !== 'string' || value.key === '') {
    return false;
  }
  if (!CATEGORY_TYPES.includes(value.type)) {
    return false;
  }
  if (!isValidTrimmedName(value.name)) {
    return false;
  }
  if (!CATEGORY_ICONS.includes(value.icon) || !CATEGORY_COLORS.includes(value.color)) {
    return false;
  }
  if (typeof value.hidden !== 'boolean') {
    return false;
  }
  // standard och reserve prövas som likheter med nyckelns roll; ett värde som
  // inte är en boolean är aldrig lika med svaret.
  if (value.standard !== isStandardKey(value.key)) {
    return false;
  }
  const row = STANDARD_CATEGORIES.find((candidate) => candidate.key === value.key);
  if (row !== undefined && value.type !== row.type) {
    return false;
  }
  if (value.reserve !== isReserveKey(value.key)) {
    return false;
  }
  if (value.reserve && value.hidden) {
    return false;
  }
  // Sparmål kan inte vara dold (beslut 46).
  if (value.key === GOALS_CATEGORY_KEY && value.hidden) {
    return false;
  }
  return true;
}

// Spärrarna C1 och C2 för en lista med kategorier, med anroparens namn i texten.
// Ägaren av kontrollen: funktionerna här och report.js och report-csv.js går
// alla genom den.
export function checkCategoryList(functionName, categories) {
  if (typeof functionName !== 'string' || functionName === '') {
    throw new RangeError('checkCategoryList kräver ett funktionsnamn.');
  }
  if (!Array.isArray(categories)) {
    throw new RangeError(`${functionName} kräver kategorierna som en lista.`);
  }
  // Ett index i taget, så att ett hål läses som undefined och fälls av C2.
  for (let i = 0; i < categories.length; i += 1) {
    const category = categories[i];
    if (!isCategory(category)) {
      throw new RangeError(`${functionName} kräver att post ${i} är en kategori.`);
    }
  }
}

function checkSettings(settings) {
  if (!Array.isArray(settings)) {
    throw new RangeError('resolveCategories kräver inställningarna som en lista.');
  }
  const seen = [];
  for (let i = 0; i < settings.length; i += 1) {
    const setting = settings[i];
    if (!isPlainObject(setting)) {
      throw new RangeError(`resolveCategories kräver att inställning ${i} är ett objekt.`);
    }
    if (JSON.stringify(Object.keys(setting).sort()) !== SETTING_FIELDS) {
      throw new RangeError(`resolveCategories kräver att inställning ${i} har exakt fälten color, hidden, icon, key och name.`);
    }
    const { key } = setting;
    if (!isStandardKey(key)) {
      throw new RangeError(`resolveCategories kräver att inställning ${i} gäller en standardkategori, fick "${String(key)}".`);
    }
    if (seen.includes(key)) {
      throw new RangeError(`resolveCategories kräver högst en inställning per kategori, fick "${key}" två gånger.`);
    }
    seen.push(key);
    if (typeof setting.hidden !== 'boolean') {
      throw new RangeError(`resolveCategories kräver att inställning ${i} har hidden som sant eller falskt.`);
    }
    if (setting.hidden === true && isReserveKey(key)) {
      throw new RangeError(`resolveCategories kräver att reservkategorin ${key} inte är dold.`);
    }
    if (setting.name !== null && !isValidTrimmedName(setting.name)) {
      throw new RangeError(`resolveCategories kräver att inställning ${i} har ett giltigt namn eller null.`);
    }
    if (setting.icon !== null && !CATEGORY_ICONS.includes(setting.icon)) {
      throw new RangeError(`resolveCategories kräver att inställning ${i} har en känd ikon eller null.`);
    }
    if (setting.color !== null && !CATEGORY_COLORS.includes(setting.color)) {
      throw new RangeError(`resolveCategories kräver att inställning ${i} har en känd färg eller null.`);
    }
  }
}

function checkCustom(custom) {
  if (!Array.isArray(custom)) {
    throw new RangeError('resolveCategories kräver de egna kategorierna som en lista.');
  }
  const seen = [];
  for (let i = 0; i < custom.length; i += 1) {
    const row = custom[i];
    if (!isPlainObject(row)) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} är ett objekt.`);
    }
    if (JSON.stringify(Object.keys(row).sort()) !== CUSTOM_FIELDS) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har exakt fälten color, hidden, icon, id, name och type.`);
    }
    const { id } = row;
    if (typeof id !== 'string' || id === '' || isStandardKey(id)) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har ett id som inte är en standardnyckel.`);
    }
    if (seen.includes(id)) {
      throw new RangeError(`resolveCategories kräver unika id, fick "${id}" två gånger.`);
    }
    seen.push(id);
    if (!CATEGORY_TYPES.includes(row.type)) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har en känd typ.`);
    }
    if (!isValidTrimmedName(row.name)) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har ett giltigt namn.`);
    }
    if (!CATEGORY_ICONS.includes(row.icon)) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har en känd ikon.`);
    }
    if (!CATEGORY_COLORS.includes(row.color)) {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har en känd färg.`);
    }
    if (typeof row.hidden !== 'boolean') {
      throw new RangeError(`resolveCategories kräver att egen kategori ${i} har hidden som sant eller falskt.`);
    }
  }
}

function compareCustom(a, b) {
  const byName = NAME_COLLATOR.compare(a.name, b.name);
  if (byName !== 0) {
    return byName;
  }
  // Två egna kategorier har aldrig samma id (rad R15), så svaret är aldrig 0.
  return a.key < b.key ? -1 : 1;
}

export function resolveCategories(settings, custom) {
  checkSettings(settings);
  checkCustom(custom);

  const resolved = [];
  for (const type of CATEGORY_TYPES) {
    const standardRows = STANDARD_CATEGORIES
      .filter((row) => row.type === type)
      .map((row) => {
        const setting = settings.find((candidate) => candidate.key === row.key);
        return {
          key: row.key,
          type: row.type,
          name: setting && setting.name !== null ? setting.name : row.name,
          icon: setting && setting.icon !== null ? setting.icon : row.icon,
          color: setting && setting.color !== null ? setting.color : row.color,
          standard: true,
          reserve: row.reserve,
          // Sparmål läses som synlig, också om en äldre inställning säger dold
          // (beslut 46); raden i databasen skrivs inte om.
          hidden: setting && row.key !== GOALS_CATEGORY_KEY ? setting.hidden : false
        };
      });
    const customRows = custom
      .filter((row) => row.type === type)
      .map((row) => ({
        key: row.id,
        type: row.type,
        name: row.name,
        icon: row.icon,
        color: row.color,
        standard: false,
        reserve: false,
        hidden: row.hidden
      }))
      .sort(compareCustom);
    resolved.push(...standardRows.filter((row) => !row.reserve));
    resolved.push(...customRows);
    resolved.push(...standardRows.filter((row) => row.reserve));
  }
  return resolved;
}

export function findCategory(categories, key) {
  checkCategoryList('findCategory', categories);
  const found = categories.find((category) => category.key === key);
  return found === undefined ? null : found;
}

export function validateNewCategory(draft) {
  const source = isPlainObject(draft) ? draft : {};
  const errors = [];
  const value = {};

  const name = checkCategoryName(source.name);
  if (name.message) {
    errors.push({ field: 'name', message: name.message });
  } else {
    value.name = name.value;
  }

  if (!CATEGORY_TYPES.includes(source.type)) {
    errors.push({ field: 'type', message: MESSAGES.type });
  } else {
    value.type = source.type;
  }

  if (!CATEGORY_ICONS.includes(source.icon)) {
    errors.push({ field: 'icon', message: MESSAGES.icon });
  } else {
    value.icon = source.icon;
  }

  if (!CATEGORY_COLORS.includes(source.color)) {
    errors.push({ field: 'color', message: MESSAGES.color });
  } else {
    value.color = source.color;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value };
}

export function validateCategoryChange(draft, category) {
  if (!isCategory(category)) {
    throw new RangeError('validateCategoryChange kräver kategorin som en kategori.');
  }

  if (!isPlainObject(draft)) {
    return { ok: false, errors: [{ field: 'change', message: MESSAGES.change }] };
  }
  const keys = Object.keys(draft);
  if (keys.length === 0 || keys.some((key) => !CHANGE_KEYS.includes(key))) {
    return { ok: false, errors: [{ field: 'change', message: MESSAGES.change }] };
  }

  const errors = [];
  const value = {};

  if (Object.hasOwn(draft, 'name')) {
    const name = checkCategoryName(draft.name);
    if (name.message) {
      errors.push({ field: 'name', message: name.message });
    } else {
      value.name = name.value;
    }
  }

  if (Object.hasOwn(draft, 'icon')) {
    if (!CATEGORY_ICONS.includes(draft.icon)) {
      errors.push({ field: 'icon', message: MESSAGES.icon });
    } else {
      value.icon = draft.icon;
    }
  }

  if (Object.hasOwn(draft, 'color')) {
    if (!CATEGORY_COLORS.includes(draft.color)) {
      errors.push({ field: 'color', message: MESSAGES.color });
    } else {
      value.color = draft.color;
    }
  }

  if (Object.hasOwn(draft, 'hidden')) {
    if (draft.hidden !== true && draft.hidden !== false) {
      errors.push({ field: 'hidden', message: MESSAGES.hidden });
    } else if (draft.hidden === true && category.reserve === true) {
      errors.push({ field: 'hidden', message: MESSAGES.hiddenReserve });
    } else if (draft.hidden === true && category.key === GOALS_CATEGORY_KEY) {
      errors.push({ field: 'hidden', message: MESSAGES.hiddenGoals });
    } else {
      value.hidden = draft.hidden;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value };
}

export function nextFreeColor(type, categories) {
  if (!CATEGORY_TYPES.includes(type)) {
    throw new RangeError(`nextFreeColor kräver en känd typ, fick "${String(type)}".`);
  }
  checkCategoryList('nextFreeColor', categories);

  const sameType = categories.filter((category) => category.type === type);
  const counts = CATEGORY_COLORS.map((color) => sameType.filter((category) => category.color === color).length);
  return CATEGORY_COLORS[counts.indexOf(Math.min(...counts))];
}

export function checkItemCategory(raw, kind, categories) {
  checkCategoryList('checkItemCategory', categories);

  // findCategory ger null för allt som inte är en sträng, eftersom varje nyckel
  // i listan är en sträng; villkoret typeof raw !== 'string' i spärrtabellen
  // ligger därmed i det här anropet.
  const category = findCategory(categories, raw);
  if (category === null) {
    return { message: MESSAGES.category };
  }
  if (raw === GOALS_CATEGORY_KEY) {
    return { message: MESSAGES.goals };
  }
  if (ITEM_KIND_VALUES.includes(kind) && KIND_BY_CATEGORY_TYPE[category.type] !== kind) {
    return { message: MESSAGES.kindMismatch };
  }
  return { value: raw };
}

export function checkBudgetCategory(raw, categories) {
  checkCategoryList('checkBudgetCategory', categories);

  // findCategory ger null för allt som inte är en sträng, eftersom varje nyckel
  // i listan är en sträng; villkoret typeof raw !== 'string' i spärrtabellen
  // ligger därmed i det här anropet.
  const category = findCategory(categories, raw);
  if (category === null) {
    return { message: MESSAGES.category };
  }
  if (category.type !== 'fixed' && category.type !== 'variable') {
    return { message: MESSAGES.budgetType };
  }
  return { value: raw };
}

export function migratedCategoryKey(oldKey, kind, table) {
  if (!MIGRATION_TABLES.includes(table)) {
    throw new RangeError(`migratedCategoryKey kräver tabellen templates, month_items eller budgets, fick "${String(table)}".`);
  }
  if (table === 'budgets' ? kind !== null : !ITEM_KIND_VALUES.includes(kind)) {
    throw new RangeError(`migratedCategoryKey kräver ett slag som passar tabellen, fick "${String(kind)}".`);
  }
  if (typeof oldKey !== 'string') {
    throw new RangeError(`migratedCategoryKey kräver nyckeln som en sträng, fick "${String(oldKey)}".`);
  }

  const row = STANDARD_CATEGORIES.find((candidate) => candidate.key === oldKey);

  if (table === 'budgets') {
    if (row !== undefined && (row.type === 'fixed' || row.type === 'variable')) {
      return oldKey;
    }
    return 'other_variable';
  }

  if (row !== undefined && KIND_BY_CATEGORY_TYPE[row.type] === kind && oldKey !== GOALS_CATEGORY_KEY) {
    return oldKey;
  }

  if (kind === 'expense') {
    return table === 'templates' ? 'other_fixed' : 'other_variable';
  }
  if (kind === 'income') {
    return 'other_income';
  }
  return 'other_savings';
}

// Målet när en egen kategori tas bort (paket 7). C1-C2 prövas före V1.
export function checkMoveTarget(raw, category, categories) {
  checkCategoryList('checkMoveTarget', categories);
  if (!isCategory(category)) {
    throw new RangeError('checkMoveTarget kräver kategorin som en kategori.');
  }

  if (raw === undefined || raw === null || raw === '') {
    return { message: MESSAGES.moveTargetMissing };
  }
  const target = findCategory(categories, raw);
  if (target === null) {
    return { message: MESSAGES.moveTargetUnknown };
  }
  if (raw === category.key) {
    return { message: MESSAGES.moveTargetSame };
  }
  if (target.type !== category.type) {
    return { message: MESSAGES.moveTargetType };
  }
  if (raw === GOALS_CATEGORY_KEY) {
    return { message: MESSAGES.moveTargetGoals };
  }
  if (target.hidden) {
    return { message: MESSAGES.moveTargetHidden };
  }
  return { value: raw };
}

// Texten när målet redan hade ett tak i innevarande månad (paket 7). Beloppet
// får sin spärr av formatSek.
export function budgetRemovedText(categoryName, targetName, amountOre) {
  if (typeof categoryName !== 'string' || categoryName === '' || typeof targetName !== 'string' || targetName === '') {
    throw new RangeError('budgetRemovedText kräver två namn.');
  }
  return `Budgettaket för ${categoryName} togs bort. ${targetName} behåller sitt tak på ${formatSek(amountOre)}.`;
}

// Paket 8: frågan vid borttagning när kategorin har poster eller tak. Månaderna
// står i stigande ordning, var och en som "<månadsnamn> <år>".
function isNonEmptyString(value) {
  return typeof value === 'string' && value !== '';
}

function monthsText(months) {
  const names = months.map((month) => `${monthName(month)} ${month.slice(0, 4)}`);
  if (names.length === 1) {
    return names[0];
  }
  return `${names.slice(0, -1).join(', ')} och ${names[names.length - 1]}`;
}

// Ett index i taget, så att ett hål läses som undefined och fälls.
function isMonthList(months) {
  if (!Array.isArray(months)) {
    return false;
  }
  for (let i = 0; i < months.length; i += 1) {
    if (!isValidIsoMonth(months[i])) {
      return false;
    }
  }
  return true;
}

function isStrictlyAscending(months) {
  for (let i = 1; i < months.length; i += 1) {
    if (!(months[i - 1] < months[i])) {
      return false;
    }
  }
  return true;
}

export function removalConfirmationText(details) {
  if (!isPlainObject(details)) {
    throw new RangeError('removalConfirmationText kräver ett objekt.');
  }
  const { name, targetName, posts, movedMonths, removedMonths } = details;
  if (!isNonEmptyString(name) || !isNonEmptyString(targetName)) {
    throw new RangeError('removalConfirmationText kräver två namn.');
  }
  if (!Number.isSafeInteger(posts) || posts < 0) {
    throw new RangeError(`removalConfirmationText kräver antalet poster som ett heltal, fick "${String(posts)}".`);
  }
  if (!isMonthList(movedMonths) || !isMonthList(removedMonths)) {
    throw new RangeError('removalConfirmationText kräver månaderna som listor med ÅÅÅÅ-MM.');
  }
  if (
    !isStrictlyAscending(movedMonths) ||
    !isStrictlyAscending(removedMonths) ||
    movedMonths.some((month) => removedMonths.includes(month))
  ) {
    throw new RangeError('removalConfirmationText kräver månaderna i stigande ordning och i en lista var.');
  }
  if (posts === 0 && movedMonths.length === 0 && removedMonths.length === 0) {
    throw new RangeError('removalConfirmationText kräver poster eller tak att räkna upp.');
  }

  const parts = [`Vill du ta bort kategorin ${name}?`];
  if (posts > 0) {
    parts.push(`${posts === 1 ? '1 post' : `${posts} poster`} flyttas till ${targetName}.`);
  }
  if (movedMonths.length > 0) {
    parts.push(`Budgettaket flyttas till ${targetName} för ${monthsText(movedMonths)}.`);
  }
  if (removedMonths.length > 0) {
    parts.push(`Budgettaket för ${name} tas bort för ${monthsText(removedMonths)}, eftersom ${targetName} redan har ett tak de månaderna.`);
  }
  return parts.join(' ');
}

// Etiketterna för ikonerna och färgerna i formuläret (paket 8).
export const CATEGORY_ICON_LABELS = Object.freeze({
  briefcase: 'Portfölj',
  stroller: 'Barnvagn',
  handshake: 'Handslag',
  'house-coin': 'Hus med mynt',
  coins: 'Mynt',
  house: 'Hus',
  bolt: 'Blixt',
  phone: 'Telefon',
  wifi: 'Wifi',
  car: 'Bil',
  shield: 'Sköld',
  play: 'Spela',
  bank: 'Bank',
  receipt: 'Kvitto',
  basket: 'Korg',
  cup: 'Kopp',
  shirt: 'Tröja',
  pill: 'Tablett',
  ticket: 'Biljett',
  sofa: 'Soffa',
  teddy: 'Nalle',
  tag: 'Etikett',
  umbrella: 'Paraply',
  target: 'Måltavla',
  'chart-up': 'Stigande diagram',
  'piggy-bank': 'Spargris'
});

export const CATEGORY_COLOR_LABELS = Object.freeze({
  blue: 'Blå',
  green: 'Grön',
  teal: 'Blågrön',
  amber: 'Bärnsten',
  orange: 'Orange',
  raspberry: 'Hallon',
  purple: 'Lila',
  indigo: 'Indigo',
  brown: 'Brun',
  slate: 'Skiffer'
});

// Beslut 45: ett namn som en annan kategori på kontot redan har, jämfört med
// normalizeName. Kategorins eget namn räknas inte som en dubblett.
export function checkCategoryNameFree(name, categories, ownKey) {
  checkCategoryList('checkCategoryNameFree', categories);
  if (!isValidTrimmedName(name)) {
    throw new RangeError('checkCategoryNameFree kräver ett giltigt, trimmat namn.');
  }
  if (ownKey !== null && !categories.some((category) => category.key === ownKey)) {
    throw new RangeError(`checkCategoryNameFree kräver ownKey som null eller en nyckel i listan, fick "${String(ownKey)}".`);
  }

  const wanted = normalizeName(name);
  if (ownKey !== null) {
    const own = categories.find((category) => category.key === ownKey);
    if (normalizeName(own.name) === wanted) {
      return { value: name };
    }
  }
  for (let i = 0; i < categories.length; i += 1) { // steg 2 i checkCategoryNameFree
    if (normalizeName(categories[i].name) === wanted) {
      return { message: `Det finns redan en kategori som heter ${categories[i].name}.` };
    }
  }
  return { value: name };
}

// Indelningen av en månads poster i sektioner (en per typ) och kort (ett per
// kategorinyckel), ARKITEKTUR.md del 13, spec delsteg 2.
export function itemSections(items, categories) {
  checkCategoryList('itemSections', categories);
  if (!Array.isArray(items)) {
    throw new RangeError('itemSections kräver en lista med poster.');
  }
  // Ett index i taget, så att ett hål läses som undefined och fälls av S2.
  for (let i = 0; i < items.length; i += 1) {
    if (!isPlainObject(items[i])) {
      throw new RangeError('itemSections kräver poster som objekt.');
    }
    if (!Object.values(KIND_BY_CATEGORY_TYPE).includes(items[i].kind)) {
      throw new RangeError(`itemSections kräver ett känt slag, fick "${String(items[i].kind)}".`);
    }
    if (typeof items[i].category !== 'string') {
      throw new RangeError('itemSections kräver en kategori som sträng.');
    }
  }

  const cardsByType = new Map(CATEGORY_TYPES.map((type) => [type, new Map()]));
  for (const item of items) {
    const found = findCategory(categories, item.category);
    const type = found !== null && KIND_BY_CATEGORY_TYPE[found.type] === item.kind
      ? found.type
      : FALLBACK_TYPE_BY_KIND[item.kind];
    const cards = cardsByType.get(type);
    if (!cards.has(item.category)) {
      cards.set(item.category, []);
    }
    cards.get(item.category).push(item);
  }

  // Nyckelns index i categories, som findCategory läser den. En nyckel som inte
  // finns där får categories.length och behåller, eftersom sort är stabil,
  // ordningen den först förekom i.
  const rankOf = (key) => {
    const index = categories.findIndex((category) => category.key === key);
    return index === -1 ? categories.length : index;
  };

  return CATEGORY_TYPES.map((type) => ({
    type,
    cards: [...cardsByType.get(type)]
      .map(([key, cardItems]) => ({ key, items: cardItems }))
      .sort((a, b) => rankOf(a.key) - rankOf(b.key))
  }));
}
