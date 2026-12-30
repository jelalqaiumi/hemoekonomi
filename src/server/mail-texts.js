// Policytexterna om mejlen från appen (ARKITEKTUR.md, "Paket 5.8", "Kortet och policyn").
// De står mellan markörer i integritet.html och visas bara när utskicken är på.

const START = '<!-- utskick:start -->';
const END = '<!-- utskick:end -->';
const MARKERS = /(<!-- utskick:(?:start|end) -->)/;

export function insertMailTexts(html, isOn) {
  let page = '';
  let pairs = 0;
  let isInside = false;
  for (const part of html.split(MARKERS)) {
    if (part === START || part === END) {
      if ((part === START) === isInside) {
        throw markerError();
      }
      isInside = !isInside;
      pairs += isInside ? 0 : 1;
    } else if (isOn || !isInside) {
      page += part;
    }
  }
  if (isInside || pairs === 0) {
    throw markerError();
  }
  return page;
}

function markerError() {
  return new RangeError('insertMailTexts kräver hela par av utskicksmarkörer.');
}
