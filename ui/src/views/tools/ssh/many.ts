// Kept commands, and one command on several servers with each answer by itself.
import { onGone } from '../gone';
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { btn, select, textField } from '../../../c';
import { redraw } from '../../../load';
import { tp } from '../../../i18n';
import { contextMenu, copy, promptText } from '../../../ui';
import { note, panel } from '../parts';
import { more, row, rows, say, tag, title, user } from '../proxmox/frame';
import { All, fresh, Ran, Snippet, ssh, tell } from './client';
import { look, sessions } from './term';
import { yesNo } from './shared';

interface Answer { host: string; name: string; state: 'going' | 'done' | 'failed'; text: string; code?: number; why?: string }
const o = { on: new Set<string>(), text: '', kept: '', busy: 0, out: [] as Answer[] }; let n = 0;
export const forgetMany = (): void => { o.on.clear(); o.text = ''; o.out = []; o.busy = 0; };
onGone(forgetMany);
/** Some that help at once, until the person keeps their own. */
const OWN: [string, string, string][] = [['How full are the disks?', '啲磁碟幾滿？', 'df -h --output=target,pcent,avail -x tmpfs -x devtmpfs'], ['How busy is it?', '佢幾忙？', 'uptime; free -h'], ['What needs updates?', '邊啲要更新？', 'apt list --upgradable 2>/dev/null | tail -n +2'], ['What does not run?', '邊啲行唔到？', 'systemctl list-units --failed --plain --no-legend'], ['Which system is it?', '係咩系統？', '. /etc/os-release; echo "$PRETTY_NAME"; uname -r']];
export const snippets = (all: All): Snippet[] => [...all.snippets, ...OWN.filter(([, , t]) => !all.snippets.some((s) => s.text === t)).map(([en, yue, text], i) => ({ id: `own${i}`, name: tp(en, yue), text }))];
/** The kept commands as a menu over a terminal. They are typed there, and the person presses Enter. */
export function keptMenu(x: number, y: number): void { const all = ssh.all; if (!all) return; const s = sessions().find((t) => t.id === look.front); contextMenu(x, y, [...snippets(all).map((k) => ({ label: k.name, icon: 'bolt', run: () => { s?.term?.paste(k.text); s?.term?.focus(); } })), { label: tp('All of them', '全部'), icon: 'list', run: () => { location.hash = '#/tools/ssh/many'; } }]); }
async function run(all: All): Promise<void> {
  const c = o.text.trim(), l = all.hosts.filter((h) => o.on.has(h.id)); if (!c || !l.length) return; if (/\b(rm|dd|mkfs|shutdown|reboot|poweroff|halt|wipefs|zpool destroy|zfs destroy|lvremove|vgremove)\b/.test(c) && !(await yesNo(tp(`Run this on ${l.length} servers?`, `喺 ${l.length} 部伺服器行呢句？`), tp(`It can delete things or switch servers off. It goes to ${l.map((h) => h.name).join(', ')}.`, `佢可能會刪嘢或者熄伺服器。會去 ${l.map((h) => h.name).join('、')}。`), tp('Run it', '行')))) return;
  const turn = ++n; o.out = l.map((h) => ({ host: h.id, name: h.name, state: 'going', text: '' })); o.busy = l.length; redraw();
  await Promise.all(o.out.map(async (a) => { try { const r = await tell<Ran>('run', { host: a.host, command: c, job: `many ${turn} ${a.host}`, most: 2 << 20 }); a.code = r.code; a.text = [r.out, r.err].filter((x) => x.trim()).join('\n').trimEnd(); a.state = r.code ? 'failed' : 'done'; } catch (e) { a.state = 'failed'; a.why = (e as Error).message; } if (turn === n) { o.busy--; redraw(); } }));
}
export function many(all: All): TemplateResult {
  const kept = snippets(all), all2 = all.hosts.every((h) => o.on.has(h.id)), now = kept.find((k) => k.text === o.text), mine = (k: Snippet) => !k.id.startsWith('own');
  const keepIt = async (): Promise<void> => { const name = await promptText(tp('What does it do?', '佢做乜？'), ''); if (name) await tell('snippet.save', { snippet: { name, text: o.text } }).then(fresh, say); };
  return html`${title(tp('On several servers', '幾部一齊'), tp('The same command, and each answer by itself.', '同一句指令，各自嘅回覆。'))}<div class="pv-two wide-left"><div class="pv-col">${panel(tp('What', '做乜'), html`${select(tp('Kept command', '留低嘅指令'), now?.id ?? '', [['', tp('Write one', '自己寫')], ...kept.map((k): [string, string] => [k.id, k.name])], (x) => { o.text = kept.find((k) => k.id === x)?.text ?? ''; redraw(); })}${textField(tp('Command', '指令'), o.text, (x) => { o.text = x; redraw(); }, { multiline: true, rows: 3, id: 'many-text' })}<div class="row end">${!now && o.text.trim() ? btn(tp('Keep this one', '留低呢句'), () => void keepIt(), { kind: 'text', icon: 'bookmark_add' }) : nothing}${o.busy ? btn(tp('Stop', '停'), () => { for (const a of o.out) if (a.state === 'going') void tell('stop', { job: `many ${n} ${a.host}` }); }, { kind: 'outlined' }) : nothing}${btn(tp(`Run on ${o.on.size}`, `喺 ${o.on.size} 部行`), () => void run(all), { id: 'many-go', icon: 'play_arrow', disabled: !o.on.size || !o.text.trim() || !!o.busy })}</div>`)}
      ${o.out.length ? panel(tp('Answers', '回覆'), html`<div class="ssh-answers">${o.out.map((a) => html`<article><header><strong data-user-text>${a.name}</strong>${a.state === 'going' ? html`<span class="muted" aria-busy="true">${tp('Working', '做緊')}</span>` : tag(a.state === 'done' ? tp('Done', '搞掂') : a.why ? tp('Does not answer', '冇回應') : tp(`Ended with ${a.code}`, `以 ${a.code} 結束`), a.state === 'done' ? 'good' : 'bad')}</header>${a.why ? note('bad', user(a.why)) : a.state === 'going' ? nothing : html`<pre class="t-pre sh-out" data-user-text>${a.text || tp('It said nothing.', '佢冇講嘢。')}</pre>`}</article>`)}</div>`, btn(tp('Copy all', '全部複製'), () => void copy(o.out.map((a) => `== ${a.name}\n${a.why ?? a.text}\n`).join('\n'), tp('The answers', '回覆')), { kind: 'text' })) : nothing}
      ${panel(tp('Kept commands', '留低嘅指令'), rows(kept.map((k) => row({ icon: 'bolt', title: k.name, said: !mine(k), sub: html`<code data-user-text>${k.text}</code>`, end: html`${btn(tp('Use', '用'), () => { o.text = k.text; redraw(); }, { kind: 'text' })}${mine(k) ? more(k.name, [{ label: tp('Rename', '改名'), icon: 'edit', run: () => void promptText(tp('What does it do?', '佢做乜？'), k.name).then((x) => { if (x) void tell('snippet.save', { snippet: { ...k, name: x } }).then(fresh, say); }) }, { label: tp('Delete', '刪除'), icon: 'delete', run: () => void tell('snippet.remove', { id: k.id }).then(fresh, say) }]) : nothing}` })), ''))}</div>
    ${panel(tp('Where', '喺邊'), all.hosts.length ? html`<label class="ssh-tick"><input type="checkbox" .checked=${all2} @change=${() => { if (all2) o.on.clear(); else for (const h of all.hosts) o.on.add(h.id); redraw(); }}> ${tp('All of them', '全部')}</label>${all.hosts.map((h) => html`<label class="ssh-tick"><input type="checkbox" .checked=${o.on.has(h.id)} @change=${() => { if (o.on.has(h.id)) o.on.delete(h.id); else o.on.add(h.id); redraw(); }}> <span data-user-text>${h.name}</span></label>`)}` : html`<p class="muted">${tp('No server yet.', '未有伺服器。')}</p>`)}</div>`;
}
