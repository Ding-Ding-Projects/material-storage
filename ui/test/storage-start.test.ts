import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });

const locked = { signedIn: true, locked: true, device: { id: 'a', name: 'Desk', kind: 'windows' }, can: {}, ready: {} };
async function boot() {
  vi.stubGlobal('materialStorage', { storage: {} });
  const client = await import('../src/files/client');
  const state = await import('../src/files/state');
  const load = await import('../src/load');
  const replies: ((reply: unknown) => void)[] = [];
  const events = new Map<string, (data: unknown) => void>();
  const draw = vi.fn();
  load.setRerender(draw);
  client.useDoor({
    on(name, f) { events.set(name, f); return () => events.delete(name); },
    call: async op => op === 'state' ? new Promise(resolve => replies.push(resolve)) : new Promise(() => {}),
  });
  vi.useFakeTimers();
  state.start();
  await vi.advanceTimersByTimeAsync(0);
  return { state, replies, events, draw };
}

it('draws the lock screen without waiting for the work list', async () => {
  const { state, replies, draw } = await boot();
  expect(state.startupPhase()).toBe('loading');
  expect(state.ready()).toBe(false);
  draw.mockClear();
  replies[0]({ value: locked });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.ready()).toBe(true);
  expect(state.open()).toBe(false);
  expect(draw).toHaveBeenCalled();
});

it('allows a retry after a slow reply and ignores an obsolete unlocked snapshot', async () => {
  const { state, replies } = await boot();
  state.requestState();
  await vi.advanceTimersByTimeAsync(15000);
  expect(replies).toHaveLength(1);
  expect(state.startupPhase()).toBe('slow');
  state.requestState();
  await vi.advanceTimersByTimeAsync(0);
  replies[1]({ value: locked });
  replies[0]({ value: { ...locked, locked: false } });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.me().locked).toBe(true);
});

it('keeps the startup screen on failure and accepts a later state event', async () => {
  const { state, replies, events } = await boot();
  replies[0]({ failed: { message: 'Still starting', code: 'busy' } });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.ready()).toBe(false);
  expect(state.startupPhase()).toBe('failed');
  events.get('state')!(locked);
  expect(state.ready()).toBe(true);
  expect(state.me().locked).toBe(true);
});
it('accepts the original reply after the delay if nobody retries', async () => {
  const { state, replies } = await boot();
  await vi.advanceTimersByTimeAsync(15000);
  expect(state.startupPhase()).toBe('slow');
  replies[0]({ value: locked });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.ready()).toBe(true);
  expect(state.me().locked).toBe(true);
});

it('does not let a pending account read replace a newer sign-out', async () => {
  const { state, replies, events } = await boot();
  events.get('state')!({ ...locked, signedIn: false, locked: false });
  replies[0]({ value: { ...locked, locked: false } });
  await vi.advanceTimersByTimeAsync(0);
  expect(state.me().signedIn).toBe(false);
});

it('shows progress immediately on iOS and offers recovery when storage stays silent', async () => {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' });
  const { render } = await import('lit');
  const { startPage, LONG } = await import('../src/files/starting');
  vi.useFakeTimers();
  const root = document.createElement('div');
  render(startPage(), root);
  expect(root.querySelector('[role=status]')?.textContent).toContain('Opening your files');
  render(startPage(Date.now() + LONG), root);
  expect(root.textContent).toContain('Try again');
  expect(root.textContent).toContain('Do not delete');
});

it('does not block opening files on missing optional phone capabilities', async () => {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios', nativePromise: () => new Promise(() => {}) });
  const { about } = await import('../src/files/phone');
  vi.useFakeTimers();
  const result = about();
  await vi.advanceTimersByTimeAsync(4000);
  expect(await result).toMatchObject({ kind: 'ios', biometric: false, vault: '' });
});

it('renders the phone lock without the initial jobs reply and honours a later work event', async () => {
  const { state, replies, events, draw } = await boot();
  vi.stubGlobal('materialStorage', undefined);
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' });
  draw.mockClear();
  replies[0]({ value: locked });
  await vi.advanceTimersByTimeAsync(0);
  expect(draw).toHaveBeenCalled();
  expect(state.open()).toBe(false);
  expect(state.jobsKnown()).toBe(false);
  events.get('work')!([]);
  expect(state.jobsKnown()).toBe(true);
});
