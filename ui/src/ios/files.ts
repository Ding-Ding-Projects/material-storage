// The pages about files, as the iPhone draws them. What can be done with a file comes from files/actions.ts, like everywhere.
import { tp, t } from '../i18n';
import { redraw } from '../load';
import { settings } from '../settings';
import { bytes } from '../kit/format';
import { formatTime } from '../ui';
import { filterBy, newSearch, SearchState } from '../regex/search-box';
import type { Item } from '../files/client';
import { copyPlaces, copyState, everything, folder, list, me, places } from '../files/state';
import { GROUPS, Group, groupOf, iconFor, shows, toneFor } from '../files/kinds';
import { arrange, clearFilters, filter, look, Look, placeName, setLook, sieve, Sort } from '../files/view';
import { find, withPaths } from '../files/pages';
import { canThumb } from '../files/thumb';
import { openTwins } from '../files/twins';
import * as pick from '../files/pick';
import * as a from '../files/actions';
import { openPalette } from '../palette';
import { allWork, Work } from '../workbar';
import { hereName, hereNamed } from '../files/my-drives';
import type { Line, Page, Part, Field } from './describe';
import { chooseFrom, fileMenu, holdMenu, regexHelp } from './menus';
import { topTools } from './top';
import { superConfirm } from '../ui';
import { act } from '../files/state';

const go = (hash: string) => () => { location.hash = hash; };
/** Files whose picture the phone may ask for. */
export const things = new Map<string, Item>();
const zone = () => { const z = settings.effective().timeZone; return z === 'device' ? undefined : z; };
/** Today by the clock, this year by the day, and older with its year. */
export function when(ms: number): string {
  const day = (x: number, o: Intl.DateTimeFormatOptions) => new Date(x).toLocaleDateString(document.documentElement.lang || undefined, { timeZone: zone(), ...o });
  const now = Date.now(), whole: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric' };
  if (day(ms, whole) === day(now, whole)) return formatTime(ms, { date: false, zone: false });
  if (day(ms, whole) === day(now - 86_400_000, whole)) return tp('yesterday', '尋日');
  return day(ms, { day: 'numeric', month: 'long', ...(day(ms, { year: 'numeric' }) === day(now, { year: 'numeric' }) ? {} : { year: 'numeric' }) });
}
/** Where a file is, for the small sign beside its size. Nothing counts as copied before a place has said so. */
export function dotOf(x: Item): Pick<Line, 'dot' | 'dotLabel'> {
  if (x.kind !== 'file') return {};
  if (!copyPlaces().length) return { dot: 'here', dotLabel: tp('Only on this iPhone', '淨係喺呢部 iPhone') };
  if (x.safe === undefined) return {};
  if (x.safe > 0) return { dot: 'done', dotLabel: tp(x.safe === 1 ? 'At one storage place' : `At ${x.safe} storage places`, `喺 ${x.safe} 個儲存地方`) };
  return me().sync?.state === 'trouble' ? { dot: 'bad', dotLabel: tp('Did not go up yet', '仲未送到') } : { dot: 'wait', dotLabel: tp('Waiting to go up', '等緊送上去') };
}
const count = (n: number) => tp(n === 1 ? '1 item' : `${n} items`, `${n} 樣`);
export function lineOf(x: Item, where: 'files' | 'bin' | 'list', list_: Item[]): Line {
  const key = `${x.id} ${x.version ?? ''}`, pic = x.kind === 'file' && canThumb(x) && ['picture', 'video'].includes(shows(x.name)); if (pic) things.set(key, x);
  const inside = where === 'files' ? '' : x.path?.length ? x.path.at(-1)!.name : '', one = [x];
  return {
    id: x.id, title: x.name, sub: [x.kind === 'folder' ? (x.count === undefined ? tp('Folder', '資料夾') : count(x.count)) : bytes(x.size), inside || when(x.mtime)].join(', '), icon: iconFor(x), tone: toneFor(x), thumb: pic ? key : undefined,
    star: x.star || undefined, ...dotOf(x), picked: pick.isPicked(x.id) || undefined, faded: (pick.clip.cut && pick.clip.ids.includes(x.id)) || undefined,
    after: 'more', afterLabel: tp(`More for ${x.name}`, `${x.name} 嘅更多`), run: () => open(x, list_), also: () => fileMenu(x, where),
    ...(where === 'bin' ? { lead: { id: 'back', label: tp('Put back', '放返出嚟'), icon: 'restore_from_trash', tone: 'pc', run: () => a.restore(one) }, trail: [{ id: 'forget', label: tp('Delete forever', '永久刪除'), icon: 'delete_forever', tone: 'ec', run: () => a.forget(one) }] }
      : { lead: { id: 'star', label: x.star ? tp('Take the star off', '除咗粒星') : tp('Star', '加星'), icon: 'star', tone: 'tc', run: () => a.star(one) },
        // The last one is at the edge, and a full swipe does it. The bin gives everything back.
        trail: [{ id: 'share', label: tp('Share', '分享'), icon: 'link', tone: 'sc', run: () => a.share(one) }, { id: 'move', label: tp('Move', '搬'), icon: 'drive_file_move', tone: 'pc', run: () => a.move(one) }, { id: 'bin', label: tp('Bin', '垃圾桶'), icon: 'delete', tone: 'ec', run: () => a.bin(one) }] }),
  };
}
function open(x: Item, l: Item[]): void { if (x.kind === 'folder') { a.openItem(x); return; } pick.show(l, where); a.openItem(x); }
let where = '';

