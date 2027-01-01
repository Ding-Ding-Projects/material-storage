// Reads the SSH settings a person already has, so that nothing has to be typed again.
/** The words of a line: quotes hold spaces together, and a # starts a remark. */
function words(line) { const l = []; for (const m of line.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(#.*$)|([^\s"'#]\S*)/g)) { if (m[3] !== undefined) break; l.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] ?? m[4]); } return l; }
const fits = (pattern, name) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i').test(name);
/** The usual ways to write a proxy as a command: nc -x, ncat --proxy, connect -S or -H. */
const proxyOf = (c) => { const t = c?.join(' ') ?? '', m = /(?:^|\/)nc(?:\.openbsd)?\s.*?-x\s*([^\s:]+):(\d+)/.exec(t) ?? /(?:^|\/)ncat\s.*?--proxy[= ]([^\s:]+):(\d+)/.exec(t) ?? /(?:^|\/)connect(?:-proxy)?(?:\.exe)?\s.*?-[SH]\s*([^\s:]+):(\d+)/.exec(t); return m ? { kind: /-X\s*connect|--proxy-type[= ]http|(?:^|\s)-H\s/.test(t) || (/ncat/.test(m[0]) && !/--proxy-type[= ]socks5/.test(t)) ? 'http' : 'socks', host: m[1], port: Number(m[2]) } : undefined; };
const time = (v) => { const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(v ?? ''); return m ? (Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0) : 0; };
/** What an OpenSSH config says about each server in it, and what could not be taken over. */
export function readConfig(text) {
  const blocks = [{ names: ['*'], set: [] }], left = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*([A-Za-z]\w*)(?:\s*=\s*|\s+)(.*)$/.exec(line); if (!m) continue; const k = m[1].toLowerCase(), v = words(m[2]); if (!v.length) continue;
    if (k === 'host') { blocks.push({ names: v, set: [] }); continue; } if (k === 'match') { blocks.push({ names: v[0] === 'all' ? ['*'] : [], set: [] }); if (v[0] !== 'all') left.add('Match'); continue; } if (k === 'include') { left.add(`Include ${v.join(' ')}`); continue; }
    blocks.at(-1).set.push([k, v]);
  }
  const hosts = [];
  for (const name of new Set(blocks.flatMap((b) => b.names).filter((n) => !/[*?!]/.test(n)))) {
    const got = {}, add = {}; for (const b of blocks) { if (b.names.some((n) => n.startsWith('!') && fits(n.slice(1), name)) || !b.names.some((n) => !n.startsWith('!') && fits(n, name))) continue; for (const [k, v] of b.set) if (/^(identityfile|certificatefile|localforward|remoteforward|dynamicforward|setenv)$/.test(k)) (add[k] ??= []).push(v); else got[k] ??= v; }
    const one = (k) => got[k]?.[0], is = (k) => /^(yes|ask|force|auto)$/i.test(one(k) ?? ''), host = (one('hostname') ?? name).replace(/%h/g, name).replace(/%%/g, '%'), ends = (v) => { const [a, b] = [v[0], v[1]].map((x) => { const m = /^(?:\[?([^\]]*)\]?:)?(\d+)$/.exec(x ?? ''); return m ? { host: m[1] || undefined, port: Number(m[2]) } : x ? { path: x } : undefined; }); return { from: a, to: b }; };
    const doors = [...(add.localforward ?? []).map((v) => ({ kind: 'here', ...ends(v) })), ...(add.remoteforward ?? []).map((v) => ({ kind: v[1] ? 'there' : 'socks-there', ...ends(v) })), ...(add.dynamicforward ?? []).map((v) => ({ kind: 'socks', ...ends(v) }))];
    for (const k of Object.keys(got)) if (/^(proxycommand|gssapi|tunnel|controlpath|kbdinteractivedevices|pkcs11provider|securitykeyprovider|canonical|localcommand)/.test(k) && !/^(no|none)$/i.test(one(k)) && !(k === 'proxycommand' && proxyOf(got[k]))) left.add(k === 'proxycommand' ? 'ProxyCommand' : k);
    hosts.push({ name, host, port: Number(one('port')) || 22, user: one('user') ?? '', jumps: one('proxyjump') && one('proxyjump') !== 'none' ? one('proxyjump').split(',') : [], keyFiles: (add.identityfile ?? []).map((v) => v[0]), certificateFiles: (add.certificatefile ?? []).map((v) => v[0]), forwardAgent: /^yes$/i.test(one('forwardagent') ?? ''), x11: is('forwardx11'), proxy: proxyOf(got.proxycommand), keepalive: time(one('serveraliveinterval')) || undefined, start: got.remotecommand && one('remotecommand') !== 'none' ? got.remotecommand.join(' ') : undefined, env: (add.setenv ?? []).flat().map((v) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]).filter(([k]) => k), old: [...(got.hostkeyalgorithms ?? []), ...(got.kexalgorithms ?? []), ...(got.ciphers ?? [])].some((v) => /ssh-dss|ssh-rsa\b|sha1|cbc|3des|arcfour/.test(v)) || undefined, doors });
  }
  return { hosts, left: [...left] };
}
