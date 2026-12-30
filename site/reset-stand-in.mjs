// Made-up answers in the form of codex-reset.com, for the checks. The real site is never asked by a check.
const H = 36e5, iso = (t) => new Date(t).toISOString();
export const standIn = (o = {}) => {
  const now = (o.start ??= Date.now()), ev = (id, h, summary, x = {}) => ({ id, announced_at: iso(now - h * H), announcement_state: 'announced', group: 'reset', type: 'reset', summary, url: 'https://x.com/example/status/' + id, ...x });
  const events = [ev('1', 52, 'Limits were given back to all paid plans'), ev('2', 86, 'One saved reset was added', { group: 'credits', type: 'credits', reset_kind: 'banked', announcement_state: 'none' }), ev('3', 120, 'Twice the usual amount this weekend', { group: 'boost', type: 'boost' }), ev('4', 190, 'The 5 hour limit is off for a while', { group: 'unlock', type: 'unlock' }), ev('5', 260, 'Bought credits last longer', { group: 'credits', type: 'credits' }), ev('6', 330, 'We will reset again tomorrow <b>soon</b>', { announcement_state: 'none' })];
  if (o.news) events.unshift(ev('7', .01, 'All limits are back'), ev('8', .02, 'And one more to keep', { group: 'credits', type: 'credits', reset_kind: 'banked' }));
  return { forecast: { probabilities: { rounded_24h: 26, rounded_48h: 44 }, confidence: 'medium', last_reset_at: iso(now - (o.news ? .01 : 52) * H), updated_at: iso(now - 6e4), official_signal: null }, timeline: { events } };
};
/** Answers a page of Playwright. asked counts how often each address was asked. */
export async function answerReset(p, o = {}) {
  o.asked ??= []; await p.route('https://codex-reset.com/**', (r) => { const u = r.request().url(); o.asked.push(u); if (o.away) return r.abort(); const x = standIn(o)[u.split('/').pop()]; return r.fulfill(x ? { status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'cache-control': 'max-age=60' }, body: JSON.stringify(x) } : { status: 404, body: '' }); });
  return o;
}
