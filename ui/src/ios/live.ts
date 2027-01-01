// The lock screen and the Dynamic Island: files on their way, a link that is open, and the time until Codex resets. This says
// in words and numbers how things stand; phone/ios/TestFlight/App/LivePlugin.swift shows it. Everyone who sees the iPhone can
// read it, so no name of a file is in it until the person switches that on. Nothing counts as copied before a storage
// place has said that it is there.
import { tp } from '../i18n';
import { redraw } from '../load';
import { bytes } from '../kit/format';
import { act, copyPlaces, copyState, jobsNow, me, open, shares, watch } from '../files/state';
import type { Job, State } from '../files/client';
import { call } from '../files/client';
import { allWork } from '../workbar';
import { FIVE, onScreen, own, prefs, type Reading, reading, readsWith, WEEK } from '../resets/state';
import { alsoChoose } from '../resets/view';
import { said } from '../resets/time';
import { toggle } from '../c';
import { formatTime } from '../ui';
import { inOwnWords } from './native';
import { applyVocabulary } from '../vocab';

interface Cap { PluginHeaders?: { name: string }[]; nativePromise(p: string, what: string, o: object): Promise<any>; addListener(p: string, e: string, f: (o: any) => void): unknown }
const cap = (): Cap | undefined => (globalThis as { Capacitor?: Cap }).Capacitor;
export const here = (): boolean => !!cap()?.PluginHeaders?.some((p) => p.name === 'Live');
const ask = (what: string, o: object = {}): Promise<any> => cap()!.nativePromise('Live', what, o).catch((e: unknown) => { console.warn(`The lock screen did not take ${what}:`, e); return {}; });

export type Mood = 'going' | 'paused' | 'waiting' | 'trouble' | 'done' | 'guess';
export interface Card { title: string; sub: string; figure?: string; share?: number; icon: string; mood: Mood; from?: number; ends?: number; press?: { id: string; title: string; icon: string }; note?: string; noteFigure?: string; old: string }

// ---- What the person chose ----
export interface Choice { files: boolean; shares: boolean; codex: boolean; names: boolean }
const KEY = 'material-storage.lock-screen.v1', FIRST: Choice = { files: true, shares: true, codex: false, names: false };
export const choice = (): Choice => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return Object.fromEntries(Object.entries(FIRST).map(([k, v]) => [k, typeof x[k] === 'boolean' ? x[k] : v])) as unknown as Choice; } catch { return { ...FIRST }; } };
export function choose(c: Partial<Choice>): void { localStorage.setItem(KEY, JSON.stringify({ ...choice(), ...c })); sent.clear(); void tell(); redraw(); }
let can: { can?: boolean; why?: string } = {};
export const allowed = (): { can?: boolean; why?: string } => can;

