// The image that the apps carry holds the page as it is now. After a change run: node share/restaurant/build.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import image from '../../core/src/places/restaurant-image.js';
import { ABOUT, html } from '../restaurant/page.mjs';
test('the restaurant in the apps is the newest one, and every name in it fits', () => {
  const sha = (b) => `sha256:${createHash('sha256').update(b).digest('hex')}`; assert.deepEqual(image.about, ABOUT); assert.ok(ABOUT.short.length <= 100);
  for (const x of image.images) { const m = JSON.parse(x.manifest), [serve, page, config] = x.blobs, c = JSON.parse(config); assert.deepEqual([sha(serve), sha(page), sha(config)], [...m.layers.map((l) => l.digest), m.config.digest]); assert.deepEqual(c.rootfs.diff_ids, [serve, page].map((b) => sha(gunzipSync(b)))); const t = gunzipSync(page), n = parseInt(t.subarray(124, 135).toString(), 8); assert.equal(t.subarray(512, 512 + n).toString(), html()); assert.equal(c.config.User, '65534:65534'); }
});
