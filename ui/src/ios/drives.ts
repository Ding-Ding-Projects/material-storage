// The drives of an account in the sheet of the person: a tap changes to another one, and the one that is open has a tick.
import { tp } from '../i18n';
import { addDrive, drivesNow, glyph, how, nameOf, show } from '../files/my-drives';
import { me } from '../files/state';
import type { Line, Part } from './describe';

export function drivesPart(): Part | undefined {
  const l = drivesNow().filter((d) => !d.aside && !d.leaving); if (!me().drives) return undefined;
  const line = (d: (typeof l)[number]): Line => ({ id: `drive ${d.id}`, title: nameOf(d), theirs: !!d.name || undefined, sub: how(d).text, icon: glyph(d.icon), tone: d.color || 'sc', picked: d.id === me().drive || undefined, bad: how(d).tone === 'bad' || undefined, run: () => void show(d.id) });
  return { id: 'drives', style: 'lines', title: tp('Drives', '磁碟'), more: tp('All drives', '所有碟'), onMore: () => { location.hash = '#/drives'; }, items: [...l.map(line), { id: 'new drive', title: tp('Add a drive', '加隻碟'), icon: 'add', after: 'next', run: addDrive }] };
}
