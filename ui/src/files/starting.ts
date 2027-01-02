// What is on the screen until the part that keeps the files has answered for the first time. That takes a moment. When it takes
// long, this says so, with what it waits for, and offers to try again: an empty page would leave a person in front of nothing.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, plain } from '../c';
import { tp } from '../i18n';
import { redraw } from '../load';
import { copy } from '../ui';

/** When it says what it does, and when that is too long. */
export const SOON = 1500, LONG = 12_000;
const from = Date.now(), asks = new Map<number, { what: string; at: number }>();
let step = 'page', clock: ReturnType<typeof setInterval> | undefined, n = 0;
/** What the start has come to: the page, the phone, the worker, the files. */
export const startsAt = (s: string): void => { step = s; };
/** Something the phone was asked for. The answer ends it. Names only the question, never a file. */
export function asking(what: string): () => void { const id = ++n; asks.set(id, { what, at: Date.now() }); return () => { asks.delete(id); }; }
/** One line for whoever mends it. */
export function standing(now = Date.now()): string { const sec = (t: number) => `${Math.round((now - t) / 1000)} s`; return [`${step}, ${sec(from)}`, ...[...asks.values()].slice(0, 4).map((a) => `${a.what} ${sec(a.at)}`)].join('; '); }

export const onPhone = (): boolean => !!(globalThis as any).Capacitor?.isNativePlatform?.();
/** `over`: the answer was that it did not work, so there is nothing to wait for. */
export function startPage(now = Date.now(), over = false): TemplateResult {
  // It is drawn again by itself for as long as it is there.
  clock ??= setInterval(() => { if (document.querySelector('.f-starting')) redraw(); else { clearInterval(clock); clock = undefined; } }, 1000);
  const t = over ? LONG : now - from; if (t < SOON || (t < LONG && !onPhone())) return html`<div class="f-gate f-starting" aria-busy="true"></div>`;
  if (t < LONG) return html`<div class="f-gate f-starting" aria-busy="true"><p role="status">${tp('Opening your files', '打開緊你啲檔案')}</p></div>`;
  const ios = (globalThis as any).Capacitor?.getPlatform?.() === 'ios';
  return html`<div class="f-gate f-starting"><div class="f-once one small"><section>${plain() ? nothing : html`<span class="f-big">${icon('hourglass_top')}</span>`}<h1>${tp('This takes too long', '等得太耐喇')}</h1>
    <p role="alert">${onPhone() ? tp('The phone has not answered yet, so your files are not open. They are still on this device.', '部電話仲未應，所以啲檔案未開到。佢哋仲喺呢部機。') : tp('The part that keeps your files has not answered yet. They are still on this device.', '保管檔案嗰部分仲未應。啲檔案仲喺呢部機。')}</p>
    <p>${ios ? tp('Try again. If that does not help, switch the iPhone off and on. Do not delete the app: files that were not copied yet would go with it.', '再試一次。唔得就將部 iPhone 熄咗再開。唔好刪除個 app，未有副本嘅檔案會跟住冇埋。') : tp('Try again. If that does not help, start this device anew. Do not remove the app: files that were not copied yet would go with it.', '再試一次。唔得就重新開過部機。唔好移除個程式，未有副本嘅檔案會跟住冇埋。')}</p>
    <div class="f-go">${btn(tp('Copy what it waits for', '複製佢等緊乜'), () => void copy(standing(), tp('What it waits for', '等緊乜')), { kind: 'text' })}${btn(tp('Try again', '再試過'), () => location.reload(), { important: true, icon: 'refresh' })}</div>
    <p class="muted" data-user-text>${standing(now)}</p></section></div></div>`;
}
