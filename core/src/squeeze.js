// Raw DEFLATE, done by the platform itself: every browser, phone and Node has it.
const run = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export const deflate = (b) => run(b, new CompressionStream('deflate-raw'));
export const inflate = (b) => run(b, new DecompressionStream('deflate-raw'));
