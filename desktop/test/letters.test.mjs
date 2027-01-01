// One letter for each drive that should have one: no two the same, each with its own name, and the first drive keeps what it had.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../src/drive/index.mjs';
import { createLetters } from '../src/drive/many.mjs';

function desk(platform = 'win32') {
  const book = new Map([['drive', { letter: 'S' }]]), ran = [], told = [], engines = { '': 'first vault', a: 'vault of a', b: 'vault of b' }, used = new Set(['C', 'D']);
  const s = { me: { vault: 'first' }, get vault() { return engines['']; }, soon() {}, of: (id) => (engines[id] ? { me: {}, vault: engines[id], soon() {} } : null), open: async (id) => { if (!engines[id]) throw new Error('gone'); } };
  const make = (o) => createDrive({ ...o, platform, home: '/nowhere', ps: async (c) => { told.push(c); return /Get-Service/.test(c) ? 'running' : ''; }, run: async (f, a) => { ran.push(a); return { ok: true, out: '', error: '' }; }, exists: (p) => { const l = p[0]; assert.ok(![...l9].includes(l), 'it looked at a letter of its own'); return used.has(l); } });
  const l9 = { [Symbol.iterator]: () => (l ? [...(['', 'a', 'b'].map((i) => l.at(i)[0]).filter(Boolean))] : [])[Symbol.iterator]() };
  const l = createLetters({ storage: () => s, label: (id) => ({ a: "Anna's things", b: 'Work' })[id], kv: { get: async (k) => book.get(k), set: async (k, v) => { book.set(k, v); } }, dir: '/tmp', need: async () => '', tell() {}, make }); return { l, ran, told, book, s };
}
test('each drive gets another letter and its own name, and never looks at a letter of this app', async () => {
  const { l, ran, told } = desk(); assert.deepEqual(await l.ops['drive.on']({}), { at: 'S:' }); const a = await l.ops['drive.on']({ in: 'a' }), b = await l.ops['drive.on']({ in: 'b' }); assert.equal(new Set(['S:', a.at, b.at]).size, 3);
  assert.ok(told.some((c) => c.includes("'Material Storage'"))); assert.ok(told.some((c) => c.includes("'Anna''s things'"))); assert.ok(told.some((c) => c.includes("'Work'")));
  const st = await l.ops['drive.state']({ in: 'a' }); assert.equal(st.at, a.at); assert.ok(!st.letters.includes('S:') && !st.letters.includes(b.at)); await assert.rejects(l.ops['drive.on']({ in: 'first', letter: 'S:' }).then((r) => { if (r.at === 'S:') throw new Error('already there'); }), /already/);
  await l.ops['drive.off']({ in: 'a' }); assert.equal(l.on('a'), false); assert.equal(l.at('b'), b.at); assert.equal((await l.ops['drive.state']({ in: 'a' })).any, true); await l.unmount(); assert.equal(l.any, false); assert.equal(ran.filter((x) => x[2] === '/delete').length, 3);
});
test('only those that should come back do after a start, and one that is gone stops nothing', async () => {
  const { l, book } = desk(); await l.ops['drive.auto']({ in: 'b', on: true }); await l.ops['drive.auto']({ in: 'first', on: true }); book.set('letters', ['zz', ...book.get('letters')]); book.set('drive zz', { auto: true }); await l.again(); assert.equal(l.on(''), true); assert.equal(l.on('b'), true); assert.equal(l.on('a'), false); await l.unmount();
});
