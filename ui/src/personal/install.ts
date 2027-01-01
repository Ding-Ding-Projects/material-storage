// Starts every personalisation feature once: the edited-element style sheet, the accent rainbow,
// the app mark, toy locks, the why-is-this-off card, the narrator and the outside schedule sources.
import { settings } from '../settings';
import { reducedMotion, applyTheme, paintColours, seedFrom } from '../theme';
import { tp } from '../i18n';
import { MenuItem } from '../ui';
import { appearance, appearanceCss, selectorFor, pageOf, nameOf } from './appearance';
import { openAppearanceEditor } from './appearance-editor';
import { rainbowStore, rainbowAt, RAINBOW_SECONDS, RAINBOW_STEPS } from './picker';
import { applyLogo } from './logo';
import { installLockGuard, openLockWizard, mark, lockable } from './locks';
import { installExplainer } from './explainer';
import { checkScreenReader } from './narrator';
import { checkVault } from './vault';
import { skin } from '../skin';
import { startScheduleSources } from './schedule-sources';

// The floating panels and cards must stay usable in the plain look, which removes the app styles.
const STRUCTURE = `.float-panel{position:fixed;z-index:60;display:flex;flex-direction:column;background:Canvas;color:CanvasText;border:1px solid;}
.float-panel .panel-body{overflow:auto;padding:12px;flex:1;min-height:0}.float-panel .panel-head{display:flex;gap:8px;align-items:center;padding:4px 8px;cursor:move;touch-action:none}
.float-panel .panel-head h2{flex:1;min-width:0;margin:0;font-size:1rem}.panel-edge{display:none}
.explainer{position:fixed;z-index:70;max-width:min(300px,94vw);background:Canvas;color:CanvasText;border:1px solid;padding:8px 12px}
.qr{width:180px;height:180px}.colour-field{position:relative;height:150px;touch-action:none;background:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(calc(var(--hue)*1deg) 100% 50%))}
.colour-dot{position:absolute;width:14px;height:14px;margin:-7px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #000;pointer-events:none}
.colour-chip{display:inline-block;width:28px;height:28px;border-radius:6px;border:1px solid;vertical-align:middle;background:linear-gradient(var(--chip,transparent),var(--chip,transparent)),repeating-conic-gradient(#b5b5b5 0 25%,#fff 0 50%) 0 0/10px 10px}.hue-line{background:linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)}.colour-typed{display:flex;gap:10px;align-items:center}[data-locked]{opacity:.55;cursor:not-allowed}`;

let at = 0;
let spin: ReturnType<typeof setInterval> | undefined;
/** Turns the accent around the colour wheel, from the chosen colour on, or holds it there under reduced motion. */
function rainbow(): void {
  clearInterval(spin);
  spin = undefined;
  const r = rainbowStore.get(), seconds = RAINBOW_SECONDS[r.level - 1];
  document.documentElement.style.setProperty('--rainbow-time', `${seconds}s`);
  const moves = () => rainbowStore.get().on && settings.effective().look !== 'plain' && !reducedMotion(settings.effective());
  seedFrom(() => (moves() ? rainbowAt(settings.effective().seedColor, at) : undefined));
  applyTheme();
  // A phone that draws its own lists paints them anew with every step, so it gets fewer and larger ones: that saves its battery.
  const step = (seconds * 1000) / RAINBOW_STEPS, by = skin() ? Math.max(1, Math.ceil(600 / step)) : 1;
  if (moves()) spin = setInterval(() => { if (document.hidden) return; at = (at + by) % RAINBOW_STEPS; paintColours(); }, step * by);
}

export function applyAppearance(): void {
  let el = document.getElementById('user-look') as HTMLStyleElement | null;
  if (!el) { el = document.createElement('style'); el.id = 'user-look'; document.head.append(el); }
  const s = settings.effective();
  const css = s.look === 'plain' ? '' : appearanceCss(appearance.get(), reducedMotion(s));
  // Writing the same text again would still make the browser work out every style afresh.
  if (el.textContent !== css) el.textContent = css;
}

/** The right-click entries for whatever was clicked. */
export function elementMenu(target: Element): MenuItem[] {
  const el = target.closest('button, a, .card, h1, h2, h3, li, p, label, header, nav, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button') ?? target;
  if (el.closest('.float-panel, .context-menu')) return [];
  const page = pageOf(el);
  return [
    { label: tp('Edit appearance…', '改外觀…'), run: () => openAppearanceEditor(el) },
    ...(lockable(el) ? [{ label: tp('Lock…', '鎖住…'), run: () => openLockWizard({ selector: selectorFor(el), page, name: nameOf(el), kind: 'element' }, el) }] : []),
  ];
}

let installed = false;
export function installPersonal(redraw: () => void): void {
  if (installed) return;
  installed = true;
  const structure = document.createElement('style');
  structure.id = 'personal-structure';
  structure.textContent = STRUCTURE;
  document.head.append(structure);
  applyAppearance();
  appearance.subscribe(applyAppearance);
  settings.subscribe(() => { applyAppearance(); if (rainbowStore.get().on) rainbow(); });
  rainbowStore.subscribe(rainbow);
  rainbow();
  applyLogo();
  installLockGuard();
  addEventListener('hashchange', () => queueMicrotask(mark));
  installExplainer();
  void checkScreenReader();
  void checkVault().then(redraw);
  startScheduleSources(() => { applyTheme(); redraw(); });
}
