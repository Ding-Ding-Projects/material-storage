// "Download as…": a stored file is read, converted on this device and saved as the new kind. What
// can become what comes from the converter's own table, so this sheet cannot promise more than that does.
import { nothing, TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { html } from '../words';
import { btn, icon, select } from '../c';
import { zh } from '../cantonese';
import { tp } from '../i18n';
import { openModal, Modal } from '../modal';
import { askBridge, canAct } from '../bridge';
import { bytes as sized } from '../kit/format';
import { filterBy, newSearch, searchBox } from '../regex/search-box';
import { borrow, byId, detect, freeName, resultName, TARGETS, Target } from '../tools/convert/catalog';
import { convertMedia, isMedia } from '../tools/convert/media';
import type { Converted } from '../tools/convert/convert';
import { start, Running } from '../tools/run';
import { named, say } from '../views/tools/messages';
import { call, inApp, Item } from './client';
import { Kept, saveMade } from './save';
import '../styles/download-as.css';

/** The converter and the borrowed programs take files up to this size. */
export const FILE_LIMIT = 200_000_000;
/** Written as letters a file grows, and it is held twice to be checked. */
export const LETTERS_LIMIT = 50_000_000;
const LETTERS = ['base64', 'hex', 'base32', 'ascii85'];
const PICTURES = ['png', 'jpeg', 'webp', 'svg', 'gif', 'bmp', 'avif', 'ico'];

// ---- The kinds a file can become, by what they are for ----
const USES: [string, string, string[]][] = [
  ['Documents', '文件', ['docx', 'html', 'markdown', 'text']],
  ['Pictures', '圖片', ['png', 'jpeg', 'webp', 'ico', 'still-png', 'still-jpeg']],
  ['Sound and video', '聲音同影片', ['mp4', 'mp3', 'wav']],
  ['Tables and data', '表格同資料', ['xlsx', 'csv', 'tsv', 'json', 'ndjson', 'yaml', 'toml', 'xml', 'json-2', 'json-4', 'json-min']],
  ['Archives', '壓縮檔', ['zip', 'tar', 'targz', 'gzip', 'unpacked']],
  ['Tidy the text', '整理文字', ['utf-16', 'lf', 'crlf', 'spaces', 'tabs']],
  ['Bytes as letters', 'Bytes 寫做字母', [...LETTERS, 'original']],
];

/** What the source kind loses on the way, on top of what the chosen kind drops. */
const SOURCE_LOST: Record<string, [string, string]> = {
  gif: ['Every frame after the first', '第一格之後嘅畫面'],
  xml: ['Comments, and the order of mixed text and tags', '註解，同埋文字同標籤混埋嘅次序'],
};

export interface Choice { quality: number; longest: number }
export const AS_IT_IS: Choice = { quality: 0.82, longest: 0 };

/** The size of a picture whose longer side may be at most `longest`. It is never made larger. */
export function fit(w: number, h: number, longest: number): [number, number] {
  const k = longest > 0 ? Math.min(1, longest / Math.max(w, h)) : 1;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

const resizable = (from: string, to: string) => !byId(from).borrowed && ((PICTURES.includes(from) && ['png', 'jpeg', 'webp'].includes(to)) || to.startsWith('still-'));
const hasQuality = (from: string, to: string) => resizable(from, to) && ['jpeg', 'webp', 'still-jpeg'].includes(to);

/** Draws a picture again at the chosen size and quality. */
async function drawAgain(data: Uint8Array, type: string, mime: string, o: Choice): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error('The picture cannot be read: it may be cut short or damaged.'));
      i.src = url;
    });
    const [w, h] = fit(img.naturalWidth || 512, img.naturalHeight || 512, o.longest);
    if (w * h > 100_000_000) throw new Error('The picture is over the 100 megapixel limit.');
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw pictures.');
    if (mime === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, o.quality));
    if (!blob || blob.type !== mime) throw new Error(`This browser cannot write ${mime.slice(6).toUpperCase()}.`);
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}

