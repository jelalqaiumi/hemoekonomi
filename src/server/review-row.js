import { escapeHtml } from './markdown.js';

// Raden med recensioner i startsidans hero (ARKITEKTUR.md, "Recensioner", "Raden i hero").
// Utan godkända recensioner är sidan oförändrad.

const WAVE = '<svg class="hero-vag"';
const NEXT_SECTION = '<section class="fordelar"';

// Så många kort att en grupp är bredare än skärmen, också på 3440 bildpunkter.
const MIN_CARDS = 18;

const STAR_PATH = 'M6 .8 7.6 4.2 11.3 4.6 8.5 7.1 9.3 10.8 6 8.9 2.7 10.8 3.5 7.1 .7 4.6 4.4 4.2Z';
const STAR_OFFSETS = Object.freeze([0, 14, 28, 42, 56]);

const STRIP = `<div class="roster-remsa">
        <label class="roster-val"><input type="checkbox" class="roster-paus" /> Pausa recensionerna</label>
        <p>Skrivna av personer med konto i appen. Vi läser dem före visning men kontrollerar inte att personen har använt appen. <a href="/villkor#recensioner">Så väljer vi recensioner</a></p>
      </div>

      `;

function starShapes(stars) {
  return STAR_OFFSETS
    .map((offset, index) => `<path class="${index < stars ? 'rost-full' : 'rost-tom'}" d="${STAR_PATH}" transform="translate(${offset})" />`)
    .join('');
}

function card({ stars, name, body }, isCopy) {
  return `<li class="rost${isCopy ? ' rost-kopia" aria-hidden="true' : ''}">`
    + `<svg class="rost-stjarnor" viewBox="0 0 68 12" aria-hidden="true" focusable="false">${starShapes(stars)}</svg>`
    + `<span class="rost-dold">${stars} av 5 stjärnor</span>`
    + `<p class="rost-text">${escapeHtml(body)}</p><p class="rost-namn">${escapeHtml(name)}</p></li>`;
}

// Bara den första omgången i den första gruppen läses upp. Den andra gruppen är hela den
// första en gång till, så att rörelsen kan börja om utan hopp.
function row(reviews) {
  const rounds = Array.from({ length: Math.ceil(MIN_CARDS / reviews.length) }, (_, index) => index);
  const group = (isCopy) => rounds.flatMap((round) => reviews.map((review) => card(review, isCopy || round > 0))).join('');
  return `<div class="roster" role="region" aria-label="Recensioner" tabindex="0">
          <div class="roster-band">
            <ul class="roster-grupp">${group(false)}</ul>
            <ul class="roster-grupp rost-kopia" aria-hidden="true">${group(true)}</ul>
          </div>
        </div>
        `;
}

function anchorIndex(html, anchor) {
  const index = html.indexOf(anchor);
  if (index === -1 || html.indexOf(anchor, index + 1) !== -1) {
    throw new RangeError(`insertReviews kräver att ${anchor} finns exakt en gång.`);
  }
  return index;
}

// slice och inte replace: i en recension kan det stå $&.
export function insertReviews(html, reviews) {
  if (reviews.length === 0) {
    return html;
  }
  const wave = anchorIndex(html, WAVE);
  const next = anchorIndex(html, NEXT_SECTION);
  return html.slice(0, wave) + row(reviews) + html.slice(wave, next) + STRIP + html.slice(next);
}
