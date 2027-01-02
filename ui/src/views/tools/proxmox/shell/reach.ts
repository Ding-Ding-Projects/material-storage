// The way to the shell of one server: which SSH entry leads there, letting the app in once, running something and hearing
// how it went, and work that goes on by itself at the server.
// @ts-expect-error The shared engine is plain JavaScript.
import { quote } from '../../../../../../core/src/ssh/quote.js';
import { onGone } from '../../gone';
import { jobs as bar } from '../../../../jobs';
import { tp } from '../../../../i18n';
import { toast } from '../../../../ui';
import { ask, drawnAgain, keep, Kept, nodes, serverOf, stale } from '../client';
import { codeOf, fresh, Host, known, Ran, ready, ssh, tell } from '../../ssh/client';
import '../../ssh/asks';
import { Job, LOOKS, Row, V } from './kit';
import { Choice, known as listed, SOURCES } from './sources';

const q = quote as (x: string) => string, FOLDER = '/var/log/material-storage';
export const entryOf = (s: string, n: string): Host | undefined => known()?.hosts.find((h) => h.pve?.s === s && h.pve.node === n);
/** Where a server answers, as the cluster itself knows it. */
export async function addressOf(s: string, n: string): Promise<string> {
  const at = serverOf(s), l = (await ask<{ type: string; name: string; ip?: string; local?: number }[]>(s, { path: '/cluster/status' }).catch(() => [])).filter((x) => x.type === 'node'), it = l.find((x) => x.name === n); if (!l.length || l.length === 1 || it?.local) return at!.host; return it?.ip ?? n;
}
/** What a command is wrapped in: the same words on every server, and root where somebody else signed in. */
export const wrap = (c: string, user: string): string => { const b = `bash -c ${q(`export LC_ALL=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root\nset -eo pipefail\n${c}`)}`; return user === 'root' ? b : `sudo -n -- ${b}`; };
// A server only takes ten things at once over one connection, and a terminal may want one too.
let busy = 0; const queue: (() => void)[] = [];
async function turn<T>(f: () => Promise<T>): Promise<T> { if (busy >= 6) await new Promise<void>((r) => queue.push(r)); busy++; try { return await f(); } finally { busy--; queue.shift()?.(); } }
export async function exec(h: Host, c: string, o: { input?: string; job?: string; most?: number } = {}): Promise<Ran> { return turn(() => tell<Ran>('run', { host: h.id, command: wrap(c, h.user), ...o })); }
export const need = (s: string, n: string): Host => { const h = entryOf(s, n); if (!h) throw new Error(tp('Let the app in first.', '請先俾個 app 入去。')); return h; };

