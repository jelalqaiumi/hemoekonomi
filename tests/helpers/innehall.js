import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { closeDatabase } from '../../src/server/db.js';
import { createRequestHandler, createServer } from '../../src/server/server.js';

// Provkataloger och servern för innehållet i ordlistan, checklistorna och tipsen.

const tomt = Object.freeze({ dir: '', read: async () => [] });
export const TOMMA_LAGER = Object.freeze({ articles: tomt, glossary: tomt, checklists: tomt, tips: tomt, reviews: tomt });

function setEnv(values) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

export function useEnv(t, values = {}) {
  const wanted = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, NODE_ENV: undefined, APP_URL: undefined, ...values };
  const previous = Object.fromEntries(Object.keys(wanted).map((name) => [name, process.env[name]]));
  setEnv(wanted);
  t.after(async () => {
    await closeDatabase();
    setEnv(previous);
  });
}

// Datorns språk kan vara svenska. En sortering som inte säger 'sv' blir här engelsk,
// så att den ger fel ordning på varje dator.
export function utanSvensktForval(t) {
  const { localeCompare } = String.prototype;
  String.prototype.localeCompare = function (other, locales = 'en', options) {
    return localeCompare.call(this, other, locales, options);
  };
  t.after(() => { String.prototype.localeCompare = localeCompare; });
}

// Loggraderna i stället för på skärmen.
export function useLog(t) {
  const rader = [];
  const tidigare = console.error;
  console.error = (...delar) => rader.push(delar.join(' '));
  t.after(() => { console.error = tidigare; });
  return rader;
}

export async function provkatalog(t, filer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hemochekonomi-prov-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const [namn, innehall] of Object.entries(filer)) {
    await fs.writeFile(path.join(dir, namn), innehall);
  }
  return dir;
}

export function hamta(port, rawPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, agent: false, headers }, (res) => {
      const delar = [];
      res.on('data', (del) => delar.push(del));
      res.on('error', reject);
      res.on('end', () => {
        const raw = Buffer.concat(delar);
        resolve({ status: res.statusCode, headers: res.headers, raw, body: raw.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

// stores är lagren som ska användas i stället för projektets egna filer.
export async function startaServer(t, stores, today = () => '2026-12-28') {
  const server = createServer(createRequestHandler(today, stores));
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  return { bas: `http://127.0.0.1:${port}`, get: (rawPath, headers) => hamta(port, rawPath, headers) };
}
