import test from 'node:test';
import assert from 'node:assert/strict';
import { answerMenus, giveMenus, pressed } from '../src/menus.mjs';

test('the page is told about text fields and pages within it, and nothing of a password', () => {
  assert.equal(pressed({ x: 1, y: 2, isEditable: false }), undefined); assert.equal(pressed({ x: 1, y: 2, isEditable: false, linkURL: 'https://a.b/', selectionText: 'x' }, true).link, 'https://a.b/'); assert.equal(pressed({ isEditable: false, linkURL: 'javascript:x' }, true).link, '');
  const p = pressed({ x: 1, y: 2, isEditable: true, formControlType: 'input-password', misspelledWord: 'hunter', dictionarySuggestions: ['hunters'], editFlags: { canCopy: true, canCut: true, canPaste: true } }); assert.ok(!JSON.stringify(p).includes('hunter')); assert.deepEqual([p.can.copy, p.can.cut, p.can.paste], [false, false, true]);
});
test('only known actions are done, and only for the app\'s own pages', () => {
  let answer; const did = []; answerMenus({ handle: (_c, f) => { answer = f; } }); const e = (url) => ({ senderFrame: { url }, sender: { paste: () => did.push('paste'), close: () => did.push('close'), replaceMisspelling: (w) => did.push(w), session: { addWordToSpellCheckerDictionary: (w) => did.push(`+${w}`) } } });
  answer(e('app://ui/index.html'), 'paste'); answer(e('app://ui/index.html'), 'close'); answer(e('app://prompt/index.html'), 'spell', 'tea'); answer(e('app://ui/index.html'), 'learn', 'har gow'); assert.deepEqual(did, ['paste', 'tea', '+har gow']); assert.throws(() => answer(e('https://elsewhere.example/'), 'paste'), /Refused/);
});
test('the title bar asks the page for the menu', () => {
  const sent = [], on = {}, page = { on: (n, f) => { on[n] = f; }, mainFrame: 1, isDestroyed: () => false, send: (_c, w) => sent.push(w) }, win = { webContents: page, on: (n, f) => { on[n] = f; }, getContentBounds: () => ({ x: 100, y: 50 }), isMaximized: () => true };
  giveMenus(win, { bar: true }); let stopped = false; on['system-context-menu']({ preventDefault: () => { stopped = true; } }, { x: 160, y: 60 }); assert.ok(stopped); assert.deepEqual(sent, [{ bar: true, x: 60, y: 10, large: true }]); on['context-menu']({}, { isEditable: false, frame: 1 }); assert.equal(sent.length, 1); on['context-menu']({}, { isEditable: true, frame: 1, x: 3, y: 4 }); assert.equal(sent[1].x, 3);
});