/** Signs in with the password once, makes a key for these servers, and puts it there. */
export async function letIn(s: string, l: string[], o: { user: string; password: string; key?: string; note: (t: string) => void }): Promise<void> {
  const name = serverOf(s)?.name ?? s; let key = o.key, made = ''; if (!key) { const k = await tell<{ id: string }>('key.make', { name: `Material Storage, ${name}`, type: 'ed25519' }); key = made = k.id; }
  let first = true, done = 0;
  // The servers of a cluster know each other's keys, so the person compares one fingerprint and not one for each.
  const introduce = async (from: string, n: string, host: string): Promise<void> => { const r = await tell<Ran>('run', { host: from, command: wrap(`cat ${q(`/etc/pve/nodes/${n}/ssh_known_hosts`)} 2> /dev/null || ssh-keygen -F ${q(n)} -f /etc/pve/priv/known_hosts`, o.user) }).catch(() => undefined), keys = (r?.out ?? '').split('\n').map((x) => /^\S+ ((?:ssh|ecdsa)-\S+ [A-Za-z0-9+/=]+)/.exec(x)?.[1]).filter(Boolean); if (keys.length) await tell('known.add', { text: `${keys.map((k) => `${host} ${k}`).join('\n')}\n` }).catch(() => {}); };
  let inside = '';
  for (const n of l) {
    o.note(n); const had = entryOf(s, n), host = await addressOf(s, n), { id } = await tell<{ id: string }>('save', { host: { ...(had ? { id: had.id } : {}), name: n, host, port: had?.port ?? 22, user: o.user, pve: { s, node: n }, group: 'Proxmox', keys: o.key || inside ? [key] : had?.keys ?? [] } }), job = `let ${s} ${n}`;
    try {
      if (inside) await introduce(inside, n, host); if (o.password) ready.set(job, o.password);
      await tell('leave', { host: id }).catch(() => {}); await tell('join', { host: id, job }); if (!o.key) await tell('key.give', { id: key, host: id, job });
      if (o.user !== 'root') { const r = await tell<Ran>('run', { host: id, command: 'sudo -n true' }); if (r.code) throw new Error(tp(`${o.user} may not use sudo without a password at ${n}. Sign in as root, or allow it there first.`, `${o.user} 喺 ${n} 唔可以免密碼用 sudo。用 root 登入，或者喺嗰度先准佢。`)); } done++; inside ||= id;
    } catch (e) { ready.delete(job); if (!had) await tell('remove', { id }).catch(() => {}); if (first) { if (made) await tell('key.remove', { id: made }).catch(() => {}); await fresh(); throw e; } toast(`${n}: ${(e as Error).message}`, { tone: 'error', timeout: 9000 }); }
    ready.delete(job); first = false;
  }
  await fresh(); if (!done) throw new Error(tp('No server let the app in.', '冇伺服器俾個 app 入。'));
}
/** Takes the way in back: the key goes from the servers, and the entries from the list. */
export async function takeBack(s: string): Promise<void> {
  const l = known()?.hosts.filter((h) => h.pve?.s === s) ?? [], ids = new Set(l.flatMap((h) => h.keys ?? [])), keys = ssh.all?.keys.filter((k) => ids.has(k.id)) ?? [];
  // All lines first: the servers of a cluster share the file the key stands in, so after the first one none would open.
  await Promise.all(l.map((h) => tell('join', { host: h.id }).catch(() => {}))); for (const h of l) { for (const k of keys) await exec(h, `f=$(readlink -f ~${q(h.user)}/.ssh/authorized_keys)\nt=$(mktemp)\ngrep -vF -- ${q(k.public.split(' ')[1])} "$f" > "$t" || true\ncat "$t" > "$f"\nrm -f "$t"`).catch(() => {}); await tell('remove', { id: h.id }); } for (const k of keys) if (k.name.startsWith('Material Storage,')) await tell('key.remove', { id: k.id }).catch(() => {}); await fresh(); stale(s);
}

// ---- Looking ----
const at = (s: string, n: string, k: string) => `${s} shell ${n} ${k}`;
async function read(h: Host, c: string): Promise<string> { const r = await exec(h, c); if (r.code && !r.out) throw Object.assign(new Error(reason(r)), { ran: r }); return r.out; }
export const lookAt = (s: string, n: string, id: string): Kept<Row[]> => { const l = LOOKS.find((x) => x.id === id)!; return keep<Row[]>(at(s, n, id), async () => l.read(await read(need(s, n), l.cmd)), l.every ?? 0); };
/** The choices of a field. Undefined while they are on their way. */
export function choices(s: string, n: string, from: string): { list?: Choice[]; error?: Error } { const l = listed(from, s, n); if (l) return { list: l }; const src = SOURCES[from]; if (!src) return { list: [] }; const k = keep<Choice[]>(at(s, n, `list ${from}`), async () => src.read(await read(need(s, n), src.cmd))); return { list: k.value, error: k.error }; }
export const lookAgain = (s: string, n: string): void => stale(s, `shell ${n}`);

