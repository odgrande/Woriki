import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheapestOf, notBookable } from './courier.ts';

test('only paid delivery orders without a courier can be booked', () => {
  const base = { status: 'paid', courier_order_id: null, delivery: { method: 'delivery', address: '9 Allen Ave' } };
  assert.equal(notBookable(base), null);
  assert.equal(notBookable({ ...base, status: 'packaged' }), null);
  assert.match(notBookable({ ...base, status: 'pending_payment' })!, /paid/);
  assert.match(notBookable({ ...base, courier_order_id: 'SB-1' })!, /already booked/);
  assert.match(notBookable({ ...base, delivery: { method: 'pickup' } })!, /no delivery address/);
});

test('the cheapest courier is the one Shipbubble marks, else the lowest fee', () => {
  const couriers = [
    { courier_id: 'gig', service_code: 'a', name: 'GIG', fee_kobo: 350000 },
    { courier_id: 'kwik', service_code: 'b', name: 'Kwik', fee_kobo: 250000 },
  ];
  assert.equal(cheapestOf({ ok: true, request_token: 't', couriers, cheapest: 'gig' })!.name, 'GIG');
  assert.equal(cheapestOf({ ok: true, request_token: 't', couriers })!.name, 'Kwik');
  assert.equal(cheapestOf({ ok: true, request_token: 't', couriers: [] }), null);
});
