import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versions } from './versions.ts';
import updates from '../content/updates.json' with { type: 'json' };

test('versions: one per release day, counted from the first, stable as days are added', () => {
  assert.deepEqual(versions(['2026-11-03', '2026-10-20', '2026-11-03', '2026-10-31']), { '2026-10-20': '1.0', '2026-10-31': '1.1', '2026-11-03': '1.2' });
  const now = versions(updates.map((u) => u.date));
  const later = versions([...updates.map((u) => u.date), '2099-01-01']);
  for (const [d, v] of Object.entries(now)) assert.equal(later[d], v, `${d} keeps ${v}`);
});
