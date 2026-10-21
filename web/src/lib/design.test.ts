import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DESIGN, readDesign, sortProducts } from './design.ts';

test('readDesign fills defaults and drops invalid values', () => {
  assert.deepEqual(readDesign(null), DEFAULT_DESIGN);
  const d = readDesign({ layout: 'list', colsDesktop: 9, colsMobile: 2, accent: '#123456', announcement: 'x'.repeat(500), showStock: 'yes' });
  assert.equal(d.layout, 'list');
  assert.equal(d.colsDesktop, 3);       // 9 is not allowed
  assert.equal(d.colsMobile, 2);
  assert.equal(readDesign({ about: 'y'.repeat(2000) }).about.length, 800);
  assert.equal(readDesign({}).about, '');
  assert.equal(d.accent, '#FF3300');    // not in the palette
  assert.equal(d.announcement.length, 140);
  assert.equal(d.showStock, true);      // not a boolean
});

test('sortProducts: featured first then manual order; price and name sorts', () => {
  const p = (name: string, price: number, featured = false, sort_order = 0, created_at = '2026-10-01') => ({ name, price, featured, sort_order, created_at });
  const list = [p('Bracelet', 9800, false, 2, '2026-10-03'), p('Hoops', 4500, true, 5), p('Beads', 12500, false, 1, '2026-10-02')];
  assert.deepEqual(sortProducts(list, 'featured').map((x) => x.name), ['Hoops', 'Beads', 'Bracelet']);
  assert.deepEqual(sortProducts(list, 'newest').map((x) => x.name), ['Bracelet', 'Beads', 'Hoops']);
  assert.deepEqual(sortProducts(list, 'price_asc').map((x) => x.name), ['Hoops', 'Bracelet', 'Beads']);
  assert.deepEqual(sortProducts(list, 'price_desc').map((x) => x.name), ['Beads', 'Bracelet', 'Hoops']);
  assert.deepEqual(sortProducts(list, 'name').map((x) => x.name), ['Beads', 'Bracelet', 'Hoops']);
  assert.equal(list[0].name, 'Bracelet'); // input not mutated
});
