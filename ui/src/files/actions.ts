// Everything that can be done with files, in one list: the menus, the bar over a selection, the keys and
// the details panel all take their actions from here, so none of them can do less than another.
import { zh } from '../cantonese';
import { askFiles } from './picker';
import { tp } from '../i18n';
import { toast, copy as toClipboard, MenuItem, superConfirm, sound } from '../ui';
import { settings } from '../settings';
import { act, folder, me, open } from './state';
import { inApp, Item } from './client';
import * as pick from './pick';
import { askClash, askColor, askExport, askFolder, askName, askNote } from './dialogs';
import { askShare } from './share';
import { canEdit } from '../docs/engine';
import { docOpen, outsideOpener } from '../docs/opening';
import { view } from './viewer';
import { skin } from '../skin';
import { shows } from './kinds';
import { canHand } from './save';
import { whenOpen } from './face';
import * as nook from './nook';

export const go = (id: string): void => { location.hash = nook.isIn(id) ? nook.hrefOf(id) : id === 'root' ? '#/files' : `#/files/${id}`; };
/** The private vault's own windows are fetched when they are first needed. */
const vault = () => import('./nook-page');
export function openItem(x: Item): void {
  if (x.kind === 'folder') { nook.note([x]); return go(x.id); }
  const how = canEdit(x.name) && !x.trash ? docOpen() : 'show';
  if (how === 'here') location.hash = `#/doc/${x.id}`;
  else if (how === 'other' && !nook.inside(x)) void outsideOpener()!(x.id);
  else lookAt(x);
}
/** Shows it without editing, whatever a double click does with it. */
export function lookAt(x: Item): void { if (skin()?.look(x, pick.items().length > 1 ? pick.items() : pick.around())) return; view(x, pick.items().length > 1 ? pick.items() : pick.around()); }
// What is in the private vault is not named in a message: that could stay on screen after it closes.
const names = (l: Item[]) => (l.some(nook.inside) ? tp('That', '嗰樣嘢') : l.length === 1 ? l[0].name : tp(`${l.length} items`, `${l.length} 樣嘢`));
const undo = (text: string, back: () => unknown) => toast(text, { action: tp('Undo', '還原'), onAction: () => void back(), timeout: 8000 });

export async function newFolder(parent: string): Promise<void> { const name = await askName(tp('New folder', '新資料夾'), tp('Untitled folder', '未命名資料夾')); if (!name) return; const r = await act('folder', { parent, name }); if (r?.id) pick.set([r.id]); }
export async function newText(parent: string): Promise<void> { const name = await askName(tp('New text file', '新文字檔'), tp('Untitled.md', '未命名.md')); if (!name) return; const r = await act('write', { parent, name: /\.\w+$/.test(name) ? name : `${name}.md`, text: '' }); if (r?.id) { const x = await act<Item>('item', { id: r.id }); if (x) view(x, undefined, true); } }
export async function rename(x: Item): Promise<void> { const name = await askName(tp('Rename', '改名'), x.name, x.kind === 'file'); if (!name || name === x.name) return; if (await act('rename', { id: x.id, name })) undo(nook.inside(x) ? tp('Renamed', '改咗名') : tp(`Renamed to ${name}`, `改咗名做 ${name}`), () => act('rename', { id: x.id, name: x.name })); }
export async function bin(l: Item[]): Promise<void> { if (!l.length) return; const ids = l.map((x) => x.id); if (await act('trash', { ids })) { sound('success'); undo(tp(`${names(l)} went to the bin`, `${names(l)} 掉咗入垃圾桶`), () => act('trash', { ids, on: false })); } }
export async function restore(l: Item[]): Promise<void> { if (await act('trash', { ids: l.map((x) => x.id), on: false })) toast(tp(`${names(l)} is back`, `${names(l)} 返嚟咗`)); }
export async function forget(l: Item[]): Promise<void> { const one = l.length === 1; if (await superConfirm(one ? tp('this', '呢樣嘢') : tp(`${l.length} items`, `${l.length} 樣嘢`), one ? l[0].name : '', tp('Delete forever', '永久刪除'))) await act('forget', { ids: l.map((x) => x.id) }); }
export async function moveTo(ids: string[], parent: string): Promise<void> {
  // Into the vault or out of it, a file is locked again with another key.
  const into = nook.isIn(parent), from = ids.some(nook.isIn); if (into !== from) { const v = await vault(); if (from) { await v.moveOut(ids, parent); return; } await v.moveIn((await Promise.all(ids.map((id) => act<Item>('item', { id })))).filter((x): x is Item => !!x), parent); return; }
  const r = await act('move', { ids, parent }); if (r) undo(tp(ids.length === 1 ? 'Moved' : `Moved ${ids.length} items`, ids.length === 1 ? '搬好' : `搬咗 ${ids.length} 樣`), async () => { for (const [id, p] of r.was) await act('move', { ids: [id], parent: p }); }); }
