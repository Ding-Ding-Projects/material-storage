// The Appearance page (app mark, accent, edited elements, the two looks) and the Locks page.
import { nothing, TemplateResult } from 'lit';
import { html } from '../words';
import { settings, defaults } from '../settings';
import { pageHeader, card, empty } from '../views/parts';
import { newSearch, searchBox, filterBy } from '../regex/search-box';
import { t, tp } from '../i18n';
import { btn, icon, select } from '../c';
import { PAGES } from '../pages';
import { ITEMS } from '../views/settings-items';
import { record, toast, confirm, formatTime, superConfirm } from '../ui';
import { appearance } from './appearance';
import { editRule, resetAllAppearance } from './appearance-editor';
import { openPicker, rainbowStore } from './picker';
import { logoStore, logoSrc, markSrc, MARKS, readLogo, applyLogo } from './logo';
import { ESCAPE_PAGES, openLockWizard, locks, isUnlocked, lockAgain, promptUnlock, removeAfterAsking, describePolicy, durationName, TOY_NOTE } from './locks';

const ruleSearch = newSearch();
const lockSearch = newSearch();
let logoNote = '';
let memory: { at: number; text: string } | null = null;

function setLogo(src: string, update: () => void): void {
  logoStore.set({ src });
  record('appearance', src ? 'app mark changed' : 'app mark reset');
  applyLogo();
  update();
}

/** Script memory as this browser reports it. Nothing is estimated. */
export function measureMemory(): string {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m
    ? `${(m.usedJSHeapSize / 1048576).toFixed(1)} MiB`
    : tp('This browser does not report memory use.', '呢個瀏覽器唔會報記憶體用量。');
}

/** Parts of the app to press. Each stands for all of its kind, so a change shows everywhere at once. */
const PARTS: [string, string, string][] = [['.me > .c-bub', 'My messages', '我嘅訊息'], ['.c-bub.tail', 'Answers', '答案'], ['md-filled-button', 'Main buttons', '主要按鈕'], ['md-filled-tonal-button', 'Other buttons', '其他按鈕'], ['.card', 'Cards', '卡片'], ['.label-chip', 'Labels', '標籤'], ['.h-tabs a.on', 'The tab in use', '用緊嘅分頁'], ['h1', 'Page titles', '頁面標題']];
let part = '';
function tryPart(): TemplateResult {
  const name = (sel: string) => { const p = PARTS.find(([x]) => x === sel)!; return tp(p[1], p[2]); };
  const edit = (sel: string, el: Element) => { part = sel; editRule(sel, '*', name(sel), el); };
  const press = (e: Event) => { const el = (e.target as Element).closest<HTMLElement>('[data-part]'); if (!el) return; e.preventDefault(); e.stopPropagation(); edit(el.dataset.part!, el); };
  return html`<section class="card h-try"><h2>${icon('touch_app')}${tp('Press a part', '撳一部分')}</h2><p class="muted">${tp('Then change its colour, shape, text or motion. It changes everywhere in the app.', '之後改佢嘅顏色、形狀、文字或者動畫。成個 app 都會跟。')}</p>
    <div class="h-sample" @click=${press} aria-hidden="true"><h1 data-part="h1">${tp('Dim sum', '點心')}</h1><nav class="h-tabs"><a class="on" data-part=".h-tabs a.on">${tp('Baskets', '蒸籠')}</a><a>${tp('Tea', '茶')}</a></nav>
      <div class="c-msg"><div class="c-stack"><div class="c-bub tail" data-part=".c-bub.tail">${tp('Four har gow, ready to eat.', '四隻蝦餃，食得。')}</div></div></div><div class="c-msg me"><div class="c-bub" data-part=".me > .c-bub">${tp('And the siu mai?', '燒賣呢？')}</div></div>
      <div class="card" data-part=".card"><span class="label-chip" data-part=".label-chip">${tp('Steamed', '蒸')}</span><div class="row"><md-filled-button data-part="md-filled-button" tabindex="-1">${tp('Order', '落單')}</md-filled-button><md-filled-tonal-button data-part="md-filled-tonal-button" tabindex="-1">${tp('Later', '遲啲')}</md-filled-tonal-button></div></div></div>
    <div class="h-chips row wrap" role="group" aria-label=${tp('Parts', '部分')}>${PARTS.map(([sel]) => html`<button class="h-pill ${part === sel ? 'on' : ''}" @click=${(e: Event) => edit(sel, e.currentTarget as Element)}>${name(sel)}</button>`)}</div></section>`;
}

