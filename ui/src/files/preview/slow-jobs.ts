// The work that runs where it can be ended. Nothing here touches the page.
import { Marked } from 'marked';
import { highlightHtml } from '../../highlight';
import { bounded } from './limit';
import type { Src, Why } from './source';

export type Job =
  | { name: 'markdown'; args: [text: string] }
  | { name: 'highlight'; args: [text: string, file: string] }
  | { name: 'office'; args: [kind: string, file: Uint8Array] }
  | { name: 'rtf'; args: [text: string] }
  // These ask for the parts of the file as they go. Only the sheet numbered `on` is read; `counted` is
  // how a cell of raw bytes is worded, with # for the number, as a worker has no language of its own.
  | { name: 'sheets'; args: [kind: string, file: string, size: number, on: number, counted: string] }
  | { name: 'slides'; args: [kind: string, file: string, size: number] }
  | { name: 'list'; args: [file: string, size: number] }
  | { name: 'mail'; args: [file: string, size: number] };
export type Answer = { value?: any; error?: string; why?: Why; most?: number; read?: { id: number; from: number; length: number } };
export type Part = { id: number; bytes: Uint8Array };

const marked = new Marked({ gfm: true, breaks: false });

/** The one way out: whatever was read is cut here to what the window can draw. */
export const run = async (job: Job, read?: Src['read']): Promise<unknown> => bounded(job.name, await reading(job, read));

async function reading(job: Job, read?: Src['read']): Promise<unknown> {
  if (job.name === 'sheets') {
    const [kind, name, size, on, counted] = job.args, s: Src = { name, size, read: read! }, m = await import('./tables');
    return kind === 'parquet' ? m.parquetSheets(s, counted) : kind === 'ods' ? m.odsSheets(s, on) : m.xlsxSheets(s, on);
  }
  if (job.name === 'slides') {
    const [kind, name, size] = job.args, s: Src = { name, size, read: read! }, m = await import('./slides');
    return kind === 'odp' ? m.odp(s) : m.pptx(s);
  }
  if (job.name === 'list') { const [name, size] = job.args; return (await import('./archive')).listArchive({ name, size, read: read! }); }
  if (job.name === 'mail') { const [, size] = job.args; return (await import('./mail')).readMail(await read!(0, size)); }
  if (job.name === 'markdown') return marked.parse(job.args[0], { async: false }) as string;
  if (job.name === 'highlight') return highlightHtml(...job.args);
  const office = await import('../../tools/convert/office');
  if (job.name === 'rtf') return office.rtfToHtml(job.args[0]);
  const [kind, file] = job.args;
  return kind === 'odt' ? office.odtToHtml(file) : kind === 'epub' ? office.epubToHtml(file) : office.docxToHtml(file);
}

/** The worker's side: one job, and the parts of a file it asks the window for while doing it. */
export function serve(port: { postMessage(m: Answer): void; onmessage: ((e: { data: Job | Part }) => void) | null }): void {
  const waiting = new Map<number, (bytes: Uint8Array) => void>();
  let ids = 0;
  const read = (from: number, length: number) => new Promise<Uint8Array>((ok) => { const id = ++ids; waiting.set(id, ok); port.postMessage({ read: { id, from, length } }); });
  port.onmessage = ({ data }) => {
    if ('id' in data) { waiting.get(data.id)?.(data.bytes); waiting.delete(data.id); return; }
    void run(data, read).then(
      (value) => port.postMessage({ value }),
      (error) => port.postMessage({ error: String((error as Error)?.message ?? error), why: error?.why, most: error?.most }),
    );
  };
}
