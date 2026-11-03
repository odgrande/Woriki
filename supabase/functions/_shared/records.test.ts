import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordsCsv, toBase64 } from './records.ts';

test('monthly records: a spreadsheet with naira amounts, a total line, and no formulas', () => {
  const csv = recordsCsv([
    { day: '2026-10-02', kind: 'Website order', reference: 'WRK-1A2B', buyer: 'Ada Obi', items: '2 × Gold earrings (Gold)', amount_kobo: 900000, cost_kobo: 600000, profit_kobo: 300000, note: 'delivered' },
    { day: '2026-10-03', kind: 'Stall sale', reference: null, buyer: null, items: '1 × Beads', amount_kobo: '250000', cost_kobo: null, profit_kobo: null, note: null },
    { day: '2026-10-04', kind: 'Invoice payment', reference: 'INV-0007', buyer: '=HYPERLINK("x")', items: null, amount_kobo: 500000, cost_kobo: null, profit_kobo: null, note: 'cash' },
  ]);
  const lines = csv.replace('﻿', '').trim().split('\r\n');
  assert.equal(lines[0], 'Date,Type,Reference,Buyer,Items,Amount (₦),Cost (₦),Profit (₦),Note');
  assert.equal(lines[1], '2026-10-02,Website order,WRK-1A2B,Ada Obi,2 × Gold earrings (Gold),9000.00,6000.00,3000.00,delivered');
  assert.match(lines[3], /"'=HYPERLINK\(""x""\)"/, 'a buyer name that looks like a formula stays text');
  assert.match(lines[4], /Total sales,,,,11500\.00,,3000\.00/, 'invoice payments are not added to sales twice');
  assert.equal(Buffer.from(toBase64('₦ ok'), 'base64').toString('utf8'), '₦ ok');
});
