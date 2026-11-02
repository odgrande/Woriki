import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courierKeyProblem, paymentsLive, testModeOn } from './testmode.ts';

test('test mode: only Shipbubble test keys book while testing, only live keys afterwards', () => {
  assert.equal(courierKeyProblem('sb_sandbox_abc123', true), null);
  assert.match(courierKeyProblem('sb_prod_abc123', true) ?? '', /test mode/);
  assert.match(courierKeyProblem('sb_live_abc123', true) ?? '', /test mode/);
  assert.match(courierKeyProblem('', true) ?? '', /test mode/, 'a missing key never books in test mode');
  assert.equal(courierKeyProblem('sb_prod_abc123', false), null);
  assert.match(courierKeyProblem('sb_sandbox_abc123', false) ?? '', /live key/);
});

test('test mode: counts as on when it cannot be read, and payments are not live without the live key', async () => {
  // No Supabase address here, so the database cannot be asked: no real courier must be booked by mistake.
  assert.equal(paymentsLive(), false);
  assert.equal(await testModeOn(), true);
});
