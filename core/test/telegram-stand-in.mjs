// Telegram in small, behind the library that speaks its protocol. Each request is first written the way it would go out, so a
// wrong or a missing field fails here as it would at Telegram. It writes down what it gets, and keeps to the one group.
import { __tlWriterMap, TlBinaryWriter } from '@mtcute/web/utils.js';
import { Long } from '@mtcute/web';
import { openTelegram } from '../src/places/telegram-door.js';
export function telegramStandIn({ phone = '+15550100', code = '24680', password = 'my telegram word' } = {}) {
  const s = { got: [], groups: new Map(), sessions: new Set(), names: [], page: 100, wait: 0, scanned: null, next: 1, twice: 0 }, rpc = (text) => Object.assign(new Error(text), { text }); let n = 0;
  const chatOf = (g, mine = true) => ({ _: 'channel', id: g.id, accessHash: Long.fromNumber(mine ? 77 : 1), title: g.title });
  function client() {
    let me = null; const up = new Map();
    const check = (o) => { const b = TlBinaryWriter.serializeObject(__tlWriterMap, o); s.got.push({ line: o._, headers: '', body: Buffer.from(b) }); s.names.push(o._); return b; }, signed = () => { if (!me || !s.sessions.has(me)) throw rpc('AUTH_KEY_UNREGISTERED'); }, enter = () => { me = `session ${++n}`; s.sessions.add(me); };
    return {
      async importSession(x) { me = x; }, async exportSession() { return me; }, async destroy() { up.clear(); }, async getMe() { signed(); return { firstName: 'Pat', lastName: 'Example', username: 'pat' }; },
      async signInQr(o) { o.onUrlUpdated('tg://login?token=AAAA', new Date(Date.now() + 30_000)); await new Promise((ok, no) => { s.scanned = ok; o.abortSignal?.addEventListener('abort', () => no(o.abortSignal.reason), { once: true }); }); for (;;) { if (await o.password() === password) break; await o.invalidPasswordCallback(); } enter(); },
      async sendCode(o) { if (o.phone !== phone) throw rpc('PHONE_NUMBER_INVALID'); return { type: 'app', length: 5, phoneCodeHash: 'h' }; }, async signIn(o) { if (o.phoneCode !== code) throw rpc('PHONE_CODE_INVALID'); throw rpc('SESSION_PASSWORD_NEEDED'); }, async checkPassword(o) { if (o.password !== password) throw rpc('PASSWORD_HASH_INVALID'); enter(); },
      async uploadFile(o) { signed(); const id = Long.fromNumber(++n); up.set(id.toString(), Buffer.from(o.file)); s.got.push({ line: `upload ${o.fileName} ${o.fileMime}`, headers: '', body: Buffer.from(o.file) }); return { inputFile: { _: 'inputFile', id, parts: 1, name: o.fileName, md5Checksum: '' }, size: o.file.length }; },
      async downloadChunk(o) { signed(); if (o.limit > 1 << 20) throw new Error('too large'); if (Math.floor(o.offset / (1 << 20)) !== Math.floor((o.offset + o.limit - 1) / (1 << 20))) throw rpc('LIMIT_INVALID'); for (const g of s.groups.values()) for (const m of g.list) if (m.media.document.id.eq(o.location.id)) return new Uint8Array(m.bytes.subarray(o.offset, o.offset + o.limit)); throw rpc('FILE_ID_INVALID'); },
      async call(o) {
        check(o); if (s.wait) { const e = rpc(`FLOOD_WAIT_${s.wait}`); e.seconds = s.wait; throw e; } if (o._ === 'auth.logOut') { s.sessions.delete(me); return {}; } signed(); const of = (c) => { const g = s.groups.get(c.channelId); if (!g || !c.accessHash.eq(77)) throw rpc('CHANNEL_INVALID'); return g; };
        if (o._ === 'channels.createChannel') { const g = { id: 1000 + ++n, title: o.title, list: [], invite: null, kind: o }; s.groups.set(g.id, g); return { _: 'updates', updates: [], users: [], chats: [chatOf(g)], date: 0, seq: 0 }; }
        if (o._ === 'messages.exportChatInvite') { const g = of(o.peer); g.invite = `inv${g.id}`; g.asks = o.requestNeeded; return { _: 'chatInviteExported', link: `https://t.me/+${g.invite}` }; }
        if (o._ === 'messages.checkChatInvite') { const g = [...s.groups.values()].find((x) => x.invite === o.hash); if (!g) throw rpc('INVITE_HASH_INVALID'); return { _: 'chatInviteAlready', chat: chatOf(g) }; }
        if (o._ === 'messages.getHistory') { const g = of(o.peer), l = g.list.filter((m) => m.id > o.minId && (!o.offsetId || m.id < o.offsetId)).sort((a, b) => b.id - a.id).slice(0, Math.min(o.limit, 100)); return { messages: l }; }
        if (o._ === 'channels.getMessages') return { messages: o.id.map((x) => of(o.channel).list.find((m) => m.id === x.id) ?? { _: 'messageEmpty', id: x.id }) };
        if (o._ === 'channels.deleteMessages') { const g = of(o.channel); g.list = g.list.filter((m) => !o.id.includes(m.id)); return { pts: 1, ptsCount: 1 }; }
        if (o._ === 'messages.sendMedia') { const g = of(o.peer), bytes = up.get(o.media.file.id.toString()), m = { _: 'message', id: s.next++, bytes, media: { _: 'messageMediaDocument', document: { _: 'document', id: Long.fromNumber(++n), accessHash: Long.ONE, fileReference: new Uint8Array(4), dcId: 2, size: bytes.length, attributes: o.media.attributes } } }; g.list.push(m); return { _: 'updates', updates: [{ _: 'updateNewChannelMessage', message: m }] }; }
        throw new Error(`Nobody should ask for ${o._}`);
      },
    };
  }
  return { s, phone, code, password, app: { id: 12345, hash: 'a'.repeat(32) }, open: (o) => openTelegram({ ...o, client: client() }) };
}
