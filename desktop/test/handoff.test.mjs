// What a browser may hand over, and what the extension takes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { linkIn, parseLink, runs } from '../src/handoff.mjs';
import { DEFAULTS, linkFor, takes } from '../../browser-extension/link.js';

test('a link names one address, a name and a size, and nothing else', () => {
  const l = linkFor('https://a.test/x.zip?key=a&b=ü#part', { name: 'C:\\Users\\me\\x y.zip', size: 12 }); assert.deepEqual(parseLink(l), { url: 'https://a.test/x.zip?key=a&b=%C3%BC#part', name: 'x y.zip', size: 12 });
  for (const bad of ['material-storage://open?url=https://a.test', 'material-storage://download', 'material-storage://download?url=file:///etc/passwd', 'material-storage://download?url=javascript:1', 'material-storage://download?url=https://a:b@c.test/', 'https://a.test', 'material-storage://download?url=https://a.test&name=a%00b', `material-storage://download?url=https://a.test/${'x'.repeat(30_000)}`]) assert.equal(parseLink(bad), null, bad);
  assert.equal(parseLink('material-storage://download?url=https://a.test/&size=-4&parent=x&own=1').size, null); assert.equal(linkIn(['app', '--x', l]), l); for (const u of ['blob:https://a.test/1', 'data:text/plain,1', 'https://a:b@c.test/x', 'x']) assert.equal(linkFor(u), null, u);
});
test('the extension only takes what the person asked it to', () => {
  const item = { state: 'in_progress', url: 'https://files.a.test/x.zip', totalBytes: 5e6, fileSize: 5e6 }, on = { ...DEFAULTS, capture: true };
  assert.equal(takes(item, DEFAULTS), false); assert.equal(takes(item, on), true); assert.equal(takes(item, { ...on, least: 50e6 }), false); assert.equal(takes({ ...item, totalBytes: -1, fileSize: -1 }, { ...on, least: 1e6 }), false); assert.equal(takes(item, { ...on, leave: ['a.test'] }), false); assert.equal(takes({ ...item, url: 'https://nota.test/x' }, { ...on, leave: ['a.test'] }), true);
  assert.equal(takes({ ...item, incognito: true }, on), false); assert.equal(takes({ ...item, url: 'blob:https://a.test/1' }, on), false); assert.equal(takes({ ...item, byExtensionId: 'x' }, on), false); assert.equal(takes({ ...item, state: 'complete' }, on), false);
});
test('programs are told from files that are only shown', () => { for (const n of ['a.exe', 'b.MSI', 'c.ps1', 'x.pdf.lnk', 'y.AppImage']) assert.ok(runs(n), n); for (const n of ['a.pdf', 'exe', 'b.zip', 'c.mp4']) assert.ok(!runs(n), n); });
test('it asks for no site, no cookie and no page', () => { const m = JSON.parse(readFileSync(new URL('../../browser-extension/manifest.json', import.meta.url))); assert.deepEqual(m.permissions, ['activeTab', 'contextMenus', 'downloads', 'storage']); assert.equal(m.host_permissions, undefined); assert.equal(m.content_scripts, undefined); });
