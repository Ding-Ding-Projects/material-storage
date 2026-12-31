// What changed in each version, from the releases on GitHub and the commits between them.
import { execFileSync } from 'node:child_process';
import { REPO } from './src/page.mjs';
const root = new URL('../', import.meta.url), git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const day = (d) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d));
/** Markdown: one part for each version, the newest first. A version whose commits are not at hand still gets its date and links. */
export function changes(raw) {
  const by = new Map(); for (const r of raw) { const m = !r.draft && !r.prerelease && /^(desktop|desktop-linux|phone)-v(\d+(?:\.\d+)+)(?:-\d+)?-([0-9a-f]{7,40})$/.exec(r.tag_name); if (!m) continue; const k = (m[1] === 'phone' ? 'Phones ' : '') + m[2], x = by.get(k) || by.set(k, { k, sha: m[3], date: r.published_at, links: [] }).get(k); x.links.push(`[${{ desktop: 'Windows', 'desktop-linux': 'Linux', phone: 'Android and iPhone' }[m[1]]}](${r.html_url || `${REPO}/releases/tag/${r.tag_name}`})`); if (r.published_at < x.date) x.date = r.published_at; }
  const list = [...by.values()].sort((a, b) => (a.date < b.date ? 1 : -1)); let out = '# What changed\n\nEvery version of the app, the newest first, with the notes its makers wrote for each step.\n';
  if (!list.length) return out + '\nThere is no version yet.\n';
  for (const [i, x] of list.entries()) {
    const before = list.slice(i + 1).find((y) => y.k.startsWith('Phones') === x.k.startsWith('Phones')); let log = null; try { log = git('log', '--no-merges', '--format=%h%x09%s', ...(before ? [`${before.sha}..${x.sha}`] : [x.sha]), '--', '.', ':!site', ':!.github/workflows/site.yml').split('\n').filter(Boolean).map((l) => l.split('\t')); } catch { /* the history is not here */ }
    out += `\n## ${x.k}\n\n${day(x.date)}. ${x.links.join(', ')}\n\n`; if (log) out += log.slice(0, 80).map(([h, s]) => `- ${s.replace(/([*`[\]|<>])/g, '')} ([${h}](${REPO}/commit/${h}))`).join('\n') || 'Built again without a change to the app.'; else out += `The steps are on [GitHub](${REPO}/commits/${x.sha}).`; out += '\n';
  }
  return out;
}
