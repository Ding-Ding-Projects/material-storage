// A settings file: as a form or as text, with what changes beside it. The old one is always kept, and a file that its own
// program does not accept is not taken into use.
import { onGone } from '../../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../../words';
import { btn, icon, textField } from '../../../../c';
import { redraw } from '../../../../load';
import { tp } from '../../../../i18n';
import { note, panel, seg } from '../../parts';
import { keep, stale } from '../client';
import { askFirst } from '../guard';
import { given, title, to, user } from '../frame';
import { changed, Conf, counted, fileOf, guestFile, readConf, writeConf } from './files';
import { backTo, field, outcome } from './form';
import { Did, exec, need, reason } from './reach';
import { Job, quote, sh, V, wrong } from './kit';

export const KEPT = '/var/backups/material-storage';
interface File { there: boolean; text: string; sum: string; kept: { at: string; size: number }[] }
const held = (p: string): string => p.replace(/\//g, '%');
/** Reads the file, whether it is there, and which older ones were kept. */
export const readCommand = (c: Conf): string => sh`f=${c.path}` + `\nif [ -e "$f" ]; then echo yes; sha256sum < "$f" | cut -d' ' -f1; base64 -w0 < "$f"; echo; else printf 'no\\n\\n\\n'; fi\n${sh`k=${`${KEPT}/${held(c.path)}`}`}\nfor x in "$k".[0-9]*; do [ -e "$x" ] && printf '%s\\t%s\\n' "\${x##*.}" "$(stat -c %s "$x")"; done; true`;
const un64 = (x: string): string => new TextDecoder().decode(Uint8Array.from(atob(x), (y) => y.charCodeAt(0)));
export const readFile = (out: string): File => { const [there, sum, b, ...l] = out.split('\n'); return { there: there === 'yes', sum: sum ?? '', text: b ? un64(b) : '', kept: l.map((x) => x.split('\t')).filter(([a]) => /^\d{14}$/.test(a ?? '')).map(([at, size]) => ({ at, size: Number(size) })).reverse() }; };
/** Writes it. The new text comes in by the side; the command only says what happens with it. */
export function saveCommand(c: Conf, sum: string): string {
  const before = c.check?.includes('FILE') ? c.check.replace(/FILE/g, '"$t"') : '', after = c.check && !before ? c.check : '', put = c.path.startsWith('/etc/pve/') ? 'cat "$t" > "$f.ms-new" && mv "$f.ms-new" "$f"' : 'cat "$t" > "$f"';
  return `${sh`f=${c.path}`}\n${sh`k=${`${KEPT}/${held(c.path)}`}`}\nmkdir -p -m 700 ${KEPT}\numask 077\nt=$(mktemp ${KEPT}/new.XXXXXX)\ntrap 'rm -f "$t"' EXIT\ncat > "$t"\n${sum ? `[ "$(sha256sum < "$f" | cut -d' ' -f1)" = ${quote(sum)} ]` : '[ ! -e "$f" ]'} || { echo 'ms: changed meanwhile' >&2; exit 9; }\n${before ? `${before} >&2 || { echo 'ms: not accepted' >&2; exit 8; }\n` : ''}${sum ? 'old="$k.$(date -u +%Y%m%d%H%M%S)"\ncat "$f" > "$old"\n' : 'umask 022\nmkdir -p "$(dirname "$f")"\n'}${put}\n${after ? `{ ${after}; } >&2 || { ${sum ? put.replace(/"\$t"/, '"$old"') : 'rm -f "$f"'}; echo 'ms: not accepted' >&2; exit 8; }\n` : ''}${c.then ? `{ ${c.then}; } || { echo 'ms: saved, but not in use' >&2; exit 7; }` : 'true'}`;
}
const WHY: Record<number, () => string> = { 9: () => tp('Somebody else changed this file meanwhile. Load it again and look.', '期間有其他人改過呢個檔案。請重新載入再睇。'), 8: () => tp('The server does not accept this file, so the old one stays in use.', '伺服器唔接受呢個檔案，所以繼續用舊嗰個。'), 7: () => tp('The file is saved, but the server could not start using it. Going back to the kept one is below.', '檔案儲存咗，但伺服器用唔到。下面可以返去留低嗰個。') };

interface Edit { at: string; text: string; v: V; as: string; busy: boolean; did?: Did; error?: string; wrong: ReturnType<typeof wrong>; own: Set<string>; from?: string }
let now: Edit | undefined; export const forget = (): void => { now = undefined; };
onGone(forget);
const fits = (c: Conf): Job => ({ id: `file ${c.id}`, area: 'files', t: c.t, s: c.s, f: c.f, cmd: () => '' });
function diff(a: string, b: string): TemplateResult {
  const l = changed(a, b), show = new Set<number>(); l.forEach(([k], i) => { if (k !== ' ') for (let d = -2; d <= 2; d++) show.add(i + d); }); let gap = false;
  return html`<div class="sh-diff" data-user-text role="group" aria-label=${tp('What changes', '改咗啲乜')}>${l.map(([k, t], i) => { if (!show.has(i)) { const first = !gap; gap = true; return first ? html`<div class="gap">⋯</div>` : nothing; } gap = false; return html`<div class=${k === '+' ? 'new' : k === '-' ? 'gone' : ''}><i aria-label=${k === '+' ? tp('new', '新') : k === '-' ? tp('gone', '冇咗') : ''}>${k}</i><span>${t}</span></div>`; })}</div>`;
}
const day = (x: string): string => new Date(`${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}T${x.slice(8, 10)}:${x.slice(10, 12)}:${x.slice(12, 14)}Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: false });
export const confOf = (id: string): Conf | undefined => fileOf(id) ?? guestFile(id);
export function filePage(s: string, n: string, id: string): TemplateResult {
  const c = confOf(id); if (!c) return note('warn', tp('There is no such file here.', '呢度冇呢個檔案。')); const h = need(s, n);
  const k = keep<File>(`${s} shell ${n} file ${id}`, async () => { const r = await exec(h, readCommand(c)); if (r.code) throw new Error(reason(r)); return readFile(r.out); });
  return html`${backTo(to(s, 'node', n, 'under', 'files'), tp('Settings files', '設定檔案'), n)}${title(tp(...c.t), html`${user(c.path)}. ${tp(...c.s)}`)}${given(s, k, (f) => edit(s, n, c, f))}`;
}
function edit(s: string, n: string, c: Conf, f: File): TemplateResult {
  const at = `${s} ${n} ${c.id} ${f.sum}`, was = f.there ? f.text : c.fresh ?? ''; if (now?.at !== at) now = { at, text: was, v: readConf(c, was), as: c.f.length ? 'form' : 'text', busy: false, wrong: {}, own: new Set(), did: now?.at.startsWith(`${s} ${n} ${c.id} `) ? now.did : undefined };
  const o = now; let text = o.text, broken = ''; if (o.as === 'form') try { text = writeConf(c, o.text, o.v); } catch (e) { broken = (e as Error).message; } if (c.id === 'corosync' && text !== f.text) text = counted(text, f.text);
  const same = text === f.text && f.there, j = fits(c);
  const show = (x: string): void => { o.as = x; if (x === 'text') o.text = text; else o.v = readConf(c, o.text); redraw(); };
  const save = async (): Promise<void> => {
    if (o.busy) return; if (o.as === 'form') { o.wrong = wrong(j, o.v); if (Object.keys(o.wrong).length) { redraw(); return; } }
    if ((c.cuts || c.cluster || c.restart || c.careful) && !(await askFirst(s, { title: tp(`Save ${c.path}?`, `儲存 ${c.path}？`), loses: c.careful ? tp(...c.careful) : c.cuts ? tp('A mistake here can lock you, and this app, out of the server.', '呢度搞錯咗，你同個 app 都可能入唔返部伺服器。') : c.cluster ? tp('It counts for every server of the cluster at once.', '叢集所有伺服器即刻生效。') : tp('A mistake here can stop the server from starting.', '呢度搞錯咗，部伺服器可能開唔到。'), yes: tp('Save it', '儲存'), hits: changed(f.text, text).filter(([x]) => x !== ' ').slice(0, 12).map(([x, y]) => `${x} ${y}`) }))) return;
    o.busy = true; o.error = undefined; redraw();
    try { const r = await exec(need(s, n), saveCommand(c, f.there ? f.sum : ''), { input: text.endsWith('\n') || !text ? text : `${text}\n` }), out = [r.out, r.err.replace(/^ms: .*\n?/gm, '')].filter((x) => x.trim()).join('\n'); o.did = r.code === 0 ? { ok: true, out } : { ok: false, out, why: WHY[r.code]?.() ?? reason(r) }; if (r.code === 0 || r.code === 7) stale(s); else if (r.code === 9) stale(s, `file ${c.id}`); }
    catch (e) { if (c.cuts) { o.did = { ok: true, out: '', cut: true }; stale(s); } else o.error = (e as Error).message; } finally { o.busy = false; redraw(); }
  };
  const back = async (x: string): Promise<void> => { try { const r = await exec(need(s, n), sh`base64 -w0 < ${`${KEPT}/${held(c.path)}.${x}`}`); if (r.code) throw new Error(reason(r)); o.text = un64(r.out); o.v = readConf(c, o.text); o.from = x; o.did = undefined; } catch (e) { o.error = (e as Error).message; } redraw(); };
  const words = { ...j, done: [same && !f.there ? 'Saved.' : 'Saved. The old file was kept.', '儲存咗，舊檔案留低咗。'] as [string, string], restart: c.restart };
  return html`${o.did ? outcome(s, n, words, o.did) : nothing}${o.error ? note('bad', user(o.error)) : nothing}${f.there ? nothing : note('plain', tp('This file is not there yet. Saving makes it.', '未有呢個檔案，儲存就會整。'))}
    <div class="pv-two"><section class="t-panel">${c.f.length ? seg(tp('How to change it', '點改'), o.as, [['form', tp('As a form', '用表格')], ['text', tp('As text', '用文字')]], show) : nothing}
      ${o.as === 'form' ? html`<div class="pv-form">${c.f.map((x) => field(s, n, j, o, x))}</div>` : html`<div class="sh-text" data-user-text>${textField(c.path, o.text, (x) => { o.text = x; o.did = undefined; redraw(); }, { multiline: true, rows: 18, id: 'sh-text' })}</div>`}</section>
    <div class="pv-col">${panel(tp('What changes', '改咗啲乜'), same ? html`<p class="muted">${tp('Nothing yet.', '未有。')}</p>` : broken ? note('bad', user(broken)) : html`${o.from ? html`<p class="muted">${tp(`Back to how it was on ${day(o.from)}.`, `返去 ${day(o.from)} 嘅樣。`)}</p>` : nothing}${diff(f.text, text)}<div class="row end">${btn(tp('Throw away', '唔要'), () => { now = undefined; redraw(); }, { kind: 'text' })}${btn(o.busy ? tp('Saving', '儲存緊') : f.there ? tp('Save, keep the old one', '儲存，留低舊嗰個') : tp('Save', '儲存'), () => void save(), { id: 'sh-save', disabled: o.busy })}</div>${c.then ? html`<p class="muted">${tp('The server uses it at once.', '伺服器即刻用。')} <code data-user-text>${c.then}</code></p>` : nothing}`)}
      ${f.kept.length ? panel(tp('Kept copies', '留低嘅副本'), html`<ul class="pv-rows">${f.kept.slice(0, 20).map((x) => html`<li class="pv-row">${icon('history')}<div class="pv-what"><strong>${day(x.at)}</strong></div>${btn(tp('Go back to this', '返去呢個'), () => void back(x.at), { kind: 'text' })}</li>`)}</ul>`) : nothing}</div></div>`;
}
