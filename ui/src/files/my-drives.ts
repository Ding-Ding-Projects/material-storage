// The drives of an account: one sign-in, as many drives as a person wants. The list of them, the quick change from one to
// another, a new one, and everything about one of them. What a drive holds is in the other pages, which always show the open one.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, select, textField } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { openModal, Modal } from '../modal';
import { contextMenu, formatTime, MenuItem, sound, toast } from '../ui';
import { bytes } from '../kit/format';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { shapePath, Shape } from '../shapes';
import { call, DriveRow, Place } from './client';
import { act, me } from './state';
import { placeIcon, placeName } from './details';

// ---- What a drive looks like ----
export const DRIVE_COLORS: [string, string, string][] = [['', 'Like the app', '跟程式'], ['blue', 'Blue', '藍'], ['teal', 'Teal', '青'], ['green', 'Green', '綠'], ['amber', 'Yellow', '黃'], ['orange', 'Orange', '橙'], ['red', 'Red', '紅'], ['pink', 'Pink', '粉紅'], ['purple', 'Purple', '紫']];
const PICTURES: [string, string, string, string][] = [['folder', 'folder', 'Folder', '資料夾'], ['image', 'image', 'Pictures', '相'], ['movie', 'movie', 'Films', '片'], ['headphones', 'headphones', 'Music', '音樂'], ['work', 'work', 'Work', '返工'], ['school', 'school', 'School', '返學'], ['home', 'home', 'Home', '屋企'], ['book', 'menu_book', 'Books', '書'], ['game', 'sports_esports', 'Games', '遊戲'], ['food', 'restaurant', 'Food', '食'], ['code', 'code', 'Code', '程式碼'], ['money', 'payments', 'Money', '錢'], ['heart', 'favorite', 'Heart', '心'], ['cake', 'cake', 'Cake', '蛋糕'], ['rocket', 'rocket_launch', 'Rocket', '火箭'], ['globe', 'public', 'World', '世界'], ['box', 'inventory_2', 'Box', '箱'], ['person', 'person', 'Person', '人']];
const FORMS: Shape[] = ['cookie', 'gem', 'flower', 'clover', 'sunny', 'puffy', 'burst', 'squircle'];
export const glyph = (id: string) => PICTURES.find(([k]) => k === id)?.[1] ?? 'folder', formOf = (id: string) => FORMS[[...id].reduce((n, c) => (n * 7 + c.charCodeAt(0)) % 997, 3) % FORMS.length];
export const emblem = (d: Pick<DriveRow, 'id' | 'color' | 'icon'>, size = 48, on = false): TemplateResult => html`<span class="f-em ${on ? 'on' : ''}" data-c=${d.color || 'app'} style="--em:${size}px" aria-hidden="true">${plain() ? nothing : html`<svg viewBox="0 0 100 100"><path d=${shapePath(formOf(d.id))}></path></svg>`}${icon(glyph(d.icon))}</span>`;

// ---- Which drives there are ----
export const drivesNow = (): DriveRow[] => me().drives ?? [];
export const openDrive = (): DriveRow | undefined => { const s = me(); return s.drives?.find((d) => d.id === s.drive) ?? s.drives?.[0]; };
export const nameOf = (d?: Pick<DriveRow, 'name'>): string => d?.name || tp('My drive', '我隻碟');
/** The name to use where a page speaks of the files that are open. With one drive nothing is said about drives. */
/** Whether that is a name the person gave, and not a word of the app. */
export const hereNamed = (): boolean => !!openDrive()?.name;
export const hereName = (): string => (drivesNow().length > 1 || openDrive()?.name ? nameOf(openDrive()) : tp('My files', '我的檔案'));
const count = (d: DriveRow) => (d.files === undefined ? tp('Not opened here yet', '喺度未開過') : tp(`${d.files} ${d.files === 1 ? 'file' : 'files'}, ${bytes(d.size ?? 0)}`, `${d.files} 個檔案，${bytes(d.size ?? 0)}`));
/** How it stands, in a few words: what needs the person comes first. */
export function how(d: DriveRow): { tone: 'bad' | 'go' | 'ok' | 'mute'; icon: string; text: string } {
  const open = d.id === me().drive, y = open ? me().sync : undefined;
  if (d.leaving) return { tone: 'go', icon: 'delete', text: tp('Being removed', '移除緊') }; if (d.aside) return { tone: 'mute', icon: 'inventory_2', text: tp('Set aside', '收埋咗') };
  if (d.trouble) return { tone: 'bad', icon: 'sync_problem', text: tp('A place needs a look', '有個地方要睇下') }; if (!d.places.length) return { tone: 'mute', icon: 'devices', text: d.waiting ? tp('Only on this device', '淨係喺呢部機') : tp('No storage place yet', '未有儲存地方') };
  if (y?.state === 'working' && y.total) return { tone: 'go', icon: 'cloud_upload', text: tp(`Sending ${y.done} of ${y.total}`, `送緊 ${y.done} / ${y.total}`) }; if (d.waiting) return { tone: 'go', icon: 'cloud_upload', text: tp(`${d.waiting} ${d.waiting === 1 ? 'part' : 'parts'} to send`, `仲有 ${d.waiting} 份要送`) };
  return { tone: 'ok', icon: 'cloud_done', text: tp('Everything is copied', '全部都抄好') };
}
const stand = (d: DriveRow) => { const h = how(d); return html`<span class="f-how" data-tone=${h.tone}>${plain() ? nothing : icon(h.icon)}${h.text}</span>`; };
const marks = (d: DriveRow) => html`<span class="f-marks" role="img" aria-label=${d.places.length ? tp(`Kept at ${d.places.map((p) => placeName(p)).join(', ')}`, `擺喺 ${d.places.map((p) => placeName(p)).join('、')}`) : tp('No storage place yet', '未有儲存地方')}>${d.places.slice(0, 5).map((p) => html`<span class="f-mk tiny" data-kind=${p.kind}>${plain() ? placeName(p) : icon(placeIcon(p.kind))}</span>`)}</span>`;

