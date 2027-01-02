// The one line that says whether the files are safe. It stands on every page with files and never goes away: what is being
// sent and how far, what it waits for, what needs the person, or where everything is safe and since when.
//
// `standing` is the whole decision, from what the engine knows to one true sentence. It takes everything it needs, so a
// test can ask it about each case. The engine calls a file safe only when a place has its parts and the lists that name it.
import { nothing, render, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain } from '../c';
import { tp } from '../i18n';
import { redraw } from '../load';
import { inCantonese } from '../cantonese';
import { redrawModals } from '../modal';
import { formatTime, toast } from '../ui';
import { bytes } from '../kit/format';
import type { Item, Job, Place, Stand, State } from './client';
import { act, EXTRA, jobsNow, me, onNews, onProgress, open, tell, unseen } from './state';
import { Dot, dotFrom, dotPicture } from './dot';

export type Pair = readonly [en: string, yue: string];
export type Tone = 'go' | 'wt' | 'no' | 'ok' | 'me';
export type Device = 'ios' | 'android' | 'computer';
export type Do = 'connect' | 'reconnect' | 'sheet' | 'places' | 'again' | 'use';
export interface Line { kind: string; tone: Tone; icon: string; head: Pair; text: Pair; /** 0 to 1, or null for a bar that only says that something goes on. */ share?: number | null; button?: { do: Do; label: Pair; place?: Place } }
export interface Around { jobs?: Job[]; online?: boolean; now?: number; device?: Device; /** When the person came back to the app. */ back?: number; time?: (ms: number) => Pair }

// ---- Words ----
const two = (en: string, yue: string): Pair => [en, yue];
const last = (s = '') => s.split(/[\\/]/).filter(Boolean).pop() ?? s;
/** A place in the middle of a sentence. */
export const nameOf = (p?: Place): Pair => (!p ? two('a storage place', '一個儲存地方') : p.kind === 'github' ? two('GitHub', 'GitHub') : p.kind === 'dockerhub' ? two('Docker Hub', 'Docker Hub') : p.kind === 'quay' ? two('Quay.io', 'Quay.io') : p.kind === 'huggingface' ? two('Hugging Face', 'Hugging Face') : (p.kind as string).startsWith('telegram') ? two('Telegram', 'Telegram') : p.kind === 'radicle' ? two('Radicle', 'Radicle') : p.kind === 'host' ? two('your own host', '你自己部機') : two(`the folder ${last(p.dir)}`, `資料夾 ${last(p.dir)}`));
const big = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const join = (l: Pair[]): Pair => two(l.length < 2 ? l[0]?.[0] ?? '' : `${l.slice(0, -1).map((x) => x[0]).join(', ')} and ${l.at(-1)![0]}`, l.length < 2 ? l[0]?.[1] ?? '' : `${l.slice(0, -1).map((x) => x[1]).join('、')} 同 ${l.at(-1)![1]}`);
export const named = (ids: readonly string[], all: readonly Place[]): Pair => join(ids.map((id) => nameOf(all.find((p) => p.id === id))));
const files = (n: number): Pair => two(n === 1 ? '1 file' : `${n} files`, `${n} 個檔案`);
/** `14:05`, with today or yesterday before it, or the whole date. */
export function when(ms: number): Pair {
  const time = formatTime(ms, { date: false, zone: false }), day = (t: number) => formatTime(t, { zone: false }).slice(0, 10), d = day(ms);
  return d === day(Date.now()) ? two(`today ${time}`, `今日 ${time}`) : d === day(Date.now() - 86_400_000) ? two(`yesterday ${time}`, `琴日 ${time}`) : two(`${d} ${time}`, `${d} ${time}`);
}
const clock = (ms: number) => formatTime(ms, { date: false, zone: false });
/** Time left, from what really went out. Nothing when that is not known yet, or when the part on its way takes much longer than it should. */
function left(s: State, now: number): Pair | undefined {
  const b = s.standing?.batch, at = s.sync?.now; if (!b?.rate) return undefined;
  if (at && now - at.at > (at.size / b.rate) * 3000 + 15_000) return undefined;
  const sec = (b.total - b.bytes) / b.rate, min = Math.max(1, Math.round(sec / 60));
  return sec < 60 ? two('less than a minute left', '唔使一分鐘') : min < 60 ? two(`about ${min} min left`, `大約仲要 ${min} 分鐘`) : two(`about ${Math.round(min / 60)} h left`, `大約仲要 ${Math.round(min / 60)} 個鐘`);
}
const firmOf = (l: readonly Place[]) => l.filter((p) => !EXTRA.includes(p.kind));
// This device, drawn as what it is.
const HERE_ICON = (d: Device = device()): string => (d === 'computer' ? 'computer' : 'mobile');
const needs = (p: Place) => !!p.trouble?.signIn || !!p.trouble?.full;

