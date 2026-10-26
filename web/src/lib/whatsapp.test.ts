import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderUpdate, waLink, waPhone } from './whatsapp.ts';

const store = { name: 'Ada Beads', slug: 'ada' };
const base = { reference: 'WRK-1A2B', tracking_token: 'tok', subtotal_kobo: 1250000, customers: { name: 'Kemi Ade' } };
const origin = 'https://woriki.app';

test('Nigerian numbers become wa.me numbers', () => {
  assert.equal(waPhone('0803 123 4567'), '2348031234567');
  assert.equal(waPhone('+234 803 123 4567'), '2348031234567');
  assert.equal(waLink('08031234567', 'Hi & bye'), 'https://wa.me/2348031234567?text=Hi%20%26%20bye');
  assert.equal(waLink(null, 'x'), 'https://wa.me/?text=x');
});

test('each step has its message, with the tracking link and the buyer’s first name', () => {
  const paid = orderUpdate({ ...base, status: 'paid' }, store, origin);
  assert.equal(paid, 'Hi Kemi, thank you! We have received your payment for order WRK-1A2B (₦12,500). We are packing it now. Track it here: https://woriki.app/t/tok');
  const sent = orderUpdate({ ...base, status: 'dispatched', courier: 'GIG', waybill: 'WB9' }, store, origin);
  assert.match(sent, /on its way with GIG \(waybill WB9\)/);
  assert.match(orderUpdate({ ...base, status: 'packaged', delivery: { method: 'pickup', pickup: 'Balogun shop' } }, store, origin), /ready for you to collect at Balogun shop/);
  assert.match(orderUpdate({ ...base, status: 'packaged', delivery: { method: 'delivery' } }, store, origin), /packed and will be sent soon/);
  assert.match(orderUpdate({ ...base, status: 'delivered' }, store, origin), /Thank you for buying from Ada Beads/);
  assert.match(orderUpdate({ ...base, status: 'pending_payment', payment_url: 'https://pay.example/x' }, store, origin), /Pay here: https:\/\/pay\.example\/x/);
  assert.match(orderUpdate({ ...base, status: 'expired' }, store, origin), /order again here: https:\/\/woriki\.app\/s\/ada/);
});

test('Pidgin, and no name when the buyer gave none', () => {
  assert.equal(orderUpdate({ ...base, status: 'arrived' }, store, origin, 'pcm'),
    'Hello Kemi, your order WRK-1A2B don reach the park. Abeg come carry am, or look out for the delivery. Follow am here: https://woriki.app/t/tok');
  assert.match(orderUpdate({ ...base, customers: null, status: 'paid' }, store, origin), /^Hi, thank you!/);
});
