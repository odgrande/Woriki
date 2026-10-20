import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketStatus } from './market.ts';

// Lagos is UTC+1 all year (no daylight saving).
const at = (iso: string) => new Date(iso);

test('open on a weekday afternoon, closing countdown', () => {
  assert.deepEqual(marketStatus(at('2026-10-20T13:30:00Z')), { open: true, minutes: 210 }); // Tue 14:30 Lagos -> closes 18:00
});
test('before 8am on a market day opens the same day', () => {
  assert.deepEqual(marketStatus(at('2026-10-20T05:00:00Z')), { open: false, minutes: 120 }); // Tue 06:00 -> 08:00
});
test('after closing on Friday opens Saturday 8am', () => {
  assert.deepEqual(marketStatus(at('2026-10-23T19:00:00Z')), { open: false, minutes: 12 * 60 }); // Fri 20:00 -> Sat 08:00
});
test('Saturday evening skips Sunday and opens Monday', () => {
  assert.deepEqual(marketStatus(at('2026-10-24T18:00:00Z')), { open: false, minutes: 37 * 60 }); // Sat 19:00 -> Mon 08:00
});
test('closing minute is closed, opening minute is open', () => {
  assert.equal(marketStatus(at('2026-10-20T17:00:00Z')).open, false); // 18:00 Lagos
  assert.equal(marketStatus(at('2026-10-20T07:00:00Z')).open, true);  // 08:00 Lagos
});
test('just after midnight on a market day', () => {
  assert.deepEqual(marketStatus(at('2026-10-20T23:30:00Z')), { open: false, minutes: 7 * 60 + 30 }); // Wed 00:30 -> 08:00
});
