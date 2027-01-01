// The restaurant for real: a part goes to a registry, and Docker starts what somebody would get who pulls it.
// node share/test/box/restaurant.mjs, with a registry on localhost:5000. With a name behind it, in that running browser too.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dockerPlace } from '../../../core/src/places/dockerhub.js';
import { newName } from '../../../core/src/object.js';
import { random } from '../../../core/src/sodium.js';
import '../../../core/src/index.js';
import { html } from '../../restaurant/page.mjs';
const say = (x) => console.log(`TRY the restaurant: ${x}`), run = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim(), registry = 'http://localhost:5000', p = dockerPlace({ user: 'sam', token: 'x', registry, hub: registry, gap: 0 }), n = newName('p'), x = random(3_000_000); await p.put(n, x); const tag = (await (await fetch(`${registry}/v2/sam/material-storage-files/tags/list`)).json()).tags[0], image = `localhost:5000/sam/material-storage-files:${tag}`;
run('pull', '-q', image); const size = Number(run('image', 'inspect', '-f', '{{.Size}}', image)); say(`${run('image', 'inspect', '-f', '{{.Os}}/{{.Architecture}}', image)}, ${Math.round(size / 1024)} KB`); assert.ok(size < 400_000, 'the locked part does not come along'); const id = run('run', '-d', '--rm', '-p', '127.0.0.1:8123:8080', '--read-only', '--cap-drop', 'ALL', '--memory', '16m', image);
try {
  let r; for (let i = 0; i < 40 && !r; i++) { r = await fetch('http://127.0.0.1:8123/').catch(() => null); if (!r) await new Promise((ok) => setTimeout(ok, 250)); } assert.ok(r, run('logs', id)); const page = await r.text(); assert.equal(page, html()); assert.match(page, /Locked files are stored with this image/); assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); assert.equal((await fetch('http://127.0.0.1:8123/etc/passwd')).status, 404);
  const many = await Promise.all(Array.from({ length: 200 }, () => fetch('http://127.0.0.1:8123/').then((y) => y.text()).then((y) => y.length === page.length, () => false))); assert.ok(many.filter(Boolean).length >= 190, `${many.filter(Boolean).length} of 200`); say('Docker starts it, it shows the menu and the line about the locked files, and 200 visitors at once get it too');
} finally { const was = Date.now(); run('stop', id); assert.ok(Date.now() - was < 5000, 'it stops at once'); }
if (process.argv[2]) { const pw = await import('playwright'), b = await pw[process.argv[2]].launch(), t = await b.newPage({ viewport: { width: 390, height: 800 }, locale: 'en-US' }), bad = []; t.on('pageerror', (e) => bad.push(e.message)); t.on('console', (m) => m.type() === 'error' && bad.push(m.text())); await t.setContent(html()); await t.getByRole('button', { name: 'Siu mai' }).click(); assert.match(await t.locator('#slip').innerText(), /Siu mai/); await t.getByRole('button', { name: '中文' }).click(); await t.getByRole('heading', { name: '今日餐牌' }).waitFor(); assert.ok(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(bad, []); await b.close(); say(`the menu can be ticked, in both languages, in ${process.argv[2]}`); }
assert.deepEqual(await dockerPlace({ user: 'sam', registry, hub: registry, gap: 0 }).get(n), x); say('and the locked part beside it comes back whole');
process.exit(0);
