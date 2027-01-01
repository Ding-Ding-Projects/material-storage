// The real library, as far as it goes without the network: it starts with the fast part this app hands it, and locks and opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebCryptoProvider } from '@mtcute/web';
import { telegramWasm } from '../src/platform/node.js';
import { openTelegram } from '../src/places/telegram-door.js';
test('the library takes its fast part and knows its own ciphers', async () => {
  const c = new WebCryptoProvider({ wasmInput: await telegramWasm() }); await c.initialize(); const k = new Uint8Array(32).fill(7), iv = new Uint8Array(32).fill(9), m = new Uint8Array(64).fill(3), x = c.createAesIge(k, iv).encrypt(m); assert.notDeepEqual(x, m); assert.deepEqual(c.createAesIge(k, iv).decrypt(x), m);
  assert.equal(Buffer.from(c.sha256(new Uint8Array())).toString('hex').slice(0, 16), 'e3b0c44298fc1c14');
});
test('a client can be made and closed without ever going online', async () => { const t = await openTelegram({ app: { id: 1, hash: 'a'.repeat(32) }, wasm: telegramWasm }); await t.close(); });
