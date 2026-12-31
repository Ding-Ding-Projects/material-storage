// The menus the desktop side asks for: of a text field, of a page within the page, and of the title
// bar. The system would draw them without a search, so they use the same menu as everything else.
import { tp } from './i18n';
import { contextMenu, copy, MenuItem } from './ui';

export interface Press { bar?: boolean; x: number; y: number; large?: boolean; editable?: boolean; secret?: boolean; link?: string; word?: string; words?: string[]; selected?: boolean; can?: Record<string, boolean> }
interface Door { on(fn: (p: Press) => void): void; do(what: string, word?: string): Promise<void> }
const app = () => (globalThis as any).materialStorage as { menus?: Door; window: { minimize(): void; maximize(): void; close(): void } } | undefined;

export function editItems(p: Press, act: Door['do']): MenuItem[] {
  const no = (what: string) => (p.can?.[what] === false ? (p.secret && ['cut', 'copy'].includes(what) ? tp('A password is not copied.', '密碼唔會複製。') : tp('Nothing to do that with now.', '而家冇嘢可以咁做。')) : undefined);
  const one = (what: string, label: string, icon: string, shortcut?: string): MenuItem => ({ label, icon, shortcut, disabled: no(what), run: () => void act(what) });
  return [
    ...(p.words ?? []).map((w) => ({ label: w, icon: 'spellcheck', run: () => void act('spell', w) })),
    ...(p.word ? [{ label: tp(`Add "${p.word}" to the dictionary`, `將「${p.word}」加入字典`), icon: 'menu_book', run: () => void act('learn', p.word) }] : []),
    ...(p.link ? [{ label: tp('Copy the link', '複製連結'), icon: 'link', run: () => void copy(p.link!, tp('Link', '連結')) }] : []),
    ...(p.editable ? [one('undo', tp('Undo', '復原'), 'undo', 'Ctrl+Z'), one('redo', tp('Redo', '重做'), 'redo', 'Ctrl+Y'), one('cut', tp('Cut', '剪下'), 'content_cut', 'Ctrl+X')] : []),
    one('copy', tp('Copy', '複製'), 'content_copy', 'Ctrl+C'),
    ...(p.editable ? [one('paste', tp('Paste', '貼上'), 'content_paste', 'Ctrl+V'), { ...one('pasteAndMatchStyle', tp('Paste without the look', '淨係貼文字'), 'text_fields', 'Ctrl+Shift+V'), disabled: no('paste') }, one('delete', tp('Delete', '刪除'), 'backspace')] : []),
    one('selectAll', tp('Select all', '全部揀晒'), 'select_all', 'Ctrl+A'),
  ];
}
export const barItems = (p: Press, w: { minimize(): void; maximize(): void; close(): void }): MenuItem[] => [
  { label: tp('Minimise', '縮到最細'), icon: 'minimize', run: () => w.minimize() },
  { label: p.large ? tp('Back to its size', '還原大細') : tp('Maximise', '放到最大'), icon: 'crop_square', run: () => w.maximize() },
  { label: tp('Close', '關閉'), icon: 'close', shortcut: 'Alt+F4', run: () => w.close() },
];
/** more gives what every right-click menu of the app ends with. */
export function installEditMenu(more: () => MenuItem[]): void {
  const door = app()?.menus; if (!door) return;
  door.on((p) => contextMenu(p.x, p.y, p.bar ? [...barItems(p, app()!.window), ...more()] : editItems(p, (what, word) => door.do(what, word))));
}
