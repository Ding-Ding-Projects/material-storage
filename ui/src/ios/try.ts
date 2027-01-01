// Only in a build made for a try (VITE_TRY_LOOK=1), never in a release: makes an account on the pretend iPhone and puts a few
// drawn files into it, so that phone/ios/LookTests has something to press.
import { call } from '../files/client';
import { act, me, open } from '../files/state';
import { bringFiles } from '../files/actions';
import { settings } from '../settings';
import { setOwn, setPrefs } from '../resets/state';
import { say } from './native';
import { choice, filesCard } from './live';

async function drawn(a: string, b: string, c: string): Promise<Blob> {
  const e = document.createElement('canvas'); e.width = 1200; e.height = 900; const g = e.getContext('2d')!;
  g.fillStyle = a; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#fff0cf'; g.beginPath(); g.arc(800, 300, 110, 0, 7); g.fill(); g.fillStyle = b; g.beginPath(); g.moveTo(0, 620); g.lineTo(330, 300); g.lineTo(640, 560); g.lineTo(900, 360); g.lineTo(1200, 620); g.lineTo(1200, 900); g.lineTo(0, 900); g.fill(); g.fillStyle = c; g.fillRect(0, 640, 1200, 260);
  return new Promise((ok) => e.toBlob((x) => ok(x!), 'image/jpeg', 0.9));
}
export async function start(): Promise<void> {
  const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
  // What goes wrong in the page is not in the log of the phone by itself.
  const told = (k: string) => (e: unknown) => { const x = (e as ErrorEvent).error ?? (e as PromiseRejectionEvent).reason ?? e; say('log', { text: `${k} ${(x as Error)?.message ?? x} ${(x as Error)?.stack?.slice(0, 200) ?? ''}` }); };
  addEventListener('error', told('FAULT')); addEventListener('unhandledrejection', told('FAULT')); for (const k of ['warn', 'error', 'log'] as const) { const f = console[k]; console[k] = (...a: unknown[]) => { f(...a); told(k)(a.map((x) => (x as Error)?.message ?? String(x)).join(' ')); }; }
  try {
    settings.set({ onboarded: true });
    for (let n = 0; n < 200 && !me().device.id && !open(); n++) await wait(100);
    if (!me().signedIn) {
      console.log('TRY making an account'); await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });
      while (!open()) await wait(200);
      const a = await act('folder', { parent: 'root', name: 'Holidays' }); await act('folder', { parent: 'root', name: 'Family' }); await act('folder', { parent: 'root', name: 'Papers' });
      const day = 86_400_000, f = (name: string, b: BlobPart, days: number) => new File([b], name, { lastModified: Date.now() - days * day, type: /jpg$/.test(name) ? 'image/jpeg' : '' });
      const p = await Promise.all([['#f6b38a', '#5a4b7d', '#2c3b6b'], ['#a8cfff', '#3f8f5b', '#1f5b3a'], ['#1f2347', '#47529c', '#14203f'], ['#c8f0ee', '#1b8a96', '#0e5f68'], ['#ffc9d9', '#b0476d', '#7a2c4c'], ['#ffe3b3', '#7ba33a', '#5d7a2c']].map(([x, y, z]) => drawn(x, y, z)));
      await bringFiles('root', [f('Lake at dawn.jpg', p[0], 0), f('Packing list.md', 'socks\nmap\n', 1), f('Budget 2027.xlsx', 'x'.repeat(90_000), 3), f('Street music.m4a', 'm'.repeat(970_000), 9), f('Lease, signed.pdf', '%PDF-1.4'.repeat(9000), 20), f('Old phone.7z', 'z'.repeat(400_000), 40)]);
      if (a?.id) await bringFiles(a.id, [f('Evening hills.jpg', p[1], 21), f('City at night.jpg', p[2], 22), f('Boat trip.jpg', p[3], 24), f('Cake.jpg', p[4], 35), f('Leaves.jpg', p[5], 62)]);
    }
    console.log('TRY the files are in');
    // For the pictures of the lock screen: a time of one's own and work in the middle. The real source is not asked.
    setPrefs({ read: false, notify: false }); setOwn('five', Date.now() + 2.8 * 3_600_000);
    for (;;) { await wait(1000); if (!choice().codex) continue; const c = filesCard({ jobs: [], copies: 'busy', places: 2, online: true, names: false, added: 0, left: 118_000, sync: { state: 'working', at: 0, done: 11, total: 40, errors: [], holes: 0 } as any }); console.log(`TRY on the lock screen: ${JSON.stringify(await (globalThis as any).Capacitor.nativePromise('Live', 'put', { id: 'try', route: 'activity', ...c, stale: 600, weight: 90 }))}`); break; }
  } catch (e) { console.log(`TRY FAILED ${(e as Error).message}`); }
}
