// Copies the built web app into the desktop app. Fails if the web app has not been built.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const from = fileURLToPath(new URL('../../ui/dist', import.meta.url));
const to = fileURLToPath(new URL('../app-ui', import.meta.url));
if (!existsSync(`${from}/index.html`)) { console.error('The web app is not built. Run: npm run build -w ui'); process.exit(1); }
execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/build-facts.mjs', import.meta.url))], { stdio: 'inherit' });
const editor = fileURLToPath(new URL('../../ui/dist-editor', import.meta.url)), editorTo = fileURLToPath(new URL('../app-editor', import.meta.url));
if (!existsSync(`${editor}/index.html`)) { console.error('The text editor is not built. Run: npm run build -w ui'); process.exit(1); }
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
rmSync(editorTo, { recursive: true, force: true });
cpSync(editor, editorTo, { recursive: true });
// The licences of what the editor is made of go with it.
for (const [from, to] of [['tinymce/license.txt', 'tinymce-license.txt'], ['tinymce/notices.txt', 'tinymce-notices.txt'], ['turndown/LICENSE', 'turndown-license.txt'], ['dompurify/LICENSE', 'dompurify-license.txt']]) cpSync(fileURLToPath(new URL(`../../node_modules/${from}`, import.meta.url)), `${editorTo}/${to}`);
execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/licences.mjs', import.meta.url)), `${to}/third-party.txt`], { stdio: 'inherit' });
console.log(`Copied the web app into ${to}`);
