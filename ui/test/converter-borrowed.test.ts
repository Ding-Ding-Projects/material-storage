// @vitest-environment jsdom
// A picture the browser cannot decode goes to the program of this computer that was borrowed for it.
import { describe, expect, it, vi } from 'vitest';

const sent: any[] = [];
vi.mock('../src/bridge', () => ({ canAct: () => false, askBridge: async (o: any) => { sent.push(o); return { ok: true, output: '', data: new Uint8Array([1, 2, 3]) }; } }));

import { _items, _reset, add, convertAll } from '../src/views/tools/converter';
import { borrow } from '../src/tools/convert/catalog';

const HEIC = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99, 0, 0, 0, 0]);
// jsdom's Blob has no arrayBuffer(), which every browser has.
const file = (bytes: Uint8Array, name: string) => Object.assign(new File([bytes as BlobPart], name), { arrayBuffer: async () => bytes.slice().buffer, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }) as Blob });

describe('the converter queue and borrowed programs', () => {
  it('asks the borrowed program before the browser decoder', async () => {
    _reset();
    borrow({ heic: { to: ['png', 'jpeg'] } });
    await add([file(HEIC, 'photo.heic')]);
    expect(_items().map((i) => [i.from, i.to, i.state])).toEqual([['heic', 'png', 'ready']]);
    await convertAll();
    expect(_items().map((i) => [i.state, i.error, i.out?.name])).toEqual([['done', undefined, 'photo.png']]);
    expect(sent.map((o) => [o.op, o.from, o.to])).toEqual([['conv-file', 'heic', 'png']]);
    _reset();
  });
});
