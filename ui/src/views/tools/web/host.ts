// Putting the site somewhere: Docker on this computer, or files to take along.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { btn, iconBtn, select, textField, toggle } from '../../../c';
import { load, redraw, refresh } from '../../../load';
import { askBridge, canAct, runBridge, WHY_NO_BRIDGE } from '../../../bridge';
import { confirm, copy, toast } from '../../../ui';
import { provide } from '../../../workbar';
import { note, panel, saveBytes } from '../parts';
import { zipFiles } from './zip';
import { buildSite, checks, elements, slug } from '../../../web/build';
import { amazonPanel } from './amazon';
import { flush, pick, w } from './state';

interface Here { why?: string; docker: string; folder: string; here: { name: string; state: string; status: string; url: string; trial?: boolean }[]; job?: { step: string; done: boolean; error?: string; url?: string; log: string[] } }
const form = { port: '', everyone: false, token: false, where: '', fresh: '' };
const STEPS: Record<string, string> = { Starting: '開始緊', 'Getting Docker ready': '準備緊 Docker', Downloading: '下載緊', Installing: '安裝緊', 'Waiting for Docker. Accept its terms in its own window if it asks.': '等緊 Docker。如果佢問，喺佢個視窗接受條款。', 'Building the image': '整緊映像', 'Trying it before it takes over': '接手之前試行緊', 'Taking over': '接手緊', Running: '行緊' };
interface Going { name: string; where?: string; step: string }
const hosting = new Map<string, Going>();
provide('sites', () => [...hosting].map(([id, g]) => ({ id: `s:${id}`, icon: 'rocket_launch', title: g.name, detail: tp(g.step, STEPS[g.step] ?? g.step), href: `#/tools/web/${id}/host`, stop: () => { void ask({ op: 'site-host-stop', id, where: g.where }); } })));
/** Follows a start to its end, whichever page is open. */
async function follow(id: string, g: Going): Promise<void> {
  hosting.set(id, g); redraw();
  for (;;) { await new Promise((r) => setTimeout(r, 1500)); const s = await ask<Here>({ op: 'site-state', id, where: g.where }).catch(() => undefined); if (!s?.job || s.job.done) break; g.step = s.job.step; redraw(); }
  hosting.delete(id); redraw();
}
let timer: ReturnType<typeof setTimeout> | undefined;
const ask = async <T>(o: object): Promise<T> => { const r = await askBridge(o as never); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output) as T; };
const uses = (kind: string) => elements(w.site!).some((e) => e.kind === kind);

