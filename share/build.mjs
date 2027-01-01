// Puts the page of a shared link into one file that needs nothing else: node share/build.mjs [where]
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitchenCss } from './food.mjs';
import { MARK } from '../core/src/lasting.js';
const at = (p) => fileURLToPath(new URL(p, import.meta.url)), one = { bundle: true, write: false, minify: true, format: 'iife', target: ['chrome109', 'firefox115', 'safari16'], logLevel: 'error', legalComments: 'none' };
/** `extra` is a script for tests that runs beside the page. */
export async function buildPage({ extra = '' } = {}) {
  const text = readFileSync(at('page.mjs'), 'utf8'), { icons } = JSON.parse(readFileSync(at('../design/icons.json'), 'utf8')), used = [...new Set([...text.matchAll(/'([a-z]+)'/g)].map((m) => m[1]))].filter((n) => icons[n]);
  const pick = Object.fromEntries(used.map((n) => [n, [].concat(icons[n])[0]])), empty = { name: 'none', setup(b) { b.onResolve({ filter: /^(node:.*|crypto|fs|path)$/ }, (a) => ({ path: a.path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default {}' })); } };
  const work = (await build({ ...one, entryPoints: [at('worker.mjs')], plugins: [empty], supported: { 'top-level-await': true }, format: 'esm' })).outputFiles[0].text;
  const worker = work;
  const js = (await build({ ...one, entryPoints: [at('page.mjs')], plugins: [{ name: 'given', setup(b) { b.onResolve({ filter: /^(icons|worker)$/ }, (a) => ({ path: a.path, namespace: 'given' })); b.onLoad({ filter: /.*/, namespace: 'given' }, (a) => ({ contents: JSON.stringify(a.path === 'icons' ? pick : worker), loader: 'json' })); } }] })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--') + extra;
  const css = readFileSync(at('page.css'), 'utf8').replace(/\n/g, '') + kitchenCss, sum = createHash('sha256').update(js).digest('base64');
  const rules = `default-src 'none'; script-src 'sha256-${sum}' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src blob: data:; media-src blob:; frame-src blob:; connect-src 'self' https: http:; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="${rules}"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><meta name="format-detection" content="telephone=no"><title>Shared files</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Cpath d='M14 30h68v12H14z' fill='%23e8b569'/%3E%3Cpath d='M12 42h72v18H12zM12 62h72v18H12z' fill='%23c98a3f'/%3E%3Cpath d='M20 30c4-10 52-10 56 0z' fill='%23d79c4d'/%3E%3C/svg%3E"><style>${css}</style></head><body><div id="app"></div><noscript>This page needs JavaScript to open the files on your device.</noscript><script>${js}</script></body></html>\n`;
}
/** What runs in the container, as one file. */
export const buildKeeper = async () => (await build({ ...one, minify: false, entryPoints: [at('keeper.mjs')], format: 'esm', platform: 'node', target: 'node22' })).outputFiles[0].text;
/** What runs in the container beside it. */
export const buildWatcher = async () => (await build({ ...one, minify: false, entryPoints: [at('watcher.mjs')], format: 'esm', platform: 'node', target: 'node22' })).outputFiles[0].text;
/** The page of lasting links. `tunnels`: where it may send people, besides Cloudflare's tunnel, for tests only. */
export async function buildLasting({ tunnels = '', api = 'https://api.github.com', raw = 'https://raw.githubusercontent.com' } = {}) {
  const js = (await build({ ...one, entryPoints: [at('lasting.mjs')], define: { TUNNELS: JSON.stringify(tunnels), API: JSON.stringify(api), RAW: JSON.stringify(raw) } })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'), css = readFileSync(at('lasting.css'), 'utf8').replace(/\n/g, ''), sum = createHash('sha256').update(js).digest('base64');
  return `<!doctype html>\n${MARK}\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${sum}'; style-src 'unsafe-inline'; img-src data:; connect-src ${api} ${raw} https://*.trycloudflare.com ${tunnels ? 'http://127.0.0.1:*' : ''}; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><title>Shared files</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Cpath d='M14 30h68v12H14z' fill='%23e8b569'/%3E%3Cpath d='M12 42h72v18H12zM12 62h72v18H12z' fill='%23c98a3f'/%3E%3Cpath d='M20 30c4-10 52-10 56 0z' fill='%23d79c4d'/%3E%3C/svg%3E"><style>${css}</style></head><body data-at="{{owner}}/{{repo}}"><main id="app"></main><noscript>This page needs JavaScript to find the shop.</noscript><script>${js}</script></body></html>\n`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const to = process.argv[2] ?? at('dist/share.html'), page = await buildPage(); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, page); console.log(`The page of a shared link: ${Math.round(page.length / 1024)} KB`); }
