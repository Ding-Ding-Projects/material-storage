import { afterEach, expect, it, vi } from 'vitest';
import { reading } from '../src/docs/text/reading';
import { textEngine } from '../src/docs/text-engine';
import { emptyDocument } from '../src/docs/empty';

afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

function speech(local = true) {
  const synth = { getVoices: () => [
    { name: 'network', lang: 'en', localService: false },
    { name: 'installed', lang: 'en', localService: local },
  ], speak: vi.fn(), cancel: vi.fn() };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  return synth;
}
it('reads paragraphs in order using a local voice and ignores late callbacks after close', () => {
  const synth = speech();
  const reader = reading(document.createElement('div'), () => ['one', 'two', 'three'], vi.fn(), vi.fn());
  reader.actions(true)[0].run();
  expect(synth.speak.mock.calls[0][0]).toMatchObject({ text: 'one', voice: { name: 'installed' } });
  synth.speak.mock.calls[0][0].onend();
  expect(synth.speak.mock.calls[1][0].text).toBe('two');
  reader.destroy();
  synth.speak.mock.calls[1][0].onend();
  expect(synth.speak).toHaveBeenCalledTimes(2);
  expect(synth.cancel).toHaveBeenCalledOnce();
});
it('never falls back to a network voice and reads only selected words', () => {
  const synth = speech(false), say = vi.fn();
  const page = document.body.appendChild(document.createElement('div'));
  page.textContent = 'only this';
  const reader = reading(page, () => ['not selected'], vi.fn(), say);
  reader.actions(false)[0].run();
  expect(say).toHaveBeenCalled();
  expect(synth.speak).not.toHaveBeenCalled();
  const available = speech();
  const range = document.createRange();
  range.selectNodeContents(page);
  document.getSelection()!.addRange(range);
  reader.actions(false)[0].run();
  expect(available.speak.mock.calls[0][0].text).toBe('only this');
  reader.destroy();
});
it('exposes reading in view mode and spelling only on editable pages', () => {
  for (const readOnly of [true, false]) {
    const host = document.body.appendChild(document.createElement('div'));
    const doc = textEngine.open(emptyDocument(), 'exercise.docx', host, { readOnly, onChange: vi.fn(), ask: { say: vi.fn(), text: async () => null, picture: async () => null } });
    expect(doc.actions().find(a => a.id === 'read-document')?.task).toBe('view');
    const spelling = doc.actions().find(a => a.id === 'check-spelling');
    if (readOnly) expect(spelling).toBeUndefined();
    else {
      expect(spelling?.on).toBe(false);
      spelling!.run();
      expect(host.querySelector<HTMLElement>('.doc-text')!.spellcheck).toBe(true);
    }
    doc.destroy();
  }
});
