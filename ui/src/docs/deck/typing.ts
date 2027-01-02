// Writing in a box of a slide. The page shows a box that can be written in, drawn just as the slide draws it; what is
// typed goes to the deck at once, key by key, and is drawn again from there, so what stands in the file and what is
// seen cannot part. Only a word being put together by an input method is left to the browser until it is whole, and
// even then the deck is told of every step, so that nothing typed is ever only on the screen.
import { fits, narrowed, plainText, write, type Edit, type Para, type TextFormat } from '../slides';

/** One line of the box as it stands on the page. The sign before a list line is not part of it. */
function readLine(line: Node): string {
  let out = '';
  for (const k of Array.from(line.childNodes)) {
    if (k.nodeType === 3) out += k.textContent ?? '';
    else if (k instanceof HTMLElement || k.nodeType === 1) {
      const e = k as HTMLElement;
      if (e.dataset.mark !== undefined || e.dataset.fill !== undefined) continue;
      out += e.tagName.toLowerCase() === 'br' ? '\v' : readLine(e);
    }
  }
  return out;
}
const lines = (root: Node): HTMLElement[] => Array.from(root.childNodes).filter((k): k is HTMLElement => k.nodeType === 1);
/** The words of a box as they stand on the page: a new line between lines, a vertical tab for a break inside one. */
export const readWords = (root: Node): string => Array.from(root.childNodes).map((k) => (k.nodeType === 1 ? readLine(k) : (k.textContent ?? ''))).join('\n').replace(/\r/g, '');

/** How many letters stand before a place on the page. */
export function offsetAt(root: Node, node: Node, offset: number): number {
  let count = 0, done = false;
  const walk = (n: Node): void => {
    if (done) return;
    if (n === node && n.nodeType === 3) { count += Math.min(offset, n.textContent!.length); done = true; return; }
    const e = n as HTMLElement;
    if (n.nodeType === 3) { count += n.textContent!.length; return; }
    if (e.dataset?.mark !== undefined) { if (n === node || n.contains(node)) done = true; return; }
    if (e.dataset?.fill !== undefined) { if (n === node) done = true; return; }
    if (e.tagName?.toLowerCase() === 'br') { if (n === node) done = true; else count++; return; }
    const kids = Array.from(n.childNodes);
    for (let i = 0; i <= kids.length; i++) {
      if (n === node && i === offset) { done = true; return; }
      if (i === kids.length) break;
      if (n === root && i) count++;
      walk(kids[i]);
      if (done) return;
    }
    if (n === node) done = true;
  };
  walk(root);
  return count;
}
/** The place on the page that stands behind so many letters. */
export function placeAt(root: Node, offset: number): [Node, number] {
  let left = offset;
  const all = lines(root);
  for (let i = 0; i < all.length; i++) {
    const line = all[i], length = readLine(line).length;
    if (left > length) { left -= length + 1; continue; }
    let found: [Node, number] | undefined;
    const walk = (n: Node): void => {
      for (const k of Array.from(n.childNodes)) {
        if (found) return;
        if (k.nodeType === 3) { const len = k.textContent!.length; if (left <= len) { found = [k, left]; return; } left -= len; continue; }
        const e = k as HTMLElement;
        if (e.dataset?.mark !== undefined) continue;
        if (e.dataset?.fill !== undefined) { found = [n, Array.from(n.childNodes).indexOf(e)]; return; }
        if (e.tagName?.toLowerCase() === 'br') {
          if (!left) { found = [n, Array.from(n.childNodes).indexOf(e)]; return; }
          left--;
          if (!left && !e.nextSibling) { found = [n, n.childNodes.length]; return; }
          continue;
        }
        walk(k);
      }
    };
    walk(line);
    return found ?? [line, line.childNodes.length];
  }
  const last = all[all.length - 1];
  return last ? [last, last.childNodes.length] : [root, 0];
}
/** A stretch of a drawn box as the browser marks it. */
export function rangeOf(root: Node, from: number, to: number): Range {
  const r = document.createRange(), a = placeAt(root, from), b = placeAt(root, to);
  r.setStart(...a); r.setEnd(...b);
  return r;
}

/** The start of the letter, the word or the line before or behind a place. */
export function reach(text: string, at: number, back: boolean, by: 'letter' | 'word' | 'line'): number {
  if (by === 'line') {
    if (back) { const b = text.lastIndexOf('\n', at - 1) + 1; return b === at ? Math.max(0, at - 1) : b; }
    const e = text.indexOf('\n', at); return e === at ? at + 1 : e < 0 ? text.length : e;
  }
  const near = back ? text.slice(Math.max(0, at - 400), at) : text.slice(at, at + 400);
  if (by === 'word') {
    const m = back ? /(?:[\p{L}\p{N}\p{M}'’_]+|[^\p{L}\p{N}\p{M}'’_\s]+|\n)?[^\S\n]*$/u.exec(near) : /^[^\S\n]*(?:[\p{L}\p{N}\p{M}'’_]+|[^\p{L}\p{N}\p{M}'’_\s]+|\n)?/u.exec(near);
    const n = m?.[0].length || Math.min(1, near.length);
    return back ? at - n : at + n;
  }
  // A letter may be made of several signs, as faces and letters with marks are.
  const parts = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(near)].map((s) => s.segment) : [...near];
  const n = (back ? parts[parts.length - 1] : parts[0])?.length ?? 0;
  return back ? at - n : at + n;
}

