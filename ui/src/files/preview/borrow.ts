// Kinds the page cannot read itself (HEIC, TIFF, some video, some camera raw) are turned into ones it can by
// a program already on the computer, through the desktop app.
import { askBridge, canAct } from '../../bridge';
import { tp } from '../../i18n';
import { mimeOf } from '../kinds';
import { Src, whole } from './source';

export type Borrowed = 'heic' | 'tiff' | 'raw' | 'mkv';
const MOST = 200_000_000;
const NEEDS: Record<Borrowed, [string, string, string]> = {
  heic: ['png', 'a picture reader (on Windows, "HEIF Image Extensions" from the Microsoft Store)', '圖片讀取器（Windows 可以喺 Microsoft Store 裝「HEIF Image Extensions」）'],
  tiff: ['png', 'a picture reader such as ImageMagick', '圖片讀取器，例如 ImageMagick'],
  raw: ['jpeg', 'a picture reader (on Windows, "Raw Image Extension" from the Microsoft Store)', '圖片讀取器（Windows 可以喺 Microsoft Store 裝「Raw Image Extension」）'],
  mkv: ['mp4', 'FFmpeg', 'FFmpeg'],
};

export async function borrow(s: Src, from: Borrowed): Promise<string> {
  const [to, en, yue] = NEEDS[from];
  if (!canAct()) throw new Error(tp('This kind of file needs the desktop app, which can use programs on the computer to show it.', '呢種檔要用桌面版先睇到，因為要借電腦上面嘅程式。'));
  const status = await askBridge({ op: 'conv-status' });
  const here = status.ok ? JSON.parse(status.output || '{}') as Record<string, unknown> : {};
  if (!here[from]) throw new Error(tp(`This computer cannot read this kind of file yet. It needs ${en}.`, `呢部電腦仲讀唔到呢種檔，要有${yue}。`));
  const r = await askBridge({ op: 'conv-file', data: await whole(s, MOST), from, to });
  if (!r.ok || !r.data) throw new Error(r.error || tp('The file could not be read.', '讀唔到個檔。'));
  return URL.createObjectURL(new Blob([r.data as BlobPart], { type: mimeOf(`x.${to}`) }));
}