// ---- How the files stand ----
export interface Facts { jobs: Job[]; sync?: State['sync']; copies: ReturnType<typeof copyState>; places: number; online: boolean; left?: number; names: boolean; added: number }
const time = (at = Date.now()): string => formatTime(at, { date: false, zone: false });
export const about = (ms: number): string => { const m = Math.round(ms / 60_000); return m < 1 ? tp('Less than a minute', '唔使一分鐘') : m < 90 ? tp(m === 1 ? 'About a minute' : `About ${m} minutes`, `大約 ${m} 分鐘`) : tp(`About ${Math.round(m / 60)} hours`, `大約 ${Math.round(m / 60)} 個鐘`); };
const many = (n: number, one: string, more: string, yue: string): string => tp(n === 1 ? one : more, yue);
const part = (n: number): { figure: string; share: number } => ({ figure: `${Math.floor(Math.min(1, n) * 100)}%`, share: Math.min(1, n) });
/** The one card for all files, or nothing when nothing goes on. */
export function filesCard(f: Facts): Card | undefined {
  const l = f.jobs.filter((j) => !j.ended && ['in', 'out', 'keep', 'web'].includes(j.kind)), on = l.filter((j) => j.state !== 'waiting' && j.state !== 'paused'), one = on[0] ?? l[0], old = tp(`Last known at ${time()}. Open the app to go on`, `最後知道係 ${time()}。打開程式繼續`);
  if (one) {
    const t = one.items?.total ?? 1, d = one.items?.done ?? 0, n = one.total ? one.done / one.total : t ? d / t : 0, name = f.names && t <= 1 && one.title;
    const title = name || { in: many(t, 'Adding 1 file', `Adding ${t} files`, `加緊 ${t} 個檔案`), out: many(t, 'Taking out 1 file', `Taking out ${t} files`, `攞緊 ${t} 個檔案出嚟`), keep: many(t, 'Fetching 1 file', `Fetching ${t} files`, `攞緊 ${t} 個檔案落嚟`), web: many(t, 'Downloading 1 file', `Downloading ${t} files`, `下載緊 ${t} 個檔案`) }[one.kind as 'in'];
    const icon = one.kind === 'in' ? 'lock' : 'download';
    if (one.state === 'paused' && !on.length) return { title: tp('Paused', '暫停咗'), sub: many(Math.max(1, t - d), '1 file waits for you', `${Math.max(1, t - d)} files wait for you`, `${Math.max(1, t - d)} 個檔案等緊你`), share: Math.min(1, n), icon: 'pause', mood: 'paused', press: { id: 'go', title: tp('Go on', '繼續'), icon: 'play_arrow' }, old };
    if (!f.online && one.kind !== 'in') return { title: tp('Waiting for the network', '等緊網絡'), sub: tp('It goes on by itself', '一有就會自己繼續'), share: Math.min(1, n), icon: 'cloud_off', mood: 'waiting', old };
    const sub = [t > 1 ? (one.kind === 'in' ? tp(`${d} are locked`, `${d} 個鎖好咗`) : tp(`${d} are here`, `${d} 個到咗`)) : one.unit === 'bytes' && one.total ? `${bytes(one.done)} / ${bytes(one.total)}` : '', f.left ? about(f.left) : ''].filter(Boolean).join(tp(', ', '，')) || tp('Working', '做緊');
    return { title, sub, ...part(n), icon, mood: 'going', press: { id: 'hold', title: tp('Pause', '暫停'), icon: 'pause' }, old };
  }
  if (f.copies === 'busy' && f.sync) {
    const y = f.sync, share = y.total ? y.done / y.total : 0;
    if (!f.online) return { title: tp('Waiting for the network', '等緊網絡'), sub: tp('It goes on by itself', '一有就會自己繼續'), share, icon: 'cloud_off', mood: 'waiting', old };
    return { title: many(f.places, 'Copying to 1 place', `Copying to ${f.places} places`, `抄緊去 ${f.places} 個地方`), sub: [tp(`Part ${Math.min(y.done + 1, y.total)} of ${y.total}`, `第 ${Math.min(y.done + 1, y.total)} 份，總共 ${y.total}`), f.left ? about(f.left) : ''].filter(Boolean).join(tp(', ', '，')), ...part(share), icon: 'cloud_upload', mood: 'going', old };
  }
  if (f.copies === 'trouble') return { title: tp('A place did not answer', '有個地方冇應'), sub: tp('Some files are only on this iPhone', '有啲檔案淨係喺呢部 iPhone'), icon: 'error', mood: 'trouble', press: { id: 'again', title: tp('Try again', '再試'), icon: 'refresh' }, old };
  return undefined;
}
/** What is said once nothing goes on any more. Only a place's own word makes it "copied". */
export function endCard(f: Facts): Card {
  const locked = f.added ? many(f.added, '1 file is locked', `${f.added} files are locked`, `${f.added} 個檔案鎖好咗`) : tp('Finished', '搞掂');
  if (f.copies === 'done') return { title: f.added ? many(f.added, '1 file is copied', `All ${f.added} are copied`, `${f.added} 個都抄好咗`) : tp('Everything is copied', '全部抄好咗'), sub: many(f.places, 'Checked at 1 place', `Checked at ${f.places} places`, `喺 ${f.places} 個地方查過`), icon: 'cloud_done', mood: 'done', old: '' };
  if (f.copies === 'none') return { title: locked, sub: tp('Only on this iPhone so far', '暫時淨係喺呢部 iPhone'), icon: 'lock', mood: 'done', old: '' };
  return { title: locked, sub: tp('The copies are not finished yet', '份副本未抄完'), icon: 'lock', mood: 'waiting', old: '' };
}

