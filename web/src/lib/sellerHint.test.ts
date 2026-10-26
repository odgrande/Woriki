import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBuyer, readSeller } from './sellerHint.ts';

const store = (o: Record<string, string>) => ({ length: Object.keys(o).length, key: (i: number) => Object.keys(o)[i] ?? null, getItem: (k: string) => o[k] ?? null });

test('the header knows a seller is signed in from the seller sign-in only, never the shopper one', () => {
  assert.equal(readSeller(store({})), null);
  // A shopper signed in to a store is not a seller.
  assert.equal(readSeller(store({ 'woriki-buyer-auth': JSON.stringify({ refresh_token: 'r', user: { email: 'buyer@example.com' } }) })), null);
  const seller = { 'sb-otftabzkboedhzxusxtv-auth-token': JSON.stringify({ refresh_token: 'r', user: { email: 'ada@example.com' } }) };
  assert.deepEqual(readSeller(store(seller)), { email: 'ada@example.com', store: null, slug: null });
  assert.deepEqual(readSeller(store({ ...seller, 'woriki-seller-store': JSON.stringify({ name: 'Ada Beads', slug: 'ada-beads' }) })),
    { email: 'ada@example.com', store: 'Ada Beads', slug: 'ada-beads' });
  // Signed out or broken: shows signed out.
  assert.equal(readSeller(store({ 'sb-x-auth-token': JSON.stringify({ user: { email: 'a@b.co' } }) })), null);
  assert.equal(readSeller(store({ 'sb-x-auth-token': '{not json' })), null);
});

test('a signed-in buyer is read from the shopper session, and only while it can be refreshed', () => {
  const store = (v: unknown) => ({ getItem: (k: string) => (k === 'woriki-buyer-auth' ? JSON.stringify(v) : null) });
  assert.deepEqual(readBuyer(store({ refresh_token: 'r', user: { email: 'kemi@example.com' } })), { email: 'kemi@example.com', name: null });
  assert.deepEqual(readBuyer(store({ refresh_token: 'r', user: { email: 'kemi@example.com', user_metadata: { name: ' Kemi Ade ' } } })), { email: 'kemi@example.com', name: 'Kemi Ade' });
  assert.equal(readBuyer(store({ user: { email: 'kemi@example.com' } })), null, 'signed out: no refresh token');
  assert.equal(readBuyer(store(null)), null);
  assert.equal(readBuyer({ getItem: () => '{not json' }), null);
  assert.equal(readBuyer(null), null);
});
