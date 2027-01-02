// The iPhone app's own look. Swift draws the frame, the lists, the photos, the menus and the sheets; this says what is in
// them and does what is pressed. The pages with less to touch stay as they are and stand inside that frame.
import css from '../styles/ios.css?inline';
import { tp, t } from '../i18n';
import { parse, Location } from '../router';
import { redraw } from '../load';
import { applyVocabulary } from '../vocab';
import { settings } from '../settings';
import { prefersDark, reducedMotion } from '../theme';
import { glassFor } from '../glass';
import { wear } from '../skin';
import { allWork } from '../workbar';
import { BOTTOM_BAR, PAGES } from '../pages';
import { SECTIONS, SectionId, sectionTitle } from '../views/settings-items';
import { tabKey, tabTitle } from '../tabs';
import type { MenuItem } from '../ui';
import type { Item } from '../files/client';
import { bytes } from '../kit/format';
import { find } from '../files/pages';
import { look as lookOf } from '../files/view';
import { extOf, shows } from '../files/kinds';
import { onDots } from '../files/dot';
import { blobOf, thumbOf } from '../files/thumb';
import { base64, put } from '../files/phone';
import { view } from '../files/viewer';
import { me } from '../files/state';
import { inside, knock, whenClosed } from '../files/nook';
import { RAINBOW_SECONDS, rainbowStore } from '../personal/picker';
import * as pick from '../files/pick';
import * as a from '../files/actions';
import { hear, here, inOwnWords, say } from './native';
import { forget, Page, pageOf, pressed, show } from './describe';
import { binScreen, folderScreen, home, listScreen, photosScreen, searchScreen, things, when } from './files';
import { drawSheets, fileMenu, holdMenu, menu, menuAnswered, menuBuild, regexHelp, searchSheet, sheetShut } from './menus';
import { moreScreen } from './more';
import { settingsScreen } from './settings';
import { add, person, share } from './top';
import { about } from './about';
import { watchModals } from './over';

/** The pages that the phone draws itself. */
const OWN: Record<string, (l: Location) => Page> = {
  home, files: (l) => folderScreen(l.params[0] || 'root', routeOf(l)), folder: (l) => folderScreen(l.params[0] || 'root', routeOf(l)), recent: () => listScreen('recent'), starred: () => listScreen('starred'), bin: binScreen, photos: photosScreen, search: searchScreen, more: moreScreen, settings: settingsScreen,
};
const routeOf = (l: Location): string => (l.name === 'folder' ? `files/${l.params[0]}` : l.raw.replace(/\/$/, '') || 'home');
const TABS = [...BOTTOM_BAR, 'more'];
const ICON: Record<string, string> = { files: 'folder', more: 'more_horiz' };
const own = (l: Location): boolean => Object.hasOwn(OWN, l.name) && (l.name !== 'settings' || !l.params[0]);

const ROLES = ['bg', 'on', 'on2', 'ln', 'ln2', 'p', 'onp', 'pc', 'onpc', 'sc', 'onsc', 't', 'tc', 'ontc', 'e', 'ec', 'onec', 'g', 's1', 's2', 's3', 's4'];
let told = '', tones = '', bar = '', covered: boolean | undefined, soon: ReturnType<typeof setTimeout> | undefined;
function colours(): void {
  const s = settings.effective(), dark = prefersDark(s), plain = s.look === 'plain', glass = glassFor(s);
  // As the page wears them now, so a moving rainbow and a schedule are in them too.
  const style = document.documentElement.style, worn = Object.fromEntries(ROLES.map((r) => [r, style.getPropertyValue(`--${r}`)]).filter(([, v]) => v));
  const o = { colours: worn, dark, plain, still: reducedMotion(s), solid: glass === 'solid', vibrates: !s.adhd.lowStimulation, scale: s.fontScale, around: RAINBOW_SECONDS[rainbowStore.get().level - 1] }, now = JSON.stringify(o);
  if (now !== tones) { tones = now; say('tones', o); }
}
function foot(): void {
  const l = allWork(), on = l.filter((w) => !w.waiting), one = on[0] ?? l[0];
  const json = JSON.stringify(inOwnWords({
    at: 'home', add: tp('New', '新增'), tabs: TABS.map((id) => { const p = PAGES.find((x) => x.id === id); return { id, title: id === 'more' ? t('shell.more') : t(p!.key), icon: ICON[id] ?? p!.icon }; }),
    work: one && { id: 'work', theirs: l.length === 1 && !one.own, title: l.length > 1 ? tp(`${l.length} things going on`, `做緊 ${l.length} 樣嘢`) : one.title, sub: l.length > 1 ? undefined : one.detail, share: share() },
  }));
  if (json !== bar) { bar = json; say('bar', { json }); }
}
/** At most one drawing for each picture of the screen. */
function later(): void { soon ??= setTimeout(() => { soon = undefined; if (covered) return; foot(); const l = parse(); if (l.name === 'home') show(home()); drawSheets(); }, 120); }

