// Every colour is picked with the app's own picker, and a rainbow moves all of the window, not a part of it.
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { appearanceCss, cleanRule } from '../src/personal/appearance';
import { accentRainbow, colourButton, keptColours, openPicker, rainbowAt, rainbowStore, RAINBOW_STEPS } from '../src/personal/picker';
import { paintColours, seedFrom } from '../src/theme';
import { coloursFor } from '../src/glass';
import { settings } from '../src/settings';
import { filled } from '../src/fill';
import { toneFor } from '../src/files/kinds';
import '../src/files/tone';
import { firstRequest } from '../src/views/tools/api/view';
import { HOST_COLLECTION, itemAt } from '../src/views/tools/api/store';

const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
beforeEach(() => { rainbowStore.reset(); keptColours.reset(); document.querySelectorAll('.float-panel').forEach((e) => e.remove()); });

it('leaves no colour box of the browser anywhere', () => {
  const bad = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).filter((f) => /type=["']color["']|\? 'color'/.test(readFileSync(`src/${f}`, 'utf8')));
  expect(bad).toEqual([]);
});

describe('the rainbow', () => {
  it('starts at the chosen colour, comes round to it, and can be read at every step', () => {
    expect(rainbowAt('#2b6bff', 0)).toBe(rainbowAt('#2b6bff', RAINBOW_STEPS));
    expect(new Set(Array.from({ length: RAINBOW_STEPS }, (_, i) => rainbowAt('#2b6bff', i))).size).toBe(RAINBOW_STEPS);
    const light = (v: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    for (let i = 0; i < RAINBOW_STEPS; i++) for (const dark of [false, true]) { const r = coloursFor(rainbowAt('#2b6bff', i), dark, 'little'); for (const [a, b] of [['on', 'bg'], ['on2', 'bg'], ['onp', 'p'], ['onpc', 'pc'], ['onsc', 'sc'], ['p', 'o1']]) expect(ratio(r[a], r[b]), `${i} ${dark} ${a} on ${b}`).toBeGreaterThanOrEqual(4.5); }
  });
  it('moves the roles of the pages and the names of the components together', () => {
    const read = () => ['--p', '--sc', '--o2', '--md-sys-color-primary', '--md-sys-color-secondary-container'].map((k) => document.documentElement.style.getPropertyValue(k));
    seedFrom(() => undefined); paintColours(); const still = read();
    seedFrom(() => rainbowAt('#2b6bff', 20)); paintColours(); const moved = read();
    seedFrom(() => undefined); paintColours();
    still.forEach((v, i) => expect(moved[i], String(i)).not.toBe(v)); expect(moved[0]).toBe(moved[3]); expect(read()).toEqual(still);
  });
  it('can be given to one element, next to its entrance, and rests under reduced motion', () => {
    const rule = cleanRule({ selector: '.card', page: '*', name: 'Cards', values: { default: { colour: 'rainbow', enter: 'mr-el-rise' } }, layers: [{ from: 'rainbow', to: '#00a0a0', opacity: 40 }] })!;
    const css = appearanceCss({ rules: [rule], presets: [] }, false);
    expect(css).toContain('color: var(--mr-rainbow) !important'); expect(css).toContain('color-mix(in srgb, var(--mr-rainbow) 40%, transparent)'); expect(css).toMatch(/animation: mr-el-rise 400ms [^;]*, mr-rainbow /);
    expect(appearanceCss({ rules: [rule], presets: [] }, true)).not.toContain('animation:');
    expect(cleanRule({ selector: '.card', page: '*', values: { default: { size: 'rainbow' } } })!.values).toEqual({});
  });
});

describe('the picker', () => {
  it('opens from the button of a colour and follows what is typed', async () => {
    const onPick = vi.fn(), box = document.createElement('div'); document.body.append(box);
    render(colourButton({ title: 'Line', value: '#112233', onPick, rainbow: accentRainbow }), box); (box.firstElementChild as HTMLElement).click();
    const field = document.querySelector<HTMLInputElement>('.float-panel .colour-typed input')!; field.value = 'tomato'; field.dispatchEvent(new Event('change')); await frame();
    expect(onPick).toHaveBeenCalledWith('#ff6347');
    document.querySelector<HTMLElement>('.float-panel .swatch.add')!.click(); expect(keptColours.get()).toEqual(['#ff6347']);
  });
  it('changes nothing before its button is pressed where a change cannot follow a drag', async () => {
    const onPick = vi.fn(); openPicker({ title: 'Folder', value: '#112233', onPick, confirm: 'Use this colour' });
    const field = document.querySelector<HTMLInputElement>('.float-panel .colour-typed input')!; field.value = '#00ff00'; field.dispatchEvent(new Event('change')); await frame(); expect(onPick).not.toHaveBeenCalled();
    document.querySelector<HTMLElement>('.float-panel .plain-btn.primary')!.click(); expect(onPick).toHaveBeenCalledWith('#00ff00'); expect(document.querySelector('.float-panel')).toBeNull();
  });
});

it('gives a folder any colour, one rule for each, seen by day and by night', () => {
  expect(toneFor({ kind: 'folder', name: 'A', color: '#ffff00' })).toBe('#ffff00'); toneFor({ kind: 'folder', name: 'B', color: '#ffff00' });
  const sheet = document.getElementById('own-tones')!.textContent!; expect(sheet.match(/data-tone="#ffff00"/g)).toHaveLength(1); expect(sheet).toMatch(/light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)/);
  expect(toneFor({ kind: 'folder', name: 'C', color: '"] { } body { display: none; } ["' })).toBeTruthy(); expect(document.getElementById('own-tones')!.textContent).not.toContain('display');
});
it('knows how much of a slider is filled', () => {
  const e = Object.assign(document.createElement('input'), { type: 'range', min: '80', max: '160', value: '100' }); expect(filled(e)).toBe('25%');
});
it('opens the API client at a request that is there', () => {
  const at = firstRequest(HOST_COLLECTION.item)!; expect(itemAt(HOST_COLLECTION, at)!.request).toBeTruthy(); expect(firstRequest([])).toBeUndefined(); expect(settings.get()).toBeTruthy();
});
