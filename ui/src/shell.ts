// The app frame: title bar, navigation rail or bottom bar, tabs, content and keyboard shortcuts.
import { keepsFocus } from './focus-owner';
import { extensionsView } from './views/extensions';
import { toolsView } from './views/tools';
import { TOOLS } from './views/tools/registry';
import { openInEditor } from './editor';
import { render, nothing, TemplateResult } from 'lit';
import { settings, SHIPPED_NAME } from './settings';
import { t, tf, tp, tParts } from './i18n';
import { parse, Location } from './router';
import { btn, icon, plain, progress } from './c';
import { setRerender } from './load';
import { jobs } from './jobs';
import { contextMenu, copy, toast, sound, formatTime, MenuItem } from './ui';
import { PAGES, BOTTOM_BAR, RAIL, Page } from './pages';
import { tabHref, tabKey, tabTitle, onRename, ensureTab, closeTab, reopenTab, openEveryTab } from './tabs';
import { drawView } from './views/draw';
import { syncDock, dockMenu, openLayouts, openTabSearch, resetLayout, scrollTop } from './dock';
import { openCatalog } from './catalog';
import { openPalette } from './palette';
import { installEditMenu } from './edit-menu';
import { drafts } from './drafts';
import { notifications, feedFromJobs } from './notifications';
import { settingsView } from './views/settings';
import { accessButton, openAccess } from './a11y';
import { confusionView } from './views/confusion';
import { updatesView, updateBanner } from './views/updates';
import { resetsView } from './resets/view';
import { questionsView } from './views/questions';
import { problemsView } from './views/problems';
import { dataFolderView } from './views/data-folder';
import { changelogView } from './views/changelog';
import { activityView } from './views/activity';
import { historyView } from './views/history';
import { helpView } from './views/help';
import { pressed, shortcut } from './records/shortcuts';
import { trackSettings } from './records/track';
import { startTidy } from './records/tidy';
import { startUpdates } from './records/update-state';
import { startProblemLog } from './records/problem-state';
import { history } from './history';
import { ITEMS } from './views/settings-items';
import { notificationsView } from './views/notifications';
import { folderPage } from './files/view';
import { binPage, find, homePage, listPage, photosPage, searchPage, sharedPage } from './files/pages';
import { placesPage } from './files/places-page';
import { downloadsPage } from './files/downloads';
import { vpnPage } from './files/vpn';
import { drivesPage } from './files/drives';
import { emblem, nameOf, openDrive, openSwitcher, sideDrive } from './files/my-drives';
import { hostPage } from './files/host-page';
import { accountPage } from './files/account';
import { cover } from './files/auth';
import { copyPlaces, me, open as inside, places, ready, requestState, startupPhase } from './files/state';
import { line } from './files/safety';
import { choose, newFolder, newText } from './files/actions';
import { docPage, newDocument, newSheet, newSlides } from './docs/way-in';
import { placeIcon, placeName } from './files/details';
import { isOpen as vaultOpen, knock, reachable as vaultReachable } from './files/nook';
import { openMark, vaultPage } from './files/nook-page';
import { bytes } from './kit/format';
import { hereFolder } from './commands';
import { html } from './words';
import { statusLine, workBar } from './workbar';
import { onWork } from './work-news';
import { glideMarks, moving } from './motion/list';
import { changeScreen, renameScreen, scrollFor, watchPresses } from './motion/screens';
import { useAppMotion } from './motion/setup';
import { appearanceView, locksView } from './personal/pages';
import { ticketsView } from './personal/tickets';
import { authenticatorView, stopCamera, onScreen as authenticatorOnScreen } from './personal/authenticator';
import { installPersonal, elementMenu } from './personal/install';
import { aidStrip } from './personal/aids';
import { logoSrc } from './personal/logo';
import { skin } from './skin';
import { onPhone, startPage } from './files/starting';

export { PAGES, type Page } from './pages';
export { initTabs, closeTab, openEveryTab } from './tabs';

const desktop = (globalThis as any).materialStorage?.window as undefined | { minimize(): void; maximize(): void; close(): void };
let root: HTMLElement;
let current: Location = parse();
const narrowQuery = typeof matchMedia === 'function' ? matchMedia('(max-width: 700px)') : undefined;

