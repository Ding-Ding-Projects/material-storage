// Text with its colours, a copy button, and the plain lines until the colours are there.
import { TemplateResult } from 'lit';
import { html } from '../words';
import { icon, plain } from '../c';
import { copy } from '../ui';
import { t } from '../i18n';
import { textLines, highlightLines } from '../highlight';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { until } from 'lit/directives/until.js';

const coloured = new Map<string, Promise<TemplateResult>>();
export function code(text: string, name = 'answer.json', o: { numbers?: boolean } = {}): TemplateResult {
  const short = text.length > 200_000 ? `${text.slice(0, 200_000)}\n…` : text;
  const key = `${name}\n${short}`;
  if (!coloured.has(key)) { if (coloured.size > 40) coloured.delete(coloured.keys().next().value!); coloured.set(key, highlightLines(short, name).then((l) => html`${l.map((x) => html`<span class="h-line">${unsafeHTML(x || ' ')}</span>`)}`)); }
  return html`<div class="h-code ${o.numbers ? 'numbered' : ''}"><button class="h-copy" aria-label=${t('action.copy')} title=${t('action.copy')} @click=${() => copy(text, 'Text')}>${plain() ? t('action.copy') : icon('content_copy')}</button><pre tabindex="0"><code>${until(coloured.get(key), html`${textLines(short).map((x) => html`<span class="h-line">${x || ' '}</span>`)}`)}</code></pre></div>`;
}

