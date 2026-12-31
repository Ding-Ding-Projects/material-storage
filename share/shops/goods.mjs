// Three made-up shops to try sharing with. Every file is drawn or written here; nothing comes from anyone's account.
import { deflateSync, crc32 } from 'node:zlib';

const T = Date.UTC(2026, 8, 12, 4), enc = (s) => Buffer.from(s, 'utf8');
const known = (path, bytes, mtime = T) => ({ path: path.split('/'), size: bytes.length, mtime, read: async (a, b) => bytes.subarray(a, b), async* stream() { yield bytes; } });
/** A file of any size that is worked out when it is read, so it needs no room. */
const endless = (path, size, seed = 7) => {
  const read = async (a, b) => { const o = Buffer.allocUnsafe(b - a); let i = 0; const w = (k) => { let x = (k ^ seed) >>> 0; x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d); x = Math.imul(x ^ (x >>> 12), 0x297a2d39); return (x ^ (x >>> 15)) >>> 0; }; while (i < o.length && (a + i) % 4) { o[i] = w((a + i) >>> 2) >>> (((a + i) % 4) * 8); i++; } let k = Math.floor((a + i) / 4); for (; i + 4 <= o.length; i += 4) o.writeUInt32LE(w(k++), i); for (let s = 0; i < o.length; i++, s += 8) o[i] = w(k) >>> s; return o; };
  return { path: path.split('/'), size, mtime: T, read, async* stream() { for (let a = 0; a < size; a += 4 << 20) yield await read(a, Math.min(size, a + (4 << 20))); } };
};
const chunk = (t, b) => { const o = Buffer.alloc(b.length + 12); o.writeUInt32BE(b.length, 0); o.write(t, 4, 'latin1'); b.copy(o, 8); o.writeUInt32BE(crc32(o.subarray(4, b.length + 8)), b.length + 8); return o; };
/** A small landscape: sky, sun, hills and water, another one for each number. */
export function picture(n, w = 720, h = 480) {
  const r = (k) => { const x = Math.sin((n + 1) * 91.7 + k * 47.3) * 43758.5; return x - Math.floor(x); }, hue = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), skies = [[[255, 196, 140], [120, 170, 230]], [[250, 226, 190], [70, 130, 190]], [[244, 150, 130], [60, 60, 120]], [[214, 236, 250], [90, 160, 220]]][n % 4], hills = [[60, 120, 90], [90, 110, 70], [70, 80, 120], [120, 90, 80]][(n >> 1) % 4];
  const sx = w * (0.2 + r(1) * 0.6), sy = h * (0.18 + r(2) * 0.25), sr = 26 + r(3) * 30, base = h * 0.58, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = hue(skies[1], skies[0], Math.min(1, y / base)); const d = Math.hypot(x - sx, y - sy); if (d < sr) c = [255, 240, 200]; else if (d < sr * 3) c = hue([255, 236, 190], c, (d - sr) / (sr * 2));
    for (let k = 0; k < 3; k++) { const top = base - 90 + k * 46 + Math.sin(x / (90 - k * 18) + r(k + 5) * 9) * (34 - k * 7) + Math.sin(x / 31 + k * 2 + n) * 6; if (y > top) c = hue(hills, [20, 30, 40], k * 0.24 + ((y - top) / h) * 0.3); }
    if (y > h * 0.84) c = hue(skies[0], [40, 80, 120], 0.45 + Math.sin(x / 13 + y * 1.7) * 0.06 + (y - h * 0.84) / h);
    const i = y * (w * 3 + 1) + 1 + x * 3; for (let k = 0; k < 3; k++) raw[i + k] = Math.max(0, Math.min(255, c[k]));
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
/** A few plucked notes as a sound file. */
export function tune(notes, sec = 0.42) {
  const rate = 22050, n = Math.floor(rate * sec * notes.length + rate), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { let v = 0; notes.forEach((f, k) => { const t = i / rate - k * sec; if (t > 0) v += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 4) * 0.4; }); b.writeInt16LE(Math.max(-1, Math.min(1, v)) * 30000, 44 + i * 2); } return b;
}
const recipe = (name, l) => enc(`# ${name}\n\nFor four people.\n\n${l.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nMade up for trying out sharing.\n`);
const G = 220 * 1.5, song = [G, G * 1.125, G * 1.26, G * 1.5, G * 1.68, G * 1.5, G * 1.26, G];

