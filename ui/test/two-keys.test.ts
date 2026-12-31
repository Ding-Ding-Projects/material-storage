// Nothing is destroyed before both keys are turned and the button was held for two seconds. No name is typed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superConfirm } from '../src/ui';
import { settings } from '../src/settings';

const box = () => document.querySelector<HTMLElement>('.super-confirm')!, hold = () => box().querySelector<HTMLButtonElement>('.hold-btn')!, keys = () => [...box().querySelectorAll<HTMLButtonElement>('.turn-key')];
const press = (e: Element, type: string) => e.dispatchEvent(new Event(type, { bubbles: true }));
beforeEach(() => { document.body.replaceChildren(); settings.set({ look: 'plain', language: 'en' } as never); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
describe('two keys before something is destroyed', () => {
  it('asks for no typing, says what it is about, and one key does nothing', async () => {
    let said: boolean | undefined; void superConfirm('this', 'tea.txt', 'Delete forever').then((v) => { said = v; }); await vi.advanceTimersByTimeAsync(50);
    expect(box().querySelector('input')).toBeNull(); expect(box().textContent).toContain('tea.txt'); expect(keys().length).toBe(2); expect(hold().disabled).toBe(true);
    keys()[0].click(); await vi.advanceTimersByTimeAsync(50); expect(keys()[0].getAttribute('aria-pressed')).toBe('true'); expect(hold().disabled).toBe(true); press(hold(), 'pointerdown'); await vi.advanceTimersByTimeAsync(3000); expect(said).toBeUndefined();
    keys()[1].click(); await vi.advanceTimersByTimeAsync(50); expect(hold().disabled).toBe(false); await vi.advanceTimersByTimeAsync(5000); expect(said).toBeUndefined();
    press(hold(), 'pointerdown'); await vi.advanceTimersByTimeAsync(1000); press(hold(), 'pointerup'); await vi.advanceTimersByTimeAsync(3000); expect(said, 'let go too early').toBeUndefined();
    press(hold(), 'pointerdown'); await vi.advanceTimersByTimeAsync(2100); expect(said).toBe(true);
  });
  it('a key that is turned back stops it, and Cancel means no', async () => {
    let said: boolean | undefined; void superConfirm('everything in the bin', '', 'Delete').then((v) => { said = v; }); await vi.advanceTimersByTimeAsync(50); keys()[0].click(); keys()[1].click(); await vi.advanceTimersByTimeAsync(50);
    press(hold(), 'pointerdown'); await vi.advanceTimersByTimeAsync(500); keys()[0].click(); await vi.advanceTimersByTimeAsync(3000); expect(said).toBeUndefined(); expect(hold().disabled).toBe(true);
    box().querySelector<HTMLButtonElement>('.plain-btn')!.click(); await vi.advanceTimersByTimeAsync(1000); expect(said).toBe(false);
  });
});
