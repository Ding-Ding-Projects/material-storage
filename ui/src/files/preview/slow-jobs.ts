// The work that runs where it can be ended. Text in, HTML out, and nothing here touches the page.
import { Marked } from 'marked';
import { highlightHtml } from '../../highlight';

export type Job =
  | { name: 'markdown'; args: [text: string] }
  | { name: 'highlight'; args: [text: string, file: string] }
  | { name: 'office'; args: [kind: string, file: Uint8Array] }
  | { name: 'rtf'; args: [text: string] };

const marked = new Marked({ gfm: true, breaks: false });

export async function run(job: Job): Promise<string> {
  if (job.name === 'markdown') return marked.parse(job.args[0], { async: false }) as string;
  if (job.name === 'highlight') return highlightHtml(...job.args);
  const office = await import('../../tools/convert/office');
  if (job.name === 'rtf') return office.rtfToHtml(job.args[0]);
  const [kind, file] = job.args;
  return kind === 'odt' ? office.odtToHtml(file) : kind === 'epub' ? office.epubToHtml(file) : office.docxToHtml(file);
}
