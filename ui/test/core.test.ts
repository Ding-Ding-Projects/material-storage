import { describe, it, expect, beforeEach, vi } from 'vitest';
import { sanitize, scheduledOverrides, defaults } from '../src/settings';
import { validateVocabulary, saveVocabulary, applyVocabulary, clearVocabulary } from '../src/vocab';
import { say } from '../src/words';
import { toCsv, toMarkdown } from '../src/exports';

describe('settings', () => {
  it('keeps good values and repairs bad ones one by one', () => {
    const s = sanitize({ look: 'plain', funnyEn: 99, theme: 'purple', seedColor: 'red' });
    expect(s.look).toBe('plain');
    expect(s.funnyEn).toBe(5);
    expect(s.theme).toBe('system');
    expect(s.seedColor).toBe(defaults.seedColor);
  });
  it('applies a schedule that crosses midnight', () => {
    const rules = [{ id: 'a', key: 'theme' as const, value: 'dark', from: '22:00', to: '06:00', days: [], enabled: true }];
    expect(scheduledOverrides(rules, new Date(2026, 0, 1, 23, 0)).theme).toBe('dark');
    expect(scheduledOverrides(rules, new Date(2026, 0, 1, 3, 0)).theme).toBe('dark');
    expect(scheduledOverrides(rules, new Date(2026, 0, 1, 12, 0)).theme).toBeUndefined();
  });
});

describe('personal wording', () => {
  beforeEach(() => clearVocabulary());
  it('refuses broken files and never applies them partly', () => {
    expect(validateVocabulary('{').ok).toBe(false);
    expect(validateVocabulary('[]').ok).toBe(false);
    expect(validateVocabulary('{"a":"b","a":"c"}').ok).toBe(false);
    expect(validateVocabulary(JSON.stringify({ ['x'.repeat(200)]: 'y' })).ok).toBe(false);
    expect(saveVocabulary('{"repository":}').ok).toBe(false);
    expect(applyVocabulary('Open repository')).toBe('Open repository');
  });
  it('replaces whole words and plurals, and clears back to the original', () => {
    expect(saveVocabulary(JSON.stringify({ entries: { repository: 'vault' } })).ok).toBe(true);
    expect(applyVocabulary('Repository and repositorys')).toBe('Vault and vaults');
    clearVocabulary();
    expect(applyVocabulary('Repository')).toBe('Repository');
  });
  it('does not read the settings for every label when there are no words to put in, and follows school mode when there are', () => {
    const key = 'material-storage.settings.v1', ask = vi.spyOn(Object.getPrototypeOf(localStorage) as Storage, 'getItem');
    for (let i = 0; i < 20; i++) applyVocabulary('Repository');
    expect(ask).not.toHaveBeenCalled(); ask.mockRestore();
    saveVocabulary(JSON.stringify({ entries: { repository: 'vault' } }));
    localStorage.setItem(key, '{"schoolMode":true}'); expect(applyVocabulary('Repository')).toBe('Repository');
    localStorage.setItem(key, '{"schoolMode":false}'); expect(applyVocabulary('Repository')).toBe('Vault');
    localStorage.removeItem(key); clearVocabulary();
  });
});

describe('exports', () => {
  it('writes CSV and Markdown', () => {
    expect(toCsv([{ a: 1, b: 'x,y' }])).toBe('a,b\n1,"x,y"');
    expect(toMarkdown([{ a: 1 }])).toContain('| a |');
  });
});

describe('counts', () => {
  it('says one file and two files', () => {
    expect(say`${1} files, ${2} versions`).toBe('1 file, 2 versions');
    expect(say`${1} found`).toBe('1 found');
  });
});
