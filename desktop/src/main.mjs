// Material Storage desktop: a frameless Material 3 window. Everything that needs the disk
// or another program happens here or in the helper process; the page only asks for it.
import { app, BrowserWindow, dialog, ipcMain, Menu, net, powerMonitor, protocol, safeStorage, screen, session, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { POLICIES, resolveInside } from './app-protocol.mjs';
import { runSetupStep, setupStep } from './squirrel.mjs';
import { retryCommand } from './on-path.mjs';
import { registerHandlers } from './ipc.mjs';
import { createEditors } from './editors.mjs';
import { pathInfo } from './paths.mjs';
import { createVault } from './vault.mjs';
import { createMachines } from './machines/index.mjs';
import { createRunnerPack } from './machines/runner-pack.mjs';
import { run } from './records/run.mjs';
import { setUpDataFolders, registerRecords } from './records/register.mjs';
import { answerMenus, giveMenus } from './menus.mjs';
import { audienceWindow, mayAsk } from './window-rules.mjs';
import { takeFirstValues } from './first-values.mjs';
import { createEngine } from './engine-door.mjs';
import { serveFile } from './serve-file.mjs';
import { createHandoff, linkIn, SCHEME } from './handoff.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const roots = { ui: join(here, '..', 'app-ui'), editor: join(here, '..', 'app-editor'), handoff: join(here, 'handoff') };
const step = setupStep(process.argv);
if (process.env.MS_PROFILE) app.setPath('userData', resolve(process.env.MS_PROFILE)); // the app's own tests use a throwaway profile
// Before the app is ready, so the chosen profile folder is the one that is opened.
const folders = step ? null : setUpDataFolders();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

const isInside = (root, path, same = false) => { const r = resolve(root), p = resolve(path); return p === r ? same : p.startsWith(r + sep); };

/** The answers of the one-command setup, for the first start after it. */
let first = {};
function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 420, minHeight: 560, frame: false, titleBarStyle: 'hidden', backgroundColor: '#eef0fc', show: false, title: 'Material Storage',
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, plugins: true, additionalArguments: Object.keys(first).length ? [`--first=${JSON.stringify(first)}`] : [] },
  });
  win.once('ready-to-show', () => win.show());
  giveMenus(win, { bar: true });
  win.webContents.setWindowOpenHandler((asked) => { if (/^https?:/.test(asked.url)) void shell.openExternal(asked.url); return audienceWindow(asked) ?? { action: 'deny' }; });
  // The window for the audience stays empty but for what the show draws in it, and goes with the window it came from.
  win.webContents.on('did-create-window', (made) => {
    made.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); made.webContents.on('will-navigate', (e) => e.preventDefault());
    win.once('closed', () => { if (!made.isDestroyed()) made.destroy(); });
  });
  // The window keeps the preload bridge, so it never leaves the app's own pages.
  win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('app://ui/')) event.preventDefault(); });
  void win.loadURL('app://ui/index.html');
  return win;
}

const main = () => BrowserWindow.getAllWindows().find((w) => !w.getParentWindow() && w.webContents.getURL().startsWith('app://ui/'));
let handoff, early = linkIn(process.argv); // a download that a browser hands over; one that started the app waits until it can be answered
const openLink = (link) => { if (handoff) handoff.open(link); else early = link; };
/** Said by the page in its language and with the person's own words, for what the computer itself shows. */
const said = { tray: 'Material Storage: your drive is on', open: 'Open Material Storage', quit: 'Quit and turn the drive off', editor: 'Choose your editor program', start: 'Start this download?', done: 'The download is here' };
ipcMain.on('words', (e, o) => { if (!e.senderFrame?.url.startsWith('app://ui/')) return; for (const k of Object.keys(said)) if (typeof o?.[k] === 'string' && o[k]) said[k] = o[k].slice(0, 200); });
let tray, engine, quitting = false, onDrive = false;
const back = () => { const w = main(); if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } else createWindow(); };
/** While the files are a drive, closing the window must not take it away. The app then waits beside the clock. */
function waitInTray() {
  try { tray ??= new Tray(join(here, 'tray.png')); } catch { return false; } // a desktop without such a place
  tray.setToolTip(said.tray); tray.removeAllListeners('click'); tray.on('click', back);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: said.open, click: back }, { label: said.quit, click: () => app.quit() }]));
  return true;
}

