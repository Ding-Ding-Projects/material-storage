// Shared feedback: snackbars, dialogs, sounds, narration, clipboard and context menus.
import { Aside, onTop } from './layers';
import { menuStays, openedOn } from './focus-owner';
import { zh } from './cantonese';
import { growFrom, opener, shrinkTo } from './motion/grow';
import { focusBack } from './focus-back';
import { timing } from './motion/play';
import { breakWhenGone, pressedRow } from './motion/drama';
import { render, nothing, TemplateResult } from 'lit';
import { newSearch, searchBox, filterBy } from './regex/search-box';
import { settings } from './settings';
import { icon, plain } from './c';
import { history } from './history';
import { t, tf } from './i18n';
import { openModal } from './modal';
import { byFinger } from './fingers';
import { say } from './personal/narrator';
import { skin } from './skin';
import { html, say as worded } from './words';

let toastHost: HTMLElement | null = null;

export function toast(message: string, o: { action?: string; onAction?: () => void; timeout?: number; tone?: 'error' | 'info' } = {}): void {
  message = zh(message);
  o = { ...o, action: zh(o.action) };
  if (skin()) { skin()!.toast(message, o); narrate(message, 'info'); return; }
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toast-host';
    toastHost.setAttribute('role', 'status');
    toastHost.setAttribute('aria-live', 'polite');
    document.body.append(toastHost);
  }
  const el = document.createElement('div');
  el.className = `toast ${o.tone ?? 'info'}`;
  render(html`<span>${message}</span>${o.action ? html`<button class="toast-action" @click=${() => { o.onAction?.(); el.remove(); }}>${o.action}</button>` : nothing}<button class="toast-close" aria-label=${t('action.dismiss')} @click=${() => el.remove()}>×</button>`, el);
  // Older ones make room, so messages never pile up over the page.
  while (toastHost.childElementCount >= (innerWidth < 700 ? 1 : 3)) toastHost.firstElementChild!.remove();
  toastHost.append(el);
  setTimeout(() => el.remove(), o.timeout ?? 5000);
  narrate(message, 'info');
}

/** Takes the messages off the screen, such as when what they speak of was locked. */
export const clearToasts = (): void => { toastHost?.replaceChildren(); };

const EMOJI: Record<string, string> = { confirm: '🤔', danger: '⚠️', info: '💡', success: '🎉', error: '🙈', help: '🧭' };

/** A body that is drawn anew holds something typed, so the lock only puts the dialog aside. Any other question is answered with no. */
export function dialog(title: string, body: TemplateResult | string | (() => TemplateResult), actions: { label: string; value: string; primary?: boolean }[], kind: keyof typeof EMOJI = 'info'): Promise<string> {
  title = zh(title);
  const typed = typeof body === 'function', inside = typeof body === 'function' ? body : ((b) => () => b)(zh(body));
  actions = actions.map((a) => ({ ...a, label: zh(a.label) }));
  return new Promise((resolve) => {
    const from = opener();
    const host = document.createElement('div');
    document.body.append(host);
    const emoji = settings.effective().dialogEmoji && !settings.effective().schoolMode ? html`<span class="dialog-emoji" aria-hidden="true">${EMOJI[kind]}</span>` : nothing;
    // It is the top layer: Escape is its own, not that of what lies under it.
    let down = () => {}, answered = false;
    const aside: Aside = {
      away() { if (!typed) return false; down(); render(nothing, host); host.remove(); return true; },
      // A press just before the lock may still have answered it meanwhile.
      back() { if (answered) return; document.body.append(host); show(); },
      end() { resolve('cancel'); },
    };
    const close = (v: string) => { answered = true; down(); resolve(v); if (plain()) shrinkTo(host.querySelector('dialog'), 'dialogs', from); host.remove(); };
    const show = () => {
      down = onTop(host, () => close('cancel'), undefined, aside);
      if (plain()) {
        render(html`<dialog open class="plain-dialog" @cancel=${() => close('cancel')}><h2>${emoji}${title}</h2><div>${inside()}</div><div class="actions">${actions.map((a) => html`<button class="plain-btn" @click=${() => close(a.value)}>${a.label}</button>`)}</div></dialog>`, host);
        (host.querySelector('dialog') as HTMLDialogElement)?.focus();
        return;
      }
      render(html`<md-dialog open @closed=${(e: Event) => close((e.target as any).returnValue || 'cancel')}>
        <div slot="headline">${emoji}${title}</div>
        <form slot="content" id="dlg-form" method="dialog">${inside()}</form>
        <div slot="actions">${actions.map((a) => a.primary
          ? html`<md-filled-button class=${kind === 'info' ? 'shine' : ''} form="dlg-form" value=${a.value}>${a.label}</md-filled-button>`
          : html`<md-text-button form="dlg-form" value=${a.value}>${a.label}</md-text-button>`)}</div>
      </md-dialog>`, host);
      growDialog(host.querySelector('md-dialog'), from);
    };
    show();
  });
}

