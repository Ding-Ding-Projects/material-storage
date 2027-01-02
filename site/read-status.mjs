// Ask for headers and promptly release the response body. Do not retry permanent errors.
export async function readStatus(url, request = fetch, pause = ms => new Promise(done => setTimeout(done, ms))) {
  let status;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await pause(500 * attempt);
    try {
      const response = await request(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      status = response.status;
      await response.body?.cancel().catch(() => {});
      if (![502, 503, 504].includes(status)) break;
    } catch (e) { status = String(e); }
  }
  return { status };
}
