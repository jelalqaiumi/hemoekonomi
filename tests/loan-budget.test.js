import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';

import { loanBudgetDraft, loanPlan } from '../src/core/loan.js';
import { closeDatabase, getDatabase, readRows } from '../src/server/db.js';
import { createServer } from '../src/server/server.js';

// ARKITEKTUR.md del 13, spec delsteg 6, (LB8) och (LB9): lånet från räknaren i
// budgeten, mot en riktig server och en databas i minnet.

const MILJO = { HEMOCHEKONOMI_DB_FILE: ':memory:', DATABASE_URL: undefined, APP_URL: undefined, NODE_ENV: undefined };

function sattMiljo(varden) {
  for (const [name, value] of Object.entries(varden)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

async function startaServern(t) {
  const tidigare = Object.fromEntries(Object.keys(MILJO).map((name) => [name, process.env[name]]));
  sattMiljo(MILJO);
  const server = createServer();
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
    await closeDatabase();
    sattMiljo(tidigare);
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();

  const anropa = (method, path, { body, cookie } = {}) => new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json', ...(cookie === undefined ? {} : { Cookie: cookie }) };
    const req = http.request({ host: '127.0.0.1', port, method, path, agent: false, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (del) => {
        text += del;
      });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });

  const registrera = async (email) => {
    const svar = await anropa('POST', '/api/auth/registrera', { body: { email, password: 'ett-langt-losenord' } });
    assert.equal(svar.status, 201, svar.text);
    return svar.headers['set-cookie'][0].split(';')[0];
  };

  const lanen = async (month, cookie) => {
    const svar = await anropa('GET', `/api/manad/${month}`, { cookie });
    assert.equal(svar.status, 200, svar.text);
    return JSON.parse(svar.text).items.map(({ name, kind, amountOre, category }) => ({ name, kind, amountOre, category }));
  };

  return { anropa, registrera, lanen };
}

function utkastet() {
  const plan = loanPlan({ loanOre: 1000000, rateHundredths: 800, months: 10, setupFeeOre: 0, monthlyFeeOre: 0 });
  return loanBudgetDraft({ name: 'Soffa', startMonth: '2026-12', plan, months: 10 }).value;
}

const SOFFAN = { name: 'Soffa', kind: 'expense', amountOre: 103703, category: 'loan' };

test('(LB8) lånet finns med samma belopp från första till och med sista månaden', async (t) => {
  const { anropa, registrera, lanen } = await startaServern(t);
  const cookie = await registrera('anna@example.se');
  const { month, body } = utkastet();
  const svar = await anropa('POST', `/api/mallar/${month}`, { body, cookie });
  assert.equal(svar.status, 201, svar.text);

  for (const manad of ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09']) {
    assert.deepEqual(await lanen(manad, cookie), [SOFFAN], manad);
  }
  for (const manad of ['2026-11', '2027-10']) {
    assert.deepEqual(await lanen(manad, cookie), [], manad);
  }
});

test('(LB9) lånet syns bara för kontot som lade till det, och utan session skapas inget', async (t) => {
  const { anropa, registrera, lanen } = await startaServern(t);
  const anna = await registrera('anna@example.se');
  const berit = await registrera('berit@example.se');
  const { body } = utkastet();

  const utan = await anropa('POST', '/api/mallar/2026-12', { body });
  assert.equal(utan.status, 401);
  assert.deepEqual(await readRows(getDatabase(), 'SELECT id FROM templates', []), []);

  assert.equal((await anropa('POST', '/api/mallar/2026-12', { body, cookie: anna })).status, 201);
  assert.deepEqual(await lanen('2026-12', anna), [SOFFAN]);
  for (const manad of ['2026-11', '2026-12', '2027-04', '2027-09', '2027-10']) {
    assert.deepEqual(await lanen(manad, berit), [], manad);
  }
});
