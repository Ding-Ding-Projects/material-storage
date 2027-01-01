// Forms made from what the server itself says it takes. A field that means a storage, a server, a network or a person
// becomes a list to pick from; a field made of parts becomes a small form of its own.
import { TemplateResult, nothing } from 'lit';
import { html } from '../../../words';
import { btn, iconBtn, plain, select, textField, toggle } from '../../../c';
import { tp } from '../../../i18n';
import { Modal, openModal } from '../../../modal';
import { api, Entry, entry, Field, fill, guests, nodes, Order, Params, PveError, Row, schema, storages } from './client';
import { label, wordsFor } from './labels';
import { run, Told } from './work';
import { note } from '../parts';

export interface Ctx { s: string; node?: string; vmid?: string | number; type?: 'qemu' | 'lxc' }
export type Values = Record<string, string>;
export const yes = (v: unknown): boolean => /^(1|yes|on|true)$/i.test(String(v ?? ''));
/** What a server answered, as the words of a form. */
export const asText = (v: unknown): string => (v === undefined || v === null ? '' : v === true ? '1' : v === false ? '0' : Array.isArray(v) ? v.map(asText).join(typeof v[0] === 'object' ? ';' : ',') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}=${asText(x)}`).join(',') : String(v));

// ---- Fields made of parts, such as `virtio=BC:24:11:00:00:01,bridge=vmbr0` ----
export function takeApart(fields: Field[], text: string): Values {
  const out: Values = {}, first = fields.find((f) => f.default_key); if (!text) return out;
  for (const p of text.split(',')) { const i = p.indexOf('='), k = i < 0 ? first?.n ?? '' : p.slice(0, i), v = i < 0 ? p : p.slice(i + 1), f = fields.find((x) => x.n === k); if (f?.alias) { out[f.alias] = v; if (f.keyAlias) out[f.keyAlias] = k; } else if (k) out[k] = v; } return out;
}
export function putTogether(fields: Field[], v: Values): string {
  const first = fields.find((f) => f.default_key), on = fields.filter((f) => !f.alias && v[f.n] !== undefined && v[f.n] !== ''); return [...on.filter((f) => f === first), ...on.filter((f) => f !== first)].map((f) => (f === first ? v[f.n] : `${f.n}=${v[f.n]}`)).concat(Object.entries(v).filter(([k, x]) => x !== '' && !fields.some((f) => f.n === k)).map(([k, x]) => `${k}=${x}`)).join(',');
}

// ---- Lists to pick from ----
type Pick = [string, string];
const rows = (s: string, path: string, params?: Params): Row[] | undefined => { const v = api<Row[]>(s, path, params).value; return Array.isArray(v) ? v : undefined; };
const from = (list: Row[] | undefined, key: string, more?: (r: Row) => string): Pick[] | undefined => list?.map((r) => { const m = more?.(r); return [String(r[key]), m ? `${r[key]}, ${m}` : String(r[key])]; });
/** What may lie at a storage, in words. */
export const CONTENT = (): Record<string, string> => ({ images: tp('Disks of virtual machines', '虛擬機磁碟'), rootdir: tp('Disks of containers', '容器磁碟'), iso: tp('Disc images', '光碟映像'), vztmpl: tp('System templates', '系統範本'), backup: tp('Backups', '備份'), snippets: tp('Snippets', '小段設定'), import: tp('Machines to bring in', '等匯入嘅機'), none: tp('Nothing', '冇') });
function picks(c: Ctx, f: Field): Pick[] | undefined {
  const s = c.s; if (f.enum) return f.enum.map((x) => [x, x]); const k = typeof f.format === 'string' ? f.format : '';
  switch (k) {
    case 'pve-node': case 'pve-node-list': case 'pve-ha-node-list': return nodes(s).map((n) => [n.node, n.node]);
    case 'pve-storage-id': case 'pve-storage-id-list': return f.n === 'name' || (f.n === 'storage' && !c.node && !f.optional) ? undefined : [...new Map(storages(s, c.node).map((x) => [x.storage, [x.storage, `${x.storage}, ${x.plugintype ?? ''}`] as Pick])).values()];
    case 'pve-vmid': case 'pve-vmid-list': return /^(newid|target-vmid)$/.test(f.n) ? undefined : guests(s).map((g) => [String(g.vmid), `${g.vmid} ${g.name}`]);
    case 'pve-ha-resource-or-vm-id': case 'pve-ha-resource-id-list': return guests(s).map((g) => { const id = `${g.type === 'qemu' ? 'vm' : 'ct'}:${g.vmid}`; return [id, `${g.vmid} ${g.name}`]; });
    case 'pve-bridge-id': return c.node ? [...(from(rows(s, `/nodes/${c.node}/network`, { type: 'any_bridge' }), 'iface', (r) => r.comments ?? r.cidr ?? '') ?? [])] : undefined;
    case 'pve-poolid': return f.optional || f.n === 'pool' ? from(rows(s, '/pools'), 'poolid', (r) => r.comment) : undefined;
    case 'pve-userid-list': return from(rows(s, '/access/users'), 'userid'); case 'pve-groupid-list': return from(rows(s, '/access/groups'), 'groupid', (r) => r.comment); case 'pve-roleid-list': return from(rows(s, '/access/roles'), 'roleid'); case 'pve-tokenid-list': return undefined; case 'pve-realm': return f.n === 'realm' && !f.optional ? undefined : from(rows(s, '/access/domains'), 'realm', (r) => r.comment);
    case 'pve-sdn-zone-id': return from(rows(s, '/cluster/sdn/zones'), 'zone', (r) => r.type); case 'pve-storage-content-list': return Object.entries(CONTENT()); case 'pve-fw-macro': return undefined;
  }
  const at = ({ macro: ['/cluster/firewall/macros', 'macro', 'descr'], zone: ['/cluster/sdn/zones', 'zone', 'type'], ipam: ['/cluster/sdn/ipams', 'ipam', 'type'], dns: ['/cluster/sdn/dns', 'dns', 'type'], reversedns: ['/cluster/sdn/dns', 'dns', 'type'], controller: ['/cluster/sdn/controllers', 'controller', 'type'], target: ['/cluster/notifications/targets', 'name', 'type'] } as Record<string, string[]>)[f.n];
  if (at && f.type !== 'integer' && !(f.n === 'ipam' && !f.optional && f.format) && !(f.n === 'zone' && !f.optional && f.format && !/vnet/.test(f.description ?? ''))) return from(rows(s, at[0]), at[1], (r) => String(r[at[2]] ?? '')); return undefined;
}
const many = (f: Field): boolean => (typeof f.format === 'string' && /-list$/.test(f.format) && !/iface-list|tag-list|attr-list|dns-name-list|address-list|string-list|ip-list|email-list|configid-list|pair-list/.test(f.format)) || (f.type === 'array' && !!f.items?.enum) || (f.n === 'target' && f.type === 'array');
const long = (f: Field): boolean => /^(description|data|body|sshkeys|ssh-public-keys|certificates|entries|consent-text|expression)$/.test(f.n) || (f.n === 'key' && /pem/.test(String(f.format)));
export const secret = (n: string): boolean => /^(password|cipassword|confirmation-password|secret|client-key|token|master-pubkey|encryption-key|eab-hmac-key|keyring)$/.test(n);
/** The server's own explanation, in one or two sentences. */
const hint = (f: Field): string => { const d = String(f.description ?? '').replace(/\s+/g, ' ').trim(); return d.length > 170 ? `${d.slice(0, d.indexOf('. ', 40) > 0 && d.indexOf('. ', 40) < 200 ? d.indexOf('. ', 40) + 1 : 165)}` : d; };

export function fieldView(c: Ctx, f: Field, v: Values, set: (n: string, x: string) => void, wrong?: string): TemplateResult {
  const now = v[f.n] ?? '', own1 = f.n === 'affinity' ? (f.enum ? tp('Together or apart', '一齊定分開') : tp('On which cores of the server', '用伺服器邊幾個核心')) : undefined, name = `${own1 ?? label(f.n, f.title)}${f.optional ? '' : ' *'}`, usual = f.default === undefined ? '' : String(f.default), help = hint(f), bad = wrong ? html`<p class="pv-wrong" role="alert" data-user-text>${wrong}</p>` : nothing;
  const wrap = (body: unknown, own = true): TemplateResult => html`<div class="pv-field ${wrong ? 'bad' : ''}">${body}${bad}${own && help ? html`<small class="muted"><code data-user-text>${f.n}</code> <span data-user-text>${help}</span></small>` : nothing}</div>`;
  if (Array.isArray(f.format) && f.format.length) { const parts = f.format.filter((p) => !p.alias), own = takeApart(f.format, now), fields = f.format; return html`<fieldset class="pv-parts ${wrong ? 'bad' : ''}"><legend>${label(f.n, f.title)} <code data-user-text>${f.n}</code></legend>${bad}<div class="pv-form">${parts.map((p) => fieldView(c, p, own, (n, x) => set(f.n, putTogether(fields, { ...own, [n]: x }))))}</div></fieldset>`; }
  if (f.type === 'boolean') return wrap(f.optional && !now ? select(name, '', [['', usual ? tp(`As the server does it (${yes(usual) ? 'yes' : 'no'})`, `跟伺服器（${yes(usual) ? '係' : '唔係'}）`) : tp('As the server does it', '跟伺服器')], ['1', tp('Yes', '係')], ['0', tp('No', '唔係')]], (x) => set(f.n, x)) : toggle(name, yes(now), (x) => set(f.n, x ? '1' : '0')));
  const list = f.type === 'array' && f.items?.enum ? f.items.enum.map((x): Pick => [x, x]) : picks(c, f);
  if (list && many(f)) { const has = new Set(now.split(/[,;\s]+/).filter(Boolean)); return wrap(html`<div class="pv-many" role="group" aria-label=${name}><span class="pv-lab">${name}</span><div class="pv-chips">${list.map(([x, w]) => html`<button type="button" class="pv-chip" aria-pressed=${String(has.has(x))} @click=${() => { if (has.has(x)) has.delete(x); else has.add(x); set(f.n, [...has].join(',')); }}>${w}</button>`)}${list.length ? nothing : html`<span class="muted">${tp('Nothing to pick from yet.', '未有嘢揀。')}</span>`}</div></div>`); }
  if (list && (list.length || f.enum)) return wrap(select(name, now, [...(f.optional || !now ? [['', f.optional ? (usual ? tp(`As the server does it (${usual})`, `跟伺服器（${usual}）`) : tp('Not set', '冇設定')) : tp('Pick one', '揀一個')] as Pick] : []), ...(now && !list.some(([x]) => x === now) ? [[now, now] as Pick] : []), ...list], (x) => set(f.n, x)));
  return wrap(textField(name, now, (x) => set(f.n, x), { type: secret(f.n) ? 'password' : f.type === 'integer' || f.type === 'number' ? 'number' : 'text', placeholder: usual || undefined, ...(long(f) ? { multiline: true, rows: 5 } : {}) }));
}

// ---- A whole form ----
export const skipped = new Set(['digest', 'delete', 'lock-token', 'skiplock', 'quiet', 'background_delay', 'revert', 'cdrom']);
/** Fields of an order, for what was picked so far. Numbered ones come only when asked for by name. */
export function fieldsOf(e: Entry, v: Values, o: { all?: boolean; path?: string[] } = {}): Field[] {
  const inPath = new Set([...e.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1])), known = [...e.fields, ...(e.split?.kinds[v[e.split.by]] ?? [])];
  return known.filter((f, i) => known.findIndex((x) => x.n === f.n) === i && (o.all || !skipped.has(f.n)) && (!inPath.has(f.n) || o.path?.includes(f.n)) && !(f.n.endsWith('[n]') && !o.all));
}
/** Only what was changed goes along; what was emptied is taken away. */
export function changes(e: Entry, v: Values, was: Values): Params {
  const out: Params = {}, gone: string[] = [], clear = e.fields.some((f) => f.n === 'delete'), all = [...e.fields, ...(e.split?.kinds[v[e.split.by]] ?? [])];
  for (const [k, x] of Object.entries(v)) { const f = all.find((y) => y.n === k || (y.n.endsWith('[n]') && new RegExp(`^${y.n.slice(0, -3)}\\d+$`).test(k))); if (!f) continue; if (x === (was[k] ?? '') && (e.method === 'PUT' ? f.optional : true)) { if (e.method !== 'PUT' && x !== '') out[k] = listed(f, x); continue; } if (x === '') { if (was[k] && clear) gone.push(k); continue; } out[k] = listed(f, x); }
  if (gone.length) out.delete = gone.join(','); return out;
}
const listed = (f: Field, x: string): string | string[] => (f.type === 'array' ? x.split(/[;,\n]/).map((y) => y.trim()).filter(Boolean) : x);

export interface Sheet { title: string; about?: string; method: string; path: string; /** What the path and the form start with. */ with?: Row; values?: Row; /** Shown first, in this order; the rest lies under "More". */ main?: string[]; only?: boolean; hide?: string[]; /** Names in the path that the person picks. */ name?: string[]; fixed?: Params; go?: string; told: string; done?: string; then?: (value: any) => void; change?: (p: Params) => Params; top?: (v: Values, set: (n: string, x: string) => void) => TemplateResult | typeof nothing }
/** Opens a form for one order and sends it. What the server does not like is written beside the field it means. */
export function sheet(c: Ctx, o: Sheet): Modal {
  const start: Values = Object.fromEntries(Object.entries({ ...o.values }).map(([k, v]) => [k, asText(v)])), v: Values = { ...start }; let wrong: Record<string, string> = {}, error = '', busy = false, more = false;
  const set = (n: string, x: string) => { v[n] = x; delete wrong[n]; m.redraw(); };
  const send = async () => {
    const e = entry(c.s, o.method, o.path); if (!e || busy) return; const shown = [...fieldsOf(e, v, { path: o.name })].filter((f) => !f.optional && !(v[f.n] ?? '') && !(o.fixed && f.n in o.fixed) && !o.hide?.includes(f.n)); wrong = Object.fromEntries(shown.map((f) => [f.n, tp('This is needed.', '呢個一定要填。')])); error = ''; if (shown.length) { if (shown.some((f) => !o.main?.includes(f.n))) more = true; m.redraw(); return; }
    busy = true; m.redraw();
    try { let params: Params = { ...changes(e, v, e.method === 'PUT' ? start : {}), ...o.fixed }; for (const n of [...e.path.matchAll(/\{([^}]+)\}/g)]) delete params[n[1]]; if (o.change) params = o.change(params); const order: Order = { method: o.method, path: fill(o.path, { ...c, ...o.with, ...v }), params }, told: Told = { name: o.told, done: o.done }, r = await run(c.s, order, told); busy = false; if (r) { m.close(); o.then?.(r.value); return; } }
    catch (x) { busy = false; const e2 = x as PveError; wrong = e2.errors ?? {}; error = e2.message; if (Object.keys(wrong).some((k) => !o.main?.includes(k))) more = true; }
    m.redraw();
  };
  const m: Modal = openModal(() => {
    const k = schema(c.s), e = entry(c.s, o.method, o.path), all = e ? fieldsOf(e, v, { path: o.name }).filter((f) => !o.hide?.includes(f.n) && !(o.fixed && f.n in o.fixed)) : [], by = e?.split?.by;
    const main = o.main ? [...new Set([...(by ? [by] : []), ...o.main])].map((n) => all.find((f) => f.n === n)).filter((f): f is Field => !!f) : all.filter((f) => !f.optional || f.n === by || f.n === 'comment' || all.length < 12), rest = all.filter((f) => !main.includes(f)), must = rest.filter((f) => !f.optional), extra = rest.filter((f) => f.optional), one = (f: Field) => fieldView(c, f, v, set, wrong[f.n]), lost = Object.entries(wrong).filter(([n]) => !all.some((f) => f.n === n));
    return html`<div class="pv-sheet"><header><h2>${o.title}</h2>${iconBtn('close', tp('Close', '關閉'), () => m.close())}</header>${o.about ? html`<p class="muted">${o.about}</p>` : nothing}
      ${o.top?.(v, set) ?? nothing}${!e ? (k.error ? note('bad', html`<span data-user-text>${k.error.message}</span>`) : k.value ? note('warn', tp('This version of Proxmox cannot do this.', '呢個版本嘅 Proxmox 做唔到呢樣。')) : html`<p class="muted" aria-busy="true">${tp('Asking the server what it takes.', '問緊伺服器收啲乜。')}</p>`) : html`<div class="pv-form">${main.map(one)}${must.map(one)}</div>
      ${extra.length && !o.only ? html`<details class="pv-more" ?open=${more} @toggle=${(x: Event) => { const now = (x.target as HTMLDetailsElement).open; if (now !== more) { more = now; m.redraw(); } }}><summary>${tp(`More choices (${extra.length})`, `更多選擇（${extra.length}）`)}</summary>${more ? html`<div class="pv-form">${extra.map(one)}</div>` : nothing}</details>` : nothing}`}
      ${error ? note('bad', html`<strong data-user-text>${error}</strong>${lost.map(([n, w]) => html`<div data-user-text>${n}: ${w}</div>`)}`) : nothing}
      <div class="row end">${btn(tp('Cancel', '取消'), () => m.close(), { kind: 'text' })}${btn(busy ? tp('Sending', '送緊') : o.go ?? tp('Save', '儲存'), () => void send(), { id: 'pv-send', disabled: busy || !e })}</div></div>`;
  }, { label: o.title, className: `sheet pv-modal ${plain() ? '' : 'pv-glass'}` });
  return m;
}
export const hasWords = (n: string): boolean => !!wordsFor(n);
