// The menu on links, pictures and films, and, once the person turned it on, every download the browser begins.
import { DEFAULTS, linkFor, takes } from './link.js';

const settings = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) });
/** The browser asks once whether the app may be opened. Nothing is loaded into the page itself. */
async function hand(link, tabId) { const tab = tabId === undefined ? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id : tabId; return tab === undefined ? chrome.tabs.create({ url: link }) : chrome.tabs.update(tab, { url: link }); }

chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.removeAll(() => {
  chrome.contextMenus.create({ id: 'link', title: 'Download into Material Storage', contexts: ['link'], targetUrlPatterns: ['http://*/*', 'https://*/*'] });
  chrome.contextMenus.create({ id: 'media', title: 'Download this into Material Storage', contexts: ['image', 'video', 'audio'], targetUrlPatterns: ['http://*/*', 'https://*/*'] });
}));
chrome.contextMenus.onClicked.addListener((info, tab) => { const link = linkFor(info.menuItemId === 'link' ? info.linkUrl : info.srcUrl); if (link) void hand(link, tab?.id); });

const once = new Set(); // addresses the person gave back to the browser
chrome.runtime.onMessage.addListener((m, sender, answer) => { if (sender.id !== chrome.runtime.id || m?.keep === undefined) return; once.add(m.keep); chrome.downloads.download({ url: m.keep }).then(() => answer({ ok: true }), (e) => { once.delete(m.keep); answer({ ok: false, error: e.message }); }); return true; });
// The name is known at this moment, and it still waits for an answer, so a small file is not there already.
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const mine = once.has(item.url) || once.has(item.finalUrl); once.delete(item.url); once.delete(item.finalUrl); if (mine) { suggest(); return; }
  void (async () => {
    const set = await settings(); if (!takes(item, set)) { suggest(); return; }
    const url = item.finalUrl || item.url, link = linkFor(url, { name: item.filename, size: Math.max(item.totalBytes, item.fileSize, 0) });
    await chrome.downloads.cancel(item.id).catch(() => {}); suggest(); await chrome.downloads.erase({ id: item.id }).catch(() => {});
    // The last few can be given back, for a site that wants the browser's own sign-in.
    await chrome.storage.local.set({ given: [{ url: item.url, name: item.filename.split(/[/\\]/).pop(), at: Date.now() }, ...set.given.filter((g) => g.url !== item.url)].slice(0, 5) }); await hand(link);
  })();
  return true;
});
