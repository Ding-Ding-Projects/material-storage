// The screen and the text console of a machine or a server, inside the app. Every byte goes over the connection whose
// certificate was checked. Loaded only when somebody looks at one.
import { onGone } from '../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, icon, plain } from '../../../c';
import { toast } from '../../../ui';
import { tp } from '../../../i18n';
import { redraw } from '../../../load';
import { note, seg } from '../parts';
import { ask, goFull, Guest, hear, isFull, openLine as begin, pve, Row, serverOf } from './client';
import { passwordForm, say, user } from './frame';

const bytes = new TextEncoder(), words = new TextDecoder();
type State = { at: 'opening' | 'on' | 'ended' | 'password'; why?: string };
/** A way for bytes that looks like the WebSocket other programs expect. */
class Line { binaryType = 'arraybuffer'; protocol = 'binary'; readyState = 1; onopen: any = null; onclose: any = null; onerror: any = null; private held: ArrayBuffer[] = []; private to: any = null; constructor(public id: string) {}
  /** A server may speak first. What it said before anybody listened is handed over as soon as somebody does. */
  get onmessage(): any { return this.to; } set onmessage(f: any) { this.to = f; if (f) queueMicrotask(() => { while (this.to && this.held.length) this.to({ data: this.held.shift() }); }); }
  take(b: Uint8Array): void { const d = b.slice().buffer; if (this.to && !this.held.length) this.to({ data: d }); else this.held.push(d); }
  send(d: ArrayBuffer | Uint8Array | string): void { if (this.readyState === 1) void pve('send', { line: this.id, data: typeof d === 'string' ? d : new Uint8Array(d as ArrayBuffer).slice() }).catch(() => {}); }
  close(): void { if (this.readyState > 1) return; this.readyState = 3; void pve('close', { line: this.id }).catch(() => {}); hear(this.id, undefined); }
  ended(why?: string): void { this.readyState = 3; hear(this.id, undefined); this.onclose?.({ code: 1000, reason: why ?? '', wasClean: !why }); } }
async function openLine(s: string, base: string, p: Row, full?: boolean): Promise<Line> {
  let l!: Line; await begin({ id: s, path: base, port: p.port, ticket: p.ticket, full }, (line) => { l = new Line(line); return (v) => { if (v.closed) l.ended(v.why); else l.take(v.data); }; }); return l;
}
const KEYS: [string, number, string][] = [['Esc', 0xff1b, 'Escape'], ['Tab', 0xff09, 'Tab'], ['↑', 0xff52, 'ArrowUp'], ['↓', 0xff54, 'ArrowDown'], ['←', 0xff51, 'ArrowLeft'], ['→', 0xff53, 'ArrowRight'], ['F1', 0xffbe, 'F1'], ['F2', 0xffbf, 'F2'], ['F8', 0xffc5, 'F8'], ['F10', 0xffc7, 'F10'], ['F11', 0xffc8, 'F11'], ['F12', 0xffc9, 'F12'], ['Del', 0xffff, 'Delete']];
const HELD: [string, number, string][] = [['Ctrl', 0xffe3, 'ControlLeft'], ['Alt', 0xffe9, 'AltLeft'], ['Super', 0xffeb, 'MetaLeft']];
const ANSI: Record<string, string> = { Esc: '\x1b', Tab: '\t', '↑': '\x1b[A', '↓': '\x1b[B', '←': '\x1b[D', '→': '\x1b[C', F1: '\x1bOP', F2: '\x1bOQ', F8: '\x1b[19~', F10: '\x1b[21~', F11: '\x1b[23~', F12: '\x1b[24~', Del: '\x1b[3~' };

