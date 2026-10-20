import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterCustomers, filterOrders, filterProducts, filterVariants, matches, stockState } from './listFilter.ts';

const v = (sku: string, label: string, on: number, held = 0, price = 450000) => ({ sku, label, stock_on_hand: on, stock_reserved: held, retail_price_kobo: price });
const products = [
  { id: 'a', name: 'Twisted hoops', description: 'Gold look', is_active: true, featured: true, created_at: '2026-10-01', product_variants: [v('HOOP-GLD', 'Gold', 40), v('HOOP-SLV', 'Silver', 3)] },
  { id: 'b', name: 'Bead necklace', description: null, is_active: false, featured: false, created_at: '2026-10-05', product_variants: [v('BEAD-TRQ', 'Turquoise', 2, 2, 1250000)] },
  { id: 'c', name: 'Anklet', description: null, is_active: true, featured: false, created_at: '2026-10-03', product_variants: [v('ANK-1', 'Gold', -1, 0, 200000)] },
];

test('search: every word must match, across name, colour and SKU', () => {
  assert.ok(matches('gold hoops', ['Twisted hoops', 'Gold']));
  assert.ok(!matches('gold necklace', ['Twisted hoops', 'Gold']));
  assert.ok(matches('', ['x']));
  assert.deepEqual(filterProducts(products, { q: 'trq', show: '', stock: '', sort: '' }).map((p) => p.id), ['b']);
});

test('phone search works with 0, 234, +234 and spaces', () => {
  for (const q of ['08031234567', '+234 803 123 4567', '2348031234567', '1234567']) assert.ok(matches(q, ['Bola', '+2348031234567']), q);
  assert.ok(!matches('0809999', ['Bola', '+2348031234567']));
  // A spaced number is one number: it must not match other buyers word by word.
  assert.ok(!matches('0803 100 0012', ['Ade 100', '+2348031000120', 'N10,000']));
  assert.ok(matches('0803 100 0012', ['Ade', '+2348031000012']));
});

test('stock states and product filters', () => {
  assert.equal(stockState(v('x', '', 10, 10)), 'out');
  assert.equal(stockState(v('x', '', 6, 1)), 'low');
  assert.equal(stockState(v('x', '', -2)), 'recount');
  assert.deepEqual(filterProducts(products, { q: '', show: '', stock: 'low', sort: '' }).map((p) => p.id), ['a']);
  assert.deepEqual(filterProducts(products, { q: '', show: 'hidden', stock: '', sort: '' }).map((p) => p.id), ['b']);
  assert.deepEqual(filterProducts(products, { q: '', show: 'featured', stock: '', sort: '' }).map((p) => p.id), ['a']);
  assert.deepEqual(filterProducts(products, { q: '', show: '', stock: '', sort: 'cheap' }).map((p) => p.id), ['c', 'a', 'b']);
  assert.deepEqual(filterProducts(products, { q: '', show: '', stock: '', sort: 'new' }).map((p) => p.id), ['b', 'c', 'a']);
  assert.deepEqual(filterProducts(products, { q: '', show: '', stock: '', sort: '' }).map((p) => p.id), ['a', 'b', 'c']);
});

test('stock rows filter by state and search', () => {
  const rows = products.flatMap((p) => p.product_variants.map((x) => ({ ...x, product: p.name })));
  assert.deepEqual(filterVariants(rows, { q: '', stock: 'recount' }).map((r) => r.sku), ['ANK-1']);
  assert.deepEqual(filterVariants(rows, { q: 'gold', stock: '' }).map((r) => r.sku), ['HOOP-GLD', 'ANK-1']);
});

const order = (ref: string, created: string, extra = {}) => ({
  reference: ref, channel: 'web', subtotal_kobo: 900000, created_at: created,
  customers: { name: 'Bola Ade', phone: '+2348031234567' },
  order_items: [{ product_variants: { label: 'Gold', sku: 'HOOP-GLD', products: { name: 'Twisted hoops' } } }],
  order_events: [] as { waybill_number: string | null; courier: string | null }[], ...extra,
});

test('orders: search by reference, buyer, phone, item or waybill; channel; date; sort', () => {
  const now = new Date('2026-10-21T15:00:00Z');
  const list = [
    order('WRK-AAA', '2026-10-21T09:00:00Z', { order_events: [{ waybill_number: 'GIG-48213', courier: 'GIG' }] }),
    order('WRK-BBB', '2026-10-18T09:00:00Z', { channel: 'whatsapp', subtotal_kobo: 2500000, customers: { name: 'Chi', phone: '08099990000' } }),
    order('WRK-CCC', '2026-09-01T09:00:00Z'),
  ];
  const f = { q: '', channel: '' as const, since: '' as const, sort: '' as const };
  assert.deepEqual(filterOrders(list, { ...f, q: 'gig-48213' }, now).map((o) => o.reference), ['WRK-AAA']);
  assert.deepEqual(filterOrders(list, { ...f, q: '0809 999' }, now).map((o) => o.reference), ['WRK-BBB']);
  assert.deepEqual(filterOrders(list, { ...f, q: 'wrk-ccc' }, now).map((o) => o.reference), ['WRK-CCC']);
  assert.deepEqual(filterOrders(list, { ...f, channel: 'whatsapp' }, now).map((o) => o.reference), ['WRK-BBB']);
  assert.deepEqual(filterOrders(list, { ...f, since: 'today' }, now).map((o) => o.reference), ['WRK-AAA']);
  assert.deepEqual(filterOrders(list, { ...f, since: '7d' }, now).map((o) => o.reference), ['WRK-AAA', 'WRK-BBB']);
  assert.deepEqual(filterOrders(list, { ...f, sort: 'big' }, now).map((o) => o.reference)[0], 'WRK-BBB');
  assert.deepEqual(filterOrders(list, { ...f, sort: 'old' }, now).map((o) => o.reference)[0], 'WRK-CCC');
});

test('wholesalers: by name, business or phone', () => {
  const list = [{ name: 'Tunde', phone: '08031112222', business_name: 'Onitsha Trends' }, { name: 'Ada', phone: '08035556666', business_name: null }];
  assert.deepEqual(filterCustomers(list, 'onitsha').map((c) => c.name), ['Tunde']);
  assert.deepEqual(filterCustomers(list, '5556666').map((c) => c.name), ['Ada']);
});

test('store page: colours by popularity, colour and in-stock filters per variant', async () => {
  const { filterShop, shopColours } = await import('./listFilter.ts');
  const sv = (label: string, available: number) => ({ label, sku: label, swatch_hex: '#000000', available });
  const shop = [
    { name: 'Hoops', description: null, variants: [sv('Gold', 0), sv('Silver', 4)] },
    { name: 'Necklace', description: 'Hand-strung', variants: [sv('Gold / Long', 2)] },
    { name: 'Anklet', description: null, variants: [sv('Coral', 0)] },
  ];
  assert.deepEqual(shopColours(shop).map((c) => c.label), ['Gold', 'Coral', 'Silver']);
  const f = { q: '', colour: '', instock: '' as const };
  assert.deepEqual(filterShop(shop, { ...f, colour: 'gold' }).map((p) => p.name), ['Hoops', 'Necklace']);
  assert.deepEqual(filterShop(shop, { ...f, colour: 'gold', instock: '1' }).map((p) => p.name), ['Necklace']);
  assert.deepEqual(filterShop(shop, { ...f, instock: '1' }).map((p) => p.name), ['Hoops', 'Necklace']);
  assert.deepEqual(filterShop(shop, { ...f, q: 'strung' }).map((p) => p.name), ['Necklace']);
});
