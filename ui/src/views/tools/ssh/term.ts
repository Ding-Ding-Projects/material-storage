// Terminals: as many as somebody wants, side by side, searched, recorded when asked for, and opened again by themselves
// when the line was cut. They go on while other pages are looked at.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon, iconBtn, plain } from '../../../c';
import { redraw } from '../../../load';
import { t, tp } from '../../../i18n';
import { skin } from '../../../skin';
import { contextMenu, copy, toast } from '../../../ui';
import { call } from '../../../files/client';
import { saved } from '../../../files/save';
import { note } from '../parts';
import { lamp, more } from '../proxmox/frame';
import { beforeLeaving } from '../../../files/client';
import { onGone } from '../gone';
import { codeOf, fresh, hear, Host, hostOf, ssh, tell } from './client';
import './asks';

const utf8 = new TextEncoder();
type At = 'opening' | 'on' | 'waiting' | 'ended';
const mine = new Map<string, Session>(), byLine = new Map<string, Session>(); let heard = false, n = 0;
function listen(): void { if (heard) return; heard = true; hear((v) => { if (v.line) { const s = byLine.get(v.line); if (!s) { if (v.data) (early.get(v.line) ?? early.set(v.line, []).get(v.line)!).push(v.data); return; } if (v.data) s.take(v.data); if (v.closed) s.over(v); } if (v.window) toast(v.window, { tone: 'error', timeout: 9000 }); if (v.gone && v.wanted) for (const s of mine.values()) if (s.host.id === v.host) s.left = true; }); addEventListener('online', () => { for (const s of mine.values()) if (s.at === 'waiting') s.now?.(); }); }
/** What a server said before its answer with the name of the line was here. */
const early = new Map<string, Uint8Array[]>();
export const pace = { ms: 1000 };