// ---- How long it still takes, from how fast it went in the last minute ----
let marks: { at: number; n: number; what: string }[] = [];
export function leftOf(what: string, n: number, at = Date.now()): number | undefined {
  if (marks[0]?.what !== what || n < marks.at(-1)!.n) marks = []; if (!marks.length || at - marks.at(-1)!.at > 900) marks.push({ at, n, what }); marks = marks.filter((m) => at - m.at < 60_000);
  const a = marks[0], went = n - a.n, ms = at - a.at; return ms > 8_000 && went > 0.02 ? ((1 - n) * ms) / went : undefined;
}
function facts(): Facts {
  const l = jobsNow().filter((j) => !j.ended), j = l.find((x) => x.state === 'running'), y = me().sync, n = j ? (j.total ? j.done / j.total : j.items?.total ? j.items.done / j.items.total : 0) : y?.total ? y.done / y.total : 0;
  return { jobs: l, sync: y, copies: copyState(), places: copyPlaces().length, online: navigator.onLine, left: l.length || copyState() === 'busy' ? leftOf(j?.id ?? 'sync', n) : undefined, names: choice().names, added };
}

// ---- Telling the phone ----
const sent = new Map<string, string>(), up = new Set<string>(); let since = 0, added = 0, busyBefore = false, system = false, shelf = '', files: (Card & { at: number }) | undefined, soon: ReturnType<typeof setTimeout> | undefined, spoke = 0;
/** The system shows its own progress for work it lets run on in the background. Then the app's card stays away, so that there are not two. */
export const systemShows = (on: boolean): void => { system = on; void tell(); };
async function put(id: string, route: string, c: Card, o: { stale?: number; weight?: number } = {}): Promise<void> {
  const now = JSON.stringify({ ...c, old: '' }); if (sent.get(id) === now && up.has(id)) return; sent.set(id, now);
  if ((await ask('put', { ...inOwnWords({ ...c }), id, route, ...o })).on) up.add(id); else up.delete(id);
}
async function end(id: string, c?: Card, seconds = 0): Promise<void> { if (!up.has(id)) return; up.delete(id); sent.delete(id); await ask('end', { ...inOwnWords({ ...c }), id, seconds }); }

