// The installer builder: choose the folder with a program in it, look at what goes in, then build
// it in one or more kinds: a small setup exe, Inno Setup, NSIS, MSI, Squirrel or a portable zip.
// A project can also start from an installer that exists already.
import { TemplateResult, nothing } from 'lit';
import { html } from '../../words';
import { tp } from '../../i18n';
import { btn, icon, iconBtn, select, textField, toggle } from '../../c';
import { toast } from '../../ui';
import { code } from '../../kit/code';
import { load, redraw, refresh } from '../../load';
import { pathField } from '../../pathfield';
import { note, panel, seg } from './parts';
import { runnerPack } from './runner-pack';

interface Plan { folder: string; count: number; bytes: number; programs: string[]; left: { name: string }[]; leftCount: number }
type Act = <T>(what: string, request: object, done: (value: T) => string) => Promise<void>;

type Kind = 'exe' | 'inno' | 'nsis' | 'msi' | 'squirrel' | 'msix' | 'zip';
interface FileType { ext: string; name: string }
interface Value { key: string; name: string; data: string; number: boolean }
interface Variable { name: string; data: string }
interface Service { name: string; title: string; program: string; args: string; auto: boolean }
interface Step { program: string; args: string; leaving: boolean }
interface Pages { welcome: boolean; folder: boolean; finish: boolean }
interface Certificate { id: string; name: string; until: string }
interface Opened { folder: string; name: string; version: string; publisher: string; main?: string; path?: boolean; types?: FileType[]; vars?: Variable[]; services?: Service[]; everyone?: boolean; missed: string[] }
const KINDS: [Kind, string, [string, string]][] = [
  ['exe', 'Setup.exe', ['Small and quick, made with what Windows has', '細同快，用 Windows 自己有嘅嘢整']],
  ['inno', 'Inno Setup', ['An exe with pages, packed small', '有版面嘅 exe，壓得好細']],
  ['nsis', 'NSIS', ['An exe with pages, starts fast', '有版面嘅 exe，開得快']],
  ['msi', 'MSI', ['What companies roll out to many computers', '公司派去好多部電腦嗰種']],
  ['squirrel', 'Squirrel', ['Installs with no questions, and can update itself', '唔使問就裝好，仲可以自己更新']],
  ['msix', 'MSIX', ['For the Microsoft Store, or signed for your own computers', '俾 Microsoft Store，或者簽名俾自己啲電腦用']],
  ['zip', 'Portable zip', ['Nothing to install, unpack and run', '唔使裝，解開就用']]];
// The project stays on this computer, so it is there the next time.
const KEY = 'material-storage.installer.v1', blank = { folder: '', name: '', version: '1.0.0', publisher: '', main: '', licence: '', kinds: ['exe'] as Kind[], everyone: false, desktop: false, open: true, path: false, types: [] as FileType[], values: [] as Value[], vars: [] as Variable[], services: [] as Service[], steps: [] as Step[], needs: [] as string[], storeName: '', storePublisher: '', pages: { welcome: false, folder: true, finish: true } as Pages, sign: '', stamp: true, at: 'here' as 'here' | 'github' };
const form: typeof blank = (() => { try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...blank }; } })();
const change = (o: Partial<typeof blank>) => { Object.assign(form, o); try { localStorage.setItem(KEY, JSON.stringify(form)); } catch { /* kept for this visit */ } redraw(); };
const set = (key: 'folder' | 'name' | 'version' | 'publisher' | 'main' | 'licence') => (v: string) => change({ [key]: v });
let script: { name: string; text: string } | undefined;
let shown = '', from = '';
const MISSED: Record<string, [string, string]> = { environment: ['its environment variables', '環境變數'], registry: ['its registry values', '登錄值'], service: ['its Windows services', 'Windows 服務'], action: ['programs it runs while installing', '安裝途中會行嘅程式'], settings: ['its shortcuts, registry values and other steps', '捷徑、登錄值同其他步驟'] };

