// The page inside the frame of a formatted text box. It has an address of its own (app://editor), so it reaches neither
// the app's page nor the bridge to the computer, holds no account, and its policy lets it talk to no server.
import tinymce from 'tinymce/tinymce';
import 'tinymce/icons/default';
import 'tinymce/themes/silver';
import 'tinymce/models/dom';
import 'tinymce/plugins/lists';
import 'tinymce/plugins/autolink';
import 'tinymce/plugins/table';
import 'tinymce/skins/ui/oxide/skin.css';
import 'tinymce/skins/ui/oxide/content.inline.css';
import './frame.css';
import { clean } from './clean';
import { YUE } from './frame-yue';

const APP = 'app://ui';
const MARK = /^<span id="mce_marker" data-mce-type="bookmark">(?:&#xFEFF;|\ufeff)?<\/span>$/;
const tell = (m: Record<string, unknown>) => parent.postMessage(m, APP);
type Look = { vars: Record<string, string>; dark: boolean; plain: boolean; yue: boolean; label: string; max: number };
let look: Look | undefined;

function wear(l: Look) {
  look = l;
  for (const [k, v] of Object.entries(l.vars)) document.documentElement.style.setProperty(k, v);
  document.documentElement.dataset.plain = String(l.plain);
  document.documentElement.style.colorScheme = l.dark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--max', `${l.max}px`);
  document.documentElement.lang = l.yue ? 'zh-HK' : 'en';
  document.getElementById('text')!.setAttribute('aria-label', l.label);
}
const size = () => tell({ t: 'size', h: Math.ceil(document.getElementById('bar')!.offsetHeight + document.getElementById('text')!.offsetHeight) });

async function start(l: Look, html: string) {
  wear(l);
  tinymce.addI18n('yue', YUE);
  const [editor] = await tinymce.init({
    selector: '#text', inline: true, fixed_toolbar_container: '#bar', toolbar_persist: true, menubar: false, statusbar: false, branding: false, promotion: false,
    skin: false, content_css: false, language: l.yue ? 'yue' : 'en', language_load: false, plugins: 'lists autolink table', toolbar_mode: 'wrap',
    toolbar: 'undo redo | h1 h2 h3 | bold italic strikethrough mono | mlink mimage | bullist numlist blockquote | mcode mtable hr | removeformat',
    table_toolbar: 'tableinsertrowafter tableinsertcolafter | tabledeleterow tabledeletecol | tabledelete', table_header_type: 'sectionCells',
    table_use_colgroups: false, table_default_attributes: {}, table_default_styles: {}, table_resize_bars: false, object_resizing: false, contextmenu: false,
    // Its own cleaning stays on too, with only the tags that Markdown holds. No media, no protected text, no scripts, no embeds.
    valid_elements: 'p,br,hr,h1,h2,h3,h4,h5,h6,strong/b,em/i,del/s/strike,code[class],pre,blockquote,ul,ol[start],li,a[href|title],img[src|alt|title],table,thead,tbody,tr,th[align],td[align]',
    valid_styles: {}, formats: { strikethrough: { inline: 'del' } }, convert_unsafe_embeds: true, sandbox_iframes: true, allow_script_urls: false, allow_html_data_urls: false, allow_svg_data_urls: false,
    xss_sanitization: true, paste_data_images: false, paste_block_drop: true, convert_urls: false, browser_spellcheck: true, entity_encoding: 'raw',
    setup(ed) {
      // The one thing let through is TinyMCE's own mark for the place of the caret, letter for letter; without it a paste is lost.
      ed.on('BeforeSetContent', (e) => { if (typeof e.content === 'string' && !MARK.test(e.content)) e.content = clean(e.content, e.format === 'raw'); });
      // TinyMCE looks at pasted HTML in the live page before it cleans it, so a paste is cleaned here first and never gets there.
      ed.on('paste', (e) => {
        const from = e.clipboardData, page = from?.getData('text/html');
        if (!page) return;
        e.preventDefault(); e.stopImmediatePropagation();
        ed.undoManager.transact(() => ed.insertContent(clean(page)));
      }, true);
      ed.on('PastePreProcess', (e) => { e.content = clean(e.content); });
      ed.ui.registry.addToggleButton('mono', { icon: 'sourcecode', tooltip: 'Code', onAction: () => ed.execCommand('mceToggleFormat', false, 'code'), onSetup: (api) => { const f = ed.formatter.formatChanged('code', (on) => api.setActive(on)); return () => f.unbind(); } });
      ed.ui.registry.addToggleButton('mcode', { icon: 'code-sample', tooltip: 'Code block', onAction: () => ed.execCommand('mceToggleFormat', false, 'pre'), onSetup: (api) => { const f = ed.formatter.formatChanged('pre', (on) => api.setActive(on)); return () => f.unbind(); } });
      const link = () => ed.dom.getParent(ed.selection.getNode(), 'a[href]') as HTMLAnchorElement | null;
      const askLink = () => { const a = link(); if (a) ed.selection.select(a); tell({ t: 'ask', kind: 'link', href: a?.getAttribute('href') ?? '', text: ed.selection.getContent({ format: 'text' }) }); };
      ed.ui.registry.addToggleButton('mlink', { icon: 'link', tooltip: 'Link', onAction: askLink, onSetup: (api) => { const h = () => api.setActive(!!link()); ed.on('NodeChange', h); return () => ed.off('NodeChange', h); } });
      ed.addShortcut('meta+k', 'Link', askLink);
      ed.ui.registry.addButton('mimage', { icon: 'image', tooltip: 'Picture', onAction: () => tell({ t: 'ask', kind: 'image' }) });
      ed.ui.registry.addButton('mtable', { icon: 'table', tooltip: 'Table', onAction: () => tell({ t: 'ask', kind: 'table' }), onSetup: (api) => { const h = () => api.setEnabled(!ed.dom.getParent(ed.selection.getNode(), 'table')); ed.on('NodeChange', h); return () => ed.off('NodeChange', h); } }); // Markdown has no table inside a table
      ed.on('input Change Undo Redo SetContent', (e) => { if (!(e as { quiet?: boolean }).quiet && ready) tell({ t: 'html', html: ed.getContent() }); size(); });
      ed.on('keydown', (e) => { if (e.key === 'Escape') tell({ t: 'escape' }); });
    },
  });
  editor.setContent(html);
  ready = true;
  new ResizeObserver(size).observe(document.getElementById('text')!);
  new ResizeObserver(size).observe(document.getElementById('bar')!);
  editor.show();
  size();
  tell({ t: 'started' });
}
let ready = false, starting = false;

addEventListener('message', (e) => {
  if (e.source !== parent || e.origin !== APP) return;
  const m = e.data as { t: string; look?: Look; html?: string; kind?: string; href?: string; text?: string; src?: string; alt?: string; rows?: number; cols?: number };
  if (m.t === 'start' && !starting) { starting = true; void start(m.look!, m.html ?? ''); return; }
  if (!ready) return;
  const ed = tinymce.activeEditor ?? tinymce.get(0)!;
  if (m.t === 'look') wear(m.look!);
  else if (m.t === 'set') { ready = false; ed.setContent(m.html ?? ''); ed.undoManager.clear(); ready = true; }
  else if (m.t === 'focus') ed.focus();
  else if (m.t === 'put') {
    ed.focus();
    const x = document.createElement('div');
    if (m.kind === 'link') {
      if (!m.href) { ed.execCommand('unlink'); return; }
      const a = x.appendChild(document.createElement('a')); a.setAttribute('href', m.href); a.textContent = m.text || m.href;
      if (!ed.selection.isCollapsed() && ed.selection.getContent({ format: 'text' }) === m.text) { ed.execCommand('mceInsertLink', false, { href: m.href }); return; }
    } else if (m.kind === 'image') { const i = x.appendChild(document.createElement('img')); i.setAttribute('src', m.src ?? ''); i.setAttribute('alt', m.alt ?? ''); }
    else if (m.kind === 'table') { ed.execCommand('mceInsertTable', false, { rows: m.rows, columns: m.cols, options: { headerRows: 1 } }); return; }
    ed.insertContent(x.innerHTML);
  }
});
void look;
tell({ t: 'here' });
