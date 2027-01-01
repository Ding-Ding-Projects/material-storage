// The screens of the private vault: making it, its door, what is in it, its settings, and moving files in and out.
// What is typed here is let go as soon as it was used or the screen is left.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, select, toggle } from '../c';
import { tp } from '../i18n';
import { zh } from '../cantonese';
import { redraw } from '../load';
import { bytes } from '../kit/format';
import { openModal, Modal } from '../modal';
import { contextMenu, copy, MenuItem, sound, toast } from '../ui';
import { download } from '../exports';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { act, folder, keep } from './state';
import { call, Crumb, Item, Refused } from './client';
import { bars, files, sieve, viewSwitch, clearFilters } from './view';
import { detailsPanel } from './details';
import { askName } from './dialogs';
import { endView } from './viewer';
import * as pick from './pick';
import * as a from './actions';
import * as n from './nook';

const small = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const phoneKind = (): string => (globalThis as any).Capacitor?.getPlatform?.() ?? '';
/** What the device calls the way in with a face or a finger. */
export const faceName = (): string => (phoneKind() === 'ios' ? tp('Face ID or Touch ID', 'Face ID 或者 Touch ID') : phoneKind() === 'android' ? tp('Your face or finger', '你個樣或者手指') : 'Windows Hello');
const why = () => tp('Open your private vault', '打開你個私人夾萬');
const say = (e: unknown) => zh((e as Error).message) ?? String((e as Error).message ?? e);

// ---- Pictures ----
const art = (open: boolean, size: number): TemplateResult | typeof nothing => (plain() ? nothing : html`<svg class="v-door ${open ? 'open' : ''}" width=${size} height=${size} viewBox="0 0 200 200" aria-hidden="true"><rect x="10" y="10" width="180" height="180" rx="58"></rect><circle class="a" cx="100" cy="100" r="66"></circle><g class="w"><circle cx="100" cy="100" r="54"></circle><path d="M100 64v72M68.8 82l62.4 36M68.8 118l62.4-36"></path></g><circle class="b" cx="100" cy="100" r="17"></circle></svg>`);

// ---- What is being typed ----
type Step = '' | 'sheet';
const fresh = () => ({ step: '' as Step, kind: 'pin' as 'pin' | 'password', one: '', two: '', face: true, sheet: '', last: '', code: '', words: '', lost: false, show: false, busy: false, wrong: '', asked: false });
let s = fresh();
/** Nothing typed stays when the page is left, the vault closes or the files are locked. */
const wipe = (asked = false) => { s = { ...fresh(), asked }; };
n.beforeClosing(async (own) => { await endView(own, true); });
n.whenClosed(() => { void endView(n.isIn, false); wipe(true); Object.assign(inner, newSearch()); clearFilters(); });
if (typeof addEventListener === 'function') addEventListener('hashchange', () => { if (!n.atHash()) { wipe(); Object.assign(inner, newSearch()); } });
const run = async (f: () => Promise<unknown>, draw: () => void = redraw): Promise<boolean> => {
  if (s.busy) return false; s.busy = true; s.wrong = ''; draw(); let ok = true;
  try { await f(); } catch (e) { ok = false; s.wrong = say(e); sound('error'); } s.busy = false; draw(); return ok;
};
const PIN = { inputmode: 'numeric', maxlength: '12' } as const;
interface Box { help?: unknown; kind?: 'pin' | 'password' | 'text'; focus?: boolean; after?: unknown; next?: boolean }
const box = (id: string, label: string, value: string, set: (v: string) => void, o: Box = {}): TemplateResult => html`<label class="f-in"><span>${label}</span><span class="f-in-row"><input id=${id} type=${o.kind === 'text' || s.show ? 'text' : 'password'} inputmode=${o.kind === 'pin' ? PIN.inputmode : 'text'} maxlength=${o.kind === 'pin' ? PIN.maxlength : '400'} autocomplete=${o.next ? 'new-password' : 'off'} data-no-draft autocapitalize="none" spellcheck="false" ?autofocus=${o.focus} .value=${value} @input=${(e: Event) => { set((e.target as HTMLInputElement).value); s.wrong = ''; }}>${o.after ?? nothing}</span>${o.help ? html`<small>${o.help}</small>` : nothing}</label>`;
const eye = (draw: () => void = redraw) => iconBtn(s.show ? 'visibility_off' : 'visibility', s.show ? tp('Hide it', '收埋') : tp('Show it', '睇下'), () => { s.show = !s.show; draw(); });
const wrong = () => (s.wrong ? html`<p class="f-wrong" role="alert">${s.wrong}</p>` : nothing);
const word = (k: 'pin' | 'password') => (k === 'pin' ? 'PIN' : tp('password', '密碼'));
const page = (body: unknown, cls = '') => html`<div class="f-page"><section class="f-sheet v-page ${cls}">${body}</section></div>`;
const head = (title: string, back: string, label: string) => html`<header class="v-head"><a class="v-back" href=${back} aria-label=${label} title=${label}>${plain() ? label : icon('arrow_back')}</a><h1>${title}</h1></header>`;
const card = (i: string, t: unknown, sub: unknown, c: unknown = nothing) => html`<div class="v-card">${plain() ? nothing : html`<span class="f-ic" data-tone="blue">${icon(i)}</span>`}<div><strong>${t}</strong><small>${sub}</small></div>${c}</div>`;

