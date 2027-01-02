// The windows of the drive are the screens every app of ours has (ui/), with the pages of the drive added.
// Nothing in ui/ is changed for that: two of its files are read with a few lines more.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
const here = dirname(fileURLToPath(import.meta.url)), ui = resolve(here, '../../ui'), at = (p: string) => resolve(ui, 'src', p).replace(/\\/g, '/');
const swap = (code: string, from: string | RegExp, to: string) => { const out = code.replace(from, to as any); if (out === code) throw new Error(`ui/ changed: "${from}" is not there any more`); return out; };
const MORE: Record<string, (c: string) => string> = {
  [at('shell.ts')]: (c) => swap(swap(c, /case 'drives': return drivesPage\((.*?)\);/, "case 'drives': return drivesPage($1); default: { const more = drivePage(l.name, l.params); if (more) return more; } break; }\n  switch (l.name) {"), "import { drivesPage } from './files/drives';", "import { drivesPage } from './files/drives';\nimport { drivePage } from '@drive/pages';"),
  [at('pages.ts')]: (c) => swap(swap(c, "export const PAGES: Page[] = [", "export const PAGES: Page[] = [\n  { id: 'drive', key: 'nav.drive', icon: 'hard_drive', group: 'files' }, { id: 'uploads', key: 'nav.uploads', icon: 'cloud_upload', group: 'files' }, { id: 'lost', key: 'nav.lost', icon: 'health_and_safety', group: 'files' }, { id: 'keep', key: 'nav.keep', icon: 'folder_managed', group: 'files' }, { id: 'backup', key: 'nav.backup', icon: 'home_storage', group: 'files' }, { id: 'asks', key: 'nav.asks', icon: 'contact_support', group: 'files' }, { id: 'back', key: 'nav.back', icon: 'settings_backup_restore', group: 'files' }, { id: 'drive-settings', key: 'nav.driveSettings', icon: 'tune', group: 'app' },"), /export const RAIL = \[[^\]]*\]/, "export const RAIL = ['drive', 'uploads', 'files', 'keep', 'backup', 'lost', 'asks', 'drive-settings']").replace(/\n\s*\{ id: 'drives'[^\n]*/, '').replace(/\n\s*\{ id: 'host'[^\n]*/, '').replace(/export const BOTTOM_BAR = \[[^\]]*\]/, "export const BOTTOM_BAR = ['drive', 'uploads', 'files', 'asks']"),
  // The drive comes in the same releases as the app. The older ones named drive-v are its own.
  [at('records/releases.ts')]: (c) => swap(swap(c, '/^desktop-v(', '/^(?:desktop|drive)-v('), "!names.includes('RELEASES') || !names.some((n) => n.endsWith('-full.nupkg'))", "!names.includes('SHA256SUMS.txt') || !names.includes('Material-Storage-Drive-' + m[1] + '-Setup.exe')"),
  [at('files/copy.ts')]: (c) => swap(c, "'nav.files': ['My files', '我的檔案'],", "'nav.files': ['My files', '我的檔案'], 'nav.drive': ['Overview', '概覽'], 'nav.uploads': ['Uploads', '上載'], 'nav.lost': ['If this disk is lost', '如果冇咗隻碟'], 'nav.keep': ['Folders', '資料夾'], 'nav.backup': ['Backup', '備份'], 'nav.asks': ['Questions', '問題'], 'nav.back': ['Getting files back', '攞返啲檔案'], 'nav.driveSettings': ['Drive settings', '磁碟設定'],"),
};
export default defineConfig({
  root: here, base: './', publicDir: resolve(ui, 'public'), worker: { format: 'es' as const },
  resolve: { alias: { '@drive/pages': resolve(here, 'src/pages.ts') } },
  plugins: [{ name: 'pages-of-the-drive', enforce: 'pre', transform(code: string, id: string) { const f = MORE[id.replace(/\\/g, '/').replace(/\?.*$/, '')]; return f ? { code: f(code), map: null } : undefined; } }],
  build: { target: 'es2022', outDir: resolve(here, 'dist'), emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500, rollupOptions: { input: { index: resolve(here, 'index.html'), small: resolve(here, 'small.html'), setup: resolve(here, 'setup.html') } } },
  server: { fs: { allow: [resolve(here, '../..')] } },
  define: { __DRIVE__: JSON.stringify(JSON.parse(readFileSync(resolve(here, '../vcpkg.json'), 'utf8')).version) },
} as any);
