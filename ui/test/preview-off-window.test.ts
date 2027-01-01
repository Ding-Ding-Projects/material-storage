// @vitest-environment jsdom
// A Word or OpenDocument file is unpacked where the work can be ended, never by the window: a small file can
// unpack to well over a hundred megabytes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { load } from '../src/files/preview/load';
import { serve, type Answer, type Job } from '../src/files/preview/slow-jobs';
import { src, zip } from './preview-kit';

afterEach(() => vi.unstubAllGlobals());

/** A worker that works for real, and keeps what the window handed it. */
function workers() {
  const jobs: Job[] = [];
  vi.stubGlobal('Worker', class {
    onmessage: ((e: { data: Answer }) => void) | null = null; terminate() {}
    postMessage(job: Job) {
      jobs.push(job);
      const port = { postMessage: (data: Answer) => this.onmessage?.({ data }), onmessage: null as ((e: { data: Job }) => void) | null };
      serve(port as any); port.onmessage!({ data: job });
    }
  });
  return jobs;
}
const doc = (more: Record<string, string | Uint8Array> = {}) => zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>hi</w:t></w:r></w:p></w:body></w:document>', ...more });

describe('a document is unpacked in the worker', () => {
  it('is handed over as it came', async () => {
    const jobs = workers(), file = doc({ 'word/media/big.bin': new Uint8Array(20 << 20) });
    const p: any = await load(src('a.docx', file), 'office');
    expect(p.html).toContain('hi');
    expect((jobs[0] as any).args[1].length).toBe(file.length);
  });
  it('still says there are charts, and still gives the app’s own reasons', async () => {
    workers();
    expect(((await load(src('a.docx', doc({ 'word/charts/chart1.xml': '<c/>' })), 'office')) as any).note).toContain('charts');
    await expect(load(src('a.docx', zip({ 'x': 'y' })), 'office')).rejects.toThrow(/damaged/);
    await expect(load(src('a.odt', zip({ 'content.xml': 'x', 'META-INF/manifest.xml': '<manifest:encryption-data/>' })), 'office')).rejects.toThrow(/locked with a password/);
  });
});
