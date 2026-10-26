import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerPlaces, stateName, TILES } from './buyerPlaces.ts';

// The checkout's list (pages/store/ui.tsx STATES).
const STATES = ['Lagos', 'Abuja (FCT)', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];

test('every state on the checkout list has one tile, on its own square', () => {
  assert.equal(TILES.length, 37);
  assert.deepEqual(TILES.map(([n]) => n).sort(), [...STATES].sort());
  assert.equal(new Set(TILES.map(([, , c, r]) => `${c},${r}`)).size, 37);
  assert.equal(new Set(TILES.map(([, s]) => s)).size, 37, 'short labels are unique');
});

test('state names are read however they were typed', () => {
  assert.equal(stateName(' lagos state '), 'Lagos');
  assert.equal(stateName('FCT'), 'Abuja (FCT)');
  assert.equal(stateName('Abuja'), 'Abuja (FCT)');
  assert.equal(stateName('Akwa-Ibom'), 'Akwa Ibom');
  assert.equal(stateName('Accra'), null);
  assert.equal(stateName(undefined), null);
});

test('paid deliveries are grouped by state and city; pickups and orders with no address are counted apart', () => {
  const now = new Date('2026-10-26T12:00:00Z');
  const o = (status: string, state: string | null, city: string | null, kobo = 100000, daysAgo = 1, method = 'delivery') =>
    ({ status, created_at: new Date(now.getTime() - daysAgo * 864e5).toISOString(), subtotal_kobo: kobo, delivery: state || city || method === 'pickup' ? { method, state: state ?? undefined, city: city ?? undefined } : null });
  const p = buyerPlaces([
    o('delivered', 'Lagos', 'ikeja', 300000), o('paid', 'Lagos State', 'Ikeja ', 200000), o('dispatched', 'Lagos', 'lekki'),
    o('delivered', 'FCT', 'wuse'), o('packaged', 'Kano', null),
    o('pending_payment', 'Lagos', 'Ikeja'), o('cancelled', 'Rivers', 'Port Harcourt'),
    o('delivered', 'Lagos', 'Ikeja', 100000, 120),
    o('paid', null, null, 100000, 1, 'pickup'), o('paid', null, null),
  ], 90, now);
  assert.deepEqual(p.states.map((s) => [s.name, s.orders, s.kobo]), [['Lagos', 3, 600000], ['Abuja (FCT)', 1, 100000], ['Kano', 1, 100000]]);
  assert.deepEqual(p.cities.map((c) => [c.name, c.state, c.orders]), [['Ikeja', 'Lagos', 2], ['Lekki', 'Lagos', 1], ['Wuse', 'Abuja (FCT)', 1]]);
  assert.deepEqual([p.delivered, p.pickup, p.noAddress], [5, 1, 1]);
  assert.equal(p.byState.get('Lagos')?.orders, 3);
});