/** md-dialog runs its own script animation, so it is told what to play. */
function growDialog(el: any, from: DOMRect | null): void {
  if (!el) return;
  const t = timing('dialogs');
  // Without motion md-dialog must not animate either.
  if (!t) { el.quick = true; return; }
  const dx = from ? from.left + from.width / 2 - innerWidth / 2 : 0;
  const dy = from ? from.top + from.height / 2 - innerHeight / 2 : 24;
  const away = `translate(${dx}px, ${dy}px) scale(.3)`;
  const o = { duration: t.duration, easing: t.easing };
  const fade = { duration: t.duration * 0.7, easing: 'linear' };
  el.getOpenAnimation = () => ({ dialog: [[[{ transform: away }, { transform: 'none' }], o]], scrim: [[[{ opacity: 0 }, { opacity: 0.32 }], fade]], container: [[[{ opacity: 0 }, { opacity: 1 }], fade]] });
  el.getCloseAnimation = () => ({ dialog: [[[{ transform: 'none' }, { transform: away }], o]], scrim: [[[{ opacity: 0.32 }, { opacity: 0 }], fade]], container: [[[{ opacity: 1 }, { opacity: 0 }], o]], headline: [[[{ opacity: 1 }, { opacity: 0 }], fade]], content: [[[{ opacity: 1 }, { opacity: 0 }], fade]], actions: [[[{ opacity: 1 }, { opacity: 0 }], fade]] });
}

export async function confirm(title: string, body: string, yes = t('action.continue')): Promise<boolean> {
  const row = pressedRow();
  const ok = (await dialog(title, body, [{ label: t('action.cancel'), value: 'cancel' }, { label: yes, value: 'ok', primary: true }], 'confirm')) === 'ok';
  if (ok) breakWhenGone(row);
  return ok;
}

/** Asks for a piece of text in a dialog; resolves to the text, or null if the person cancels. */
export async function promptText(title: string, initial = ''): Promise<string | null> {
  let value = initial;
  const body = () => html`<label class="plain-field prompt-field"><span>${title}</span><textarea rows="6" .value=${value} @input=${(e: Event) => { value = (e.target as HTMLTextAreaElement).value; }}></textarea></label>`;
  return (await dialog(title, body, [{ label: t('action.cancel'), value: 'cancel' }, { label: t('action.save'), value: 'ok', primary: true }], 'info')) === 'ok' ? value.trim() : null;
}

/**
 * Two-key confirmation for destructive actions: the person turns two keys, then holds the button.
 * One of them alone does nothing. `name` says which thing it is, when the title does not.
 */
