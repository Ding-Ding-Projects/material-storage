// How a document is reached and how it is left: its tab, a new one, and saving before anything that would end it.
import { askFiles } from '../files/picker';
import { TemplateResult } from 'lit';
import { html } from '../words';
import { tp } from '../i18n';
import { redraw } from '../load';
import { settings } from '../settings';
import { confirm, toast } from '../ui';
import { beforeLeaving, call, inApp } from '../files/client';
import { act, me, open, stampNow, watch } from '../files/state';
import { askLine, askName } from '../files/dialogs';
import { beforeClosing, isIn, NOOK, note, whenClosed } from '../files/nook';
import { closeTab, dropTabs, guardTabs, nameDocuments, renameTab } from '../tabs';
import type { Asks } from './engine';
import type { Session } from './session';
import { waiting } from './alive';
import type { View } from './frame';
import { autosave } from './autosave';

const views = new Map<string, View>();
const mine = (v: View) => v.session.account === (me().email ?? '');
const all = () => [...views.values()].filter(mine);

const ask: Asks = {
  text: askLine,
  picture: async () => { const [f] = await askFiles({ accept: 'image/png,image/jpeg,image/gif,image/bmp,image/webp' }); return f ? new Uint8Array(await f.arrayBuffer()) : null; },
  say: (message) => toast(message, { tone: 'error' }),
};

/** The words went into a second file. Said wherever the person is, as the note on the page may not be seen. */
function tellBoth(s: Session): void {
  const b = s.bothKept, id = s.id;
  if (b) toast(tp(`“${b.name}” was changed elsewhere. Your words are in “${s.name}”.`, `「${b.name}」喺第二度改過。你寫嘅嘢喺「${s.name}」。`), { timeout: 15_000, action: tp('Open', '打開'), onAction: () => { location.hash = `#/doc/${id}`; } });
}

/** The editor is fetched when a document is first opened. Its page stands at once and is filled when it has come. */
type Editor = [typeof import('./frame'), typeof import('./session')];
let editor: Editor | undefined;
const pages = new Map<string, HTMLDivElement>();

/** The tab follows the words into their second file. Writing goes on: the focus, the caret and the scrolling stay. */
function follow(view: View): void {
  const s = view.session, from = view.tab, to = s.id;
  // Closed, locked or already there.
  if (from === to || views.get(from) !== view) return;
  const focus = document.activeElement as HTMLElement | null, caret = focus && s.sheet.contains(focus) ? s.doc?.hold() : undefined;
  const scroll = view.el.querySelector('.dx-scroll'), top = scroll?.scrollTop ?? 0;
  if (isIn(from)) note([{ id: to, in: NOOK } as any]);
  views.delete(from); views.set(to, view); view.tab = to;
  renameTab(`doc/${from}`, `doc/${to}`);
  // The page stands in another panel now, and what is moved in a page loses the focus.
  if (caret) caret(); else if (focus?.isConnected && focus !== document.activeElement) focus.focus({ preventScroll: true });
  if (scroll) scroll.scrollTop = top;
  if (!view.closing) tellBoth(s);
}

function create(id: string, el: HTMLDivElement, [{ View }, { Session }]: Editor): View {
  let view: View;
  const account = me().email ?? '';
  const session: Session = new Session(id, account, {
    redraw: () => view.redraw(),
    // A word being composed is finished first: taking the page to its new tab would cut it short.
    moved: () => (session.doc ? session.doc.written(() => follow(view)) : follow(view)),
    ask, autosave,
    open: (): boolean => open() && (me().email ?? '') === account,
  });
  view = new View(session, el);
  view.tab = id;
  view.gone = () => close(view);
  views.set(id, view);
  view.draw();
  // The tab takes the name of the file once it is known.
  void session.load().then(() => { view.draw(); redraw(); });
  return view;
}

function fetchEditor(id: string): HTMLDivElement {
  const there = pages.get(id);
  if (there) return there;
  const el = document.createElement('div');
  el.className = 'dx-host';
  el.innerHTML = '<p class="dx-board" role="status"></p>';
  el.firstElementChild!.textContent = tp('Opening', '開緊');
  pages.set(id, el);
  void Promise.all([import('./frame'), import('./session')]).then((got) => {
    editor = got;
    pages.delete(id);
    // Left, locked or signed out while it was coming: the page is made when it is asked for again.
    if (!open() || views.has(id)) return void redraw();
    el.replaceChildren();
    create(id, el, got);
    redraw();
  }, () => { pages.delete(id); el.firstElementChild!.textContent = tp('The editor could not be loaded. Check the connection and open the file again.', '編輯器載入唔到。睇下個網絡，再打開個檔案。'); });
  return el;
}

function close(v: View): void {
  views.delete(v.tab);
  v.dispose();
  v.session.destroy();
  closeTab(`doc/${v.tab}`);
}

