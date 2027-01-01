// Someone's own words for what does not come from a page: what the engine says, and what Windows shows by itself.
import { cantonese, zh } from '../../../ui/src/cantonese';
import { settings } from '../../../ui/src/settings';
import { applyVocabulary, loadVocabulary } from '../../../ui/src/vocab';
import { storage } from './door';

/** A sentence of the engine, in the language and the words of the person. What follows a colon is a name and stays. */
export function own(text: string): string;
export function own(text: string | undefined): string | undefined;
export function own(text: string | undefined): string | undefined {
  if (!text || cantonese()) return zh(text);
  const at = text.indexOf(': '), end = at < 0 ? text.length : at + 1;
  return applyVocabulary(text.slice(0, end)) + text.slice(end);
}

let told = '';
/** The icon beside the clock, the messages of Windows and the menu of Explorer speak as these pages do. */
export function speakAsHere(): void {
  const words = () => {
    const s = settings.effective(), w = { language: s.language === 'yue' ? 'yue' : 'en', autoUpdate: s.autoUpdate !== false, own: s.schoolMode ? null : loadVocabulary()?.entries ?? null }, k = JSON.stringify(w);
    if (k !== told) { told = k; void storage('drive.words', w); }
  };
  words(); settings.subscribe(words); addEventListener('vocabulary-changed', words);
}
