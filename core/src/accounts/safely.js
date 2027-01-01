// A host people run themselves may answer without https in its own network only. Anywhere else a sign-in could be read on
// the way, also behind a VPN, where the last stretch is open again. So nothing is sent there at all.
import { atHome, near } from '../vpn.js';
import { fault } from './errors.js';

/**
 * `fetch` is the ordinary way. `home` is the device's own way into the own network: { fetch, lookup }, and it connects nowhere
 * else. A browser and a phone cannot look a name up here, so a name that only an own network uses is taken for one.
 * A host of this app never sends a request on to another address, so a redirect is not followed: it could lead out of https.
 */
export const safely = (fetch, home) => async (url, o) => {
  const to = { ...o, redirect: 'error' }; if (/^https:/i.test(url)) return fetch(url, to);
  if (!(home ? await atHome(url, home.lookup) : near(url))) throw fault('open');
  return home ? home.fetch(url, to) : fetch(url, to);
};
