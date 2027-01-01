import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'lit';
import { html } from '../src/words';
import { applyVocabulary, clearVocabulary, keepNames, saveVocabulary } from '../src/vocab';
import { startOwnWords, wordsAgain } from '../src/own-words';
import { settings } from '../src/settings';
import { tp } from '../src/i18n';

const WORDS = { schemaVersion: 1, entries: { 'docker hub': 'Crate Barn', folder: 'drawer', file: 'sheet', share: 'pass on', 'sure?': 'really?', settings: 'knobs', home: 'den', app: 'box' } };
const settle = () => new Promise((r) => { setTimeout(r, 0); });
startOwnWords();
describe("a person's own words", () => {
  beforeEach(() => { document.body.innerHTML = ''; clearVocabulary(); settings.set({ schoolMode: false, language: 'en' } as never); saveVocabulary(JSON.stringify(WORDS)); });
  it('hold for words written right into a page, for values, for what is only read out, and for the other language', async () => {
    const box = document.createElement('div'); document.body.append(box); const draw = (n: number) => render(html`<p title="Open the folder">Your files go to Docker Hub</p><b aria-label=${tp('Share this', '分享')}>${n} ${tp('files', '檔案')}</b><i>擺入 Docker Hub 度</i><input placeholder="Search a folder">`, box);
    draw(2); await settle(); expect(box.textContent).toBe('Your sheets go to Crate Barn2 sheets擺入 Crate Barn 度'); expect(box.querySelector('p')!.title).toBe('Open the drawer'); expect(box.querySelector('b')!.getAttribute('aria-label')).toBe('Pass on this'); expect(box.querySelector('input')!.placeholder).toBe('Search a drawer');
    draw(3); await settle(); expect(box.querySelector('b')!.textContent).toBe('3 sheets');
  });
  it('hold inside of parts with a shadow of their own, and for a word that ends in a mark', async () => {
    class Shade extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<span>Sure?</span><slot></slot>'; } } customElements.define('x-shade', Shade);
    document.body.innerHTML = '<x-shade>Share</x-shade>'; await settle(); const x = document.querySelector('x-shade')!; expect(x.shadowRoot!.querySelector('span')!.textContent).toBe('Really?'); expect(x.textContent).toBe('Pass on');
  });
  it('reach the spoken label of a Material button, which keeps it under another name', async () => {
    class Held extends HTMLElement { getAttribute(n: string) { return super.getAttribute(n === 'aria-label' ? 'data-aria-label' : n); } setAttribute(n: string, v: string) { super.setAttribute(n === 'aria-label' ? 'data-aria-label' : n, v); } } customElements.define('x-held', Held);
    const x = document.createElement('x-held'); x.setAttribute('aria-label', 'Share it'); document.body.append(x); await settle(); expect(x.getAttribute('aria-label')).toBe('Pass on it'); x.setAttribute('aria-label', 'Home'); await settle(); expect(x.getAttribute('aria-label')).toBe('Den'); expect(applyVocabulary('Only *.file or file')).toBe('Only *.file or sheet');
  });
  it('leave alone what a person wrote, code, icons, fields, addresses and file names', async () => {
    document.body.innerHTML = '<span data-user-text>my folder</span><code>docker hub folder</code><md-icon>folder</md-icon><div contenteditable="true">a folder</div><textarea>a folder</textarea><p>See https://docker.example/folder/file or folder.txt or /home/app/file in a folder</p>'; await settle();
    expect(document.body.textContent).toBe('my folderdocker hub folderfoldera foldera folderSee https://docker.example/folder/file or folder.txt or /home/app/file in a drawer');
    keepNames(['Holiday folder', 'Home']); expect(applyVocabulary('Delete Holiday folder from the folder?')).toBe('Delete Holiday folder from the drawer?'); expect(applyVocabulary('Home')).toBe('Den');
  });
  it('come and go at once with the file and with School mode, and are never put in twice', async () => {
    document.body.innerHTML = '<p>Home</p>'; await settle(); const p = document.querySelector('p')!; expect(p.textContent).toBe('Den');
    settings.set({ schoolMode: true } as never); await settle(); expect(p.textContent).toBe('Home'); settings.set({ schoolMode: false } as never); await settle(); expect(p.textContent).toBe('Den');
    saveVocabulary(JSON.stringify({ entries: { home: 'big home', big: 'huge' } })); await settle(); expect(p.textContent).toBe('Big home'); p.firstChild!.parentElement!.append(' '); wordsAgain(); await settle(); expect(p.textContent).toBe('Big home ');
    clearVocabulary(); await settle(); expect(p.textContent).toBe('Home ');
  });
  it('are not in what a text is made of, so nothing that leaves the app has them', () => { expect(tp('A folder at Docker Hub', '資料夾')).toBe('A folder at Docker Hub'); void vi; });
});