export interface Writes {
  paras(): Para[];
  wrap: boolean;
  /** All the words as they now are, where they were changed when that is known, and the stretch that is new with the look it was given. False when it was refused. */
  write(text: string, edit?: Edit, fresh?: { range: [number, number]; format: TextFormat }): boolean;
  /** One line in or out. Gives false when the line has no levels. */
  level(by: number, range: [number, number]): boolean;
  format(name: 'bold' | 'italic' | 'underline'): void;
  undo(): void; redo(): void;
  /** Esc, or Tab where Tab has nothing to do in the box. */
  leave(to: 'chosen' | 'next' | 'before'): void;
  /** The next or the last cell of a table. False when there is none. */
  cell(by: number): boolean;
  looked(): void;
}

export class Typing {
  readonly el = document.createElement('div');
  composing = false;
  private from = 0; private to = 0;
  private waiting: (() => void)[] = [];
  /** A look chosen with only a caret is given to what is typed next. */
  next: TextFormat = {};
  private before = '';

  constructor(private o: Writes, label: string) {
    const e = this.el;
    e.className = 'deck-words';
    // As on the page of a document: every change goes through the deck, and the browser decides no look.
    e.setAttribute('contenteditable', 'true'); e.tabIndex = 0;
    e.spellcheck = true;
    e.setAttribute('role', 'textbox'); e.setAttribute('aria-multiline', 'true'); e.setAttribute('aria-label', label);
    e.addEventListener('beforeinput', (x) => this.beforeInput(x as InputEvent));
    e.addEventListener('input', () => { if (this.composing) this.tell(); else if (!this.same()) { this.tell(); this.draw(); } });
    e.addEventListener('compositionstart', () => { const [f, t] = this.range(); this.composing = true; this.start = f; this.behind = this.text().length - t; this.before = this.text(); });
    e.addEventListener('compositionend', () => this.ended());
    e.addEventListener('keydown', (x) => this.key(x));
    e.addEventListener('copy', (x) => this.copy(x)); e.addEventListener('cut', (x) => { if (this.copy(x)) this.put('', ...this.range()); });
    e.addEventListener('dragstart', (x) => x.preventDefault());
    this.draw();
  }
  private start = 0; private behind = 0;
  /** The stretch of the words that the browser said it is about to change by itself. */
  private aim?: [number, number];
  /** The words the deck holds. */
  text(): string { return plainText(this.o.paras()); }
  private same(): boolean { return readWords(this.el) === this.text(); }

  draw(): void {
    if (this.composing) return;
    const paras = this.o.paras();
    this.el.replaceChildren();
    write(this.el, paras.length ? paras : [{ runs: [], level: 0 }], this.o.wrap);
    for (const line of lines(this.el)) {
      // The sign before a list line is drawn by the style sheet and is no part of what can be written in: a caret that
      // came to stand in it, as Home would put it, could write nothing at all.
      const mark = line.querySelector<HTMLElement>('[data-mark]');
      if (mark) {
        line.dataset.sign = mark.textContent ?? '';
        for (const name of Array.from(mark.style)) line.style.setProperty(`--deck-sign-${name}`, mark.style.getPropertyValue(name));
        mark.remove();
      }
      const words = readLine(line);
      // A line with nothing in it, or ending in a break, needs something for the caret to stand before.
      if (!words || words.endsWith('\v')) { const br = document.createElement('br'); br.dataset.fill = ''; line.append(br); }
    }
    if (document.activeElement === this.el) this.select(this.from, this.to);
  }

  /** Where the caret or the stretch is, as letters from the start. Kept when the focus is elsewhere. */
  range(): [number, number] {
    const s = getSelection();
    if (s?.rangeCount && s.anchorNode && s.focusNode && this.el.contains(s.anchorNode) && this.el.contains(s.focusNode)) {
      const r = s.getRangeAt(0);
      this.from = offsetAt(this.el, r.startContainer, r.startOffset); this.to = s.isCollapsed ? this.from : offsetAt(this.el, r.endContainer, r.endOffset);
    }
    return [this.from, this.to];
  }
  select(from: number, to = from): void {
    const length = readWords(this.el).length;
    this.from = Math.max(0, Math.min(from, length)); this.to = Math.max(this.from, Math.min(to, length));
    if (document.activeElement !== this.el) this.el.focus({ preventScroll: true });
    const s = getSelection();
    if (!s) return;
    const r = rangeOf(this.el, this.from, this.to);
    s.removeAllRanges(); s.addRange(r);
  }
  focus(): void { this.select(...this.kept()); }
  private kept(): [number, number] { return [this.from, this.to]; }

