// What the page of the app may ask of the desktop around it: to copy text, and to show slides on the whole screen and
// in a second window for the audience. Nothing else that needs a permission, and no other window.
/** The name that the show gives to the window for the audience (ui/src/docs/deck/show.ts). */
export const AUDIENCE = 'slides-for-the-audience';

export function mayAsk(permission, url = '') {
  if (permission === 'clipboard-sanitized-write') return true;
  // The window for the audience has no address of its own.
  return permission === 'fullscreen' && (url.startsWith('app://ui/') || url === 'about:blank');
}

/** An empty window of the page's own, without the bridge to the desktop. */
export function audienceWindow({ url, frameName }) {
  if (frameName !== AUDIENCE || (url && url !== 'about:blank')) return null;
  return {
    action: 'allow',
    overrideBrowserWindowOptions: { frame: true, titleBarStyle: 'default', autoHideMenuBar: true, backgroundColor: '#000000', minWidth: 320, minHeight: 180, title: 'Material Storage', webPreferences: { preload: undefined, contextIsolation: true, sandbox: true, nodeIntegration: false, additionalArguments: [] } },
  };
}
