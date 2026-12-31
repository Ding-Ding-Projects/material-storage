// What goes to the app, and what stays with the browser. Only an address, a name and a size are handed over. No
// cookie and no sign-in ever is, so what sits behind a sign-in stays with the browser.
export const DEFAULTS = { capture: false, least: 0, leave: [], given: [] };

/** The link the app answers, or nothing for what only the browser can fetch. */
export function linkFor(address, { name = '', size = 0 } = {}) {
  let u; try { u = new URL(address); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || address.length > 16_000) return null;
  const q = new URLSearchParams({ url: u.href }), short = String(name).split(/[/\\]/).pop().slice(0, 250); if (short) q.set('name', short); if (Number.isSafeInteger(size) && size > 0) q.set('size', String(size));
  return `material-storage://download?${q}`;
}
export const siteOf = (address) => { try { const u = new URL(address); return /^https?:$/.test(u.protocol) ? u.hostname : ''; } catch { return ''; } };
/** Whether a download that the browser begins goes to the app. */
export function takes(item, set, from = '') {
  if (!set.capture || item.state !== 'in_progress' || item.incognito || item.byExtensionId) return false;
  const size = item.totalBytes > 0 ? item.totalBytes : item.fileSize > 0 ? item.fileSize : 0; if (set.least && (!size || size < set.least)) return false;
  const sites = [siteOf(item.url), siteOf(item.finalUrl ?? ''), siteOf(item.referrer ?? ''), siteOf(from)].filter(Boolean); if (sites.some((s) => set.leave.some((l) => s === l || s.endsWith(`.${l}`)))) return false;
  return !!linkFor(item.finalUrl || item.url);
}
