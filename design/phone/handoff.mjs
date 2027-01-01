// HANDOFF.md, written by build.mjs: what each board draws, what must be built for it, and every text in two languages.
import { WORDS } from './words.mjs';
/** What each board needs from the app. `own` means it can be built from the pages alone. */
const NEEDS = {
  Main: ['home-lately, home-twins, home-add, nav-bottom-bar, nav-title-find, safe-line', 'The head, the line, Lately with picking, Shared now, Tidy up. Take away the tab row, the greeting card, the card for copies and the Photos card.', 'The time of the last check at each place, as `safety.ts` has it'],
  HomeSending: ['safe-line, work-bar', 'The ring on Home, which has words for a screen reader. The strip, which leaves room below the last row.', 'Share and time left from the sender. Other work counted apart from sending'],
  HomeNeeds: ['safe-line, place-menu', 'The red mark on Home on every page. The card stands once after the update and is kept in Help.', 'own'],
  More: ['nav-more, catalog, nav-page-menu, shell-context-menu', 'A page at its own address. Groups remember whether they are open. The search knows old names and both languages.', 'own'],
  MoreComputer: ['page-drives, page-host, page-data, tool-machines-*', 'The sentence that says why. Send the link to my computer on each of these pages.', 'own'],
  OpenPages: ['nav-tabs, nav-tab-menu, tabs-*', 'The stored tabs as a list. Pin, close, order, lock, groups, layouts.', 'own'],
  RightNow: ['activity, work-bar', 'Search, chips, picking. The last ten actions with Undo until the app closes.', 'Undo for the actions of part 8 of the arrangement'],
  Files: ['files-*, recent, starred, bin', 'Tiles, tool row, rows of 64 with the state in words.', 'own'],
  Folder: ['files-folder, files-path, files-filters, files-header-more', 'Filters as chips, the path sheet, the menu of the folder.', 'Filter by place and by safe or not'],
  FolderFilter: ['files-filters, files-sort', 'One sheet for filters, one for sorting, the same for list and tiles. The button counts.', 'The same as above'],
  Picking: ['select-*', 'Long press of 450 ms with pointer events, drag over rows, scroll near the edge, drag on the ticks. When the head grows, the page scrolls by the same amount so that the row under the finger stays. Picks outlive search and filters.', 'own'],
  PickingMore: ['select-bar, item-*', 'The groups of the menu of one file, for many.', 'Send first, keep and let go. Tags by group, because `mark` sets one value for all'],
  Photos: ['photos, photos-menu', 'Months that stick, the strip, state on a photo, no end at 1500.', 'own'],
  PhotosPick: ['photos, select-*', 'A tick for each month.', 'own'],
  MoveTo: ['sheet-folder, item-move, item-copy-to, item-paste', 'Search and the folders used last. The strip with Paste here follows from folder to folder.', 'own'],
  TagsMany: ['item-rename, item-tags', 'A preview before anything changes, and what is left out and why.', 'Undo with the old name and the old tags of each file'],
  Twins: ['home-twins', 'Pick by rule, search.', 'own'],
  Bin: ['bin, bin-restore, bin-forget, bin-empty', 'Put back and Delete forever in the bar. The two keys and the held button of today stay and come after the question.', 'The day an item was binned, if it is not kept yet'],
  Sideways: ['nav-bottom-bar', 'The phone arrangement also for a height up to 500 px with a coarse pointer. Safe areas left and right.', 'own'],
  FilesTablet: ['shell-side-list', 'The wide arrangement stays. It gains the line, chips and the one bar for picks.', 'own'],
  FileMenu: ['menu-shell, item-*', 'A sheet from the foot. Opening it does not pick the file. No focus in the search by itself.', 'Keep on this phone must be remembered, and Make room must respect it'],
  FolderMenu: ['item-colour, item-new-tab', 'The same menu. Folder colour stands only in the menu of a folder in the app, the board shows it for both.', 'own'],
  InfoSafe: ['details-*, item-details, delete-safe', 'The word Details becomes More info everywhere. It opens over an open file.', 'Places that hold all parts of this file and its entry'],
  InfoNot: ['details-copies, delete-safe', 'The same sheet with the share that was sent.', 'The same as above'],
  InfoMany: ['details-panel', 'One sheet for a folder and for many picked.', 'The sum and the files that are not safe'],
  ViewPicture: ['viewer-picture, viewer-take', 'Swipe, two fingers, pull down. The arrows stay.', 'own'],
  ViewText: ['viewer-text', 'Count, next, previous.', 'own'],
  Search: ['search-page, palette', 'One page instead of the palette and the old search page. Last searches stay on this phone.', 'own'],
  SearchAll: ['palette, palette-actions', 'Groups with counts, switches in the results, old names.', 'Tags, notes and folders in the search, with a pattern too'],
  SearchFiles: ['search-page, files-filters', 'No end at 80 files. The whole bar for picks.', 'The same as above'],
  Add: ['nav-new, add-*, new-*', 'The sheet says where things go and lets the person change it. The same sheet takes what another app shares.', 'own'],
  Added: ['add-files, safe-line', 'Locking belongs to the line. New files stay marked until the person leaves the folder.', 'The ids of what was just added'],
  Uploads: ['safe-sheet', 'The sheet of the other branch gets this name, a search, chips and picking. On a phone it may be a page or a tall sheet.', 'A list that can be searched and read in pages. Pause on this device only, never `place.off`. Send first'],
  UploadsPause: ['safe-sheet', 'One chip at a time.', 'The same as above'],
  DeleteYes: ['delete-safe', 'The page never has a button that says delete.', 'One answer from all checks, with the age of the account record at each place'],
  DeleteNotYet: ['delete-safe, page-authenticator', 'What lives only on this phone: codes, written pages, drawings, API collections, tickets, history, locks, kept colours.', 'A local check of the recovery key. Saving codes and pages as a locked file'],
  DeleteCannot: ['delete-safe', 'What was known last, and when.', 'The time of the last answer'],
  Places: ['places, place-menu, places-copies', 'Resting says that it is for all devices. Taking places away is not offered for many.', 'own'],
  Share: ['share-sheet, share-link-card, share-live', 'How long, password, once, then one button.', 'Open only once, if the place can do it. If not, leave the switch out'],
  Shared: ['shared-page, shared-link, shared-live, shared-open', 'Search, chips, picking.', 'More time for a link that exists. Without it, offer a new link'],
  SharedStop: ['shared-link', 'The question names how many. No Undo.', 'own'],
  Settings: ['page-settings, settings-*', 'A list first. Connection becomes two sections. Old addresses lead to the new ones.', 'own'],
  SettingsLock: ['face-id, account-password', 'Takes the switch from the Face ID branch.', 'The check of the recovery key'],
  LockScreen: ['lock-screen, face-id', 'As the Face ID branch has it.', 'own'],
  Account: ['account-*', 'Search and picking for devices. It asks before taking one off.', 'Taking off several devices in one go'],
  Tools: ['page-tools', 'What works on a phone first.', 'own'],
  ToolApi: ['tool-api-*', 'The button with the name of the part. The same for game servers, models and the web builder.', 'own'],
  Codes: ['page-authenticator', 'Search, picking, export before removing.', 'Saving as a locked file'],
  Empty: ['files-empty, personal-onboarding', 'Says where files are until a place is connected.', 'own'],
  Offline: ['safe-line', 'The line of the other branch.', 'own'],
  UploadFailed: ['safe-sheet, safe-line', 'The reason in words, and its own button.', 'The last reason for each file'],
  Notices: ['notifications, notice-rules', 'What reaches me at the top, Undo for dismissing.', 'own'],
  LargeText: ['all', 'Text up to a third larger at 360 wide. Nothing scrolls sideways.', 'own'],
  Plain: ['shell-menu-bar', 'The same order without icons and glass. The dots are the word More.', 'own'],
  Cantonese: ['all', 'Texts can be longer or shorter than in English. Nothing has a fixed width.', 'own'],
};
export function handoff(pages, words) {
  const all = pages.flatMap((p) => p[2]), lost = all.filter((b) => !NEEDS[b.name]).map((b) => b.name); if (lost.length) throw new Error(`handoff.mjs says nothing about ${lost.join(', ')}`);
  const seen = [...new Set(Object.values(words).flat())].sort((a, b) => a.localeCompare(b));
  return `# Material Storage on a phone: hand over

This is a design. Nothing in it is built yet, apart from two parts that are being built on branches of their own: the line that says whether everything is safe, and Face ID. \`ARRANGEMENT.md\` says where every feature goes and why. This file says what each board needs.

It is written by \`node design/phone/build.mjs\`. Change \`handoff.mjs\` or \`words.mjs\`, not this file.

## The canvas

\`project/\` is the folder to publish: ${all.length} boards on ${pages.length} pages and \`canvas.json\`. Each board has the Tweaks accent, motion, dark and cantonese, and a note beside it. All files and people are made up.

${pages.map(([, name, mine]) => `- **${name}**: ${mine.map((b) => b.title).join('; ')}`).join('\n')}

## Sizes and rules

- Phone boards are 390 by 844. Two are 360 by 780, one is 844 by 390, one is a tablet of 820 by 1180.
- 47 px at the top belong to the clock and 34 px at the foot to the home line. Use \`env(safe-area-inset-*)\`, not these numbers.
- Head 56, search 48, line 48 when all is well and 72 otherwise, row 64, bar 64 above the home line, bar for picks 72. The arrangement says 40 for the quiet line. It is 48 here because it is a button.
- Everything that can be pressed is at least 48 by 48. A chip looks 36 high and takes presses on 48.
- Only what floats is glass: the bar, sheets, the strip, the month strip. Pages are solid.
- Colours come from the tokens of \`design/material.css\`. Waiting keeps one colour with every accent, so it never looks like "not sent". A state is never told by colour alone: it has an icon and a word.
- Motion: a sheet rises in 420 ms, a fold turns its arrow, the bar of the line glints while something is sent. All of it stops with the motion setting and with reduced motion.
- A sheet closes with its cross, with a press beside it, with Escape and with a pull down. The pull is not drawn.
- A message stands above the bar for 10 seconds, with Undo where there is one. Where there is none, a question comes first.
- Focus goes into a sheet when it opens and back to where it came from. The boards do not do this.

## In which order

1. Merge the branches for the line and for Face ID. They change \`files/view.ts\`, \`files/pages.ts\` and \`shell.ts\`, as this work does.
2. Pages only: the rule for a phone, the head, the bar with Add, no tab row, menus as sheets, the menu of a file, picking, the one bar for picks, search fields, More, Open pages, Settings as a list, sideways. This answers most of what was asked for.
3. Uploads with its search and chips, More info with the sentence about deleting the app.
4. What needs the engine, in the order of part 14 of the arrangement.

## Board by board

${pages.map(([, name, mine]) => `### ${name}\n\n| Board | Features, by their id in the arrangement | To build | From below the pages |\n| --- | --- | --- | --- |\n${mine.map((b) => `| ${b.title} (\`${b.name}\`) | ${NEEDS[b.name][0]} | ${NEEDS[b.name][1]} | ${NEEDS[b.name][2] === 'own' ? 'Nothing' : NEEDS[b.name][2]} |`).join('\n')}`).join('\n\n')}

## Not drawn

The sheet for a name that exists already, the sign-in pages, the offer of Face ID after signing in, the viewer for video, sound, PDF, archives and mail, downloads, VPN, drives, the host, history, updates, help, appearance, motion, the part editor, the lock wizard, the web builder, models and game servers. They keep what they hold today and take the frame of these boards: head, search, one column, sheets, the bar for picks. The editors have their own phone boards in \`design/material-docs\`.

## To be tried on a real iPhone

Long press and drag, the drag on the ticks, swipe between pictures, and the bar above the keyboard. They were drawn and tried in a browser on a computer only.

## Texts

${seen.length} texts. The Cantonese is to be checked by a Cantonese reader. \`{n}\` is a number.

| English | Cantonese |
| --- | --- |
${seen.map((x) => `| ${x.replace(/\|/g, '\\|')} | ${WORDS.get(x).replace(/\|/g, '\\|')} |`).join('\n')}
`;
}
