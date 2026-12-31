// The page never names a folder for a download. Without the step tried here the engine got none and failed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sendTo } from '../src/send-to.mjs';

const ways = (picked) => { let asked = 0; return { saves: () => 'D:\\Saved', pick: async () => { asked++; return picked; }, get asked() { return asked; } }; };

test('a download goes to the folder for saved files, and nobody is asked', async () => {
  const w = ways('X:\\'); assert.deepEqual(await sendTo({ ids: ['a'], format: 'plain', to: { downloads: true } }, w), { ids: ['a'], format: 'plain', to: { dir: 'D:\\Saved' } }); assert.equal(w.asked, 0);
  assert.deepEqual((await sendTo({ ids: ['a'] }, w)).to, { dir: 'D:\\Saved' });
});
test('an export asks where, and a closed window stops it', async () => {
  assert.deepEqual((await sendTo({ ids: ['a'], to: { ask: true } }, ways('E:\\Out'))).to, { dir: 'E:\\Out' });
  assert.equal(await sendTo({ ids: ['a'], to: { ask: true } }, ways(null)), null);
});
test('a folder that is named stays, and the page still asks in the words known here', async () => {
  assert.deepEqual((await sendTo({ to: { dir: 'F:\\x' } }, ways('no'))).to, { dir: 'F:\\x' });
  const page = ['actions.ts', 'dialogs.ts'].map((f) => readFileSync(new URL(`../../ui/src/files/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const word of ['downloads: true', 'ask: true']) assert.ok(page.includes(word), word);
  assert.match(readFileSync(new URL('../src/ipc.mjs', import.meta.url), 'utf8'), /op === 'send'.*sendTo\(/s);
});
