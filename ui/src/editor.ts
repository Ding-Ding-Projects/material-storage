// Opening working copies and exports in the person's own code editor.
import { canMend, mender } from './mend';
import { openModal } from './modal';
import { TemplateResult } from 'lit';
import { html } from './words';
import { t, tp } from './i18n';
import { btn, select } from './c';
import { toast, record } from './ui';
import { editorApi, Editor, Outcome } from './local';

export const whyNoEditor = () => (editorApi() ? '' : t('editor.desktopOnly'));

function report(r: Outcome, again: () => void = () => {}): void {
  const fix = r.ok ? undefined : mender(r.needs);
  if (r.message) toast(r.message, r.ok ? {} : { tone: 'error', timeout: 10000, ...(fix ? { action: fix.label(), onAction: () => void fix.run(again) } : {}) });
}

/** Opens a folder or file of the workspace; the empty path is the workspace itself. */
export async function openInEditor(path = ''): Promise<void> {
  const api = editorApi();
  if (!api) { toast(t('editor.desktopOnly'), { tone: 'error' }); return; }
  const r = await api.open({ path });
  if (r.ok) record('editor', `opened ${path || 'the workspace'}`);
  report(r, () => void openInEditor(path));
}

export async function openExportInEditor(name: string, text: string): Promise<boolean> {
  const api = editorApi();
  if (!api) { toast(t('editor.desktopOnly'), { tone: 'error' }); return false; }
  const r = await api.openExport({ name, text });
  report(r, () => void openExportInEditor(name, text));
  return r.ok;
}

let found: { editors: Editor[]; chosen: string } | null = null;

export function editorSetting(update: () => void): TemplateResult {
  const api = editorApi();
  if (!api) return html`<p class="help">${t('editor.desktopOnly')}</p>`;
  const look = async () => { found = await api.list(); update(); };
  if (!found) { found = { editors: [], chosen: '' }; void look(); }
  const after = async (r: Promise<Outcome>) => { report(await r); await look(); };
  return html`<div class="editor-setting">
    ${found.editors.length
      ? select(t('set.editor'), found.chosen, found.editors.map((e) => [e.id, e.name] as [string, string]), (id) => void after(api.choose(id)))
      : html`<p class="help">${t('editor.none')} ${t('editor.get')}</p>${btn(tp('Get VSCodium', '攞 VSCodium'), () => void after(api.get()), { kind: 'tonal', icon: 'download' })}`}
    <div class="row">${btn(t('editor.lookAgain'), () => void look(), { kind: 'text', icon: 'refresh' })}
      ${btn(t('editor.add'), () => void after(api.add()), { kind: 'outlined', icon: 'add' })}
      ${btn(t('editor.openWorkspace'), () => void openInEditor(), { kind: 'tonal', icon: 'open_in_new', shortcut: 'Ctrl+E' })}</div>
    <p class="help">${t('set.editor.help')}</p></div>`;
}

canMend('editor', { label: () => t('editor.add'), run: (again) => { const m = openModal((x) => html`<div class="sheet-head"><h2>${t('set.editor')}</h2><button class="plain-btn sheet-close" aria-label=${t('action.close')} @click=${() => x.close()}>×</button></div>${editorSetting(() => m.redraw())}<div class="row end">${btn(t('action.retry'), () => { x.close(); again(); }, { kind: 'tonal' })}</div>`, { label: t('set.editor'), className: 'sheet' }); } });
