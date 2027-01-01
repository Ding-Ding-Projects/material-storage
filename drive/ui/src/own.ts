// Someone's own words for what does not come from a page: what the engine says, and what Windows shows by itself.
import { zh } from '../../../ui/src/cantonese';
import { settings } from '../../../ui/src/settings';
import { loadVocabulary } from '../../../ui/src/vocab';
import { storage } from './door';

/** A sentence of the engine, in the language of the person. Their own words are put in where it reaches the page. */
export function own(text: string): string;
export function own(text: string | undefined): string | undefined;
export function own(text: string | undefined): string | undefined { return text && zh(text); }

let told = '';
/** The icon beside the clock, the messages of Windows and the menu of Explorer speak as these pages do. */
export function speakAsHere(): void {
  const words = () => {
    const s = settings.effective(), w = { language: s.language === 'yue' ? 'yue' : 'en', autoUpdate: s.autoUpdate !== false, own: s.schoolMode ? null : loadVocabulary()?.entries ?? null }, k = JSON.stringify(w);
    if (k !== told) { told = k; void storage('drive.words', w); }
  };
  words(); settings.subscribe(words); addEventListener('vocabulary-changed', words);
}
