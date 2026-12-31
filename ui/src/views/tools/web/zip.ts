import { zipSync, strToU8 } from 'fflate';
export const zipFiles = async (files: Record<string, Uint8Array | string>): Promise<Uint8Array> => zipSync(Object.fromEntries(Object.entries(files).map(([n, b]) => [n, typeof b === 'string' ? strToU8(b) : b])));
