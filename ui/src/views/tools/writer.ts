// A page for writing with formatting. The text stays on this computer until it is saved or used.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, textField } from '../../c';
import { redraw } from '../../load';
import { confirm, copy } from '../../ui';
import { download } from '../../exports';
import { canFormat, richField } from '../../rich/box';
import { toHtml } from '../../rich/convert';
import { head } from './parts';

interface Page { title: string; text: string; at: number }
const KEY = 'material-storage.writer.v1';
let pages: Page[] = (() => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.text === 'string' && typeof x.title === 'string') : []; } catch { return []; } })();
let now = 0, full = false;
if (!pages.length) pages = [{ title: '', text: '', at: 0 }];
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pages)); full = false; } catch { full = true; } };
const put = (x: Partial<Page>) => { pages[now] = { ...pages[now], ...x, at: Date.now() }; keep(); redraw(); };
const file = (p: Page) => (p.title.trim().replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, '-').slice(0, 80) || 'text');
/** What a reader sees, without the marks. */
export const words = (md: string): string => { const d = document.createElement('div'); d.innerHTML = toHtml(md).replace(/<\/(p|h[1-6]|li|tr|pre|blockquote)>|<br>/g, '$&\n'); return (d.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim(); };
const page = (p: Page) => { const d = document.createElement('div'); d.textContent = p.title || 'Text'; return `<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${d.innerHTML}</title><style>body{max-width:44rem;margin:3rem auto;padding:0 1rem;font:1.05rem/1.65 system-ui;color-scheme:light dark}img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid;padding:.3rem .6rem}</style>\n${toHtml(p.text)}\n</html>\n`; };

export function view(): TemplateResult {
  const p = pages[now] ?? pages[0], text = words(p.text), count = text ? (text.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+/gu) ?? []).length : 0;
  const save = (kind: 'md' | 'html' | 'txt') => download(`${file(p)}.${kind}`, kind === 'md' ? p.text : kind === 'html' ? page(p) : text, kind === 'html' ? 'text/html' : 'text/plain');
  return html`${head(tp('Writer', '寫字'), tp('Formatted text, kept on this computer as you write.', '有格式嘅文字，邊寫邊存喺呢部電腦。'))}
    <div class="t-split"><section class="card h-form">${textField(tp('Title', '標題'), p.title, (v) => put({ title: v }), { id: 'writer-title' })}
        ${richField(tp('Text', '文字'), p.text, (v) => put({ text: v }), { id: `writer-${now}`, rows: 16 })}
        ${canFormat() ? nothing : html`<p class="muted">${tp('Formatting buttons are in the desktop app. Here you write Markdown.', '桌面版先有格式掣，呢度就寫 Markdown。')}</p>`}
        ${full ? html`<p class="h-error" role="alert">${tp('This is too much to keep here. Save it to a file.', '太多嘢，呢度存唔落，存做檔案啦。')}</p>` : nothing}</section>
      <div class="t-col"><section class="card"><h2>${icon('download')}${tp('Save it as', '存做')}</h2><div class="row wrap">${([['md', 'Markdown'], ['html', tp('Web page', '網頁')], ['txt', tp('Plain text', '純文字')]] as const).map(([k, l]) => btn(l, () => save(k), { kind: 'tonal', disabled: !p.text, why: tp('Write something first.', '寫啲嘢先。') }))}${btn(tp('Copy the Markdown', '複製 Markdown'), () => void copy(p.text, 'Markdown'), { kind: 'text', icon: 'content_copy' })}</div>
          <p class="muted">${tp(`${count} words, ${text.length} characters`, `${count} 個字詞，${text.length} 個字元`)}</p></section>
        <section class="card"><h2>${icon('draft')}${tp('Your pages', '你嘅文')}</h2><ul class="t-list">${pages.map((x, i) => html`<li class=${i === now ? 'on' : ''}><button @click=${() => { now = i; redraw(); }}><span class="t-grow"><strong data-user-text>${x.title || tp('No title', '未有標題')}</strong><span class="muted">${x.at ? new Date(x.at).toLocaleString(undefined, { hour12: false, dateStyle: 'medium', timeStyle: 'short' }) : tp('Empty', '空白')}</span></span></button></li>`)}</ul>
          <div class="row wrap">${btn(tp('New page', '開新一頁'), () => { pages = [{ title: '', text: '', at: 0 }, ...pages]; now = 0; keep(); redraw(); }, { kind: 'tonal', icon: 'add', disabled: !p.text && !p.title, why: tp('This page is still empty.', '呢頁仲係空白。') })}
            ${p.at ? btn(tp('Remove this page', '移除呢頁'), () => void confirm(tp('Remove this page?', '移除呢頁？'), tp('It cannot be brought back.', '搵唔返㗎。')).then((y) => { if (!y) return; pages = pages.filter((_, i) => i !== now); if (!pages.length) pages = [{ title: '', text: '', at: 0 }]; now = 0; keep(); redraw(); }), { kind: 'text', icon: 'delete' }) : nothing}</div></section></div></div>`;
}
