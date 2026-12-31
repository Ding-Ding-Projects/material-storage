// The page for models on this computer, with a pretend Ollama behind the bridge and a pretend helper behind the files.
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { start } from '../src/files/state';
import { settings } from '../src/settings';
import { allWork } from '../src/workbar';
import { asMarkdown, recent, titleOf } from '../src/views/tools/models/chat';
import { view } from '../src/views/tools/models/view';

const G = 1e9, settle = (ms = 40) => new Promise((r) => { setTimeout(r, ms); });
let ops: any[] = [], kept: any[] = [], pulls: any[] = [];
const say: Record<string, (o: any) => unknown> = {
  'ollama-status': () => ({ here: true, running: true, installed: true, mine: true, url: 'http://127.0.0.1:11434', version: '9.9', computer: { memory: 32 * G, free: 20 * G, threads: 8, disk: 20 * G, cards: [] }, models: [{ name: 'tiny:1b', size: G, params: '1B' }], loaded: [] }),
  'ollama-library': () => ({ at: Date.now(), list: [{ name: 'tiny', about: 'A small one', sizes: ['1b', '70b'], can: ['tools'], pulls: '1M' }] }),
  'ollama-size': (o) => ({ size: o.name === 'tiny:70b' ? 40 * G : 2 * G }), 'ollama-downloads': () => pulls, 'ollama-pull': (o) => { pulls = [{ name: o.name, state: 'running', step: '', done: 1, total: 4, error: '' }]; return {}; }, 'ollama-cancel': () => { pulls = pulls.map((p) => ({ ...p, state: 'stopped' })); return {}; },
  'ollama-chat': () => ({ id: 1 }), 'ollama-chat-poll': () => ({ text: '<b>Hi</b> there', done: true, error: '', tokens: 5, ms: 1000 }), 'ollama-coders': () => [],
};
const el = document.createElement('div'); let part = ''; const draw = () => { render(view(part ? [part] : [], draw), el); };
const press = (t: string) => { const b = [...el.querySelectorAll<HTMLElement>('button, md-text-button, md-filled-button, md-filled-tonal-button, md-icon-button')].find((x) => (x.getAttribute('aria-label') ?? '').startsWith(t) || x.textContent!.trim().endsWith(t)); if (!b) throw new Error(`${t} not in: ${el.textContent}`); b.click(); };
beforeEach(async () => {
  settings.set({ look: 'modern', language: 'en', onboarded: true } as any); document.body.replaceChildren(el); ops = [];
  (globalThis as any).materialStorage = { bridge: { run: async (o: any) => { ops.push(o); return { ok: true, output: JSON.stringify(say[o.op]?.(o) ?? {}) }; } } };
  const ears = new Map<string, (v: any) => void>(), state = { signedIn: true, email: 'a@b.co', device: { id: 'd', name: 'PC', kind: 'windows' }, can: {}, ready: {}, places: [] };
  useDoor({ call: async (op, o: any) => ({ value: op === 'state' ? state : op === 'chats' ? kept : op === 'chat.keep' ? (kept = [{ id: 'c1', title: o.title, model: o.model, at: 1, turns: o.turns }], { id: 'c1' }) : op === 'chat.open' ? kept[0] : {} }), on: (n, f) => { ears.set(n, f); return () => {}; } });
  start(); await settle(); ears.get('state')?.(state); await settle();
});
describe('models on this computer', () => {
  it('puts models in a bag, says how each runs and what they weigh together, and refuses more than the disk holds', async () => {
    part = 'find'; draw(); await settle(120); draw(); await settle(); draw();
    expect(el.textContent).toContain('Ollama 9.9 is running'); expect(el.textContent).toContain('A small one');
    press('70b'); await settle(); expect(el.querySelector('.o-bag')!.textContent).toMatch(/tiny:70b.*40 GB.*Unlikely/s); expect(el.querySelector('.o-bag [role=alert]')).toBeTruthy(); press('Take tiny:70b out');
    press('70b'); await settle(); press('70b'); await settle(); expect(el.querySelector('.o-bag')!.textContent).not.toContain('70b');
    const name = el.querySelector<HTMLInputElement>('#model-name')!; name.value = 'x:2b y:3b'; name.dispatchEvent(new Event('input')); press('Put in the bag'); await settle(); draw();
    expect(el.querySelector('.o-bag')!.textContent).toMatch(/4(\.0)? GB\s+together/); press('Fetch them all'); await settle(120); draw(); expect(ops.filter((o) => o.op === 'ollama-pull').map((o) => o.name)).toEqual(['x:2b', 'y:3b']);
    const w = allWork().find((x) => x.id === 'o:y:3b')!; expect(w.share).toBe(0.25); w.pause!(); await settle(120); expect(allWork().find((x) => x.id === 'o:y:3b')!.held).toBe(true);
    expect(el.textContent).not.toMatch(/\$|price|pay/i);
  });
  it('chats, never reads an answer as page code, and keeps the chat with the files', async () => {
    part = 'chat'; draw(); await settle(); draw(); const box = el.querySelector('textarea')!; box.value = 'Hello you\nsecond line'; box.dispatchEvent(new Event('input')); press('Send'); await settle(400); draw();
    expect(el.querySelector('.chat-log b')).toBeNull(); expect(el.querySelector('.chat-log')!.textContent).toContain('<b>Hi</b> there'); expect(el.textContent).toContain('5 tokens');
    expect(kept[0]).toMatchObject({ title: 'Hello you', model: 'tiny:1b' }); expect(kept[0].turns).toHaveLength(2); expect(ops.find((o) => o.op === 'ollama-chat').messages).toEqual([{ role: 'user', content: 'Hello you\nsecond line' }]);
    press('New chat'); expect(el.querySelector('.chat-log')).toBeNull(); (el.querySelector('.o-chat aside li button') as HTMLElement).click(); await settle(); draw(); expect(el.querySelectorAll('.chat-log > li')).toHaveLength(2);
  });
  it('names, trims and exports a chat', () => {
    expect(titleOf('  a  b\nc')).toBe('a b'); expect([...titleOf('word '.repeat(40))].length).toBeLessThan(50); expect(recent([{ a: 'x'.repeat(90) }, { a: 'y' }, { a: 'z' }], 40)).toEqual([{ a: 'y' }, { a: 'z' }]); expect(recent([{ a: 'x'.repeat(90) }], 40)).toHaveLength(1);
    expect(asMarkdown('T', [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'r', model: 'm:1b' }])).toBe('# T\n\n---\n\n**You**\n\nq\n\n---\n\n**m:1b**\n\nr\n');
  });
});