/** Goes to another drive. The page of a folder belongs to the drive it is in, so the way leads to the first page of files. */
export async function show(id: string, then = '#/files'): Promise<void> { if (/^#\/(files|folder|drives)/.test(location.hash) || then !== '#/files') location.hash = then; if (id !== me().drive) await act('drives.show', { id }); }

// ---- The quick change ----
const quick = newSearch();
export function openSwitcher(): void {
  quick.text = '';
  const title = tp('Your drives', '你啲碟');
  openModal((m) => { const l = drivesNow().filter((d) => !d.aside && !d.leaving), f = filterBy(quick, l, nameOf, () => m.redraw()).items, s = me();
    return html`<div class="f-switch-top">${plain() ? nothing : html`<span class="f-face">${(s.email ?? '?')[0].toUpperCase()}</span>`}<div><strong data-user-text>${s.email}</strong><small>${tp(`One sign-in, ${l.length} ${l.length === 1 ? 'drive' : 'drives'}`, `一個登入，${l.length} 隻碟`)}</small></div>${iconBtn('lock', tp('Lock now', '即刻鎖'), () => { m.close(); void act('lock'); })}${iconBtn('close', tp('Close', '閂'), () => m.close())}</div>
      ${l.length > 5 ? searchBox({ label: tp('Find a drive', '搵隻碟'), state: quick, onChange: () => m.redraw(), id: 'drive-quick', small: true }) : nothing}
      <div class="f-picks">${f.slice(0, 200).map((d) => { const on = d.id === s.drive; return html`<button class="f-pick ${on ? 'on' : ''}" aria-current=${on ? 'true' : nothing} @click=${() => { m.close(); void show(d.id); }}>${emblem(d, 44, on)}<span><strong ?data-user-text=${!!d?.name}>${nameOf(d)}</strong><small>${on ? tp('Open now', '而家開緊') : how(d).text}</small></span>${on && !plain() ? icon('check') : nothing}</button>`; })}${f.length ? nothing : html`<p class="muted">${tp('No drive is called that.', '冇碟叫呢個名。')}</p>`}</div>
      <div class="actions row">${btn(tp('Add a drive', '加隻碟'), () => { m.close(); addDrive(); }, { kind: 'tonal', icon: 'add' })}<span class="f-gap"></span>${btn(tp('All drives', '所有碟'), () => { m.close(); location.hash = '#/drives'; }, { kind: 'text' })}${btn(tp('Account', '戶口'), () => { m.close(); location.hash = '#/account'; }, { kind: 'text' })}</div>`; }, { label: title, className: 'sheet f-small f-switch' });
}

// ---- A new one, and its look ----
type Look = { name: string; color: string; icon: string };
const looks = (v: Look, m: Modal) => html`<fieldset class="f-look"><legend>${tp('Colour', '顏色')}</legend><div class="f-sws" role="radiogroup">${DRIVE_COLORS.map(([id, en, yue]) => html`<button type="button" role="radio" aria-checked=${String(v.color === id)} aria-label=${tp(en, yue)} title=${tp(en, yue)} data-c=${id || 'app'} @click=${() => { v.color = id; m.redraw(); }}>${plain() ? tp(en, yue) : v.color === id ? icon('check') : nothing}</button>`)}</div></fieldset>
  <fieldset class="f-look"><legend>${tp('Picture', '圖案')}</legend><div class="f-ics" role="radiogroup">${PICTURES.map(([id, g, en, yue]) => html`<button type="button" role="radio" aria-checked=${String((v.icon || 'folder') === id)} aria-label=${tp(en, yue)} title=${tp(en, yue)} @click=${() => { v.icon = id; m.redraw(); }}>${plain() ? tp(en, yue) : icon(g)}</button>`)}</div></fieldset>`;
/** Places that a new repository can be made at without the person's help. */
const APART = ['github', 'dockerhub', 'folder'];
const usual = (): DriveRow['places'] => drivesNow().find((d) => d.places.some((p) => p.kind !== 'radicle'))?.places.filter((p) => p.kind !== 'radicle') ?? [];
const listed = (l: { kind: Place['kind'] }[]) => [...new Set(l.map((p) => placeName(p)))].join(tp(' and ', '同'));
const told = (bad: { kind: Place['kind']; message: string }[]) => { for (const b of bad) toast(`${placeName({ kind: b.kind })}: ${zh(b.message)}`, { tone: 'error', timeout: 15_000 }); };
/** Devices whose app is from before drives: when it is told to erase a whole storage place, it takes everything there. */
const older = (): string => (me().devices ?? []).filter((d) => !d.drives && d.id !== me().device.id).map((d) => d.name).join(', ');
export function addDrive(): void {
  const v: Look & { use: 'share' | 'own' } = { name: '', color: DRIVE_COLORS[1 + (drivesNow().length % (DRIVE_COLORS.length - 1))][0], icon: 'folder', use: 'share' }, from = usual(), can = from.filter((p) => APART.includes(p.kind)), title = tp('Add a drive', '加隻碟'); let busy = false, wrong = '', id = `new${drivesNow().length}`;
  const go = async (m: Modal) => {
    if (busy) return; busy = true; wrong = ''; m.redraw();
    try { const r = await call<{ id: string; bad: { kind: Place['kind']; message: string }[] }>('drives.add', { name: v.name, color: v.color, icon: v.icon, use: from.length ? v.use : 'share' }); m.close(); sound('tada'); location.hash = '#/files'; toast(tp(`${v.name.trim()} is ready. It is open now.`, `${v.name.trim()} 整好，而家開緊。`)); told(r.bad); }
    catch (e) { wrong = zh((e as Error).message) ?? String(e); busy = false; m.redraw(); }
  };
  const way = (m: Modal, use: 'share' | 'own', i: string, a: string, b: string) => html`<button type="button" role="radio" aria-checked=${String(v.use === use)} @click=${() => { v.use = use; m.redraw(); }}>${plain() ? (v.use === use ? '(x) ' : '( ) ') : icon(v.use === use ? 'radio_button_checked' : i)}<span><strong>${a}</strong><small>${b}</small></span></button>`;
  openModal((m) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>
    <form class="f-form" @submit=${(e: Event) => { e.preventDefault(); void go(m); }}><div class="f-new">${emblem({ id, color: v.color, icon: v.icon }, 84)}<label class="plain-field"><span>${tp('Name', '名')}</span><input autofocus data-no-draft maxlength="60" autocomplete="off" .value=${v.name} @input=${(e: Event) => { v.name = (e.target as HTMLInputElement).value; }}></label></div>${looks(v, m)}
      ${can.length ? html`<fieldset class="f-look"><legend>${tp('Where its files are kept', '啲檔案擺喺邊')}</legend><div class="f-ways two" role="radiogroup">
        ${way(m, 'share', 'stacks', tp('With your other drives', '同其他碟一齊'), tp(`At ${listed(from)}, where your files are now. Each drive keeps its own key, and nobody sees how many there are.`, `擺喺 ${listed(from)}，同你而家啲檔案一齊。每隻碟自己一條鎖匙，冇人睇到有幾多隻。`))}
        ${way(m, 'own', 'folder_special', tp('In a place of its own', '自己一個地方'), can.every((p) => p.kind === 'folder') ? tp('A new folder inside it, for this drive alone.', '喺入面開個新資料夾，淨係俾呢隻碟。') : tp(`A new repository at ${listed(can)}, for this drive alone.`, `喺 ${listed(can)} 開個新倉庫，淨係俾呢隻碟。`))}</div></fieldset>` : from.length ? html`<p class="muted">${tp(`Its files go to ${listed(from)}, locked with a key of its own.`, `啲檔案去 ${listed(from)}，用自己嘅鎖匙鎖住。`)}</p>` : html`<p class="muted">${tp('Its files stay on this device until you connect a storage place.', '接駁儲存地方之前，啲檔案淨係喺呢部機。')}</p>`}
      ${from.length && (v.use === 'share' || !can.length) && older() ? html`<div class="f-tip">${plain() ? nothing : icon('system_update_alt')}<div><strong>${tp('Update these first', '更新咗呢啲先')}: <span data-user-text>${older()}</span></strong><p>${tp('The app there is from before drives. If somebody has it erase a whole storage place, the other drives there go too. Open the newest app there once and this goes away.', '嗰度嘅程式仲未識多隻碟。如果有人叫佢清空成個儲存地方，入面其他碟都會冇埋。喺嗰度開一次最新嘅程式，呢句就會消失。')}</p></div></div>` : nothing}
      ${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(busy ? tp('Making it', '整緊') : tp('Add the drive', '加呢隻碟'), () => void go(m), { important: true, disabled: busy })}</div><button type="submit" hidden></button></form>`, { label: title, className: 'sheet f-mid' });
}
export function changeLook(d: DriveRow): void {
  const v: Look = { name: d.name || (d.first ? nameOf(d) : ''), color: d.color, icon: d.icon || 'folder' }, title = tp('Name and look', '名同外觀'); let wrong = '';
  const go = async (m: Modal) => { try { await call('drives.change', { id: d.id, ...v }); m.close(); } catch (e) { wrong = zh((e as Error).message) ?? String(e); m.redraw(); } };
  openModal((m) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><form class="f-form" @submit=${(e: Event) => { e.preventDefault(); void go(m); }}><div class="f-new">${emblem({ ...d, ...v }, 84)}<label class="plain-field"><span>${tp('Name', '名')}</span><input autofocus data-no-draft maxlength="60" autocomplete="off" .value=${v.name} @input=${(e: Event) => { v.name = (e.target as HTMLInputElement).value; }}></label></div>${looks(v, m)}
    ${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Save', '儲存'), () => void go(m), { important: true })}</div><button type="submit" hidden></button></form>`, { label: title, className: 'sheet f-mid' });
}

// ---- Setting aside and removing ----
export async function setAside(d: DriveRow, on: boolean): Promise<void> { const r = await act('drives.aside', { id: d.id, on }); if (r) toast(on ? tp(`${nameOf(d)} is set aside. Nothing of it was removed.`, `${nameOf(d)} 收埋咗，冇嘢刪走。`) : tp(`${nameOf(d)} is back.`, `${nameOf(d)} 返咗嚟。`)); }
interface Goes { files?: number; size?: number; bin: number; only: number; shares: number; running: number; places: (DriveRow['places'][number] & { away: boolean })[] }
export function removeDrive(d: DriveRow): void {
  const title = tp(`Remove ${nameOf(d)} for good?`, `永久移除 ${nameOf(d)}？`); let typed = d.leaving ? d.name : '', busy = false, wrong = '', left = false, g: Goes | undefined;
  const same = () => typed.normalize('NFC').trim().toLowerCase() === d.name.normalize('NFC').trim().toLowerCase();
  const go = async (m: Modal, anyway = false) => { if (busy || !same()) return; busy = true; wrong = ''; m.redraw(); try { const r = await call<{ stuck: string[]; own: { kind: Place['kind']; repo?: string }[] }>('drives.remove', { id: d.id, name: typed, anyway }); m.close(); const repos = r.own.filter((p) => p.repo).map((p) => p.repo);
    toast(r.stuck.length ? tp(`${nameOf(d)} is gone. Some locked parts could not be erased at ${listed(r.own)}, because that sign-in may not delete. Nobody can open them.`, `${nameOf(d)} 冇咗。有啲鎖住嘅部分喺 ${listed(r.own)} 刪唔到，因為嗰個登入唔准刪。冇人開到佢哋。`) : repos.length ? tp(`${nameOf(d)} is gone. Its empty repository ${repos[0]} can be deleted on the website.`, `${nameOf(d)} 冇咗。佢個空倉庫 ${repos[0]} 可以喺網站度刪。`) : tp(`${nameOf(d)} is gone.`, `${nameOf(d)} 冇咗。`), { timeout: 12_000 }); } catch (e) { left = (e as { code?: string }).code === 'left'; wrong = zh((e as Error).message) ?? String(e); busy = false; m.redraw(); } };
  const mine = openModal((m) => { const at = g?.places ?? [], line = (i: string, t: unknown) => html`<li>${plain() ? nothing : icon(i)}<span>${t}</span></li>`;
    return html`<div class="sheet-head">${emblem(d, 52)}<h2 data-user-text>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><p>${tp('This goes, and nothing of it can be brought back:', '呢啲會冇晒，冇得搵返：')}</p>
      <ul class="f-goes">${line('description', g ? tp(`${g.files ?? 0} ${g.files === 1 ? 'file' : 'files'}, ${bytes(g.size ?? 0)}${g.bin ? `, and ${g.bin} in its bin` : ''}`, `${g.files ?? 0} 個檔案，${bytes(g.size ?? 0)}${g.bin ? `，仲有 ${g.bin} 個喺垃圾桶` : ''}`) : tp('All its files', '佢所有檔案'))}${g?.shares ? line('link_off', tp(`${g.shares} shared ${g.shares === 1 ? 'link stops' : 'links stop'} working`, `${g.shares} 條分享連結會失效`)) : nothing}
        ${at.length ? line('cloud_off', tp(`Its locked parts at ${listed(at)}. ${at.some((p) => p.shared) ? 'Your other drives there stay as they are.' : ''}`, `佢喺 ${listed(at)} 鎖住嘅部分。${at.some((p) => p.shared) ? '嗰度嘅其他碟唔會郁。' : ''}`)) : nothing}${at.some((p) => p.away) ? line('warning', tp(`${listed(at.filter((p) => p.away))} can only be reached from another device. What lies there stays, and nobody can open it any more.`, `${listed(at.filter((p) => p.away))} 淨係另一部機去到。嗰度嘅嘢會留低，但冇人再開到。`)) : nothing}${line('devices', tp('The copies on all your devices', '你所有機上面嘅副本'))}${line('key_off', tp('Its key. After that not even your recovery key opens anything of it.', '佢條鎖匙。之後連復原鎖匙都開唔返。'))}</ul>
      ${d.leaving || d.aside ? nothing : html`<div class="f-tip">${plain() ? nothing : icon('inventory_2')}<div><strong>${tp('Only want it out of sight?', '淨係想唔見佢？')}</strong><p>${tp('Set it aside. Everything is kept, and one press brings it back.', '收埋佢，樣樣都留住，撳一下就返嚟。')}</p></div>${btn(tp('Set aside', '收埋'), () => { m.close(); void setAside(d, true); }, { kind: 'tonal' })}</div>`}
      <form class="f-form" @submit=${(e: Event) => { e.preventDefault(); void go(m); }}>${d.leaving ? nothing : textField(tp(`Type ${d.name} to go on`, `打「${d.name}」先繼續`), typed, (v) => { typed = v; m.redraw(); })}${wrong ? html`<p class="f-wrong" role="alert">${wrong}</p>` : nothing}<div class="actions row">${btn(tp('Keep it', '留低'), () => m.close(), { kind: 'tonal' })}${left ? btn(tp('Remove it all the same', '照移除'), () => void go(m, true), { kind: 'text' }) : nothing}${btn(busy ? tp('Removing', '移除緊') : left ? tp('Try again', '再試') : tp('Remove for good', '永久移除'), () => void go(m), { disabled: busy || !same() })}</div></form>`; }, { label: title, className: 'sheet f-mid' });
  void call<Goes>('drives.look', { id: d.id }).then((r) => { g = r; mine.redraw(); }).catch(() => {});
}
/** A place of its own, or back to the others. The files are copied first, so this can take a while, and the work shows how far it is. */
async function move(d: DriveRow, own: boolean): Promise<void> { toast(own ? tp('Making the new place and copying everything there first.', '整緊新地方，先將全部抄過去。') : tp('Copying everything to the other place first.', '先將全部抄去另一個地方。')); const r = await act<{ bad: { kind: Place['kind']; message: string }[] }>('drives.move', { id: d.id, own }); if (r) { told(r.bad ?? []); toast(own ? tp(`${nameOf(d)} has a place of its own now.`, `${nameOf(d)} 而家有自己嘅地方。`) : tp(`${nameOf(d)} is kept with your other drives now.`, `${nameOf(d)} 而家同其他碟擺埋一齊。`)); } }

const menuOf = (d: DriveRow): MenuItem[] => { const live = !d.aside && !d.leaving, kin = d.places.filter((p) => APART.includes(p.kind)); return [
  ...(live && d.id !== me().drive ? [{ label: tp('Open', '打開'), icon: 'folder_open', run: () => void show(d.id) }] : []), ...(d.leaving ? [] : [{ label: tp('About this drive', '關於呢隻碟'), icon: 'info', run: () => { location.hash = `#/drives/${d.id}`; } }, { label: tp('Name and look', '名同外觀'), icon: 'palette', run: () => changeLook(d) }]),
  ...(live ? [{ label: tp('Its storage places', '佢啲儲存地方'), icon: 'cloud', run: () => void show(d.id, '#/places') }] : []),
  ...(live && !d.first && kin.some((p) => p.shared) ? [{ label: tp('Give it a place of its own', '俾個自己嘅地方佢'), icon: 'folder_special', run: () => void move(d, true) }] : []), ...(live && !d.first && kin.some((p) => !p.shared) && usual().length ? [{ label: tp('Keep it with the others', '同其他碟擺埋'), icon: 'stacks', run: () => void move(d, false) }] : []),
  ...(d.first || d.leaving ? [] : [{ label: d.aside ? tp('Bring it back', '攞返出嚟') : tp('Set aside', '收埋'), icon: d.aside ? 'unarchive' : 'inventory_2', run: () => void setAside(d, !d.aside) }]), ...(d.first ? [] : [{ label: tp('Remove for good', '永久移除'), icon: 'delete_forever', run: () => removeDrive(d) }])]; };
const more = (d: DriveRow) => iconBtn('more_vert', `${tp('More', '更多')}: ${nameOf(d)}`, (e) => { e.preventDefault(); e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, menuOf(d)); });

// ---- The page of all drives ----
const find = newSearch(); let only = 'all', order = 'last', rows = 60;
function card(d: DriveRow): TemplateResult {
  const on = d.id === me().drive, go = () => { if (d.leaving) removeDrive(d); else if (d.aside) location.hash = `#/drives/${d.id}`; else void show(d.id); };
  return html`<li class="f-dcard ${on ? 'on' : ''} ${d.aside ? 'aside' : ''}" @contextmenu=${(e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); contextMenu(e.clientX, e.clientY, menuOf(d)); }}><button class="f-dgo" @click=${go} aria-label=${on ? tp(`${nameOf(d)}, open now`, `${nameOf(d)}，而家開緊`) : tp(`Open ${nameOf(d)}`, `打開 ${nameOf(d)}`)}>${emblem(d, 60, on)}<span class="f-dname"><strong ?data-user-text=${!!d?.name}>${nameOf(d)}</strong><small>${count(d)}</small></span></button>${more(d)}<div class="f-dfoot">${stand(d)}${on ? html`<span class="f-tag">${tp('Open now', '而家開緊')}</span>` : nothing}${marks(d)}</div></li>`;
}
export function drivesList(tail: unknown = nothing): TemplateResult {
  const all = drivesNow(), aside = all.filter((d) => d.aside).length, pick: Record<string, (d: DriveRow) => boolean> = { all: (d) => !d.aside, send: (d) => !!d.waiting && !d.aside, look: (d) => !!d.trouble || !d.places.length, here: (d) => d.open, aside: (d) => !!d.aside };
  const sorts: Record<string, (a: DriveRow, b: DriveRow) => number> = { last: (a, b) => Number(b.id === me().drive) - Number(a.id === me().drive) || (b.last ?? b.at ?? 0) - (a.last ?? a.at ?? 0), name: (a, b) => nameOf(a).localeCompare(nameOf(b)), size: (a, b) => (b.size ?? 0) - (a.size ?? 0), made: (a, b) => (b.at ?? 0) - (a.at ?? 0) };
  const f = filterBy(find, all.filter(find.text ? () => true : pick[only]), nameOf, redraw), l = [...f.items].sort(sorts[order]);
  return html`<div class="f-page"><section class="f-sheet"><header class="f-head"><div><h1>${tp('Drives', '磁碟')}</h1><p class="muted">${tp('Each drive has its own files, its own storage places and its own key. Make as many as you want.', '每隻碟有自己嘅檔案、儲存地方同鎖匙。想整幾多隻都得。')}</p></div><div class="f-tools">${btn(tp('Add a drive', '加隻碟'), addDrive, { important: true, icon: 'add' })}</div></header>
    ${all.length > 3 ? html`<div class="f-dbar">${searchBox({ label: tp('Find a drive', '搵隻碟'), state: find, onChange: redraw, id: 'drive-find' })}${select(tp('Show', '顯示'), only, [['all', tp('All drives', '所有碟')], ['send', tp('Still sending', '仲送緊')], ['look', tp('Needs you', '要你睇下')], ['here', tp('Running here', '喺度行緊')], ['aside', tp(`Set aside (${aside})`, `收埋咗（${aside}）`)]], (v) => { only = v; redraw(); })}${select(tp('Order', '排序'), order, [['last', tp('Last opened', '最近開過')], ['name', tp('Name', '名')], ['size', tp('Size', '大細')], ['made', tp('Date made', '幾時整')]], (v) => { order = v; redraw(); })}</div>` : nothing}
    <ul class="f-dgrid">${l.slice(0, rows).map(card)}${find.text || only !== 'all' ? nothing : html`<li class="f-dadd"><button @click=${addDrive}>${plain() ? nothing : icon('add')}${tp('Add a drive', '加隻碟')}</button></li>`}</ul>${l.length ? nothing : html`<p class="muted">${f.error ?? tp('No drive fits that.', '冇碟啱。')}</p>`}${l.length > rows ? btn(tp(`Show ${l.length - rows} more`, `再顯示 ${l.length - rows} 隻`), () => { rows += 200; redraw(); }, { kind: 'tonal' }) : nothing}
    ${aside && only !== 'aside' && !find.text ? html`<p>${btn(tp(`${aside} set aside`, `收埋咗 ${aside} 隻`), () => { only = 'aside'; redraw(); }, { kind: 'text', icon: 'inventory_2' })}</p>` : nothing}${tail}</section></div>`;
}

/** Everything about one drive. `tail`: the letter it has on this computer. */
export function drivePage(id: string, tail: (d: DriveRow) => unknown): TemplateResult {
  const d = drivesNow().find((x) => x.id === id); if (!d) return html`<div class="f-page"><div class="f-none"><h1>${tp('That drive is not here', '搵唔到呢隻碟')}</h1><a class="h-pill" href="#/drives">${tp('To all drives', '去睇所有碟')}</a></div></div>`;
  const live = !d.aside && !d.leaving, where = (p: DriveRow['places'][number]) => (p.repo ? `${p.owner ?? p.user?.split('+')[0]} / ${p.repo}` : p.name ?? '');
  return html`<div class="f-page"><section class="f-sheet"><nav class="f-path"><a href="#/drives">${tp('Drives', '磁碟')}</a>${plain() ? ' / ' : icon('chevron_right')}<span ?data-user-text=${!!d?.name}>${nameOf(d)}</span></nav>
    <header class="f-head f-dhead">${emblem(d, 92, d.id === me().drive)}<div><h1 ?data-user-text=${!!d?.name}>${nameOf(d)}</h1><p class="muted">${d.first ? tp('Your first drive. It came with the account.', '你第一隻碟，開戶口嗰陣就有。') : tp(`Made ${formatTime(d.at ?? 0)}. Its key opens nothing but this drive.`, `${formatTime(d.at ?? 0)} 整。佢條鎖匙淨係開到呢隻碟。`)}</p>${stand(d)}</div><div class="f-tools">${live ? btn(tp('Open', '打開'), () => void show(d.id), { important: true, icon: 'folder_open' }) : d.aside ? btn(tp('Bring it back', '攞返出嚟'), () => void setAside(d, false), { important: true, icon: 'unarchive' }) : nothing}${d.leaving ? nothing : btn(tp('Name and look', '名同外觀'), () => changeLook(d), { kind: 'tonal', icon: 'palette' })}${more(d)}</div></header>
    <div class="f-cards three"><div class="f-card"><strong>${d.files ?? '?'}</strong><small>${tp(d.files === 1 ? 'file' : 'files', '個檔案')}</small></div><div class="f-card"><strong>${d.size === undefined ? '?' : bytes(d.size)}</strong><small>${tp('in all', '總共')}</small></div><div class="f-card"><strong>${d.places.length}</strong><small>${tp(d.places.length === 1 ? 'storage place' : 'storage places', '個儲存地方')}</small></div></div>
    <h2>${tp('Where it is kept', '擺喺邊')}</h2>${d.places.length ? html`<ul class="f-links">${d.places.map((p) => html`<li><span class="f-mk" data-kind=${p.kind}>${plain() ? nothing : icon(placeIcon(p.kind))}</span><div><strong>${placeName(p)}</strong><small data-user-text>${where(p)}</small></div><small>${p.shared ? tp('Together with other drives', '同其他碟一齊') : tp('For this drive alone', '淨係呢隻碟用')}</small></li>`)}</ul>` : html`<p class="muted">${tp('Nowhere yet, so its files are only on this device.', '未有，所以啲檔案淨係喺呢部機。')}</p>`}
    ${live ? html`<div class="row wrap">${btn(tp('Change its places', '改佢啲地方'), () => void show(d.id, '#/places'), { kind: 'outlined', icon: 'cloud' })}</div>` : nothing}${live ? tail(d) : nothing}</section></div>`;
}

// ---- Small parts for the other pages ----
/** At the top of the side: which drive is open, and the way to another one. */
export const sideDrive = (): TemplateResult | typeof nothing => { const d = openDrive(), n = drivesNow().filter((x) => !x.aside).length; return d ? html`<button class="f-cur" aria-haspopup="dialog" aria-label=${tp(`Change the drive. ${nameOf(d)} is open`, `轉碟。而家開緊 ${nameOf(d)}`)} @click=${openSwitcher}>${emblem(d, 40, true)}<span><strong ?data-user-text=${!!d?.name}>${nameOf(d)}</strong><small>${n > 1 ? tp(`${n} drives`, `${n} 隻碟`) : tp('Add more drives', '加多啲碟')}</small></span>${plain() ? nothing : icon('unfold_more')}</button>` : nothing; };
/** On the account page. */
export const accountDrives = (): TemplateResult | typeof nothing => { const l = drivesNow().filter((d) => !d.aside); return l.length ? html`<div class="f-hrow"><h2>${tp('Drives', '磁碟')}</h2><span>${l.length > 6 ? btn(tp(`All ${l.length}`, `全部 ${l.length} 隻`), () => { location.hash = '#/drives'; }, { kind: 'text' }) : nothing}${btn(tp('Add a drive', '加隻碟'), addDrive, { kind: 'tonal', icon: 'add' })}</span></div><ul class="f-links">${l.slice(0, 6).map((d) => html`<li>${emblem(d, 44, d.id === me().drive)}<div><strong ?data-user-text=${!!d?.name}>${nameOf(d)}</strong><small>${count(d)}</small></div>${stand(d)}${iconBtn('chevron_right', `${tp('About', '關於')}: ${nameOf(d)}`, () => { location.hash = `#/drives/${d.id}`; })}</li>`)}</ul>` : nothing; };
interface Known { id: string; kind: Place['kind']; repo?: string; owner?: string; user?: string; name?: string; dir?: string; drives: string[] }
let known: Known[] | undefined, asked = '';
/** On the page of storage places: what other drives use already, for this one as well, with one press. */
export function fromOthers(): TemplateResult | typeof nothing {
  const d = openDrive(), key = drivesNow().map((x) => x.places.map((p) => p.id)).join(); if (!d || drivesNow().length < 2) return nothing;
  if (asked !== key) {
    asked = key;
    known = undefined;
    void call<Known[]>('drives.places').then((rows) => {
      if (asked !== key) return;
      known = Array.isArray(rows) ? rows.filter(row => row && Array.isArray(row.drives)) : [];
      redraw();
    }, () => {});
  }
  const l = (known ?? []).filter((p) => !p.drives.includes(d.id)); if (!l.length) return nothing;
  return html`<h2>${tp('Use one that you have already', '用你已經有嘅')}</h2><ul class="f-adds">${l.slice(0, 12).map((p) => html`<li><button @click=${async () => { if (await act('drives.use', { id: d.id, place: p.id })) { sound('tada'); toast(tp('Connected. Your files are on their way.', '接駁好，啲檔案送緊去。')); } }}><span class="f-mk" data-kind=${p.kind}>${plain() ? nothing : icon(placeIcon(p.kind))}</span><span><strong>${placeName(p)}</strong><small data-user-text>${p.repo ? `${p.owner ?? p.user?.split('+')[0]} / ${p.repo}` : p.dir ?? ''}</small><small>${tp(`Used by ${p.drives.map((x) => nameOf(drivesNow().find((y) => y.id === x))).slice(0, 3).join(', ')}`, `${p.drives.map((x) => nameOf(drivesNow().find((y) => y.id === x))).slice(0, 3).join('、')} 用緊`)}</small></span>${plain() ? nothing : icon('add')}</button></li>`)}</ul>`;
}
