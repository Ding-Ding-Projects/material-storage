// A really large share, saved to the disk by real browsers with a folder of their own:
//   BIG=5.5 node share/test/large.mjs chromium firefox        (needs Playwright, Python and three times the space)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as playwright from 'playwright';
import { buildPage } from '../build.mjs';
import { openHere } from '../shops/here.mjs';

const big = Number(process.env.BIG ?? 5.5) * 1e9, page = await buildPage(), python = process.platform === 'win32' ? 'python' : 'python3', begun = Date.now(), say = (...x) => console.log('TRY', `${Math.round((Date.now() - begun) / 1000)}s`, ...x); let failed = 0;
// `picked` packs straight into a file, the way Chrome and Edge do when there is no room to pack first. The lack of room is pretended, and the question where to put it is left out here.
for (const [name, picked] of process.argv.slice(2).flatMap((n) => (n === 'chromium' ? [[n, false], [n, true]] : [[n, false]]))) {
  const home = mkdtempSync(join(tmpdir(), 'large-')), shop = await openHere('banquet', { page, big }), tag = `${name}${picked ? ', straight into a file' : ''}`; let ctx;
  try {
    ctx = await playwright[name].launchPersistentContext(home, { acceptDownloads: true, downloadsPath: join(home, 'got') }); const tab = await ctx.newPage(), errors = []; tab.setDefaultTimeout(60_000); tab.on('pageerror', (e) => errors.push(e.message)); tab.on('crash', () => say(tag, 'the page crashed'));
    await tab.addInitScript((yes) => { delete globalThis.showSaveFilePicker; Object.defineProperty(globalThis, 'showSaveFilePicker', { value: yes ? async (o) => (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName ?? 'picked.zip', { create: true }).then((h) => (globalThis.__picked = h)) : undefined }); if (yes) StorageManager.prototype.estimate = async () => ({ quota: 1e9, usage: 0.9e9 }); }, picked);
    await tab.goto(shop.link); await tab.waitForFunction(() => globalThis.__page?.phase === 'menu'); await tab.evaluate(() => { __page.bag = new Set(__page.files.keys()); dispatchEvent(new Event('resize')); }); await tab.waitForTimeout(400); await tab.locator('.side .btn.p').click(); await tab.waitForFunction(() => __page.order?.cooked, null, { timeout: 900_000 }); say(tag, 'the order is cooked');
    const t = Date.now(); if (picked) await tab.getByText('Choose a place and pack').click(); await tab.waitForFunction(() => __page.save?.done > 40e6 || __page.order.trouble, null, { timeout: 120_000 });
    if (!picked) { await tab.waitForFunction(() => __page.save?.done > 0.4 * __page.order.total, null, { timeout: 40 * 60_000 }); const was = await tab.evaluate(() => __page.save.done); await tab.reload(); await tab.waitForFunction((n) => __page?.save?.had > n * 0.8 || (__page?.save && !__page.save.here && __page.save.done > n), was, { timeout: 600_000 }); const had = await tab.evaluate(() => __page.save.had); say(tag, `refreshed at ${(was / 1e9).toFixed(2)} GB, and ${(had / 1e9).toFixed(2)} GB of it were used again`); assert.ok(had > was * 0.8); } let most = 0, end = false;
    while (!end) { await tab.waitForTimeout(3000); const r = await tab.evaluate(() => ({ on: !!__page.save, done: __page.save?.done, heap: performance.memory?.usedJSHeapSize ?? 0, trouble: __page.order.trouble, phase: __page.save?.phase })); most = Math.max(most, r.heap); if (Date.now() - t > 40 * 60_000) throw new Error(`too slow: ${JSON.stringify(r)}`); end = !r.on; }
    const r = await tab.evaluate(async () => ({ size: __page.order.bag?.size, trouble: __page.order.trouble, damaged: __page.order.damaged, keeps: __page.keeps, picked: globalThis.__picked ? (await __picked.getFile()).size : 0, room: (await navigator.storage.estimate().catch(() => null))?.quota })); say(tag, JSON.stringify(r)); assert.ok(!r.trouble, JSON.stringify(r)); assert.equal(r.damaged.length, 1); const seconds = Math.round((Date.now() - t) / 1000);
    if (picked) { assert.ok(r.picked > big); say(tag, `${(r.picked / 1e9).toFixed(2)} GB in the chosen file, checked again by the page, in ${seconds} s, page memory at most ${Math.round(most / 1e6)} MB`); } else {
      const wait = tab.waitForEvent('download', { timeout: 0 }).catch(() => null); await tab.getByText('Take the bag (zip)').click(); const got = await Promise.race([wait, tab.waitForTimeout(120_000)]); assert.ok(got, 'the browser hands the finished zip over'); const file = await got.path(), size = statSync(file).size; assert.ok(size > big);
      const n = execFileSync(python, ['-c', 'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(len(z.namelist()))', file], { timeout: 900_000 }).toString().trim(); say(tag, `${(size / 1e9).toFixed(2)} GB in one zip, saved to the disk in ${seconds} s, page memory at most ${Math.round(most / 1e6)} MB, and another program finds all ${n} entries whole`); }
    assert.deepEqual(errors, []);
  } catch (e) { failed++; say(tag, 'FAILED', e.stack); } finally { await ctx?.close().catch(() => {}); await shop.server.stop(); rmSync(home, { recursive: true, force: true, maxRetries: 5 }); }
}
process.exit(failed ? 1 : 0);
