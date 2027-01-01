// Lasting links: what the page can read and nobody else, the page in the person's own repository, and following a tunnel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dishName, isLinkName, lockNote, MARK, newLink, newRepo, newWatch, openNote, openSeen, signSeen, TUNNEL, whereTo } from '../src/lasting.js';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { pageStandIn } from './github-page-stand-in.mjs';

const PW = 'purple otters dance 41', cost = { ops: 2, mem: 64 << 20 }, secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() }, A = 'https://one-two.trycloudflare.com', B = 'https://three-four.trycloudflare.com';
const open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close?.(); });

test('a note opens only with the key of its link and under its own name', async () => {
  const l = newLink('har-gow-27'), o = { open: true, at: 5, to: A, key: '#2.secret', until: 9 }, n = await lockNote(l, o); assert.ok(!/trycloudflare|secret/.test(Buffer.from(n, 'base64url').toString('latin1'))); assert.deepEqual(await openNote(l.key, l.name, `${n}\n`), { v: 1, ...o });
  await assert.rejects(openNote(newLink('x').key, l.name, n)); await assert.rejects(openNote(l.key, 'siu-mai-04', n)); assert.equal(n.length, (await lockNote(l, { open: false })).length, 'open and closed look the same from outside');
  assert.ok(isLinkName(dishName())); for (const bad of ['', 'A', 'a b', '-a', 'a-', '../x', 'a'.repeat(41)]) assert.ok(!isLinkName(bad), bad); assert.ok(TUNNEL.test(A)); for (const bad of ['http://a.trycloudflare.com', 'https://a.trycloudflare.com.evil.org', 'https://evil.org/.trycloudflare.com', 'https://x@a.trycloudflare.com']) assert.ok(!TUNNEL.test(bad), bad);
  assert.match(newRepo('sam', 'my-shares'), /^https:\/\/github\.com\/new\?owner=sam&name=my-shares&.*visibility=public$/);
});

test('the page follows the watcher only when the watcher signed it', async () => {
  const w = await newWatch(), other = await newWatch(), seen = await signSeen(w.there, 'har-gow-27', { at: 20, to: B, until: 90 }); assert.ok(!JSON.stringify(w.there).includes(w.page.pub)); const got = await openSeen(w.page, 'har-gow-27', seen); assert.equal(got.to, B);
  await assert.rejects(openSeen(w.page, 'siu-mai-04', seen)); const forged = await signSeen({ seal: w.there.seal, sign: other.there.sign }, 'har-gow-27', { at: 99, to: 'https://bad.trycloudflare.com', until: 99 }); await assert.rejects(openSeen(w.page, 'har-gow-27', forged), 'someone who knows everything but the signing key');
  const note = { open: true, at: 10, to: A, key: '#k', until: 50 }; assert.equal(whereTo(note, got, 30).to, B); assert.equal(whereTo({ ...note, at: 30 }, got, 30).to, A, 'the newer word counts'); assert.equal(whereTo(note, got, 60).closed, undefined); assert.ok(whereTo(note, null, 60).closed); assert.ok(whereTo({ open: false, at: 99 }, got, 30).closed); assert.ok(whereTo(null).closed);
});

async function app(gh, { dir = mkdtempSync(join(tmpdir(), 'ms-l-')), live, cli } = {}) {
  const plat = nodePlatform({ dir, secret, name: 'Test', config: { github: { api: gh.base, uploads: gh.base, raw: `${gh.base}/raw`, gap: 0 } } }); plat.live = live; plat.githubCli = cli; const s = await createStorage(plat, { cost }); open.push(s); return s;
}
const fakeLive = () => { const L = { url: A, until: 0, on: true, asked: [], stopped: [], page: async () => `<!doctype html>\n${MARK}\n<body data-at="{{owner}}/{{repo}}">`, sshKey: () => ({ open: 'ssh-ed25519 AAAA', shut: 'PRIVATE' }), watch: async (s, o) => { L.asked.push([s.live.name, o]); }, look: async () => (L.on ? { on: true, url: L.url, until: L.until } : { on: false }), stop: async (s) => { L.stopped.push(s.id); L.on = false; }, extend: async (_s, t) => { L.until = t; }, runs: () => L.on, close: async () => {},
  open: async (o) => { const parts = []; L.until = o.until; return { put: async (n, b) => { parts.push([n, b]); }, start: async () => ({ url: L.url, name: 'box-1', until: o.until }), stop: async () => { L.failed = true; } }; } }; return L; };
const cliOf = (gh) => ({ here: async () => 'sam', use: async () => ({ token: gh.token, login: 'sam' }), sign: async ({ tell }) => { tell({ step: 'code', code: 'ABCD-1234', page: 'https://github.com/login/device' }); await new Promise((ok) => setTimeout(ok, 60)); return { token: gh.token, login: 'sam' }; } });
const until = async (f) => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 30)); } throw new Error(`waited in vain: ${f}`); };
const noteAt = async (gh, l) => openNote(l.link.split('#')[1], l.name, gh.s.repos.get('my-shares').branches.get('addresses').get(`${l.name}.txt`).toString());

