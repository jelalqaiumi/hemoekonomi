// robots.txt, sitemap.xml och SEO-blocket i sidorna (ARKITEKTUR.md del 11).
// Basadressen kommer alltid från publicBaseUrl i public-url.js och skickas in som
// argument.
export const BASE_URL_PLACEHOLDER = '{{BASE_URL}}';
export const SEO_BLOCK_START = '<!-- seo:start -->';
export const SEO_BLOCK_END = '<!-- seo:end -->';
export const INDEXED_PATHS = Object.freeze(['/', '/integritet']);
export const NOINDEX_PATHS = Object.freeze(['/app']);
export const ROBOTS_RULES = Object.freeze(['User-agent: *', 'Disallow: /api', 'Disallow: /healthz']);

export function robotsTxt(baseUrl) {
  if (typeof baseUrl === 'string') {
    return ROBOTS_RULES.join('\n') + '\n\n' + `Sitemap: ${baseUrl}/sitemap.xml` + '\n';
  }
  return ROBOTS_RULES.join('\n') + '\n';
}

const RENDER_PAGE_MESSAGE = 'renderPage kräver exakt ett SEO-block och platshållaren bara inuti det.';

function occurrences(text, part) {
  return text.split(part).length - 1;
}

export function renderPage(html, baseUrl) {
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
  if (baseUrl === null) {
    return html.slice(0, start) + html.slice(end + SEO_BLOCK_END.length);
  }
  return html.split(BASE_URL_PLACEHOLDER).join(baseUrl);
}

export function sitemapXml(baseUrl) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...INDEXED_PATHS.map((path) => `  <url><loc>${baseUrl}${path}</loc></url>`),
    '</urlset>'
  ];
  return lines.map((line) => `${line}\n`).join('');
}
