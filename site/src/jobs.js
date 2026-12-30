// What the page is doing: every wait goes through here, and the 🐤 tab shows it.
const KEEP = 30, watchers = new Set(); let id = 0;
export const jobs = [], log = [], bad = [];
export const watch = (f) => watchers.add(f);
const tell = () => { for (const f of watchers) f(); };
/** Runs work and keeps an account of it. The error goes on to the caller. */
export async function job(name, work) {
  const j = { id: ++id, name, from: Date.now() }; jobs.push(j); tell();
  const end = (ok) => { jobs.splice(jobs.indexOf(j), 1); const e = { ...j, to: Date.now(), ok }; log.unshift(e); log.length = Math.min(log.length, KEEP); if (!ok) { bad.unshift(e); bad.length = Math.min(bad.length, 10); } tell(); };
  try { const x = await work(); end(true); return x; } catch (e) { end(false); throw e; }
}
export const note = (name, text) => { log.unshift({ id: ++id, name, text, from: Date.now(), to: Date.now(), ok: true, said: true }); log.length = Math.min(log.length, KEEP); tell(); };
export const clear = () => { log.length = 0; bad.length = 0; tell(); };