/** `leaving`: the app is about to go out of sight, which is the last moment to start something. */
export async function tell(leaving = false): Promise<void> {
  if (!here()) return; spoke = Date.now();
  const c = choice(), f = facts(), card = open() ? filesCard(f) : undefined, going = card?.mood === 'going' || card?.icon === 'cloud_off';
  // Files: after a few seconds of work, or when the app is left while something goes on. A short one needs no card.
  if (going && !busyBefore) { since = Date.now(); added = 0; } busyBefore = going;
  for (const j of f.jobs) if (j.kind === 'in' && j.items) added = Math.max(added, j.items.total ?? 0);
  if (card) files = { ...card, at: Date.now() }; else if (files && files.mood !== 'done' && open()) files = { ...endCard({ ...f, added }), at: Date.now() };
  if (!c.files || system) await end('files');
  else if (card && (up.has('files') || going && (leaving || Date.now() - since > 4_000))) await put('files', 'activity', card, { stale: 180, weight: 80 });
  else if (!card && up.has('files')) { const last = endCard({ ...f, added }); await end('files', last, last.mood === 'done' ? 900 : 3600); }
  // Links that are open and end within the eight hours that the system keeps a card
  const l = c.shares && open() ? ((shares().value ?? []) as { id: string; state?: string; live?: { until: number; at?: number } }[]).filter((s) => s.live && s.state === 'on' && s.live.until > Date.now() && s.live.until - Date.now() < 8 * 3_600_000).sort((a, b) => a.live!.until - b.live!.until) : [], first = l[0];
  for (const id of [...up]) if (id.startsWith('share ') && id !== `share ${first?.id}`) await end(id);
  if (first) { const t = first.live!.until, near = t - Date.now() < 30 * 60_000; await put(`share ${first.id}`, 'shared', { title: near ? tp('Your link ends soon', '你條連結就快完') : l.length > 1 ? tp(`${l.length} links are open`, `開緊 ${l.length} 條連結`) : tp('Your link is open', '你條連結開緊'), sub: tp(`Ends ${said(t)}`, `${said(t)} 完`), icon: near ? 'timer' : 'link', mood: near ? 'waiting' : 'going', from: first.live!.at ?? Date.now(), ends: t, old: tp(`It was to end ${said(t)}`, `本來 ${said(t)} 完`) }, { stale: (t - Date.now()) / 1000, weight: 40 }); }
  await codex(c.codex);
  await shelve();
}
async function codex(on: boolean): Promise<void> {
  if (on && prefs().read && !document.hidden) onScreen(); // so that the estimate is read again now and then
  const five = own('five'), week = own('week'), near = [five && !five.full && { id: 'own five', o: five, long: FIVE, name: tp('My 5-hour reset', '我嘅 5 個鐘重設') }, week && !week.full && week.at - Date.now() < 8 * 3_600_000 && { id: 'own week', o: week, long: WEEK, name: tp('My weekly reset', '我嘅每週重設') }].filter((x) => !!x).sort((a, b) => a.o.at - b.o.at)[0];
  for (const id of ['own five', 'own week']) if (up.has(id) && (!on || near?.id !== id)) await end(id);
  const r = reading(), fresh = r?.chance && !r.stale ? r.chance : undefined;
  if (on && near) await put(near.id, 'resets', { title: near.name, sub: tp(`${said(near.o.at)}, as you typed it`, `${said(near.o.at)}，你自己寫嘅`), icon: 'timelapse', mood: 'guess', from: near.o.at - near.long, ends: near.o.at, note: fresh && tp('Chance of a reset for everyone, 24 hours', '24 個鐘內全部人重設嘅機會'), noteFigure: fresh && `${fresh.in24}%`, old: tp('Should be full again. Codex itself shows whether it is so', '應該又滿返。係咪真係咁，Codex 會顯示') }, { stale: (near.o.at - Date.now()) / 1000, weight: 30 });
  const guess = on && !near && prefs().read; if (guess !== up.has('estimate')) { const a = await ask('estimate', { on: guess }); if (guess && a.on) up.add('estimate'); else up.delete('estimate'); }
}
/** What the widgets know. They draw it while the app is closed. */
async function shelve(): Promise<void> {
  const p = prefs(), mine = (w: 'five' | 'week', name: string, long: number) => { const o = own(w); return o && !o.full ? { name, ends: o.at, long: long / 1000, said: tp(`${said(o.at)}, as you typed it`, `${said(o.at)}，你自己寫嘅`) } : undefined; };
  const now = { read: p.read, own: [p.showFive && mine('five', tp('My 5-hour reset', '我嘅 5 個鐘重設'), FIVE), p.showWeek && mine('week', tp('My weekly reset', '我嘅每週重設'), WEEK)].filter(Boolean), files: choice().files && files ? { title: files.title, sub: files.sub, figure: files.figure, share: files.share, mood: files.mood, at: files.at } : undefined, words: words() };
  const bare = JSON.stringify({ ...now, files: now.files && { ...now.files, at: 0, sub: '', share: 0, figure: now.files.figure && String(Math.floor((now.files.share ?? 0) * 10)) } }); if (bare === shelf) return;
  const before = shelf ? JSON.parse(shelf) : {}, next = JSON.parse(bare); shelf = bare;
  await ask('keep', { json: JSON.stringify({ ...inOwnWords(now), words: Object.fromEntries(Object.entries(now.words).map(([k, v]) => [k, applyVocabulary(v)])) }), kinds: [JSON.stringify(before.files) !== JSON.stringify(next.files) && 'FilesNow', JSON.stringify([before.own, before.read, before.words]) !== JSON.stringify([next.own, next.read, next.words]) && 'CodexResets'].filter(Boolean) });
}
const words = (): Record<string, string> => ({
  estimate: tp('A reset for everyone?', '全部人重設？'), chance: tp('Chance in 24 hours, read {t}', '24 個鐘內嘅機會，{t} 讀'), was: tp('Codex was reset', 'Codex 重設咗'), said: tp('Announced {t}, codex-reset.com', '{t} 公佈，codex-reset.com'), old: tp('Last known, read {t}', '最後知道，{t} 讀'), again: tp('Read again', '再讀過'), none: tp('No estimate right now', '而家冇估計'), last: tp('Last reset {t}', '上次重設：{t}'), codex: tp('Codex resets', 'Codex 重設'), files: tp('Files', '檔案'), open: tp('Open the app once to begin.', '打開一次程式就開始。'), full: tp('Should be full again', '應該又滿返'),
  about: tp("When Codex limits reset: your own times and the community's estimate from codex-reset.com.", 'Codex 上限幾時重設：你自己嘅時間，同 codex-reset.com 社群嘅估計。'), aboutFiles: tp('How far your files are. Never their names.', '你啲檔案去到邊。唔會有檔名。'),
});
/** A button on the lock screen was pressed. */
function pressed(id: string, press: string): void {
  if (id !== 'files') return;
  if (press === 'again') void act('sync'); else for (const j of jobsNow()) if (!j.ended) { if (press === 'hold' && j.state !== 'paused') void call('work.pause', { id: j.id }); if (press === 'go' && j.state === 'paused') void call('work.resume', { id: j.id }); }
  setTimeout(() => void tell(), 400);
}
/** Not more than once in a second and a half, and the last state always arrives. */
function later(): void { soon ??= setTimeout(() => { soon = undefined; void tell(); }, Math.max(50, 1500 - (Date.now() - spoke))); }