async function start() {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'files') return serveFile(engine, req, POLICIES.files);
    const root = roots[u.hostname];
    if (!root) return new Response('Not found', { status: 404 });
    let file = resolveInside(root, u.pathname);
    if (!file || !existsSync(file)) file = join(root, 'index.html'); // the page routes by itself
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('content-security-policy', POLICIES[u.hostname]);
    headers.set('x-content-type-options', 'nosniff');
    if (/\.wasm$/.test(u.pathname)) headers.set('content-type', 'application/wasm');
    return new Response(res.body, { status: res.status, headers });
  });
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow, about) => allow(mayAsk(permission, about?.requestingUrl)));

  void retryCommand(process.execPath);
  const profile = app.getPath('userData');
  process.env.MS_DATA = profile;
  first = await takeFirstValues(join(process.env.MS_PROFILE ? profile : join(app.getPath('appData'), 'Material Storage'), 'first-values.json'));
  const local = await import('./local/actions.mjs'); // after MS_DATA is known
  local.startGameSchedules();
  const tell = (channel, value) => { const w = main(); if (w && !w.isDestroyed()) w.webContents.send(channel, value); };
  const need = local.startBringing((list) => tell('told:bringing', list));
  engine = createEngine({
    file: join(here, '..', 'app-engine', 'engine.mjs').replace('app.asar', 'app.asar.unpacked'), dir: profile, safeStorage, need, proxy: () => session.defaultSession.resolveProxy('https://api.github.com'),
    show: (path) => shell.openPath(path), news: (name, value) => { if (name === 'drive') void engine.call('drive.state').then((r) => { onDrive = !!(r.value?.any ?? r.value?.on); }); if (name === 'web') handoff?.changed(value); tell('storage:news', { name, value }); },
  });
  let stopped = false;
  app.on('before-quit', (event) => {
    quitting = true; if (stopped) return; event.preventDefault();
    // The drive goes and the last changes are written down before the app does.
    Promise.race([Promise.allSettled([engine.close(), local.stopGameServers()]), new Promise((r) => { setTimeout(r, 20_000); })]).finally(() => { stopped = true; app.quit(); });
  });
  const workspace = join(app.getPath('documents'), 'Material Storage');
  // The seed of the passwords of runner jobs has a file of its own, which the page has no way to ask for.
  const seeds = createVault({ file: join(profile, 'runner-pack.json'), safeStorage });
  const runnerPack = createRunnerPack({ need: () => need('gh'), dir: join(profile, 'runner-pack'), gh: (args, input, ms) => run('gh', args, input, ms), spawnGh: (args) => spawn('gh', args, { windowsHide: true, env: { ...process.env, NO_COLOR: '1' } }), secret: { get: () => seeds.get('seed'), put: (v) => seeds.put('seed', v) } });
  registerHandlers({ said,
    saves: () => folders?.get().saves ?? app.getPath('downloads'),
    engine, workspace, need,
    machines: createMachines({ runnerPack, appData: app.getPath('appData'), documents: app.getPath('documents'), tools: join(profile, 'installer-tools') }),
    editors: createEditors({ file: join(profile, 'editors.json'), exportDir: join(profile, 'exports'), workspace, isInside }),
    pathInfo: (path) => pathInfo(path, { workspace, isInside }),
    localRun: local.runAction,
    vault: { vault: createVault({ file: join(profile, 'vault.json'), safeStorage }), dataDir: profile, shell },
  });
  const go = (href) => { const w = main(); back(); if (href && w) w.webContents.send('told:go', href); };
  // The computer was locked or goes to sleep: the private vault closes, when the person wants that.
  for (const e of ['lock-screen', 'suspend']) powerMonitor.on(e, () => main()?.webContents.send('told:away'));
  handoff = createHandoff({ BrowserWindow, ipcMain, screen, engine: () => engine, here, page: main, go, said });
  const lasting = app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE && !process.env.MS_PROFILE;
  // Only a real installation answers the browser by itself. A portable copy does once the person asks for it.
  if (lasting) app.setAsDefaultProtocolClient(SCHEME);
  ipcMain.handle('links:state', (e, take) => { if (!e.senderFrame?.url.startsWith('app://ui/')) throw new Error('Refused.'); if (take === true) app.setAsDefaultProtocolClient(SCHEME); return { ours: app.isDefaultProtocolClient(SCHEME), extension: app.isPackaged ? join(process.resourcesPath, 'browser-extension') : join(here, '..', '..', 'browser-extension') }; });
  ipcMain.handle('links:open', (e, what) => { if (!e.senderFrame?.url.startsWith('app://ui/')) throw new Error('Refused.'); if (what === 'folder') return shell.openPath(app.isPackaged ? join(process.resourcesPath, 'browser-extension') : join(here, '..', '..', 'browser-extension')); return handoff.open(`${SCHEME}://download?${new URLSearchParams({ url: String(what) })}`); });
  registerRecords(folders, () => need('gh'));
  answerMenus(ipcMain);
  ipcMain.on('window', (e, what) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (what === 'minimize') w.minimize();
    if (what === 'maximize') (w.isMaximized() ? w.unmaximize() : w.maximize());
    if (what === 'close') w.close();
  });
  createWindow();
  if (early) handoff.open(early);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}

if (step) runSetupStep(step, { app, shell });
else if (!app.requestSingleInstanceLock() && (!process.env.MS_PROFILE || early)) app.quit();
else {
  // A second start with a download only brings the question, not the whole window.
  app.on('second-instance', (_e, argv) => { const link = linkIn(argv); if (link) openLink(link); else back(); });
  app.on('open-url', (e, link) => { e.preventDefault(); openLink(link); });
  app.whenReady().then(start).catch((e) => { dialog.showErrorBox('Material Storage could not start', String(e?.stack ?? e)); app.exit(1); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !(!quitting && onDrive && waitInTray())) app.quit(); });
}
