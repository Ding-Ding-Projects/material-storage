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
import { act, everything, folders, me, places } from './state';
import { FOLDER_COLORS } from './kinds';

const head = (m: Modal, title: string) => html`<div class="sheet-head"><h2 data-user-text>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>`;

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

/** Every folder, as a tree that can be searched. `not`: folders that cannot go into themselves. */
export function askFolder(title: string, not: string[]): Promise<string | null> {
  return new Promise((ok) => {
    let at = 'root', out: string | null = null; const search = newSearch(), openOnes = new Set<string>(['root']);
    openModal((m) => {
      const all = folders().value ?? [], banned = new Set(not); let more = true; while (more) { more = false; for (const f of all) if (banned.has(f.parent) && !banned.has(f.id)) { banned.add(f.id); more = true; } }
      const list = all.filter((f) => !banned.has(f.id)), byParent = new Map<string, typeof list>(); for (const f of list) byParent.set(f.parent, [...(byParent.get(f.parent) ?? []), f]);
      const row = (id: string, name: string, deep: number, color = ''): TemplateResult => { const kids = byParent.get(id) ?? [], isOpen = openOnes.has(id); return html`<li><div class="f-branch ${at === id ? 'on' : ''}" style="--deep:${deep}">${kids.length ? html`<button class="f-twist" aria-label=${isOpen ? tp(`Fold ${name}`, `摺埋 ${name}`) : tp(`Unfold ${name}`, `打開 ${name}`)} aria-expanded=${String(isOpen)} @click=${() => { if (isOpen) openOnes.delete(id); else openOnes.add(id); m.redraw(); }}>${plain() ? (isOpen ? '-' : '+') : icon(isOpen ? 'expand_more' : 'chevron_right')}</button>` : html`<span class="f-twist"></span>`}<button class="f-pick" aria-pressed=${String(at === id)} @click=${() => { at = id; m.redraw(); }} @dblclick=${() => { out = id; m.close(); }}><span class="f-ic" data-tone=${color || 'folder'}>${icon(id === 'root' ? 'home_storage' : 'folder')}</span><span data-user-text>${name}</span></button></div>${isOpen && kids.length ? html`<ul>${[...kids].sort((a, b) => a.name.localeCompare(b.name)).map((k) => row(k.id, k.name, deep + 1, k.color))}</ul>` : nothing}</li>`; };
      const found = search.text ? filterBy(search, list, (f) => f.name, () => m.redraw()).items : null;
      return html`${head(m, title)}${searchBox({ label: tp('Search folders', '搵資料夾'), state: search, onChange: () => m.redraw(), id: 'folder-search' })}
        <ul class="f-tree" role="tree">${found ? found.slice(0, 200).map((f) => row(f.id, f.name, 0, f.color)) : row('root', tp('My files', '我的檔案'), 0)}</ul>${found && !found.length ? html`<p class="muted">${tp('No folder matches that.', '冇資料夾啱呢個字。')}</p>` : nothing}
        <div class="actions row">${btn(tp('New folder here', '喺度開個新資料夾'), async () => { const n = await askName(tp('New folder', '新資料夾')); if (!n) return; const r = await act('folder', { parent: at, name: n }); if (r) { openOnes.add(at); at = r.id; m.redraw(); } }, { kind: 'text', icon: 'create_new_folder' })}<span class="f-gap"></span>${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Choose', '揀呢個'), () => { out = at; m.close(); })}</div>`;
    }, { label: title, className: 'sheet f-mid', onClose: () => ok(out) });
  });
}
export function askClash(names: string[]): Promise<'version' | 'both' | 'skip' | null> {
  return new Promise((ok) => { let out: 'version' | 'both' | 'skip' | null = null; const title = names.length === 1 ? tp(`${names[0]} is here already`, `${names[0]} 已經喺度`) : tp(`${names.length} names are here already`, `有 ${names.length} 個名已經喺度`), ways: ['version' | 'both' | 'skip', string, string, string][] = [['version', 'history', tp('Make a new version', '做新版本'), tp('The old one stays under Versions.', '舊嗰個留喺「版本」入面。')], ['both', 'file_copy', tp('Keep both', '兩個都留'), tp('The new one gets a number behind its name.', '新嗰個個名後面會加個數字。')], ['skip', 'block', tp('Leave those out', '跳過佢哋'), tp('Only what is not here yet goes in.', '淨係放未有嘅嘢入去。')]];
    openModal((m) => html`${head(m, title)}<div class="f-ways">${ways.map(([id, i, a, b]) => html`<button @click=${() => { out = id; m.close(); }}>${icon(i)}<span><strong>${a}</strong><small>${b}</small></span></button>`)}</div>`, { label: title, className: 'sheet f-small', onClose: () => ok(out) }); });
}
export function askColor(l: Item[]): void { openModal((m) => html`${head(m, tp('Folder colour', '資料夾顏色'))}<div class="f-colors">${FOLDER_COLORS.map(([id, en, yue]) => html`<button aria-pressed=${String(l.every((x) => x.color === id))} @click=${() => { void act('mark', { ids: l.map((x) => x.id), field: 'color', value: id }); m.close(); }}><span class="f-ic" data-tone=${id || 'folder'}>${icon('folder')}</span>${tp(en, yue)}</button>`)}</div>`, { label: tp('Folder colour', '資料夾顏色'), className: 'sheet f-small' }); }
export function askNote(x: Item): void {
  let note = x.note, tags = x.tags.join(', ');
  openModal((m) => html`${head(m, x.name)}<div class="f-form">${textField(tp('Tags', '標籤'), tags, (v) => { tags = v; }, { supporting: tp('Words with a comma between them. Search finds them.', '用逗號分開，搵嘢都搵到。') })}${textField(tp('Note', '備註'), note, (v) => { note = v; }, { multiline: true, rows: 4 })}
    <div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Save', '儲存'), async () => { const l = [...new Set(tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean))].slice(0, 30); await act('mark', { ids: [x.id], field: 'tags', value: l }); await act('mark', { ids: [x.id], field: 'note', value: note.slice(0, 4000) }); m.close(); })}</div></div>`, { label: tp('Tags and note', '標籤同備註'), className: 'sheet f-small' });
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

// ---- Shared link ----
export function askShare(x: Item): void {
  let link = '', busy = false, wrong = ''; const title = tp('Share a locked link', '分享上咗鎖嘅連結'), can = places().some((p) => ['github', 'host'].includes(p.kind) && !p.away && !p.off);
  const make = async (m: Modal) => { busy = true; wrong = ''; m.redraw(); try { link = (await call('share', { id: x.id })).link; sound('success'); } catch (e) { wrong = zh((e as Error).message) ?? ''; } busy = false; m.redraw(); };
  openModal((m) => html`${head(m, title)}<div class="f-shared"><span class="f-ic">${icon('lock')}</span><div><strong data-user-text>${x.name}</strong><small>${bytes(x.size)}</small></div></div>
    ${link ? html`<label class="plain-field"><span>${tp('The link', '條連結')}</span><input readonly .value=${link} @focus=${(e: Event) => (e.target as HTMLInputElement).select()}></label><p class="muted">${tp('Anyone with the whole link can open this one file. The key is the part after the #, and no website ever gets it.', '邊個有成條連結都開到呢個檔案，淨係呢個。鎖匙喺 # 後面，冇網站會收到。')}</p>
      <div class="actions row">${btn(tp('Copy', '複製'), () => void copy(link, tp('The link', '條連結')), { icon: 'content_copy' })}${typeof navigator !== 'undefined' && 'share' in navigator ? btn(tp('Send', '送出'), () => void navigator.share({ title: x.name, url: link }).catch(() => {}), { kind: 'tonal', icon: 'share' }) : nothing}${btn(tp('Done', '搞掂'), () => m.close(), { kind: 'text' })}</div>`
    : html`<p>${tp('A copy of this file gets a lock of its own and goes to your storage place. You get a link with the key in it.', '呢個檔案會有份獨立上鎖嘅副本，放喺你嘅儲存地方，你就會有條帶鎖匙嘅連結。')}</p><p class="muted">${tp('You can stop sharing later. A copy that someone already took stays with them.', '之後可以停止分享。人哋已經攞咗嘅副本就收唔返。')}</p>${x.size > 20 << 20 && x.size <= 60 << 20 ? html`<p class="muted">${tp('This one is over 20 MB, so it opens in the app and most likely not in a browser.', '呢個大過 20 MB，會喺程式度打開，瀏覽器好大機會開唔到。')}</p>` : nothing}${x.size > 60 << 20 ? html`<p class="f-wrong">${tp('A shared file can have up to 60 MB. Export it instead.', '分享最多 60 MB，大過就用匯出。')}</p>` : nothing}${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${can ? btn(busy ? tp('Making it', '整緊') : tp('Make the link', '整條連結'), () => void make(m), { important: true, icon: 'link', disabled: busy || x.size > 60 << 20 }) : btn(tp('Connect a storage place first', '先接駁個儲存地方'), () => { m.close(); location.hash = '#/places'; }, { icon: 'add_link' })}</div>`}`, { label: title, className: 'sheet f-small' });
}
export { chip, iconBtn, toggle, me, everything, toast };
