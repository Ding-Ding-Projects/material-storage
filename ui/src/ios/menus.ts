// The menus and the sheets of the iPhone app. Each has a search bar, and none opens the keyboard by itself.
import { tp, t } from '../i18n';
import { html } from '../words';
import { openModal } from '../modal';
import { filterBy, newSearch, regexBuilder, SearchState } from '../regex/search-box';
import { patternError } from '../regex/engine';
import { btn, textField } from '../c';
import { bytes } from '../kit/format';
import type { MenuItem } from '../ui';
import type { Item } from '../files/client';
import { iconFor, shows, toneFor } from '../files/kinds';
import { canThumb } from '../files/thumb';
import * as pick from '../files/pick';
import * as a from '../files/actions';
import { inOwnWords, say } from './native';
import { forget, Line, Page, Part, show } from './describe';
import { things, when } from './files';

// ---- Menus ----
let last = 0; const waiting = new Map<string, { pick: (p: string) => void; items: MenuItem[]; head?: Line; s: SearchState }>();
const GONE = ['delete', 'delete_forever', 'delete_sweep'];
const headOf = (x: Item): Line => { const key = `${x.id} ${x.version ?? ''}`, pic = canThumb(x) && ['picture', 'video'].includes(shows(x.name)); if (pic) things.set(key, x); return { id: x.id, theirs: true, title: x.name, sub: `${x.kind === 'folder' ? (x.count === undefined ? tp('Folder', '資料夾') : tp(x.count === 1 ? '1 item' : `${x.count} items`, `${x.count} 樣`)) : bytes(x.size)}, ${when(x.mtime)}`, icon: iconFor(x), tone: toneFor(x), thumb: pic ? key : undefined }; };
/** A menu over the page. What it does runs once it has closed. */
export function menu(items: MenuItem[], head?: Line, s: SearchState = newSearch()): void {
  const id = `menu ${++last}`; waiting.set(id, { pick: (p) => { if (p) items[Number(p)]?.run(); }, items, head, s });
  say('menu', { json: JSON.stringify(inOwnWords({
    id, head, close: t('action.close'), none: t('menu.noMatch'), search: { hint: t('menu.filter'), text: s.text || undefined, regex: s.regex || undefined, flags: s.flags, regexLabel: t('regex.switch'), wrong: t('regex.error'), build: t('regex.builder') },
    items: items.map((i, n) => ({ id: String(n), title: i.label, sub: i.disabled, icon: i.icon, faded: !!i.disabled || undefined, group: i.group, groupIcon: i.groupIcon ?? items.find((x) => x.group && x.group === i.group && x.groupIcon)?.groupIcon, bad: GONE.includes(i.icon ?? '') || undefined, picked: (i as { on?: boolean }).on || undefined })),
  })) });
}
export function menuAnswered(id: string, p: string): void { const f = waiting.get(id); waiting.delete(id); f?.pick(p); }
/** The builder was asked for in a menu. The menu has closed for it, and comes back with the pattern in its search bar. */
export function menuBuild(id: string, text: string, regex: boolean): void { const w = waiting.get(id); if (!w) return; waiting.delete(id); w.s.text = text; w.s.regex = regex; regexHelp(w.s, () => {}, () => menu(w.items, w.head, w.s)); }
/** One of several. The one in use has a tick. */
export function chooseFrom(title: string, icon: string, options: [string, string][], now: string, to: (v: string) => void): void { menu(options.map(([v, label]) => ({ label, run: () => to(v), on: v === now }) as MenuItem), { id: 'head', title, icon, tone: 'sc' }); }
/** Holding a file, or the ground of a folder when no file is given. */
export function holdMenu(x: Item | undefined, where: 'files' | 'bin' | 'list', parent = 'root'): void {
  if (!x) { menu(a.menuFor([], 'files', parent)); return; }
  menu([...a.menuFor([x], where), { label: tp('Pick several', '揀幾個'), icon: 'checklist', run: () => { pick.begin(); pick.set([x.id]); } }], headOf(x));
}

