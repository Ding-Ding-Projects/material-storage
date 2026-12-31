// The colour picker as a page of its own, with the colours picked before.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon } from '../../c';
import { redraw } from '../../load';
import { pickerBody } from '../../personal/picker';
import { head } from './parts';

const KEY = 'material-storage.colours.v1';
const kept = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => /^#[0-9a-f]{6,8}$/i.test(x)).slice(0, 40) : []; } catch { return []; } };
const keep = (l: string[]) => { localStorage.setItem(KEY, JSON.stringify([...new Set(l)].slice(0, 40))); redraw(); };
let now = '#2b6bff', body: (() => TemplateResult) | undefined;
const make = (value: string) => { now = value; body = pickerBody({ title: '', value, alpha: true, onPick: (x) => { now = x; } }, redraw); };

export function view(): TemplateResult {
  if (!body) make(now);
  const l = kept();
  return html`${head(tp('Colour picker', '揀色'), tp('Any colour in every notation. Press one to copy it.', '任何顏色嘅所有寫法，撳一下就複製。'))}
    <div class="h-half"><section class="card h-colour">${body!()}</section>
      <section class="card"><h2>${icon('palette')}${tp('Kept colours', '留低咗嘅顏色')}</h2><div class="h-colour-now" style=${`background:${now}`} role="img" aria-label=${now}></div>
        <div class="row wrap">${btn(tp('Keep this one', '留低呢隻'), () => keep([now, ...l]), { icon: 'add' })}${l.length ? btn(tp('Forget them', '唔要晒'), () => keep([]), { kind: 'text', icon: 'delete' }) : nothing}</div>
        ${l.length ? html`<div class="swatches big">${l.map((x) => html`<button class="swatch" style=${`background:${x}`} title=${x} aria-label=${x} @click=${() => { make(x); redraw(); }}></button>`)}</div>` : html`<p class="muted">${tp('Colours you keep are here, on this computer only.', '你留低嘅顏色喺度，淨係喺呢部電腦。')}</p>`}</section></div>`;
}
