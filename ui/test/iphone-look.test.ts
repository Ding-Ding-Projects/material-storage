import { afterEach, expect, it } from 'vitest';
import { pack, type Page } from '../src/ios/describe';
import { inOwnWords } from '../src/ios/native';
import { clearVocabulary, saveVocabulary } from '../src/vocab';

afterEach(() => clearVocabulary());
const page = (o: Partial<Page> = {}): Page => ({ id: 'files', title: 'Files', parts: [], ...o });

it('sends what the phone draws without what it does, and keeps every press', () => {
  const did: string[] = [], run = (s: string) => () => { did.push(s); };
  const { json, does } = pack(page({ tools: [{ id: 'select', title: 'Select', run: run('select') }], search: { hint: 'Search', regexLabel: 'Pattern', onLead: run('search') }, parts: [{ id: 'f', style: 'files', items: [{ id: 'a', title: 'A.txt', run: run('open'), also: run('dots'), lead: { id: 'star', label: 'Star', icon: 'star', tone: 'tc', run: run('star') }, trail: [{ id: 'bin', label: 'Bin', icon: 'delete', tone: 'ec', run: run('bin') }] }, false] }, { id: 'none', style: 'lines', items: [] }] }));
  const o = JSON.parse(json); expect(o.sections).toHaveLength(1); expect(o.sections[0].items[0].trail[0]).toEqual({ id: 'bin', label: 'Bin', icon: 'delete', tone: 'ec' });
  for (const k of ['@tools\nselect\n', '\n@search\n', 'f\na\n', 'f\na\nmore', 'f\na\nswipe star', 'f\na\nswipe bin']) does.get(k)!(); expect(did).toEqual(['select', 'search', 'open', 'dots', 'star', 'bin']);
});
it('uses a person\'s own words for the app, and never in names or in what they typed', () => {
  saveVocabulary(JSON.stringify({ version: 1, name: 'Mine', entries: { file: 'thing', search: 'hunt', home: 'nest', share: 'lend' } }));
  const o = JSON.parse(pack(page({ title: 'Files', search: { hint: 'Search your files', text: 'home file', regexLabel: 'Pattern' }, parts: [{ id: 'f', style: 'files', title: 'Files', items: [{ id: 'home', title: 'Home', afterLabel: 'More', trail: [{ id: 'share', label: 'Share', icon: 'link', tone: 'sc', run: () => {} }] }] }, { id: 'l', style: 'lines', items: [{ id: 'x', title: 'Home' }, { id: 'y', title: 'Home', theirs: true }] }] })).json);
  expect(o.title).toBe('Things'); expect(o.search).toMatchObject({ hint: 'Hunt your things', text: 'home file' }); expect(o.sections[0]).toMatchObject({ title: 'Things', items: [{ id: 'home', title: 'Home', trail: [{ id: 'share', label: 'Lend' }] }] });
  expect(o.sections[1].items).toEqual([{ id: 'x', title: 'Nest' }, { id: 'y', title: 'Home' }]); expect(inOwnWords({ title: 'Home', theirs: true })).toEqual({ title: 'Home' });
});