export async function start(): Promise<void> {
  if (!here()) return;
  alsoChoose(() => toggle(tp('On the lock screen', '喺鎖機畫面'), choice().codex, (v) => choose({ codex: v }), tp('A live countdown to your own time, or the estimate with the time it was read.', '倒數到你自己嘅時間，或者顯示個估計同埋幾時讀。'), 'rs-lock'));
  readsWith(async (o) => JSON.parse((await ask('resets', o)).json ?? '{}') as Reading);
  cap()!.addListener('Live', 'pressed', (o) => pressed(o.id, o.press));
  cap()!.addListener('Live', 'go', (o) => { location.hash = `#/${o.route}`; });
  const c = await ask('can'); can = c; for (const id of c.there ?? []) up.add(id);
  watch(later); setInterval(() => { if (allWork().length || up.size) later(); }, 2_000); setInterval(later, 60_000);
  addEventListener('online', later); addEventListener('offline', later);
  document.addEventListener('visibilitychange', () => { if (document.hidden) void tell(true); else void ask('can').then((x) => { can = x; later(); }); });
  addEventListener('blur', () => void tell(true));
  later();
}

/** The choices as a sheet. Everything that may stand on the lock screen has its own switch. */
export async function choices(): Promise<void> {
  const { sheet, sifted, drawSheets } = await import('./menus'); const c = await ask('can'); can = c;
  sheet('lock screen', (s) => {
    const now = choice(), one = (id: keyof Choice, title: string, sub: string, icon: string) => { const flip = () => { choose({ [id]: !choice()[id] }); drawSheets(); }; return { id, title, sub, icon, after: now[id] ? 'on' : 'off', run: flip, also: flip }; };
    return { id: 'lock screen', title: tp('On the lock screen', '喺鎖機畫面'), sub: tp('Only numbers, never what your files are called', '淨係數字，唔會有檔名'), ...sifted('lock screen', s, tp('Search here', '喺呢度搵'), [
      can.can === false && { id: 'off', style: 'note', items: [{ id: 'off', title: can.why === 'old' ? tp('This needs iOS 16.2. The widgets work all the same.', '呢樣要 iOS 16.2。小工具照用得。') : tp('The iPhone does not allow it right now. Switch on Live Activities for Material Storage in the Settings of the iPhone.', '部 iPhone 而家唔俾。去 iPhone 嘅「設定」，開返 Material Storage 嘅「即時動態」。'), icon: 'info' }] },
      { id: 'what', style: 'lines', items: [one('files', tp('Files going in and out', '檔案出出入入'), tp('Adding, copying and saving', '加入、抄寫同儲存'), 'swap_vert'), one('shares', tp('Links that are open', '開緊嘅連結'), tp('With the time they have left', '仲有幾耐先完'), 'link'), one('codex', tp('Codex reset, estimate', 'Codex 重設，估計'), tp('Your own time, or the estimate from codex-reset.com', '你自己寫嘅時間，或者 codex-reset.com 嘅估計'), 'timelapse')] },
      { id: 'names', style: 'lines', items: [one('names', tp('Show file names there', '喺度顯示檔名'), tp('Anyone who sees the iPhone could read them', '邊個見到部 iPhone 都睇到'), 'visibility')] },
      { id: 'widgets', style: 'note', items: [{ id: 'widgets', title: tp('There are widgets too. Hold the Home Screen or the lock screen, add a widget, and choose Material Storage. A reset that is days away fits there best, because the system ends a live activity after eight hours.', '仲有小工具。撳住主畫面或者鎖機畫面，加小工具，揀 Material Storage。仲有幾日先到嘅重設放喺嗰度最啱，因為系統八個鐘之後就會收起即時動態。'), icon: 'widgets' }] },
    ]) };
  });
}
