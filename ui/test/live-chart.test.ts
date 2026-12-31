import { describe, expect, it, vi } from 'vitest';
import { ChartData, Glide, MrLiveChart } from '../src/live-chart';
import { configure, toTiming } from '../src/motion/play';
import { shipped } from '../src/motion-model';
import { scale } from '../src/kit/lines';

const data = (values: (number | undefined)[], o: Partial<ChartData> = {}): ChartData => ({ marks: values.map((_v, i) => String(i)), series: [{ name: 'loss', values }], label: 'Loss', value: (v) => v.toFixed(2), scale: (v) => scale(v, true), place: (m) => `Step ${m}`, placeName: 'Step', ...o });
const chart = (d: ChartData) => { const c = document.createElement('mr-live-chart') as MrLiveChart; document.body.append(c); c.data = d; return c; };

describe('a live chart', () => {
  it('glides part of the way each frame and then rests on the true value', () => {
    const g = new Glide(); g.aim([[1, 2]], 0, 4, false); expect(g.now).toEqual([[1, 2]]);
    g.aim([[1, 2, 4]], 0, 4, false); expect(g.now).toEqual([[1, 2, 2]]);
    expect(g.step(1000 / 60)).toBe(true); expect(g.now[0][2]).toBeCloseTo(2.16, 5);
    let n = 0; while (g.step(1000 / 60) && n < 1000) n++; expect(g.now).toEqual([[1, 2, 4]]); expect(n).toBeLessThan(150);
  });
  it('jumps when nothing should move, and leaves gaps as gaps', () => { const g = new Glide(); g.aim([[1]], 0, 1, true); g.aim([[NaN, 9]], 0, 10, true); expect(g.now[0][0]).toBeNaN(); expect(g.now[0][1]).toBe(9); expect(g.top).toBe(10); });
  it('draws nothing that was not sent', () => {
    configure(() => null);
    const c = chart(data([3, undefined, 1])); expect(c.querySelector('path.l')!.getAttribute('d')!.match(/[MC]/g)).toHaveLength(2);
    expect(c.querySelector('.h-key')!.textContent).toContain('1.00'); expect(c.querySelector('.h-key small')!.textContent).toBe('▼'); expect(c.querySelectorAll('tbody tr')).toHaveLength(3); c.remove();
  });
  it('reads any place with the arrow keys and says it aloud', () => {
    const c = chart(data([5, 6, 7])), plot = c.querySelector('.h-plot')!; const key = (k: string) => plot.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    key('ArrowLeft'); expect(c.querySelector('[role=status]')!.textContent).toBe('Step 1: loss 6.00 rising'); key('Escape'); expect(c.querySelector('[role=status]')!.textContent).toBe(''); c.remove();
  });
  it('waits while paused and catches up afterwards', () => {
    const c = chart(data([1, 2])), press = () => (c.querySelector('md-icon-button, button:not(.h-key)') as HTMLElement).click();
    press(); c.data = data([1, 2, 9]); expect(c.querySelectorAll('tbody tr')).toHaveLength(2); expect(c.textContent).toContain('Paused'); press(); expect(c.querySelectorAll('tbody tr')).toHaveLength(3); c.remove();
  });
  it('says when nothing new has come for a while', () => { const c = chart(data([1, 2], { newest: Date.now() - 60_000, oldAfter: 10_000 })); expect(c.textContent).toContain('Nothing new for a while'); expect(c.querySelector('.dot.end')).toBeNull(); c.remove(); });
  it('moves on its own only when movement is wanted', () => {
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame'); configure(() => null); chart(data([1, 2])).remove(); expect(raf).not.toHaveBeenCalled();
    configure((k) => toTiming(shipped(k))); chart(data([1, 2])).remove(); expect(raf).toHaveBeenCalled(); raf.mockRestore();
  });
  it('hides a line but never the last one', () => {
    configure(() => null); const c = chart({ ...data([1, 2]), series: [{ name: 'a', values: [1, 2] }, { name: 'b', values: [3, 4] }] }); const keys = () => c.querySelectorAll<HTMLElement>('button.h-key');
    keys()[0].click(); expect(c.querySelectorAll('path.l')).toHaveLength(1); keys()[1].click(); expect(c.querySelectorAll('path.l')).toHaveLength(1); c.remove();
  });
});
