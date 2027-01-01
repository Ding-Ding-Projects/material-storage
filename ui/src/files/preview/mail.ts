// An e-mail saved as a file: who wrote it, when, what it says, and the names of what came with it.
import { clip, damaged } from './source';

export interface Mail { head: [string, string][]; text?: string; html?: string; files: { name: string; size: number }[]; /** Pictures of its page that had no room. */ undrawn?: number; /** Part of it is left out of the drawing. */ over?: boolean }
const DEPTH = 8, PARTS = 100, HEADING = 16 << 10, BOUNDARY = 200;

const latin = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
function decode(s: string, charset: string): string {
  try { return new TextDecoder(charset || 'utf-8').decode(bytesOf(s)); } catch { return new TextDecoder().decode(bytesOf(s)); }
}
const quoted = (s: string) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
function base64(s: string): string {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  try { return atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0))); } catch { return ''; }
}
/** Words in a heading that carry their own character set: =?utf-8?B?...?= */
const heading = (v: string) => decode(v.slice(0, HEADING), 'utf-8').replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_m, cs: string, how: string, t: string) => decode(how.toLowerCase() === 'b' ? base64(t) : quoted(t.replace(/_/g, ' ')), cs));

function split(s: string): { head: Map<string, string>; body: string } {
  const gap = /\r?\n\r?\n/.exec(s), head = new Map<string, string>();
  for (const line of (gap ? s.slice(0, gap.index) : s).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([!-9;-~]+):([\s\S]*)$/.exec(line);
    if (m && !head.has(m[1].toLowerCase())) head.set(m[1].toLowerCase(), m[2].trim());
  }
  return { head, body: gap ? s.slice(gap.index + gap[0].length) : '' };
}
const param = (v: string, name: string) => { const m = new RegExp(`${name}\\*?=\\s*(?:"([^"]*)"|([^;]*))`, 'i').exec(v); return m ? (m[1] ?? m[2]).trim() : ''; };

export function readMail(bytes: Uint8Array): Mail {
  const top = split(latin(bytes));
  if (!['from', 'to', 'subject', 'date', 'received', 'mime-version'].some((k) => top.head.has(k))) throw damaged();
  const mail: Mail = { head: [], files: [] };
  for (const k of ['Subject', 'From', 'To', 'Cc', 'Date']) { const v = top.head.get(k.toLowerCase()); if (!v) continue;
    // Only the start of a very long one is decoded, and it is marked as cut.
    if (v.length > HEADING) mail.over = true;
    mail.head.push([k, v.length > HEADING ? `${heading(v)}…` : heading(v)]);
  }
  let parts = 0;
  const walk = (part: ReturnType<typeof split>, depth: number) => {
    if (++parts > PARTS || depth > DEPTH) { mail.over = true; return; }
    const type = part.head.get('content-type') ?? 'text/plain', how = (part.head.get('content-transfer-encoding') ?? '').trim().toLowerCase(), place = part.head.get('content-disposition') ?? '';
    const mark = param(type, 'boundary');
    if (/^multipart\//i.test(type) && mark && mark.length <= BOUNDARY) {
      for (const piece of part.body.split(`--${mark}`).slice(1)) { if (piece.startsWith('--') || parts > PARTS) break; walk(split(piece.replace(/^[ \t]*\r?\n/, '').replace(/\r?\n$/, '')), depth + 1); }
      return;
    }
    const raw = how === 'base64' ? base64(part.body) : how === 'quoted-printable' ? quoted(part.body) : part.body;
    const name = param(place, 'filename') || param(type, 'name');
    if (name || /^attachment/i.test(place) || !/^text\/(plain|html)/i.test(type)) { mail.files.push({ name: clip(heading(name) || type.split(';')[0]), size: raw.length }); return; }
    const text = decode(raw, param(type, 'charset'));
    // A message may give its words in more than one run.
    const into = /^text\/html/i.test(type) ? 'html' : 'text';
    mail[into] = mail[into] === undefined ? text : `${mail[into]}\n${text}`;
  };
  walk(top, 0);
  return mail;
}
