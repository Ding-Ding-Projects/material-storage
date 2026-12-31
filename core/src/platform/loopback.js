// Where Google's page answers to: a door on this computer only, open for one sign-in and a few minutes.
import { createServer } from 'node:http';
import { AccountError } from '../accounts/errors.js';

const PAGE = (ok) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Material Storage</title>
<style>body{font:18px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;padding:16px;text-align:center;color-scheme:light dark}</style>
<main><h1>${ok ? 'Go back to Material Storage' : 'Nothing was changed'}</h1><p>${ok ? 'You can close this page.' : 'You can close this page and try again in the app.'}</p><p lang="zh-HK">${ok ? '返去 Material Storage 就得，呢版可以閂。' : '乜都冇改到。閂咗呢版，喺程式再試過。'}</p></main></html>`;

/** Gives { address, answer(state), close }. Answers that do not carry the right `state` are turned away. */
export async function loopback({ signal, minutes = 10 } = {}) {
  let want, done, fail; const got = new Promise((ok, no) => { done = ok; fail = no; }); got.catch(() => {});
  const server = createServer((req, res) => {
    const say = (status, body) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' }).end(body);
    let url; try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return say(400, ''); }
    if (req.method !== 'GET' || url.pathname !== '/' || !want || url.searchParams.get('state') !== want) return say(404, '');
    const code = url.searchParams.get('code'), error = url.searchParams.get('error'); say(200, PAGE(!!code && !error)); want = undefined; done({ code, error });
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  const timer = setTimeout(() => fail(new AccountError('google-no', 'Google did not answer in time. Try again.')), minutes * 60_000); timer.unref?.();
  const close = () => { clearTimeout(timer); server.close(); };
  signal?.addEventListener('abort', () => { fail(new AccountError('stopped', 'Stopped.')); close(); }, { once: true });
  return { address: `http://127.0.0.1:${server.address().port}`, answer: (state) => { want = state; return got; }, close };
}