export function viewFor(l: Location): TemplateResult {
  if (skin()?.covers(l)) return html``;
  switch (l.name) {
    case 'notifications': return notificationsView(draw);
    case 'tools': return toolsView(l.params);
    case 'draw': return drawView(draw);
    case 'extensions': return extensionsView(draw);
    case 'appearance': return appearanceView(draw);
    case 'locks': return locksView(draw);
    case 'tickets': return ticketsView(l.params, draw);
    case 'authenticator': return authenticatorView(draw);
    case 'confusion': return confusionView();
    case 'updates': return updatesView();
    case 'resets': return resetsView();
    case 'questions': return questionsView(current.params, draw);
    case 'problems': return problemsView();
    case 'data': return dataFolderView();
    case 'activity': return activityView();
    case 'history': return historyView(draw);
    case 'changelog': return changelogView(draw);
    case 'help': return helpView(current.params, draw);
    case 'settings': return settingsView(l.params, draw);
    case 'home': return homePage();
    case 'files': case 'folder': return folderPage(l.params[0] || 'root');
    case 'doc': return docPage(l.params[0] ?? '');
    case 'recent': case 'starred': return listPage(l.name);
    case 'bin': return binPage();
    case 'vault': return vaultReachable() ? vaultPage(l.params) : lost();
    case 'photos': return photosPage();
    case 'shared': return sharedPage();
    case 'search': return searchPage();
    case 'places': return placesPage();
    case 'downloads': return downloadsPage();
    case 'vpn': return vpnPage();
    case 'drives': return drivesPage(l.params[0]);
    case 'host': return hostPage();
    case 'account': return accountPage();
    default: return lost();
  }
}
const lost = (): TemplateResult => html`<div class="empty lost">${plain() ? nothing : icon('explore_off')}<p>${t('shell.notFound')}</p><a class="h-pill" href="#/home">${plain() ? nothing : icon('home')}${t('shell.goHome')}</a></div>`;

const isActive = (p: Page) => current.name === p.id || (p.id === 'files' && current.name === 'folder');

function navLabel(p: Page) {
  if (p.emojiOnly) return html`<span class="nav-label" aria-label=${t(p.key)}>${p.emojiOnly}</span>`;
  const parts = tParts(p.key);
  return html`<span class="nav-label">${parts.primary}${parts.secondary ? html`<small>${parts.secondary}</small>` : nothing}</span>`;
}

function navLink(p: Page) {
  const unread = p.id === 'notifications' ? notifications.unread() : 0;
  return html`<a href="#/${p.id}" class=${isActive(p) ? 'active' : ''} aria-current=${isActive(p) ? 'page' : nothing}>${p.emojiOnly ? nothing : icon(p.icon)}${navLabel(p)}${unread ? html` <span class="nav-count" data-n="unread" aria-label=${tf('notices.unreadCount', { count: unread })}>${unread > 99 ? '99+' : unread}</span>` : nothing}</a>`;
}

const byId = (id: string) => PAGES.find((p) => p.id === id)!;
/** More is marked when the page on screen has no place of its own in the bar. */
const moreButton = (shown: string[]) => html`<button class="more-btn ${shown.some((id) => isActive(byId(id))) ? '' : 'active'}" aria-haspopup="dialog" @click=${openCatalog}>${icon('more_horiz')}<span class="nav-label">${t('shell.more')}</span></button>`;

/** What is connected, how much is there, and whether everything has its copies. */
function placesCard(): TemplateResult {
  const l = places().filter((p) => !p.off), n = copyPlaces().length, copies = Math.min(me().copies ?? 2, n), now = line();
  return html`<div class="f-side-card"><a href="#/places"><strong>${t('nav.places')}</strong>${plain() ? nothing : icon('chevron_right')}</a>${l.length ? l.slice(0, 4).map((p) => html`<div class=${p.trouble ? 'bad' : ''}>${plain() ? nothing : icon(p.trouble ? 'error' : placeIcon(p.kind))}<span>${placeName(p)}</span><small>${p.trouble ? tp('look', '睇下') : p.away ? tp('another device', '另一部機') : bytes(p.bytes)}</small></div>`) : nothing}
    <small class="muted">${!n ? tp('Only on this device so far. Connect a free one.', '暫時淨係喺呢部機。接駁個免費嘅。') : now.kind === 'send' ? tp(...now.head) : n === 1 && (me().copies ?? 2) > 1 ? tp('One copy. Add another place for two.', '得一份。加多個地方就有兩份。') : tp(`Every file goes to ${copies} ${copies === 1 ? 'place' : 'places'}.`, `每個檔案擺 ${copies} 個地方。`)}</small></div>`;
}
const SHOWN = () => RAIL.filter((id) => byId(id)).filter((id) => id !== 'drives' || me().can.drive || me().drives);
function rail(): TemplateResult {
  return html`<nav class="rail" aria-label=${t('shell.nav')}>${sideDrive()}${plain() ? nothing : newButton()}<div class="rail-list">${SHOWN().map((id) => navLink(byId(id)))}${moreButton(SHOWN())}</div>${placesCard()}</nav>`;
}

