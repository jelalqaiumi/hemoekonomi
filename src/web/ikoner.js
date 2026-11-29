// Kategoriernas ikoner (ARKITEKTUR.md del 13, spec delsteg 1, "Ikonerna").
// Varje ritning är linjer på en yta av 24 gånger 24 utan fyllning; färgen och
// linjebredden kommer ur style.css (.category-icon), aldrig ur ritningen.

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function drawing(...shapes) {
  return Object.freeze(shapes.map(([name, attributes]) => Object.freeze([name, Object.freeze(attributes)])));
}

export const ICON_DRAWINGS = Object.freeze({
  briefcase: drawing(
    ['rect', { x: 3, y: 7, width: 18, height: 13, rx: 2 }],
    ['path', { d: 'M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }],
    ['line', { x1: 3, y1: 13, x2: 21, y2: 13 }]
  ),
  stroller: drawing(
    ['path', { d: 'M4 5h2l2 9h10l2-6H8' }],
    ['circle', { cx: 9, cy: 19, r: 2 }],
    ['circle', { cx: 17, cy: 19, r: 2 }]
  ),
  handshake: drawing(
    ['path', { d: 'M2 12l4-4 4 2 4-2 4 2 4 2' }],
    ['path', { d: 'M6 8l-4 4 6 6 2-2' }],
    ['path', { d: 'M18 10l4 2-6 6-4-4' }],
    ['line', { x1: 10, y1: 16, x2: 12, y2: 14 }]
  ),
  'house-coin': drawing(
    ['polyline', { points: '3 11 12 4 21 11' }],
    ['path', { d: 'M5 10v10h14V10' }],
    ['circle', { cx: 12, cy: 15, r: 3 }]
  ),
  coins: drawing(
    ['circle', { cx: 9, cy: 9, r: 5 }],
    ['circle', { cx: 15, cy: 15, r: 5 }]
  ),
  house: drawing(
    ['polyline', { points: '3 11 12 4 21 11' }],
    ['path', { d: 'M5 10v10h14V10' }],
    ['rect', { x: 10, y: 14, width: 4, height: 6 }]
  ),
  bolt: drawing(
    ['polyline', { points: '13 2 5 14 12 14 11 22 19 10 12 10 13 2' }]
  ),
  phone: drawing(
    ['rect', { x: 7, y: 2, width: 10, height: 20, rx: 2 }],
    ['line', { x1: 11, y1: 18, x2: 13, y2: 18 }]
  ),
  wifi: drawing(
    ['path', { d: 'M2 9a15 15 0 0 1 20 0' }],
    ['path', { d: 'M5 13a10 10 0 0 1 14 0' }],
    ['path', { d: 'M8.5 16.5a5 5 0 0 1 7 0' }],
    ['line', { x1: 12, y1: 20, x2: 12, y2: 20 }]
  ),
  car: drawing(
    ['path', { d: 'M3 16v-4l2-5h14l2 5v4z' }],
    ['line', { x1: 3, y1: 12, x2: 21, y2: 12 }],
    ['circle', { cx: 7, cy: 18, r: 2 }],
    ['circle', { cx: 17, cy: 18, r: 2 }]
  ),
  shield: drawing(
    ['path', { d: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' }]
  ),
  play: drawing(
    ['rect', { x: 2, y: 4, width: 20, height: 16, rx: 2 }],
    ['polyline', { points: '10 9 15 12 10 15 10 9' }]
  ),
  bank: drawing(
    ['polyline', { points: '3 9 12 4 21 9' }],
    ['line', { x1: 3, y1: 9, x2: 21, y2: 9 }],
    ['line', { x1: 6, y1: 12, x2: 6, y2: 18 }],
    ['line', { x1: 12, y1: 12, x2: 12, y2: 18 }],
    ['line', { x1: 18, y1: 12, x2: 18, y2: 18 }],
    ['line', { x1: 3, y1: 21, x2: 21, y2: 21 }]
  ),
  receipt: drawing(
    ['path', { d: 'M6 2h12v20l-3-2-3 2-3-2-3 2z' }],
    ['line', { x1: 9, y1: 7, x2: 15, y2: 7 }],
    ['line', { x1: 9, y1: 11, x2: 15, y2: 11 }],
    ['line', { x1: 9, y1: 15, x2: 13, y2: 15 }]
  ),
  basket: drawing(
    ['path', { d: 'M3 10h18l-2 10H5z' }],
    ['line', { x1: 8, y1: 10, x2: 11, y2: 4 }],
    ['line', { x1: 16, y1: 10, x2: 13, y2: 4 }]
  ),
  cup: drawing(
    ['path', { d: 'M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z' }],
    ['path', { d: 'M16 10h2a2 2 0 0 1 0 4h-2' }],
    ['line', { x1: 3, y1: 22, x2: 17, y2: 22 }]
  ),
  shirt: drawing(
    ['path', { d: 'M8 3l-5 3 2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0z' }]
  ),
  pill: drawing(
    ['rect', { x: 3, y: 8, width: 18, height: 8, rx: 4 }],
    ['line', { x1: 12, y1: 8, x2: 12, y2: 16 }]
  ),
  ticket: drawing(
    ['path', { d: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z' }],
    ['line', { x1: 14, y1: 7, x2: 14, y2: 17 }]
  ),
  sofa: drawing(
    ['path', { d: 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3' }],
    ['path', { d: 'M3 11h4v3h10v-3h4v6H3z' }],
    ['line', { x1: 5, y1: 17, x2: 5, y2: 20 }],
    ['line', { x1: 19, y1: 17, x2: 19, y2: 20 }]
  ),
  teddy: drawing(
    ['circle', { cx: 12, cy: 9, r: 5 }],
    ['circle', { cx: 7, cy: 4, r: 2 }],
    ['circle', { cx: 17, cy: 4, r: 2 }],
    ['circle', { cx: 12, cy: 18, r: 4 }]
  ),
  tag: drawing(
    ['path', { d: 'M3 3h8l10 10-8 8L3 11z' }],
    ['circle', { cx: 7.5, cy: 7.5, r: 1.5 }]
  ),
  umbrella: drawing(
    ['path', { d: 'M2 12a10 10 0 0 1 20 0z' }],
    ['path', { d: 'M12 12v7a2 2 0 0 1-4 0' }]
  ),
  target: drawing(
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['circle', { cx: 12, cy: 12, r: 5 }],
    ['circle', { cx: 12, cy: 12, r: 1 }]
  ),
  'chart-up': drawing(
    ['polyline', { points: '3 3 3 21 21 21' }],
    ['polyline', { points: '7 15 11 11 14 14 20 7' }],
    ['polyline', { points: '15 7 20 7 20 12' }]
  ),
  'piggy-bank': drawing(
    ['path', { d: 'M5 11a7 6 0 0 1 13-2h2v4l-2 1-1 3v3h-3v-2h-4v2H7v-3a6 6 0 0 1-2-6z' }],
    ['line', { x1: 2, y1: 10, x2: 5, y2: 11 }],
    ['line', { x1: 10, y1: 7, x2: 14, y2: 7 }]
  )
});

export function iconElement(key) {
  if (!Object.hasOwn(ICON_DRAWINGS, key)) {
    throw new RangeError(`iconElement kräver en känd ikonnyckel, fick "${String(key)}".`);
  }
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', 'category-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [name, attributes] of ICON_DRAWINGS[key]) {
    const shape = document.createElementNS(SVG_NAMESPACE, name);
    for (const [attribute, value] of Object.entries(attributes)) {
      shape.setAttribute(attribute, String(value));
    }
    svg.append(shape);
  }
  return svg;
}
