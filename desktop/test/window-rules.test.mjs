import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AUDIENCE, audienceWindow, mayAsk } from '../src/window-rules.mjs';

test('the page may copy text and show slides on the whole screen, and ask for nothing else', () => {
  assert.equal(mayAsk('clipboard-sanitized-write', 'app://ui/index.html'), true);
  assert.equal(mayAsk('fullscreen', 'app://ui/index.html'), true);
  assert.equal(mayAsk('fullscreen', 'about:blank'), true);
  assert.equal(mayAsk('fullscreen', 'app://files/abc'), false);
  assert.equal(mayAsk('fullscreen', 'https://example.com/'), false);
  for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal']) assert.equal(mayAsk(p, 'app://ui/index.html'), false, p);
});

test('only the empty window for the audience opens, and it has no bridge', () => {
  const made = audienceWindow({ url: 'about:blank', frameName: AUDIENCE });
  assert.equal(made.action, 'allow');
  assert.equal(made.overrideBrowserWindowOptions.webPreferences.preload, undefined);
  assert.equal(made.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
  assert.equal(audienceWindow({ url: 'https://example.com/', frameName: AUDIENCE }), null);
  assert.equal(audienceWindow({ url: 'about:blank', frameName: '' }), null);
});

test('the show asks for that window by its name', () => {
  assert.ok(readFileSync(new URL('../../ui/src/docs/deck/show.ts', import.meta.url), 'utf8').includes(`window.open('', '${AUDIENCE}'`));
});
