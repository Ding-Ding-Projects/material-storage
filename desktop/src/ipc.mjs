// The requests the page may make of the main process. Every one checks that it comes from the
// app's own page.
import { cpus, freemem, totalmem } from 'node:os';
import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { registerVault } from './vault.mjs';
import { sendTo } from './send-to.mjs';
import { saveMade } from './save-made.mjs';
import { scheduleFetch } from './schedule-fetch.mjs';

export function registerHandlers({ said = {}, engine, workspace, localRun, editors, pathInfo, vault, machines, need, saves = () => app.getPath('downloads') }) {
  // Without any editor here, a free one is brought along.
  const editor = async () => { if (!editors.list().editors.length && need) await need('codium').catch(() => {}); };
  const shown = new Set(); // kept here, or a message could be cleared away before it is pressed
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    if (!event.senderFrame?.url.startsWith('app://ui/')) throw new Error('Refused.');
    return fn(event, ...args);
  });
  const windowOf = (event) => BrowserWindow.fromWebContents(event.sender);

  // A message of this computer. A press on it brings the app to the front at the page it is about.
  handle('notice:show', (event, n) => {
    if (!Notification.isSupported()) return { ok: false };
    const href = String(n?.href ?? ''), win = BrowserWindow.fromWebContents(event.sender), note = new Notification({ title: String(n?.title ?? '').slice(0, 120), body: String(n?.body ?? '').slice(0, 300) });
    shown.add(note); const gone = () => shown.delete(note);
    note.on('close', gone); note.on('failed', gone);
    note.on('click', () => { gone(); if (win?.isDestroyed() !== false) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (href.startsWith('#/')) win.webContents.send('told:go', href); });
    note.show();
    return { ok: true };
  });
  // The files
  const pickFolder = async (event) => { const r = await dialog.showOpenDialog(windowOf(event), { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; };
  handle('storage:call', async (event, op, o) => { if (op === 'send') { o = await sendTo(o, { saves, pick: () => pickFolder(event) }); if (!o) return { value: { cancelled: true } }; } return engine.call(String(op), o); });
  handle('storage:pick-folder', pickFolder);
  handle('storage:show', (_e, path) => { if (typeof path === 'string' && isAbsolute(path)) shell.showItemInFolder(path); });
  handle('storage:save-made', (_e, name, bytes) => saveMade(saves(), name, bytes));
  handle('file:save', async (event, name, text) => {
    const r = await dialog.showSaveDialog(windowOf(event), { defaultPath: join(app.getPath('downloads'), String(name).replace(/[\\/:*?"<>|]/g, '_')) }); if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    try { await writeFile(r.filePath, String(text)); return { ok: true }; } catch { return { ok: false, error: 'The file could not be saved.' }; }
  });
  handle('computer:now', () => { const t = cpus().map((c) => c.times), all = t.reduce((n, x) => n + x.user + x.nice + x.sys + x.idle + x.irq, 0); return { all, busy: all - t.reduce((n, x) => n + x.idle, 0), memory: totalmem(), free: freemem() }; });

  // The app's own tools and this computer
  handle('bridge:run', (_e, op) => localRun(op));
  handle('machines:run', (_e, request) => machines(request));
  registerVault(handle, vault);
  handle('accessibility:screen-reader', () => app.accessibilitySupportEnabled);
  handle('schedule:fetch', (_e, request) => scheduleFetch(request ?? {}));
  handle('editor:list', () => editors.list());
  handle('editor:choose', (_e, id) => editors.choose(id));
  handle('editor:add', async (event, args) => {
    // The program is picked in a dialog the main process opens, so the page cannot name one.
    const r = await dialog.showOpenDialog(windowOf(event), { title: said.editor ?? 'Choose your editor program', properties: ['openFile'] });
    return r.canceled ? { ok: false, message: '' } : editors.add(r.filePaths[0], args || undefined);
  });
  handle('editor:get', async () => { try { await need('codium'); return { ok: true }; } catch (e) { return { ok: false, message: e.message }; } });
  handle('editor:open', async (_e, target) => { mkdirSync(workspace, { recursive: true }); await editor(); return editors.open(target ?? {}); });
  handle('editor:export', async (_e, file) => { await editor(); return editors.openExport(file ?? {}); });
  handle('paths:info', (_e, path) => pathInfo(path));
  handle('paths:browse', async (event, kind) => {
    const r = await dialog.showOpenDialog(windowOf(event), { properties: [kind === 'folder' ? 'openDirectory' : 'openFile'] });
    return r.canceled ? { exists: false } : pathInfo(r.filePaths[0]);
  });
}