const MANY = 600; const more = new Map<string, number>();
/** Folders on top, then the files, in the look that was chosen. */
export function filesOf(l: Item[], o: { where: 'files' | 'bin' | 'list'; key: string; sorted?: boolean; title?: string; onMore?: () => unknown; more?: string }): Part[] {
  const all = o.sorted ? l : arrange(l), most = more.get(o.key) ?? MANY, cut = all.slice(0, most); where = o.key; pick.show(all, o.key);
  const f = o.sorted ? [] : cut.filter((x) => x.kind === 'folder'), g = o.sorted ? cut : cut.filter((x) => x.kind === 'file'), line = (x: Item) => lineOf(x, o.where, all), grid = look.mode === 'grid' && o.where !== 'bin';
  return [
    { id: 'folders', style: grid ? 'folders' : 'files', items: f.map(line) },
    { id: 'files', style: grid ? 'grid' : 'files', title: o.title, more: o.more, onMore: o.onMore, items: g.map(line) },
    { id: 'rest', style: 'buttons', items: [all.length > most && { id: 'more', title: tp(`Show ${Math.min(MANY, all.length - most)} more of ${all.length}`, `再顯示 ${Math.min(MANY, all.length - most)} 樣，總共 ${all.length}`), tone: 'sc', run: () => { more.set(o.key, most + MANY); redraw(); } }] },
  ];
}

// ---- Picking ----
const begin = () => pick.begin();
export const selectTool = (): Line => ({ id: 'select', title: tp('Select', '揀'), icon: 'checklist', run: begin });
/** The top and the foot while something is picked, with what can be done with it in reach of the thumb. */
export function picking(where_: 'files' | 'bin' | 'list'): Partial<Page> {
  const words = { picked: tp('% picked', '揀咗 % 樣') }, hold = { onHold: (id: string) => { const x = pick.around().find((y) => y.id === id); if (x) holdMenu(x, where_); }, onPicked: (ids: string[]) => pick.set(ids), onPickFrom: begin, words };
  if (!pick.choosing() && !pick.count()) return hold;
  const l = pick.items(), all = a.menuFor(l, where_), want = where_ === 'bin' ? ['restore_from_trash', 'delete_forever'] : ['link', 'drive_file_move', 'star', 'download', 'delete'];
  const short: Record<string, string> = { link: tp('Share', '分享'), drive_file_move: tp('Move', '搬'), star: tp('Star', '加星'), download: tp('Download', '下載'), delete: tp('Bin', '垃圾桶'), restore_from_trash: tp('Put back', '放返出嚟'), delete_forever: tp('Delete', '刪除') };
  return { ...hold, picking: {
    title: l.length ? tp(`${l.length} picked`, `揀咗 ${l.length} 樣`) : tp('Tap or drag across files', '撳或者掃過檔案'), done: tp('Pick nothing', '唔揀'), all: l.length < pick.around().length ? tp('All', '全部') : tp('None', '唔揀'), onAll: () => (l.length < pick.around().length ? pick.all() : pick.set([])), onDone: pick.done,
    bar: l.length ? want.map((i) => all.find((m) => m.icon === i)).filter((m) => !!m).map((m) => ({ id: m.icon!, title: short[m.icon!], icon: m.icon, bad: m.icon!.startsWith('delete') || undefined, run: m.run })) : [{ id: 'hint', title: tp('Nothing picked yet', '仲未揀'), icon: 'touch_app', run: () => {} }],
    more: l.length && where_ !== 'bin' ? tp('More', '更多') : undefined, onMore: () => fileMenu(undefined, where_),
  } };
}