const closed = () => w.site!.pages.some((p) => p.closed) || uses('signin');
const person = { name: '', word: '' };
/** The people who may open the closed pages. A password goes to the site and is not kept here. */
function people(id: string, where: string | undefined, key: string): TemplateResult {
  const list = `web:people:${key}`, again = () => refresh(list, true);
  const add = async () => { try { await ask({ op: 'site-people-add', id, where, name: person.name.trim(), word: person.word }); toast(tp(`${person.name.trim()} can sign in now.`, `${person.name.trim()} 而家登入到。`)); person.name = person.word = ''; } catch (e) { toast((e as Error).message, { tone: 'error' }); } again(); };
  return html`<h3>${tp('Who may sign in', '邊個可以登入')}</h3>${load(list, () => ask<string[]>({ op: 'site-people', id, where }), (l) => (l.length ? html`<ul class="t-list">${l.map((n) => html`<li><div><span class="t-grow"><strong data-user-text>${n}</strong></span>${iconBtn('close', `${tp('Take off the list', '由名單拎走')}: ${n}`, async () => { if (!(await confirm(tp(`Take ${n} off the list?`, `拎走 ${n}？`), tp('Their visit ends at once, and they cannot sign in again.', '佢會即刻登出，亦唔可以再登入。')))) return; try { await ask({ op: 'site-people-remove', id, where, name: n }); } catch (e) { toast((e as Error).message, { tone: 'error' }); } again(); })}</div></li>`)}</ul>` : html`<p class="muted">${tp('Nobody yet, so nobody can open the closed pages.', '未有人，所以冇人開到嗰啲頁面。')}</p>`))}
    ${textField(tp('Name', '名'), person.name, (v) => { person.name = v; redraw(); }, { id: 'web-person' })}${textField(tp('Their password, at least 8 characters', '佢嘅密碼，最少 8 個字'), person.word, (v) => { person.word = v; redraw(); }, { id: 'web-word', type: 'password' })}
    <div class="row">${btn(tp('Add this person', '加呢個人'), () => void add(), { kind: 'tonal', icon: 'person_add', disabled: !person.name.trim() || person.word.length < 8 })}</div>`;
}
function docker(): TemplateResult {
  if (!canAct()) return panel(tp('Docker on this computer', '呢部電腦嘅 Docker'), html`<p class="t-pad">${WHY_NO_BRIDGE}</p>`);
  const id = w.id, where = form.where || undefined, key = `web:host:${id}:${form.where}`;
  return panel(tp('Docker', 'Docker'), html`${places()}${load(key, () => ask<Here>({ op: 'site-state', id, where }), (s) => {
    const busy = !!s.job && !s.job.done, on = s.here.find((c) => c.state === 'running' && !c.trial);
    clearTimeout(timer); if (busy) timer = setTimeout(() => refresh(key, true), 1200);
    const start = async () => {
      if (where && form.token && !(await confirm(tp(`Give your token to ${far}?`, `將你個 token 交畀 ${far}？`), tp('Whoever runs that computer can read it there and use your account with it.', '管理嗰部電腦嘅人睇到佢，亦都用到你個戶口。')))) return;
      if (form.everyone && !(await confirm(tp('Open it to the network?', '開放畀成個網絡？'), tp(`Everyone on the same network can open this site${form.token ? ' and ask the model with your account, which can cost credit' : ''}.`, `同一個網絡嘅人都開到呢個網站${form.token ? '，仲可以用你個戶口問模型，可能會用你嘅額度' : ''}。`)))) return;
      if (!(await flush())) return;
      const r = await runBridge({ op: 'site-host', id, where, port: Number(form.port) || 0, everyone: form.everyone, withToken: form.token });
      if (!r.ok) toast(r.error ?? '', { tone: 'error' }); else void follow(id, { name: w.site!.name, where, step: 'Starting' });
      refresh(key, true);
    };
    const far = form.where.replace(/^.*@|:\d+$/g, ''), link = on?.url ? `http://${where && on.url.startsWith('0.0.0.0') ? on.url.replace('0.0.0.0', far) : on.url.replace('0.0.0.0', 'localhost')}` : '';
    const hidden = !!where && !!on && !on.url.startsWith('0.0.0.0');
    return html`<div class="t-pad t-stack">
      ${s.docker !== 'running' ? note(where ? 'warn' : 'plain', s.why ? s.why : s.docker === 'missing' ? tp('Docker is not here yet. The same press gets it from Docker and opens it. It is used under its own terms, which it shows you once.', '呢度未有 Docker。撳一下會由 Docker 攞嚟同打開。用佢自己嘅條款，佢會俾你睇一次。') : tp('Docker is not running. The same press opens it.', 'Docker 未開，撳一下會幫你開埋。'), btn(tp('Look again', '再睇過'), () => refresh(key), { kind: 'text' })) : nothing}
      ${busy ? note('plain', tp(s.job!.step, STEPS[s.job!.step] ?? s.job!.step), btn(tp('Stop', '停'), () => void ask({ op: 'site-host-stop', id, where }).then(() => refresh(key, true)), { kind: 'text' })) : s.job?.error ? note('bad', s.job.error) : nothing}
      ${on ? note('ok', hidden ? tp(`It runs on ${far}, and only that computer can open it (${link}).`, `喺 ${far} 行緊，淨係嗰部電腦開到（${link}）。`) : html`<a href=${link} target="_blank" rel="noreferrer">${link}</a>`, html`${btn(tp('Copy', '複製'), () => void copy(link, 'Link'), { kind: 'text' })}${btn(tp('Take down', '落架'), () => void ask({ op: 'site-host-stop', id, where }).then(() => refresh(key, true)), { kind: 'text' })}`) : nothing}
      ${textField(tp('Port (empty picks a free one)', '埠（留空會自己揀）'), form.port, (v) => { form.port = v; redraw(); }, { type: 'number' })}
      ${toggle(tp('Others on this network can open it', '同一個網絡嘅人都開到'), form.everyone, (v) => { form.everyone = v; redraw(); })}
      <div class="row">${btn(on ? tp('Put up this version', '換上呢個版本') : tp('Build and start', '整好同開始'), () => void start(), { kind: 'filled', icon: 'rocket_launch', disabled: busy || (!!where && s.docker !== 'running') })}</div>
      <p class="muted">${tp('The one running now stays up until the new one answers.', '新版本答到先會接手，之前嗰個會一直行。')}</p>
      ${s.job?.log.length ? html`<details><summary>${tp('What Docker said', 'Docker 講咗咩')}</summary><pre class="t-area">${s.job.log.join('\n')}</pre></details>` : nothing}
      ${closed() && on ? people(id, where, key) : closed() ? html`<p class="muted">${tp('Once it runs, you add the people who may sign in here.', '行咗之後，喺呢度加可以登入嘅人。')}</p>` : nothing}
      ${uses('form') && on ? html`<details @toggle=${(e: Event) => { if ((e.target as HTMLDetailsElement).open) refresh(`web:answers:${id}:${form.where}`); }}><summary>${tp('What people sent', '人哋送咗咩嚟')}</summary>${load(`web:answers:${id}:${form.where}`, () => ask<{ at: string; form: string; values: Record<string, string> }[]>({ op: 'site-answers', id, where }), (l) => (l.length ? html`<ul class="t-list">${l.map((a) => html`<li><div><span class="t-grow"><strong>${a.form}, ${new Date(a.at).toLocaleString(undefined, { hour12: false })}</strong><span class="muted">${Object.entries(a.values).map(([k, v]) => `${k}: ${v}`).join(' · ')}</span></span></div></li>`)}</ul>` : html`<p>${tp('Nothing yet.', '未有。')}</p>`))}</details>` : nothing}
    </div>`;
  })}`);
}
/** This computer, or another one that SSH reaches with the person's own keys. */
function places(): TemplateResult {
  const add = async () => {
    adding = tp('Asking that computer', '問緊嗰部電腦'); redraw();
    try { const r = await ask<{ version: string }>({ op: 'site-host-add', where: form.fresh.trim() }); toast(tp(`Docker ${r.version} answered.`, `Docker ${r.version} 答咗。`)); form.where = form.fresh.trim(); form.fresh = ''; adding = ''; refresh('web:places'); }
    catch (e) { adding = ''; toast((e as Error).message, { tone: 'error' }); }
    redraw();
  };
  return html`<div class="t-pad t-stack">${load('web:places', () => ask<string[]>({ op: 'site-hosts' }), (l) => html`${select(tp('Where it runs', '喺邊度行'), form.where, [['', tp('This computer', '呢部電腦')], ...l.map((h): [string, string] => [h, h])], (v) => { form.where = v; form.port = ''; redraw(); }, 'web-where')}
    <details><summary>${tp('Another computer with Docker', '另一部有 Docker 嘅電腦')}</summary><div class="t-stack">${textField(tp('Name and address', '名同地址'), form.fresh, (v) => { form.fresh = v; redraw(); }, { id: 'web-place', placeholder: 'pat@192.168.1.20', supporting: tp('It is reached over SSH with your own keys. The app never asks for a password.', '會用你自己嘅 SSH 鎖匙連過去，唔會問密碼。') })}
      ${adding ? note('plain', adding) : nothing}<div class="row">${btn(tp('Try it and add it', '試吓再加'), () => void add(), { kind: 'tonal', disabled: !!adding || !form.fresh.includes('@') })}${form.where ? btn(tp(`Forget ${form.where}`, `唔要 ${form.where}`), () => void ask({ op: 'site-host-forget', where: form.where }).then(() => { form.where = ''; refresh('web:places'); redraw(); }), { kind: 'text' }) : nothing}</div></div></details>`)}</div>`;
}
let adding = '';

export function hostPage(): TemplateResult {
  const bad = checks(w.site!);
  return html`<div class="t-two"><div class="t-col">
      ${bad.length ? panel(tp('Look at these first', '先睇吓呢啲'), html`<ul class="t-list">${bad.map((b) => html`<li><button type="button" @click=${() => { const p = w.site!.pages.find((x) => JSON.stringify(x.body).includes(`"${b.id}"`)); if (p) w.page = p.id; location.hash = `#/tools/web/${w.id}`; pick(b.id); }}><span class="t-grow">${tp(b.en, b.yue)}</span></button></li>`)}</ul>`) : note('ok', tp('Nothing stands in the way.', '冇嘢阻住。'))}
      ${docker()}</div>
    <div class="t-col">${amazonPanel()}
      ${panel(tp('Files to take along', '攞走啲檔案'), html`<div class="t-pad t-stack"><p>${tp('A readable project: pages, one style file, one script, a small server, a Dockerfile and a Compose file.', '一個睇得明嘅項目：頁面、一個樣式檔、一個腳本、一個細伺服器、Dockerfile 同 Compose 檔。')}</p>
        <div class="row">${btn(tp('The whole project (ZIP)', '成個項目（ZIP）'), () => void zipFiles(buildSite(w.site!)).then((z) => saveBytes(`${slug(w.site!.name)}.zip`, z, 'application/zip')), { kind: 'filled', icon: 'folder_zip' })}
        ${btn(tp('Only the pages (ZIP)', '淨係頁面（ZIP）'), () => void zipFiles(Object.fromEntries(Object.entries(buildSite(w.site!)).filter(([n]) => n.startsWith('site/')).map(([n, b]) => [n.slice(5), b]))).then((z) => saveBytes(`${slug(w.site!.name)}-pages.zip`, z, 'application/zip')), { kind: 'outlined' })}
        ${btn(tp('The project file', '項目檔'), () => saveBytes(`${slug(w.site!.name)}.site.json`, JSON.stringify(w.site, null, 1), 'application/json'), { kind: 'outlined' })}</div></div>`)}
      ${panel(tp('Its source', '佢嘅原始碼'), source())}</div></div>`;
}
let file = 'site/index.html';
function source(): TemplateResult {
  const all = buildSite(w.site!), names = Object.keys(all).filter((n) => typeof all[n] === 'string'), at = names.includes(file) ? file : names[0];
  return html`<div class="t-pad t-stack">${select(tp('File', '檔案'), at, names.map((n): [string, string] => [n, n]), (v) => { file = v; redraw(); }, 'web-file')}<textarea class="t-area" readonly rows="14" aria-label=${at} data-no-draft .value=${all[at] as string}></textarea><div class="row">${btn(tp('Copy', '複製'), () => void copy(all[at] as string, 'Text'), { kind: 'outlined', icon: 'content_copy' })}</div></div>`;
}
