import test from 'node:test';
import assert from 'node:assert/strict';
import { readStatus } from './read-status.mjs';

test('transient network errors recover without hiding missing pages or exhausting retries', async () => {
  for (const [answers, expected, count] of [[[null, 503, 200], 200, 3], [[404], 404, 1], [[null, null, null], 'Error: offline', 3]]) {
    let calls = 0;
    const result = await readStatus('https://example.test', async () => {
      const status = answers[calls++];
      if (!status) throw new Error('offline');
      return new Response('test', { status });
    }, async () => {});
    assert.equal(result.status, expected);
    assert.equal(calls, count);
  }
});
