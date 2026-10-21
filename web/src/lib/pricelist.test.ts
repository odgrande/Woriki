import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePriceList } from './pricelist.ts';

const one = (line: string) => parsePriceList(line).products[0];

test('simple WhatsApp lines: name and price, with ₦, commas, k and list markers', () => {
  const { products, skipped } = parsePriceList([
    'Twisted hoops - 4500',
    '1. Bead necklace ₦6,000',
    '• Ankara fabric 3.5k',
    '👉 Head wrap: N2500',
    '',
    'Good morning customers!',
  ].join('\n'));
  assert.deepEqual(products.map((p) => [p.name, p.variants[0].retail]), [
    ['Twisted hoops', '4500'], ['Bead necklace', '6000'], ['Ankara fabric', '3500'], ['Head wrap', '2500'],
  ]);
  assert.deepEqual(skipped, ['Good morning customers!']);
  // No wholesale price given: same as normal for now.
  assert.equal(products[0].variants[0].wholesale, '4500');
  assert.equal(products[0].moq, '12');
});

test('wholesale price, minimum and stock are read from their words', () => {
  const p = one('Gold hoops ₦4,500 wholesale 3,000 from 24 pcs, 120 in stock');
  assert.equal(p.name, 'Gold hoops');
  assert.equal(p.moq, '24');
  assert.deepEqual([p.variants[0].retail, p.variants[0].wholesale, p.variants[0].stock], ['4500', '3000', '120']);
  const q = one('Bracelet 2500 / 1800 x40');
  assert.deepEqual([q.variants[0].retail, q.variants[0].wholesale, q.variants[0].stock], ['2500', '1800', '40']);
});

test('colours in brackets or as a list become options of one product', () => {
  const p = one('Bead necklace (red, blue and green) 6000');
  assert.deepEqual(p.variants.map((v) => v.label), ['Red', 'Blue', 'Green']);
  assert.equal(p.variants[0].swatch, '#C62828');
  const q = one('Head tie - wine, gold, black - 5k');
  assert.equal(q.name, 'Head tie');
  assert.deepEqual(q.variants.map((v) => v.label), ['Wine', 'Gold', 'Black']);
  assert.equal(q.variants[0].retail, '5000');
});

test('sizes are not prices, and the same item on two lines adds its colours', () => {
  const p = one('Hoops 30mm 4500');
  assert.equal(p.name, 'Hoops 30mm');
  assert.equal(p.variants[0].retail, '4500');
  const { products } = parsePriceList('Hoops (gold) 4500\nhoops (silver) 4200');
  assert.equal(products.length, 1);
  assert.deepEqual(products[0].variants.map((v) => [v.label, v.retail]), [['Gold', '4500'], ['Silver', '4200']]);
});

test('a wholesale price above the normal price is not used', () => {
  const p = one('Watch 5000 wholesale 9000');
  assert.equal(p.variants[0].wholesale, '5000');
});
