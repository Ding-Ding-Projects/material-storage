// The records under running work: they are there, they are complete, and they hold nothing private.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { curious, DOCKER, Facts, FORMS, snapshot } from '../src/curious';

const SUM = `sha256:${'a'.repeat(64)}`;
const facts = (more: Partial<Facts> = {}): Facts => ({ work: 'Model backup', state: 'running', stage: 'Sending', counts: [{ name: 'Parts', done: 7, total: 12, unit: 'parts' }, { name: 'Data', done: 3100, total: undefined, unit: 'bytes' }], reference: SUM, image: { repository: 'made-up/model-backups', tag: 'backup-1' }, ...more });
const draw = (read: () => Facts | undefined) => { const el = document.createElement('div'); document.body.append(el); render(curious('one', read), el); return el; };
const flush = () => new Promise((r) => setTimeout(r, 0));
const press = async (el: Element, label: string) => { ([...el.querySelectorAll('md-text-button, button')].find((b) => b.textContent!.includes(label)) as HTMLElement).click(); await flush(); await flush(); };
afterEach(() => { delete (globalThis as { materialStorage?: unknown }).materialStorage; document.querySelectorAll('body > div:not(.toast-host)').forEach((x) => x.remove()); vi.restoreAllMocks(); });

describe('records for the curious', () => {
  it('stand under every state of the work, in four forms for Docker Hub and two for the rest', () => {
    for (const state of ['waiting', 'running', 'paused', 'failed'] as const) {
      const labels = (f: Facts) => [...draw(() => f).querySelectorAll('li')].length;
      expect(labels(facts({ state })), state).toBe(DOCKER.length + FORMS.length);
      expect(labels(facts({ state, image: undefined })), state).toBe(FORMS.length);
    }
    expect(draw(() => undefined).querySelector('details')).toBeNull();
  });
  it('say what is not known instead of guessing', () => {
    const s = snapshot(facts({ stage: undefined, reference: 'latest', counts: [{ name: 'Data', unit: 'bytes' }] }), new Date('2026-01-02T03:04:05Z'));
    expect(s).toMatchObject({ stage: 'unavailable', reference: null, recorded: '2026-01-02T03:04:05.000Z', counts: [{ name: 'Data', done: null, total: null, unit: 'bytes' }] });
    for (const f of [...DOCKER, ...FORMS]) expect(f.make(s), f.id).toMatch(/unavailable|null/);
  });
  it('take only the fields that are listed, whatever else comes along', () => {
    const secret = ['hf_madeUpSecretValue', 'C:\\Users\\someone\\models', 'someone@example.com', 'https://example.com/?key=1'];
    const f = { ...facts({ work: `Backup\nRUN echo ${secret[3]}`, stage: secret[1], reference: secret[0] }), token: secret[0], folder: secret[1], counts: [{ name: 'Data', done: 1, total: 2, unit: 'bytes', path: secret[1] }], image: { repository: `x/${secret[2]}`, tag: '$(id)' } } as unknown as Facts;
    for (const form of [...DOCKER, ...FORMS]) { const text = form.make(snapshot(f)); for (const s of secret) expect(text, `${form.id}: ${s}`).not.toContain(s); expect(text).not.toContain('$('); }
  });
  it('do nothing when somebody runs them', () => {
    const s = snapshot(facts()), docker = DOCKER.find((d) => d.id === 'dockerfile')!.make(s), compose = DOCKER.find((d) => d.id === 'compose')!.make(s);
    expect(docker.split('\n').filter((l) => l && !l.startsWith('#'))).not.toContainEqual(expect.stringMatching(/^\s*(RUN|CMD|ENTRYPOINT|ADD|COPY)\b/i));
    expect(compose).not.toMatch(/^services:\s*\n\s+\S/m); expect(compose).not.toMatch(/^\s*(build|command|entrypoint):/m); expect(compose).toContain(SUM); expect(docker).toContain(SUM);
    expect(JSON.parse(FORMS.find((x) => x.id === 'json')!.make(s))).toMatchObject({ work: 'Model backup', reference: SUM, counts: [{ done: 7, total: 12 }, { done: 3100, total: null }] });
    const csv = FORMS.find((x) => x.id === 'csv')!.make(s).trim().split('\n'); expect(new Set(csv.map((l) => l.split(',').length)).size).toBe(1);
  });
  it('ask the system where to save, read the work at that moment, and leave it alone', async () => {
    const saved: [string, string][] = []; let done = 1; const work = facts();
    (globalThis as { materialStorage?: unknown }).materialStorage = { save: async (name: string, text: string) => { saved.push([name, text]); return { ok: true }; } };
    const before = JSON.stringify(work), el = draw(() => ({ ...work, counts: [{ name: 'Parts', done, total: 12, unit: 'parts' }] }));
    done = 9; await press(el, 'JSON');
    expect(saved).toHaveLength(1); expect(saved[0][0]).toMatch(/^Model-backup-[\d-]+\.json$/); expect(JSON.parse(saved[0][1]).counts[0].done).toBe(9); expect(JSON.stringify(work)).toBe(before);
  });
  it('tell apart a changed mind and a file that could not be written', async () => {
    const answers = [{ ok: false, cancelled: true }, { ok: false, error: 'The file could not be saved.' }]; const say = () => document.body.textContent!;
    (globalThis as { materialStorage?: unknown }).materialStorage = { save: async () => answers.shift() };
    const el = draw(() => facts());
    await press(el, 'CSV'); expect(say()).toContain('Not saved. The work goes on.');
    await press(el, 'CSV'); expect(say()).toContain('The file could not be saved.');
    expect(el.querySelector('details')).not.toBeNull();
  });
});