function bottomBar(): TemplateResult {
  return html`<nav class="rail bottom-bar" aria-label=${t('shell.nav')}>${BOTTOM_BAR.map((id) => navLink(byId(id)))}${moreButton(BOTTOM_BAR)}</nav>`;
}

const busyText = () => (jobs.running().length ? html`${icon('sync')} <span>${tf('shell.working', { count: jobs.running().length })}</span>` : nothing);

function startup(): TemplateResult {
  const phase = startupPhase();
  const title = phase === 'failed' ? tp('Could not open storage', '打唔開儲存空間')
    : tp('Opening storage', '打開緊儲存空間');
  const detail = phase === 'failed' ? tp('The drive did not return your account status. Try again.', '磁碟未能傳回戶口狀態。請再試。')
    : phase === 'slow' ? tp('Still waiting for the drive. You can wait or try again.', '仲等緊磁碟回應。你可以繼續等，或者再試。')
    : tp('Checking your account on this device.', '檢查緊呢部機嘅戶口。');
  return html`<div class="f-gate"><div class="f-once one small"><section>
    <div role="status"><h1>${title}</h1><p>${detail}</p></div>
    ${phase === 'failed' ? nothing : progress()}
    ${phase === 'loading' ? nothing : html`<div class="f-go">${btn(tp('Try again', '再試'), requestState, { important: true })}</div>`}
  </section></div></div>`;
}

