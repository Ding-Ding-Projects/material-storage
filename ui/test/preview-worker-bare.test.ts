// @vitest-environment node
// A worker has no window and no page: everything its jobs import must load and run without them.
import { describe, expect, it } from 'vitest';
import { run } from '../src/files/preview/slow-jobs';
import { writeZip } from '../src/tools/convert/archive';

describe('the worker’s jobs without a page', () => {
  it('reads sheets and slides', async () => {
    expect(typeof document).toBe('undefined');
    const read = (data: Uint8Array) => async (from: number, length: number) => data.slice(from, from + length);
    const e = new TextEncoder(), ods = writeZip({ 'content.xml': e.encode('<a><table:table table:name="T"/></a>') }), odp = writeZip({ 'content.xml': e.encode('<a><draw:page/></a>') });
    expect(await run({ name: 'sheets', args: ['ods', 'a.ods', ods.length, 0, ''] }, read(ods))).toEqual([{ name: 'T', rows: [], more: false }]);
    expect((await run({ name: 'slides', args: ['odp', 'a.odp', odp.length] }, read(odp)) as any).total).toBe(1);
  });
});
