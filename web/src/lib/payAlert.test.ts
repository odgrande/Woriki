import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPayment, readAlert } from './payAlert.ts';

test('reads Nigerian bank alerts', () => {
  assert.deepEqual(readAlert('Acct:012****789 Amt:NGN150,000.00 CR Desc:TRF FROM CHIDI OKAFOR Avail Bal:NGN2,350,120.55 Date:12-Nov-2026'),
    { amountKobo: 15_000_000, credit: true, from: 'CHIDI OKAFOR', ref: null, phone: null });
  const b = readAlert('Credit Alert! Amt: NGN 90,000.00 Acc: 01****5678 Desc: NIP/MAMA NGOZI STORES Bal: NGN 1,200,000.00');
  assert.equal(b.amountKobo, 9_000_000); assert.equal(b.credit, true);
  const c = readAlert('You have received ₦45,000.00 from Emeka Obi. Your new balance is ₦310,000.00');
  assert.equal(c.amountKobo, 4_500_000); assert.equal(c.from, 'Emeka Obi');
  const d = readAlert('Txn: Credit, Amount: N250,000.00, From: Bisi Adeyemi, Ref: 0923');
  assert.equal(d.amountKobo, 25_000_000); assert.equal(d.from, 'Bisi Adeyemi');
  // A debit is not a payment to the store.
  assert.equal(readAlert('Acct:012****789 Amt:NGN20,000.00 DR Desc:POS PURCHASE Avail Bal:NGN100,000.00').credit, false);
  // The balance is never taken for the payment.
  assert.equal(readAlert('Avail Bal: NGN500,000.00 Credit Amt: NGN12,500.00').amountKobo, 1_250_000);
  assert.equal(readAlert('hello').amountKobo, null);
});

test('reads an order number or a phone number the buyer put in the narration', () => {
  const a = readAlert('Amt:NGN150,000.00 CR Desc:TRF FROM CHIDI OKAFOR WRK-7Q4K2 Avail Bal:NGN2,000.00');
  assert.equal(a.ref, 'WRK-7Q4K2'); assert.equal(a.from, 'CHIDI OKAFOR');
  assert.equal(readAlert('Credit NGN 90,000.00 narration: inv 0012 mama ngozi').ref, 'INV-0012');
  assert.equal(readAlert('Credit NGN 90,000.00 Desc: 08031234567 payment').phone, '08031234567');
  assert.equal(readAlert('Credit NGN 90,000.00 Desc: +2348031234567').phone, '08031234567');
  // An account number is not a phone number.
  assert.equal(readAlert('Acct:0123456789 Amt:NGN90,000.00 CR').phone, null);
});

test('finds the order or invoice the money is for, at the agreed price', () => {
  const orders = [
    { id: 'o1', reference: 'WRK-AAAA1', dueKobo: 15_000_000, buyer: 'Chidi Okafor', phone: '08031112222' },
    { id: 'o2', reference: 'WRK-BBBB2', dueKobo: 15_000_000, buyer: 'Tunde', phone: '08033334444' },
    { id: 'o3', reference: 'WRK-CCCC3', dueKobo: 9_000_000, buyer: 'Bisi', phone: null },
  ];
  const invoices = [{ id: 'i1', number: 'INV-0012', dueKobo: 32_500_000, buyer: 'Mama Ngozi', phone: '08055556666' }];
  // The same amount: both ₦150,000 orders show; the sender's name puts Chidi first.
  assert.deepEqual(matchPayment(15_000_000, orders, invoices, 'CHIDI OKAFOR').map((x) => [x.id, x.how]), [['o1', 'exact'], ['o2', 'exact']]);
  // Without a name, both still show, for the seller to tap the right buyer.
  assert.deepEqual(matchPayment(15_000_000, orders, invoices).map((x) => x.id), ['o1', 'o2']);
  // The order number in the narration wins, even when the amount is different.
  assert.deepEqual(matchPayment(15_300_000, orders, invoices, null, 'WRK-BBBB2').map((x) => [x.id, x.how]), [['o2', 'ref']]);
  // The buyer's phone in the narration.
  assert.equal(matchPayment(15_000_000, orders, invoices, null, null, '2348033334444')[0].id, 'o2');
  // A bit more from the same buyer: delivery agreed in the chat.
  assert.deepEqual(matchPayment(15_300_000, orders, invoices, 'Chidi Okafor').map((x) => [x.id, x.how]), [['o1', 'name']]);
  // An invoice's balance, and part of it from the same buyer.
  assert.equal(matchPayment(32_500_000, orders, invoices)[0].id, 'i1');
  assert.equal(matchPayment(10_000_000, orders, invoices, 'MAMA NGOZI STORES')[0].how, 'part');
  assert.deepEqual(matchPayment(1_234_500, orders, invoices), []);
});

test('an amount typed by the trader (app alerts cannot be copied)', () => {
  assert.deepEqual(readAlert('150000'), { amountKobo: 15_000_000, credit: true, from: null, ref: null, phone: null });
  assert.equal(readAlert(' 150,000 ').amountKobo, 15_000_000);
  assert.equal(readAlert('₦150,000.50').amountKobo, 15_000_050);
  assert.equal(readAlert('0').amountKobo, null);
  assert.equal(readAlert('hello 150000').amountKobo, null);
});