/** One conversion, sent the same ways as the converter page sends it. `job` gets the part that can be stopped. */
export async function convertOne(data: Uint8Array, name: string, from: string, to: string, o: Choice = AS_IT_IS, job?: (r: Running<unknown>) => void): Promise<Converted> {
  if (LETTERS.includes(to) && data.length > LETTERS_LIMIT) throw new Error('Written as letters, the limit is 50 MB.');
  // A borrowed program comes first: the browser cannot decode what it was borrowed for.
  if (byId(from).borrowed && to !== 'base64') {
    const r = await askBridge({ op: 'conv-file', data, from, to });
    if (!r.ok || !r.data) throw new Said(tp(r.error ?? '', r.errorZh ?? r.error ?? ''));
    return { bytes: r.data, name: resultName(name, to) };
  }
  if (resizable(from, to) && (o.longest || (hasQuality(from, to) && o.quality !== AS_IT_IS.quality))) {
    const mime = `image/${to.replace('still-', '')}`;
    const source = to.startsWith('still-')
      ? { data: (await convertMedia(data, name, from, 'still-png')).bytes, type: 'image/png' }
      : { data, type: from === 'svg' ? 'image/svg+xml' : from === 'ico' ? 'image/x-icon' : `image/${from}` };
    return { bytes: await drawAgain(source.data, source.type, mime, o), name: resultName(name, to) };
  }
  if (isMedia(from, to)) return convertMedia(data, name, from, to);
  const run = start('convert', [data, name, from, to]);
  job?.(run);
  return run.done;
}

let asked = false;
/** Asks once which programs of this computer can help with more kinds of file. */
async function askComputer(): Promise<void> {
  if (asked || !canAct()) return;
  const r = await askBridge({ op: 'conv-status' });
  if (!r.ok) return;
  borrow(JSON.parse(r.output));
  asked = true;
}

interface Looked { item: Item; from: string; misnamed: boolean; why?: string }
interface Result { name: string; size: number; kept?: Kept; error?: string }
/** An answer that is already in the reader's language, so it is not translated a second time. */
class Said extends Error {}
const why = (e: unknown): string => (e instanceof Said ? e.message : say(zh(e instanceof Error ? e.message : String(e))));

