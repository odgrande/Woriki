import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isShopperPath } from './shopper.ts';

test('store pages and /me use the shopper sign-in; the dashboard, admin and home use the seller one', () => {
  for (const p of ['/s/ada-beads', '/s/ada-beads/', '/s/ada-beads/checkout', '/s/ada-beads/account?link=expired', '/me', '/me/']) {
    assert.equal(isShopperPath(p, 'woriki.app'), true, p);
  }
  for (const p of ['/', '/app', '/app/orders', '/admin', '/login', '/auth/confirm', '/market', '/media', '/s/', '/sell']) {
    assert.equal(isShopperPath(p, 'woriki.app'), false, p);
  }
  // Woriki's own hosts follow the path; a store's own domain is all store.
  assert.equal(isShopperPath('/app', 'www.woriki.app'), false);
  assert.equal(isShopperPath('/app', 'woriki.pages.dev'), false);
  assert.equal(isShopperPath('/app', 'localhost'), false);
  assert.equal(isShopperPath('/', 'shop.adabeads.com'), true);
  assert.equal(isShopperPath('/checkout', 'shop.adabeads.com'), true);
  // Next-path checks (no host) only look at the path.
  assert.equal(isShopperPath('/s/x-y/account', ''), true);
  assert.equal(isShopperPath('/app', ''), false);
});