const small = () => ({ title: 'The small shop', look: { hue: 150, shop: 1 }, folders: [], files: [
  known('Morning by the lake.png', picture(3)), known('Hills in autumn.png', picture(6)), known('Harbor at dusk.png', picture(2)), known('Old road.png', picture(9)),
  known('Tea notes.md', recipe('Tea notes', ['Warm the pot first.', 'One spoon of leaves for each cup.', 'Pour the first water away.', 'Wait two minutes, then pour.'])), known('Shopping.txt', enc('Rice flour\nShrimp\nBamboo shoots\nSesame oil\n')), known('A small tune.wav', tune(song)) ] });
const family = () => ({ title: 'The family shop 屋企舖頭', look: { hue: 25, shop: 4 }, folders: [['Family', 'Empty on purpose']], files: [
  ...[1, 4, 5, 7, 8, 11].map((n, i) => known(`Family/Photos/2026/${['Grandpa and the kite', 'Everyone at the long table', 'Rain on the balcony', 'The new bicycle', 'Lanterns', 'Cousins on the ferry'][i]}.png`, picture(n))),
  ...[10, 12, 13].map((n, i) => known(`Family/Photos/相簿/${['中秋燈籠', '海邊日落', '外婆個花園'][i]}.png`, picture(n))),
  known('Family/Recipes/蝦餃.md', recipe('蝦餃', ['澄麵同生粉撈勻，加滾水。', '蝦仁拍扁，加筍絲同少少豬油。', '包十三摺，大火蒸六分鐘。'])), known('Family/Recipes/燒賣.md', recipe('燒賣', ['豬肉同蝦切粒。', '撻到起膠。', '包好，蒸八分鐘。'])), known('Family/Recipes/Congee for a cold day.md', recipe('Congee', ['Rinse the rice.', 'Ten cups of water to one of rice.', 'Two hours, and stir often.'])),
  known('Family/Letters/A really long file name that somebody wrote because they wanted to remember exactly what is in it, when it was written, and who asked for it in the first place.txt', enc('A long name, and a short letter.\n')),
  known('Family/Letters/一個好長好長嘅檔案名，因為寫嗰個人想清楚記得入面係啲乜、幾時寫、同埋邊個叫佢寫，所以就變到咁長喇.txt', enc('個名好長，封信好短。\n')),
  known('Family/Letters/Why? Because: "tea" <now>.txt', enc('These signs are not allowed in a file name on Windows. The zip gives this file a name that is.\n')), known('Family/Letters/CON.txt', enc('Windows keeps this name for itself. The zip changes it a little.\n')), known('Family/Letters/Hello.txt', enc('Capital H.\n')), known('Family/Letters/hello.txt', enc('Small h. On Windows both names are the same, so the zip renames one.\n')),
  known('Family/Letters/Deep/down/in/many/small/folders/found it.txt', enc('You found it.\n')), known('Family/Music/Lullaby 搖籃曲.wav', tune([...song].reverse(), 0.55)), known('Family/Nothing in it.txt', Buffer.alloc(0)), known('Family/Money for the trip.csv', enc('Who,Share\nAda,20\nBen,35\nCleo,45\n')), known('Read me first.txt', enc('Welcome to the family shop. Try a whole folder in the bag, then the zip.\n')) ] });
const banquet = ({ big = 1.2e9 } = {}) => ({ title: 'The banquet shop', look: { hue: 350, shop: 7 }, folders: [], files: [
  ...Array.from({ length: 240 }, (_, i) => known(`Table ${String(Math.floor(i / 20) + 1).padStart(2, '0')}/Card ${String((i % 20) + 1).padStart(2, '0')}.txt`, enc(`Table ${Math.floor(i / 20) + 1}, seat ${(i % 20) + 1}\n${'Enjoy your dinner. '.repeat(30 + (i % 7) * 20)}\n`))),
  ...Array.from({ length: 12 }, (_, i) => known(`Pictures of the hall/Hall ${String(i + 1).padStart(2, '0')}.png`, picture(20 + i, 960, 640))), ...Array.from({ length: 6 }, (_, i) => endless(`Recordings/Speech ${i + 1}.bin`, 30e6 + i * 9e6, i + 11)),
  { ...endless('Damaged on purpose, to try Problem with my order.bin', 30e6, 99), broken: true }, endless('The really big one.bin', big, 5) ] });
export const SHOPS = { small, family, banquet };
/** Harms a piece that belongs only to the file that is damaged on purpose, so its neighbors stay whole. */
export function harmed(shop, cut) { let at = 0; for (const f of shop.files) { if (f.broken) return Math.ceil(at / cut); at += f.size; } return -1; }
