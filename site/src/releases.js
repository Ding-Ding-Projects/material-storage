// Turns the answer of GitHub about releases into one entry for each version, newest first. Until there
// is a release the list is empty and the page says that the downloads are coming.
const HOME = 'https://github.com/Ding-Ding-Projects/material-storage/releases/download/';
// One release holds every app, so a file is taken by its whole name only. A digit follows "Material-Storage-"
// in the app's files; the drive's begin with "Material-Storage-Drive-", so no rule here takes one of them.
const app = (end) => new RegExp(`^Material-Storage-\\d+\\.\\d+\\.\\d+-${end}$`);
const KINDS = [['sumsLinux', /^SHA256SUMS-linux\.txt$/], ['sumsPhone', /^SHA256SUMS-phone\.txt$/], ['sumsWin', /^SHA256SUMS\.txt$/], ['online', app('Online-Installer\\.exe')], ['portable', app('portable\\.exe')], ['setup', app('Setup\\.exe')], ['deb', app('linux-\\w+\\.deb')], ['appimage', app('linux-\\w+\\.AppImage')], ['tar', app('linux-\\w+-portable\\.tar\\.gz')], ['apk', app('android\\.apk')], ['ios', app('ios-unsigned\\.ipa')]];
export function pick(list) {
  const by = new Map();
  for (const r of Array.isArray(list) ? list : []) {
    const m = /(\d+\.\d+\.\d+)/.exec(r?.tag_name || ''); if (!m || r.draft || r.prerelease || /^drive-v/.test(r.tag_name)) continue; // Releases with the drive alone, from before one release held every app.
    const e = by.get(m[1]) || { v: m[1], date: r.published_at, files: {}, note: '' };
    if (r.published_at > e.date) e.date = r.published_at;
    if (!e.note && typeof r.name === 'string') e.note = r.name.slice(0, 120);
    for (const a of r.assets || []) { const k = KINDS.find(([, re]) => re.test(a.name)); if (k && !e.files[k[0]] && String(a.browser_download_url).startsWith(HOME)) e.files[k[0]] = { name: a.name, size: a.size, url: a.browser_download_url, v: m[1], date: r.published_at }; }
    by.set(m[1], e);
  }
  const num = (v) => v.split('.').reduce((n, x) => n * 1e4 + +x, 0);
  return [...by.values()].filter((e) => Object.keys(e.files).some((k) => !k.startsWith('sums'))).sort((a, b) => num(b.v) - num(a.v));
}
/** Older releases held one system each, and the phones counted their versions by themselves. So "newest" is asked for each file. */
export function newest(list) { const files = {}; for (const r of list) for (const [k, f] of Object.entries(r.files)) files[k] ??= f; return { v: '', files }; }
export const NEW = '';
