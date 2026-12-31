// Which models this computer can run, from their number of parameters and what the computer has. An
// estimate, with its reason: what the model needs, and where it would run.
import { BITS, pick, whole } from './variants.mjs';

export const sizeAt = (total, quant) => (total * (BITS[quant.split('_')[0]] ?? 4.8)) / 8;
/** A file needs a little more than its own size, and room for the text it keeps in mind. Neither goes on growing with a very large one. */
export const need = (size, context = 4096) => size + Math.min(size * 0.1, 1.9e9) + 3e8 + (context / 4096) * Math.min(size * 0.06, 1.1e9);

// Models made of experts: only a part of one works for each word, so it answers far quicker than its size
// lets expect. Many say so in their name (35B-A3B), these do not.
const EXPERTS = [[/gpt-?oss[-_:]?20b/i, 0.17], [/gpt-?oss[-_:]?120b/i, 0.044], [/deepseek[-_]?(v3|r1)(?!.*distill)/i, 0.055, 3e11], [/deepseek.*lite/i, 0.15], [/glm-4\.\d+-air/i, 0.11], [/glm-4\.\d+-flash/i, 0.1], [/glm-4\.[5-9]/i, 0.09, 2e11], [/minimax-m\d/i, 0.044], [/kimi-k\d/i, 0.032, 5e11], [/qwen3-(coder-)?next/i, 0.038], [/llama-?4-(scout|maverick)/i, 0.15], [/granite-4.*h-tiny/i, 0.15], [/granite-4.*h-small/i, 0.28], [/^qwen3(-coder)?:(30b|235b|480b)/i, 0.1]];
/** How much of a model works for each word: 1 for most, a small part for one made of experts. `base` is the model it was made from. */
export function share(id, total, kind = '', base = '') {
  const own = told(id, total); if (own < 1) return own; const from = base ? told(base, total) : 1; if (from < 1) return from;
  return /moe|gpt-?oss|llama4|minimax|qwen4exp|deepseek\d|next/i.test(kind) ? 0.12 : 1;
}
/** The same from the settings its maker published, for a model whose name says nothing. */
export function experts(config) {
  const c = config?.text_config ?? config?.llm_config ?? config ?? {}, first = (...l) => l.map((k) => Number(c[k])).find((n) => n > 0);
  const all = first('num_experts', 'num_local_experts', 'n_routed_experts', 'moe_num_experts'), used = first('num_experts_per_tok', 'num_selected_experts', 'moe_k', 'experts_per_token') ?? 8;
  return all > 1 ? Math.min(1, used / all + 0.04) : 1; // the parts around the experts always work
}
function told(id, total) {
  const name = id.split('/').pop(), m = /[-_B]A(\d+(?:\.\d+)?)B(?=$|[-_.:])/i.exec(name), all = total || Number(/(\d+(?:\.\d+)?)B-?A\d/i.exec(name)?.[1] ?? 0) * 1e9;
  if (m) return all ? Math.min(1, (Number(m[1]) * 1e9) / all) : 1;
  const known = EXPERTS.find(([re, , least]) => re.test(name) && !(least && total && total < least)); if (known) return known[1];
  const mixed = /(?:^|[-_])(\d+)x\d+(?:\.\d+)?B/i.exec(name); if (mixed && Number(mixed[1]) >= 4) return 2 / Number(mixed[1]);
  return 1;
}

/** What a graphics card really has for a model. The screen and other programs keep some of it. */
const onCard = (pc) => { const c = Math.max(0, ...(pc.cards ?? []).filter((x) => !x.shared).map((x) => x.memory)); return c ? Math.max(0, Math.min(c * 0.95, c - 8e8)) : 0; };
const biggest = (pc) => Math.max(0, ...(pc.cards ?? []).filter((x) => !x.shared).map((x) => x.memory));
// Memory gives a processor about 40 thousand million bytes each second, and a card about ten times that.
// A word reads every part that works once, so what stays in memory decides how fast the answer comes.
const MEMORY = 40e9, CARD = 10, QUICK = 3e9;
/** Where a file of this size would run, how well, and why. { group, where, why, need, words, busy } */
export function place(size, pc, { works = 1, context } = {}) {
  const n = need(size, context), card = onCard(pc), shared = (pc.cards ?? []).some((c) => c.shared), most = (pc.memory + biggest(pc)) * 0.8;
  if (card && n <= card) { const free = (pc.cards ?? []).find((c) => !c.shared && c.memory === biggest(pc))?.free; return { group: 'well', where: 'card', why: 'card', need: n, ...(free !== undefined && n > free ? { busy: 'card' } : {}) }; }
  if (shared) return n <= pc.memory * 0.6 ? { group: 'well', where: 'card', why: 'shared', need: n } : n <= pc.memory * 0.8 ? { group: 'push', where: 'processor', why: 'slow', need: n } : { group: 'no', where: 'none', why: 'memory', need: n };
  // The rest of it stays in memory. Working room takes its part of the card first.
  const held = Math.min(size, Math.max(0, card - 1e9)), rest = size - held + (n - need(size)), inMemory = n - Math.min(card, n), pace = (rest + held / CARD) * works, words = (MEMORY / pace) * 0.7;
  const more = { need: n, words, where: card ? 'both' : 'processor', ...(pc.free !== undefined && inMemory > pc.free ? { busy: 'memory' } : {}) };
  if (inMemory <= pc.memory * 0.5 && pace <= QUICK) return { group: 'well', ...more, why: works < 1 ? 'experts' : card ? 'mostly' : 'small' };
  if (n <= most) return { group: 'push', ...more, why: works < 1 ? 'full' : card ? 'spills' : 'slow' };
  return { group: 'no', where: 'none', why: 'memory', need: n };
}
/** How large a file may be to be offered without asking: what the card holds and a fair part of the memory. */
export const room = (pc) => ((pc.cards ?? []).some((c) => c.shared) ? pc.memory * 0.55 : Math.max(0, onCard(pc) - 5e8) + pc.memory * 0.4);