export function superConfirm(what: string, name: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    const keys = [false, false];
    let result = false;
    let timer: number | undefined;
    const title = `${action} ${what}?`;
    const row = pressedRow();
    const ready = () => keys[0] && keys[1];
    const release = () => { clearTimeout(timer); document.querySelector('.super-confirm .hold-btn')?.classList.remove('holding'); };
    const arm = (e: Event) => { if (!ready()) return; release(); (e.currentTarget as HTMLElement).classList.add('holding'); timer = window.setTimeout(() => { result = true; modal.close(); }, 2000); };
    const turn = (i: number) => { release(); keys[i] = !keys[i]; sound('toggle'); modal.redraw(); };
    const key = (i: number) => html`<button type="button" class="turn-key" aria-pressed=${String(keys[i])} ?autofocus=${i === 0} @click=${() => turn(i)}><span class="turn-key-ic" aria-hidden="true">${KEY}</span><span>${tf('confirm.key', { n: i + 1 })}</span><small>${keys[i] ? t('confirm.turned') : t('confirm.turn')}</small></button>`;
    const modal = openModal(() => html`
        <h2>${settings.effective().dialogEmoji ? '⚠️ ' : ''}${title}</h2>
        ${name ? html`<p class="super-name" data-user-text><strong>${name}</strong></p>` : nothing}
        <p>${t('confirm.lost')}</p>
        <div class="turn-keys" role="group" aria-label=${t('confirm.keys')}>${key(0)}${key(1)}</div>
        <div class="actions row">
          <button class="plain-btn" @click=${() => modal.close()}>${t('action.cancel')}</button>
          <button class="hold-btn" ?disabled=${!ready()}
            @pointerdown=${arm} @pointerup=${release} @pointerleave=${release} @pointercancel=${release} @blur=${release}
            @keydown=${(e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) arm(e); }}
            @keyup=${release}>${tf('confirm.hold', { action: action.toLowerCase() })}</button>
          <span class="why" role="status">${ready() ? t('confirm.now') : t('confirm.why')}</span>
        </div>`, { label: title, className: 'super-confirm', alert: true, stays: false, onClose: () => { clearTimeout(timer); if (result) breakWhenGone(row); resolve(result); } });
  });
}
/** Drawn here, so it is there without the icon font too. */
const KEY = html`<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="12" r="4"></circle><path d="M11 12h10M17 12v4M21 12v3"></path></svg>`;

export async function copy(text: string, what = 'Text'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    sound('success');
    toast(`${what} copied`);
  } catch {
    toast(`${t('copy.failed')} ${text}`, { tone: 'error', timeout: 10000 });
  }
}

// Short synthesised cues. Each one is a gentle two-note chime, never a buzzer.
let audio: AudioContext | null = null;
const CUES: Record<string, [number, number][]> = {
  success: [[660, 0], [880, 0.08]], open: [[520, 0]], error: [[330, 0], [262, 0.1]], tada: [[523, 0], [659, 0.08], [784, 0.16], [1047, 0.24]], invalid: [[300, 0], [300, 0.12]], toggle: [[720, 0]],
};
export function sound(name: keyof typeof CUES): void {
  const s = settings.effective();
  if (!s.sounds || s.adhd.lowStimulation) return;
  try {
    audio ??= new AudioContext();
    const t0 = audio.currentTime;
    for (const [freq, at] of CUES[name]) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.08, t0 + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.25);
      o.connect(g).connect(audio.destination);
      o.start(t0 + at);
      o.stop(t0 + at + 0.3);
    }
  } catch {
    /* no audio device: visible feedback is already complete */
  }
}

// Narration: one utterance at a time, rate-limited per category, off unless the person turns it on.
export function voices(): SpeechSynthesisVoice[] {
  return typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices();
}
export function pickVoice(lang: 'en' | 'yue'): SpeechSynthesisVoice | undefined {
  const s = settings.effective();
  const want = lang === 'en' ? s.narrationVoiceEn : s.narrationVoiceYue;
  const list = voices();
  if (want) { const v = list.find((x) => x.voiceURI === want); if (v) return v; }
  return lang === 'en' ? list.find((v) => v.lang.startsWith('en')) : list.find((v) => /^(yue|zh-HK)/i.test(v.lang));
}
export function narrate(text: string, category = 'info'): void {
  say(text, category);
}

