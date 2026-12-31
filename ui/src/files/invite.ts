// The link in the code that another device scans: the address of the host and the email, never the password.
const loop = (host: string) => /^(localhost|127\..*|\[?::1\]?)$/.test(host);
/** Empty when another device could not reach that address. */
export function inviteLink(base: string, email: string): string { try { const u = new URL(base); return loop(u.hostname) ? '' : `${u.origin}/#in=${encodeURIComponent(email)}`; } catch { return ''; } }
/** The email of such a link, or nothing. */
export function readInvite(hash: string): string { const m = /^#in=([^&#]{3,300})$/.exec(hash); try { const e = m ? decodeURIComponent(m[1]) : ''; return /^[^\s@<>]+@[^\s@<>]+$/.test(e) ? e : ''; } catch { return ''; } }
