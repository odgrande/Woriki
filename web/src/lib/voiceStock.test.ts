import { test } from 'node:test';
import assert from 'node:assert/strict';
import { learnWords, matchBuyer, matchItems, parseVoice, pickReading, readDue, readSale, soundKey, toPieces } from './voiceStock.ts';

test('what happened and how many', () => {
  assert.deepEqual(parseVoice('Sold three gold hoops'), { kind: 'sale', qty: 3, naira: null, words: ['gold', 'hoops'] });
  assert.deepEqual(parseVoice('add twenty turquoise'), { kind: 'restock', qty: 20, naira: null, words: ['turquoise'] });
  assert.deepEqual(parseVoice('Twenty five black bags arrived'), { kind: 'restock', qty: 25, naira: null, words: ['black', 'bags'] });
  assert.deepEqual(parseVoice('counted 12 silver chains'), { kind: 'count', qty: 12, naira: null, words: ['silver', 'chains'] });
  assert.deepEqual(parseVoice('we have only 4 red ones left'), { kind: 'count', qty: 4, naira: null, words: ['red'] });
  assert.equal(parseVoice('I have sold two').kind, 'sale');
  assert.equal(parseVoice('new stock came in, forty navy').kind, 'restock');
  assert.equal(parseVoice('sold a gold hoop').qty, 1);
  assert.equal(parseVoice('two dozen white shirts arrived').qty, 24);
  assert.equal(parseVoice('a dozen white shirts arrived').qty, 12);
  assert.equal(parseVoice('one hundred and fifty pieces counted').qty, 150);
  assert.equal(parseVoice('gold hoops').kind, null);
});

test('money said with the sale', () => {
  assert.equal(parseVoice('sold three gold hoops for nine thousand').naira, 9000);
  assert.equal(parseVoice('sold 3 gold hoops for 9,000 naira').naira, 9000);
  assert.equal(parseVoice('sold two for ₦4500').naira, 4500);
  assert.equal(parseVoice('sold two bags at 5k').naira, 5000);
  assert.equal(parseVoice('sold one for two thousand five hundred').naira, 2500);
  assert.equal(parseVoice('sold three for a thousand naira').naira, 1000);
  assert.equal(parseVoice('sold three gold hoops for nine thousand').qty, 3);
});

test('finds the item from the words', () => {
  const items = [
    { id: '1', product: 'Hoop earrings', label: 'Gold' },
    { id: '2', product: 'Hoop earrings', label: 'Silver' },
    { id: '3', product: 'Ankara tote bag', label: 'Turquoise' },
    { id: '4', product: 'Leather bag', label: 'Black' },
  ];
  assert.equal(matchItems(['gold', 'hoops'], items)[0].id, '1');
  assert.equal(matchItems(['silver'], items)[0].id, '2');
  assert.equal(matchItems(['turquoise'], items)[0].id, '3');
  assert.equal(matchItems(['black', 'bags'], items)[0].id, '4');
  assert.deepEqual(matchItems(['bags'], items).map((i) => i.id).sort(), ['3', '4']);
  assert.deepEqual(matchItems(['shoes'], items), []);
  assert.deepEqual(matchItems([], items), []);
});

test('Nigerian English and Pidgin', () => {
  assert.equal(parseVoice('e don sell two gold hoops').kind, 'sale');
  assert.equal(parseVoice('e don sell two gold hoops').qty, 2);
  assert.deepEqual(parseVoice('customer carry three black bags').words, ['black', 'bags']);
  assert.equal(parseVoice('customer carry three black bags').kind, 'sale');
  assert.equal(parseVoice('twenty turquoise don land').kind, 'restock');
  assert.equal(parseVoice('forty pieces enter today').kind, 'restock');
  assert.equal(parseVoice('supplier bring fifty navy').kind, 'restock');
  assert.deepEqual(parseVoice('e remain four black bags'), { kind: 'count', qty: 4, naira: null, words: ['black', 'bags'] });
  assert.equal(parseVoice('we get twelve silver').kind, 'count');
  assert.deepEqual(parseVoice('the gold hoops don finish'), { kind: 'count', qty: 0, naira: null, words: ['gold', 'hoops'] });
  assert.deepEqual(parseVoice('gold hoops sold out'), { kind: 'count', qty: 0, naira: null, words: ['gold', 'hoops'] });
  assert.equal(parseVoice('sold two for nine thou').naira, 9000);
  assert.equal(parseVoice('abeg sold one oga for 5k').naira, 5000);
});

