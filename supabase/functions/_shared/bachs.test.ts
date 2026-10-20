// Run with: npm run test:functions
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { checkoutSessionBody, decimalToKobo, koboToDecimal, paymentFromEvent, verifyBachsSignature } from './bachs.ts';

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null });
const sign = (secret: string, t: number, body: string) => createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

test('naira amounts convert exactly, with no float rounding', () => {
  assert.equal(koboToDecimal(3600000), '36000.00');
  assert.equal(koboToDecimal(5), '0.05');
  assert.equal(koboToDecimal(123456789012345n), '1234567890123.45');
  assert.equal(decimalToKobo('75000.00'), 7500000n);
  assert.equal(decimalToKobo('0.1'), 10n);
  assert.equal(decimalToKobo('19.99'), 1999n);
  for (const bad of ['-5.00', '1.234', '1e5', '', '12,000.00', 75000, null]) {
    assert.equal(decimalToKobo(bad), null, `should reject ${String(bad)}`);
  }
});

test('signature: valid V2 passes, wrong secret, tampered body and stale timestamp fail', async () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'collection.succeeded' });
  const now = 1_790_000_000;
  const good = sign('whsec_a', now, body);
  const v2 = (sig: string, t = now) => headers({ 'x-bachs-signature-v2': `t=${t},v1=${sig}` });

  assert.equal(await verifyBachsSignature(body, v2(good), ['whsec_a'], now), true);
  assert.equal(await verifyBachsSignature(body, v2(good), ['whsec_b'], now), false);
  assert.equal(await verifyBachsSignature(body + ' ', v2(good), ['whsec_a'], now), false);
  assert.equal(await verifyBachsSignature(body, v2(good), ['whsec_a'], now + 301), false);
  assert.equal(await verifyBachsSignature(body, headers({}), ['whsec_a'], now), false);
});

test('signature: during secret rotation any listed v1 matches', async () => {
  const body = '{"id":"evt_2"}';
  const now = 1_790_000_000;
  const h = headers({ 'x-bachs-signature-v2': `t=${now},v1=${sign('old', now, body)},v1=${sign('new', now, body)}` });
  assert.equal(await verifyBachsSignature(body, h, ['new'], now), true);
  assert.equal(await verifyBachsSignature(body, h, ['old'], now), true);
});

test('signature: legacy V1 headers still verify', async () => {
  const body = '{"id":"evt_3"}';
  const now = 1_790_000_000;
  const h = headers({ 'x-bachs-timestamp': String(now), 'x-bachs-signature': sign('s', now, body) });
  assert.equal(await verifyBachsSignature(body, h, ['s'], now), true);
});

test('collection.succeeded maps to the order reference, charge id and kobo', () => {
  const p = paymentFromEvent({
    id: 'evt_9', type: 'collection.succeeded',
    data: { charge_id: 'ch_1', checkout_id: 'chk_1', reference: 'WRK-4F2A91C0', status: 'SUCCEEDED', amount: '36000.00', currency: 'NGN' },
  });
  assert.deepEqual(p, { eventId: 'evt_9', orderReference: 'WRK-4F2A91C0', paymentReference: 'ch_1', amountKobo: 3600000n });
});

test('overpaid settles at the amount due and notes the refund', () => {
  const p = paymentFromEvent({
    id: 'evt_10', type: 'collection.succeeded',
    data: { charge_id: 'ch_2', reference: 'WRK-1', status: 'OVERPAID', amount: '36500.00', expected_amount: '36000.00', overpaid_amount: '500.00', currency: 'NGN' },
  });
  assert.equal(p?.amountKobo, 3600000n);
  assert.match(p?.note ?? '', /Overpaid by 500\.00/);
});

test('underpaid and wrong currency are passed through so the order is flagged, not filled', () => {
  const under = paymentFromEvent({ id: 'e', type: 'collection.underpaid', data: { charge_id: 'c', reference: 'WRK-2', amount: '30000.00', currency: 'NGN' } });
  assert.equal(under?.amountKobo, 3000000n);
  const usd = paymentFromEvent({ id: 'e2', type: 'collection.succeeded', data: { charge_id: 'c2', reference: 'WRK-3', amount: '24.00', currency: 'USD' } });
  assert.equal(usd?.amountKobo, -1n);
});

test('events that are not payments for our orders are ignored', () => {
  assert.equal(paymentFromEvent({ id: 'e', type: 'checkout.expired', data: { reference: 'WRK-1' } }), null);
  assert.equal(paymentFromEvent({ id: 'e', type: 'collection.succeeded', data: { amount: '10.00', currency: 'NGN' } }), null); // virtual account deposit, no reference
  assert.equal(paymentFromEvent({ type: 'collection.succeeded', data: { reference: 'WRK-1', amount: '10.00', currency: 'NGN' } }), null); // no event id
});

test('null charge_id (test webhook) falls back to the checkout id', () => {
  const p = paymentFromEvent({ id: 'evt_t', type: 'collection.succeeded', data: { charge_id: null, checkout_id: 'chk_9', reference: 'WRK-9', amount: '1.00', currency: 'NGN' } });
  assert.equal(p?.paymentReference, 'chk_9');
});

test('checkout body charges the exact subtotal in NGN and returns to the tracking page', () => {
  const b = checkoutSessionBody({
    orderReference: 'WRK-4F2A91C0', subtotalKobo: 3600000n, merchantSlug: 'ada-beads',
    trackingToken: 'abc123', siteUrl: 'https://woriki.pages.dev/', expiresInMinutes: 14.6,
  });
  assert.deepEqual(b.pricing, { currency: 'NGN', amount: '36000.00' });
  assert.equal(b.reference, 'WRK-4F2A91C0');
  assert.equal(b.success_url, 'https://woriki.pages.dev/t/abc123');
  assert.equal(b.cancel_url, 'https://woriki.pages.dev/s/ada-beads');
  assert.equal(b.expires_in_minutes, 14);
  assert.deepEqual(b.payment_method_types, ['NGN_CARD', 'NGN_BANK_TRANSFER']);
});

test('connect: account body asks for NGN cards, transfers and payouts under the right personas', async () => {
  const { connectAccountBody } = await import('./bachs.ts');
  const b = connectAccountBody({ email: 'ada@example.com', storeName: 'Ada Beads', merchantId: 'm1' });
  assert.equal(b.country, 'NG');
  assert.deepEqual(Object.keys(b.configuration.merchant.capabilities), ['ngn_card_collection', 'bank_transfer']);
  assert.deepEqual(Object.keys(b.configuration.recipient.capabilities), ['payouts', 'transfers']);
});

test('connect: capability events are read, other events ignored', async () => {
  const { capabilityFromEvent } = await import('./bachs.ts');
  assert.deepEqual(capabilityFromEvent({ type: 'capability.updated', account: 'acct_1', data: { account: 'acct_1', capability: 'payouts', status: 'active' } }),
    { account: 'acct_1', capability: 'payouts', status: 'active' });
  assert.equal(capabilityFromEvent({ type: 'collection.succeeded', data: {} }), null);
});

test('platform fee: basis points, floored, zero by default, capped at 20%', async () => {
  const { platformFeeKobo } = await import('./bachs.ts');
  assert.equal(platformFeeKobo(1000000n, 0), 0n);
  assert.equal(platformFeeKobo(1000000n, 150), 15000n);
  assert.equal(platformFeeKobo(999n, 150), 14n);
  assert.equal(platformFeeKobo(1000000n, 99999), 200000n);
});