// ---- Sheets ----
interface Open { build: (s: SearchState) => Page; search: SearchState; tall?: boolean; shut?: () => void }
const sheets = new Map<string, Open>();
const drawSheet = (id: string): void => { const o = sheets.get(id); if (o) show(o.build(o.search), 'sheet', o.tall ? { tall: true } : {}); };
/** Opens a sheet, or draws it again when something in it changed. */
export function sheet(id: string, build: (s: SearchState) => Page, o: { tall?: boolean; shut?: () => void } = {}): void { forget(id); sheets.set(id, { build, search: newSearch(), ...o }); drawSheet(id); }
export const drawSheets = (): void => { for (const id of sheets.keys()) drawSheet(id); };
export const sheetShut = (id: string): void => { const o = sheets.get(id); sheets.delete(id); forget(id); o?.shut?.(); };
export const shutSheet = (id: string): void => say('shutSheet', { id });
export const searchSheet = (id: string, text: string, regex: boolean): boolean => { const o = sheets.get(id); if (!o) return false; o.search.text = text; o.search.regex = regex; drawSheet(id); return true; };
/** The search bar of a sheet, and its parts with only what was found. */
export function sifted(id: string, s: SearchState, hint: string, parts: (Part | false | undefined)[]): Pick<Page, 'search' | 'parts'> {
  let wrong: string | undefined; const redraw = () => drawSheet(id), open = sheets.get(id);
  // The sheet closes for the builder and comes back with the pattern in its search bar.
  const onBuild = () => regexHelp(s, () => {}, () => { if (!open) return; forget(id); sheets.set(id, open); drawSheet(id); });
  const l = parts.filter((p): p is Part => !!p).map((p) => { if (!s.text || ['cards', 'note'].includes(p.style)) return s.text && p.style === 'note' ? { ...p, items: [] } : p; const f = filterBy(s, p.items.filter((x): x is Line => !!x), (x) => `${x.title} ${x.sub ?? ''} ${p.title ?? ''}`, redraw); wrong ??= f.error; return { ...p, style: p.style === 'tiles' ? 'lines' as const : p.style, items: f.items }; });
  return { search: { hint, text: s.text, regex: s.regex || undefined, regexLabel: t('regex.switch'), wrong, build: t('regex.builder'), onBuild }, parts: l.some((p) => p.items.length) ? l : [{ id: 'none', style: 'empty', items: [{ id: 'none', title: t('menu.noMatch'), icon: 'search_off' }] }] };
}

/** Everything that can be done with a file, or with what is picked: the usual ones large, the rest under their headings. */
export function fileMenu(one: Item | undefined, where: 'files' | 'bin' | 'list', open = false): void {
  const l = one ? [one] : pick.items(); if (!l.length) return;
  const all = a.menuFor(l, where).filter((m) => !(open && m.icon === 'open_in_full')), quick = ['link', 'ios_share', 'download', 'star'], short: Record<string, string> = { link: tp('Share', '分享'), ios_share: tp('Send', '送出'), download: tp('Download', '下載'), star: l.every((x) => x.star) ? tp('Unstar', '除星') : tp('Star', '加星') };
  const line = (m: MenuItem, n: number): Line => ({ id: `${n} ${m.icon}`, title: m.label, sub: m.disabled, icon: m.icon, bad: GONE.includes(m.icon ?? '') || undefined, faded: !!m.disabled || undefined, run: m.disabled ? undefined : m.run });
  const numbered = all.map((m, n) => [m, n] as const), tiles = where === 'bin' ? [] : quick.map((i) => numbered.find(([m]) => m.icon === i)).filter((x) => !!x), rest = numbered.filter((x) => !tiles.includes(x)), groups = [...new Set(rest.map(([m]) => m.group ?? ''))], gone = rest.filter(([m]) => GONE.includes(m.icon ?? ''));
  const name = l.length === 1 ? l[0].name : tp(`${l.length} items`, `${l.length} 樣嘢`);
  sheet('file menu', (s) => ({ id: 'file menu', theirs: l.length === 1, title: name, sub: l.length === 1 ? headOf(l[0]).sub : bytes(l.reduce((n, x) => n + x.size, 0)), ...sifted('file menu', s, t('menu.filter'), [
    { id: 'quick', style: 'tiles', items: tiles.slice(0, 3).map(([m, n]) => ({ ...line(m, n), title: short[m.icon!], tone: 'sc' })) },
    ...groups.map((g): Part => ({ id: `group ${g}`, style: 'lines', title: g || undefined, items: [...tiles.slice(3), ...rest].filter((x) => (x[0].group ?? '') === g && !gone.includes(x)).map(([m, n]) => line(m, n)) })),
    { id: 'gone', style: 'lines', items: gone.map(([m, n]) => line(m, n)) },
  ]) }));
}

/** The builder for patterns: ready pieces, flags and a place to try one, the same as everywhere. What stands in the search bar
 *  is what it starts with. Closed with nothing made, the search is as it was. `done` runs once the builder is off the screen. */
export function regexHelp(s: SearchState, change: () => void, done?: () => void): void {
  const was = { text: s.text, regex: s.regex }; s.regex = true; s.builderOpen = true; s.runError = undefined;
  openModal((m) => {
    const changed = () => { s.runError = undefined; m.redraw(); change(); }, error = s.text ? patternError(s.text, s.flags) ?? s.runError : undefined;
    return html`<div class="sheet-head"><h2>${t('regex.builder')}</h2><button class="plain-btn sheet-close" aria-label=${t('action.close')} @click=${() => m.close()}>×</button></div>
      <div class="search-row">${textField(t('regex.switch'), s.text, (v) => { s.text = v; changed(); }, { type: 'search' })}</div>
      <p class="regex-error" role="status">${error ? `${t('regex.error')}: ${error}` : ''}</p>
      ${regexBuilder(s, changed, () => m.redraw())}
      <div class="build-done">${btn(tp('Search with it', '用佢嚟搵'), () => m.close(), { important: true, icon: 'search' })}</div>`;
  }, { label: t('regex.builder'), className: 'sheet build-sheet', onClose: () => {
    s.builderOpen = false; if (!s.text || (!was.regex && s.text === was.text)) s.regex = was.regex;
    change(); if (done) setTimeout(() => { if (!document.querySelector('.f-covered')) done(); }, 320);
  } });
}
