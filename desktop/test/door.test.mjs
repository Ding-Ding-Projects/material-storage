// A small player, a stand-in for Mojang, and a stand-in server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes, getCiphers } from 'node:crypto';
import { connect, createServer } from 'node:net';
import { cfb8, createCodes, createDoor, serverHash } from '../src/local/minecraft/door.mjs';
import { join } from './door-player.mjs';

async function house(more = {}) {
  const behind = createServer((c) => c.on('error', () => {}).once('data', (d) => c.write(`SERVER heard ${d.length}`)));
  await new Promise((r) => behind.listen(0, '127.0.0.1', r));
  const lists = { allowed: [{ name: 'Robin', uuid: '1' }], ops: [], banned: [{ name: 'Bad_One', uuid: '2' }] };
  const known = new Map(); // what Mojang heard
  const notes = [];
  const door = createDoor({
    port: behind.address().port, lists: async () => lists, name: () => 'Our <server>', note: (n) => notes.push(n),
    approve: async (p) => { lists.allowed.push({ name: p.name, uuid: p.id }); return true; },
    wait: 400, fetcher: async (url) => { const q = new URL(url).searchParams; return known.get(q.get('username')) === q.get('serverId') ? Response.json({ id: 'ab'.repeat(16), name: q.get('username') }) : new Response(null, { status: 204 }); }, ...more,
  });
  const at = await door.start(0, 0);
  const send = (code, headers = {}) => fetch(`http://127.0.0.1:${at.page}/`, { method: 'POST', body: new URLSearchParams({ code }), headers });
  return { door, at, lists, notes, send, joined: (n, h) => known.set(n, h), close: async () => { await door.stop(); behind.close(); } };
}

test('the cipher and the sum are the ones the game uses', () => {
  if (getCiphers().includes('aes-128-cfb8')) { const key = randomBytes(16); const d = createDecipheriv('aes-128-cfb8', key, key); assert.equal(d.update(cfb8(key, Buffer.from('hello there'))).toString(), 'hello there'); }
  assert.equal(serverHash('Notch'), '4ed1f46bbe04bc756bcb17c0c7ce3e4632f06a48');
  assert.equal(serverHash('jeb_'), '-7c9d5b0044c130109a5d7b5fb5c317c02b4e28c1');
});

test('a listed player goes through, a stranger gets a code that works once, and then goes through', async () => {
  const h = await house();
  try {
    for (const name of ['Robin', 'Bad_One']) assert.match((await join(h.at.game, name, {})).server, /^SERVER heard \d+/, 'the server itself judges these');
    for (const protocol of [47, 760, 765, 769]) {
      const { words } = await join(h.at.game, `New${protocol}`, { protocol, joined: h.joined });
      assert.match(words, /Your code: [A-Z2-9]{4}-[A-Z2-9]{4}/);
      assert.ok(!/https?:|\/|www\./.test(words), 'no address in the message');
    }
    const { words } = await join(h.at.game, 'Kim_B', { joined: h.joined });
    const code = /code: (\S+)/.exec(words)[1];
    assert.equal((await h.send('AAAA-AAAA')).status, 400);
    const two = await Promise.all([h.send(code.toLowerCase()), h.send(code)]);
    assert.deepEqual(two.map((r) => r.status).sort(), [200, 400], 'only one of two at once');
    assert.match((await join(h.at.game, 'Kim_B', {})).server, /^SERVER/);
    assert.ok(!JSON.stringify(h.notes).includes(code), 'codes are never written down');
    const page = await (await fetch(`http://127.0.0.1:${h.at.page}/`)).text();
    assert.ok(page.includes('Our &#60;server&#62;') && !page.includes('Kim_B'));
    assert.equal((await fetch(`http://127.0.0.1:${h.at.page}/admin`)).status, 404);
  } finally { await h.close(); }
});

test('an account Mojang does not vouch for, a banned one and a guesser get nothing', async () => {
  const h = await house();
  try {
    assert.match((await join(h.at.game, 'Liar', { joined: () => {} })).words, /could not be verified/);
    const { words } = await join(h.at.game, 'Later_Banned', { joined: h.joined });
    h.lists.banned.push({ name: 'Later_Banned', uuid: 'x' });
    assert.equal((await h.send(/code: (\S+)/.exec(words)[1])).status, 403);
    assert.ok(!h.lists.allowed.some((p) => p.name === 'Later_Banned'));
    let last; for (let i = 0; i < 11; i++) last = await h.send('BBBB-BBBB');
    assert.equal(last.status, 429);
    const s = connect(h.at.game, '127.0.0.1'); s.on('error', () => {}); s.write(Buffer.from('GET / HTTP/1.1\r\n\r\n'));
    await new Promise((r) => s.on('close', r));
  } finally { await h.close(); }
});

