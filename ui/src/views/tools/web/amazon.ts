// The site in a person's own Amazon account: the program that talks to it, the sign-in, what will be made and
// what costs money, then one press. What stands there already is shown with its address and a way to take it away.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../../words';
import { tp } from '../../../i18n';
import { btn, iconBtn, select, textField, toggle } from '../../../c';
import { load, redraw, refresh } from '../../../load';
import { askBridge, canAct, WHY_NO_BRIDGE } from '../../../bridge';
import { confirm, copy, toast } from '../../../ui';
import { provide } from '../../../workbar';
import { note, panel } from '../parts';
import { elements } from '../../../web/build';
import { flush, w } from './state';

interface Look { version: string; login?: boolean; profiles: string[]; regions?: Record<string, string>; here: Spot[]; signing?: { profile: string; link?: string }; fetching?: { step: string; error?: string } }
interface Spot { id: string; account: string; region: string; profile: string }
interface Who { account: string; name: string; root: boolean }
interface State { job?: { step: string; share?: number; done: boolean; error?: string; log: string[] }; here: { status: string; address: string; link: string; name: string; all: boolean; reach: string; closed: boolean } | null }
const form = { profile: '', region: '', fresh: '', reach: 'me', cert: '', token: false }, person = { name: '', word: '' };
const REGIONS = ['us-east-1', 'us-east-2', 'us-west-2', 'ca-central-1', 'eu-central-1', 'eu-west-1', 'eu-west-2', 'ap-east-1', 'ap-northeast-1', 'ap-southeast-1', 'ap-southeast-2'];
const STEPS: Record<string, string> = { Starting: '開始緊', 'Getting Docker ready': '準備緊 Docker', Downloading: '下載緊', Installing: '安裝緊', 'Waiting for Docker. Accept its terms in its own window if it asks.': '等緊 Docker。如果佢問，喺佢個視窗接受條款。', 'Asking Amazon who you are': '問緊 Amazon 你係邊個', 'Making a place for the image': '開緊個位擺映像', 'Building the image': '整緊映像', 'Sending the image': '傳緊映像', 'Amazon is making it': 'Amazon 整緊', 'Waiting for its first answer': '等緊佢第一次答', Running: '行緊', 'Removing it at Amazon': '喺 Amazon 拆緊' };
const COSTS: Record<string, () => string> = {
  balancer: () => tp('A load balancer, by the hour, visited or not', '負載平衡器，按鐘收費，冇人睇都計'), task: () => tp('One small container that always runs (a quarter of a processor, half a GB of memory)', '一個長開嘅細容器（四分一個處理器、半 GB 記憶體）'),
  addresses: () => tp('Three public addresses, by the hour', '三個公開地址，按鐘收費'), images: () => tp('Room for the last five images', '最近五個映像嘅儲存位'), words: () => tp('What the site writes down, kept for a year', '網站寫低嘅嘢，留一年'), secrets: () => tp('A locked note for each secret, by the month', '每個秘密一張上鎖嘅紙條，按月收費'),
};
const ask = async <T>(o: object): Promise<T> => { const r = await askBridge(o as never); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output) as T; };
const tell = (e: unknown) => toast((e as Error).message, { tone: 'error' });
let busy = '', timer: ReturnType<typeof setTimeout> | undefined;
const going = new Map<string, { name: string; step: string; o: object }>();
provide('amazon', () => [...going].map(([key, g]) => ({ id: `aws:${key}`, icon: 'cloud_upload', title: g.name, detail: tp(g.step, STEPS[g.step] ?? g.step), href: `#/tools/web/${key.split(' ')[0]}/host`, stop: g.step === 'Removing it at Amazon' ? undefined : () => { void ask({ op: 'aws-put-stop', ...g.o }).catch(tell); } })));
/** Follows a change to its end, whichever page is open. */
async function follow(key: string, name: string, step: string, o: object): Promise<void> {
  const g = { name, step, o }; going.set(key, g); redraw();
  for (;;) { await new Promise((r) => setTimeout(r, 3000)); const s = await ask<State>({ op: 'aws-state', ...o }).catch(() => undefined); if (s && (!s.job || s.job.done)) break; if (s?.job) g.step = s.job.step; redraw(); }
  going.delete(key); refresh('aws:look', true); redraw();
}
const during = async (words: string, f: () => Promise<void>) => { busy = words; redraw(); try { await f(); } catch (e) { tell(e); } busy = ''; redraw(); };

