import { DEFAULTS, siteOf } from './link.js';

const yue = /^(zh-hk|zh-mo|yue)/i.test(navigator.language), t = (en, zh) => (yue ? zh : en), $ = (id) => document.getElementById(id); if (yue) document.documentElement.lang = 'zh-HK';
const set = { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) }, [tab] = await chrome.tabs.query({ active: true, currentWindow: true }), site = siteOf(tab?.url ?? '').replace(/^www\./, '');
const save = (more) => { Object.assign(set, more); void chrome.storage.local.set(more); draw(); };
$('about').textContent = t('The app asks before anything starts, and locks the file while it arrives.', '程式會問過你先開始，檔案一路嚟一路上鎖。'); $('take').textContent = t('Send downloads to the app', '將下載交俾程式'); $('larger').textContent = t('Only files larger than', '淨係大過呢個嘅檔案'); $('leave-word').textContent = t('Not from this site', '唔好拎呢個網站嘅'); $('host').textContent = site;
$('given-word').textContent = t('Sent to the app', '交咗俾程式'); $('given-why').textContent = t('A site that wants your sign-in only lets the browser have the file. You can give it back here.', '要登入嘅網站，淨係瀏覽器攞到個檔案。喺呢度可以交返俾佢。'); $('sends').textContent = t('Only the address, the name and the size go to the app. No cookie and no sign-in does.', '淨係網址、名同大細會交俾程式。cookie 同登入資料唔會。');
const SIZES = [[0, t('Any size', '全部')], [1e6, '1 MB'], [50e6, '50 MB'], [1e9, '1 GB']];
$('sizes').append(...SIZES.map(([n, label]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.n = n; b.onclick = () => save({ least: n }); return b; }));
$('capture').onchange = (e) => save({ capture: e.target.checked }); $('leave').onchange = (e) => save({ leave: e.target.checked ? [...new Set([...set.leave, site])] : set.leave.filter((s) => s !== site) });
function draw() {
  $('capture').checked = set.capture; $('more').hidden = !set.capture; $('site').hidden = !set.capture || !site; $('leave').checked = set.leave.includes(site); for (const b of $('sizes').children) b.setAttribute('aria-pressed', String(Number(b.dataset.n) === set.least)); $('given').hidden = !set.given.length;
  $('list').replaceChildren(...set.given.map((g) => { const li = document.createElement('li'), name = document.createElement('span'), b = document.createElement('button'); li.className = 'row'; name.textContent = g.name || siteOf(g.url); b.type = 'button'; b.textContent = t('Keep in the browser', '留返喺瀏覽器'); b.onclick = async () => { b.disabled = true; const r = await chrome.runtime.sendMessage({ keep: g.url }); if (r?.ok) save({ given: set.given.filter((x) => x !== g) }); else b.disabled = false; }; li.append(name, b); return li; }));
}
draw();