// Context menus: every element can be right-clicked. Items show their keyboard shortcut.
/** Entries with the same `group` fold into one line with that name. `groupIcon` on the first of them is its picture. */
export interface MenuItem { label: string; icon?: string; shortcut?: string; run: () => void; disabled?: string; group?: string; groupIcon?: string }
let menuHost: HTMLElement | null = null, menuOff: (() => void) | null = null;
export function contextMenu(x: number, y: number, items: MenuItem[], look = '', about?: unknown): void {
  items = items.map((i) => ('label' in i ? { ...i, label: zh(i.label), group: zh(i.group) } : i));
  if (skin()) { skin()!.menu(items); return; }
  menuOff?.(); menuHost?.remove();
  const before = document.activeElement as HTMLElement | null;
  const host = (menuHost = document.createElement('div'));
  host.className = `context-menu ${look}`.trim();
  const back = focusBack(openedOn(host, before));
  const state = newSearch();
  // The menu grows from what opened it and goes back there.
  const from = opener() ?? new DOMRect(x, y, 1, 1);
  let off: ((e: Event) => void) | null = null;
  const close = (restore = true) => {
    if (host.isConnected) shrinkTo(host, 'menus', from);
    host.remove(); down(); menuOff = null; removeEventListener('hashchange', moved);
    if (off) document.removeEventListener('pointerdown', off, true);
    if (restore) back();
  };
  const moved = () => { if (!menuStays(host)) close(false); };
  let unfolded = '';
  const entry = (i: MenuItem, inside = false) => html`<button role="menuitem" class=${inside ? 'inside' : ''} ?disabled=${!!i.disabled} title=${i.disabled ?? nothing} aria-keyshortcuts=${i.shortcut ? i.shortcut.replace('Ctrl', 'Control') : nothing} @click=${() => { close(); i.run(); }}>${i.icon && !plain() ? icon(i.icon) : nothing}<span>${i.label}</span>${i.shortcut ? html`<kbd>${i.shortcut}</kbd>` : nothing}</button>`;
  const fold = (name: string) => { unfolded = unfolded === name ? '' : name; draw(); place(); };
  // A search looks through everything. Without one, each group is a line that opens, one at a time.
  const lines = (l: MenuItem[]) => { const done = new Set<string>(); return l.map((i) => {
    const mine = i.group && !state.text ? l.filter((x) => x.group === i.group) : []; if (mine.length < 2) return entry(i); if (done.has(i.group!)) return nothing; done.add(i.group!); const on = unfolded === i.group;
    return html`<button role="menuitem" class="fold" data-fold=${i.group!} aria-expanded=${String(on)} @click=${() => fold(i.group!)}>${i.groupIcon && !plain() ? icon(i.groupIcon) : nothing}<span>${i.group}</span>${plain() ? html`<b aria-hidden="true">${on ? '-' : '+'}</b>` : icon(on ? 'expand_less' : 'expand_more')}</button>${on ? mine.map((x) => entry(x, true)) : nothing}`; }); };
  const draw = () => {
    const found = filterBy(state, items, (i) => i.label, draw);
    render(html`${about ?? nothing}${searchBox({ label: t('menu.filter'), state, onChange: draw, small: true })}
      <p class="sr-only" role="status">${tf('menu.count', { count: found.items.length })}</p>
      <div role="menu">${lines(found.items)}</div>
      ${found.items.length || found.pending || found.error ? nothing : html`<p class="help">${t('menu.noMatch')}</p>`}`, host);
  };
  // Escape empties the filter first, then closes.
  const escape = () => { if (state.text) { state.text = ''; draw(); if (!byFinger()) host.querySelector<HTMLElement>('input')?.focus(); } else close(); };
  draw();
  document.body.append(host);
  // An open dropdown lies above the whole page, so a menu of its search field has to go up there too.
  if (before?.shadowRoot && document.querySelector('mr-select[open]')) { host.popover = 'manual'; host.showPopover?.(); }
  const down = (menuOff = onTop(host, escape, () => close(false)));
  // Its own size, not the size it has while it still grows.
  // Wrapped labels and the filter box can make a menu taller than the window.
  Object.assign(host.style, { boxSizing: 'border-box', maxHeight: 'calc(100vh - 16px - var(--edge-top) - var(--edge-bottom))', overflowY: 'auto' });
  const edge = parseFloat(getComputedStyle(document.querySelector('.app') ?? document.body).paddingTop) || 0; // the clock of a phone
  const place = () => { host.style.left = `${Math.max(8, Math.min(x, innerWidth - host.offsetWidth - 8))}px`; host.style.top = `${Math.max(8 + edge, Math.min(y, innerHeight - host.offsetHeight - 8 - edge / 2))}px`; };
  place();
  // It belongs to the page it was opened on. A press that brings that page to the front changes the address as well.
  addEventListener('hashchange', moved);
  growFrom(host, 'menus', from);
  // The filter can only take the focus once it has drawn itself.
  const field = host.querySelector('input, md-outlined-text-field') as (HTMLElement & { updateComplete?: Promise<unknown> }) | null;
  // Under a finger the menu itself takes the focus, and the keyboard stays away until the field is tapped.
  const finger = byFinger(), first = () => { if (finger) { host.tabIndex = -1; host.focus({ preventScroll: true }); } else field?.focus(); };
  first();
  void field?.updateComplete?.then(() => { if (host.isConnected) place(); if (host.isConnected && !host.contains(document.activeElement)) first(); });
  off = (e: Event) => { if (!host.contains(e.target as Node)) close(false); };
  document.addEventListener('pointerdown', off, true);
  host.addEventListener('keydown', (e) => {
    const btns = [...host.querySelectorAll('[role="menuitem"]:not([disabled])')] as HTMLElement[];
    const i = btns.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); escape(); }
    if (e.key === 'ArrowDown') { btns[(i + 1) % btns.length]?.focus(); e.preventDefault(); }
    const head = btns[i]?.dataset.fold, shut = e.key === (document.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft'), opens = e.key === (document.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
    if (head && ((opens && unfolded !== head) || (shut && unfolded === head))) { fold(head); e.preventDefault(); }
    if (!head && shut && btns[i]?.classList.contains('inside')) { const was = unfolded; fold(was); [...host.querySelectorAll<HTMLElement>('.fold')].find((b) => b.dataset.fold === was)?.focus(); e.preventDefault(); }
    // Up from the first entry leads back to the search.
    if (e.key === 'ArrowUp') { (i === 0 ? host.querySelector<HTMLElement>('.search-row input') : btns[i < 0 ? btns.length - 1 : i - 1])?.focus(); e.preventDefault(); }
    if (e.key === 'Enter' && (e.target as HTMLElement).matches('.search-row input') && state.text) { btns[0]?.click(); e.preventDefault(); }
  });
}

