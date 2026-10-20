import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWorikiHost } from './domain.ts';

test('Woriki hosts vs store domains', () => {
  for (const h of ['woriki.pages.dev', 'abc123.woriki.pages.dev', 'woriki.com', 'www.woriki.com', 'localhost']) assert.ok(isWorikiHost(h), h);
  for (const h of ['shop.adabeads.com', 'adabeads.ng', 'notworiki.com', 'woriki.com.evil.ng']) assert.ok(!isWorikiHost(h), h);
});
