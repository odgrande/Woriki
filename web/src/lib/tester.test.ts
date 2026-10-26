import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteMessage, isCode, normCode, showCode, whatsappTo } from './tester.ts';

test('tester codes: typed any way, shown in two halves', () => {
  assert.equal(normCode(' abcde-2345k '), 'ABCDE2345K');
  assert.equal(showCode('ABCDE2345K'), 'ABCDE-2345K');
  assert.ok(isCode('ABCDE2345K'));
  assert.ok(!isCode('ABCDE'));
});

test('invite: first name, the link, and WhatsApp only for a real phone number', () => {
  assert.match(inviteMessage('Ada Obi', 'ABCDE2345K'), /^Hi Ada, .*https:\/\/woriki\.app\/test\/ABCDE2345K/);
  assert.equal(whatsappTo('0803 123 4567'), '2348031234567');
  assert.equal(whatsappTo('+234 803 123 4567'), '2348031234567');
  assert.equal(whatsappTo('ada@example.com'), null);
  assert.equal(whatsappTo(null), null);
});
