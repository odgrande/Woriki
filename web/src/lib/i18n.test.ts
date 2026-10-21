import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translate } from './lang.ts';

test('store words switch language, fill numbers in, and fall back to English', () => {
  assert.equal(translate('en', 'Add to cart'), 'Add to cart');
  assert.equal(translate('yo', 'Add to cart'), 'Fi sínú agbọ̀n');
  assert.equal(translate('ha', 'Only {n} left', { n: 3 }), 'Saura 3 kawai');
  assert.equal(translate('ig', 'Pay {price}', { price: '₦4,000' }), 'Kwụọ ₦4,000');
  assert.equal(translate('ha', 'A phrase nobody translated'), 'A phrase nobody translated');
});

test('every language has the same placeholders as the English it translates', () => {
  const src = readFileSync(new URL('./lang.ts', import.meta.url), 'utf8');
  const pair = /'((?:[^'\\]|\\.)+)':\s*'((?:[^'\\]|\\.)*)'/g;
  for (const lang of ['yo', 'ha', 'ig'] as const) {
    const body = src.split(`const ${lang}: Dict = {`)[1].split('\n};')[0];
    let count = 0;
    for (const m of body.matchAll(pair)) {
      count++;
      const want = (m[1].match(/\{\w+\}/g) ?? []).sort().join();
      const got = (m[2].match(/\{\w+\}/g) ?? []).sort().join();
      assert.equal(got, want, `${lang}: ${m[1]}`);
    }
    assert.ok(count > 150, `${lang} has ${count} phrases`);
  }
});
