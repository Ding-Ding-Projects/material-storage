// The versions one repository holds: the same model packed smaller or larger, or for other programs.
// Read from the names and sizes of its files, so a person can pick one and leave the rest.
const PART = /-(\d{5})-of-(\d{5})(?=\.[a-z]+$)/i;
const QUANT = /(?:^|[-_. /])(UD-)?((?:IQ|Q|TQ)\d+(?:_[A-Z0-9]+)*|BF16|F16|F32|FP16|MXFP4)(?=$|[-_. /])/gi;
/** The packing a GGUF file name tells, such as Q4_K_M. */
export function quantOf(path) {
  const name = path.replace(PART, '').replace(/\.gguf$/i, ''), all = [...name.matchAll(QUANT)];
  const m = all.at(-1);
  return m ? `${m[1] ?? ''}${m[2]}`.toUpperCase() : '';
}
/** Bits for each number of the model, roughly, for the packings people meet. */
export const BITS = { Q2: 3.0, IQ1: 2, IQ2: 2.7, Q3: 3.9, IQ3: 3.6, Q4: 4.8, IQ4: 4.5, Q5: 5.6, Q6: 6.6, Q8: 8.5, F16: 16, BF16: 16, FP16: 16, F32: 32, MXFP4: 4.5 };
export const bitsOf = (quant) => BITS[quant.replace(/^UD-/, '')] ?? BITS[/^I?Q\d+/.exec(quant.replace(/^UD-/, ''))?.[0]] ?? 0;
const near = (path) => /(^|[-_/])mmproj/i.test(path);
const isGguf = (path) => /\.gguf$/i.test(path);
const sum = (l) => l.reduce((n, f) => n + (f.size ?? 0), 0);
/** Small files that say how a model is to be used. They go with every version. */
const side = (path) => !path.includes('/') && /\.(json|txt|model|jinja|py|md|tiktoken)$|^(LICENSE|NOTICE|README)/i.test(path) && !/\.index\.json$/i.test(path);

// Small files that lie beside a model and make it faster. They carry its name and a packing, and cannot answer alone.
const HELPER = /(^|[-_./])(mtp|dflash|dspark|draft|drafter|eagle\d?|medusa|imatrix)(?=[-_./]|$)/i;
export const isHelper = (path) => HELPER.test(path);
function markHelpers(list) {
  const g = list.filter((v) => v.kind === 'gguf'), named = g.filter((v) => HELPER.test(v.first)), rest = named.length < g.length ? g.filter((v) => !named.includes(v)) : g;
  // Some have no word for it in their name, but are far too small for the model they are named after.
  const reckoned = (v) => (v.size * 8) / (bitsOf(v.quant) || 4.8), most = Math.max(0, ...rest.map(reckoned));
  for (const v of g) if (!rest.includes(v) || reckoned(v) < most * 0.08) v.helper = true;
  return list;
}

