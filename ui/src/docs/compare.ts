import { html } from '../words';
import { tp } from '../i18n';
import { btn } from '../c';
import type { Editing } from './engine';

type Change = { added: boolean; line: number; text: string };
const cap = 100;

/** Align equal paragraphs without quadratic work on large rewrites. The comparison is local and read-only. */
export function changes(before: string[], after: string[]) {
  let start = 0, m = before.length, n = after.length;
  while (start < m && start < n && before[start] === after[start]) start++;
  while (m > start && n > start && before[m - 1] === after[n - 1]) { m--; n--; }
  const width = n - start + 1, count = width * (m - start + 1);
  if (count > 1_000_000 && m !== start && n !== start) return undefined;
  const lengths = new Uint32Array(count <= 1_000_000 ? count : 0);
  for (let i = m - 1; i >= start; i--) {
    for (let j = n - 1; j >= start; j--) {
      const k = (i - start) * width + j - start;
      lengths[k] = before[i] === after[j] ? 1 + lengths[k + width + 1] : Math.max(lengths[k + width], lengths[k + 1]);
    }
  }
  let i = start, j = start, added = 0, removed = 0;
  const list: Change[] = [];
  while (i < m || j < n) {
    if (i < m && j < n && before[i] === after[j]) { i++; j++; continue; }
    const k = (i - start) * width + j - start;
    const take = i === m || (j < n && lengths[k + 1] > lengths[k + width]);
    if (list.length < cap) list.push({ added: take, line: (take ? j : i) + 1, text: take ? after[j] : before[i] });
    if (take) { j++; added++; } else { i++; removed++; }
  }
  return { added, removed, list };
}

export function comparison(previous: Editing, current: Editing, redraw: () => void) {
  const read = (doc: Editing) => doc.find.pieces().map(p => p.text);
  let result: ReturnType<typeof changes>, visible = false;
  function toggle() {
    visible = !visible;
    if (visible) result = changes(read(previous), read(current));
    else result = undefined;
    redraw();
  }
  return () => html`<section class="dx-compare">
    ${btn(visible ? tp('Hide comparison', '收埋比較') : tp('Compare with current text', '同而家嘅文字比較'), toggle, { kind: 'tonal', icon: 'compare_arrows' })}
    ${!visible ? '' : !result ? html`<p role="status">${tp('Too much text changed to compare here.', '改動嘅文字太多，喺呢度比較唔到。')}</p>` : html`
      <p role="status">${tp(`Paragraphs added: ${result.added}. Removed: ${result.removed}.`, `新增 ${result.added} 段，刪除 ${result.removed} 段。`)}</p>
      <small>${tp('Text only. Formatting and pictures are excluded.', '只比較文字，唔包括格式同圖片。')}</small>
      ${result.list.map(x => html`<p><strong>${x.added ? tp(`Added · ${x.line}`, `新增 · ${x.line}`) : tp(`Removed · ${x.line}`, `刪除 · ${x.line}`)}</strong><br>
        <span data-user-text style="white-space:pre-wrap;overflow-wrap:anywhere">${x.text.slice(0, 1000)}${x.text.length > 1000 ? '…' : ''}</span></p>`)}
      ${result.added + result.removed > cap ? tp('Showing the first 100 changes.', '只顯示頭 100 項改動。') : ''}`}
  </section>`;
}
