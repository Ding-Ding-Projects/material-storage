// Turns the answer of GitHub about releases into one entry for each version, newest first. Until there
// is a release the list is empty and the page says that the downloads are coming.
const HOME = 'https://github.com/Ding-Ding-Projects/material-storage/releases/download/';
// The first rule that fits a file name decides what it is.
const KINDS = [['sumsLinux', /^SHA256SUMS-linux/i], ['sumsPhone', /^SHA256SUMS-phone/i], ['sumsWin', /^SHA256SUMS/i], ['online', /online.*\.exe$/i], ['portable', /portable.*\.exe$/i], ['setup', /\.exe$/i], ['deb', /\.deb$/i], ['appimage', /\.AppImage$/i], ['tar', /\.tar\.gz$/i], ['apk', /\.apk$/i], ['ios', /\.ipa$/i]];
export function pick(list) {
  const by = new Map();
  for (const r of Array.isArray(list) ? list : []) {
    const m = /(\d+\.\d+\.\d+)/.exec(r?.tag_name || ''); if (!m || r.draft || r.prerelease || /^drive-v/.test(r.tag_name)) continue; // The drive counts its versions by itself.
    const e = by.get(m[1]) || { v: m[1], date: r.published_at, files: {}, note: '' };
    if (r.published_at > e.date) e.date = r.published_at;
    if (!e.note && typeof r.name === 'string') e.note = r.name.slice(0, 120);
    for (const a of r.assets || []) { if (/Storage-Drive/i.test(a.name)) continue; const k = KINDS.find(([, re]) => re.test(a.name)); if (k && !e.files[k[0]] && String(a.browser_download_url).startsWith(HOME)) e.files[k[0]] = { name: a.name, size: a.size, url: a.browser_download_url, v: m[1], date: r.published_at }; }
    by.set(m[1], e);
  }
  const num = (v) => v.split('.').reduce((n, x) => n * 1e4 + +x, 0);
  return [...by.values()].filter((e) => Object.keys(e.files).some((k) => !k.startsWith('sums'))).sort((a, b) => num(b.v) - num(a.v));
}
/** Windows, Linux and the phones are published one after the other, and phones count their versions by themselves. So "newest" is asked for each file. */
export function newest(list) { const files = {}; for (const r of list) for (const [k, f] of Object.entries(r.files)) files[k] ??= f; return { v: '', files }; }
export const NEW = '';