export async function move(l: Item[]): Promise<void> { const to = await askFolder(tp(`Move ${names(l)} to`, `將 ${names(l)} 搬去`), l.filter((x) => x.kind === 'folder').map((x) => x.id), l.some(nook.inside)); if (to) await moveTo(l.map((x) => x.id), to); }
export async function copyInto(l: Item[]): Promise<void> { const to = await askFolder(tp(`Copy ${names(l)} to`, `將 ${names(l)} 複製去`), [], l.some(nook.inside)); if (to && await act('copy', { ids: l.map((x) => x.id), parent: to })) toast(tp('Copied', '複製咗')); }
export async function star(l: Item[]): Promise<void> { const on = !l.every((x) => x.star); await act('mark', { ids: l.map((x) => x.id), field: 'star', value: on }); }
export function cut(l: Item[], isCut: boolean): void { pick.clip.ids = l.map((x) => x.id); pick.clip.cut = isCut; toast(isCut ? tp(`${names(l)} is ready to move. Paste it in a folder.`, `${names(l)} 準備好搬，去資料夾貼上。`) : tp(`${names(l)} is ready to copy. Paste it in a folder.`, `${names(l)} 準備好複製，去資料夾貼上。`)); }
export async function paste(parent: string): Promise<void> { const { ids, cut: c } = pick.clip; if (!ids.length) return; if (c) { await moveTo(ids, parent); pick.clip.ids = []; } else await act('copy', { ids, parent }); }

