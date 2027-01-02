// The small windows of the explorer: a name, a folder to go to, an export, a shared link.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, chip, icon, iconBtn, plain, select, textField, toggle } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { openModal, Modal } from '../modal';
import { copy, sound, toast } from '../ui';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { bytes } from '../kit/format';
import { call, inApp, Item } from './client';
import { act, everything, folders, keep, me, places } from './state';
import { isOpen, NOOK } from './nook';
import { hereName } from './my-drives';
import { FOLDER_COLORS, toneFor } from './kinds';
import { OWN } from './tone';
import { openPicker } from '../personal/picker';

const head = (m: Modal, title: string) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>`;

/** One line of text, checked and tidied before it is taken. */
export function askLine(title: string, first: string, good: (typed: string) => { value: string } | { wrong: string }): Promise<string | null> {
  return new Promise((ok) => {
    let v = first, out: string | null = null, wrong = '';
    const take = (m: Modal) => { const r = good(v); if ('value' in r) { out = r.value; m.close(); } else { wrong = r.wrong; m.redraw(); } };
    openModal((m) => html`${head(m, title)}<form class="f-form" @submit=${(e: Event) => { e.preventDefault(); take(m); }}>
      <label class="plain-field"><span>${title}</span><input autofocus data-no-draft inputmode="url" autocomplete="off" spellcheck="false" maxlength="2048" .value=${v} @input=${(e: Event) => { v = (e.target as HTMLInputElement).value; }}></label>${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('OK', '好'), () => take(m))}</div></form>`, { label: title, className: 'sheet f-small', onClose: () => ok(out) });
  });
}

/** A name. For a file only the part before the dot is marked, so the ending stays. */
export function askName(title: string, first = '', isFile = false): Promise<string | null> {
  return new Promise((ok) => {
    let v = first, out: string | null = null, wrong = '';
    const good = () => { wrong = !v.trim() ? tp('Give it a name.', '改個名先。') : /[/\\]/.test(v) ? tp('A name cannot have / or \\ in it.', '個名唔可以有 / 或者 \\。') : ''; return !wrong; };
    const m = openModal((mm) => html`${head(mm, title)}<form class="f-form" @submit=${(e: Event) => { e.preventDefault(); if (good()) { out = v.trim(); mm.close(); } else mm.redraw(); }}>
      <label class="plain-field"><span>${tp('Name', '名')}</span><input autofocus data-no-draft maxlength="240" .value=${v} @input=${(e: Event) => { v = (e.target as HTMLInputElement).value; }}></label>${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => mm.close(), { kind: 'text' })}${btn(tp('OK', '好'), () => { if (good()) { out = v.trim(); mm.close(); } else mm.redraw(); })}</div></form>`, { label: title, className: 'sheet f-small', onClose: () => ok(out) });
    const i = document.querySelector<HTMLInputElement>('.f-small input'); if (i) { i.focus(); const dot = isFile ? v.lastIndexOf('.') : -1; i.setSelectionRange(0, dot > 0 ? dot : v.length); } void m;
  });
}

const vaultFolders = () => keep('nook folders', async () => (await call<{ items: Item[] }>('nook.everything')).items.filter((x) => x.kind === 'folder').map((x) => ({ id: x.id, name: x.name, parent: x.parent ?? NOOK, color: x.color })));
/** Every folder, as a tree that can be searched. `not`: folders that cannot go into themselves. */
export function askFolder(title: string, not: string[], inVault = false): Promise<string | null> {
  return new Promise((ok) => {
    // In the private vault its own folders are shown, and nothing else.
    const top = inVault ? NOOK : 'root', topName = inVault ? tp('Private vault', '私人夾萬') : hereName();
    let at = top, out: string | null = null; const search = newSearch(), openOnes = new Set<string>([top]);
    openModal((m) => {
      if (inVault && !isOpen()) { queueMicrotask(() => m.close()); return html``; }
      const all = (inVault ? vaultFolders().value : folders().value) ?? [], banned = new Set(not); let more = true; while (more) { more = false; for (const f of all) if (banned.has(f.parent) && !banned.has(f.id)) { banned.add(f.id); more = true; } }
      const list = all.filter((f) => !banned.has(f.id)), byParent = new Map<string, typeof list>(); for (const f of list) byParent.set(f.parent, [...(byParent.get(f.parent) ?? []), f]);
      const row = (id: string, name: string, deep: number, color = ''): TemplateResult => { const kids = byParent.get(id) ?? [], isOpen = openOnes.has(id); return html`<li><div class="f-branch ${at === id ? 'on' : ''}" style="--deep:${deep}">${kids.length ? html`<button class="f-twist" aria-label=${isOpen ? tp(`Fold ${name}`, `摺埋 ${name}`) : tp(`Unfold ${name}`, `打開 ${name}`)} aria-expanded=${String(isOpen)} @click=${() => { if (isOpen) openOnes.delete(id); else openOnes.add(id); m.redraw(); }}>${plain() ? (isOpen ? '-' : '+') : icon(isOpen ? 'expand_more' : 'chevron_right')}</button>` : html`<span class="f-twist"></span>`}<button class="f-pick" aria-pressed=${String(at === id)} @click=${() => { at = id; m.redraw(); }} @dblclick=${() => { out = id; m.close(); }}><span class="f-ic" data-tone=${color || 'folder'}>${icon(id === 'root' ? 'home_storage' : id === NOOK ? 'encrypted' : 'folder')}</span><span data-user-text>${name}</span></button></div>${isOpen && kids.length ? html`<ul>${[...kids].sort((a, b) => a.name.localeCompare(b.name)).map((k) => row(k.id, k.name, deep + 1, k.color))}</ul>` : nothing}</li>`; };
      const found = search.text ? filterBy(search, list, (f) => f.name, () => m.redraw()).items : null;
      return html`${head(m, title)}${searchBox({ label: tp('Search folders', '搵資料夾'), state: search, onChange: () => m.redraw(), id: 'folder-search' })}
        <ul class="f-tree" role="tree">${found ? found.slice(0, 200).map((f) => row(f.id, f.name, 0, f.color)) : row(top, topName, 0)}</ul>${found && !found.length ? html`<p class="muted">${tp('No folder matches that.', '冇資料夾啱呢個字。')}</p>` : nothing}
        <div class="actions row">${btn(tp('New folder here', '喺度開個新資料夾'), async () => { const n = await askName(tp('New folder', '新資料夾')); if (!n) return; const r = await act('folder', { parent: at, name: n }); if (r) { openOnes.add(at); at = r.id; m.redraw(); } }, { kind: 'text', icon: 'create_new_folder' })}<span class="f-gap"></span>${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Choose', '揀呢個'), () => { out = at; m.close(); })}</div>`;
    }, { label: title, className: 'sheet f-mid', onClose: () => ok(out) });
  });
}
/** The files that could not be read, each with its reason. */
export function showUnread(names: { name: string; why: string }[], all: number): void {
  const title = tp(all === 1 ? '1 file could not be read' : `${all} files could not be read`, `${all} 個檔案讀唔到`);
  openModal((m) => html`${head(m, title)}<ul class="f-unread">${names.map((x) => html`<li><strong data-user-text>${x.name}</strong><small>${zh(x.why)}</small></li>`)}</ul>${all > names.length ? html`<p class="muted">${tp(`and ${all - names.length} more`, `仲有 ${all - names.length} 個`)}</p>` : nothing}<div class="actions row">${btn(tp('Done', '搞掂'), () => m.close())}</div>`, { label: title, className: 'sheet f-small' });
}
export function askClash(names: string[]): Promise<'version' | 'both' | 'skip' | null> {
  return new Promise((ok) => { let out: 'version' | 'both' | 'skip' | null = null; const title = names.length === 1 ? tp(`${names[0]} is here already`, `${names[0]} 已經喺度`) : tp(`${names.length} names are here already`, `有 ${names.length} 個名已經喺度`), ways: ['version' | 'both' | 'skip', string, string, string][] = [['version', 'history', tp('Make a new version', '做新版本'), tp('The old one stays under Versions.', '舊嗰個留喺「版本」入面。')], ['both', 'file_copy', tp('Keep both', '兩個都留'), tp('The new one gets a number behind its name.', '新嗰個個名後面會加個數字。')], ['skip', 'block', tp('Leave those out', '跳過佢哋'), tp('Only what is not here yet goes in.', '淨係放未有嘅嘢入去。')]];
    openModal((m) => html`${head(m, title)}<div class="f-ways">${ways.map(([id, i, a, b]) => html`<button @click=${() => { out = id; m.close(); }}>${icon(i)}<span><strong>${a}</strong><small>${b}</small></span></button>`)}</div>`, { label: title, className: 'sheet f-small', onClose: () => ok(out) }); });
}
export function askColor(l: Item[]): void {
  const give = (value: string) => void act('mark', { ids: l.map((x) => x.id), field: 'color', value }), now = l.every((x) => x.color === l[0].color) ? l[0].color : '', own = OWN.test(now) ? now : '', from = document.activeElement;
  openModal((m) => html`${head(m, tp('Folder colour', '資料夾顏色'))}<div class="f-colors">${FOLDER_COLORS.map(([id, en, yue]) => html`<button aria-pressed=${String(l.every((x) => x.color === id))} @click=${() => { give(id); m.close(); }}><span class="f-ic" data-tone=${id || 'folder'}>${icon('folder')}</span>${tp(en, yue)}</button>`)}
    <button class="wide" aria-pressed=${String(!!own)} @click=${() => { m.close(); openPicker({ title: tp('Folder colour', '資料夾顏色'), value: own || '#1a66d2', anchor: from, confirm: tp('Use this colour', '用呢隻色'), onPick: (hex) => give(hex.toLowerCase()) }); }}><span class="f-ic" data-tone=${toneFor({ kind: 'folder', name: '', color: own })}>${icon('palette')}</span>${tp('Any colour…', '任何顏色…')}</button></div>`, { label: tp('Folder colour', '資料夾顏色'), className: 'sheet f-small' });
}
export function askNote(x: Item): void {
  let note = x.note, tags = x.tags.join(', ');
  openModal((m) => html`${head(m, x.name)}<div class="f-form">${textField(tp('Tags', '標籤'), tags, (v) => { tags = v; }, { supporting: tp('Words with a comma between them. Search finds them.', '用逗號分開，搵嘢都搵到。') })}${textField(tp('Note', '備註'), note, (v) => { note = v; }, { multiline: true, rows: 4 })}
    <div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Save', '儲存'), async () => { const l = [...new Set(tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean))].slice(0, 30); if (await act('mark', { ids: [x.id], field: 'tags', value: l }) && await act('mark', { ids: [x.id], field: 'note', value: note.slice(0, 4000) })) m.close(); })}</div></div>`, { label: tp('Tags and note', '標籤同備註'), className: 'sheet f-small' });
}

