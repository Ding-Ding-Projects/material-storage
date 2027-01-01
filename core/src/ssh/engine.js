// Wakes the SSH of the app. It is a few megabytes, so it is only read when somebody uses it.
let awake;
/** `bytes()` brings core/src/ssh/ssh.pack as a Response, a stream or bytes. Everything it can do is in ssh/. */
export function sshEngine(bytes) {
  return (awake ??= (async () => {
    await import('./go-runtime.js'); const packed = await bytes(), stream = (packed instanceof Uint8Array ? new Blob([packed]).stream() : packed.body ?? packed).pipeThrough(new DecompressionStream('gzip'));
    const go = new globalThis.Go(), code = new Response(stream, { headers: { 'content-type': 'application/wasm' } }), { instance } = WebAssembly.instantiateStreaming ? await WebAssembly.instantiateStreaming(code, go.importObject) : await WebAssembly.instantiate(await code.arrayBuffer(), go.importObject);
    return new Promise((ok, no) => { globalThis.materialSshReady = (api) => { delete globalThis.materialSshReady; ok(api); }; go.run(instance).then(() => { awake = undefined; no(new Error('The SSH part of the app stopped.')); }, no); });
  })().catch((e) => { awake = undefined; throw e; }));
}
