import { test } from 'node:test';
import assert from 'node:assert/strict';
import { along, placeOf } from './places.ts';

test('places: markets, areas, states, and mixed strings', () => {
  assert.deepEqual(placeOf('Balogun'), { lat: 6.4561, lng: 3.3878 });
  assert.deepEqual(placeOf('Balogun, Lagos Island'), { lat: 6.4561, lng: 3.3878 });
  assert.deepEqual(placeOf(null, 'Shop 4, Ikeja GRA'), placeOf('Ikeja'));
  assert.deepEqual(placeOf('Somewhere new', 'Oyo'), placeOf('Oyo'));
  assert.deepEqual(placeOf('Abuja (FCT)'), placeOf('Abuja'));
  assert.equal(placeOf('Atlantis'), null);
});

test('progress along the trip', () => {
  assert.deepEqual(along({ lat: 0, lng: 0 }, { lat: 10, lng: 20 }, 0.5), { lat: 5, lng: 10 });
});
