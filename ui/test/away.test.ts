import { beforeEach, describe, expect, it, vi } from 'vitest';
const jobs: any[] = [], now: any = { copy: 'done', open: true }; let news: () => void = () => {};
vi.mock('../src/files/state', () => ({ jobsNow: () => jobs, copyState: () => now.copy, open: () => now.open }));
vi.mock('../src/work-news', () => ({ onWork: (f: () => void) => { news = f; }, workChanged: () => news() }));
vi.mock('../src/workbar', () => ({ allWork: () => work }));
const called: string[] = []; vi.mock('../src/files/client', () => ({ call: async (op: string) => { called.push(op); return {}; } }));
let work: any[] = [];
const { standing, start, screenOn, setScreenOn } = await import('../src/files/away');
const adding = (done: number, total: number) => { jobs.splice(0, jobs.length, { kind: 'in', items: { done, total } }); work = [{ id: 'f:w1', title: 'My secret plan.pdf', share: done / total, pause: () => called.push('pause') }]; };

describe('what a phone is told about the work', () => {
  beforeEach(() => { jobs.length = 0; work = []; now.copy = 'done'; now.open = true; called.length = 0; standing(0); });
  it('counts what is in and what is left, and never names a file, since a locked screen shows it', () => {
    adding(3, 10); expect(standing()).toMatchObject({ state: 'going', in: 3, left: 7, share: 0.3, title: 'Adding files', line: '3 in, 7 left' });
    jobs.length = 0; work = [{ id: 'f:w2', title: 'My secret plan.pdf', detail: 'Taking out' }]; expect(JSON.stringify(standing())).not.toContain('secret'); work[0].held = true; expect(standing().state).toBe('paused'); expect(JSON.stringify(standing())).not.toContain('secret');
  });
  it('is not over between the last file and the first copy, and says trouble as it is', () => {
    adding(1, 1); standing(1000); jobs.length = 0; work = []; now.copy = 'open'; expect(standing(2000).state).toBe('waiting'); expect(standing(50_000).state).toBe('waiting'); expect(standing(70_000).state).toBe('done');
    now.copy = 'trouble'; expect(standing(71_000).state).toBe('trouble');
  });
  it('tells the phone, lets the page end when the work is over, and goes on when the app is back', async () => {
    vi.useFakeTimers(); const told: [string, any][] = [], heard: Record<string, () => void> = {}; let away: object = { away: 90, files: 12, cut: true };
    vi.stubGlobal('Capacitor', { getPlatform: () => 'ios', addListener: (_p: string, n: string, f: () => void) => { heard[n] = f; }, nativePromise: async (_p: string, what: string, o: any) => { told.push([what, o]); return what === 'away' ? away : {}; } });
    start(); news(); await vi.advanceTimersByTimeAsync(3000); expect(told).toEqual([]); // nothing goes on, so nothing is said
    adding(1, 4); news(); await vi.advanceTimersByTimeAsync(1000); expect(told.at(-1)![1]).toMatchObject({ state: 'going', in: 1, left: 3 });
    expect(told.at(-1)![1]).toMatchObject({ screen: false });
    setScreenOn(true);
    expect(screenOn()).toBe(true);
    expect(told.at(-1)![1]).toMatchObject({ screen: true });
    now.open = false;
    setScreenOn(true);
    expect(told.at(-1)![1]).toMatchObject({ screen: false });
    now.open = true;
    setScreenOn(false);
    expect(screenOn()).toBe(false);
    let over = false; void (globalThis as any).storageWorkEnds().then(() => { over = true; }); await vi.advanceTimersByTimeAsync(4000); expect(over).toBe(false); const n = told.length; await vi.advanceTimersByTimeAsync(20_000); expect(told.length).toBeGreaterThan(n); // also when no number moves
    heard.pause(); expect(called).toContain('pause');
    jobs.length = 0; work = []; await vi.advanceTimersByTimeAsync(7000); expect(over).toBe(true); expect(told.at(-1)![1].state).toBe('done');
    document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(10); expect(called).toContain('wake'); expect(document.body.textContent).toContain('12 files went in while you were away.'); expect(document.body.textContent).toContain('It goes on now.');
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
});
