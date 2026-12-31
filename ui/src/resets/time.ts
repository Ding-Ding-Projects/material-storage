// Dates and times as the person writes them, in the time zone this app shows.
import { settings } from '../settings';
import { tp } from '../i18n';
import { formatTime } from '../ui';

const zone = () => { const z = settings.effective().timeZone; return z === 'device' ? undefined : z; };
export interface Day { y: number; m: number; d: number }
const parts = (at: number) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: zone(), year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(at)), n = (t: string) => Number(p.find((x) => x.type === t)?.value); return { y: n('year'), m: n('month'), d: n('day'), h: n('hour'), mi: n('minute'), s: n('second') }; };
/** The moment a clock in that zone shows this date and time. */
export function momentOf(day: Day, h: number, mi: number): number {
  const wall = Date.UTC(day.y, day.m - 1, day.d, h, mi); let at = wall;
  for (let i = 0; i < 3; i++) { const p = parts(at); at += wall - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s); }
  return at;
}
export const dayAt = (from: number, plus = 0): Day => { const p = parts(from), d = new Date(Date.UTC(p.y, p.m - 1, p.d + plus)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
export const clockOf = (at: number) => { const p = parts(at); return { h: p.h, mi: p.mi }; };
const sameDay = (a: Day, b: Day) => a.y === b.y && a.m === b.m && a.d === b.d;
/** "Today 18:40", "Friday 09:00" or "14 January 09:00". */
export function said(at: number, now = Date.now()): string {
  const t = formatTime(at, { date: false, zone: false }), d = dayAt(at), lang = tp('en-GB', 'zh-HK') === 'zh-HK' ? 'zh-HK' : 'en-GB';
  if (sameDay(d, dayAt(now))) return tp(`today ${t}`, `今日 ${t}`); if (sameDay(d, dayAt(now, 1))) return tp(`tomorrow ${t}`, `聽日 ${t}`); if (sameDay(d, dayAt(now, -1))) return tp(`yesterday ${t}`, `尋日 ${t}`);
  return `${new Intl.DateTimeFormat(lang, { timeZone: zone(), ...(Math.abs(at - now) < 6.5 * 86_400_000 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }) }).format(new Date(at))} ${t}`;
}
/** Days, hours and minutes, the two largest that matter; seconds in the last hour. */
export function span(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86_400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  if (d) return tp(`${d} d ${h} h`, `${d} 日 ${h} 個鐘`); if (h) return tp(`${h} h ${m} min`, `${h} 個鐘 ${m} 分鐘`); return tp(`${m} min ${s % 60} s`, `${m} 分 ${s % 60} 秒`);
}
const DAYS: [RegExp, number][] = [[/^(sun|sunday|星期日|禮拜日)$/, 0], [/^(mon|monday|星期一|禮拜一)$/, 1], [/^(tue|tues|tuesday|星期二|禮拜二)$/, 2], [/^(wed|wednesday|星期三|禮拜三)$/, 3], [/^(thu|thur|thurs|thursday|星期四|禮拜四)$/, 4], [/^(fri|friday|星期五|禮拜五)$/, 5], [/^(sat|saturday|星期六|禮拜六)$/, 6]];
/** Reads "18:40", "tomorrow 9am", "Fri 09:00", "2026-12-31 14:00" or "in 3 h 20 min". Nothing where it is not clear. */
export function readWhen(text: string, now = Date.now()): number | undefined {
  const t = text.trim().toLowerCase().replace(/，|,/g, ' ').replace(/\s+/g, ' '); if (!t) return undefined;
  const far = /^(?:in )?(?:(\d+) ?(?:d|days?|日))? ?(?:(\d+) ?(?:h|hours?|hrs?|個鐘))? ?(?:(\d+) ?(?:m|min|mins|minutes?|分鐘|分))?(?: ?後)?$/.exec(t);
  if (far && (far[1] || far[2] || far[3])) return now + (Number(far[1] ?? 0) * 1440 + Number(far[2] ?? 0) * 60 + Number(far[3] ?? 0)) * 60_000;
  const c = /(?:^| |t)(\d{1,2})(?::(\d\d))?(?::\d\d)? ?(am|pm)?$/.exec(t); if (!c || (!c[2] && !c[3])) return undefined;
  let h = Number(c[1]); const mi = Number(c[2] ?? 0); if (c[3]) { if (h < 1 || h > 12) return undefined; h = (h % 12) + (c[3] === 'pm' ? 12 : 0); } if (h > 23 || mi > 59) return undefined;
  const day = t.slice(0, c.index).trim(); let d: Day | undefined;
  if (!day) { const at = momentOf(dayAt(now), h, mi); return at > now ? at : momentOf(dayAt(now, 1), h, mi); }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day);
  if (iso) { d = { y: +iso[1], m: +iso[2], d: +iso[3] }; const x = new Date(Date.UTC(d.y, d.m - 1, d.d)); if (x.getUTCMonth() + 1 !== d.m || x.getUTCDate() !== d.d) return undefined; }
  else if (/^(today|今日)$/.test(day)) d = dayAt(now); else if (/^(tomorrow|聽日)$/.test(day)) d = dayAt(now, 1);
  else { const w = DAYS.find(([r]) => r.test(day))?.[1]; if (w === undefined) return undefined; const p = dayAt(now), here = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); let plus = (w - here + 7) % 7; if (!plus && momentOf(p, h, mi) <= now) plus = 7; d = dayAt(now, plus); }
  return momentOf(d, h, mi);
}
