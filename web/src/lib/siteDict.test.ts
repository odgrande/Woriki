import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_ROWS } from './siteDict.ts';

test('every phrase has Yoruba, Hausa and Igbo, once', () => {
  const seen = new Set<string>();
  for (const row of SITE_ROWS) {
    assert.equal(row.length, 4, row[0]);
    for (const cell of row) assert.ok(cell.trim().length > 0, `empty cell in "${row[0]}"`);
    assert.ok(!seen.has(row[0]), `"${row[0]}" appears twice`);
    seen.add(row[0]);
  }
});

test('placeholders like {n} survive translation', () => {
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const row of SITE_ROWS) for (const cell of row.slice(1)) assert.equal(holes(cell), holes(row[0]), `${row[0]} → ${cell}`);
});