function titleBar(): TemplateResult {
  const s = settings.effective();
  const unread = notifications.unread();
  return html`<header class="title-bar" style="-webkit-app-region: drag">
    <span class="brand">${plain() ? nothing : html`<img src=${logoSrc()} alt="" width="24" height="24">`}<strong>${plain() ? `${tabTitle(tabKey(current))} - ` : nothing}${s.displayName || SHIPPED_NAME}</strong></span>
    ${s.adhd.timeAwareness ? html`<span class="clock">${formatTime(Date.now(), { date: false })}</span>` : nothing}
    ${inside() && !cover() ? html`<label class="f-find" style="-webkit-app-region: no-drag">${icon('search')}<input id="find" type="search" autocomplete="off" data-no-draft placeholder=${tp('Search your files', '搵你啲檔案')} aria-label=${tp('Search your files', '搵你啲檔案')} .value=${find.text} @focus=${() => { if (find.text || narrowQuery?.matches) location.hash = '#/search'; }} @click=${() => { if (narrowQuery?.matches && current.name !== 'search') location.hash = '#/search'; }} @input=${(e: Event) => { find.text = (e.target as HTMLInputElement).value; if (find.text && current.name !== 'search') location.hash = '#/search'; else draw(); }} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' && find.text.trim().length > 3) void knock({ word: find.text }).then((yes) => { if (yes) { find.text = ''; draw(); } }); }}><button type="button" class="rx" aria-pressed=${String(find.regex)} aria-label=${t('regex.switch')} title=${t('regex.switch')} @click=${() => { find.regex = !find.regex; location.hash = '#/search'; draw(); }}>.*</button><button type="button" class="f-all" aria-label=${t('palette.placeholder')} title="${t('palette.placeholder')} (Ctrl+Shift+F)" @click=${openPalette}>${plain() ? '...' : icon('tune')}</button></label>` : html`<span class="f-gap"></span>`}
    <span class="busy" aria-live="polite"></span>
    ${vaultOpen() && !cover() && !plain() ? openMark() : inside() && !cover() && !plain() ? html`<span class="f-locked">${icon('lock')}<span>${tp('Locked with your key', '用你條鎖匙鎖住')}</span></span>` : nothing}
    ${inside() && !cover() ? html`<a class="bell f-duck" style="-webkit-app-region: no-drag" href="#/confusion" aria-label=${t('confusion.title')} title=${t('confusion.title')}>🐤</a>` : nothing}
    ${accessButton()}
    <a class="bell" style="-webkit-app-region: no-drag" href="#/notifications" aria-label="${t('nav.notifications')}, ${tf('notices.unreadCount', { count: unread })}" title=${t('nav.notifications')}>${plain() ? html`${t('nav.notifications')} (${unread})` : html`${icon('notifications')}${unread ? html`<span class="nav-count" aria-hidden="true">${unread > 99 ? '99+' : unread}</span>` : nothing}`}</a>
    ${inside() && !cover() ? html`<a class="bell" style="-webkit-app-region: no-drag" href="#/settings" aria-label=${t('nav.settings')} title=${t('nav.settings')}>${plain() ? t('nav.settings') : icon('settings')}</a>${me().drives ? html`<button class="bell f-who" style="-webkit-app-region: no-drag" aria-haspopup="dialog" aria-label=${tp(`Account and drives. ${nameOf(openDrive())} is open`, `戶口同磁碟。而家開緊 ${nameOf(openDrive())}`)} title=${me().email ?? ''} @click=${openSwitcher}>${plain() ? tp('Drives', '磁碟') : html`<span class="f-face">${(me().email ?? '?')[0].toUpperCase()}</span>${me().drives!.length > 1 ? emblem(openDrive()!, 22, true) : nothing}`}</button>` : html`<a class="bell f-who" style="-webkit-app-region: no-drag" href="#/account" aria-label="${t('nav.account')}: ${me().email}" title=${me().email ?? ''}>${plain() ? t('nav.account') : html`<span class="f-face">${(me().email ?? '?')[0].toUpperCase()}</span>`}</a>`}` : nothing}
    ${desktop ? html`<span class="window-controls" style="-webkit-app-region: no-drag">
      <button aria-label=${t('window.minimise')} @click=${() => desktop.minimize()}>${icon('remove')}</button>
      <button aria-label=${t('window.maximise')} @click=${() => desktop.maximize()}>${icon('crop_square')}</button>
      <button aria-label=${t('action.close')} class="close" @click=${() => desktop.close()}>${icon('close')}</button></span>` : nothing}
  </header>`;
}

/** The menus of the plain look, as every classic desktop program has them. */
function menuBar(): TemplateResult {
  const to = (id: string, hash = id) => ({ label: t(byId(id).key), run: () => { location.hash = `#/${hash}`; } }), key = () => tabKey(current);
  const menus: [string, MenuItem[]][] = [
    [tp('File', '檔案'), [{ label: tp('New folder', '新資料夾'), run: () => void newFolder(hereFolder()) }, { label: tp('New text file', '新文字檔'), run: () => void newText(hereFolder()) }, { label: tp('New document', '新文件'), run: () => void newDocument(hereFolder()) }, { label: tp('New sheet', '新試算表'), run: () => void newSheet(hereFolder()) }, { label: tp('New slides', '新簡報'), run: () => void newSlides(hereFolder()) }, { label: tp('Add files', '加檔案'), run: () => choose(hereFolder(), 'files') }, { label: tp('Add a folder', '加成個資料夾'), run: () => choose(hereFolder(), 'folder') }, to('places'), { label: t('tabs.new'), run: openCatalog }, { label: t('tabs.close'), shortcut: shortcut('closeTab'), run: () => closeTab(key()) }, { label: tp('Open the closed tab again', '開返啱啱閂咗嗰個分頁'), shortcut: shortcut('reopenTab'), run: reopenTab }, ...(desktop ? [{ label: tp('Exit', '離開'), run: () => desktop!.close() }] : [])]],
    [tp('Edit', '編輯'), [{ label: tp('Find anything', '搵嘢'), shortcut: shortcut('palette'), run: openPalette }, { label: t('dock.find'), run: openTabSearch }, to('history'), to('settings')]],
    [tp('View', '檢視'), [{ label: t('command.reload'), shortcut: 'F5', run: () => location.reload() }, { label: t('dock.layouts'), run: openLayouts }, { label: t('dock.reset'), run: resetLayout }, { label: t('a11y.button'), run: openAccess }, { label: tp('Light', '光'), run: () => settings.set({ theme: 'light' }) }, { label: tp('Dark', '暗'), run: () => settings.set({ theme: 'dark' }) }, { label: tp('Go back to the modern look', '用返現代外觀'), run: () => settings.set({ look: 'modern' }) }]],
    [tp('Go', '去'), PAGES.map((p) => to(p.id))],
    [tp('Tools', '工具'), [to('tools'), ...TOOLS.map((x) => ({ label: t(x.titleKey), run: () => { location.hash = `#/tools/${x.id}`; } })), to('draw'), to('authenticator')]],
    [tp('Help', '幫手'), [to('help'), to('questions'), to('confusion'), to('problems'), to('changelog'), to('updates')]],
  ];
  return html`<nav class="menu-bar" aria-label=${tp('Menus', '選單')}>${menus.map(([name, items]) => html`<button aria-haspopup="menu" @click=${(e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, items); }}>${name}</button>`)}${vaultOpen() ? openMark() : nothing}</nav>`;
}

