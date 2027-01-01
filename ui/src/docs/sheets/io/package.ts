// The ZIP around xlsx and ods. Every file is treated as hostile: size and count are checked before
// anything is unpacked, and nothing a package points at outside itself is ever fetched.
import { zipSync, unzipSync, Zippable } from 'fflate';
import { readZip, Entries } from '../../../tools/convert/archive';
import { LIMITS, SheetError } from '../model';
import { decodeXml, parsing, XNode } from '../xml';
import { Steps, finish } from '../steps';

export function readPackage(bytes: Uint8Array): Entries {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new SheetError('This file is locked with a password, or is in the old .xls format. Neither can be opened.', '呢個檔案用密碼鎖住咗，或者係舊版 .xls 格式，兩樣都開唔到。');
  let count = 0, total = 0;
  try {
    // The list of the archive is read first; nothing is unpacked by this.
    unzipSync(bytes, { filter: (f) => { count++; total += f.originalSize; return false; } });
  } catch {
    throw new SheetError('This file is damaged: it cannot be unpacked.', '呢個檔案壞咗，解壓唔到。');
  }
  if (count > LIMITS.entries || total > LIMITS.unpackedBytes) throw new SheetError('This file unpacks to more than can be opened safely.', '呢個檔案解壓出嚟太大，唔可以安全打開。');
  try {
    return readZip(bytes);
  } catch (e) {
    throw new SheetError(`This file cannot be unpacked safely. ${(e as Error).message}`, '呢個檔案唔可以安全解壓：入面可能有唔安全嘅路徑、重複嘅名，或者已經壞咗。');
  }
}

export function writePackage(files: Entries): Uint8Array {
  const out: Zippable = {};
  // An OpenDocument file starts with its type, stored without compression.
  if (files.mimetype) out.mimetype = [files.mimetype, { level: 0 }];
  for (const [name, data] of Object.entries(files)) if (name !== 'mimetype') out[name] = data;
  return zipSync(out);
}

export const utf8 = (text: string) => new TextEncoder().encode(text);

/** A part's text and tree, or null when the package has no such part. What is inside the element `leave` is not looked at. */
export const part = (files: Entries, name: string, leave?: string) => finish(reading(files, name, leave));

export function* reading(files: Entries, name: string, leave?: string): Steps<{ text: string; root: XNode } | null> {
  if (!Object.prototype.hasOwnProperty.call(files, name)) return null;
  // A part written back is UTF-8, so its declaration must not say otherwise.
  const whole = decodeXml(files[name]);
  // Only the declaration, which is short, is looked through.
  const text = whole.slice(0, 200).replace(/^(<\?xml[^>]*encoding=)(["'])UTF-16[^"']*\2/i, '$1"UTF-8"') + whole.slice(200);
  yield;
  return { text, root: yield* parsing(text, leave) };
}

export interface Rel { id: string; type: string; target: string; external: boolean }

/** The folder of a part, with its slash. */
export const folderOf = (name: string) => name.slice(0, name.lastIndexOf('/') + 1);
export const relsOf = (name: string) => `${folderOf(name)}_rels/${name.slice(folderOf(name).length)}.rels`;

export function relations(files: Entries, name: string): Rel[] {
  const doc = part(files, relsOf(name));
  if (!doc) return [];
  const folder = name.split('/').slice(0, -1);
  const list: Rel[] = [];
  for (const top of doc.root.kids) if (typeof top !== 'string') for (const r of top.kids) {
    if (typeof r === 'string' || r.local !== 'Relationship') continue;
    const external = r.attrs.TargetMode === 'External';
    let target = r.attrs.Target ?? '';
    if (!external) {
      const path = target.startsWith('/') ? [] : [...folder];
      for (const step of target.split('/')) {
        if (step === '..') path.pop();
        else if (step && step !== '.') path.push(step);
      }
      target = path.join('/');
    }
    list.push({ id: r.attrs.Id, type: (r.attrs.Type ?? '').split('/').pop()!, target, external });
  }
  return list;
}

export type { Entries };
