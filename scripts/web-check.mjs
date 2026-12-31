// Tries a running host the way two devices would: one makes an account and puts files in, another signs in
// and reads them. With --again it signs in after a restart and finds everything still there.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../core/src/storage.js';
import { nodePlatform } from '../core/src/platform/node.js';
const base = process.argv[2], again = process.argv.includes('--again'), cost = { ops: 2, mem: 64 << 20 }, who = { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'own', base } }, secret = { put: async (t) => t, get: async (t) => t };
const device = () => createStorage(nodePlatform({ dir: mkdtempSync(join(tmpdir(), 'ms-web-')), secret, name: 'Check' }), { cost }), fail = (m) => { console.error(m); process.exit(1); };
const page = await fetch(base), html = await page.text(); if (!page.ok || !/<script[^>]+src="\.\/assets\//.test(html) || !page.headers.get('content-security-policy')) fail('The page is not there.'); const js = /src="\.\/(assets\/[^"]+)"/.exec(html)[1]; if (!(await fetch(`${base}/${js}`)).ok) fail('The app of the page is not there.');
if (!again) { const a = await device(); await a.call('create', who); await a.call('folder', { name: 'Trip' }); await a.call('write', { name: '早晨.txt', text: 'good morning' }); await a.call('sync'); await a.close(); }
const b = await device(); await b.call('signIn', who); await b.call('sync'); const l = (await b.call('list')).items, t = l.find((x) => x.name === '早晨.txt'); if (l.length !== 2 || new TextDecoder().decode(await b.call('read', { id: t.id })) !== 'good morning') fail('The second device did not find the files.');
await b.close(); console.log(again ? 'After a restart everything is still there.' : 'Two devices share one account, and the files open on both.'); process.exit(0);
