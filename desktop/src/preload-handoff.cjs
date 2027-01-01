const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('handoff', { ask: () => ipcRenderer.invoke('handoff:ask'), words: (l) => ipcRenderer.invoke('handoff:words', l), start: (o) => ipcRenderer.invoke('handoff:start', o), do: (what) => ipcRenderer.invoke('handoff:do', String(what)) });
// The right-click menu of a text field, drawn by the window itself.
contextBridge.exposeInMainWorld('smallMenu', { on: (fn) => { ipcRenderer.on('menu:open', (_e, p) => fn(p)); }, do: (what, word) => ipcRenderer.invoke('menu:do', what, word) });