/** [{ id, kind, quant, files, size, near, helper }], smallest first and helpers last. `near` are the parts for pictures. */
export function variants(files) {
  const guides = files.filter((f) => isGguf(f.path) && near(f.path)), groups = new Map();
  const put = (id, kind, f, more = {}) => { if (!groups.has(id)) groups.set(id, { id, kind, files: [], ...more }); groups.get(id).files.push(f); };
  for (const f of files) {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : '';
    if (isGguf(f.path)) { if (!near(f.path)) { const base = f.path.replace(PART, ''), quant = quantOf(f.path); put(base, 'gguf', f, { quant }); } continue; }
    if (/\.safetensors(\.index\.json)?$/i.test(f.path)) put(`${dir}safetensors`, 'safetensors', f, { dir });
    else if (/\.(bin|pth|pt|ckpt)(\.index\.json)?$/i.test(f.path) && !/training_args|optimizer|scheduler|rng_state/i.test(f.path)) put(`${dir}pytorch`, 'pytorch', f, { dir });
    else if (/\.onnx(_data.*)?$/i.test(f.path)) put(`${dir}onnx`, 'onnx', f, { dir });
    else if (/\.(h5|msgpack|tflite|mlmodel)$/i.test(f.path)) put(`${dir}${f.path.split('.').pop().toLowerCase()}`, f.path.split('.').pop().toLowerCase(), f, { dir });
  }
  const list = [...groups.values()].filter((g) => sum(g.files) > 0), sides = files.filter((f) => side(f.path));
  return markHelpers(list.map((g) => {
    const extra = g.kind === 'gguf' ? [] : [...sides, ...files.filter((f) => g.dir && f.path.startsWith(g.dir) && /\.(json|txt|model)$/i.test(f.path) && !g.files.includes(f))];
    const own = [...g.files].sort((a, b) => a.path.localeCompare(b.path));
    return { id: g.id, kind: g.kind, quant: g.quant ?? '', files: [...own, ...extra].map((f) => f.path), first: own[0].path, size: sum(own) + sum(extra), near: g.kind === 'gguf' ? guides.map((f) => ({ path: f.path, size: f.size ?? 0 })) : [] };
  })).sort((a, b) => Number(!!a.helper) - Number(!!b.helper) || a.size - b.size);
}
/** Whether every part of a file in parts is there. */
export const whole = (v) => { const m = PART.exec(v.first); return !m || v.files.filter((f) => PART.test(f)).length === Number(m[2]); };

// Four bits lose little and half the size, so that is what most people want when it fits; a small model is
// better kept nearer to how it was made.
const ORDER = ['Q4_K_M', 'UD-Q4_K_XL', 'UD-Q4_K_M', 'Q4_K_S', 'Q4_K_L', 'UD-Q4_K_S', 'Q4_K_XL', 'Q4_0', 'IQ4_XS', 'IQ4_NL', 'MXFP4', 'Q5_K_M', 'Q5_K_S', 'Q6_K', 'Q8_0', 'UD-Q3_K_XL', 'Q3_K_M', 'Q3_K_L', 'Q3_K_S', 'IQ3_M', 'IQ3_XS', 'Q2_K', 'UD-Q2_K_XL', 'IQ2_M'];
/** The version to offer first: the best that takes no more than `room` bytes, or the smallest there is. */
export function pick(list, room = Infinity) {
  const all = list.filter((v) => v.kind === 'gguf' && !v.helper && whole(v));
  if (!all.length) return undefined;
  const fits = all.filter((v) => v.size <= room), from = fits.length ? fits : [all[0]];
  const small = from.find((v) => v.quant === 'Q8_0' && v.size < 2.2e9);
  if (small) return small;
  const rank = (v) => { const i = ORDER.indexOf(v.quant); return i < 0 ? 99 : i; };
  return [...from].sort((a, b) => rank(a) - rank(b) || a.size - b.size)[0];
}

// Sizes of one family: Qwen3-4B and Qwen3-8B are the same model, larger and smaller.
const SIZE = /(?<=^|[-_.])(\d+(?:\.\d+)?)([BM])(?=$|[-_.])/i;
export function sizeOf(name) { const m = SIZE.exec(name); return m ? { text: `${m[1]}${m[2].toUpperCase()}`, number: Number(m[1]) * (/b/i.test(m[2]) ? 1e9 : 1e6), before: name.slice(0, m.index), after: name.slice(m.index + m[0].length) } : undefined; }
/** The repositories among `ids` that differ from `id` only in size, itself among them, smallest first. */
export function siblings(id, ids) {
  const [owner, name] = id.split('/'), mine = name && sizeOf(name);
  if (!mine) return [];
  const all = [...new Set([id, ...ids])].map((x) => { const [o, n] = x.split('/'), s = n && o === owner && sizeOf(n); return s && s.before.toLowerCase() === mine.before.toLowerCase() && s.after.toLowerCase() === mine.after.toLowerCase() ? { id: x, size: s.text, number: s.number } : undefined; }).filter(Boolean);
  return all.sort((a, b) => a.number - b.number);
}
