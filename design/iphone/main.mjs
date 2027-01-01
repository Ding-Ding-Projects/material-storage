// The screens put together so that they can be used: tabs, swipes, holding, picking, sheets and going back.
import * as s from './screens.mjs';
import { nav } from './kit.mjs';
const show = (k, x) => `<sc-if value="{{${k}}}" hint-placeholder-val="{{ ${k === 'is0'} }}">${x}</sc-if>`;
export const body = `<div data-stage="1" style="position: absolute; inset: 0">${[s.home(), s.files(), s.photos(), s.sharedPage(), s.morePage()].map((x, i) => show(`is${i}`, x)).join('')}</div>${show('deep', `<div data-deep="1" style="position: absolute; inset: 0; z-index: 2; box-shadow: -20px 0 60px rgba(0,0,0,.4)">${show('dFolder', s.folder())}${show('dSettings', s.settings())}${show('dDuck', s.duck())}${show('dTools', s.toolsPage())}${show('dSearch', s.searchPage())}${show('dBell', s.notices())}</div>`)}${show('bar', nav(0, true))}${show('picks', `<div class="gl" style="position: absolute; left: 12px; right: 12px; top: 54px; height: 60px; border-radius: 30px; z-index: 4; display: flex; align-items: center; gap: 6px; padding: 0 8px"><button class="ib" aria-label="Stop picking" data-unpick="1"><span style="font-size: 26px; line-height: 1">×</span></button><strong class="f1" style="font-size: 19px">{{count}} picked</strong><button class="chip" data-all="1">All</button></div>${s.pickBar()}`)}${show('view', s.viewer())}${show('sAdd', s.add())}${show('sMenu', s.menu())}${show('sAccount', s.account())}${show('sFilter', s.filter())}${show('sDetails', s.details())}${show('held', s.holdMenu())}${show('said', `<div role="status" style="position: absolute; left: 12px; right: 12px; bottom: 102px; z-index: 7; height: 54px; border-radius: 27px; background: var(--on); color: var(--bg); padding: 0 8px 0 20px; display: flex; align-items: center"><span class="f1 cut" style="font-weight: 540">{{say}}</span><button style="height: 40px; padding: 0 16px; border-radius: 20px; font-weight: 640" data-undo="1">Undo</button></div>`)}`;
export const more = '.it{transition:height .28s,opacity .2s}.pick .fr [data-sheet]{visibility:hidden}.pick [data-row].on .fr{background:var(--pc);color:var(--onpc)}.pick [data-row].on .mut{color:inherit}[data-photo]{transition:padding .2s,border-radius .2s}.pick [data-photo].on{padding:9px!important;border-radius:22px!important;background:var(--pc)!important}.pg{touch-action:pan-y}';
export const root = ' ref="{{root}}" onPointerDown="{{down}}" onPointerMove="{{move}}" onPointerUp="{{up}}" onPointerCancel="{{up}}" onClick="{{tap}}"';
export const state = "{ tab: 0, deep: '', sheet: '', view: false, picks: 0, picking: false, held: false, say: '' }";
export const vals = `root: this.root, down: this.down, move: this.move, up: this.up, tap: this.tap, is0: S.tab === 0, is1: S.tab === 1, is2: S.tab === 2, is3: S.tab === 3, is4: S.tab === 4, ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => ['t' + i, S.tab === i ? 'on' : ''])), deep: !!S.deep, dFolder: S.deep === 'folder', dSettings: S.deep === 'settings', dDuck: S.deep === 'duck', dTools: S.deep === 'tools', dSearch: S.deep === 'search', dBell: S.deep === 'bell', bar: !S.picking && S.deep !== 'search', picks: S.picking, count: S.picks, view: S.view, sAdd: S.sheet === 'add', sMenu: S.sheet === 'menu', sAccount: S.sheet === 'account', sFilter: S.sheet === 'filter', sDetails: S.sheet === 'details', held: S.held, said: !!S.say, say: S.say`;
export const logic = `
root = (e) => { this.el = e; };
k = () => this.el.getBoundingClientRect().width / 390;
q = (s) => this.el.querySelector(s);
quick = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
slide(e, x, then) { if (!e) return then && then(); e.style.transition = this.quick() ? 'none' : 'transform .34s cubic-bezier(.2,.9,.25,1.04)'; e.style.transform = x; setTimeout(() => { e.style.transition = ''; then && then(); }, this.quick() ? 0 : 330); }
say(t) { clearTimeout(this.t); this.setState({ say: t }); this.t = setTimeout(() => this.setState({ say: '' }), 3200); }
shut() { const sh = this.q('.sh'); if (sh) this.slide(sh, 'translateY(110%)', () => this.setState({ sheet: '', held: false })); else this.setState({ sheet: '', held: false }); }
goBack() { this.slide(this.q('[data-deep]'), 'translateX(105%)', () => this.setState({ deep: '' })); }
items = () => [...this.el.querySelectorAll('[data-deep] [data-row], [data-deep] [data-photo]')].length ? [...this.el.querySelectorAll('[data-deep] [data-row]')] : [...this.el.querySelectorAll('[data-stage] [data-row], [data-stage] [data-photo]')];
pick(e, on) { if (!e) return; e.classList.toggle('on', on); this.el.classList.add('pick'); this.setState({ picking: true, picks: this.items().filter((x) => x.classList.contains('on')).length }); this.el.classList.add('pick'); }
unpick() { this.items().forEach((x) => x.classList.remove('on')); this.el.classList.remove('pick'); this.setState({ picking: false, picks: 0 }); }
paint(row, x) { const s = row.querySelector('[data-slide]'), l = row.querySelector('[data-lead]'), t = row.querySelector('[data-trail]'), f = row.querySelector('[data-full]'); s.style.transform = 'translateX(' + x + 'px)'; l.style.width = Math.max(x, 0) + 'px'; t.style.width = Math.max(-x, 0) + 'px'; f.style.flexGrow = x < -270 ? 30 : 1; }
settle(row, x) { const from = this.now || 0, t0 = performance.now(), quick = this.quick(); const go = (t) => { const p = quick ? 1 : Math.min(1, (t - t0) / 240), v = from + (x - from) * (1 - Math.pow(1 - p, 3)); this.paint(row, v); if (p < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); this.now = x; this.open = x ? row : null; }
down = (e) => {
  const r = this.el.getBoundingClientRect(), k = this.k(), x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k, near = (s) => e.target.closest(s);
  this.moved = false; this.g = { x, y, k, r, row: near('[data-row]'), photo: near('[data-photo]'), sheet: near('[data-drag]'), viewer: near('[data-viewer]'), edge: x < 26 && this.state.deep, at: this.open && this.open === near('[data-row]') ? this.now : 0 };
  if (this.open && this.open !== this.g.row) this.settle(this.open, 0);
  clearTimeout(this.hold); const g = this.g;
  if (!this.state.sheet && !this.state.view && !this.state.held && (g.row || g.photo) && !this.state.picking) this.hold = setTimeout(() => { if (this.moved) return; this.moved = true; if (g.photo) { g.sweep = true; this.pick(g.photo, true); } else this.setState({ held: true }); }, 430);
};
move = (e) => {
  const g = this.g; if (!g) return; const dx = (e.clientX - g.r.left) / g.k - g.x, dy = (e.clientY - g.r.top) / g.k - g.y;
  if (!g.mode && Math.hypot(dx, dy) < 9) return; if (!g.sweep) clearTimeout(this.hold);
  if (!g.mode) { g.mode = g.sweep || this.state.picking ? 'sweep' : g.viewer && !g.sheet ? 'viewer' : g.sheet ? (dy > 0 && g.sheet.scrollTop <= 0 ? 'sheet' : 'none') : g.edge ? 'back' : g.row && Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'none'; try { if (g.mode !== 'none') this.el.setPointerCapture(e.pointerId); } catch (x) {} }
  if (g.mode === 'none') return; this.moved = true; g.dx = dx; g.dy = dy;
  if (g.mode === 'swipe') { let x = g.at + dx; if (x > 0) x = x > 130 ? 130 + (x - 130) * .3 : x; this.now = x; this.paint(g.row, x); }
  if (g.mode === 'back') this.q('[data-deep]').style.transform = 'translateX(' + Math.max(0, dx) + 'px)';
  if (g.mode === 'sheet') g.sheet.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
  if (g.mode === 'viewer') this.q('[data-viewpic]').style.transform = Math.abs(dy) > Math.abs(dx) ? 'translateY(' + Math.max(0, dy) + 'px) scale(' + (1 - Math.max(0, dy) / 1400) + ')' : 'translateX(' + dx + 'px)';
  if (g.mode === 'sweep') { const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-row], [data-photo]'); if (t && this.el.contains(t) && !t.classList.contains('on')) this.pick(t, true); }
};
up = () => {
  clearTimeout(this.hold); const g = this.g; this.g = null; if (!g || !g.mode) return; const x = this.now || 0, name = g.row?.dataset.row;
  if (g.mode === 'swipe') { if (x < -270) { this.settle(g.row, -390); const row = g.row; row.style.height = row.offsetHeight + 'px'; setTimeout(() => { row.style.height = '0px'; row.style.opacity = 0; this.gone = row; this.open = null; this.say(name + ' went to the bin'); }, 230); } else if (x > 100) { this.settle(g.row, 0); this.say(name + ' has a star'); } else this.settle(g.row, x < -70 ? -204 : 0); }
  if (g.mode === 'back') g.dx > 120 ? this.goBack() : this.slide(this.q('[data-deep]'), 'translateX(0)');
  if (g.mode === 'sheet') g.dy > 110 ? this.shut() : this.slide(g.sheet, 'translateY(0)');
  if (g.mode === 'viewer') { if (g.dy > 120) this.setState({ view: false }); else if (g.dy < -60) { this.slide(this.q('[data-viewpic]'), 'none'); this.setState({ sheet: 'details' }); } else this.slide(this.q('[data-viewpic]'), 'none'); }
};
tap = (e) => {
  if (this.moved) { this.moved = false; return; } const at = (s) => e.target.closest('[data-' + s + ']'), v = (s) => at(s)?.getAttribute('data-' + s);
  if (at('undo')) { if (this.gone) { this.gone.style.height = ''; this.gone.style.opacity = 1; this.now = -390; this.settle(this.gone, 0); this.gone = null; } return this.setState({ say: '' }); }
  if (at('unpick')) return this.unpick(); if (at('all')) { this.items().forEach((x) => x.classList.add('on')); return this.pick(this.items()[0], true); }
  if (this.state.picking && (at('row') || at('photo'))) { const t = at('row') || at('photo'); return this.pick(t, !t.classList.contains('on')); }
  if (at('sheet')) return this.setState({ sheet: v('sheet') }); if (at('close')) return this.setState({ view: false }); if (at('back')) return this.goBack();
  if (at('tab')) return this.setState({ tab: +v('tab'), deep: '', sheet: '' });
  if (at('go')) { const to = { recent: 'folder', account: 'settings', pages: 'settings', twins: 'folder' }[v('go')] || v('go'); return this.setState({ deep: to, sheet: '' }); }
  if (at('drag')) return; if (at('shut')) return this.shut(); if (at('open') && !this.open) return v('open') === 'folder' ? this.setState({ deep: 'folder' }) : this.setState({ view: true });
  if (this.open) this.settle(this.open, 0);
};`;
