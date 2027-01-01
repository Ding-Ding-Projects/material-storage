// A person's own words for things, in the small windows as well. The page of the app knows them, so each text is asked for once.
(() => {
  const ask = window.handoff?.words; if (!ask) return;
  const known = new Map(), put = new WeakMap(), LABELS = ['aria-label', 'title', 'placeholder'], THEIRS = '[data-user-text], input, textarea, kbd, script, style'; let soon = false;
  const spots = function* () {
    const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 3) { if (/\S/.test(n.data) && !n.parentElement.closest(THEIRS)) yield { key: n, name: '', get: () => n.data, set: (v) => { n.data = v; } }; }
      else for (const a of LABELS) if (n.hasAttribute(a) && !n.closest('[data-user-text]')) yield { key: n, name: a, get: () => n.getAttribute(a), set: (v) => n.setAttribute(a, v) };
    }
  };
  async function go() {
    soon = false; const open = []; for (const s of spots()) { const t = s.get(); if (!known.has(t) && put.get(s.key)?.[s.name] !== t) open.push(t); }
    if (open.length) { const l = [...new Set(open)], r = await ask(l).catch(() => l); l.forEach((t, i) => known.set(t, r[i] ?? t)); }
    for (const s of [...spots()]) { const t = s.get(), to = known.get(t); if (to === undefined || to === t || put.get(s.key)?.[s.name] === t) continue; put.set(s.key, { ...put.get(s.key), [s.name]: to }); s.set(to); }
  }
  new MutationObserver(() => { if (!soon) { soon = true; queueMicrotask(() => void go()); } }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: LABELS });
})();
