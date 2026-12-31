// Bytes the page made (a converted file) go into the folder for saved files. The page gives a name only:
// never a folder, and nothing that is there already is written over.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
/** Room for a number in the name: file systems stop at 255. */
const LONGEST = 200;

/** A name that is a plain file name on Windows and Linux. */
export function cleanName(name) {
  let n = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  if (!n) return 'File';
  if (RESERVED.test(n.split('.')[0].trimEnd())) n = `_${n}`;
  const [stem, ends] = parts(n);
  let kept = Array.from(stem);
  while (kept.length > 1 && Buffer.byteLength(kept.join('') + ends) > LONGEST) kept.pop();
  return kept.join('') + ends;
}
/** `a.tar.gz` is `a` and `.tar.gz`, so the number goes before both. */
function parts(n) {
  const ends = /(?:\.tar)?\.[^.]{1,16}$/i.exec(n.slice(1))?.[0] ?? '';
  return [n.slice(0, n.length - ends.length), ends];
}

/** Writes and gives back the full path, with " (2)" and so on when the name is taken. */
export async function saveMade(folder, name, bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error('The file could not be saved.');
  const [stem, ends] = parts(cleanName(name));
  await mkdir(folder, { recursive: true });
  for (let i = 1; i <= 10_000; i++) {
    const path = join(folder, i === 1 ? stem + ends : `${stem} (${i})${ends}`);
    try { await writeFile(path, bytes, { flag: 'wx' }); return path; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('The file could not be saved.');
}
