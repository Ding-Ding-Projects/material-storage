// Reads the servers somebody saved in PuTTY, out of the text that Windows writes when that part of its registry is exported.
const name = (x) => { try { return decodeURIComponent(x); } catch { return x; } };
/** The same shape as `readConfig` gives back. */
export function readPutty(text) {
  const all = []; let got;
  for (const line of String(text).split(/\r?\n/)) {
    const head = /^\[.*\\PuTTY\\Sessions\\([^\\\]]+)\]$/i.exec(line.trim()); if (head) { all.push((got = { name: name(head[1]), v: {} })); continue; } if (/^\[/.test(line)) { got = undefined; continue; }
    const m = /^"((?:[^"\\]|\\.)*)"=(?:"((?:[^"\\]|\\.)*)"|dword:([0-9a-f]{1,8}))\s*$/i.exec(line); if (m && got) got.v[m[1].toLowerCase()] = m[3] !== undefined ? parseInt(m[3], 16) : m[2].replace(/\\(.)/g, '$1');
  }
  const hosts = [], left = new Set();
  for (const { name: n, v } of all) {
    const at = String(v.hostname ?? '').trim(), cut = at.lastIndexOf('@'); if (!at || (v.protocol && v.protocol !== 'ssh')) { if (at) left.add(`${n}: ${v.protocol}`); continue; }
    const doors = String(v.portforwardings ?? '').split(',').map((x) => /^[46]?([LRD])(?:([^=]*):)?(\d+)(?:=(.*):(\d+))?$/.exec(x.trim())).filter(Boolean).map(([, k, host, port, to, far]) => ({ kind: k === 'L' ? 'here' : k === 'R' ? (to ? 'there' : 'socks-there') : 'socks', from: { host: host || undefined, port: Number(port) }, to: to ? { host: to, port: Number(far) } : undefined })).filter((d) => d.to || /socks/.test(d.kind));
    const kind = { 2: 'socks', 3: 'http' }[v.proxymethod]; if (v.proxymethod && !kind) left.add(`${n}: proxy`);
    hosts.push({ name: n, host: cut < 0 ? at : at.slice(cut + 1), port: v.portnumber || 22, user: (cut < 0 ? '' : at.slice(0, cut)) || v.username || '', jumps: [], keyFiles: v.publickeyfile ? [v.publickeyfile] : [], certificateFiles: [], forwardAgent: !!v.agentfwd, x11: !!v.x11forward, keepalive: (v.pinginterval ?? 0) * 60 + (v.pingintervalsecs ?? 0) || undefined, start: v.remotecommand || undefined, proxy: kind && v.proxyhost ? { kind, host: v.proxyhost, port: v.proxyport || (kind === 'http' ? 8080 : 1080), user: v.proxyusername || undefined } : undefined, doors });
  }
  return { hosts, left: [...left] };
}