/** The page of one document. The same window is handed back each time, so nothing written in it is drawn over. */
export function docPage(id: string): TemplateResult {
  if (!id || !open()) return html``;
  let view = views.get(id);
  if (view && !mine(view)) { if (view.session.dirty) return html`<p class="dx-board">${tp('This document has unsaved changes from another account. Sign in there to keep them.', '呢份文件有另一個戶口未儲存嘅改動，登入返嗰個戶口先留得低。')}</p>`; view.dispose(); view.session.destroy(); views.delete(id); view = undefined; }
  if (!view && !editor) return html`${fetchEditor(id)}`;
  view ??= create(id, document.createElement('div'), editor!);
  view.redraw();
  return html`${view.el}`;
}

/** A file has one name, also where two languages are shown. */
const untitled = (end: string) => `${settings.effective().language === 'yue' ? '未命名' : 'Untitled'}.${end}`;
/** A new, empty document in a folder, opened at once. */
export const newDocument = (parent: string): Promise<void> => makeFile(parent, 'docx', tp('New document', '新文件'), untitled('docx'), async () => (await import('./empty')).emptyDocument());
/** A new, empty workbook with one sheet. */
export const newSheet = (parent: string): Promise<void> => makeFile(parent, 'xlsx', tp('New sheet', '新試算表'), untitled('xlsx'), async () => (await import('./sheet-engine')).emptyWorkbook());
/** A new presentation with one empty title slide. */
export const newSlides = (parent: string): Promise<void> => makeFile(parent, 'pptx', tp('New slides', '新簡報'), untitled('pptx'), async () => (await import('./deck/empty')).emptySlides());
async function makeFile(parent: string, kind: string, title: string, first: string, empty: () => Promise<Uint8Array>): Promise<void> {
  const typed = await askName(title, first, true);
  if (!typed) return;
  const name = new RegExp(`\\.${kind}$`, 'i').test(typed) ? typed : `${typed}.${kind}`;
  const taken = await act<string[]>('clashes', { parent, names: [name] });
  if (taken?.length) { toast(tp('There is already a file with that name here.', '呢度已經有個同名嘅檔案。'), { tone: 'error' }); return; }
  const r = await act<{ id: string }>('write', { parent, name, bytes: await empty() });
  if (r?.id) { if (isIn(parent)) note([{ id: r.id, in: NOOK } as any]); location.hash = `#/doc/${r.id}`; }
}

/** What the command search offers while a document is in front. */
export function documentCommands(): { id: string; label: string; run: () => void }[] {
  const id = /^#\/doc\/([^/]+)/.exec(location.hash)?.[1], view = id ? views.get(decodeURIComponent(id)) : undefined;
  // An action with a list to pick from is one command for each thing in the list.
  return view && mine(view) ? view.actions().filter((a) => !a.off).flatMap((a) => (a.choices
    ? a.choices.map(([value, label]) => ({ id: `${a.id}-${value}`, label: `${a.label}: ${label}`, run: () => a.run(value) }))
    : [{ id: a.id, label: a.label, run: () => a.run() }])) : [];
}

/** Saves what it can, and in any case makes sure the safe copy is there. */
async function secure(s: Session): Promise<boolean> {
  const safe = await s.keep();
  // A save that hangs must not keep the files from locking: the safe copy is already written.
  const saved = await Promise.race([s.save(), new Promise<boolean>((ok) => { setTimeout(() => ok(false), 10_000); })]);
  return saved || safe || !s.exposed;
}

function closing(key: string): boolean {
  if (!key.startsWith('doc/')) return true;
  const id = key.slice(4), view = views.get(id);
  if (!view) return true;
  const s = view.session;
  s.settle();
  if (!s.dirty || !mine(view)) { if (!s.dirty) { views.delete(id); view.dispose(); s.destroy(); if (view.tab !== s.id) tellBoth(s); } return true; }
  void (async () => {
    view.closing = true;
    // Told after the tab has gone, so no later message covers this one.
    if (await s.save() && !s.dirty) { close(view); tellBoth(s); return; }
    view.closing = false;
    const safe = await s.keep();
    const yes = await confirm(safe ? tp('It is not saved yet', '未儲存到') : tp('What you wrote would be lost', '你寫嘅嘢會冇咗'),
      safe ? tp('A locked safe copy stays on this computer. It comes back when the file is opened again.', '上咗鎖嘅安全副本會留喺呢部機，再打開個檔案就返嚟。') : tp('It could not be saved, and no safe copy could be written.', '儲存唔到，安全副本亦寫唔到。'), tp('Close it anyway', '照閂'));
    if (yes) { close(view); tellBoth(s); }
  })();
  return false;
}

