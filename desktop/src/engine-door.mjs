// The way from the main process to the helper process. It starts the helper, seals what the helper wants
// to remember with the operating system, and starts it again if it ever stops by itself.
import { app, utilityProcess } from 'electron';
import { tmpdir } from 'node:os';
import { hostname } from 'node:os';
import { join } from 'node:path';

export function createEngine({ file, dir, safeStorage, need, show, news, proxy }) {
  const waiting = new Map(), kept = new Map(); let n = 0, child, closed = false, falls = 0, starting;
  // Without a key ring the sign-in lasts until the app closes, and nothing readable is written.
  const seal = (t) => { if (safeStorage.isEncryptionAvailable()) return safeStorage.encryptString(t).toString('base64'); const id = `kept-${kept.size}-${Date.now()}`; kept.set(id, t); return id; };
  const open = (t) => { if (String(t).startsWith('kept-')) { const v = kept.get(t); if (!v) throw new Error('This computer has no key ring, so please sign in again.'); return v; } return safeStorage.decryptString(Buffer.from(String(t), 'base64')); };
  const DO = { seal, open, need, show };
  async function begin() {
    const route = /(?:PROXY|HTTPS) ([\w.-]+:\d+)/.exec((await proxy?.().catch(() => '')) ?? '')?.[1];
    const c = utilityProcess.fork(file, [], { serviceName: 'Material Storage files', env: { ...process.env, ...(route && !process.env.HTTPS_PROXY ? { HTTPS_PROXY: `http://${route}`, HTTP_PROXY: `http://${route}`, NO_PROXY: 'localhost,127.0.0.1,::1' } : {}), NODE_USE_ENV_PROXY: '1', MS_ENGINE: JSON.stringify({ dir: join(dir, 'storage'), name: hostname(), temp: join(tmpdir(), `material-storage-${process.pid}`), programs: join(process.resourcesPath ?? '', 'radicle'), vpnDir: app.isPackaged ? join(process.resourcesPath, 'vpn') : join(import.meta.dirname, '..', 'app-vpn') }) } });
    c.on('message', async (m) => {
      if (m.news) { news(m.news, m.value); return; }
      if (m.ask) { let value, error; try { value = await DO[m.ask](m.value); } catch (e) { error = e.message; } c.postMessage({ answer: m.id, value, error }); return; }
      const w = waiting.get(m.id); waiting.delete(m.id); w?.(m.failed ? { failed: m.failed } : { value: m.value });
    });
    c.on('exit', () => { if (child === c) child = undefined; for (const w of waiting.values()) w({ failed: { message: 'The part of the app that keeps the files stopped. It starts again by itself.', again: true } }); waiting.clear(); if (!closed && ++falls < 5) setTimeout(() => { void up(); }, 500 * falls); });
    child = c; return c;
  }
  const up = () => (child ? Promise.resolve(child) : (starting ??= begin().finally(() => { starting = undefined; })));
  void up();
  const call = async (op, o) => { const c = await up(); return new Promise((ok) => { waiting.set(++n, ok); c.postMessage({ id: n, op, o }); }); };
  return { call, async close() { if (closed) return; closed = true; if (!child) return; await call('close'); child?.kill(); } };
}
