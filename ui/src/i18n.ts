// Copy for English and Hong Kong Cantonese. Each entry may carry several wordings, ordered from
// fully serious (funny level 1) to most playful (level 5). The facts in every wording are the same.
import { settings } from './settings';
import { SHELL } from './i18n-shell';
import { SETTINGS_COPY } from './i18n-settings';
import { RECORDS_COPY } from './i18n-records';
import { WORKSPACE_COPY } from './i18n-workspace';
import { MODERN_COPY } from './i18n-modern';
import { MOTION_COPY } from './i18n-motion';
import { PERSONAL_COPY } from './i18n-personal';
import { API_COPY } from './i18n-api';
import { FILES_COPY } from './files/copy';

type Variants = string | string[];
interface Entry { en: Variants; yue: Variants }

const S: Record<string, Entry> = {
  'nav.home': { en: 'Home', yue: '主頁' },
  'catalog.group.work': { en: 'Work', yue: '做嘢' },
  'catalog.group.files': { en: 'Files', yue: '檔案' },
  'catalog.group.mine': { en: 'Make it yours', yue: '自訂' },
  'catalog.group.app': { en: 'This app', yue: '呢個程式' },
  'nav.settings': { en: 'Settings', yue: '設定' },
  'nav.help': { en: 'Help', yue: '幫助' },
  'nav.changelog': { en: 'Changelog', yue: '更新紀錄' },
  'nav.history': { en: 'History', yue: '歷史' },
  'nav.extensions': { en: 'Extensions', yue: '擴充' },
  'nav.tools': { en: 'Tools', yue: '工具' },
  'tools.connect': { en: 'Connect Claude and Codex', yue: '接駁 Claude 同 Codex' },
  'tools.writer': { en: 'Writer', yue: '寫字' },
  'tools.regex': { en: 'Regex builder', yue: 'Regex 砌機' },
  'tools.colour': { en: 'Colour picker', yue: '揀色' },
  'tools.disks': { en: 'Virtual disks', yue: '虛擬磁碟' },
  'tools.vms': { en: 'Test machines', yue: '測試機' },
  'tools.pack': { en: 'Quick pack', yue: '快速打包' },
  'tools.installer': { en: 'Installer builder', yue: '安裝程式製作' },
  'tools.converter': { en: 'File converter', yue: '檔案轉換' },
  'tools.base64': { en: 'Base64', yue: 'Base64' },
  'tools.types': { en: 'Make types', yue: '整類型' },
  'tools.web': { en: 'Web app builder', yue: '網站整作台' },
  'tools.servers': { en: 'Minecraft servers', yue: 'Minecraft 伺服器' },
  'tools.proxmox': { en: 'Proxmox', yue: 'Proxmox' },
  'tools.ssh': { en: 'SSH', yue: 'SSH' },
  'tools.machines': { en: 'Machine tools', yue: '機器工具' },
  'tools.json': { en: 'JSON editor', yue: 'JSON 編輯器' },
  // Host pages: account and connections.
  'nav.account': { en: 'Account', yue: '帳戶' },
  'loading': { en: ['Loading', 'Loading', 'Loading', 'Fetching it now', 'Asking nicely'], yue: ['載入中', '載入中', '載入中', '去緊攞', '好有禮貌咁問緊'] },
  'action.retry': { en: 'Try again', yue: '再試' },
  'action.open': { en: 'Open', yue: '打開' },
  'action.close': { en: 'Close', yue: '關閉' },
  'action.copy': { en: 'Copy', yue: '複製' },
  'action.copied': { en: 'Copied', yue: '已複製' },
  'action.search': { en: 'Search', yue: '搜尋' },
  'action.save': { en: 'Save', yue: '儲存' },
  'action.cancel': { en: 'Cancel', yue: '取消' },
  'action.export': { en: 'Export', yue: '匯出' },
  'action.openEveryTab': { en: 'Open every tab', yue: '打開所有分頁' },
  'palette.placeholder': { en: 'Search files, pages, settings and actions', yue: '搜尋檔案、頁面、設定同動作' },
  'confusion.title': { en: 'What the app is doing right now', yue: '程式而家做緊乜' },
};

for (const [key, [en, yue]] of Object.entries({ ...SHELL, ...SETTINGS_COPY, ...MODERN_COPY, ...MOTION_COPY, ...RECORDS_COPY, ...WORKSPACE_COPY, ...PERSONAL_COPY, ...API_COPY, ...FILES_COPY })) S[key] = { en, yue };

export function level(lang: 'en' | 'yue'): number {
  const s = settings.effective();
  return s.schoolMode ? 1 : lang === 'en' ? s.funnyEn : s.funnyYue;
}

function pickVariant(v: Variants, lvl: number): string {
  if (typeof v === 'string') return v;
  return v[Math.min(v.length - 1, Math.max(0, lvl - 1))];
}

export function tr(key: string, lang: 'en' | 'yue'): string {
  const e = S[key];
  if (!e) return key;
  return pickVariant(e[lang], level(lang));
}

/** A renamed School mode is only ever called by the chosen name. */
function renamed(text: string): string {
  const name = settings.effective().schoolModeName;
  // In the iPhone app a long touch does what the right button does on a computer.
  if (typeof document !== 'undefined' && document.documentElement.dataset.shell === 'ios') text = text.replace(/\bRight-click\b(?! and)/g, 'Touch and hold').replace(/\bright-click it\b/g, 'touch and hold it').replace(/\bright-click menu\b/g, 'menu').replace(/按右鍵/g, '撳住').replace(/右鍵選單/g, '選單');
  return name === 'School mode' ? text : text.replace(/School mode|學校模式/g, () => name);
}

/* A person's own words for things are put in by own-words.ts, where a text reaches the screen, and not here. */
/** Text written where it is used, as an English and a Cantonese wording (or five of each). */
export function tp(en: Variants, yue: Variants): string {
  const s = settings.effective();
  const mode = s.schoolMode ? 'en' : s.language;
  const english = renamed(pickVariant(en, level('en')));
  if (mode === 'en') return english;
  const cantonese = renamed(pickVariant(yue, level('yue')));
  return mode === 'yue' ? cantonese : `${english} · ${cantonese}`;
}

/** The text to show for a key in the current language mode. */
export function t(key: string): string {
  const s = settings.effective();
  const mode = s.schoolMode ? 'en' : s.language;
  const en = renamed(tr(key, 'en'));
  if (mode === 'en') return en;
  const yue = renamed(tr(key, 'yue'));
  if (mode === 'yue') return yue;
  return `${en} · ${yue}`;
}

/** t() with {name} placeholders filled in. */
export function tf(key: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce((text, [name, value]) => text.split(`{${name}}`).join(String(value)), t(key));
}

/** Bilingual parts, so a layout can show the secondary label smaller. */
export function tParts(key: string): { primary: string; secondary?: string } {
  const s = settings.effective();
  const mode = s.schoolMode ? 'en' : s.language;
  if (mode === 'en') return { primary: tr(key, 'en') };
  if (mode === 'yue') return { primary: tr(key, 'yue') };
  return { primary: tr(key, 'en'), secondary: tr(key, 'yue') };
}

export function hasKey(key: string): boolean {
  return key in S;
}

export const allKeys = Object.keys(S);
