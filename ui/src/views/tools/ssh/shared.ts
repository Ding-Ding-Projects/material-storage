// A question with one sentence under it, for what cannot simply be undone.
import { html } from '../../../words';
import { btn } from '../../../c';
import { tp } from '../../../i18n';
import { openModal } from '../../../modal';
export function yesNo(title: string, about: string, yes: string, danger = true): Promise<boolean> {
  return new Promise((ok) => { let is = false; const m = openModal(() => html`<div class="pv-ask"><h2 data-user-text>${title}</h2><p>${about}</p><div class="row end">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}<span class=${danger ? 'pv-danger' : ''}>${btn(yes, () => { is = true; m.close(); }, { id: 'ssh-sure' })}</span></div></div>`, { label: title, alert: danger, onClose: () => ok(is) }); });
}
