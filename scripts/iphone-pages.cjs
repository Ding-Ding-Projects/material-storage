// Opens the pages the way the iPhone app does, in a window as large as an iPhone, with a stand-in for its Swift part. It
// makes an account on this computer only, adds a few files, goes to every page, and says what the phone was told to draw.
//   npx electron scripts/iphone-pages.cjs <address of the pages> <folder for the pictures> [page ...]
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
const [url, out, ...only] = process.argv.slice(process.argv.findIndex((a) => a.endsWith('iphone-pages.cjs')) + 1);
const symbols = JSON.parse(fs.readFileSync(path.join(__dirname, '../phone/ios/Look/Sources/Look/Resources/symbols.json'), 'utf8'));
if (!process.env.MOTION) app.commandLine.appendSwitch('force-prefers-reduced-motion'); app.commandLine.appendSwitch('touch-events', 'enabled');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'iphone-pages-')));
const STAND_IN = `globalThis.told = []; globalThis.did = () => {}; globalThis.Capacitor = { getPlatform: () => 'ios', isNativePlatform: () => false, PluginHeaders: [{ name: 'Look' }], addListener: (p, e, f) => { if (p === 'Look') globalThis.did = (what, o = {}) => f({ ...o, what }); }, nativePromise: async (p, w, o) => { if (p === 'Look') told.push(o.json ? { ...o, json: undefined, it: JSON.parse(o.json) } : o); return {}; } };`;
const PAGES = ['home', 'files', 'photos', 'shared', 'more', 'recent', 'starred', 'bin', 'search', 'places', 'downloads', 'vpn', 'host', 'account', 'activity', 'notifications', 'tools', 'resets', 'draw', 'extensions', 'appearance', 'locks', 'tickets', 'authenticator', 'confusion', 'history', 'changelog', 'updates', 'questions', 'problems', 'data', 'help', 'settings', 'settings/appearance', 'settings/connection', 'tools/colour'];
app.whenReady().then(async () => {
  let bad = 0; const wrong = (s) => { bad++; console.log(`WRONG ${s}`); };
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'stand-in.js'), STAND_IN);
  const w = new BrowserWindow({ width: 390, height: 844, useContentSize: true, show: true, frame: false, webPreferences: { preload: path.resolve(out, 'stand-in.js'), contextIsolation: false, nodeIntegration: false, sandbox: false } });
  w.webContents.on('console-message', (e) => { if (process.env.ALL || /error|Uncaught/i.test(e.level + e.message) && !/favicon|Autofill/.test(e.message)) console.log('  page says:', e.message.slice(0, 300)); });
  const js = (s) => w.webContents.executeJavaScript(`(async () => { ${s} })()`, true), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, s, ms = 40000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await js(`return !!(${s})`).catch(() => false)) return; throw new Error(`${what} did not come. ${await js(`return JSON.stringify(told.map((t) => [t.what, t.on ?? t.route]))`).catch((e) => e)}`); };
  const shot = async (name) => fs.writeFileSync(path.join(out, `${name.replace(/\W+/g, '-')}.png`), (await w.webContents.capturePage()).toPNG());
  await w.loadURL(url); await until('The sign-in page', `document.querySelector('.f-once') && document.body.innerText.length > 100`); await shot('0-sign-in');
  if (!await js(`return told.some((t) => t.what === 'gate' && t.on)`)) wrong('the phone was not told of the sign-in page');
  // The address has to be that of the development server (npx vite in ui/): its parts can be asked by name.
  await js(`const { settings } = await import('/src/settings.ts'), { call } = await import('/src/files/client.ts'); settings.set({ onboarded: true }); await call('create', { email: 'check@example.org', password: 'a throwaway pass 5', host: { kind: 'device' } });`);
  await until('The files', `told.some((t) => t.what === 'gate' && t.on === false)`, 15000).catch(async (e) => { await shot('1-stuck'); throw new Error(`${e.message} ${await js(`return document.body.innerText.slice(0, 400) + JSON.stringify((await import('/src/files/state.ts')).me()).slice(0, 500)`)}`); });
  await js(`location.hash = '#/files'`); await wait(600);
  await js(`const { bringFiles, newFolder } = await import('/src/files/actions.ts'), { act } = await import('/src/files/state.ts'); await act('folder', { parent: 'root', name: 'Holidays' }); const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#f6b38a'; g.fillRect(0, 0, 800, 600); g.fillStyle = '#5a4b7d'; g.fillRect(0, 300, 800, 300); const b = await new Promise((r) => c.toBlob(r, 'image/jpeg')); await bringFiles('root', [['Lake at dawn.jpg', b], ['City at night.jpg', b], ['Packing list.md', 'socks'], ['Budget 2027.xlsx', 'x'], ['Lease, signed.pdf', '%PDF-1.4']].map(([n, x]) => new File([x], n, { lastModified: Date.now() - 86400000 * Math.random() * 40 })));`);
  await until('The files', `told.some((t) => t.what === 'screen' && t.it.id === 'files' && t.it.sections.some((s) => s.items.some((x) => x.title === 'Lake at dawn.jpg')))`, 30000).catch((e) => wrong(e.message));
  const list = only.length ? only : PAGES;
  for (const p of list) {
    await js(`told.length = 0; location.hash = '#/${p}'`); await wait(650);
    const t = await js(`return told`), at = t.filter((x) => x.what === 'at').at(-1), s = t.filter((x) => x.what === 'screen').at(-1)?.it;
    const later = t.filter((x) => x.what === 'title').at(-1); if (at && later?.title) at.title = later.title; console.log(`${p}: ${at ? `${at.native ? 'native' : 'page'} "${at.title}"` : 'no change'}${at?.native && s ? `, ${s.sections.map((x) => `${x.style}:${x.items.length}`).join(' ')}` : ''}`);
    if (at && !at.title) wrong(`${p} has no title`); if (at && !at.native) await shot(p);
  }
  const all = await js(`const seen = new Set(); const walk = (o) => { if (!o || typeof o !== 'object') return; for (const k of ['icon', 'groupIcon']) if (typeof o[k] === 'string' && /^[a-z0-9_]+$/.test(o[k])) seen.add(o[k]); if (typeof o.after === 'string') seen.add(o.after); for (const v of Object.values(o)) walk(v); }; walk(told); return [...seen]`);
  for (const i of all) if (!symbols[i] && !['more', 'next', 'on', 'off', 'check'].includes(i)) wrong(`there is no symbol ${i}`);
  // The menus and sheets, and what a press does.
  const say = (what, o) => js(`told.length = 0; did('${what}', ${JSON.stringify(o)});`), last = async (what) => (await js(`return told.filter((t) => t.what === '${what}').at(-1)`));
  await js(`location.hash = '#/files'`); await wait(500); const first = await js(`told.length = 0; did('again all'); await new Promise((r) => setTimeout(r, 300)); return told.filter((t) => t.what === 'screen').at(-1)?.it.sections.flatMap((s) => s.items).find((x) => x.title === 'Lake at dawn.jpg')`);
  if (first) {
    await say('hold', { screen: 'files', section: 'files', id: first.id }); await wait(200); const m = await last('menu'); console.log(`hold: ${m?.it.items.length} choices, ${new Set(m?.it.items.map((i) => i.group)).size} groups`); if (!m?.it.search?.hint) wrong('the menu has no search bar');
    await say('press', { screen: 'files', section: 'files', id: first.id, act: 'more' }); await wait(200); const sh = await last('sheet'); console.log(`three dots: ${sh?.it.sections.map((x) => `${x.style}:${x.items.length}`).join(' ')}`); if (!sh?.it.search?.hint) wrong('the sheet has no search bar');
    await say('press', { screen: 'files', section: 'files', id: first.id, act: '' }); await wait(600); const v = await last('viewer'); console.log(`press: ${v ? `${v.it.sections[0].items.length} pictures` : 'no viewer'}`); if (!v) wrong('a picture did not open');
    await say('viewer', { id: '', act: 'closed' }); await say('swipe', { screen: 'files', section: 'files', id: first.id, act: 'star' }); await wait(500); const st = (await js(`return told.filter((t) => t.what === 'screen' && t.it.id === 'files').at(-1)?.it.sections.flatMap((s) => s.items).find((x) => x.id === '${first.id}')`)); if (!st?.star) wrong('the swipe did not star the file');
    await say('press', { screen: 'files', section: '@tools', id: 'select', act: '' }); await wait(200); await say('picked', { screen: 'files', ids: [first.id] }); await wait(300); const pk = await js(`return told.filter((t) => t.what === 'screen').at(-1)?.it.picking`); console.log(`picking: ${pk?.title}, ${pk?.bar.map((b) => b.title).join(' ')}`); if (pk?.bar.length !== 5) wrong('picking has no bar');
    await say('press', { screen: 'files', section: '@tools', id: '@done', act: '' }); await say('press', { screen: 'files', section: '@bar', id: '@add', act: '' }); await wait(300); const ad = await last('sheet'); console.log(`add: ${ad?.it.sections.map((x) => `${x.style}:${x.items.map((i) => i.title).join(' / ')}`).join(' | ')}`);
    await say('press', { screen: 'files', section: 'files', id: first.id, act: 'more' }); await wait(200);
    await say('swipe', { screen: 'files', section: 'files', id: first.id, act: 'share' }); await wait(700); if (!await js(`return told.some((t) => t.what === 'over' && t.on)`)) wrong('the phone was not told of a dialog'); await shot('2-share');
  }
  if (first) {
    await js(`document.querySelectorAll('.scrim .sheet-close').forEach((b) => b.click()); location.hash = '#/files'`); await wait(400); await js(`const a = await import('/src/files/actions.ts'), p = await import('/src/files/pick.ts'); told.length = 0; a.details(true, p.around().find((x) => x.id === '${first.id}'))`); await wait(600); const ab = await last('sheet');
    console.log(`details: ${ab?.it.id} ${ab?.it.sections.map((x) => `${x.style}:${x.items.map((i) => i.title).join(' / ')}`).join(' | ')}`); if (ab?.it.id !== 'about' || !ab.it.search?.hint) wrong('the details are no sheet of the phone');
  }
  // A press in a sheet is told after the sheet has closed.
  await say('press', { screen: 'home', section: '@tools', id: 'me', act: '' }); await js(`location.hash = '#/home'`); await wait(400); await say('press', { screen: 'home', section: '@tools', id: 'me', act: '' }); await wait(200); await say('sheetShut', { id: 'person' }); await say('press', { screen: 'person', section: 'quick', id: 'settings', act: '' }); await wait(500); if ((await last('at'))?.route !== 'settings') wrong('Settings in the sheet of the person led nowhere');
  // The phone went back by itself, and something is drawn before the address has followed.
  await js(`told.length = 0; did('went', { route: 'home' }); const { redraw } = await import('/src/load.ts'); redraw()`); await wait(500); if (await js(`return told.some((t) => t.what === 'at')`)) wrong('the phone was led back to the page it had left');
  await js(`document.querySelectorAll('.scrim .sheet-close, .f-viewer button').forEach((b) => b.click()); location.hash = '#/home'`); await wait(700);
  const one = await js(`did('again all'); await new Promise((r) => setTimeout(r, 300)); return told.filter((t) => t.what === 'screen' && t.it.id === 'home').at(-1)?.it.sections.find((s) => s.id === 'files')?.items[0]?.id`);
  await say('hold', { screen: 'home', section: 'files', id: one }); await say('pickFrom', { screen: 'home' }); await wait(200); await say('picked', { screen: 'home', ids: [one] }); await wait(400); const hp = await js(`return told.filter((t) => t.what === 'screen').at(-1)?.it.picking`); console.log(`picking on Home: ${hp?.title}`); if (!hp) wrong('holding and moving on picks nothing on Home'); await say('press', { screen: 'home', section: '@tools', id: '@done', act: '' });
  // A tab that was never open: the page has to say where it is, or the phone stays where it was.
  for (const tab of ['photos', 'more', 'shared']) { await say('tab', { tab }); await wait(500); const w = await last('at'); if (w?.route !== tab) wrong(`pressing the tab ${tab} led to ${w?.route}`); }
  console.log(bad ? `${bad} wrong` : 'All as it should be.'); app.exit(bad ? 1 : 0);
}).catch((e) => { console.log('WRONG', e.stack); app.exit(1); });
