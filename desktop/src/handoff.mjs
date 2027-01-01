// Downloads that a browser hands over. A link opens a small window that stays on top and asks: nothing is fetched
// and no site is asked before the person presses Start. When a download is there, a second small window says so.
import { join } from 'node:path';
import { giveMenus } from './menus.mjs';

export const SCHEME = 'material-storage';
/** What a link asks for, or null. A link can only name one address, a name and a size: never a folder or an action. */
export function parseLink(link) {
  let u; try { u = new URL(String(link)); } catch { return null; }
  if (u.protocol !== `${SCHEME}:` || u.hostname !== 'download' || String(link).length > 24_000) return null;
  const url = u.searchParams.get('url') ?? '', name = u.searchParams.get('name') ?? '', size = Number(u.searchParams.get('size'));
  let at; try { at = new URL(url); } catch { return null; } if (!['http:', 'https:'].includes(at.protocol) || at.username || at.password || url.length > 16_000 || name.length > 500 || /[\0-\x1f\x7f]/.test(name)) return null;
  return { url: at.href, name, size: Number.isSafeInteger(size) && size > 0 ? size : null };
}
export const linkIn = (argv) => argv.find((a) => a.startsWith(`${SCHEME}://`));
/** Opening these runs them, so the small window only shows where they are. */
export const runs = (name) => /\.(exe|msi|msix|appx|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|reg|jar|cpl|scf|inf|sh|bash|run|appimage|deb|rpm|desktop|py|rb|pl|dll|application|gadget|chm|iso|img|vhdx?)$/i.test(name);

const LOOK = ['--p', '--onp', '--sc', '--onsc', '--s0', '--s1', '--s2', '--s3', '--on', '--on2', '--ln2', '--md-sys-color-error'];
export function createHandoff({ BrowserWindow, ipcMain, screen, engine, here, page, go, said = {}, most = 8 }) {
  const windows = new Map(); // the page's id -> { win, ask } or { win, done }
  const own = (e) => windows.get(e.sender.id), call = async (op, o) => { const r = await engine().call(op, o); if (r.failed) throw Object.assign(new Error(r.failed.message), r.failed); return r.value; };
  /** The words, the light and the colors of the app's own window, when it is there. */
  const looks = () => page()?.webContents.executeJavaScript(`(() => { const e = document.documentElement, c = getComputedStyle(e); return { yue: /^(zh|yue)/.test(e.lang), look: e.dataset.look ?? '', dark: getComputedStyle(e).colorScheme.includes('dark'), colors: Object.fromEntries(${JSON.stringify(LOOK)}.map((n) => [n, c.getPropertyValue(n).trim()])) }; })()`).catch(() => undefined);
  function open(kind, more, size) {
    const win = new BrowserWindow({ ...size, show: false, frame: false, alwaysOnTop: true, maximizable: false, fullscreenable: false, resizable: true, title: kind === 'start' ? said.start ?? 'Start this download?' : said.done ?? 'The download is here', backgroundColor: '#f8f9fe', webPreferences: { preload: join(here, 'preload-handoff.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    const key = win.webContents.id; windows.set(key, { win, kind, ...more }); giveMenus(win); win.setAlwaysOnTop(true, 'floating');
    win.webContents.on('will-navigate', (e) => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // The question takes the keyboard, the news that something is there does not.
    win.once('ready-to-show', () => (kind === 'start' ? win.show() : win.showInactive())); win.once('closed', () => windows.delete(key));
    void win.loadURL('app://handoff/index.html'); return win;
  }
  const corner = (w, h) => { try { const a = screen.getPrimaryDisplay().workArea; return { x: a.x + a.width - w - 16, y: a.y + a.height - h - 16 }; } catch { return {}; } };

  ipcMain.handle('handoff:ask', async (e) => {
    const w = own(e); if (!w) return null; const look = await looks(); if (w.kind === 'done') return { kind: 'done', look, ...w.done, runs: runs(w.done.name) };
    const seen = await call('web.look', { url: w.ask.url, name: w.ask.name }).catch((x) => ({ error: x.message })), s = await call('state').catch(() => ({})), ready = !!s.signedIn && !s.locked; let folders = [];
    if (ready) { const all = (await call('everything')).items.filter((x) => x.kind === 'folder'), by = new Map(all.map((x) => [x.id, x])), path = (x) => { const p = []; for (let y = x, i = 0; y && i < 60; y = by.get(y.parent), i++) p.unshift(y.name); return p.join(' / '); }; folders = all.map((x) => ({ id: x.id, name: path(x) })).sort((a, b) => a.name.localeCompare(b.name)); }
    return { kind: 'start', look, ...seen, size: w.ask.size, ready, account: !!s.signedIn, folders };
  });
  /** The same sentences with the person's own words for things, which only the page of the app knows. */
  ipcMain.handle('handoff:words', async (e, l) => { if (!own(e) || !Array.isArray(l)) return []; const texts = l.slice(0, 200).map((x) => String(x).slice(0, 2000)); return (await page()?.webContents.executeJavaScript(`globalThis.storageWords?.(${JSON.stringify(texts)})`).catch(() => null)) ?? texts; });
  ipcMain.handle('handoff:start', async (e, o) => {
    const w = own(e); if (!w?.ask || w.gone) return { ok: false, error: 'It cannot start.' }; w.gone = true;
    try { const r = await call('web.start', { url: w.ask.url, name: String(o?.name ?? '').slice(0, 300), own: !!o?.own, size: w.ask.size, later: !!o?.later, parent: typeof o?.parent === 'string' && o.parent ? o.parent : undefined }); w.win.close(); return { ok: true, id: r.id }; } catch (x) { w.gone = false; return { ok: false, error: x.message }; }
  });
  ipcMain.handle('handoff:do', async (e, what) => {
    const w = own(e); if (!w) return;
    if (what === 'app') { go(); return; }
    if (w.done && what === 'folder') go(w.done.parent && w.done.parent !== 'root' ? `#/files/${w.done.parent}` : '#/files');
    if (w.done && what === 'open' && !runs(w.done.name)) await call('outside', { id: w.done.item }).catch(() => go('#/downloads'));
    if (['close', 'folder', 'open'].includes(what)) w.win.close();
  });
  return {
    windows,
    /** News of a download: once it is there, the small window says so. The newest ones stay, and none covers the screen. */
    changed(r) { if (r?.state !== 'done' || !r.item) return; const l = [...windows.values()].filter((w) => w.kind === 'done'); if (l.length > 2) l[0].win.close(); const at = corner(460, 220); if (at.y) at.y -= Math.min(2, l.length) * 40; open('done', { done: { name: r.name, size: r.size, parent: r.parent, item: r.item } }, { width: 460, height: 220, minWidth: 340, minHeight: 200, ...at }); },
    open(link) {
      const ask = parseLink(link); if (!ask) return false; const l = [...windows.values()].filter((w) => w.kind === 'start'), same = l.find((w) => w.ask.url === ask.url); if (same) { same.win.focus(); return true; }
      if (l.length >= most) return false; open('start', { ask }, { width: 560, height: 540, minWidth: 380, minHeight: 420 }); return true;
    },
  };
}