/** The dots of a list move on without the page being drawn by anybody else. What did not change is not sent again. */
let dots: ReturnType<typeof setTimeout> | undefined;
onDots(() => { dots ??= setTimeout(() => { dots = undefined; if (covered !== false) return; const l = parse(); if (own(l)) show({ ...OWN[l.name](l), id: routeOf(l) }); drawSheets(); }, 400); });

let wantsKeys = false, heading = '', headed = 0;
function drawn(l: Location, over: boolean): void {
  colours();
  if (over !== covered) { covered = over; if (over) { told = bar = ''; forget(); things.clear(); } say('gate', { on: over }); }
  if (over) return;
  foot();
  const route = routeOf(l), native = own(l), page = native ? OWN[l.name](l) : undefined;
  if (page) show({ ...page, id: route });
  // The phone is there already and the address follows: what is drawn in between must not lead it back.
  if (heading) { if (route === heading || Date.now() - headed > 1500) heading = ''; else { drawSheets(); return; } }
  if (route !== told) {
    told = route;
    say('at', { route, native, title: named(page?.title ?? titleOf(l), page?.theirs), tab: TABS.includes(route) ? route : undefined, focus: wantsKeys || undefined }); wantsKeys = false;
    requestAnimationFrame(() => requestAnimationFrame(() => say('drawn')));
  } else if (!native) say('title', { route, title: named(titleOf(l)) });
  drawSheets(); drawViewer();
}
const named = (title: string, theirs?: boolean): string => inOwnWords({ title, theirs }).title;
function titleOf(l: Location): string {
  if (l.name === 'settings' && (SECTIONS as readonly string[]).includes(l.params[0])) return sectionTitle(l.params[0] as SectionId);
  const h = document.querySelector<HTMLElement>('#content .dock-page:not([hidden]) :is(.page-header, .f-head) h1')?.textContent?.trim();
  return h && l.params.length ? h : tabTitle(tabKey(l));
}

// ---- Looking at pictures ----
let seen: { list: Item[]; files: Map<string, string> } | undefined;
const asPicture = (x: Item): boolean => x.kind === 'file' && shows(x.name) === 'picture' && !['svg', 'avif'].includes(extOf(x.name)) && x.size > 0 && x.size < 150 << 20;
function look(x: Item, others: Item[]): boolean {
  if (!asPicture(x)) return false;
  const l = others.filter(asPicture); seen = { list: l.some((y) => y.id === x.id) ? l : [x], files: new Map() }; drawViewer(x.id); return true;
}
let viewed = '';
function drawViewer(at?: string): void {
  if (!seen) return;
  if (at === undefined) { const now = new Map(pick.around().map((x) => [x.id, x])); const next = seen.list.map((x) => now.get(x.id) ?? x).filter((x) => !x.trash && (!gone.has(x.id))); seen.list = next; }
  const one = (x: Item) => { const key = `${x.id} ${x.version ?? ''}`; things.set(key, x); return { id: x.id, theirs: true, title: x.name, sub: `${bytes(x.size)}, ${when(x.mtime)}`, icon: 'image', tone: 'red', thumb: key, star: x.star || undefined }; };
  const json = JSON.stringify(inOwnWords({ id: 'viewer', title: '', sub: at, words: { close: t('action.close'), more: tp('More', '更多') }, sections: [{ id: 'l', style: 'photos', items: seen.list.map(one) }], picking: { title: '', done: '', bar: [{ id: 'send', title: tp('Send', '送出'), icon: 'ios_share' }, { id: 'share', title: tp('Share', '分享'), icon: 'link' }, { id: 'star', title: tp('Star', '加星'), icon: 'star' }, { id: 'info', title: tp('Details', '詳情'), icon: 'info' }, { id: 'bin', title: tp('Bin', '垃圾桶'), icon: 'delete' }] } }));
  if (json !== viewed || at !== undefined) { viewed = json; say('viewer', { json }); }
}
const gone = new Set<string>();
function viewerDid(id: string, act: string): void {
  if (act === 'closed') { for (const f of seen?.files.values() ?? []) void (globalThis as any).Capacitor.nativePromise('Storage', 'drop', { id: f }).catch(() => {}); seen = undefined; viewed = ''; gone.clear(); return; }
  const x = seen?.list.find((y) => y.id === id); if (!x) return; const l = [x];
  // What opens something else closes the picture first, so that nothing opens behind it.
  const after = (f: () => unknown) => { say('shutViewer'); setTimeout(f, 320); };
  if (act === 'send') void a.hand(l); else if (act === 'share') after(() => a.share(l)); else if (act === 'star') void a.star(l); else if (act === 'bin') { gone.add(x.id); void a.bin(l); drawViewer(); } else if (act === 'info') after(() => a.details(true, x));
  else if (act === 'more') menu([...a.menuFor(l, 'list').filter((m) => m.icon !== 'open_in_full').map((m) => ({ ...m, run: () => after(m.run) })), { label: tp('Open with every tool', '用齊啲工具打開'), icon: 'open_in_full', run: () => after(() => view(x, seen?.list)) }]);
}
async function full(id: string): Promise<void> { const now = seen, x = now?.list.find((y) => y.id === id); if (!now || !x || now.files.has(id)) return; now.files.set(id, ''); try { const f = await put(await blobOf(x)); now.files.set(id, f); if (seen === now) say('full', { id, file: f }); } catch (e) { now.files.delete(id); console.warn('The picture did not open:', e); } }

