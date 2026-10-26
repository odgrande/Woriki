import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHuman } from './turnstile.ts';

const answer = (success: boolean) => async () => ({ json: async () => ({ success }) });

test('human check: off without a secret, strict with one', async () => {
  assert.equal(await isHuman(undefined, '', ''), true, 'no secret: everyone passes');
  assert.equal(await isHuman(undefined, '1.2.3.4', 'sec'), false, 'secret set: a missing token fails');
  assert.equal(await isHuman('short', '', 'sec'), false);
  assert.equal(await isHuman('a-real-looking-token-123', '', 'sec', answer(true)), true);
  assert.equal(await isHuman('a-real-looking-token-123', '', 'sec', answer(false)), false);
  assert.equal(await isHuman('a-real-looking-token-123', '', 'sec', async () => { throw new Error('down'); }), false);
});

test('human check: sends the secret, the token and the visitor address', async () => {
  let sent: URLSearchParams | null = null;
  await isHuman('a-real-looking-token-123', '9.9.9.9', 'sec', async (_u, init) => { sent = init.body; return { json: async () => ({ success: true }) }; });
  assert.equal(sent!.get('secret'), 'sec');
  assert.equal(sent!.get('response'), 'a-real-looking-token-123');
  assert.equal(sent!.get('remoteip'), '9.9.9.9');
});