export class PvScreen extends HTMLElement {
  server = ''; base = ''; kind: 'picture' | 'text' = 'picture'; order?: Row; state: State = { at: 'opening' }; held = new Set<string>();
  private rfb: any; private term: any; private fit: any; private line?: Line; private ping?: ReturnType<typeof setInterval>; private turn = 0; private eye?: ResizeObserver; private area?: HTMLTextAreaElement;
  private tell(s: State): void { this.state = s; redraw(); }
  connectedCallback(): void { if (!this.line) void this.open(); }
  disconnectedCallback(): void { this.end(); }
  /** What it shows is set before it is put on the page; a change of any of it starts anew. */
  show(server: string, base: string, kind: 'picture' | 'text', order?: Row): void { if (server === this.server && base === this.base && kind === this.kind && JSON.stringify(order) === JSON.stringify(this.order)) return; const was = !!this.server; Object.assign(this, { server, base, kind, order }); if (was && this.isConnected) { this.end(); void this.open(); } }
  again(): void { this.end(); void this.open(); }
  end(): void { this.turn++; clearInterval(this.ping); this.eye?.disconnect(); try { this.rfb?.disconnect(); } catch { /* already closed */ } this.rfb = undefined; this.term?.dispose(); this.term = undefined; this.line?.close(); this.line = undefined; this.replaceChildren(); }
  async open(): Promise<void> {
    const mine = ++this.turn, gone = () => mine !== this.turn; queueMicrotask(() => { if (!gone()) this.tell({ at: 'opening' }); });
    try {
      const s = this.server, guest = /\/(qemu|lxc)\//.exec(this.base), p = await ask<Row>(s, { method: 'POST', path: `${this.base}/${this.kind === 'text' ? 'termproxy' : guest ? 'vncproxy' : 'vncshell'}`, params: { ...(this.kind === 'text' ? {} : { websocket: 1, ...(guest?.[1] === 'qemu' ? { 'generate-password': 1 } : {}) }), ...this.order } });
      if (gone()) return; const line = await openLine(s, this.base, p, isFull(s)); if (gone()) { line.close(); return; } this.line = line; if (this.kind === 'text') await this.text(line, p, gone); else await this.picture(line, p, gone);
    } catch (e) { if (!gone()) this.fail(e as Error & { code?: string; status?: number }); }
  }
  private fail(e: Error & { code?: string; status?: number }): void { const key = serverOf(this.server)?.sign === 'token' && !isFull(this.server); this.tell(e.code === 'pve-password' || (key && (e.status === 403 || e.status === 401 || e.code === 'pve-socket' || /valid user name|token/i.test(e.message))) ? { at: 'password', why: e.message } : { at: 'ended', why: e.message }); }
  private async picture(line: Line, p: Row, gone: () => boolean): Promise<void> {
    // @ts-ignore plain JavaScript without types
    const { default: RFB } = await import('@novnc/novnc'); if (gone()) return; const box = document.createElement('div'); box.className = 'pv-picture'; this.replaceChildren(box);
    const r = (this.rfb = new RFB(box, line, { credentials: { password: p.password ?? p.ticket }, shared: true })); r.scaleViewport = true; r.background = 'transparent'; r.focusOnClick = true;
    r.addEventListener('connect', () => this.tell({ at: 'on' })); r.addEventListener('disconnect', (e: any) => { if (!gone()) { this.rfb = undefined; this.line = undefined; this.tell({ at: 'ended', why: e.detail?.clean ? undefined : tp('The connection was lost.', '斷咗線。') }); } }); r.addEventListener('securityfailure', (e: any) => this.tell({ at: 'ended', why: e.detail?.reason })); r.addEventListener('clipboard', (e: any) => { void navigator.clipboard?.writeText(e.detail.text).catch(() => {}); });
  }
  private async text(line: Line, p: Row, gone: () => boolean): Promise<void> {
    const [{ Terminal }, { FitAddon }, css] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/xterm/css/xterm.css?inline')]); if (gone()) return;
    if (!document.getElementById('pv-xterm')) { const st = document.createElement('style'); st.id = 'pv-xterm'; st.textContent = css.default; document.head.append(st); }
    const box = document.createElement('div'); box.className = 'pv-text'; this.replaceChildren(box); const t = (this.term = new Terminal({ fontFamily: '"Google Sans Code Variable", ui-monospace, Consolas, monospace', fontSize: innerWidth < 700 ? 12 : 14, cursorBlink: true, scrollback: 5000, theme: { background: '#0f1117', foreground: '#e6e8f0' } })), f = (this.fit = new FitAddon()); t.loadAddon(f); t.open(box);
    const size = () => { try { f.fit(); } catch { return; } if (this.state.at === 'on') line.send(bytes.encode(`1:${t.cols}:${t.rows}:`)); }; let on = false;
    line.onmessage = (e: { data: ArrayBuffer }) => { let b = new Uint8Array(e.data); if (!on) { if (words.decode(b.subarray(0, 2)) !== 'OK') { line.close(); this.fail(Object.assign(new Error(words.decode(b).slice(0, 200) || tp('The server refused the console.', '伺服器唔俾開主控台。')), { code: 'pve-socket' })); return; } on = true; b = b.subarray(2); this.tell({ at: 'on' }); queueMicrotask(size); t.focus(); } if (b.length) t.write(b); };
    line.onclose = (e: { reason: string }) => { clearInterval(this.ping); if (gone()) return; this.line = undefined; if (!on) this.fail(Object.assign(new Error(e.reason || tp('The server refused the console.', '伺服器唔俾開主控台。')), { code: 'pve-socket' })); else this.tell({ at: 'ended', why: e.reason || undefined }); };
    t.onData((d: string) => this.type(d)); line.send(bytes.encode(`${p.user}:${p.ticket}\n`)); this.ping = setInterval(() => line.send(bytes.encode('2')), 30_000); this.eye = new ResizeObserver(size); this.eye.observe(this);
  }
  /** Sends text as if it was typed. */
  type(d: string): void { if (this.term) { let x = d; if (this.held.has('Ctrl') && d.length === 1) x = String.fromCharCode(d.toUpperCase().charCodeAt(0) & 31); else if (this.held.has('Alt')) x = `\x1b${d}`; if (this.held.size) { this.held.clear(); redraw(); } this.line?.send(bytes.encode(`0:${bytes.encode(x).length}:${x}`)); return; } for (const c of d) this.rfb?.sendKey(c === '\n' || c === '\r' ? 0xff0d : c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 0x01000000 | c.codePointAt(0)!, null); this.letGo(); }
  key(name: string): void { if (this.term) { this.line?.send(bytes.encode(`0:${ANSI[name].length}:${ANSI[name]}`)); this.term.focus(); return; } const k = KEYS.find((x) => x[0] === name); if (k) this.rfb?.sendKey(k[1], k[2]); this.letGo(); this.rfb?.focus(); }
  hold(name: string): void { const k = HELD.find((x) => x[0] === name)!, on = !this.held.has(name); if (on) this.held.add(name); else this.held.delete(name); this.rfb?.sendKey(k[1], k[2], on); redraw(); }
  private letGo(): void { for (const n of this.held) { const k = HELD.find((x) => x[0] === n)!; this.rfb?.sendKey(k[1], k[2], false); } if (this.held.size) { this.held.clear(); redraw(); } }
  ctrlAltDel(): void { this.rfb?.sendCtrlAltDel(); }
  save(name: string): void { const c = this.querySelector('canvas'); c?.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${name}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); }
  /** A phone only brings up its keyboard for a field, so there is one that nobody sees. */
  keyboard(): void { if (this.term) { this.term.focus(); return; } if (!this.area?.isConnected) { const a = (this.area = document.createElement('textarea')); a.className = 'pv-unseen'; a.setAttribute('aria-label', tp('Keyboard for the screen', '畫面用嘅鍵盤')); a.autocapitalize = 'off'; a.autocomplete = 'off'; a.spellcheck = false; a.value = '_'; a.addEventListener('input', () => { const v = a.value; if (v.length < 1) this.rfb?.sendKey(0xff08, 'Backspace'); else this.type(v.slice(1)); a.value = '_'; }); a.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.type('\n'); } }); this.append(a); } this.area!.focus(); }
  whole(): void { void (this.closest('.pv-console') as HTMLElement | null)?.requestFullscreen?.().catch(() => {}); }
}
if (typeof customElements !== 'undefined' && !customElements.get('pv-screen')) customElements.define('pv-screen', PvScreen);
const now = (): PvScreen | null => document.querySelector('pv-screen');
const pick = { kind: new Map<string, 'picture' | 'text'>(), keys: false };
/** A ready file for the program that shows screens outside the app. */
async function outside(s: string, base: string, name: string): Promise<void> { try { const r = await ask<Row>(s, { method: 'POST', path: `${base}/spiceproxy`, params: { proxy: serverOf(s)?.host } }), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`[virt-viewer]\n${Object.entries(r).map(([k, v]) => `${k}=${v}`).join('\n')}\n`], { type: 'application/x-virt-viewer' })); a.download = `${name}.vv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast(tp('Open the file within half a minute. It works one time.', '半分鐘內打開個檔案，淨係用得一次。')); } catch (e) { say(e); } }
const held = new Map<string, PvScreen>();
onGone(() => { for (const x of held.values()) { x.end(); x.server = ''; } held.clear(); });
export function consoleView(s: string, base: string, name: string, kinds: ('picture' | 'text')[], o: { order?: Row; spice?: boolean; note?: unknown } = {}): TemplateResult {
  const id = `${s} ${base}`, kind = pick.kind.get(id) ?? kinds[0], e = held.get('one') ?? (() => { const x = document.createElement('pv-screen') as PvScreen; held.set('one', x); return x; })(), st = e.state; e.show(s, base, kind, o.order); const sv = serverOf(s);
  return html`<section class="pv-console"><div class="row wrap">${kinds.length > 1 ? seg(tp('Kind of screen', '畫面種類'), kind, [['picture', tp('Picture', '畫面')], ['text', tp('Text', '文字')]], (v) => { pick.kind.set(id, v as 'picture' | 'text'); redraw(); }) : nothing}<span class="f1"></span>
      ${kind === 'picture' ? html`${btn('Ctrl Alt Del', () => now()?.ctrlAltDel(), { kind: 'outlined' })}${btn(tp('Save a picture', '影低畫面'), () => now()?.save(name), { kind: 'text', icon: 'photo_camera' })}` : nothing}${btn(tp('Keys', '按鍵'), () => { pick.keys = !pick.keys; redraw(); }, { kind: 'text', icon: 'keyboard' })}${btn(tp('Paste', '貼上'), () => void navigator.clipboard.readText().then((x) => now()?.type(x), () => toast(tp('The app may not read the clipboard here.', '呢度讀唔到剪貼簿。'), { tone: 'error' })), { kind: 'text', icon: 'content_paste' })}${btn(tp('Whole screen', '全螢幕'), () => now()?.whole(), { kind: 'text', icon: 'fullscreen' })}${o.spice ? btn(tp('Other program', '用其他程式'), () => void outside(s, base, name), { kind: 'text', icon: 'open_in_new' }) : nothing}</div>
    ${pick.keys ? html`<div class="pv-keys" role="group" aria-label=${tp('Keys', '按鍵')}><button type="button" @click=${() => now()?.keyboard()}>${plain() ? tp('Keyboard', '鍵盤') : icon('keyboard')}</button>${HELD.map(([k]) => html`<button type="button" aria-pressed=${String(!!now()?.held.has(k))} @click=${() => now()?.hold(k)}>${k}</button>`)}${KEYS.map(([k]) => html`<button type="button" @click=${() => now()?.key(k)}>${k}</button>`)}</div>` : nothing}
    ${o.note ?? nothing}${st.at === 'password' && sv ? passwordForm(sv, tp('This server opens a console only after a full sign-in, not for the app’s key.', '呢部伺服器要完整登入先開主控台，app 條鎖匙唔得。'), () => { goFull(s, true); now()?.again(); }) : nothing}
    ${st.at === 'ended' ? note(st.why ? 'bad' : 'plain', html`<strong>${tp('The screen is closed', '畫面關咗')}</strong>${st.why ? html`<div>${user(st.why)}</div>` : nothing}`, btn(tp('Open it again', '再開'), () => now()?.again(), { kind: 'outlined', icon: 'refresh' })) : nothing}
    <div class="pv-stage" data-state=${st.at}>${e}</div><p class="muted pv-under" role="status"><i class="pv-led ${st.at === 'on' ? 'on' : st.at === 'opening' ? 'mid' : ''}"></i>${st.at === 'on' ? tp('Connected, locked on the way', '連咗，途中有鎖') : st.at === 'opening' ? tp('Opening', '開緊') : tp('Not connected', '未連')}</p></section>`;
}
/** Leaving the page ends the connection: the element is taken off the page then. */
export function screen(s: string, g: Guest): TemplateResult {
  const base = `/nodes/${encodeURIComponent(g.node)}/${g.type}/${g.vmid}`; if (g.status !== 'running') return note('plain', html`<strong>${tp('It is switched off', '佢熄咗')}</strong><div>${tp('Start it to see its screen.', '開咗機先睇到畫面。')}</div>`);
  return consoleView(s, base, g.name, g.type === 'lxc' ? ['text', 'picture'] : ['picture', 'text'], { spice: true, note: g.type === 'qemu' && pick.kind.get(`${s} ${base}`) === 'text' ? note('plain', tp('Text needs a serial port in the machine, under Parts, and a system that uses it.', '文字畫面要部機有序列埠（喺「零件」加），入面個系統亦要識用。')) : nothing });
}