export function downloadAs(picked: Item[]): Modal {
  const files = picked.filter((x) => x.kind === 'file');
  const search = newSearch();
  let phase: 'looking' | 'choose' | 'working' | 'done' = 'looking';
  let looked: Looked[] = [], from = '', to = '', stopped = false, closed = false;
  let at = 0, now = '', results: Result[] = [], running: Running<unknown> | undefined;
  const choice: Choice = { ...AS_IT_IS };
  const title = tp('Download as…', '下載做…');
  const some = () => looked.filter((x) => !x.why && x.from === from);
  const list = () => byId(from).to.map((id) => TARGETS[id]);
  const firstTarget = () => byId(from).to.find((x) => x !== 'base64' && x !== from) ?? byId(from).to[0] ?? '';
  const stop = () => { stopped = true; running?.cancel(); };

  const m = openModal((mm) => html`<div class="sheet-head"><h2>${title}</h2><button class="plain-btn sheet-close" aria-label=${tp('Close', '閂')} @click=${() => mm.close()}>×</button></div>
    ${phase === 'looking' ? html`<p class="muted" role="status">${files.length ? tp('Looking at what it is', '睇緊係乜嘢') : tp('A folder has no other kind to become. Pick files.', '資料夾冇第二種格式可以轉。請揀檔案。')}</p>`
      : phase === 'choose' ? choosing(mm) : phase === 'working' ? working() : finished(mm)}`,
  { label: title, className: 'sheet f-mid dl-as', stays: () => phase === 'choose', onClose: () => { closed = true; stop(); } });

  async function look(): Promise<void> {
    await askComputer().catch(() => {});
    for (const item of files) {
      if (closed) return;
      const one: Looked = { item, from: 'binary', misnamed: false };
      if (item.size > FILE_LIMIT) one.why = tp('Over the 200 MB limit for converting. Nothing was read. Plain Download still works.', '大過轉換嘅 200 MB 上限，一啲都冇讀。照原樣下載仍然得。');
      else try {
        const found = detect(new Uint8Array(await call<Uint8Array>('read', { id: item.id, length: 4096 })), item.name);
        Object.assign(one, { from: found.id, misnamed: found.misnamed });
      } catch (e) { one.why = why(e); }
      looked.push(one);
    }
    if (closed) return;
    // The most common kind among them is offered first.
    const count = new Map<string, number>();
    for (const x of looked) if (!x.why) count.set(x.from, (count.get(x.from) ?? 0) + 1);
    from = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    to = from ? firstTarget() : '';
    phase = 'choose';
    m.redraw();
    document.querySelector<HTMLElement>('.dl-as input[name="dl-as-to"]:checked')?.focus();
  }

  async function convert(): Promise<void> {
    const work = some(), kind = from, target = to, o = { ...choice };
    if (!work.length || !TARGETS[target] || phase !== 'choose') return;
    phase = 'working'; stopped = false; results = [];
    const taken = new Set<string>();
    for (at = 0; at < work.length && !stopped; at++) {
      const { item } = work[at];
      now = item.name; m.redraw();
      if (!at) document.querySelector<HTMLElement>('#dl-as-stop')?.focus();
      try {
        const data = new Uint8Array(await call<Uint8Array>('read', { id: item.id }));
        if (stopped) break;
        const out = await convertOne(data, item.name, kind, target, o, (r) => { running = r; });
        // Pictures, sound and borrowed programs cannot be stopped part way, so their result is dropped.
        if (stopped) break;
        const name = freeName(out.name, taken);
        const kept = await saveMade(name, out.bytes);
        results.push({ name: kept?.path?.split(/[\\/]/).pop() ?? name, size: out.bytes.length, kept: kept ?? undefined });
      } catch (e) {
        if (stopped) break;
        results.push({ name: item.name, size: item.size, error: why(e) });
      }
      running = undefined;
    }
    if (closed) return;
    phase = 'done'; m.redraw();
    document.querySelector<HTMLElement>('#dl-as-done')?.focus();
  }

  function choosing(mm: Modal): TemplateResult {
    const kinds = [...new Set(looked.filter((x) => !x.why).map((x) => x.from))];
    const left = looked.filter((x) => x.why);
    const excluded = left.length ? html`<ul class="dl-as-left">${left.map((x) => html`<li><strong data-user-text>${x.item.name}</strong><span class="f-wrong">${x.why}</span></li>`)}</ul>` : nothing;
    const close = html`<div class="actions row">${btn(tp('Close', '閂'), () => mm.close())}</div>`;
    if (!from) return html`${excluded}${close}`;
    const format = byId(from), mine = some(), total = mine.reduce((n, x) => n + x.item.size, 0);
    const what = html`<p class="dl-as-now">${tp('Now', '而家')}: <strong>${named(format.name)}</strong>, ${mine.length === 1 ? html`<span data-user-text>${mine[0].item.name}</span>` : tp(`${mine.length} files`, `${mine.length} 個檔`)}, ${sized(total)}</p>
      ${kinds.length > 1 ? html`<fieldset class="dl-as-kinds"><legend>${tp('These are different kinds. One kind is converted at a time.', '佢哋種類唔同，一次轉一種。')}</legend>${kinds.map((k) => html`<label><input type="radio" name="dl-as-from" .checked=${live(k === from)} @change=${() => { from = k; to = firstTarget(); mm.redraw(); }}><span>${named(byId(k).name)} (${looked.filter((x) => !x.why && x.from === k).length})</span></label>`)}</fieldset>` : nothing}
      ${mine.some((x) => x.misnamed) ? html`<p class="dl-as-note" role="note">${icon('warning')}<span>${tp(`A name says something else. The content is ${format.name}.`, `個名講大話，內容其實係 ${named(format.name)}。`)}</span></p>` : nothing}`;
    if (!format.to.length) return html`${what}<p class="dl-as-note" role="note">${icon('block')}<span>${tp(`There is no conversion for ${format.name} here. It needs ${format.missing}, which is neither in the app nor on this computer. Plain Download still works.`, `呢度轉唔到 ${named(format.name)}：要 ${named(format.missing ?? '')}，程式同呢部電腦都冇。照原樣下載仍然得。`)}</span></p>${excluded}${close}`;
    const { items: shown, error } = filterBy(search, list(), (x) => `${x.name} ${named(x.name)} ${x.en} ${x.yue} ${x.ext}`, () => mm.redraw());
    const onlyLetters = format.to.every((x) => LETTERS.includes(x) || x === 'gzip');
    const target: Target | undefined = TARGETS[to];
    const group = ([en, yue, ids]: [string, string, string[]]) => {
      const rows = shown.filter((x) => ids.includes(x.id));
      return rows.length ? html`<fieldset class="dl-as-group"><legend>${tp(en, yue)}</legend>${rows.map((x) => html`<label class="dl-as-to ${x.id === to ? 'on' : ''}"><input type="radio" name="dl-as-to" value=${x.id} .checked=${live(x.id === to)} @change=${() => { to = x.id; mm.redraw(); }} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); void convert(); } }}><span><strong>${named(x.name)}</strong><small>${tp(x.en, x.yue)}</small></span></label>`)}</fieldset>` : nothing;
    };
    const losses = [SOURCE_LOST[from], target?.lost, choice.longest && resizable(from, to) ? [`Detail above ${choice.longest} pixels on the longer side`, `長邊超過 ${choice.longest} 像素嘅細節`] as [string, string] : undefined].filter(Boolean) as [string, string][];
    return html`${what}
      ${onlyLetters ? html`<p class="dl-as-note" role="note">${icon('info')}<span>${tp(`${format.name} cannot be turned into another kind here. Its bytes can only be written as letters or packed.`, `呢度唔可以將 ${named(format.name)} 轉做第二種，只可以將啲 bytes 寫做字母或者壓縮。`)}</span></p>` : nothing}
      ${searchBox({ label: tp('Find a kind', '搵格式'), state: search, onChange: () => mm.redraw(), id: 'download-as-find' })}
      <div class="dl-as-targets" role="radiogroup" aria-label=${tp('Save as', '儲存做')}>${USES.map(group)}</div>
      ${!shown.length && !error && search.text ? html`<p class="muted">${tp('No kind here has that name.', '冇格式叫呢個名。')}</p>` : nothing}
      ${resizable(from, to) ? html`<div class="dl-as-options">
        ${hasQuality(from, to) ? select(tp('Quality', '畫質'), String(choice.quality), [['0.95', tp('Best, larger file', '最好，個檔大啲')], ['0.82', tp('Good', '幾好')], ['0.6', tp('Small file', '細檔')]], (v) => { choice.quality = Number(v); mm.redraw(); }, 'download-as-quality') : nothing}
        ${select(tp('Longest side', '最長嗰邊'), String(choice.longest), [['0', tp('As it is', '照舊')], ['2560', '2560 px'], ['1280', '1280 px'], ['640', '640 px']], (v) => { choice.longest = Number(v); mm.redraw(); }, 'download-as-size')}
      </div>` : nothing}
      <div class="dl-as-lost"><h3>${tp('What is lost', '會冇咗乜')}</h3><p class="muted">${losses.length ? losses.map((x) => tp(...x)).join(tp('; ', '；')) : tp('Nothing.', '冇。')}</p><p class="muted">${tp('The saved copy is open, without your lock. The stored file does not change.', '存出嚟嗰份冇上鎖。入面原本嗰個檔唔會改。')}</p></div>
      ${excluded}
      <div class="actions row">${btn(tp('Cancel', '取消'), () => mm.close(), { kind: 'text' })}${btn(mine.length > 1 ? tp(`Convert ${mine.length} files`, `轉 ${mine.length} 個檔`) : tp('Convert', '轉換'), () => void convert(), { icon: 'download', disabled: !to, important: true })}</div>`;
  }

  function working(): TemplateResult {
    const count = some().length;
    return html`<p role="status">${tp(`Converting ${Math.min(at + 1, count)} of ${count}`, `轉緊第 ${Math.min(at + 1, count)} 個，共 ${count} 個`)}: <span data-user-text>${now}</span></p>
      <progress class="dl-as-bar" aria-label=${title} max=${count} value=${count > 1 ? at : nothing}></progress>
      <div class="actions row">${btn(tp('Cancel', '取消'), () => { stop(); phase = 'done'; m.redraw(); document.querySelector<HTMLElement>('#dl-as-done')?.focus(); }, { kind: 'outlined', id: 'dl-as-stop' })}</div>`;
  }

  function finished(mm: Modal): TemplateResult {
    const good = results.filter((r) => r.kept), show = (globalThis as any).materialStorage?.storage?.show as ((path: string) => void) | undefined;
    const where = good[0]?.kept?.how === 'folder' ? tp('Saved in your folder for saved files.', '存咗去你儲存檔案嘅資料夾。')
      : good[0]?.kept?.how === 'phone' ? tp('Handed to this phone.', '交咗俾部手機。')
        : inApp() ? tp('A window asks where each file goes.', '會彈個視窗問每個檔放喺邊。') : tp('Saved to your downloads.', '存咗去下載資料夾。');
    return html`<p role="status">${stopped ? tp(`Stopped. ${good.length} saved before that.`, `停咗。之前存好咗 ${good.length} 個。`) : good.length ? where : tp('Nothing was saved.', '乜都冇存到。')}</p>
      <ul class="dl-as-done">${results.map((r) => html`<li>${icon(r.error ? 'error' : r.kept ? 'check_circle' : 'block')}<span><strong data-user-text>${r.name}</strong><small class=${r.error ? 'f-wrong' : ''}>${r.error ?? (r.kept ? sized(r.size) : tp('Not saved.', '冇存到。'))}</small></span>${r.kept?.path && show ? btn(tp('Show it', '睇下喺邊'), () => show(r.kept!.path!), { kind: 'text', icon: 'folder_open' }) : nothing}</li>`)}</ul>
      <div class="actions row">${btn(tp('Done', '搞掂'), () => mm.close(), { id: 'dl-as-done' })}</div>`;
  }

  if (files.length) void look();
  return m;
}
