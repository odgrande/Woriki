import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
};
const { cleanCode, clearInvite, readInvite, saveInvite } = await import('./invite.ts');

test('invite codes are cleaned, kept 60 days, then forgotten', () => {
  assert.equal(cleanCode(' ab-c d9 '), 'ABCD9');
  saveInvite('x');
  assert.equal(readInvite(), null);
  const now = Date.now();
  saveInvite('k7pq2m', now);
  assert.equal(readInvite(now + 59 * 864e5), 'K7PQ2M');
  assert.equal(readInvite(now + 61 * 864e5), null);
  clearInvite();
  assert.equal(readInvite(now), null);
});
