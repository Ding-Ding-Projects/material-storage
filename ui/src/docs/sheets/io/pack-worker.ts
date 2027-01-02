// Packs the parts of a workbook beside the page.
import { Entries, writePackage } from './package';

const page = self as unknown as { onmessage: (e: { data: Entries }) => void; postMessage(data: Uint8Array | null, move?: Transferable[]): void };
page.onmessage = ({ data }) => {
  try { const bytes = writePackage(data); page.postMessage(bytes, [bytes.buffer]); } catch { page.postMessage(null); }
};
