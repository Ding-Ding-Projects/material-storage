// Rows and columns that are held in an OpenDocument file. Each sheet's are kept in settings.xml, under the sheet's name.
import { Sheet, Workbook } from '../model';
import { Splice, XNode, append, attrs, kid, kids, retag, splice, textOf } from '../xml';
import { Entries, part, utf8 } from './package';

const NAME = 'settings.xml', CONFIG = 'urn:oasis:names:tc:opendocument:xmlns:config:1.0';
/** As many as an Excel file is read with. */
const MOST = { rows: 1000, cols: 100 };
/** What the file says of each sheet: the name it has there, and what is held. */
type Held = Map<number, { name: string; frozen: Sheet['frozen'] }>;
const READ = new WeakMap<Workbook, Held>();

const named = (n: XNode | undefined, local: string, name: string) => kids(n, local).find((k) => k.attrs['config:name'] === name);
/** The entry of each sheet, and the deepest group on the way there that the file has. */
function views(root: XNode) {
  const settings = kid(kids(root)[0], 'settings');
  const set = kids(settings, 'config-item-set').find((k) => /(^|:)view-settings$/.test(k.attrs['config:name'] ?? ''));
  const list = named(set, 'config-item-map-indexed', 'Views'), view = kid(list, 'config-item-map-entry'), tables = named(view, 'config-item-map-named', 'Tables');
  return { top: kids(root)[0] as XNode | undefined, settings, set, list, view, tables };
}

export function readHeld(files: Entries, wb: Workbook): void {
  const held: Held = new Map();
  let tables: XNode | undefined;
  // How the file was last looked at is no reason to refuse it.
  try { const doc = part(files, NAME); tables = doc ? views(doc.root).tables : undefined; } catch { /* nothing is held */ }
  const entries = new Map(kids(tables, 'config-item-map-entry').map((n) => [n.attrs['config:name'], n]));
  for (const sheet of wb.sheets) {
    const entry = entries.get(sheet.name);
    const count = (way: string, most: number) => {
      const says = (name: string) => Number(textOf(named(entry, 'config-item', `${way}Split${name}`)));
      // 1 is a window split in parts that scroll by themselves, which holds nothing.
      return says('Mode') === 2 ? Math.min(most, Math.max(0, Math.trunc(says('Position')) || 0)) : 0;
    };
    if (entry) sheet.frozen = { rows: count('Vertical', MOST.rows), cols: count('Horizontal', MOST.cols) };
    held.set(sheet.id, { name: sheet.name, frozen: sheet.frozen });
  }
  READ.set(wb, held);
}

const items = ({ rows, cols }: Sheet['frozen']): [string, string, number][] => [
  ['HorizontalSplitMode', 'short', cols ? 2 : 0], ['VerticalSplitMode', 'short', rows ? 2 : 0], ['HorizontalSplitPosition', 'int', cols], ['VerticalSplitPosition', 'int', rows],
  ['ActiveSplitRange', 'short', cols ? (rows ? 3 : 1) : 2], ['PositionLeft', 'int', 0], ['PositionRight', 'int', cols], ['PositionTop', 'int', 0], ['PositionBottom', 'int', rows],
];
const item = (name: string, type: string, value: string | number) => `<config:config-item config:name="${name}" config:type="${type}">${value}</config:config-item>`;
const entryXml = (sheet: Sheet) => `<config:config-item-map-entry${attrs({ 'config:name': sheet.name })}>${items(sheet.frozen).map((x) => item(...x)).join('')}</config:config-item-map-entry>`;

