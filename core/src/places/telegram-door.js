// The way to Telegram itself, through mtcute, a library that speaks Telegram's own protocol. This file is only loaded when
// somebody connects Telegram. It signs in, makes the private group, and sends and fetches files in that group alone.
import { BaseTelegramClient, Long, MemoryStorage, TelegramClient, WebCryptoProvider, WebSocketTransport } from '@mtcute/web';
import { randomLong } from '@mtcute/web/utils.js';
import { ABOUT, TITLE } from './telegram.js';

const CHUNK = 512 << 10, bad = (code, text) => Object.assign(new Error(text), { code });
const is = (e, ...l) => l.some((t) => String(e?.text ?? e?.message).includes(t));
export async function openTelegram({ app, session, wasm, socket, device = 'Material Storage', system = 'computer', client }) {
  const c = client ?? new TelegramClient({ client: new BaseTelegramClient({ apiId: Number(app.id), apiHash: app.hash, storage: new MemoryStorage(), crypto: new WebCryptoProvider(wasm ? { wasmInput: await wasm() } : undefined), transport: new WebSocketTransport(socket ? { ws: socket } : undefined), logLevel: 0, updates: false, initConnectionOptions: { deviceModel: device, appVersion: 'Material Storage', systemVersion: system, systemLangCode: 'en', langCode: 'en', langPack: '' } }), disableUpdates: true });
  if (session) await c.importSession(session, true);
  const call = (o, signal) => c.call(o, { abortSignal: signal, floodSleepThreshold: 5000 });
  async function finished() { const me = await c.getMe(); return { session: await c.exportSession(), user: [me.firstName, me.lastName].filter(Boolean).join(' ') || me.username || 'Telegram' }; }
  const peerOf = (x) => ({ _: 'inputPeerChannel', channelId: x.id, accessHash: x.accessHash }), chanOf = (p) => ({ _: 'inputChannel', channelId: p.channelId, accessHash: p.accessHash });
  const fileOf = (m) => { const d = m?._ === 'message' && m.media?._ === 'messageMediaDocument' && m.media.document?._ === 'document' ? m.media.document : null, n = d?.attributes.find((a) => a._ === 'documentAttributeFilename')?.fileName; return n ? { id: m.id, name: n, size: Number(d.size), doc: d } : null; };
  return {
    // ---- Signing in. None of these can open a new account. ----
    /** Shows a code that the person scans in Telegram on a phone: Settings, Devices, Link a device. */
    async scan({ show, password, signal }) { await c.signInQr({ onUrlUpdated: (url, until) => show({ url, until: +until }), password, invalidPasswordCallback: () => { password.wrong = true; }, abortSignal: signal }); return finished(); },
    async phone({ number, code, password, signal }) {
      const s = await c.sendCode({ phone: number, abortSignal: signal }).catch((e) => { throw is(e, 'PHONE_NUMBER') ? bad('number', 'Telegram does not know that number. Type it with the country, such as +1.') : e; }); if (s?.phoneCodeHash === undefined) return finished();
      for (;;) { const t = await code({ by: String(s.type ?? ''), length: s.length }); try { await c.signIn({ phone: number, phoneCodeHash: s.phoneCodeHash, phoneCode: t, abortSignal: signal }); return await finished(); } catch (e) {
        if (is(e, 'PHONE_CODE_INVALID', 'PHONE_CODE_EMPTY')) { code.wrong = true; continue; } if (is(e, 'PHONE_CODE_EXPIRED')) throw bad('late', 'That code has run out. Start again for a new one.'); if (is(e, 'UNOCCUPIED', 'SIGN_UP', 'signUp')) throw bad('number', 'There is no Telegram account with that number. Make one in Telegram first.'); if (!is(e, 'SESSION_PASSWORD_NEEDED')) throw e; break; } }
      for (;;) try { await c.checkPassword({ password: await password(), abortSignal: signal }); return await finished(); } catch (e) { if (!is(e, 'PASSWORD_HASH_INVALID')) throw e; password.wrong = true; }
    },
    /** Leaves the account again: the sign-in of this device is gone at Telegram too. */
    signOut: async () => { await call({ _: 'auth.logOut' }).catch(() => {}); await c.destroy().catch(() => {}); },
    close: () => c.destroy().catch(() => {}),
    // ---- The group ----
    /** A new group with nobody else in it. The invitation is only for other devices of the same person: whoever used it would still have to be let in. */
    async make(signal) {
      const r = await call({ _: 'channels.createChannel', megagroup: true, title: TITLE, about: ABOUT }, signal), x = r.chats[0], peer = peerOf(x), v = await call({ _: 'messages.exportChatInvite', peer, requestNeeded: true, title: 'My other devices' }, signal); return { group: String(x.id), invite: v.link.split('+').pop().split('/').pop() };
    },
    /** The files of one group, and of nothing else. Telegram is asked about that group by its invitation, so the list of chats stays unread. */
    async at({ group, invite }, signal) {
      const r = await call({ _: 'messages.checkChatInvite', hash: invite }, signal); if (r._ !== 'chatInviteAlready' || String(r.chat.id) !== group) throw new Error('CHANNEL_PRIVATE'); const peer = peerOf(r.chat), channel = chanOf(peer);
      const one = async (id, s) => { const m = await call({ _: 'channels.getMessages', channel, id: [{ _: 'inputMessageID', id }] }, s); return fileOf(m.messages?.[0]); };
      return {
        async files({ after = 0, signal: s } = {}) { const out = []; for (let offset = 0; ;) { const h = await call({ _: 'messages.getHistory', peer, offsetId: offset, offsetDate: 0, addOffset: 0, limit: 100, maxId: 0, minId: after, hash: Long.ZERO }, s), l = h.messages ?? []; for (const m of l) { const f = fileOf(m); if (f) out.push({ id: f.id, name: f.name, size: f.size }); } if (l.length < 100) return out; offset = Math.min(...l.map((m) => m.id)); } },
        async send(name, bytes, { signal: s } = {}) { const up = await c.uploadFile({ file: bytes, fileName: name, fileMime: 'application/octet-stream', fileSize: bytes.length, abortSignal: s }), u = await call({ _: 'messages.sendMedia', peer, silent: true, message: '', randomId: randomLong(), media: { _: 'inputMediaUploadedDocument', file: up.inputFile, mimeType: 'application/octet-stream', forceFile: true, attributes: [{ _: 'documentAttributeFilename', fileName: name }] } }, s), m = (u.updates ?? []).map((x) => x.message).find((x) => fileOf(x)?.name === name), id = m?.id ?? u.id; if (!id) throw new Error('The answer of Telegram holds no message.'); return { id, name, size: bytes.length }; },
        async read(id, from, to, { signal: s } = {}) { const f = await one(id, s); if (!f) return null; const b = new Uint8Array(Math.max(0, to - from)), location = { _: 'inputDocumentFileLocation', id: f.doc.id, accessHash: f.doc.accessHash, fileReference: f.doc.fileReference, thumbSize: '' }; for (let at = from; at < to;) { const n = Math.min(to, (Math.floor(at / CHUNK) + 1) * CHUNK) - at, x = await c.downloadChunk({ location, dcId: f.doc.dcId, offset: at, limit: n, abortSignal: s }); b.set(x.subarray(0, n), at - from); if (!x.length) throw new Error('Telegram sent an empty piece.'); at += n; } return b; },
        remove: async (id, { signal: s } = {}) => { await call({ _: 'channels.deleteMessages', channel, id }, s); },
      };
    },
  };
}
