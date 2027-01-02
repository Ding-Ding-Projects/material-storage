import { tp } from '../../i18n';
import { settings } from '../../settings';
import { matches } from '../../personal/narrator';
import type { DocAction } from '../engine';

/** A document is private. Never substitute a network voice for an installed one. */
export function reading(page: HTMLElement, paragraphs: () => string[], changed: () => void, say: (text: string) => void) {
  let active: SpeechSynthesisUtterance | undefined;
  let generation = 0;
  page.spellcheck = false;
  const stop = () => {
    generation++;
    if (active) {
      active = undefined;
      speechSynthesis.cancel();
    }
  };
  const hidden = () => { if (document.hidden && active) { stop(); changed(); } };
  document.addEventListener('visibilitychange', hidden);
  function start() {
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
      say(tp('Reading aloud is unavailable on this device.', '呢部機冇朗讀功能。'));
      return;
    }
    const voices = speechSynthesis.getVoices().filter(v => v.localService);
    if (!voices.length) {
      say(tp('Install a local voice to read this document aloud.', '請先安裝本機語音，先可以朗讀呢份文件。'));
      return;
    }
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      say(tp('Wait for the current reading to finish.', '請等而家嘅朗讀完咗先。'));
      return;
    }
    const selection = page.ownerDocument.getSelection();
    const selected = selection && page.contains(selection.anchorNode) && page.contains(selection.focusNode) ? selection.toString().trim() : '';
    const blocks = selected ? [selected] : paragraphs().filter(s => s.trim());
    if (!blocks.length) { say(tp('No text to read.', '冇文字可以朗讀。')); return; }
    const run = ++generation;
    let index = 0, offset = 0;
    const next = () => {
      if (generation !== run) return;
      if (index === blocks.length || document.hidden) { active = undefined; changed(); return; }
      const block = blocks[index];
      let end = Math.min(block.length, offset + 220);
      if (end < block.length) {
        const space = block.lastIndexOf(' ', end);
        if (space > offset + 100) end = space + 1;
        if (/[\uD800-\uDBFF]/.test(block[end - 1])) end--;
      }
      const text = block.slice(offset, end);
      offset = end;
      if (offset === block.length) { index++; offset = 0; }
      const prefs = settings.effective(), lang = /[㐀-鿿]/.test(text) ? 'yue' : 'en';
      const preferred = lang === 'en' ? prefs.narrationVoiceEn : prefs.narrationVoiceYue;
      const voice = voices.find(v => v.voiceURI === preferred && matches(v, lang)) ?? voices.find(v => matches(v, lang)) ?? voices[0];
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = prefs.narrationRate;
      utterance.pitch = prefs.narrationPitch;
      utterance.onend = () => { if (active === utterance) next(); };
      utterance.onerror = () => {
        if (active !== utterance) return;
        active = undefined; changed();
        say(tp('The local voice stopped. Try another voice.', '本機語音停咗，請試另一把聲。'));
      };
      active = utterance;
      try { speechSynthesis.speak(utterance); }
      catch { active = undefined; changed(); say(tp('Could not start the local voice.', '開唔到本機語音。')); }
    };
    next(); changed();
  }
  function actions(readOnly: boolean): DocAction[] {
    const out: DocAction[] = [{
      id: 'read-document', task: 'view', group: 'show', named: true, icon: active ? 'stop' : 'volume_up',
      label: active ? tp('Stop reading', '停止朗讀') : tp('Read aloud', '朗讀'),
      run: () => { if (active) { stop(); changed(); } else start(); },
    }];
    if (!readOnly) out.push({
      id: 'check-spelling', task: 'write', group: 'look', named: true, icon: 'spellcheck',
      label: tp('Check spelling', '檢查串字'), on: page.spellcheck,
      run: () => {
        page.spellcheck = !page.spellcheck;
        if (page.spellcheck) say(tp('Spelling suggestions use your device settings.', '串字建議會跟呢部機嘅設定。'));
        changed();
      },
    });
    return out;
  }
  return { actions, destroy() { stop(); document.removeEventListener('visibilitychange', hidden); } };
}
