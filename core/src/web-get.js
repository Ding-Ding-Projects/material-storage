// A download from a website, read piece by piece and never put down in the open: what it is, and how it goes on
// after the connection broke. Nothing here is asked before the person pressed Start.
import { near } from './vpn.js';

const HOPS = 10;
const no = (message, code) => Object.assign(new Error(message), { code });
/** The address of a download, or why it cannot be one. */
export function webAddress(address) {
  let u; try { u = new URL(String(address)); } catch { throw no('That is not an address of a download.'); }
  if (!['http:', 'https:'].includes(u.protocol) || String(address).length > 16_000) throw no('That is not an address of a download.');
  if (u.username || u.password) throw no('This address holds a password, so it stays with the browser.');
  u.hash = ''; return u;
}
const last = (path) => { const s = path.split('/').filter(Boolean).at(-1) ?? ''; try { return decodeURIComponent(s); } catch { return s; } };
const TYPES = { 'text/html': 'html', 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'application/zip': 'zip', 'text/plain': 'txt', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3' };
/** What the site calls the file, made into a name that also works on Windows. */
export function webName(url, disposition = '', type = '') {
  const star = /filename\*\s*=\s*(?:utf-8|iso-8859-1)?'[^']*'([^;]+)/i.exec(disposition)?.[1], quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(disposition)?.[1]?.replace(/\\(["\\])/g, '$1'), bare = /filename\s*=\s*([^;"\s]+)/i.exec(disposition)?.[1];
  let n = ''; if (star) try { n = decodeURIComponent(star.trim()); } catch { /* the plain one then */ } n ||= quoted ?? bare ?? last(new URL(url).pathname);
  n = cleanName(n.split(/[/\\]/).at(-1)); if (!n) n = 'download'; const ext = TYPES[type.split(';')[0].trim().toLowerCase()]; return /\.[A-Za-z0-9]{1,8}$/.test(n) || !ext ? n : `${n}.${ext}`;
}
export function cleanName(name) {
  let n = String(name ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '').trim(); if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`;
  while (new TextEncoder().encode(n).length > 200) { const dot = n.lastIndexOf('.'), cut = dot > 0 && n.length - dot < 12 ? dot : n.length; n = [...n.slice(0, cut)].slice(0, -1).join('') + n.slice(cut); } return n;
}

/** Opens the download. Gives { size, name, type, url, again, read, close }; size is null when the site does not tell it. */
export async function openDownload({ url, fetch, signal, before = async () => {}, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), quiet = 60_000, tries = 10 }) {
  const first = webAddress(url); let pos = 0, size = null, tag = '', again = false, at = first.href, reader, stop, rest = new Uint8Array(0), shut = false, info;
  async function connect() {
    await before(signal, first.href); signal?.throwIfAborted(); stop = new AbortController(); const mine = stop, both = signal ? AbortSignal.any([signal, mine.signal]) : mine.signal; let to = first.href, r;
    const slow = setTimeout(() => mine.abort(no('The site did not answer in time.')), quiet);
    try {
      for (let i = 0; ; i++) {
        r = await fetch(to, { redirect: 'manual', signal: both, way: 'down', headers: { accept: '*/*', 'accept-encoding': 'identity', 'user-agent': 'Mozilla/5.0 (compatible; Material-Storage)', range: `bytes=${pos}-`, ...(pos && tag ? { 'if-range': tag } : {}) } });
        if (![301, 302, 303, 307, 308].includes(r.status)) break; await r.body?.cancel(); if (i >= HOPS) throw no('The site sends the download round in circles.', 'final');
        const next = webAddress(new URL(r.headers.get('location') ?? '', to)); if (near(next.href) && !near(to)) throw no('The site points to a device in your own network, so this was not followed.', 'final'); if (to.startsWith('https:') && next.protocol === 'http:') throw no('The site leads to an address that is not protected, so this was not followed.', 'final'); to = next.href;
      }
    } finally { clearTimeout(slow); }
    if ([401, 403, 407].includes(r.status)) { await r.body?.cancel(); throw no('The site wants you to be signed in, and that sign-in stays in your browser. Let the browser keep this one.', 'signin'); }
    if (r.status === 404 || r.status === 410) { await r.body?.cancel(); throw no('The file is not at that address any more.', 'final'); }
    if (r.status !== 200 && r.status !== 206 && !(r.status === 416 && pos === 0)) { await r.body?.cancel(); throw no(`The site answered ${r.status}.`, r.status === 429 || r.status >= 500 ? undefined : 'final'); }
    const h = r.headers, part = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(h.get('content-range') ?? ''), strong = h.get('etag'), coded = !!h.get('content-encoding') && h.get('content-encoding') !== 'identity';
    if (!info) {
      // An empty file has no first byte to ask for.
      if (r.status === 416) { await r.body?.cancel(); size = 0; again = false; info = { type: h.get('content-type') ?? '' }; reader = undefined; }
      else {
        const type = h.get('content-type') ?? '', disposition = h.get('content-disposition') ?? '', len = Number(h.get('content-length')); size = part && part[2] !== '*' ? Number(part[2]) : !coded && h.get('content-length') !== null && Number.isSafeInteger(len) && r.status === 200 ? len : null;
        again = r.status === 206 && size !== null && !coded; tag = strong && !strong.startsWith('W/') ? strong : h.get('last-modified') ?? ''; info = { type, disposition };
        if (/^text\/html/i.test(type) && !disposition && !/\.(x?html?|php|aspx?|jsp)$/i.test(first.pathname) && /\.[a-z0-9]{2,5}$/i.test(first.pathname)) { mine.abort(); throw no('The site sent a web page and not the file. It probably wants you to be signed in, which stays in your browser. Let the browser keep this one.', 'signin'); }
      }
    } else if (pos && (r.status !== 206 || Number(part?.[1]) !== pos || (part[2] !== '*' && Number(part[2]) !== size))) { mine.abort(); throw no('The file changed at the site while it was on its way. Start it again.', 'final'); }
    at = to; reader = r.status === 416 ? undefined : r.body?.getReader();
  }
  /** Goes on where it stopped, after a while that grows. */
  async function back(e) {
    if (signal?.aborted) throw signal.reason; if (shut || e?.code === 'final' || e?.code === 'signin') throw e; if (info && pos && !again) throw no('The connection ended, and this site cannot go on in the middle. Start it again.', 'broken');
    for (let i = 0; ; i++) { if (i >= tries) throw no('The site could not be reached for a while. Start it again later.', 'away'); await wait(Math.min(30_000, 1000 * 2 ** i)); try { await connect(); return; } catch (x) { if (signal?.aborted || x.code === 'final' || x.code === 'signin') throw x; } }
  }
  await connect().catch(back);
  async function more() {
    for (;;) {
      if (size !== null && pos >= size) return null;
      try {
        if (!reader) await connect(); let slow; const mine = stop, r = await Promise.race([reader.read(), new Promise((_, bad) => { slow = setTimeout(() => { mine.abort(); bad(no('The site went quiet.')); }, quiet); })]).finally(() => clearTimeout(slow));
        if (!r.done) { if (!r.value.length) continue; pos += r.value.length; if (size !== null && pos > size) throw no('The site sent more than it said. Start it again.', 'final'); return r.value; }
        if (size === null) { size = pos; return null; } throw no('It ended early.');
      } catch (e) { reader = undefined; await back(e); }
    }
  }
  return {
    get size() { return size; }, name: webName(at, info.disposition, info.type), type: info.type.split(';')[0], url: at, again,
    /** The bytes from a to b, in order from the start. Shorter only at the end. */
    async read(a, b) {
      const out = new Uint8Array(b - a); let n = 0;
      while (n < out.length) { if (!rest.length) { const x = await more(); if (!x) break; rest = x; } const take = Math.min(rest.length, out.length - n); out.set(rest.subarray(0, take), n); rest = rest.subarray(take); n += take; }
      return n === out.length ? out : out.subarray(0, n);
    },
    close() { shut = true; stop?.abort(); },
  };
}
