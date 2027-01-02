// What can be set about the slide in front, or about what is chosen on it.
import { nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { html } from '../../words';
import { btn, icon, iconBtn, plain, select, toggle } from '../../c';
import { tp } from '../../i18n';
import { plainText, type Command, type Item } from '../slides';
import { openPicker } from '../../personal/picker';
import { isTitle, nameOf, outOfField, type Desk } from './desk';

/** Page colours of the design, by name. */
export const pages = (): [string, string][] => [['#ffffff', tp('White', '白色')], ['#eaf0ff', tp('Blue', '藍色')], ['#fff3df', tp('Sand', '沙色')], ['#e6f6ea', tp('Green', '綠色')], ['#fde7ec', tp('Pink', '粉紅色')], ['#1f2a44', tp('Night', '夜藍色')]];
const num = (v: string): number | undefined => { const n = Number(v); return v.trim() && Number.isFinite(n) ? n : undefined; };

export function panel(desk: Desk, close: () => void): unknown {
  const s = desk.slide, things = desk.things, tab = desk.tab === 'thing' && things.length ? 'thing' : 'slide', seg = (id: 'slide' | 'thing', label: string, off = false) => html`<button type="button" aria-pressed=${String(tab === id)} ?disabled=${off} @click=${() => { desk.tab = id; desk.draw(); }}>${label}</button>`;
  if (!s) return nothing;
  return html`<aside class="deck-side" aria-label=${tp('Properties', '屬性')}>
    <div class="deck-side-head"><h2>${tp('Properties', '屬性')}</h2>${iconBtn('close', tp('Close', '閂'), close)}</div>
    <div class="deck-seg" role="group" aria-label=${tp('Properties of', '邊樣嘅屬性')}>${seg('slide', tp('Slide', '投影片'))}${seg('thing', tp('Chosen thing', '揀咗嘅嘢'), !things.length)}</div>
    ${tab === 'slide' ? ofSlide(desk) : ofThings(desk, things)}
  </aside>`;
}
const field = (label: string, value: string, set: (v: string) => void, more: { type?: string; step?: number; min?: number; unit?: string; off?: boolean } = {}): unknown =>
  html`<label class="deck-field"><span>${label}${more.unit ? html` <small>(${more.unit})</small>` : nothing}</span><input type=${more.type ?? 'text'} step=${more.step ?? nothing} min=${more.min ?? nothing} ?disabled=${more.off} .value=${live(value)} data-no-draft @change=${(e: Event) => set((e.target as HTMLInputElement).value)} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}></label>`;
const dots = (desk: Desk, label: string, list: [string, string][], now: string | undefined, set: (v: string) => void, none?: [string, () => void]): unknown => html`<div class="deck-field"><span>${label}</span><div class="deck-dots" role="group" aria-label=${label}>
  ${none ? html`<button type="button" class="deck-dot none ${plain() ? 'named' : ''}" aria-label=${none[0]} title=${none[0]} aria-pressed=${String(now === undefined)} @click=${none[1]}>${plain() ? none[0] : icon('block')}</button>` : nothing}
  ${list.map(([c, name]) => html`<button type="button" class="deck-dot ${plain() ? 'named' : ''}" style="--dot:${c}" aria-label=${name} title=${name} aria-pressed=${String(now === c)} @click=${() => set(c)}>${plain() ? name : nothing}</button>`)}
  <button type="button" class="deck-dot own" aria-haspopup="dialog" title=${tp('Another colour', '第二隻顏色')} aria-label=${`${label}: ${tp('Another colour', '第二隻顏色')}`} @click=${(e: Event) => another(desk, label, now, e.currentTarget as Element, set)}></button></div></div>`;
/** The colour picker of the app. It stays open beside the slide, so what was chosen may be another thing by then. */
function another(desk: Desk, label: string, now: string | undefined, anchor: Element, set: (v: string) => void): void {
  const at = (): string => `${desk.at} ${desk.chosen}`, then = at();
  openPicker({ title: label, value: now ?? '#ffffff', anchor, confirm: tp('Use this colour', '用呢隻色'), onPick: (c) => { if (at() === then) set(c.toLowerCase()); else desk.ask.say(tp('Something else is chosen now. Pick the colour again for it.', '而家揀咗第二樣嘢。請再為佢揀過顏色。')); } });
}
const INK = (): [string, string][] => [['#111827', tp('Black', '黑')], ['#ffffff', tp('White', '白色')], ['#2155cd', tp('Blue', '藍')], ['#00682e', tp('Green', '綠')], ['#c1211f', tp('Red', '紅')], ['#ffc400', tp('Yellow', '黃')]];
export const inks = INK;

function ofSlide(desk: Desk): unknown {
  const s = desk.slide!, title = s.items.find(isTitle), many = [...desk.slides], all = many.length > 1 ? tp(` of ${many.length} slides`, `（${many.length} 張）`) : '';
  const colour = (color?: string): void => { if (desk.run(many.map((slide): Command => ({ type: 'background', slide, ...(color ? { color } : {}) })))) { if (many.length > 1) desk.stale = true; desk.draw(); } };
  return html`${title && !/[\n\v]/.test(plainText(title.text)) ? html`<label class="deck-field"><span>${tp('Title', '標題')}</span><input data-no-draft .value=${live(plainText(title.text))} @input=${(e: Event) => { if (desk.run({ type: 'text', slide: desk.at, id: title.id, ...outOfField(plainText(title.text), (e.target as HTMLInputElement).value, (e.target as HTMLInputElement).selectionEnd) }, `title ${desk.at} ${Math.floor(Date.now() / 4000)}`)) desk.draw(); }}></label>` : nothing}
    ${dots(desk, tp('Page colour', '頁面顏色') + all, pages(), 'color' in s.background ? s.background.color : undefined, colour, [tp('As in the layout', '跟版面配置'), () => colour()])}
    ${desk.deck.layouts().length ? select(tp('Layout', '版面'), s.layout ?? '', desk.deck.layouts().map(l => [l.id, l.name] as [string, string]), layout => {
      if (desk.run(many.map((slide): Command => ({ type: 'layout', slide, layout })))) { desk.stale = true; desk.draw(); }
    }) : nothing}
    ${toggle(tp('Leave out of the show', '播放嗰陣唔出') + all, s.hidden, (on) => desk.hideSlides(on))}
    ${s.extras.length ? html`<p class="deck-fact"><b>${s.extras.length > 1 ? tp('Transition and animations', '轉場同動畫') : s.extras[0] === 'transition' ? tp('Transition', '轉場') : tp('Animations', '動畫')}</b><small>${tp('Kept in the file as they are. They cannot be changed here, and the show here does not play them.', '原封留喺檔案度。喺呢度改唔到，喺呢度播放亦唔會出。')}</small></p>` : nothing}`;
}

function ofThings(desk: Desk, things: Item[]): unknown {
  const one = things.length === 1 ? things[0] : undefined, f = desk.frame!, at = (n: number): string => String(Math.round(n * 10) / 10);
  const place = (change: Partial<Item>): void => { if (one && desk.run({ type: 'place', slide: desk.at, id: one.id, x: change.x ?? one.x, y: change.y ?? one.y, w: change.w ?? one.w, h: change.h ?? one.h, ...(change.rot === undefined ? {} : { rot: change.rot }) })) desk.draw(); };
  const set = (k: 'x' | 'y' | 'w' | 'h' | 'rot') => (v: string): void => { const n = num(v); if (n === undefined || ((k === 'w' || k === 'h') && n < 1)) { desk.draw(); desk.ask.say(tp('Type a number.', '打個數字。')); return; } if (k === 'w' && one?.kind === 'picture' && one.w) place({ w: n, h: one.h * (n / one.w) }); else if (k === 'h' && one?.kind === 'picture' && one.h) place({ h: n, w: one.w * (n / one.h) }); else place({ [k]: n }); };
  const canPaint = things.some((i) => ['text', 'shape', 'picture', 'line'].includes(i.kind)), paint = (look: Partial<Extract<Command, { type: 'look' }>>): void => { const list = things.filter((i) => ['text', 'shape', 'picture', 'line'].includes(i.kind) && !(look.fill !== undefined && i.kind === 'line')); if (desk.run(list.map((i): Command => ({ type: 'look', slide: desk.at, id: i.id, ...look })))) desk.draw(); };
  const fill = one?.fill && 'color' in one.fill ? one.fill.color : undefined, line = one?.line, size = desk.look().run.size;
  return html`<p class="deck-fact" data-user-text><b>${one ? nameOf(one) : tp(`${things.length} things chosen`, `揀咗 ${things.length} 樣`)}</b></p>
    ${one?.kind === 'picture' && desk.deck.kind === 'pptx' ? cropPanel(desk, one) : nothing}
    ${desk.canLook ? field(one && isTitle(one) ? tp('Size of the title', '標題大細') : tp('Text size', '字體大細'), size ? at(size) : '', (v) => { const n = num(v); if (n && n >= 1 && n <= 400) desk.format({ size: n }); else desk.draw(); }, { type: 'number', min: 1, unit: 'pt' }) : nothing}
    ${one ? html`<div class="deck-pair">${field(tp('From the left', '離左邊'), at(one.x), set('x'), { type: 'number', unit: 'pt' })}${field(tp('From the top', '離頂'), at(one.y), set('y'), { type: 'number', unit: 'pt' })}
      ${field(one.kind === 'picture' ? tp('Width of the picture', '圖片闊度') : tp('Width', '闊度'), at(one.w), set('w'), { type: 'number', min: 1, unit: 'pt' })}${field(tp('Height', '高度'), at(one.h), set('h'), { type: 'number', min: 1, unit: 'pt' })}
      ${one.canRotate === false || one.kind === 'table' ? nothing : field(tp('Turned', '轉咗'), at(one.rot), set('rot'), { type: 'number', unit: '°' })}</div>`
    : html`<p class="deck-fact"><small>${tp(`Together ${at(f.w)} × ${at(f.h)} pt`, `合共 ${at(f.w)} × ${at(f.h)} pt`)}</small></p>`}
    ${canPaint && things.some((i) => i.kind !== 'line') ? dots(desk, tp('Colour inside', '入面嘅顏色'), INK(), fill, (c) => paint({ fill: c }), [tp('No colour', '冇顏色'), () => paint({ fill: null })]) : nothing}
    ${canPaint ? dots(desk, tp('Edge', '邊線'), INK(), line?.color, (color) => paint({ line: { color, width: line?.width || 1.5 } }), [tp('No edge', '冇邊線'), () => paint({ line: null })]) : nothing}
    ${canPaint && line ? field(tp('Width of the edge', '邊線粗幼'), at(line.width), (v) => { const n = num(v); if (n && n > 0) paint({ line: { color: line.color, width: n } }); else desk.draw(); }, { type: 'number', min: 0, step: 0.5, unit: 'pt' }) : nothing}
    ${one ? html`<label class="deck-field"><span>${tp('Describe it for people who cannot see it', '寫畀睇唔到嘅人聽')}</span><textarea rows="2" data-no-draft .value=${live(one.descr ?? '')} @input=${(e: Event) => { if (desk.run({ type: 'describe', slide: desk.at, id: one.id, text: (e.target as HTMLTextAreaElement).value }, `says ${desk.at} ${one.id} ${Math.floor(Date.now() / 4000)}`)) desk.draw(); }}></textarea></label>` : nothing}
    <div class="deck-does">${btn(tp('To the front', '放到前面'), () => desk.order('front'), { kind: 'tonal', icon: 'flip_to_front' })}${btn(tp('Remove it', '移除'), () => desk.remove(), { kind: 'text', icon: 'delete' })}</div>`;
}

function cropPanel(desk: Desk, item: Item) {
  const edges: [number, number, number, number] = item.crop ?? [0, 0, 0, 0];
  const change = (next: typeof edges) => {
    desk.run({ type: 'crop', slide: desk.at, id: item.id, edges: next });
    desk.draw();
  };
  return html`<fieldset><legend>${tp('Crop picture', '裁剪圖片')}</legend>
    <div class="deck-pair">${[tp('Left', '左'), tp('Top', '上'), tp('Right', '右'), tp('Bottom', '下')].map((label, i) =>
      field(label, String(Math.round(edges[i] * 100000) / 1000), v => {
        const value = num(v);
        if (value === undefined) { desk.draw(); return; }
        const next: typeof edges = [...edges];
        next[i] = value / 100;
        change(next);
      }, { type: 'number', min: 0, step: 0.1, unit: '%' }))}</div>
    ${btn(tp('Reset crop', '重設裁剪'), () => change([0, 0, 0, 0]), { kind: 'text' })}
  </fieldset>`;
}
