// The drive letter on Windows, with Windows itself played by stand-ins: which letters are offered,
// and that the helper never looks at the letter it serves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrive } from '../src/drive/index.mjs';

function setUp() {
  const store = new Map(), taken = new Set(['D']), asked = [], commands = [];
  const drive = createDrive({
    vault: () => null, changed() {}, dir: '', platform: 'win32', need: async () => '',
    kv: { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); } },
    exists: (p) => { asked.push(p[0]); return taken.has(p[0]); },
    ps: async (script) => (script.includes('Get-Service') ? 'running' : ''),
    run: async (file, args) => { commands.push(args.join(' ')); if (args.includes('/delete')) taken.delete(args[1][0]); else taken.add(args[1][0]); return { ok: true, out: '', error: '' }; },
  });
  return { drive, asked, commands, taken };
}

test('while the drive is on, its own letter is never looked at', async () => {
  const { drive, asked, commands } = setUp();
  assert.equal((await drive.ops['drive.on']()).at, 'S:'); assert.match(commands[0], /^use S: \\\\127\.0\.0\.1@\d+\\DavWWWRoot\\[0-9a-f]{48} \/persistent:no$/);
  asked.length = 0; const state = await drive.ops['drive.state']();
  assert.equal(state.on, true); assert.equal(state.at, 'S:'); assert.equal(state.letter, 'S:');
  // Windows would ask this process about S: while the process waits for that answer.
  assert.ok(!asked.includes('S'), 'the served letter was looked at'); assert.ok(!state.letters.includes('S:'));
  await drive.ops['drive.off']();
});

test('after the drive is off its letter is offered again', async () => {
  const { drive, commands, taken } = setUp();
  await drive.ops['drive.on'](); await drive.ops['drive.off']();
  assert.equal(commands.at(-1), 'use S: /delete /y'); assert.ok(!taken.has('S'));
  const state = await drive.ops['drive.state'](); assert.equal(state.on, false); assert.ok(state.letters.includes('S:')); assert.ok(!state.letters.includes('D:'));
});

test('a letter that is in use is refused, and the server does not stay behind', async () => {
  const { drive } = setUp();
  await assert.rejects(drive.ops['drive.on']({ letter: 'D:' }), /already in use/); assert.equal(drive.dav.on, false);
});
