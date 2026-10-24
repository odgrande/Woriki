import { test } from 'node:test';
import assert from 'node:assert/strict';
import { koboToInput, parseNaira } from './money.ts';

test('naira input parses exactly to kobo', () => {
  assert.equal(parseNaira('4,500'), 450000);
  assert.equal(parseNaira('₦4,500.50'), 450050);
  assert.equal(parseNaira(' 12 000 '), 1200000);
  assert.equal(parseNaira('0.1'), 10);
  for (const bad of ['', 'abc', '-5', '4.555', '1e3']) assert.equal(parseNaira(bad), null, bad);
  assert.equal(koboToInput(450000), '4500');
  assert.equal(koboToInput(450050), '4500.50');
});

test('catalogue prices with NGN after the number', () => {
  assert.equal(parseNaira('4500.00 NGN'), 450000);
  assert.equal(parseNaira('NGN 4,500'), 450000);
});
