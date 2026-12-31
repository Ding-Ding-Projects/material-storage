// A finished file from the worker, handed to the browser or to the phone.
import { tp } from '../i18n';
export async function saved({ name, blob, to }: { name: string; blob: Blob; to?: { share?: boolean } }): Promise<void> {
  if ((globalThis as any).Capacitor?.isNativePlatform?.()) { const { hand } = await import('./phone'); await hand(name, blob, !!to?.share); return; }
  const file = to?.share ? new File([blob], name, { type: blob.type || typeOf(name) }) : undefined;
  if (file && navigator.canShare?.({ files: [file] })) {
    // A browser only shares right after a press, and making the file took a while.
    const { dialog } = await import('../ui'); if ((await dialog(name, tp('The file is ready. The app you pick gets it without the lock.', '個檔案準備好。你揀嘅程式會收到冇上鎖嘅檔案。'), [{ label: tp('Cancel', '取消'), value: 'no' }, { label: tp('Share', '分享'), value: 'ok', primary: true }])) === 'ok') await navigator.share({ files: [file] }).catch(() => {}); return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', zip: 'application/zip', '7z': 'application/x-7z-compressed', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
export const typeOf = (name: string): string => TYPES[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
/** Whether this device can hand a file to another app. */
export const canHand = (): boolean => { if ((globalThis as any).Capacitor?.isNativePlatform?.()) return true; try { return !!navigator.canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] }) && matchMedia('(pointer: coarse)').matches; } catch { return false; } };
