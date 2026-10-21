import { test } from 'node:test';
import assert from 'node:assert/strict';
import { has, PRO_FEATURES } from './plan.ts';

test('pro and enterprise open every Pro feature; free opens none', () => {
  for (const f of Object.keys(PRO_FEATURES) as (keyof typeof PRO_FEATURES)[]) {
    assert.equal(has('free', f), false, f);
    assert.equal(has(null, f), false, f);
    assert.equal(has('pro', f), true, f);
    assert.equal(has('enterprise', f), true, f);
  }
});
