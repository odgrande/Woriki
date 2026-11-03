import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clock, closedFor, lagosNow, marketOpen, storeState, validHours } from './marketHours.ts';

// Lagos is UTC+1 all year: 07:30 UTC on Monday 2 Nov 2026 is 08:30 in Lagos.
const at = (iso: string) => new Date(iso);

test('market hours: Lagos time, Monday to Saturday 8am to 6pm, like the Lagos markets', () => {
  assert.deepEqual(lagosNow(at('2026-11-02T07:30:00Z')), { day: 1, minutes: 8 * 60 + 30 });
  assert.equal(marketOpen(at('2026-11-02T07:30:00Z')), true);
  assert.equal(marketOpen(at('2026-11-02T16:59:00Z')), true, '5:59pm in Lagos');
  assert.equal(marketOpen(at('2026-11-02T17:00:00Z')), false, '6pm in Lagos: the night market');
  assert.equal(marketOpen(at('2026-11-01T10:00:00Z')), false, 'Sunday 11am');
  assert.equal(closedFor(at('2026-11-01T10:00:00Z')), 'sunday');
  assert.equal(closedFor(at('2026-11-02T20:00:00Z')), 'night');
  assert.equal(marketOpen(at('2026-11-02T06:59:00Z')), false, '7:59am in Lagos');
  assert.equal(clock('08:00'), '8:00am');
  assert.equal(clock('18:30'), '6:30pm');
  assert.equal(clock('12:00'), '12:00pm');
});

test('a store\'s own hours: open now, opens later today, tomorrow, or on its next day', () => {
  const h = { days: [1, 2, 3, 4, 5, 6], from: '08:00', to: '18:00' };   // Monday to Saturday
  assert.deepEqual(storeState(h, at('2026-11-02T10:00:00Z')), { open: true, until: '6:00pm' });            // Mon 11am
  assert.deepEqual(storeState(h, at('2026-11-02T05:00:00Z')), { open: false, opens: '8:00am', when: 'today' });   // Mon 6am
  assert.deepEqual(storeState(h, at('2026-11-02T19:00:00Z')), { open: false, opens: '8:00am', when: 'tomorrow' }); // Mon 8pm
  assert.deepEqual(storeState(h, at('2026-11-07T19:00:00Z')), { open: false, opens: '8:00am', when: 1 });          // Sat 8pm: Monday
  assert.equal(storeState(null), null);
  assert.equal(validHours({ days: [], from: '08:00', to: '18:00' }), 'Tick at least one day.');
  assert.match(validHours({ days: [1], from: '18:00', to: '08:00' }) ?? '', /after the opening/);
  assert.equal(validHours(h), null);
});