// ---- Files coming in ----
const topNames = (l: File[]) => [...new Set(l.map((f) => ((f as any).webkitRelativePath || f.name).split('/')[0]))];
async function clashFor(parent: string, list: string[], sizes?: (number | undefined)[]): Promise<'version' | 'both' | 'skip' | null> { const same = await act<string[]>('clashes', { parent, names: list, sizes }); return same?.length ? askClash(same) : 'version'; }
/** Choosing may hide the app for so long that it locks. What was picked waits until the files are open again. */
export async function bringFiles(parent: string, files: File[]): Promise<void> { if (!files.length || !(await whenOpen())) return; const top = topNames(files), size = new Map(files.map((f) => [(f as any).webkitRelativePath || f.name, f.size])), clash = await clashFor(parent, top, top.map((n) => size.get(n))); if (!clash) { toast(tp('Nothing was added.', '冇加到嘢。')); return; } if (!(await whenOpen())) return; const paths = (globalThis as any).materialStorage?.storage?.paths?.(files) as string[] | undefined; if (files.length > 1) toast(tp(`Adding ${files.length} files.`, `加緊 ${files.length} 個檔案。`)); const r = await act<{ work?: string }>('bring', { parent, clash, from: paths?.length ? { paths } : { files: files.map((f) => ({ file: f, path: (f as any).webkitRelativePath || f.name })) } }); if (r && !r.work) toast(tp('There was nothing in it to add.', '入面冇嘢可以加。')); }
/** `photos` only from a menu that names its own ways. */
type What = 'files' | 'folder' | 'photo' | 'photos' | 'only files';
const inPage = (what: What) => askFiles(what === 'photo' ? { camera: true, accept: 'image/*' } : what === 'photos' ? { many: true, accept: 'image/*,video/*' } : { many: true, folder: what === 'folder' });
async function fromPhone(parent: string, what: What): Promise<void> {
  try {
    const { pickHere } = await import('./phone'), l = await nook.outside(() => pickHere(what)); if (!l) return bringFiles(parent, await nook.outside(() => inPage(what))); if (!l.length) return;
    // Photos of two cameras can have one name, so those are kept apart. A file is asked about, as everywhere.
    const top = [...new Map(l.map((p) => [p.path[0] ?? p.name, p.path.length ? undefined : p.size])).entries()], files = l.some((p) => p.size !== undefined), clash = files ? await clashFor(parent, top.map(([n]) => n), top.map(([, s]) => s)) : 'apart'; if (!clash) { toast(tp('Nothing was added.', '冇加到嘢。')); return; }
    toast(l.length === 1 ? tp(`Adding ${l[0].name}.`, `加緊 ${l[0].name}。`) : tp(`Adding ${l.length} files.`, `加緊 ${l.length} 個檔案。`)); await act('bring', { parent, clash, from: { picked: l } });
  } catch (e) { toast(zh((e as Error).message) || tp('The picker did not open.', '打唔開揀檔案嘅畫面。'), { tone: 'error' }); }
}
export function choose(parent: string, what: What): void {
  if ((globalThis as any).Capacitor?.getPlatform?.() === 'ios') { void fromPhone(parent, what); return; }
  void nook.outside(() => inPage(what)).then((l) => { if (l.length) return bringFiles(parent, l); return undefined; });
}
/** Something dropped on the page: files and whole folders. */
export async function dropped(parent: string, data: DataTransfer): Promise<void> {
  const mine = data.getData('application/x-material-storage'); if (mine) { await moveTo(JSON.parse(mine), parent); return; }
  if (inApp()) { await bringFiles(parent, [...data.files]); return; }
  const out: File[] = [], entries = [...data.items].map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
  const walk = async (e: any, at: string): Promise<void> => { if (e.isFile) { const f: File = await new Promise((ok, no) => e.file(ok, no)); Object.defineProperty(f, 'webkitRelativePath', { value: at + f.name }); out.push(f); } else { const r = e.createReader(); for (;;) { const l: any[] = await new Promise((ok, no) => r.readEntries(ok, no)); if (!l.length) break; for (const x of l) await walk(x, `${at}${e.name}/`); } } };
  if (entries.length) for (const e of entries) await walk(e, ''); else out.push(...data.files); await bringFiles(parent, out);
}

// ---- Files going out ----
export async function download(l: Item[], format?: string): Promise<void> { const ids = l.map((x) => x.id), pack = format ?? (l.length === 1 && l[0].kind === 'file' ? 'plain' : inApp() ? 'plain' : 'zip'); await act('send', { ids, format: pack, to: { downloads: true }, name: l.length === 1 ? l[0].name : 'Material Storage' }); }
/** Converts before saving. The sheet and the converter behind it are fetched when first asked for. */
export const downloadAs = async (l: Item[]): Promise<void> => void (await import('./download-as')).downloadAs(l);
/** Hands them to another app of this phone, as plain files. A folder or more than one goes as a zip. */
export async function hand(l: Item[]): Promise<void> { await act('send', { ids: l.map((x) => x.id), format: l.length === 1 && l[0].kind === 'file' ? 'plain' : 'zip', to: { share: true }, name: l.length === 1 ? l[0].name : 'Material Storage' }); }
export const exportThem = (l: Item[]): void => askExport(l);
export const share = (l: Item[]): void => askShare(l);

