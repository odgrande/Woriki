import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksForPayment } from './messages.ts';

test('messages that ask for money outside the checkout are spotted', () => {
  for (const t of ['Pay into 0123456789 GTB', 'Send me your account details', 'transfer to my Opay', 'pay to Moniepoint 8031234567', 'Acct: 2087654321'])
    assert.ok(asksForPayment(t), t);
  for (const t of ['Your beads are packed', 'Delivery tomorrow by 4pm', 'Call 08031234567 when you arrive'])
    assert.ok(!asksForPayment(t), t);
});
