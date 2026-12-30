// Colour roles of the page. They come from design/tokens.json, so the page and the app share one palette.
import { readFileSync } from 'node:fs';
const D = JSON.parse(readFileSync(new URL('../../design/tokens.json', import.meta.url), 'utf8'));
const own = {
  light: { bg: '#faf8ff', low: '#ffffff', c1: '#f1f1fb', c2: '#e8e9f6', c3: '#dddff0', pk: '#ffd9e8', onpk: '#57103a', gr: '#c3f0cd', ongr: '#00391a', sky: '#cfe6ff', onsky: '#002e4d', sun: '#ffd272', onsun: '#2b1d00', big: '#dbe1ff', onbig: '#00174c', onbig2: '#33457f', bigrow: '#f3f4ff', inv: '#10204a', oninv: '#eef1ff', invp: '#b4c5ff', glass: 'rgba(250,248,255,.78)', shade: '0 24px 64px -32px rgba(23,41,102,.5)', pop: '0 16px 48px -12px rgba(23,41,102,.38)' },
  dark: { bg: '#11131a', low: '#0c0e14', c1: '#1a1c24', c2: '#21232d', c3: '#2d2f3b', pk: '#6b2947', onpk: '#ffd9e8', gr: '#1b4e2e', ongr: '#c3f0cd', sky: '#21476a', onsky: '#d5e9ff', sun: '#ffd272', onsun: '#2b1d00', big: '#1b2b5e', onbig: '#dfe5ff', onbig2: '#b9c6f5', bigrow: '#263872', inv: '#0a1638', oninv: '#e6eaff', invp: '#b4c5ff', glass: 'rgba(17,19,26,.78)', shade: '0 24px 64px -32px rgba(0,0,0,.9)', pop: '0 16px 48px -12px rgba(0,0,0,.8)' },
};
const roles = (k) => { const x = D[k]; return { on: x.on, on2: x.on2, out: x.ln2, line: x.ln, p: x.p, onp: x.onp, pc: x.pc, onpc: x.onpc, f1: x.c1, f2: x.c2, f3: x.c3, f4: x.c4, f5: x.c5, ...own[k], ink: x.p, onink: x.onp, sc: own[k].sky, onsc: own[k].onsky }; };
export const light = roles('light'), dark = roles('dark');
const v = (o) => Object.entries(o).map(([k, x]) => `--${k}:${x}`).join(';');
export const tokenCss = `.h{color-scheme:light;${v(light)}}\n@media (prefers-color-scheme:dark){.h:not(.light){color-scheme:dark;${v(dark)}}}\n.h.dark{color-scheme:dark;${v(dark)}}\n`;
