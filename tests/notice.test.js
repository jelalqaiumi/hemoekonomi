import { test } from 'node:test';
import assert from 'node:assert/strict';

import { noticeText } from '../src/core/notice.js';

// src/core/notice.js, ARKITEKTUR.md del 13, spec delsteg 1 (paket 5).

const OVRIGT = 'Övrigt har delats upp i Övrig fast kostnad och Övrigt. Ditt budgettak gäller nu Övrigt (rörliga utgifter).';

test('noticeText ger texten om Övrigt ordagrant och läser inte månaden', () => {
  assert.equal(noticeText('other_budget_moved', '2026-11'), OVRIGT);
  assert.equal(noticeText('other_budget_moved', '2027-01'), OVRIGT);
});

test('noticeText kastar för en notis den inte känner, före månadens spärr', () => {
  for (const kind of ['bills_counted', 'constructor', 'toString', '', undefined, null, 1n, Symbol('x'), 'OTHER_BUDGET_MOVED']) {
    assert.throws(
      () => noticeText(kind, 'inte en månad'),
      { name: 'RangeError', message: `noticeText känner inte notisen "${String(kind)}".` },
      String(kind)
    );
  }
});

test('noticeText kastar för en månad som inte är ÅÅÅÅ-MM', () => {
  for (const month of ['2026-13', '2026-1', '2026-11-01', '', undefined, null, 202611, 1n, Symbol('x')]) {
    assert.throws(
      () => noticeText('other_budget_moved', month),
      { name: 'RangeError', message: `noticeText kräver en månad på formen ÅÅÅÅ-MM, fick "${String(month)}".` },
      String(month)
    );
  }
});
