// Made-up files for the preview tests, and a source that counts how much of a file was asked for.
import { writeZip } from '../src/tools/convert/archive';
import type { Src } from '../src/files/preview/source';

export const b = (s: string) => new TextEncoder().encode(s);
export const zip = (files: Record<string, string | Uint8Array>) => writeZip(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? b(v) : v])));
export function src(name: string, data: Uint8Array): Src & { asked: number } {
  const s = { name, size: data.length, asked: 0, read: async (from: number, length: number) => { const r = data.slice(from, from + length); s.asked += r.length; return r; } };
  return s;
}
/** Bytes that do not pack, the same every run. */
export function noise(n: number): Uint8Array { const out = new Uint8Array(n); let x = 1; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; out[i] = x >>> 16; } return out; }
export const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
export const book = (rows: number) => zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="First" r:id="r1"/><sheet name="<Second>" r:id="r2"/></sheets></workbook>'.replace('"<Second>"', '"&lt;Second&gt;"'),
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/a.xml"/><Relationship Id="r2" Target="/xl/worksheets/b.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>name</t></si><si><r><t>Ch</t></r><r><t>an</t></r></si></sst>',
  'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
  'xl/worksheets/a.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>&lt;img src=x onerror=alert(1)&gt;</t></is></c></row>${Array.from({ length: rows }, (_, i) => `<row r="${i + 2}"><c r="A${i + 2}" t="s"><v>1</v></c><c r="B${i + 2}" s="1"><v>46382</v></c><c r="XFD${i + 2}"><v>1</v></c></row>`).join('')}</sheetData></worksheet>`,
  'xl/worksheets/b.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>',
});
/** jsdom has no addresses for blobs. */
export function blobAddresses(): void { let n = 0; URL.createObjectURL ??= () => `blob:test/${++n}`; URL.revokeObjectURL ??= () => {}; }
