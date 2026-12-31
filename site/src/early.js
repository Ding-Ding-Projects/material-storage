// Runs before the page is drawn, so the chosen look and colours are there from the first moment.
(function () {
  var h = document.documentElement, get = function (k) { try { return localStorage.getItem('ms.' + k); } catch (e) { return null; } };
  var theme = get('theme'), plain = get('look') === 'plain';
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  h.classList.add(dark ? 'dark' : 'light', 'js');
  var tint = get('tint'), face = get('face'); if (tint) { var s = document.createElement('style'); s.id = 'css-tint'; s.textContent = tint; document.head.appendChild(s); } if (/^[a-z]+$/.test(face || '')) h.classList.add('f-' + face);
  if (/^(left|right|top|bottom)$/.test(get('view') || '')) h.classList.add('is-tabs', 't-' + get('view'));
  if (get('school') === 'on') h.classList.add('is-school');
  try { if (get('lock') && sessionStorage.getItem('ms.open') !== get('lock')) h.classList.add('is-shut'); } catch (e) { /* no store, no lock */ }
  if (plain) { h.classList.add('plain'); document.getElementById('css-modern').media = 'not all'; document.getElementById('css-plain').media = 'all'; }
})();
