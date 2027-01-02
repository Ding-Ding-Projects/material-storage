// A place in memory: for tests, and what every other place has to behave like.
//
// A place has: id, kind, list() -> Map(name -> size), put(name, bytes), get(name, from, to),
// remove(name) (false when the place cannot), and readRecord()/writeRecord() for the public copy
// of the account record. A failed call throws a PlaceError.
export class PlaceError extends Error { constructor(message, more = {}) { super(message); this.name = 'PlaceError'; Object.assign(this, more); } }
export function memoryPlace(id = 'memory') {
  const m = new Map(); let record = null;
  return {
    id, kind: 'memory', m, down: false,
    up() { if (this.down) throw new PlaceError('This place does not answer.', { again: true, code: 'reach' }); },
    async list() { this.up(); return new Map([...m].map(([k, v]) => [k, v.length])); },
    async put(name, bytes) { this.up(); m.set(name, bytes.slice()); },
    async get(name, from = 0, to = Infinity) { this.up(); const b = m.get(name); if (!b) throw new PlaceError('This part is not there.', { missing: true }); return b.slice(from, Math.min(to, b.length)); },
    async remove(name) { this.up(); return m.delete(name); },
    async readRecord() { this.up(); return record; },
    async writeRecord(r) { this.up(); record = structuredClone(r); },
  };
}