export function appearanceView(update: () => void): TemplateResult {
  const s = settings.get();
  const rules = appearance.get().rules;
  const found = filterBy(ruleSearch, rules, (r) => `${r.name} ${r.page} ${r.selector}`, update);
  const current = logoStore.get().src;
  return html`${pageHeader(tp('Appearance', '外觀'), tp('Your own colours and mark. Right-click anything to change just that thing.', '自己揀顏色同標誌。喺任何嘢按右鍵就可以淨係改嗰樣。'))}
    <div class="h-look">${tryPart()}<div class="h-stack">${card(html`<h2 class="md-typescale-title-large">${tp('Accent colour', '主色')}</h2>
      ${ITEMS.find((x) => x.id === 'colour')?.wide?.(s, update)}
      <div class="row"><span class="colour-chip" style=${`background:${s.seedColor}`}></span><code>${s.seedColor}</code>
        <button class="plain-btn" @click=${(e: Event) => openPicker({ title: tp('Accent colour', '主色'), value: s.seedColor, rainbow: true, anchor: e.currentTarget as Element, onPick: (hex) => { settings.set({ seedColor: hex }); record('setting', 'theme colour'); update(); }, onReset: () => { settings.set({ seedColor: defaults.seedColor }); rainbowStore.reset(); update(); } })}>${tp('Open the colour picker', '打開揀色器')}</button></div>`)}
    ${card(html`<h2 class="md-typescale-title-large">${tp('App mark', '程式標誌')}</h2>
      <div class="marks" role="group" aria-label=${tp('Ready marks', '現成標誌')}>${MARKS.map(([colour, shape]) => { const src = markSrc(colour, shape); return html`<button class="mark" aria-pressed=${String(src === current)} aria-label=${colour ? `${tp('Mark', '標誌')} ${shape}` : tp('The mark the app came with', '原裝標誌')} @click=${() => setLogo(src, update)}><img alt="" width="40" height="40" src=${src || './icon.svg'}></button>`; })}</div>
      <div class="row"><label class="file-btn">${tp('Use your own picture', '用自己張圖')}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" @change=${async (e: Event) => {
        const input = e.target as HTMLInputElement, f = input.files?.[0];
        input.value = '';
        if (!f) return;
        const r = await readLogo(f);
        logoNote = 'error' in r ? r.error : '';
        if ('src' in r) setLogo(r.src, update); else update();
      }}></label><img class="mark-now" alt=${tp('The mark in use', '用緊嘅標誌')} width="32" height="32" src=${logoSrc()}></div>
      <p class="regex-error" role="status">${logoNote}</p>
      <p class="help">${tp('The picture is cropped to a square and stays on this computer. The installed app keeps its own icon.', '張圖會裁成正方形，只留喺呢部機。裝好個程式嘅圖示唔會變。')}</p>`)}</div>
    <div class="h-stack">${card(html`<h2>${icon('tune')}${tp('Whole app', '成個 app')}</h2>${ITEMS.filter((x) => ['theme', 'look', 'density', 'size', 'motion', 'shine', 'font'].includes(x.id)).map((x) => html`<div class="look-row"><span>${t(x.label)}</span>${x.control(s, update)}</div>`)}<p><a href="#/settings/appearance">${tp('Everything about the look', '所有外觀設定')}</a></p>`)}
    ${card(html`<h2 class="md-typescale-title-large">${tp('Modern look and plain look', '新款外觀同樸素外觀')}</h2>
      <p>${tp('The plain look drops the custom styles and motion and keeps every feature.', '樸素外觀會拎走自訂樣式同動畫，功能一樣都唔少。')}</p>
      <div class="row"><button class="plain-btn" @click=${() => { settings.set({ look: s.look === 'plain' ? 'modern' : 'plain' }); record('setting', 'look'); memory = null; update(); }}>${s.look === 'plain' ? tp('Switch to the modern look', '轉新款外觀') : tp('Switch to the plain look', '轉樸素外觀')}</button>
        <button class="plain-btn" @click=${() => { memory = { at: Date.now(), text: measureMemory() }; update(); }}>${tp('Measure memory now', '而家量記憶體')}</button></div>
      <p role="status" class="help">${memory ? `${s.look === 'plain' ? tp('Plain look', '樸素外觀') : tp('Modern look', '新款外觀')}: ${memory.text} · ${formatTime(memory.at)}` : ''}</p>`)}</div></div>
    ${card(html`<h2 class="md-typescale-title-large">${tp('Edited elements', '改過嘅元件')} (${rules.length})</h2>
      ${rules.length ? html`${searchBox({ label: tp('Search edited elements', '搜尋改過嘅元件'), state: ruleSearch, onChange: update })}
        <ul class="personal-list">${found.items.map((r) => html`<li><div class="grow"><strong>${r.name}</strong><span class="help">${r.page === '*' ? tp('Every page', '每一頁') : r.page}</span></div>
          <button class="plain-btn" @click=${(e: Event) => editRule(r.selector, r.page, r.name, e.currentTarget as Element)}>${tp('Edit', '修改')}</button>
          <button class="plain-btn" @click=${() => { appearance.update((a) => ({ ...a, rules: a.rules.filter((x) => !(x.selector === r.selector && x.page === r.page)) })); record('appearance', `reset ${r.name}`); update(); }}>${tp('Reset', '還原')}</button></li>`)}</ul>
        <div class="row"><button class="plain-btn" @click=${async () => { if (await confirm(tp('Reset every element', '還原所有元件'), tp('Every edited element goes back to the app look. Saved presets stay.', '所有改過嘅元件會變返原本。儲低嘅樣式會留低。'), tp('Reset all', '全部還原'))) { resetAllAppearance(); update(); } }}>${tp('Reset all', '全部還原')}</button></div>`
        : empty(tp('Nothing is edited yet. Right-click anything and choose Edit appearance.', '仲未改過嘢。喺任何嘢按右鍵，揀「改外觀」。'), 'palette')}`)}`;
}

