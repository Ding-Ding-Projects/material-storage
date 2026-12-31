// Turns a site into the files of a small, readable web project: pages, one style file, one script,
// a server without dependencies, and what Docker needs to run it.
import type { Css, El, Page, Site, State } from './model';
import { roots } from './model';
import { PEOPLE } from './people';
import { Ctx, draw, esc, isBox, linkTo, make } from './library';

/** Said about the element's place among the others, so they go on its wrapper. */
const PLACE = new Set(['align-self', 'justify-self', 'flex', 'order', 'grid-column', 'grid-row', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'margin', 'margin-block', 'margin-inline', 'margin-top', 'margin-bottom', 'width', 'max-width', 'min-width']);
const FLOW = new Set(['display', 'gap', 'grid-template-columns', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content']);
const clean = (v: string): string => v.replace(/[{};<>\\]|\/\*|\*\//g, ' ').replace(/url\((?!\s*["']?(https:|[\w./-]+\s*["']?\s*\)))[^)]*\)?/gi, 'none').trim();

function rule(e: El, at: State): string {
  const css: Css = e.css[at] ?? {}, own: string[] = [], inner: string[] = [];
  const split = !isBox(e.kind), middle = e.kind === 'section' && e.set.wide === 'yes';
  for (const [k, v] of Object.entries(css)) {
    if (!/^(--)?[a-z][a-z-]*$/.test(k) || !clean(v)) continue;
    const line = `${k}:${clean(v)}`;
    if (split ? PLACE.has(k) || (k === 'display' && v === 'none') : !(middle && FLOW.has(k) && v !== 'none')) own.push(line); else inner.push(line);
  }
  const s = `.el.${e.id}`, h = at === 'hover' ? ':hover' : '';
  return (own.length ? `${s}${h}{${own.join(';')}}\n` : '') + (inner.length ? `${s}${h}>${split ? '*' : '.in'}{${inner.join(';')}}\n` : '');
}

export const BASE = `*{box-sizing:border-box}[hidden]{display:none!important}
.site{margin:0;background:var(--paper);color:var(--ink);font:400 1rem/1.6 var(--font);overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
.in{width:min(100% - 40px,var(--wide));margin-inline:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:var(--gap)}
.k-section{padding-inline:0}
.el>:first-child{margin-top:0}.el>:last-child{margin-bottom:0}
h1,h2,h3,h4,h5,h6{font-family:var(--headings);line-height:1.15;margin:0;text-wrap:balance}
h1{font-size:clamp(2.2rem,1.4rem + 3.4vw,4rem);letter-spacing:-.02em}h2{font-size:clamp(1.6rem,1.2rem + 1.6vw,2.4rem);letter-spacing:-.01em}h3{font-size:1.25rem}
p{margin:0;max-width:70ch}a{color:var(--main)}img,video{max-width:100%;height:auto;border-radius:var(--radius);display:block}audio{width:100%}figure{margin:0}figcaption{color:var(--soft);font-size:.9rem;margin-top:8px}
hr{border:0;border-top:1px solid var(--line);margin:0}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border:1px solid transparent;border-radius:999px;background:var(--main);color:var(--on-main);font:600 1rem var(--font);text-decoration:none;cursor:pointer;transition:filter .15s,transform .15s}
.btn:hover{filter:brightness(1.08)}.btn:active{transform:scale(.97)}.btn.soft{background:color-mix(in srgb,var(--main) 16%,var(--card));color:var(--ink)}.btn.line{background:none;border-color:var(--main);color:var(--main)}
:focus-visible{outline:3px solid var(--main);outline-offset:2px}
.badge{display:inline-block;padding:4px 12px;border-radius:999px;background:color-mix(in srgb,var(--main) 16%,var(--card));font-size:.85rem;font-weight:600}
.callout{padding:16px 20px;border-inline-start:4px solid var(--main);border-radius:12px;background:var(--card)}
.quote blockquote{margin:0;font-size:1.25rem;line-height:1.45}
.code{position:relative;border-radius:12px;background:var(--ink);color:var(--paper)}.code pre{margin:0;padding:16px 80px 16px 20px;overflow:auto}.code button{position:absolute;top:8px;inset-inline-end:8px;min-height:32px;border:1px solid currentColor;border-radius:8px;background:none;color:inherit;font:inherit;font-size:.85rem;cursor:pointer}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr));gap:12px}.gallery img{width:100%;aspect-ratio:4/3;object-fit:cover}
.frame{aspect-ratio:16/9}.frame iframe{width:100%;height:100%;border:0;border-radius:var(--radius)}.space{width:100%;border:0;border-radius:var(--radius)}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse}th,td{padding:10px 14px;border-bottom:1px solid var(--line);text-align:start}th{font-weight:600}
ul,ol{margin:0;padding-inline-start:1.4em}li+li{margin-top:6px}.ticks{list-style:none;padding:0}.ticks li::before{content:"✓";color:var(--main);font-weight:700;margin-inline-end:10px}
.rich>*+*{margin-top:12px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:20px;margin:0}.stats div{display:flex;flex-direction:column-reverse}.stats dd{margin:0;font:700 2.2rem/1.1 var(--headings)}.stats dt{color:var(--soft)}
.steps{list-style:none;padding:0;counter-reset:n;display:grid;gap:18px}.steps li{counter-increment:n;display:grid;grid-template-columns:44px 1fr;column-gap:14px;margin:0}.steps li::before{content:counter(n);grid-row:span 2;display:grid;place-items:center;height:44px;border-radius:50%;background:var(--main);color:var(--on-main);font-weight:700}.steps span{color:var(--soft)}
.timeline{list-style:none;padding:0;border-inline-start:2px solid var(--line)}.timeline li{position:relative;padding:0 0 20px 24px;margin:0}.timeline li::before{content:"";position:absolute;inset-inline-start:-7px;top:7px;width:12px;height:12px;border-radius:50%;background:var(--main)}.timeline time{display:block;font-weight:700}
.chart figcaption{color:var(--ink);font-weight:600;margin:0 0 12px}.chart svg{width:100%;height:auto}.chart .axis{stroke:var(--line);fill:none}.chart .line{fill:none;stroke:var(--main);stroke-width:2.5}.chart circle{fill:var(--main)}.chart text{fill:var(--soft);font-size:13px}.bars{display:grid;gap:10px}.bars div{display:grid;grid-template-columns:minmax(60px,25%) 1fr auto;gap:12px;align-items:center}.bars i{height:16px;min-width:2px;border-radius:0 4px 4px 0;background:var(--main)}.pie{display:grid;grid-template-columns:minmax(120px,220px) 1fr;gap:24px;align-items:center}.pie circle{fill:none;stroke-width:7}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.nav{display:flex;align-items:center;gap:24px;min-height:64px;padding:8px 20px;border-bottom:1px solid var(--line)}.nav .brand{font:700 1.15rem var(--headings);color:var(--ink);text-decoration:none;margin-inline-end:auto}.nav ul{display:flex;flex-wrap:wrap;gap:4px;list-style:none;padding:0}.nav li{margin:0}.nav li a{display:block;padding:10px 14px;border-radius:999px;color:var(--ink);text-decoration:none}.nav li a:hover,.nav [aria-current]{background:var(--card)}.burger{display:none;width:44px;height:44px;border:0;border-radius:50%;background:var(--card);color:var(--ink);font-size:1.2rem;cursor:pointer}
.tabs [role=tablist]{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--line);margin-bottom:16px}.tabs [role=tab]{min-height:44px;padding:0 16px;border:0;border-bottom:3px solid transparent;background:none;color:inherit;font:600 1rem var(--font);cursor:pointer}.tabs [aria-selected=true]{border-color:var(--main);color:var(--main)}
.acc details{border-bottom:1px solid var(--line)}.acc summary{padding:16px 0;font-weight:600;cursor:pointer}.acc p{padding-bottom:16px}
.slides{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}.slides>*{flex:0 0 100%;scroll-snap-align:start}.slide-nav{display:flex;gap:8px;justify-content:center;margin-top:12px}.slide-nav button{width:44px;height:44px;border:0;border-radius:50%;background:var(--card);color:var(--ink);font-size:1.4rem;cursor:pointer}
.countdown{font:700 2rem var(--headings);font-variant-numeric:tabular-nums}
dialog{max-width:min(560px,calc(100% - 32px));padding:28px;border:0;border-radius:24px;background:var(--paper);color:var(--ink)}dialog::backdrop{background:rgb(0 0 0/.5)}dialog>*+*{margin-top:16px}
.form{display:grid;gap:16px;max-width:560px}.f{display:grid;gap:6px}.f>span,legend{font-weight:600}.f input,.f textarea,.f select,.ask textarea{width:100%;min-height:46px;padding:10px 14px;border:1px solid var(--soft);border-radius:12px;background:var(--paper);color:var(--ink);font:inherit}.f input[type=range],.f input[type=color]{padding:4px}.f progress{width:100%;height:12px;accent-color:var(--main)}fieldset{border:0;padding:0;margin:0}.opt{display:flex;align-items:center;gap:10px;min-height:44px}.opt input{width:20px;height:20px;accent-color:var(--main)}.trap{position:absolute;inset-inline-start:-9999px}.form>.btn{justify-self:start}
.ask{display:grid;gap:12px;padding:20px;border-radius:var(--radius);background:var(--card)}.ask .btn{justify-self:end}.said{display:grid;gap:10px;max-height:420px;overflow:auto}.said p{padding:10px 16px;border-radius:18px;background:var(--paper);justify-self:start;white-space:pre-wrap}.said .you{justify-self:end;background:var(--main);color:var(--on-main)}
@media (prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
`;
const SMALL = `.nav{flex-wrap:wrap}.burger{display:block}.nav ul{display:none;flex-basis:100%;flex-direction:column}.nav.open ul{display:flex}.pie{grid-template-columns:1fr}`;
const vars = (s: Site): string => { const l = s.look, v = (k: string) => clean(l[k] ?? ''); return `--main:${v('main')};--on-main:${v('onMain')};--paper:${v('paper')};--card:${v('card')};--ink:${v('ink')};--soft:${v('soft')};--line:${v('line')};--font:${v('font')};--headings:${v('headings')};--radius:${v('radius')};--gap:${v('gap')};--wide:${v('wide')}`; };
const dark = (s: Site): string => (s.look.dark === 'yes' ? '--paper:#141218;--card:#211f26;--ink:#e6e0e9;--soft:#cac4d0;--line:#49454f' + (s.look.mainDark ? `;--main:${clean(s.look.mainDark)};--on-main:#1d1b20` : '') : '');

const every = (list: El[], f: (e: El) => void): void => list.forEach((e) => { f(e); if (e.kids) every(e.kids, f); });
export const elements = (s: Site): El[] => { const out: El[] = []; for (const l of [s.header, ...s.pages.map((p) => p.body), s.footer]) every(l, (e) => out.push(e)); return out; };

/** The site's style. In the builder the sizes follow the drawing's own width, not the window's. */
export function styleOf(s: Site, o: { inside?: boolean; dark?: boolean } = {}): string {
  const all = elements(s);
  const at = (w: State) => all.map((e) => rule(e, w)).join('');
  const size = (px: number, css: string) => (css ? `@${o.inside ? 'container site' : 'media'} (max-width:${px}px){\n${css}}\n` : '');
  const root = o.inside ? '.site' : ':root', d = dark(s);
  return `${root}{${vars(s)}}\n${d ? (o.inside ? (o.dark ? `.site{${d}}\n` : '') : `@media (prefers-color-scheme:dark){:root{${d};color-scheme:dark}}\n`) : ''}${BASE}${at('base')}${at('hover')}${size(900, at('tablet'))}${size(600, `${SMALL}\n${at('phone')}`)}${o.inside ? '' : s.css}`;
}

export function pageBody(s: Site, page: Page, editing: boolean, still = editing): string {
  const up = page.path ? '../'.repeat(page.path.split('/').length) : '';
  const c: Ctx = { site: s, page, editing, still, up };
  const [h, b, f] = roots(s, page).map((l) => l.map((e) => draw(e, c)).join(''));
  const empty = editing && !b ? '<div class="empty big">Drop an element here</div>' : '';
  return `<header data-root="0">${h}</header><div class="page" id="content" data-root="1">${b}${empty}</div><footer data-root="2">${f}</footer>`;
}

const SCRIPT = `// What moves on the pages. Everything can still be read without it.
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const t = b.dataset.target || '';
  if (b.dataset.act === 'copy') { try { await navigator.clipboard.writeText(t); const was = b.textContent; b.textContent = '✓'; setTimeout(() => { b.textContent = was; }, 1200); } catch { prompt('Copy', t); } }
  if (b.dataset.act === 'top') scrollTo({ top: 0, behavior: 'smooth' });
  if (b.dataset.act === 'show') { const x = [...document.querySelectorAll('[data-name]')].find((n) => n.dataset.name === t); if (x) { x.hidden = !x.hidden; b.setAttribute('aria-expanded', String(!x.hidden)); } }
  if (b.dataset.act === 'menu') b.setAttribute('aria-expanded', String(b.closest('.nav').classList.toggle('open')));
  if (b.dataset.act === 'popup') b.nextElementSibling.showModal();
  if (b.dataset.act === 'slide') { const s = b.closest('.el').querySelector('.slides'); s.scrollBy({ left: Number(t) * s.clientWidth, behavior: 'smooth' }); }
});
for (const box of document.querySelectorAll('.tabs')) {
  const tabs = [...box.querySelectorAll('[role=tab]')];
  const open = (t) => tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !on; });
  tabs.forEach((t, i) => { t.onclick = () => open(t); t.onkeydown = (e) => { const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (step) { const n = tabs[(i + step + tabs.length) % tabs.length]; open(n); n.focus(); } }; });
}
for (const p of document.querySelectorAll('.countdown')) {
  const end = new Date(p.dataset.to).getTime();
  const tick = () => { const s = Math.floor((end - Date.now()) / 1000); if (!(s > 0)) { p.textContent = p.dataset.done; clearInterval(timer); return; } const two = (n) => String(n).padStart(2, '0'); p.textContent = Math.floor(s / 86400) + ' d ' + two(Math.floor(s / 3600) % 24) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60); };
  const timer = setInterval(tick, 1000); tick();
}
for (const i of document.querySelectorAll('[data-find]')) {
  const list = [...document.querySelectorAll({ card: '.k-card', li: '.page li', tr: 'tbody tr', details: '.acc details' }[i.dataset.find] || '.k-card')];
  i.oninput = () => { const w = i.value.trim().toLowerCase(); for (const x of list) x.hidden = !!w && !x.textContent.toLowerCase().includes(w); };
}
for (const f of document.querySelectorAll('.form:not(.signin)')) f.onsubmit = async (e) => {
  e.preventDefault(); const say = f.querySelector('[role=status]'), b = f.querySelector('.btn'); b.disabled = true;
  try { const r = await fetch(f.action, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(new FormData(f)) }); if (!r.ok) throw new Error(r.status === 429 ? 'Too many at once. Try again in a minute.' : 'It could not be sent.'); f.reset(); say.textContent = f.dataset.thanks; } catch (x) { say.textContent = x.message === 'Failed to fetch' ? 'It could not be sent.' : x.message; } finally { b.disabled = false; }
};
for (const f of document.querySelectorAll('.signin')) { const q = new URLSearchParams(location.search); f.elements.to.value = q.get('to') || f.elements.to.value; if (q.has('wrong')) f.querySelector('[role=status]').textContent = q.get('wrong') === 'often' ? 'Too many at once. Try again in a minute.' : f.dataset.wrong; }
for (const f of document.querySelectorAll('.ask')) f.onsubmit = async (e) => {
  e.preventDefault(); const box = f.querySelector('textarea'), said = f.querySelector('.said'), b = f.querySelector('.btn');
  const add = (t, who) => { const p = document.createElement('p'); p.className = who; p.textContent = t; said.append(p); said.scrollTop = said.scrollHeight; return p; };
  const words = box.value.trim(); if (!words) return; const before = (f.talk = f.talk || []); add(words, 'you'); box.value = ''; b.disabled = true; const out = add('…', 'it');
  try { const r = await fetch(f.dataset.ask, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ talk: [...before, { role: 'user', content: words }].slice(-12) }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); out.textContent = j.answer; before.push({ role: 'user', content: words }, { role: 'assistant', content: j.answer }); } catch (x) { out.textContent = x.message || 'No answer came.'; } finally { b.disabled = false; }
};
`;
const SERVER = `// Serves the pages, keeps what is sent through forms in /data, and passes questions to a model.
// It needs nothing but Node.
import { createServer } from 'node:http';
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const root = resolve('site'), data = resolve(process.env.DATA_DIR || 'data');
const { forms, asks, closed = [], login = '', inside = [] } = JSON.parse(await readFile('server.json', 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };
const gate = closed.length || login ? await import('./people.mjs') : null;
const seen = new Map();
/** Behind a load balancer the last address it wrote down is the visitor's. Anywhere else that line could be made up. */
const from = (req) => (process.env.BEHIND === '1' && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
/** Ten posts a minute from one address. */
const often = (ip) => { const now = Date.now(); if (seen.size > 10000) seen.clear(); const l = (seen.get(ip) || []).filter((t) => now - t < 60000); l.push(now); seen.set(ip, l); return l.length > 10; };
const body = (req) => new Promise((ok, no) => { let s = '', n = 0; req.on('data', (c) => { n += c.length; if (n > 100000) { no(new Error('large')); req.destroy(); } else s += c; }); req.on('end', () => ok(s)); req.on('error', no); });
const answer = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)); };

createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'strict-origin-when-cross-origin'); res.setHeader('x-frame-options', 'SAMEORIGIN');
  try {
    const url = new URL(req.url, 'http://site'), path = decodeURIComponent(url.pathname);
    if (path === '/healthz') { res.end('ok'); return; }
    if (req.method === 'POST') {
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) { answer(res, 403, { error: 'Not from this site.' }); return; }
      const here = /(?:^|\\/)sign-(in|out)$/.exec(path)?.[1];
      if (gate && here) {
        const got = new URLSearchParams(await body(req)), asked = got.get('to') || '/', to = /^\\/(?![\\/\\\\])[^\\r\\n]*$/.test(asked) ? asked : '/';
        if (here === 'out') { gate.leave(req); res.writeHead(303, { location: '/', 'set-cookie': gate.cookie(req, '') }).end(); return; }
        const much = often('in ' + from(req)), id = much ? '' : await gate.enter(got.get('name') || '', got.get('password') || '');
        if (id) res.writeHead(303, { location: to, 'set-cookie': gate.cookie(req, id) }).end();
        else res.writeHead(303, { location: '/' + login + (login ? '/' : '') + '?wrong=' + (much ? 'often' : '1') + '&to=' + encodeURIComponent(to) }).end();
        return;
      }
      if (often(from(req))) { answer(res, 429, { error: 'Too many at once. Try again in a minute.' }); return; }
      const form = /(?:^|\\/)send\\/([^/]+)$/.exec(path)?.[1], ask = /(?:^|\\/)ask\\/([\\w-]+)$/.exec(path)?.[1];
      if (gate && inside.includes(form || ask) && !(await gate.visitor(req))) { answer(res, 401, { error: 'Sign in first.' }); return; }
      if (form && Object.hasOwn(forms, form)) {
        const got = new URLSearchParams(await body(req)), values = {};
        for (const k of forms[form]) { const v = got.getAll(k); if (v.length) values[k] = v.join(', ').slice(0, 20000); }
        // The hidden box is filled in only by programs.
        if (got.get('website')) { /* nothing is kept */ }
        else if (process.env.ANSWERS === 'log') console.log(JSON.stringify({ kind: 'answer', at: new Date().toISOString(), form, values }));
        else { await mkdir(data, { recursive: true }); await appendFile(join(data, 'answers.jsonl'), JSON.stringify({ at: new Date().toISOString(), form, values }) + '\\n'); }
        if ((req.headers.accept || '').includes('json')) answer(res, 200, { ok: true });
        else { res.writeHead(303, { location: './' }); res.end(); }
        return;
      }
      if (ask && Object.hasOwn(asks, ask)) {
        if (!process.env.HF_TOKEN) { answer(res, 503, { error: 'No model is connected yet.' }); return; }
        const talk = JSON.parse(await body(req)).talk;
        if (!Array.isArray(talk) || !talk.length || talk.length > 12 || talk.some((m) => !['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || m.content.length > 8000)) { answer(res, 400, { error: 'That question could not be read.' }); return; }
        const r = await fetch((process.env.HF_ROUTER || 'https://router.huggingface.co') + '/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { authorization: 'Bearer ' + process.env.HF_TOKEN, 'content-type': 'application/json' }, body: JSON.stringify({ model: asks[ask].model, max_tokens: 700, messages: [...(asks[ask].rule ? [{ role: 'system', content: asks[ask].rule }] : []), ...talk.map(({ role, content }) => ({ role, content }))] }) });
        const words = r.ok ? (await r.json()).choices?.[0]?.message?.content : '';
        if (!words) { console.error('The model answered', r.status); answer(res, 502, { error: 'The model did not answer. Try again later.' }); return; }
        answer(res, 200, { answer: words }); return;
      }
      answer(res, 404, { error: 'Not here.' }); return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let file = resolve(root, '.' + path), found;
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(404).end(); return; }
    found = await stat(file).catch(() => null);
    if (found?.isDirectory()) { if (!path.endsWith('/')) { res.writeHead(301, { location: path.split('/').pop() + '/' }).end(); return; } file = join(file, 'index.html'); found = await stat(file).catch(() => null); }
    // Asked of the file that would be sent, so no way of writing the address gets around it.
    const part = file.slice(root.length + 1).replaceAll(sep, '/').toLowerCase(), shut = gate && closed.some((c) => part === (c ? c + '/' : '') + 'index.html' || (c && part.startsWith(c + '/')));
    if (shut && !(await gate.visitor(req))) { res.writeHead(303, { location: '/' + login + (login ? '/' : '') + '?to=' + encodeURIComponent(url.pathname), 'cache-control': 'no-store' }).end(); return; }
    let status = 200;
    if (!found) { status = 404; file = join(root, '404.html'); }
    res.writeHead(status, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : shut ? 'no-store' : 'no-cache' });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch { if (!res.headersSent) answer(res, 400, { error: 'That could not be read.' }); else res.destroy(); }
}).listen(Number(process.env.PORT) || 8080, () => console.log('Ready on port ' + (Number(process.env.PORT) || 8080)));
process.on('SIGTERM', () => process.exit(0));
`;

export const slug = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'site';
/** Names of the answers a form asks for. */
const asked = (e: El): string[] => { const out: string[] = []; every(e.kids ?? [], (k) => { if (['input', 'textarea', 'choice', 'tick', 'range'].includes(k.kind)) out.push(k.set.name || k.set.label); }); return [...new Set(out)]; };

/** What stands in the way of a good site, in plain words. */
export function checks(s: Site): { id: string; en: string; yue: string }[] {
  const out: { id: string; en: string; yue: string }[] = [], all = elements(s);
  for (const e of all) {
    if (e.kind === 'image' && e.set.src && !e.set.alt) out.push({ id: e.id, en: 'A picture has no words for people who cannot see it.', yue: '有張圖冇寫低係咩，睇唔到嘅人唔會知。' });
    if (e.kind === 'image' && !e.set.src) out.push({ id: e.id, en: 'A picture has not been chosen yet.', yue: '有個圖片位仲未揀圖。' });
    if ((e.kind === 'button' && e.set.act === 'go' || e.kind === 'link') && (!e.set.link || e.set.link === '#')) out.push({ id: e.id, en: `“${e.set.text}” does not go anywhere yet.`, yue: `「${e.set.text}」仲未有地方去。` });
    if (e.set.link?.startsWith('page:') && linkTo(e.set.link, { site: s, page: s.pages[0], editing: false, up: '' }) === '#') out.push({ id: e.id, en: `“${e.set.text}” goes to a page that is gone.`, yue: `「${e.set.text}」去嗰頁已經冇咗。` });
    if (e.kind === 'button' && e.set.act === 'show' && !all.some((x) => x.name === e.set.target)) out.push({ id: e.id, en: `“${e.set.text}” shows an element that is not here.`, yue: `「${e.set.text}」要顯示嗰樣嘢唔喺度。` });
    if (e.kind === 'repeat' && !s.data[e.set.data]) out.push({ id: e.id, en: 'A repeated element has no list of data.', yue: '有個重複嘅元素未揀資料。' });
  }
  const forms = all.filter((e) => e.kind === 'form').map((e) => e.set.name || 'form');
  if (new Set(forms).size < forms.length) out.push({ id: all.find((e) => e.kind === 'form')!.id, en: 'Two forms have the same name, so their answers would be mixed.', yue: '有兩份表格同名，啲答案會撈埋。' });
  for (const p of s.pages) { let n = 0; every([...s.header, ...p.body, ...s.footer], (e) => { if (e.kind === 'heading' && e.set.level === '1') n++; }); if (n !== 1) out.push({ id: p.body[0]?.id ?? '', en: `The page ${p.name} has ${n} level 1 headings. One is best.`, yue: `${p.name} 呢頁有 ${n} 個 1 級標題，一個就最好。` }); }
  return out;
}

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'video/mp4': 'mp4', 'video/webm': 'webm' };
function assets(s: Site, files: Record<string, Uint8Array | string>): Site {
  const names = new Map<string, string>();
  const text = JSON.stringify(s).replace(/data:([a-z]+\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)/g, (whole, type: string, body: string) => {
    if (!EXT[type]) return whole;
    let n = names.get(whole);
    if (!n) { let h = 5381; for (let i = 0; i < body.length; i++) h = ((h * 33) ^ body.charCodeAt(i)) >>> 0; n = `${h.toString(36)}-${body.length.toString(36)}.${EXT[type]}`; names.set(whole, n); files[`site/assets/${n}`] = b64(body); }
    return `asset-file:${n}`;
  });
  return JSON.parse(text) as Site;
}

export function buildSite(input: Site): Record<string, Uint8Array | string> {
  const files: Record<string, Uint8Array | string> = {};
  const s = assets(input, files), name = slug(s.name), all = elements(s);
  const head = (p: Page, up: string) => `<!doctype html>\n<html lang="${esc(s.look.lang || 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(p.title || (p.path ? `${p.name} | ${s.name}` : s.name))}</title>\n${p.about ? `<meta name="description" content="${esc(p.about)}">\n` : ''}<link rel="stylesheet" href="${up}site.css">\n<script src="${up}site.js" defer></script>\n</head>\n`;
  for (const p of s.pages) {
    const up = p.path ? '../'.repeat(p.path.split('/').length) : '';
    files[`site/${p.path ? `${p.path}/` : ''}index.html`] = `${head(p, up)}<body class="site">\n${pageBody(s, p, false).replace(/(<\/?(?:header|footer|section|main|article|aside)[^>]*>)/g, '$1\n').replaceAll('asset-file:', `${up}assets/`)}\n</body>\n</html>\n`;
  }
  // Closed pages need a page to sign in on. One is made when no open page has the element for it.
  const shut = s.pages.filter((p) => p.closed), signs = s.pages.find((p) => !p.closed && elements({ ...s, header: [], footer: [], pages: [p] }).some((e) => e.kind === 'signin'));
  const login = signs?.path ?? 'sign-in', gate = shut.length > 0 || !!signs || all.some((e) => e.kind === 'signin');
  if (shut.length && !signs) { const p: Page = { id: 'sign-in', name: 'Sign in', path: 'sign-in', title: '', about: '', body: [make('section', {}, [make('heading', { text: 'Sign in', level: '1' }), make('signin')])] }; const plain = { ...s, header: [], footer: [], pages: [p] }; files['site/sign-in/index.html'] = `${head(p, '../')}<body class="site">\n${pageBody(plain, p, false)}\n</body>\n</html>\n`; }
  const open = new Set(elements({ ...s, pages: s.pages.filter((p) => !p.closed) }).map((e) => (e.kind === 'form' ? e.set.name || 'form' : e.id)));
  const inside = elements({ ...s, header: [], footer: [], pages: shut }).filter((e) => e.kind === 'form' || e.kind === 'chat').map((e) => (e.kind === 'form' ? e.set.name || 'form' : e.id)).filter((n) => !open.has(n));
  files['site/404.html'] ??= `${head({ id: '', name: 'Not found', path: '', title: 'Not found', about: '', body: [] }, '/')}<body class="site"><section class="k-section" style="padding-block:96px"><div class="in"><h1>That page is not here</h1><p><a href="/">Go to the first page</a></p></div></section></body>\n</html>\n`;
  files['site/site.css'] = styleOf(s);
  files['site/site.js'] = SCRIPT;
  files['server.mjs'] = SERVER;
  files['server.json'] = `${JSON.stringify({ forms: Object.fromEntries(all.filter((e) => e.kind === 'form').map((e) => [e.set.name || 'form', asked(e)])), asks: Object.fromEntries(all.filter((e) => e.kind === 'chat').map((e) => [e.id, { model: e.set.model, rule: e.set.rule }])), ...(gate ? { closed: shut.map((p) => p.path), login, inside } : {}) }, null, 2)}\n`;
  if (gate) files['people.mjs'] = PEOPLE;
  files['package.json'] = `${JSON.stringify({ name, version: '1.0.0', private: true, type: 'module', scripts: { start: 'node server.mjs' }, engines: { node: '>=22' } }, null, 2)}\n`;
  files.Dockerfile = `FROM node:22-alpine\nWORKDIR /app\nCOPY package.json server.mjs server.json${gate ? ' people.mjs' : ''} ./\nCOPY site ./site\nRUN mkdir /data && chown node:node /data\nENV DATA_DIR=/data PORT=8080\nVOLUME /data\nUSER node\nEXPOSE 8080\nHEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1\nCMD ["node", "server.mjs"]\n`;
  files['compose.yaml'] = `services:\n  site:\n    build: .\n    image: ${name}\n    restart: unless-stopped\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: ["no-new-privileges:true"]\n    ports:\n      - "\${SITE_PORT:-8080}:8080"\n    environment:\n      HF_TOKEN: \${HF_TOKEN:-}\n    volumes:\n      - answers:/data\nvolumes:\n  answers:\n`;
  files['.dockerignore'] = 'project.site.json\nREADME.md\ncompose.yaml\ndata\n.git\n.env\n';
  files['.gitignore'] = 'data/\n.env\nnode_modules/\n';
  files['README.md'] = `# ${s.name}\n\nMade with the web app builder of Material Storage. Open \`project.site.json\` there to change it.\n\n- Run it with Docker: \`docker compose up -d --build\`, then open http://localhost:8080\n- Run it with Node 22 or newer: \`npm start\`\n- The \`site\` folder alone also works on any host for plain pages. Forms${all.some((e) => e.kind === 'chat') ? ' and questions to a model' : ''} need the server.\n${all.some((e) => e.kind === 'form') ? '- What people send is kept in the volume `answers`, one line for each, in `/data/answers.jsonl`.\n' : ''}${all.some((e) => e.kind === 'chat') ? '- Questions to a model need a Hugging Face token in the `HF_TOKEN` setting. Everyone who can open the site uses it.\n' : ''}`;
  files['project.site.json'] = `${JSON.stringify(input, null, 1)}\n`;
  return files;
}
