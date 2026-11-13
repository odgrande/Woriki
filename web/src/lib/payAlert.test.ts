import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPayment, payExact, payTag, readAlert } from './payAlert.ts';

test('every order gets the same small tag everywhere', () => {
  const t = payTag('WRK-7Q4K2');
  assert.equal(t, payTag('WRK-7Q4K2'));
  assert.ok(t >= 100 && t <= 9900 && t % 100 === 0);
  assert.equal(payExact(15_000_000, 'WRK-7Q4K2'), 15_000_000 + t);
  // Spread out: 300 references use most of the 99 tags.
  const seen = new Set(Array.from({ length: 300 }, (_, i) => payTag(`WRK-${i.toString(36).toUpperCase()}`)));
  assert.ok(seen.size > 85);
});

test('reads Nigerian bank alerts', () => {
  assert.deepEqual(readAlert('Acct:012****789 Amt:NGN150,014.00 CR Desc:TRF FROM CHIDI OKAFOR Avail Bal:NGN2,350,120.55 Date:12-Nov-2026'),
    { amountKobo: 15_001_400, credit: true, from: 'CHIDI OKAFOR' });
  const b = readAlert('Credit Alert! Amt: NGN 90,000.00 Acc: 01****5678 Desc: NIP/MAMA NGOZI STORES Bal: NGN 1,200,000.00');
  assert.equal(b.amountKobo, 9_000_000); assert.equal(b.credit, true);
  const c = readAlert('You have received ₦45,087.00 from Emeka Obi. Your new balance is ₦310,000.00');
  assert.deepEqual(c, { amountKobo: 4_508_700, credit: true, from: 'Emeka Obi' });
  const d = readAlert('Txn: Credit, Amount: N250,031.00, From: Bisi Adeyemi, Ref: 0923');
  assert.equal(d.amountKobo, 25_003_100); assert.equal(d.from, 'Bisi Adeyemi');
  // A debit is not a payment to the store.
  assert.equal(readAlert('Acct:012****789 Amt:NGN20,000.00 DR Desc:POS PURCHASE Avail Bal:NGN100,000.00').credit, false);
  // The balance is never taken for the payment.
  assert.equal(readAlert('Avail Bal: NGN500,000.00 Credit Amt: NGN12,500.00').amountKobo, 1_250_000);
  assert.equal(readAlert('hello').amountKobo, null);
});

test('finds the order or invoice the money is for', () => {
  const orders = [
    { id: 'o1', reference: 'WRK-AAAA1', dueKobo: 15_000_000, buyer: 'Chidi Okafor' },
    { id: 'o2', reference: 'WRK-BBBB2', dueKobo: 15_000_000, buyer: 'Tunde' },
    { id: 'o3', reference: 'WRK-CCCC3', dueKobo: 9_000_000, buyer: 'Bisi' },
  ];
  const invoices = [{ id: 'i1', number: 'INV-0012', dueKobo: 32_500_000, buyer: 'Mama Ngozi' }];
  const exact = payExact(15_000_000, 'WRK-AAAA1');
  const m = matchPayment(exact, orders, invoices);
  assert.equal(m[0].id, 'o1'); assert.equal(m[0].how, 'exact');
  // Paid with a ₦3,000 delivery fee agreed in the chat: still found by its tag.
  assert.equal(matchPayment(exact + 300_000, orders, invoices).find((x) => x.id === 'o1')?.how, 'tag');
  // Paid the plain amount: both ₦150,000 orders fit; the sender's name puts Chidi first.
  const plain = matchPayment(15_000_000, orders, invoices, 'CHIDI OKAFOR');
  assert.deepEqual(plain.map((x) => x.id), ['o1', 'o2']);
  // An invoice's balance, and part of it from the same buyer.
  assert.equal(matchPayment(32_500_000, orders, invoices)[0].id, 'i1');
  assert.equal(matchPayment(10_000_000, orders, invoices, 'MAMA NGOZI STORES')[0].how, 'part');
  assert.deepEqual(matchPayment(1_234_500, orders, invoices), []);
});

test('an amount typed by the trader (app alerts cannot be copied)', () => {
  assert.deepEqual(readAlert('150014'), { amountKobo: 15_001_400, credit: true, from: null });
  assert.equal(readAlert(' 150,014 ').amountKobo, 15_001_400);
  assert.equal(readAlert('₦150,014.50').amountKobo, 15_001_450);
  assert.equal(readAlert('0').amountKobo, null);
  assert.equal(readAlert('hello 150014').amountKobo, null);
});
