// The window of the editor: title and save state, tools, the page, what stands beside it, and the boards for opening,
// failing and being out of reach. It knows nothing of the kind of file: that is the engine's.
import { nothing, render, TemplateResult } from 'lit';
import { html } from '../words';
import { btn, icon, iconBtn, plain, toggle } from '../c';
import { tp } from '../i18n';
import { contextMenu, formatTime, MenuItem, confirm, toast } from '../ui';
import { bytes as size } from '../kit/format';
import { call, Full } from '../files/client';
import { act, me } from '../files/state';
import { download, share } from '../files/actions';
import { askName } from '../files/dialogs';
import { saved as saveOut } from '../files/save';
import { iconFor, shows, toneFor } from '../files/kinds';
import { view as look } from '../files/viewer';
import type { DocAction, Spot, Kept } from './engine';
import type { Session, Version } from './session';

type Panel = '' | 'history' | 'saved' | 'kept';
const AUTO = 'material-storage.docs.autosave.v1';
export const autosave = (): boolean => { try { return localStorage.getItem(AUTO) !== 'off'; } catch { return true; } };
const setAutosave = (on: boolean) => { try { localStorage.setItem(AUTO, on ? 'on' : 'off'); } catch { /* no storage */ } };
const dark = (): boolean => { const c = document.documentElement.style.colorScheme; return c === 'dark' || (c !== 'light' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches); };
export const narrow = (): boolean => typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;

export class View {
  el = document.createElement('div');
  task = 'write'; panel: Panel = ''; zoom = 100; outline = true; white: boolean | undefined;
  versions?: Version[]; private asked = -1; private lastGood?: Version; private sought = false;
  private facts?: { at: number; facts: string[]; outline: Spot[]; kept: Kept[] };
  private frame = 0;

  constructor(public session: Session) {
    this.el.className = 'dx-host';
    this.el.addEventListener('keydown', (e) => this.keys(e));
  }

  /** Draws once for any number of changes in one turn. */
  redraw(): void { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }
  draw(): void { render(this.template(), this.el); }

