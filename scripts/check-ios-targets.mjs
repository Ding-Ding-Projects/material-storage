// The iPhone app is built twice: App.xcodeproj for everybody, and TestFlight.xcodeproj with the part for the Files app, which
// needs a paid account. Both are made from the same files. This fails when they drift apart, or when something of the paid
// version gets into the free one.
//   node scripts/check-ios-targets.mjs                   compares the two projects
//   node scripts/check-ios-targets.mjs free <App.app>    looks through a finished app: nothing of the paid part may be in it
//   node scripts/check-ios-targets.mjs paid <App.app>    the same search has to find the part, or it would prove nothing
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const FREE = 'phone/ios/App/App.xcodeproj/project.pbxproj', PAID = 'phone/ios/TestFlight/TestFlight.xcodeproj/project.pbxproj';
const GROUP = 'group.dev.dingding.materialstorage', OWN = 'phone/ios/TestFlight/';
/** What no file of the free project may mention. */
const NEVER = ['FILES_PLACE', GROUP, 'sodium', 'FilesKit', 'TestFlight', '.entitlements', 'fileprovider'];

/** The old property list format that Xcode writes. */
export function parse(text) {
  let i = 0;
  const skip = () => { for (;;) { while (/\s/.test(text[i] ?? '')) i++; if (text.startsWith('//', i)) i = text.indexOf('\n', i); else if (text.startsWith('/*', i)) i = text.indexOf('*/', i) + 2; else return; } };
  const want = (c) => { skip(); if (text[i] !== c) throw new Error(`Expected ${c} at ${i}, found ${JSON.stringify(text.slice(i, i + 30))}.`); i++; };
  const word = () => {
    skip(); if (text[i] !== '"') { const m = /^[\w./$-]+/.exec(text.slice(i, i + 300)); if (!m) throw new Error(`Nothing readable at ${i}.`); i += m[0].length; return m[0]; }
    let out = ''; for (i++; text[i] !== '"'; i++) { if (i >= text.length) throw new Error('A text has no end.'); out += text[i] === '\\' ? text[++i] : text[i]; } i++; return out;
  };
  const value = () => {
    skip();
    if (text[i] === '{') { i++; const o = {}; for (skip(); text[i] !== '}'; skip()) { const k = word(); want('='); if (k in o) throw new Error(`${k} is there twice.`); o[k] = value(); want(';'); } i++; return o; }
    if (text[i] === '(') { i++; const a = []; for (skip(); text[i] !== ')'; skip()) { a.push(value()); skip(); if (text[i] === ',') i++; } i++; return a; }
    return word();
  };
  const all = value(); skip(); if (i < text.length) throw new Error('There is more behind the end.'); return all;
}

/** One project: where its files are, and what each target is made of. */
function read(file, text) {
  const { objects, rootObject } = parse(text), home = posix.dirname(posix.dirname(file)), places = new Map();
  const get = (id, from) => { if (!objects[id]) throw new Error(`${file}: ${from} names ${id}, which is not there.`); return objects[id]; };
  const walk = (id, at, from) => { const o = get(id, from), here = o.sourceTree === '<group>' && o.path ? posix.join(at, o.path) : at; places.set(id, here); for (const c of o.children ?? []) walk(c, here, id); };
  const project = get(rootObject, 'the project'); walk(project.mainGroup, home, 'the project');
  const settings = (list) => Object.fromEntries(get(list, 'a list').buildConfigurations.map((c) => [get(c, list).name, get(c, list).buildSettings]));
  const targets = Object.fromEntries(project.targets.map((t) => {
    const target = get(t, 'the project'), phases = {};
    for (const p of target.buildPhases) {
      const phase = get(p, t); phases[phase.isa] = (phases[phase.isa] ?? []).concat((phase.files ?? []).map((f) => {
        const b = get(f, p); if (b.productRef) return get(b.productRef, f).productName;
        const ref = get(b.fileRef, f); if (!places.has(b.fileRef)) throw new Error(`${file}: ${ref.path} is in no folder of the project.`);
        return ref.isa === 'PBXVariantGroup' ? ref.children.map((c) => places.get(c)).join() : ref.sourceTree === 'BUILT_PRODUCTS_DIR' ? ref.path : places.get(b.fileRef);
      }));
      if (phase.isa === 'PBXShellScriptBuildPhase') phases[phase.isa].push(phase.shellScript);
    }
    return [target.name, { type: target.productType, phases, settings: settings(target.buildConfigurationList) }];
  }));
  return { home, targets, settings: settings(project.buildConfigurationList) };
}

