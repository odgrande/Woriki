import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { lagosDate, packageItems, updateFromShipbubble, verifyShipbubbleSignature } from './shipbubble.ts';

const KEY = 'sb_sandbox_abc';
const body = JSON.stringify({ event: 'shipment.status.changed', order_id: 'SB-1', status: 'in_transit' });

test('webhook signature: HMAC-SHA512 of the raw body with the store key', async () => {
  const sig = createHmac('sha512', KEY).update(body).digest('hex');
  assert.equal(await verifyShipbubbleSignature(body, sig, KEY), true);
  assert.equal(await verifyShipbubbleSignature(body, sig.toUpperCase(), KEY), true);
  assert.equal(await verifyShipbubbleSignature(body + ' ', sig, KEY), false);
  assert.equal(await verifyShipbubbleSignature(body, sig, 'other-key'), false);
  assert.equal(await verifyShipbubbleSignature(body, null, KEY), false);
});

test('status change becomes an update with courier, waybill, place and tracking link', () => {
  const u = updateFromShipbubble({
    event: 'shipment.status.changed', order_id: 'SB-6BAD', status: 'picked_up',
    courier: { name: 'GIG Logistics', tracking_code: 'GIG-48213' },
    ship_from: { address: 'Martins St, Lagos Island, Lagos, Nigeria', latitude: 6.455, longitude: 3.389 },
    ship_to: { address: 'Ring Rd, Ibadan, Oyo, Nigeria', latitude: 7.377, longitude: 3.947 },
    events: [{ location: 'Ojota park', message: 'Picked up by rider', captured: '2026-10-21T10:00:00Z', latitude: 6.58, longitude: 3.38 }],
    tracking_url: 'https://shipbubble.com/track/SB-6BAD',
  })!;
  assert.equal(u.status, 'picked_up');
  assert.equal(u.courier, 'GIG Logistics');
  assert.equal(u.waybill, 'GIG-48213');
  assert.equal(u.note, 'Picked up by rider');
  assert.deepEqual(u.location, { lat: 6.58, lng: 3.38, label: 'Ojota park', at: '2026-10-21T10:00:00Z' });
  assert.equal(u.shipTo?.lat, 7.377);
  assert.equal(u.trackingUrl, 'https://shipbubble.com/track/SB-6BAD');
});

test('unknown payloads and unsafe links are ignored', () => {
  assert.equal(updateFromShipbubble({ event: 'wallet.threshold.alert' }), null);
  const u = updateFromShipbubble({ order_id: 'SB-2', status: 'pending', tracking_url: 'javascript:alert(1)', ship_from: { latitude: 0, longitude: 0 } })!;
  assert.equal(u.trackingUrl, null);
  assert.equal(u.shipFrom, null);
  assert.equal(updateFromShipbubble({ event: 'shipment.cancelled', order_id: 'SB-3' })!.status, 'cancelled');
});

test('package items and Lagos dates', () => {
  assert.deepEqual(packageItems([{ name: 'Hoops', quantity: 2, unit_price_kobo: 450000 }]),
    [{ name: 'Hoops', description: 'Hoops', unit_weight: '0.2', unit_amount: '4500', quantity: '2' }]);
  assert.equal(lagosDate(new Date('2026-10-21T23:30:00Z')), '2026-10-22');
});