async function thumbs(keys: string[]): Promise<void> {
  for (const key of keys) {
    const x = things.get(key); if (!x) { say('thumb', { key }); continue; }
    thumbOf(x, (url) => { if (!url) { say('thumb', { key }); return; } void fetch(url).then((r) => r.arrayBuffer()).then((b) => say('thumb', { key, data: base64(new Uint8Array(b)) })).catch(() => say('thumb', { key })); });
  }
}

// ---- What the phone says ----
const words = new Map<number, () => void>(); let word = 0;
function did(what: string, o: any): void {
  switch (what) {
    case 'press': if (o.section === '@bar' && o.id === '@add') add(); else if (o.section === '@bar' && o.id === '@work') person(); else { if (o.id === '@search') wantsKeys = true; pressed(o.screen, o.section, o.id, o.act); } break;
    case 'swipe': pressed(o.screen, o.section, o.id, `swipe ${o.act}`); break;
    case 'hold': pageOf(o.screen)?.onHold?.(o.id, o.section); break;
    case 'picked': pageOf(o.screen)?.onPicked?.(o.ids); break;
    case 'pickFrom': pageOf(o.screen)?.onPickFrom?.(); break;
    case 'search': if (!searchSheet(o.screen, o.text, o.regex)) pageOf(o.screen)?.search?.onType?.(o.text, o.regex); break;
    case 'refresh': pageOf(o.screen)?.onRefresh?.(); break;
    case 'went': { told = heading = o.route; headed = Date.now(); const to = `#/${o.route}`; if (location.hash !== to) location.hash = to; else redraw(); break; }
    // A tab that was not open yet: where it leads is said back, and the phone goes there then.
    case 'tab': location.hash = `#/${o.tab}`; break;
    case 'top': document.querySelector<HTMLElement>('#content .dock-page:not([hidden])')?.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'again': if (o.tab === 'photos' || o.tab === 'files') void a.ready(); break;
    case 'menu': menuAnswered(o.id, o.pick); break;
    case 'menuBuild': menuBuild(o.id, o.text, o.regex); break;
    case 'word': words.get(o.id)?.(); words.delete(o.id); break;
    case 'thumbs': void thumbs(o.keys); break;
    case 'sheetShut': sheetShut(o.id); break;
    case 'viewer': viewerDid(o.id, o.act); break;
    case 'full': void full(o.id); break;
    case 'heldTitle': void knock({ held: true }); break;
    case 'colours': void import('./settings').then((m) => m.colours()); break;
    case 'again all': tones = bar = told = ''; forget(); redraw(); break;
  }
}

export const inUse = here;
/** Before anything is drawn. */
export function start(): void {
  const r = document.documentElement; r.dataset.shell = 'ios';
  document.head.append(Object.assign(document.createElement('style'), { id: 'ios-look', textContent: css }));
  hear(did);
  // The picture of the page that is being left is taken before the next one is drawn.
  addEventListener('hashchange', () => say('leaving'), { capture: true });
  wear({
    covers: own, drawn, work: later, menu: (items: MenuItem[]) => menu(items),
    toast: (text, o) => { const id = ++word; if (o.onAction) words.set(id, o.onAction); if (words.size > 20) words.delete(words.keys().next().value!); say('word', { ...inOwnWords({ id, action: o.action }), text: applyVocabulary(text), bad: o.tone === 'error' || undefined, seconds: (o.timeout ?? 5000) / 1000 }); },
    look, about, patterns: regexHelp,
  });
  watchModals();
  // Nothing of the private vault stays in what the phone keeps: a picture of its page, one that was looked at, or its words.
  whenClosed(() => { for (const [k, x] of things) if (inside(x)) things.delete(k); say('wipe'); say('word', {}); });
  new MutationObserver(colours).observe(r, { attributes: true, attributeFilter: ['style', 'data-dark', 'data-look', 'data-glass'] });
  // In a list a file can be swiped, so that is how it begins on a phone.
  if (!localStorage.getItem('material-storage.look.v1')) lookOf.mode = 'list';
  if (import.meta.env.VITE_TRY_LOOK) void import('./try').then((x) => x.start());
}
export { fileMenu, holdMenu, me, find };