function getIt(l: Look): TemplateResult {
  const old = l.version && !l.login;
  return html`${note(old ? 'warn' : 'plain', l.fetching?.step ? tp('Fetching it from Amazon', '由 Amazon 攞緊') : l.fetching?.error ? l.fetching.error : old ? tp(`Version ${l.version} is here. Signing in through Amazon's own page needs 2.32 or newer.`, `呢度有 ${l.version} 版。用 Amazon 自己嘅頁面登入要 2.32 或者更新。`) : tp('Amazon\'s own command line program does the talking, and it is not on this computer yet.', '同 Amazon 講嘢要佢自己嘅指令程式，呢部電腦未有。'))}
    <div class="row">${btn(old ? tp('Get the newest from Amazon', '由 Amazon 攞最新版') : tp('Get it from Amazon', '由 Amazon 攞'), () => void ask({ op: 'aws-get' }).then(() => refresh('aws:look', true)), { kind: 'tonal', icon: 'download', disabled: !!l.fetching?.step })}${btn(tp('Look again', '再睇'), () => refresh('aws:look', true), { kind: 'text' })}</div>`;
}
function plan(id: string, me: Who, o: Spot, s: State): TemplateResult {
  const closed = w.site!.pages.some((p) => p.closed) || elements(w.site!).some((e) => e.kind === 'signin'), chat = elements(w.site!).some((e) => e.kind === 'chat'), working = !!s.job && !s.job.done, costs = ['balancer', 'task', 'addresses', 'images', 'words', ...(closed || (chat && form.token) ? ['secrets'] : [])];
  const go = async () => {
    const all = form.reach === 'all';
    if (!(await confirm(tp(`Put it up in account ${me.account}?`, `放上戶口 ${me.account}？`), `${tp('Amazon charges your account for these until you remove them:', '喺你拆走之前，Amazon 會就呢啲向你個戶口收費：')} ${costs.map((c) => COSTS[c]()).join('; ')}. ${all ? tp('Everyone on the internet can open it.', '全世界都開到。') : tp('Only the connection this computer uses now can open it.', '淨係呢部電腦而家用緊嘅網絡開到。')}${chat && form.token ? ` ${tp('Your Hugging Face token goes along, so whoever runs that account can use it.', '你個 Hugging Face token 會一齊去，管理嗰個戶口嘅人用到佢。')}` : ''}`, tp('Put it up and pay', '放上去同畀錢')))) return;
    if (!(await flush())) return;
    try { await ask({ op: 'aws-put', ...o, agreed: true, reach: form.reach, certificate: form.cert || undefined, withToken: chat && form.token }); void follow(`${id} ${o.region}`, w.site!.name, 'Starting', o); } catch (e) { tell(e); }
    refresh(`aws:state:${id}:${o.profile}:${o.region}`, true);
  };
  return html`<h3>${tp('What it makes there', '會喺嗰邊整啲乜')}</h3>
    <ul class="t-list">${costs.map((c) => html`<li><div><span class="t-grow">${COSTS[c]()}</span></div></li>`)}</ul>
    <p class="muted">${tp('With a network, roles and rules of its own, which cost nothing. All of it carries the name of the site and goes away together.', '仲有自己嘅網絡、角色同規則，嗰啲唔使錢。全部都有呢個網站個名，要拆就一齊拆。')} <a href="https://calculator.aws/" target="_blank" rel="noreferrer">${tp('Work out the price at Amazon', '去 Amazon 計價錢')}</a></p>
    ${select(tp('Who can open it', '邊個開到'), form.reach, [['me', tp('Only from my own connection', '淨係由我自己嘅網絡')], ['all', tp('Everyone', '所有人')]], (v) => { form.reach = v; redraw(); }, 'aws-reach')}
    ${load(`aws:certs:${o.profile}:${o.region}`, () => ask<{ id: string; name: string }[]>({ op: 'aws-certs', ...o }), (l) => html`${select(tp('Certificate for https', 'https 用嘅證書'), form.cert, [['', tp('None, so the address starts with http', '唔用，網址由 http 開始')], ...l.map((c): [string, string] => [c.id, c.name])], (v) => { form.cert = v; redraw(); }, 'aws-cert')}
      ${closed && !form.cert ? note('warn', l.length ? tp('Pages with a sign-in need one, so that passwords travel locked.', '有登入嘅頁面一定要揀一張，密碼先會鎖住咁傳。') : tp('Pages with a sign-in need one, and this account has none in this region. Amazon gives them for a name of your own, under Certificate Manager.', '有登入嘅頁面一定要有，但呢個戶口喺呢個地區冇。有自己嘅網域名就可以喺 Amazon 嘅 Certificate Manager 攞。')) : nothing}`)}
    ${chat ? toggle(tp('Let it ask the model with my account', '用我個戶口問模型'), form.token, (v) => { form.token = v; redraw(); }) : nothing}
    <div class="row">${btn(s.here?.address ? tp('Put up this version', '換上呢個版本') : tp('Put it up', '放上去'), () => void go(), { kind: 'filled', icon: 'rocket_launch', disabled: working || !!busy || (closed && !form.cert) })}</div>`;
}
function standing(id: string, o: Spot, h: NonNullable<State['here']>): TemplateResult {
  const key = `${id}:${o.region}`, again = () => refresh(`aws:people:${key}`, true);
  const change = (op: string, more: object) => void during(tp('Changing the list at Amazon', '改緊 Amazon 嗰邊張名單'), async () => { await ask({ op, ...o, ...more }); person.name = person.word = ''; again(); });
  const away = async () => {
    const things = await ask<{ type: string; name: string }[]>({ op: 'aws-things', ...o }).catch((e) => { tell(e); return undefined; }); if (!things) return;
    if (!(await confirm(tp(`Remove it from Amazon?`, '由 Amazon 拆走佢？'), `${tp(`These ${things.length} things go for good, with everything people sent:`, `呢 ${things.length} 樣嘢會永久刪除，連人哋送嚟嘅嘢都冇埋：`)} ${things.map((t) => `${t.type} ${t.name}`).join(', ')}. ${tp('The site stays on this computer.', '網站喺呢部電腦照留。')}`, tp('Remove all of it', '全部拆走')))) return;
    try { await ask({ op: 'aws-remove', ...o }); void follow(`${id} ${o.region}`, w.site!.name, 'Removing it at Amazon', o); } catch (e) { tell(e); }
    refresh(`aws:state:${id}:${o.profile}:${o.region}`, true);
  };
  return html`${h.link ? note('ok', html`<a href=${h.link} target="_blank" rel="noreferrer">${h.link}</a>`, btn(tp('Copy', '複製'), () => void copy(h.link, 'Link'), { kind: 'text' })) : h.address ? nothing : note('plain', tp('Only the place for images is there so far.', '暫時淨係得個擺映像嘅位。'))}
    ${h.name ? html`<p>${tp(`At whoever keeps the name ${h.name}, let it point (CNAME) to:`, `去管理 ${h.name} 呢個名嘅地方，將佢指去（CNAME）：`)}</p><div class="row"><code data-user-text>${h.address}</code>${iconBtn('content_copy', tp('Copy the address', '複製地址'), () => void copy(h.address, 'Address'))}</div>` : nothing}
    ${h.address ? html`<p class="muted">${h.all ? tp('Everyone can open it.', '所有人都開到。') : tp(`Only from ${h.reach.replace('/32', '')}. When your connection gets another address, put it up again.`, `淨係由 ${h.reach.replace('/32', '')} 開到。你個網絡轉咗地址，就再放上去一次。`)}</p>` : nothing}
    ${h.closed ? html`<h3>${tp('Who may sign in', '邊個可以登入')}</h3>${load(`aws:people:${key}`, () => ask<string[]>({ op: 'aws-people', ...o }), (l) => (l.length ? html`<ul class="t-list">${l.map((n) => html`<li><div><span class="t-grow"><strong data-user-text>${n}</strong></span>${iconBtn('close', `${tp('Take off the list', '由名單拎走')} ${n}`, () => change('aws-people-remove', { name: n }))}</div></li>`)}</ul>` : html`<p class="muted">${tp('Nobody yet, so nobody can open the closed pages.', '未有人，所以冇人開到嗰啲頁面。')}</p>`))}
      ${textField(tp('Name', '名'), person.name, (v) => { person.name = v; redraw(); }, { id: 'aws-person' })}${textField(tp('Their password, at least 8 characters', '佢嘅密碼，最少 8 個字'), person.word, (v) => { person.word = v; redraw(); }, { id: 'aws-word', type: 'password' })}
      <div class="row">${btn(tp('Add this person', '加呢個人'), () => change('aws-people-add', { ...person, name: person.name.trim() }), { kind: 'tonal', icon: 'person_add', disabled: !!busy || !person.name.trim() || person.word.length < 8 })}</div><p class="muted">${tp('The site starts afresh after each change, and everyone signs in again.', '每次改完個網站會重新開始，所有人要再登入。')}</p>` : nothing}
    ${h.address && elements(w.site!).some((e) => e.kind === 'form') ? html`<details @toggle=${(e: Event) => { if ((e.target as HTMLDetailsElement).open) refresh(`aws:answers:${key}`); }}><summary>${tp('What people sent', '人哋送咗咩嚟')}</summary>${load(`aws:answers:${key}`, () => ask<{ at: string; form: string; values: Record<string, string> }[]>({ op: 'aws-answers', ...o }), (l) => (l.length ? html`<ul class="t-list">${l.map((x) => html`<li><div><span class="t-grow"><strong>${new Date(x.at).toLocaleString()}</strong><small data-user-text>${Object.entries(x.values).map(([k, v]) => `${k}: ${v}`).join('; ')}</small></span></div></li>`)}</ul>` : html`<p class="muted">${tp('Nothing yet.', '未有。')}</p>`))}</details>` : nothing}
    <div class="row">${btn(tp('Remove it from Amazon', '由 Amazon 拆走'), () => void away(), { kind: 'outlined', icon: 'delete' })}</div>`;
}

export function amazonPanel(): TemplateResult {
  const title = tp('Your own Amazon account', '你自己嘅 Amazon 戶口');
  if (!canAct()) return panel(title, html`<p class="t-pad">${WHY_NO_BRIDGE}</p>`);
  const id = w.id;
  return panel(title, html`<div class="t-pad t-stack">${load('aws:look', () => ask<Look>({ op: 'aws-look' }), (l) => {
    clearTimeout(timer); if (l.fetching?.step || l.signing) timer = setTimeout(() => refresh('aws:look', true), 1500);
    if (!l.version) return getIt(l);
    const mine = l.here.find((x) => x.id === id), names = [...new Set([...l.profiles, ...(form.fresh.trim() ? [form.fresh.trim()] : []), ...(l.profiles.length ? [] : ['default'])])];
    const profile = names.includes(form.profile) ? form.profile : mine && names.includes(mine.profile) ? mine.profile : names[0], region = form.region || (mine?.profile === profile ? mine.region : '') || l.regions?.[profile] || 'us-east-1', at = { profile, region }, key = `aws:who:${profile}:${region}`;
    const login = () => void during(tp('Waiting for you in the browser', '喺瀏覽器等緊你'), async () => { const p = ask<Who>({ op: 'aws-login', ...at }); setTimeout(() => refresh('aws:look', true), 1200); try { await p; } finally { refresh('aws:look', true); refresh(key, true); } });
    return html`${l.login ? nothing : getIt(l)}
      ${select(tp('Sign-in', '登入'), profile, names.map((n): [string, string] => [n, n]), (v) => { form.profile = v; form.region = ''; redraw(); }, 'aws-profile')}
      ${select(tp('Region', '地區'), region, [...new Set([region, ...REGIONS])].map((r): [string, string] => [r, r]), (v) => { form.region = v; form.cert = ''; redraw(); }, 'aws-region')}
      <details><summary>${tp('Another sign-in', '另一個登入')}</summary><div class="t-stack">${textField(tp('A name for it', '改個名'), form.fresh, (v) => { form.fresh = v.replace(/[^\w.@+-]/g, ''); redraw(); }, { id: 'aws-fresh', supporting: tp('Choose it above, then sign in.', '喺上面揀佢，再登入。') })}</div></details>
      ${busy ? note('plain', busy, l.signing ? btn(tp('Stop', '停'), () => void ask({ op: 'aws-login-stop' }), { kind: 'text' }) : undefined) : nothing}
      ${l.signing?.link ? html`<p>${tp('No page opened?', '冇開到頁面？')} <a href=${l.signing.link} target="_blank" rel="noreferrer">${tp('Open the sign-in page of Amazon', '開 Amazon 嘅登入頁')}</a></p>` : nothing}
      ${load(key, () => ask<Who>({ op: 'aws-who', ...at }).catch((e) => ({ no: (e as Error).message })) as Promise<Who & { no?: string }>, (me) => {
        if (me.no) return html`${note('plain', me.no)}<p class="muted">${tp('Amazon\'s own page asks for the password and the code. This app never sees them.', '密碼同驗證碼係 Amazon 自己嘅頁面問，呢個程式睇唔到。')}</p><div class="row">${btn(tp('Sign in at Amazon', '去 Amazon 登入'), login, { kind: 'filled', icon: 'login', disabled: !!busy || !l.login })}${btn(tp('Look again', '再睇'), () => refresh(key, true), { kind: 'text' })}</div>`;
        const o: Spot = { id, account: me.account, ...at }, sk = `aws:state:${id}:${profile}:${region}`;
        return html`<div class="row"><span class="t-grow">${tp('Signed in to account', '已登入戶口')} <strong data-user-text>${me.account}</strong> (<span data-user-text>${me.name}</span>)</span>${btn(tp('Sign out', '登出'), () => void during(tp('Signing out', '登出緊'), async () => { await ask({ op: 'aws-logout', ...at }); refresh(key, true); }), { kind: 'text', disabled: !!busy })}</div>
          ${me.root ? note('warn', tp('This is the owner of the whole account. Amazon advises an everyday sign-in with fewer rights.', '呢個係成個戶口嘅主人。Amazon 建議平時用權限少啲嘅登入。')) : nothing}
          ${load(sk, () => ask<State>({ op: 'aws-state', ...o }).catch((e) => ({ no: (e as Error).message })) as Promise<State & { no?: string }>, (s) => {
            if (s.no) return html`${note('bad', s.no)}<div class="row">${btn(tp('Look again', '再睇'), () => refresh(sk, true), { kind: 'text' })}</div>`;
            const working = !!s.job && !s.job.done; if (working) { clearTimeout(timer); timer = setTimeout(() => refresh(sk, true), 2500); }
            return html`${working ? html`${note('plain', tp(s.job!.step, STEPS[s.job!.step] ?? s.job!.step), s.job!.step === 'Removing it at Amazon' ? undefined : btn(tp('Stop', '停'), () => void ask({ op: 'aws-put-stop', ...o }).then(() => refresh(sk, true)), { kind: 'text' }))}${s.job!.share ? html`<progress max="1" .value=${s.job!.share} aria-label=${tp('How much is there', '整好幾多')}></progress>` : nothing}` : s.job?.error ? note('bad', s.job.error) : nothing}
              ${s.job?.log.length ? html`<details><summary>${tp('What was said on the way', '中途講過啲乜')}</summary><pre class="t-area">${s.job.log.join('\n')}</pre></details>` : nothing}
              ${s.here ? standing(id, o, s.here) : nothing}${plan(id, me, o, s)}`;
          })}`;
      })}`;
  })}</div>`);
}
