// What a Proxmox server can be asked, read from the list that every server shows at /pve-docs/api-viewer. So the app
// always offers what that version has, and no list of theirs has to come with the app.

/** The list itself, cut out of the file around it. */
export function cutSchema(words) {
  const m = /(?:const|let|var)\s+(?:apiSchema|pveapi)\s*=\s*/.exec(words); if (!m) throw new Error('This server does not show its list of commands.');
  const a = m.index + m[0].length; let deep = 0, quoted = false;
  for (let i = a; i < words.length; i++) {
    const c = words[i]; if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true; else if (c === '[' || c === '{') deep++; else if ((c === ']' || c === '}') && !--deep) return JSON.parse(words.slice(a, i + 1));
  }
  throw new Error('The list of commands of this server is cut short.');
}
const field = (n, p) => {
  const o = { n }; for (const k of ['type', 'description', 'default', 'enum', 'minimum', 'maximum', 'pattern', 'maxLength', 'minLength', 'typetext', 'requires', 'default_key', 'alias', 'keyAlias', 'format_description', 'title']) if (p[k] !== undefined) o[k] = p[k];
  if (p.optional) o.optional = true; if (p.format !== undefined) o.format = typeof p.format === 'string' ? p.format : Object.entries(p.format).map(([k, v]) => field(k, v)); if (p.items?.enum) o.items = { enum: p.items.enum };
  return o;
};
/** Fields that only some kinds of a thing have, such as the address of a network share: `{ by: 'type', kinds: { nfs: [...] } }`. */
function fieldsOf(p = {}) {
  const fields = Object.entries(p.properties ?? {}).map(([n, x]) => field(n, x)); let split;
  for (const a of p.allOf ?? []) { const r = fieldsOf(a); fields.push(...r.fields); split ??= r.split; }
  if (p.oneOf) { const by = p['type-property'], kinds = {}; for (const o of p.oneOf) { const own = fieldsOf(o).fields; for (const k of [o['instance-types'] ?? o['instance-type'] ?? []].flat()) kinds[k] = own; } if (by && Object.keys(kinds).length) { split = { by, kinds }; if (!fields.some((f) => f.n === by)) fields.push({ ...field(by, p['type-property-schema'] ?? { type: 'string' }), enum: Object.keys(kinds), optional: undefined }); } else fields.push(...p.oneOf.flatMap((o) => fieldsOf(o).fields).filter((f, i, l) => l.findIndex((x) => x.n === f.n) === i).map((f) => ({ ...f, optional: true }))); }
  return { fields, split };
}
/** Flat: one entry for each thing that can be asked, with its fields. Field names ending in [n] can be given many times. */
export function flatten(tree) {
  const out = []; (function walk(list) { for (const x of list ?? []) { for (const [method, i] of Object.entries(x.info ?? {})) out.push({ method, path: x.path, name: i.name, about: i.description ?? '', token: !!i.allowtoken, ...fieldsOf(i.parameters), more: !!i.parameters?.additionalProperties, gives: i.returns?.type ?? 'null', ...(i.permissions ? { who: i.permissions.description ?? (i.permissions.user === 'all' ? 'Everyone who is signed in' : i.permissions.check ? JSON.stringify(i.permissions.check) : '') } : {}) }); walk(x.children); } })(tree);
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
