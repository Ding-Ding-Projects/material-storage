// The pieces that only the Proxmox boards use, on top of the kit of the feature boards.
import { readFileSync } from 'node:fs';
import * as K from '../features/kit.mjs';
const text = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
K.addIcons(JSON.parse(text('./icons.json')));
const { ic, page, head, tag } = K, own = text('./proxmox.css').trim();
/** A board with this folder's own look added to the shared one. */
export const board = (o) => K.board(o).replace('\n</style>', `\n${own}\n</style>`);

const LED = { on: '', off: 'off', y: 'y', r: 'r' };
export const led = (s = 'on') => `<span class="pvled ${LED[s]}" aria-hidden="true"></span>`;
const T = [['', 'home', 'All servers', 'Main', ''], ['in1', 'hub', 'Home cluster', 'Overview', '3'], ['in1', 'dns', 'pve1', 'Node', '41%'], ['in2', 'monitor', '100 files-nas', 'Machine', 'on'], ['in2', 'monitor', '101 windows-11', 'Machine', 'on'], ['in2', 'deployed_code', '110 web', 'Machine', 'on'], ['in1', 'dns', 'pve2', 'Node', '18%'], ['in2', 'monitor', '104 home-assistant', 'Machine', 'on'], ['in2', 'deployed_code', '112 database', 'Machine', 'on'], ['in1', 'dns', 'pve3', 'Node', '7%'], ['in2', 'monitor', '120 media', 'Machine', 'off'], ['in2', 'content_copy', '9000 debian-13', 'Machine', '']];
const S = [['hard_drive', 'Storage', 'Storage'], ['backup', 'Backups', 'Backups'], ['lan', 'Networks', 'Networks'], ['shield', 'Firewall', 'Firewall'], ['group', 'People and rights', 'People'], ['health_and_safety', 'Stays up', 'StaysUp'], ['receipt_long', 'Tasks and logs', 'Tasks'], ['bell', 'Notifications', 'Notify'], ['terminal', 'Every command', 'Commands']];
const tree = (on) => `<nav class="pvt" aria-label="Servers and machines">${T.map(([c, i, t, to, r]) => `<a class="${c}${t === on ? ' on' : ''}" href="${to}.dc.html"${t === on ? ' aria-current="page"' : ''}>${r === 'on' || r === 'off' ? led(r) : ''}${ic(i, 19)}<span class="el">${t}</span>${r && r !== 'on' && r !== 'off' ? `<small>${r}</small>` : ''}</a>`).join('')}<span class="tag2">The whole cluster</span>${S.map(([i, t, to]) => `<a class="${t === on ? 'on' : ''}" href="${to}.dc.html">${ic(i, 19)}<span class="el">${t}</span></a>`).join('')}</nav>`;
/** A page of the manager: the tree on one side, what is open beside it. */
export const pve = (on, body, o = {}) => page('dns', 'Proxmox', `<div class="pvx">${tree(on)}<main>${body}</main></div>`, o);
export const tabs = (label, names, at = 0) => `<nav class="pvtabs" aria-label="${label}">${names.map((n, i) => { const [t, icon, to] = [].concat(n); return `<a class="${i === at ? 'on' : ''}" href="${to ?? 'Machine'}.dc.html"${i === at ? ' aria-current="page"' : ''}>${icon ? ic(icon, 18) : ''}${t}</a>`; }).join('')}</nav>`;

/** Made-up curves, the same ones at every build. */
const curve = (seed, n, lo, hi) => { let s = seed, v = (lo + hi) / 2; return Array.from({ length: n }, () => { s = (s * 16807) % 2147483647; v = Math.min(hi, Math.max(lo, v + ((s / 2147483647) - 0.5) * (hi - lo) * 0.42)); return v; }); };
const d = (p, w, h) => p.map((v, i) => `${i ? 'L' : 'M'}${((i / (p.length - 1)) * w).toFixed(1)} ${(h - (v / 100) * h).toFixed(1)}`).join('');
export const spark = (seed, lo, hi, c = '--p') => { const p = curve(seed, 40, lo, hi); return `<svg class="gr" viewBox="0 0 200 56" preserveAspectRatio="none" aria-hidden="true"><path d="${d(p, 200, 56)}L200 56L0 56Z" fill="var(${c})" opacity=".16"></path><path d="${d(p, 200, 56)}" fill="none" stroke="var(${c})" stroke-width="2.500" vector-effect="non-scaling-stroke"></path></svg>`; };
export const meter = (name, big, small, seed, lo, hi, c) => `<div class="meter"><span class="sm mut">${name}</span><b>${big}</b><span class="sm mut">${small}</span>${spark(seed, lo, hi, c)}</div>`;
export const graph = (label, ...of) => `<svg class="graph" viewBox="0 0 600 168" preserveAspectRatio="none" role="img" aria-label="${label}"><path d="M0 42H600M0 84H600M0 126H600" stroke="var(--ln)" stroke-width="1" vector-effect="non-scaling-stroke"></path>${of.map(([seed, lo, hi, c]) => { const p = curve(seed, 72, lo, hi); return `<path d="${d(p, 600, 168)}L600 168L0 168Z" fill="var(${c})" opacity=".12"></path><path d="${d(p, 600, 168)}" fill="none" stroke="var(${c})" stroke-width="2.500" vector-effect="non-scaling-stroke"></path>`; }).join('')}</svg>`;
export const key = (c, t) => `<span class="row g6 sm"><span style="width: 14px; height: 4px; border-radius: 2px; background: var(${c})"></span>${t}</span>`;
export const kv = (...of) => `<dl class="kv">${of.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
export const on = tag('Running', 'g'), off = tag('Off');
/** Head of one machine: its name, how it is and the buttons that matter. */
export const machine = (right) => head('files-nas', `Virtual machine 100 on pve1, ${'up for 23 days'}`, ...right);
export * from '../features/kit.mjs';
