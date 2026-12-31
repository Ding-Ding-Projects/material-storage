// What a site gets when some of its pages are only for people who sign in: a list of them that holds no
// password, only what one can be checked against, and visits that end by themselves.
export const PEOPLE = `// Who may open the closed pages. Passwords are never kept, only a scrypt sum of each.
//   node people.mjs add NAME      reads the password from the keyboard or a pipe
//   node people.mjs remove NAME
//   node people.mjs list
//   node people.mjs hash NAME     prints the line for the PEOPLE variable, where nothing can be kept in a file
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(resolve(process.env.DATA_DIR || 'data'), 'people.json');
const sum = (word, salt) => new Promise((ok, no) => scrypt(word.normalize('NFKC'), Buffer.from(salt, 'hex'), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k))));
const mine = async () => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } };
export const people = async () => ({ ...JSON.parse(process.env.PEOPLE || '{}'), ...await mine() });
const entry = async (word) => { const salt = randomBytes(16).toString('hex'); return { salt, sum: (await sum(word, salt)).toString('hex') }; };
const keep = async (l) => { await mkdir(dirname(file), { recursive: true }); await writeFile(file + '.new', JSON.stringify(l, null, 1), { mode: 0o600 }); await rename(file + '.new', file); };

const NOBODY = { salt: '00'.repeat(16), sum: '00'.repeat(32) };
const visits = new Map(), LASTS = 12 * 60 * 60 * 1000;
/** Starts a visit when the name and the password fit. An unknown name takes as long as a wrong password. */
export async function enter(name, word) {
  const l = await people(), known = Object.hasOwn(l, name), one = known ? l[name] : NOBODY;
  const fits = timingSafeEqual(await sum(String(word).slice(0, 1000), one.salt), Buffer.from(one.sum, 'hex'));
  if (!known || !fits) return '';
  if (visits.size > 10000) visits.clear();
  const id = randomBytes(32).toString('base64url');
  visits.set(id, { name, sum: one.sum, until: Date.now() + LASTS });
  return id;
}
const idOf = (req) => /(?:^|;\\s*)visit=([\\w-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
/** Whose visit this is. It ends when the person is taken off the list or gets another password. */
export async function visitor(req) {
  const id = idOf(req), v = id && visits.get(id);
  if (!v) return '';
  if (v.until < Date.now() || (await people())[v.name]?.sum !== v.sum) { visits.delete(id); return ''; }
  return v.name;
}
export const leave = (req) => { visits.delete(idOf(req)); };
export const cookie = (req, id) => 'visit=' + id + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (id ? LASTS / 1000 : 0) + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, ...rest] = process.argv.slice(2), name = rest.join(' ').trim();
  const typed = async () => { let s = ''; for await (const c of process.stdin) { s += c; if (process.stdin.isTTY && s.includes('\\n')) break; } s = s.replace(/\\r?\\n$/, ''); if (s.length < 8) throw new Error('A password has at least 8 characters.'); return s; };
  try {
    if (what === 'list') { console.log(JSON.stringify(Object.keys(await people()))); process.exit(0); }
    if (!/^[\\p{L}\\p{N}][\\p{L}\\p{N} ._@-]{0,59}$/u.test(name)) throw new Error('Give a name of letters, numbers, spaces and . _ @ -');
    if (what === 'add') { const e = await entry(await typed()); await keep({ ...await mine(), [name]: e }); console.log('Added'); }
    else if (what === 'remove') { const l = await mine(); if (!Object.hasOwn(l, name)) throw new Error('There is nobody with that name in the file.'); delete l[name]; await keep(l); console.log('Removed'); }
    else if (what === 'hash') console.log(JSON.stringify({ [name]: await entry(await typed()) }));
    else throw new Error('Say add, remove, list or hash.');
    process.exit(0);
  } catch (e) { console.error(e.message); process.exit(1); }
}
`;
