// Google sign-in, and the one key file in the person's own Drive. docs/GOOGLE-SIGN-IN.md says why it is done this way.
// The normal browser opens Google's page and answers to this device at 127.0.0.1. Only `drive.file` is asked for,
// so the app sees nothing in a Drive but the files it made itself.
import { b64, unb64, utf8 } from '../bytes.js';
import { random } from '../sodium.js';
import { AccountError, ask } from './errors.js';

const DRIVE = 'https://www.googleapis.com/auth/drive.file', SCOPES = `openid email ${DRIVE}`;
export const KEY_NAME = 'Material Storage key (keep this)', NOTE_NAME = 'Read me: what this is', FOLDER = 'Material Storage';
const NOTE = `This folder belongs to the app Material Storage.

The file "${KEY_NAME}" opens your locked files when you sign in with Google.
Do not delete it, do not change it, and do not share it with anyone.
Anyone who gets into this Google account can open your files with it.

If it is gone, your recovery key still opens everything.
`;
const WORDS = {
  offline: 'Google could not be reached. Check the connection.',
  refused: 'Google did not accept that. Try again.',
  no: 'Google said no, or the page was closed. Nothing was changed.',
  drive: 'The app needs the box for its own files in Google Drive. Try again and leave it ticked.',
  again: 'Sign in with Google again.',
  full: 'Your Google Drive is full, so the key could not be put there.',
};
export const googleFault = (code, more) => new AccountError(`google-${code}`, WORDS[code], more);
const url64 = (b) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** `sites` is for tests: { auth, token, api, upload }. */
export function googleDoor({ clientId, clientSecret, sites = {}, fetch = (...a) => globalThis.fetch(...a), now = Date.now }) {
  if (!clientId) throw new AccountError('setup', 'Google sign-in is not ready in this version.');
  const at = { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/drive/v3', upload: 'https://www.googleapis.com/upload/drive/v3', ...sites };
  const go = (url, o) => ask(fetch, url, o).catch((e) => { throw e.code === 'offline' ? googleFault('offline', { cause: e }) : e; });
  const form = (x) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(x).toString() });
  const keys = { client_id: clientId, ...(clientSecret ? { client_secret: clientSecret } : {}) };
  const passes = (o, refresh) => ({ access: o.access_token, refresh: o.refresh_token ?? refresh, id: o.id_token, until: now() + (Number(o.expires_in ?? 3600) - 120) * 1000 });

  /** The page to open, and what turns its answer into passes. */
  async function begin(back) {
    const verifier = url64(random(48)), state = url64(random(24)), challenge = url64(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(verifier))));
    const page = `${at.auth}?${new URLSearchParams({ ...{ client_id: clientId }, redirect_uri: back, response_type: 'code', scope: SCOPES, code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'select_account' })}`;
    return {
      page, state,
      async finish({ code, error }) {
        if (error || !code) throw googleFault('no', { reason: error });
        const res = await go(at.token, form({ ...keys, code, code_verifier: verifier, redirect_uri: back, grant_type: 'authorization_code' }));
        if (!res.ok) throw googleFault('refused', { status: res.status }); const o = await res.json();
        if (!String(o.scope ?? '').split(' ').includes(DRIVE)) throw googleFault('drive');
        return passes(o);
      },
    };
  }
  /** `pass` is changed in place when it was too old. */
  async function fresh(pass) {
    if (pass.access && pass.until > now()) return pass.access; if (!pass.refresh) throw googleFault('again');
    const res = await go(at.token, form({ ...keys, refresh_token: pass.refresh, grant_type: 'refresh_token' }));
    if (!res.ok) throw googleFault(res.status >= 500 ? 'offline' : 'again'); Object.assign(pass, passes(await res.json(), pass.refresh)); return pass.access;
  }
  async function drive(pass, url, o = {}) {
    const res = await go(url, { ...o, headers: { authorization: `Bearer ${await fresh(pass)}`, ...o.headers } });
    if (res.ok || res.status === 404) return res; if (res.status === 401) throw googleFault('again');
    const why = await res.json().then((x) => x?.error?.errors?.[0]?.reason ?? '', () => ''); throw googleFault(why === 'storageQuotaExceeded' ? 'full' : 'refused', { status: res.status, reason: why });
  }
  const find = async (pass, props) => {
    const q = [...Object.entries(props).map(([key, value]) => `appProperties has { key='${key}' and value='${value}' }`), 'trashed = false'].join(' and ');
    return (await (await drive(pass, `${at.api}/files?${new URLSearchParams({ q, fields: 'files(id,webViewLink,createdTime)', orderBy: 'createdTime desc', pageSize: '20' })}`)).json()).files ?? [];
  };
  const FIELDS = 'id,webViewLink';
  const make = async (pass, about, content) => {
    const line = `ms${url64(random(18))}`, body = `--${line}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${line}\r\ncontent-type: text/plain; charset=UTF-8\r\n\r\n${content}\r\n--${line}--`;
    return (await drive(pass, `${at.upload}/files?uploadType=multipart&fields=${FIELDS}`, { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${line}` }, body })).json();
  };
  const remove = async (pass, id) => { await drive(pass, `${at.api}/files/${encodeURIComponent(id)}`, { method: 'DELETE' }); };

  return {
    begin,
    /** Every key of this vault that lies in the Drive, the newest first. */
    async keysFor(pass, vault) {
      const out = [];
      for (const f of await find(pass, { ms: 'key', vault })) {
        const res = await drive(pass, `${at.api}/files/${encodeURIComponent(f.id)}?alt=media`), o = res.ok ? await res.json().catch(() => null) : null; let key; try { key = unb64(o?.key ?? ''); } catch { /* somebody wrote in it */ }
        if (o?.vault === vault && key?.length === 32) out.push({ id: f.id, link: f.webViewLink, key });
      }
      return out;
    },
    /** Puts a key there, reads it back, and only then says so. */
    async putKey(pass, vault, key) {
      let folder = (await find(pass, { ms: 'folder' }))[0];
      if (!folder) {
        folder = await (await drive(pass, `${at.api}/files?fields=${FIELDS}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder', appProperties: { ms: 'folder' } }) })).json();
        await make(pass, { name: NOTE_NAME, parents: [folder.id], mimeType: 'text/plain', appProperties: { ms: 'note' } }, NOTE);
      }
      const f = await make(pass, { name: KEY_NAME, parents: [folder.id], mimeType: 'text/plain', appProperties: { ms: 'key', vault } }, JSON.stringify({ app: 'Material Storage', v: 1, vault, key: b64(key), about: 'This opens your locked files. Do not delete it and do not share it.' }, null, 1));
      const back = await drive(pass, `${at.api}/files/${encodeURIComponent(f.id)}?alt=media`), o = back.ok ? await back.json().catch(() => null) : null;
      if (o?.key !== b64(key)) throw googleFault('refused'); return { id: f.id, folder: folder.webViewLink };
    },
    remove,
    async folder(pass) { return (await find(pass, { ms: 'folder' }))[0]?.webViewLink; },
  };
}
