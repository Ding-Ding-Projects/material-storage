// The engine behind the slide editor: open a .pptx or .odp, draw it, change it, save it.
import { encodeBase64 } from '../../tools/bytes';
import { Package, sniff, LIMITS } from './package';
import { Pptx } from './pptx';
import { Odp } from './odp';
import { Clip, Command, Format, Result, Slide, fail } from './model';

export * from './model';
export { LIMITS } from './package';
export { draw, drawItem, frame, write } from './draw';
export { mount, type Stage, type StageOptions } from './stage';

export class Deck {
  private cache = new Map<number, Slide>();
  private pictures = new Map<Uint8Array, string>();
  private listeners = new Set<() => void>();
  private page?: { width: number; height: number };
  constructor(readonly kind: 'pptx' | 'odp', readonly name: string, private pkg: Package, private format: Format) {}
  private get size() { return (this.page ??= this.format.size()); }
  get width(): number { return this.size.width; }
  get height(): number { return this.size.height; }
  get count(): number { return this.format.count(); }
  slide(index: number): Slide {
    let s = this.cache.get(index);
    if (!s) this.cache.set(index, (s = this.format.slide(index)));
    return s;
  }
  get slides(): Slide[] { return Array.from({ length: this.count }, (_, i) => this.slide(i)); }
  layouts() { return this.format.layouts(); }
  /** True when the file carries macros. They are kept as they are and never run. */
  get hasMacros(): boolean { return this.pkg.names().some((n) => /(^|\/)vbaProject\.bin$/i.test(n) || /^(Basic|Scripts)\//.test(n)); }
  /** A picture of the package as an address a page can show, with nothing fetched. */
  picture(part: string): string | undefined {
    const bytes = this.pkg.bytes(part);
    if (!bytes || bytes.length > LIMITS.picture) return undefined;
    let url = this.pictures.get(bytes);
    if (url === undefined) { const kind = sniff(bytes); this.pictures.set(bytes, (url = kind ? `data:${kind.type};base64,${encodeBase64(bytes)}` : '')); }
    return url || undefined;
  }
  private changed(): void { this.cache.clear(); this.page = undefined; for (const l of this.listeners) l(); }
  /** Called after every command, undo and redo. Returns the way to stop. */
  listen(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  /** Commands that follow each other under one `join` are one step of undo. */
  run(command: Command, join?: string): Result { return this.runAll([command], join)[0]; }
  /** Several commands as one step of undo. When one of them cannot be done, none is. */
  runAll(commands: Command[], join?: string): Result[] {
    const results = this.pkg.change(() => commands.map((c) => { this.pkg.stale(); return this.format.apply(c); }), () => this.format.checkText(), join);
    this.changed();
    return results;
  }
  /** Takes up one thing, to be put down with `paste`, also after the thing itself is gone. */
  clip(slide: number, id: string): Clip { return this.format.clip(slide, id); }
  /** The step that `undo` takes back and the one that `redo` brings again, for those who keep something beside it. */
  get last(): object | undefined { return this.pkg.last; }
  get next(): object | undefined { return this.pkg.next; }
  get canUndo(): boolean { return this.pkg.canUndo; }
  get canRedo(): boolean { return this.pkg.canRedo; }
  undo(): boolean { const done = this.pkg.undo(); if (done) this.changed(); return done; }
  redo(): boolean { const done = this.pkg.redo(); if (done) this.changed(); return done; }
  save(): Uint8Array { return this.pkg.zip(); }
}

/** Open a presentation. What is in it decides the kind; the name is only for messages. */
export function open(bytes: Uint8Array, name = ''): Deck {
  const pkg = new Package(bytes);
  const odp = pkg.has('content.xml') && pkg.has('mimetype');
  if (odp && !/presentation/.test(new TextDecoder().decode(pkg.bytes('mimetype')))) throw fail('This is an OpenDocument file, but not a presentation.', '呢個係 OpenDocument 檔案，但唔係簡報。');
  if (!odp && !pkg.has('[Content_Types].xml')) throw fail('This is not a presentation: it is neither a .pptx nor an .odp.', '呢個唔係簡報：唔係 .pptx，亦唔係 .odp。');
  const deck = new Deck(odp ? 'odp' : 'pptx', name, pkg, odp ? new Odp(pkg) : new Pptx(pkg));
  // A deck whose first slide cannot be read is refused now rather than half shown.
  if (deck.count) deck.slide(0);
  return deck;
}
export const save = (deck: Deck): Uint8Array => deck.save();
