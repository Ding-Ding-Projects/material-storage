import { comparison } from './compare';
// The window of the editor: title and save state, tools, the page, what stands beside it, and the boards for opening,
// failing and being out of reach. It knows nothing of the kind of file: that is the engine's.
import { nothing, render, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, toggle } from '../c';
import { tp } from '../i18n';
import { contextMenu, dialog, formatTime, MenuItem, confirm, promptText, toast } from '../ui';
import { openModal, Modal } from '../modal';
import { regexBuilder } from '../regex/search-box';
import { patternError } from '../regex/engine';
import type { WorkerFactory } from '../regex/runner';
import { counted, Finder, Match, newFinder, sameCapitals, search } from './find';
import { bytes as size } from '../kit/format';
import { call, Full } from '../files/client';
import { act, me } from '../files/state';
import { download, downloadAs, share } from '../files/actions';
import { askName } from '../files/dialogs';
import { saved as saveOut } from '../files/save';
import { iconFor, toneFor } from '../files/kinds';
import { view as look } from '../files/viewer';
import { openPicker } from '../personal/picker';
import { isSheet, isSlides, type DocAction, type Editing, type Spot, type Kept, type Task } from './engine';
import type { Session, Version } from './session';
import { autosave, setAutosave } from './autosave';

type Panel = '' | 'history' | 'saved' | 'kept' | 'outline';
const dark = (): boolean => { const c = document.documentElement.style.colorScheme; return c === 'dark' || (c !== 'light' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches); };
const below = (px: number): boolean => typeof matchMedia === 'function' && matchMedia(`(max-width: ${px}px)`).matches;
export const narrow = (): boolean => below(700);
/** Keys that work on the page and have no button of their own. */
const moreKeys = (): [string, string][] => [['Ctrl+Z', tp('Undo', '復原')], ['Ctrl+Y, Ctrl+Shift+Z', tp('Redo', '重做')], ['Ctrl+V', tp('Paste', '貼上')], ['Enter', tp('In Find: the next match', '喺搵字框：下一個')], ['Shift+Enter', tp('In Find: the match before', '喺搵字框：上一個')], ['Esc', tp('Close Find or the tool sheet', '閂搵字框或者工具版')], ['Tab, Shift+Tab', tp('Next cell of a table, list item in or out', '表格下一格，清單項目入或者出')], ['Esc, Tab', tp('Leave the words of the page', '離開版面嘅字')], ['← →', tp('Move along the toolbar', '喺工具列左右移')]];

export class View {
  el: HTMLDivElement;
  task = 'write'; panel: Panel = ''; zoom = 100; outline = true; white: boolean | undefined;
  /** Only the page: the outline, the side panel and the foot are put away. */
  only = false;
  finder?: Finder;
  private matches: Match[] = []; private at = 0; private more = false; private findError = ''; private building = false;
  private wanted = ''; private found = ''; private finding?: Editing; private seq = 0; private reveal = true; private resume?: { id: number; offset: number };
  /** Set by tests, where there are no background workers. */
  worker?: WorkerFactory;
  private sheet?: Modal; private paper?: HTMLElement; private folder?: { id: string; name: string };
  private comparisons = new WeakMap<object, ReturnType<typeof comparison>>();
  versions?: Version[]; private asked = -1; private lastGood?: Version; private sought = false;
  private facts?: { at: number; looked?: number; said: string; facts: string[]; outline: Spot[]; kept: Kept[] };
  private frame = 0;

