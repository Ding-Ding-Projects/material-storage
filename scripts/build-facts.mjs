// Writes what a build is, next to the pages it ships: its version, the change it was made from and when
// that change was made, and, for a release, a dim sum dish as a second name. A missing catalogue or no
// connection never stops a build: the name is then left out.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CATALOG = 'https://raw.githubusercontent.com/Ding-Ding-Projects/dim-sum-photos/main/catalog/index.json';
const PICTURES = 'https://github.com/Ding-Ding-Projects/dim-sum-photos/releases/download/';
export function picture(path) {
  const m = /^images\/(?:[\w-]+\/)*(hk-dish-(\d{4})-[a-z0-9-]+\.png)$/.exec(String(path ?? ''));
  if (!m) return '';
  const n = Number(m[2]);
  return `${PICTURES}${n < 996 ? 'catalog-v1' : n < 1986 ? 'catalog-v1-part-002' : 'catalog-v1-part-003'}/${m[1]}`;
}
/** The dishes that may be used, starting at the place of this run, so both halves of a release agree. */
export function candidates(dishes, used, run) {
  const free = dishes.map((d) => ({ id: d?.id, en: d?.name?.en, zh: d?.name?.zhHant, photo: picture(d?.image?.path) })).filter((d) => d.en && d.zh && d.photo).sort((a, b) => a.id.localeCompare(b.id));
  const from = free.length ? (run - 1) % free.length : 0;
  return [...free.slice(from), ...free.slice(0, from)].filter((d) => !used.has(`${d.en} · ${d.zh}`));
}
/** Names already taken by other builds, read from the notes of the releases. */
export const taken = (releases, run) => new Set(releases.filter((r) => !new RegExp(`-${run}-[0-9a-f]+$`).test(r.tag_name ?? '')).flatMap((r) => [...String(r.body ?? '').matchAll(/^- \*\*Code name:\*\* \[(.+?)\]\(/gm)].map((m) => m[1].trim())));

async function codeName(run, repo, token) {
  // A busy server gets two more tries.
  const ask = async (url, o = {}, left = 2) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000), ...o }).catch((e) => ({ ok: false, status: e.name }));
    if (r.ok) return r;
    if (left && (typeof r.status !== 'number' || r.status >= 500 || r.status === 429)) { await new Promise((k) => setTimeout(k, 4000)); return ask(url, o, left - 1); }
    throw new Error(`${r.status} from ${new URL(url).hostname}`);
  };
  const dishes = (await (await ask(CATALOG)).json()).dishes ?? [];
  const releases = [];
  for (let page = 1; page <= 20; page++) {
    const l = await (await ask(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, { headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) } })).json();
    releases.push(...l);
    if (l.length < 100) break;
  }
  for (const d of candidates(dishes, taken(releases, run), run).slice(0, 5)) {
    try { await ask(d.photo, { method: 'HEAD' }); return { en: d.en, zh: d.zh, photo: d.photo }; } catch { /* its picture is not public: the next one */ }
  }
  throw new Error('no dish with a public picture is free');
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const git = (...a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
  const facts = { version: JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8')).version, commit: process.env.BUILD_COMMIT || git('rev-parse', 'HEAD'), changed: process.env.BUILD_CHANGED || git('log', '-1', '--format=%cI') };
  const run = Number(process.env.GITHUB_RUN_NUMBER);
  if (run && process.env.GITHUB_REPOSITORY && process.env.RELEASE_NAME === '1') {
    try { facts.name = await codeName(run, process.env.GITHUB_REPOSITORY, process.env.GH_TOKEN); } catch (e) { console.log(`No code name for this build: ${e.message}`); }
  }
  writeFileSync(new URL('../ui/dist/build.json', import.meta.url), `${JSON.stringify(facts)}\n`);
  console.log(`Build facts: ${facts.version} ${facts.commit.slice(0, 12)} ${facts.name ? `${facts.name.en} · ${facts.name.zh}` : ''}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
