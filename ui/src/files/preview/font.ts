// The names a font carries in itself, for the specimen. Only the plain kinds (TTF, OTF, TTC) are read; the
// packed web kinds are drawn without names.
const NAMES: Record<number, string> = { 1: 'Family', 2: 'Style', 4: 'Full name', 5: 'Version', 0: 'Copyright', 13: 'Licence' };
/** The same headings in both languages, for the drawing. */
export const FONT_LABELS: Record<string, [string, string]> = { Family: ['Family', '字型家族'], Style: ['Style', '樣式'], 'Full name': ['Full name', '全名'], Version: ['Version', '版本'], Copyright: ['Copyright', '版權'], Licence: ['Licence', '授權'] };

export function fontNames(b: Uint8Array): [string, string][] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map<number, string>();
  try {
    const start = v.getUint32(0) === 0x74746366 ? v.getUint32(12) : 0, tables = v.getUint16(start + 4);
    let at = 0;
    for (let i = 0; i < Math.min(tables, 200); i++) { const e = start + 12 + i * 16; if (v.getUint32(e) === 0x6e616d65) at = v.getUint32(e + 8); }
    if (!at) return [];
    const count = v.getUint16(at + 2), strings = at + v.getUint16(at + 4);
    for (let i = 0; i < Math.min(count, 500); i++) {
      const e = at + 6 + i * 12, platform = v.getUint16(e), id = v.getUint16(e + 6), length = v.getUint16(e + 8), from = strings + v.getUint16(e + 10);
      if (!(id in NAMES) || (platform !== 3 && out.has(id))) continue;
      const text = new TextDecoder(platform === 1 ? 'windows-1252' : 'utf-16be').decode(b.subarray(from, from + Math.min(length, 600)));
      if (text.trim()) out.set(id, text.slice(0, 300));
    }
  } catch { return []; }
  return [1, 2, 4, 5, 0, 13].filter((id) => out.has(id)).map((id) => [NAMES[id], out.get(id)!]);
}