test('codes end after ten minutes, when withdrawn, and when a newer one is given', () => {
  let t = 1e12;
  const c = createCodes({ now: () => t });
  const p = { id: 'a', name: 'A' };
  const one = c.give(p).code, two = c.give(p).code;
  assert.equal(c.take(one, 'x').why, 'wrong');
  assert.equal(c.take(two, 'x').profile, p);
  const three = c.give(p).code; t += 10 * 60_000 + 1;
  assert.equal(c.take(three, 'x').why, 'wrong');
  const four = c.give(p).code; c.forget();
  assert.equal(c.take(four, 'x').why, 'wrong');
  for (let i = 0; i < 4; i++) c.give(p);
  assert.equal(c.give(p), null, 'five in ten minutes at most');
});

for (const where of ['here', 'docker']) test(`the manager opens the door only for a checked whitelist, and approves on the real list of the server (${where})`, async () => {
  const { createManager } = await import('../src/local/minecraft/manager.mjs');
  const { mkdtemp, rm, writeFile, readFile } = await import('node:fs/promises'), { writeFileSync } = await import('node:fs');
  const path = await import('node:path');
  const dir = await mkdtemp(path.join((await import('node:os')).tmpdir(), 'mc-door-'));
  const known = new Map(), mojang = path.join(dir, 'mojang.json'), log = path.join(dir, 'docker.log'); await writeFile(mojang, '{}');
  const joined = (n, h) => { known.set(n, h); writeFileSync(mojang, JSON.stringify(Object.fromEntries(known))); };
  Object.assign(process.env, { FAKE_MOJANG: mojang, FAKE_DOCKER_LOG: log });
  process.env.FAKE_UUID = 'abababab-abab-abab-abab-abababababab';
  const m = createManager({ dir: path.join(dir, 'servers'), docker: { command: process.execPath, prefix: [path.join(import.meta.dirname, 'fake-docker.mjs')] }, java: { command: process.execPath, prefix: [path.join(import.meta.dirname, 'fake-java.mjs')] }, fetcher: async (url) => { const q = new URL(url).searchParams; return known.get(q.get('username')) === q.get('serverId') ? Response.json({ id: 'ab'.repeat(16), name: q.get('username') }) : new Response(null, { status: 204 }); } });
  const ask = async (op, more = {}) => { const r = await m.action({ op, ...more }); return r.ok ? JSON.parse(r.output) : r; };
  const free = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
  try {
    const { id } = await ask('mc-create', { name: 'Garden', version: '1.21.4', where, port: await free() });
    await writeFile(path.join(dir, 'servers', id, 'files', 'server.jar'), 'x');
    const ports = { port: await free(), pagePort: await free() };
    assert.match((await ask('mc-door-set', { id, on: true, ...ports })).error, /whitelist on first/);
    await ask('mc-settings-set', { id, values: { 'online-mode': 'false', 'white-list': 'true' } });
    assert.match((await ask('mc-door-set', { id, on: true, ...ports })).error, /proves nothing/);
    await ask('mc-settings-set', { id, values: { 'online-mode': 'true' } });
    assert.match((await ask('mc-door-set', { id, on: true, port: 25580, pagePort: 25580 })).error, /own/);
    assert.equal((await ask('mc-door-set', { id, on: true, ...ports })).open, true);
    await ask('mc-accept', { id, accept: true }); await ask('mc-start', { id });
    for (let i = 0; i < 100 && (await ask('mc-view', { id })).state !== 'running'; i++) await new Promise((r) => setTimeout(r, 30));
    const { words } = await join(ports.port, 'Kim_B', { joined });
    const r = await fetch(`http://127.0.0.1:${ports.pagePort}/`, { method: 'POST', body: new URLSearchParams({ code: /code: (\S+)/.exec(words)[1] }) });
    assert.equal(r.status, 200);
    assert.match(await readFile(path.join(dir, 'servers', id, 'files', 'whitelist.json'), 'utf8'), /Kim_B/);
    const v = await ask('mc-door', { id });
    assert.deepEqual(v.history.map((x) => [x.what, x.name]), [['approved', 'Kim_B'], ['code', 'Kim_B']]);
    if (where === 'docker') {
      const run = (await readFile(log, 'utf8')).trim().split('\n').map((l) => JSON.parse(l)).find((l) => l.includes('/door/door-run.mjs')); assert.ok(run, 'the door ran in a container');
      for (const x of ['--read-only', '--cap-drop']) assert.ok(run.includes(x)); assert.ok(run.filter((x, i) => run[i - 1] === '-v').every((x) => /[\\/]door:\/door:ro$/.test(x)), 'only its own program is lent to it');
    }
    assert.equal((await ask('mc-door-set', { id, on: false, ...ports })).open, false);
    await assert.rejects(fetch(`http://127.0.0.1:${ports.pagePort}/`));
  } finally { for (const k of ['FAKE_UUID', 'FAKE_MOJANG', 'FAKE_DOCKER_LOG']) delete process.env[k]; await m.shutdown(); await rm(dir, { recursive: true, force: true }); }
});