test('from the sign-in to a link that follows its share and closes', async () => {
  const gh = await pageStandIn(); open.push(gh); const live = fakeLive(), a = await app(gh, { live, cli: cliOf(gh) }); await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await a.call('write', { name: 'x.txt', text: 'hello' });
  assert.equal((await a.call('lasting.look')).step, 'sign'); await a.call('github.sign'); assert.equal((await until(async () => (await a.call('lasting')).signing?.code && a.call('lasting'))).signing.code, 'ABCD-1234'); await until(async () => (await a.call('lasting')).signed?.login === 'sam');
  const ask = await a.call('lasting.look'); assert.equal(ask.step, 'repo'); assert.match(ask.form, /github\.com\/new\?owner=sam&name=my-shares/); assert.equal(gh.s.repos.size, 0, 'the app never makes it');
  gh.repo('my-shares'); assert.equal((await a.call('lasting.look')).step, 'ready'); const main = gh.s.repos.get('my-shares').branches.get('main'); assert.match(main.get('index.html').toString(), /data-at="sam\/my-shares"/); assert.ok(main.has('404.html') && main.has('.nojekyll') && main.has('README.md'));
  const l = await a.call('lasting.add', { name: 'har-gow-27' }); assert.match(l.link, /\/site\/my-shares\/har-gow-27\/#[\w-]{43}$/); assert.ok(main.has('har-gow-27/index.html')); assert.equal((await noteAt(gh, l)).open, false); await assert.rejects(a.call('lasting.add', { name: 'har-gow-27' }), /already/); await assert.rejects(a.call('lasting.add', { name: 'A b' }), /small letters/);
  const builds = gh.s.builds, ids = [a.vault.find('x.txt')], s = await a.call('shareLive', { ids, run: 'docker', lasting: 'har-gow-27' }); assert.equal(s.link, l.link); let n = await noteAt(gh, l); assert.equal(n.to, A); assert.match(n.key, /^#2\./); assert.ok(n.open); assert.equal(n.watch, undefined);
  await assert.rejects(a.call('shareLive', { ids, run: 'docker', lasting: 'har-gow-27' }), /uses that link/); await assert.rejects(async () => a.call('lasting.remove', { name: 'har-gow-27' }), /uses that link/);
  live.url = B; await a.follow(); n = await noteAt(gh, l); assert.equal(n.to, B, 'the link follows the new address'); assert.ok((await a.call('lasting')).links[0].moved); await a.call('shareMore', { id: s.id, hours: 6 }); await until(async () => (await noteAt(gh, l)).until === live.until);
  assert.equal(gh.s.builds, builds, 'a new address needs no new build of the page'); assert.ok(!JSON.stringify([...gh.s.repos.get('my-shares').branches].map(([k, v]) => [k, [...v].map(([x, y]) => [x, y.toString()])])).includes(l.link.split('#')[1]), 'the key is nowhere at GitHub');
  await a.call('unshare', { id: s.id }); assert.equal((await noteAt(gh, l)).open, false); live.on = true; const again = await a.call('shareLive', { ids, run: 'docker', lasting: 'har-gow-27' }); assert.equal(again.link, l.link, 'the same link for the next share'); live.on = false; await a.follow(); assert.equal((await noteAt(gh, l)).open, false, 'it ended by itself');
  await a.call('lasting.remove', { name: 'har-gow-27' }); assert.ok(!main.has('har-gow-27/index.html')); assert.equal((await a.call('lasting')).links.length, 0);
});

test('the watcher gets a key for one other repository, and none of the secrets', async () => {
  const gh = await pageStandIn(); open.push(gh); const live = fakeLive(), a = await app(gh, { live, cli: cliOf(gh) }); await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await a.call('write', { name: 'x.txt', text: 'hello' }); await a.call('github.sign', { use: true }); await until(async () => (await a.call('lasting')).signed?.full); gh.repo('my-shares'); await a.call('lasting.look'); const l = await a.call('lasting.add'), ids = [a.vault.find('x.txt')];
  await assert.rejects(a.call('shareLive', { ids, run: 'docker', lasting: l.name, watch: true }), /Set up the watcher/); assert.equal((await a.call('lasting.watch')).step, 'repo'); gh.repo('my-shares-addresses'); assert.equal((await a.call('lasting.watch')).step, 'ready'); const w = gh.s.repos.get('my-shares-addresses'); assert.equal(w.actions, false); assert.equal(w.pages, null);
  const s = await a.call('shareLive', { ids, run: 'docker', lasting: l.name, watch: true }); assert.equal(w.keys.length, 1); assert.equal(w.keys[0].read_only, false); assert.equal(gh.s.repos.get('my-shares').keys.length, 0, 'it cannot touch the page'); const [, told] = live.asked[0], n = await noteAt(gh, l), said = JSON.stringify(told);
  for (const x of [gh.token, l.link.split('#')[1], n.key, n.key.split('.').at(-1), n.watch.pub]) assert.ok(!said.includes(x)); const seen = await signSeen(told, l.name, { at: Date.now() + 5, to: B, until: n.until }); assert.equal(whereTo(n, await openSeen(n.watch, l.name, seen)).to, B);
  await a.call('unshare', { id: s.id }); assert.equal(w.keys.length, 0, 'its key goes with the share');
});

test('a smaller sign-in: the person turns the page on, and a repository with something else is left alone', async () => {
  const gh = await pageStandIn({ full: false }); open.push(gh); const a = await app(gh, { live: fakeLive(), cli: cliOf(gh) }); await a.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await a.call('github.sign', { use: true }); await until(async () => (await a.call('lasting')).signed);
  gh.repo('my-shares', { branches: new Map([['main', new Map([['package.json', Buffer.from('{}')]])]]) }); await assert.rejects(a.call('lasting.look'), /something else/); gh.repo('my-shares', { private: true }); await assert.rejects(a.call('lasting.look'), /private/);
  const r = gh.repo('my-shares'), o = await a.call('lasting.look'); assert.equal(o.step, 'hand'); assert.match(o.form, /sam\/my-shares\/settings\/pages$/); r.pages = { source: { branch: 'main' } }; assert.equal((await a.call('lasting.look')).step, 'ready');
});