/** The search path, kinds of file and registry values, for the kinds whose compilers can do them. */
function extras(programs: string[], all: boolean): TemplateResult {
  const at = <T>(list: T[], i: number, o: Partial<T>) => list.map((x, n) => (n === i ? { ...x, ...o } : x)), without = <T>(list: T[], i: number) => list.filter((_, n) => n !== i), listed = programs.map((n): [string, string] => [n, n]);
  const type = (i: number, o: Partial<FileType>) => change({ types: form.types.map((t, n) => (n === i ? { ...t, ...o } : t)) }), value = (i: number, o: Partial<Value>) => change({ values: form.values.map((v, n) => (n === i ? { ...v, ...o } : v)) });
  return html`<h3>${tp('What else it does', '仲會做啲咩')}</h3>
    ${toggle(tp('Make the program findable in a terminal', '喺終端機打名就開到'), form.path, (v) => change({ path: v }), tp('Adds its folder to the search path (PATH), and takes out just that when it is removed.', '將佢個資料夾加入搜尋路徑（PATH），移除嗰陣淨係攞返走呢一項。'))}
    ${form.types.map((t, i) => html`<div class="t-options">${textField(tp('Files ending in', '結尾係'), t.ext, (v) => type(i, { ext: v }), { placeholder: '.hf' })}${textField(tp('What they are', '係咩檔案'), t.name, (v) => type(i, { name: v }))}
      ${iconBtn('delete', tp(`Take out ${t.ext || 'this kind of file'}`, `拎走 ${t.ext || '呢種檔案'}`), () => change({ types: form.types.filter((_, n) => n !== i) }))}</div>`)}
    ${!all ? nothing : html`${form.values.map((v, i) => html`<div class="t-options">${textField(tp('Place in the registry', '登錄檔位置'), v.key, (x) => value(i, { key: x }), { placeholder: 'Software\\My App' })}${textField(tp('Name of the value', '值嘅名'), v.name, (x) => value(i, { name: x }))}${textField(v.number ? tp('Number', '數字') : tp('Text', '文字'), v.data, (x) => value(i, { data: x }))}
      <div class="row">${toggle(tp('It is a number', '係數字'), v.number, (x) => value(i, { number: x }))}
      ${iconBtn('delete', tp(`Take out ${v.name || 'this value'}`, `拎走 ${v.name || '呢個值'}`), () => change({ values: form.values.filter((_, n) => n !== i) }))}</div></div>`)}
    ${form.vars.map((v, i) => html`<div class="t-options">${textField(tp('Variable', '變數'), v.name, (x) => change({ vars: at(form.vars, i, { name: x }) }), { placeholder: 'MY_APP_HOME' })}${textField(tp('Its text', '內容'), v.data, (x) => change({ vars: at(form.vars, i, { data: x }) }))}
      ${iconBtn('delete', tp(`Take out ${v.name || 'this variable'}`, `拎走 ${v.name || '呢個變數'}`), () => change({ vars: without(form.vars, i) }))}</div>`)}
    ${form.services.map((v, i) => html`<div class="t-options">${textField(tp('Service', '服務'), v.name, (x) => change({ services: at(form.services, i, { name: x }) }), { placeholder: 'my-app-service' })}${textField(tp('Its title in Windows', '喺 Windows 見到嘅標題'), v.title, (x) => change({ services: at(form.services, i, { title: x }) }))}${select(tp('Program', '程式'), v.program, listed, (x) => change({ services: at(form.services, i, { program: x }) }))}${textField(tp('What it is told (optional)', '叫佢做乜（可以唔填）'), v.args, (x) => change({ services: at(form.services, i, { args: x }) }))}
      <div class="row">${toggle(tp('Starts with Windows', '開機就行'), v.auto, (x) => change({ services: at(form.services, i, { auto: x }) }))}${iconBtn('delete', tp(`Take out ${v.name || 'this service'}`, `拎走 ${v.name || '呢個服務'}`), () => change({ services: without(form.services, i) }))}</div></div>`)}
    ${form.steps.map((v, i) => html`<div class="t-options">${select(tp('When', '幾時'), v.leaving ? 'out' : 'in', [['in', tp('After installing', '裝完之後')], ['out', tp('Before removing', '移除之前')]], (x) => change({ steps: at(form.steps, i, { leaving: x === 'out' }) }))}${select(tp('Runs', '行'), v.program, listed, (x) => change({ steps: at(form.steps, i, { program: x }) }))}${textField(tp('What it is told (optional)', '叫佢做乜（可以唔填）'), v.args, (x) => change({ steps: at(form.steps, i, { args: x }) }))}
      <div class="row">${i ? iconBtn('arrow_upward', tp('Earlier', '早啲'), () => { const l = [...form.steps]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; change({ steps: l }); }) : nothing}${iconBtn('delete', tp(`Take out step ${i + 1}`, `拎走第 ${i + 1} 步`), () => change({ steps: without(form.steps, i) }))}</div></div>`)}
    ${form.steps.length ? html`<p class="muted">${tp('Steps run one after another with nobody asked. One that goes wrong does not stop the install.', '啲步驟會一個跟一個行，唔會問人。有一步出錯，安裝都會繼續。')}</p>` : nothing}
    ${form.services.length && !form.everyone ? note('warn', tp('A service runs for the whole computer, so turn on "For everyone on the computer".', '服務係成部電腦用嘅，所以要開「俾部電腦所有人用」。')) : nothing}
    ${form.services.length ? html`<p class="muted">${tp('The program has to be made as a Windows service. An ordinary program is ended by Windows after half a minute.', '個程式本身要係 Windows 服務。普通程式行咗半分鐘就會俾 Windows 停咗。')}</p>` : nothing}`}
    <div class="row wrap">${btn(tp('Add a kind of file it opens', '加一種佢開到嘅檔案'), () => change({ types: [...form.types, { ext: '', name: '' }] }), { kind: 'tonal', icon: 'add' })}
      ${!all ? nothing : html`${btn(tp('Add a registry value', '加一個登錄值'), () => change({ values: [...form.values, { key: `Software\\${form.name.trim() || 'My App'}`, name: '', data: '', number: false }] }), { kind: 'tonal', icon: 'add' })}
      ${btn(tp('Add a variable', '加一個變數'), () => change({ vars: [...form.vars, { name: '', data: '' }] }), { kind: 'tonal', icon: 'add' })}
      ${btn(tp('Add a step of your own', '加你自己嘅步驟'), () => change({ steps: [...form.steps, { program: programs[0], args: '', leaving: false }] }), { kind: 'tonal', icon: 'add' })}
      ${btn(tp('Add a Windows service', '加一個 Windows 服務'), () => change({ services: [...form.services, { name: '', title: '', program: programs[0], args: '', auto: true }] }), { kind: 'tonal', icon: 'add' })}`}</div>
    ${form.types.length ? html`<p class="muted">${tp('Windows offers the program for these files, and asks which one to use the first time. Whatever opens them now keeps working.', 'Windows 會將個程式列入選擇，第一次會問用邊個。而家開緊佢哋嗰個程式照用得。')}</p>` : nothing}`;
}
const NEEDS = [['windows11', 'Windows 11'], ['dotnet48', '.NET Framework 4.8'], ['vcredist', 'Visual C++ 2015-2022'], ['webview2', 'WebView2']] as const;
type Page = { id: string; icon: string; title: string; about: string; turn?: keyof Pages };
/** The pages of one kind in their order. An MSI has all of them or none, by whether it shows a licence. */
function pagesOf(kind: Kind): Page[] {
  const name = form.name.trim() || tp('the program', '個程式'), p = form.pages, whole = kind !== 'msi' || !!form.licence.trim();
  const all: (Page | false)[] = [
    whole && (kind === 'msi' ? { id: 'welcome', icon: 'waving_hand', title: tp('Welcome', '歡迎'), about: tp('What is going to be installed', '會裝啲乜') } : { id: 'welcome', icon: 'waving_hand', title: tp('Welcome', '歡迎'), about: tp('What is going to be installed', '會裝啲乜'), turn: 'welcome' }),
    whole && !!form.licence.trim() && { id: 'licence', icon: 'gavel', title: tp('Licence', '授權條款'), about: form.licence.trim().split(/[\\/]/).pop()! },
    whole && { id: 'folder', icon: 'folder', title: tp('Folder', '資料夾'), about: form.everyone ? `Program Files\\${name}` : `Programs\\${name}`, ...(kind === 'msi' ? {} : { turn: 'folder' as const }) },
    { id: 'installing', icon: 'downloading', title: tp('Installing', '安裝緊'), about: tp('A bar that fills', '一條進度條') },
    whole && { id: 'finish', icon: 'task_alt', title: tp('Finished', '完成'), about: form.open && kind !== 'msi' ? tp(`Offers to open ${name}`, `問開唔開 ${name}`) : tp('Says that it is done', '話你知搞掂'), ...(kind === 'msi' ? {} : { turn: 'finish' as const }) }];
  return all.filter((x): x is Page => !!x);
}
/** What someone sees while installing, drawn page by page. Press a page to leave it out or put it back. */
function pagesDrawn(named: (k: Kind) => string): TemplateResult {
  return html`<h3>${tp('What people see', '人哋會見到乜')}</h3><p class="muted">${tp('A drawing of the pages, not the installer itself. Press a page to leave it out or put it back.', '呢啲係版面嘅圖，唔係個安裝程式本身。撳一版就可以唔要佢，或者加返。')}</p>
    ${form.kinds.filter((k) => ['inno', 'nsis', 'msi'].includes(k)).map((k) => html`<div class="i-flow" role="group" aria-label=${tp(`Pages of ${named(k)}`, `${named(k)} 嘅版面`)}><strong>${named(k)}</strong><ol>${pagesOf(k).map((p) => { const off = !!p.turn && !form.pages[p.turn], inside = html`<span class="i-bar">${form.name.trim() || tp('Setup', '安裝')}</span>${icon(p.icon)}<strong>${p.title}</strong><small data-user-text>${off ? tp('Left out', '唔要') : p.about}</small>`;
      return html`<li>${p.turn ? html`<button class="i-page ${off ? 'off' : ''}" aria-pressed=${String(!off)} @click=${() => change({ pages: { ...form.pages, [p.turn!]: off } })}>${inside}</button>` : html`<div class="i-page">${inside}</div>`}</li>`; })}</ol></div>`)}
    ${form.kinds.includes('msi') ? html`<p class="muted">${form.licence.trim() ? tp('An MSI with a licence shows all its pages.', '有授權條款嘅 MSI 會顯示晒所有版面。') : tp('An MSI without a licence asks nothing and only shows its progress.', '冇授權條款嘅 MSI 乜都唔會問，淨係顯示進度。')}</p>` : nothing}`;
}
const signing = (ask: <T>(request: object) => Promise<T>): TemplateResult => load<Certificate[]>('machines:setup-certs', () => ask({ op: 'setup-certs' }), (list) => html`
    ${select(tp('Signature', '簽名'), list.some((c) => c.id === form.sign) ? form.sign : '', [['', tp('Not signed', '唔簽')], ...list.map((c): [string, string] => [c.id, tp(`${c.name}, until ${c.until}`, `${c.name}，去到 ${c.until}`)])], (v) => change({ sign: v }), 'setup-sign')}
    ${form.sign && list.some((c) => c.id === form.sign) ? toggle(tp('Add the time', '加時間'), form.stamp, (v) => change({ stamp: v }), tp('A time server at DigiCert gets a sum of the file, not the file. With it the signature holds after the certificate has ended.', '會將檔案嘅核對碼（唔係檔案）寄去 DigiCert 嘅時間伺服器。噉證書過咗期簽名都仲有效。'))
      : html`<p class="muted">${list.length ? tp('Signing is optional. Unsigned, Windows may warn whoever runs it.', '簽唔簽都得。唔簽嘅話，行嘅人可能會見到 Windows 警告。') : tp('Signing is optional. This Windows account has no certificate for signing programs; one that you install shows up here.', '簽唔簽都得。呢個 Windows 帳戶冇簽程式用嘅證書，裝咗就會喺度見到。')}</p>`}`);

