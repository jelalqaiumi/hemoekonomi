import { isProduction } from './auth.js';

// Ägare av den publika basadressen (ARKITEKTUR.md del 11, beslut 2). Ingen annan
// fil i src läser APP_URL. Svaret är null eller en sträng som matchar
// ORIGIN_PATTERN, alltså bara tecknen a-z 0-9 . - : /, och behöver därför ingen
// escapning där det skrivs in i HTML, robots.txt eller sitemap.xml.
export const LOCAL_FALLBACK_ORIGIN = 'http://127.0.0.1:3000';
export const ORIGIN_PATTERN = /^https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/;

export function publicBaseUrl(req) {
  const configured = typeof process.env.APP_URL === 'string' ? process.env.APP_URL.trim() : '';
  if (configured !== '') {
    let url;
    try {
      url = new URL(configured);
    } catch {
      return null;
    }
    if (url.username !== '' || url.password !== '') {
      return null;
    }
    if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
      return null;
    }
    if (url.protocol !== 'https:' && isProduction()) {
      return null;
    }
    if (!ORIGIN_PATTERN.test(url.origin)) {
      return null;
    }
    return url.origin;
  }
  if (isProduction()) {
    return null;
  }
  const candidate = `http://${String(req?.headers?.host).toLowerCase()}`;
  if (typeof req?.headers?.host === 'string' && ORIGIN_PATTERN.test(candidate)) {
    return candidate;
  }
  return LOCAL_FALLBACK_ORIGIN;
}
