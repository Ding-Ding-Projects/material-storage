// A person can load a file with their own words for things. It has to hold for every word of the app: pages, menus, messages,
// labels that are only read out, and parts that are written next year. So the words are put in at the one place that all of them
// pass: where a text arrives in the document. This happens before the screen is drawn, so nothing flickers.
//
// What a person wrote stays as it is: fields, documents, code, and everything marked with data-user-text. Names of files are
// known to vocab.ts. Text that leaves the app, such as a copied address or a shared page, is made elsewhere and stays plain.
import { applyVocabulary, loadVocabulary } from './vocab';
import { settings } from './settings';
import { tp } from './i18n';

/** Nothing in here belongs to the app's own wording. */
export const THEIRS = '[data-user-text], [translate=no], code, pre, kbd, samp, script, style, textarea, md-icon, [contenteditable]:not([contenteditable=false])';
const SPOKEN = ['aria-label', 'title', 'placeholder', 'alt', 'label', 'data-label', 'supporting-text', 'aria-description', 'aria-roledescription', 'aria-valuetext'];
type Kept = { from: string; to: string };
const texts = new WeakMap<Text, Kept>(), labels = new WeakMap<Element, Map<string, Kept>>();
let on = false, anew = false;

/** An element in the shadow of another one belongs to the same page, so the search goes on outside. */
const theirs = (el: Element | null): boolean => { for (let e = el; e;) { if (e.closest(THEIRS)) return true; const r = e.getRootNode(); e = r instanceof ShadowRoot ? r.host : null; } return false; };
function word(n: Text): void {
  const was = texts.get(n), now = n.data; if (was && now === was.to && !anew) return;
  const from = was && now === was.to ? was.from : now, to = on && /\S/.test(from) && !theirs(n.parentElement) ? applyVocabulary(from) : from;
  if (to !== from) texts.set(n, { from, to }); else if (was) texts.delete(n); if (to !== now) n.data = to;
}
function label(el: Element, name: string): void {
  const now = el.getAttribute(name); if (now === null) return; const mine = labels.get(el), was = mine?.get(name); if (was && now === was.to && !anew) return;
  const from = was && now === was.to ? was.from : now, to = on && !theirs(el) ? applyVocabulary(from) : from;
  if (to !== from) { if (mine) mine.set(name, { from, to }); else labels.set(el, new Map([[name, { from, to }]])); } else mine?.delete(name); if (to !== now) el.setAttribute(name, to);
}
/** The buttons and fields of Material keep their spoken label under another name, and give it back when they are asked for the usual one. */
const HELD = 'data-aria-label';
function all(n: Node): void {
  if (n.nodeType === 3) { word(n as Text); return; } if (n.nodeType !== 1 && n.nodeType !== 11 && n.nodeType !== 9) return;
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let x: Node | null = w.currentNode; x; x = w.nextNode()) if (x.nodeType === 3) word(x as Text); else if (x.nodeType === 1) { const e = x as Element; for (const a of SPOKEN) if (e.hasAttribute(a) || (a === 'aria-label' && e.hasAttribute(HELD))) label(e, a); if (e.shadowRoot) all(e.shadowRoot); }
}
const see = (l: MutationRecord[]): void => { if (on) for (const m of l) if (m.type === 'childList') m.addedNodes.forEach(all); else if (m.type === 'characterData') word(m.target as Text); else label(m.target as Element, m.attributeName === HELD ? 'aria-label' : m.attributeName!); };
const watcher = typeof MutationObserver === 'function' ? new MutationObserver(see) : undefined;
const watch = (n: Node): void => { watcher?.observe(n, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: [...SPOKEN, HELD] }); };
/** Once more from the top: a file was loaded or taken away, or School mode, which shows plain words, was switched. */
export function wordsAgain(): void {
  const now = !!loadVocabulary() && !settings.effective().schoolMode; if (!now && !on) return; on = now; anew = true;
  try { all(document.documentElement); } finally { anew = false; }
}
/** Puts in everything that is still waiting, for a check that looks right after a change. */
export const settleWords = (): void => { see(watcher?.takeRecords() ?? []); };

/** What the computer shows by itself never passes the page, so it gets its words from here. */
function outside(): void {
  (globalThis as any).materialStorage?.words?.(Object.fromEntries(Object.entries({
    tray: tp('Material Storage: your drive is on', 'Material Storage：你個磁碟開緊'), open: tp('Open Material Storage', '打開 Material Storage'), quit: tp('Quit and turn the drive off', '結束同閂咗個磁碟'),
    editor: tp('Choose your editor program', '揀你嘅編輯程式'), start: tp('Start this download?', '開始下載？'), done: tp('The download is here', '下載好咗'),
  }).map(([k, v]) => [k, applyVocabulary(v)])));
}
export function startOwnWords(): void {
  (globalThis as any).storageWords = (l: string[]) => l.map(applyVocabulary);
  // Parts with a shadow of their own, the buttons and fields among them, are seen from their first letter on.
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (this: Element, o: ShadowRootInit) { const r = attach.call(this, o); watch(r); return r; };
  watch(document.documentElement); const look = (): void => { wordsAgain(); outside(); }; addEventListener('vocabulary-changed', look); settings.subscribe(look); look();
}