function setUp(p: Plan, act: Act, ask: <T>(request: object) => Promise<T>, windows: boolean): TemplateResult {
  const away = !windows || form.at === 'github';
  if (!p.programs.length) return note('bad', tp('This folder has no program (.exe) to install.', '呢個資料夾冇程式（.exe）可以裝。'));
  const main = p.programs.includes(form.main) ? form.main : p.programs[0];
  const request = (kind: Kind) => ({ folder: p.folder, name: form.name.trim(), version: form.version.trim(), publisher: form.publisher.trim(), main, kind, licence: form.licence.trim() || undefined, everyone: form.everyone, desktop: form.desktop, open: form.open, ...(kind === 'msix' ? { path: form.path, types: form.types, storeName: form.storeName.trim() || undefined, storePublisher: form.storePublisher.trim() || undefined } : ['inno', 'nsis', 'msi'].includes(kind) ? { path: form.path, types: form.types, values: form.values, vars: form.vars, services: form.services, steps: form.steps, needs: form.needs, pages: form.pages } : {}), ...(form.sign && kind !== 'zip' ? { sign: { id: form.sign, stamp: form.stamp } } : {}) });
  const named = (k: Kind) => KINDS.find(([id]) => id === k)![1];
  // Each kind is a job of its own, so one that fails holds back none of the others.
  const build = () => { for (const k of KINDS.map(([id]) => id).filter((id) => form.kinds.includes(id))) void act<{ target: string; signed?: string }>(tp(`Making ${named(k)} for ${form.name.trim()}`, `整緊 ${form.name.trim()} 嘅 ${named(k)}`), { op: 'setup-build', ...request(k) }, (r) => `${tp(`Ready: ${r.target}. It was not run.`, `整好喇：${r.target}。冇行過佢。`)}${r.signed === 'valid' ? tp(' It is signed.', '簽咗名。') : r.signed ? tp(' It is signed, but this computer does not trust the certificate, so others will be warned too.', '簽咗名，但係呢部電腦唔信呢張證書，其他人都會見到警告。') : ''}`); };
  const read = (k: Kind) => void ask<{ name: string; text: string }>({ op: 'setup-script', ...request(k) }).then((r) => { script = r; redraw(); }, (e: Error) => toast(e.message, { tone: 'error' }));
  const store = form.kinds.includes('msix'), pages = form.kinds.some((k) => ['inno', 'nsis', 'msi'].includes(k)), able = !!form.name.trim() && !!form.version.trim() && form.kinds.length > 0;
  return html`${panel(tp('The installer', '安裝程式'), html`<div class="t-pad t-stack">
    <p>${tp(`${p.count} files, ${+(p.bytes / 1024 ** 2).toFixed(1)} MB go in.`, `會放入 ${p.count} 個檔案，${+(p.bytes / 1024 ** 2).toFixed(1)} MB。`)}</p>
    ${p.leftCount ? note('warn', tp(`Left out as secret or unreadable (${p.leftCount}): ${p.left.slice(0, 8).map((f) => f.name).join(', ')}`, `${p.leftCount} 個冇放入去，因為似係秘密或者讀唔到：${p.left.slice(0, 8).map((f) => f.name).join('、')}`)) : nothing}
    <div class="h-half"><div class="t-stack">${textField(tp('Program name', '程式名'), form.name, set('name'))}
    ${textField(tp('Version', '版本'), form.version, set('version'))}
    ${textField(tp('Publisher (optional)', '出版者（可以唔填）'), form.publisher, set('publisher'))}
    ${select(tp('The Start menu opens', '開始功能表開邊個'), main, p.programs.map((n): [string, string] => [n, n]), set('main'), 'setup-main')}
    ${pages ? html`${toggle(tp('For everyone on the computer', '俾部電腦所有人用'), form.everyone, (v) => change({ everyone: v }), tp('Asks for administrator rights. Off installs for one account.', '會要管理員權限。熄咗就淨係裝俾一個帳戶。'))}
      ${toggle(tp('Shortcut on the desktop', '桌面捷徑'), form.desktop, (v) => change({ desktop: v }))}
      ${form.kinds.some((k) => k === 'inno' || k === 'nsis') ? toggle(tp('Offer to open it at the end', '裝完問開唔開'), form.open, (v) => change({ open: v })) : nothing}` : nothing}</div>
    <div class="t-stack"><h3>${tp('Kinds', '種類')}</h3>
    <ul class="h-pick">${KINDS.map(([k, name, about]) => html`<li><button role="checkbox" aria-checked=${String(form.kinds.includes(k))} class=${form.kinds.includes(k) ? 'on' : ''} @click=${() => change({ kinds: form.kinds.includes(k) ? form.kinds.filter((x) => x !== k) : [...form.kinds, k] })}><span class="f1"><strong>${k === 'zip' ? tp('Portable zip', '免安裝 zip') : name}</strong><small>${tp(...about)}</small></span>${form.kinds.includes(k) ? icon('check') : nothing}</button></li>`)}</ul>
    ${away ? nothing : signing(ask)}</div></div>
    ${pages || store ? extras(p.programs, pages) : nothing}
    ${store ? html`<h3>MSIX</h3><p class="muted">${form.sign ? tp('It is signed with the certificate above and names its owner as the publisher. Windows installs it where that certificate is trusted.', '會用上面張證書簽名，出版者就係證書個主人。信呢張證書嘅電腦先裝得。') : tp('Unsigned, Windows does not install it from the file. It is ready for the Microsoft Store, which signs it: fill in the two names that Partner Center shows for your app.', '唔簽名嘅話，Windows 唔會由檔案裝佢。佢係準備好交俾 Microsoft Store 嘅，嗰邊會簽：填返 Partner Center 俾你個程式嗰兩個名。')}</p>
      ${form.sign ? nothing : html`<div class="t-options">${textField(tp('Package name (optional)', '套件名（可以唔填）'), form.storeName, (v) => change({ storeName: v }), { placeholder: '12345TeaHouse.DishFinder' })}${textField(tp('Publisher id (optional)', '出版者 ID（可以唔填）'), form.storePublisher, (v) => change({ storePublisher: v }), { placeholder: 'CN=…' })}</div>`}` : nothing}
    ${pages ? html`
      ${pathField({ id: 'setup-licence', label: tp('Licence to show, a text file (optional)', '要顯示嘅授權文字檔（可以唔填）'), value: form.licence, kind: 'file', onChange: set('licence'), update: redraw })}
      ${pagesDrawn(named)}
      <h3>${tp('What has to be there first', '要有咗啲咩先裝得')}</h3><div class="chips o-uses" role="group" aria-label=${tp('What has to be there first', '要有咗啲咩先裝得')}>${NEEDS.map(([id, name]) => html`<button class="h-pill ${form.needs.includes(id) ? 'on' : ''}" aria-pressed=${String(form.needs.includes(id))} @click=${() => change({ needs: form.needs.includes(id) ? form.needs.filter((n) => n !== id) : [...form.needs, id] })}>${icon(form.needs.includes(id) ? 'check' : 'add')}${name}</button>`)}</div>
      ${form.needs.length ? html`<p class="muted">${tp('When one is missing, the installer names it and stops before it changes anything.', '少咗其中一樣，安裝程式會講明係邊樣，未改任何嘢就停。')}</p>` : nothing}
      <p class="muted">${tp('Inno Setup, NSIS and MSI are made by their own free compilers. Each is fetched from nuget.org the first time and checked before use. The choices above are for them; Setup.exe and Squirrel install for one account with a Start menu entry.', 'Inno Setup、NSIS 同 MSI 用佢哋自己嘅免費編譯器整，第一次會由 nuget.org 攞，核對過先用。上面嘅選擇係俾佢哋用；Setup.exe 淨係裝俾一個帳戶，有開始功能表。')}</p>
      <div class="row wrap">${form.kinds.filter((k) => ['inno', 'nsis', 'msi'].includes(k)).map((k) => btn(tp(`See the ${named(k)} script`, `睇 ${named(k)} 腳本`), () => read(k), { kind: 'text', icon: 'code', disabled: !able }))}</div>
      ${script ? html`<div class="row sb"><strong>${script.name}</strong>${iconBtn('close', tp('Close the script', '閂咗腳本'), () => { script = undefined; redraw(); })}</div>${code(script.text)}` : nothing}` : nothing}
    <p class="muted">${tp('They are saved beside the folder and replace nothing.', '會放喺資料夾隔籬，唔會蓋過任何嘢。')}</p>
    ${windows ? seg(tp('Built', '喺邊度整'), form.at, [['here', tp('On this computer', '呢部電腦')], ['github', tp('On a runner of GitHub', 'GitHub 嘅 runner')]], (v) => change({ at: v as 'here' | 'github' })) : nothing}
    ${away && (windows || form.kinds.some((k) => k !== 'zip')) ? nothing : html`<div class="row">${btn(form.kinds.length > 1 ? tp(`Build ${form.kinds.length} kinds`, `整 ${form.kinds.length} 種`) : tp('Build the installer', '整安裝程式'), build, { kind: 'filled', icon: 'deployed_code', disabled: !able, why: !form.kinds.length ? tp('Choose a kind.', '揀一種。') : tp('Give it a name and a version.', '改返個名同版本。') })}</div>`}</div>`)}
    ${away && (windows || form.kinds.some((k) => k !== 'zip')) ? runnerPack(p.folder, ask, { kinds: form.kinds, request: { ...request('inno'), ...request('msix'), values: form.values, vars: form.vars, services: form.services, steps: form.steps, needs: form.needs, pages: form.pages, sign: undefined }, why: !form.kinds.length ? tp('Choose a kind.', '揀一種。') : able ? '' : tp('Give it a name and a version.', '改返個名同版本。') }) : nothing}`;
}

