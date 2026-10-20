import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProducts, detectPlatform, guessHex, guessMapping, toCsv, EXPORT_HEADER } from './importers.ts';
import { parseCsv } from './csv.ts';

test('Shopify export: variants grouped by handle, blank titles filled, HTML stripped', () => {
  const csv = [
    'Handle,Title,Body (HTML),Option1 Name,Option1 Value,Variant SKU,Variant Inventory Qty,Variant Price,Image Src',
    'hoops,Twisted Hoops,<p>Medium <b>30mm</b></p>,Color,Gold,HP-G,24,4500,https://cdn.shopify.com/a.jpg',
    'hoops,,,,Silver,HP-S,10,4200,',
    'beads,Bead Necklace,,Color,Turquoise,BN-T,6,12500,',
  ].join('\n');
  const rows = parseCsv(csv);
  assert.equal(detectPlatform(rows[0]), 'shopify');
  const { products, notes } = buildProducts(rows, guessMapping(rows[0]));
  assert.equal(products.length, 2);
  assert.deepEqual(products[0].variants.map((v) => [v.label, v.retail, v.stock, v.sku]), [['Gold', '4500', '24', 'HP-G'], ['Silver', '4200', '10', 'HP-S']]);
  assert.equal(products[0].description, 'Medium 30mm');
  assert.equal(products[0].variants[0].image, 'https://cdn.shopify.com/a.jpg');
  assert.equal(products[0].variants[0].swatch, '#D4AF37');
  assert.equal(products[0].variants[0].wholesale, '4500'); // no wholesale column
  assert.equal(notes.length, 1);
});

test('WooCommerce export: variations attached to their parent product', () => {
  const csv = [
    'ID,Type,SKU,Name,Parent,Regular price,Stock,In stock?,Attribute 1 value(s)',
    '10,variable,BR,Charm bracelet,,,,1,',
    '11,variation,BR-G,Charm bracelet - Gold,id:10,9800,40,1,Gold',
    '12,variation,BR-S,Charm bracelet - Silver,BR,9500,8,1,Silver',
  ].join('\n');
  const rows = parseCsv(csv);
  assert.equal(detectPlatform(rows[0]), 'woocommerce');
  const m = guessMapping(rows[0]);
  assert.equal(rows[0][m.stock!], 'Stock');
  const { products } = buildProducts(rows, m);
  assert.equal(products.length, 1);
  assert.equal(products[0].name, 'Charm bracelet');
  assert.deepEqual(products[0].variants.map((v) => [v.label, v.retail, v.stock]), [['Gold', '9800', '40'], ['Silver', '9500', '8']]);
});

test('unknown layout with a manual mapping; Woriki export round-trips', () => {
  const rows = parseCsv('Item,Colour,Selling Price,Bulk Price,Qty\nScarf,Wine Red,3500,2500,30\nScarf,Cream,3500,2500,12\n');
  const { products } = buildProducts(rows, { product: 0, colour: 1, price: 2, wholesale_price: 3, stock: 4 });
  assert.equal(products[0].variants.length, 2);
  assert.equal(products[0].variants[0].swatch, guessHex('wine'));

  const csv = toCsv([EXPORT_HEADER, ['Scarf, silk', 'Cream', '#F3E9D2', 3500, 2500, 12, 12, 'SC-C', 'Say "hi"', '']]);
  const back = parseCsv(csv.replace(/^﻿/, ''));
  assert.equal(detectPlatform(back[0]), 'woriki');
  const again = buildProducts(back, guessMapping(back[0])).products;
  assert.equal(again[0].name, 'Scarf, silk');
  assert.equal(again[0].description, 'Say "hi"');
  assert.equal(again[0].variants[0].wholesale, '2500');
});
