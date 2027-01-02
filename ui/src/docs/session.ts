// One open document: what was read, what has been written since, what is safe where. Nothing here draws.
//
// Words a person wrote are in one of three places at any time: in the file (saved), in a safe copy locked on this
// device (kept), or only in memory for the second or so before the safe copy is written. A document with unsaved words
// is never thrown away here without being asked to.
import { tp } from '../i18n';
import { call, Full } from '../files/client';
import type { Asks, Editing, Engine } from './engine';
import { engineFor } from './engine';
import { claim, letGo, waiting } from './alive';

export type Phase = 'opening' | 'ready' | 'failed';
export interface Draft { key: string; id: string; parent?: string; name: string; base?: string; at: number }
export interface Version { id: string; label?: string; size: number; mtime: number; at: number; device?: string; now: boolean;
  /** The file it is a version of. A save can move the document to another file while the list is on screen. */
  file: string }
export interface Why { message: string; got: boolean; size: number }
export interface Hooks {
  /** Something that is shown has changed. */
  redraw(): void;
  /** The words moved to another file, because the first one was changed or removed elsewhere. */
  moved(from: string, to: string): void;
  ask: Asks;
  autosave(): boolean;
  /** Whether the files may be written now: unlocked, and in the same account. */
  open(): boolean;
}

