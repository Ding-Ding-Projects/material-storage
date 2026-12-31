// A save the person called off stops the work. It is not shown as done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webPlatform } from '../src/platform/web.js';
import { createWork } from '../src/work.js';

async function send(save) {
  const platform = await webPlatform({ store: {}, save }), work = createWork();
  const w = work.start('out', 'two', async () => { const out = await platform.target({ downloads: true }, {}); for (const name of ['a', 'b']) { const f = await out.file([name]); await f.write(new Uint8Array([1])); await f.close(); } return out.done(); });
  await w.ended.catch(() => {});
  return work.list()[0];
}

test('a called-off save is stopped, and no further file is offered', async () => {
  let asked = 0; const w = await send(async () => { asked++; return false; });
  assert.equal(w.state, 'stopped'); assert.equal(w.error, undefined); assert.equal(asked, 1);
});
test('a save that says nothing or yes is done', async () => {
  assert.equal((await send(async () => {})).state, 'done');
  assert.equal((await send(async () => true)).state, 'done');
});
