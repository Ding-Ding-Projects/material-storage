// The app:// scheme: serves the built web app and the text editor from their own folders only,
// each with a strict content security policy.
import { resolve, sep } from 'node:path';

export const POLICIES = {
  // The page. Styles are set from script by the components. Files are shown from app://files, which only
  // gives what the open vault holds; everything else about them goes through the helper process.
  ui: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: app://files; media-src 'self' blob: data: app://files; frame-src blob: app://files app://editor; font-src 'self' data:; connect-src 'self' blob: https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  // The small window of one download that a browser handed over. It shows words and asks the main process.
  handoff: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  // The formatted text editor: TinyMCE in a frame of its own. No bridge, no server, no eval; pictures only for showing.
  editor: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data: https:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors app://ui",
  // A file of the person. Whatever it is, it may run nothing and reach nothing.
  files: "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors app://ui",
};

/** The file inside `root` that a URL path names, or null if it points anywhere else. */
export function resolveInside(root, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const base = resolve(root);
  const file = resolve(base, `.${decoded.startsWith('/') ? '' : '/'}${decoded}`);
  return file.startsWith(base + sep) ? file : null;
}