const KEEP_AFTER = 1000, SAVE_AFTER = 15_000, SAVE_LATEST = 120_000, PART = 4 << 20;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const words = (e: unknown) => (e as Error)?.message ?? String(e);
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export class Session {
  id: string; name = ''; parent = 'root';
  /** The version the words on screen started from. A save goes on top of it only. */
  base = '';
  phase: Phase = 'opening';
  doc?: Editing; engine?: Engine; why?: Why;
  steps = { fetched: 0, size: 0, read: false };
  readOnly = false;
  edits = 0; saved = 0; private kept = 0;
  saving = false; saveError = ''; keepError = ''; savedAt = 0;
  /** The file is no longer what was opened, by a change from elsewhere. */
  elsewhere = false;
  /** Both were kept: the words now live in a second file, and this names the first. */
  bothKept?: { name: string; id: string };
  /** Unsaved words from an earlier time that were put back. */
  recovered?: { at: number; older: boolean };
  /** An earlier version being looked at. */
  peek?: { version: Version; doc: Editing; sheet: HTMLElement };
  /** The version before the last one brought back, so that can be undone. */
  broughtBack?: string;
  /** Where the engine draws its page. It is moved about by the frame and never drawn over. */
  sheet = document.createElement('div');
  private key = newKey(); private drafted = false;
  /** Safe copies of an earlier window whose words are in this one. They go once these are safe elsewhere. */
  private old: string[] = [];
  private keepLine: Promise<unknown> = Promise.resolve(); private saveLine: Promise<unknown> = Promise.resolve();
  private keepTimer?: ReturnType<typeof setTimeout>; private saveTimer?: ReturnType<typeof setTimeout>; private since = 0;
  private cost = 0; private stopped = false;
  /** Set while signing out: the safe copy stays after a save, until the words have left this device. */
  held = false;

  constructor(id: string, readonly account: string, private hooks: Hooks) { this.id = id; this.sheet.className = 'dx-sheet'; }

  get dirty(): boolean { return this.edits !== this.saved; }
  /** Whether words would be lost if the memory of this page went now. */
  get exposed(): boolean { return this.dirty && this.kept !== this.edits; }
  private may(): boolean { return this.hooks.open(); }
  private draw(): void { this.hooks.redraw(); }

  // ---- Opening ----
  async load(readOnly = false): Promise<void> {
    this.readOnly = readOnly; this.phase = 'opening'; this.why = undefined; this.steps = { fetched: 0, size: 0, read: false }; this.draw();
    let bytes: Uint8Array | undefined;
    try {
      // Before there is anything to keep, as a page that is going away cannot wait for it.
      if (!readOnly) { await claim(this.key); if (this.stopped) { letGo(this.key); return; } }
      // As it is now: another window may have saved it a moment ago.
      const item = await call<Full | null>('item', { id: this.id, fresh: true });
      const drafts = readOnly ? [] : (await waiting()).filter((d) => d.id === this.id).sort((a, b) => b.at - a.at);
      if ((!item || item.trash) && !drafts.length) throw new Error(item ? tp('This file is in the bin.', '呢個檔案喺垃圾桶。') : tp('This file is not there any more.', '呢個檔案唔喺度嘞。'));
      this.name = item?.name ?? drafts[0].name; this.parent = item?.parent ?? drafts[0].parent ?? 'root'; this.base = item?.version ?? '';
      this.engine = await engineFor(this.name);
      if (item) bytes = await this.fetch(item.version!, item.size);
      if (this.stopped) return;
      for (const d of drafts) {
        const kept = await call<(Draft & { bytes: Uint8Array }) | null>('draft.open', { key: d.key });
        if (!kept) continue;
        const copy = new Uint8Array(kept.bytes);
        // Saved after all, just before the app stopped.
        if (bytes && same(copy, bytes)) { await call('draft.drop', { key: d.key }); continue; }
        await this.engine.ready?.(copy, this.name);
        if (this.stopped) return;
        this.mountOn(copy);
        this.base = kept.base ?? ''; this.edits = 1; this.recovered = { at: kept.at, older: !item || item.trash || kept.base !== item.version };
        // Kept under a key of this window before the old copy goes, so there is never a moment without one.
        this.old.push(d.key);
        await this.keep();
        break;
      }
      if (!this.doc) {
        await this.engine.ready?.(bytes!, this.name);
        if (this.stopped) return;
        this.mountOn(bytes!);
      }
      this.steps.read = true; this.phase = 'ready';
    } catch (e) {
      if (this.stopped) return;
      this.phase = 'failed'; this.why = { message: words(e), got: !!bytes, size: this.steps.size };
    }
    this.draw();
  }

  /** The file in pieces, so a large one shows how far it is. */
  private async fetch(version: string, size: number): Promise<Uint8Array> {
    this.steps.size = size;
    if (size > 100 << 20) throw new Error(tp('This file is too large to edit here (more than 100 MB).', '呢個檔案太大（超過 100 MB），喺呢度改唔到。'));
    const out = new Uint8Array(size);
    for (let at = 0; at < size && !this.stopped; at += PART) {
      const part = new Uint8Array(await call<Uint8Array>('read', { id: this.id, version, from: at, length: Math.min(PART, size - at) }));
      out.set(part, at); this.steps.fetched = at + part.length; this.draw();
    }
    return out;
  }

  private mountOn(bytes: Uint8Array): void {
    const sheet = document.createElement('div'); sheet.className = 'dx-page';
    const doc = this.engine!.open(bytes, this.name, sheet, { readOnly: this.readOnly, onChange: () => this.changed(), onLook: () => this.draw(), ask: this.hooks.ask });
    this.doc?.destroy(); this.doc = doc; this.sheet.replaceChildren(sheet);
  }

  /** Reads the file afresh. Only when nothing unsaved would be dropped. */
  async reload(): Promise<void> {
    if (this.dirty) return;
    this.doc?.destroy(); this.doc = undefined; this.sheet.replaceChildren();
    this.edits = this.saved = this.kept = 0; this.elsewhere = false; this.recovered = undefined;
    await this.load(this.readOnly);
  }

  /** Stops an opening that takes too long. */
  stop(): void { this.stopped = true; }

  // ---- Writing ----
  /** Takes in a word still being composed, so it counts as unsaved before it is asked whether anything is. */
  settle(): void { this.doc?.settle(); }

  private changed(): void {
    this.edits++; this.broughtBack = undefined;
    // Not put off by further typing, or a person who never pauses would never have a copy.
    this.keepTimer ??= setTimeout(() => { this.keepTimer = undefined; void this.keep(); }, Math.max(KEEP_AFTER, this.cost * 10));
    this.wait();
    this.draw();
  }

  /** Saves by itself after a pause, and after two minutes of writing without one. */
  wait(): void {
    clearTimeout(this.saveTimer);
    if (!this.dirty || !this.hooks.autosave()) { this.since = 0; return; }
    this.since ||= Date.now();
    this.saveTimer = setTimeout(() => void this.save(), Math.max(0, Math.min(SAVE_AFTER, this.since + SAVE_LATEST - Date.now())));
  }

  /** The file as it stands now. A page that is out of sight may be closed at any time, so there nothing is put off. */
  private whole(): Uint8Array | Promise<Uint8Array> {
    const doc = this.doc!;
    return doc.later && !document.hidden ? doc.later() : doc.bytes();
  }

  /** Writes the locked safe copy. True when the words are safe, here or in the file. */
  keep(): Promise<boolean> {
    const r = this.keepLine.then(async () => {
      if (!this.doc || this.readOnly || !this.dirty || this.kept === this.edits) return true;
      if (!this.may()) return false;
      try {
        const n = this.edits, t = Date.now(), bytes = await this.whole(); this.cost = Date.now() - t;
        await call('draft.keep', { key: this.key, id: this.id, parent: this.parent, name: this.name, base: this.base, bytes });
        this.drafted = true; this.kept = n; this.draw();
        this.keepError = '';
        await this.dropOld().catch(() => {});
        return true;
      } catch (e) { this.keepError = words(e); this.draw(); return false; }
    });
    this.keepLine = r.catch(() => {});
    return r;
  }

  private async dropOld(): Promise<void> {
    while (this.old.length) { await call('draft.drop', { key: this.old[0] }); this.old.shift(); }
  }

  private drop(): Promise<void> {
    const r = this.keepLine.then(async () => {
      // Words written while the save ran still need their copy.
      if (this.dirty || this.held) return;
      if (this.drafted) { await call('draft.drop', { key: this.key }); this.drafted = false; }
      await this.dropOld();
    });
    this.keepLine = r.catch(() => {});
    return r.catch(() => {});
  }

  /** Lets go of a safe copy that was held back. */
  release(): Promise<void> { this.held = false; return this.drop(); }

  /** Saves into the file as a new version. True when the file holds everything written before the call. */
  save(): Promise<boolean> {
    const r = this.saveLine.then(() => this.write());
    this.saveLine = r.catch(() => {});
    return r;
  }

  private async write(): Promise<boolean> {
    clearTimeout(this.saveTimer);
    if (!this.doc || this.readOnly || !this.dirty) return true;
    if (!this.may()) return false;
    this.saving = true; this.draw();
    await this.keep();
    try {
      const n = this.edits, bytes = await this.whole(), dot = this.name.lastIndexOf('.');
      const stem = dot > 0 ? this.name.slice(0, dot) : this.name, end = dot > 0 ? this.name.slice(dot) : '';
      const other = `${stem.slice(0, 180)} (${tp('my changes', '我嘅改動')})${end}`;
      const r = await call<{ id: string; version: string; kept: boolean }>('write', { id: this.id, base: this.base, name: other, bytes });
      this.saved = n; this.base = r.version; this.savedAt = Date.now(); this.saveError = ''; this.elsewhere = false; this.recovered = undefined; this.since = 0;
      if (r.kept) {
        const from = this.id;
        this.bothKept = { name: this.name, id: from }; this.id = r.id;
        const item = await call<Full | null>('item', { id: r.id }).catch(() => null);
        if (item) { this.name = item.name; this.parent = item.parent ?? 'root'; }
        this.hooks.moved(from, r.id);
      }
      if (this.dirty) { this.kept = -1; void this.keep(); this.wait(); } else await this.drop();
      return true;
    } catch (e) { this.saveError = words(e); return false; }
    finally { this.saving = false; this.draw(); }
  }

  /** The list of files changed. Looks whether this one still is what was opened. */
  async look(): Promise<void> {
    await this.saveLine;
    if (this.phase !== 'ready' || !this.may()) return;
    const version = this.base, item = await call<Full | null>('item', { id: this.id }).catch(() => undefined);
    if (item === undefined || version !== this.base || this.saving) return;
    const elsewhere = !item || item.trash || item.version !== this.base;
    if (item && (item.name !== this.name || (item.parent ?? 'root') !== this.parent)) { this.name = item.name; this.parent = item.parent ?? 'root'; this.draw(); }
    if (elsewhere !== this.elsewhere) { this.elsewhere = elsewhere; this.draw(); }
  }

  // ---- Versions ----
  async versions(): Promise<Version[]> { const file = this.id; return ((await call<Full | null>('item', { id: file }))?.history ?? []).map((v) => ({ ...v, file })); }
  private async readVersion(v: Pick<Version, 'id' | 'file'>): Promise<Uint8Array> { return new Uint8Array(await call<Uint8Array>('read', { id: v.file, version: v.id })); }

  /** Shows an earlier version, read only. What is being written stays as it is behind it. */
  async show(v: Version): Promise<void> {
    await this.save();
    const sheet = document.createElement('div'); sheet.className = 'dx-page';
    const bytes = await this.readVersion(v);
    await this.engine!.ready?.(bytes, this.name);
    const doc = this.engine!.open(bytes, this.name, sheet, { readOnly: true, onChange: () => {}, ask: this.hooks.ask });
    this.back(); this.peek = { version: v, doc, sheet }; this.sheet.hidden = true; this.draw();
  }
  back(): void { this.peek?.doc.destroy(); this.peek = undefined; this.sheet.hidden = false; this.draw(); }

  /** Makes an earlier version the current one. Refused while there are words that could not be saved. */
  async bringBack(version: string, file = this.id): Promise<boolean> {
    if (!(await this.save()) || this.dirty) return false;
    const was = this.base;
    // The words may live in a second file by now. That one gets what the version of the first one says.
    if (file === this.id) await call('bringBack', { id: this.id, version });
    else await call('write', { id: this.id, name: this.name, bytes: await this.readVersion({ id: version, file }) });
    this.back(); await this.reload(); this.broughtBack = was; this.draw();
    return true;
  }

  async copyVersion(v: Version, name: string): Promise<string> {
    return (await call<{ id: string }>('write', { parent: this.parent, name, bytes: await this.readVersion(v) })).id;
  }

  /** Drops what is unsaved, on the person's word. */
  async discard(): Promise<void> {
    this.saved = this.edits; clearTimeout(this.keepTimer); this.keepTimer = undefined; clearTimeout(this.saveTimer);
    await this.drop();
    await this.reload();
  }

  destroy(): void {
    this.stopped = true; clearTimeout(this.keepTimer); clearTimeout(this.saveTimer);
    letGo(this.key);
    this.back(); this.doc?.destroy(); this.doc = undefined; this.sheet.replaceChildren();
  }
}
