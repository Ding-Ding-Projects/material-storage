// The chat with a model on this computer. Every chat is kept, locked with the key of the person's own files, on this
// device alone. It can be searched, renamed, exported and deleted. Nothing of it goes anywhere else.
import { nothing, TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { html } from '../../../words';
import { t, tf, tp } from '../../../i18n';
import { btn, icon, iconBtn, plain, select } from '../../../c';
import { zh } from '../../../cantonese';
import { go } from '../../../router';
import { call } from '../../../files/client';
import { open as unlocked } from '../../../files/state';
import { download } from '../../../exports';
import { filterBy, newSearch, searchBox } from '../../../regex/search-box';
import { confirm, contextMenu, copy, formatTime, toast } from '../../../ui';
import { openModal } from '../../../modal';
import { textField } from '../../../c';
import { empty } from '../../parts';
import { ask } from './more';

export interface Turn { role: 'user' | 'assistant'; content: string; images?: string[]; model?: string; tokens?: number; ms?: number; error?: string }
interface Kept { id: string; title: string; model: string; at: number }
let kept: Kept[] | undefined, id = '', title = '', model = '', turns: Turn[] = [], message = '', pictures: { name: string; data: string }[] = [], writing: number | null = null, talk = 0, asking = false, draw = () => {};
const find = newSearch();
export const chatWith = (name: string): void => { model = name; newChat(); };
export function forget(): void { kept = undefined; id = ''; title = ''; turns = []; talk++; writing = null; }

/** The newest turns that still fit what a model is asked with. */
export function recent<T>(all: T[], limit = 100_000): T[] {
  let from = all.length - 1; for (let size = 0; from >= 0; from--) { size += new TextEncoder().encode(JSON.stringify(all[from])).length; if (size > limit) break; }
  return all.slice(Math.min(from + 1, all.length - 1));
}
/** The first words of what was asked, as the name of a chat. */
export const titleOf = (text: string): string => { const l = text.trim().split('\n')[0].replace(/\s+/g, ' '), w = [...l]; return w.length > 48 ? `${w.slice(0, 48).join('').replace(/\s\S*$/, '')}…` : l || tp('A picture', '一張相'); };
export const asMarkdown = (name: string, list: Turn[]): string => [`# ${name}`, ...list.map((x) => `**${x.role === 'user' ? 'You' : x.model || 'Model'}**\n\n${x.content}`)].join('\n\n---\n\n') + '\n';

async function look(): Promise<void> { if (asking || !unlocked()) return; asking = true; try { kept = await call<Kept[]>('chats'); } catch { kept = []; } asking = false; draw(); }
async function keep(): Promise<void> {
  if (!unlocked() || !turns.length) return; const mine = talk;
  try { const r = await call<{ id: string }>('chat.keep', { id: id || undefined, title, model, turns: turns.map(({ error: _, ...x }) => x) }); if (mine === talk) id = r.id; kept = await call<Kept[]>('chats'); draw(); } catch (e) { toast(zh((e as Error).message), { tone: 'error' }); }
}
export function newChat(): void { stop(); talk++; writing = null; id = ''; title = ''; turns = []; pictures = []; draw(); }
async function openChat(c: Kept): Promise<void> { stop(); const mine = ++talk; writing = null; const r = await call<{ turns: Turn[] } | null>('chat.open', { id: c.id }).catch(() => null); if (mine !== talk) return; if (!r) { toast(tp('That chat is not there any more.', '嗰個對話已經唔喺度。'), { tone: 'error' }); void look(); return; } id = c.id; title = c.title; model = c.model || model; turns = r.turns; draw(); }
function stop(): void { if (writing) void ask({ op: 'ollama-chat-stop', id: writing }, false); }

async function send(): Promise<void> {
  const text = message.trim(); if ((!text && !pictures.length) || writing !== null) return; const mine = talk;
  turns.push({ role: 'user', content: text, ...(pictures.length ? { images: pictures.map((p) => p.data) } : {}) }); title ||= titleOf(text); message = ''; pictures = [];
  const history = recent(turns.map((x) => ({ role: x.role, content: x.content, ...(x.images ? { images: x.images } : {}) })), 40_000_000), reply: Turn = { role: 'assistant', content: '', model }; turns.push(reply); writing = 0; draw();
  const begun = await ask<{ id: number }>({ op: 'ollama-chat', model, messages: history });
  if (begun && mine === talk) {
    writing = begun.id;
    for (;;) { const c = await ask<{ text: string; done: boolean; error: string; tokens: number; ms: number }>({ op: 'ollama-chat-poll', id: begun.id }); if (!c || mine !== talk) break; Object.assign(reply, { content: c.text, error: c.error || undefined, tokens: c.tokens, ms: c.ms }); draw(); if (c.done) break; await new Promise((r) => setTimeout(r, 250)); }
  } else if (begun) void ask({ op: 'ollama-chat-stop', id: begun.id }, false);
  if (mine === talk) { writing = null; if (!reply.content && !reply.error) turns.pop(); draw(); await keep(); }
}
async function takePictures(files: Iterable<File>): Promise<void> {
  for (const f of files) {
    if (/^image\/(png|jpeg|webp)$/.test(f.type) && f.size < 10e6) { const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32_768) s += String.fromCharCode(...b.subarray(i, i + 32_768)); pictures = [...pictures, { name: f.name, data: btoa(s) }].slice(0, 8); }
    else if (f.size < 1e6 && (/^text\/|json|xml|yaml|javascript/.test(f.type) || /\.(md|txt|csv|log|ts|js|py|sh|ya?ml|toml|ini|c|cpp|h|rs|go|java)$/i.test(f.name))) message = `${message}${message ? '\n\n' : ''}${f.name}:\n\`\`\`\n${await f.text()}\n\`\`\``;
    else toast(tp(`${f.name}: choose a picture (PNG, JPEG, WebP) or a text file under 1 MB.`, `${f.name}：揀圖片（PNG、JPEG、WebP）或者 1 MB 以下嘅文字檔。`), { tone: 'error' });
  }
  draw();
}
const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => void takePictures(i.files ?? []); i.click(); };
function rename(c: Kept): void {
  let v = c.title; const save = async (m: { close(): void }) => { if (!v.trim()) return; await call('chat.keep', { id: c.id, title: v.trim(), model: c.model }); if (id === c.id) title = v.trim(); m.close(); void look(); };
  openModal((m) => html`<div class="sheet-head"><h2>${tp('Rename', '改名')}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => m.close()}>×</button></div><form class="f-form" @submit=${(e: Event) => { e.preventDefault(); void save(m); }}>${textField(tp('Name', '名'), v, (x) => { v = x; })}<div class="actions row">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(tp('Save', '儲存'), () => void save(m))}</div></form>`, { label: tp('Rename', '改名'), className: 'sheet f-small' });
}
const menu = (c: Kept) => (e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, [
  { label: tp('Rename', '改名'), icon: 'edit', run: () => rename(c) },
  { label: tp('Export as Markdown', '匯出做 Markdown'), icon: 'download', run: async () => { const o = await call<{ turns: Turn[] } | null>('chat.open', { id: c.id }); if (o) download(`${c.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)}.md`, asMarkdown(c.title, o.turns), 'text/markdown'); } },
  { label: tp('Delete', '刪除'), icon: 'delete', run: async () => { if (!(await confirm(tp(`Delete ${c.title}?`, `刪除 ${c.title}？`), tp('The chat is gone for good then.', '個對話會永遠冇咗。'), tp('Delete', '刪除')))) return; await call('chat.remove', { ids: [c.id] }); if (id === c.id) newChat(); void look(); } }]); };

