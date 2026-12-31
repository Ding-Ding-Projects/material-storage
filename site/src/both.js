// Both languages at once. A string for this view holds the English words and, between two signs that no font draws, the Cantonese ones.
// In text they become a smaller second line; in names for screen readers and hints they follow a stroke.
const A = '\uE000', B = '\uE001', RX = /\uE000([^\uE000\uE001]*)\uE001/g;
export const join = (a, b) => (typeof a === 'string' ? (typeof b === 'string' && b.trim() && b !== a ? a + A + b + B : a) : a);
export const say = (lang) => (a, b) => (lang === 'both' ? join(a, b) : lang === 'yue' ? b : a);
export const flat = (s) => String(s).replace(RX, ' / $1');
export const first = (s) => String(s).replace(RX, '');
/** Puts words in the places of a string. In a string of both languages each half gets its own half of the word. */
export const fill = (s, v) => { const put = (x, of) => x.replace(/\{(\w+)\}/g, (m, k) => (k in v ? of(v[k]) : m)), own = (x) => (typeof x === 'string' && x.includes(A) ? [first(x), [...x.matchAll(RX)].map((m) => m[1]).join(' ')] : [x, x]); return s.includes(A) ? s.split(/(\uE000[^\uE001]*\uE001)/).map((x) => (x[0] === A ? put(x, (y) => own(y)[1]) : put(x, (y) => own(y)[0]))).join('') : put(s, (y) => y); };
const second = (s) => `<span class="h-2" lang="yue-Hant-HK">${s}</span>`;
/** For the build: signs inside a tag become plain words, signs in text become a second line. Scripts keep theirs. */
export const settle = (html) => html.replace(/<script\b[\s\S]*?<\/script>|<title>[\s\S]*?<\/title>|<text\b[\s\S]*?<\/text>|<[^>]+>|[^<]+/g, (m) => (!m.includes(A) || m.startsWith('<script') ? m : m[0] === '<' ? flat(m) : m.replace(RX, (x, s) => second(s))));
/** For the browser: the same for everything a script adds later. */
export function watch(root) {
  const NAMES = ['aria-label', 'title', 'placeholder', 'alt', 'content'];
  const text = (n) => {
    if (!n.data.includes(A)) return; const p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) return;
    if (p.namespaceURI !== 'http://www.w3.org/1999/xhtml' || p.nodeName === 'TITLE') { n.data = flat(n.data); return; }
    if (!n.data.match(RX)) { n.data = n.data.replace(/[\uE000\uE001]/g, ' '); return; }
    const f = document.createDocumentFragment(); let at = 0; for (const m of n.data.matchAll(RX)) { if (m.index > at) f.append(n.data.slice(at, m.index)); const s = document.createElement('span'); s.className = 'h-2'; s.lang = 'yue-Hant-HK'; s.textContent = m[1]; f.append(s); at = m.index + m[0].length; } f.append(n.data.slice(at)); n.replaceWith(f);
  };
  const names = (e) => { for (const k of NAMES) { const v = e.getAttribute(k); if (v?.includes(A)) e.setAttribute(k, flat(v)); } };
  const all = (n) => { if (n.nodeType === 3) return text(n); if (n.nodeType !== 1) return; names(n); const w = document.createTreeWalker(n, 5), l = []; while (w.nextNode()) l.push(w.currentNode); for (const x of l) x.nodeType === 3 ? text(x) : names(x); };
  new MutationObserver((l) => { for (const m of l) if (m.type === 'childList') m.addedNodes.forEach(all); else if (m.type === 'characterData') text(m.target); else names(m.target); }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: NAMES });
  all(root);
}