  /** Puts words in the place of a stretch. */
  put(words: string, from: number, to: number, mended = false): void {
    const was = this.text(), clean = words.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000c\u000e-\u001f]/g, '');
    const fresh = clean && Object.keys(this.next).length ? { range: [from, from + clean.length] as [number, number], format: this.next } : undefined;
    const now = was.slice(0, from) + clean + was.slice(to), edit = { at: from, gone: to - from, put: clean.length };
    if (!this.o.write(now, mended ? narrowed(was, now, edit) : edit, fresh)) { this.draw(); return; }
    this.from = this.to = from + clean.length;
    if (clean) this.next = {};
    this.draw();
    this.o.looked();
  }
  /** What stands on the page is told to the deck, without drawing it again. */
  private tell(): void {
    const now = readWords(this.el), was = this.text();
    if (now !== was && !this.o.write(now, this.edit(was, now)) && !this.composing) this.draw();
    this.aim = undefined;
  }
  /** Where the browser changed the words by itself: where it said it would, or else where the word being put together stands. */
  private edit(was: string, now: string): Edit | undefined {
    for (const [from, to] of [...(this.aim ? [this.aim] : []), [this.start, was.length - this.behind]]) {
      const e = { at: from, gone: to - from, put: now.length - was.length + to - from };
      if (fits(was, now, e)) return narrowed(was, now, e);
    }
    return undefined;
  }
  private ended(): void {
    if (!this.composing) return;
    this.composing = false;
    const now = readWords(this.el), end = now.length - this.behind;
    const fresh = Object.keys(this.next).length && end > this.start && now !== this.before ? { range: [this.start, end] as [number, number], format: this.next } : undefined;
    if (fresh || now !== this.text()) this.o.write(now, this.edit(this.text(), now), fresh);
    this.aim = undefined;
    if (fresh) this.next = {};
    this.from = this.to = Math.max(0, end);
    this.draw();
    this.o.looked();
    for (const run of this.waiting.splice(0)) run();
  }
  /** Takes in a word still being put together, without disturbing it. */
  settle(): void { if (this.composing) this.tell(); }
  written(run: () => void): void { if (this.composing) this.waiting.push(run); else run(); }

  private beforeInput(e: InputEvent): void {
    // Words of an input method are the browser's until they are whole. What cannot be stopped is read afterwards.
    const target = e.getTargetRanges?.()[0], meant: [number, number] | undefined = target && this.el.contains(target.startContainer) && this.el.contains(target.endContainer)
      ? [offsetAt(this.el, target.startContainer, target.startOffset), offsetAt(this.el, target.endContainer, target.endOffset)] : undefined;
    if (this.composing || e.isComposing || e.inputType === 'insertCompositionText') { this.aim = meant; return; }
    e.preventDefault();
    let [from, to] = this.range();
    const text = this.text();
    const t = e.inputType, back = /Backward$/.test(t);
    if (t === 'insertText' || t === 'insertReplacementText' || t === 'insertFromPaste' || t === 'insertFromDrop' || t === 'insertFromYank') {
      if (t === 'insertReplacementText') [from, to] = meant ?? [to, to];
      const data = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
      if (data || from !== to) this.put(data, from, to, t === 'insertReplacementText');
    } else if (t === 'insertParagraph') this.put('\n', from, to);
    else if (t === 'insertLineBreak') this.put('\v', from, to);
    else if (t.startsWith('delete')) {
      if (from === to && t !== 'deleteByCut' && t !== 'deleteByDrag') {
        const at = reach(text, from, back, /Word/.test(t) ? 'word' : /Line/.test(t) ? 'line' : 'letter');
        if (back) from = at; else to = at;
      }
      if (from !== to) this.put('', from, to);
    } else if (t === 'historyUndo') this.o.undo();
    else if (t === 'historyRedo') this.o.redo();
    else if (t === 'formatBold' || t === 'formatItalic' || t === 'formatUnderline') this.o.format(t.slice(6).toLowerCase() as 'bold');
  }
  private copy(e: ClipboardEvent): boolean {
    const [from, to] = this.range();
    if (from === to || !e.clipboardData) return false;
    e.preventDefault(); e.stopPropagation();
    e.clipboardData.setData('text/plain', this.text().slice(from, to).replace(/\v/g, '\n'));
    return true;
  }
  private key(e: KeyboardEvent): void {
    // Keys belong to the input method while a word is being put together.
    if (this.composing || e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), take = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { take(); this.o.leave('chosen'); }
    else if (e.key === 'Tab' && !c && !e.altKey) {
      if (this.o.cell(e.shiftKey ? -1 : 1) || this.o.level(e.shiftKey ? -1 : 1, this.range())) take();
      else if (!e.shiftKey) { take(); this.put('\t', ...this.range()); }
      else { take(); this.o.leave('before'); }
    } else if (c && !e.altKey && k === 'z' && !e.shiftKey) { take(); this.o.undo(); }
    else if (c && !e.altKey && (k === 'y' || (k === 'z' && e.shiftKey))) { take(); this.o.redo(); }
    else if (c && !e.altKey && !e.shiftKey && (k === 'b' || k === 'i' || k === 'u')) { take(); this.o.format(({ b: 'bold', i: 'italic', u: 'underline' } as const)[k]); }
    else if (c && !e.altKey && k === 'a') { take(); this.select(0, readWords(this.el).length); }
  }
}
