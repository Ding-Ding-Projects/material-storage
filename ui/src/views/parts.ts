import { nothing, TemplateResult } from 'lit';
import { zh } from '../cantonese';
import { copy, relTime, formatTime } from '../ui';
import { icon, plain } from '../c';
import { html, say } from '../words';

export function pageHeader(title: string, subtitle?: string | TemplateResult, actions?: TemplateResult): TemplateResult {
  title = zh(title);
  subtitle = zh(subtitle);
  return html`<header class="page-header"><div class="titles"><h1 data-hero class="md-typescale-headline-large">${title}</h1>${subtitle ? html`<p class="subtitle">${subtitle}</p>` : nothing}</div>${actions ? html`<div class="actions">${actions}</div>` : nothing}</header>`;
}

export function idChip(id: string, label = 'Id'): TemplateResult {
  label = zh(label);
  return html`<button class="id-chip" title="Copy ${id}" @click=${() => copy(id, label)}>${icon('content_copy')}<code>${id.length > 22 ? `${id.slice(0, 10)}…${id.slice(-8)}` : id}</code></button>`;
}

/** A picture when there is one, otherwise the first letter on a colour that stays with the name. */
export function avatar(name: string, url?: string, size = 24): TemplateResult {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return url
    ? html`<img class="avatar" src=${url} alt="" width=${size} height=${size} loading="lazy" referrerpolicy="no-referrer">`
    : html`<span class="avatar" style="--hue:${h}; width:${size}px; height:${size}px" aria-hidden="true">${name.slice(0, 1).toUpperCase()}</span>`;
}

export function when(at: string | number): TemplateResult {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? html`` : html`<time datetime=${d.toISOString()} title=${formatTime(d.getTime())}>${relTime(d.getTime() / 1000)}</time>`;
}

export function stateBadge(state: string): TemplateResult {
  return html`<span class="badge state-${state}">${say(state)}</span>`;
}

export function card(content: TemplateResult, cls = ''): TemplateResult {
  return html`<section class="card ${cls}">${content}</section>`;
}

export function empty(text: string, iconName = 'inbox', action?: TemplateResult): TemplateResult {
  text = zh(text);
  return html`<div class="empty">${icon(iconName)}<p>${text}</p>${action ?? nothing}</div>`;
}

export function labels(list: string[]): TemplateResult {
  return list.length ? html`<span class="labels">${list.map((l) => html`<span class="label-chip">${l}</span>`)}</span>` : html``;
}