// ---- Search bars ----
const local = new Map<string, SearchState>();
export const searchOf = (key: string): SearchState => { let s = local.get(key); if (!s) local.set(key, (s = newSearch())); return s; };
/** A search bar of the page itself: letters, a pattern, and the help for patterns. */
export function field(s: SearchState, hint: string, change: () => void, wrong?: string): Field {
  return { hint, text: s.text, regex: s.regex || undefined, regexLabel: t('regex.switch'), wrong, more: s.regex ? tp('Help with patterns', 'regex 幫手') : t('palette.placeholder'), onMore: () => (s.regex ? regexHelp(s, change) : openPalette()), onType: (text, regex) => { s.text = text; s.regex = regex; change(); } };
}
export const toSearch = (): Field => ({ hint: tp('Search your files', '搵你啲檔案'), leads: true, regex: find.regex || undefined, regexLabel: t('regex.switch'), more: t('palette.placeholder'), onLead: go('#/search'), onMore: () => openPalette(), onType: (_t, regex) => { find.regex = regex; location.hash = '#/search'; } });

// ---- Filters ----
const TIMES = (): [string, string][] => [['', tp('Any time', '任何時間')], ['1', tp('Last day', '呢一日')], ['7', tp('Last 7 days', '呢 7 日')], ['30', tp('Last 30 days', '呢 30 日')], ['365', tp('Last year', '呢一年')]];
const SORTS = (): [string, string][] => [['name', tp('Name, A to Z', '名，A 到 Z')], ['name down', tp('Name, Z to A', '名，Z 到 A')], ['mtime down', tp('Newest first', '最新行先')], ['mtime', tp('Oldest first', '最舊行先')], ['size down', tp('Largest first', '最大行先')], ['size', tp('Smallest first', '最細行先')], ['type', tp('Type', '類型')]];
export function chips(all: Item[], sorts = true): Part {
  const has = new Set(all.map((x) => (x.kind === 'folder' ? 'folder' : groupOf(x.name)))), set = (p: Partial<typeof filter>) => { Object.assign(filter, p); redraw(); };
  const types: [string, string][] = [['', tp('Any type', '任何類型')], ['folder', tp('Folders', '資料夾')], ...Object.entries(GROUPS).filter(([g]) => has.has(g as Group) || filter.type === g).map(([g, s]) => [g, tp(s.en, s.yue)] as [string, string])];
  const where_: [string, string][] = [['', tp('Any place', '任何地方')], ['here', tp('Only on this device', '淨係呢部機')], ['away', tp('At a storage place', '喺儲存地方')]];
  const sort = `${look.sort}${look.down ? ' down' : ''}`, of = (l: [string, string][], v: string) => l.find(([x]) => x === v)?.[1] ?? '';
  const chip = (id: string, title: string, icon: string, l: [string, string][], v: string, to: (v: string) => void, always = false): Line => ({ id, title: v && !always ? of(l, v) : title, icon, picked: (!!v && !always) || undefined, after: 'more', run: () => chooseFrom(title, icon, l, v, to) });
  return { id: 'filters', style: 'chips', items: [
    (filter.type || filter.when || filter.place) ? { id: 'clear', title: tp('Clear', '清除'), icon: 'filter_alt_off', run: () => { clearFilters(); redraw(); } } : undefined,
    chip('type', tp('Type', '類型'), 'category', types, filter.type, (v) => set({ type: v as typeof filter.type })), chip('when', tp('Changed', '改過'), 'schedule', TIMES(), filter.when, (v) => set({ when: v })),
    places().length ? chip('place', tp('Place', '地方'), 'cloud', where_, filter.place, (v) => set({ place: v })) : undefined,
    sorts ? chip('sort', of(SORTS(), sort) || tp('Sort by', '排序'), 'swap_vert', SORTS(), sort, (v) => { const [s, d] = v.split(' '); setLook({ sort: s as Sort, down: !!d } as Partial<Look>); }, true) : undefined,
  ] };
}
const switchLook = (): Line => ({ id: 'look', title: look.mode === 'grid' ? tp('List', '列表') : tp('Grid', '格仔'), icon: look.mode === 'grid' ? 'view_list' : 'grid_view', run: () => setLook({ mode: look.mode === 'grid' ? 'list' : 'grid' }) });
const none = (icon: string, title: string, sub: string, buttons?: Line[]): Part => ({ id: 'none', style: 'empty', items: [{ id: 'none', title, sub, icon, tone: 'sc', buttons }] });
const wait = (): Part => ({ id: 'none', style: 'empty', items: [{ id: 'wait', title: tp('Opening', '打開緊') }] });
const again = { onRefresh: () => void act('sync').catch(() => {}) };