export const intoVault = async (l: Item[]): Promise<void> => void (await vault()).moveIn(l);
/** Out of the vault, into a folder that the person picks in My files. */
export async function outOfVault(l: Item[]): Promise<void> { const to = await askFolder(tp(`Move ${names(l)} out to`, `將 ${names(l)} 搬出去`), []); if (to) await (await vault()).moveOut(l.map((x) => x.id), to); }
/** What can be done with these, for a menu. */
export function menuFor(l: Item[], where: 'files' | 'bin' | 'list' = 'files', parent = 'root'): MenuItem[] {
  const one = l.length === 1 ? l[0] : undefined, file = one?.kind === 'file', can = me().can, own = l.some(nook.inside);
  if (!l.length) return [
    { label: tp('New folder', '新資料夾'), icon: 'create_new_folder', shortcut: 'Shift+F', run: () => void newFolder(parent) }, { label: tp('New text file', '新文字檔'), icon: 'note_add', shortcut: 'Shift+T', run: () => void newText(parent) }, { label: tp('New document', '新文件'), icon: 'description', run: () => void import('../docs/way-in').then((m) => m.newDocument(parent)) }, { label: tp('New sheet', '新試算表'), icon: 'table', run: () => void import('../docs/way-in').then((m) => m.newSheet(parent)) }, { label: tp('New slides', '新簡報'), icon: 'slideshow', run: () => void import('../docs/way-in').then((m) => m.newSlides(parent)) },
    { label: tp('Add files', '加檔案'), icon: 'upload_file', shortcut: 'Shift+U', run: () => choose(parent, 'files') }, { label: tp('Add a folder', '加成個資料夾'), icon: 'drive_folder_upload', shortcut: 'Shift+I', run: () => choose(parent, 'folder') },
    ...(pick.clip.ids.length ? [{ label: tp(`Paste ${pick.clip.ids.length}`, `貼上 ${pick.clip.ids.length} 樣`), icon: 'content_paste', shortcut: 'Ctrl+V', run: () => void paste(parent) }] : []), { label: tp('Pick everything', '全部揀晒'), icon: 'select_all', shortcut: 'Ctrl+A', run: pick.all },
  ];
  if (where === 'bin') return [{ label: tp('Put back', '放返出嚟'), icon: 'restore_from_trash', run: () => void restore(l) }, { label: tp('Delete forever', '永久刪除'), icon: 'delete_forever', shortcut: 'Delete', run: () => void forget(l) }];
  return [
    ...(one ? [{ label: tp('Open', '打開'), icon: 'open_in_full', shortcut: 'Enter', run: () => openItem(one) }] : []),
    { label: tp('More info', '更多資料'), icon: 'info', shortcut: 'I', run: () => details(true, l) },
    ...(one?.kind === 'folder' && !own ? [{ label: tp('Open in a new tab', '喺新分頁打開'), icon: 'tab', shortcut: 'Ctrl+Enter', run: () => { location.hash = `#/folder/${one.id}`; } }] : []),
    // With a double click set to something else, the editor is still one step away.
    ...(file && canEdit(one!.name) && docOpen() !== 'here' ? [{ label: tp('Open in Material Docs', '用 Material Docs 打開'), icon: 'edit_document', run: () => { location.hash = `#/doc/${one!.id}`; } }] : []),
    ...(file && canEdit(one!.name) && docOpen() !== 'show' ? [{ label: tp('Preview', '預覽'), icon: 'preview', shortcut: 'Space', run: () => lookAt(one!) }] : []),
    ...(file && !own && can.disk && (globalThis as any).materialStorage?.storage?.outside ? [{ label: tp('Open in another program', '用第二個程式開'), group: tp('Take it out', '攞出嚟'), groupIcon: 'output', icon: 'open_in_new', run: () => void (globalThis as any).materialStorage.storage.outside(one!.id) }] : []),
    ...(own ? [{ label: tp('Move out of the vault', '搬出夾萬'), icon: 'drive_file_move', run: () => void outOfVault(l) }] : [{ label: tp('Share a locked link', '分享上咗鎖嘅連結'), icon: 'link', run: () => share(l) }]),
    ...(!own && nook.takes() ? [{ label: tp('Move to the private vault', '搬入私人夾萬'), icon: 'encrypted', run: () => void intoVault(l) }] : []),
    ...(canHand() ? [{ label: tp('Send to another app', '送去第二個程式'), group: tp('Take it out', '攞出嚟'), groupIcon: 'output', icon: 'ios_share', run: () => void hand(l) }] : []),
    { label: tp('Download', '下載'), icon: 'download', shortcut: 'Ctrl+S', run: () => void download(l) },
    ...(l.every((x) => x.kind === 'file') ? [{ label: tp('Download as…', '下載做…'), group: tp('Take it out', '攞出嚟'), groupIcon: 'output', icon: 'swap_horiz', run: () => void downloadAs(l) }] : []),
    { label: tp('Export as Zip, 7z, Tar…', '匯出做 Zip、7z、Tar…'), group: tp('Take it out', '攞出嚟'), groupIcon: 'output', icon: 'folder_zip', shortcut: 'Ctrl+E', run: () => exportThem(l) },
    ...(one ? [{ label: tp('Rename', '改名'), icon: 'edit', shortcut: 'F2', run: () => void rename(one) }] : []),
    { label: tp('Move to…', '搬去…'), group: tp('Move and copy', '搬同複製'), groupIcon: 'drive_file_move', icon: 'drive_file_move', shortcut: 'Z', run: () => void move(l) }, { label: tp('Copy to…', '複製去…'), group: tp('Move and copy', '搬同複製'), icon: 'file_copy', run: () => void copyInto(l) },
    { label: tp('Cut', '剪下'), group: tp('Move and copy', '搬同複製'), icon: 'content_cut', shortcut: 'Ctrl+X', run: () => cut(l, true) }, { label: tp('Copy', '複製'), group: tp('Move and copy', '搬同複製'), icon: 'content_copy', shortcut: 'Ctrl+C', run: () => cut(l, false) },
    { label: l.every((x) => x.star) ? tp('Take the star off', '除咗粒星') : tp('Star', '加星'), group: tp('Marks and details', '記號同詳情'), groupIcon: 'label', icon: 'star', shortcut: 'S', run: () => void star(l) },
    ...(l.every((x) => x.kind === 'folder') ? [{ label: tp('Folder colour', '資料夾顏色'), group: tp('Marks and details', '記號同詳情'), icon: 'palette', run: () => askColor(l) }] : []), ...(one ? [{ label: tp('Tags and note', '標籤同備註'), group: tp('Marks and details', '記號同詳情'), icon: 'sell', run: () => askNote(one) }] : []),
    { label: tp('Keep on this device', '留喺呢部機'), group: tp('Marks and details', '記號同詳情'), icon: 'offline_pin', run: () => void act('keepHere', { ids: l.map((x) => x.id) }) },
    ...(one ? [{ label: tp('Copy the name', '複製個名'), group: tp('Marks and details', '記號同詳情'), icon: 'badge', run: () => void toClipboard(one.name, tp('The name', '個名')) }] : []),
    { label: tp('Move to the bin', '掉入垃圾桶'), icon: 'delete', shortcut: 'Delete', run: () => void bin(l) },
  ];
}
export const canShow = (x: Item): boolean => x.kind === 'file' && !!shows(x.name);

const KEY = 'material-storage.panel.v1'; let panel = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) !== 'off';
export const panelOpen = (): boolean => panel;
/** A phone, or a narrow part of the window, has no room for the panel beside the files. They come as a sheet then. */
export const slim = (): boolean => typeof matchMedia === 'function' && matchMedia('(max-width: 1080px)').matches;
const beside = () => !slim() && [...document.querySelectorAll<HTMLElement>('.f-page')].some((p) => p.offsetWidth > 860);
const sheet = (one?: Item | Item[]) => void import('./details').then((d) => d.detailsSheet(one));
export function details(on = !panel, one?: Item | Item[]): void {
  // The phone shows one thing in a sheet of its own. Many together are told about here.
  if (!(Array.isArray(one) && one.length > 1) && skin()?.about?.(Array.isArray(one) ? one[0] : one)) return;
  if (slim() || (on && !one && !beside())) { sheet(one); return; }
  panel = on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* no storage */ } settings.set({});
  // A page without that panel, such as the first one, shows the sheet too.
  if (on && one) setTimeout(() => { if (![...document.querySelectorAll<HTMLElement>('.f-info')].some((p) => p.offsetWidth)) sheet(one); }, 60);
}
export const ready = open; export { folder };
