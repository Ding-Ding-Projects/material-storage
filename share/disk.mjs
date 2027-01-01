// How an order is laid out as a disk for Windows. The same order gives the same disk, byte for byte, in every browser.
import { planDisk } from '../core/src/vhdx.js';
import { zipNames } from './zip-tools.mjs';
/** Files keep their own time. What has none gets the time the share was made, and never the time of now. */
export const whenOf = (bundle, i) => (i !== undefined && bundle.files[i].mtime) || bundle.made || 0;
export function planOf(bundle, files, folders = [], names = zipNames(files.map((i) => bundle.files[i].path), folders)) {
  const list = [...names.folders.map((path) => ({ kind: 'folder', path, mtime: whenOf(bundle) })), ...files.map((i, k) => ({ kind: 'file', path: names.files[k], size: bundle.files[i].size, mtime: whenOf(bundle, i), k }))];
  return { ...planDisk(list, { title: bundle.title, seed: bundle.id, mtime: whenOf(bundle) }), list };
}
