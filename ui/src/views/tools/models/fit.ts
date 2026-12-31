// Whether a model is likely to run here, from its size and this computer's memory. An estimate, and it
// says what it rests on. A model whose size is not known gets no guess.
import { TemplateResult } from 'lit';
import { place, type Place, share } from '../../../../../desktop/src/local/fits.mjs';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { bytes } from '../../../kit/format';

export interface Computer { memory: number; free: number; threads: number; disk?: number; cards?: { name: string; memory: number; free?: number; driver?: string; shared?: boolean }[] }
export type Verdict = 'well' | 'limits' | 'unlikely' | 'unknown';
type Seen = Pick<Computer, 'memory' | 'cards'> & { free?: number };
/** Why a model runs here as it does, in one or two sentences. `quant` names the packing when only a very small one fits. */
export function because(x: Place, c: Seen, quant = ''): string {
  const n = bytes(x.need), mem = bytes(c.memory), own = (c.cards ?? []).filter((k) => !k.shared), card = bytes(Math.max(0, ...own.map((k) => k.memory))), w = Math.max(1, Math.round(x.words ?? 0));
  const speed = !x.words ? '' : x.words < 1 ? tp(' Perhaps less than a word a second.', ' 可能一秒都冇一個字。') : tp(` Perhaps ${w} ${w === 1 ? 'word' : 'words'} a second.`, ` 可能一秒 ${w} 個字。`);
  const main = ({
    card: tp(`Needs ${n}, and the graphics card has ${card}.`, `要 ${n}，顯示卡有 ${card}。`),
    shared: tp(`Needs ${n} of the ${mem} it shares with the graphics.`, `要 ${n}，同顯示共用嘅記憶體有 ${mem}。`),
    mostly: tp(`Needs ${n}. Most of it fits on the graphics card with ${card}, the rest runs from memory.`, `要 ${n}。大部分放得落 ${card} 嘅顯示卡，其餘喺記憶體行。`),
    small: tp(`Needs ${n} of ${mem} memory, small enough for the processor.`, `要 ${mem} 記憶體入面嘅 ${n}，處理器都夠力。`),
    experts: tp(`Needs ${n}, with ${mem} of memory here. Only a part of it works at a time, so it answers quickly from memory too.`, `要 ${n}，呢度有 ${mem} 記憶體。每次淨係用到一部分，所以喺記憶體行都答得快。`),
    full: tp(`Needs ${n}, which fills most of the memory. Only a part of it works at a time, so it still answers.`, `要 ${n}，會用晒大部分記憶體。每次淨係用到一部分，所以仲答到。`),
    spills: tp(`Needs ${n}, more than the ${card} of the graphics card. The rest runs slowly from memory.`, `要 ${n}，多過顯示卡嘅 ${card}，其餘會喺記憶體慢慢行。`),
    slow: tp(`Fits in memory with ${n} of ${mem}, but the processor answers slowly.`, `記憶體放得落（${mem} 入面嘅 ${n}），但處理器答得慢。`),
    squeezed: tp(`Only fits packed very small${quant ? ` as ${quant}` : ''}, ${n}. Slow, and with more mistakes.`, `要壓到好細（${quant ? `${quant}，` : ''}${n}）先放得落。慢，亦錯多啲。`),
    disk: tp('The disk has no room for it.', '磁碟唔夠位放佢。'), memory: tp(`Needs ${n}, more than this computer can spare.`, `要 ${n}，多過呢部電腦騰得出嘅。`),
  } as Record<Place['why'], string>)[x.why];
  const busy = x.busy === 'memory' ? tp(` Only ${bytes(c.free ?? 0)} of memory is free right now, so close other programs first.`, ` 而家記憶體淨係得返 ${bytes(c.free ?? 0)}，要先閂咗其他程式。`) : x.busy === 'card' ? tp(' Other programs use part of the card right now, so a part of it may run from memory.', ' 而家其他程式用緊部分顯示卡，所以有啲可能要喺記憶體行。') : '';
  return `${main}${['spills', 'slow', 'full', 'squeezed'].includes(x.why) ? speed : ''}${busy}`;
}
/** `name` tells whether it is made of experts, which run far quicker than their size lets expect. */
export function verdict(size: number, c: Computer | undefined, o: { here?: boolean; context?: number; name?: string } = {}): { is: Verdict; why: string } {
  if (!size) return { is: 'unknown', why: tp('Its size is not published.', '佢冇公開大細。') };
  if (!c?.memory) return { is: 'unknown', why: tp('This computer’s memory is not known yet.', '未知呢部電腦有幾多記憶體。') };
  if (!o.here && c.disk !== undefined && size > c.disk) return { is: 'unlikely', why: tp(`It is ${bytes(size)} and the disk has ${bytes(c.disk)} free.`, `佢有 ${bytes(size)}，磁碟淨係得返 ${bytes(c.disk)}。`) };
  const x = place(size, c, { works: o.name ? share(o.name) : 1, context: o.context });
  return { is: ({ well: 'well', push: 'limits', no: 'unlikely' } as const)[x.group], why: because(x, c) };
}
const LOOKS: Record<Verdict, [string, string, string]> = { well: ['ok', 'Runs well', '行得順'], limits: ['warn', 'Runs with limits', '行得，但有限制'], unlikely: ['bad', 'Unlikely to run', '多數行唔到'], unknown: ['', 'Unknown', '未知'] };
export function fitPill(size: number, c: Computer | undefined, o: { here?: boolean; name?: string } = {}): TemplateResult {
  const v = verdict(size, c, o), [cls, en, yue] = LOOKS[v.is];
  return html`<span class="status-pill ${cls}" title=${v.why} data-why=${v.why}>${tp(en, yue)}</span>`;
}
/** What the estimates rest on, in one line. */
export function computerLine(c: Computer | undefined): string {
  if (!c?.memory) return '';
  const cards = (c.cards ?? []).map((x) => (x.shared ? '' : `${x.name} ${bytes(x.memory)}`)).filter(Boolean).join(', '), mac = c.cards?.some((x) => x.shared);
  return tp(`Judged by ${bytes(c.memory)} of memory${mac ? ', shared with graphics' : cards ? ` and ${cards}` : ', no graphics card found'}${c.disk ? `, ${bytes(c.disk)} free on the disk` : ''}. An estimate, not a promise.`, `按 ${bytes(c.memory)} 記憶體${mac ? '（同顯示共用）' : cards ? `同 ${cards}` : '（搵唔到顯示卡）'}${c.disk ? `、磁碟淨返 ${bytes(c.disk)}` : ''} 估計，唔係保證。`);
}
