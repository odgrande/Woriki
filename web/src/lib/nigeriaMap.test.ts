import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dotPath, inside, MAP_H, MAP_W, project } from './nigeriaMap.ts';
import { TILES } from './buyerPlaces.ts';
import { placeOf } from './places.ts';

test('nigeria map: every state capital sits inside the outline, so no pin floats off the map', () => {
  for (const [name] of TILES) {
    const p = placeOf(name);
    assert.ok(p, `${name} has a place`);
    assert.ok(inside(p!.lat, p!.lng), `${name} is inside Nigeria`);
    const { x, y } = project(p!.lat, p!.lng);
    assert.ok(x > 0 && x < MAP_W && y > 0 && y < MAP_H, `${name} is on the map`);
  }
});

test('nigeria map: neighbours stay outside, and the dots are a sensible number', () => {
  assert.equal(inside(6.37, 2.42), false, 'Cotonou is in Benin');
  assert.equal(inside(4.05, 9.70), false, 'Douala is in Cameroon');
  assert.equal(inside(13.51, 2.11), false, 'Niamey is in Niger');
  const dots = dotPath().split('M').length - 1;
  assert.ok(dots > 1200 && dots < 2600, `${dots} dots`);
});