export const USE: Pair = ['Use again', '再用返'];
/** What is missing is, or may be, at a place that rests. Trying again does not help there, using the place does. */
export const resting = (why?: string): boolean => why === 'rest' || why === 'maybe';

/** What is damaged on this device and lies nowhere else. Sending it again cannot help, only the original can. */
export const ruined = (x: Pick<Item, 'stand'>): boolean => (x.stand as Stand | undefined)?.why?.reason === 'hurt';
export const ADD: Pair = ['Add it again', '再加過'];

// ---- The decision ----
export function standing(s: State, o: Around = {}): Line {
  const now = o.now ?? Date.now(), device = o.device ?? 'computer', time = o.time ?? when, all = s.places ?? [], firm = firmOf(all), c = s.standing, y = s.sync, CONNECT = { do: 'connect' as const, label: two('Connect a place', '接駁地方') };
  if (!firm.length) return c && !c.files && !all.length ? { kind: 'empty', tone: 'me', icon: 'add_link', head: two('No storage place yet', '仲未有儲存地方'), text: two('Connect one to keep a second copy.', '接駁一個，就多一份副本。'), button: CONNECT } : { kind: 'here', tone: 'me', icon: HERE_ICON(), head: two('Only on this device', '淨係喺呢部機'), text: two('If you lose it, the files are gone.', '部機唔見咗，啲檔案就冇咗。'), button: CONNECT };
  const use = firm.filter((p) => !p.off), on = use.filter((p) => !p.away);
  if (!use.length) return { kind: 'off', tone: 'wt', icon: 'pause', head: two('Your places are resting', '啲地方暫停緊'), text: two('Nothing is sent until you use one again.', '再用返一個之前，唔會送嘢。'), button: { do: firm.length === 1 ? 'use' : 'places', label: firm.length === 1 ? USE : two('See places', '睇吓啲地方'), place: firm[0] } };
  // What another device keeps is out of reach from here, and files of this device get there over no other way.
  if (!on.length) return { kind: 'away', tone: 'me', icon: HERE_ICON(), head: two('Only on this device', '淨係喺呢部機'), text: two(`Only another device reaches ${named(use.map((p) => p.id), all)[0]}.`, `淨係另一部機先去到 ${named(use.map((p) => p.id), all)[1]}。`), button: CONNECT };
  if (!c) return { kind: 'check', tone: 'me', icon: 'search', head: two('Checking your places', '睇緊啲地方'), text: two('Looking at what is already there.', '睇吓嗰邊已經有啲乜。'), share: null };

  const at = y?.stage === 'parts' ? on.find((p) => p.id === y.now?.place) : undefined, b = c.batch, share = b && b.of >= 2 && b.total > 0 ? Math.min(0.99, b.bytes / b.total) : null, percent = share === null ? '' : `, ${Math.floor(share * 100)}%`;
  // A place that refuses for good, and is not being sent to right now. Nothing is called safe there while that lasts.
  const busyAt = y?.stage === 'parts' ? y.now?.place : y?.stage === 'list' ? y.place : undefined, odds = on.filter((p) => p.trouble && !needs(p) && !p.trouble.again && p.trouble.code !== 'vpn' && p.trouble.code !== 'part' && p.id !== busyAt), odd = odds[0];
  // A round that stopped for a reason that is not about one place. The places then say nothing about it.
  const halt = y?.errors?.find((e) => !e.place);
  const P = (l: Place[]) => named(l.map((p) => p.id), all), safeAt = P(all.filter((p) => (odd ? c.everywhere.includes(p.id) && !odds.includes(p) : c.used.includes(p.id))));
  const size = b ? Math.max(0, b.total - b.bytes) : 0, mb: Pair = size ? two(`, ${bytes(size)}`, `，${bytes(size)}`) : two('', '');
  /** What waits, said only as far as it is known: right after a start nobody has looked at the places yet. */
  const wait = (tail: Pair, count: (n: number) => Pair = (n) => two(`${files(n)[0]} ${n === 1 ? 'waits' : 'wait'}.`, `${files(n)[1]}等緊。`)): Pair => {
    const first = c.waiting ? count(c.waiting) : c.unknown ? two('', '') : !c.files ? two('', '') : c.short && safeAt[0] ? two(`Your files are safe at ${safeAt[0]}. ${c.short} ${c.short === 1 ? 'waits' : 'wait'} for a further copy.`, `啲檔案喺 ${safeAt[1]} 穩陣，${c.short} 個等緊多一份。`) : safeAt[0] ? two(`Your files are safe at ${safeAt[0]}.`, `啲檔案喺 ${safeAt[1]} 穩陣。`) : two('', '');
    return two([first[0], tail[0]].filter(Boolean).join(' '), `${first[1]}${tail[1]}`);
  };
  const still = (bad: Place[]): Pair => (at && !bad.includes(at) ? two(`Still sending to ${nameOf(at)[0]}${percent}.`, `仲送緊去 ${nameOf(at)[1]}${percent.replace(', ', '，')}。`) : two('', '')), plus = (...l: Pair[]): Pair => two(l.map((x) => x[0]).filter(Boolean).join(' '), l.map((x) => x[1]).join(''));

  // First what only the person can do.
  const bad = on.filter(needs);
  if (bad.length > 1) return { kind: 'places', tone: 'no', icon: 'warning', head: two(`${bad.length} places need you`, `${bad.length} 個地方要你幫手`), text: wait(plus(two('What is safe stays safe.', '穩陣嘅照樣穩陣。'), still(bad))), button: { do: 'sheet', label: two('See', '睇吓') } };
  if (bad[0]?.trouble?.signIn) { const n = nameOf(bad[0]); return { kind: 'signin', tone: 'no', icon: 'warning', head: two(`${big(n[0])} needs you`, `${n[1]} 要你幫手`), text: wait(plus(two('It does not accept the sign-in any more.', '佢唔再收呢個登入。'), still(bad))), button: { do: 'reconnect', label: two('Connect again', '再接駁'), place: bad[0] } }; }
  if (bad[0]) { const n = nameOf(bad[0]); return { kind: 'full', tone: 'no', icon: 'warning', head: two(`${big(n[0])} is full`, `${n[1]} 滿咗`), text: wait(still(bad)), button: { do: 'places', label: two('See places', '睇吓啲地方') } }; }
  const fails = c.fails.filter((f) => ['refused', 'gone', 'rest', 'maybe', 'hurt'].includes(f.reason)), lost = fails.reduce((n, f) => n + f.n, 0), AGAIN = { do: 'again' as const, label: two('Try again', '再試') };
  if (lost) { const f = fails[0], at = all.find((p) => p.id === f.place), n = nameOf(at), gone = f.reason === 'gone', rest = resting(f.reason); return { kind: 'failed', tone: 'no', icon: 'warning', head: two(lost === 1 ? '1 file was not sent' : `${lost} files were not sent`, `${lost} 個檔案送唔到`), text: plus(rest ? two(`${big(reason(f.reason, at)[0])}.`, `${reason(f.reason, at)[1]}。`) : f.reason === 'hurt' ? two('What is damaged on this device has to be added again from the original.', '喺呢部機壞咗嘅，要由原本嗰份再加過。') : gone ? two('A part is missing on this device and at the places.', '有一份呢部機同啲地方都冇。') : two(`${big(n[0])} did not accept ${lost === 1 ? 'it' : 'them'}.`, `${n[1]} 唔收。`), still(f.reason === 'hurt' ? [] : on.filter((p) => p.id === f.place))), button: rest ? { do: 'use', label: USE, place: at } : fails.every((x) => x.reason === 'hurt') ? { do: 'sheet', label: two('See', '睇吓') } : AGAIN }; }
  if (odd) { const n = nameOf(odd); return { kind: 'odd', tone: 'no', icon: 'warning', head: two(`${big(n[0])} has a problem`, `${n[1]} 有啲問題`), text: wait(plus(two(odd.trouble!.message, inCantonese(odd.trouble!.message)), still([odd]))), button: AGAIN }; }

  // Then what it waits for. While something does go out, that is said instead.
  const busy = !!b && (!!at || (y?.stage === 'list' && c.open > 0)), due = c.open > 0 || c.unknown > 0 || c.short > 0, count = (n: number): Pair => two(`${files(n)[0]} left${mb[0]}.`, `仲有 ${files(n)[1]}${mb[1]}。`), plainCount = (n: number): Pair => two(`${files(n)[0]} left.`, `仲有 ${files(n)[1]}。`);
  const far = (p: Place) => p.kind === 'github' || p.kind === 'dockerhub', quiet = (p: Place) => p.trouble?.code === 'reach', out = (p: Place) => p.trouble?.code === 'unplugged', until = (p: Place) => Math.max(p.pausedUntil ?? 0, p.trouble?.until ?? 0), stuck = on.filter((p) => p.trouble || until(p) > now);
  // What is open waits for these places. One that works does not help when it already has its copy.
  const held = c.held?.length ? stuck.filter((p) => c.held!.includes(p.id)) : stuck.length === on.length ? on : [];
  if (due && !busy) {
    if (halt) return { kind: 'halt', tone: 'no', icon: 'warning', head: two('Sending stopped', '停咗送'), text: wait(two(halt.message, inCantonese(halt.message))), button: AGAIN };
    if ((o.online === false && on.every((p) => far(p) || (p.trouble && !out(p)))) || (on.every(quiet) && on.some(far))) return { kind: 'offline', tone: 'wt', icon: 'wifi_off', head: two('Waiting for the internet', '等緊網絡'), text: wait(two('It goes on by itself.', '有返網會自己繼續。'), count) };
    const v = on.find((p) => p.trouble?.code === 'vpn'); if (v) return { kind: 'vpn', tone: 'wt', icon: 'shield', head: two('Waiting for the VPN', '等緊 VPN'), text: wait(two('Goes on when it is connected.', '接通咗就繼續。'), plainCount) };
    const rest = held.find((p) => until(p) > now); if (rest) { const n = nameOf(rest), t = clock(until(rest)); return { kind: 'pause', tone: 'wt', icon: 'schedule', head: two(`${big(n[0])} asked for a break`, `${n[1]} 叫停一停`), text: wait(two(`Goes on at ${t}.`, `${t} 繼續。`), plainCount) }; }
    const gone = held.find(out); if (gone) { const n = nameOf(gone); return { kind: 'unplugged', tone: 'wt', icon: 'schedule', head: two(`${big(n[0])} is not connected`, `${n[1]} 未接駁`), text: wait(two('Plug in its disk. Then it goes on by itself.', '插返隻碟，就會自己繼續。'), plainCount), button: { do: 'again', label: two('Try now', '即刻試') } }; }
    const mute = held.find((p) => p.trouble?.again); if (mute) { const n = nameOf(mute), still = quiet(mute); return { kind: 'quiet', tone: 'wt', icon: 'schedule', head: still ? two(`${big(n[0])} does not answer`, `${n[1]} 冇回應`) : two(`${big(n[0])} has a problem right now`, `${n[1]} 而家有啲問題`), text: wait(two('Tries again by itself.', '會自己再試。'), plainCount), button: { do: 'again', label: two('Try now', '即刻試') } }; }
    if (c.unknown && !c.checked) return { kind: 'check', tone: 'me', icon: 'search', head: two('Checking your places', '睇緊啲地方'), text: two('Looking at what is already there.', '睇吓嗰邊已經有啲乜。'), share: null };
  }

  // Then what goes on.
  const going = (o.jobs ?? []).filter((w) => w.kind === 'in' && !w.ended && w.state !== 'paused');
  if (going.length) { const n = going.reduce((x, w) => x + Math.max(1, w.items?.total ?? 1), 0), d = going.reduce((x, w) => x + (w.items?.done ?? 0), 0); return { kind: 'lock', tone: 'go', icon: 'lock', head: two(`Locking ${files(n)[0]}${n > 1 ? `, ${d} done` : ''}`, `鎖緊 ${files(n)[1]}${n > 1 ? `，${d} 個搞掂` : ''}`), text: two('On this device. Sending comes next.', '喺呢部機度做，跟住先送。'), share: null }; }
  if (c.open && b) {
    if (y?.stage === 'list') { const p = on.find((x) => x.id === y.place) ?? (on.length === 1 ? on[0] : undefined), n = nameOf(p); return { kind: 'list', tone: 'go', icon: 'upload', head: two('Almost done', '就快搞掂'), text: c.waiting ? two(`Writing the file list at ${n[0]}. Not safe yet.`, `寫緊檔案清單去 ${n[1]}，仲未算穩陣。`) : two(`Writing the file list at ${n[0]}.`, `寫緊檔案清單去 ${n[1]}。`), share: null }; }
    if (at) {
      if (device !== 'computer' && o.back && b.last < o.back && b.bytes > 0) return { kind: 'back', tone: 'go', icon: 'upload', head: two('Going on where it stopped', '由停低嗰度繼續'), text: device === 'ios' ? two('Sending stops when you leave the app.', '離開個 app 就會停送。') : two('Sending may stop when you leave the app.', '離開個 app 可能會停送。'), share: null };
      const t = left(s, now), to = nameOf(at), stay: Pair = device === 'ios' ? two('Keep the app open.', '唔好離開個 app。') : device === 'android' ? two('Keep the app open if you can.', '可以嘅話唔好離開個 app。') : two('', ''), here = device === 'computer';
      return { kind: 'send', tone: 'go', icon: 'upload', head: two(`Sending ${files(b.files)[0]}${b.files > 1 ? `, ${b.done} done` : ''}`, `送緊 ${files(b.files)[1]}${b.files > 1 ? `，${b.done} 個搞掂` : ''}`), text: plus(two(`${bytes(b.bytes)} of ${bytes(b.total)}${t ? `, ${t[0]}` : ''}${here ? `, to ${to[0]}` : ''}.`, `${bytes(b.total)} 送咗 ${bytes(b.bytes)}${t ? `，${t[1]}` : ''}${here ? `，送去 ${to[1]}` : ''}。`), stay), share };
    }
    return { kind: 'wait', tone: 'wt', icon: 'schedule', head: two(`${files(b.files)[0]} ${b.files === 1 ? 'waits' : 'wait'} to be sent`, `${files(b.files)[1]}等緊送`), text: two(`${size ? `${bytes(size)}. ` : ''}Starts in a moment.`, `${size ? `${bytes(size)}，` : ''}就快開始。`), share: null };
  }

  // And at last, what is there. The time is the one of the last round in which everything was right at every place named here.
  const same = c.everywhere.length > 0, here = P(all.filter((p) => (same ? c.everywhere : c.used).includes(p.id))), t = c.since ? time(c.since) : undefined, stamp: Pair = t ? two(`, ${t[0]}`, `，${t[1]}`) : two('', ''), many = !same && c.used.length > 1;
  const where = many ? two(`Each at one or more of ${here[0]}${stamp[0]}`, `每個都喺 ${here[1]} 其中一個或者多個${stamp[1]}`) : two(`At ${here[0]}${stamp[0]}`, `喺 ${here[1]}${stamp[1]}`);
  if (!c.files) return { kind: 'ready', tone: 'me', icon: 'check', head: two('Ready for your files', '等你擺檔案'), text: two(`Copies go to ${P(on)[0]}.`, `副本會送去 ${P(on)[1]}。`) };
  if (c.waiting || c.unknown) return { kind: 'wait', tone: 'wt', icon: 'schedule', head: c.waiting ? two(`${files(c.waiting)[0]} ${c.waiting === 1 ? 'waits' : 'wait'} to be sent`, `${files(c.waiting)[1]}等緊送`) : two('Checking your places', '睇緊啲地方'), text: two('Starts in a moment.', '就快開始。'), share: null };
  if (c.spread) { const n = c.spreadAt.length, l = P(all.filter((p) => c.spreadAt.includes(p.id))); return { kind: 'spread', tone: 'ok', icon: 'check', head: two('Safe in parts', '分開放，穩陣'), text: two(`Spread over ${l[0]}. ${n === 2 ? 'Both are needed.' : n === 3 ? 'All three are needed.' : 'All of them are needed.'}`, `分咗喺 ${l[1]}，${n === 2 ? '兩個都要喺度' : n === 3 ? '三個都要喺度' : '全部都要喺度'}。`) }; }
  const want = s.copies ?? 2;
  if (c.least < want) return { kind: 'fewer', tone: 'ok', icon: 'check', head: c.least === 1 ? two('Safe, with one copy', '穩陣，不過得一份') : two(`Safe, with ${c.least} copies`, `穩陣，不過得 ${c.least} 份`), text: two(`${where[0]}. You asked for ${want} copies.`, `${where[1]}。你想要 ${want} 份。`), ...(firm.length < want ? { button: CONNECT } : {}) };
  return { kind: 'safe', tone: 'ok', icon: 'check', head: c.files === 1 ? two('Your file is safe', '你個檔案穩陣') : two(`All ${c.files} files are safe`, `${c.files} 個檔案全部穩陣`), text: where };
}