/** { group: 'well' | 'push' | 'no', quant, size, need, where, why, words, busy } */
export function judge(model, pc) {
  const { total, id } = model, works = model.works ?? share(id, total, model.kind, model.base), disk = pc.disk === undefined ? Infinity : pc.disk, put = (v) => ({ ...v, ...place(v.size, pc, { works }) });
  // The sizes of its real files count where they are known. Until then they are reckoned from the parameters.
  const real = (model.versions ?? []).filter((v) => v.quant && !v.helper && whole(v)), of = (v) => ({ quant: v.quant, size: v.size, sure: true });
  const at = (quant) => { if (real.length) { const lead = quant.slice(0, 2), v = real.filter((x) => x.quant.replace(/^(UD-|I)/, '').startsWith(lead)).at(-1) ?? (quant === 'Q2_K' ? real[0] : undefined); return v ? of(v) : { quant, size: Infinity }; } return { quant, size: sizeAt(total, quant) }; };
  const best = real.length ? pick(real.map((v) => ({ ...v, kind: 'gguf' }))) : undefined, first = put(best ? of(best) : at(sizeAt(total, 'Q8_0') < 2.2e9 ? 'Q8_0' : 'Q4_K_M'));
  if (first.size > disk) { const s = at('Q2_K'); return { ...put(s.size > disk ? first : s), group: 'no', where: 'none', why: 'disk' }; }
  if (first.group !== 'no') return first;
  for (const q of ['Q3_K_M', 'Q2_K']) { const s = put(at(q)); if (s.size < first.size && s.group !== 'no') return { ...s, group: 'push', why: 'squeezed' }; }
  return first;
}

/** Copies with their manners taken out. They stay in the list, after the models themselves. */
export const altered = (id) => /uncensored|abliterated|heretic|unbound|nsfw|jailbr|decensor/i.test(id);
/** One name for the same model packed by different people. */
export const familyOf = (id) => id.split('/').pop().toLowerCase().replace(/[-_.](i1[-_.])?gguf.*$/, '').replace(/^(qwen|google|meta-llama|mistralai|microsoft|nvidia|deepseek-ai|openai|ibm-granite|zai-org|moonshotai|liquidai|huggingfacetb|allenai|nousresearch|coherelabs|tencent|baidu)_/, '').replace(/^meta-(?=llama)/, '').replace(/([-_.](ud|qat|q4_0|imatrix|q[2-8](_k)?(_[ms])?))+$/g, '');
/** From what Hugging Face lists to what a person chooses from: chat models, each once, the most used packing of it. */
export function gather(list) {
  const seen = new Map();
  for (const m of list) {
    const total = Number(m.gguf?.total); if (!(total > 5e7) || m.gated || !(m.gguf.chat_template || m.pipeline_tag === 'text-generation')) continue;
    if (/embed|rerank|bge-|(^|[-_/.])asr([-_.]|$)|clip|whisper|diffusion|flux|wan2|mmproj|draft|mtp|tts/i.test(m.id) || /clip|t5|bert|whisper|flux|sd/i.test(m.gguf.architecture ?? '')) continue;
    const key = familyOf(m.id), was = seen.get(key);
    if (!was || (m.downloads ?? 0) > was.downloads) seen.set(key, { id: m.id, name: m.id.split('/').pop().replace(/[-_.](i1[-_.])?gguf$/i, ''), total, kind: m.gguf.architecture, base: (m.tags ?? []).map((x) => /^base_model:(?:[a-z]+:)?([^:]+\/[^:]+)$/.exec(x)?.[1]).find(Boolean), downloads: m.downloads ?? 0, likes: m.likes ?? 0, context: m.gguf.context_length, sees: m.pipeline_tag === 'image-text-to-text' || (m.tags ?? []).includes('image-text-to-text'), code: /cod(e|er|ing)|devstral/i.test(m.id), thinks: /think|reason|<think>/i.test(`${m.id} ${m.gguf.chat_template ?? ''}`), at: m.lastModified });
  }
  return [...seen.values()];
}
export function sorted(models, pc) {
  const l = models.map((m) => ({ ...m, ...judge(m, pc) })).sort((a, b) => Number(altered(a.id)) - Number(altered(b.id)) || b.downloads - a.downloads);
  return { well: l.filter((m) => m.group === 'well'), push: l.filter((m) => m.group === 'push'), no: l.filter((m) => m.group === 'no') };
}
