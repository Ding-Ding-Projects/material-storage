// What the slide editor knows while a deck is open: the slide in front, what is chosen on it, the box being written in,
// and the one way every change goes to the deck. The stage, the list and the panel all read and ask here.
import { tp } from '../../i18n';
import type { Asks } from '../engine';
import { around, everything, plainText, type Clip, type Command, type Deck, type Edit, type Item, type ListKind, type Para, type Result, type Slide, type TextFormat } from '../slides';
import { aligned, type Align } from './geometry';
import { Typing } from './typing';

export type Cell = [number, number];
const KINDS: Record<Item['kind'], () => string> = {
  text: () => tp('Text', '文字'), shape: () => tp('Shape', '圖形'), picture: () => tp('Picture', '圖片'), table: () => tp('Table', '表格'),
  line: () => tp('Line', '線'), group: () => tp('Group', '一組嘢'), unknown: () => tp('Kept part', '保留部分'),
};
const KEPT: Record<NonNullable<Item['label']>, () => string> = {
  chart: () => tp('Chart', '圖表'), diagram: () => tp('SmartArt', 'SmartArt 圖'), media: () => tp('Video or sound', '影片或者聲音'), object: () => tp('Embedded object', '嵌入物件'), picture: () => tp('Picture that cannot be shown', '顯示唔到嘅圖片'),
};
export const PLACES: Record<string, () => string> = {
  title: () => tp('Title', '標題'), ctrTitle: () => tp('Title', '標題'), subTitle: () => tp('Subtitle', '副標題'), subtitle: () => tp('Subtitle', '副標題'),
  body: () => tp('Text', '文字'), outline: () => tp('Text', '文字'), obj: () => tp('Text', '文字'), object: () => tp('Text', '文字'),
};
/** Whether words can be written straight into a thing. */
export const writable = (i: Item): boolean => (i.kind === 'text' || i.kind === 'shape') && !!i.id;
export const isTitle = (i: Item): boolean => i.placeholder === 'title' || i.placeholder === 'ctrTitle';
export const partName = (i: Item): string => KEPT[i.label ?? 'object']();
const shortened = (s: string, n: number): string => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n)}…` : one; };
/** What a thing is called for a person who cannot see it. */
export function nameOf(i: Item): string {
  const kind = i.kind === 'unknown' ? partName(i) : (i.placeholder && Object.hasOwn(PLACES, i.placeholder) ? PLACES[i.placeholder] : KINDS[i.kind])();
  const says = shortened([...everything([i])].flatMap(({ item }) => item.kind === 'table' ? (item.cells ?? []).flat().map((c) => plainText(c.text)) : [plainText(item.text)]).filter((t) => t.trim()).join(', '), 60) || (i.descr ? shortened(i.descr, 60) : '');
  return says ? `${kind}: ${says}` : i.placeholder || i.kind === 'text' ? `${kind}, ${tp('empty', '空白')}` : kind;
}
export function titleOf(s: Slide): string {
  const all = [...everything(s.items)].map((e) => e.item).filter((i) => plainText(i.text).trim()), t = all.find(isTitle) ?? all[0];
  return t ? shortened(plainText(t.text), 80) : '';
}
/** A field of a page has one sign for every break, so those inside a paragraph are shown in it as new lines. */
export const inField = (text: string): string => text.replace(/\r\n?|\v/g, '\n');
/**
 * What now stands in such a field and where it was changed, with the breaks inside a paragraph kept wherever nobody wrote.
 * What stands behind the caret was not written just now, which tells lines that read alike apart.
 */
export function outOfField(old: string, now: string, caret: number | null = null): { text: string; edit: Edit } {
  const all = old.replace(/\r\n?/g, '\n'), was = inField(old), most = Math.min(was.length, now.length);
  let a = 0, b = caret === null ? 0 : now.length - caret;
  if (b > most || was.slice(was.length - b) !== now.slice(now.length - b)) b = 0;
  while (a < most - b && was[a] === now[a]) a++;
  while (b < most - a && was[was.length - 1 - b] === now[now.length - 1 - b]) b++;
  return { text: all.slice(0, a) + now.slice(a, now.length - b) + all.slice(all.length - b), edit: { at: a, gone: was.length - a - b, put: now.length - a - b } };
}
/** Whole points and never a long tail of decimals. */
const round = (n: number): number => Math.round(n * 100) / 100;

/** Commands that leave what is kept, how many slides there are and their order as they were. */
const SMALL = new Set<Command['type']>(['text', 'format', 'paragraph', 'list', 'move', 'resize', 'rotate', 'place', 'notes', 'look', 'describe', 'order', 'table', 'background', 'hide']);

/** A slide by its place and by its own name, which it keeps when it is moved. */
interface Spot { at: number; id: string }
const sameSlide = (a: Spot, b: Spot): boolean => a.id === b.id && (!!a.id || a.at === b.at);

export class Desk {
  at = 0;
  /** Slides chosen in the list. The one in front is always among them. */
  slides = new Set<number>([0]);
  /** Where a stretch of slides begins: the slide in front, until a stretch is drawn from it. */
  private from = 0;
  /** Which slide was in front before and after each step of undo. */
  private spots = new WeakMap<object, { before: Spot; after: Spot }>();
  chosen: string[] = [];
  cell?: Cell;
  typing?: Typing;
  private where?: { id: string; cell?: Cell };
  grid = false; zoom = 100; tab: 'slide' | 'thing' = 'slide';
  /** The panel stands beside the stage in a wide window. In a narrow one it lies over it, and only when asked for. */
  private open = { wide: true, narrow: false };
  private get width(): 'wide' | 'narrow' { return typeof matchMedia === 'function' && matchMedia('(max-width: 1100px)').matches ? 'narrow' : 'wide'; }
  get side(): boolean { return this.open[this.width]; }
  set side(on: boolean) { this.open[this.width] = on; }
  /** Set when more than the slide in front may look different. */
  stale = true;
  /** Changes whenever parts that are kept, or the slides themselves, may have changed. */
  shape = 0;
  private burst = 0; private last = 0;
  private held?: { clips: Clip[]; text: string; slide: Spot; times: number };
  /** Draws the screen anew. Set by the screen. */
  draw: () => void = () => {};
  /** Said aloud by a screen reader. */
  tell: (text: string) => void = () => {};

  constructor(readonly deck: Deck, readonly readOnly: boolean, private onChange: () => void, readonly ask: Asks) {}

  get slide(): Slide | undefined { return this.at < this.deck.count ? this.deck.slide(this.at) : undefined; }
  get items(): Item[] { return this.slide?.items ?? []; }
  get things(): Item[] { return this.items.filter((i) => this.chosen.includes(i.id)); }
  item(id: string): Item | undefined { return this.items.find((i) => i.id === id); }

  /** Every change goes through here. What cannot be done is said, and nothing has happened then. */
  run(commands: Command | Command[], join?: string): Result[] | undefined {
    const list = Array.isArray(commands) ? commands : [commands];
    if (this.readOnly || !list.length) return undefined;
    // A change may be on a slide that is not in front, as when words are replaced everywhere.
    const on = list.flatMap((c) => ('slide' in c && SMALL.has(c.type) ? [c.slide] : [])), at = !on.length || on.includes(this.at) ? this.at : on[0];
    const before = this.spot(at), last = this.deck.last;
    let out: Result[];
    try { out = this.deck.runAll(list, join); } catch (e) { this.ask.say((e as Error).message); return undefined; }
    // Letters that join the step before them are on the slide it knows.
    if (this.deck.last && this.deck.last !== last) this.spots.set(this.deck.last, { before, after: this.spot(at) });
    if (!list.every((c) => SMALL.has(c.type) && (!('slide' in c) || c.slide === this.at))) { this.stale = true; this.shape++; }
    this.onChange();
    return out;
  }
  private moved(back: boolean): void {
    const step = back ? this.deck.last : this.deck.next;
    if (!step) return;
    // The slide the change is on comes to the front, so that it is seen, and what is chosen stays only on its own slide.
    const seen = this.spot(this.at), to = this.spots.get(step)?.[back ? 'before' : 'after'] ?? seen, same = sameSlide(seen, to);
    if (!same) { this.stop(); this.chosen = []; this.cell = undefined; this.tab = 'slide'; }
    const was = this.where, caret = this.typing?.range();
    if (!(back ? this.deck.undo() : this.deck.redo())) return;
    this.stale = true; this.shape++;
    this.face(Math.min(to.at, Math.max(0, this.deck.count - 1)));
    if (!same || to.at !== seen.at) this.tell(back ? tp(`Undone on slide ${this.at + 1}`, `喺第 ${this.at + 1} 張投影片復原咗`) : tp(`Done again on slide ${this.at + 1}`, `喺第 ${this.at + 1} 張投影片重做咗`));
    this.chosen = this.chosen.filter((id) => this.item(id));
    this.burst++;
    if (was && this.typing) {
      if (!this.parasOf(was)) this.stop();
      else { const before = this.typing.text().length; this.typing.draw(); if (caret) this.typing.select(Math.min(caret[0], before)); }
    }
    this.onChange(); this.draw();
  }
  undo(): void { this.settle(); this.moved(true); }
  redo(): void { this.settle(); this.moved(false); }

  // ---- Slides ----
  private spot(at: number): Spot { return { at, id: at < this.deck.count ? this.deck.slide(at).id : '' }; }
  /** The one place where another slide comes to the front, with the ones chosen and where a stretch begins. */
  private face(at: number, slides: Iterable<number> = [at], from = at): void { this.at = at; this.slides = new Set(slides); this.from = from; }
  /** The slides were added, moved or taken away, and this one is now in front. */
  private led(at: number, slides?: Iterable<number>, from?: number): void {
    this.face(at, slides, from);
    const step = this.deck.last && this.spots.get(this.deck.last);
    if (step) step.after = this.spot(at);
  }
  go(index: number, slides?: Iterable<number>, from?: number): void {
    const to = Math.max(0, Math.min(this.deck.count - 1, index));
    if (to !== this.at) { this.stop(); this.chosen = []; this.cell = undefined; }
    this.face(to, slides, from);
    this.draw();
  }
  /** Chooses a slide alone, in or out of the ones chosen, or with all from the slide where the stretch begins. */
  pick(i: number, how: 'alone' | 'also' | 'upTo' = 'alone'): void {
    if (how === 'alone') this.go(i);
    else if (how === 'upTo') { const a = Math.min(this.from, i), b = Math.max(this.from, i); this.go(i, Array.from({ length: b - a + 1 }, (_, n) => a + n), this.from); }
    else if (this.slides.has(i) && this.slides.size > 1) { const left = [...this.slides].filter((s) => s !== i); this.go(left.includes(this.at) ? this.at : left[0], left); }
    else this.go(i, [...this.slides, i]);
  }
  pickAll(): void { this.slides = new Set(Array.from({ length: this.deck.count }, (_, i) => i)); this.draw(); }
  addSlide(layout?: string): void {
    // The layout of a slide with a title and text is what most slides after the first have.
    const all = this.deck.layouts(), now = this.slide?.layout;
    const usual = layout ?? (this.at === 0 && all.length > 1 && now === all[0].id ? all[1].id : undefined);
    this.settle();
    const r = this.run({ type: 'addSlide', at: this.deck.count ? this.at + 1 : 0, ...(usual ? { layout: usual } : {}) });
    if (r) { this.stop(); this.chosen = []; this.cell = undefined; this.led(r[0].slide ?? this.at + 1); this.draw(); this.tell(tp(`New slide ${this.at + 1}`, `新投影片 ${this.at + 1}`)); }
  }
  copySlides(): void {
    const list = [...this.slides].sort((a, b) => a - b), last = list[list.length - 1];
    if (!this.deck.count) return;
    this.stop();
    // Each copy comes out behind its slide and is then taken behind the last one chosen, in order.
    const r = this.run(list.flatMap((s, n): Command[] => [{ type: 'copySlide', slide: s }, { type: 'moveSlide', slide: s + 1, to: last + 1 + n }].slice(0, s + 1 === last + 1 + n ? 1 : 2) as Command[]));
    if (r) { this.chosen = []; this.led(last + 1, list.map((_, n) => last + 1 + n)); this.tell(tp(list.length === 1 ? 'Slide copied' : `${list.length} slides copied`, `複製咗 ${list.length} 張投影片`)); this.draw(); }
  }
  removeSlides(): void {
    if (!this.deck.count) return;
    const list = [...this.slides].sort((a, b) => b - a);
    if (list.length >= this.deck.count) { this.ask.say(tp('A presentation needs at least one slide.', '簡報起碼要有一張投影片。')); return; }
    this.stop();
    if (!this.run(list.map((slide): Command => ({ type: 'deleteSlide', slide })))) return;
    this.chosen = []; this.led(Math.min(list[list.length - 1], this.deck.count - 1));
    this.tell(tp(list.length === 1 ? 'Slide removed' : `${list.length} slides removed`, `移除咗 ${list.length} 張投影片`)); this.draw();
  }
  /** Takes the chosen slides to stand before the one now at `to`, which may be one behind the last. */
  moveSlides(to: number): void {
    const list = [...this.slides].sort((a, b) => a - b), order = Array.from({ length: this.deck.count }, (_, i) => i);
    const rest = order.filter((i) => !this.slides.has(i)), before = rest.filter((i) => i < to).length;
    const want = [...rest.slice(0, before), ...list, ...rest.slice(before)], front = want.indexOf(this.at), from = want.indexOf(this.from), moves: Command[] = [];
    for (let i = 0; i < want.length; i++) { const from = order.indexOf(want[i], i); if (from !== i) { moves.push({ type: 'moveSlide', slide: from, to: i }); order.splice(i, 0, ...order.splice(from, 1)); } }
    if (!moves.length) return;
    this.stop();
    if (!this.run(moves)) return;
    this.led(front, list.map((_, n) => before + n), from);
    this.tell(tp(`Now slide ${before + 1} of ${this.deck.count}`, `而家係第 ${before + 1} 張，共 ${this.deck.count} 張`)); this.draw();
  }
  hideSlides(hidden: boolean): void { if (this.run([...this.slides].map((slide): Command => ({ type: 'hide', slide, hidden })))) { this.stale = true; this.draw(); } }

  // ---- What is chosen ----
  choose(ids: string[], cell?: Cell): void {
    if (this.typing && (ids.length !== 1 || ids[0] !== this.where?.id || String(cell) !== String(this.where?.cell))) this.stop();
    const was = this.chosen.join();
    this.chosen = this.items.filter((i) => ids.includes(i.id)).map((i) => i.id);
    this.cell = cell;
    if (this.chosen.length) this.tab = 'thing'; else this.tab = 'slide';
    if (was !== this.chosen.join() && this.chosen.length && !this.typing) this.tell(this.chosen.length === 1 ? nameOf(this.things[0]) : tp(`${this.chosen.length} things chosen`, `揀咗 ${this.chosen.length} 樣`));
    this.draw();
  }
  remove(): void {
    const ids = this.chosen; if (!ids.length) return;
    this.stop();
    if (this.run(ids.map((id): Command => ({ type: 'delete', slide: this.at, id })))) { this.chosen = []; this.cell = undefined; this.tab = 'slide'; this.tell(tp('Removed', '移除咗')); this.draw(); }
  }
  order(to: 'front' | 'back' | 'forward' | 'backward'): void {
    // Several keep their own order: each is taken along in the order that ends up right.
    const ids = this.things.map((i) => i.id); if (to === 'back' || to === 'forward') ids.reverse();
    if (this.run(ids.map((id): Command => ({ type: 'order', slide: this.at, id, to })))) this.draw();
  }
  align(how: Align): void {
    const now = this.things, next = aligned(now, how, this.deck.width, this.deck.height);
    if (this.run(next.filter((n) => { const b = now.find((i) => i.id === n.id)!; return Math.abs(b.x - n.x) > 0.01 || Math.abs(b.y - n.y) > 0.01; }).map((n): Command => ({ type: 'move', slide: this.at, id: n.id, x: round(n.x), y: round(n.y) })))) this.draw();
  }
  nudge(dx: number, dy: number): void { if (this.run(this.things.map((i): Command => ({ type: 'move', slide: this.at, id: i.id, x: round(i.x + dx), y: round(i.y + dy) })), `nudge ${this.at} ${this.chosen}`)) this.draw(); }
  grow(dw: number, dh: number): void { if (this.run(this.things.map((i): Command => ({ type: 'resize', slide: this.at, id: i.id, w: round(Math.max(1, i.w + dw)), h: round(Math.max(1, i.h + dh)) })), `grow ${this.at} ${this.chosen}`)) this.draw(); }
  turn(by: number): void {
    const list = this.things.filter((i) => i.canRotate !== false && i.kind !== 'table');
    if (!list.length) { this.ask.say(tp('Tables and charts cannot be turned.', '表格同圖表唔可以旋轉。')); return; }
    if (this.run(list.map((i): Command => ({ type: 'rotate', slide: this.at, id: i.id, angle: (i.rot + by + 360) % 360 })), `turn ${this.at} ${this.chosen}`)) this.draw();
  }
  together(): void { const r = this.run({ type: 'group', slide: this.at, ids: this.chosen }); if (r?.[0].id) this.choose([r[0].id]); }
  apart(): void {
    const g = this.things[0], n = this.items.length, at = this.items.indexOf(g), r = g && this.run({ type: 'ungroup', slide: this.at, id: g.id });
    if (r) this.choose(this.items.slice(at, at + this.items.length - n + 1).map((i) => i.id));
  }

  // ---- Copies ----
  take(): string | undefined {
    try { this.held = { clips: this.things.map((i) => this.deck.clip(this.at, i.id)), text: this.things.map((i) => plainText(i.text) || i.descr || nameOf(i)).join('\n').replace(/\v/g, '\n'), slide: this.spot(this.at), times: 0 }; return this.held.text; }
    catch (e) { this.ask.say((e as Error).message); return undefined; }
  }
  /** Puts down what was taken. Given the words on the clipboard, only when nothing else was copied since. */
  put(text?: string): boolean {
    const h = this.held;
    if (!h?.clips.length || (text !== undefined && text.replace(/\r\n/g, '\n').trim() !== h.text.trim())) return false;
    const by = sameSlide(h.slide, this.spot(this.at)) ? 12 * ++h.times : 0;
    const r = this.run(h.clips.map((clip): Command => ({ type: 'paste', slide: this.at, clip, dx: by, dy: by })));
    if (r) this.land(r.map((x) => x.id!));
    return true;
  }
  again(): void { const was = this.held; if (this.take() !== undefined) this.put(); this.held = was; }

  /** Where a new thing of this size goes: the middle, and a little aside when something already starts there. */
  room(w: number, h: number): { x: number; y: number; w: number; h: number } {
    const W = this.deck.width, H = this.deck.height, k = Math.min(1, (W * 0.9) / w, (H * 0.9) / h); w *= k; h *= k;
    let x = (W - w) / 2, y = (H - h) / 2;
    while (this.items.some((i) => Math.abs(i.x - x) < 4 && Math.abs(i.y - y) < 4) && x + w < W - 12 && y + h < H - 12) { x += 12; y += 12; }
    return { x: round(x), y: round(y), w: round(w), h: round(h) };
  }
  /** The words for the speaker, as they now stand in their field. */
  note(text: string, caret: number | null = null): boolean { return !!this.run({ type: 'notes', slide: this.at, ...outOfField(this.slide?.notes ?? '', text, caret) }, `notes ${this.at} ${Math.floor(Date.now() / 4000)}`); }
  add(command: Command, write = false): void { const id = this.run(command)?.[0].id; if (!id) return; this.land([id]); if (write) this.write(id); }
  /** What was just put down is chosen, and the next keys are for it, not for the list of slides or the button that was pressed. */
  private land(ids: string[]): void { this.choose(ids); this.toStage(); }
  async picture(bytes: Uint8Array | null, name?: string): Promise<void> { if (bytes) await this.pictures([{ bytes, name }]); }
  /** Puts down one or several, each a little aside from the one before. All of them are one step of undo. */
  async pictures(list: { bytes: Uint8Array; name?: string }[]): Promise<void> {
    const sizes = await Promise.all(list.map(async ({ bytes }) => {
      let w = this.deck.width / 2, h = w * 0.75;
      try { const made = await createImageBitmap(new Blob([bytes.slice()])); w = made.width * 0.75; h = made.height * 0.75; made.close(); } catch { /* the deck says whether it can be used */ }
      return [w, h] as const;
    }));
    const join = `pictures ${++this.burst}`;
    // One that cannot be used is said, and the others are still put down.
    const ids = list.flatMap(({ bytes, name }, n) => this.run({ type: 'addPicture', slide: this.at, box: this.room(...sizes[n]), bytes, ...(name ? { name } : {}) }, join)?.[0].id ?? []);
    if (ids.length) this.land(ids);
  }

  // ---- Writing ----
  private parasOf(t: { id: string; cell?: Cell }): Para[] | undefined {
    const i = this.item(t.id);
    return !i ? undefined : t.cell ? i.cells?.[t.cell[0]]?.[t.cell[1]]?.text : i.text ?? [];
  }
  get writing(): { id: string; cell?: Cell } | undefined { return this.typing && this.where; }
  /** Opens a box to be written in. The caret stands at the end, or everything is marked. */
  write(id: string, cell?: Cell, how: 'end' | 'all' | number = 'end'): boolean {
    const i = this.item(id);
    if (this.readOnly || !i) return false;
    if (i.kind === 'table') cell ??= this.cell ?? [0, 0];
    else if (!writable(i)) { if (i.kind === 'group') this.ask.say(tp('Take the group apart first, then write in it.', '先拆開嗰組嘢，再喺入面寫字。')); return false; }
    if (cell && (!i.cells?.[cell[0]]?.[cell[1]] || i.cells[cell[0]][cell[1]].hidden)) return false;
    this.stop();
    const t = { id, ...(cell ? { cell } : {}) }, key = `${this.at}/${id}/${cell ?? ''}`;
    this.chosen = [id]; this.cell = cell; this.where = t; this.tab = 'thing'; this.burst++;
    const join = (): string => { const now = Date.now(); if (now - this.last > 1200) this.burst++; this.last = now; return `type ${key} ${this.burst}`; };
    this.typing = new Typing({
      paras: () => this.parasOf(t) ?? [], wrap: cell ? true : i.wrap !== false,
      write: (text, edit, fresh) => {
        const at = { slide: this.at, ...t };
        const done = this.run([{ type: 'text', ...at, text, ...(edit ? { edit } : {}) }, ...(fresh ? [{ type: 'format', ...at, ...fresh } as Command] : [])], join());
        if (done) this.draw();
        return !!done;
      },
      level: (by, range) => {
        const paras = this.parasOf(t) ?? [], first = paras[lineAt(paras, range[0])];
        if (!first?.bullet) return false;
        if (this.run({ type: 'paragraph', slide: this.at, ...t, level: Math.max(0, Math.min(8, first.level + by)), range })) { this.typing?.draw(); this.draw(); }
        return true;
      },
      format: (name) => this.toggle(name),
      undo: () => this.undo(), redo: () => this.redo(),
      leave: () => { this.stop(); this.draw(); this.toStage(); },
      cell: (by) => {
        if (!cell) return false;
        const all = (this.item(id)?.cells ?? []).flatMap((row, r) => row.flatMap((c, n): Cell[] => (c.hidden ? [] : [[r, n]]))), at = all.findIndex((c) => String(c) === String(cell)) + by;
        if (at >= all.length) { if (!this.run({ type: 'table', slide: this.at, id, cell: all[all.length - 1], change: 'rowBelow' })) return true; return this.write(id, [all[all.length - 1][0] + 1, 0]), true; }
        if (at >= 0) this.write(id, all[at], 'all');
        return true;
      },
      looked: () => this.draw(),
    }, `${tp('Write in', '喺度寫')}: ${nameOf(i)}`);
    this.draw();
    const n = this.typing.text().length;
    this.typing.select(how === 'all' ? 0 : how === 'end' ? n : how, how === 'all' ? n : undefined);
    return true;
  }
  toStage: () => void = () => {};
  /** Ends the writing. Everything typed is in the deck already, but for a word still being put together. */
  stop(): void { const t = this.typing; if (!t) return; t.settle(); t.composing = false; this.typing = undefined; this.where = undefined; this.burst++; }
  settle(): void { this.typing?.settle(); }

  // ---- Looks ----
  /** The boxes a look is given to, each with the stretch it is for. */
  private targets(): { id: string; cell?: Cell; range?: [number, number] }[] {
    if (this.typing && this.where) return [{ ...this.where, range: this.typing.range() }];
    return this.things.flatMap((i): { id: string; cell?: Cell }[] => (i.kind === 'table' ? (i.cells ?? []).flatMap((row, r) => row.flatMap((c, n) => (c.hidden ? [] : [{ id: i.id, cell: [r, n] as Cell }]))) : writable(i) ? [{ id: i.id }] : []));
  }
  get canLook(): boolean { return this.typing ? true : this.things.some((i) => writable(i) || i.kind === 'table'); }
  /** The look where the caret is, or of the first words chosen. */
  look(): { run: TextFormat; para?: Para; list: ListKind } {
    const t = this.targets()[0], paras = (t && this.parasOf(t)) ?? [], at = t?.range?.[0] ?? 0, index = lineAt(paras, at), para = paras[index];
    let left = at - paras.slice(0, index).reduce((n, p) => n + lengthOf(p) + 1, 0), run = para?.runs[0];
    // With a stretch marked, the look of its first letter counts; with a caret, the look of the letter before it.
    if (t?.range && t.range[0] !== t.range[1]) left++;
    for (const r of para?.runs ?? []) { run = r; if (left <= r.text.length) break; left -= r.text.length; }
    const { bold, italic, underline, strike, size, color, font } = run ?? { text: '' };
    return { run: { bold, italic, underline, strike, size, color, font, ...(this.typing?.next ?? {}) }, para, list: !para?.bullet ? 'none' : /[\p{N}]|^[\p{L}]{1,4}[.)]/u.test(para.bullet) ? 'numbers' : 'bullets' };
  }
  format(format: TextFormat): void {
    const t = this.targets();
    if (this.typing && t[0]?.range && t[0].range[0] === t[0].range[1]) { this.typing.next = { ...this.typing.next, ...format }; this.typing.focus(); this.draw(); return; }
    this.paint(t.map((x): Command => ({ type: 'format', slide: this.at, ...x, format })));
  }
  toggle(name: 'bold' | 'italic' | 'underline' | 'strike'): void { this.format({ [name]: !this.look().run[name] }); }
  paragraph(change: { align?: Para['align']; level?: number }): void { this.paint(this.targets().map((x): Command => ({ type: 'paragraph', slide: this.at, ...x, ...change }))); }
  list(kind: ListKind): void { const to = this.look().list === kind ? 'none' : kind; this.paint(this.targets().map((x): Command => ({ type: 'list', slide: this.at, ...x, list: to }))); }
  private paint(commands: Command[]): void {
    const range = this.typing?.range();
    this.burst++;
    if (!this.run(commands)) return;
    this.typing?.draw();
    if (this.typing && range) this.typing.select(...range);
    this.draw();
  }
  /** The size and place of everything chosen, as one box. */
  get frame() { const t = this.things; return t.length ? around(t) : undefined; }
}

const lengthOf = (p: Para): number => p.runs.reduce((n, r) => n + r.text.length, 0);
/** Which line a letter stands in. */
export function lineAt(paras: Para[], at: number): number { let i = 0; for (; i < paras.length - 1; i++) { const n = lengthOf(paras[i]); if (at <= n) break; at -= n + 1; } return i; }
