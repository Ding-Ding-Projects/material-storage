// The pattern builder of every search box, as a page of its own: try a pattern on your own text,
// see each match with its groups, and what putting something in its place would give.
import { nothing, TemplateResult } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, select, textField } from '../../c';
import { redraw } from '../../load';
import { copy } from '../../ui';
import { newSearch, regexBuilder } from '../../regex/search-box';
import { patternError, RegexAnswer } from '../../regex/engine';
import { runWithLimit } from '../../regex/runner';
import { code } from '../../kit/code';
import { head } from './parts';

const state = { ...newSearch(), regex: true, flags: 'gi', builderOpen: true, text: '\\b(\\w+)-(\\d+)b\\b', sample: 'chat-7b, coder-32b and tiny-1b' };
let place = '$1 ($2 billion)', tongue: 'js' | 'py' | 'grep' = 'js';
const MOST = 20_000;

/** The pattern written for another language. Python spells groups with names in its own way. */
export function written(pattern: string, flags: string, to: 'js' | 'py' | 'grep', replace: string): string {
  if (to === 'js') return `const found = text.matchAll(new RegExp(${JSON.stringify(pattern)}, ${JSON.stringify(`g${flags.replace('g', '')}`)}));\nconst changed = text.replace(new RegExp(${JSON.stringify(pattern)}, ${JSON.stringify(`g${flags.replace('g', '')}`)}), ${JSON.stringify(replace)});`;
  const p = pattern.replace(/\(\?<([a-z_]\w*)>/gi, '(?P<$1>').replace(/\\k<([a-z_]\w*)>/gi, '(?P=$1)');
  if (to === 'grep') return `grep -nP${flags.includes('i') ? 'i' : ''} '${pattern.replace(/'/g, `'\\''`)}' file.txt`;
  const f = [...flags].map((x) => ({ i: 're.I', m: 're.M', s: 're.S' })[x]).filter(Boolean).join(' | '), text = replace.replace(/\\/g, '\\\\').replace(/\$<([a-z_]\w*)>/gi, '\\g<$1>').replace(/\$(\d+)/g, '\\g<$1>').replace(/\$&/g, '\\g<0>').replace(/\$\$/g, '$');
  return `import re\n\npattern = re.compile(${JSON.stringify(p)}${f ? `, ${f}` : ''})\nfound = [m.group(0) for m in pattern.finditer(text)]\nchanged = pattern.sub(r${JSON.stringify(text).replace(/\\\\/g, '\\')}, text)`;
}

let asked = '', answer: RegexAnswer | undefined;
function found(): TemplateResult {
  if (!state.text || !state.sample || state.sample.length > MOST || patternError(state.text, state.flags)) return html`<p class="muted">${tp('Write a pattern and a text to try it on.', '寫個 pattern，再寫段字試下。')}</p>`;
  const key = JSON.stringify([state.text, state.flags, state.sample, place]);
  if (key !== asked) { asked = key; void runWithLimit({ pattern: state.text, flags: state.flags, texts: [state.sample], replace: place }).then((a) => { if (key === asked) { answer = a; redraw(); } }); }
  if (!answer) return html`<p class="muted">${tp('Trying it', '試緊')}</p>`;
  if (answer.error) return html`<p class="h-error" role="alert">${answer.error}</p>`;
  const l = answer.parts ?? [];
  return html`<pre class="h-log short" data-user-text>${answer.replaced?.[0]}</pre>
    <h3>${tp(`${l.length} found`, `搵到 ${l.length} 個`)}</h3>${l.length ? html`<div class="h-table"><table><thead><tr><th>${tp('At', '位置')}</th><th>${tp('Match', '啱嘅字')}</th><th>${tp('Groups', '組')}</th></tr></thead><tbody data-user-text>${l.slice(0, 50).map((m) => html`<tr><td>${m.at}</td><td><code>${m.text}</code></td><td>${m.groups.map(([n, v]) => html`<span class="t-badge">${n}: ${v ?? tp('nothing', '冇')}</span> `)}</td></tr>`)}</tbody></table></div>${state.flags.includes('g') ? nothing : html`<p class="muted">${tp('Without g only the first is found.', '冇 g 就淨係搵第一個。')}</p>`}` : nothing}`;
}

export function view(): TemplateResult {
  const wrong = state.text ? patternError(state.text, state.flags) : undefined, text = written(state.text, state.flags, tongue, place);
  return html`${head(tp('Regex builder', 'Regex 砌機'), tp('Make a pattern and see what it finds.', '砌個 pattern，即刻睇佢搵到乜。'))}
    <div class="h-half"><section class="card h-form"><h2>${icon('manage_search')}${tp('Pattern', 'Pattern')}</h2>
        ${textField(tp('Pattern', 'Pattern'), state.text, (v) => { state.text = v; state.runError = undefined; redraw(); }, { id: 'regex-tool' })}
        ${wrong ? html`<p class="h-error" role="alert">${wrong}</p>` : nothing}
        ${regexBuilder(state, () => { state.runError = undefined; redraw(); }, redraw)}</section>
      <div class="t-col"><section class="card h-form"><h2>${icon('sync_alt')}${tp('Put in its place', '換成')}</h2>
        ${textField(tp('New text', '新嘅字'), place, (v) => { place = v; redraw(); }, { id: 'regex-place', supporting: tp('$1 is the first group, $& the whole match.', '$1 係第一組，$& 係成個。') })}${found()}</section>
      <section class="card h-form"><h2>${icon('code')}${tp('The same in code', '用碼寫')}</h2>${select(tp('Language', '語言'), tongue, [['js', 'JavaScript'], ['py', 'Python'], ['grep', 'grep']], (v) => { tongue = v as 'js'; redraw(); }, 'regex-language')}
        ${code(text, tongue === 'py' ? 'a.py' : tongue === 'js' ? 'a.js' : 'a.sh')}<div class="row">${btn(tp('Copy', '複製'), () => void copy(text, 'Code'), { kind: 'tonal', icon: 'content_copy' })}</div></section></div></div>`;
}
