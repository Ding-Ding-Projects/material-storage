// Plays the person for the private vault on a pretend phone: gives it a finger or a face, answers when it is asked, leaves
// the app while the vault is open, and keeps what the phone then shows of it. Use: node try-vault.mjs android|ios <app> <out>
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [kind, app, where = 'try-vault'] = process.argv.slice(2), out = resolve(where), id = 'dev.dingding.materialstorage'; mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), told = (s) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
const quiet = (cmd, ...a) => { const r = spawnSync(cmd, a, { encoding: 'buffer', timeout: 90_000, maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : Buffer.alloc(0); };

function android() {
  const adb = (...a) => quiet('adb', ...a), sh = (...a) => String(adb('shell', ...a));
  const picture = (n) => writeFileSync(join(out, `${n}.png`), adb('exec-out', 'screencap', '-p'));
  const nodes = () => { adb('shell', 'uiautomator', 'dump', '/sdcard/w.xml'); return [...String(adb('exec-out', 'cat', '/sdcard/w.xml')).matchAll(/<node [^>]*>/g)].map(([x]) => ({ text: /text="([^"]*)"/.exec(x)?.[1] ?? '', desc: /content-desc="([^"]*)"/.exec(x)?.[1] ?? '', box: (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(x) ?? []).slice(1).map(Number) })); };
  const press = ({ box: [a, b, c, d] }) => sh('input', 'tap', String((a + c) >> 1), String((b + d) >> 1));
  const finger = (n) => { adb('emu', 'finger', 'touch', String(n)); };
<<<<<<< HEAD
  /** Goes through the settings of Android until it says that the finger is there. */
  async function enroll(n) {
    sh('am', 'start', '-W', '-a', 'android.settings.FINGERPRINT_ENROLL');
    for (let i = 0; i < 45; i++) {
      await wait(1500); const l = nodes(), all = l.map((x) => x.text).join(' | '); if (i % 6 === 0) told(`settings: ${all.slice(0, 200)}`);
=======
  /** A phone with a PIN goes to its lock screen whenever it likes. */
  async function unlock() {
    for (let i = 0; i < 8; i++) { if (!/mDreamingLockscreen=true|isKeyguardShowing=true|showing=true/.test(sh('dumpsys', 'window') + sh('dumpsys', 'window', 'policy').replace(/^(?!.*showing).*$/gm, ''))) return; sh('input', 'keyevent', 'KEYCODE_WAKEUP'); await wait(700); sh('wm', 'dismiss-keyguard'); await wait(1500); sh('input', 'text', '1111'); sh('input', 'keyevent', '66'); await wait(2000); }
    told('::warning::the lock screen stays'); picture('lock-screen');
  }
  /** Goes through the settings of Android until it says that the finger is there. */
  async function enroll(n) {
    await unlock(); sh('am', 'start', '-W', '-a', 'android.settings.FINGERPRINT_ENROLL');
    for (let i = 0; i < 45; i++) {
      await wait(1500); const l = nodes(), all = l.map((x) => x.text).join(' | '); if (i % 6 === 0) told(`settings: ${all.replace(/( \| )+/g, ' | ').slice(0, 200)}`);
>>>>>>> work/private-vault
      if (/fingerprint added|Add another/i.test(all)) { picture(`finger-${n}`); const d = l.find((x) => /^Done$/i.test(x.text)); if (d) press(d); sh('input', 'keyevent', 'KEYCODE_HOME'); return true; }
      if (/re-enter|enter your (device )?pin|confirm your pin|use your device pin/i.test(all)) { sh('input', 'text', '1111'); sh('input', 'keyevent', '66'); continue; }
      const go = l.find((x) => /^(I agree|Agree|More|Next|Continue|Start|Got it|OK)$/i.test(x.text)); if (go && !/lift|touch the sensor|keep going/i.test(all)) { press(go); continue; }
      finger(n); await wait(300); finger(n);
    }
    picture(`finger-${n}-failed`); return false;
  }
  return {
    picture, log: () => String(adb('logcat', '-d', '-s', 'Capacitor/Console:*', 'chromium:*', 'AndroidRuntime:E')),
<<<<<<< HEAD
    async ready() { adb('install', '-r', app); sh('locksettings', 'set-pin', '1111'); const ok = await enroll(1); told(ok ? 'The phone knows a finger.' : '::warning::The pretend phone took no finger.'); adb('logcat', '-c'); sh('am', 'start', '-W', '-n', `${id}/.MainActivity`); },
    yes: () => finger(1), no: () => sh('input', 'keyevent', '4'),
    async leave() { sh('input', 'keyevent', 'KEYCODE_HOME'); await wait(4000); sh('input', 'keyevent', 'KEYCODE_APP_SWITCH'); await wait(5000); picture('open-apps'); sh('input', 'keyevent', 'KEYCODE_HOME'); await wait(2000); sh('am', 'start', '-W', '-n', `${id}/.MainActivity`); },
    async another() { const ok = await enroll(2); told(ok ? 'The phone knows a second finger.' : '::warning::No second finger.'); sh('am', 'start', '-W', '-n', `${id}/.MainActivity`); },
=======
    async ready() { adb('install', '-r', app); sh('svc', 'power', 'stayon', 'true'); sh('locksettings', 'set-pin', '1111'); const ok = await enroll(1); told(ok ? 'The phone knows a finger.' : '::warning::The pretend phone took no finger.'); await unlock(); adb('logcat', '-c'); sh('am', 'start', '-W', '-n', `${id}/.MainActivity`); },
    yes: () => finger(1), no: () => sh('input', 'keyevent', '4'),
    async leave() { sh('input', 'keyevent', 'KEYCODE_HOME'); await wait(4000); sh('input', 'keyevent', 'KEYCODE_APP_SWITCH'); await wait(5000); picture('open-apps'); sh('input', 'keyevent', 'KEYCODE_HOME'); await wait(2000); await unlock(); sh('am', 'start', '-W', '-n', `${id}/.MainActivity`); },
    async another() { const ok = await enroll(2); told(ok ? 'The phone knows a second finger.' : '::warning::No second finger.'); await unlock(); sh('am', 'start', '-W', '-n', `${id}/.MainActivity`); },
>>>>>>> work/private-vault
  };
}

function ios() {
  const sim = (...a) => quiet('xcrun', 'simctl', ...a), list = JSON.parse(String(sim('list', 'devices', 'available', '-j'))).devices;
  const phone = Object.entries(list).filter(([k]) => /iOS/.test(k)).sort().reverse().flatMap(([, v]) => v).find((x) => /^iPhone/.test(x.name)).udid;
  const bio = 'com.apple.BiometricKit', tell = (...a) => sim('spawn', phone, 'notifyutil', ...a), files = [join(out, 'log.txt'), join(out, 'log.err')];
  const picture = (n) => { const r = spawnSync('xcrun', ['simctl', 'io', phone, 'screenshot', join(out, `${n}.png`)], { timeout: 90_000 }); if (r.status !== 0) told(`no picture of ${n}`); };
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(join(d, x.name)) : [join(d, x.name)]));
  return {
    picture, log: () => files.map((f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')).join('\n'),
    async ready() {
      told('starting the pretend iPhone'); spawnSync('xcrun', ['simctl', 'boot', phone]); spawnSync('xcrun', ['simctl', 'bootstatus', phone], { timeout: 540_000 }); told('it is up');
      execFileSync('xcrun', ['simctl', 'install', phone, app]); tell('-s', `${bio}.enrollmentChanged`, '1'); tell('-p', `${bio}.enrollmentChanged`);
      execFileSync('xcrun', ['simctl', 'launch', '--terminate-running-process', `--stdout=${files[0]}`, `--stderr=${files[1]}`, phone, id]);
    },
    yes: () => tell('-p', `${bio}_Sim.pearl.match`), no: () => tell('-p', `${bio}_Sim.pearl.nomatch`),
    /** Another app takes the screen. The picture that the system took of ours, for the list of open apps, is a file. */
    async leave() {
      sim('launch', phone, 'com.apple.Preferences'); await wait(12_000); picture('left'); const data = String(sim('get_app_container', phone, id, 'data')).trim(); let n = 0;
      for (const f of data && existsSync(join(data, 'Library/SplashBoard')) ? walk(join(data, 'Library/SplashBoard')) : []) { if (!/\.(ktx|png|jpe?g|heic)$/.test(f)) continue; const to = join(out, `open-apps-${++n}-${Math.round(statSync(f).mtimeMs / 1000) % 100000}`); copyFileSync(f, `${to}.ktx`); spawnSync('sips', ['-s', 'format', 'png', `${to}.ktx`, '--out', `${to}.png`]); if (existsSync(`${to}.png`)) rmSync(`${to}.ktx`); }
      told(`${n} pictures kept by the system`); sim('launch', phone, id);
    },
    async another() { tell('-s', `${bio}.enrollmentChanged`, '0'); tell('-p', `${bio}.enrollmentChanged`); await wait(2000); tell('-s', `${bio}.enrollmentChanged`, '1'); tell('-p', `${bio}.enrollmentChanged`); sim('launch', phone, 'com.apple.Preferences'); await wait(6000); sim('launch', phone, id); },
  };
}

const p = kind === 'ios' ? ios() : android(); await p.ready(); const did = new Set(), once = async (k, text, f) => { if (did.has(k) || !text.includes(k)) return; did.add(k); await f(); };
let code = 1;
for (const end = Date.now() + (kind === 'ios' ? 25 : 12) * 60_000; Date.now() < end; await wait(1500)) {
  const text = p.log(); writeFileSync(join(out, 'heard.txt'), text);
  if (/TRY FAILED|FATAL EXCEPTION/.test(text)) { p.picture('failed'); break; }
  if (text.includes('TRY VAULT DONE')) { code = 0; break; }
  const asks = [...new Set([...text.matchAll(/TRY ASKS (\w+\.\d)/g)].map((m) => m[1]))].at(-1);
  if (asks && !text.includes(`TRY ANSWER ${asks} `) && !(asks.startsWith('new') && text.includes('TRY NEW FINGER'))) { if (!did.has(asks)) { did.add(asks); await wait(2500); p.picture(`asks-${asks}`); } p.yes(); }
  await once('TRY NO PLEASE', text, async () => { await wait(5000); p.picture('asks-no'); for (let i = 0; i < 12 && !p.log().includes('TRY after a no'); i++) { p.no(); await wait(2500); if (kind === 'ios' && i === 4) told('::warning::it still asks after five faces that do not fit'); } });
  await once('TRY LEAVE NOW', text, async () => { p.picture('open-vault'); await p.leave(); });
  await once('TRY BACK AGAIN', text, async () => p.picture('back-again'));
  await once('TRY ANOTHER FINGER', text, () => p.another());
}
const heard = p.log(); console.log([...new Set(heard.match(/TRY .*/g) ?? [])].join('\n')); if (code) { p.picture('end'); console.log(heard.split('\n').slice(-60).join('\n')); } process.exit(code);
