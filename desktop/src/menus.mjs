// Right-click menus where the page cannot make one of its own: in a text field, inside a page within
// the page, and on the title bar. The system would show none, or one without a search, so what was
// pressed is told to the window's page, and that page draws the app's own menu with its search bar.

const DO = ['undo', 'redo', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'delete', 'selectAll'];
/** What the page is told about one press. No text of a password field leaves it. */
export function pressed(p, framed = false) {
  if (!p.isEditable && !framed) return undefined; // the page has its own menu for everything else
  const secret = p.formControlType === 'input-password', can = p.editFlags ?? {};
  return {
    x: p.x, y: p.y, editable: !!p.isEditable, secret, link: /^https?:\/\//.test(p.linkURL ?? '') ? p.linkURL : '', word: secret ? '' : p.misspelledWord ?? '', words: secret ? [] : (p.dictionarySuggestions ?? []).slice(0, 6), selected: !!p.selectionText,
    can: { undo: !!can.canUndo, redo: !!can.canRedo, cut: !!can.canCut && !secret, copy: !!can.canCopy && !secret, paste: !!can.canPaste, delete: !!can.canDelete, selectAll: !!can.canSelectAll },
  };
}
export function giveMenus(win, { bar = false } = {}) {
  const { webContents: page } = win, send = (what) => { if (what && !page.isDestroyed()) page.send('menu:open', what); };
  page.on('context-menu', (_e, p) => send(pressed(p, !!p.frame && p.frame !== page.mainFrame)));
  // Windows and Linux would draw a menu of their own on the title bar.
  if (bar) win.on('system-context-menu', (e, point) => { e.preventDefault(); const b = win.getContentBounds(); send({ bar: true, x: Math.max(0, point.x - b.x), y: Math.max(0, point.y - b.y), large: win.isMaximized() }); });
}
export function answerMenus(ipcMain) {
  ipcMain.handle('menu:do', (e, what, word) => {
    if (!e.senderFrame?.url.startsWith('app://')) throw new Error('Refused.');
    if (DO.includes(what)) e.sender[what]();
    else if (what === 'spell' && typeof word === 'string' && word.length < 200) e.sender.replaceMisspelling(word);
    else if (what === 'learn' && typeof word === 'string' && word.length < 200) e.sender.session.addWordToSpellCheckerDictionary(word);
  });
}
