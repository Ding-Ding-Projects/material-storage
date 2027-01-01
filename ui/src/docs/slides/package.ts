// The package (a ZIP of parts) behind a deck: limits, parts read as XML, and changes that can be
// taken back. A part that nobody edits is the same array of bytes from opening to saving.
import { unzipSync, zipSync, Zippable } from 'fflate';
import { readZip } from '../../tools/convert/archive';
import { tp } from '../../i18n';
import { fail } from './model';
import { Doc, El, parseXml, writeXml, MAX_XML } from './xml';

export const LIMITS = { file: 300_000_000, unpacked: 500_000_000, parts: 20_000, slides: 2_000, items: 5_000, picture: 50_000_000, undo: 200, boxText: 200_000, deckText: 2_000_000 };

export const tooMuchText = (): Error => fail('That is more text than a box or a presentation can hold.', '文字太多，一個框或者成份簡報裝唔落。');
/** The characters of one box so far, refused once they are too many. */
export const inBox = (n: number): number => { if (n > LIMITS.boxText) throw tooMuchText(); return n; };

/**
 * What one change copies from line to line, such as the look of a run that is broken into many. A
 * part with more than this could not be read again, so it is refused before it is made.
 */
export function budget(): (size: number) => void {
  let left = MAX_XML;
  return (size) => { left -= size; if (left < 0) throw tooMuchText(); };
}

/** The unpacker's reasons, said in the chosen language. */
function unpacking({ message }: Error): Error {
  if (/unsafe name/.test(message)) return fail('This file holds a part with an unsafe name.', '呢個檔案有部分用咗唔安全嘅名。');
  if (/password/.test(message)) return fail('This file is locked with a password, so it cannot be read.', '呢個檔案用密碼鎖住咗，讀唔到。');
  if (/500 MB/.test(message)) return fail('Unpacked, this file is over the 500 MB limit.', '解壓之後，呢個檔案超過 500 MB 上限。');
  return fail('This file is damaged, or it is not a presentation.', '呢個檔案壞咗，或者唔係簡報。');
}

type Change = Map<string, { before?: Uint8Array; after?: Uint8Array }>;

/** A reason kept to be given again, as long as the reader still reads the language it was written in. */
class Failure {
  private said = tp('en', 'yue');
  constructor(readonly error: unknown) {}
  stands(): boolean { return this.said === tp('en', 'yue'); }
}

export class Package {
  private parts = new Map<string, Uint8Array>();
  private docs = new Map<string, Doc>();
  private measured = new WeakMap<Uint8Array, Map<(root: El) => unknown, unknown>>();
  /** Bytes that could not be read, with the reason. */
  private broken = new WeakMap<Uint8Array, Failure>();
  private derived = new Map<string, unknown>();
  private open?: { touched: Map<string, Uint8Array | undefined>; edited: Set<string> };
  private done: Change[] = [];
  private undone: Change[] = [];

  constructor(bytes: Uint8Array) {
    if (bytes.length > LIMITS.file) throw fail('This file is too large to open.', '呢個檔案太大，打唔開。');
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw fail('This file is locked with a password, or it is the old .ppt kind. Neither can be read.', '呢個檔案用密碼鎖住咗，或者係舊式 .ppt。兩樣都讀唔到。');
    let count = 0, total = 0;
    // Only the list of files is read here, so an oversized file is refused before it is unpacked.
    // The unpacker itself refuses a size that packing could never have reached.
    try { unzipSync(bytes, { filter: (f) => { count++; total += f.originalSize; return false; } }); } catch { throw fail('This file is damaged, or it is not a presentation.', '呢個檔案壞咗，或者唔係簡報。'); }
    if (count > LIMITS.parts) throw fail('This file holds too many parts to open.', '呢個檔案入面嘅部分太多，打唔開。');
    if (total > LIMITS.unpacked) throw fail('Unpacked, this file is over the 500 MB limit.', '解壓之後，呢個檔案超過 500 MB 上限。');
    let entries: ReturnType<typeof readZip>;
    try { entries = readZip(bytes); } catch (e) { throw unpacking(e as Error); }
    for (const [name, data] of Object.entries(entries)) {
      // Real names are short. A long one would be gone through for every link beside it.
      if (name.length > 1024) throw fail('This file holds a part with an unsafe name.', '呢個檔案有部分用咗唔安全嘅名。');
      this.parts.set(name, data);
    }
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
    const doc = this.parse(b);
    this.docs.set(name, doc);
    return doc;
  }