/** Writes what is held, when that or the name of a sheet is not as the file says it. The rest of the settings stays. */
export function writeHeld(files: Entries, wb: Workbook, own: boolean): void {
  const was: Held = (own && READ.get(wb)) || new Map();
  const same = (a: Sheet['frozen'], b: Sheet['frozen']) => a.rows === b.rows && a.cols === b.cols;
  const gone = [...was].filter(([id]) => !wb.sheets.some((s) => s.id === id)).map(([, x]) => x.name);
  const other = wb.sheets.filter((s) => { const x = was.get(s.id); return x ? x.name !== s.name || !same(x.frozen, s.frozen) : s.frozen.rows || s.frozen.cols; });
  if (!other.length && !gone.length) return;
  let doc: ReturnType<typeof part> = null;
  try { doc = part(files, NAME); } catch { /* unreadable settings are written anew */ }
  if (!doc && !other.some((s) => s.frozen.rows || s.frozen.cols)) return;
  const at = doc ? views(doc.root) : undefined, entries = new Map(kids(at?.tables, 'config-item-map-entry').map((n) => [n.attrs['config:name'], n]));
  const edits: Splice[] = [], more: string[] = [];
  for (const name of gone) { const n = entries.get(name); if (n) edits.push([n.start, n.end, '']); }
  for (const sheet of other) {
    const x = was.get(sheet.id), entry = x && entries.get(x.name);
    if (!entry) { if (sheet.frozen.rows || sheet.frozen.cols) more.push(entryXml(sheet)); continue; }
    if (entry.close === entry.end) { edits.push([entry.start, entry.end, entryXml(sheet)]); continue; }
    if (x.name !== sheet.name) edits.push([entry.start, entry.inner, retag(entry, { 'config:name': sheet.name })]);
    if (same(x.frozen, sheet.frozen)) continue;
    let missing = '';
    for (const [name, type, value] of items(sheet.frozen)) {
      const old = named(entry, 'config-item', name);
      if (old) edits.push([old.start, old.end, item(name, type, value)]); else missing += item(name, type, value);
    }
    if (missing) edits.push([entry.close, entry.close, missing]);
  }
  if (more.length || !doc) {
    let xml = more.join('');
    const steps: [XNode | undefined, (inside: string) => string][] = [
      [at?.tables, (x) => `<config:config-item-map-named config:name="Tables">${x}</config:config-item-map-named>`],
      [at?.view, (x) => `<config:config-item-map-entry>${item('ViewId', 'string', 'view1')}${x}</config:config-item-map-entry>`],
      [at?.list, (x) => `<config:config-item-map-indexed config:name="Views">${x}</config:config-item-map-indexed>`],
      [at?.set, (x) => `<config:config-item-set config:name="ooo:view-settings">${x}</config:config-item-set>`],
      [at?.settings, (x) => `<office:settings>${x}</office:settings>`],
      [at?.top, (x) => `<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:config="${CONFIG}" xmlns:ooo="http://openoffice.org/2004/office" office:version="1.2">${x}</office:document-settings>`],
    ];
    let put = false;
    for (const [node, wrap] of steps) {
      if (node) {
        // A file may not have said yet what the prefix stands for.
        if (!kids(doc!.root)[0].attrs['xmlns:config'] && !node.name.startsWith('config:')) xml = xml.replace(/^<[^\s>]+/, `$& xmlns:config="${CONFIG}"`);
        edits.push(append(doc!.text, node, xml)); put = true; break;
      }
      xml = wrap(xml);
    }
    if (!put) { files[NAME] = utf8(`<?xml version="1.0" encoding="UTF-8"?>\n${xml}`); listed(files); return; }
  }
  files[NAME] = utf8(splice(doc!.text, edits));
}

/** A part that is new in the package has to be in its list. */
function listed(files: Entries): void {
  const list = part(files, 'META-INF/manifest.xml'), root = list && kids(list.root)[0];
  if (!list || !root || kids(root).some((n) => n.attrs['manifest:full-path'] === NAME)) return;
  files['META-INF/manifest.xml'] = utf8(splice(list.text, [append(list.text, root, `<manifest:file-entry manifest:full-path="${NAME}" manifest:media-type="text/xml"/>`)]));
}
