// One accessible modal: labelled dialog, focus kept inside, Escape and a click outside close it,
// and focus returns to where it was. The page behind is inert while it is open.
import { Aside, onTop } from './layers';
import { growFrom, opener, shrinkTo } from './motion/grow';
import { focusBack } from './focus-back';
import { moving } from './motion/list';
import { nothing, render, TemplateResult } from 'lit';
import { html } from './words';

export interface Modal { redraw(): void; close(): void }

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-icon-button, md-outlined-text-field, md-outlined-select, mr-select, iframe, md-switch, md-filter-chip';
let openCount = 0;
const shown = new Set<Modal>();
/** Draws every open dialog again, for something that has just been loaded. */
export const redrawModals = (): void => { for (const m of [...shown]) m.redraw(); };

/** Ends every open window, such as when what they show was locked. */
export const closeModals = (): void => { for (const m of [...shown]) m.close(); };

/** When the files lock, a dialog is put aside and comes back with them as it was left, because somebody may have typed in it.
 *  `stays: false` closes it instead: a search that starts anew, a question that has to be asked again, or something the lock screen needs too.
 *  `forget` empties what may not wait behind the lock, such as the password of the account. */
export function openModal(view: (m: Modal) => TemplateResult, o: { label: string; className?: string; alert?: boolean; onClose?: () => void; leave?: () => Promise<boolean>; stays?: boolean | (() => boolean); forget?: () => void }): Modal {
  const back = focusBack();
  const from = opener();
  const host = document.createElement('div');
  document.body.append(host);
  const behind = document.getElementById('app');
  openCount++;
  behind?.setAttribute('inert', '');
  let open = true, asking = false, away = false;
  // Escape and a click outside ask first when there is something to lose.
  const leave = async () => { if (asking) return; if (!o.leave) { modal.close(); return; } asking = true; try { if (await o.leave()) modal.close(); } finally { asking = false; } };
  const takeOut = () => {
    down(); host.remove();
    // The file viewer keeps the page out of reach for as long as it is there.
    if (--openCount === 0 && !document.querySelector('.f-viewer')) behind?.removeAttribute('inert');
  };
  const putIn = () => (host.querySelector<HTMLElement>('[autofocus]') ?? host.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]'))?.focus();
  const modal: Modal = {
    redraw() {
      if (!open || away) return;
      moving(host, () => render(html`<div class="scrim" @click=${(e: Event) => { if (e.target === e.currentTarget) void leave(); }}>
        <div class=${o.className ?? 'sheet'} role=${o.alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-label=${o.label} tabindex="-1" @keydown=${onKey}>${view(modal)}</div></div>`, host));
    },
    close() {
      if (!open) return;
      open = false; shown.delete(modal);
      if (!away) { shrinkTo(host.querySelector<HTMLElement>('.scrim > div'), 'dialogs', from); takeOut(); back(); }
      o.onClose?.();
    },
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); void leave(); return; }
    if (e.key !== 'Tab') return;
    const list = [...host.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
    else if (!e.shiftKey && i === list.length - 1) { e.preventDefault(); list[0].focus(); }
  };
  const aside: Aside = {
    away() {
      if (!(typeof o.stays === 'function' ? o.stays() : o.stays ?? true)) return false;
      // Drawn from nothing afterwards, so that no field still holds what was forgotten.
      away = true; takeOut(); if (o.forget) { o.forget(); render(nothing, host); } return true;
    },
    back() { if (!open) return; away = false; document.body.append(host); openCount++; behind?.setAttribute('inert', ''); layer(); modal.redraw(); putIn(); },
    end() { modal.close(); },
  };
  let down = () => {}; const layer = () => { down = onTop(host, () => void leave(), () => modal.close(), aside); }; layer();
  shown.add(modal);
  modal.redraw();
  growFrom(host.querySelector<HTMLElement>('.scrim > div'), typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches ? 'sheets' : 'dialogs', from);
  putIn();
  return modal;
}
