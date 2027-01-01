// The workplace of the slide editor: the list of slides, the stage, the notes under it, and the panel beside it.
import { nothing, render } from 'lit';
import { live } from 'lit/directives/live.js';
import { html } from '../../words';
import { icon, iconBtn, plain } from '../../c';
import { tp } from '../../i18n';
import { inField, type Desk } from './desk';
import { SlideList } from './list';
import { panel } from './panel';
import { Stage } from './stage';

export class Screen {
  readonly stage: Stage;
  readonly list: SlideList;
  private said = '';
  private composing = false;
  constructor(readonly desk: Desk, readonly host: HTMLElement, private onLook: () => void, readonly name: string) {
    this.stage = new Stage(desk);
    this.list = new SlideList(desk, () => this.render());
    desk.draw = () => { this.render(); this.onLook(); };
    desk.tell = (text) => { this.said = text; };
    desk.toStage = () => this.stage.el.focus({ preventScroll: true });
    host.classList.add('deck-host');
    host.addEventListener('keydown', (e) => this.keys(e));
    host.addEventListener('copy', (e) => this.copy(e)); host.addEventListener('cut', (e) => { if (this.copy(e)) desk.remove(); });
    host.addEventListener('paste', (e) => this.paste(e), true);
    host.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = desk.readOnly ? 'none' : 'copy'; } });
    host.addEventListener('drop', (e) => { const all = Array.from(e.dataTransfer?.files ?? []); if (!all.length) return; e.preventDefault(); e.stopPropagation(); this.files(all); });
  }
  destroy(): void { this.stage.destroy(); this.list.destroy(); render(nothing, this.host); }

  private files(all: File[]): void {
    if (this.desk.readOnly) return;
    const pictures = all.filter((f) => f.type.startsWith('image/'));
    if (pictures.length < all.length) this.desk.ask.say(pictures.length ? tp('Only the pictures were put on the slide. Other files cannot be put there.', '淨係放咗啲圖片落投影片。其他檔案放唔到。') : tp('Only a picture can be put on a slide here.', '喺呢度淨係可以放圖片落投影片。'));
    if (!pictures.length) return;
    void Promise.all(pictures.map(async (f) => ({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name.replace(/\.[^.]+$/, '') }))).then((list) => this.desk.pictures(list), () => this.desk.ask.say(tp('A picture could not be read.', '有張圖片讀唔到。')));
  }
  private field(e: Event): boolean { return !!(e.target as Element).closest?.('input, textarea, mr-select, [contenteditable]'); }
  private copy(e: ClipboardEvent): boolean {
    if (this.field(e) || !this.desk.chosen.length || !e.clipboardData) return false;
    const text = this.desk.take();
    if (text === undefined) return false;
    e.preventDefault(); e.clipboardData.setData('text/plain', text);
    return !this.desk.readOnly;
  }
  private paste(e: ClipboardEvent): void {
    const { desk } = this, t = e.target as Element, data = e.clipboardData;
    if (desk.readOnly || !data || t.closest?.('input, textarea')) return;
    const pictures = Array.from(data.files).filter((f) => f.type.startsWith('image/')), text = data.getData('text/plain');
    // Words and a picture of them come together from some programs: the words are wanted then.
    if (pictures.length && !text) { e.preventDefault(); e.stopPropagation(); this.files(pictures); return; }
    if (desk.typing) return;
    e.preventDefault(); e.stopPropagation();
    this.pasteText(text);
  }
  pasteText(text: string): void {
    const { desk } = this;
    if (desk.typing) { desk.typing.put(text, ...desk.typing.range()); return; }
    if (desk.put(text) || !text.trim()) return;
    desk.add({ type: 'addText', slide: desk.at, box: desk.room(desk.deck.width * 0.6, 60), text: text.replace(/\r\n?/g, '\n').trimEnd() });
  }
  private keys(e: KeyboardEvent): void {
    const { desk } = this, c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), take = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.isComposing || e.defaultPrevented || !c || e.altKey) return;
    if (k === 'z' || k === 'y') { if (!desk.readOnly && !(e.target as Element).closest?.('.deck-side')) { take(); if (k === 'y' || e.shiftKey) desk.redo(); else desk.undo(); } return; }
    if (this.field(e) || desk.readOnly) return;
    if ('biu'.includes(k) && desk.canLook) { take(); desk.toggle(({ b: 'bold', i: 'italic', u: 'underline' } as const)[k as 'b']); }
    else if (k === 'd' && desk.chosen.length) { take(); desk.again(); }
    else if (k === 'm') { take(); desk.addSlide(); }
    else if (k === 'g' && e.shiftKey && desk.things[0]?.kind === 'group') { take(); desk.apart(); }
    else if (k === 'g' && !e.shiftKey && desk.chosen.length > 1) { take(); desk.together(); }
  }

  /** The menu is asked for here. */
  point(e: MouseEvent): void {
    const at = e.target as Element, row = at.closest?.('.deck-row');
    if (row) this.list.point([...this.host.querySelectorAll('.deck-row')].indexOf(row)); else if (this.stage.el.contains(at)) this.stage.ask(e);
  }

  /** The slide in front was changed by a command. */
  changed(): void { this.list.changed(); }

  render(): void {
    const { desk } = this, s = desk.slide, n = desk.deck.count;
    this.stage.draw();
    const note = (e: Event): void => { const t = e.target as HTMLTextAreaElement; if (!desk.note(t.value, t.selectionEnd)) this.render(); };
    render(html`<div class="deck ${desk.side && !desk.readOnly ? 'sided' : ''}" data-deck>
      ${this.list.view()}
      <section class="deck-mid" aria-label=${tp('The slide', '張投影片')}>
        ${this.stage.el}
        <div class="deck-turner">${iconBtn('chevron_left', tp('Slide before', '上一張投影片'), () => desk.go(desk.at - 1), desk.at <= 0)}<span>${n ? tp(`Slide ${desk.at + 1} of ${n}`, `第 ${desk.at + 1} 張，共 ${n} 張`) : tp('No slides', '冇投影片')}</span>${iconBtn('chevron_right', tp('Next slide', '下一張投影片'), () => desk.go(desk.at + 1), desk.at >= n - 1)}</div>
        ${s ? html`<div class="deck-notes"><label for="deck-notes-${this.name}">${plain() ? nothing : icon('sticky_note_2')}<b>${tp('Notes for the speaker', '講者備註')}</b><small>${tp('Only you see them', '淨係你見到')}</small></label>
          <textarea id="deck-notes-${this.name}" rows="3" data-no-draft ?readonly=${desk.readOnly} placeholder=${desk.readOnly ? '' : tp('What you want to say', '你想講乜')} .value=${live(this.composing ? this.host.querySelector<HTMLTextAreaElement>('.deck-notes textarea')!.value : inField(s.notes))}
            @compositionstart=${() => { this.composing = true; }} @compositionend=${(e: Event) => { this.composing = false; note(e); }} @input=${note}></textarea></div>` : nothing}
      </section>
      ${desk.side && !desk.readOnly ? panel(desk, () => { desk.side = false; desk.draw(); }) : nothing}
      <p class="deck-say" role="status">${this.said}</p></div>`, this.host);
    this.list.attach(this.host);
    this.stage.fit();
  }
}
