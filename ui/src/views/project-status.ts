// How the project itself is doing: the newest run of each check on GitHub, with the run as the
// evidence. A check that is running shows how the one before it ended.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { tp } from '../i18n';
import { btn, icon } from '../c';
import { formatTime } from '../ui';
import { card } from './parts';
import { redraw } from '../records/redraw';
import { API } from '../records/releases';

export interface Check { name: string; state: 'good' | 'bad' | 'stopped' | 'none'; running: boolean; at?: number; what?: string; url?: string; runningUrl?: string }

export function checksOf(runs: any[]): Check[] {
  const out = new Map<string, Check>();
  for (const r of [...(runs ?? [])].sort((a, b) => Date.parse(b.run_started_at) - Date.parse(a.run_started_at))) {
    // A run that decided there was nothing to do says nothing about how things are.
    if (r.conclusion === 'skipped' || !r.name || r.name.startsWith('.github/') || !String(r.path).startsWith('.github/workflows/')) continue; // GitHub's own runs are left out
    const c: Check = out.get(r.name) ?? { name: r.name, state: 'none', running: false };
    out.set(r.name, c);
    if (r.status !== 'completed') { c.running = true; c.runningUrl ??= r.html_url; continue; }
    // A newer push replaces a release that is still being made, so a cancelled one only counts when nothing else is known.
    if (c.state !== 'none' && c.state !== 'stopped') continue;
    const state = r.conclusion === 'success' ? 'good' : r.conclusion === 'cancelled' ? 'stopped' : 'bad';
    if (c.state === 'stopped' && state === 'stopped') continue;
    Object.assign(c, { state, at: Date.parse(r.updated_at), what: String(r.head_commit?.message ?? '').split('\n')[0], url: r.html_url });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

let checks: Check[] | undefined;
let problem = '';
let asking = false;
let read = 0;

async function ask(): Promise<void> {
  if (asking) return;
  asking = true; problem = '';
  try {
    const r = await fetch(`${API}/actions/runs?branch=main&per_page=100`, { headers: { accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? tp('GitHub is limiting requests from this address. Try again later.', 'GitHub 限緊呢個地址嘅請求，遲啲再試。') : tp(`GitHub answered ${r.status}.`, `GitHub 回咗 ${r.status}。`));
    checks = checksOf((await r.json()).workflow_runs);
    read = Date.now();
  } catch (e) { problem = e instanceof TypeError ? tp('GitHub could not be reached.', '聯絡唔到 GitHub。') : (e as Error).message; }
  asking = false;
  redraw();
}

const LOOK = { good: ['check_circle', 'Passed', '過咗'], bad: ['error', 'Failed', '唔得'], stopped: ['do_not_disturb_on', 'Replaced by a newer one', '畀新嘅取代咗'], none: ['hourglass_top', 'No result yet', '未有結果'] } as const;

export function projectStatus(): TemplateResult {
  if (!checks && !problem && !asking) void ask();
  return card(html`<h2 class="md-typescale-title-large">${tp('How the project is doing', '個項目而家點')}</h2>
    ${checks ? html`<ul class="link-list project-status">${checks.map((c) => { const [i, en, yue] = LOOK[c.state]; return html`<li class=${c.state}>${icon(i)}<span><strong data-user-text>${c.name}</strong>: ${tp(en, yue)}${c.at ? `, ${formatTime(c.at)}` : ''}${c.running ? html`, <a href=${c.runningUrl ?? ''} target="_blank" rel="noreferrer">${tp('running now', '行緊')}</a>` : nothing}
      ${c.url ? html`<a href=${c.url} target="_blank" rel="noreferrer">${tp('See the run', '睇返嗰次')}</a>` : nothing}</span></li>`; })}</ul>
      <p class="muted">${tp('Read from GitHub', '由 GitHub 讀')} ${formatTime(read)}</p>` : nothing}
    ${problem ? html`<p role="status">${problem}</p>` : nothing}
    ${btn(tp('Look again', '再睇'), () => { void ask(); redraw(); }, { kind: 'text', icon: 'refresh', disabled: asking, why: tp('Asking GitHub', '問緊 GitHub') })}`);
}
