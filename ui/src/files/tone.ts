// A folder can have any colour, and a moving one. A chosen colour gets one line in a small style sheet of its own,
// a little darker by day and lighter by night than it was picked, so the icon can be seen on both.
import { argbFromHex, Hct, hexFromArgb } from '@material/material-color-utilities';
import { onOwnTone } from './kinds';

export const OWN = /^#[0-9a-f]{6}$/i;
const known = new Set<string>();
export function seen(hex: string): [string, string] {
  const at = (least: number, most: number) => { const c = Hct.fromInt(argbFromHex(hex)); c.tone = Math.min(most, Math.max(least, c.tone)); return hexFromArgb(c.toInt()); };
  return [at(0, 54), at(66, 100)];
}
onOwnTone((color) => {
  if (!OWN.test(color) || known.has(color) || typeof document === 'undefined') return;
  known.add(color);
  const el = document.getElementById('own-tones') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'own-tones' })), [day, night] = seen(color);
  el.append(`[data-tone="${color}"] { color: light-dark(${day}, ${night}); }\n`);
});