/** Everything that is wrong with the two projects, in words. `of(path)` gives the text of a file. */
export function problems(of = (p) => readFileSync(join(root, p), 'utf8')) {
  const wrong = [], free = of(FREE); let a, b;
  for (const w of NEVER) if (free.toLowerCase().includes(w.toLowerCase())) wrong.push(`App.xcodeproj mentions ${w}.`);
  try { a = read(FREE, free); b = read(PAID, of(PAID)); } catch (e) { return [...wrong, e.message]; }
  const x = a.targets.App, y = b.targets.AppTestFlight; if (!x || !y) return [...wrong, 'A project has no app.'];
  if (Object.keys(a.targets).sort().join() !== 'App,Live') wrong.push('App.xcodeproj has to hold the app and the part for the lock screen, and nothing else.');
  const lists = (t, kind) => [...(t.phases[kind] ?? [])].sort(), same = (p, q) => JSON.stringify(p) === JSON.stringify(q);
  for (const kind of new Set([...Object.keys(x.phases), ...Object.keys(y.phases)])) {
    // What only the paid version has lies in its own folder, or is one of these.
    const extra = (f) => f.startsWith(OWN) || (kind === 'PBXFrameworksBuildPhase' && f === 'FilesKit') || (kind === 'PBXCopyFilesBuildPhase' && f === 'Files.appex');
    const p = lists(x, kind), q = lists(y, kind).filter((f) => !extra(f));
    for (const f of p) if (!q.includes(f)) wrong.push(`Only the free app has ${f}.`);
    for (const f of q) if (!p.includes(f)) wrong.push(`Only the TestFlight app has ${f}.`);
  }
  if (!same(a.settings, b.settings)) wrong.push('The settings of the two projects differ.');
  for (const name of new Set([...Object.keys(x.settings), ...Object.keys(y.settings)])) {
    const p = { ...x.settings[name] }, q = { ...y.settings[name] };
    const flags = (s) => String(s ?? '').split(/\s+/).filter((f) => f && f !== 'FILES_PLACE').join(' ');
    if (!String(q.SWIFT_ACTIVE_COMPILATION_CONDITIONS).split(' ').includes('FILES_PLACE')) wrong.push(`${name}: the TestFlight app lacks FILES_PLACE.`);
    if (!q.CODE_SIGN_ENTITLEMENTS) wrong.push(`${name}: the TestFlight app has no entitlements.`);
    delete q.CODE_SIGN_ENTITLEMENTS; for (const s of [p, q]) s.SWIFT_ACTIVE_COMPILATION_CONDITIONS = flags(s.SWIFT_ACTIVE_COMPILATION_CONDITIONS);
    p.PRODUCT_NAME = p.PRODUCT_NAME === '$(TARGET_NAME)' ? 'App' : p.PRODUCT_NAME;
    p.INFOPLIST_FILE = posix.join(a.home, p.INFOPLIST_FILE ?? ''); q.INFOPLIST_FILE = posix.join(b.home, q.INFOPLIST_FILE ?? '');
    for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) if (!same(p[k], q[k])) wrong.push(`${name}: ${k} is ${JSON.stringify(p[k])} in the free app and ${JSON.stringify(q[k])} in the TestFlight app.`);
    // The part for the lock screen is in both, asks for no right, and is the same. The one for the Files app is only in the paid one.
    for (const [who, apps, ext, end] of [['free', a, 'Live', 'live'], ['TestFlight', b, 'Live', 'live'], ['TestFlight', b, 'Files', 'files']]) {
      const part = apps.targets[ext]?.settings[name]; if (!part) { wrong.push(`${name}: the ${who} app has no extension ${ext}.`); continue; }
      if (part.PRODUCT_BUNDLE_IDENTIFIER !== `${q.PRODUCT_BUNDLE_IDENTIFIER}.${end}`) wrong.push(`${name}: the name of the extension ${ext} does not begin with the one of the app.`);
      if (ext === 'Live' && part.CODE_SIGN_ENTITLEMENTS) wrong.push(`${name}: the extension Live asks for a right.`);
      for (const k of ['MARKETING_VERSION', 'CURRENT_PROJECT_VERSION', 'IPHONEOS_DEPLOYMENT_TARGET']) if (part[k] !== q[k]) wrong.push(`${name}: ${k} of the extension ${ext} is another one.`);
    }
  }
  for (const f of ['App/App.entitlements', 'Files/Files.entitlements']) {
    const t = of(OWN + f); if (t.match(/<key>.*?<\/key>/g)?.join() !== '<key>com.apple.security.application-groups</key>' || t.match(/<string>.*?<\/string>/g)?.join() !== `<string>${GROUP}</string>`) wrong.push(`${f} asks for something else than the group.`);
  }
  for (const kind of ['PBXSourcesBuildPhase', 'PBXResourcesBuildPhase']) if (!same(lists(a.targets.Live ?? { phases: {} }, kind), lists(b.targets.Live ?? { phases: {} }, kind))) wrong.push('The extension Live is made from other files in one of the projects.');
  // Inside the files that both use, the paid part stays behind its flag.
  for (const f of x.phases.PBXSourcesBuildPhase) { const t = of(f).replace(/#if FILES_PLACE\r?\n.*?#endif/gs, ''); for (const w of ['FilesPlace', 'FILES_PLACE', GROUP, 'FilesKit', 'FileProvider']) if (t.includes(w)) wrong.push(`${f} mentions ${w} outside of #if FILES_PLACE.`); }
  return wrong;
}

/** Texts that stay in a finished program even without its symbols. */
const MARKS = { group: [GROUP], libsodium: ['LibsodiumDRG', 'crypto_aead_xchacha20poly1305', 'sodium_init'], reader: ['FilesKit', 'FilesPlacePlugin', 'com.apple.fileprovider'] };
/** Which of them a finished app holds. The web pages in `public` are left out: they have a libsodium of their own. */
export function found(app) {
  const hits = new Map(), walk = (dir) => { for (const f of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, f.name); if (f.isDirectory()) { if (relative(app, p) !== 'public') walk(p); } else if (f.isFile()) { const b = readFileSync(p); for (const [kind, all] of Object.entries(MARKS)) for (const m of all) if (b.includes(m) || b.includes(Buffer.from(m, 'utf16le'))) hits.set(kind, [...(hits.get(kind) ?? []), `${relative(app, p)}: ${m}`]); } } };
  walk(app); return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [how, app] = process.argv.slice(2);
  if (!how) {
    const wrong = problems(); for (const w of wrong) console.error(w); if (wrong.length) process.exit(1);
    console.log('The two iPhone apps are made from the same files and settings, and the free one has nothing of the paid part.');
  } else {
    if (!['free', 'paid'].includes(how) || !app || !existsSync(join(app, 'Info.plist'))) { console.error('check-ios-targets.mjs [free|paid <App.app>]'); process.exit(2); }
    const hits = found(app); for (const l of hits.values()) for (const h of l) console.log(h);
    if (how === 'free' ? hits.size || existsSync(join(app, 'PlugIns', 'Files.appex')) : hits.size !== Object.keys(MARKS).length || !existsSync(join(app, 'PlugIns', 'Files.appex'))) { console.error(how === 'free' ? 'Something of the paid part is in the free app.' : `The search did not find everything that is in the paid app, only ${[...hits.keys()].join(', ') || 'nothing'}.`); process.exit(1); }
    console.log(how === 'free' ? 'Nothing of the paid part is in this app.' : 'The search finds the paid part where it is.');
  }
}
