import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterStores, locations, readFilters, topStores, type DirectoryStore } from './directory.ts';

const s = (o: Partial<DirectoryStore>): DirectoryStore => ({
  slug: 'x', name: 'X', logo_path: null, market: null, city: 'Lagos', kind: 'both', category: null, tagline: null,
  products: 3, paid_orders_90d: 0, delivered_90d: 0, featured: false, is_example: false, locations: 0, joined: '', ...o,
});
const stores = [
  s({ slug: 'ada', name: 'Ada Beads', market: 'Balogun', kind: 'wholesale', category: 'Jewellery', paid_orders_90d: 12, delivered_90d: 10 }),
  s({ slug: 'bola', name: 'Bola Fabrics', market: 'balogun ', kind: 'both', category: 'Fashion & fabrics', paid_orders_90d: 30 }),
  s({ slug: 'chi', name: 'Chi Phones', market: 'Computer Village', city: 'Ikeja', kind: 'retail', category: 'Phones & gadgets', paid_orders_90d: 5 }),
  s({ slug: 'sample', name: 'Sample', market: 'Balogun', kind: 'wholesale', is_example: true, paid_orders_90d: 99 }),
  s({ slug: 'new', name: 'New Shop', market: 'Balogun', kind: 'wholesale' }),
];

test('locations are de-duplicated ignoring case and spaces', () => {
  assert.deepEqual(locations(stores), ['Balogun', 'Computer Village', 'Ikeja', 'Lagos']);
});

test('filters: place, type (both counts for each), category, search', () => {
  assert.deepEqual(filterStores(stores, { loc: 'Balogun', type: 'wholesale', cat: '', q: '' }).map((x) => x.slug), ['ada', 'bola', 'sample', 'new']);
  assert.deepEqual(filterStores(stores, { loc: '', type: 'retail', cat: '', q: '' }).map((x) => x.slug), ['bola', 'chi']);
  assert.deepEqual(filterStores(stores, { loc: 'ikeja', type: '', cat: '', q: '' }).map((x) => x.slug), ['chi']);
  assert.deepEqual(filterStores(stores, { loc: '', type: '', cat: '', q: 'fabric' }).map((x) => x.slug), ['bola']);
});

test('top lists use real sales only: no example stores, no stores without sales', () => {
  assert.deepEqual(topStores(stores, 'wholesale').map((x) => x.slug), ['bola', 'ada']);
  assert.deepEqual(topStores(stores, 'retail').map((x) => x.slug), ['bola', 'chi']);
});

test('ad links: filters come from the URL, unknown types are ignored', () => {
  assert.deepEqual(readFilters(new URLSearchParams('loc=Balogun&type=wholesale&utm_source=ig')), { loc: 'Balogun', type: 'wholesale', cat: '', q: '' });
  assert.equal(readFilters(new URLSearchParams('type=hack')).type, '');
});

test('a store with two categories shows under both; Other finds stores that wrote their own', async () => {
  const { categoriesOf, joinCategories, isOwnCategory } = await import('./directory.ts');
  assert.deepEqual(categoriesOf('Jewellery · Beauty & hair'), ['Jewellery', 'Beauty & hair']);
  assert.equal(joinCategories(['Jewellery', 'Beauty & hair', 'Shoes & bags']), 'Jewellery · Beauty & hair', 'two at most');
  assert.equal(joinCategories(['  Car parts · and more ']), 'Car parts and more', 'own words cannot fake a second category');
  assert.equal(joinCategories([]), null);
  assert.ok((joinCategories(['Building & hardware', 'Phones & gadgets']) ?? '').length <= 40, 'fits the store field');
  assert.equal(isOwnCategory('Car parts'), true);
  const two = s({ slug: 'two', name: 'Two', category: 'Jewellery · Beauty & hair' });
  const own = s({ slug: 'own', name: 'Own', category: 'Car parts' });
  const f = (cat: string) => filterStores([two, own], { loc: '', type: '', cat, q: '' }).map((x) => x.slug);
  assert.deepEqual(f('Jewellery'), ['two']);
  assert.deepEqual(f('Beauty & hair'), ['two']);
  assert.deepEqual(f('Other'), ['own']);
  assert.deepEqual(filterStores([two, own], { loc: '', type: '', cat: '', q: 'car parts' }).map((x) => x.slug), ['own']);
});
