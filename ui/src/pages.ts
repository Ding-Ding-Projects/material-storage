// Every destination the app has. The rail, the bottom bar, the tabs, the catalog and the command
// palette all read this list, so a new page appears in all of them at once.
export interface Page { id: string; key: string; icon: string; emojiOnly?: string; group: PageGroup }

/** The headings the catalog files the pages under. */
export type PageGroup = 'files' | 'work' | 'mine' | 'app';
export const PAGE_GROUPS: PageGroup[] = ['files', 'work', 'mine', 'app'];

export const PAGES: Page[] = [
  { id: 'home', key: 'nav.home', icon: 'home', group: 'files' },
  { id: 'files', key: 'nav.files', icon: 'folder_open', group: 'files' },
  { id: 'drives', key: 'nav.drives', icon: 'hard_drive', group: 'files' },
  { id: 'photos', key: 'nav.photos', icon: 'photo_library', group: 'files' },
  { id: 'shared', key: 'nav.shared', icon: 'link', group: 'files' },
  { id: 'recent', key: 'nav.recent', icon: 'schedule', group: 'files' },
  { id: 'starred', key: 'nav.starred', icon: 'star', group: 'files' },
  { id: 'bin', key: 'nav.bin', icon: 'delete', group: 'files' },
  { id: 'vault', key: 'nav.vault', icon: 'encrypted', group: 'files' },
  { id: 'search', key: 'nav.search', icon: 'search', group: 'files' },
  { id: 'places', key: 'nav.places', icon: 'cloud', group: 'files' },
  { id: 'downloads', key: 'nav.downloads', icon: 'download', group: 'files' },
  { id: 'vpn', key: 'nav.vpn', icon: 'vpn_lock', group: 'files' },
  { id: 'host', key: 'nav.host', icon: 'dns', group: 'files' },
  { id: 'account', key: 'nav.account', icon: 'account_circle', group: 'mine' },
  { id: 'activity', key: 'nav.activity', icon: 'swap_horiz', group: 'work' },
  { id: 'notifications', key: 'nav.notifications', icon: 'notifications', group: 'work' },
  { id: 'tools', key: 'nav.tools', icon: 'handyman', group: 'work' },
  { id: 'resets', key: 'nav.resets', icon: 'timelapse', group: 'work' },
  { id: 'draw', key: 'nav.draw', icon: 'draw', group: 'work' },
  { id: 'extensions', key: 'nav.extensions', icon: 'extension', group: 'work' },
  { id: 'appearance', key: 'nav.appearance', icon: 'palette', group: 'mine' },
  { id: 'locks', key: 'nav.locks', icon: 'lock', group: 'mine' },
  { id: 'tickets', key: 'nav.tickets', icon: 'support_agent', group: 'mine' },
  { id: 'authenticator', key: 'nav.authenticator', icon: 'key', group: 'mine' },
  { id: 'confusion', key: 'confusion.title', icon: 'help', emojiOnly: '🐤', group: 'app' },
  { id: 'history', key: 'nav.history', icon: 'history', group: 'app' },
  { id: 'changelog', key: 'nav.changelog', icon: 'update', group: 'app' },
  { id: 'updates', key: 'nav.updates', icon: 'system_update_alt', group: 'app' },
  { id: 'questions', key: 'nav.questions', icon: 'quiz', group: 'app' },
  { id: 'problems', key: 'nav.problems', icon: 'bug_report', group: 'app' },
  { id: 'data', key: 'nav.data', icon: 'folder_managed', group: 'app' },
  { id: 'help', key: 'nav.help', icon: 'menu_book', group: 'app' },
  { id: 'settings', key: 'nav.settings', icon: 'settings', group: 'app' },
];

const VAULT = PAGES.find((p) => p.id === 'vault')!;

/** The side: the pages about files, then More. Every other page is in More, in Search and in the tabs. */
export const RAIL = ['home', 'files', 'drives', 'photos', 'shared', 'recent', 'starred', 'bin', 'vault'];
/** Takes the private vault out of every list of pages, or puts it back. A hidden one is named nowhere. True when that changed. */
export function nameVault(on: boolean): boolean {
  const at = PAGES.indexOf(VAULT); if (on === at >= 0) return false;
  if (on) PAGES.splice(PAGES.findIndex((p) => p.id === 'bin') + 1, 0, VAULT); else PAGES.splice(at, 1);
  return true;
}
/** The destinations kept in the bottom bar on a narrow window; the rest are behind More. */
export const BOTTOM_BAR = ['home', 'files', 'photos', 'shared'];
nameVault(false);
