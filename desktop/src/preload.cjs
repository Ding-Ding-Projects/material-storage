const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const group = (prefix, names) => Object.fromEntries(Object.entries(names).map(([name, channel]) => [name, invoke(`${prefix}:${channel}`)]));
const listen = (channel, fn) => { const f = (_event, value) => fn(value); ipcRenderer.on(channel, f); return () => ipcRenderer.removeListener(channel, f); };
const ears = new Map(); ipcRenderer.on('storage:news', (_event, { name, value }) => { for (const f of ears.get(name) ?? []) f(value); });


const first = (() => { try { return JSON.parse(process.argv.find((a) => a.startsWith('--first='))?.slice(8) ?? '{}'); } catch { return {}; } })();
contextBridge.exposeInMainWorld('materialStorage', {
  first,
  window: {
    minimize: () => ipcRenderer.send('window', 'minimize'),
    maximize: () => ipcRenderer.send('window', 'maximize'),
    close: () => ipcRenderer.send('window', 'close'),
  },
  // Right-click menus of text fields, of pages within the page, and of the title bar.
  menus: { on: (fn) => { ipcRenderer.on('menu:open', (_event, what) => fn(what)); }, do: (what, word) => ipcRenderer.invoke('menu:do', what, word) },
  // The files. The keys stay in the helper process; no call here can read one.
  storage: {
    call: invoke('storage:call'), on: (name, fn) => { if (!ears.has(name)) ears.set(name, new Set()); ears.get(name).add(fn); return () => ears.get(name).delete(fn); },
    url: (id, version, type) => `app://files/${encodeURIComponent(id)}?${new URLSearchParams({ ...(version ? { v: version } : {}), type: type ?? '' })}`,
    paths: (files) => files.map((f) => webUtils.getPathForFile(f)).filter(Boolean), pickFolder: invoke('storage:pick-folder'), show: invoke('storage:show'), saveMade: invoke('storage:save-made'), outside: (id) => ipcRenderer.invoke('storage:call', 'outside', { id }),
  },
  save: invoke('file:save'),
  computer: { now: invoke('computer:now') },
  /** Where a pressed message leads, and what the app is fetching for itself. */
  told: { go: (fn) => listen('told:go', fn), bringing: (fn) => listen('told:bringing', fn), away: (fn) => listen('told:away', () => fn()) },
  // What a browser hands over: whether this app answers it, and where the browser's extension lies.
  links: { state: invoke('links:state'), open: invoke('links:open') },
  bridge: { run: invoke('bridge:run') },
  // Machine tools: virtual disks and virtual machines on this computer.
  machines: { run: invoke('machines:run') },
  notice: { show: invoke('notice:show') },
  /** What the computer itself shows, such as the menu beside the clock, in the words of the page. */
  words: (o) => ipcRenderer.send('words', o),
  updates: group('updates', { status: 'status', download: 'download', cancel: 'cancel', restart: 'restart' }),
  records: { history: invoke('records:history') },
  // The GitHub sign-in is held by the GitHub CLI; no token passes through the page.
  problems: group('problems', { status: 'status', signIn: 'sign-in', cancelSignIn: 'cancel-sign-in', setRepo: 'set-repo', setEnabled: 'set-enabled', add: 'add', send: 'send', clear: 'clear' }),
  data: group('data', { get: 'get', choose: 'choose', apply: 'apply', restart: 'restart' }),
  editor: group('editor', { list: 'list', choose: 'choose', add: 'add', open: 'open', openExport: 'export', get: 'get' }),
  paths: { of: (file) => webUtils.getPathForFile(file), info: invoke('paths:info'), browse: invoke('paths:browse') },
  // Lock and one-time code secrets, encrypted by the operating system.
  vault: group('vault', { available: 'available', put: 'put', get: 'get', remove: 'remove' }),
  dataFolder: { path: invoke('data:folder'), open: invoke('data:open') },
  schedule: { fetch: invoke('schedule:fetch') },
  accessibility: { screenReader: invoke('accessibility:screen-reader') },
});