// Making one of these takes longer than using it a hundred times, and a list shows hundreds of times. They are made anew
// every minute, because the computer may have moved to another time zone meanwhile.
const clocks = new Map<string, Intl.DateTimeFormat>(); let clocksAt = 0;
function clockFor(zone: string, clock: string): Intl.DateTimeFormat {
  const at = Date.now(), k = `${zone} ${clock}`; if (Math.abs(at - clocksAt) > 60_000) { clocks.clear(); clocksAt = at; }
  let f = clocks.get(k); if (!f) clocks.set(k, f = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone === 'device' ? undefined : zone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: clock === '12' ? 'h12' : 'h23',
    timeZoneName: 'short',
  }));
  return f;
}
/**
 * The one way to show a time. Uses the chosen zone (America/Toronto unless changed) and a 24-hour
 * clock unless the person picks 12-hour. Takes milliseconds.
 */
export function formatTime(ms: number, o: { date?: boolean; seconds?: boolean; zone?: boolean } = {}): string {
  const s = settings.effective();
  const { date = true, seconds = false, zone = true } = o;
  const parts = clockFor(s.timeZone, s.clock).formatToParts(new Date(ms));
  const p = (type: Intl.DateTimeFormatPartTypes) => parts.find((x) => x.type === type)?.value ?? '';
  const half = s.clock === '12' ? (/^p/i.test(p('dayPeriod')) ? ' PM' : ' AM') : '';
  const time = `${p('hour')}:${p('minute')}${seconds ? ':' + p('second') : ''}${half}`;
  return [date ? `${p('year')}-${p('month')}-${p('day')}` : '', time, zone ? p('timeZoneName') : ''].filter(Boolean).join(' ');
}

export function relTime(seconds: number): string {
  if (!seconds) return '';
  const d = Date.now() / 1000 - seconds;
  if (d < 60) return 'just now';
  if (d < 3600) return worded`${Math.floor(d / 60)} min ago`;
  if (d < 86400) return worded`${Math.floor(d / 3600)} h ago`;
  if (d < 86400 * 30) return worded`${Math.floor(d / 86400)} days ago`;
  return formatTime(seconds * 1000);
}

export function record(kind: string, detail: string): void {
  if (kind === 'setting' && history.justTracked()) return;
  history.add(kind, detail);
}