// ---- The pages ----
export function workCards(few = 1): Line[] {
  const l = allWork(), card = (w: Work): Line => ({ id: w.id, theirs: !w.own, title: w.title, sub: w.waiting ? tp('Waits for its turn', '等緊輪到佢') : w.detail, share: w.waiting ? undefined : w.share ?? 0.3, icon: w.icon, run: w.href ? go(w.href) : go('#/activity'), buttons: [w.pause && { id: 'pause', title: `${tp('Pause', '暫停')}: ${w.title}`, icon: 'pause', run: w.pause }, w.resume && { id: 'resume', title: `${tp('Go on', '繼續')}: ${w.title}`, icon: 'play_arrow', run: w.resume }, w.stop && { id: 'stop', title: `${tp('Stop', '停')}: ${w.title}`, icon: 'close', run: w.stop }].filter((b) => !!b) as Line[] });
  return l.slice(0, few).map(card);
}
export function home(): Page {
  const s = me(), recent = list('recent').value as Item[] | undefined, all = everything().value?.items, files = all?.filter((x) => x.kind === 'file') ?? [], total = files.reduce((n, x) => n + x.size, 0), l = (recent ?? []).slice(0, 8), on = copyPlaces(), c = copyState(), hour = new Date().getHours();
  const hello = hour < 5 ? tp('Still up?', '仲未瞓？') : hour < 12 ? tp('Good morning', '早晨') : hour < 18 ? tp('Good afternoon', '午安') : tp('Good evening', '晚安');
  const how = c === 'none' ? tp('Only on this device', '淨係喺呢部機') : c === 'trouble' ? tp('A place needs a look', '有個地方要睇下') : c === 'check' ? tp('Checking your places', '睇緊啲地方') : c === 'open' ? tp('Not everything is copied yet', '仲未抄晒') : tp('Everything is copied', '全部都抄好');
  const work = workCards();
  return {
    id: 'home', title: hello, sub: files.length ? tp(`${files.length} ${files.length === 1 ? 'file' : 'files'}, ${bytes(total)}, locked with your key`, `${files.length} 個檔案，${bytes(total)}，用你條鎖匙鎖住`) : tp('Locked with your key', '用你條鎖匙鎖住'), tools: topTools(), search: toSearch(), ...picking('list'), ...again,
    parts: [
      { id: 'work', style: 'cards', items: work.length && !pick.count() ? work : [{ id: 'copies', title: how, sub: on.length ? on.map(placeName).join(', ') : tp('Connect a free place, so a lost device loses nothing', '接駁個免費地方，冇咗部機都唔怕'), icon: { none: 'cloud_off', busy: 'cloud_sync', trouble: 'sync_problem', check: 'cloud', open: 'cloud_upload', done: 'cloud_done' }[c], tone: c === 'trouble' ? 'ec' : c === 'done' ? 'green' : 'sc', after: 'next', run: go('#/places') }] },
      ...(l.length ? filesOf(l, { where: 'list', key: 'home', sorted: true, title: tp('Lately', '最近'), more: tp('All', '全部'), onMore: go('#/recent') }) : [recent ? none('upload_file', tp('Your storage is empty', '你個儲存係空嘅'), tp('What you add is locked on this iPhone before anything leaves it.', '你加嘅嘢會喺呢部 iPhone 鎖好先會送出去。'), [{ id: 'add', title: tp('Add files', '加檔案'), icon: 'add', run: () => a.choose('root', 'files') }]) : wait()]),
      { id: 'ways', style: 'tiles', items: [
        { id: 'photos', title: tp('Photos', '相片'), sub: tp('Every picture, by month', '所有相，按月份'), icon: 'photo_library', tone: 'tc', big: true, run: go('#/photos') },
        { id: 'twins', title: tp('Find twins', '搵重複'), sub: tp('The same file in more than one folder', '同一個檔案擺咗幾個地方'), icon: 'content_copy', tone: 'sc', big: true, run: openTwins },
        s.can.drive && { id: 'drives', title: tp('Use it as a drive', '當隻碟咁用'), sub: tp('Your files in every program', '每個程式都見到你啲檔案'), icon: 'hard_drive', tone: 'pc', big: true, run: go('#/drives') },
        { id: 'starred', title: tp('Starred', '加星'), sub: tp('What you want close at hand', '你想就手攞到嘅嘢'), icon: 'star', tone: 'pc', big: true, run: go('#/starred') },
        { id: 'bin', title: tp('Bin', '垃圾桶'), sub: tp('Waits until you empty it', '等到你清空為止'), icon: 'delete', tone: 's2', big: true, run: go('#/bin') },
      ] },
    ],
  };
}
export function folderScreen(id: string, route: string): Page {
  const s = folder(id), v = s.value, root = id === 'root', q = searchOf(route);
  if (s.error && !v) return { id: route, title: tp('That folder is not here', '搵唔到呢個資料夾'), sub: s.error.message, search: toSearch(), parts: [none('folder_off', tp('That folder is not here', '搵唔到呢個資料夾'), s.error.message, [{ id: 'home', title: tp('To my files', '返去我的檔案'), icon: 'folder_open', run: go('#/files') }])] };
  const items = v?.items ?? [], f = filterBy(q, sieve(items), (x) => `${x.name} ${x.tags.join(' ')} ${x.note}`, redraw), title = root ? hereName() : v?.folder.name ?? '', size = items.reduce((n, x) => n + x.size, 0);
  const folderMore: Line = { id: 'folder', title: tp('More for this folder', '呢個資料夾嘅更多'), icon: 'more_vert', run: () => (root ? holdMenu(undefined, 'files', id) : fileMenu(v!.folder, 'list', true)) };
  return {
    id: route, theirs: !root || hereNamed() || undefined, title, sub: v ? [count(items.length), size ? bytes(size) : ''].filter(Boolean).join(', ') : undefined, tools: root ? [selectTool(), switchLook(), ...topTools()] : [selectTool(), switchLook(), folderMore], search: root ? toSearch() : field(q, tp(`Search in ${title}`, `喺 ${title} 入面搵`), redraw, f.error), ...picking('files'), ...again,
    parts: !v ? [wait()] : [items.length ? chips(items) : undefined, ...filesOf(f.items, { where: 'files', key: `folder ${id}` }), !f.items.length && (items.length ? none('filter_alt', tp('Nothing here fits that', '冇嘢啱'), tp('Try fewer letters, or take the filters off.', '打少啲字，或者清除篩選。'), [{ id: 'clear', title: tp('Clear', '清除'), icon: 'filter_alt_off', run: () => { clearFilters(); q.text = ''; redraw(); } }]) : none('upload_file', tp('Nothing in here yet', '入面仲未有嘢'), tp('What you add is locked on this iPhone before anything leaves it.', '你加嘅嘢會喺呢部 iPhone 鎖好先會送出去。'), [{ id: 'add', title: tp('Add files', '加檔案'), icon: 'add', run: () => a.choose(id, 'files') }]))],
  };
}
export function listScreen(what: 'recent' | 'starred'): Page {
  const all = list(what).value as Item[] | undefined, r = what === 'recent', q = searchOf(what), f = filterBy(q, sieve(all ?? []), (x) => x.name, redraw);
  return { id: what, title: r ? tp('Recent', '最近') : tp('Starred', '加星'), sub: all ? count(all.length) : undefined, tools: [selectTool(), switchLook()], search: field(q, tp('Search this list', '喺呢度搵'), redraw, f.error), ...picking('list'), ...again,
    parts: !all ? [wait()] : [all.length ? chips(all, !r) : undefined, ...filesOf(f.items, { where: 'list', key: what, sorted: r }), !f.items.length && (r ? none('schedule', tp('Nothing yet', '仲未有嘢'), tp('What you add or change shows up here, newest first.', '你加或者改過嘅嘢會喺度，最新行先。')) : none('star', tp('No stars yet', '仲未有星'), tp('Swipe a file from the left to star it.', '將檔案由左掃，就加到星。')))] };
}
export function binScreen(): Page {
  const all = list('bin').value as Item[] | undefined, q = searchOf('bin'), f = filterBy(q, all ?? [], (x) => x.name, redraw);
  const empty = async () => { if (await superConfirm(tp('everything in the bin', '垃圾桶入面所有嘢'), '', tp('Delete', '刪除'))) await act('emptyBin', {}, tp('The bin is empty', '垃圾桶清空咗')); };
  return { id: 'bin', title: tp('Bin', '垃圾桶'), sub: tp('Things stay here until you delete them.', '啲嘢會留喺度，直到你刪除。'), tools: [selectTool()], search: field(q, tp('Search the bin', '喺垃圾桶搵'), redraw, f.error), ...picking('bin'), ...again,
    parts: !all ? [wait()] : [...filesOf(f.items, { where: 'bin', key: 'bin' }), !f.items.length ? none('delete', tp('The bin is empty', '垃圾桶係空嘅'), tp('What you delete waits here until you empty it.', '刪咗嘅嘢會喺度等到你清空為止。')) : undefined,
      all.length ? { id: 'empty', style: 'buttons', items: [{ id: 'empty', title: tp('Empty the bin', '清空垃圾桶'), icon: 'delete_sweep', tone: 'sc', run: empty }] } : undefined,
      { id: 'note', style: 'note', items: [{ id: 'note', title: tp('Copies someone already took from a public place, and everything at Radicle, stay there locked.', '人哋喺公開地方攞咗嘅副本，同埋 Radicle 上面嘅，會繼續鎖住咁留喺嗰度。') }] }] };
}
export function photosScreen(): Page {
  const all = withPaths()?.filter((x) => x.kind === 'file' && ['picture', 'video'].includes(groupOf(x.name))).sort((x, y) => y.mtime - x.mtime), q = searchOf('photos'), f = filterBy(q, all ?? [], (x) => `${x.name} ${x.path!.map((c) => c.name).join('/')}`, redraw), l = f.items;
  where = 'photos'; pick.show(l, 'photos');
  const months = new Map<string, Item[]>(); for (const x of l.slice(0, 1500)) { const m = new Date(x.mtime).toLocaleDateString(document.documentElement.lang || undefined, { year: 'numeric', month: 'long', timeZone: zone() }); months.set(m, [...(months.get(m) ?? []), x]); }
  return { id: 'photos', title: t('nav.photos'), sub: all?.length ? tp(`${all.length} ${all.length === 1 ? 'picture' : 'pictures'}, by month`, `${all.length} 張，按月份`) : undefined, tools: [selectTool(), ...topTools()], search: field(q, tp('Search your photos', '搵相'), redraw, f.error), ...picking('list'), ...again,
    parts: !all ? [wait()] : l.length ? [...months].map(([m, p]): Part => ({ id: m, style: 'photos', title: m, more: pick.choosing() || pick.count() ? tp('Select all', '全部揀晒') : undefined, onMore: () => pick.set([...new Set([...pick.ids(), ...p.map((x) => x.id)])]), items: p.map((x) => ({ ...lineOf(x, 'list', l), after: undefined, badge: groupOf(x.name) === 'video' ? 'play_circle' : undefined, run: () => { pick.show(l, 'photos'); a.lookAt(x); } })) }))
      : [none('photo_library', all.length ? tp('Nothing found', '搵唔到') : tp('No photos yet', '仲未有相'), tp('Pictures and videos from every folder show up here by month.', '所有資料夾嘅相同片會喺度按月份排好。'), all.length ? undefined : [{ id: 'add', title: tp('Add photos', '加相'), icon: 'add_photo_alternate', run: () => a.choose('root', 'photos') }])] };
}
export function searchScreen(): Page {
  const l = withPaths(), f = l && find.text ? filterBy(find, l, (x) => `${x.name} ${x.tags.join(' ')} ${x.note} ${x.path!.map((c) => c.name).join('/')}`, redraw) : undefined, items = sieve(f?.items.slice(0, 3000) ?? []); if (!find.text) pick.show([], 'search');
  return { id: 'search', title: t('nav.search'), tools: find.text ? [selectTool(), switchLook()] : [], search: field(find, tp('Names, tags, notes and folders', '檔名、標籤、備註同資料夾'), redraw, f?.error), ...picking('list'),
    parts: !find.text ? [none('search', tp('What are you looking for?', '搵緊乜？'), tp('Searching happens on this device. The sign with the brackets turns on patterns.', '喺呢部機度搵。括號嗰個掣可以用 regex。')), { id: 'ways', style: 'lines', items: [{ id: 'all', title: t('palette.placeholder'), icon: 'tune', after: 'next', run: openPalette }] }]
      : [f?.items.length ? chips(f.items) : undefined, ...filesOf(items, { where: 'list', key: 'search' }), !items.length && !f?.error ? (f?.pending || !l ? wait() : none('search_off', tp('Nothing found', '搵唔到'), tp('Try fewer letters.', '試下打少啲字。'))) : undefined] };
}
