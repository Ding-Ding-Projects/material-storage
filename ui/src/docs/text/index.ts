// The text document engine. `open` reads a file into a model, `save` writes it back keeping whatever was not changed,
// and `mount` (mount.ts) is the plain editor on top. Nothing in a file is ever run or fetched.
import { DocModel } from './model';
import { openDocx, saveDocx } from './docx';
import { openOdt, saveOdt } from './odt';
import { openRtf, saveRtf } from './rtf';
import { part, readZip } from './zip';
import { DocError, LIMITS, tooBig } from './limits';

export * from './model';
export { DocError, LIMITS } from './limits';
export { mount } from './mount';
export type { Current, Editor, Options, Toggle } from './mount';

export function open(bytes: Uint8Array, name: string): DocModel {
  if (bytes.length > LIMITS.file) throw tooBig('its size', '檔案大小');
  if (bytes[0] === 0x7b && bytes[1] === 0x5c && bytes[2] === 0x72 && bytes[3] === 0x74) return openRtf(bytes.slice(), name);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new DocError('This is an old Word file or a locked one, which this editor cannot open.', '呢個係舊式 Word 檔或者上咗鎖嘅檔，呢個編輯器開唔到。');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new DocError('This is not a Word, OpenDocument or rich text file.', '呢個唔係 Word、OpenDocument 或者富文字檔。');
  const zip = readZip(bytes.slice());
  const type = part(zip, 'mimetype');
  if (type && /opendocument\.text/.test(new TextDecoder().decode(type))) return openOdt(zip.bytes, name, zip);
  if (part(zip, 'word/document.xml') || part(zip, '[Content_Types].xml')) return openDocx(zip.bytes, name, zip);
  throw new DocError('This package is not a text document.', '呢個壓縮包唔係文字文件。');
}

export const save = (model: DocModel): Uint8Array => (model.kind === 'docx' ? saveDocx : model.kind === 'odt' ? saveOdt : saveRtf)(model);
