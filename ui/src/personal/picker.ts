// The one colour picker: a field, a hue line, opacity, typed values in eleven notations, contrast,
// named colours with search, the screen picker where the browser has one, and the moving rainbow.
import { html, nothing, TemplateResult } from 'lit';
import { argbFromHex, Hct, hexFromArgb } from '@material/material-color-utilities';
import { createStore, obj, num } from './store';
import { openPanel } from './panel';
import { parseColor, formats, contrast, hsvToRgb, rgbToHsv, toHex, toHex8, NAMED_COLOURS, Rgb } from './color';
import { newSearch, searchBox, filterBy } from '../regex/search-box';
import { tp } from '../i18n';
import { copy, record } from '../ui';
import { toggle } from '../c';
import { defaults, settings } from '../settings';

export const RAINBOW_SECONDS = [24, 12, 6, 3], RAINBOW_STEPS = 60;
export const rainbowStore = createStore<{ on: boolean; level: number }>('material-storage.rainbow.v1', (raw) => ({ on: obj(raw).on === true, level: Math.round(num(obj(raw).level, 1, 4, 2)) }));
/** The colour a moving rainbow is at after so many steps. It starts at the chosen colour, a grey one at red, and every step is equally strong to the eye. */
export function rainbowAt(from: string, step: number): string {
  const c = Hct.fromInt(argbFromHex(/^#[0-9a-f]{6}$/i.test(from) ? from : '#e5484d'));
  return hexFromArgb(Hct.from(((c.chroma < 12 ? 25 : c.hue) + (step * 360) / RAINBOW_STEPS) % 360, 44, 50).toInt());
}

/** The colours somebody kept, the same ones in every picker and on the page of the picker. */
export const keptColours = createStore<string[]>('material-storage.colours.v1', (raw) => [...new Set((Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(x)))].slice(0, 40));

/** A rainbow that can be picked in place of one colour. */
export interface Rainbow { on: () => boolean; set: (on: boolean) => void; label: string }
export const accentRainbow: Rainbow = {
  on: () => rainbowStore.get().on, set: (on) => { rainbowStore.set({ ...rainbowStore.get(), on }); record('appearance', 'rainbow accent'); },
  get label() { return tp('Move the accent around the colour wheel', '主色沿住色輪轉'); },
};

export interface PickerOptions { title: string; value: string; onPick: (hex: string) => void; onReset?: () => void; alpha?: boolean; rainbow?: Rainbow; anchor?: Element | null; /** With this, nothing changes until a button with these words is pressed. */ confirm?: string; /** Called once after a drag, for a record of the change. */ onDone?: () => void }

/** The picker of the colour the whole app is made from. */
export const accentPicker = (after: () => void = () => {}): PickerOptions => ({
  title: tp('Accent colour', '主色'), value: settings.get().seedColor, rainbow: accentRainbow,
  onPick: (hex) => { if (rainbowStore.get().on) rainbowStore.set({ ...rainbowStore.get(), on: false }); settings.set({ seedColor: hex }); after(); },
  onDone: () => record('setting', 'theme colour'),
  onReset: () => { settings.set({ seedColor: defaults.seedColor }); rainbowStore.reset(); record('setting', 'theme colour'); after(); },
});

/** A colour and the way to change it: a button that shows the colour in use and opens the picker. Every colour in the app has this one. */
export function colourButton(o: PickerOptions & { text?: string }): TemplateResult {
  const moving = o.rainbow?.on() ?? false, name = moving ? tp('Rainbow', '彩虹') : o.value || tp('Choose', '揀色');
  return html`<button type="button" class="plain-btn colour-btn" aria-haspopup="dialog" aria-label=${`${o.title}: ${name}`} title=${tp('Any colour, by eye or by number', '任何顏色，用眼揀或者打數字')} @click=${(e: Event) => openPicker({ ...o, anchor: e.currentTarget as Element })}><span class="colour-chip ${moving ? 'is-rainbow' : ''}" style=${moving || !o.value ? '' : `--chip:${o.value}`}></span><span>${o.text ?? name}</span></button>`;
}

export function openPicker(o: PickerOptions): void {
  // Opened last: the first draw uses every handler declared in the body.
  const body = pickerBody(o, () => panel.redraw(), () => panel.close());
  const panel: ReturnType<typeof openPanel> = openPanel('colour', () => o.title, () => body(), { anchor: o.anchor, width: 380, height: 640 });
}

/** The picker itself, for the panel and for the page of its own under Tools. */
export function pickerBody(o: PickerOptions, redraw: () => void, close: () => void = () => {}): () => TemplateResult {
  let color: Rgb = parseColor(o.value)?.color ?? { r: 0.36, g: 0.36, b: 0.84, a: 1 };
  let [h, s, v] = rgbToHsv(color);
  let typed = '';
  let note = '';
  const search = newSearch();
  const eyedropper = (globalThis as any).EyeDropper as (new () => { open(): Promise<{ sRGBHex: string }> }) | undefined;
  const text = () => (o.alpha && color.a < 1 ? toHex8(color) : toHex(color));
  let waiting = 0, done: ReturnType<typeof setTimeout> | undefined;
  // A drag asks for many colours in one frame; the page only has to follow the last of them.
  const emit = () => {
    redraw();
    if (o.confirm || waiting) return;
    waiting = requestAnimationFrame(() => { waiting = 0; o.onPick(text()); redraw(); });
    clearTimeout(done); done = setTimeout(() => o.onDone?.(), 600);
  };
  const setHsv = (nh: number, ns: number, nv: number) => { h = nh; s = ns; v = nv; color = hsvToRgb(h, s, v, color.a); typed = ''; note = ''; emit(); };
  const take = (input: string) => {
    typed = input;
    const p = parseColor(input);
    if (!p) { note = tp('That is not a colour in a notation listed below.', '呢個唔係下面任何一種顏色寫法。'); redraw(); return; }
    color = o.alpha ? p.color : { ...p.color, a: 1 };
    [h, s, v] = rgbToHsv(color);
    note = p.clipped ? tp('That colour is outside sRGB. It was moved to the nearest colour this screen can show.', '呢隻色超出 sRGB，已經改做熒幕顯示到嘅最接近顏色。')
      : !o.alpha && p.color.a < 1 ? tp('This setting cannot keep opacity, so it was left out.', '呢個設定存唔到透明度，所以冇收。') : '';
    emit();
  };
  const fieldAt = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setHsv(h, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)));
  };
  const fieldKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    setHsv(h, Math.min(1, Math.max(0, s + d[0])), Math.min(1, Math.max(0, v + d[1])));
  };
  const checks: [Rgb, () => string][] = [[{ r: 1, g: 1, b: 1, a: 1 }, () => tp('on white', '對白色')], [{ r: 0, g: 0, b: 0, a: 1 }, () => tp('on black', '對黑色')]];
  const swatch = (x: string, name = x) => html`<button type="button" class="swatch" style=${`--swatch:${x}`} title=${name} aria-label=${name} @click=${() => take(name)}></button>`;
  function body(): TemplateResult {
    const hex = toHex(color), kept = keptColours.get(), moving = o.rainbow?.on() ?? false, rainbow = rainbowStore.get();
    const names = filterBy(search, NAMED_COLOURS, ([n, x]) => `${n} ${x}`, () => redraw());
    return html`<div class="colour-picker" style=${`--hue:${h};--chosen:${hex}`}>
      <div class="colour-field" tabindex="0" role="slider" aria-label=${tp('Saturation and brightness. Use the arrow keys.', '飽和度同光暗，用方向鍵調。')} aria-valuetext=${`${Math.round(s * 100)}% ${Math.round(v * 100)}%`} aria-valuenow=${Math.round(s * 100)}
        @keydown=${fieldKey} @pointerdown=${(e: PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); fieldAt(e); }} @pointermove=${(e: PointerEvent) => { if (e.buttons) fieldAt(e); }}>
        <span class="colour-dot" style=${`left:${s * 100}%;top:${(1 - v) * 100}%;background:${hex}`}></span></div>
      <label class="plain-field">${tp('Hue', '色相')}<input class="hue-line" type="range" min="0" max="359" .value=${String(Math.round(h))} @input=${(e: Event) => setHsv(+(e.target as HTMLInputElement).value, s, v)}></label>
      ${o.alpha ? html`<label class="plain-field">${tp('Opacity', '不透明度')} ${Math.round(color.a * 100)}%<input class="alpha-line" type="range" min="0" max="100" .value=${String(Math.round(color.a * 100))} @input=${(e: Event) => { color = { ...color, a: +(e.target as HTMLInputElement).value / 100 }; emit(); }}></label>` : nothing}
      <div class="colour-typed"><span class="colour-chip big" style=${`--chip:${toHex8(color)}`}></span><label class="plain-field">${tp('Type any notation', '任何寫法都打得')}<input .value=${typed || text()} @change=${(e: Event) => take((e.target as HTMLInputElement).value)}></label></div>
      ${note ? html`<p class="regex-error" role="status">${note}</p>` : nothing}
      <div class="colour-checks"><span>${tp('Contrast', '對比度')}</span>${checks.map(([bg, label]) => { const r = contrast(color, bg); return html`<span class="badge ${r >= 4.5 ? '' : 'low'}">${r.toFixed(2)}:1 ${label()}, ${r >= 4.5 ? tp('passes', '合格') : tp('too low for text', '做文字太淡')}</span>`; })}</div>
      <div class="row wrap">${o.confirm ? html`<button type="button" class="plain-btn primary" @click=${() => { o.onPick(text()); close(); }}>${o.confirm}</button>` : nothing}
        ${eyedropper ? html`<button type="button" class="plain-btn" @click=${() => new eyedropper().open().then((r) => take(r.sRGBHex), () => {})}>${tp('Pick from the screen', '喺熒幕吸色')}</button>` : nothing}
        ${o.onReset ? html`<button type="button" class="plain-btn" @click=${() => { o.onReset!(); close(); }}>${tp('Reset this colour', '還原呢隻色')}</button>` : nothing}</div>
      ${o.rainbow ? html`<section class="colour-rainbow ${moving ? 'on' : ''}"><h3>${tp('Rainbow', '彩虹')}</h3>${toggle(o.rainbow.label, moving, (on) => { o.rainbow!.set(on); redraw(); }, tp('With reduced motion it stays on one hue.', '減少動態嗰陣會停喺一隻色。'))}
        ${moving ? html`<label class="plain-field">${tp('Speed for every rainbow', '所有彩虹嘅速度')} ${rainbow.level}<input type="range" min="1" max="4" .value=${String(rainbow.level)} @input=${(e: Event) => { rainbowStore.set({ ...rainbowStore.get(), level: +(e.target as HTMLInputElement).value }); redraw(); }}></label>` : nothing}</section>` : nothing}
      <section><h3>${tp('Kept colours', '留低咗嘅顏色')}</h3><div class="swatches">${kept.map((x) => swatch(x))}<button type="button" class="swatch add" title=${tp('Keep this one', '留低呢隻')} aria-label=${tp('Keep this one', '留低呢隻')} ?disabled=${kept.includes(text())} @click=${() => { keptColours.set([text(), ...kept]); redraw(); }}>+</button></div></section>
      <details><summary>${tp('Named colours', '有名嘅顏色')}</summary>${searchBox({ label: tp('Search colour names', '搜尋顏色名'), state: search, onChange: () => redraw() })}
        <div class="swatches">${names.items.map(([n, x]) => swatch(x, n))}</div></details>
      <details ?open=${!o.confirm}><summary>${tp('Every way to write it', '所有寫法')}</summary><dl class="colour-formats">${formats(color).map(([name, value]) => html`<dt>${name}</dt><dd>${value ? html`<button type="button" class="id-chip" title=${tp('Copy', '複製')} @click=${() => copy(value, name)}><code>${value}</code></button>` : html`<span class="muted">${tp('no name for this colour', '呢隻色冇名')}</span>`}</dd>`)}</dl>
      <span class="help">${tp('CMYK is a plain conversion, not a print profile.', 'CMYK 只係簡單換算，唔係印刷色彩檔。')}</span></details></div>`;
  }
  return body;
}