const store = [
  { id: 'n1', product: 'Layered bead necklace', label: 'Gold' },
  { id: 'n2', product: 'Chain necklace', label: 'Silver' },
  { id: 'h1', product: 'Hoop earrings', label: 'Gold' },
];

test('picks the guess that fits the store', () => {
  // The phone's first guess is wrong; a later one names a real product.
  assert.equal(pickReading(['weird did necklace 5', 'layered bead necklace 5'], store), 'layered bead necklace 5');
  assert.equal(pickReading(['sold two gold hoops'], store), 'sold two gold hoops');
  // Close mishearings still find the item.
  assert.equal(matchItems(['layerd', 'beads', 'neckless'], store)[0].id, 'n1');
});

test('learns how this seller says an item', () => {
  const heard = parseVoice('weird did necklace 5').words;
  // Before: "necklace" fits two items equally.
  assert.equal(matchItems(heard, store).length, 2);
  const learned = learnWords({}, heard, store[0]);
  assert.deepEqual(Object.keys(learned).sort(), ['did', 'weird']);
  assert.equal(matchItems(heard, store, 5, learned)[0].id, 'n1');
  // Words already in the name are not stored again.
  assert.deepEqual(learnWords({}, ['layered', 'necklace'], store[0]), {});
});

test('a sale with a buyer who pays later', () => {
  const thu = '2026-11-12';   // a Thursday
  const a = readSale('Chidi carry 5 cartons of lace, him go pay Friday', thu);
  assert.equal(a.buyer, 'Chidi');
  assert.equal(a.credit, true);
  assert.equal(a.due, '2026-11-13');
  assert.deepEqual(parseVoice(a.rest), { kind: 'sale', qty: 5, naira: null, words: ['cartons', 'lace'], unit: 'carton' });

  const b = readSale('Aboki Chidi carry 5 cartons of gold chain, he go balance me Friday', thu);
  assert.equal(b.buyer, 'Chidi');
  assert.equal(b.credit, true);
  assert.deepEqual(parseVoice(b.rest).words, ['cartons', 'gold', 'chain']);

  const c = readSale('sold three bags to Mama Ngozi for ninety thousand on credit', thu);
  assert.equal(c.buyer, 'Mama Ngozi');
  assert.equal(c.credit, true);
  assert.equal(c.due, null);
  const pc = parseVoice(c.rest);
  assert.equal(pc.qty, 3); assert.equal(pc.naira, 90000); assert.deepEqual(pc.words, ['bags']);

  const d = readSale('Emeka buy 2 cartons, e go pay next week', thu);
  assert.equal(d.buyer, 'Emeka'); assert.equal(d.credit, true); assert.equal(d.due, '2026-11-19');
  assert.deepEqual(parseVoice(d.rest).words, ['cartons']);
  assert.equal(readSale('Tunde collect ten bags, he owes me, he go pay tomorrow', thu).due, '2026-11-13');
  const e = readSale('Bisi carry 4 wrappers, she go pay in 3 days', thu);
  assert.equal(e.due, '2026-11-15'); assert.equal(parseVoice(e.rest).qty, 4);
  assert.equal(readSale('Bisi carry 4 wrappers, she go pay month end', thu).due, '2026-11-30');
  assert.equal(readSale('Bisi carry 4 wrappers, she go pay Thursday', thu).due, '2026-11-19');
});

test('a paid sale stays a paid sale', () => {
  const a = readSale('sold three gold hoops for nine thousand', '2026-11-12');
  assert.equal(a.buyer, null); assert.equal(a.credit, false);
  assert.deepEqual(parseVoice(a.rest), parseVoice('sold three gold hoops for nine thousand'));
  const b = readSale('Chidi buy 2 cartons lace for 40k', '2026-11-12');
  assert.equal(b.buyer, 'Chidi'); assert.equal(b.credit, false);
  assert.equal(parseVoice(b.rest).naira, 40000);
  assert.equal(readSale('I sold two', '2026-11-12').buyer, null);
  assert.equal(readSale('twenty turquoise don land', '2026-11-12').buyer, null);
  assert.equal(readSale('e remain four black bags', '2026-11-12').credit, false);
});

test('finds the buyer the store already knows', () => {
  const buyers = [{ name: 'Chidi Okafor', phone: '08031234567' }, { name: 'Mama Ngozi', phone: '08051234567' }, { name: 'Chinedu Eze', phone: '0809' }];
  assert.equal(matchBuyer('Chidi', buyers)?.phone, '08031234567');
  assert.equal(matchBuyer('mama ngozi', buyers)?.phone, '08051234567');
  assert.equal(matchBuyer('Chidi Okafor', buyers)?.name, 'Chidi Okafor');
  assert.equal(matchBuyer('Emeka', buyers), null);
});