// ---- What went wrong, in plain words ----
export function reason(r: Ran): string {
  const t = `${r.err}\n${r.out}`, miss = /(?:bash: (?:line \d+: )?|sudo: )([\w./-]+): command not found/.exec(t)?.[1]; if (miss) return tp(`The program ${miss} is not on this server.`, `呢部伺服器冇 ${miss} 呢個程式。`);
  if (/sudo: .*password is required|sudo: a terminal is required/.test(t)) return tp('This person may not use sudo without a password.', '呢個人唔可以免密碼用 sudo。'); if (/No space left on device/i.test(t)) return tp('There is no room left on the disk.', '磁碟冇位。'); if (/(target|device( or resource)?|dataset|pool|filesystem) is busy/i.test(t)) return tp('Something still uses it. Close or stop that first.', '仲有嘢用緊佢，請先關閉或者停咗。');
  if (/cluster not ready - no quorum/i.test(t)) return tp('The cluster has too few votes, so nothing can be changed.', '叢集唔夠票，乜都改唔到。'); if (/Could not get lock|is another process using it/i.test(t)) return tp('Another installation is running. Try again when it is done.', '有另一個安裝行緊，做完再試。'); if (/Temporary failure resolving|Could not resolve|Name or service not known/i.test(t)) return tp('The server could not find a name on the internet.', '伺服器搵唔到互聯網上嘅名。');
  const l = (r.err.trim() || r.out.trim()).split('\n').map((x) => x.trim()).filter((x) => x && !/^(Warning: Permanently added|\+ )/.test(x)); return l.reverse().find((x) => /error|fail|cannot|can't|unable|not |invalid|refus|denied|E:/i.test(x)) ?? l[0] ?? tp(`It ended with ${r.signal ?? r.code}.`, `佢以 ${r.signal ?? r.code} 結束。`);
}

// ---- Work that goes on at the server by itself ----
export interface Work { id: string; what: string; title: string; at: number; code?: number; log: string; seen: number; lost?: string }
const works = new Map<string, Work>(), watched = new Map<string, Promise<number | undefined>>(), wkey = (s: string, n: string, id: string) => `${s} ${n} ${id}`;
onGone(() => { works.clear(); watched.clear(); });
export const workOf = (s: string, n: string, id: string): Work | undefined => works.get(wkey(s, n, id));
export const pause = { ms: 1500 };
/** Starts it, so that a cut line, a locked phone or a closed app does not end it. */
export async function begin(s: string, n: string, j: Job, v: V): Promise<Work> {
  const h = need(s, n), d = new Date(), two = (x: number) => String(x).padStart(2, '0'), id = `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}-${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}-${Math.random().toString(36).slice(2, 6)}`, title = tp(...j.t), f = `${FOLDER}/${id}`, inner = `export LC_ALL=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root; cd /root; bash -eo pipefail ${f}.sh > ${f}.log 2>&1 < /dev/null; echo $? > ${f}.part; mv ${f}.part ${f}.end`;
  const r = await exec(h, `mkdir -p -m 700 ${FOLDER}\nfind ${FOLDER} -type f -mtime +90 -delete\numask 077\ncat > ${f}.sh\nprintf '%s\\t%s\\n' ${q(j.id)} ${q(title.replace(/[\t\n]/g, ' '))} > ${f}.name\n: > ${f}.log\nif command -v systemd-run > /dev/null && [ -d /run/systemd/system ]; then systemd-run --quiet --collect --unit=ms-${id} bash -c ${q(inner)}; else setsid bash -c ${q(inner)} > /dev/null 2>&1 < /dev/null & fi`, { input: `${j.cmd(v, n)}\n` });
  if (r.code) throw Object.assign(new Error(reason(r)), { ran: r }); const w: Work = { id, what: j.id, title, at: Date.now(), log: '', seen: 0 }; works.set(wkey(s, n, id), w); void watch(s, n, w); stale(s, `shell ${n} works`); return w;
}
/** Follows it to its end. Losing the line for a while does not matter: it asks again. */
export function watch(s: string, n: string, w: Work): Promise<number | undefined> {
  const k = wkey(s, n, w.id), had = watched.get(k); if (had) return had; if (!works.has(k)) works.set(k, w);
  const p = (async () => {
    const job = bar.start('Proxmox', w.title, [], { name: w.title, icon: 'dns', href: `#/tools/proxmox/${encodeURIComponent(s)}/node/${encodeURIComponent(n)}/under/run/${w.id}`, detail: n, stop: () => void stopWork(s, n, w.id) }), f = `${FOLDER}/${w.id}`;
    for (let lost = 0; ; ) {
      try {
        const h = need(s, n), r = await exec(h, /* Whether it ended is asked first: what is written down is whole only when the end was there before it was read. */ `e=$(cat ${f}.end 2> /dev/null || { ${`[ ! -d /run/systemd/system ] || systemctl is-active --quiet ms-${w.id}`} || { sleep 1; [ -e ${f}.end ] && cat ${f}.end || echo gone; }; })\ntail -c +${w.seen + 1} ${f}.log | head -c 400000 | base64 -w0\necho\necho "$e"`, { most: 2 << 20 }); if (r.code && !r.out) throw new Error(reason(r)); lost = 0; w.lost = undefined;
        const [b64, end] = r.out.split('\n'), raw = b64 ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new Uint8Array(0); w.seen += raw.length; if (raw.length) { w.log = tidy(w.log + new TextDecoder().decode(raw)); const last = w.log.trimEnd().split('\n').pop() ?? '', part = /(\d{1,3}(?:[.,]\d+)?)\s?%/.exec(last)?.[1]; bar.tell(job, { detail: last.slice(0, 120) || n, ...(part ? { share: Math.min(1, Number(part.replace(',', '.')) / 100) } : {}) }); drawnAgain(); }
        if (end !== undefined && end !== '' && raw.length < 300_000) { w.code = end === 'gone' ? -1 : Number(end); stale(s); drawnAgain(); if (w.code === 0) bar.finish(job); else { const why = w.code === -1 ? tp('It was stopped.', '佢俾人停咗。') : reason({ code: w.code, out: w.log.slice(-4000), err: '' }); bar.fail(job, why); toast(`${w.title}: ${why}`, { tone: 'error', timeout: 9000 }); } return w.code; }
      } catch (e) { w.lost = (e as Error).message; drawnAgain(); if (codeOf(e) === 'ssh-stopped' || ++lost > 400) { bar.fail(job, (e as Error).message); watched.delete(k); return undefined; } }
      await new Promise((r) => setTimeout(r, Math.min(15_000, pause.ms * (1 + lost))));
    }
  })(); watched.set(k, p); return p;
}
/** Progress that programs write over and over on one line is shown as its last state. */
const tidy = (t: string): string => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[^\n]*\r(?!\n)/g, '').replace(/\r\n/g, '\n').slice(-600_000);
export const stopWork = (s: string, n: string, id: string): Promise<unknown> => exec(need(s, n), `systemctl stop ms-${id} 2> /dev/null || pkill -f -- ${q(`${FOLDER}/${id}.sh`)} || true\n[ -e ${FOLDER}/${id}.end ] || echo -1 > ${FOLDER}/${id}.end`);
export const workList = (s: string, n: string): Kept<Work[]> => keep<Work[]>(at(s, n, 'works'), async () => { const t = await read(need(s, n), `for f in $(ls -r ${FOLDER}/*.name 2> /dev/null | head -n 30); do b=\${f%.name}; printf '%s\\t%s\\t%s\\t%s\\n' "\${b##*/}" "$(stat -c %Y "$f")" "$(cat "$b.end" 2> /dev/null)" "$(cat "$f")"; done; true`); return t.split('\n').map((x) => x.split('\t')).filter((x) => x.length > 4).map(([id, sec, end, what, title]) => works.get(wkey(s, n, id)) ?? { id, what, title, at: Number(sec) * 1000, ...(end === '' ? {} : { code: Number(end) }), log: '', seen: 0 }); }, 20_000);
/** Opens one that was started before, by this app or on another device. */
export function openWork(s: string, n: string, id: string): Work | undefined { const w = workOf(s, n, id) ?? workList(s, n).value?.find((x) => x.id === id); if (w && !watched.has(wkey(s, n, id))) { if (w.code === undefined) void watch(s, n, w); else if (!w.seen && !w.lost) { w.lost = ' '; void exec(need(s, n), `tail -c 400000 ${FOLDER}/${id}.log`).then((r) => { w.log = tidy(r.out); w.seen = r.out.length || 1; w.lost = undefined; drawnAgain(); }, (e: Error) => { w.lost = e.message; drawnAgain(); }); } } return w; }

// ---- Work that is done at once ----
export interface Did { ok: boolean; out: string; why?: string; missing?: boolean; cut?: boolean }
export async function doNow(s: string, n: string, j: Job, v: V): Promise<Did> {
  const h = need(s, n), c = j.cmd(v, n); let r: Ran; try { r = await exec(h, c, { input: j.input?.(v) ?? '', most: 8 << 20 }); } catch (e) { if (j.cuts && !/called off|stopped/.test(codeOf(e))) { stale(s); return { ok: true, out: '', cut: true }; } throw e; }
  if (!j.look) stale(s); const out = tidy([r.out.trimEnd(), r.err.trimEnd()].filter(Boolean).join('\n')); if (j.cuts && r.code === undefined) return { ok: true, out, cut: true }; const missing = r.code === 127 || (!!j.needs && /: command not found/.test(r.err)); return r.code === 0 && !missing ? { ok: true, out } : { ok: false, out, why: reason(r), missing };
}
/** What was kept by another device may have changed meanwhile. */
export const nodesOf = (s: string): string[] => nodes(s).filter((x) => x.status === 'online').map((x) => String(x.node));