export class Session {
  id = `t${++n}`; at: At = 'opening'; why = ''; line = ''; term: any; fit: any; box = document.createElement('div'); held = new Set<string>(); left = false; now?: () => void; tries = 0; code?: number; name = ''; begun = Date.now();
  /** Everything it said, when the person wants it kept. */
  tape?: string[]; private words = new TextDecoder(); private ready?: Promise<void>;
  constructor(public host: Host, public command?: string) { this.box.className = 'ssh-box'; if (host.record) this.tape = []; mine.set(this.id, this); listen(); }
  /** The terminal itself is only made once it has a place on the page, because it measures its letters there. */
  async put(el: HTMLElement): Promise<void> {
    if (this.box.parentElement !== el) el.replaceChildren(this.box); this.ready ??= this.make(); await this.ready; if (this.box.isConnected) this.size();
  }
  private async make(): Promise<void> {
    const [{ Terminal }, { FitAddon }, css] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/xterm/css/xterm.css?inline')]);
    if (!document.getElementById('pv-xterm')) { const st = document.createElement('style'); st.id = 'pv-xterm'; st.textContent = css.default; document.head.append(st); }
    const t = (this.term = new Terminal({ fontFamily: '"Google Sans Code Variable", ui-monospace, Consolas, monospace', fontSize: look.size, cursorBlink: true, scrollback: 20_000, allowProposedApi: true, theme: { background: '#0f1117', foreground: '#e6e8f0', selectionBackground: '#3b5bdb99' } })); this.fit = new FitAddon(); t.loadAddon(this.fit); t.open(this.box);
    t.onData((d: string) => { if (look.all && look.panes.length > 1) for (const s of shown()) s.type(d); else this.type(d); }); t.onResize(({ cols, rows }: { cols: number; rows: number }) => { if (this.line) void tell('size', { line: this.line, cols, rows }).catch(() => {}); }); t.onTitleChange((x: string) => { this.name = x.slice(0, 80); redraw(); });
    t.attachCustomKeyEventHandler((e: KeyboardEvent) => { if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true; const k = e.key.toLowerCase(); if (k === 'c') { void this.copy(); return false; } if (k === 'v') { void this.paste(); return false; } if (k === 'f') { look.find = true; redraw(); return false; } return true; });
    void this.open();
  }
  size(): void { try { if (this.box.clientWidth > 40) this.fit?.fit(); } catch { /* not on the page yet */ } }
  async open(): Promise<void> {
    this.at = 'opening'; this.why = ''; this.left = false; redraw();
    try { const { line, noWindows } = await tell<{ line: string; noWindows?: boolean }>('shell', { host: this.host.id || { name: this.host.name, host: this.host.host, port: this.host.port, user: this.host.user, agent: true }, job: this.id, cols: this.term?.cols ?? 80, rows: this.term?.rows ?? 24, ...(this.command ? { command: this.command } : {}) }); if (!mine.has(this.id)) { void tell('close', { line }).catch(() => {}); return; } this.line = line; byLine.set(line, this); for (const b of early.get(line) ?? []) this.take(b); early.delete(line); if (noWindows) toast(tp('This server does not allow windows of its programs.', '呢部伺服器唔准顯示佢啲程式嘅視窗。'), { timeout: 9000 }); this.at = 'on'; this.tries = 0; this.size(); if (this.id === look.front) this.term?.focus(); redraw(); }
    catch (e) { this.why = (e as Error).message; if (this.tries && !/^ssh-(stopped|auth|host)$/.test(codeOf(e))) this.again(); else { this.at = 'ended'; redraw(); } }
  }
  take(b: Uint8Array): void { this.term?.write(b); this.tape?.push(this.words.decode(b, { stream: true })); }
  over(v: { code?: number; why?: string; signal?: string }): void {
    byLine.delete(this.line); this.line = ''; if (!mine.has(this.id)) return; this.code = v.code; if (v.code === -1 && !this.left && hostOf(this.host.id)?.again !== false && !this.command) { this.why = v.why ?? ''; this.again(); return; }
    this.at = 'ended'; this.why = v.code === -1 && !this.left ? v.why ?? '' : ''; void this.keep(); redraw();
  }
  /** Tries again, at first at once and then with longer breaks, until it works or the person says stop. */
  private again(): void { this.at = 'waiting'; const wait = Math.min(30, 2 ** Math.min(5, this.tries++)) * pace.ms; redraw(); const t = setTimeout(() => this.now?.(), wait); this.now = () => { clearTimeout(t); this.now = undefined; if (mine.has(this.id) && this.at === 'waiting') void this.open(); }; }
  type(d: string): void { if (!this.line) return; let x = d; if (this.held.has('Ctrl') && d.length === 1) x = String.fromCharCode(d.toUpperCase().charCodeAt(0) & 31); else if (this.held.has('Alt')) x = `\x1b${d}`; if (this.held.size) { this.held.clear(); redraw(); } void tell('type', { line: this.line, data: utf8.encode(x) }).catch(() => {}); }
  async copy(): Promise<void> { const t = this.term?.getSelection(); if (t) await copy(t, tp('What was marked', '揀咗嘅字')); }
  async paste(): Promise<void> { try { this.term?.paste(await navigator.clipboard.readText()); this.term?.focus(); } catch { toast(tp('The app may not read the clipboard here.', '呢度讀唔到剪貼簿。'), { tone: 'error' }); } }
  /** All that is still to be seen, as plain text. */
  text(): string { const b = this.term?.buffer.normal; if (!b) return ''; const l: string[] = []; for (let i = 0; i < b.length; i++) { const x = b.getLine(i), t = x?.translateToString(true) ?? ''; if (x?.isWrapped && l.length) l[l.length - 1] += t; else l.push(t); } return `${l.join('\n').trimEnd()}\n`; }
  /** Puts what was recorded into the locked files. */
  async keep(): Promise<void> {
    if (!this.tape?.length) return; const t = this.tape.join('').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b[[(][0-9;?]*[ -/]*[@-~]|\x1b[=>78MNOP]/g, '').replace(/\r\n/g, '\n').replace(/[^\n]*\r(?!\n)/g, '').replace(/.\x08/g, ''); this.tape = this.tape && []; if (!t.trim()) return;
    try { const { items } = await call<{ items: { id: string; name: string; kind: string }[] }>('list'), name = tp('SSH recordings', 'SSH 紀錄'), at = items.find((x) => x.kind === 'folder' && x.name === name)?.id ?? (await call<{ id: string }>('folder', { name })).id, d = new Date(this.begun), two = (x: number) => String(x).padStart(2, '0'); await call('write', { parent: at, name: `${this.host.name.replace(/[\\/:*?"<>|]/g, '_')} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.txt`, text: t }); toast(tp(`What ${this.host.name} said is kept in “${name}”.`, `${this.host.name} 講嘅嘢擺咗喺「${name}」。`)); } catch (e) { toast((e as Error).message, { tone: 'error' }); }
  }
  end(): void { mine.delete(this.id); byLine.delete(this.line); void tell(this.line ? 'close' : 'off', this.line ? { line: this.line } : { job: this.id }).catch(() => {}); void this.keep(); this.term?.dispose(); this.box.remove(); look.panes = look.panes.filter((x) => x !== this.id); if (look.front === this.id) look.front = look.panes.at(-1) ?? [...mine.keys()].at(-1) ?? ''; if (!look.panes.length && look.front) look.panes = [look.front]; redraw(); }
}
export const look = { panes: [] as string[], front: '', many: 1, find: false, text: '', regex: false, all: false, keys: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, size: typeof innerWidth === 'number' && innerWidth < 700 ? 12 : 14, hit: -1, found: 0 };
export const sessions = (): Session[] => [...mine.values()];
const over = (): void => { for (const s of [...mine.values()]) s.end(); early.clear(); Object.assign(look, { panes: [], front: '', many: 1, find: false, text: '', all: false }); };
onGone(over);
// What is being recorded is put away while the files are still open.
beforeLeaving(async () => { for (const s of mine.values()) if (s.tape) await s.keep(); });
/** For tests. */
export const endAll = (): void => { over(); heard = false; };
const shown = (): Session[] => look.panes.map((x) => mine.get(x)).filter((x): x is Session => !!x), front = (): Session | undefined => mine.get(look.front);
function bring(id: string): void { look.front = id; if (!look.panes.includes(id)) { if (look.panes.length < look.many) look.panes.push(id); else look.panes[look.panes.length - 1] = id; } redraw(); setTimeout(() => mine.get(id)?.term?.focus(), 30); }
/** Opens one more terminal and goes there. */
export function openTerminal(h: Host, command?: string): Session { const s = new Session(h, command); bring(s.id); location.hash = '#/tools/ssh/terminal'; return s; }
function side(k: number): void { look.many = k; look.panes = look.panes.slice(-k); for (const s of mine.values()) if (look.panes.length < k && !look.panes.includes(s.id)) look.panes.push(s.id); redraw(); }

// ---- Searching what was said ----
function seek(back: boolean): void {
  const s = front(), t = s?.term; if (!t || !look.text) return; const b = t.buffer.active; let rx: RegExp; try { rx = new RegExp(look.regex ? look.text : look.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); } catch { return; }
  const hits: [number, number, number][] = []; for (let i = 0; i < b.length; i++) for (const m of (b.getLine(i)?.translateToString(true) ?? '').matchAll(rx)) { if (!m[0]) break; hits.push([i, m.index!, m[0].length]); } if (!hits.length) { look.hit = -1; t.clearSelection(); look.found = 0; redraw(); return; }
  look.found = hits.length; look.hit = look.hit < 0 || look.hit >= hits.length ? (back ? hits.length - 1 : 0) : (look.hit + (back ? -1 : 1) + hits.length) % hits.length; const [y, x, w] = hits[look.hit]; t.select(x, y, w); t.scrollToLine(Math.max(0, y - Math.floor(t.rows / 2))); redraw();
}


// ---- The page ----
export class SshPane extends HTMLElement { private eye?: ResizeObserver; private s?: Session; set session(s: Session) { if (this.s === s && s.box.parentElement === this) return; this.s = s; if (this.isConnected) void s.put(this); } connectedCallback(): void { if (this.s) void this.s.put(this); this.eye = new ResizeObserver(() => this.s?.size()); this.eye.observe(this); } disconnectedCallback(): void { this.eye?.disconnect(); } }
if (typeof customElements !== 'undefined' && !customElements.get('ssh-pane')) customElements.define('ssh-pane', SshPane);
const ANSI: Record<string, string> = { Esc: '\x1b', Tab: '\t', '↑': '\x1b[A', '↓': '\x1b[B', '←': '\x1b[D', '→': '\x1b[C', Home: '\x1b[H', End: '\x1b[F', PgUp: '\x1b[5~', PgDn: '\x1b[6~', '|': '|', '/': '/', '~': '~', '-': '-', F1: '\x1bOP', F2: '\x1bOQ', F10: '\x1b[21~', Del: '\x1b[3~' };
const menu = (s: Session, x: number, y: number): void => contextMenu(x, y, [{ label: tp('Copy', '複製'), icon: 'content_copy', run: () => void s.copy(), disabled: s.term?.hasSelection() ? undefined : tp('Mark something first', '先揀啲字') }, { label: tp('Paste', '貼上'), icon: 'content_paste', run: () => void s.paste() }, { label: tp('Mark everything', '全部揀晒'), icon: 'select_all', run: () => s.term?.selectAll() }, { label: tp('Search', '搜尋'), icon: 'search', run: () => { look.find = true; redraw(); } }, { label: tp('Clear', '清空'), icon: 'mop', run: () => s.term?.clear() }]);
const words = (s: Session): string => (s.at === 'on' ? tp('Connected', '連咗') : s.at === 'opening' ? tp('Opening', '開緊') : s.at === 'waiting' ? tp('The line was cut. It tries again by itself.', '斷咗線，會自己再試。') : tp('Closed', '閂咗'));
function pane(s: Session): TemplateResult {
  const up = ssh.all?.up.find((x) => x.host === s.host.id); return html`<section class="ssh-pane ${look.front === s.id ? 'front' : ''}" @focusin=${() => { if (look.front !== s.id) { look.front = s.id; redraw(); } }} @contextmenu=${(e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); menu(s, e.clientX, e.clientY); }}>
    <div class="ssh-stage">${html`<ssh-pane .session=${s}></ssh-pane>`}</div>
    ${s.at === 'ended' ? note(s.why ? 'bad' : 'plain', html`<strong>${s.why ? tp('It could not go on', '繼續唔到') : tp('The terminal was closed', '終端機閂咗')}</strong>${s.why ? html`<div data-user-text>${s.why}</div>` : s.code ? html`<div>${tp(`It ended with ${s.code}.`, `以 ${s.code} 結束。`)}</div>` : nothing}`, html`${btn(tp('Open it again', '再開'), () => void s.open(), { kind: 'outlined', icon: 'refresh' })}${btn(tp('Take it away', '攞走'), () => s.end(), { kind: 'text' })}`) : nothing}
    <p class="muted pv-under" role="status">${lamp(s.at === 'on' ? 'running' : s.at === 'ended' ? '' : 'paused')}<span data-user-text>${s.host.user}@${s.host.name}</span><span>${words(s)}${s.at === 'on' && up?.delay ? `, ${Math.round(up.delay)} ms` : ''}</span>${s.at === 'waiting' ? btn(tp('Now', '即刻'), () => s.now?.(), { kind: 'text' }) : nothing}<span class="f1"></span>${s.tape ? html`<span class="pv-tag bad">${tp('Recorded', '錄緊')}</span>` : nothing}</p></section>`;
}
export function terminals(pickServer: () => void, files: (h: Host) => void, kept: (x: number, y: number) => void): TemplateResult {
  const l = sessions(), f = front(); if (!look.panes.length && l.length) look.panes = [look.front || l[0].id];
  if (!l.length) return html`<section class="t-panel"><header><h2>${tp('No terminal is open', '未開終端機')}</h2></header><p class="muted">${tp('Pick a server, and it opens here. Several can stand side by side.', '揀部伺服器就會喺度開，可以幾個並排。')}</p><div>${btn(tp('Pick a server', '揀伺服器'), pickServer, { icon: 'dns' })}</div></section>`;
  return html`<div class="ssh-bar"><div class="ssh-tabs" role="tablist" aria-label=${tp('Terminals', '終端機')}>${l.map((s) => html`<div class="ssh-tab ${look.panes.includes(s.id) ? 'on' : ''}"><button type="button" role="tab" aria-selected=${String(look.front === s.id)} title=${s.name} @click=${() => bring(s.id)} @dblclick=${() => openTerminal(s.host)}>${lamp(s.at === 'on' ? 'running' : s.at === 'ended' ? '' : 'paused')}<span data-user-text>${s.host.name}</span></button><button type="button" class="x" aria-label=${tp(`Close ${s.host.name}`, `閂 ${s.host.name}`)} @click=${() => s.end()}>${plain() ? '×' : icon('close')}</button></div>`)}</div>
      ${iconBtn('add', tp('New terminal', '新終端機'), () => (f ? void openTerminal(f.host) : pickServer()))}<span class="f1"></span>
      ${look.many === 1 ? iconBtn('splitscreen_right', tp('Side by side', '並排'), () => side(2)) : look.many === 2 ? iconBtn('grid_view', tp('Four at once', '四個一齊'), () => side(4)) : iconBtn('crop_square', tp('Only one', '淨係一個'), () => side(1))}${iconBtn('search', tp('Search', '搜尋'), () => { look.find = !look.find; redraw(); })}${f ? iconBtn('folder', tp(`Files of ${f.host.name}`, `${f.host.name} 嘅檔案`), () => files(f.host)) : nothing}${iconBtn('bolt', tp('Kept commands', '留低嘅指令'), (e) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); kept(b.right, b.bottom); })}${iconBtn('keyboard', tp('Keys', '按鍵'), () => { look.keys = !look.keys; redraw(); })}
      ${f ? more(f.host.name, [look.many > 1 && { label: look.all ? tp('Type only in one', '淨係打喺一個') : tp('Type in all of them at once', '同時打晒落全部'), icon: 'keyboard', run: () => { look.all = !look.all; redraw(); } }, { label: f.tape ? tp('Stop recording and keep it', '停錄並儲存') : tp('Record from now on', '由而家開始錄'), icon: 'radio_button_checked', run: () => { if (f.tape) { void f.keep().then(() => { f.tape = undefined; redraw(); }); } else f.tape = []; redraw(); } }, { label: tp('Save what is on it', '儲存畫面文字'), icon: 'save', run: () => void saved({ name: `${f.host.name}.txt`, blob: new Blob([f.text()], { type: 'text/plain' }) }) }, { label: tp('Larger letters', '大啲字'), icon: 'text_increase', run: () => grow(1) }, { label: tp('Smaller letters', '細啲字'), icon: 'text_decrease', run: () => grow(-1) }, { label: tp('Whole screen', '全螢幕'), icon: 'fullscreen', run: () => void document.querySelector('.ssh-panes')?.requestFullscreen?.().catch(() => {}) }, { label: tp(`Disconnect ${f.host.name}`, `斷開 ${f.host.name}`), icon: 'link_off', run: () => void tell('leave', { host: f.host.id }) }, !f.host.id && { label: tp('Keep this server on my list', '將呢部伺服器留喺清單'), icon: 'bookmark_add', run: () => void tell<{ id: string }>('save', { host: { name: f.host.name, host: f.host.host, port: f.host.port, user: f.host.user, agent: true, again: true } }).then(async ({ id }) => { f.host = { ...f.host, id }; await fresh(); }) }]) : nothing}</div>
    ${look.find ? html`<form class="ssh-find" @submit=${(e: Event) => { e.preventDefault(); seek(true); }}>${plain() ? nothing : icon('search')}<input type="search" id="ssh-find" aria-label=${tp('Search what it said', '搵佢講過嘅嘢')} placeholder=${tp('Search what it said', '搵佢講過嘅嘢')} .value=${look.text} @input=${(e: Event) => { look.text = (e.target as HTMLInputElement).value; look.hit = -1; seek(true); }}><button type="button" class="rx" aria-pressed=${String(look.regex)} aria-label=${tp('Use a regular expression', '用規則表達式')} @click=${() => { look.regex = !look.regex; look.hit = -1; seek(true); }}>.*</button>${skin()?.patterns ? iconBtn('build', t('regex.builder'), () => { const s = { text: look.text, regex: look.regex, flags: 'i', builderOpen: false, sample: '' }; skin()!.patterns!(s, () => {}, () => { look.text = s.text; look.regex = s.regex; look.hit = -1; seek(true); redraw(); }); }) : nothing}<span class="muted">${look.text ? (look.hit < 0 ? tp('Not found', '搵唔到') : `${look.hit + 1} / ${look.found}`) : ''}</span>${iconBtn('keyboard_arrow_up', tp('The one before', '上一個'), () => seek(true))}${iconBtn('keyboard_arrow_down', tp('The next one', '下一個'), () => seek(false))}${iconBtn('close', tp('Close the search', '閂搜尋'), () => { look.find = false; redraw(); })}</form>` : nothing}
    ${look.keys && f ? html`<div class="pv-keys" role="group" aria-label=${tp('Keys', '按鍵')}>${['Ctrl', 'Alt'].map((k) => html`<button type="button" aria-pressed=${String(f.held.has(k))} @click=${() => { if (f.held.has(k)) f.held.delete(k); else f.held.add(k); f.term?.focus(); redraw(); }}>${k}</button>`)}${Object.keys(ANSI).map((k) => html`<button type="button" @click=${() => { f.type(ANSI[k]); f.term?.focus(); }}>${k}</button>`)}</div>` : nothing}
    ${look.all && look.many > 1 ? note('warn', tp('What you type goes to every terminal you see.', '你打嘅嘢會去晒所有見到嘅終端機。')) : nothing}
    <div class="ssh-panes n${Math.min(look.many, look.panes.length)}">${shown().map(pane)}</div>`;
}
function grow(by: number): void { look.size = Math.max(8, Math.min(28, look.size + by)); for (const s of mine.values()) if (s.term) { s.term.options.fontSize = look.size; s.size(); } }