/** The workspace actions, at the end of the tab row. A narrow window keeps two and folds the rest. */
function dockTools(): TemplateResult {
  const narrow = !!narrowQuery?.matches;
  const extra = () => [{ label: t('dock.find'), run: openTabSearch }, { label: t('dock.layouts'), run: openLayouts }, { label: t('dock.reset'), run: resetLayout }];
  const menu = (e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom, [...(narrow ? extra() : []), ...dockMenu(tabKey(current))]); };
  const tool = (label: string, name: string, run: (e: Event) => void, popup: 'dialog' | 'menu' | 'false' = 'dialog') => html`<button class="tab-new" title=${label} aria-label=${label} aria-haspopup=${popup} @click=${run}>${plain() ? label : icon(name)}</button>`;
  return html`<div class="dock-bar">${narrow ? nothing : html`${tool(t('dock.find'), 'manage_search', openTabSearch)}${tool(t('dock.layouts'), 'dashboard', openLayouts)}${tool(t('dock.reset'), 'restart_alt', resetLayout, 'false')}`}${tool(t('tabs.actions'), 'more_vert', menu, 'menu')}${tool(t('tabs.new'), 'add', openCatalog)}</div>`;
}

/** Each page has its own arrangement of the lights behind the glass, always the same one. */
const placeOf = (name: string) => [...name].reduce((n, c) => (n * 7 + c.charCodeAt(0)) % 101, 3) % 4;

/** The one button for anything new: it opens where the finger already is. */
function newButton(more = ''): TemplateResult {
  const items = (): MenuItem[] => { const at = hereFolder(); return [
    { label: tp('New folder', '新資料夾'), icon: 'create_new_folder', shortcut: 'Shift+F', run: () => void newFolder(at) }, { label: tp('Add files', '加檔案'), icon: 'upload_file', shortcut: 'Shift+U', run: () => choose(at, 'files') }, ...(matchMedia('(pointer: coarse)').matches ? [{ label: tp('Take a photo', '影張相'), icon: 'photo_camera', run: () => choose(at, 'photo') }] : []), { label: tp('Add a folder', '加成個資料夾'), icon: 'drive_folder_upload', shortcut: 'Shift+I', run: () => choose(at, 'folder') },
    { label: tp('New text file', '新文字檔'), icon: 'note_add', shortcut: 'Shift+T', run: () => void newText(at) }, { label: tp('New document', '新文件'), icon: 'description', run: () => void newDocument(at) }, { label: tp('New sheet', '新試算表'), icon: 'table', run: () => void newSheet(at) }, { label: tp('New slides', '新簡報'), icon: 'slideshow', run: () => void newSlides(at) }, { label: tp('Connect a storage place', '接駁儲存地方'), icon: 'cloud', run: () => { location.hash = '#/places'; } }, { label: tp('Open a tool', '開個工具'), icon: 'handyman', run: () => { location.hash = '#/tools'; } },
  ]; };
  const label = tp('New', '新增');
  return html`<button class="fab${more}" aria-label=${label} title=${label} aria-haspopup="menu" @click=${(e: Event) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); contextMenu(r.left, r.bottom + 6, items(), 'starts'); }}>${icon('add')}<span>${label}</span></button>`;
}

let drawnAt = '';

export function draw(): void {
  // Rows glide only while the same address is redrawn; a new screen has its own movement.
  if (drawnAt === location.hash) moving(root, drawNow);
  else { drawnAt = location.hash; drawNow(); glideMarks(root); }
}

