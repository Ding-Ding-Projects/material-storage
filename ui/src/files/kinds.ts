// What a file is, by its name: its icon, its colour, its group, and what the app can show of it.
export type Group = 'picture' | 'video' | 'audio' | 'document' | 'sheet' | 'slides' | 'pdf' | 'text' | 'code' | 'archive' | 'other';
interface Sort { icon: string; tone: string; en: string; yue: string; ext: string[] }
export const GROUPS: Record<Group, Sort> = {
  picture: { icon: 'image', tone: 'red', en: 'Pictures', yue: '圖片', ext: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'svg', 'tif', 'tiff', 'ico', 'raw', 'dng', 'cr2', 'nef'] },
  video: { icon: 'movie', tone: 'red', en: 'Video', yue: '影片', ext: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'mpg', 'mpeg', '3gp'] },
  audio: { icon: 'headphones', tone: 'red', en: 'Audio', yue: '聲音', ext: ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'opus', 'aac', 'wma', 'mid'] },
  pdf: { icon: 'picture_as_pdf', tone: 'red', en: 'PDF', yue: 'PDF', ext: ['pdf'] },
  document: { icon: 'description', tone: 'blue', en: 'Documents', yue: '文件', ext: ['docx', 'doc', 'odt', 'rtf', 'pages', 'epub', 'mobi'] },
  sheet: { icon: 'table_chart', tone: 'green', en: 'Sheets', yue: '試算表', ext: ['xlsx', 'xls', 'ods', 'csv', 'tsv', 'numbers', 'parquet'] },
  slides: { icon: 'slideshow', tone: 'amber', en: 'Slides', yue: '簡報', ext: ['pptx', 'ppt', 'odp', 'key'] },
  text: { icon: 'article', tone: 'blue', en: 'Text', yue: '文字', ext: ['txt', 'md', 'markdown', 'log', 'srt', 'vtt', 'tex'] },
  code: { icon: 'code', tone: 'blue', en: 'Code', yue: '程式碼', ext: ['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'jsonl', 'html', 'htm', 'css', 'scss', 'py', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'cs', 'rb', 'php', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'sql', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'env', 'lua', 'r', 'dart', 'vue', 'svelte', 'gradle', 'dockerfile', 'gitignore'] },
  archive: { icon: 'folder_zip', tone: 'grey', en: 'Archives', yue: '壓縮檔', ext: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'xz', 'bz2', 'zst', 'br', 'lz4', 'iso', 'jar'] },
  other: { icon: 'draft', tone: 'grey', en: 'Other files', yue: '其他檔案', ext: [] },
};
const BY = new Map<string, Group>(Object.entries(GROUPS).flatMap(([g, s]) => s.ext.map((e) => [e, g as Group] as const)));
export const extOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? (/^dockerfile$/i.test(name) ? 'dockerfile' : '');
export const groupOf = (name: string): Group => BY.get(extOf(name)) ?? 'other';
export const iconFor = (x: { kind: string; name: string }): string => (x.kind === 'folder' ? 'folder' : GROUPS[groupOf(x.name)].icon);
export const toneFor = (x: { kind: string; name: string; color?: string }): string => (x.kind === 'folder' ? x.color || 'folder' : GROUPS[groupOf(x.name)].tone);

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', pdf: 'application/pdf' };
export const mimeOf = (name: string): string => MIME[extOf(name)] ?? (['text', 'code'].includes(groupOf(name)) || extOf(name) === 'csv' ? 'text/plain' : 'application/octet-stream');
/** How the app itself can show a file, or undefined. */
export function shows(name: string): 'picture' | 'video' | 'audio' | 'pdf' | 'text' | 'office' | undefined {
  const e = extOf(name), g = groupOf(name);
  if (g === 'picture' && MIME[e]) return 'picture'; if (g === 'video' && MIME[e]) return 'video'; if (g === 'audio' && MIME[e]) return 'audio'; if (g === 'pdf') return 'pdf';
  if (g === 'text' || g === 'code' || ['csv', 'tsv'].includes(e)) return 'text'; if (['docx', 'xlsx', 'epub', 'odt', 'ods', 'pptx'].includes(e)) return 'office'; return undefined;
}
export const FOLDER_COLORS: [string, string, string][] = [['', 'Plain', '普通'], ['red', 'Red', '紅'], ['orange', 'Orange', '橙'], ['amber', 'Yellow', '黃'], ['green', 'Green', '綠'], ['teal', 'Teal', '青'], ['blue', 'Blue', '藍'], ['purple', 'Purple', '紫'], ['pink', 'Pink', '粉紅']];
