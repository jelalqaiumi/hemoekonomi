import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const PAGE = await fs.readFile(new URL('../../src/artiklar/saknas.html', import.meta.url), 'utf8');

// Svaret för en okänd adress (ARKITEKTUR.md, "Rättningar efter slutprovet som användare"):
// sidan för en sidadress, ingen kropp för en fil. rawPath är sökvägen som skickades.
export function assertUnknown({ status, headers, body }, rawPath) {
  const { pathname } = new URL(rawPath, 'http://127.0.0.1');
  const isFile = pathname.startsWith('/core/') || pathname.startsWith('/bilder/') || pathname.split('/').at(-1).includes('.');
  assert.deepEqual(
    [status, headers['content-type'], headers['x-robots-tag'], String(body)],
    isFile ? [404, undefined, undefined, ''] : [404, 'text/html; charset=utf-8', 'noindex', PAGE],
    rawPath
  );
}
