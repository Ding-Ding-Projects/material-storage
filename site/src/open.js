// Opens a shared link. The key stays in this page: only the address of the locked file is asked for.
const D = JSON.parse(document.getElementById('data').textContent), $ = (id) => document.getElementById(id), want = /^(yue|zh-(hk|mo)|zh-hant-(hk|mo))/i.test(navigator.language) ? 'yue' : 'en', t = D.t[want];
if (want === 'yue') { document.documentElement.lang = 'yue-Hant-HK'; document.title = t.title; $('o-name').textContent = t.title; $('o-say').textContent = t.lead; $('o-care').textContent = t.care; $('o-what').textContent = t.what; $('o-go').lastElementChild.textContent = t.go; $('o-save').lastElementChild.textContent = t.save; }
const card = $('card'), go = $('o-go'), save = $('o-save'), size = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB'); let url, busy = false;
const say = (is, text) => { card.dataset.is = is; $('o-say').textContent = text; };
// Only kinds that cannot run anything are shown. Everything else is saved first.
const LOOK = { img: /^image\/(png|jpeg|gif|webp|avif)$/, video: /^video\/(mp4|webm)$/, audio: /^audio\/(mpeg|mp4|wav|ogg|flac)$/ };
function reset() { if (url) URL.revokeObjectURL(url); url = null; $('o-look').replaceChildren(); $('o-look').hidden = save.hidden = true; go.hidden = false; $('o-care').hidden = false; $('o-name').textContent = t.title; go.lastElementChild.textContent = t.go; }
function start() { reset(); if (location.hash.length < 8) { go.hidden = true; $('o-care').hidden = true; say('ready', t.none); } else say('ready', t.lead); }
async function open() {
  if (busy) return; busy = true; go.setAttribute('aria-disabled', 'true'); say('wait', t.wait + '…'); let where = '';
  try {
    const S = await import('./core/share.js'); try { where = S.readLink(location.href).url; } catch { throw new Error('bad'); }
    const f = await S.openShare(location.href), kind = Object.keys(LOOK).find((k) => LOOK[k].test(f.type));
    url = URL.createObjectURL(new Blob([f.bytes], { type: kind ? f.type : 'application/octet-stream' })); $('o-name').textContent = f.name; save.href = url; save.download = f.name; save.lastElementChild.textContent = `${t.save}, ${size(f.size)}`; save.hidden = false; go.hidden = true; $('o-care').hidden = true;
    if (kind) { const e = document.createElement(kind); e.src = url; if (kind === 'img') e.alt = f.name; else e.controls = true; e.onerror = () => { $('o-look').hidden = true; }; $('o-look').replaceChildren(e); $('o-look').hidden = false; }
    say('open', t.got); save.focus({ preventScroll: true });
  } catch (e) { say('bad', e.message === 'bad' ? t.bad : e.status === 404 ? t.gone : e.code === 'damaged' ? t.wrong : /\/releases\/download\//.test(where) ? t.large : t.net); go.lastElementChild.textContent = t.again; }
  busy = false; go.removeAttribute('aria-disabled');
}
go.addEventListener('click', open); addEventListener('hashchange', start); start(); document.documentElement.dataset.ready = '1';
