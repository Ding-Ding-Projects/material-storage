// A file as the previews see it: its size, and parts of it on request, so that a large file is never
// read whole just to be looked at. Everything read here is hostile, so every reader states its limits.
import { tp } from '../../i18n';
import { bytes } from '../../kit/format';
import { call, Full, Item } from '../client';

export interface Src { name: string; size: number; read(from: number, length: number): Promise<Uint8Array> }

export const source = (x: { id: string; name: string; size: number }, version?: string): Src => ({
  name: x.name, size: x.size,
  read: async (from, length) => (length > 0 && from < x.size ? call<Uint8Array>('read', { id: x.id, from, length, version }) : new Uint8Array(0)),
});

/** What the storage says now about a file, or about one older version of it. The size a list gave may be old,
 *  and a text read by an old size would be cut off. */
export async function told(id: string, version?: string): Promise<Item> {
  const it = await call<Full | null>('item', { id });
  if (!it) throw new Error(tp('That is not there any more.', '嗰樣嘢已經唔喺度。'));
  if (!version) return it;
  const v = it.history?.find((h) => h.id === version);
  if (!v) throw new Error(tp('That version is not there.', '冇嗰個版本。'));
  return { ...it, size: v.size, mtime: v.mtime, version };
}

// Each says which it is as well, so that one made in the worker, which has no settings, can be made again
// here in the person's language.
export type Why = 'damaged' | 'tooLarge' | 'locked' | 'packed';
const because = (why: Why, message: string, most?: number): Error => Object.assign(new Error(message), { why, most });
export const damaged = (): Error => because('damaged', tp('This file is damaged, or it is not what its name says.', '呢個檔壞咗，或者同個名講嘅唔同。'));
export const tooLarge = (most: number): Error => because('tooLarge', tp(`This file is too large to show here. The limit is ${bytes(most)}.`, `呢個檔太大，呢度顯示唔到。上限係 ${bytes(most)}。`), most);
export const locked = (): Error => because('locked', tp('This file is locked with a password, so it cannot be shown.', '呢個檔有密碼鎖住，顯示唔到。'));
export const packed = (): Error => because('packed', tp('Part of this file is packed in a way that cannot be read here.', '呢個檔有部分嘅壓縮方法，呢度讀唔到。'));
export const again = (why: Why, most = 0): Error => (why === 'tooLarge' ? tooLarge(most) : why === 'locked' ? locked() : why === 'packed' ? packed() : damaged());

export async function whole(s: Src, most: number): Promise<Uint8Array> {
  if (s.size > most) throw tooLarge(most);
  return s.read(0, s.size);
}

/** A name from inside a file, short enough to show, with its ending kept. A new string: a slice would hold on
 *  to the whole of the long one. */
export function clip(name: string): string {
  return name.length <= 300 ? name : new TextDecoder().decode(new TextEncoder().encode(`${name.slice(0, 180)}…${name.slice(-100)}`));
}

export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
