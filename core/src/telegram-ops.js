// Connecting Telegram: a code to scan or a phone number, then the private group. The sign-in of this device is kept on this
// device alone, locked with a key of the vault. The account record only knows which group it is.
import { PlaceError } from './places/memory.js';
import { told } from './places/telegram.js';

/** `app`: need, config, keep (this device's own locked drawer), places, addPlace, socket and way of the VPN, tell. */
export function telegramOps(app) {
  let flow = null, open = null; const load = app.load ?? ((o) => import('./places/telegram-door.js').then((m) => m.openTelegram(o))), ready = () => !!(app.config.telegram?.id && app.config.telegram?.hash), mine = () => app.places().find((p) => p.kind === 'telegram');
  const start = (session) => load({ app: app.config.telegram, session, wasm: app.wasm, socket: app.socket(), device: app.device, system: app.system });
  const shut = async () => { const o = open; open = null; const d = await o?.door.catch(() => null); await d?.close?.(); };
  /** This device's own way into the group, opened when it is first needed and again when the VPN came or went. */
  async function door(p) {
    const way = app.way(); if (open && (open.way !== way || open.group !== p.group)) await shut();
    open ??= { way, group: p.group, door: (async () => { const s = await app.keep.get('session'); if (!s || !ready()) return null; const t = await start(s); try { return Object.assign(await t.at({ group: p.group, invite: p.invite }), { close: t.close, signOut: t.signOut }); } catch (e) { await t.close(); throw e; } })() };
    const now = open; try { return await now.door; } catch (e) { if (open === now) open = null; const t = told(e); if (t.signIn && t.code !== 'group') await app.keep.forget('session'); throw t; }
  }
  /** One sign-in from its first step to the finished place. Questions wait in `flow` until the screen answers them. */
  function begin(how) {
    app.need(); if (!ready()) throw new PlaceError('Telegram is not ready in this version of the app yet.', { code: 'setup' }); flow?.stop.abort(); const f = (flow = { stop: new AbortController(), step: 'open' }), signal = f.stop.signal, tell = (o) => { if (flow === f) { Object.assign(f, { wrong: undefined }, o); app.tell(); } };
    const asks = (step, wrong) => { const q = (more = {}) => new Promise((ok, no) => { tell({ step, ...more, wrong: q.wrong ? wrong : undefined }); q.wrong = false; f.answer = ok; signal.addEventListener('abort', () => no(signal.reason), { once: true }); }); return q; }, password = asks('password', 'That is not the password of your Telegram account.'), code = asks('code', 'That is not the code.');
    void (async () => {
      let t; try {
        await shut(); t = await start(); signal.throwIfAborted(); const o = how.number ? await t.phone({ number: how.number, code, password, signal }) : await t.scan({ show: (x) => tell({ step: 'scan', ...x }), password, signal }); tell({ step: 'group' });
        const was = mine(); let g; if (was) try { await t.at({ group: was.group, invite: was.invite }, signal); g = { group: was.group, invite: was.invite }; } catch (e) { if (!/CHANNEL_|INVITE_/.test(String(e.text ?? e.message))) throw e; } g ??= await t.make(signal);
        await app.keep.put('session', o.session); await app.addPlace({ kind: 'telegram', group: g.group, invite: g.invite, name: o.user, ...(was && was.group !== g.group ? { instead: was.id } : {}) }); if (flow === f) flow = null; app.tell(); await t.close();
      } catch (e) { await (signal.aborted ? t?.signOut?.() ?? undefined : t?.close()); if (flow !== f) return; if (signal.aborted) flow = null; else { const x = e.code ? e : told(e); tell({ step: 'failed', url: undefined, wrong: x.message }); } app.tell(); }
    })();
    return {};
  }
  const answer = (step, v) => { if (flow?.step !== step || !flow.answer) throw new Error('Nothing is waiting for that.'); const ok = flow.answer; flow.answer = undefined; ok(v); flow.step = 'open'; app.tell(); return {}; };
  return {
    door, shut, ready, stop: () => { flow?.stop.abort(); flow = null; void shut(); },
    /** This device leaves the account at Telegram as well. */
    async forget() { const d = await open?.door.catch(() => null); open = null; if (d) await d.signOut(); else { const s = await app.keep.get('session'); if (s && ready()) await start(s).then((t) => t.signOut()).catch(() => {}); } await app.keep.forget('session'); },
    ops: {
      telegram: async () => ({ ready: ready(), here: !!(await app.keep.get('session')), flow: flow && { step: flow.step, url: flow.url, until: flow.until, by: flow.by, length: flow.length, wrong: flow.wrong } }),
      'telegram.scan': () => begin({}),
      'telegram.phone': ({ number }) => { const n = String(number ?? '').replace(/[\s().-]/g, '').replace(/^00/, '+'); if (!/^\+\d{7,15}$/.test(n)) throw new PlaceError('Type the number with the country, such as +1 555 0100.'); return begin({ number: n }); },
      'telegram.code': ({ code }) => answer('code', String(code ?? '').replace(/\D/g, '')), 'telegram.password': ({ password }) => answer('password', String(password ?? '')),
      'telegram.stop': () => { flow?.stop.abort(); flow = null; app.tell(); return {}; },
    },
  };
}
