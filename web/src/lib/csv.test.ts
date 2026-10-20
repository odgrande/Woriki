import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from './csv.ts';

test('csv: plain, quoted commas, escaped quotes, CRLF and Excel BOM', () => {
  const text = '﻿product,colour,price\r\n"Hoops, medium",Gold,4500\r\n"Bead ""Queen"" set",Coral,"12,500"\r\n';
  assert.deepEqual(parseCsv(text), [
    ['product', 'colour', 'price'],
    ['Hoops, medium', 'Gold', '4500'],
    ['Bead "Queen" set', 'Coral', '12,500'],
  ]);
});

test('csv: last line without newline, and empty fields', () => {
  assert.deepEqual(parseCsv('a,,c\nd,e,'), [['a', '', 'c'], ['d', 'e', '']]);
});