export function chat(s: { running: boolean; installed: boolean; models: { name: string }[] }, redraw: () => void): TemplateResult {
  draw = redraw; if (kept === undefined && unlocked()) void look();
  if (!s.models.some((m) => m.name === model)) model = s.models[0]?.name ?? '';
  const l = filterBy(find, kept ?? [], (c) => `${c.title} ${c.model}`, redraw), can = s.running && !!s.models.length;
  return html`<div class="o-chat"><aside class="card" aria-label=${tp('Your chats', '你嘅對話')}>${btn(t('models.newChat'), newChat, { icon: 'add' })}
      ${(kept?.length ?? 0) > 5 ? searchBox({ label: tp('Search the chats', '搵對話'), state: find, onChange: redraw, small: true, id: 'chat-search' }) : nothing}
      <ul>${l.items.map((c) => html`<li class=${c.id === id ? 'on' : ''}><button @click=${() => void openChat(c)} aria-current=${c.id === id ? 'true' : 'false'}><strong data-user-text>${c.title}</strong><small data-user-text>${c.model}, ${formatTime(c.at)}</small></button>${iconBtn('more_vert', tp(`More for ${c.title}`, `${c.title} 更多`), menu(c))}</li>`)}</ul>
      <p class="muted">${unlocked() ? tp('Chats are kept locked on this computer. Nothing of them goes anywhere else.', '對話鎖住咁留喺呢部電腦，唔會去其他地方。') : tp('Open your files, and chats are kept. Until then they are gone when the app closes.', '打開你啲檔案，對話先會留低。未開之前，閂咗程式就冇咗。')}</p></aside>
    <section class="card chat">${!can ? empty(t(s.running ? 'models.none' : s.installed ? 'models.stopped' : 'models.missing'), 'chat', btn(t(s.running ? 'models.tab.find' : 'models.tab.here'), () => go('tools', 'models', s.running ? 'find' : 'here'), { kind: 'tonal' })) : html`<header><h2 data-user-text>${title || t('models.newChat')}</h2>${select(t('models.pick'), model, s.models.map((m) => [m.name, m.name]), (v) => { model = v; redraw(); }, 'chat-model')}</header>
      ${turns.length ? html`<ol class="chat-log" aria-live="polite">${turns.map((x, i) => html`<li class=${x.role}>${x.images?.length ? html`<div class="o-pics">${x.images.map((d) => html`<img alt=${tp('A picture you sent', '你送嘅相')} src=${`data:image/*;base64,${d}`}>`)}</div>` : nothing}<p data-user-text>${x.content || (writing !== null && i === turns.length - 1 ? t('models.writing') : '')}</p>${x.error ? html`<small role="alert">${zh(x.error)}</small>` : nothing}${x.role === 'assistant' && x.content ? html`<footer><small><span data-user-text>${x.model ?? ''}</span>${x.tokens && x.ms ? `, ${tf('models.speed', { tokens: x.tokens, seconds: (x.ms / 1000).toFixed(1) })}` : ''}</small>${iconBtn('content_copy', tp('Copy', '複製'), () => void copy(x.content, tp('The answer', '個答案')))}</footer>` : nothing}</li>`)}</ol>` : html`<div class="f-first">${plain() ? nothing : html`<span class="f-ic big" data-tone="blue">${icon('forum')}</span>`}<h2>${tp('Ask anything', '有咩都問得')}</h2><p>${tp('It answers on this computer, without the internet.', '佢喺呢部電腦答你，唔使上網。')}</p></div>`}
      ${pictures.length ? html`<ul class="o-pics">${pictures.map((p) => html`<li><img alt=${p.name} src=${`data:image/*;base64,${p.data}`}>${iconBtn('close', tp(`Take ${p.name} out`, `拎走 ${p.name}`), () => { pictures = pictures.filter((q) => q !== p); redraw(); })}</li>`)}</ul>` : nothing}
      <form class="o-say" @submit=${(e: Event) => { e.preventDefault(); void send(); }}>${iconBtn('attach_file', tp('Add a picture or a text file', '加圖片或者文字檔'), pick)}<textarea rows="1" aria-label=${t('models.message')} placeholder=${tp(`Write to ${model}`, `寫俾 ${model}`)} .value=${live(message)} @input=${(e: Event) => { const a = e.target as HTMLTextAreaElement; message = a.value; a.style.height = 'auto'; a.style.height = `${Math.min(a.scrollHeight, 220)}px`; }} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); } }} @paste=${(e: ClipboardEvent) => { if (e.clipboardData?.files.length) { e.preventDefault(); void takePictures(e.clipboardData.files); } }}></textarea>
        ${writing !== null ? btn(t('models.stop'), stop, { kind: 'tonal', icon: 'stop' }) : btn(t('models.ask'), () => void send(), { icon: 'send' })}</form>`}</section></div>`;
}
