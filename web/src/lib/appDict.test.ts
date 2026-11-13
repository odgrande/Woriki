import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_ROWS } from './appDict.ts';
import { appTranslate } from './appLang.ts';

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every dashboard line has all five languages and the same placeholders', () => {
  const seen = new Set<string>();
  for (const row of APP_ROWS) {
    assert.equal(row.length, 5, row[0]);
    assert.ok(!seen.has(row[0]), `listed twice: ${row[0]}`);
    seen.add(row[0]);
    for (const tr of row.slice(1)) {
      assert.ok(tr.trim().length > 0, `empty translation for ${row[0]}`);
      assert.equal(holes(tr), holes(row[0]), `placeholders differ in "${tr}"`);
    }
  }
});

test('the dashboard speaks the chosen language and falls back to English', () => {
  assert.equal(appTranslate('pcm', 'Speak sale'), 'Talk sale');
  assert.equal(appTranslate('yo', '{n} to send', { n: 3 }), '3 láti fi ránṣẹ́');
  assert.equal(appTranslate('ha', 'A line nobody translated'), 'A line nobody translated');
  assert.equal(appTranslate('en', '{amount} paid today', { amount: '₦5,000' }), '₦5,000 paid today');
});
