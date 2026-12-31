// Java servers on the computer that hosts the app: make one, fetch its file, run it, change its
// settings, look after its players and back it up. Each command is a list of arguments, never a shell.
import { spawn, execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, writeFile, rename, rm, stat, open } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import * as catalogue from './catalogue.mjs';
import * as backup from './backup.mjs';
import * as worlds from './worlds.mjs';
import * as addons from './addons.mjs';
import * as schedule from './schedule.mjs';
import { facts, shown } from './facts.mjs';
import { createJava } from './java.mjs';
import { bring } from '../bring.mjs';
import { createBoxes } from './box.mjs';
import { createDoor } from './door.mjs';
import * as generate from './generate.mjs';
import { KNOWN, parse, change, worldInside } from './settings.mjs';
import { Refusal, refuse } from './say.mjs';
import { HOST, nameOf } from '../far.mjs';
import { dataDir } from '../where.mjs';

const ID = /^[0-9a-f]{12}$/;
const PLAYER = /^[A-Za-z0-9_]{3,16}$/;
const PLAYER_ACTIONS = { allow: 'whitelist add', disallow: 'whitelist remove', op: 'op', deop: 'deop', ban: 'ban', pardon: 'pardon', kick: 'kick' };
const LOG_LINES = 500;
export const MAX_PIECE = 16 * 1024 * 1024;
// The start of a line the server itself wrote. Player chat comes after this, so it cannot copy it.
// Since version 26 the answer to a command starts with "System chat: ", which players cannot write either.
const OWN = String.raw`^\[[^\]]*\] \[[^\]]*/INFO\](?: \[[^\]]*\])?: (?:System chat: )?`;
const READY = new RegExp(`${OWN}Done \\(`);
const SAVED = new RegExp(`${OWN}Saved the game$`);
const CAME_OR_WENT = new RegExp(`${OWN}([A-Za-z0-9_]{3,16}) (joined|left) the game$`);

