// Ties each design to the screen that follows it. docs/design-parity.json names, for every design, the screen, how to
// get there, the parts that both must show, and what is done in another way.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(import.meta.dirname ?? dirname(fileURLToPath(import.meta.url)), '..'), read = (p) => readFileSync(join(root, p), 'utf8');
export const parity = () => JSON.parse(read('docs/design-parity.json')).boards;
const NAMES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }, plain = (s) => s.replace(/&(\w+);/g, (m, n) => NAMES[n] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n));
/** Every word a design shows or reads out. */
export function drawn(board) {
  const s = read(`design/boards/${board}.dc.html`).replace(/<svg[\s\S]*?<\/svg>|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ');
  return plain([...s.matchAll(/(?:aria-label|placeholder|alt)="([^"]*)"/g)].map((m) => m[1]).join('\n') + '\n' + s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
}
/** Runs in a page: every word that can be seen or is read out, of the page itself and what lies over it, not of the bars around it. */
export const SHOWN = `(() => { const out = [], own = [...document.querySelectorAll('.f-gate, .f-page, .tools-page, [role=dialog], [role=alertdialog], .context-menu')].filter((e) => e.checkVisibility()), roots = own.length ? own.filter((e) => !own.some((x) => x !== e && x.contains(e))) : [document.querySelector('.dv-active-group .dock-page, main') ?? document.body];
  const go = (r) => { for (const e of r.querySelectorAll('*')) { if (e.shadowRoot) go(e.shadowRoot); if (!e.checkVisibility?.()) continue; for (const a of ['aria-label', 'placeholder', 'alt', 'label']) { const v = e.getAttribute(a); if (v) out.push(v); } if (e.tagName === 'INPUT' && e.type !== 'password' && e.value) out.push(e.value); } };
  for (const r of roots) { go(r); out.unshift(r.innerText); } return out.join(' | ').replace(/\\s+/g, ' '); })()`;
const even = (t) => t.replace(/[\u2018\u2019]/g, "'").toLowerCase();
export const same = (text, part) => even(text).includes(even(part));
/** The parts that a screen does not show. */
export const missing = (board, text, list = parity()) => list[board].parts.filter((p) => !same(text, p));