function drawNow(): void {
  const s = settings.effective();
  const phone = skin(), narrow = !!phone || !!narrowQuery?.matches;
  document.documentElement.dataset.page = current.name;
  // Written only when it is another one: the browser works out every style of the page again, also for the same language.
  const speaks = s.language === 'yue' && !s.schoolMode ? 'zh-HK' : 'en'; if (document.documentElement.lang !== speaks) document.documentElement.lang = speaks;
  const over = ready() ? cover() : onPhone() ? startPage(Date.now(), startupPhase() === 'failed') : startup(); document.documentElement.toggleAttribute('data-gate', !!over);
  if (over) { render(html`<div class="app f-covered">${titleBar()}<main id="content" tabindex="-1">${over}</main></div>`, root); drawBusyOnly(); phone?.drawn(current, true); return; }
  render(html`<div class="app ${s.adhd.focus ? 'focus-mode' : ''}">
    ${plain() ? nothing : html`<div class="sky at-${placeOf(current.name)}" aria-hidden="true"><i></i><i></i><i></i><i></i></div>`}
    <a class="skip-link" href="#content" @click=${(e: Event) => { e.preventDefault(); document.getElementById('content')?.focus(); }}>${t('shell.skip')}</a>
    ${phone ? nothing : titleBar()}${plain() && !phone ? menuBar() : nothing}
    <div class="body">
      ${narrow ? nothing : rail()}
      <div class="main">
        ${updateBanner()}
        ${aidStrip(draw)}
        <main id="content" class="dock-main" tabindex="-1"><div class="dock-host"></div></main>
      </div>
      ${narrow && !phone ? html`<div class="foot"><div class="work-host"></div>${bottomBar()}</div>${['home', 'files', 'folder', 'photos', 'recent', 'starred', 'search', ...(vaultOpen() ? ['vault'] : [])].includes(current.name) ? newButton(' f-float') : nothing}` : nothing}
    </div>
    ${narrow ? nothing : html`<div class="work-host"></div>`}
  </div>`, root);
  drawBusyOnly();
  drawWork();
  syncDock(root.querySelector('.dock-host') as HTMLElement, viewFor, narrow, dockTools);
  phone?.drawn(current, false);
  queueMicrotask(() => drafts.sync(root));
}

/** Draws the bar of running work alone; the shell template leaves its place empty. */
function drawWork(): void {
  if (skin()) { skin()!.work(); return; }
  const el = root.querySelector<HTMLElement>('.work-host'), narrow = !!narrowQuery?.matches;
  if (el) render(html`${workBar(narrow)}${narrow ? nothing : statusLine()}`, el);
}

function arrive(): void {
  current = parse();
  ensureTab(tabKey(current));
}

