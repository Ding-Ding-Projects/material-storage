// The right-click menu of the small windows: the same search and pattern bar as everywhere in the app.
(() => {
  const door = window.smallMenu; if (!door) return;
  const yue = () => /^(zh|yue)/i.test(document.documentElement.lang), w = (en, zh) => (yue() ? zh : en); let close = () => {};
  door.on((p) => {
    close(); const before = document.activeElement, box = document.createElement('div'); box.className = 'small-menu';
    const items = [...p.words.map((x) => [x, 'spell', x]), ...(p.word ? [[w(`Add "${p.word}" to the dictionary`, `將「${p.word}」加入字典`), 'learn', p.word]] : []), [w('Undo', '復原'), 'undo', 0, 'Ctrl+Z'], [w('Redo', '重做'), 'redo', 0, 'Ctrl+Y'], [w('Cut', '剪下'), 'cut', 0, 'Ctrl+X'], [w('Copy', '複製'), 'copy', 0, 'Ctrl+C'], [w('Paste', '貼上'), 'paste', 0, 'Ctrl+V'], [w('Select all', '全部揀晒'), 'selectAll', 0, 'Ctrl+A']];
    box.innerHTML = '<div class="find"><input type="search" autocomplete="off" spellcheck="false"><button type="button" aria-pressed="false">.*</button></div><p role="status"></p><div role="menu"></div>';
    const [field, rx, said, list] = [box.querySelector('input'), box.querySelector('button'), box.querySelector('p'), box.querySelector('[role=menu]')]; let regex = false;
    field.setAttribute('aria-label', w('Search this menu', '搵選單')); field.placeholder = w('Search', '搜尋'); rx.setAttribute('aria-label', w('Use a regular expression', '用規則表達式')); rx.title = rx.getAttribute('aria-label');
    const run = (i) => { close(); void door.do(i[1], i[2] || undefined); };
    const draw = () => {
      let re, bad = ''; try { re = new RegExp(regex ? field.value : field.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } catch { bad = w('That pattern does not work', '呢個規則寫法唔得'); }
      const shown = bad ? [] : items.filter((i) => re.test(i[0])); said.textContent = bad || (shown.length ? '' : w('No entry matches.', '冇符合嘅選項。'));
      list.replaceChildren(...shown.map((i) => { const b = document.createElement('button'), s = document.createElement('span'); b.type = 'button'; b.setAttribute('role', 'menuitem'); s.textContent = i[0]; b.append(s); if (i[3]) { const k = document.createElement('kbd'); k.textContent = i[3]; b.append(k); } b.disabled = p.can[i[1]] === false; b.onclick = () => run(i); return b; }));
    };
    field.oninput = draw; rx.onclick = () => { regex = !regex; rx.setAttribute('aria-pressed', String(regex)); draw(); field.focus(); };
    const away = (e) => { if (!box.contains(e.target)) close(false); };
    const keys = (e) => {
      const l = [...list.querySelectorAll('button:not(:disabled)')], i = l.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (field.value) { field.value = ''; draw(); field.focus(); } else close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length]?.focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? (i ? l.at(-1) : field) : l[i - 1])?.focus(); } else if (e.key === 'Enter' && e.target === field) { e.preventDefault(); l[0]?.click(); }
    };
    close = (back = true) => { box.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', keys, true); close = () => {}; if (back) before?.focus?.(); };
    addEventListener('pointerdown', away, true); addEventListener('keydown', keys, true); draw(); document.body.append(box);
    const r = box.getBoundingClientRect(); box.style.left = `${Math.max(6, Math.min(p.x, innerWidth - r.width - 6))}px`; box.style.top = `${Math.max(6, Math.min(p.y, innerHeight - r.height - 6))}px`; field.focus();
  });
})();