// ---- One file, or one folder ----
export interface Word { tone: Tone; icon: string; text: Pair }
const WHY: Record<string, (n: Pair) => Pair> = {
  hurt: () => two('damaged on this device, add it again', '喺呢部機壞咗，要再加過'), signin: (n) => two(`sign in at ${n[0]}`, `要再登入 ${n[1]}`), full: (n) => two(`${n[0]} is full`, `${n[1]} 滿咗`), part: (n) => two(`${n[0]} kept only a part of it`, `${n[1]} 淨係收到一部分`), gone: () => two('a part of it is missing', '有一份唔見咗'), rest: (n) => two(`what is missing is at ${n[0]}, which is resting`, `爭嗰份喺 ${n[1]}，佢暫停緊`), maybe: (n) => two(`what is missing may be at ${n[0]}, which is resting`, `爭嗰份可能喺 ${n[1]}，佢暫停緊`), nowhere: (n) => two(`${n[0]} was not found`, `搵唔到 ${n[1]}`), refused: (n) => two(`${n[0]} did not accept it`, `${n[1]} 唔收`),
};
export const reason = (why: string, p?: Place): Pair => (WHY[why] ?? WHY.refused)(nameOf(p));
const pct = (x?: number) => (x === undefined ? '' : ` ${Math.floor(Math.min(0.99, x) * 100)}%`);
export function wordFor(x: Item, all: readonly Place[] = me().places ?? []): Word | undefined {
  const s = x.stand, firm = firmOf(all), use = firm.filter((p) => !p.off), HERE: Word = { tone: 'me', icon: HERE_ICON(), text: two('Only on this device', '淨係喺呢部機') }, CHECK: Word = { tone: 'me', icon: 'search', text: two('Checking', '睇緊') }, REST: Word = { tone: 'wt', icon: 'pause', text: two('Places are resting', '啲地方暫停緊') };
  if (!s) return undefined;
  if (x.kind === 'folder') {
    const f = s as Exclude<Item['stand'], Stand | undefined>; if (!f.files) return undefined; if (!firm.length || (use.length && use.every((p) => p.away))) return HERE; if (!use.length) return REST;
    const d = dotFrom(f), rest = f.files - (f.up ?? f.files - f.open);
    if (d === 'bad') return { tone: 'no', icon: 'warning', text: two(`${f.bad} of ${f.files} ${f.bad === 1 ? 'needs' : 'need'} you`, `${f.files} 個有 ${f.bad} 個要你幫手`) };
    if (d === 'go') return { tone: 'go', icon: 'upload', text: two(`Sending${pct(f.share)}, ${rest} of ${f.files} left`, `送緊${pct(f.share)}，${f.files} 個仲有 ${rest} 個`) };
    if (!f.open && f.not) return { tone: 'wt', icon: 'schedule', text: two(`Safe, ${f.not} of ${f.files} ${f.not === 1 ? 'needs' : 'need'} a further copy`, `穩陣，${f.files} 個有 ${f.not} 個仲爭一份`) };
    if (f.open) return { tone: 'wt', icon: 'schedule', text: two(`${f.open} of ${f.files} not safe yet`, `${f.files} 個有 ${f.open} 個未穩陣`) };
    if (f.unknown) return CHECK; if (f.spread) return { tone: 'ok', icon: 'check', text: two('Safe in parts', '分開放，穩陣') };
    return { tone: 'ok', icon: 'check', text: f.at.length ? two(`Safe at ${named(f.at, all)[0]}`, `穩陣，喺 ${named(f.at, all)[1]}`) : two('Safe', '穩陣') };
  }
  const f = s as Stand, n = nameOf(all.find((p) => p.id === f.place));
  switch (f.s) {
    case 'here': return firm.length && !use.length ? REST : HERE;
    case 'check': return CHECK;
    case 'send': return { tone: 'go', icon: 'upload', text: two(`Sending${pct(f.share)}`, `送緊${pct(f.share)}`) };
    case 'part': return { tone: 'wt', icon: 'schedule', text: f.share === undefined ? two('Waiting, a part is there', '等緊，有一部分到咗') : two(`Waiting,${pct(f.share)} is there`, `等緊，${pct(f.share).trim()} 已經到咗`) };
    case 'list': if (f.idle) return { tone: 'wt', icon: 'schedule', text: two('Waiting, only the file list is missing', '等緊，爭張檔案清單') }; return { tone: 'go', icon: 'upload', text: two('Almost done, not safe yet', '就快搞掂，仲未穩陣') };
    case 'fail': { const w = reason(f.why!.reason, all.find((p) => p.id === f.why!.place)); return { tone: 'no', icon: 'warning', text: f.why!.reason === 'nowhere' ? two(`Not safe now: ${w[0]}`, `而家唔穩陣：${w[1]}`) : two(`Not sent: ${w[0]}`, `未送到：${w[1]}`) }; }
    case 'spread': return { tone: 'ok', icon: 'check', text: two(`Safe in parts at ${named(f.at, all)[0]}`, `穩陣，分開放喺 ${named(f.at, all)[1]}`) };
    case 'safe': { const at = named(f.at, all), nth = f.at.length === 1 ? two('second copy', '第二份') : two('next copy', '下一份'); if (f.done === false && !f.next) return { tone: 'wt', icon: 'schedule', text: two(`Safe at ${at[0]}, ${nth[0]} waits`, `喺 ${at[1]} 穩陣，${nth[1]}等緊`) }; if (f.short && !f.next) return { tone: 'wt', icon: 'schedule', text: f.at.length === 1 ? two(`Safe at ${at[0]}, with one copy`, `喺 ${at[1]} 穩陣，不過得一份`) : two(`Safe at ${at[0]}, with fewer copies than you asked for`, `喺 ${at[1]} 穩陣，不過份數未夠`) }; return { tone: f.next ? 'go' : 'ok', icon: 'check', text: f.next ? two(`Safe at ${at[0]}, ${nth[0]}${pct(f.next.share) || ' on its way'}`, `喺 ${at[1]} 穩陣，${nth[1]}${pct(f.next.share) || '送緊'}`) : two(`Safe at ${at[0]}`, `穩陣，喺 ${at[1]}`) }; }
    default: return { tone: 'wt', icon: 'schedule', text: two('Only on this device, waiting', '淨係喺呢部機，等緊送') };
  }
}
// ---- On the page ----
export const device = (): Device => { const k = me().device.kind; return k === 'ios' || k === 'android' ? k : 'computer'; };
let back = 0;
export const around = (): Around => ({ jobs: jobsNow(), online: typeof navigator === 'undefined' ? true : navigator.onLine !== false, device: device(), back });
export const line = (): Line => standing(me(), around());
export const bar = (v: number | null, label: string): TemplateResult => html`<span class="up-bar ${v === null ? 'unsure' : ''}" role="progressbar" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${v === null ? nothing : Math.floor(v * 100)}><i style=${v === null ? nothing : `width:${Math.max(1, v * 100)}%`}></i></span>`;
export function press(l: Line, e?: Event): void {
  const b = l.button; if (!b) return; const at = e?.currentTarget as Element | undefined;
  if (b.do === 'sheet') openCopies(); else if (b.do === 'places') location.hash = '#/places'; else if (b.do === 'again') void act('sync'); else if (b.do === 'use') void act('place.off', { id: b.place!.id, off: false });
  else void import('./places-page').then((m) => (b.do === 'reconnect' ? m.connect(b.place!.kind) : m.connectHere(at ?? document.body)));
}
export const openCopies = (): void => void import('./copies').then((m) => m.openCopies());
/** The dot of the line: the same four as beside each file. Nothing while there is nothing to say about files. */
export const lineDot = (l: Line): Dot | undefined => (l.tone === 'go' ? 'go' : l.tone === 'wt' ? 'not' : l.tone === 'no' ? 'bad' : l.tone === 'ok' ? 'up' : l.kind === 'here' || l.kind === 'away' ? 'not' : l.kind === 'check' ? 'check' : undefined);
/** The line itself. In the sheet it is a plain panel, because the sheet is what it opens. It draws itself while files are sent. */
export function safetyLine(o: { still?: boolean } = {}): TemplateResult | typeof nothing { return open() ? html`<f-line .o=${{ ...o }}></f-line>` : nothing; }
class LiveLine extends HTMLElement {
  private how: { still?: boolean } = {}; private off?: () => void;
  set o(v: { still?: boolean }) { this.how = v; this.draw(); }
  connectedCallback(): void { this.off ??= onProgress(() => this.draw()); }
  disconnectedCallback(): void { this.off?.(); this.off = undefined; }
  draw(): void { render(open() ? lineView(this.how) : nothing, this); }
}
if (typeof customElements !== 'undefined' && !customElements.get('f-line')) customElements.define('f-line', LiveLine);
function lineView(o: { still?: boolean }): TemplateResult {
  const l = line(), head = tp(...l.head), text = tp(...l.text), number = typeof l.share === 'number' ? `${Math.floor(l.share * 100)}%` : '', d = lineDot(l);
  const inner = html`${d ? dotPicture(d, l.share ?? undefined, '') : plain() ? nothing : icon(l.icon)}<span class="up-text"><b>${head}</b><span>${text}</span></span>${number ? html`<strong>${number}</strong>` : nothing}${o.still || l.button || plain() ? nothing : icon('chevron_right')}`;
  return html`<div class="up ${l.tone}" data-kind=${l.kind} role="group" aria-label=${tp('Copies of your files', '檔案嘅副本')}>
    ${o.still ? html`<div class="up-go">${inner}</div>` : html`<button class="up-go" aria-haspopup="dialog" aria-label=${`${head}. ${text}${number ? ` ${number}.` : ''} ${tp('Show every file', '睇晒每個檔案')}`} @click=${openCopies}>${inner}</button>`}
    ${l.button ? btn(tp(...l.button.label), (e: Event) => press(l, e), { kind: 'outlined' }) : nothing}
    ${l.share === undefined ? nothing : bar(l.share, head)}${o.still ? nothing : html`<span class="sr-only" role="status">${said(l, head)}</span>`}</div>`;
}
// A screen reader hears it when the kind of news changes, not at every step.
let told = '', words = '';
function said(l: Line, head: string): string { const k = `${l.kind} ${document.documentElement.lang}`; if (k !== told) { told = k; words = head; } return words; }