let started = false;
export function startDocuments(): void {
  if (started) return; started = true;
  nameDocuments((id) => views.get(id)?.session.name);
  guardTabs(closing);
  beforeLeaving(async (op, agreed) => {
    const saved: Session[] = [];
    const release = async () => { for (const s of saved) await s.release(); };
    for (const v of all()) {
      const s = v.session;
      s.settle();
      if (!s.dirty || agreed.has(`${s.id} ${s.edits}`)) continue;
      s.held = op === 'signOut';
      const safe = await secure(s);
      if (!s.dirty) { saved.push(s); continue; }
      // Locking never waits on a question: what could not be kept stays in memory until the files are open again.
      if (op === 'signOut') {
        if (!(await confirm(tp(`${s.name} is not saved`, `${s.name} 未儲存`), safe ? tp('A locked safe copy stays on this computer. It comes back when you sign in here with this account again.', '上咗鎖嘅安全副本會留喺呢部機，用呢個戶口喺度再登入就返嚟。') : tp('It could not be saved, and what you wrote would be lost.', '儲存唔到，你寫嘅嘢會冇咗。'), tp('Sign out anyway', '照登出')))) {
          s.held = false; await release();
          throw new Error(tp('Nothing was signed out.', '冇登出到。'));
        }
        agreed.add(`${s.id} ${s.edits}`);
      }
    }
    return saved.length ? release : undefined;
  });
  // The private vault: what is written in it is kept before it closes, and then its pages and tabs are gone.
  beforeClosing(async (own) => { for (const v of all()) { v.session.settle(); if (own(v.session.id) && v.session.dirty) await secure(v.session); } });
  whenClosed(() => {
    const at = /^#\/doc\/([^/]+)/.exec(location.hash)?.[1];
    for (const [id, v] of [...views]) if (isIn(id) || isIn(v.session.id)) { views.delete(id); pages.delete(id); v.dispose(); v.session.destroy(); }
    if (at && isIn(decodeURIComponent(at))) location.replace('#/vault');
    dropTabs((k) => k.startsWith('doc/') && isIn(k.slice(4)));
  });
  let was = false, stamp = stampNow(), account = '';
  watch(() => {
    const now = open();
    if (!now) {
      // Locked or signed out: pages that are all saved are taken out of memory. The others wait.
      for (const [id, v] of views) if ((v.session.settle(), !v.session.dirty)) { views.delete(id); v.dispose(); v.session.destroy(); } else v.dispose();
    } else if (!was || account !== me().email) {
      for (const v of all()) if (v.session.dirty) void v.session.save();
      void remind();
    } else if (stamp !== stampNow()) for (const v of all()) void v.session.look();
    was = now; account = me().email ?? ''; stamp = stampNow();
    for (const v of views.values()) v.redraw();
  });
  let frame = 0;
  document.addEventListener('selectionchange', () => { frame ||= requestAnimationFrame(() => { frame = 0; const at = getSelection()?.anchorNode; for (const v of views.values()) if (at && v.session.sheet.contains(at)) v.draw(); }); });
  const flush = () => { for (const v of all()) if ((v.session.settle(), v.session.dirty)) { void v.session.keep(); if (autosave()) void v.session.save(); } };
  // Leaving the document for another page, another program, or another window.
  addEventListener('hashchange', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('pagehide', flush);
  // A browser asks before the tab goes. The desktop app closes at once, with the safe copy sent on its way.
  addEventListener('beforeunload', (e) => { for (const v of all()) v.session.settle(); const unsaved = all().filter((v) => v.session.dirty); for (const v of unsaved) void v.session.keep(); if (unsaved.length && !inApp()) { e.preventDefault(); e.returnValue = ''; } });
  addEventListener('resize', () => { for (const v of views.values()) v.redraw(); });
  // The keys of the editor also work when the focus is on the app around it.
  addEventListener('keydown', (e) => { const id = /^#\/doc\/([^/]+)/.exec(location.hash)?.[1], view = id ? views.get(decodeURIComponent(id)) : undefined; if (view && !e.defaultPrevented && !view.el.contains(e.target as Node) && !(e.target as Element).closest?.('input, textarea, select, [contenteditable]') && !document.querySelector('.scrim, .context-menu, .f-viewer, .deck-show') && mine(view) && open()) view.keys(e); });
  // The browser's own print command prints the document in front, not the app around it.
  addEventListener('beforeprint', () => { const id = /^#\/doc\/([^/]+)/.exec(location.hash)?.[1], view = id ? views.get(decodeURIComponent(id)) : undefined; if (view && mine(view) && open()) view.preparePrint(); });
  // A keyboard on a phone covers the foot of the window: the tools stay above it.
  const seen = globalThis.visualViewport;
  const lift = () => document.documentElement.style.setProperty('--dx-keyboard', `${Math.max(0, Math.round(innerHeight - seen!.height - seen!.offsetTop))}px`);
  seen?.addEventListener('resize', lift);
  seen?.addEventListener('scroll', lift);
  // The white paper switch is only there in a dark theme.
  if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { for (const v of views.values()) v.redraw(); });
}

/** After a start or an unlock, says which documents hold words that never reached their file. */
async function remind(): Promise<void> {
  const left = (await waiting().catch(() => [])).filter((d) => !views.has(d.id));
  if (!left.length) return;
  const d = left[0];
  toast(tp(left.length === 1 ? `Unsaved changes in ${d.name} were kept.` : `Unsaved changes in ${left.length} documents were kept.`, left.length === 1 ? `${d.name} 未儲存嘅改動留低咗。` : `${left.length} 份文件未儲存嘅改動留低咗。`), { timeout: 12_000, action: tp('Open', '打開'), onAction: () => { location.hash = `#/doc/${d.id}`; } });
}
