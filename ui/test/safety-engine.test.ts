// The line on the page with the real engine behind it, and a folder as the storage place: nobody pretends the numbers here.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Blob as NodeBlob } from 'node:buffer';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { standing, wordFor, type Device } from '../src/files/safety';

// The page's own kind of bytes is not the one of Node, nor is its Blob, and the engine runs on Node here.
globalThis.Uint8Array = Object.getPrototypeOf(Buffer); globalThis.Blob = NodeBlob as any;
// @ts-expect-error The engine is plain JavaScript.
const { createStorage } = await import('../../core/src/storage.js');
// @ts-expect-error The engine is plain JavaScript.
const { nodePlatform } = await import('../../core/src/platform/node.js');
const secret = { put: async (t: string) => Buffer.from(t).toString('base64'), get: async (t: string) => Buffer.from(t, 'base64').toString() }, tmp = () => mkdtempSync(join(tmpdir(), 'ms-line-'));
let s: any; afterEach(async () => { await s?.close(); });
it('goes from only here to safe at a named place, and never says safe on the way', async () => {
  const seen: { kind: string; tone: string }[] = [], device: Device = 'ios', say = (v: any) => standing(v, { device, online: true }), dir = join(tmp(), 'Box'); mkdirSync(dir);
  s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: (n: string, v: any) => { if (n === 'state' && v.signedIn) { const l = say(v); seen.push({ kind: l.kind, tone: l.tone }); if (l.tone === 'ok' && v.standing.files) expect([v.standing.waiting, v.standing.unknown, v.standing.open]).toEqual([0, 0, 0]); } } });
  const now = async () => say(await s.call('state')), word = async (id: string) => wordFor(await s.call('item', { id }), (await s.call('state')).places)!.text[0];
  await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); const { id } = await s.call('write', { name: 'a.txt', text: 'hello' });
  expect((await now()).head[0]).toBe('Only on this device'); expect(await word(id)).toBe('Only on this device');
  await s.call('place.folder', { dir }); await s.call('sync'); let l = await now(); expect(['safe', 'fewer']).toContain(l.kind); expect(l.text[0]).toContain('At the folder Box, today'); expect(await word(id)).toBe('Safe at the folder Box'); await new Promise((r) => { setTimeout(r, 100); }); expect(seen.at(-1)!.kind, 'the screens are told too').toBe(l.kind);
  const b = await s.call('write', { name: 'b.txt', text: 'more' }); l = await now(); expect(l.tone, l.head[0]).not.toBe('ok'); expect(await word(b.id)).toBe('Only on this device, waiting');
  rmSync(dir, { recursive: true }); writeFileSync(dir, 'in the way'); await s.call('sync').catch(() => {}); l = await now(); expect(l.tone, `${l.head[0]} ${l.text[0]}`).not.toBe('ok'); expect(await word(b.id)).not.toContain('Safe');
});
