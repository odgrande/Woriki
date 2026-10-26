import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revealKind, revealsOn } from './reveal.ts';

test('text animations: Woriki site pages only', () => {
  for (const p of ['/', '/about', '/market', '/start', '/faq', '/test/ABCDE23456', '/me', '/login']) assert.ok(revealsOn(p), p);
  for (const p of ['/app', '/app/products', '/admin/testers', '/s/ada-beads', '/t/tok123', '/auth/confirm']) assert.ok(!revealsOn(p), p);
  assert.ok(revealsOn('/start'), 'a path that only starts with s is still the site');
});

test('big plain headings split into words; small, long or icon headings fade', () => {
  assert.equal(revealKind(48, 30, false), 'words');
  assert.equal(revealKind(20, 30, false), 'up');
  assert.equal(revealKind(48, 300, false), 'up');
  assert.equal(revealKind(48, 30, true), 'up');
});