test('Nigerian accents: the same sound finds the item', () => {
  const items = [
    { id: 'a', product: 'Ankara', label: 'Blue' },
    { id: 'l', product: 'Swiss lace', label: 'Wine' },
    { id: 'c', product: 'Indomie carton', label: 'Chicken' },
    { id: 'g', product: 'George wrapper', label: 'Gold' },
  ];
  assert.equal(soundKey('ankra'), soundKey('Ankara'));
  assert.equal(soundKey('less'), soundKey('lace'));
  assert.equal(soundKey('karton'), soundKey('carton'));
  assert.equal(matchItems(['ankra'], items)[0].id, 'a');
  assert.equal(matchItems(['less'], items)[0].id, 'l');
  assert.equal(matchItems(['indomi', 'karton'], items)[0].id, 'c');
  assert.equal(matchItems(['jorj', 'rapper'], items)[0].id, 'g');
  assert.deepEqual(matchItems(['shoes'], items), []);
});

test('Nigerian numbers, packs and money', () => {
  assert.equal(parseVoice('sold 5 cartons lace 90k').naira, 90000);
  assert.equal(parseVoice('sold 5 cartons lace 90k').qty, 5);
  assert.equal(parseVoice('Chidi buy 2 bales ninety thousand').naira, 90000);
  assert.equal(parseVoice('sold 3 bags 1.5m').naira, 1_500_000);
  assert.equal(parseVoice('sold two thousand pieces of beads').qty, 2000);
  assert.deepEqual([parseVoice('sold half carton ankara').qty, parseVoice('sold half carton ankara').unit], [0.5, 'carton']);
  assert.equal(parseVoice('sold a half carton').qty, 0.5);
  assert.equal(parseVoice('two and a half cartons arrived').qty, 2.5);
  assert.equal(parseVoice('sold 2 dozen').qty, 24);
  assert.equal(parseVoice('sold half dozen').qty, 6);
  assert.equal(parseVoice('one and half dozen arrived').qty, 18);
  assert.equal(parseVoice('dozen and half arrived').qty, 18);
  assert.equal(parseVoice('sold 3 cartons for ₦90,000').naira, 90000);
});

test('a pack the seller has told Woriki about becomes pieces', () => {
  const packs = { lace: { carton: 24 } };
  assert.deepEqual(toPieces(0.5, 'carton', 'lace', packs), { pieces: 12, per: 24 });
  assert.deepEqual(toPieces(2, 'carton', 'lace', packs), { pieces: 48, per: 24 });
  // Not told yet: a whole number stays as said; half a carton needs the pieces.
  assert.deepEqual(toPieces(3, 'carton', 'other', packs), { pieces: 3, per: null });
  assert.deepEqual(toPieces(0.5, 'carton', 'other', packs), { pieces: null, per: null });
});

test('more ways to say "pays later", and Nigerian pay days', () => {
  const thu = '2026-11-12';
  assert.equal(readSale('Chidi carry 3 cartons, pay later', thu).credit, true);
  assert.equal(readSale('Bisi take 2 bales, balance me Friday', thu).credit, true);
  assert.equal(readSale('Tunde collect 4 bags, she dey owe', thu).credit, true);
  assert.equal(readSale('Emeka buy 5 cartons, him go bring the money tomorrow', thu).credit, true);
  assert.equal(readSale('Ada carry 2 rolls, na debt', thu).credit, true);
  assert.equal(readSale('Ada carry 2 rolls for 40k', thu).credit, false);
  assert.equal(readDue('he go pay next tomorrow', thu), '2026-11-14');
  assert.equal(readDue('pay tomorrow', thu), '2026-11-13');
  assert.equal(readDue('weekend', thu), '2026-11-14');
  const r = readSale('Emeka buy 5 cartons lace, him go bring the money next tomorrow', thu);
  assert.equal(r.due, '2026-11-14');
  assert.deepEqual(parseVoice(r.rest).words, ['cartons', 'lace']);
});

test('a buyer name said with an accent finds the buyer', () => {
  const buyers = [{ name: 'Chukwuemeka Obi', phone: '0803' }];
  assert.equal(matchBuyer('Chukwuemeka', buyers)?.phone, '0803');
});