let toLock = 'account';
/** Pages that can ask first. The first page and the ways out stay open, so nobody is shut out. */
const lockPages = () => PAGES.filter((p) => !['home', ...ESCAPE_PAGES].includes(p.id));
export function locksView(update: () => void): TemplateResult {
  const all = locks();
  const found = filterBy(lockSearch, all, (l) => `${l.name} ${l.page} ${describePolicy(l.policy)}`, update);
  const page = lockPages().find((p) => p.id === toLock) ?? lockPages()[0], again = () => { update(); };
  return html`${pageHeader(tp('Locks', '鎖'), tp('Every toy lock in one place. Right-click anything to lock it.', '所有玩具鎖都喺度。喺任何嘢按右鍵就可以鎖住佢。'))}
    <p class="toy-note">${TOY_NOTE()}</p>
    <div class="h-panels">
      <section class="card h-form"><h2>${icon('lock')}${tp('Lock a page', '鎖一頁')}</h2>${select(tp('Page', '邊頁'), page.id, lockPages().map((p): [string, string] => [p.id, t(p.key)]), (v) => { toLock = v; update(); }, 'lock-page')}
        <p class="muted">${tp('Next you choose a PIN, a password or a code from an authenticator, and how long it stays open.', '之後揀 PIN、密碼或者驗證器嘅碼，同埋開咗之後開幾耐。')}</p>
        ${btn(tp('Lock this page', '鎖呢頁'), (e?: Event) => openLockWizard({ selector: `[data-page-lock="${page.id}"]`, page: '*', name: t(page.key), kind: 'element', href: `#/${page.id}` }, (e?.currentTarget as Element) ?? null, again), { icon: 'lock', disabled: all.some((l) => l.href === `#/${page.id}`), why: tp('It is locked already.', '已經鎖咗。') })}
        <p class="muted">${tp('For one button, one setting or one panel, right-click it and choose Lock.', '淨係鎖一粒掣、一個設定或者一個面板，就按右鍵揀「鎖住」。')}</p></section>
      <section class="card h-form"><h2>${icon('list')}${tp('Locked now', '而家鎖住')}</h2>
        ${all.length ? html`${all.length > 5 ? searchBox({ label: tp('Search locks', '搜尋鎖'), state: lockSearch, onChange: update }) : nothing}
        <ul class="personal-list">${found.items.map((l) => html`<li><div class="grow"><strong data-user-text>${l.name}</strong><span class="help">${describePolicy(l.policy)} · ${durationName(l.duration)}</span></div>
          <span class="badge" role="status">${isUnlocked(l.id) ? tp('Open', '開咗') : tp('Locked', '鎖住')}</span>
          <span class="row">${isUnlocked(l.id) ? html`<button class="plain-btn" @click=${() => { lockAgain(l.id); update(); }}>${tp('Lock again', '再鎖')}</button>`
            : html`<button class="plain-btn" @click=${(e: Event) => promptUnlock(l, e.currentTarget as Element, update)}>${tp('Unlock', '開鎖')}</button>`}
          <button class="plain-btn" @click=${() => void removeAfterAsking(l).then(() => { update(); toast(tp(`${locks().length} locks now`, `而家有 ${locks().length} 把鎖`)); })}>${tp('Remove', '移除')}</button></span></li>`)}</ul>`
        : empty(tp('No locks. Right-click a button or a panel and choose Lock.', '仲未有鎖。喺按鈕或者面板按右鍵，揀「鎖住」。'), 'lock')}</section>
      <section class="card h-form h-danger"><h2>${icon('key')}${tp('Two keys to destroy', '兩條鎖匙先刪得')}</h2><p>${tp('Anything that cannot be brought back asks for two keys to be turned and a slide held to the end.', '凡係返唔到轉頭嘅，都要扭兩條鎖匙，再掃到盡。')}</p>
        ${btn(tp('Practise it', '練習下'), () => void superConfirm(tp('A made-up repository', '一個虛構嘅倉庫'), tp('practice', '練習'), tp('Delete', '刪除')).then((y) => toast(y ? tp('That is how it works. Nothing was deleted.', '就係咁用。冇刪到任何嘢。') : tp('You stopped in time.', '你及時停咗。'))), { kind: 'tonal', icon: 'key' })}</section>
      <section class="card h-form"><h2>${icon('lock_open')}${tp('Locked out? Climb the ladder', '鎖咗出門？爬梯啦')}</h2><ol class="h-steps">${[tp('Too many wrong tries start a wait.', '錯太多次就要等。'), tp('Name the dish in a picture.', '講出相入面係咩點心。'), tp('Do ten easy sums.', '計十條簡單數。'), tp('Whack the mole.', '打地鼠。'), tp('Or wait it out, at most 15 minutes.', '或者等到夠鐘，最多 15 分鐘。')].map((x) => html`<li>${x}</li>`)}</ol><p class="muted">${tp('The games end the wait. The lock still needs its PIN, password or code.', '遊戲淨係免咗等。開鎖仲係要 PIN、密碼或者碼。')}</p></section>
      <section class="card h-form"><h2>${icon('support_agent')}${tp('Support desk', '支援枱')}</h2><p class="muted">${tp('Forgotten it for good? Open a ticket with yourself. It shows the exact folder that holds the lock.', '真係唔記得？同自己開張支援單，佢會話你知把鎖放喺邊個資料夾。')}</p>${btn(tp('Open a ticket', '開支援單'), () => { location.hash = '#/tickets'; }, { kind: 'tonal', icon: 'support_agent' })}</section></div>`;
}