export function startShell(el: HTMLElement): void {
  root = el;
  useAppMotion();
  setRerender(draw);
  addEventListener('records-redraw', draw);
  trackSettings();
  onWork(drawWork);
  startTidy();
  startUpdates();
  startProblemLog();
  drafts.start(root);
  feedFromJobs();
  notifications.subscribe(draw);
  jobs.subscribe(() => { if (current.name === 'confusion' || current.name === 'home') draw(); else drawBusyOnly(); });
  history.subscribe(() => { if (current.name === 'history') draw(); });
  settings.subscribe(() => draw());
  narrowQuery?.addEventListener('change', draw);
  watchPresses();
  // Not a change of page: what is on screen stays, with its focus.
  onRename((from, to) => { renameScreen(tabHref(from), tabHref(to)); current = parse(); drawnAt = location.hash; });
  addEventListener('hashchange', () => {
    const left = current.raw;
    const from = drawnAt || `#/${left}`;
    // Another panel that was on screen already, and not another page in the same one.
    const beside = frontPage();
    // A phone that draws the frame moves from page to page itself.
    if (skin()) { arrive(); draw(); if (!authenticatorOnScreen()) stopCamera(); settle(left, 'other', from, beside); return; }
    changeScreen(from, location.hash || '#/home', {
      page: frontPage,
      tabs: { from: tabKey(current), to: tabKey(parse()), order: settings.get().openTabs },
      render: (way) => {
        arrive();
        draw();
        if (!authenticatorOnScreen()) stopCamera();
        settle(left, way, from, beside);
      },
    });
  });
  function settle(left: string, way: 'back' | 'other', from: string, beside?: HTMLElement): void {
    // Nothing to say while the page with the unsent text is still on screen in another panel.
    const onScreen = [...root.querySelectorAll<HTMLElement>('.dock-page')].some((p) => p.dataset.route === left);
    if (left !== current.raw && !onScreen && drafts.has(`${left}::`)) toast(t('draft.kept'));
    // Who has the keyboard now is one rule, in focus-owner.ts.
    const keeps = keepsFocus(beside === frontPage() ? beside : undefined);
    if (keeps === 'place') return;
    // Going back puts the page where it was left, with the keyboard on the row that was opened.
    const opened = way === 'back' ? [...(frontPage()?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])].find((a) => a.getAttribute('href') === from) : undefined;
    if (!keeps) (opened ?? document.getElementById('content'))?.focus({ preventScroll: true });
    if (way === 'back') frontPage()?.scrollTo?.(0, scrollFor(location.hash));
    else scrollTop();
  }
  addEventListener('vocabulary-changed', () => draw());
  addEventListener('keydown', (e) => {
    const run = { palette: openPalette, access: openAccess, closeTab: () => closeTab(tabKey(current)), reopenTab }[pressed(e) ?? ''];
    if (run) { e.preventDefault(); run(); }
    // Not with Alt: AltGr arrives as Ctrl+Alt and types characters on many keyboards.
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e' && !e.defaultPrevented) { e.preventDefault(); void openInEditor(''); }
  });
  const everywhere = (): MenuItem[] => [
    { label: t('palette.placeholder'), shortcut: shortcut('palette'), run: openPalette },
    { label: t('tabs.new'), run: openCatalog },
    { label: t('tabs.close'), shortcut: shortcut('closeTab'), run: () => closeTab(tabKey(current)) },
    { label: t('action.openEveryTab'), run: openEveryTab },
    { label: t('command.reload'), shortcut: 'F5', run: () => location.reload() },
    { label: t('nav.settings'), run: () => (location.hash = '#/settings') },
  ];
  addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement;
    // A text field gets its menu from the desktop side, which knows what can be pasted and how a word is spelled.
    // The search field of an open dropdown stands behind a shadow root, so the innermost element is asked.
    const inner = e.composedPath()[0] as HTMLElement | undefined;
    if (target.closest('input, textarea, md-outlined-text-field') || target.isContentEditable || inner?.matches?.('input, textarea')) return;
    e.preventDefault();
    const tab = target.closest<HTMLElement>('.dv-tab')?.querySelector<HTMLElement>('.mr-tab[data-key]') ?? target.closest<HTMLElement>('.mr-tab[data-key]');
    const box = target.getBoundingClientRect();
    // The keyboard menu key reports no pointer position, so open beside the focused element.
    const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [box.left, box.bottom];
    if (tab) { contextMenu(x, y, dockMenu(tab.dataset.key!)); return; }
    const link = target.closest('a') as HTMLAnchorElement | null;
    const sel = getSelection()?.toString();
    const picture = target.closest('img');
    const setting = target.closest<HTMLElement>('.setting-item')?.id.replace('setting-', '');
    contextMenu(x, y, [
      ...(setting ? [{ label: t('menu.settingLink'), run: () => copy(`${location.href.split('#')[0]}#/settings/${ITEMS.find((i) => i.id === setting)?.section}/${setting}`, 'Link') }] : []),
      ...(sel ? [{ label: t('menu.copySelection'), shortcut: 'Ctrl+C', run: () => copy(sel, 'Selection') }] : []),
      ...(link ? [{ label: t('action.open'), run: () => link.click() }, { label: t('menu.copyLink'), run: () => copy(link.href, 'Link') }] : []),
      ...(picture?.naturalWidth ? [{ label: t('draw.onThis'), run: () => void import('./views/draw').then((m) => m.drawOn(picture)) }] : []),
      ...elementMenu(target),
      ...everywhere(),
    ]);
  });
  installEditMenu(everywhere);
  arrive();
  installPersonal(draw);
  draw();
}

/** The docked panel showing the address in the bar. */
function frontPage(hash = location.hash): HTMLElement | undefined {
  const at = hash.replace(/^#\/?/, '') || 'home';
  return [...root.querySelectorAll<HTMLElement>('.dock-page')].find((p) => p.dataset.route === at);
}

/** The only place that draws into .busy; the shell template leaves it empty so two renders never share it. */
function drawBusyOnly(): void {
  const el = root.querySelector('.busy');
  if (el) render(busyText(), el as HTMLElement);
}

export { sound, toast };