const home = () => resolve(process.env.MINECRAFT_DIR ?? join(dataDir(), 'minecraft'));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export function createManager({ dir, fetcher = fetch, java: fixed = process.env.MINECRAFT_JAVA ? { command: process.env.MINECRAFT_JAVA, prefix: [] } : undefined, docker, forceAfter = 60_000, saveWait = 60_000, look } = {}) {
  const root = () => dir ?? home();
  const at = (id, ...more) => join(root(), id, ...more);
  let fetchingJava = null; // how far a Java download is
  const javas = createJava({ root: () => join(root(), 'java'), fixed, fetcher, tell: (p) => { fetchingJava = p; } });
  let fetchingImage = null; // the image Docker is fetching
  const boxes = createBoxes({ docker, ...(docker ? {} : { need: () => bring().need('docker', (t) => { fetchingImage = { name: t.step }; }).finally(() => { fetchingImage = undefined; }) }), tell: (p) => { fetchingImage = p; } });
  /** The Docker a server runs in: the one here, or the one of the computer it was sent to. */
  const boxesOf = (m) => (m.where === 'far' ? createBoxes({ docker, far: m.host, tell: (p) => { fetchingImage = p; } }) : boxes);
  /** Where a server runs, as it is written in a request: here, docker, or far: and the computer. */
  function placed(where) {
    if (where === 'here' || where === 'docker') return { where, host: undefined };
    const host = String(where).startsWith('far:') ? String(where).slice(4) : '';
    return HOST.test(host) ? { where: 'far', host } : refuse('Choose where it runs.', '揀喺邊度行。');
  }
  const running = new Map(); // id -> { child, state, log, since, players, stopAsked, waiting }
  const busy = new Map(); // id -> what is being done to its files

  async function write(path, text) {
    await writeFile(`${path}.tmp`, text);
    await rename(`${path}.tmp`, path);
  }
  const save = (meta) => write(at(meta.id, 'server.json'), JSON.stringify(meta, null, 1));

  async function meta(id) {
    if (!ID.test(id ?? '')) refuse('There is no such server.', '冇呢個伺服器。');
    try { return JSON.parse(await readFile(at(id, 'server.json'), 'utf8')); }
    catch { return refuse('There is no such server, or its description cannot be read.', '冇呢個伺服器，或者讀唔到佢嘅資料。'); }
  }

  /** Stopped only when we know. A process left from before the host restarted is "unknown". */
  async function state(id) {
    const r = running.get(id);
    if (r) return r.state;
    const pid = Number(await readFile(at(id, 'server.pid'), 'utf8').catch(() => 0));
    return pid > 0 && alive(pid) ? 'unknown' : 'stopped';
  }

  async function still(id) {
    const s = await state(id);
    if (s !== 'stopped') refuse('Stop the server first.', '要停咗個伺服器先。');
    const m = await meta(id);
    if (m.away) refuse(`The newest files of this server are on ${nameOf(m.host)}. Bring them back first.`, `呢個伺服器最新嘅檔案喺 ${nameOf(m.host)}。先攞返佢哋。`);
  }

  async function only(id, what, fn) {
    if (busy.has(id)) refuse('Something else is being done to this server. Wait for it to finish.', '呢個伺服器仲做緊第二樣嘢，等佢做完先。');
    busy.set(id, what);
    try { return await fn(); } finally { busy.delete(id); }
  }

  const summary = async (m) => ({ kind: 'vanilla', ...m, state: await state(m.id), downloaded: existsSync(at(m.id, 'files', 'server.jar')), busy: busy.get(m.id), players: [...(running.get(m.id)?.players ?? [])] });

  async function all() {
    const out = [];
    for (const id of await readdir(root()).catch(() => [])) if (ID.test(id)) { try { out.push(await summary(await meta(id))); } catch { /* an unfinished folder */ } }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function create({ name, version, kind = 'vanilla', port = 25565, memoryMb = 2048, where = 'here' }) {
    if (!catalogue.KINDS.includes(kind)) refuse('Choose a kind of server.', '揀一種伺服器。');
    const spot = placed(where);
    if (typeof name !== 'string' || !name.trim() || name.length > 60 || /[\0\r\n]/.test(name)) refuse('Give the server a name of up to 60 characters.', '幫個伺服器改個名，最多 60 個字。');
    if (typeof version !== 'string' || !/^[A-Za-z0-9 ._-]{1,40}$/.test(version)) refuse('Choose a version.', '揀個版本。');
    if (!(Number.isInteger(port) && port >= 1024 && port <= 65535)) refuse('The port is a number from 1024 to 65535.', '埠號要喺 1024 至 65535 之間。');
    if (!(Number.isInteger(memoryMb) && memoryMb >= 512 && memoryMb <= 65536)) refuse('Memory is from 512 to 65536 MB.', '記憶體要喺 512 至 65536 MB 之間。');
    const m = { id: randomBytes(6).toString('hex'), name: name.trim(), version, kind, port, memoryMb, ...spot, java: null, eula: false, created: new Date().toISOString() };
    await mkdir(at(m.id, 'files'), { recursive: true });
    await write(at(m.id, 'files', 'server.properties'), `server-port=${port}\n`);
    await save(m);
    return summary(m);
  }

  const fetchFile = (id) => only(id, 'download', async () => {
    const m = await meta(id);
    await still(id);
    const jar = at(id, 'files', 'server.jar');
    const got = m.kind === 'paper' ? await catalogue.paper(m.version, jar, fetcher)
      : m.kind === 'fabric' ? await catalogue.fabric(m.version, jar, at(id, 'files', 'libraries', 'fabric'), fetcher)
        : await catalogue.download(m.version, jar, fetcher);
    await save({ ...m, java: got.java, build: got.build, loader: got.loader, classpath: got.classpath });
    return got;
  });

  /** Only the owner's own press gets here. Nothing else writes eula=true. */
  const accept = (id, yes) => only(id, 'licence', async () => {
    const m = await meta(id);
    await still(id);
    if (yes !== true) refuse('The licence was not accepted.', '未同意授權條款。');
    await write(at(id, 'files', 'eula.txt'), 'eula=true\n');
    await save({ ...m, eula: true });
  });

  const start = (id) => only(id, 'start', async () => {
    const begin = async (o) => { try { return await boxesOf(await meta(id)).start(o); } catch (e) { if (m.where === 'far' && !m.away) await save({ ...m, away: false }); throw e; } };
    const m = await meta(id);
    const s = await state(id);
    if (s === 'unknown') refuse('A copy from before may still be running. Stop that process on the host first; a second copy would damage the world.', '之前嗰個程序可能仲行緊。喺主機停咗佢先，開多一個會整壞個世界。');
    if (s !== 'stopped') refuse('The server is already running.', '伺服器已經行緊。');
    if (!existsSync(at(id, 'files', 'server.jar'))) refuse('Download the server file first.', '要下載咗伺服器檔先。');
    if (!m.eula) refuse('Read and accept the Minecraft licence first.', '要睇同同意 Minecraft 授權條款先。');
    const boxed = m.where !== 'here' && !!m.where, box = boxesOf(m), java = boxed ? undefined : await javas.need(m.java || 8);
    const what = m.kind === 'fabric'
      ? ['-Dfabric.gameJarPath=server.jar', '-cp', (m.classpath ?? []).map((f) => (boxed ? `libraries/fabric/${f.replaceAll('\\', '/')}` : join('libraries', 'fabric', f))).join(boxed ? ':' : delimiter), catalogue.FABRIC_MAIN]
      : ['-jar', 'server.jar'];
    if (m.where === 'far' && !m.away) { await box.send(id, at(id, 'files')); await save({ ...m, away: true }); }
    // When it does not even begin there, nothing changed there either.
    const child = boxed ? await begin({ id, files: at(id, 'files'), java: m.java || 8, memoryMb: m.memoryMb, port: Number(parse((await properties(id)).text)['server-port']) || m.port, args: what }) : spawn(java.command, [...java.prefix, `-Xmx${m.memoryMb}M`, ...what, 'nogui'], { cwd: at(id, 'files'), stdio: 'pipe', windowsHide: true });
    const r = { child, box: m.where === 'far' ? box : undefined, state: 'starting', log: [], since: new Date().toISOString(), players: new Set(), waiting: [] };
    running.set(id, r);
    const reader = () => { let rest = ''; return (chunk) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop().slice(-4000);
      for (const line of lines) {
        r.log.push(line.slice(0, 2000));
        if (READY.test(line)) r.state = r.state === 'starting' ? 'running' : r.state;
        const join_ = CAME_OR_WENT.exec(line);
        if (join_) r.players[join_[2] === 'joined' ? 'add' : 'delete'](join_[1]);
        for (const w of [...r.waiting]) if (w.match.test(line)) { r.waiting.splice(r.waiting.indexOf(w), 1); w.done(true); }
      }
      if (r.log.length > LOG_LINES) r.log.splice(0, r.log.length - LOG_LINES);
    }; };
    child.stdout.setEncoding('utf8').on('data', reader());
    child.stderr.setEncoding('utf8').on('data', reader());
    child.stdin.on('error', () => {});
    r.gone = new Promise((done) => {
      let over = false;
      const end = async (code) => {
        if (over) return; over = true;
        if (r.box) {
          r.state = 'stopping'; r.players.clear();
          try {
            if (await r.box.runs(id)) r.log.push(`The connection to ${m.host} ended. The server may still run there.`);
            else { r.log.push(`Bringing the files back from ${nameOf(m.host)}.`); await bring(id, r.box); r.log.push('The files are back.'); }
          } catch (e) { r.log.push(`The files are still on ${nameOf(m.host)}: ${e.message}`); }
        }
        if (running.get(id) === r) running.delete(id);
        for (const w of r.waiting.splice(0)) w.done(false);
        r.ended = { code, asked: Boolean(r.stopAsked), log: r.log };
        last.set(id, r.ended);
        rm(at(id, 'server.pid'), { force: true }).finally(done);
      };
      child.once('error', (e) => { r.log.push(e.message); void end(-1); });
      child.once('close', (code) => void end(code));
    });
    last.delete(id);
    if (child.pid) await write(at(id, 'server.pid'), String(child.pid));
  });
  const last = new Map();

  /** Takes the files of a server from the other computer in place of the ones here. Whole, or not at all. */
  async function bring(id, box, keep = false) {
    const fresh = at(id, 'files.new'), old = at(id, 'files.old');
    if (!existsSync(at(id, 'files')) && existsSync(old)) await rename(old, at(id, 'files')); // cut short between the two last time
    await rm(fresh, { recursive: true, force: true }); await mkdir(fresh);
    await box.fetch(id, fresh);
    if (!existsSync(join(fresh, 'server.jar'))) refuse('The files that came back are not complete, so the ones here were left as they are.', '攞返嚟嘅檔案唔齊，所以呢度嗰啲冇郁過。');
    await rm(old, { recursive: true, force: true }); await rename(at(id, 'files'), old);
    try { await rename(fresh, at(id, 'files')); } catch (e) { await rename(old, at(id, 'files')); throw e; }
    await rm(old, { recursive: true, force: true });
    if (!keep) await save({ ...(await meta(id)), away: false });
  }
  /** After a lost connection, or when the app was closed: stops the server there and brings its files back. */
  const bringBack = (id) => only(id, 'bring', async () => {
    const m = await meta(id); if (running.has(id)) refuse('Stop the server first.', '要停咗個伺服器先。'); if (!m.away) return;
    const box = boxesOf(m); await box.end(id); await bring(id, box);
  });
  /** Gives up on what is there, and goes on with the files as they are here. */
  const useOwn = (id) => only(id, 'bring', async () => { const m = await meta(id); if (running.has(id)) refuse('Stop the server first.', '要停咗個伺服器先。'); await save({ ...m, away: false }); });
  /** One of a server's small files, from where the newest one is. */
  const small = async (id, file) => { const r = running.get(id); if (r?.box) { const t = await r.box.read(id, file); if (t !== undefined) return t; } return readFile(at(id, 'files', file), 'utf8'); };

  const live = (id) => running.get(id) ?? refuse('The server is not running.', '伺服器冇行緊。');

  function send(id, command) {
    const r = live(id);
    if (typeof command !== 'string' || !command.trim() || command.length > 1000 || /[\0\r\n]/.test(command)) refuse('Type one command on one line.', '打一句指令，唔好分行。');
    r.child.stdin.write(`${command.trim().replace(/^\//, '')}\n`);
  }

  /** Asks the server to save and stop. Ending it at once is allowed only after a wait. */
  async function stop(id, force = false) {
    await meta(id);
    const r = live(id);
    if (force) {
      if (!r.stopAsked || Date.now() - r.stopAsked < forceAfter) refuse(`Ask it to stop first, and give it ${forceAfter / 1000} seconds to save.`, `先叫佢停，畀 ${forceAfter / 1000} 秒佢儲存。`);
      { const m = await meta(id); if (m.where && m.where !== 'here') await boxesOf(m).kill(id); }
      r.child.kill('SIGKILL');
      await r.gone;
      return;
    }
    r.stopAsked ??= Date.now();
    r.state = 'stopping';
    r.child.stdin.write('stop\n');
  }

  async function restart(id) {
    const r = live(id);
    // Stopping and then finding the start refused would leave the server off.
    if (busy.has(id)) refuse('Something else is being done to this server. Wait for it to finish.', '呢個伺服器仲做緊第二樣嘢，等佢做完先。');
    await stop(id);
    const late = await Promise.race([r.gone.then(() => false), new Promise((d) => setTimeout(d, forceAfter, true).unref())]);
    if (late) refuse('The server is still saving. Start it again when it has stopped.', '伺服器仲儲存緊，停咗先再開。');
    await start(id);
  }

  async function view(id) {
    const m = await meta(id);
    const r = running.get(id);
    const ended = r ? undefined : last.get(id);
    return { ...(await summary(m)), since: r?.since, stopAsked: r?.stopAsked, forceAfter, fetchingJava, image: fetchingImage?.name, crashed: Boolean(ended && !ended.asked && ended.code !== 0), log: (r?.log ?? ended?.log ?? []).slice(-200) };
  }

  /** Moves a stopped server in or out of Docker. Its files stay where they are. */
  const setWhere = (id, where) => only(id, 'where', async () => {
    const m = await meta(id);
    await still(id);
    const spot = placed(where);
    if (m.where === 'docker' && await boxes.runs(id)) refuse('A container of this server still runs. Stop it first.', '呢個伺服器嘅容器仲行緊，先停咗佢。');
    if (m.where === 'far' && spot.host !== m.host) await boxesOf(m).forget(id).catch(() => {});
    await save({ ...m, ...spot });
    // An open door moves along with its server.
    if (doors.has(id)) { await closeDoor(id); await openDoor(id); }
  });

  async function properties(id) {
    await meta(id);
    const path = at(id, 'files', 'server.properties');
    try { return { text: await small(id, 'server.properties'), path }; }
    catch (e) {
      if (e.code === 'ENOENT') return { text: '', path };
      return refuse('The settings file cannot be read, so it will not be written.', '讀唔到設定檔，所以唔會寫落去。');
    }
  }
  const settings = async (id) => ({ values: parse((await properties(id)).text), known: KNOWN, running: (await state(id)) !== 'stopped' });
  const setSettings = (id, values) => only(id, 'settings', async () => {
    // A running server writes this file itself and would undo the change.
    await still(id);
    if (!values || typeof values !== 'object' || Array.isArray(values)) refuse('There is nothing to change.', '冇嘢要改。');
    const { text, path } = await properties(id);
    const next = change(text, values);
    await write(path, next);
    const port = Number(parse(next)['server-port']);
    if (port) await save({ ...(await meta(id)), port });
    return settings(id);
  });

  async function players(id) {
    await meta(id);
    const names = async (file) => {
      try { return JSON.parse(await small(id, file)).map((p) => p.name).filter(Boolean); }
      catch { return []; }
    };
    return { online: [...(running.get(id)?.players ?? [])], allowed: await names('whitelist.json'), ops: await names('ops.json'), banned: await names('banned-players.json') };
  }

  /** The server itself looks the name up and writes its lists, so it has to be running. */
  function player(id, action, name) {
    if (!Object.hasOwn(PLAYER_ACTIONS, action)) refuse('That is not a player action.', '冇呢個玩家動作。');
    if (!PLAYER.test(name ?? '')) refuse('A player name is 3 to 16 letters, digits or underscores.', '玩家名係 3 至 16 個英文字母、數字或者底線。');
    if (running.get(id)?.state !== 'running') refuse('Start the server first: it keeps the player lists.', '要開咗伺服器先，玩家名單係佢管嘅。');
    send(id, `${PLAYER_ACTIONS[action]} ${name}`);
  }

  /** Turns the server's own whitelist on or off, now when it runs and otherwise for the next start. */
  async function whitelist(id, on) {
    await meta(id);
    if (running.get(id)?.state === 'running') {
      send(id, `whitelist ${on ? 'on' : 'off'}`);
      for (let i = 0; i < 40; i++) { if (parse((await properties(id)).text)['white-list'] === String(on)) return; await new Promise((d) => setTimeout(d, 100)); }
      refuse('The server did not confirm it. The console shows what it said.', '伺服器冇確認，睇下主控台佢講咗乜。');
    }
    await setSettings(id, { 'white-list': String(on) });
  }

  /* The approval door: a second port that gives a one-time code to someone who is not on the whitelist. */
  const doors = new Map(); // id -> { door, at, tunnel, address }
  const doorFile = async (id) => { try { return JSON.parse(await readFile(at(id, 'door.json'), 'utf8')); } catch { return { on: false, port: 25566, pagePort: 25580, history: [] }; } };
  const people = async (id, file) => { try { return JSON.parse(await small(id, file)).filter((p) => p?.name); } catch { return []; } };
  const lists = async (id) => ({ allowed: await people(id, 'whitelist.json'), ops: await people(id, 'ops.json'), banned: await people(id, 'banned-players.json') });

  async function openDoor(id) {
    const m = await meta(id);
    const d = await doorFile(id);
    const own = {
      port: m.port, lists: () => lists(id),
      note: (n) => { void only_(id, async () => { const now = await doorFile(id); now.history = [{ at: new Date().toISOString(), what: n.what, name: n.name }, ...now.history].slice(0, 200); await write(at(id, 'door.json'), JSON.stringify(now, null, 1)); }); },
      // The server looks the name up itself. It counts only when its own file holds this very account.
      approve: async (who) => {
        if (running.get(id)?.state !== 'running') throw new Error('not running');
        send(id, `whitelist add ${who.name}`);
        for (let i = 0; i < 80; i++) { if ((await people(id, 'whitelist.json')).some((p) => p.uuid?.toLowerCase() === who.id)) return true; await new Promise((r) => setTimeout(r, 100)); }
        return false;
      },
    };
    // A server that lives in Docker has its door there too.
    const door = m.where === 'docker' ? boxes.door({ ...own, id, folder: at(id, 'door'), name: m.name }) : createDoor({ ...own, ...(m.where === 'far' ? { host: nameOf(m.host) } : {}), name: () => m.name, fetcher });
    const o = { door, at: await door.start(d.port, d.pagePort) };
    doors.set(id, o);
    door.onEnd?.(() => { if (doors.get(id) !== o) return; void closeTunnel(id); doors.delete(id); void only_(id, async () => write(at(id, 'door.json'), JSON.stringify({ ...(await doorFile(id)), problem: 'The container of the door has ended. Open the door again.', problemZh: '個門嘅容器停咗。再開門啦。' }, null, 1))); });
  }
  // One write at a time to the door's own file.
  let writing = Promise.resolve();
  const only_ = (_id, fn) => (writing = writing.then(fn, fn).catch(() => {}));

  async function closeTunnel(id) { const o = doors.get(id); o?.tunnel?.kill(); if (o) { o.tunnel = undefined; o.address = undefined; } }
  async function closeDoor(id) { await closeTunnel(id); const o = doors.get(id); doors.delete(id); await o?.door.stop(); }

  async function doorView(id) {
    const m = await meta(id);
    await writing; // what just happened is in the answer
    const d = await doorFile(id);
    const o = doors.get(id);
    const values = parse((await properties(id)).text);
    const near = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
    return {
      on: d.on, open: Boolean(o), problem: d.on && !o ? d.problem ?? null : null, problemZh: d.problemZh, port: d.port, pagePort: d.pagePort, serverPort: m.port, near, codes: o?.door.codes.count() ?? 0,
      tunnel: Boolean(o?.tunnel), address: o?.address, whitelist: values['white-list'] === 'true', verified: values['online-mode'] !== 'false', history: d.history,
    };
  }
  async function setDoor(id, { on, port, pagePort }) {
    const m = await meta(id);
    const v = await doorView(id);
    for (const p of [port, pagePort]) if (!(Number.isInteger(p) && p >= 1024 && p <= 65535)) refuse('The port is a number from 1024 to 65535.', '埠號要喺 1024 至 65535 之間。');
    if (new Set([m.port, port, pagePort]).size < 3) refuse('The server, the door and the page each need a port of their own.', '伺服器、個門同網頁要各自用唔同嘅埠。');
    if (on && !v.verified) refuse('This server does not check accounts with Mojang, so a name proves nothing and codes stay off. Add players by hand instead.', '呢個伺服器唔同 Mojang 核對帳戶，個名證明唔到係邊個，所以用唔到碼。請自己加玩家。');
    if (on && !v.whitelist) refuse('Turn the whitelist on first.', '開咗白名單先。');
    await closeDoor(id);
    let problem, zh;
    if (on) try { await write(at(id, 'door.json'), JSON.stringify({ ...(await doorFile(id)), port, pagePort }, null, 1)); await openDoor(id); } catch (e) { problem = e.code === 'EADDRINUSE' ? `Port ${e.port} is used by something else.` : e.message; zh = e.code === 'EADDRINUSE' ? `埠 ${e.port} 已經有嘢用緊。` : undefined; }
    await only_(id, async () => write(at(id, 'door.json'), JSON.stringify({ ...(await doorFile(id)), on: on && !problem, port, pagePort }, null, 1)));
    if (problem) refuse(problem, zh ?? problem);
    return doorView(id);
  }
  async function openDoors() {
    for (const id of await readdir(root()).catch(() => [])) {
      if (!ID.test(id) || doors.has(id) || !(await doorFile(id)).on) continue;
      await openDoor(id).catch((e) => only_(id, async () => write(at(id, 'door.json'), JSON.stringify({ ...(await doorFile(id)), problem: e.message }, null, 1))));
    }
  }
  /** Cloudflare's free quick tunnel, only when asked. It reaches the visitor page and nothing else. */
  async function setTunnel(id, on) {
    const o = doors.get(id) ?? refuse('Open the door first.', '開咗個門先。');
    await closeTunnel(id);
    if (!on) return;
    await bring().need('cloudflared').catch((e) => refuse(e.message, e.message));
    const child = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${o.at.page}`], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    o.tunnel = child;
    const address = await new Promise((done) => {
      let said = '';
      child.stderr.setEncoding('utf8').on('data', (d) => { said = (said + d).slice(-20_000); const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(said); if (m) done(m[0]); });
      child.on('error', () => done(null)); child.on('close', () => { if (o.tunnel === child) { o.tunnel = undefined; o.address = undefined; } done(null); });
      setTimeout(done, 40_000, null).unref();
    });
    if (!address) { await closeTunnel(id); refuse('cloudflared gave no address. Try again, or share the page another way.', 'cloudflared 冇畀到地址。再試下，或者用第二個方法分享個網頁。'); }
    o.address = address;
  }

  const backupNow = (id, why) => only(id, 'backup', async () => {
    await meta(id);
    const level = parse((await properties(id)).text)['level-name'];
    if (level && !worldInside(level)) refuse('The world folder named in the settings is not inside what a backup copies, so no backup was made.', '設定入面個世界資料夾唔喺備份會抄嘅範圍，所以冇做備份。');
    const s = await state(id);
    if (s !== 'stopped' && s !== 'running') refuse('Back up when the server is fully running or stopped.', '伺服器行定或者停咗先好備份。');
    if (s === 'stopped') await still(id);
    if (s === 'stopped') return backup.make(at(id, 'files'), at(id, 'backups'), new Date(), why);
    const r = live(id);
    const saved = new Promise((done) => {
      const w = { match: SAVED, done };
      r.waiting.push(w);
      setTimeout(done, saveWait, false).unref();
    });
    try {
      send(id, 'save-off');
      send(id, 'save-all flush');
      if (!(await saved)) refuse('The server did not say the game was saved, so no backup was made.', '伺服器冇話儲存好，所以冇做備份。');
      if (r.box) await bring(id, r.box, true);
      return await backup.make(at(id, 'files'), at(id, 'backups'), new Date(), why);
    } finally { if (running.get(id) === r) send(id, 'save-on'); }
  });

  const restore = (id, name) => only(id, 'restore', async () => {
    await meta(id);
    await still(id);
    return backup.restore(at(id, 'files'), at(id, 'backups'), name);
  });

  /** A change to the worlds: the server is stopped and a checked backup is made before anything moves. `prepare` refuses what cannot be done, then gives the change itself. */
  const changeWorlds = (id, prepare) => only(id, 'worlds', async () => {
    await meta(id);
    await still(id);
    const level = (await levelName(id));
    if (!worldInside(level)) refuse('The world folder named in the settings is not inside what a backup copies, so nothing was changed.', '設定入面個世界資料夾唔喺備份會抄嘅範圍，所以乜都冇改。');
    const apply = await prepare(level);
    const saved = await backup.make(at(id, 'files'), at(id, 'backups'));
    await apply();
    return { backup: saved.name };
  });
  const levelName = async (id) => parse((await properties(id)).text)['level-name'] || 'world';
  async function setLevel(id, name) {
    const { text, path } = await properties(id);
    await write(path, change(text, { 'level-name': name }));
  }

  async function worldList(id) {
    await meta(id);
    return worlds.list(at(id, 'files'), await levelName(id));
  }

  const useWorld = (id, name) => changeWorlds(id, () => {
    worlds.existing(at(id, 'files'), name);
    return () => setLevel(id, name);
  });

  const renameWorld = (id, from, to) => changeWorlds(id, async (level) => {
    await worlds.check(at(id, 'files'), from, to);
    return async () => {
      await worlds.move(at(id, 'files'), from, to);
      if (from === level) await setLevel(id, to);
    };
  });

  /** Add-ons change like worlds do: server stopped, everything checked, a backup, then the change. */
  const changeAddons = (id, prepare) => only(id, 'add-ons', async () => {
    const m = await meta(id);
    await still(id);
    const apply = await prepare(m);
    const saved = await backup.make(at(id, 'files'), at(id, 'backups'));
    return { backup: saved.name, changed: await apply() };
  });

  /** One piece of a world ZIP, written where the host's own copy ends. A piece at 0 starts again. */
  const receive = (id, offset, data) => only(id, 'upload', async () => {
    await meta(id);
    const path = at(id, 'incoming.zip');
    const have = offset === 0 ? 0 : (await stat(path).catch(() => ({ size: 0 }))).size;
    if (offset !== have) refuse('The upload lost its place. Choose the file again.', '上載斷咗位，再揀過個檔。');
    const fh = await open(path, offset === 0 ? 'w' : 'r+');
    let end = offset;
    try {
      for await (const chunk of data instanceof Uint8Array ? [data] : data) {
        if (end + chunk.length - offset > MAX_PIECE || end + chunk.length >= 0xffffffff) refuse('That world ZIP is too large.', '個世界 ZIP 太大。');
        await fh.write(chunk, 0, chunk.length, end);
        end += chunk.length;
      }
    } finally { await fh.close(); }
    return { received: end };
  });

  const addWorld = (id, name) => {
    const work = at(id, 'incoming');
    return changeWorlds(id, async () => {
      const zipped = at(id, 'incoming.zip');
      if (!existsSync(zipped)) refuse('Choose a ZIP file first.', '要揀咗 ZIP 檔先。');
      let parts;
      try { parts = await worlds.open(at(id, 'files'), zipped, name, work); } finally { await rm(zipped, { force: true }); }
      return async () => { for (const part of parts) await rename(join(work, part), at(id, 'files', part)); };
    // The id is checked inside, so the folder is only cleared for a server that exists.
    }).finally(() => (ID.test(id ?? '') ? rm(work, { recursive: true, force: true }) : undefined));
  };

  const downloads = new Map(); // one-use download tickets: token -> { path, name, until }
  const exportWorld = (id, name) => only(id, 'pack', async () => {
    await meta(id);
    await still(id);
    worlds.existing(at(id, 'files'), name);
    const path = at(id, 'exports', `${name}.zip`);
    await mkdir(at(id, 'exports'), { recursive: true });
    await worlds.pack(at(id, 'files'), name, path);
    const token = randomBytes(24).toString('base64url');
    for (const [k, v] of downloads) if (v.until < Date.now()) downloads.delete(k);
    downloads.set(token, { path, name: `${name}.zip`, until: Date.now() + 60_000 });
    return { url: `/bridge/minecraft-download/${token}`, name: `${name}.zip`, path };
  });

  async function scheduleView(id) {
    await meta(id);
    const { restartAt, backupAt, keep, last } = await schedule.read(at(id));
    return { restartAt, backupAt, keep, last, zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }
  const setSchedule = (id, choice) => only(id, 'schedule', async () => {
    await meta(id);
    await schedule.write(at(id), schedule.chosen(await schedule.read(at(id)), choice, new Date()));
  });

  const JOB = {
    // A server that is off stays off: the schedule restarts, it does not start.
    restart: async (id) => { if (running.get(id)?.state !== 'running') return false; await restart(id); },
    backup: async (id) => {
      await backupNow(id, 'schedule');
      await backup.prune(at(id, 'backups'), (await schedule.read(at(id))).keep);
    },
  };

  /* New worlds. Mojang's own server makes them in a folder apart, so this server may run meanwhile. */
  const reading = new Map(); // version -> its facts being read
  const making = new Map(); // id -> what the page is told
  const factsFolder = (version) => join(root(), 'versions', version);

  async function versionFacts(id) {
    const m = await meta(id);
    if (!reading.has(m.version)) reading.set(m.version, (async () => {
      const folder = factsFolder(m.version);
      const jar = join(folder, 'server.jar');
      await mkdir(folder, { recursive: true });
      const need = existsSync(jar) ? 0 : (await catalogue.download(m.version, jar, fetcher)).java;
      if (need) await write(join(folder, 'java'), String(need));
      return facts(folder, await javas.need(await javaOf(m.version)));
    })().finally(() => reading.delete(m.version)));
    return reading.get(m.version);
  }
  const javaOf = async (version) => Number(await readFile(join(factsFolder(version), 'java'), 'utf8').catch(() => 0)) || 17;

  async function newWorld(id, world) {
    const m = await meta(id);
    if (making.get(id)?.state === 'working') refuse('A world is being made for this server already.', '呢個伺服器已經整緊一個世界。');
    if (!m.eula) refuse('Read and accept the Minecraft licence first.', '要睇同同意 Minecraft 授權條款先。');
    if (!world || typeof world !== 'object') refuse('There is nothing to make.', '冇嘢要整。');
    const name = String(world.name ?? '').trim();
    const to = await generate.destination(world.to, name);
    if (to.kind === 'server') { await still(id); if (existsSync(at(id, 'files', name))) refuse(`Something is already called ${name}.`, `已經有嘢叫 ${name}。`); }
    const plan = generate.design(await versionFacts(id), world);
    const stopper = new AbortController();
    const now = { state: 'working', step: 'start', done: 0, total: plan.area.width * plan.area.depth, name, since: Date.now(), stopper };
    making.set(id, now);
    now.end = (async () => {
      const stage = at(id, 'making');
      let result;
      try {
        await rm(stage, { recursive: true, force: true });
        await mkdir(stage, { recursive: true });
        await copyFile(join(factsFolder(m.version), 'server.jar'), join(stage, 'server.jar'));
        await generate.make({ stage, plan, java: await javas.need(await javaOf(m.version)), memoryMb: m.memoryMb, signal: stopper.signal, tell: (p) => Object.assign(now, p), look });
        now.step = 'copy';
        if (to.kind === 'server') {
          // The server may have been started since. The world is kept as a ZIP then, not lost.
          if (busy.has(id) || (await state(id)) !== 'stopped') {
            await mkdir(at(id, 'exports'), { recursive: true });
            const kept = { kind: 'zip', path: at(id, 'exports', `${name}-${Date.now()}.zip`) };
            await generate.deliver(stage, name, kept);
            now.path = kept.path;
          } else await changeWorlds(id, async () => { await worlds.free(at(id, 'files'), name); return () => rename(join(stage, 'world'), at(id, 'files', name)); });
        } else { await generate.deliver(stage, name, to); now.path = to.path; }
        result = { state: 'done' };
      } catch (e) { result = { state: stopper.signal.aborted ? 'stopped' : 'failed', error: e.message, errorZh: e.zh }; }
      // Said only once its folder is gone, because the next world uses the same one.
      await rm(stage, { recursive: true, force: true }).catch(() => {});
      Object.assign(now, result, { ended: Date.now() });
    })();
    return true;
  }
  const newWorldView = (id) => { const w = making.get(id); if (!w) return null; const { stopper: _s, end: _e, ...rest } = w; return { ...rest, now: Date.now() }; };

  let ticking = false;
  /** Does what is due. A server that is busy is tried again at the next tick. */
  async function tick(now = new Date()) {
    if (ticking) return;
    ticking = true;
    try {
      for (const id of await readdir(root()).catch(() => [])) {
        if (!ID.test(id)) continue;
        // Backup first, so a restart at the same time does not get in its way.
        for (const job of ['backup', 'restart']) {
          if (busy.has(id) || !schedule.due(await schedule.read(at(id)), job, now)) continue;
          let result;
          try { result = (await JOB[job](id)) === false ? { ok: true, skipped: true } : { ok: true }; }
          catch (e) { result = { ok: false, error: e.message, errorZh: e.zh }; }
          const s = await schedule.read(at(id));
          schedule.mark(s, job, now);
          s.last[job] = { at: now.toISOString(), ...result };
          await schedule.write(at(id), s);
        }
      }
    } finally { ticking = false; }
  }
  let timer;

  async function run(op) {
    switch (op.op) {
      case 'mc-status': { const j = await javas.have(); return { java: j.version, own: j.command !== 'java' && !fixed, fetching: fetchingJava, image: fetchingImage?.name, docker: op.docker ? await boxes.state() : undefined, folder: root() }; }
      case 'mc-versions': return catalogue.listed(catalogue.KINDS.includes(op.kind) ? op.kind : 'vanilla', fetcher);
      case 'mc-list': return all();
      case 'mc-create': return create(op);
      case 'mc-download': return fetchFile(op.id);
      case 'mc-accept': return accept(op.id, op.accept);
      case 'mc-start': return start(op.id);
      case 'mc-where': return setWhere(op.id, op.where);
      case 'mc-bring': return bringBack(op.id);
      case 'mc-own-files': return useOwn(op.id);
      case 'mc-stop': return stop(op.id, op.force === true);
      case 'mc-restart': return restart(op.id);
      case 'mc-view': return view(op.id);
      case 'mc-command': await meta(op.id); return send(op.id, op.command);
      case 'mc-settings': return settings(op.id);
      case 'mc-settings-set': return setSettings(op.id, op.values);
      case 'mc-players': return players(op.id);
      case 'mc-player': await meta(op.id); return player(op.id, op.action, op.name);
      case 'mc-worlds': return worldList(op.id);
      case 'mc-world-use': return useWorld(op.id, op.name);
      case 'mc-world-rename': return renameWorld(op.id, op.from, op.to);
      case 'mc-world-piece': return receive(op.id, op.offset, op.data);
      case 'mc-world-add': return addWorld(op.id, op.name);
      case 'mc-world-export': return exportWorld(op.id, op.name);
      case 'mc-new-world-choices': return shown(await versionFacts(op.id));
      case 'mc-new-world': return newWorld(op.id, op.world);
      case 'mc-new-world-view': await meta(op.id); return newWorldView(op.id);
      case 'mc-new-world-stop': await meta(op.id); making.get(op.id)?.stopper.abort(new Error('Stopped.')); return null;
      case 'mc-whitelist': return whitelist(op.id, op.on === true);
      case 'mc-door': return doorView(op.id);
      case 'mc-door-set': return setDoor(op.id, op);
      case 'mc-door-forget': await meta(op.id); doors.get(op.id)?.door.codes.forget(); return null;
      case 'mc-door-tunnel': await meta(op.id); return setTunnel(op.id, op.on === true);
      case 'mc-addons': return addons.list(await meta(op.id), at(op.id));
      case 'mc-addon-search': return addons.search(await meta(op.id), op.query, fetcher);
      case 'mc-addon-install': return changeAddons(op.id, (m) => addons.plan(m, at(m.id), op.project, fetcher));
      case 'mc-addon-turn': return changeAddons(op.id, (m) => addons.turn(m, at(m.id), op.file, op.on === true));
      case 'mc-addon-remove': return changeAddons(op.id, (m) => addons.remove(m, at(m.id), op.file));
      case 'mc-schedule': return scheduleView(op.id);
      case 'mc-schedule-set': return setSchedule(op.id, op);
      case 'mc-backups': await meta(op.id); return backup.list(at(op.id, 'backups'));
      case 'mc-backup': return backupNow(op.id);
      case 'mc-restore': return restore(op.id, op.backup);
      default: return refuse('That action is not allowed.', '唔准做呢個動作。');
    }
  }

  return {
    async action(op) {
      try { return { ok: true, output: JSON.stringify((await run(op)) ?? null) }; }
      catch (e) {
        if (e instanceof Refusal) return { ok: false, output: '', error: e.message, errorZh: e.zh };
        return { ok: false, output: '', error: e instanceof Error ? e.message : String(e) };
      }
    },
    running: () => running.size,
    tick,
    startSchedules(every = 30_000) {
      timer ??= setInterval(() => void tick().catch((e) => console.error(`Scheduled server jobs: ${e.message}`)), every);
      timer.unref();
      void openDoors();
    },
    piece: (id, offset, data) => receive(id, offset, data),
    /** Takes a download ticket (once), or null. */
    takeDownload(token) {
      const t = downloads.get(token);
      downloads.delete(token);
      return t && t.until >= Date.now() ? t : null;
    },
    /** When the host closes, ask every server to save and stop, and wait a while for them. */
    async shutdown() {
      clearInterval(timer);
      timer = undefined;
      await Promise.all([...doors.keys()].map((id) => closeDoor(id).catch(() => {})));
      for (const w of making.values()) w.stopper.abort(new Error('Stopped.'));
      const all_ = [...running.entries()];
      for (const [id] of all_) await stop(id).catch(() => {});
      await Promise.race([Promise.all([...all_.map(([, r]) => r.gone), ...[...making.values()].map((w) => w.end)]), new Promise((d) => setTimeout(d, 30_000).unref())]);
    },
  };
}

let shared;
export const hostMinecraft = () => (shared ??= createManager());