export function installerBuilder(ask: <T>(request: object) => Promise<T>, act: Act, windows = true): TemplateResult {
  const look = () => {
    shown = form.folder.trim();
    if (!form.name) change({ name: shown.split(/[\\/]/).filter(Boolean).pop() ?? '' });
    refresh('machines:setup');
  };
  const open = () => void act<Opened>(tp(`Opening ${from.split(/[\\/]/).pop()}`, `開緊 ${from.split(/[\\/]/).pop()}`), { op: 'setup-open', file: from.trim() }, (o) => {
    shown = o.folder;
    change({ folder: o.folder, name: o.name.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 40).trim(), version: o.version || '1.0.0', publisher: o.publisher.slice(0, 60), main: o.main ?? '', path: o.path === true, types: o.types ?? [], values: [], vars: o.vars ?? [], services: o.services ?? [], steps: [], needs: [], ...(o.everyone ? { everyone: true } : {}) });
    refresh('machines:setup');
    const left = o.missed.map((m) => MISSED[m]).filter(Boolean);
    return left.length ? tp(`Its files are in ${o.folder}. Not taken along: ${left.map((m) => m[0]).join(', ')}.`, `檔案喺 ${o.folder}。冇跟過嚟嘅有：${left.map((m) => m[1]).join('、')}。`) : tp(`Its files are in ${o.folder}, and the form is filled in.`, `檔案喺 ${o.folder}，表格都填好咗。`);
  });
  return html`<div class="t-col">
    ${panel(tp('Installer builder', '安裝程式製作'), html`<div class="t-pad t-stack">
      ${pathField({ id: 'setup-folder', label: tp('Folder with the program', '放程式嘅資料夾'), value: form.folder, kind: 'folder', onChange: set('folder'), update: redraw })}
      <div class="row">${btn(tp('See what goes in', '睇下有乜'), look, { kind: shown === form.folder.trim() && shown ? 'outlined' : 'filled', icon: 'search', disabled: !form.folder.trim() })}</div>
      ${windows ? nothing : note('plain', tp('Windows installers are built on Windows. Here a runner of GitHub does it, and a portable zip is made on this computer.', 'Windows 安裝程式要喺 Windows 整。喺度就由 GitHub 嘅 runner 整，免安裝 zip 就喺呢部電腦整。'))}
      ${!windows ? nothing : html`<details class="t-more"><summary>${tp('Start from an installer you have', '由你已經有嘅安裝程式開始')}</summary><div class="t-stack">
        <p>${tp('An MSI, a Squirrel package (.nupkg), a zip, or an NSIS setup when 7-Zip is installed. It is unpacked beside itself and never run.', 'MSI、Squirrel 套件（.nupkg）、zip，或者裝咗 7-Zip 就連 NSIS 安裝程式都得。會解開喺佢隔籬，唔會行佢。')}</p>
        ${pathField({ id: 'setup-from', label: tp('The installer', '個安裝程式'), value: from, kind: 'file', onChange: (v) => { from = v; redraw(); }, update: redraw })}
        <div class="row">${btn(tp('Open it as a project', '當項目咁打開'), open, { kind: 'tonal', icon: 'folder_open', disabled: !from.trim() })}</div></div></details>`}</div>`)}
    ${shown ? load<Plan>(`machines:setup:${shown}`, () => ask({ op: 'setup-preview', folder: shown }), (p) => setUp(p, act, ask, windows)) : nothing}
  </div>`;
}
