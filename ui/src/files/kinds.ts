// What a file is, by its name: its icon, its colour, its group, and what the app can show of it.
import { tp } from '../i18n';
export type Group = 'picture' | 'video' | 'audio' | 'document' | 'sheet' | 'slides' | 'pdf' | 'text' | 'code' | 'archive' | 'other';
interface Sort { icon: string; tone: string; en: string; yue: string; ext: string[] }
export const GROUPS: Record<Group, Sort> = {
  picture: { icon: 'image', tone: 'red', en: 'Pictures', yue: '圖片', ext: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'svg', 'tif', 'tiff', 'ico', 'raw', 'dng', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2', 'raf', 'pef'] },
  video: { icon: 'movie', tone: 'red', en: 'Video', yue: '影片', ext: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'mpg', 'mpeg', '3gp'] },
  audio: { icon: 'headphones', tone: 'red', en: 'Audio', yue: '聲音', ext: ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'opus', 'aac', 'wma', 'mid'] },
  pdf: { icon: 'picture_as_pdf', tone: 'red', en: 'PDF', yue: 'PDF', ext: ['pdf'] },
  document: { icon: 'description', tone: 'blue', en: 'Documents', yue: '文件', ext: ['docx', 'doc', 'odt', 'rtf', 'pages', 'epub', 'mobi', 'eml'] },
  sheet: { icon: 'table_chart', tone: 'green', en: 'Sheets', yue: '試算表', ext: ['xlsx', 'xls', 'ods', 'csv', 'tsv', 'numbers', 'parquet'] },
  slides: { icon: 'slideshow', tone: 'amber', en: 'Slides', yue: '簡報', ext: ['pptx', 'ppt', 'odp', 'key'] },
  text: { icon: 'article', tone: 'blue', en: 'Text', yue: '文字', ext: ['txt', 'md', 'markdown', 'log', 'srt', 'vtt', 'tex'] },
  code: { icon: 'code', tone: 'blue', en: 'Code', yue: '程式碼', ext: ['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'jsonl', 'html', 'htm', 'css', 'scss', 'py', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'cs', 'rb', 'php', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'sql', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'env', 'lua', 'r', 'dart', 'vue', 'svelte', 'gradle', 'dockerfile', 'gitignore'] },
  archive: { icon: 'folder_zip', tone: 'grey', en: 'Archives', yue: '壓縮檔', ext: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'zst', 'br', 'lz4', 'iso', 'jar', 'apk'] },
  other: { icon: 'draft', tone: 'grey', en: 'Other files', yue: '其他檔案', ext: [] },
};
const BY = new Map<string, Group>(Object.entries(GROUPS).flatMap(([g, s]) => s.ext.map((e) => [e, g as Group] as const)));
export const extOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? (/^dockerfile$/i.test(name) ? 'dockerfile' : '');
export const groupOf = (name: string): Group => BY.get(extOf(name)) ?? 'other';
const ONE: Partial<Record<Group, [string, string]>> = { picture: ['Picture', '圖片'], document: ['Document', '文件'], sheet: ['Sheet', '試算表'], archive: ['Archive', '壓縮檔'], other: ['File', '檔案'] };
/** What one thing is, in words: "Video, MP4". */
export const kindOf = (x: { kind: string; name: string }): string => { if (x.kind === 'folder') return tp('Folder', '資料夾'); const g = groupOf(x.name), w = ONE[g] ?? [GROUPS[g].en, GROUPS[g].yue], e = extOf(x.name).toUpperCase(); return `${tp(...w)}${e && e !== w[0].toUpperCase() ? `, ${e}` : ''}`; };
export const iconFor = (x: { kind: string; name: string }): string => (x.kind === 'folder' ? 'folder' : GROUPS[groupOf(x.name)].icon);
let ownTone: (color: string) => void = () => {};
/** Told of every folder colour that is shown, so that one without a name can be given its rule. */
export const onOwnTone = (f: typeof ownTone): void => { ownTone = f; };
export const toneFor = (x: { kind: string; name: string; color?: string }): string => (x.kind === 'folder' ? (ownTone(x.color ?? ''), x.color || 'folder') : GROUPS[groupOf(x.name)].tone);

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml', ico: 'image/x-icon', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', pdf: 'application/pdf' };
export const mimeOf = (name: string): string => MIME[extOf(name)] ?? (['text', 'code'].includes(groupOf(name)) || extOf(name) === 'csv' ? 'text/plain' : 'application/octet-stream');
export type Shows = 'picture' | 'video' | 'audio' | 'pdf' | 'text' | 'office' | 'sheet' | 'slides' | 'archive' | 'raw' | 'font' | 'mail' | 'sniff';
const BY_END: Partial<Record<Shows, string[]>> = {
  raw: ['raw', 'dng', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2', 'raf', 'pef'], office: ['docx', 'odt', 'rtf', 'epub'], sheet: ['xlsx', 'ods', 'parquet'], slides: ['pptx', 'odp'],
  archive: ['zip', 'jar', 'apk', 'tar', 'tgz', 'gz', '7z', 'zst'], font: ['ttf', 'otf', 'ttc', 'woff', 'woff2'], mail: ['eml'],
};
/** How the app itself shows a file. Every file has a way; 'sniff' looks at its first bytes to choose one. */
export function shows(name: string): Shows {
  const e = extOf(name), g = groupOf(name);
  if (g === 'picture' && MIME[e]) return 'picture'; if (g === 'video' && MIME[e]) return 'video'; if (g === 'audio' && MIME[e]) return 'audio'; if (g === 'pdf') return 'pdf';
  if (g === 'text' || g === 'code' || e === 'csv' || e === 'tsv') return 'text';
  return (Object.keys(BY_END) as Shows[]).find((how) => BY_END[how]!.includes(e)) ?? 'sniff';
}
export const FOLDER_COLORS: [string, string, string][] = [['', 'Plain', '普通'], ['red', 'Red', '紅'], ['orange', 'Orange', '橙'], ['amber', 'Yellow', '黃'], ['green', 'Green', '綠'], ['teal', 'Teal', '青'], ['blue', 'Blue', '藍'], ['purple', 'Purple', '紫'], ['pink', 'Pink', '粉紅'], ['rainbow', 'Rainbow', '彩虹']];