  /**
   * Something worked out from the parts named in `from`, or the reason it could not be, kept until
   * anything in the package changes, and not kept at all while one of those parts is being changed.
   */
  memo<T>(key: string, from: readonly string[], make: () => T): T {
    if (this.open && from.some((name) => this.open!.edited.has(name))) return make();
    const known = this.derived.get(key);
    if (known instanceof Failure) { if (known.stands()) throw known.error; } else if (known !== undefined || this.derived.has(key)) return known as T;
    try {
      const made = make();
      this.derived.set(key, made);
      return made;
    } catch (error) { this.derived.set(key, new Failure(error)); throw error; }
  }

  /** Each version of a part is read once, also one that turns out to be unreadable. */
  private parse(b: Uint8Array): Doc {
    const known = this.broken.get(b);
    if (known?.stands()) throw known.error;
    try { return this.read(b); } catch (error) { this.broken.set(b, new Failure(error)); throw error; }
  }

  private read(b: Uint8Array): Doc {
    if (b.length > MAX_XML) throw fail('A part of this file is too large to read.', '呢個檔案有部分太大，讀唔到。');
    const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : '';
    // The byte order mark stays in the text, so it is written back as it was.
    return parseXml(new TextDecoder(wide || 'utf-8', { ignoreBOM: !wide }).decode(b));
  }

  /**
   * Something counted in a part, once for each way of counting and version of its bytes. A tree read only for this is
   * not kept. A part that cannot be read counts as nothing here; showing it says why.
   */
  measure<T>(name: string, count: (root: El) => T): T | undefined {
    const b = this.parts.get(name);
    if (!b) return undefined;
    let known = this.measured.get(b);
    if (!known) this.measured.set(b, (known = new Map()));
    if (!known.has(count)) {
      let doc: Doc | undefined;
      try { doc = this.docs.get(name) ?? this.parse(b); } catch { doc = undefined; }
      known.set(count, doc && count(doc.root));
    }
    return known.get(count) as T;
  }

  private note(name: string): void {
    if (!this.open) throw fail('A part was changed outside a command.', '有部分喺指令以外被改咗。');
    if (!this.open.touched.has(name)) this.open.touched.set(name, this.parts.get(name));
  }
  /** A part to change. It is written again when the command ends. */
  edit(name: string): Doc {
    const doc = this.xml(name);
    if (!doc) throw fail(`The file has no part called ${name}.`, `檔案入面冇叫 ${name} 嘅部分。`);
    this.note(name);
    this.open!.edited.add(name);
    this.derived.clear();
    return doc;
  }
  put(name: string, data: Uint8Array | string): void {
    this.note(name);
    this.parts.set(name, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    this.forget(name);
  }
  delete(name: string): void {
    this.note(name);
    this.parts.delete(name);
    this.forget(name);
  }
  private forget(name: string): void {
    this.docs.delete(name);
    this.open?.edited.delete(name);
    this.derived.clear();
  }

  /**
   * Run a change. When it fails, or `check` refuses what it made, nothing has happened. Changes that
   * follow each other under one `join` are one step of undo, as the letters of a word are.
   */
  change<T>(work: () => T, check: () => void = () => {}, join?: string): T {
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
      // Every part now matches its bytes again, so what is worked out from them can be kept.
      edited.clear();
      this.derived.clear();
      check();
      const change: Change = new Map();
      for (const [name, before] of touched) { const after = this.parts.get(name); if (before !== after) change.set(name, { before, after }); }
      if (change.size) {
        const last = join !== undefined && join === this.joined ? this.done[this.done.length - 1] : undefined;
        if (last) for (const [name, v] of change) last.set(name, { before: last.has(name) ? last.get(name)!.before : v.before, after: v.after });
        else this.done.push(change);
        this.undone = [];
        if (this.done.length > LIMITS.undo) this.done.shift();
        this.joined = join;
      }
      return result;
    } catch (e) {
      for (const [name, before] of touched) { this.restore(name, before); }
      throw e;
    } finally { this.open = undefined; }
  }
  private joined?: string;
  /** Between two commands of one change: what was worked out from the parts is worked out anew. */
  stale(): void { this.derived.clear(); }
  private restore(name: string, data: Uint8Array | undefined): void {
    if (data) this.parts.set(name, data); else this.parts.delete(name);
    this.forget(name);
  }
  /** The step undo takes back, and the one redo brings again: the same object for as long as it is one step. */
  get last(): object | undefined { return this.done[this.done.length - 1]; }
  get next(): object | undefined { return this.undone[this.undone.length - 1]; }
  get canUndo(): boolean { return this.done.length > 0; }
  get canRedo(): boolean { return this.undone.length > 0; }
  undo(): boolean { return this.step(this.done, this.undone, 'before'); }
  redo(): boolean { return this.step(this.undone, this.done, 'after'); }
  private step(from: Change[], to: Change[], side: 'before' | 'after'): boolean {
    const change = from.pop();
    this.joined = undefined;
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
