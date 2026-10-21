import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanHandle } from './handle.ts';

test('pasted social links become the bare handle', () => {
  for (const [input, want] of [
    ['@adasbeads', 'adasbeads'], ['adasbeads', 'adasbeads'],
    ['https://www.instagram.com/adasbeads/', 'adasbeads'], ['instagram.com/adasbeads?igsh=1', 'adasbeads'],
    ['https://www.tiktok.com/@adasbeads', 'adasbeads'], ['https://youtube.com/@adasbeads', 'adasbeads'],
    ['https://www.snapchat.com/add/adasbeads', 'adasbeads'], ['https://www.threads.net/@adasbeads', 'adasbeads'],
  ]) assert.equal(cleanHandle(input), want, input);
});