  private keys(e: KeyboardEvent): void {
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), s = this.session;
    if (c && !e.altKey && k === 's') { e.preventDefault(); e.stopPropagation(); void s.save(); }
    else if (c && !e.altKey && k === 'k' && s.doc) { const link = s.doc.actions().find((a) => a.id === 'link'); if (link) { e.preventDefault(); e.stopPropagation(); link.run(); } }
  }

  // ---- One list of actions: toolbar, menus, phone tiles and command search all read it ----
  fileActions(): DocAction[] {
    const s = this.session, ready = s.phase === 'ready' && !!s.doc;
    if (!ready) return [];
    const a = (id: string, icon: string, label: string, run: () => void, more: Partial<DocAction> = {}): DocAction => ({ id, task: 'file', group: 'file', icon, label, run, ...more });
    const h = s.doc!.history();
    return [
      ...(s.readOnly ? [a('edit', 'edit', tp('Edit it', '改佢'), () => void s.load(false))] : [
        a('save', 'save', tp('Save now', '即刻儲存'), () => void s.save(), { shortcut: 'Ctrl+S', off: s.dirty ? undefined : tp('Everything is saved.', '全部儲存好。') }),
        a('undo', 'undo', tp('Undo', '復原'), () => s.doc!.undo(), { shortcut: 'Ctrl+Z', off: h.undo ? undefined : tp('Nothing to undo.', '冇嘢可以復原。') }),
        a('redo', 'redo', tp('Redo', '重做'), () => s.doc!.redo(), { shortcut: 'Ctrl+Y', off: h.redo ? undefined : tp('Nothing to redo.', '冇嘢可以重做。') }),
      ]),
      a('history', 'history', tp('Version history', '版本紀錄'), () => this.open('history'), { on: this.panel === 'history' }),
      a('saved', 'lock', tp('How it is saved', '點樣儲存'), () => this.open('saved'), { on: this.panel === 'saved' }),
      a('share', 'link', tp('Share a locked link', '分享上咗鎖嘅連結'), () => void this.withFile((x) => share([x]))),
      a('download', 'download', tp('Download', '下載'), () => void this.withFile((x) => download([x]))),
      a('rename', 'edit_square', tp('Rename', '改名'), () => void this.rename()),
    ];
  }
  actions(): DocAction[] { return [...this.fileActions(), ...(this.session.phase === 'ready' && !this.session.peek ? this.session.doc?.actions() ?? [] : [])]; }

  /** For a command that reads the file from the storage: it must hold what is on screen first. */
  private async withFile(f: (x: Full) => unknown): Promise<void> {
    const s = this.session;
    if (!(await s.save())) { toast(tp('It could not be saved first, so the file in the storage is not up to date.', '儲存唔到，所以儲存裏面嗰份唔係最新。'), { tone: 'error' }); return; }
    const item = await act<Full>('item', { id: s.id }); if (item?.id) await f(item);
  }
  private async rename(): Promise<void> {
    const s = this.session, typed = await askName(tp('Rename', '改名'), s.name, true);
    if (!typed || typed === s.name) return;
    const end = /\.[^.]+$/.exec(s.name)?.[0] ?? '', name = typed.toLowerCase().endsWith(end.toLowerCase()) ? typed : typed + end;
    if (await act('rename', { id: s.id, name })) { s.name = name; this.draw(); }
  }

  open(panel: Panel): void { this.panel = this.panel === panel ? '' : panel; if (this.panel !== 'history') this.session.back(); this.asked = -1; this.draw(); }

  private act(a: DocAction, e: Event): void {
    if (a.off) return;
    if (!a.choices) { a.run(); this.redraw(); return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, a.choices.map(([v, label]): MenuItem => ({ label, icon: v === a.value ? 'check' : 'more_horiz', run: () => { a.run(v); this.redraw(); } })));
  }
  private menu(x: number, y: number, actions: DocAction[]): void {
    const groups: Record<string, [string, string]> = { look: [tp('Look', '外觀'), 'format_bold'], things: [tp('Insert', '插入'), 'add'], file: [tp('This file', '呢個檔案'), 'description'] };
    contextMenu(x, y, actions.filter((a) => !a.choices).map((a): MenuItem => ({ label: a.label, icon: a.icon, shortcut: a.shortcut, disabled: a.off, group: groups[a.group]?.[0], groupIcon: groups[a.group]?.[1], run: () => { a.run(); this.redraw(); } })));
  }

  private button(a: DocAction, big = false): TemplateResult {
    const value = a.choices && a.named ? a.choices.find(([v]) => v === a.value)?.[1] : undefined;
    const text = value && a.value ? value : a.label, title = a.off ?? (a.shortcut ? `${a.label} (${a.shortcut})` : a.label);
    return html`<button type="button" class="dx-i ${a.on ? 'on' : ''} ${a.named ? 'named' : ''} ${big ? 'big' : ''}" data-action=${a.id} aria-label=${a.choices && value ? `${a.label}: ${value}` : a.label} title=${title} aria-pressed=${a.on === undefined ? nothing : String(a.on)} aria-haspopup=${a.choices ? 'menu' : nothing} aria-disabled=${a.off ? 'true' : nothing}
      @mousedown=${(e: Event) => e.preventDefault()} @click=${(e: Event) => this.act(a, e)}>${plain() ? html`<span>${text}</span>` : html`${icon(a.icon)}${big || a.named ? html`<span>${text}</span>` : nothing}`}${a.id === 'colour' || a.id === 'marker' ? html`<i class="dx-swatch" style=${a.value ? `background:#${a.value}` : ''}></i>` : nothing}</button>`;
  }

  // ---- What the frame says about saving ----
  private trouble(): string {
    const s = this.session, sync = me().sync;
    if (s.saveError && s.dirty) return s.saveError;
    return !s.dirty && sync?.state === 'trouble' && (me().places?.length ?? 0) ? sync.errors[0]?.message ?? tp('A storage place could not be reached.', '有個儲存地方連唔到。') : '';
  }
  private state(): [string, string, string] {
    const s = this.session;
    if (s.readOnly) return ['visibility', 'off', tp('Reading only', '淨係睇')];
    if (s.saving) return ['sync', 'off', tp('Saving', '儲存緊')];
    if (s.dirty && s.saveError) return ['error', 'bad', tp('Not saved', '未儲存到')];
    if (s.dirty) return ['edit', 'off', s.exposed ? tp('Not saved yet', '未儲存') : tp('Not saved yet, safe copy kept', '未儲存，已留安全副本')];
    return this.trouble() ? ['cloud_off', 'off', tp('Saved here, not in the storage yet', '儲存喺呢部機，未送到儲存地方')] : ['lock', '', tp('Saved and locked', '儲存好，上咗鎖')];
  }

  private head(): TemplateResult {
    const s = this.session, all = this.fileActions(), pick = (...ids: string[]) => ids.map((id) => all.find((a) => a.id === id)).filter(Boolean) as DocAction[];
    const [i, kind, says] = s.phase === 'ready' ? this.state() : ['lock', '', s.phase === 'opening' ? tp('Opening', '開緊') : tp('Not opened', '冇打開')];
    const tasks = s.phase === 'ready' && !s.peek ? s.doc!.tasks() : [];
    if (tasks.length && !tasks.some((t) => t.id === this.task)) this.task = tasks[0].id;
    const small = narrow(), x = { kind: 'file', name: s.name };
    return html`<header class="dx-head">
      <a class="dx-i" href=${s.parent === 'root' ? '#/files' : `#/files/${s.parent}`} aria-label=${tp('Back to the files', '返去啲檔案')} title=${tp('Back to the files', '返去啲檔案')}>${plain() ? tp('Back', '返去') : icon('arrow_back')}</a>
      ${plain() || small ? nothing : html`<span class="f-ic" data-tone=${toneFor(x)}>${icon(iconFor(x))}</span>`}
      <div class="dx-name"><h1 data-user-text title=${s.name}>${s.name.replace(/\.[^.]+$/, '')}</h1>
        <button type="button" class="dx-save ${kind}" aria-live="polite" @click=${() => s.phase === 'ready' && this.open('saved')}>${plain() ? nothing : icon(i)}<span>${says}</span></button></div>
      ${small || !tasks.length ? nothing : this.taskBar(tasks)}
      <span class="dx-gap"></span>
      ${pick('edit', 'undo', 'redo', ...(small ? [] : ['save', 'history', 'share'])).map((a) => this.button(a))}
      ${all.length ? html`<button type="button" class="dx-i" aria-haspopup="menu" aria-label=${tp('This file', '呢個檔案')} title=${tp('This file', '呢個檔案')} @click=${(e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); this.menu(r.left, r.bottom + 4, this.fileActions()); }}>${plain() ? tp('This file', '呢個檔案') : icon('more_vert')}</button>` : nothing}
    </header>`;
  }
  private taskBar(tasks: { id: string; label: string; icon: string }[]): TemplateResult {
    return html`<nav class="dx-tasks" aria-label=${tp('Tasks', '工作')}>${tasks.map((t) => html`<button type="button" class="dx-task ${this.task === t.id ? 'on' : ''}" aria-pressed=${String(this.task === t.id)} @mousedown=${(e: Event) => e.preventDefault()} @click=${() => { this.task = t.id; this.draw(); }}>${plain() ? nothing : icon(t.icon)}<span>${t.label}</span></button>`)}</nav>`;
  }
  private tools(big = false): TemplateResult[] {
    const mine = this.session.doc!.actions().filter((a) => a.task === this.task), groups = [...new Set(mine.map((a) => a.group))];
    return big ? mine.map((a) => this.button(a, true)) : groups.map((g) => html`<div class="dx-group">${mine.filter((a) => a.group === g).map((a) => this.button(a))}</div>`);
  }

  // ---- Banners: one line each for what the person should know ----
  private banner(tone: string, i: string, title: string, text: unknown, ...does: unknown[]): TemplateResult {
    return html`<div class="dx-ban ${tone}" role="status">${plain() ? nothing : icon(i)}<div><strong>${title}</strong>${text ? html`<span>${text}</span>` : nothing}</div><div class="row wrap">${does}</div></div>`;
  }
  private banners(kept: Kept[]): unknown[] {
    const s = this.session, out: unknown[] = [], trouble = this.trouble(), when = (at: number) => formatTime(at);
    if (s.keepError) out.push(this.banner('bad', 'error', tp('The safe copy could not be written', '安全副本寫唔到'), tp(`Keep this window open until it is saved. ${s.keepError}`, `儲存好之前唔好閂呢個視窗。${s.keepError}`), btn(tp('Save now', '即刻儲存'), () => void s.save(), { kind: 'tonal' }), btn(tp('Save a copy on this computer', '喺呢部機另存一份'), () => this.copyOut(), { kind: 'text' })));
    if (trouble) out.push(this.banner('warn', 'cloud_off', s.dirty ? tp('It could not be saved', '儲存唔到') : tp('No connection to the storage', '連唔到儲存地方'), tp(`Keep writing. Your changes are locked and kept on this computer. ${trouble}`, `照寫啦，你啲改動上咗鎖留喺呢部機。${trouble}`), btn(tp('Try again', '再試'), () => void (s.dirty ? s.save() : act('sync')), { kind: 'tonal' }), btn(tp('Save a copy on this computer', '喺呢部機另存一份'), () => this.copyOut(), { kind: 'text' })));
    if (s.bothKept) { const from = s.bothKept; out.push(this.banner('warn', 'call_split', tp('This file was changed elsewhere, so both are kept', '呢個檔案喺第二度改過，兩份都留低'), tp(`What you write is now in “${s.name}”. “${from.name}” was left as it is.`, `你寫嘅嘢而家喺「${s.name}」。「${from.name}」原封不動。`), html`<a class="dx-link" href=${`#/doc/${from.id}`}>${tp('Open the other one', '打開另一份')}</a>`, btn(tp('OK', '好'), () => { s.bothKept = undefined; this.draw(); }, { kind: 'text' }))); }
    if (s.recovered) out.push(this.banner('warn', 'restore_page', tp('Your unsaved changes are back', '你未儲存嘅改動返嚟咗'), s.recovered.older ? tp(`They were kept at ${when(s.recovered.at)}. The file has changed since, so saving makes a second file.`, `喺 ${when(s.recovered.at)} 留低。之後個檔案改過，所以儲存會另開一份。`) : tp(`They were kept at ${when(s.recovered.at)}.`, `喺 ${when(s.recovered.at)} 留低。`), btn(tp('Save now', '即刻儲存'), () => void s.save(), { kind: 'tonal' }), btn(tp('Discard them', '唔要'), async () => { if (await confirm(tp('Discard the unsaved changes?', '唔要啲未儲存嘅改動？'), tp('They cannot be brought back.', '之後攞唔返。'), tp('Discard them', '唔要'))) await s.discard(); }, { kind: 'text' })));
    else if (s.elsewhere && !s.bothKept) out.push(this.banner('warn', 'sync_problem', tp('This file was changed elsewhere', '呢個檔案喺第二度改過'), s.dirty ? tp('Saving keeps both: yours goes into a second file.', '儲存會兩份都留：你嗰份另開檔案。') : nothing, s.dirty ? nothing : btn(tp('Show the newer one', '睇新嗰份'), () => void s.reload(), { kind: 'tonal' })));
    if (s.peek) out.push(this.banner('', 'history', tp('You are looking at an earlier version', '你睇緊舊版本'), `${when(s.peek.version.at)}${s.peek.version.device ? `, ${s.peek.version.device}` : ''}`, s.peek.version.now ? nothing : btn(tp('Bring this version back', '攞返呢個版本'), () => void this.bring(s.peek!.version.id), { kind: 'tonal' }), btn(tp('Back to now', '返去而家'), () => { s.back(); }, { kind: 'text' })));
    if (s.broughtBack) { const was = s.broughtBack; out.push(this.banner('good', 'check_circle', tp('This version is back', '呢個版本返咗嚟'), tp('The one before is kept in the history.', '之前嗰個喺紀錄度。'), btn(tp('Undo', '復原'), () => void this.bring(was), { kind: 'tonal' }))); }
    if (kept.length && !s.peek) { const n = kept.reduce((sum, k) => sum + k.count, 0); out.push(this.banner('', 'inventory_2', tp(n === 1 ? '1 part of this file cannot be edited here' : `${n} parts of this file cannot be edited here`, `呢個檔案有 ${n} 個部分喺呢度改唔到`), tp('They are kept and written back unchanged. Everything else can be edited.', '會原封寫返入去，其他嘢照改。'), btn(tp('Show them', '睇下'), () => this.open('kept'), { kind: 'text' }))); }
    return out;
  }
  private async bring(version: string): Promise<void> {
    try { if (!(await this.session.bringBack(version))) toast(tp('Save what you wrote first.', '先儲存你寫嘅嘢。'), { tone: 'error' }); this.asked = -1; this.draw(); }
    catch (e) { toast((e as Error).message, { tone: 'error' }); }
  }
  private copyOut(): void {
    const s = this.session; if (!s.doc) return;
    void saveOut({ name: s.name, blob: new Blob([s.doc.bytes().slice()]) });
    toast(tp('A copy outside the storage is not locked.', '儲存以外嗰份冇上鎖。'), { timeout: 9000 });
  }

  // ---- Beside the page ----
  private beside(kept: Kept[]): unknown {
    const s = this.session;
    if (!this.panel || s.phase !== 'ready') return nothing;
    const head = (title: string) => html`<div class="dx-panel-head"><h2>${title}</h2>${iconBtn('close', tp('Close', '閂'), () => this.open(this.panel))}</div>`;
    if (this.panel === 'kept') return html`<aside class="dx-side" aria-label=${tp('Parts kept as they are', '原封保留嘅部分')}>${head(tp('Parts kept as they are', '原封保留嘅部分'))}
      <ul class="dx-list">${kept.map((k) => html`<li><button type="button" @click=${() => k.show()}><strong>${k.label}</strong><small>${k.count > 1 ? `× ${k.count}` : k.text}</small></button></li>`)}</ul>
      ${s.doc!.notes.map((n) => html`<p class="muted">${n}</p>`)}<p class="muted">${tp('Saving as another kind of file leaves these parts out.', '另存做第二種檔案就唔會帶埋呢啲部分。')}</p></aside>`;
    if (this.panel === 'saved') { const [i, tone, says] = this.state(), places = (me().places ?? []).filter((p) => !p.off);
      return html`<aside class="dx-side" aria-label=${tp('How it is saved', '點樣儲存')}>${head(tp('How it is saved', '點樣儲存'))}
        <div class="dx-lock ${tone}">${plain() ? nothing : icon(i)}<strong>${says}</strong></div>
        <p>${s.saving ? tp('Locking it and keeping it.', '上鎖同儲存緊。') : tp('Locked on this computer before it leaves. The storage keeps only the locked file.', '出呢部機之前先上鎖，儲存地方淨係得上咗鎖嘅檔。')}</p>
        <dl><dt>${tp('Last save in this window', '呢個視窗上次儲存')}</dt><dd>${s.savedAt ? formatTime(s.savedAt) : tp('none yet', '未有')}</dd><dt>${tp('Versions kept', '留低嘅版本')}</dt><dd>${this.versions?.length ?? '…'}</dd><dt>${tp('Storage places', '儲存地方')}</dt><dd>${places.length ? places.length : tp('only this computer', '淨係呢部機')}</dd></dl>
        ${s.readOnly ? nothing : toggle(tp('Save while I write', '邊寫邊儲存'), autosave(), (on) => { setAutosave(on); s.wait(); this.draw(); }, tp('After a pause of 15 seconds. The locked safe copy is written either way.', '停手 15 秒就儲存。上咗鎖嘅安全副本點都會寫。'))}
        ${btn(tp('Version history', '版本紀錄'), () => this.open('history'), { kind: 'text', icon: 'history' })}</aside>`; }
    return html`<aside class="dx-side" aria-label=${tp('Version history', '版本紀錄')}>${head(tp('Version history', '版本紀錄'))}
      <ul class="dx-list">${(this.versions ?? []).map((v) => html`<li class=${s.peek?.version.id === v.id ? 'on' : ''}><button type="button" aria-current=${s.peek?.version.id === v.id ? 'true' : nothing} @click=${() => void (v.now ? s.back() : s.show(v).catch((e) => toast((e as Error).message, { tone: 'error' })))}><strong>${v.now ? tp('Now', '而家') : formatTime(v.at)}</strong><small>${v.now ? `${formatTime(v.at)}, ` : ''}${size(v.size)}${v.device ? `, ${v.device}` : ''}</small></button></li>`)}</ul>
      ${s.peek ? btn(tp('Save it as a copy', '另存一份'), async () => { const v = s.peek!.version, dot = s.name.lastIndexOf('.'), name = await askName(tp('Save it as a copy', '另存一份'), `${s.name.slice(0, dot)} (${tp('earlier', '舊版')})${s.name.slice(dot)}`, true); if (!name) return; try { await s.copyVersion(v, name.toLowerCase().endsWith(s.name.slice(dot).toLowerCase()) ? name : name + s.name.slice(dot)); toast(tp('Copied', '複製咗')); } catch (e) { toast((e as Error).message, { tone: 'error' }); } }, { kind: 'tonal', icon: 'file_copy' }) : nothing}
      <p class="muted">${tp('Every save keeps the one before.', '每次儲存都留低之前嗰個。')}</p></aside>`;
  }
  /** The list of versions is asked for when a panel that shows it is open and something was saved since. */
  private askVersions(): void {
    const s = this.session;
    if ((this.panel !== 'history' && this.panel !== 'saved') || this.asked === s.savedAt) return;
    this.asked = s.savedAt;
    void s.versions().then((v) => { this.versions = v; this.draw(); }, () => {});
  }

  // ---- Boards ----
  private opening(): TemplateResult {
    const s = this.session, { fetched, size: total } = s.steps, all = total > 0 && fetched >= total;
    const step = (done: boolean, on: boolean, text: string) => html`<li class=${done ? 'done' : on ? 'on' : ''} aria-current=${on ? 'step' : nothing}>${plain() ? nothing : icon(done ? 'check_circle' : on ? 'progress_activity' : 'radio_button_unchecked')}<span>${text}</span></li>`;
    return html`<div class="dx-board" aria-busy="true"><div class="dx-card"><h2>${tp(`Opening ${s.name || '…'}`, `開緊 ${s.name || '…'}`)}</h2>
      <progress max=${total || 1} value=${fetched} aria-label=${tp('Opening', '開緊')}></progress>
      <ol class="dx-steps">${step(all, !all, tp(`Fetched and unlocked on this computer${total ? `: ${size(fetched)} of ${size(total)}` : ''}`, `攞同喺呢部機解鎖${total ? `：${size(fetched)}／${size(total)}` : ''}`))}${step(false, all, tp('Reading the document', '讀緊份文件'))}</ol>
      <div class="row wrap">${btn(tp('Stop', '停'), () => { s.stop(); history.length > 1 ? history.back() : (location.hash = '#/files'); this.gone?.(); }, { kind: 'text' })}</div></div></div>`;
  }
  gone?: () => void;

  private failed(): TemplateResult {
    const s = this.session, why = s.why!;
    if (!this.sought && why.got && s.engine) { this.sought = true; void this.seekGood(); }
    const facts = [why.got ? tp('It arrived whole from the storage and unlocked.', '由儲存攞返嚟齊全，解鎖成功。') : '', why.size ? tp(`Size: ${size(why.size)}`, `大細：${size(why.size)}`) : '', why.message].filter(Boolean);
    const x = { id: s.id };
    return html`<div class="dx-board"><div class="dx-card" role="alert">${plain() ? nothing : icon('broken_image')}<h2>${tp('This file cannot be edited here', '呢個檔案喺呢度改唔到')}</h2><p>${why.message}</p>
      <div class="row wrap">
        ${this.lastGood ? btn(tp('Go back to the last good version', '返去上一個好嘅版本'), () => void act('bringBack', { id: s.id, version: this.lastGood!.id }, tp('That version is back. The other one is kept.', '嗰個版本返咗嚟，另一個照留。')).then((r) => { if (r) { this.sought = false; this.lastGood = undefined; void s.load(); } }), { important: true }) : nothing}
        ${why.got && shows(s.name) ? btn(tp('Look at it without editing', '淨係睇，唔改'), () => void act<Full>('item', x).then((i) => { if (i?.id) look(i); }), { kind: 'tonal', icon: 'visibility' }) : nothing}
        ${why.size ? btn(tp('Download it as it is', '原封下載'), () => void act<Full>('item', x).then((i) => { if (i?.id) void download([i]); }), { kind: 'outlined', icon: 'download' }) : nothing}
        ${btn(tp('Try again', '再試'), () => { this.sought = false; void s.load(); }, { kind: 'text' })}
        ${btn(tp('Back to the files', '返去啲檔案'), () => { location.hash = '#/files'; }, { kind: 'text' })}
      </div>
      <h3>${tp('What was found', '發現咗啲乜')}</h3><ul>${facts.map((f) => html`<li>${f}</li>`)}</ul>
      ${btn(tp('Copy these facts', '複製呢啲資料'), () => void navigator.clipboard?.writeText(`${s.name}\n${facts.join('\n')}`).then(() => toast(tp('Copied', '複製咗'))), { kind: 'text', icon: 'content_copy' })}</div></div>`;
  }
  /** The newest earlier version the engine can read. */
  private async seekGood(): Promise<void> {
    const s = this.session;
    for (const v of (await s.versions().catch(() => [])).filter((v) => !v.now).slice(0, 5)) {
      try {
        const host = document.createElement('div');
        s.engine!.open(new Uint8Array(await call<Uint8Array>('read', { id: s.id, version: v.id })), s.name, host, { readOnly: true, onChange: () => {}, ask: { text: async () => null, picture: async () => null, say: () => {} } }).destroy();
        this.lastGood = v; this.draw(); return;
      } catch { /* try the one before */ }
    }
  }

  private template(): TemplateResult {
    const s = this.session;
    if (s.phase === 'opening') return html`<div class="dx">${this.head()}${this.opening()}</div>`;
    if (s.phase === 'failed') return html`<div class="dx">${this.head()}${this.failed()}</div>`;
    // Closed while a redraw was waiting: there is no page to show.
    const doc = s.peek?.doc ?? s.doc, small = narrow();
    if (!doc) return html``;
    if (this.facts?.at !== s.edits || s.peek) this.facts = { at: s.peek ? -1 : s.edits, facts: doc.facts(), outline: doc.outline(), kept: doc.kept() };
    const { facts, outline, kept } = this.facts;
    this.askVersions();
    const white = this.white ?? doc.coloured;
    return html`<div class="dx ${small ? 'phone' : ''} ${white ? 'white' : ''}">${this.head()}
      ${small || s.readOnly || s.peek ? nothing : html`<div class="dx-tool" role="toolbar" aria-label=${tp('Tools', '工具')}>${this.tools()}</div>`}
      <div class="dx-bans">${this.banners(kept)}</div>
      <div class="dx-main">
        ${!small && this.outline && outline.length ? html`<aside class="dx-outline" aria-label=${tp('Outline', '大綱')}><h2>${tp('Outline', '大綱')}</h2>${outline.map((o) => html`<button type="button" class="l${o.level}" data-user-text @click=${() => o.show()}>${o.text}</button>`)}</aside>` : nothing}
        <div class="dx-scroll" @contextmenu=${(e: MouseEvent) => { if (s.readOnly || s.peek) return; e.preventDefault(); this.menu(e.clientX, e.clientY, s.doc!.actions().filter((a) => ['clip', 'look', 'things', 'rows', 'columns'].includes(a.group))); }}>
          <div class="dx-paper" style="zoom:${this.zoom / 100}">${s.sheet}${s.peek?.sheet ?? nothing}</div></div>
        ${this.beside(kept)}
      </div>
      <footer class="dx-foot">${facts.map((f) => html`<span>${f}</span>`)}<span class="dx-gap"></span>
        ${dark() ? toggle(tp('White paper', '白紙'), white, (on) => { this.white = on; this.draw(); }) : nothing}
        <span class="dx-zoom">${iconBtn('remove', tp('Smaller', '縮細'), () => { this.zoom = Math.max(50, this.zoom - 10); this.draw(); }, this.zoom <= 50)}<b>${this.zoom}%</b>${iconBtn('add', tp('Larger', '放大'), () => { this.zoom = Math.min(200, this.zoom + 10); this.draw(); }, this.zoom >= 200)}</span></footer>
      ${!small || s.readOnly || s.peek ? nothing : html`<div class="dx-dock">${this.taskBar(doc.tasks())}<div class="dx-tiles">${this.tools(true)}</div></div>`}
    </div>`;
  }
}