/** A password or a PIN, typed twice. */
function pair(draw: () => void, kinds: 'pin' | 'password' = s.kind, label = kinds === 'pin' ? tp('New PIN', '新 PIN') : tp('New password', '新密碼')): TemplateResult {
  return html`<div class="v-pair">${box('v-one', label, s.one, (v) => { s.one = v; }, { kind: kinds, next: true, after: eye(draw), help: kinds === 'pin' ? tp('6 to 12 digits. Not the code of your phone.', '6 至 12 個數字。唔好用部電話個密碼。') : tp('At least 8 characters. Not the password of your account.', '最少 8 個字。唔好用戶口個密碼。') })}${box('v-two', tp('The same again', '再打一次'), s.two, (v) => { s.two = v; }, { kind: kinds, next: true })}</div>`;
}
const same = () => { if (s.one !== s.two) throw new Error(tp('The two are not the same.', '兩次打得唔同。')); };
const kinds = (draw: () => void) => html`<div class="v-kinds" role="group" aria-label=${tp('How to open it', '點樣開')}>${([['pin', 'dialpad', 'PIN', tp('At least 6 digits. Each device gets its own.', '最少 6 個數字，每部機各有一個。')], ['password', 'password', tp('A password', '密碼'), tp('Works on every device. At least 8 characters.', '每部機都用得，最少 8 個字。')]] as const).map(([k, i, t, d]) => html`<button type="button" class=${s.kind === k ? 'on' : ''} aria-pressed=${String(s.kind === k)} @click=${() => { s.kind = k; s.one = s.two = s.wrong = ''; draw(); }}>${plain() ? nothing : icon(i)}<strong>${t}</strong><small>${d}</small></button>`)}</div>`;

// ---- Making it ----
const sheetFile = (sheet: string) => `Recovery code of a private vault in Material Storage\n\n${sheet}\n\nMade: ${new Date().toISOString().slice(0, 10)}\n\nIt opens the private vault when the PIN or password is forgotten, and once on a new device with a PIN.\nWhoever has it and can sign in to the account can open the vault. Keep it on paper or on another device, not in Material Storage.\n`;
function keepIt(draw: () => void, done: () => void, back: () => void, yes: string): TemplateResult {
  return html`<h1>${tp('Keep this code', '收好呢條鎖匙')}</h1><p class="v-lead">${tp('It opens the vault when you forget how, and once on every new device that uses a PIN. It is shown now and never again. Without it nobody can help, us included.', '唔記得點開嗰陣用佢開，用 PIN 嘅新裝置亦都要打一次。淨係而家顯示，之後唔會再見到。冇咗佢冇人幫到你，我哋都唔得。')}</p>
    <div class="f-words" role="text" aria-label=${s.sheet}>${s.sheet.split(' ').map((w) => html`<span>${w}</span>`)}</div>
    <div class="row wrap">${btn(tp('Print', '列印'), () => print(), { kind: 'tonal', icon: 'print' })}${btn(tp('Copy', '複製'), () => void copy(s.sheet, tp('The code', '條鎖匙')), { kind: 'tonal', icon: 'content_copy' })}${btn(tp('Save as a file', '存做檔案'), () => download('Recovery code of my private vault.txt', sheetFile(s.sheet), 'text/plain'), { kind: 'tonal', icon: 'download' })}</div>
    <p class="muted">${tp('Do not keep it in this storage. Somebody who gets in here would find it.', '唔好擺喺呢個儲存入面，入到嚟嘅人就會搵到。')}</p>
    <form class="f-form" @submit=${(e: Event) => { e.preventDefault(); done(); }}>${box('v-last', tp('Type the last group, so we know you have it', '打最後一組，等我哋知你收好咗'), s.last, (v) => { s.last = v; }, { kind: 'text' })}${wrong()}
      <div class="f-go">${btn(tp('Back', '返去'), back, { kind: 'text' })}${btn(s.busy ? tp('Working', '做緊') : yes, done, { important: true, disabled: s.busy, icon: 'lock_open' })}</div><button type="submit" hidden></button></form>`;
}
function startPage(): TemplateResult {
  const next = () => void run(async () => { same(); s.sheet = (await call<{ sheet: string }>('nook.plan', { kind: s.kind, code: s.one })).sheet; s.step = 'sheet'; });
  const make = () => void run(async () => { const face = s.face && n.door().face; await call('nook.make', { last: s.last }); wipe(true); sound('success'); if (face) await faceOn(); });
  if (s.step === 'sheet') return page(html`<div class="v-mid wide">${keepIt(redraw, make, () => { s.step = ''; s.sheet = s.last = s.wrong = ''; redraw(); }, tp('Open my vault', '打開我個夾萬'))}</div>`);
  return page(html`<div class="v-start"><div>${art(false, 180)}<h1>${tp('A vault inside your storage', '儲存入面嘅夾萬')}</h1><p class="v-lead">${tp('For the few things nobody should stumble on. It has a lock of its own, so your normal sign-in does not open it. Its files stay out of search, photos, recent files and your drives.', '擺啲唔想俾人撞到嘅嘢。佢有自己把鎖，平時登入開唔到。入面嘅檔案唔會喺搵嘢、相片、最近同磁碟出現。')}</p></div>
    <form class="f-form" @submit=${(e: Event) => { e.preventDefault(); next(); }}><h2>${tp('How do you want to open it?', '想點樣開佢？')}</h2>${kinds(redraw)}${pair(redraw)}
      ${n.door().face ? toggle(tp(`${faceName()} too`, `${faceName()} 都得`), s.face, (v) => { s.face = v; redraw(); }, tp(`The ${word(s.kind)} always works as well.`, `${word(s.kind)}照樣用得。`)) : nothing}${wrong()}
      <div class="f-go"><a href="#/vault/limits">${tp('What it hides, and what not', '佢收埋到乜，收埋唔到乜')}</a>${btn(s.busy ? tp('Working', '做緊') : tp('Next: your way back in', '下一步：點樣返入去'), next, { important: true, disabled: s.busy })}</div><button type="submit" hidden></button></form></div>`);
}
async function faceOn(): Promise<void> { const r = await act<{ yes: boolean; why?: string }>('nook.faceOn', { why: why() }); if (r && !r.yes) toast(r.why === 'none' ? tp('This device cannot keep a face or finger for it.', '呢部機收唔到個樣或者手指。') : tp('It was not switched on. You can do that in the vault settings.', '開唔到。可以去夾萬設定再開。')); }

