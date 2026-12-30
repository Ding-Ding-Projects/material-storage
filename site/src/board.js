// Runs a design of the app by itself: draws its template from the state, answers presses and keeps the focus where it is.
// The build uses the same code to draw the first picture, so a design also shows without any script.
globalThis.MiniBoard = (() => {
  const VOID = /^(?:br|hr|img|input|link|meta|source|wbr|col)$/i, HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => HTML[c]);
  function parse(src) {
    const re = /<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:\s+[^\s=>/"]+(?:="[^"]*")?)*)\s*(\/?)>/gi, top = { c: [] }, stack = [top]; let at = 0, m;
    const text = (s) => { if (s) stack.at(-1).c.push(s); };
    while ((m = re.exec(src))) {
      text(src.slice(at, m.index)); at = re.lastIndex; if (!m[2]) continue;
      if (m[1]) { if (stack.at(-1).t !== m[2]) throw new Error(`</${m[2]}> closes <${stack.at(-1).t}>`); stack.pop(); continue; }
      const n = { t: m[2], a: [...m[3].matchAll(/([^\s=>/"]+)(?:="([^"]*)")?/g)].map((x) => [x[1], x[2] ?? '']), c: [] };
      stack.at(-1).c.push(n); if (!m[4] && !VOID.test(m[2])) stack.push(n);
    }
    text(src.slice(at)); if (stack.length > 1) throw new Error(`<${stack.at(-1).t}> is never closed`); return top.c;
  }
  const look = (path, scope) => { const p = path.trim(); if (p === 'true' || p === 'false') return p === 'true'; return p.split('.').reduce((v, k) => v?.[k], scope); };
  const whole = (s) => /^\{\{([^{}]*)\}\}$/.exec(s)?.[1], put = (s, scope, f) => s.replace(/\{\{([^{}]*)\}\}/g, (x, p) => f(look(p, scope)));
  function draw(nodes, scope, on) {
    let out = '';
    for (const n of nodes) {
      if (typeof n === 'string') { out += put(n, scope, esc); continue; }
      const get = (k) => n.a.find(([x]) => x === k)?.[1];
      if (n.t === 'sc-if') { if (look(whole(get('value')), scope)) out += draw(n.c, scope, on); continue; }
      if (n.t === 'sc-for') { for (const x of look(whole(get('list')), scope) || []) out += draw(n.c, { ...scope, [get('as')]: x }, on); continue; }
      out += '<' + n.t;
      for (const [k, v] of n.a) { if (/^on[A-Z]/.test(k)) { on.push(look(whole(v), scope)); out += ` data-${k.slice(2).toLowerCase()}="${on.length - 1}"`; } else out += ` ${k}="${put(v, scope, esc)}"`; }
      out += '>'; if (!VOID.test(n.t)) out += draw(n.c, scope, on) + `</${n.t}>`;
    }
    return out;
  }
  class DCLogic { constructor(props) { this.props = props; this.state = {}; } setState(s) { Object.assign(this.state, typeof s === 'function' ? s(this.state) : s); this.redraw?.(); } }
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return a.replaceWith(b);
    if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
    if (a.nodeType !== 1) return;
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    if (a.nodeName === 'INPUT' && a.value !== b.getAttribute('value') && b.hasAttribute('value')) a.value = b.getAttribute('value');
    const x = [...a.childNodes], y = [...b.childNodes];
    y.forEach((n, i) => (x[i] ? morph(x[i], n) : a.append(n))); x.slice(y.length).forEach((n) => n.remove());
  }
  const make = (template, props, code) => { const tree = parse(template), C = code(DCLogic), it = new C({ ...props }); return { it, html(on = []) { return draw(tree, it.renderVals(), on); } }; };
  function start(template, props, code) {
    const night = props.dark === true, hash = location.hash; const b = make(template, props, code), body = document.body; let on = [];
    const redraw = () => { on = []; const t = document.createElement('body'); t.innerHTML = b.html(on); morph(body, Object.assign(t, { className: body.className })); for (const k of ['w', 'h', 'dark']) if (keep[k] !== undefined) body.dataset[k] = keep[k]; };
    const keep = { ...body.dataset }; b.it.redraw = redraw;
    const light = (v) => { b.it.props.dark = night || !v; redraw(); }, sys = matchMedia('(prefers-color-scheme: light)');
    const inside = /(?:^#|-)(light|dark)$/.exec(hash); light(inside ? inside[1] === 'light' : sys.matches); if (!inside) sys.addEventListener('change', () => light(sys.matches));
    addEventListener('message', (e) => { if (e.source === parent && e.origin === location.origin && typeof e.data?.light === 'boolean') light(e.data.light); });
    addEventListener('click', (e) => { const l = e.target.closest?.('a[href]'); if (l) { e.preventDefault(); const to = /^(\w+)\.dc\.html$/.exec(l.getAttribute('href'))?.[1]; if (to && parent !== window) parent.postMessage({ open: to }, location.origin === 'null' ? '*' : location.origin); else if (to && window.LINKS) location.href = to + '.html'; return; } const x = e.target.closest?.('[data-click]'); if (x) on[x.dataset.click]?.(e); });
    addEventListener('input', (e) => { const x = e.target.closest?.('[data-change]'); if (x) on[x.dataset.change]?.(e); });
  }
  return { parse, make, start };
})();
