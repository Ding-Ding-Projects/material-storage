// The Momentum focus aid: after an action that has an obvious follow up, offer it.
import { settings } from './settings';
import { t } from './i18n';
import { toast } from './ui';

export interface NextStep { key: string; href: string }
export function nextStep(op: string): NextStep | null {
  switch (op) {
    case 'bring': return { key: 'next.bring', href: '#/places' };
    case 'place': return { key: 'next.place', href: '#/files' };
    case 'share': return { key: 'next.share', href: '#/shared' };
    default: return null;
  }
}
export function offerNext(op: string): void {
  if (!settings.effective().adhd.momentum) return;
  const next = nextStep(op);
  if (next) toast(t(next.key), { action: t('action.open'), onAction: () => { location.hash = next.href; }, timeout: 10000 });
}