// ---- The door ----
let ticking: ReturnType<typeof setInterval> | undefined;
/** Draws again each second while a wait or the time to closing is on screen. */
function tick(on: boolean, draw: () => void): void { if (!on) return; if (!ticking) ticking = setInterval(() => { clearInterval(ticking); ticking = undefined; draw(); }, 1000); }
const clock = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
async function faceOpen(draw: () => void, opened: () => void): Promise<void> {
  s.asked = true; const r = await call<{ yes: boolean; why?: string }>('nook.face', { why: why() }).catch(() => ({ yes: false, why: 'failed' })); if (r.yes) { wipe(true); opened(); return; }
  if (r.why === 'new' || r.why === 'gone') s.wrong = tp('A face or finger was added on this device, so that way in has ended. Open the vault, then switch it on again.', '呢部機加咗新樣或者手指，所以呢個入法冇咗。開咗夾萬再重新開返佢。'); draw();
}
/** The door, on its page and over another one. */
function doorForm(draw: () => void, opened: () => void, o: { size?: number; title?: unknown } = {}): TemplateResult {
  const d = n.door(), kind = d.kind ?? 'pin', wait = (d.until ?? 0) - Date.now(), lost = s.lost || !d.here, pad = kind === 'pin' && small();
  if (!lost && d.faceOn && !s.asked && wait <= 0) void faceOpen(draw, opened);
  if (wait > 0) tick(true, draw);
  const go = () => void run(async () => { await call('nook.open', { code: s.code }); wipe(true); sound('success'); opened(); }, draw).then((ok) => { if (!ok) { s.code = ''; draw(); } });
  const back = () => void run(async () => { same(); await call('nook.recover', { sheet: s.words, code: s.one, kind }); wipe(true); sound('success'); opened(); }, draw);
  if (lost) return html`<form class="v-mid f-form" @submit=${(e: Event) => { e.preventDefault(); back(); }}>${art(false, o.size ?? 130)}<h1>${s.lost ? tp('Open it with the recovery code', '用救命鎖匙打開') : tp('New here: the recovery code, once', '新裝置：打一次救命鎖匙')}</h1>
      <p class="v-lead">${kind === 'pin' ? tp('A PIN is short, so it never leaves the device it was made on. Type the recovery code of your vault, then choose a PIN for this device.', 'PIN 好短，所以唔會離開佢出世嗰部機。打夾萬嘅救命鎖匙，再幫呢部機揀個 PIN。') : tp('Type the recovery code of your vault, then choose a new password. It counts on all your devices.', '打夾萬嘅救命鎖匙，再揀個新密碼。所有裝置都會用新嗰個。')}</p>
      ${box('v-words', tp('Recovery code of the vault', '夾萬嘅救命鎖匙'), s.words, (v) => { s.words = v; }, { kind: 'text', help: tp('8 groups of 4. Not the recovery key of your account.', '8 組，每組 4 個字。唔係戶口嗰條。') })}${pair(draw, kind)}${wrong()}
      <div class="f-go">${d.here ? btn(tp('Back', '返去'), () => { s.lost = false; s.wrong = ''; draw(); }, { kind: 'text' }) : html`<span></span>`}${btn(s.busy ? tp('Opening', '打開緊') : tp('Open', '打開'), back, { important: true, disabled: s.busy, icon: 'lock_open' })}</div><button type="submit" hidden></button></form>`;
  const press = (x: string) => { if (wait > 0 || s.busy) return; s.code = x === '<' ? s.code.slice(0, -1) : `${s.code}${x}`.slice(0, 12); s.wrong = ''; draw(); };
  return html`<form class="v-mid f-form" @submit=${(e: Event) => { e.preventDefault(); if (wait <= 0) go(); }}>${art(false, o.size ?? 180)}<h1>${o.title ?? tp('Private vault', '私人夾萬')}</h1>
      ${s.wrong || wait > 0 ? html`<div class="v-bad" role="alert"><strong>${s.wrong || tp('Too many tries', '試得太多次')}</strong>${kind === 'pin' && d.left !== undefined && d.left < 10 ? html`<p>${tp(d.left === 1 ? '1 try left. After it this device forgets the PIN, and only the recovery code opens the vault here. Nothing in it is lost.' : `${d.left} tries left. After the last one this device forgets the PIN, and only the recovery code opens the vault here. Nothing in it is lost.`, `仲可以試 ${d.left} 次。用埋最後一次，呢部機就會忘記個 PIN，要用救命鎖匙先開到。入面嘅嘢唔會唔見。`)}</p>` : nothing}</div>` : html`<p class="v-lead">${tp('Closed. What is in it stays unknown until you open it.', '閂咗。未開之前冇人知入面有乜。')}</p>`}
      ${pad ? html`<div class="v-dots" role="img" aria-label=${tp(`${s.code.length} digits typed`, `打咗 ${s.code.length} 個數字`)}>${Array.from({ length: Math.max(6, s.code.length) }, (_, i) => html`<i class=${i < s.code.length ? 'on' : ''}></i>`)}</div>
        <div class="v-pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((x) => html`<button type="button" @click=${() => press(x)}>${x}</button>`)}${d.faceOn ? html`<button type="button" class="q" aria-label=${tp(`Use ${faceName()}`, `用 ${faceName()}`)} @click=${() => void faceOpen(draw, opened)}>${plain() ? faceName() : icon(phoneKind() === 'ios' ? 'familiar_face_and_zone' : 'fingerprint')}</button>` : html`<span></span>`}<button type="button" @click=${() => press('0')}>0</button><button type="button" class="q" aria-label=${tp('Delete the last digit', '刪走最後一個數字')} @click=${() => press('<')}>${plain() ? '<' : icon('backspace')}</button></div>`
        : box('v-code', kind === 'pin' ? 'PIN' : tp('Password of the vault', '夾萬嘅密碼'), s.code, (v) => { s.code = v; }, { kind, focus: true, after: eye(draw) })}
      ${btn(wait > 0 ? tp(`Again in ${clock(wait)}`, `${clock(wait)} 後再試`) : s.busy ? tp('Opening', '打開緊') : tp('Open', '打開'), go, { important: true, disabled: s.busy || wait > 0 || (pad && s.code.length < 6), icon: wait > 0 ? 'schedule' : 'lock_open' })}
      ${!pad && d.faceOn ? btn(tp(`Use ${faceName()}`, `用 ${faceName()}`), () => void faceOpen(draw, opened), { kind: 'tonal', icon: 'fingerprint' }) : nothing}
      ${btn(tp(`I forgot the ${word(kind)}`, `唔記得${word(kind)}`), () => { s.lost = true; s.wrong = ''; draw(); }, { kind: 'text' })}<button type="submit" hidden></button></form>`;
}
/** Asks for the door over the page that is there. True once it is open. */
export function askDoor(title?: string): Promise<boolean> {
  if (n.isOpen()) return Promise.resolve(true); wipe();
  return new Promise((ok) => { let yes = false; openModal((m) => html`<div class="sheet-head"><h2></h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>${doorForm(() => m.redraw(), () => { yes = true; m.close(); }, { size: 110, title })}`, { label: title ?? tp('Private vault', '私人夾萬'), className: 'sheet f-small', onClose: () => { wipe(true); ok(yes); } }); });
}

// ---- Inside ----
const inner = newSearch();
const everything = () => keep('nook all', () => call<{ items: Item[] }>('nook.everything'));
const binned = () => keep('nook bin', () => call<Item[]>('nook.bin'));
function withPaths(l: Item[]): Item[] { const by = new Map(l.map((x) => [x.id, x])), path = (id: string | null): Crumb[] => { const x = id ? by.get(id) : undefined; return x ? [...path(x.parent), { id: x.id, name: x.name }] : []; }; return l.map((x) => ({ ...x, path: path(x.parent) })); }
/** What can be added, each straight into the vault. */
export const addMenu = (parent: string): MenuItem[] => [
  ...(small() ? [{ label: tp('Take a photo', '影張相'), icon: 'photo_camera', run: () => a.choose(parent, 'photo') }] : []), { label: tp('Add files', '加檔案'), icon: 'upload_file', run: () => a.choose(parent, 'files') }, { label: tp('Add a folder', '加成個資料夾'), icon: 'drive_folder_upload', run: () => a.choose(parent, 'folder') },
  { label: tp('New folder', '新資料夾'), icon: 'create_new_folder', run: () => void a.newFolder(parent) }, { label: tp('New text file', '新文字檔'), icon: 'note_add', run: () => void a.newText(parent) },
];
const under = (e: Event, l: MenuItem[]) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom + 6, l); };
function insidePage(id: string): TemplateResult {
  const v = folder(id).value, d = n.door(), all = inner.text ? everything().value?.items : undefined; if (!v) return page(html`<div class="f-none" aria-busy="true">${tp('Opening', '打開緊')}</div>`); n.note(v.items); if (all) n.note(all);
  const found = inner.text ? filterBy(inner, withPaths(all ?? []), (x) => `${x.name} ${x.tags.join(' ')} ${x.note}`, redraw) : null, items = found ? found.items : v.items;
  const list = files(sieve(items), { where: found ? 'list' : 'files', key: found ? 'vault search' : `folder ${id}`, parent: id, empty: found ? html`<h2>${tp('Nothing found', '搵唔到')}</h2>` : v.items.length ? html`<p>${tp('Nothing here fits those filters.', '冇嘢啱呢啲篩選。')}</p>` : html`<h2>${tp('Empty, and only yours', '空嘅，淨係屬於你')}</h2><p>${tp('Add something here, or pick files in My files and choose “Move to the private vault”.', '喺度加嘢，或者喺「我的檔案」揀檔案，再揀「搬入私人夾萬」。')}</p>${btn(tp('Add files', '加檔案'), () => a.choose(id, 'files'), { important: true, icon: 'add' })}` });
  const crumbs = html`<nav class="f-path" aria-label=${tp('Folder', '資料夾')}>${[{ id: n.NOOK, name: tp('Private vault', '私人夾萬') }, ...v.path].map((c, i, l) => html`${i ? (plain() ? ' / ' : icon('chevron_right')) : nothing}${i === l.length - 1 ? html`<h1 ?data-user-text=${c.id !== n.NOOK}>${c.name}</h1>` : html`<a href=${n.hrefOf(c.id)} ?data-user-text=${c.id !== n.NOOK}>${c.name}</a>`}`)}</nav>`;
  return html`<div class="f-page ${a.panelOpen() ? 'with-info' : ''}" data-folder=${id} @click=${(e: MouseEvent) => { if (!e.composedPath().some((x) => x instanceof Element && x.matches('button, a, input, mr-select, .f-bars, .f-tools, .f-info, .f-tile, .f-row'))) pick.clear(); }} @contextmenu=${(e: MouseEvent) => { if ((e.target as HTMLElement).closest('.f-info, .f-tile, .f-row, input, a')) return; e.preventDefault(); e.stopPropagation(); pick.clear(); contextMenu(e.clientX, e.clientY, addMenu(id)); }}
    @dragover=${(e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }} @drop=${(e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); void a.dropped(id, e.dataTransfer); }}>
    <section class="f-sheet v-in"><header class="f-head"><div class="v-title">${id === n.NOOK ? art(true, 46) : nothing}<div>${crumbs}<p class="muted">${tp(`${d.files ?? 0} ${d.files === 1 ? 'file' : 'files'}, ${bytes(d.bytes ?? 0)}`, `${d.files ?? 0} 個檔案，${bytes(d.bytes ?? 0)}`)}</p></div></div>
      <div class="f-tools">${btn(tp('Close it now', '即刻閂'), () => void n.close(), { icon: 'lock' })}${btn(tp('Add', '加嘢'), (e) => under(e, addMenu(id)), { kind: 'tonal', icon: 'add' })}${iconBtn('settings', tp('Vault settings', '夾萬設定'), () => { location.hash = '#/vault/settings'; })}${iconBtn('delete', tp('Bin of the vault', '夾萬嘅垃圾桶'), () => { location.hash = '#/vault/bin'; })}${iconBtn('info', tp('Show details', '顯示詳情'), () => a.details())}${viewSwitch()}</div></header>
      ${d.cut ? html`<div class="v-note" role="status"><span>${tp(`The app was closed while ${d.cut === 1 ? '1 file was' : `${d.cut} files were`} being added. Pick the same ones again: what is here already is left out.`, `加緊 ${d.cut} 個檔案嗰陣程式閂咗。再揀過同一批就得，已經喺度嗰啲會跳過。`)}</span>${btn(tp('OK', '好'), () => void act('nook.set', { seen: true }), { kind: 'text' })}</div>` : nothing}
      ${searchBox({ label: tp('Search in the vault', '喺夾萬入面搵'), state: inner, onChange: redraw, id: 'vault-search' })}${bars(found ? 'list' : 'files', items)}${found?.pending || (inner.text && !all) ? html`<p class="muted" aria-busy="true">${tp('Looking', '搵緊')}</p>` : list}
      <p class="muted v-foot">${tp('Files in here cannot be shared, and no other program opens them in place. Move one out first.', '呢度嘅檔案唔可以分享，第二個程式亦都唔可以直接開。搬咗出去先。')}</p></section>
    ${a.panelOpen() ? detailsPanel(v.items, v.folder) : nothing}</div>`;
}
function binPage(): TemplateResult {
  const l = binned().value; if (l) n.note(l);
  return page(html`${head(tp('Bin of the vault', '夾萬嘅垃圾桶'), '#/vault', tp('Back to the vault', '返去夾萬'))}${!l ? html`<div class="f-none" aria-busy="true"></div>` : files(l, { where: 'bin', key: 'vault bin', empty: html`<h2>${tp('The bin is empty', '垃圾桶係空嘅')}</h2>` })}`);
}

// ---- Settings ----
/** Asks for the PIN or the password of today, and for what goes with it. */
function prove(title: string, body: (draw: () => void) => unknown, yes: string, f: (proof: { old: string }) => Promise<unknown>, done?: () => void, danger = false): void {
  wipe(true); const kind = n.door().kind ?? 'pin'; s.kind = kind;
  openModal((m: Modal) => { const draw = () => m.redraw(), go = () => void run(() => f({ old: s.code }), draw).then((ok) => { if (ok) { m.close(); done?.(); } }); return html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div>
    <form class="f-form" @submit=${(e: Event) => { e.preventDefault(); go(); }}>${box('v-old', kind === 'pin' ? tp('PIN of today', '而家個 PIN') : tp('Password of today', '而家個密碼'), s.code, (v) => { s.code = v; }, { kind, focus: true, after: eye(draw) })}${body(draw)}${wrong()}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(s.busy ? tp('Working', '做緊') : yes, go, { important: !danger, disabled: s.busy, kind: danger ? 'outlined' : 'filled' })}</div><button type="submit" hidden></button></form>`; }, { label: title, className: 'sheet f-small', onClose: () => wipe(true) });
}
const changeCode = () => prove(tp('Change how it opens', '改點樣開'), (draw) => html`${kinds(draw)}${pair(draw)}`, tp('Change', '改'), async (p) => { same(); await call('nook.code', { ...p, kind: s.kind, code: s.one }); toast(tp('Changed', '改好')); });
function newSheet(): void {
  let sheet = ''; prove(tp('Make a new recovery code', '整過條救命鎖匙'), () => html`<p class="muted">${tp('The old one ends once you have kept the new one.', '收好新嗰條之後，舊嗰條就冇用。')}</p>`, tp('Make it', '整'), async (p) => { sheet = (await call<{ sheet: string }>('nook.sheet', p)).sheet; }, () => {
    wipe(true); s.sheet = sheet; openModal((m) => html`<div class="v-modal">${keepIt(() => m.redraw(), () => void run(async () => { await call('nook.sheetKept', { last: s.last }); }, () => m.redraw()).then((ok) => { if (ok) { m.close(); toast(tp('The new code counts now.', '而家用新嗰條。')); } }), () => m.close(), tp('Use this one', '用呢條'))}</div>`, { label: tp('Keep this code', '收好呢條鎖匙'), className: 'sheet f-mid', onClose: () => wipe(true) });
  });
}
function hideIt(): void {
  let typed = ''; const title = tp('Hide the vault?', '收埋個夾萬？');
  openModal((m) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><div class="f-form"><p>${tp('It leaves the menus and lists on all your devices once it is closed. How you get to it then:', '閂咗之後，所有裝置嘅選單同列表都唔會見到佢。到時咁樣入去：')}</p>
    ${card('touch_app', tp('Hold the name at the top for three seconds', '撳住最頂個名三秒'), tp('Material Storage in the window, or the title of My files on a phone. This always works.', '視窗嘅「Material Storage」，或者電話嘅「我的檔案」標題。一定用得。'))}
    ${box('v-word', tp('Or a word of your own, typed in the search', '或者喺搵嘢度打一個你自己嘅字'), typed, (v) => { typed = v; }, { kind: 'text', help: tp('At least 4 letters. Then press Enter. Leave it empty for none.', '最少 4 個字母，再撳 Enter。唔要就留空。') })}${wrong()}
    <div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Hide it', '收埋佢'), () => void run(async () => { await call('nook.hide', { on: true, word: typed }); }, () => m.redraw()).then((ok) => { if (ok) { m.close(); toast(tp('It is hidden as soon as it closes.', '一閂就會收埋。')); } }), { important: true, icon: 'visibility_off' })}</div></div>`, { label: title, className: 'sheet f-small', onClose: () => wipe(true) });
}
const ask = (title: string, body: string, yes: string, f: () => void) => openModal((m) => html`<div class="sheet-head"><h2>${title}</h2></div><div class="f-form"><p>${body}</p><div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(yes, () => { m.close(); f(); }, { important: true })}</div></div>`, { label: title, className: 'sheet f-small' });
const erase = () => prove(tp('Erase the vault?', '刪走成個夾萬？'), () => html`<p>${tp('Everything in it goes, on all your devices and at every storage place, and nothing brings it back. At Radicle nothing can be erased, and the vault keeps nothing there.', '入面所有嘢都會刪走，包括你所有裝置同每個儲存地方，冇得攞返。')}</p>`, tp('Erase it', '刪走'), (p) => call('nook.end', p), () => { toast(tp('The vault is erased.', '夾萬刪咗。')); location.hash = '#/files'; }, true);
function settingsPage(): TemplateResult {
  const d = n.door(), set = (o: object) => void act('nook.set', o);
  return page(html`${head(tp('Vault settings', '夾萬設定'), '#/vault', tp('Back to the vault', '返去夾萬'))}<div class="v-list">
    <h2>${tp('Opening', '點樣開')}</h2>${card(d.kind === 'pin' ? 'dialpad' : 'password', d.kind === 'pin' ? 'PIN' : tp('Password', '密碼'), d.kind === 'pin' ? tp('For this device. Every other one has its own.', '淨係呢部機用，其他裝置各有一個。') : tp('The same on all your devices', '所有裝置都一樣'), btn(tp('Change', '改'), changeCode, { kind: 'tonal' }))}
    ${d.face || d.faceOn ? html`<div class="v-card">${toggle(faceName(), !!d.faceOn, (v) => { if (v) void faceOn(); else void act('nook.faceOff'); }, tp('Opens it on this device. Ends by itself when a face or finger is added here.', '喺呢部機開到佢。呢部機加咗新樣或者手指就會自己停。'))}</div>` : nothing}
    ${card('key', tp('Recovery code', '救命鎖匙'), tp('A new one ends the old one', '整咗新嗰條，舊嗰條就冇用'), btn(tp('Make a new one', '整過條'), newSheet, { kind: 'tonal' }))}
    <h2>${tp('Closing', '點樣閂')}</h2><div class="v-card">${select(tp('Close by itself', '自己閂'), String(d.minutes ?? 20), [['1', tp('After 1 minute without a touch', '1 分鐘冇掂過')], ['3', tp('After 3 minutes', '3 分鐘')], ['10', tp('After 10 minutes', '10 分鐘')], ['20', tp('After 20 minutes', '20 分鐘')], ['60', tp('After 1 hour', '1 個鐘')]], (v) => set({ minutes: Number(v) }))}</div>
    <div class="v-card">${toggle(small() ? tp('When I leave the app', '離開程式嗰陣') : tp('When this computer locks or sleeps', '呢部電腦鎖咗或者瞓咗'), d.leave !== false, (v) => set({ leave: v }), small() ? tp('Also when the phone locks', '電話鎖咗都會') : tp('In the desktop app. A browser cannot tell, so there the time above counts.', '桌面程式先得。瀏覽器唔知，所以睇返上面嘅時間。'))}</div>
    <h2>${tp('Hiding', '收埋')}</h2><div class="v-card">${toggle(tp('Hide the vault', '收埋個夾萬'), !!d.hidden, (v) => { if (v) { hideIt(); redraw(); } else void act('nook.hide', { on: false }); }, d.hidden ? tp(d.word ? 'Hold the name at the top for three seconds, or type your word in the search and press Enter.' : 'Hold the name at the top for three seconds to get to it.', d.word ? '撳住最頂個名三秒，或者喺搵嘢度打你個字再撳 Enter。' : '撳住最頂個名三秒就去到。') : tp('It leaves the menus and lists on all your devices', '所有裝置嘅選單同列表都唔會見到佢'))}</div>
    ${d.hidden ? card('search', tp('A word that opens the door', '一個開門嘅字'), d.word ? tp('You have one. It is not kept in a readable way.', '你有一個，佢唔會以睇得明嘅方式收住。') : tp('None yet', '仲未有'), btn(d.word ? tp('Change', '改') : tp('Choose one', '揀一個'), async () => { const w = await askName(tp('Your word', '你個字')); if (w) await act('nook.hide', { word: w }, tp('Kept', '收好')); }, { kind: 'tonal' })) : nothing}
    <a class="v-card" href="#/vault/limits">${plain() ? nothing : html`<span class="f-ic" data-tone="blue">${icon('info')}</span>`}<div><strong>${tp('What it hides, and what not', '佢收埋到乜，收埋唔到乜')}</strong><small>${tp('Worth a minute', '值得睇一分鐘')}</small></div>${plain() ? nothing : icon('chevron_right')}</a>
    <h2>${tp('Ending', '唔要佢')}</h2>${card('output', tp('Take everything out', '全部攞返出嚟'), tp('All files go back to My files', '所有檔案返去「我的檔案」'), btn(tp('Take out', '攞出嚟'), () => ask(tp('Take everything out?', '全部攞返出嚟？'), tp('All files and folders go to My files, where your normal sign-in opens them. The vault stays, empty.', '所有檔案同資料夾會去「我的檔案」，平時登入就開到。夾萬仲喺度，不過空咗。'), tp('Take out', '攞出嚟'), () => void act('nook.takeAllOut', {}, tp('On its way to My files', '去緊「我的檔案」'))), { kind: 'tonal' }))}
    ${card('delete_forever', tp('Erase the vault', '刪走個夾萬'), tp('With everything in it, at every storage place', '連入面所有嘢，每個儲存地方都刪'), btn(tp('Erase', '刪走'), erase, { kind: 'outlined' }))}</div>`);
}
const line = (i: string, t: string, d: string, ok: boolean) => html`<li class=${ok ? 'ok' : 'no'}>${plain() ? (ok ? '+ ' : '- ') : html`<span class="f-ic">${icon(i)}</span>`}<div><strong>${t}</strong><p>${d}</p></div></li>`;
/** Says no more than the tests in core/test/nook.test.mjs and ui/test/nook.test.ts show. */
function limitsPage(): TemplateResult {
  return page(html`${head(tp('What it hides, and what not', '佢收埋到乜，收埋唔到乜'), n.isOpen() ? '#/vault/settings' : '#/vault', tp('Back', '返去'))}<div class="v-two"><section><h2>${tp('While it is closed', '閂咗嗰陣')}</h2><ul>
    ${line('search', tp('Not in any list', '唔喺任何列表'), tp('Search, recent, starred, photos, twins and the bin show nothing of it.', '搵嘢、最近、加星、相片、重複同垃圾桶都見唔到。'), true)}${line('hard_drive', tp('Not in your drives', '唔喺你啲磁碟'), tp('A drive on this computer never shows it, open or closed.', '呢部電腦嘅磁碟，開定閂都唔會顯示佢。'), true)}${line('lock', tp('Not with your sign-in alone', '淨係登入唔夠'), tp('Somebody who knows your account password still needs the way into the vault or its recovery code.', '知道你戶口密碼嘅人，都要有夾萬嘅入法或者救命鎖匙。'), true)}${line('notifications', tp('No names in lists of work', '工作列表冇檔名'), tp('Work with its files never names them.', '處理緊佢啲檔案嗰陣唔會寫檔名。'), true)}</ul></section>
    <section><h2>${tp('What it cannot hide', '收埋唔到嘅嘢')}</h2><ul>${line('cloud', tp('That locked parts exist', '有上咗鎖嘅部分'), tp('A storage place sees how many parts there are, about how large they are and when they came. They look like all your other parts.', '儲存地方見到有幾多份、大約幾大、幾時到。佢哋同你其他部分一個樣。'), false)}${line('person_search', tp('That there is a vault', '有個夾萬'), tp('Somebody who can sign in to your account and knows how this app works can find out that there is one, hidden or not. Not what is in it.', '登入到你戶口又識呢個程式嘅人，就算收埋咗都查得出有個夾萬。但唔知入面有乜。'), false)}${line('history', tp('Old copies, for a while', '舊副本，會留一陣'), tp('A file you move in leaves older locked parts behind, which your normal sign-in could open. They are erased about 14 days later. At Radicle nothing can ever be erased.', '搬入嚟嘅檔案會留低舊嘅上鎖部分，平時登入仲開到。大約 14 日後會刪走。Radicle 上面嘅嘢永遠刪唔到。'), false)}${line('output', tp('What already went out', '已經出咗去嘅嘢'), tp('A copy on a disk, in a link you sent, in another app or in the photos of your phone stays where it is.', '喺磁碟、你送咗嘅連結、第二個程式或者電話相簿嘅副本會留喺原位。'), false)}</ul></section></div>`);
}

// ---- Moving in and out ----
const lockedOut = (l: Item[]) => l.length === 1 ? l[0].name : tp(`${l.length} items`, `${l.length} 樣嘢`);
/** Into the vault. It asks once, and says what goes with it. */
export async function moveIn(l: Item[], parent: string = n.NOOK): Promise<void> {
  if (!l.length || !(await askDoor(tp('Open the vault to move it in', '打開夾萬先搬到入去')))) return; wipe(true);
  let links = ''; const title = tp(`Move ${lockedOut(l)} into the vault?`, `將 ${lockedOut(l)} 搬入夾萬？`);
  openModal((m) => { const go = (stop: boolean) => void (async () => { if (s.busy) return; s.busy = true; s.wrong = ''; m.redraw(); try { await call('move', { ids: l.map((x) => x.id), parent, stop }); s.busy = false; m.close(); toast(tp('Moving in. It stays in My files until the locked copy is safe.', '搬緊入去。上鎖副本安全之前，佢仲會喺「我的檔案」。'), { timeout: 8000 }); } catch (e) { s.busy = false; if ((e as Refused).code === 'shared') links = say(e); else { s.wrong = say(e); sound('error'); } m.redraw(); } })();
    return html`<div class="v-ask">${art(true, 64)}<h2>${title}</h2></div><div class="f-form">${links ? html`<div class="v-note">${plain() ? nothing : icon('link')}<span>${links} ${tp('They stop working now.', '佢哋而家會停用。')}</span></div>` : nothing}
      <p>${tp('It stays in My files until the locked copy in the vault is safe at your storage places. Then it goes, with its older versions.', '夾萬入面嘅上鎖副本喺你啲儲存地方安全之前，佢會留喺「我的檔案」。之後就會走，連舊版本一齊。')}</p>${wrong()}<div class="actions row">${btn(tp('Leave it here', '留喺度'), () => m.close(), { kind: 'text' })}${btn(s.busy ? tp('Working', '做緊') : links ? tp('Stop the links and move it', '停用連結再搬') : tp('Move it', '搬入去'), () => go(!!links), { important: true, disabled: s.busy, icon: 'lock' })}</div></div>`; }, { label: title, className: 'sheet f-small', onClose: () => wipe(true) });
}
/** Out of the vault, into a folder of My files. */
export async function moveOut(ids: string[], parent: string): Promise<void> { if (await act('move', { ids, parent })) toast(tp('Moving out. It leaves the vault once the new copy is safe.', '搬緊出嚟。新副本安全咗，佢就會離開夾萬。'), { timeout: 8000 }); }

// ---- Which one ----
export function vaultPage(params: string[] = []): TemplateResult {
  const d = n.door(), at = params[0] ?? ''; if (at === 'limits') return limitsPage();
  if (!d.made) return startPage(); if (!n.isOpen()) return page(doorForm(redraw, redraw));
  if (at === 'settings') return settingsPage(); if (at === 'bin') return binPage();
  return insidePage(at || n.NOOK);
}
/** The time left is written straight into the page each second, so that nothing else is drawn for it. */
let counting: ReturnType<typeof setInterval> | undefined;
function count(): void {
  const l = document.querySelectorAll<HTMLElement>('.v-left'); if (!l.length || !n.isOpen()) { clearInterval(counting); counting = undefined; return; }
  const t = clock(n.closesAt() - Date.now()); for (const el of l) el.textContent = t;
}
/** In the top bar while it is open: how long still, and a press closes it. */
export function openMark(): TemplateResult {
  counting ??= setInterval(count, 1000); queueMicrotask(count);
  return html`<button class="v-open" style="-webkit-app-region: no-drag" title=${tp('Close the vault', '閂咗夾萬')} aria-label=${tp('The vault is open. Close it.', '夾萬開緊。閂咗佢。')} @click=${() => void n.close()}>${plain() ? nothing : icon('lock_open')}<span>${tp('Vault open', '夾萬開緊')}</span><b class="v-left" aria-hidden="true"></b></button>`;
}