// ---- News ----
let ended: number | undefined, cause = '', about: string | undefined;
/** Says once that a batch is done, and once for each cause that files were not sent. Only the engine decides what is done.
 *  Locked files say nothing here, so what ended just before the lock is told once they are open again. */
export function news(s: State): void {
  if (!s.signedIn) { ended = undefined; cause = ''; return; } const c = s.standing, see = { action: tp('See', '睇吓'), onAction: openCopies, timeout: 6000 }; if (!c || s.locked) return;
  const f = c.finished; if (about !== s.drive) { about = s.drive; ended = undefined; cause = ''; } // each drive counts for itself
  if (ended === undefined) ended = f?.no ?? 0;
  else if (f && f.no !== ended) {
    ended = f.no; const at = named(f.places, s.places ?? []), one = f.files === 1 && f.name;
    tell({ safe: true, say: () => toast(f.each ? tp(`${f.files} files are safe.`, `${f.files} 個檔案穩陣喇。`) : one ? tp(`${f.name} is safe at ${at[0]}.`, `${f.name} 喺 ${at[1]} 穩陣喇。`) : tp(`${files(f.files)[0]} ${f.files === 1 ? 'is' : 'are'} safe at ${at[0]}.`, `${files(f.files)[1]}喺 ${at[1]} 穩陣喇。`), see) });
  }
  // What was not sent may still be sent before a person looks, so it is only said, and only counts as said, in front of one.
  if (unseen()) return;
  // A place that is not there any more is said by the line. Its files were sent once, so nobody is told that they were not.
  const fails = c.fails.filter((x) => x.reason !== 'nowhere'), failed = c.failed - c.fails.reduce((n, x) => n + (x.reason === 'nowhere' ? x.n : 0), 0), why = fails.map((x) => `${x.place} ${x.reason}`).sort().join();
  if (why && why !== cause) tell({ bad: failed === 1 ? tp('1 file that was not sent', '1 個送唔到嘅檔案') : tp(`${failed} files that were not sent`, `${failed} 個送唔到嘅檔案`), say: () => toast(tp(failed === 1 ? '1 file was not sent.' : `${failed} files were not sent.`, `${failed} 個檔案送唔到。`), { ...see, tone: 'error' }) });
  // Right after the files were opened nobody knows yet, and the same cause is not news then.
  if (why || (!c.open && !c.unknown)) cause = why;
}
export function start(): void {
  onNews(news); const again = () => { if (open()) { redraw(); redrawModals(); } };
  // Time left and a break that is over change without any news from the engine.
  setInterval(() => { const k = line().kind; if (k === 'send' || k === 'pause') again(); }, 15_000);
  addEventListener('online', again); addEventListener('offline', again);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { back = Date.now(); again(); } });
}
