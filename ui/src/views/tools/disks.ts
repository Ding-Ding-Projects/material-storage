// Virtual disks: what is in a folder and what is attached, every change to one, the chain it
// belongs to, and a new one made ready with a file system and a letter.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, iconBtn, select, slider, textField, toggle } from '../../c';
import { confirm, copy } from '../../ui';
import { load, redraw, refresh } from '../../load';
import { pathField } from '../../pathfield';
import { filterBy, newSearch, searchBox } from '../../regex/search-box';
import { act, ask, fileName, size, state } from './machines';
import { note, seg } from './parts';

export interface Disk { path: string; kind: 'VHD' | 'VHDX' | 'VHD Set' | 'ISO' | 'unknown'; onDisk: number; size?: number; grows?: boolean; child?: boolean }
interface Part { letter: string; size: number; kind?: string; system: string; label: string; free?: number }
interface Seen { attached: boolean | null; number?: number; table?: string; readOnly?: boolean; parts: Part[] }
interface Link { path: string; size?: number; used?: number; type?: number; parent?: string; whole?: boolean; error?: string }
interface Info extends Link { block?: number; sector?: number; physicalSector?: number; diskId?: string; smallest?: number; fragments?: number; aligned?: boolean; tracking?: boolean; chain?: string }
interface Point { id: string; name: string; at: number }
const GB = 1024 ** 3, KEY = 'material-storage.disks.v1';
const kept = (() => { try { return { folder: '', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as { folder: string }; } catch { return { folder: '' }; } })();
let folder = kept.folder, shown = kept.folder, picked = '', what = '', how = { readOnly: false, noLetter: false };
const search = newSearch();
const usual = { name: 'disk', kind: 'vhdx', gb: '64', fixed: false, parent: '', system: 'ntfs', label: '', letter: '', unit: '0', table: 'GPT', block: '0', sector: '512', signIn: false, open: false };
let fresh = { ...usual };
let as = { name: '', gb: '', kind: 'vhdx' };
const set = (x: Partial<typeof fresh>) => { fresh = { ...fresh, ...x }; redraw(); };
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
const LETTERS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const kindText = (d: Disk) => (d.kind === 'unknown' ? tp('Not readable', '讀唔到') : d.kind === 'ISO' ? 'ISO' : d.child ? tp(`${d.kind}, builds on another`, `${d.kind}，靠母碟`) : `${d.kind}${d.grows === undefined ? "" : d.grows ? tp(", grows", "，自動增大") : tp(", full size", "，固定大小")}`);
const dir = (p: string) => p.slice(0, -fileName(p).length - 1);
const prompt = () => tp('Answer the Windows prompt, then wait', '喺 Windows 彈出嘅框度答佢，跟住等下');

function openFolder(f: string): void { shown = f.trim(); picked = ''; localStorage.setItem(KEY, JSON.stringify({ folder: shown })); refresh('machines:'); }
const attachedNow = () => load<{ path: string; number: number; size: number; letters: string[] }[]>('machines:attached', () => ask({ op: 'disk-attached' }), (l) => { on.clear(); for (const x of l) on.set(x.path.toLowerCase(), x.letters); others = l.filter((x) => dir(x.path).toLowerCase() !== shown.toLowerCase()); return html``; }, () => html``);
const on = new Map<string, string[]>(); let others: { path: string; letters: string[]; size: number }[] = [];

function mount(d: Disk, attach: boolean): void {
  void act<{ ok: boolean; error?: string; errorZh?: string }>(d.kind === 'ISO' ? tp('Working', '做緊') : prompt(), { op: attach ? 'disk-attach' : 'disk-detach', path: d.path, ...(attach ? how : {}) }, (r) => (r.ok
    ? attach ? tp(`${fileName(d.path)} is attached.`, `${fileName(d.path)} 掛載咗。`) : tp(`${fileName(d.path)} is detached.`, `${fileName(d.path)} 卸載咗。`) : { bad: tp(r.error!, r.errorZh ?? r.error!) }));
}
/** The same step for a terminal, with the tools every Windows has. */
function sameInShell(d: Disk): string {
  const p = quote(d.path), out = quote(`${dir(d.path)}\\${as.name}.${what === 'convert' ? as.kind.split('-')[0] : d.kind.toLowerCase()}`);
  if (what === 'grow' || what === 'shrink') return `Copy-Item ${p} ${out}\nResize-VHD -Path ${out} ${what === 'shrink' ? '-ToMinimumSize' : `-SizeBytes ${as.gb}GB`}   # Hyper-V module`;
  if (what === 'compact') return `Copy-Item ${p} ${out}\nOptimize-VHD -Path ${out} -Mode Full   # Hyper-V module`;
  if (what === 'convert') return `Convert-VHD -Path ${p} -DestinationPath ${out} -VHDType ${as.kind.endsWith('full') ? 'Fixed' : 'Dynamic'}   # Hyper-V module`;
  return `Mount-DiskImage -ImagePath ${p}${how.readOnly && d.kind !== 'ISO' ? ' -Access ReadOnly' : ''}${how.noLetter ? ' -NoDriveLetter' : ''}\nDismount-DiskImage -ImagePath ${p}`;
}

const KINDS: [string, string][] = [['vhdx', 'VHDX'], ['vhdx-full', 'VHDX'], ['vhd', 'VHD'], ['vhd-full', 'VHD'], ['vhds', 'VHD Set']];
const kindName = ([v, l]: [string, string]): [string, string] => [v, v === 'vhds' ? tp('VHD Set, keeps points to go back to', 'VHD Set，有還原點') : v.endsWith('full') ? tp(`${l}, full size`, `${l}，固定大小`) : tp(`${l}, grows`, `${l}，自動增大`)];
function change(d: Disk): TemplateResult {
  const now = (d.size ?? 0) / GB, gb = Number(as.gb), max = d.kind === 'VHD' ? 2040 : 65536, [format, full] = as.kind.split('-');
  const why = !as.name.trim() ? tp('Give the new file a name.', '幫新檔案改個名。') : what === 'grow' && !(gb > now && gb <= max) ? tp(`Choose more than ${+now.toFixed(1)} GB, up to ${max}.`, `要大過 ${+now.toFixed(1)} GB，最多 ${max}。`) : what === 'convert' && format === 'vhd' && now > 2040 ? tp('This disk is too big for a VHD, which holds at most 2040 GB.', '呢個磁碟太大，VHD 最多裝 2040 GB。') : what === 'compact' && d.grows === false ? tp('A full size disk has nothing to give back.', '固定大小嘅磁碟冇位可以還。') : what === 'shrink' && d.kind !== 'VHDX' ? tp('Windows makes only a VHDX smaller. Convert it first.', 'Windows 淨係識縮細 VHDX，要先轉格式。') : '';
  const start = () => {
    const done = (made: Disk) => { picked = made.path; what = ''; return tp(`${fileName(made.path)} is ready. ${fileName(d.path)} is as it was.`, `${fileName(made.path)} 整好喇，${fileName(d.path)} 原封不動。`); };
    void act<Disk>(what === 'shrink' ? prompt() : tp('Making the new file. A big disk takes a while.', '整緊新檔案，大嘅磁碟要耐啲。'), { op: what === 'grow' ? 'disk-resize' : what === 'shrink' ? 'disk-smallest' : `disk-${what}`, path: d.path, name: as.name, gigabytes: gb, format, fixed: full === 'full' }, done);
  };
  return html`<section class="m-change h-form">
    ${what === 'grow' ? textField(tp('New size in GB', '新容量（GB）'), as.gb, (v) => { as.gb = v; redraw(); }, { type: 'number', id: 'disk-gb' }) : what === 'convert' ? select(tp('New kind', '新種類'), as.kind, KINDS.map(kindName), (v) => { as.kind = v; redraw(); }, 'disk-kind') : nothing}
    ${textField(tp('Save the new file as', '新檔案叫咩名'), as.name, (v) => { as.name = v; redraw(); }, { id: 'disk-as' })}
    <p class="muted">${what === 'grow' ? tp('The partitions inside keep their size. Give the last one the new room afterwards.', '入面嘅分區大細唔變，之後可以將新嘅位俾最後嗰個分區。') : what === 'shrink' ? tp('The last partition is made as small as its files allow, then the disk ends there. Windows asks for permission once.', '最後嗰個分區會縮到啱啱裝得落啲檔案，磁碟就喺嗰度完。Windows 會問一次權限。') : what === 'compact' ? tp('Gives unused room back to this computer. The disk keeps its size.', '將冇用到嘅位還返俾部機，磁碟容量唔變。') : d.child ? tp('This disk and all it builds on become one whole disk.', '佢同佢靠嘅母碟會合成一個完整磁碟。') : tp('Everything inside is copied into the new kind.', '入面所有嘢會抄去新種類。')} ${tp('The original is not changed, so keep room for a second file.', '原本嗰個唔會改，所以要有位放多一個檔案。')}</p>
    <div class="row wrap">${btn(what === 'grow' ? tp('Make the bigger disk', '整大啲嗰個') : what === 'shrink' ? tp('Make the smallest disk', '整最細嗰個') : what === 'compact' ? tp('Compact', '壓實') : tp('Convert', '轉換'), start, { icon: 'check', disabled: !!why, why })}${btn(tp('Cancel', '取消'), () => { what = ''; redraw(); }, { kind: 'text' })}${btn(tp('Copy as a command', '複製做指令'), () => void copy(sameInShell(d), 'Command'), { kind: 'text', icon: 'content_copy' })}</div></section>`;
}

function chainCard(d: Disk): TemplateResult {
  return html`<section class="card"><h2>${icon('account_tree')}${tp('The chain', '條鏈')}</h2>${load<Link[]>(`machines:chain:${d.path}`, () => ask({ op: 'disk-chain', path: d.path }), (l) => {
    const broken = l.find((x) => x.error || x.whole === false);
    return html`<ol class="m-chain">${[...l].reverse().map((x, i) => html`<li class=${x.path === d.path ? 'on' : ''}><strong data-user-text>${fileName(x.path)}</strong><small>${x.error ?? (i ? tp(`${size(x.used ?? 0)} of changes`, `改咗 ${size(x.used ?? 0)}`) : tp(`The first, ${size(x.used ?? 0)}`, `第一個，${size(x.used ?? 0)}`))}</small></li>`)}</ol>
      ${broken ? html`${note('warn', tp('A disk in this chain cannot find the one it builds on.', '條鏈入面有磁碟搵唔到佢嘅母碟。'))}${pathField({ id: 'disk-parent', label: tp('Where the parent is now', '母碟而家喺邊'), value: fresh.parent, kind: 'file', extensions: ['.vhd', '.vhdx', '.avhd', '.avhdx'], onChange: (v) => set({ parent: v }), update: redraw })}${btn(tp('Connect them again', '駁返佢哋'), () => void act(tp('Working', '做緊'), { op: 'disk-parent', path: d.path, parent: fresh.parent }, () => tp('The chain is whole again.', '條鏈完整返喇。')), { disabled: !fresh.parent })}` : nothing}
      <div class="row wrap">${d.child ? btn(tp('Merge into the parent', '合併入母碟'), () => void mergeIt(d, l), { kind: 'tonal', icon: 'merge', disabled: !!broken }) : nothing}
        ${btn(tp('New disk on top of it', '喺上面加個新磁碟'), () => { const ext = d.kind.toLowerCase(); void act<Disk>(tp('Making the disk', '整緊個磁碟'), { op: 'disk-make', folder: dir(d.path), name: `${fileName(d.path).replace(/\.[^.]+$/, '')}-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}`, kind: ext, parent: d.path }, (m) => { picked = m.path; return tp(`${fileName(m.path)} keeps every change from now on. Leave ${fileName(d.path)} alone while it does.`, `由而家起所有改動存喺 ${fileName(m.path)}，唔好再郁 ${fileName(d.path)}。`); }); }, { kind: 'tonal', icon: 'add' })}</div>`;
  })}</section>`;
}
async function mergeIt(d: Disk, l: Link[]): Promise<void> {
  const parent = l[1]?.path; if (!parent) return;
  const sib = await ask<string[]>({ op: 'disk-siblings', path: d.path }).catch(() => []);
  if (!(await confirm(tp(`Merge ${fileName(d.path)} into ${fileName(parent)}?`, `將 ${fileName(d.path)} 合併入 ${fileName(parent)}？`), `${tp(`${fileName(parent)} takes over every change, and ${fileName(d.path)} is removed. This cannot be undone.`, `${fileName(parent)} 會收晒所有改動，${fileName(d.path)} 會移除，冇得返轉頭。`)}${sib.length ? ` ${tp(`These also build on it and stop working: ${sib.map(fileName).join(', ')}.`, `呢啲都靠佢，之後會用唔到：${sib.map(fileName).join('、')}。`)}` : ''}`, tp('Merge', '合併')))) return;
  await act<Disk>(tp('Merging', '合併緊'), { op: 'disk-merge', path: d.path }, (m) => { picked = m.path; return tp(`Done. ${fileName(m.path)} holds everything.`, `搞掂，全部喺 ${fileName(m.path)}。`); });
}

function detail(d: Disk): TemplateResult {
  const pickWhat = (w: string) => { what = what === w ? '' : w; as = { name: `${fileName(d.path).replace(/\.[^.]+$/, '')}-${{ grow: 'large', shrink: 'small', compact: 'compact', convert: 'new' }[w]}`, gb: String(Math.ceil((d.size ?? 0) / GB) * 2 || ''), kind: d.kind === 'VHDX' ? 'vhd' : 'vhdx' }; redraw(); };
  const can = d.kind !== 'ISO' && d.kind !== 'unknown';
  return html`<section class="card h-form"><h2>${icon(d.kind === 'ISO' ? 'album' : 'hard_drive')}<span data-user-text>${fileName(d.path)}</span></h2>
    ${d.kind === 'unknown' ? note('bad', tp('This file does not read as a disk.', '呢個檔案讀落唔似磁碟。')) : load<Seen>(`machines:state:${d.path}`, () => ask({ op: 'disk-state', path: d.path }), (s) => html`
      <div class="row wrap">${s.attached ? btn(tp('Eject', '卸載'), () => mount(d, false), { icon: 'eject' }) : btn(tp('Mount', '掛載'), () => mount(d, true), { icon: 'play_arrow' })}
        ${can && !s.attached ? html`${d.child ? nothing : html`${btn(tp('Grow', '加大'), () => pickWhat('grow'), { kind: 'tonal', icon: 'add' })}${btn(tp('Shrink', '縮細'), () => pickWhat('shrink'), { kind: 'tonal' })}${btn(tp('Compact', '壓實'), () => pickWhat('compact'), { kind: 'tonal' })}`}${btn(d.child ? tp('Make one whole disk', '合成一個完整磁碟') : tp('Convert', '轉格式'), () => pickWhat('convert'), { kind: 'tonal', icon: 'sync_alt' })}` : nothing}</div>
      ${s.attached ? html`${s.parts.length ? html`<ul class="m-parts">${s.parts.map((p) => html`<li><strong>${p.letter ? `${p.letter}:` : tp('No letter', '冇代號')}</strong><span class="t-grow"><span data-user-text>${p.label || p.kind || p.system}</span><progress max=${p.size || 1} value=${p.size - (p.free ?? p.size)} aria-label=${tp('Used', '用咗')}></progress></span><small>${p.system || p.kind}${p.free === undefined || p.free === null ? '' : `, ${tp(`${size(p.free)} free of ${size(p.size)}`, `${size(p.size)} 剩 ${size(p.free)}`)}`}</small></li>`)}</ul>` : html`<p class="muted">${tp('Attached, with nothing on it yet. Eject it, then prepare it.', '掛載咗，不過入面未有嘢。卸載咗再準備佢。')}</p>`}` : html`
        <div class="row wrap m-how">${can ? toggle(tp('Look only, change nothing', '淨係睇，唔改'), how.readOnly, (v) => { how.readOnly = v; redraw(); }) : nothing}${toggle(tp('Without a drive letter', '唔要磁碟代號'), how.noLetter, (v) => { how.noLetter = v; redraw(); })}</div>
        ${s.attached === null ? html`<p class="muted">${tp('Windows did not say whether it is attached.', 'Windows 冇講佢掛載咗未。')}</p>` : nothing}`}
      ${what && !s.attached && can ? change(d) : nothing}
      ${can ? html`<details class="t-more"><summary>${tp('Prepare, identity and sign-in', '準備、識別同登入')}</summary><div class="h-form">
        ${d.child || s.attached ? nothing : html`<p class="muted">${tp('An empty disk gets one partition, a file system and a letter. A disk with something on it is refused.', '空白磁碟會有一個分區、檔案系統同代號。入面有嘢就唔會郁。')}</p>${formatFields()}${btn(tp('Prepare it', '準備佢'), () => void act<{ letter: string }>(prompt(), { op: 'disk-prepare', path: d.path, system: fresh.system, label: fresh.label, letter: fresh.letter, unit: fresh.unit, table: fresh.table }, (r) => tp(`${fileName(d.path)} is ready as ${r.letter}:.`, `${fileName(d.path)} 準備好，係 ${r.letter}:。`)), { kind: 'tonal', icon: 'check' })}${btn(tp('Give the last partition all the free room', '將空位全部俾最後嗰個分區'), () => void act(prompt(), { op: 'disk-fit', path: d.path }, () => tp('The last partition fills the disk now.', '最後嗰個分區而家填滿晒個磁碟。')), { kind: 'text' })}`}
        ${load<{ on: boolean }>(`machines:signin:${d.path}`, () => ask({ op: 'disk-sign-in', path: d.path }), (x) => toggle(tp('Mount it each time I sign in', '每次登入都掛載佢'), x.on, (v) => void act(prompt(), { op: 'disk-sign-in', path: d.path, on: v }, () => (v ? tp('It will be there after you sign in.', '登入之後佢就喺度。') : tp('It is no longer mounted by itself.', '唔會再自動掛載。')))))}
        ${s.attached ? nothing : load<Info>(`machines:info:${d.path}`, () => ask({ op: 'disk-details', path: d.path }), (i) => html`<dl class="h-facts">${([[tp('Identifier', '識別碼'), i.diskId], [tp('Block', '區塊'), i.block ? size(i.block) : undefined], [tp('Sector', '磁區'), i.sector ? `${i.sector} / ${i.physicalSector ?? i.sector}` : undefined], [tp('Can shrink to', '可以縮到'), i.smallest ? size(i.smallest) : undefined], [tp('In pieces', '碎片'), i.fragments === undefined ? undefined : `${i.fragments}%`], [tp('Lies well on 4 KB drives', '啱 4 KB 磁碟'), i.aligned === undefined ? undefined : i.aligned ? tp('Yes', '係') : tp('No', '唔係')]] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
          <div class="row wrap">${d.child ? nothing : btn(tp('New identifier', '新識別碼'), () => void act(tp('Working', '做緊'), { op: 'disk-new-id', path: d.path }, () => tp('It has its own identifier now, so a copy can be mounted beside it.', '佢而家有自己嘅識別碼，可以同副本一齊掛載。')), { kind: 'text' })}${i.tracking === undefined ? nothing : toggle(tp('Remember which parts change', '記住邊啲位改過'), i.tracking, (v) => void act(tp('Working', '做緊'), { op: 'disk-track', path: d.path, on: v }, () => (v ? tp('Changes are tracked now.', '開始記錄改動。') : tp('Changes are no longer tracked.', '唔再記錄改動。'))))}</div>`)}
      </div></details>` : nothing}`)}</section>
    ${d.kind === 'VHD Set' ? pointsCard(d) : can ? chainCard(d) : nothing}`;
}
let pointName = '';
function pointsCard(d: Disk): TemplateResult {
  const run = (w: string, p?: Point) => void act(tp('Working', '做緊'), { op: 'disk-point', path: d.path, what: w, name: pointName, id: p?.id }, () => { pointName = ''; return w === 'take' ? tp('The point is kept.', '還原點存好咗。') : w === 'apply' ? tp(`The disk is as it was at ${p!.name}.`, `磁碟返咗去「${p!.name}」。`) : tp('The point is removed.', '還原點移除咗。'); });
  return html`<section class="card h-form"><h2>${icon('history')}${tp('Points to go back to', '還原點')}</h2>${load<Point[]>(`machines:points:${d.path}`, () => ask({ op: 'disk-points', path: d.path }), (l) => (l.length ? html`<ul class="plain-list">${l.map((p) => html`<li><span data-user-text>${p.name}</span><small>${new Date(p.at).toLocaleString(undefined, { hour12: false })}</small>${btn(tp('Go back to it', '還原去呢度'), () => void confirm(tp(`Go back to ${p.name}?`, `還原去「${p.name}」？`), tp('Everything written since then is lost.', '之後寫過嘅嘢全部會冇。')).then((y) => { if (y) run('apply', p); }), { kind: 'text' })}${iconBtn('delete', tp(`Remove ${p.name}`, `移除 ${p.name}`), () => void confirm(tp(`Remove ${p.name}?`, `移除「${p.name}」？`), tp('The disk stays as it is, and can no longer go back there.', '磁碟唔變，不過返唔到去嗰刻。')).then((y) => { if (y) run('delete', p); }))}</li>`)}</ul>` : html`<p class="muted">${tp('No points yet. Only the ones made here are listed.', '未有還原點，淨係列喺度整嘅。')}</p>`))}
    <div class="row">${textField(tp('Name of the point', '還原點個名'), pointName, (v) => { pointName = v; redraw(); }, { id: 'disk-point' })}${btn(tp('Keep this moment', '記住呢一刻'), () => run('take'), { kind: 'tonal', icon: 'add', disabled: !pointName.trim() })}</div></section>`;
}

const SYSTEMS = (): [string, string][] => [['ntfs', 'NTFS'], ['dev', tp('ReFS, Dev Drive', 'ReFS，Dev Drive')], ['refs', 'ReFS'], ['exfat', 'exFAT'], ['fat32', 'FAT32'], ['', tp('Nothing, leave it empty', '唔整，留空')]];
function formatFields(withNone = false): TemplateResult {
  return html`${select(tp('Format as', '格式化做'), fresh.system || (withNone ? '' : 'ntfs'), SYSTEMS().filter(([v]) => v || withNone), (v) => set({ system: v }), 'disk-system')}
    ${fresh.system ? html`<div class="h-half two">${select(tp('Letter', '代號'), fresh.letter, [['', tp('The next free one', '下一個未用嘅')], ...LETTERS.map((l): [string, string] => [l, `${l}:`])], (v) => set({ letter: v }), 'disk-letter')}${textField(tp('Label', '標籤'), fresh.label, (v) => set({ label: v }), { id: 'disk-label' })}</div>` : nothing}`;
}
function makeNew(): void {
  const { name, kind, gb, fixed, system, label, letter, unit, table, block, sector, signIn } = fresh, into = folder.trim();
  let made: Disk | undefined;
  void act<Disk>(tp('Making the disk', '整緊個磁碟'), { op: 'disk-make', folder: into, name, kind, gigabytes: Number(gb), fixed, block, sector }, (d) => { made = d; return system ? '' : tp(`${fileName(d.path)} is ready. It has no partitions yet.`, `${fileName(d.path)} 整好喇，不過仲未分區。`); }).then(async () => {
    if (!made) return;
    const { path } = made; openFolder(into); picked = path;
    if (system) await act<{ letter: string }>(prompt(), { op: 'disk-prepare', path, system, label, letter, unit, table }, (r) => tp(`${fileName(path)} is ready as ${r.letter}:.`, `${fileName(path)} 整好喇，係 ${r.letter}:。`));
    if (signIn) await act(prompt(), { op: 'disk-sign-in', path, on: true }, () => tp(`${fileName(path)} is ready and is mounted at each sign-in.`, `${fileName(path)} 整好喇，每次登入都會掛載。`));
  });
}
function newDisk(): TemplateResult {
  const gb = Number(fresh.gb), max = fresh.kind === 'vhd' ? 2040 : 65536;
  const why = (!folder.trim() ? tp('Choose the folder it goes in.', '揀放喺邊個資料夾。') : !fresh.name.trim() ? tp('Give it a name.', '改返個名。') : !(gb > 0 && gb <= max) ? tp(`Choose up to ${max} GB.`, `最多 ${max} GB。`) : fresh.system === 'dev' && gb < 50 ? tp('A Dev Drive needs at least 50 GB.', 'Dev Drive 最少要 50 GB。') : fresh.system === 'fat32' && gb > 32 ? tp('Windows formats FAT32 only up to 32 GB.', 'Windows 淨係識整 32 GB 以內嘅 FAT32。') : '');
  return html`<section class="card h-form"><h2>${icon('add')}${tp('New disk', '新磁碟')}</h2>
    ${seg(tp('Kind', '種類'), fresh.kind, [['vhdx', 'VHDX'], ['vhd', 'VHD'], ['vhds', 'VHD Set']], (v) => set({ kind: v }))}
    ${textField(tp('Name', '名'), fresh.name, (v) => set({ name: v }), { id: 'disk-name' })}
    <p class="muted" ?data-user-text=${!!folder.trim()}>${folder.trim() ? tp(`In ${folder.trim()}`, `喺 ${folder.trim()}`) : tp('Goes in the folder on the left.', '放喺左邊嗰個資料夾。')}</p>
    ${textField(tp('Size in GB', '容量（GB）'), fresh.gb, (v) => set({ gb: v }), { type: 'number', id: 'disk-size' })}
    ${slider(tp('Size in GB, up to 1024 here', '容量（GB），呢度最多 1024'), Math.min(1024, gb || 1), 1, 1024, 1, (v) => set({ gb: String(v) }), 'disk-size-line')}
    ${select(tp('Space', '佔位'), fresh.fixed ? 'full' : 'grows', [['grows', tp('Grows as it fills', '用幾多佔幾多')], ['full', tp('Takes all of it now', '一次過佔晒')]], (v) => set({ fixed: v === 'full' }), 'disk-space')}
    ${formatFields(true)}
    <details class="t-more"><summary>${tp('More choices', '更多選擇')}</summary><div class="h-form">
      ${fresh.kind === 'vhd' ? nothing : html`<div class="h-half two">${select(tp('Block', '區塊'), fresh.block, [['0', tp('Usual', '照舊')], ...[1, 2, 4, 8, 16, 32, 64, 128, 256].map((n): [string, string] => [String(n), `${n} MB`])], (v) => set({ block: v }), 'disk-block')}${select(tp('Sector', '磁區'), fresh.sector, [['512', '512'], ['4096', '4096']], (v) => set({ sector: v }), 'disk-sector')}</div>`}
      <div class="h-half two">${select(tp('Partition table', '分區表'), fresh.table, [['GPT', 'GPT'], ['MBR', 'MBR']], (v) => set({ table: v }), 'disk-table')}${select(tp('Unit of the file system', '檔案系統單位'), fresh.unit, [['0', tp('Usual', '照舊')], ...[4, 8, 16, 32, 64].map((n): [string, string] => [String(n * 1024), `${n} KB`])], (v) => set({ unit: v }), 'disk-unit')}</div></div></details>
    ${toggle(tp('Mount it each time I sign in', '每次登入都掛載佢'), fresh.signIn, (v) => set({ signIn: v }))}
    <div class="t-note plain">${icon('info')}<div class="t-grow"><strong>${fresh.system ? tp(`It will make one file and one drive${fresh.letter ? `, ${fresh.letter}:` : ''}.`, `會整一個檔案同一個磁碟機${fresh.letter ? `，${fresh.letter}:` : ''}。`) : tp('It will make one file.', '會整一個檔案。')}</strong> ${tp('Nothing that exists changes.', '原有嘅嘢唔會改。')} ${fresh.system || fresh.signIn ? tp('Windows asks for permission.', 'Windows 會問你攞權限。') : tp('No permission is needed.', '唔使問權限。')}</div></div>
    <div class="row">${btn(tp('Make the disk', '整啦'), makeNew, { icon: 'check', disabled: !!why, why })}</div></section>`;
}

export function disks(): TemplateResult {
  return html`${state()}${attachedNow()}
    <div class="t-split wide">
      <div class="t-col"><section class="card h-form"><h2>${icon('hard_drive')}${tp('Your disks', '你嘅磁碟')}</h2>
          ${pathField({ id: 'disk-folder', label: tp('Folder with disk files', '放磁碟檔嘅資料夾'), value: folder, kind: 'folder', onChange: (v) => { folder = v; redraw(); }, update: redraw })}
          <div class="row">${btn(tp('Look in this folder', '睇下呢個資料夾'), () => openFolder(folder), { kind: 'tonal', icon: 'search', disabled: !folder.trim() })}</div>
          ${shown ? load<Disk[]>(`machines:list:${shown}`, () => ask({ op: 'disk-list', folder: shown }), (list) => {
            if (!list.length) return html`<p class="muted">${tp('No VHD, VHDX, VHD Set or ISO files are in this folder.', '呢個資料夾冇 VHD、VHDX、VHD Set 或者 ISO 檔。')}</p>`;
            const { items } = filterBy(search, list, (d) => `${d.path} ${d.kind}`, redraw);
            return html`${list.length > 5 ? searchBox({ label: tp('Search names', '搵名'), state: search, onChange: redraw, id: 'disk-search' }) : nothing}
              <ul class="m-disks">${items.map((d) => { const l = on.get(d.path.toLowerCase()); return html`<li class=${picked === d.path ? 'on' : ''}><button aria-pressed=${String(picked === d.path)} @click=${() => { picked = picked === d.path ? '' : d.path; what = ''; redraw(); }}><span class="m-name"><strong data-user-text>${fileName(d.path)}</strong><small>${kindText(d)}</small></span><span class="m-used"><small>${d.size === undefined || d.kind === 'ISO' ? size(d.onDisk) : tp(`${size(d.onDisk)} of ${size(d.size)}`, `${size(d.size)} 用咗 ${size(d.onDisk)}`)}</small><progress max=${d.kind === 'ISO' ? d.onDisk : d.size || d.onDisk || 1} value=${d.onDisk} aria-hidden="true"></progress></span><span class="status-pill ${l ? 'ok' : ''}">${l ? (l.length ? tp(`On ${l.join(', ')}:`, `喺 ${l.join('、')}:`) : tp('On', '掛載緊')) : tp('Off', '未掛載')}</span></button></li>`; })}</ul>${!items.length ? html`<p class="muted">${tp('No file matches that.', '冇檔案啱呢個字。')}</p>` : nothing}`;
          }) : html`<p class="muted">${tp('Choose a folder to see the disks in it. Nothing is changed by looking.', '揀個資料夾睇下有咩磁碟，淨係睇唔會改嘢。')}</p>`}
          ${others.length ? html`<h3>${tp('Also mounted on this computer', '呢部機仲掛載緊')}</h3><ul class="plain-list">${others.map((x) => html`<li><span data-user-text>${x.path}</span><small>${x.letters.map((c) => `${c}:`).join(' ')} ${size(x.size)}</small>${btn(tp('Show', '睇'), () => { folder = dir(x.path); openFolder(folder); picked = x.path; redraw(); }, { kind: 'text' })}</li>`)}</ul>` : nothing}</section>
        ${shown && picked ? load<Disk[]>(`machines:list:${shown}`, () => ask({ op: 'disk-list', folder: shown }), (list) => { const d = list.find((x) => x.path.toLowerCase() === picked.toLowerCase()); return d ? detail(d) : html``; }) : nothing}</div>
      ${newDisk()}</div>`;
}
