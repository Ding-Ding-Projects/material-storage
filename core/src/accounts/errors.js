// What can go wrong at an account host, in words for a person. `code` is for the app.
export class AccountError extends Error { constructor(code, message, more = {}) { super(message); this.name = 'AccountError'; this.code = code; Object.assign(this, more); } }
const WORDS = {
  offline: 'The account host could not be reached. Check the connection.',
  wrong: 'That email and password do not belong together.',
  taken: 'There is an account with this email already. Sign in instead.',
  'signed-out': 'You are signed out. Sign in again.',
  behind: 'Another device changed the account a moment ago.',
  wait: 'Too many tries. Wait a little and try again.',
  closed: 'This host takes no new accounts without an invitation.',
  invite: 'That invitation does not work any more.',
  link: 'That link from the email does not work any more. Ask for a new one.',
  email: 'That is not an email address.',
  open: 'That address has no https, so the sign-in could be read on the way. Nothing was sent. Use its https address, or its address in your own network.',
  'google-used': 'That Google account belongs to another account here already.',
  setup: 'This account host is not set up yet.',
};
export const fault = (code, more) => new AccountError(code, WORDS[code] ?? 'The account host did not accept that.', more);
/** One request with a time limit. An answer that does not come is "offline". */
export async function ask(fetch, url, { ms = 20_000, ...o } = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...o, signal: c.signal }); } catch (e) { throw e.code === 'open' ? e : fault('offline', { cause: e }); } finally { clearTimeout(t); }
}