  constructor(public session: Session, el = document.createElement('div')) {
    this.el = el;
    this.el.className = 'dx-host';
    this.el.addEventListener('keydown', (e) => this.keys(e));
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.fit()).observe(this.el);
    // A button pressed with the mouse leaves the caret, or the field being typed in, where it is.
    this.el.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button, md-icon-button, md-text-button, md-filled-tonal-button')) e.preventDefault(); });
  }

  /** Draws once for any number of changes in one turn. */
  redraw(): void { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }
  draw(): void { render(this.template(), this.el); this.rove(); this.fit(); }
  /** With no room for the name beside the tasks and the buttons, the head takes a second row. Two languages need it sooner. */
  private fit(): void {
    const page = this.el.querySelector<HTMLElement>('.dx'), head = page?.querySelector<HTMLElement>('.dx-head'), width = head?.clientWidth ?? 0;
    if (!page || !head || !width) return;
    const taken = [...head.children].reduce((n, c) => n + (c.matches('.dx-name, .dx-gap') ? 0 : (c as HTMLElement).offsetWidth + 6), 0);
    page.toggleAttribute('data-tight', width <= 872 || width - taken < 250);
  }

  keys(e: KeyboardEvent): void {
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), s = this.session;
    const take = () => { e.preventDefault(); e.stopPropagation(); };
    if (s.phase === 'ready' && !s.peek && !e.defaultPrevented && s.doc?.place?.key(e)) take();
    else if (e.key === 'Escape' && this.finder) { take(); this.closeFind(); }
    else if (c && !e.altKey && !e.shiftKey && (k === 'f' || k === 'h') && s.phase === 'ready') { take(); this.openFind(); }
    else if (c && !e.altKey && !e.shiftKey && k === 'p' && s.phase === 'ready') { take(); this.print(); }
    else if (c && !e.altKey && k === '/' && s.phase === 'ready') { take(); void this.shortcuts(); }
    else if (c && !e.altKey && k === 's') { take(); void s.save(); }
    else if (c && !e.altKey && k === 'k' && s.doc && !s.peek) { const link = s.doc.actions().find((a) => a.id === 'link'); if (link) { take(); this.act(link, e); } }
  }

  // ---- One list of actions: toolbar, menus, phone tiles and command search all read it ----
  fileActions(): DocAction[] {
    const s = this.session, ready = s.phase === 'ready' && !!s.doc;
    if (!ready) return [];
    const a = (id: string, icon: string, label: string, run: () => void, more: Partial<DocAction> = {}): DocAction => ({ id, task: 'file', group: 'file', icon, label, run, ...more });
    const h = s.doc!.history(), behind = s.peek ? tp('Not while an earlier version is shown.', '睇緊舊版本嘅時候唔得。') : undefined;
    return [
      ...(s.readOnly ? [a('edit', 'edit', tp('Edit it', '改佢'), () => void s.load(false))] : [
        a('save', 'save', tp('Save now', '即刻儲存'), () => void s.save(), { shortcut: 'Ctrl+S', off: s.dirty ? undefined : tp('Everything is saved.', '全部儲存好。') }),
        a('undo', 'undo', tp('Undo', '復原'), () => s.doc!.undo(), { shortcut: 'Ctrl+Z', off: behind ?? (h.undo ? undefined : tp('Nothing to undo.', '冇嘢可以復原。')) }),
        a('redo', 'redo', tp('Redo', '重做'), () => s.doc!.redo(), { shortcut: 'Ctrl+Y', off: behind ?? (h.redo ? undefined : tp('Nothing to redo.', '冇嘢可以重做。')) }),
      ]),
      a('history', 'history', tp('Version history', '版本紀錄'), () => this.open('history'), { on: this.panel === 'history' }),
      a('saved', 'lock', tp('How it is saved', '點樣儲存'), () => this.open('saved'), { on: this.panel === 'saved' }),
      a('share', 'link', tp('Share a locked link', '分享上咗鎖嘅連結'), () => void this.withFile((x) => share([x]))),
      a('download', 'download', tp('Download', '下載'), () => void this.withFile((x) => download([x]))),
      a('download-as', 'swap_horiz', tp('Download as…', '下載做…'), () => void this.withFile((x) => downloadAs([x]))),
      a('rename', 'edit_square', tp('Rename', '改名'), () => void this.rename()),
    ];
  }
  /** What looks at the document without changing it. */
  viewActions(): DocAction[] {
    const s = this.session;
    if (s.phase !== 'ready' || !s.doc) return [];
    const a = (id: string, group: string, icon: string, label: string, run: () => void, more: Partial<DocAction> = {}): DocAction => ({ id, task: 'view', group, icon, label, run, named: true, ...more });
    const side = below(1100), white = this.white ?? s.doc.coloured, page = !s.doc.desk && !s.doc.place, { least, most } = this.reach();
    return [
      a('find', 'find', 'search', s.readOnly || s.peek ? tp('Find', '搵字') : tp('Find and replace', '搵字同取代'), () => (this.finder ? this.closeFind() : this.openFind()), { shortcut: 'Ctrl+F', on: !!this.finder }),
      ...(!page ? [] : [a('outline', 'show', 'toc', tp('Outline', '大綱'), () => { if (side) this.open('outline'); else { this.outline = !this.outline; this.draw(); } }, { on: side ? this.panel === 'outline' : this.outline && !this.only })]),
      ...(!page || this.small ? [] : [a('only', 'show', 'center_focus_strong', tp('Only the page', '淨係睇版面'), () => { this.only = !this.only; if (this.only && this.panel) this.open(this.panel); else this.draw(); }, { on: this.only })]),
      ...(page && dark() ? [a('white', 'show', 'light_mode', tp('White paper', '白紙'), () => { this.white = !white; this.draw(); }, { on: white })] : []),
      a('zoom-out', 'zoom', 'zoom_out', tp('Zoom out', '縮細'), () => this.zoomBy(-10), { off: this.zoom <= least ? tp('This is the smallest.', '已經最細。') : undefined }),
      a('zoom-in', 'zoom', 'zoom_in', tp('Zoom in', '放大'), () => this.zoomBy(10), { off: this.zoom >= most ? tp('This is the largest.', '已經最大。') : undefined }),
      a('print', 'paper', 'print', tp('Print', '列印'), () => this.print(), { shortcut: 'Ctrl+P' }),
      ...(s.doc.desk ? [] : [a('count', 'paper', 'numbers', tp('Count words', '數字數'), () => void this.count())]),
      a('keys', 'paper', 'keyboard', tp('Keyboard shortcuts', '鍵盤快捷鍵'), () => void this.shortcuts(), { shortcut: 'Ctrl+/' }),
    ];
  }
  actions(): DocAction[] { return [...this.fileActions(), ...this.viewActions(), ...(this.session.phase === 'ready' && !this.session.peek ? this.session.doc?.actions() ?? [] : [])]; }
  private tasks(): Task[] {
    const s = this.session;
    return s.phase !== 'ready' || !s.doc ? [] : [...(s.peek ? [] : s.doc.tasks()), { id: 'view', label: tp('View', '檢視'), icon: 'visibility' }];
  }
  /** How far the page can be made smaller and larger. */
  private reach(): { least: number; most: number } { return this.session.doc?.desk?.zoom ?? { least: 50, most: 200 }; }
  private zoomBy(by: number): void { const { least, most } = this.reach(); this.zoom = Math.max(least, Math.min(most, this.zoom + by)); for (const d of [this.session.doc, this.session.peek?.doc]) { d?.desk?.zoom.set(this.zoom); d?.place?.zoom(this.zoom); } this.draw(); }

  private async count(): Promise<void> {
    const doc = this.session.peek?.doc ?? this.session.doc!;
    await dialog(tp('Count words', '數字數'), html`<dl class="dx-facts">${doc.count().map(([label, n]) => html`<dt>${label}</dt><dd>${n.toLocaleString('en-CA')}</dd>`)}</dl><p class="muted">${doc.place?.countNote ?? tp('Text boxes, notes and other kept parts are not counted.', '文字方塊、註腳同其他保留部分唔計。')}</p>`, [{ label: tp('OK', '好'), value: 'ok', primary: true }]);
  }
  private async shortcuts(): Promise<void> {
    const keys = new Map<string, string>(this.actions().filter((a) => a.shortcut).map((a) => [a.shortcut!, a.label]));
    const own = this.session.doc?.place, known = this.session.doc?.desk?.keys() ?? moreKeys();
    // A key may do one thing on the slide and another in its words, so these are a list and not a map.
    const rest = [...(own ? known.filter(([key]) => !/Tab|^Esc/.test(key)) : known).filter(([key]) => !keys.has(key)), ...(own?.keys() ?? [])];
    await dialog(tp('Keyboard shortcuts', '鍵盤快捷鍵'), html`<dl class="dx-facts">${[...keys, ...rest].map(([key, label]) => html`<dt>${label}</dt><dd><kbd>${key}</kbd></dd>`)}</dl>`, [{ label: tp('OK', '好'), value: 'ok', primary: true }]);
  }

  // ---- Paper ----
  /** Puts a copy of the pages where only the printer looks. Also used when the browser's own print command is used. */
  preparePrint(): void {
    const doc = this.session.peek?.doc ?? this.session.doc;
    if (this.paper || this.session.phase !== 'ready' || !doc) return;
    const box = (this.paper = document.createElement('div'));
    box.className = 'dx-print'; box.setAttribute('aria-hidden', 'true');
    box.append(doc.printable());
    document.body.append(box); document.body.classList.add('dx-printing');
    addEventListener('afterprint', () => this.clearPrint(), { once: true });
  }
  /** The white round the words is the page too: the caret goes to the nearest line. */
  private margin(e: MouseEvent): void {
    const s = this.session, on = e.target as Element, box = e.currentTarget as HTMLElement, edge = box.getBoundingClientRect();
    // Not the scroll bar at the edge, and not a page that is only looked at.
    if (e.button || e.shiftKey || s.peek || on.closest('.doc-text') || e.clientX > edge.left + box.clientWidth || e.clientY > edge.top + box.clientHeight) return;
    s.doc?.near?.(e.clientX, e.clientY);
  }
  private clearPrint(): void { this.paper?.remove(); this.paper = undefined; document.body.classList.remove('dx-printing'); }
  private print(): void { this.preparePrint(); window.print(); }

  // ---- Find and replace ----
  openFind(): void {
    // Called up again, the page stays where it is: what was found is shown anew by another search or a step.
    this.finder ??= newFinder();
    this.draw();
    const input = this.el.querySelector<HTMLInputElement>('.dx-find input');
    input?.focus(); input?.select();
  }
  closeFind(): void {
    const doc = this.finding, page = this.session.peek?.doc ?? this.session.doc;
    // The page was brought to the match, so writing goes on behind it. With none found, or when the person has gone
    // elsewhere in the page since, it goes on where they are.
    const hit = doc === page && this.found === this.wanted ? this.matches[this.at] : undefined;
    this.finder = undefined; this.matches = []; this.wanted = this.found = ''; this.finding = undefined; this.building = false; this.seq++;
    doc?.find.mark([], -1);
    this.draw();
    this.roomFor(0);
    page?.find.leave(hit);
  }
  /** The box floats over the page. A place found behind it, or out of sight in a long paragraph, is moved clear of it. */
  private uncover(): void {
    const box = this.el.querySelector('.dx-find')?.getBoundingClientRect(), scroll = this.el.querySelector('.dx-scroll'), hit = this.finding?.find.where();
    if (!box || !scroll || !hit?.height) return;
    const seen = scroll.getBoundingClientRect(), gap = 12, beside = hit.right <= box.left || hit.left >= box.right;
    const top = (beside ? seen.top : Math.max(seen.top, box.bottom)) + gap, foot = seen.bottom - gap;
    if (top >= foot || (hit.top >= top && hit.bottom <= foot)) return;
    // Where there is less room than the place needs, its beginning is what is seen.
    const to = scroll.scrollTop + (hit.top < top || foot - top < hit.height ? hit.top - top : hit.bottom - foot);
    // At the start of the page there is nothing left to scroll, so room is made above it until Find is closed.
    if (to < 0) this.roomFor(this.room - to);
    scroll.scrollTop = Math.max(0, to);
  }
  private room = 0;
  private roomFor(px: number): void {
    const scroll = this.el.querySelector<HTMLElement>('.dx-scroll'), by = Math.ceil(px) - this.room;
    if (!scroll || !by) return;
    const top = scroll.scrollTop;
    this.room += by;
    scroll.style.setProperty('--dx-room', `${this.room}px`);
    // The words stay where they are on the screen.
    scroll.scrollTop = Math.max(0, top + by);
  }
  /** Searches again whenever what is looked for, or what is looked through, has changed. */
  private look(doc: Editing): void {
    const f = this.finder;
    if (!f) return;
    const key = JSON.stringify([f.query.text, f.query.regex, f.query.flags, f.put, f.whole, this.session.edits, this.session.peek?.version.id]);
    if (key === this.wanted && doc === this.finding) return;
    this.wanted = key; this.finding = doc;
    const seq = ++this.seq;
    queueMicrotask(() => void this.searchNow(doc, f, key, seq));
  }
  private async searchNow(doc: Editing, f: Finder, key: string, seq: number): Promise<void> {
    const invalid = f.query.regex && f.query.text ? patternError(f.query.text, f.query.flags) : undefined;
    const answer = invalid ? { hits: [], more: false, error: invalid } : await search(doc.find.pieces(), f, this.worker);
    if (seq !== this.seq) return;
    this.matches = answer.hits; this.more = answer.more; this.findError = answer.error ?? ''; this.found = key;
    if (this.resume) {
      // After one replacement, the next match is the first one behind what was put in.
      const order = doc.find.pieces().map((p) => p.id), here = order.indexOf(this.resume.id), from = this.resume.offset;
      const next = this.matches.findIndex((m) => order.indexOf(m.id) > here || (order.indexOf(m.id) === here && m.from >= from));
      this.at = Math.max(0, next); this.resume = undefined; this.reveal = true;
    }
    if (this.at >= this.matches.length) this.at = 0;
    const reveal = this.reveal;
    doc.find.mark(this.matches, this.at, reveal);
    this.reveal = false;
    this.draw();
    if (reveal) this.uncover();
  }
  private step(by: number): void {
    const n = this.matches.length;
    if (!n || this.found !== this.wanted) return;
    this.at = (this.at + by + n) % n;
    this.finding?.find.mark(this.matches, this.at, true);
    this.draw();
    this.uncover();
  }
  private replace(all: boolean): void {
    const doc = this.session.doc, f = this.finder;
    // Only on the places found in the words as they are now.
    if (!doc || !f || this.session.readOnly || this.session.peek || !this.matches.length || this.found !== this.wanted) return;
    const edits = all ? this.matches : [this.matches[this.at]], more = this.more;
    if (!all) this.resume = { id: edits[0].id, offset: edits[0].from + edits[0].text.length };
    const n = doc.find.replace(edits) ?? edits.length;
    this.reveal = true;
    if (all && n) toast(more ? tp(`${n} replaced. There are more: press All again.`, `換咗 ${n} 個。仲有，再撳「全部」。`) : tp(n === 1 ? '1 replaced' : `${n} replaced`, `換咗 ${n} 個`));
    this.draw();
  }
  private findBox(): unknown {
    const f = this.finder, s = this.session;
    if (!f) return nothing;
    const q = f.query, canReplace = !s.readOnly && !s.peek, changed = () => { this.at = 0; this.reveal = true; this.draw(); };
    const error = this.findError, n = this.matches.length, busy = this.found !== this.wanted, small = this.small;
    const tally = html`<span class="dx-count" role="status">${!q.text || error ? '' : busy ? '…' : counted(this.at, n, this.more)}</span>
        <button type="button" class="dx-rx" aria-pressed=${String(q.regex)} aria-label=${tp('Use a regular expression', '用正則表達式')} title=${tp('Use a regular expression', '用正則表達式')} @click=${() => { q.regex = !q.regex; this.building = false; changed(); }}>.*</button>`;
    const button = (id: string, i: string, label: string, run: () => void, off = false) => html`<button type="button" class="dx-i" data-find=${id} aria-label=${label} title=${label} aria-disabled=${off ? 'true' : nothing} @click=${run}>${plain() ? label : icon(i)}</button>`;
    const chip = (label: string, on: boolean, run: () => void) => html`<button type="button" class="dx-i named ${on ? 'on' : ''}" aria-pressed=${String(on)} @click=${run}><span>${label}</span></button>`;
    return html`<div class="dx-find" role="search" aria-label=${canReplace ? tp('Find and replace', '搵字同取代') : tp('Find', '搵字')}>
      <div class="dx-findrow"><label class="dx-in">${plain() || small ? nothing : icon('search')}<input type="text" autocomplete="off" spellcheck="false" data-no-draft aria-label=${tp('Find', '搵')} placeholder=${tp('Find', '搵')} aria-invalid=${String(!!error)} .value=${q.text} @input=${(e: Event) => { q.text = (e.target as HTMLInputElement).value; changed(); }} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); } }}>
        ${small ? nothing : tally}</label>
        ${q.regex ? button('builder', 'build', tp('Build a regular expression', '整正則表達式'), () => { this.building = !this.building; this.draw(); this.uncover(); }) : nothing}
        ${button('before', 'keyboard_arrow_up', tp('Previous match', '上一個'), () => this.step(-1), !n)}${button('next', 'keyboard_arrow_down', tp('Next match', '下一個'), () => this.step(1), !n)}${button('close', 'close', tp('Close find', '閂搵字'), () => this.closeFind())}</div>
      ${!canReplace ? nothing : html`<div class="dx-findrow"><label class="dx-in">${plain() || small ? nothing : icon('find_replace')}<input type="text" autocomplete="off" spellcheck="false" data-no-draft aria-label=${tp('Put in its place', '換做')} placeholder=${tp('Put in its place', '換做')} .value=${f.put} @input=${(e: Event) => { f.put = (e.target as HTMLInputElement).value; this.draw(); }} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); this.replace(false); } }}></label>
        <button type="button" class="dx-i named" data-find="one" aria-disabled=${n && !busy ? nothing : 'true'} @click=${() => this.replace(false)}><span>${tp('Replace', '取代')}</span></button><button type="button" class="dx-i named" data-find="all" aria-label=${tp('Replace all', '全部取代')} aria-disabled=${n && !busy ? nothing : 'true'} @click=${() => this.replace(true)}><span>${tp('All', '全部')}</span></button></div>`}
      <div class="dx-findrow">${small ? tally : nothing}${chip(tp('Same capitals', '大細楷要一樣'), sameCapitals(f), () => { q.flags = sameCapitals(f) ? `i${q.flags}` : q.flags.replace('i', ''); changed(); })}${chip(tp('Whole words', '成個字'), f.whole, () => { f.whole = !f.whole; changed(); })}</div>
      ${error ? html`<p class="regex-error" role="alert">${error}</p>` : nothing}
      ${q.regex && this.building ? regexBuilder(q, changed, () => this.draw()) : nothing}
    </div>`;
  }

  /** Puts away everything that stands outside this window. */
  dispose(): void { this.session.doc?.place?.rest(); this.sheet?.close(); this.clearPrint(); this.finding?.find.mark([], -1); this.finder = undefined; this.roomFor(0); this.seq++; }

  /** For a command that reads the file from the storage: it must hold what is on screen first. */
  private async withFile(f: (x: Full) => unknown): Promise<void> {
    const s = this.session;
    if (!(await s.save())) { toast(tp('It could not be saved first, so the file in the storage is not up to date.', '儲存唔到，所以儲存裏面嗰份唔係最新。'), { tone: 'error' }); return; }
    const item = await act<Full>('item', { id: s.id }); if (item?.id) await f(item);
  }
  private async rename(): Promise<void> {
    const s = this.session, typed = await askName(tp('Rename', '改名'), s.name, true);
    if (!typed || typed === s.name) return;
    const end = /\.[^.]+$/.exec(s.name)?.[0] ?? '', name = typed.toLowerCase().endsWith(end.toLowerCase()) ? typed : typed + end;
    if (await act('rename', { id: s.id, name })) { s.name = name; this.draw(); }
  }

  open(panel: Panel): void { this.panel = this.panel === panel ? '' : panel; if (this.panel) this.only = false; if (this.panel !== 'history') this.session.back(); this.asked = -1; this.draw(); }

  private act(a: DocAction, e: Event): void {
    // Why it cannot be used is said, not only shown on hover.
    if (a.off) { toast(a.off, { tone: 'info' }); return; }
    if (!a.choices) { a.run(); this.redraw(); return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, this.picks(a, e.currentTarget as Element));
  }
  /** What an action offers to pick from. For a colour that is any colour at all, not only the ones with a name. */
  private picks(a: DocAction, anchor: Element | null = null): MenuItem[] {
    // Words name a colour without its sign, cells with it, and each gets it back the way it gives it.
    const own = a.value && !a.choices!.some(([v]) => v === a.value), any = ['colour', 'marker', 'fill'].includes(a.id), sign = a.choices!.some(([v]) => v.startsWith('#')) ? '#' : '', now = a.value?.replace(/^#/, '');
    return [...a.choices!.map(([v, label]): MenuItem => ({ label, icon: v === a.value ? 'check' : 'more_horiz', run: () => { a.run(v); this.redraw(); } })),
      ...(any ? [{ label: own ? tp(`Any colour, now #${now}`, `任何顏色，而家係 #${now}`) : tp('Any colour…', '任何顏色…'), icon: own ? 'check' : 'palette', run: () => openPicker({ title: a.label, value: `#${now || (a.id === 'colour' ? '2155CD' : 'FFFF00')}`, anchor, confirm: tp('Use this colour', '用呢隻色'), onPick: (hex) => { a.run(sign + hex.slice(1).toUpperCase()); this.redraw(); } }) }] : [])];
  }
  private menu(x: number, y: number, actions: DocAction[]): void {
    const groups: Record<string, [string, string]> = { show: [tp('View', '檢視'), 'visibility'], zoom: [tp('View', '檢視'), 'visibility'], look: [tp('Look', '外觀'), 'format_bold'], colour: [tp('Look', '外觀'), 'format_bold'], align: [tp('Align', '對齊'), 'format_align_left'], lists: [tp('Lists', '清單'), 'format_list_bulleted'], things: [tp('Insert', '插入'), 'add'], file: [tp('This file', '呢個檔案'), 'description'], ...this.session.doc?.desk?.menu().names, ...this.session.doc?.place?.groups };
    // An action with a list to pick from is a group of its own.
    contextMenu(x, y, actions.flatMap((a): MenuItem[] => (a.choices
      ? this.picks(a).map((x) => ({ ...x, disabled: a.off, group: a.label, groupIcon: a.icon }))
      : [{ label: a.label, icon: a.icon, shortcut: a.shortcut, disabled: a.off, group: groups[a.group]?.[0], groupIcon: groups[a.group]?.[1], run: () => { a.run(); this.redraw(); } }])));
  }

  private button(a: DocAction, big = false): TemplateResult {
    const value = a.choices && a.named ? a.choices.find(([v]) => v === a.value)?.[1] : undefined;
    const text = value && a.value ? value : a.label, title = a.off ?? (a.shortcut ? `${a.label} (${a.shortcut})` : a.label);
    const chosen = a.choices && a.value !== undefined ? a.choices.find(([v]) => v === a.value)?.[1] : undefined;
    return html`<button type="button" class="dx-i ${a.on ? 'on' : ''} ${a.named ? 'named' : ''} ${big ? 'big' : ''}" data-action=${a.id} aria-label=${chosen ? `${a.label}: ${chosen}` : a.label} title=${title} aria-pressed=${a.on === undefined ? nothing : String(a.on)} aria-haspopup=${a.choices ? 'menu' : nothing} aria-disabled=${a.off ? 'true' : nothing}
      @mousedown=${(e: Event) => e.preventDefault()} @click=${(e: Event) => this.act(a, e)}>${plain() ? html`<span>${text}</span>` : html`${icon(a.icon)}${big || a.named ? html`<span>${text}</span>` : nothing}`}${a.id === 'colour' || a.id === 'marker' || a.id === 'page-colour' ? html`<i class="dx-swatch" style=${a.value ? `background:#${a.value.replace(/^#/, '')}` : ''}></i>` : nothing}</button>`;
  }

  // ---- What the frame says about saving ----
  private trouble(): string {
    const s = this.session, sync = me().sync;
    if (s.saveError && s.dirty) return s.saveError;
    return !s.dirty && sync?.state === 'trouble' && (me().places?.length ?? 0) ? sync.errors[0]?.message ?? tp('A storage place could not be reached.', '有個儲存地方連唔到。') : '';
  }
  /** The longest of the words below. The header keeps room for it, so the page under it never moves when they change. */
  /** Slides stand beside their list, which needs more room than a page of text does. */
  private get small(): boolean { return narrow() || (isSlides(this.session.name) && below(900)); }
  /** With more in the header, the tasks go down to the tools in a wider window already. */
  private get low(): boolean { return below(this.session.doc?.place ? 1600 : 1100); }
  private roomy(): string {
    const wide = (s: string) => [...s].reduce((n, c) => n + (c > '\u2e80' ? 2 : 1), 0);
    return [tp('Saving', '儲存緊'), tp('Not saved', '未儲存到'), tp('Not saved yet', '未儲存'), tp('Not saved yet, safe copy kept', '未儲存，已留安全副本'), tp('Saved here, not in the storage yet', '儲存喺呢部機，未送到儲存地方'), tp('Saved and locked', '儲存好，上咗鎖')]
      .reduce((a, b) => (wide(b) > wide(a) ? b : a));
  }
  private state(): [string, string, string] {
    const s = this.session;
    if (s.readOnly) return ['visibility', 'off', tp('Reading only', '淨係睇')];
    if (s.saving) return ['sync', 'off', tp('Saving', '儲存緊')];
    if (s.dirty && s.saveError) return ['error', 'bad', tp('Not saved', '未儲存到')];
    if (s.dirty) return ['edit', 'off', s.exposed ? tp('Not saved yet', '未儲存') : tp('Not saved yet, safe copy kept', '未儲存，已留安全副本')];
    return this.trouble() ? ['cloud_off', 'off', tp('Saved here, not in the storage yet', '儲存喺呢部機，未送到儲存地方')] : ['lock', '', tp('Saved and locked', '儲存好，上咗鎖')];
  }

  private head(): TemplateResult {
    const s = this.session, all = this.fileActions(), pick = (...ids: string[]) => ids.map((id) => all.find((a) => a.id === id)).filter(Boolean) as DocAction[];
    const [i, kind, says] = s.phase === 'ready' ? this.state() : ['lock', '', s.phase === 'opening' ? tp('Opening', '開緊') : tp('Not opened', '冇打開')];
    const tasks = this.tasks(), view = this.viewActions();
    if (tasks.length && !tasks.some((t) => t.id === this.task)) this.task = tasks[0].id;
    const small = this.small, x = { kind: 'file', name: s.name };
    return html`<header class="dx-head">
      <a class="dx-i" href=${s.parent === 'root' ? '#/files' : `#/files/${s.parent}`} aria-label=${tp('Back to the files', '返去啲檔案')} title=${tp('Back to the files', '返去啲檔案')}>${plain() ? tp('Back', '返去') : icon('arrow_back')}</a>
      ${plain() || small ? nothing : html`<span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span>`}
      <div class="dx-name"><h1 data-user-text title=${s.name}>${s.name.replace(/\.[^.]+$/, '')}</h1>
        <div class="dx-under">${small || s.phase !== 'ready' ? nothing : html`<span class="dx-folder" data-user-text>${this.folderName()}</span>`}<button type="button" class="dx-save ${kind}" aria-live="polite" @click=${() => s.phase === 'ready' && this.open('saved')}>${plain() ? nothing : icon(i)}<span class="dx-says" data-room=${this.roomy()}><span>${says}</span></span></button></div></div>
      ${small || !tasks.length || this.low ? nothing : this.taskBar(tasks)}
      <span class="dx-gap"></span>
      ${pick('edit', 'undo', ...(small ? [] : ['redo', 'save'])).map((a) => this.button(a))}
      ${view.filter((a) => a.id === 'find').map((a) => this.button({ ...a, named: false }))}
      ${pick('history').map((a) => this.button(a))}
      ${s.peek || s.phase !== 'ready' ? nothing : (s.doc?.place?.lead() ?? []).slice(small ? -1 : 0).map((a, i, all) => html`<span class=${i === all.length - 1 ? 'dx-main-act' : 'dx-lead'}>${this.button(below(1300) ? { ...a, named: false } : a)}</span>`)}
      ${small || below(1100) ? nothing : pick('share').map((a) => this.button({ ...a, id: 'share', label: tp('Share', '分享'), named: !below(1600) }))}
      ${all.length && !small ? html`<button type="button" class="dx-i" aria-haspopup="menu" aria-label=${tp('This file', '呢個檔案')} title=${tp('This file', '呢個檔案')} @click=${(e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); this.menu(r.left, r.bottom + 4, [...this.fileActions(), ...view]); }}>${plain() ? tp('This file', '呢個檔案') : icon('more_vert')}</button>` : nothing}
    </header>`;
  }
  private folderName(): string {
    const id = this.session.parent;
    if (id === 'root') return tp('My files', '我的檔案');
    if (this.folder?.id !== id) {
      this.folder = { id, name: '' };
      void call<Full | null>('item', { id }).then((f) => { if (f && this.folder?.id === id) { this.folder.name = f.name; this.draw(); } }, () => {});
    }
    return this.folder.name;
  }
  private taskBar(tasks: { id: string; label: string; icon: string }[]): TemplateResult {
    return html`<nav class="dx-tasks" aria-label=${tp('Tasks', '工作')}>${tasks.map((t) => html`<button type="button" class="dx-task ${this.task === t.id ? 'on' : ''}" aria-pressed=${String(this.task === t.id)} @mousedown=${(e: Event) => e.preventDefault()} @click=${() => { this.task = t.id; this.draw(); }}><span>${t.label}</span></button>`)}</nav>`;
  }
  private tools(): TemplateResult[] {
    const mine = this.actions().filter((a) => a.task === this.task), groups = [...new Set(mine.map((a) => a.group))];
    return groups.map((g) => html`<div class="dx-group">${mine.filter((a) => a.group === g).map((a) => this.button(a))}</div>`);
  }
  /** One stop for the Tab key in the toolbar; the arrows move along it. */
  private rove(e?: KeyboardEvent): void {
    const bar = this.el.querySelector<HTMLElement>('.dx-tool');
    if (!bar) return;
    const all = [...bar.querySelectorAll<HTMLButtonElement>('button')];
    let at = all.findIndex((b) => b === (e ? e.target : undefined) || (!e && b.tabIndex === 0 && b.hasAttribute('data-stop')));
    if (e) {
      const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : undefined;
      if (to === undefined || at < 0) return;
      e.preventDefault();
      at = (to + all.length) % all.length;
    }
    all.forEach((b, i) => { b.tabIndex = i === Math.max(0, at) ? 0 : -1; b.toggleAttribute('data-stop', i === Math.max(0, at)); });
    if (e) all[at].focus();
  }

  // ---- Phone: the tools used most under the thumb, and every tool of every task in a sheet ----
  private dock(): TemplateResult {
    const all = this.actions(), quick = (this.session.doc?.desk?.quick ?? this.session.doc?.place?.quick ?? ['bold', 'italic', 'bullets', 'marker', 'find']).map((id) => all.find((a) => a.id === id)).filter(Boolean) as DocAction[];
    return html`<div class="dx-dock" role="toolbar" aria-label=${tp('Quick tools', '常用工具')}>${quick.map((a) => this.button({ ...a, named: false }))}<span class="dx-gap"></span><button type="button" class="dx-i named on" data-action="tools" aria-haspopup="dialog" @mousedown=${(e: Event) => e.preventDefault()} @click=${() => this.openTools()}>${plain() ? nothing : icon('apps')}<span>${tp('Tools', '工具')}</span></button></div>`;
  }
  openTools(): void {
    const label = tp('All tools', '所有工具');
    let task = this.task;
    this.sheet = openModal((m) => {
      const tasks = [...this.tasks(), { id: 'file', label: tp('File', '檔案工作'), icon: 'folder' }];
      if (!tasks.some((t) => t.id === task)) task = tasks[0].id;
      return html`<div class="dx-panel-head"><h2>${label}</h2>${iconBtn('close', tp('Close the tools', '閂工具'), () => m.close())}</div>
        <div class="dx-tasks" role="group" aria-label=${tp('Tasks', '工作')}>${tasks.map((t) => html`<button type="button" class="dx-task ${task === t.id ? 'on' : ''}" aria-pressed=${String(task === t.id)} @click=${() => { task = t.id; if (t.id !== 'file') this.task = t.id; m.redraw(); }}><span>${t.label}</span></button>`)}</div>
        <div class="dx-tiles">${this.actions().filter((a) => a.task === task).map((a) => html`<button type="button" class="dx-i big ${a.on ? 'on' : ''}" data-action=${a.id} aria-pressed=${a.on === undefined ? nothing : String(a.on)} aria-disabled=${a.off ? 'true' : nothing} @mousedown=${(e: Event) => e.preventDefault()} @click=${() => {
          if (a.off) { toast(a.off, { tone: 'info' }); return; }
          m.close();
          if (a.choices) contextMenu(12, innerHeight - 12, this.picks(a));
          else { a.run(); this.redraw(); }
        }}>${plain() ? nothing : icon(a.icon)}<span>${a.label}</span></button>`)}</div>`;
    }, { label, className: 'sheet dx-all', onClose: () => { this.sheet = undefined; } });
  }

  // ---- Banners: one line each for what the person should know ----
  private banner(tone: string, i: string, title: string, text: unknown, ...does: unknown[]): TemplateResult {
    return html`<div class="dx-ban ${tone}" role="status">${plain() ? nothing : icon(i)}<div><strong>${title}</strong>${text ? html`<span>${text}</span>` : nothing}</div><div class="row wrap">${does}</div></div>`;
  }
  private banners(kept: Kept[]): unknown[] {
    const s = this.session, out: unknown[] = [], trouble = this.trouble(), when = (at: number) => formatTime(at);
    if (s.keepError) out.push(this.banner('bad', 'error', tp('The safe copy could not be written', '安全副本寫唔到'), tp(`Keep this window open until it is saved. ${s.keepError}`, `儲存好之前唔好閂呢個視窗。${s.keepError}`), btn(tp('Save now', '即刻儲存'), () => void s.save(), { kind: 'tonal' }), btn(tp('Save a copy on this computer', '喺呢部機另存一份'), () => this.copyOut(), { kind: 'text' })));
    if (trouble) out.push(this.banner('warn', 'cloud_off', s.dirty ? tp('It could not be saved', '儲存唔到') : tp('No connection to the storage', '連唔到儲存地方'), tp(`Keep writing. Your changes are locked and kept on this computer. ${trouble}`, `照寫啦，你啲改動上咗鎖留喺呢部機。${trouble}`), btn(tp('Try again', '再試'), () => void (s.dirty ? s.save() : act('sync')), { kind: 'tonal' }), btn(tp('Save a copy on this computer', '喺呢部機另存一份'), () => this.copyOut(), { kind: 'text' })));
    if (s.bothKept) { const from = s.bothKept; out.push(this.banner('warn', 'call_split', tp('This file was changed elsewhere, so both are kept', '呢個檔案喺第二度改過，兩份都留低'), tp(`What you write is now in “${s.name}”. “${from.name}” was left as it is.`, `你寫嘅嘢而家喺「${s.name}」。「${from.name}」原封不動。`), html`<a class="dx-link" href=${`#/doc/${from.id}`}>${tp('Open the other one', '打開另一份')}</a>`, btn(tp('OK', '好'), () => { s.bothKept = undefined; this.draw(); }, { kind: 'text' }))); }
    if (s.recovered) out.push(this.banner('warn', 'restore_page', tp('Your unsaved changes are back', '你未儲存嘅改動返嚟咗'), s.recovered.older ? tp(`They were kept at ${when(s.recovered.at)}. The file has changed since, so saving makes a second file.`, `喺 ${when(s.recovered.at)} 留低。之後個檔案改過，所以儲存會另開一份。`) : tp(`They were kept at ${when(s.recovered.at)}.`, `喺 ${when(s.recovered.at)} 留低。`), btn(tp('Save now', '即刻儲存'), () => void s.save(), { kind: 'tonal' }), btn(tp('Discard them', '唔要'), async () => { if (await confirm(tp('Discard the unsaved changes?', '唔要啲未儲存嘅改動？'), tp('They cannot be brought back.', '之後攞唔返。'), tp('Discard them', '唔要'))) await s.discard(); }, { kind: 'text' })));
    else if (s.elsewhere && !s.bothKept) out.push(this.banner('warn', 'sync_problem', tp('This file was changed elsewhere', '呢個檔案喺第二度改過'), s.dirty ? tp('Saving keeps both: yours goes into a second file.', '儲存會兩份都留：你嗰份另開檔案。') : nothing, s.dirty ? nothing : btn(tp('Show the newer one', '睇新嗰份'), () => void s.reload(), { kind: 'tonal' })));
    if (s.peek) out.push(this.banner('', 'history', tp('You are looking at an earlier version', '你睇緊舊版本'), `${when(s.peek.version.at)}${s.peek.version.device ? `, ${s.peek.version.device}` : ''}`, s.peek.version.now ? nothing : btn(tp('Bring this version back', '攞返呢個版本'), () => void this.bring(s.peek!.version.id, s.peek!.version.file), { kind: 'tonal' }), btn(tp('Back to now', '返去而家'), () => { s.back(); }, { kind: 'text' })));
    if (s.broughtBack) { const was = s.broughtBack; out.push(this.banner('good', 'check_circle', tp('This version is back', '呢個版本返咗嚟'), tp('The one before is kept in the history.', '之前嗰個喺紀錄度。'), btn(tp('Undo', '復原'), () => void this.bring(was), { kind: 'tonal' }))); }
    if (kept.length && !s.peek) { const n = kept.reduce((sum, k) => sum + k.count, 0); out.push(this.banner('', 'inventory_2', tp(n === 1 ? '1 part of this file cannot be edited here' : `${n} parts of this file cannot be edited here`, `呢個檔案有 ${n} 個部分喺呢度改唔到`), tp('They are kept and written back unchanged. Everything else can be edited.', '會原封寫返入去，其他嘢照改。'), btn(tp('Show them', '睇下'), () => this.open('kept'), { kind: 'text' }))); }
    return out;
  }
  private async bring(version: string, file?: string): Promise<void> {
    try { if (!(await this.session.bringBack(version, file))) toast(tp('Save what you wrote first.', '先儲存你寫嘅嘢。'), { tone: 'error' }); this.asked = -1; this.draw(); }
    catch (e) { toast((e as Error).message, { tone: 'error' }); }
  }
  private copyOut(): void {
    const s = this.session; if (!s.doc) return;
    void saveOut({ name: s.name, blob: new Blob([s.doc.bytes().slice()]) });
    toast(tp('A copy outside the storage is not locked.', '儲存以外嗰份冇上鎖。'), { timeout: 9000 });
  }

  // ---- Beside the page ----
  private beside(kept: Kept[], outline: Spot[] = []): unknown {
    const s = this.session, own = this.panel || s.phase !== 'ready' ? undefined : (s.peek?.doc ?? s.doc)?.desk?.side();
    if (own) return html`<aside class="dx-side" aria-label=${own.label}><div class="dx-panel-head"><h2>${own.label}</h2>${iconBtn('close', tp('Close', '閂'), () => { own.close(); this.draw(); })}</div>${own.body}</aside>`;
    if (!this.panel || s.phase !== 'ready') return nothing;
    const head = (title: string) => html`<div class="dx-panel-head"><h2>${title}</h2>${iconBtn('close', tp('Close', '閂'), () => this.open(this.panel))}</div>`;
    if (this.panel === 'outline') return html`<aside class="dx-side" aria-label=${tp('Outline', '大綱')}>${head(tp('Outline', '大綱'))}
      <ul class="dx-list">${outline.map((o) => html`<li><button type="button" data-user-text @click=${() => { this.open('outline'); o.show(); }}>${o.text}</button></li>`)}</ul>
      ${outline.length ? nothing : html`<p class="muted">${tp('Headings show here.', '標題會喺呢度出現。')}</p>`}</aside>`;
    if (this.panel === 'kept') return html`<aside class="dx-side" aria-label=${tp('Parts kept as they are', '原封保留嘅部分')}>${head(tp('Parts kept as they are', '原封保留嘅部分'))}
      <ul class="dx-list">${kept.map((k) => html`<li><button type="button" @click=${() => k.show()}><strong>${k.label}</strong><small>${k.count > 1 ? `× ${k.count}` : k.text}</small></button></li>`)}</ul>
      ${s.doc!.notes.map((n) => html`<p class="muted">${n}</p>`)}<p class="muted">${tp('Saving as another kind of file leaves these parts out.', '另存做第二種檔案就唔會帶埋呢啲部分。')}</p></aside>`;
    if (this.panel === 'saved') { const [i, tone, says] = this.state(), places = (me().places ?? []).filter((p) => !p.off);
      return html`<aside class="dx-side" aria-label=${tp('How it is saved', '點樣儲存')}>${head(tp('How it is saved', '點樣儲存'))}
        <div class="dx-lock ${tone}">${plain() ? nothing : icon(i)}<strong>${says}</strong></div>
        <p>${s.saving ? tp('Locking it and keeping it.', '上鎖同儲存緊。') : tp('Locked on this computer before it leaves. The storage keeps only the locked file.', '出呢部機之前先上鎖，儲存地方淨係得上咗鎖嘅檔。')}</p>
        <dl><dt>${tp('Last save in this window', '呢個視窗上次儲存')}</dt><dd>${s.savedAt ? formatTime(s.savedAt) : tp('none yet', '未有')}</dd><dt>${tp('Versions kept', '留低嘅版本')}</dt><dd>${this.versions?.length ?? '…'}</dd><dt>${tp('Storage places', '儲存地方')}</dt><dd>${places.length ? places.length : tp('only this computer', '淨係呢部機')}</dd></dl>
        ${s.readOnly ? nothing : toggle(tp('Save while I write', '邊寫邊儲存'), autosave(), (on) => { setAutosave(on); s.wait(); this.draw(); }, tp('After a pause of 15 seconds. The locked safe copy is written either way.', '停手 15 秒就儲存。上咗鎖嘅安全副本點都會寫。'))}
        ${btn(tp('Version history', '版本紀錄'), () => this.open('history'), { kind: 'text', icon: 'history' })}</aside>`; }
    let compare;
    if (s.peek && s.doc && !s.doc.desk && !s.doc.place) {
      compare = this.comparisons.get(s.peek);
      if (!compare) {
        compare = comparison(s.peek.doc, s.doc, () => this.draw());
        this.comparisons.set(s.peek, compare);
      }
    }
    return html`<aside class="dx-side" aria-label=${tp('Version history', '版本紀錄')}>${head(tp('Version history', '版本紀錄'))}
      <ul class="dx-list">${(this.versions ?? []).map((v) => html`<li class=${s.peek?.version.id === v.id ? 'on' : ''}><button type="button" data-open-version aria-current=${s.peek?.version.id === v.id ? 'true' : nothing} @click=${() => void (v.now ? s.back() : s.show(v).catch((e) => toast((e as Error).message, { tone: 'error' })))}><strong>${v.now ? tp('Now', '而家') : formatTime(v.at)}</strong>${v.label ? html`<span data-user-text>${v.label}</span>` : nothing}<small>${v.now ? `${formatTime(v.at)}, ` : ''}${size(v.size)}${v.device ? `, ${v.device}` : ''}</small></button>
        ${typeof v.label === 'string' && !s.readOnly ? btn(tp('Name version', '為版本改名'), async () => {
          const label = await promptText(tp('Version name (clear to remove)', '版本名（清空就移除）'), v.label);
          if (label === null || label.trim() === v.label || v.file !== s.id) return;
          try {
            await call('nameVersion', { id: v.file, version: v.id, label: label.trim() });
            this.versions = await s.versions();
            this.draw();
          } catch (e) { toast((e as Error).message, { tone: 'error' }); }
        }, { kind: 'text' }) : nothing}</li>`)}</ul>
      ${compare?.()}
      ${s.peek ? btn(tp('Save it as a copy', '另存一份'), async () => { const v = s.peek!.version, dot = s.name.lastIndexOf('.'), name = await askName(tp('Save it as a copy', '另存一份'), `${s.name.slice(0, dot)} (${tp('earlier', '舊版')})${s.name.slice(dot)}`, true); if (!name) return; try { await s.copyVersion(v, name.toLowerCase().endsWith(s.name.slice(dot).toLowerCase()) ? name : name + s.name.slice(dot)); toast(tp('Copied', '複製咗')); } catch (e) { toast((e as Error).message, { tone: 'error' }); } }, { kind: 'tonal', icon: 'file_copy' }) : nothing}
      <p class="muted">${tp('Every save keeps the one before.', '每次儲存都留低之前嗰個。')}</p></aside>`;
  }
  /** The list of versions is asked for when a panel that shows it is open and something was saved since. */
  private askVersions(): void {
    const s = this.session;
    if ((this.panel !== 'history' && this.panel !== 'saved') || this.asked === s.savedAt) return;
    this.asked = s.savedAt;
    void s.versions().then((v) => { this.versions = v; this.draw(); }, () => {});
  }

  // ---- Boards ----
  private opening(): TemplateResult {
    const s = this.session, { fetched, size: total } = s.steps, all = total > 0 && fetched >= total;
    const step = (done: boolean, on: boolean, text: string) => html`<li class=${done ? 'done' : on ? 'on' : ''} aria-current=${on ? 'step' : nothing}>${plain() ? nothing : icon(done ? 'check_circle' : on ? 'progress_activity' : 'radio_button_unchecked')}<span>${text}</span></li>`;
    return html`<div class="dx-board" aria-busy="true"><div class="dx-card"><h2>${tp(`Opening ${s.name || '…'}`, `開緊 ${s.name || '…'}`)}</h2>
      <progress max=${total || 1} value=${fetched} aria-label=${tp('Opening', '開緊')}></progress>
      <ol class="dx-steps">${step(all, !all, tp(`Fetched and unlocked on this computer${total ? `: ${size(fetched)} of ${size(total)}` : ''}`, `攞同喺呢部機解鎖${total ? `：${size(fetched)}／${size(total)}` : ''}`))}${step(false, all, isSheet(s.name) ? tp('Reading the cells', '讀緊啲格仔') : isSlides(s.name) ? tp('Reading the slides', '讀緊啲投影片') : tp('Reading the document', '讀緊份文件'))}</ol>
      <div class="row wrap">${btn(tp('Stop', '停'), () => { s.stop(); history.length > 1 ? history.back() : (location.hash = '#/files'); this.gone?.(); }, { kind: 'text' })}</div></div></div>`;
  }
  gone?: () => void;
  /** The file its tab is named after. It follows the one the words are in, as soon as the tab can move. */
  tab = '';
  /** Set while its tab is being closed. */
  closing?: boolean;

  private failed(): TemplateResult {
    const s = this.session, why = s.why!;
    if (!this.sought && why.got && s.engine) { this.sought = true; void this.seekGood(); }
    const facts = [why.got ? tp('It arrived whole from the storage and unlocked.', '由儲存攞返嚟齊全，解鎖成功。') : '', why.size ? tp(`Size: ${size(why.size)}`, `大細：${size(why.size)}`) : '', why.message].filter(Boolean);
    const x = { id: s.id };
    return html`<div class="dx-board"><div class="dx-card" role="alert">${plain() ? nothing : icon('broken_image')}<h2>${tp('This file cannot be edited here', '呢個檔案喺呢度改唔到')}</h2><p>${why.message}</p>
      <div class="row wrap">
        ${this.lastGood ? btn(tp('Go back to the last good version', '返去上一個好嘅版本'), () => void act('bringBack', { id: s.id, version: this.lastGood!.id }, tp('That version is back. The other one is kept.', '嗰個版本返咗嚟，另一個照留。')).then((r) => { if (r) { this.sought = false; this.lastGood = undefined; void s.load(); } }), { important: true }) : nothing}
        ${why.got ? btn(tp('Look at it without editing', '淨係睇，唔改'), () => void act<Full>('item', x).then((i) => { if (i?.id) look(i); }), { kind: 'tonal', icon: 'visibility' }) : nothing}
        ${why.size ? btn(tp('Download it as it is', '原封下載'), () => void act<Full>('item', x).then((i) => { if (i?.id) void download([i]); }), { kind: 'outlined', icon: 'download' }) : nothing}
        ${btn(tp('Try again', '再試'), () => { this.sought = false; void s.load(); }, { kind: 'text' })}
        ${btn(tp('Back to the files', '返去啲檔案'), () => { location.hash = '#/files'; }, { kind: 'text' })}
      </div>
      <h3>${tp('What was found', '發現咗啲乜')}</h3><ul>${facts.map((f) => html`<li>${f}</li>`)}</ul>
      ${btn(tp('Copy these facts', '複製呢啲資料'), () => void navigator.clipboard?.writeText(`${s.name}\n${facts.join('\n')}`).then(() => toast(tp('Copied', '複製咗'))), { kind: 'text', icon: 'content_copy' })}</div></div>`;
  }
  /** The newest earlier version the engine can read. */
  private async seekGood(): Promise<void> {
    const s = this.session;
    for (const v of (await s.versions().catch(() => [])).filter((v) => !v.now).slice(0, 5)) {
      try {
        const host = document.createElement('div');
        const bytes = new Uint8Array(await call<Uint8Array>('read', { id: s.id, version: v.id }));
        await s.engine!.ready?.(bytes, s.name);
        s.engine!.open(bytes, s.name, host, { readOnly: true, onChange: () => {}, ask: { text: async () => null, picture: async () => null, say: () => {} } }).destroy();
        this.lastGood = v; this.draw(); return;
      } catch { /* try the one before */ }
    }
  }

  private template(): TemplateResult {
    const s = this.session;
    if (s.phase === 'opening') return html`<div class="dx">${this.head()}${this.opening()}</div>`;
    if (s.phase === 'failed') return html`<div class="dx">${this.head()}${this.failed()}</div>`;
    // Closed while a redraw was waiting: there is no page to show.
    const doc = s.peek?.doc ?? s.doc, small = this.small;
    if (!doc) return html``;
    // Also asked again after the language was changed, which the words of the facts follow.
    const said = tp('1', '2');
    const looked = doc.desk?.looked();
    if (this.facts?.at !== s.edits || this.facts.looked !== looked || this.facts.said !== said || s.peek) this.facts = { at: s.peek ? -1 : s.edits, looked, said, facts: doc.facts(), outline: doc.outline(), kept: doc.kept() };
    const { outline, kept } = this.facts, brief = (small && doc.desk?.brief()) || [];
    this.askVersions();
    this.look(doc);
    // Which slide is in front is said too, and that changes without any edit.
    const own = doc.place, facts = own ? doc.facts() : this.facts.facts;
    const white = !own && (this.white ?? doc.coloured);
    return html`<div class="dx ${own ? 'own' : ''} ${small ? 'phone' : ''} ${white ? 'white' : ''} ${this.finder ? 'finding' : ''}">${this.head()}
      ${small ? nothing : html`<div class="dx-tool" role="toolbar" aria-label=${tp('Tools', '工具')} @keydown=${(e: KeyboardEvent) => this.rove(e)}>${this.low ? this.taskBar(this.tasks()) : nothing}${this.tools()}</div>`}
      <div class="dx-bans">${this.banners(kept)}</div>
      <div class="dx-main">
        ${!small && !this.only && this.outline && !below(1100) && outline.length ? html`<aside class="dx-outline" aria-label=${tp('Outline', '大綱')}><h2>${tp('Outline', '大綱')}</h2>${outline.map((o) => html`<button type="button" class="l${o.level}" data-user-text @click=${() => o.show()}>${o.text}</button>`)}</aside>` : nothing}
        ${doc.desk ? html`<div class="dx-desk full" @contextmenu=${(e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); const groups = s.peek ? undefined : s.doc?.desk?.menu().groups; this.menu(e.clientX, e.clientY, groups ? groups.flatMap((g) => this.actions().filter((a) => a.group === g)) : this.viewActions()); }}>${this.findBox()}<div class="dx-fill">${s.sheet}${s.peek?.sheet ?? nothing}</div></div>` : html`<div class="dx-desk">${this.findBox()}<div class="dx-scroll" @click=${(e: MouseEvent) => { if (!own) this.margin(e); }} @contextmenu=${(e: MouseEvent) => { e.preventDefault(); if (own) e.stopPropagation(); const here = own?.menu(e) ?? ['clip', 'style', 'font', 'look', 'colour', 'align', 'lists', 'things', 'rows', 'columns', 'find', 'paper']; this.menu(e.clientX, e.clientY, this.actions().filter((a) => here.includes(a.group))); }}>
          <div class="dx-paper" role="region" aria-label=${own ? tp('Slides', '投影片') : tp('Page', '版面')} style=${own ? '' : `zoom:${this.zoom / 100}`}>${s.sheet}${s.peek?.sheet ?? nothing}</div></div></div>`}
        ${this.only ? nothing : this.beside(kept, outline)}
      </div>
      ${small && !own ? nothing : this.only && !small ? html`<footer class="dx-foot"><span class="dx-gap"></span>${btn(tp('Show everything again', '顯示返全部'), () => { this.only = false; this.draw(); }, { kind: 'text' })}</footer>` : html`<footer class="dx-foot">${facts.map((f) => html`<span>${f}</span>`)}<span class="dx-gap"></span>
        ${dark() && !doc.desk && !own ? toggle(tp('White paper', '白紙'), white, (on) => { this.white = on; this.draw(); }) : nothing}
        <span class="dx-zoom">${iconBtn('remove', tp('Zoom out', '縮細'), () => this.zoomBy(-10), this.zoom <= this.reach().least)}<b>${this.zoom}%</b>${iconBtn('add', tp('Zoom in', '放大'), () => this.zoomBy(10), this.zoom >= this.reach().most)}</span></footer>`}
      ${small ? html`${brief.length ? html`<footer class="dx-foot">${brief.map((f) => html`<span>${f}</span>`)}</footer>` : nothing}${this.dock()}` : nothing}
    </div>`;
  }
}
