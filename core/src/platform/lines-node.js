// Plain connections of a computer, for what locks itself, such as SSH: a line is `{ read, write, close }`.
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { createServer, connect } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
const AWAY = { ECONNREFUSED: 'Nothing answers at that address and port.', ENOTFOUND: 'That name leads nowhere.', EAI_AGAIN: 'That name cannot be looked up right now.', EHOSTUNREACH: 'That address cannot be reached from here.', ENETUNREACH: 'That address cannot be reached from here.', ETIMEDOUT: 'No answer came in time.', EACCES: 'This computer does not let the app do that.', EADDRINUSE: 'Something else on this device uses that port already.' };
const said = (e, code = 'ssh-away') => Object.assign(new Error(AWAY[e.code] ?? e.message), { code });
/** A socket of the computer as a line. It is only read as fast as somebody takes it. */
export function lineOf(s) {
  const got = []; let over = false, wake, size = 0; s.on('data', (b) => { got.push(b); if ((size += b.length) > 1 << 20) s.pause(); wake?.(); }); s.on('end', () => { over = true; wake?.(); }); s.on('error', () => {}); s.on('close', () => { over = true; wake?.(); });
  return {
    async read() { while (!got.length && !over) await new Promise((r) => { wake = r; }); if (!got.length) return null; const b = got.length === 1 ? got[0] : Buffer.concat(got); got.length = 0; size = 0; s.resume(); return new Uint8Array(b.buffer, b.byteOffset, b.length); },
    write: (b) => new Promise((ok, no) => { s.write(b, (e) => (e ? no(said(e)) : ok())); }), finish() { s.end(); }, close() { s.destroy(); },
  };
}
/** What PuTTY keeps on Windows, as Windows itself writes it down, and the key files it names. Nothing is changed. */
async function putty() {
  const dir = await mkdtemp(join(tmpdir(), 'ms-putty-')), file = join(dir, 'PuTTY.reg'), l = [];
  try {
    await new Promise((ok, no) => execFile('reg.exe', ['export', 'HKCU\\Software\\SimonTatham\\PuTTY\\Sessions', file, '/y'], { windowsHide: true, timeout: 10_000 }, (e) => (e ? no(e) : ok()))); const text = (await readFile(file)).toString('utf16le').replace(/^\uFEFF/, ''); l.push({ name: 'PuTTY.reg', text });
    for (const p of new Set([...text.matchAll(/^"PublicKeyFile"="(.+)"\s*$/gim)].map((m) => m[1].replace(/\\(.)/g, '$1')))) { const t = await stat(p).then((s) => (s.size < 1 << 20 ? readFile(p, 'utf8') : ''), () => ''); if (t) l.push({ name: p, text: t }); }
  } catch { /* PuTTY was never used here */ } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); } return l;
}
/** What the screen of this computer wants to hear before it shows a window: the word in the person's own file. */
async function wordOf(n, file) {
  const b = await readFile(file ?? process.env.XAUTHORITY ?? join(homedir(), '.Xauthority')).catch(() => null); if (!b) return undefined; let at = 0, found; const take = () => { const k = b.readUInt16BE(at), v = b.subarray(at + 2, at + 2 + k); at += 2 + k; return v; };
  try { while (at < b.length) { at += 2; take(); const which = take().toString(), name = take().toString(), word = new Uint8Array(take()); if (name === 'MIT-MAGIC-COOKIE-1' && (which === String(n) || (!which && !found))) { found = word; if (which) break; } } } catch { /* the file ends in the middle */ } return found;
}
export function linesNode({ display = process.env.DISPLAY ?? (process.platform === 'linux' ? '' : 'localhost:0'), displayFile, agentAt = process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : process.env.SSH_AUTH_SOCK } = {}) {
  const open = (o, wait = 15_000) => new Promise((ok, no) => { const s = connect(o); s.setNoDelay?.(true); s.setTimeout(wait, () => { s.destroy(); no(said({ code: 'ETIMEDOUT' })); }); s.once('error', (e) => no(said(e))); s.once('connect', () => { s.setTimeout(0); s.removeAllListeners('error'); ok(lineOf(s)); }); });
  return {
    dial: ({ host, port }) => open({ host, port }),
    /** The program of this computer that keeps the person's keys, when one is running. */
    agent: () => (agentAt ? open({ path: agentAt }, 3000).catch(() => null) : Promise.resolve(null)),
    /** The screen that X programs draw on, when one is running: `{ line, word }`. */
    async screen() { const m = /^(?:unix)?(.*?):(\d+)(?:\.\d+)?$/.exec(display); if (!m) return null; const n = Number(m[2]), far = m[1] && !m[1].startsWith('/') && m[1] !== 'unix'; const line = await open(far ? { host: m[1], port: 6000 + n } : { path: m[1].startsWith('/') ? `${m[1]}:${n}` : `/tmp/.X11-unix/X${n}` }, 3000).catch(() => null); return line && { line, word: await wordOf(n, displayFile) }; },
    /** What OpenSSH keeps for the person on this computer. Read only after they pressed for it. */
    async home(dir = join(homedir(), '.ssh')) { const l = process.platform === 'win32' ? await putty() : []; for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) if (e.isFile() && !/^authorized_keys|\.(bak|old|swp)$/.test(e.name)) { const p = join(dir, e.name), { size } = await stat(p); if (size < 4 << 20) l.push({ name: e.name, text: await readFile(p, 'utf8').catch(() => '') }); } return l; },
    async file(path) { const { size } = await stat(path); return { size, stream: () => createReadStream(path, { highWaterMark: 1 << 19 }) }; },
    /** A door of this device. Only programs on it can use it, unless the person opens it to the network. */
    listen: ({ host = '127.0.0.1', port = 0 }, came) => new Promise((ok, no) => { const open = new Set(), s = createServer((c) => { open.add(c); c.on('close', () => open.delete(c)); came(lineOf(c)); }); s.once('error', (e) => no(said(e, 'ssh-door'))); s.listen(port, host, () => ok({ port: s.address().port, close() { s.close(); for (const c of open) c.destroy(); } })); }),
  };
}
