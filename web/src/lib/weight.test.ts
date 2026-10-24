import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guessWeight, sizeFor } from './weight.ts';

test('weights are guessed from the name, then the store category; a weight in the name wins', () => {
  assert.deepEqual(guessWeight('Mama Gold rice 50kg'), { kg: 50, size: 'heavy' });
  assert.deepEqual(guessWeight('Palm oil 25 litres'), { kg: 25, size: 'heavy' });
  assert.equal(guessWeight('Twisted gold hoop earrings').size, 'small');
  assert.equal(guessWeight('Air Force 1 sneakers').size, 'medium');
  assert.equal(guessWeight('Thermocool chest freezer').size, 'heavy');
  assert.equal(guessWeight('Binatone blender').size, 'large');
  assert.equal(guessWeight('Mystery item', 'Jewellery').size, 'small');
  assert.equal(guessWeight('Mystery item', 'Building & hardware').size, 'heavy');
  assert.equal(guessWeight('Mystery item').size, 'medium');
  assert.deepEqual([sizeFor(0.3), sizeFor(1), sizeFor(5), sizeFor(30)], ['small', 'medium', 'large', 'heavy']);
});

test('the server guesses weights the same way the website does', () => {
  const web = readFileSync(new URL('./weight.ts', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../../../supabase/functions/_shared/weight.ts', import.meta.url), 'utf8');
  assert.equal(server, web);
});
