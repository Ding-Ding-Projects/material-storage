// Run with Node 22.13+ without the desktop shell. Exercise the actual status,
// tray template and event handlers with a simulated bridge and clock.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

function load(name, context, exports) {
  const source = readFileSync(new URL(`../ui/src/${name}.ts`, import.meta.url), 'utf8');
  const code = stripTypeScriptTypes(source).replace(/^import .*$/gm, '').replace(/^export /gm, '');
  return runInNewContext(`${code}\n({${exports}})`, context, { filename: name });
}

const noop = () => '';
let language = 0, snapshot, tray;
const ui = {
  watch: noop, newSearch: noop, plain: () => true, html: String.raw, nothing: '',
  tp: (...words) => [words[language]].flat()[0], bytes: String, own: String,
};
const pages = load('pages', ui, 'standing, emptyUploads, progressOf, bar, when, STATE, vpnLane');
const events = {}, intervals = {}, timers = [];
const data = load('data', {
  on: (name, f) => { events[name] = f; },
  setInterval: (f, delay) => { intervals[delay] = f; },
  setTimeout: f => timers.push(f), storage: async () => ({ value: snapshot }),
}, 'look, drive, watch');
const sync = { state: 'idle', errors: [], holes: 0, total: 0, done: 0 };
const idle = { signedIn: true, questions: [], issues: [], sync, lately: [] };
snapshot = idle;
await data.look();
load('small', {
  ...ui, ...pages, ...data, mine: '', dress: noop, speakAsHere: noop, menus: noop, addEventListener: noop,
  btn: noop, iconBtn: noop, language: noop, applyTheme: noop, document: { getElementById: noop },
  on: (name, f) => { events[name] = f; }, render: result => { tray = result; },
}, 'draw');

test('only a clear idle snapshot reports completion in either language', async () => {
  const states = [
    { scanning: true, scanned: 23 }, { combining: true }, { pendingParts: 4 },
    { sync: { ...sync, state: 'working' } }, { sync: { ...sync, holes: 1 } },
    { sync: { ...sync, state: 'trouble' } }, { issues: [{}] }, { questions: [{ more: { count: 1 } }] },
    { backups: [{ waiting: 1 }] }, { safety: { online: true, onlyHere: 1 } },
    { drive: 'x', drives: [{ id: 'x', waiting: 2 }] }, { paused: { why: 'you' } },
    ...['later', 'part', 'paused', 'limit', 'going', 'waiting'].map(state => ({
      uploads: [{ state, path: 'one', size: 10, got: 0 }],
    })),
  ];
  const complete = /up to date|Nothing is waiting|全部都係最新|冇嘢等緊/;
  for (language of [0, 1]) {
    for (const state of states) {
      snapshot = { ...idle, ...state };
      await data.look();
      assert.doesNotMatch(tray, complete);
      assert.doesNotMatch(pages.emptyUploads(snapshot, false), complete);
      assert.notEqual(pages.standing(snapshot).tone, 'green');
    }
    snapshot = idle;
    await data.look();
    assert.match(tray, complete);
    assert.match(pages.emptyUploads(idle, false), complete);
    assert.doesNotMatch(pages.emptyUploads(idle, true), complete);
  }
  language = 0;
});

test('opening the tray refreshes the scan and polling stops after completion', async () => {
  snapshot = { ...idle, scanning: true, scanned: 50 };
  events.shown();
  await new Promise(setImmediate);
  assert.match(tray, /50 entries checked/);
  assert.doesNotMatch(tray, /<progress[^>]*value=/);
  snapshot = { ...idle, pendingParts: 3 };
  intervals[1000]();
  events.drive();
  assert.equal(timers.length, 1);
  timers.shift()();
  await new Promise(setImmediate);
  assert.match(tray, /3 required copies pending/);
  intervals[1000]();
  assert.equal(timers.length, 0);
});

test('progress ignores stale totals and deferred uploads', () => {
  const d = { ...idle, sync: { ...sync, done: 1, total: 4 } };
  assert.equal(pages.progressOf(d), undefined);
  d.sync.state = 'working';
  assert.equal(pages.progressOf(d), 0.25);
  assert.equal(pages.progressOf({ ...d, scanning: true }), undefined);
  assert.equal(pages.progressOf({ ...idle, uploads: [
    { state: 'going', got: 5, size: 10 }, { state: 'paused', got: 0, size: 100 },
  ] }), 0.5);
});

test('active uploads and files waiting to start have different headings', () => {
  language = 0;
  const queue = state => ({ ...idle, uploads: [{ state, path: 'sample', size: 100, got: 0 }] });
  assert.match(pages.standing(queue('going')).head, /going up/);
  assert.match(pages.standing(queue('waiting')).head, /upload queue/);
});

test('a failed drive read does not trigger an immediate redraw and retry loop', async () => {
  let reads = 0;
  const bridge = load('data', {
    on: noop, setInterval: noop, setTimeout: noop,
    storage: async () => ++reads === 1 ? { failed: { message: 'busy' } } : { value: idle },
  }, 'look, drive, watch, driveUnavailable');
  const view = load('pages', { ...ui, ...bridge, location: { hash: "#/drive" }, redraw: noop, btn: label => label }, 'driveWait');
  bridge.watch(() => bridge.drive());
  assert.match(view.driveWait(), /Loading drive details/);
  await bridge.look();
  assert.equal(reads, 1);
  assert.match(view.driveWait(), /Could not read drive status[\s\S]*Try again/);
  await bridge.look();
  assert.equal(bridge.drive(), idle);
  assert.equal(bridge.driveUnavailable(), false);
});

test('native status timeouts release refreshes, ignore late replies and never expire writes', async () => {
  const pending = new Map(), messages = [];
  let receive;
  const webview = {
    addEventListener: (_, listener) => { receive = listener; },
    postMessage: m => messages.push(m),
  };
  const bridge = load('door', {
    chrome: { webview },
    setTimeout: (f, delay) => { pending.set(delay, f); return delay; },
    clearTimeout: id => pending.delete(id),
  }, 'storage, waiting');
  const reply = (i, value) => receive({ data: { id: messages[i].id, call: true, value } });
  const read = bridge.storage('drive.now'), write = bridge.storage('drive.set', { start: true });
  assert.equal(pending.size, 1);
  pending.get(20000)();
  assert.equal((await read).failed.code, 'busy');
  const retry = bridge.storage('drive.now');
  reply(0, { stale: true });
  reply(2, idle);
  assert.equal((await retry).value, idle);
  const account = bridge.storage('state');
  pending.get(60000)();
  assert.equal((await account).failed.code, 'busy');
  assert.equal(bridge.waiting.size, 1);
  reply(1, 'saved');
  assert.equal((await write).value, 'saved');
  assert.equal(bridge.waiting.size, 0);
  assert.equal(pending.size, 0);
});
