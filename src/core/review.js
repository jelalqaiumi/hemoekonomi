// Fälten i en recension (ARKITEKTUR.md, "Recensioner"). Utan importer: samma fil körs i
// webbläsaren och på servern.

export const REVIEW_NAME_MAX = 30;
export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 80;
export const REVIEW_STATUSES = Object.freeze(['waiting', 'approved', 'denied']);

// Kodenheter före normaliseringen.
const RAW_MAX = 1000;
const STAR_TEXTS = Object.freeze(['1', '2', '3', '4', '5']);

// Styrtecken, omvänd skrivriktning, nollbredd och staplade accenter.
const FORBIDDEN_PATTERN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]|\p{M}{3}/u;
const LETTER_PATTERN = /\p{L}/u;
const LINK_PATTERN = /@|:\/\/|www\.|[\p{L}\p{N}-]{2,}\.\p{L}{2,}/iu;

const MESSAGES = Object.freeze({
  stars: 'Välj mellan 1 och 5 stjärnor.',
  nameMissing: 'Skriv det namn som ska visas.',
  nameTooLong: `Namnet får vara högst ${REVIEW_NAME_MAX} tecken.`,
  nameForbidden: 'Namnet innehåller tecken som inte går att visa.',
  nameWithoutLetter: 'Namnet måste innehålla minst en bokstav.',
  nameLink: 'Namnet får inte innehålla länkar eller e-postadresser. Ha ett mellanslag efter varje punkt.',
  bodyTooShort: `Texten måste vara minst ${REVIEW_BODY_MIN} tecken.`,
  bodyTooLong: `Texten får vara högst ${REVIEW_BODY_MAX} tecken.`,
  bodyForbidden: 'Texten innehåller tecken som inte går att visa.',
  bodyLink: 'Texten får inte innehålla länkar eller e-postadresser. Ha ett mellanslag efter varje punkt.'
});

// En radbrytning blir ett mellanslag.
function normalizeText(raw) {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

// Antalet tecken, räknat högst strax över max: ett tecken är högst två kodenheter.
function countCharacters(text, max) {
  return [...text.slice(0, 2 * (max + 1))].length;
}

function checkStars(raw) {
  const text = typeof raw === 'number' ? String(raw) : raw;
  return STAR_TEXTS.includes(text) ? { value: Number(text) } : { message: MESSAGES.stars };
}

function checkName(raw) {
  const value = typeof raw === 'string' ? normalizeText(raw) : '';
  if (value === '') {
    return { message: MESSAGES.nameMissing };
  }
  if (raw.length > RAW_MAX || countCharacters(value, REVIEW_NAME_MAX) > REVIEW_NAME_MAX) {
    return { message: MESSAGES.nameTooLong };
  }
  if (FORBIDDEN_PATTERN.test(value)) {
    return { message: MESSAGES.nameForbidden };
  }
  if (!LETTER_PATTERN.test(value)) {
    return { message: MESSAGES.nameWithoutLetter };
  }
  return LINK_PATTERN.test(value) ? { message: MESSAGES.nameLink } : { value };
}

function checkBody(raw) {
  const value = typeof raw === 'string' ? normalizeText(raw) : '';
  const length = countCharacters(value, REVIEW_BODY_MAX);
  if (length < REVIEW_BODY_MIN) {
    return { message: MESSAGES.bodyTooShort };
  }
  if (raw.length > RAW_MAX || length > REVIEW_BODY_MAX) {
    return { message: MESSAGES.bodyTooLong };
  }
  if (FORBIDDEN_PATTERN.test(value)) {
    return { message: MESSAGES.bodyForbidden };
  }
  return LINK_PATTERN.test(value) ? { message: MESSAGES.bodyLink } : { value };
}

export function validateReviewDraft(draft) {
  const fields = draft !== null && typeof draft === 'object' ? draft : {};
  const checked = { stars: checkStars(fields.stars), name: checkName(fields.name), body: checkBody(fields.body) };
  const errors = Object.entries(checked)
    .filter(([, { message }]) => message !== undefined)
    .map(([field, { message }]) => ({ field, message }));
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: { stars: checked.stars.value, name: checked.name.value, body: checked.body.value } };
}
