// The package (a ZIP of parts) behind a deck: limits, parts read as XML, and changes that can be
// taken back. A part that nobody edits is the same array of bytes from opening to saving.
import { unzipSync, zipSync, Zippable } from 'fflate';
import { readZip } from '../../tools/convert/archive';
import { Doc, parseXml, writeXml, MAX_XML } from './xml';

export const LIMITS = { file: 300_000_000, unpacked: 500_000_000, parts: 20_000, slides: 2_000, items: 5_000, picture: 50_000_000, undo: 200 };

type Change = Map<string, { before?: Uint8Array; after?: Uint8Array }>;

export class Package {
  private parts = new Map<string, Uint8Array>();
  private docs = new Map<string, Doc>();
  private open?: { touched: Map<string, Uint8Array | undefined>; edited: Set<string> };
  private done: Change[] = [];
  private undone: Change[] = [];

  constructor(bytes: Uint8Array) {
    if (bytes.length > LIMITS.file) throw new Error('This file is too large to open.');
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This file is locked with a password, or it is the old .ppt kind. Neither can be read.');
    let count = 0, total = 0;
    // Only the list of files is read here, so an oversized file is refused before it is unpacked.
    // The unpacker itself refuses a size that packing could never have reached.
    try { unzipSync(bytes, { filter: (f) => { count++; total += f.originalSize; return false; } }); } catch { throw new Error('This file is damaged, or it is not a presentation.'); }
    if (count > LIMITS.parts) throw new Error('This file holds too many parts to open.');
    if (total > LIMITS.unpacked) throw new Error('Unpacked, this file is over the 500 MB limit.');
    for (const [name, data] of Object.entries(readZip(bytes))) this.parts.set(name, data);
  }

  has(name: string): boolean { return this.parts.has(name); }
  names(): string[] { return [...this.parts.keys()]; }
  bytes(name: string): Uint8Array | undefined { return this.parts.get(name); }

  /** A part as XML, or nothing when there is no such part. */
  xml(name: string): Doc | undefined {
    const known = this.docs.get(name);
    if (known) return known;
    const b = this.parts.get(name);
    if (!b) return undefined;
    if (b.length > MAX_XML) throw new Error('A part of this file is too large to read.');
    const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : '';
    // The byte order mark stays in the text, so it is written back as it was.
    const doc = parseXml(new TextDecoder(wide || 'utf-8', { ignoreBOM: !wide }).decode(b));
    this.docs.set(name, doc);
    return doc;
  }

  private note(name: string): void {
    if (!this.open) throw new Error('A part was changed outside a command.');
    if (!this.open.touched.has(name)) this.open.touched.set(name, this.parts.get(name));
  }
  /** A part to change. It is written again when the command ends. */
  edit(name: string): Doc {
    const doc = this.xml(name);
    if (!doc) throw new Error(`The file has no part called ${name}.`);
    this.note(name);
    this.open!.edited.add(name);
    return doc;
  }
  put(name: string, data: Uint8Array | string): void {
    this.note(name);
    this.parts.set(name, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    this.docs.delete(name);
    this.open!.edited.delete(name);
  }
  delete(name: string): void {
    this.note(name);
    this.parts.delete(name);
    this.docs.delete(name);
    this.open!.edited.delete(name);
  }

  /** Run a change. When it fails, nothing has happened. */
  change<T>(work: () => T): T {
    this.open = { touched: new Map(), edited: new Set() };
    const { touched, edited } = this.open;
    try {
      const result = work();
      for (const name of edited) {
        const doc = this.docs.get(name)!;
        let text = writeXml(doc);
        // A part that was UTF-16 is written as UTF-8 from now on, and has to say so.
        text = text.replace(/^\ufeff?(<\?xml[^>]*encoding=["'])UTF-16(?:LE|BE)?/i, '$1UTF-8');
        const next = new TextEncoder().encode(text);
        const old = this.parts.get(name);
        if (!old || next.length !== old.length || next.some((v, i) => v !== old[i])) this.parts.set(name, next);
      }
      const change: Change = new Map();
      for (const [name, before] of touched) { const after = this.parts.get(name); if (before !== after) change.set(name, { before, after }); }
      if (change.size) { this.done.push(change); this.undone = []; if (this.done.length > LIMITS.undo) this.done.shift(); }
      return result;
    } catch (e) {
      for (const [name, before] of touched) { this.restore(name, before); }
      throw e;
    } finally { this.open = undefined; }
  }
  private restore(name: string, data: Uint8Array | undefined): void {
    if (data) this.parts.set(name, data); else this.parts.delete(name);
    this.docs.delete(name);
  }
  get canUndo(): boolean { return this.done.length > 0; }
  get canRedo(): boolean { return this.undone.length > 0; }
  undo(): boolean { return this.step(this.done, this.undone, 'before'); }
  redo(): boolean { return this.step(this.undone, this.done, 'after'); }
  private step(from: Change[], to: Change[], side: 'before' | 'after'): boolean {
    const change = from.pop();
    if (!change) return false;
    for (const [name, v] of change) this.restore(name, v[side]);
    to.push(change);
    return true;
  }

  zip(): Uint8Array {
    const out: Record<string, unknown> = {};
    // OpenDocument wants its kind first and not packed.
    const kind = this.parts.get('mimetype');
    if (kind) out.mimetype = [kind, { level: 0 }];
    for (const [name, data] of this.parts) if (name !== 'mimetype') out[name] = data;
    return zipSync(out as Zippable);
  }
}

/** A target inside the package, seen from the part that names it. Nothing climbs out. */
export function resolvePart(from: string, target: string): string {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const s of target.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
  return parts.join('/');
}

export interface Picture { type: string; ext: string }
/** The picture kinds that are drawn and can be added, told by their first bytes and not by a name. */
export function sniff(b: Uint8Array): Picture | undefined {
  const at = (i: number, ...v: number[]) => v.every((x, n) => b[i + n] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { type: 'image/png', ext: 'png' };
  if (at(0, 0xff, 0xd8, 0xff)) return { type: 'image/jpeg', ext: 'jpeg' };
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return { type: 'image/gif', ext: 'gif' };
  if (at(0, 0x42, 0x4d)) return { type: 'image/bmp', ext: 'bmp' };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { type: 'image/webp', ext: 'webp' };
  return undefined;
}
