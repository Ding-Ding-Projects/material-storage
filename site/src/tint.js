// Another main colour for the page. The blue roles turn to the chosen hue in OKLCH, so they stay as light or dark as they were.
import { light, dark } from './tokens.js';
const lin = (v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), gam = (v) => (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
const lch = ([r, g, b]) => { [r, g, b] = [r, g, b].map((v) => lin(v / 255)); const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b), A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, B = .0259040371 * l + .7827717662 * m - .808675766 * s; return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360]; };
const rgb = ([L, C, h]) => { const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; };
const fits = (c) => c.every((v) => v > -.0005 && v < 1.0005), lum = (c) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
export const BASE = 264;
/** One colour, turned. Its light stays the same by the measure of contrast, so words stay as readable as before. */
export function turn(c, hue) {
  let [L, C, h] = lch(c); if (C < .003 || h < 225 || h > 305) return c; h = (h + hue - BASE + 360) % 360; const want = lum(c.map((v) => lin(v / 255)));
  const at = (l) => { let k = C, x = rgb([l, k, h]); while (!fits(x) && k > .001) x = rgb([l, k *= .96, h]); return x.map((v) => Math.min(1, Math.max(0, v))); };
  let lo = 0, hi = 1; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; lum(at(mid)) < want ? (lo = mid) : (hi = mid); } return at((lo + hi) / 2).map((v) => Math.round(gam(v) * 255));
}
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const role = (s, hue) => s.replace(/#[0-9a-f]{6}\b/gi, (x) => '#' + turn(hex(x), hue).map((v) => v.toString(16).padStart(2, '0')).join('')).replace(/rgba\((\d+),(\d+),(\d+),/g, (m, r, g, b) => `rgba(${turn([+r, +g, +b], hue).join(',')},`);
export function css(hue) { const v = (o) => Object.entries(o).map(([k, x]) => `--${k}:${role(x, hue)}`).join(';'); return `html.h.light{${v(light)}}html.h.dark{${v(dark)}}`; }
export const dot = (hue) => role(light.p, hue);
