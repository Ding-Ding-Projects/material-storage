// The formatted text editor has an address and a policy of its own; both are what keeps its known holes closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POLICIES } from '../src/app-protocol.mjs';
test('the editor frame runs only its own scripts and reaches no server', () => {
  const rule = (name) => POLICIES.editor.split(';').map((x) => x.trim().split(/\s+/)).find(([n]) => n === name)?.slice(1);
  assert.deepEqual(rule('default-src'), ["'none'"]);
  assert.deepEqual(rule('script-src'), ["'self'"]);
  for (const name of ['connect-src', 'frame-src', 'object-src', 'base-uri', 'form-action']) assert.deepEqual(rule(name), ["'none'"], name);
  assert.deepEqual(rule('frame-ancestors'), ['app://ui']);
  assert.match(POLICIES.ui, /frame-src blob: app:\/\/files app:\/\/editor;/);
  assert.match(POLICIES.ui, /script-src 'self';/);
});
