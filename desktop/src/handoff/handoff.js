// The small window of one download. It shows what the main process says and asks it to act. Every text is put in as text.
(async () => {
  const T = {
    en: { start: 'Start this download?', from: (h) => `From ${h}`, unknown: 'The site has not said how large it is', open: 'This address is not protected on its way, so others on the network can see it.', name: 'Name', folder: 'Folder', main: 'Downloads', top: 'My files', find: 'Search the folders', regex: 'Search with a regular expression', none: 'No folder has that name.', bad: 'That expression is not complete.', locked: 'It is locked while it arrives. Nothing starts before you say so.', no: 'Cancel', later: 'Later', yes: 'Start', close: 'Close', first: 'Open your files first. The app is waiting for your password.', begin: 'Set up your files first.', app: 'Open Material Storage', here: (n) => `${n} is here`, facts: (s) => `${s ? `${s}, ` : ''}locked, in your files`, show: 'Show in its folder', openIt: 'Open' },
    yue: { start: '開始下載？', from: (h) => `來自 ${h}`, unknown: '個網站冇講有幾大', open: '呢個網址途中冇保護，同一網絡嘅人睇得到。', name: '名', folder: '資料夾', main: 'Downloads', top: '我嘅檔案', find: '搵資料夾', regex: '用正則表達式搵', none: '冇資料夾叫呢個名。', bad: '條式未寫完。', locked: '一路嚟一路上鎖。你未講開始，乜都唔會做。', no: '取消', later: '遲啲先', yes: '開始', close: '閂', first: '先打開你啲檔案。程式等緊你嘅密碼。', begin: '先設定好你啲檔案。', app: '打開 Material Storage', here: (n) => `${n} 到咗`, facts: (s) => `${s ? `${s}，` : ''}鎖住咗，喺你啲檔案入面`, show: '喺資料夾顯示', openIt: '打開' },
  };
  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) e[k] = v; else if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v); e.append(...kids.filter((x) => x !== undefined && x !== null)); return e; };
  const size = (n) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${u[i]}`; };
  const page = document.getElementById('page'), tell = (what) => handoff.do(what);
  let a = await handoff.ask(); if (!a) return; const root = document.documentElement;
  if (a.look) { for (const [k, v] of Object.entries(a.look.colors)) if (v) root.style.setProperty(k, v); root.dataset.look = a.look.look; root.style.colorScheme = a.look.dark ? 'dark' : 'light'; if (!a.look.dark) root.dataset.light = ''; }
  const yue = a.look ? a.look.yue : /^(zh-hk|yue)/i.test(navigator.language), t = yue ? T.yue : T.en; if (yue) root.lang = 'zh-HK';
  const x = () => el('button', { class: 'x', type: 'button', 'aria-label': t.close, onclick: () => tell('close') }, '×'); page.removeAttribute('aria-busy');
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('.box')) tell('close'); });
  if (a.kind === 'done') {
    document.title = t.here(a.name); page.setAttribute('role', 'status');
    page.append(el('header', {}, el('span', { class: 'done', 'aria-hidden': 'true' }), el('h1', { title: a.name }, t.here(a.name)), x()), el('p', { class: 'soft' }, t.facts(a.size ? size(a.size) : '')), el('div', { class: 'actions' }, el('button', { type: 'button', class: a.runs ? 'main' : '', onclick: () => tell('folder') }, t.show), a.runs ? null : el('button', { type: 'button', class: 'main', onclick: () => tell('open') }, t.openIt))); return;
  }
  document.title = t.start; let folder = { id: '', name: t.main }, wrote = false;
  const error = el('p', { id: 'error', class: 'warn', role: 'alert' }), name = el('input', { id: 'name', type: 'text', maxlength: '200', spellcheck: 'false', autocomplete: 'off', oninput: () => { wrote = true; } }); name.value = a.name ?? '';
  const shown = el('span', {}, folder.name), pick = el('button', { type: 'button', class: 'pick', id: 'folder', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-labelledby': 'folder-name folder', onclick: () => choose() }, shown);
  async function choose() {
    const n = await handoff.ask().catch(() => null); if (n?.folders) a.folders = n.folders;
    let regex = false, at = 0, list = []; const all = [{ id: '', name: t.main }, { id: 'root', name: t.top }, ...a.folders.filter((f) => f.name !== 'Downloads')], input = el('input', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'folders', 'aria-label': t.find, placeholder: t.find }), ul = el('ul', { id: 'folders', role: 'listbox', 'aria-label': t.folder }), rx = el('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': t.regex, title: t.regex, onclick: () => { regex = !regex; rx.setAttribute('aria-pressed', String(regex)); draw(); input.focus(); } }, '.*');
    const box = el('div', { class: 'box', role: 'dialog', 'aria-label': t.folder }, el('div', { class: 'find' }, input, rx, el('button', { type: 'button', class: 'x', 'aria-label': t.close, onclick: () => shut() }, '×')), ul), shut = () => { box.remove(); pick.setAttribute('aria-expanded', 'false'); pick.focus(); }, take = (f) => { folder = f; shown.textContent = f.name; shut(); };
    function draw() {
      let test = (n) => n.toLowerCase().includes(input.value.trim().toLowerCase()), bad = false; if (regex && input.value) try { const r = new RegExp(input.value.slice(0, 200), 'i'); test = (n) => r.test(n.slice(0, 500)); } catch { bad = true; }
      list = bad ? [] : all.filter((f) => test(f.name)); at = Math.min(at, Math.max(0, list.length - 1)); ul.replaceChildren(...(list.length ? list.slice(0, 300).map((f, i) => el('li', { 'data-user-text': !!f.id && f.id !== 'root', role: 'option', id: `f${i}`, class: i === at ? 'at' : '', 'aria-selected': String(f.id === folder.id), onclick: () => take(f) }, f.name)) : [el('p', { class: 'none', role: 'status' }, bad ? t.bad : t.none)])); input.setAttribute('aria-activedescendant', list.length ? `f${at}` : ''); ul.querySelector('.at')?.scrollIntoView({ block: 'nearest' });
    }
    input.oninput = () => { at = 0; draw(); }; box.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % (list.length || 1); draw(); } else if (e.key === 'Enter' && e.target === input && list[at]) { e.preventDefault(); take(list[at]); } };
    document.body.append(box); pick.setAttribute('aria-expanded', 'true'); draw(); input.focus();
  }
  const buttons = [], start = (later) => async () => { if (!a.ready) return; for (const b of buttons) b.disabled = true; const r = await handoff.start({ name: name.value, own: wrote, parent: folder.id, later }); if (!r.ok) { error.textContent = r.error; for (const b of buttons) b.disabled = false; } };
  const body = el('div', { style: 'display: contents' }), actions = el('div', { class: 'actions' });
  function draw() {
    const go = el('button', { type: 'submit', class: 'main' }, t.yes), later = el('button', { type: 'button', class: 'tone', onclick: start(true) }, t.later); buttons.splice(0, 9, go, later);
    body.replaceChildren(...[a.error ? el('p', { class: 'warn' }, a.error) : null, ...(a.ready ? [el('div', { class: 'field' }, el('label', { for: 'name' }, t.name), name), el('div', { class: 'field' }, el('span', { id: 'folder-name' }, t.folder), pick), el('small', {}, t.locked)] : [el('p', { role: 'status' }, a.account ? t.first : t.begin)])].filter(Boolean));
    actions.replaceChildren(...[el('button', { type: 'button', onclick: () => tell('close') }, t.no), ...(a.error ? [] : a.ready ? [later, go] : [el('button', { type: 'button', class: 'main', onclick: () => tell('app') }, t.app)])]); actions.lastElementChild.focus();
  }
  page.append(el('header', {}, el('span', { class: 'mark', 'aria-hidden': 'true' }), el('h1', {}, t.start), x()), el('div', { class: 'what' }, el('strong', { 'data-user-text': true }, a.name || ''), el('small', {}, [a.size ? size(a.size) : t.unknown, a.host ? t.from(a.host) : ''].filter(Boolean).join('. ')), a.open ? el('small', { class: 'warn' }, t.open) : null), el('form', { style: 'display: contents', onsubmit: (e) => { e.preventDefault(); void start(false)(); } }, body, error, actions)); draw();
  // Once the files are open, the question goes on by itself.
  while (!a.ready && !a.error) { await new Promise((r) => setTimeout(r, 900)); const n = await handoff.ask().catch(() => null); if (!n) return; if (n.ready || n.account !== a.account) { a = n; draw(); } }
})();
