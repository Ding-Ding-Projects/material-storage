// Whatever says that something is missing lets you add it right there, in the same stored value as its own page.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { useDoor } from '../src/files/client';
import { mender } from '../src/mend';
import { settings } from '../src/settings';
import '../src/editor';

const root = join(__dirname, '../..'), settle = (ms = 50) => new Promise((r) => { setTimeout(r, ms); });
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? (n === 'vendor' ? [] : files(p)) : /\.(ts|mjs|js)$/.test(n) ? [p] : []; });
const lines = ['desktop/src', 'core/src', 'ui/src'].flatMap((d) => files(join(root, d))).flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l, i) => [`${f.slice(root.length + 1)}:${i + 1}`, l] as const)).filter(([, l]) => !/^\s*(\/\/|\*|\/\*)/.test(l));
const buttons = () => [...document.querySelectorAll<HTMLElement>('button, md-filled-button, md-text-button, md-filled-tonal-button, [role=menuitem]')], press = async (t: string) => { let b: HTMLElement | undefined; for (let i = 0; i < 60 && !b; i++) { b = buttons().filter((x) => x.textContent!.trim().endsWith(t)).at(-1); if (!b) await settle(); } expect(b, t).toBeTruthy(); b!.click(); await settle(); };
afterEach(() => { document.body.replaceChildren(); });

describe('no message leaves people to look for a setting', () => {
  it('names what is missing wherever it sends people to Settings', () => {
    const say = lines.filter(([, l]) => /['`][^'`]*\b(?:[Ii]n|[Tt]o|[Oo]pen) (?:your |the )?(?:Settings|Configuration)\b[^'`]*['`]/.test(l)); expect(say.length).toBeGreaterThan(1);
    // A link back to the page it came from, a hidden button that has a shortcut too, where a file is kept, and where an answer can be changed later: nothing is missing there.
    expect(say.filter(([, l]) => !/needs: '\w+'/.test(l) && !/'(motion\.back|a11y\.hide\.body|layouts\.about)'/.test(l) && !l.includes('You can change this in Settings.')).map(([at, l]) => `${at} ${l.trim().slice(0, 120)}`)).toEqual([]);
    for (const [, l] of say) { const n = /needs: '(\w+)'/.exec(l)?.[1]; if (n) expect(mender(n)?.label(), n).toBeTruthy(); }
  });
  it('has no button beside a missing storage place that only leads to its page', () => { expect(lines.filter(([at, l]) => /^ui\/src\/files\/(share|details)/.test(at) && /#\/places/.test(l)).map(([at]) => at)).toEqual([]); });
});
it('connects a storage place from the share window and goes on there', async () => {
  settings.set({ look: 'modern', language: 'en', onboarded: true } as any); let most = 0; const asked: [string, any][] = [], state = () => ({ signedIn: true, email: 'a@b.co', device: { id: 'd', name: 'PC', kind: 'windows' }, can: {}, ready: {}, places: [] });
  useDoor({ call: async (op: string, o: any) => { asked.push([op, o]); if (op === 'place.docker') most = 60 << 20; return { value: op === 'state' ? state() : op === 'shareWays' ? { most, live: null } : op === 'share' ? { link: 'https://a.test/#1.x.y' } : {} }; }, on: () => () => {} } as any);
  const { start } = await import('../src/files/state'), { askShare } = await import('../src/files/share'); start(); await settle();
  askShare([{ id: 'f', kind: 'file', name: 'Notes.md', size: 10 } as any]); await settle(); await press('Connect a storage place'); await press('Docker Hub'); expect(document.body.textContent).toContain('Paste both here');
  await press('Connect'); await settle(); expect(asked.some(([op]) => op === 'place.docker')).toBe(true); expect(asked.filter(([op]) => op === 'shareWays')).toHaveLength(2);
  await press('Make the link'); expect(asked.at(-1)![0] === 'share' || asked.some(([op]) => op === 'share')).toBe(true); expect(document.body.textContent).toContain('It is shared');
});
