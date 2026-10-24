import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerFee, cleanAddress, DEFAULT_MARKUP, pickAfterPayment, readMarkup } from './delivery.ts';

test('the buyer pays the courier price plus Woriki’s markup, rounded up to ₦10', () => {
  assert.equal(buyerFee(250000, { flat_kobo: 20000, percent: 0 }), 270000);      // ₦2,500 + ₦200 = ₦2,700
  assert.equal(buyerFee(250000, { flat_kobo: 0, percent: 10 }), 275000);         // + 10%
  assert.equal(buyerFee(250050, { flat_kobo: 0, percent: 0 }), 251000);          // ₦2,500.50 rounds up to ₦2,510
  assert.equal(buyerFee(199999, { flat_kobo: 15000, percent: 5 }), 225000);
  assert.ok(buyerFee(123456, { flat_kobo: 0, percent: 0 }) >= 123456);           // never below cost
});

test('a broken markup setting falls back to ₦200 flat', () => {
  assert.deepEqual(readMarkup(null), DEFAULT_MARKUP);
  assert.deepEqual(readMarkup({ flat_kobo: -1, percent: 0 }), DEFAULT_MARKUP);
  assert.deepEqual(readMarkup({ flat_kobo: 30000, percent: 99 }), DEFAULT_MARKUP);
  assert.deepEqual(readMarkup({ flat_kobo: 30000, percent: 2.5 }), { flat_kobo: 30000, percent: 2.5 });
});

test('after payment: the chosen courier if still covered, else the cheapest covered one, else none', () => {
  const offers = [
    { courier_id: 'gig', service_code: 'a', name: 'GIG', cost_kobo: 260000 },
    { courier_id: 'kwik', service_code: 'b', name: 'Kwik', cost_kobo: 240000 },
    { courier_id: 'dhl', service_code: 'c', name: 'DHL', cost_kobo: 900000 },
  ];
  assert.equal(pickAfterPayment(offers, 'gig', 270000)!.name, 'GIG');
  assert.equal(pickAfterPayment(offers, 'dhl', 270000)!.name, 'Kwik');   // DHL now costs more than the buyer paid
  assert.equal(pickAfterPayment(offers, 'gig', 250000)!.name, 'Kwik');
  assert.equal(pickAfterPayment(offers, 'gig', 100000), null);
});

test('addresses are trimmed and capped the same way everywhere', () => {
  assert.deepEqual(cleanAddress({ address: '  12 Allen Ave ', city: 'Ikeja', state: 'Lagos', extra: 'x' }), { address: '12 Allen Ave', city: 'Ikeja', state: 'Lagos' });
  assert.equal(cleanAddress({ address: 'x'.repeat(500) }).address.length, 200);
  assert.deepEqual(cleanAddress(null), { address: '', city: '', state: '' });
});

test('addresses are written the way Shipbubble can find them', async () => {
  const { fullAddress } = await import('./delivery.ts');
  assert.equal(fullAddress('Shop 12, Balogun Market', 'Lagos Island', 'Lagos'), 'Shop 12, Balogun Market, Lagos Island, Lagos, Nigeria');
  assert.equal(fullAddress('5 Aminu Kano Crescent', 'Wuse 2', 'Abuja (FCT)'), '5 Aminu Kano Crescent, Wuse 2, Abuja, FCT, Nigeria');
  assert.equal(fullAddress('14 Martins Street, Lagos Island, Lagos', 'Lagos Island', 'Lagos'), '14 Martins Street, Lagos Island, Lagos, Nigeria');
  assert.equal(fullAddress('9 Allen Avenue, Ikeja, Lagos, Nigeria'), '9 Allen Avenue, Ikeja, Lagos, Nigeria');
});

test('Shipbubble never gets a seller or buyer email on Woriki Delivery; a store’s own account keeps the buyer’s', async () => {
  const { shipbubbleEmail, WORIKI_SHIPPING_EMAIL } = await import('./delivery.ts');
  assert.equal(WORIKI_SHIPPING_EMAIL, 'shipping@woriki.app');
  assert.equal(shipbubbleEmail(true, 'ada@example.com'), 'shipping@woriki.app');
  assert.equal(shipbubbleEmail(true, null), 'shipping@woriki.app');
  assert.equal(shipbubbleEmail(false, ' ada@example.com '), 'ada@example.com');
  assert.equal(shipbubbleEmail(false, ''), 'shipping@woriki.app');
});
