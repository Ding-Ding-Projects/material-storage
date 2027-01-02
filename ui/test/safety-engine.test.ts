// The line on the page with the real engine behind it, and a folder as the storage place: nobody pretends the numbers here.
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
it('never says that all is safe from the moment files come in until they have arrived, fed only with what the screens are told', async () => {
  const seen: { tone: string; head: string; text: string; end: number }[] = [], from = mkdtempSync(join(tmpdir(), 'ms-in-')), dir = join(tmp(), 'Box'); mkdirSync(dir); let state: any, jobs: any[] = [];
  const look = () => { if (!state?.standing) return; const l = standing(state, { jobs, device: 'computer', online: true }); seen.push({ tone: l.tone, head: l.head[0], text: l.text[0], end: state.standing.finished?.no ?? 0 }); };
  s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: (n: string, v: any) => { if (n === 'state') state = v; else if (n === 'work') jobs = v; else return; look(); } });
  await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); await s.call('place.folder', { dir }); await s.call('copies', { n: 1 }); await s.call('write', { name: 'a.txt', text: 'hello' }); await s.call('sync'); await new Promise((r) => { setTimeout(r, 400); });
  expect(seen.at(-1)).toMatchObject({ tone: 'ok', head: 'Your file is safe' }); const before = seen.at(-1)!.end; seen.length = 0;
  for (const n of ['b', 'c', 'd']) writeFileSync(join(from, `${n}.bin`), Buffer.from(Array.from({ length: 600_000 }, (_, i) => (i * 2654435761 + n.charCodeAt(0)) >>> 13)));
  await s.call('bring', { from: { paths: ['b', 'c', 'd'].map((n) => join(from, `${n}.bin`)) } }); for (let i = 0; i < 200 && (seen.at(-1)?.end ?? 0) === before; i++) await new Promise((r) => { setTimeout(r, 50); });
  const first = seen.findIndex((x) => x.head.startsWith('Locking')), mid = seen.slice(first).filter((x) => x.end === before); expect(first).toBeGreaterThan(-1); expect(mid.some((x) => x.tone !== 'ok' && !x.head.startsWith('Locking'))).toBe(true); expect(mid.filter((x) => x.tone === 'ok')).toEqual([]); expect(seen.at(-1)!.head).toBe('All 4 files are safe');
}, 30_000);
it('names the resting place when the only copy is there, and the button uses it again', async () => {
  const say = async () => standing(await s.call('state'), { device: 'computer', online: true }), root = tmp(), box = join(root, 'Box'), usb = join(root, 'Usb'); mkdirSync(box); mkdirSync(usb);
  s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} }); await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); await s.call('copies', { n: 1 });
  const { id: first } = await s.call('place.folder', { dir: box }), { id } = await s.call('write', { name: 'a.txt', text: 'hello' }); await s.call('sync'); await s.call('place.folder', { dir: usb }); await s.call('makeRoom', { keep: 0 }); await s.call('place.off', { id: first, off: true }); await s.call('sync');
  const l = await say(); expect(l.text[0]).toBe('What is missing is at the folder Box, which is resting.'); expect(l.button).toMatchObject({ do: 'use', place: { id: first } }); expect(wordFor(await s.call('item', { id }), (await s.call('state')).places)!.text[0]).toBe('Not sent: what is missing is at the folder Box, which is resting');
  await s.call('place.off', { id: l.button!.place!.id, off: false }); expect((await say()).tone).not.toBe('no'); await s.call('sync'); expect((await say()).kind).toBe('safe');
});
it('says what the second copy waits for when its place asked for a break or its disk is out', async () => {
  const say = async () => standing(await s.call('state'), { device: 'computer', online: true }), root = tmp(), box = join(root, 'Box'), usb = join(root, 'Usb'); mkdirSync(box); mkdirSync(usb);
  s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: () => {} }); await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); await s.call('place.folder', { dir: box }); await s.call('place.folder', { dir: usb }); await s.call('write', { name: 'a.txt', text: 'hello' });
  const q = s.vault.places[1], put = q.put, until = Date.now() + 900_000; q.put = async () => { throw Object.assign(new Error('GitHub asked for a pause.'), { again: true, until }); }; await s.call('sync'); let l = await say();
  expect(l.kind).toBe('pause'); expect(l.text[0]).toMatch(/^Your files are safe at the folder Box\. 1 waits for a further copy\. Goes on at \d\d:\d\d\.$/);
  q.put = put; renameSync(usb, `${usb} away`); await s.call('sync'); l = await say(); expect(l.kind).toBe('unplugged'); expect(l.head[0]).toBe('The folder Usb is not connected'); expect(l.text[0]).toContain('Plug in its disk.'); renameSync(`${usb} away`, usb); await s.call('sync'); expect((await say()).kind).toBe('safe');
});
it('a lock in the middle of sending hides nothing: what was sent before it counts in the message that comes after', async () => {
  const dir = join(tmp(), 'Box'), told: any[] = []; mkdirSync(dir); s = await createStorage(nodePlatform({ dir: tmp(), secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: (n: string, v: any) => { if (n === 'state') told.push(v); } });
  await s.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } }); await s.call('place.folder', { dir }); await s.call('copies', { n: 1 }); await s.call('sync');
  const big = (k: number) => Array.from({ length: 300_000 }, (_, i) => ((i * 2654435761 + k) >>> 7).toString(36)).join(''), q = s.vault.places[0], put = q.put; let n = 0, stuck: () => void = () => {}; const held = new Promise<void>((r) => { stuck = r; });
  // The second part is on its way when the files lock, and the lock ends it.
  q.put = async (name: string, b: unknown, o: any) => { if (name[0] === 'p' && ++n === 2) { stuck(); await new Promise((_, no) => { o.signal.addEventListener('abort', () => no(o.signal.reason)); }); } return put.call(q, name, b, o); };
  for (const k of [1, 2, 3]) await s.call('write', { name: `${k}.txt`, text: big(k) }); void s.call('sync').catch(() => {}); await held; await s.call('lock');
  const last = told.filter((v) => !v.locked).at(-1); expect(last.standing.batch).toMatchObject({ files: 3, parts: 1 }); expect((await s.call('state')).locked).toBe(true); expect((await s.call('state')).standing).toBeUndefined();
  await s.call('unlock', { password: 'purple otters dance 41' }); const open = await s.call('state'); expect(standing(open, { device: 'ios', online: true }).tone).not.toBe('ok');
  await s.call('sync'); const end = await s.call('state'); expect(end.standing.finished).toMatchObject({ files: 3, no: (last.standing.finished?.no ?? 0) + 1 }); expect(standing(end, { device: 'ios', online: true }).head[0]).toBe('All 3 files are safe');
}, 30_000);
