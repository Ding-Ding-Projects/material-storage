// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { closeModals } from '../src/modal';
import { copyPlaces, me, places } from '../src/files/state';
import { connect, placesPage } from '../src/files/places-page';
import { connectTelegram } from '../src/files/telegram';
import { connectTelegramBot } from '../src/files/telegram-bot';

const request = vi.fn(), done = vi.fn();
vi.mock('../src/files/telegram', () => ({ connectTelegram: vi.fn() }));
const invitation = { username: 'ExampleBot', challenge: 'test_1', url: 'https://t.me/ExampleBot?start=test_1' };
const click = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('button,md-text-button,md-filled-button,md-filled-tonal-button'))
  .find((b) => b.textContent?.includes(label))!.click();
function enter() {
  const input = document.querySelector<HTMLInputElement>('[type=password]')!;
  input.value = 'synthetic';
  input.dispatchEvent(new Event('input'));
  click('Verify bot');
}
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(window, 'open').mockReturnValue(null);
  Object.assign(me(), { ready: { telegram: true, telegramBot: true }, places: [{ kind: 'folder', id: 'regular', bytes: 0 }] });
  request.mockReset();
  done.mockReset();
  useDoor({ on: () => () => {}, call: request } as any);
});
afterEach(() => { closeModals(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('retains personal sign-in when only the original capability is present', async () => {
  me().ready = { telegram: true };
  connect('telegram', done);
  await vi.waitFor(() => expect(connectTelegram).toHaveBeenCalledWith(done));
  expect(request).not.toHaveBeenCalled();
});

it('ignores a late success after closing the dialog', async () => {
  let finish!: (r: unknown) => void;
  request.mockResolvedValueOnce({ value: invitation }).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  connect('telegramBot', done);
  await vi.waitFor(() => expect(document.querySelector('[type=password]')).toBeTruthy());
  enter();
  await vi.waitFor(() => expect(document.body.textContent).toContain('@ExampleBot'));
  click('Check connection');
  await vi.waitFor(() => expect(finish).toBeDefined());
  closeModals();
  finish({ value: { id: 'late' } });
  await vi.waitFor(() => expect(request).toHaveBeenLastCalledWith('place.telegram.stop', undefined));
  expect(done).not.toHaveBeenCalled();
});

it('opens only the verified link and waits for a real place id, allowing retry', async () => {
  request.mockResolvedValueOnce({ value: invitation }).mockResolvedValueOnce({ value: {} }).mockResolvedValueOnce({ value: { id: 'saved' } });
  connectTelegramBot(done);
  enter();
  await vi.waitFor(() => expect(document.body.textContent).toContain('@ExampleBot'));
  expect(request).toHaveBeenCalledWith('place.telegram.begin', { token: 'synthetic' });
  expect(window.open).not.toHaveBeenCalled();
  click('Open Telegram');
  expect(window.open).toHaveBeenCalledWith(invitation.url, '_blank', 'noopener,noreferrer');
  click('Check connection');
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')).toBeTruthy());
  expect(done).not.toHaveBeenCalled();
  click('Check connection');
  await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(request).toHaveBeenLastCalledWith('place.telegram', { token: 'synthetic', challenge: invitation.challenge });
});

it('rejects a substituted host and discards the pairing on cancel', async () => {
  request.mockResolvedValueOnce({ value: { ...invitation, url: invitation.url.replace('t.me', 't.me.example.org') } });
  connectTelegramBot(done);
  enter();
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')).toBeTruthy());
  expect(document.body.textContent).not.toContain('Open Telegram');
  click('Cancel');
  await vi.waitFor(() => expect(request).toHaveBeenLastCalledWith('place.telegram.stop', undefined));
  expect(done).not.toHaveBeenCalled();
});

it('shows a single Telegram card and never counts the stored bot as a regular place', () => {
  Object.assign(me(), { places: [{ kind: 'telegramBot', name: '@ExampleBot', bytes: 0, parts: 0 }] });
  expect(copyPlaces()).toHaveLength(0);
  expect(places()[0]).toMatchObject({ kind: 'telegram', storedKind: 'telegramBot' });
  render(placesPage(), document.getElementById('app')!);
  expect(document.querySelectorAll('[data-kind=telegram]')).toHaveLength(1);
  expect(document.querySelector('.f-place')?.textContent).toContain('@ExampleBot');
  connectTelegramBot(done);
  expect(document.querySelector('[type=password]')).toBeNull();
});
