// The picture that shows when the page is shared, and the home screen icon, as two pages to photograph.
// Usage: node site/social.mjs <folder>, then open social.html at 1280 by 640 and icon.html at 180 by 180.
import { readFileSync, writeFileSync } from 'node:fs';
import { tokenCss } from './src/tokens.mjs';
import { T } from './src/strings.mjs';
import { seam, logo } from './src/live.js';
const here = new URL('./', import.meta.url), read = (p) => readFileSync(new URL(p, here), 'utf8'), font = readFileSync(new URL('fonts/google-sans-flex.woff2', here)).toString('base64'), code = readFileSync(new URL('fonts/google-sans-code.woff2', here)).toString('base64'), out = process.argv[2];
const css = `@font-face{font-family:'Google Sans Flex';src:url(data:font/woff2;base64,${font});font-weight:400 700;font-stretch:100% 125%}@font-face{font-family:'Google Sans Code';src:url(data:font/woff2;base64,${code});font-weight:300 800}${tokenCss}${read('src/site.css')}${read('src/page.css')}`;
const page = (style, html) => `<!doctype html><meta charset="utf-8"><style>${css}body{margin:0;overflow:hidden}.s-note,.s-line i~*{display:none}${style}</style><div class="h light"><div class="h-body">${html}</div></div>`;
writeFileSync(`${out}/social.html`, page('.box{width:1280px;height:640px;position:relative;overflow:hidden}h1.h-h1{position:absolute;left:64px;top:52px;margin:0;font-size:64px;text-align:start;width:1150px}h1 span{display:inline}.name{position:absolute;right:64px;top:64px;width:64px;height:64px}.name svg{width:64px}.s-seam{position:absolute;left:64px;top:214px;width:1152px;margin:0!important}', `<div class="box"><h1 class="h-h1">${T.en.h1.replace('. ', '.<br>')}</h1><span class="name">${logo()}</span>${seam(T.en, 50)}</div>`));
writeFileSync(`${out}/icon.html`, page('.i{width:180px;height:180px;background:#dbe1ff;display:grid;place-items:center}.i svg{width:132px}', `<div class="i">${logo()}</div>`));
