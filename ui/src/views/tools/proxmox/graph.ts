// Live lines of a server, a machine or a storage, from the numbers Proxmox itself keeps for an hour up to a year.
import { TemplateResult } from 'lit';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { redraw } from '../../../load';
import { liveChart, ChartData } from '../../../live-chart';
import { panel, seg } from '../parts';
import { api, Row } from './client';
import { given, size } from './frame';

const now = { span: 'hour', what: 'load' };
const SPAN = (): [string, string][] => [['hour', tp('Hour', '一個鐘')], ['day', tp('Day', '一日')], ['week', tp('Week', '一星期')], ['month', tp('Month', '一個月')], ['year', tp('Year', '一年')]];
const made = new WeakMap<Row[], Map<string, ChartData>>();
function data(l: Row[], what: string, kind: string): ChartData {
  let m = made.get(l); if (!m) { m = new Map(); made.set(l, m); } const had = m.get(what); if (had) return had;
  const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v)), line = (name: string, f: (r: Row) => number | undefined) => ({ name, values: l.map(f) }), speed = (v: number) => `${size(v) || '0 B'}/s`;
  const pct = (v: number) => `${Math.round(v)}%`, upTo = (top: number) => (): [number, number] => [0, top], free = (vs: number[]): [number, number] => [0, Math.max(1, ...vs) * 1.15];
  const series = kind === 'storage' ? [line(tp('Used', '用咗'), (r) => num(r.used)), line(tp('In all', '總共'), (r) => num(r.total))] : what === 'load' ? [line(tp('Processor', '處理器'), (r) => { const c = num(r.cpu); return c === undefined ? undefined : c * 100; }), line(tp('Memory', '記憶體'), (r) => { const a = num(r.mem ?? r.memused), b = num(r.maxmem ?? r.memtotal); return a === undefined || !b ? undefined : (a / b) * 100; })] : what === 'net' ? [line(tp('In', '入'), (r) => num(r.netin)), line(tp('Out', '出'), (r) => num(r.netout))] : [line(tp('Read', '讀'), (r) => num(r.diskread)), line(tp('Written', '寫'), (r) => num(r.diskwrite))];
  const d: ChartData = { marks: l.map((r) => String(r.time)), series, label: kind === 'storage' ? tp('Room used', '用咗嘅位') : what === 'load' ? tp('Processor and memory', '處理器同記憶體') : what === 'net' ? tp('Network', '網絡') : tp('Disks', '磁碟'), value: kind === 'storage' ? (v) => size(v) : what === 'load' ? pct : speed, scale: what === 'load' && kind !== 'storage' ? upTo(100) : free, place: (t) => new Date(Number(t) * 1000).toLocaleString(undefined, { hour12: false, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), placeName: tp('Time', '時間'), height: 180 };
  m.set(what, d); return d;
}
export function graph(s: string, path: string, kind: 'node' | 'guest' | 'storage'): TemplateResult {
  return panel(tp('Over time', '走勢'), html`${given(s, api<Row[]>(s, path, { timeframe: now.span, cf: 'AVERAGE' }, now.span === 'hour' ? 30_000 : 300_000), (l) => (l.length ? liveChart(data(l, now.what, kind)) : html`<p class="muted pv-none">${tp('No numbers yet. They come after a few minutes.', '未有數據，過幾分鐘先有。')}</p>`))}`, html`${kind === 'storage' ? '' : seg(tp('What', '睇乜'), now.what, [['load', tp('Load', '負荷')], ['net', tp('Network', '網絡')], ...(kind === 'guest' ? [['disk', tp('Disks', '磁碟')] as [string, string]] : [])], (v) => { now.what = v; redraw(); })}${seg(tp('How far back', '幾耐'), now.span, SPAN(), (v) => { now.span = v; redraw(); })}`);
}
