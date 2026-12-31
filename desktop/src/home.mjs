// The way to a host in the own network while everything else goes through a VPN. It connects to private addresses only,
// and that is checked at the moment of connecting, so neither a name that changed its mind nor a redirect gets out.
import { lookup as system } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, buildConnector, fetch as go } from 'undici';
import { privateIp } from '@material-storage/core/vpn';

const out = () => Object.assign(new Error('That address is not in your own network, so nothing was sent there beside the VPN.'), { code: 'outside' });
export function createHome({ lookup: ask = system } = {}) {
  const lookup = async (name) => (await ask(name, { all: true })).map((x) => x.address);
  const connect = buildConnector({ lookup: (name, o, done) => { ask(name, { ...o, all: true }).then((l) => { if (!l.length || !l.every((x) => privateIp(x.address))) throw out(); if (o.all) done(null, l); else done(null, l[0].address, l[0].family); }).catch((e) => done(e)); } });
  const agent = new Agent({ connections: 32, headersTimeout: 120_000, bodyTimeout: 120_000, connect: (o, done) => { const h = o.hostname.replace(/^\[|\]$/g, ''); if (isIP(h) && !privateIp(h)) { done(out(), null); return; } connect(o, done); } });
  return { lookup, fetch: (url, o) => go(url, { ...o, dispatcher: agent }).catch((e) => { throw e.cause?.code === 'outside' ? e.cause : e; }), close: () => agent.destroy() };
}
