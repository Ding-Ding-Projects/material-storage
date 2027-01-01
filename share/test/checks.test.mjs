// What the page may read, and what it may never ask for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHECKS } from '../checks.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), page = read('page.mjs'), checks = read('checks.mjs'), worker = read('worker.mjs'), food = read('food.mjs'), bare = (s) => s.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
test('exactly eight things are read about a browser, and all are on the list', () => {
  assert.equal(CHECKS.length, 8);
  const may = { checks: ['userAgent', 'languages', 'language', 'maxTouchPoints', 'hardwareConcurrency'], page: ['language', 'storage', 'locks', 'pdfViewerEnabled', 'clipboard', 'share', 'canShare', 'maxTouchPoints'], worker: ['storage'] };
  for (const [n, s] of [['checks', checks], ['page', page], ['worker', worker]]) for (const [, x] of bare(s).matchAll(/navigator\??\.(\w+)/g)) assert.ok(may[n].includes(x), `${n} reads navigator.${x}, which the page does not tell`);
  for (const [n, s] of [['page', page], ['worker', worker], ['checks', checks]]) for (const w of ['geolocation', 'getContext', 'AudioContext', 'OffscreenCanvas', 'getUserMedia', 'enumerateDevices', 'document.fonts', 'queryLocalFonts', 'getBattery', 'deviceMemory', 'plugins', 'getHighEntropyValues', 'document.cookie', 'RTCPeerConnection', 'document.referrer', 'navigator.connection', 'performance.getEntries']) assert.ok(!bare(s).includes(w), `${n} uses ${w}`);
  for (const s of [page, worker]) assert.ok(!/\bscreen\.|devicePixelRatio|resolvedOptions|getTimezoneOffset|userAgent/.test(bare(s))); assert.ok(!/localStorage|sendBeacon/.test(bare(worker) + bare(checks)));
});
test('only the code goes out, and only with an order', () => { const out = [...bare(page).matchAll(/codeOf\(/g)].length; assert.equal(out, 2); assert.ok(!/values\(\)[^;]*api\(/.test(bare(page))); assert.match(page, /body = \{ parts: \[S\.share\.id, \.\.\.parts\], code: await codeOf\(S\.share\.id\) \}/); });
test('nothing asks for money, an account, a token or an address', () => {
  const inputs = [...page.matchAll(/<input[^>]*>/g)].map((m) => m[0]); assert.ok(inputs.every((i) => /type="(search|checkbox)"/.test(i)), String(inputs)); for (const w of ['<form', '<textarea', '<select', 'PaymentRequest', 'autocomplete=', 'type="password"', 'type="email"', 'type="tel"', 'contenteditable']) assert.ok(!page.includes(w), w);
  const said = [...(page + food).matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).join('\n'); for (const w of [/\btip\b/i, /donat/i, /credit card/i, /\bcard number/i, /subscribe/i, /sign in/i, /log ?in/i, /password/i, /\btoken/i, /[$€£¥]\s?\d/, /捐/, /貼士/, /登入/, /密碼/, /信用卡/]) assert.ok(!w.test(said), String(w));
  assert.match(page, /Nothing, it is free/);
});
test('what someone sent is never run by the page', () => { assert.ok(!/srcdoc|innerHTML|insertAdjacentHTML|eval\(|new Function/.test(page)); assert.deepEqual([...page.matchAll(/unsafeHTML\(([^)]*)/g)].map((m) => m[1].slice(0, 6)).filter((x) => !['`<svg ', 's'].includes(x)), []); });
