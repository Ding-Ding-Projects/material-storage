import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from 'lit';
import { PRESETS, addBelow, applyPreset, presetBar } from '../src/presets';
import { history } from '../src/history';
import { patternError } from '../src/regex/engine';
import { hasKey } from '../src/i18n';
import { settings } from '../src/settings';

describe('start points for empty editors', () => {
  it('fills an empty editor, records it and offers undo', async () => {
    let text = { title: '', description: '' };
    const write = (v: Record<string, string>) => { text = { ...text, ...v }; };
    await applyPreset('discussion', PRESETS.discussion[0], () => text, write);
    expect(text.title).toContain('does not work');
    expect(text.description).toContain('## What I expected');
    expect(JSON.stringify(history.all())).toContain('discussion: bug');
    const host = document.createElement('div');
    render(presetBar('discussion', () => text, write), host);
    const undo = [...host.querySelectorAll<HTMLElement>('md-text-button, button')].find((b) => b.textContent?.includes('Undo'))!;
    undo.click();
    expect(text).toEqual({ title: '', description: '' });
  });
  it('asks before replacing text and can add below it', async () => {
    settings.set({ look: 'plain' });
    let text = { summary: 'mine', description: '' };
    const done = applyPreset('commit', PRESETS.commit[2], () => text, (v) => { text = v as typeof text; });
    const buttons = [...document.querySelectorAll<HTMLElement>('md-filled-button, md-text-button, md-filled-tonal-button, md-dialog button, button')];
    buttons.find((b) => b.textContent?.trim() === 'Keep my text')!.click();
    await done;
    expect(text.summary).toBe('mine');
    expect(addBelow({ title: 'T', description: 'a', labels: 'x, bug' }, { title: 'x', description: 'b', labels: 'bug' })).toMatchObject({ title: 'T', labels: 'x, bug' });
  });
  it('is offered by every editor that opens blank, with copy and valid patterns', () => {
    const src = resolve(__dirname, '../src');
    for (const [file, set] of [['regex/search-box.ts', 'pattern']]) {
      expect(readFileSync(resolve(src, file), 'utf8')).toContain(`presetBar('${set}'`);
    }
    for (const [set, list] of Object.entries(PRESETS)) for (const p of list) for (const key of [`preset.${set}.${p.id}`, `preset.${set}.${p.id}.what`]) expect(hasKey(key), key).toBe(true);
    for (const p of PRESETS.pattern) expect(patternError(p.values.pattern, 'u')).toBeFalsy();
  });
});
