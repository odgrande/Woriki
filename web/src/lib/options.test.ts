import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combine, listOf } from './options.ts';

test('quick options: colours × sizes, either alone, no repeats', () => {
  assert.deepEqual(listOf('Red, blue,  Red\nGreen'), ['Red', 'blue', 'Green']);
  assert.deepEqual(combine(['Red', 'Blue'], ['S', 'M']).map((r) => r.label), ['Red / S', 'Red / M', 'Blue / S', 'Blue / M']);
  assert.deepEqual(combine([], ['38', '39']).map((r) => r.label), ['38', '39']);
  assert.deepEqual(combine(['Gold'], []).map((r) => r.label), ['Gold']);
  assert.match(combine(['Red'], [])[0].swatch, /^#[0-9a-f]{6}$/i);
  assert.deepEqual(combine([], []), []);
});