// ---- Export ----
interface Format { id: string; ext: string; name: string; lock?: boolean; most?: number; heavy?: boolean; one?: boolean; needs?: string }
const ABOUT: Record<string, [string, string]> = { plain: ['Just the files and folders', '原汁原味嘅檔案同資料夾'], zip: ['Opens everywhere', '邊度都開到'], '7z': ['Smallest, and hides names behind a password', '最細，加密碼連檔名都睇唔到'], tar: ['No squeezing, for Linux', '唔壓縮，Linux 啱用'], 'tar.gz': ['The usual one on Linux', 'Linux 最常見'], 'tar.xz': ['Very small, slow', '好細，但慢'], 'tar.bz2': ['Small, for older programs', '細，舊程式都開到'], 'tar.zst': ['Fast and small', '又快又細'], 'tar.br': ['Small for text', '文字特別細'], 'tar.lz4': ['Fastest', '最快'], gz: ['One file, squeezed', '一個檔案，壓細佢'] };
let lastFormat = 'zip';
export function askExport(l: Item[]): void {
  let format = lastFormat, password = '', name = l.length === 1 ? l[0].name.replace(/\.[^.]+$/, '') : 'Material Storage', level = 5, formats: Format[] = [], total = 0, files = 0;
  const one = l.length === 1 && l[0].kind === 'file', title = tp('Export', '匯出');
  void Promise.all([call<Format[]>('formats'), ...l.map((x) => call('item', { id: x.id }))]).then(([f, ...is]) => { formats = f.filter((x) => (one || !x.one) && (inApp() || !x.needs)); for (const i of is) { total += i?.inside.size ?? 0; files += i?.inside.files ?? 0; } if (!formats.some((x) => x.id === format)) format = 'zip'; m.redraw(); });
  const m = openModal((mm) => {
    const f = formats.find((x) => x.id === format), big = !!f?.most && (f.heavy || !!password) && total > f.most;
    const run = async () => { lastFormat = format; const r = await act('send', { ids: l.map((x) => x.id), format, password: f?.lock && password ? password : undefined, name, level, to: inApp() ? { ask: true } : { downloads: true } }); if (r && !r.cancelled) mm.close(); };
    return html`${head(mm, title)}<p class="muted">${tp(`${files} ${files === 1 ? 'file' : 'files'}, ${bytes(total)}. They come out open, without your lock.`, `${files} 個檔案，${bytes(total)}。匯出嚟就冇咗你把鎖。`)}</p>
      <div class="f-formats" role="radiogroup" aria-label=${tp('Format', '格式')}>${formats.map((x) => html`<button role="radio" aria-checked=${String(x.id === format)} class=${x.id === format ? 'on' : ''} @click=${() => { format = x.id; mm.redraw(); }}><strong>${x.id === 'plain' ? tp('As they are', '原樣') : `.${x.ext}`}</strong><small>${tp(...ABOUT[x.id])}</small></button>`)}</div>
      ${format === 'plain' ? nothing : textField(tp('Name', '名'), name, (v) => { name = v; })}
      ${f?.lock ? textField(tp('Password for it, if you want one', '想要嘅話，加個密碼'), password, (v) => { const had = !!password; password = v; if (had !== !!v) mm.redraw(); }, { type: 'password', supporting: tp('Give it to the other person another way than the file.', '用另一個方法將密碼話俾對方知，唔好同檔案一齊送。') }) : nothing}
      ${f && (f.heavy || ['tar.zst', 'tar.br'].includes(f.id)) ? select(tp('How hard to squeeze', '壓幾緊'), String(level), [['1', tp('Fast', '快')], ['5', tp('Normal', '正常')], ['9', tp('Smallest, slow', '最細，慢')]], (v) => { level = Number(v); mm.redraw(); }) : nothing}
      ${big ? html`<p class="f-wrong" role="alert">${tp('This way works with up to 1.5 GB. Take Zip without a password, or Tar.', '呢種最多 1.5 GB。揀冇密碼嘅 Zip，或者 Tar。')}</p>` : nothing}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => mm.close(), { kind: 'text' })}${btn(inApp() ? tp('Choose where', '揀放喺邊') : tp('Export', '匯出'), run, { disabled: !f || big, important: true, icon: 'ios_share' })}</div>`;
  }, { label: title, className: 'sheet f-mid' });
}

export { chip, iconBtn, toggle, me, everything, toast };
