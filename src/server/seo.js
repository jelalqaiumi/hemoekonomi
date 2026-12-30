import { escapeHtml } from './markdown.js';

// robots.txt, sitemap.xml, strukturerad data, delningsbilderna och SEO-blocket i sidorna (ARKITEKTUR.md del 11).
// Basadressen kommer alltid från publicBaseUrl i public-url.js och skickas in som
// argument.
export const BASE_URL_PLACEHOLDER = '{{BASE_URL}}';
export const YEAR_PLACEHOLDER = '{{YEAR}}';
export const SITE_NAME = 'Hem och Ekonomi';
export const SEO_BLOCK_START = '<!-- seo:start -->';
export const SEO_BLOCK_END = '<!-- seo:end -->';
export const INDEXED_PATHS = Object.freeze(['/', '/integritet', '/villkor', '/cookies', '/tillganglighet', '/kontakt', '/vanliga-fragor', '/raknare']);
export const NOINDEX_PATHS = Object.freeze(['/app', '/offline.html']);
export const ROBOTS_RULES = Object.freeze(['User-agent: *', 'Disallow: /api', 'Disallow: /healthz']);

export function robotsTxt(baseUrl) {
  if (typeof baseUrl === 'string') {
    return ROBOTS_RULES.join('\n') + '\n\n' + `Sitemap: ${baseUrl}/sitemap.xml` + '\n';
  }
  return ROBOTS_RULES.join('\n') + '\n';
}

const RENDER_PAGE_MESSAGE = 'renderPage kräver exakt ett SEO-block och platshållaren bara inuti det.';
const RENDER_YEAR_MESSAGE = 'renderPage kräver platshållaren för året exakt en gång, efter SEO-blocket, och ett år med fyra siffror.';
const YEAR_PATTERN = /^[0-9]{4}$/;

function occurrences(text, part) {
  return text.split(part).length - 1;
}

// Året kommer som parameter (ARKITEKTUR.md del 12, beslut 2); klockan läses
// aldrig här.
export function renderPage(html, baseUrl, year) {
  const start = html.indexOf(SEO_BLOCK_START);
  const end = html.indexOf(SEO_BLOCK_END);
  if (
    occurrences(html, SEO_BLOCK_START) !== 1
    || occurrences(html, SEO_BLOCK_END) !== 1
    || end < start
    || occurrences(html.slice(start, end), BASE_URL_PLACEHOLDER) !== occurrences(html, BASE_URL_PLACEHOLDER)
  ) {
    throw new RangeError(RENDER_PAGE_MESSAGE);
  }
  if (occurrences(html, YEAR_PLACEHOLDER) !== 1 || html.indexOf(YEAR_PLACEHOLDER) < end + SEO_BLOCK_END.length) {
    throw new RangeError(RENDER_YEAR_MESSAGE);
  }
  if (!YEAR_PATTERN.test(year)) {
    throw new RangeError(RENDER_YEAR_MESSAGE);
  }
  let page;
  if (baseUrl === null) {
    page = html.slice(0, start) + html.slice(end + SEO_BLOCK_END.length);
  } else {
    page = html.split(BASE_URL_PLACEHOLDER).join(baseUrl);
  }
  return page.split(YEAR_PLACEHOLDER).join(year);
}

// Bytet görs en gång med en funktion, så att insatt text aldrig söks igenom och $& i den
// inte betyder något. {{BASE_URL}} och {{YEAR}} sätts in av renderPage.
export function fillTemplate(template, values) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (placeholder, name) =>
    (Object.hasOwn(values, name) ? values[name] : placeholder));
}

export const PUBLISHER = Object.freeze({ '@type': 'Organization', name: SITE_NAME, url: `${BASE_URL_PLACEHOLDER}/` });

// < byts, så att </script> i en titel inte avslutar elementet.
export function jsonLdScript(data) {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

// En länk på en egen rad, från [sökväg, text].
export function linkRow([href, text]) {
  return `<p><a href="${href}">${text}</a></p>`;
}

const HERO_SHARE = Object.freeze({
  path: '/bilder/hero.png',
  width: 1920,
  height: 1080,
  alt: 'En mobil med appens månadsvy: vad som är kvar att leva på i oktober, och hyran, maten och en elräkning som förfaller om fyra dagar.'
});

// Bilden som visas när sidan delas. share är { path, heading } för sidans egen bild, och
// null ger hero-bilden.
export function shareTags(share) {
  const { path, width, height, alt } = share === null ? HERO_SHARE : {
    path: share.path,
    width: 1200,
    height: 630,
    alt: `Rubriken ${share.heading} på ljusblå bakgrund, med loggan för ${SITE_NAME}.`
  };
  return [
    ['image', `${BASE_URL_PLACEHOLDER}${path}`],
    ['image:type', 'image/png'],
    ['image:width', width],
    ['image:height', height],
    ['image:alt', escapeHtml(alt)]
  ].map(([name, value]) => `<meta property="og:${name}" content="${value}" />`).join('\n    ');
}

// Bilden för en av sidorna i src/web/bilder: delning-<sista ledet>.png.
export function pageShare(pathname, heading) {
  return { path: `/bilder/delning-${pathname.split('/').at(-1)}.png`, heading };
}

// extraPaths är sökvägarna till räknarna och sedan artiklarna, sist.
export function sitemapXml(baseUrl, extraPaths = []) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...[...INDEXED_PATHS, ...extraPaths].map((path) => `  <url><loc>${baseUrl}${path}</loc></url>`),
    '</urlset>'
  ];
  return lines.map((line) => `${line}\n`).join('');
}
