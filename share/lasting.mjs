// The page of a person's lasting links. It looks up where the share runs now, opens that note with the key after the "#",
// and goes there. When nobody shares anything it says so and looks again. The key never leaves this page: what it asks
// GitHub for is only the name of the link, and the next page gets the key of the share after a "#" again.
import { BRANCH, isLinkName, openNote, openSeen, TUNNEL, whereTo } from '../core/src/lasting.js';
import { steamer } from './food.mjs';

/* global TUNNELS, API, RAW */
const box = document.getElementById('app'), [owner, repo] = document.body.dataset.at.split('/'), name = decodeURIComponent(location.pathname.replace(/\/(index\.html)?$/, '').split('/').pop() ?? ''), key = location.hash.slice(1);
const keep = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* a private window */ } } }, yue = /^(yue|zh-(hk|mo)|zh-hant-(hk|mo))/i.test(keep.get('fk-lang')?.replace(/"/g, '') ?? navigator.language), t = (a, b) => (yue ? b : a);
document.documentElement.lang = yue ? 'zh-HK' : 'en'; document.documentElement.classList.toggle('plain', keep.get('fk-plain') === 'true');
const SIGN = '<svg viewBox="0 0 220 132" aria-hidden="true"><path d="M110 12 60 52M110 12l50 40" stroke="currentColor" stroke-width="4" stroke-linecap="round"></path><circle cx="110" cy="12" r="6" fill="currentColor"></circle><rect x="28" y="50" width="164" height="78" rx="22" fill="var(--pc)"></rect><g transform="translate(76 60)"><path d="M6 22h56v12H6z" fill="#e8b569"></path><path d="M4 34h60v12H4z" fill="#c98a3f"></path><path d="M12 22c4-12 40-12 44 0z" fill="#d79c4d"></path><path d="M24 30q4 4 8 0M38 30q4 4 8 0" stroke="#5a3a12" stroke-width="2.5" fill="none" stroke-linecap="round"></path></g></svg>';
const safe = t('This page never sends the key in your link anywhere. The files come straight from whoever shares them.', '呢個頁面唔會將你條連結入面嘅鎖匙送去任何地方。啲檔案直接由分享嘅人嗰度嚟。');
function show(art, head, line, { again = false, busy = false } = {}) {
  box.innerHTML = `<section><div class="art ${busy ? 'busy' : ''}">${art}</div><h1 tabindex="-1"></h1><p></p>${busy ? '<div class="bar" role="progressbar"><i></i></div>' : ''}<div class="g"></div><small></small></section>`; const q = (s) => box.querySelector(s); q('h1').textContent = head; q('p').textContent = line; q('small').textContent = safe; if (busy) q('.bar').setAttribute('aria-label', head);
  const add = (text, kind, go) => { const b = document.createElement('button'); b.className = kind; b.textContent = text; b.onclick = go; q('.g').append(b); }; if (again) add(t('Look again', '再睇下'), 'p', () => { tries = 0; void go(true); });
  add(document.documentElement.classList.contains('plain') ? t('Nice look', '靚樣') : t('Plain look', '簡單樣'), 'x', () => { const on = document.documentElement.classList.toggle('plain'); keep.set('fk-plain', String(on)); show(art, head, line, { again, busy }); }); document.title = head;
}
const get = async (url, o) => { const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(12_000), ...o }); return r.ok ? r.text() : r.status === 404 ? null : Promise.reject(new Error(String(r.status))); };
/** The newest word. GitHub's own door is quicker with news, and the other one still answers when that one has had enough questions. */
async function read(o, r, branch) {
  const l = await Promise.allSettled([get(`${API}/repos/${o}/${r}/contents/${name}.txt?ref=${branch}`, { headers: { accept: 'application/vnd.github.raw+json' } }), get(`${RAW}/${o}/${r}/${branch}/${name}.txt`)]); if (l.every((x) => x.status === 'rejected')) throw new Error('away'); return l.map((x) => x.value).filter(Boolean);
}
const newest = async (l, open) => (await Promise.allSettled(l.map(open))).flatMap((x) => (x.status === 'fulfilled' ? [x.value] : [])).sort((a, b) => b.at - a.at)[0];
const may = (to) => TUNNEL.test(to) || (TUNNELS && new RegExp(TUNNELS).test(to));
let tries = 0, timer, turn = 0; const later = (s) => { clearTimeout(timer); timer = setTimeout(() => void go(false), s * 1000); };
async function go(fresh) {
  const mine = ++turn; clearTimeout(timer); if (fresh) show(steamer, t('On the way to the shop', '行緊去舖頭'), t('The newest address is looked up.', '搵緊最新嘅地址。'), { busy: true });
  try {
    const l = await read(owner, repo, BRANCH), note = await newest(l, (s) => openNote(key, name, s)); if (mine !== turn) return; if (l.length && !note) { show(SIGN, t('This link is not whole', '條連結唔完整'), t('A part at the end is missing. Copy the whole link and open it again.', '尾段唔見咗。複製成條連結再打開。')); return; }
    const w = note?.open && note.watch, seen = w && await read(w.owner, w.repo, w.branch).then((x) => newest(x, (s) => openSeen(w, name, s))).catch(() => undefined), at = whereTo(note, seen);
    if (!at.closed && !may(at.to)) at.closed = true; if (mine !== turn) return;
    if (!at.closed) { const r = await fetch(`${at.to}/api/open`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10_000) }).catch(() => null); if (mine !== turn) return; if (r?.ok) { location.replace(`${at.to}/${at.key}`); return; } if (r?.status === 410) at.closed = true; }
    if (at.closed) show(SIGN, t('The shop is closed', '舖頭關咗門'), t('Nothing is shared with this link right now. When it opens again, the same link works.', '呢條連結而家冇分享緊嘢。再開門嗰陣，同一條連結就用得。'), { again: true });
    else show(SIGN, t('Nobody answers at the shop', '舖頭冇人應門'), t('It may be moving to a new address, or the computer there is off. This page looks again by itself.', '可能搬緊去新地址，或者嗰部電腦熄咗。呢個頁面會自己再睇。'), { again: true });
  } catch { if (mine === turn) show(SIGN, t('The address could not be looked up', '搵唔到個地址'), t('Check the connection. This page looks again by itself.', '睇下個網絡。呢個頁面會自己再睇。'), { again: true }); }
  later(Math.min(600, 15 * 2 ** tries++)); // GitHub answers a visitor sixty times an hour
}
addEventListener('hashchange', () => location.reload());
if (!/^[\w-]{43}$/.test(key) || !isLinkName(name)) show(steamer, t('This page holds someone’s links', '呢版係某人啲連結'), t('Open the whole link that you got. Its last part says which shop to go to.', '打開你收到嘅成條連結，尾段先知去邊間舖頭。')); else void go(true);
