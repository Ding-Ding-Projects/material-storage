# Material Storage on a phone: the arrangement

Where everything in the app stands on a phone, and why. The boards of this folder draw it, `HANDOFF.md` says what each one needs. It rests on the feature and fault lists of the app and on a read of the source, of the line that says whether files are safe, of Face ID and of the editors. It was written without running the app. Lines marked **Engine** need work below the pages. Lines marked **New** do not exist today.

## 1. What decides the arrangement

1. The first screen answers three things without a tap: are my files safe, where are my files, how do I add one.
2. The page starts high. Today the title bar and the tab row take about 100 px before it begins. The new head takes 56 px.
3. What the thumb uses is at the foot: places, Add, the bulk bar, every menu.
4. A menu is a sheet from the foot, with short groups. No shortcut keys, and no keyboard until the person touches the field.
5. Nothing needs a long press. Long press is the fast way, and a visible button always does the same.
6. Nothing is removed. What a phone cannot do stands in one group called "Needs a computer".

**Counting taps.** Pages are counted from Home. Things about a file are counted from the file in view. Bulk actions are counted from the moment things are picked. Where a count is over three, the search finds it, and the table says so.

## 2. The frame

### The bottom bar, 64 px plus the safe edge

| 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|
| Home | My files | **Add** (filled, centre) | Photos | More |

- All five have words. Add is an action, the other four are places.
- Add replaces the floating New button. It is on every page with a bar, including Shared, Bin and Storage places where New is missing today, and it never covers the last row.
- Each place remembers its folder and scroll position. Pressing the place you are in goes to its top level. Pressing it again scrolls up.
- The mark on Home says how things stand from any page: a ring while sending, a red dot with "!" when something needs the person, nothing when all is well. It always has an accessible name.
- Shared leaves the bar. It is the third tile on My files and a tile in More. Settings, Appearance gets "Fourth place in the bar": Photos (default), Shared, Recent, Starred. **New**

### The head, 56 px

- Page name on the left, or a back arrow and the folder name when deeper. Bell and account face on the right, 48 px each.
- Below it is the search field of that page, 48 px. It scrolls away and comes back on scrolling up. Once it is gone, a magnifier stands in the head.
- The `.*` button stays in each field at 48 px and opens the pattern builder. The dial button goes, because Home and the search screen now search everything.
- The locked badge, the accessibility button, the gear and the duck are in More.

### Instead of the desktop tab row

- The row is not drawn in the phone arrangement. It is the largest waste of space and repeats the bottom bar.
- The tabs themselves stay as **Open pages**, at More, Open pages. Groups are Pinned, Used lately, and Not used yet (folded). It has a search field, and a pin and a close on each row.
- Select there offers Pin, Lock, Close and Move up or down. Reopen closed, Close others, Open every page, Name a group and Saved layouts are in its menu.
- Stored tabs do not change. They already stay on one device (`openTabs` is in `OWN`, `files/state.ts:53`), so nothing done here touches the computer.
- Docking and sizes get one sentence, "Side by side works on a wider screen", instead of nine disabled lines. Layouts can be seen, renamed, deleted and set to open at start on a wide window.
- On a phone "Open in a new tab" becomes "Keep in Open pages".

### When the phone arrangement is used

- The only test today is `max-width: 700px` (`shell.ts:76`). The iPhone app allows landscape (`Info.plist:68-70`), so a phone turned sideways, about 844 px wide, gets the desktop arrangement.
- New rule: width up to 700 px, or height up to 500 px with a coarse pointer.
- Turned sideways, the five buttons stand as a column on the left. The page keeps the full height.
- Desktop keeps everything as it is today. A tablet keeps its list at the side, with Add on top of it. Its head has back, the path behind the name of the folder and the dots of the folder, and it gains the line and the one bar for picks.

## 3. Where status lives

One thing in one place, so the same work is never told twice.

| What | Where | When |
|---|---|---|
| Are my files safe | **The safety line**, under the search field on Home, My files, folders, Photos, Shared, Recent, Starred, Search and Storage places | Always |
| Other work: export, save to the phone, convert, downloads | **Work strip**, 48 px above the bottom bar: "3 other jobs are running", without a share, so that one figure on the page answers whether the files are finished | Only while it runs |
| Work that ended or failed | Bell, and More, Right now | Stays until cleared |

**The line has two heights.**
- All well: one row of 40 px, "All 214 files are safe. At GitHub, today 14:20".
- Sending, waiting or needing the person: 72 px with a bar, a percentage and one button.
- Words and decisions stay those of `safety.ts`. Locking on this device belongs to the line too, so adding files is one story from start to end.
- On an iPhone the line says "Keep the app open" while sending.

**Pressing the line opens the sheet "Uploads".** The other branch calls it "Copies of your files". Rename it, because "upload" is the owner's word. In order:
1. The line.
2. Search field, and chips: All, Needs you, Not sent, Sending, Waiting, Finished.
3. The groups with counts. The count says files, never parts.
4. Foot: **Try all again**, **Pause on this phone**, Select.
5. Last row: **Can I delete the app?**

Notes for whoever builds it:
- The sheet shows part of a group and then "and 120 more". Search and chips must ask the engine, not the rows on screen. **Engine**
- Pause must not use `place.off`. That writes to the account record, so it would rest the place for every device. A pause for this phone only is needed. **Engine**
- "Send this first" for picked files. **Engine**
- There is no "stop upload". The file is locked here already, and stopping would only leave it without a copy.

**Every file says its state in words**: "Safe at GitHub", "Sending 40%", "Only on this device, waiting". The lone cloud icon goes, because it looks like "uploaded".

## 4. The places

### Home
1. Head, and the field "Search everything".
2. Safety line.
3. **Lately**: 8 files with dots and Select, then "All recent files".
4. **Shared now**: only while links exist, up to 2.
5. **Tidy up**: Find twins, Empty the bin (with its size), Make room on this phone.

The greeting shrinks to one line. The card for copies is replaced by the line, which is also the truth: the card said "Everything is copied" while files were waiting. The Photos card repeats the bar and goes.

### My files
1. Head, and the field "Search my files", or "Search in Holidays" inside a folder.
2. Safety line.
3. At the top level only, four tiles: **Recent, Starred, Shared, Bin**.
4. Tool row: `Date` (sort), `Filter`, list or grid, **Select**. It wraps with large text and never scrolls sideways. Filters in use appear below as chips with a cross.
5. Folders, then files. A row is 64 px: picture, name, then "Safe, 1.4 MB, yesterday", and dots 48 px wide.

- List is the default for a new person. A choice already made is kept.
- Sort sheet: name, date, size, type, each both ways, the same for list and grid.
- Filter sheet: kind, date, place, safe or not yet, tag, starred, shared. Above the button: "Show 38".
- Path: the back arrow and the folder name. Pressing the name opens the whole path as a sheet.
- The folder's own actions are the dots in the head, with Export this folder (the kind is asked first), More info, and Paste here only while something is copied.

### Photos
- Three across, month heads that stick, and a calendar button in the tool row to jump to a month. Nothing lies over the pictures.
- Search field, Filter and Select as in My files. Each month head has a tick while picking.
- No limit of 1500. If one is needed, the page says so and offers more. Filters must work here and in the Bin, or not be shown. Today they change nothing.

### More
A page, not a sheet with 47 rows. It fits one screen:
1. Field "Find a page, setting or tool".
2. Account card: name, **Lock now**.
3. Eight tiles: Shared, Recent, Starred, Bin, Storage places, Tools, Settings, Open pages.
4. Six folded groups, each naming what is inside:
   - **Work**: Right now, Notifications, Downloads, VPN, Reset meter
   - **Make**: Draw, Authenticator, Extensions, the three tools used last
   - **You and the look**: Account, Appearance, Motion, Accessibility, Locks, Support tickets
   - **The app**: History, What is new, Updates, Problems, the duck
   - **Help**: Help, People ask, Tour, First setup
   - **Needs a computer**: Drives, Data folder, A host of your own, Test machines, Virtual disks, Quick pack, Installer builder, Runner pack. One sentence says why. Each page offers "Send the link to my computer" where that makes sense.
5. **About this page**: copy its link, change the look of a part, lock a part, keep it in Open pages, reload. This is the phone's way to the right-click menu. "A part" starts a mode in which the next press chooses it, as Appearance does now.

## 5. Adding files

Press Add. A sheet rises. The first line says where things go: **"Into Holidays. Change"**. Today New adds to the top folder from Recent and Photos without saying so.

- Large: **Photos and files**, **Take a photo**
- Lines: Add a folder, New folder, New text file (and Document, Sheet, Slides once the editor is merged), Save from a link someone sent
- Last: Connect a storage place, Open a tool

After choosing:
- The sheet closes and the line says "Locking 12 files, 3 done", then "Sending", then "Safe". No message that vanishes after 5 seconds carries this alone.
- The new files are marked in the list until the person leaves the folder.
- **Undo** takes what was just added to the bin. `bring` returns only a job, not the new ids. **Engine**

Files another app shares use the same sheet.

## 6. Opening a file, and its menu

### Opening
- A tap opens it. Images, video, sound, PDF, text, sheets, archives and mail open in the viewer, never in their menu. The eight most common kinds have a board each (`ViewPicture` to `ViewMail`). Documents, sheets and slides use the editor with its own phone screens (`PhoneDocument`, `PhoneSheet`, `PhoneSlides`).
- Viewer head: back, name, **Share**, dots. Size and "3 of 40" stand below the name.
- Viewer foot, for that kind only. Pictures: smaller, larger, turn, slides. Text: search, change. Tables: search, sheets.
- Swipe for the next one, two fingers to enlarge, one finger to move an enlarged picture, pull down to close. The arrows stay. **New**
- More info opens over the file. It no longer closes it.
- The editor's File task keeps its own list. Add More info there, so its words match.

### The menu of one file (the dots)

Head: picture, name, "1.4 MB, yesterday", and the state in words. Pressing the head opens the file.

**Four large buttons: More info, Share, Save to phone, Move.**

| Group | Lines |
|---|---|
| First level | Select, Rename, Star |
| "Send or save another way" (another app, another kind, Zip) | Send to another app, Download as, Export |
| "Copy" (to a folder, the file, its name) | Copy to, Copy, Cut, Copy the name |
| "Marks" (tags, colour, on this phone) | Tags and note, Folder colour (folders), Keep on this phone |
| Alone, after a gap, in red | Move to the bin |

- A folded group always says what is in it. Opening one does not close the sheet.
- Opening the menu no longer picks the file. Select does.
- The menu search stays. It is a magnifier in the sheet head and never takes the focus by itself.
- Cut and Copy put a strip above the bottom bar: "2 files ready. **Paste here**. Cancel". It follows the person from folder to folder, so Paste works on a phone at last.
- "Keep on this phone" shows a mark on the file, and its opposite is "Let it go from this phone". Today `keepHere` only fetches the parts and remembers nothing, and `makeRoom` may remove them again. **Engine**

### More info

A sheet, the same for one file, a folder and many picked.

1. **Is it safe?** "Safe at GitHub and at your own host", or "Not yet: 40% sent". Then a row for this phone and for each place.
2. **If the app is deleted from this phone**: one sentence and a link.
   - "This file stays. It is at GitHub."
   - "This file would be lost. It is only on this phone."
   - "Cannot tell right now. The places have not been asked."
   - Then: **Can I delete the app?**
3. Facts: size, kind, changed, added, folder (opens it), tags, note, kept here, shared or not.
4. Versions: look, bring back.
5. What others see, folded.

For many: total size, how many are safe, and "Show the 3 that are not".

### "Can I delete the app?"

One screen, also in Settings, Data and at the foot of Uploads. The answer is **Yes**, **Not yet** or **Cannot tell**. Yes needs every line:

| Line | If not |
|---|---|
| Every file and its list are at a place | Show those files, Send now |
| The place also has a copy of the account record | Send now |
| The places were asked just now | "No connection. Cannot tell." |
| You can get in again | Account on a host: the email and password. Account on this device only: the recovery key and the sign-in of the storage place |
| Nothing else here would be lost | The list below, with Export |

- **Files are not everything.** These live only in this phone's storage: authenticator codes, writer pages, drawings, API collections, support tickets, history, locks and kept colours. Most settings travel with the account. Saying Yes because the files are safe would cost somebody their sign-in codes. With codes present the answer is Not yet until they are exported or the person says they can go.
- The app cannot know whether the recovery key was kept. It asks, and offers **Try my key**, a check on this phone that sends nothing. **Engine**
- When the wish is only for space, the screen offers **Make room on this phone** first. It shows what goes and what stays, lets go only files that are safe, and asks once.
- The words never say "delete" on a button that deletes nothing.

## 7. Picking many

### How it starts
1. **Select** in the tool row, in every list.
2. **Long press** for 0.45 s on a row, tile or photo, with a small tap of the phone. This uses pointer events, not `contextmenu`, which an iPhone does not send.
3. Select in the menu of one file.

### While picking
- Drag over: keep the finger down after a long press and move. Near the edge the list scrolls. In picking mode, a drag on the column of ticks does the same. A plain drag elsewhere still scrolls.
- Head: cross, "12 picked, 48 MB", **All**.
- One button, **Pick by**, stands where Select stood, so the list does not move down. Its sheet has chips for kind, date and state, **Pick the others instead** and **Pick none**. By date: today, this week, a month, older than a date.
- Group heads have a tick, as in Photos by month.
- Search, sort and filters stay usable. What was picked stays picked, and the head says "12 picked, 3 not shown". Pressing it lists all picked with a cross on each. Today filters vanish and hidden picks are dropped.
- Picks end with the cross, Back, or leaving the page. "Your last picks: bring them back" stands for 10 s. **New**

### The bar
It takes the place of the bottom bar, 72 px, icons with words:

| Files | Photos | Bin | Shared | Other lists |
|---|---|---|---|---|
| Share, Save, Move, Bin, More | Share, Save, Move, Bin, More | Put back, Delete forever | Copy links, Stop | The two main actions, More |

**More for picked files**: More info, Star or unstar, Tags, Rename, Keep or let go, Folder colour, Copy to, Copy, Cut, Send to another app, Download as, Export, Send first. The same groups as the menu of one file, with search.

One bar serves files and every other list. The wrapping row of 4 to 7 text buttons (`records/selection.ts:83-89`) becomes this bar on a phone. Its preview, "9 of 12 will change, 3 left out, and why", stays.

## 8. Bulk actions and how each is undone

Undo is a message above the bar for 10 s, and only where the app can keep that word. Saved to the phone, handed to another app, packed, exported, a link copied, a request sent: the message says so and offers nothing. Where a file was made it offers to open it. The last ten actions also keep an Undo in Right now until the app closes. **New**

| Action | New here? | The way back |
|---|---|---|
| Move | no | Undo: each goes to its old folder |
| Copy to, Paste | no | Undo: the copies go to the bin. `copy` already returns their ids |
| To the bin | no | Undo, or Put back |
| Star, unstar | undo is new | Undo with the value of each before |
| Tags: add or remove for many | **new** | Undo with the tags of each before. `mark` sets one value for all ids, so it must be called by group or tags would be overwritten |
| Folder colour | undo is new | Undo with the colour of each |
| Rename many: find and replace, number, date in front, with a preview | **new** | Undo: each old name |
| Keep here, let go | **new, engine** | The opposite. Let go is refused when this is the only copy |
| Add files | undo is new, engine | Undo: they go to the bin |
| Twins: tick all but the newest, the oldest, or those in one folder | **new** | To the bin, so Undo |
| Put back many | no | Undo: back to the bin |
| Delete forever, Empty the bin | no | None. Two keys and a held button, as now |
| Bin: pick older than 30 days | **new** | Only picks |
| Links: stop many, stop all | **new** for links at a place | None. A question first, naming how many. A new link can be made |
| Links: copy many | **new** | Nothing to undo |
| Requests: run many | **new** | None. With anything but GET among them a question comes first and lists those requests |
| Devices: lock many | **new**, engine | None. They lock when they are online next |
| Places: rest or use many | **new** | Undo. It says "for all your devices" |
| Places: remove many | **not offered** | One at a time, because each decides where copies are |
| Uploads: try again, pause, send first | partly new, engine | The opposite button |
| Right now: go on with all, stop all, retry all | **new** | Pause and go on undo each other. Stop asks first |
| Downloads: pause, go on, clear picked | **new** for picked | Clearing touches the list, not the files |
| Devices: take off many | **new** | None. A question first. It can sign in again |
| People on your host: one limit for many | **new** | Undo with the old limits |
| VPN files: remove many | **new** | None. A question first |
| Notifications, History | no | As now. Dismiss gets Undo |
| Locks: lock again many, remove many | **new** | Remove needs each code, so it is not one press |
| Tickets, authenticator: select all | **new** | Export first is offered. Removing codes is final |
| Chats, writer pages, drawings: export, delete many | **new** | Delete is carried out after the 10 s, so Undo works |
| Base64 and converter: save all | partly new | Nothing to undo |
| API: runs and history, pick and export | **new** | Clear asks first |
| Minecraft servers: start, stop many | **new** | The opposite. Stop asks when players are in |
| Open pages: close, pin, lock | **new** | Reopen closed |

An action that cannot be undone says so before, in one sentence. A link is never stopped "in 10 seconds" with an Undo: if the app closes meanwhile, it would stay open.

## 9. Search

### One search over everything
Opened from the field on Home, the magnifier elsewhere, or More. It joins the command palette and the Search page.

- Empty: last searches, last files, six suggestions.
- Typing: grouped results, and chips **All, Files, Pages, Settings, Tools, Actions**.
- Files are found by **name, tag, note and folder**, with a pattern too. Today the palette finds names only, 12 at most, and never with a pattern.
- With Files chosen: kind, date, size, place, safe or not, starred, shared, folder. Then Select, and the whole bulk bar.
- "Show all 214 files" instead of an end at 80.
- Settings that are a switch can be turned in the result.
- Old names lead to new places: "tabs", "details", "right click", "command palette", "New".
- New entries are needed for parts inside pages, because some are four taps deep: each section of API, Models, Minecraft servers and the web builder, the accessibility panel, quiet hours, and what the item menu does.
- One honest line: "Words inside files are not searched."

### Lists with a field of their own
The field is always there, also with two rows, so its place is learned. All have the pattern builder.

| List | Finds | Filters |
|---|---|---|
| My files, a folder | name, tag, note; this folder and below | kind, date, size, place, safe, star, shared |
| Recent, Starred | the same | the same |
| Bin | name, old folder | kind, date, when it was binned (**Engine** if that is not kept) |
| Photos | name, folder, tag, month in words | picture or video, year, place, safe |
| Shared | file name, place | at a place or from a computer |
| Uploads | file name, place | needs you, not sent, sending, waiting, finished |
| Storage places | name, kind | needs you, resting |
| Twins | name, folder | size, kind |
| Downloads | name, website | state |
| VPN files | name, server | kind |
| Devices, people | name, email | last seen, limit |
| Right now | name | kind, state |
| Notifications, History | as now | kinds, dates folded into one chip |
| Versions of the app | number, words | none |
| Folder sheet (Move to) | folder name | last used folders first |
| More, Open pages, Tools | name, old name, both languages | works on a phone |
| Settings | every setting | section, changed by me |
| Motion, Appearance, part editor | kind or property | changed |
| Schedules | rule name | on, off |
| Locks, tickets, authenticator, changed elements | as now, always shown | as now |
| Inside a file: text, table, archive, mail | words or names, with next and previous | none |
| API (history, variables), Base64, writer, chats, models, web builder pages | name, text | date |

Settings with only a few rows (sound, name, school) get no field of their own. The one on top of Settings covers them.

## 10. Settings, lock and the other pages

- **Settings** opens as a list of sections with the search on top, not on Connection. "Connection" splits in two: **Opening and locking** (Face ID, password, lock by itself, recovery key) and **Places and sending** (places, copies, downloads, VPN). Other sections keep their names.
- The Face ID switch stands first in Opening and locking, and again on Account. The offer after sign-in stays as the Face ID branch has it. Face ID asks by itself only after the person signed out (`SignedOut`), never because the app was opened or came back. On an ordinary lock screen (`LockScreen`) its button waits for a press, the password stands below, and "Still working" shows no file name. The times of "lock by itself" say when the files lock. Until then the person comes back straight to the files and nothing asks. The code and the sentence of that branch still ask by themselves on opening and have to follow.
- Pages with a list and details (History, Help, Motion, Notifications) open the details as a page or sheet, not under the list. Notification rules and quiet hours move to the top of that page behind "What reaches me".
- Rows of many sub-tabs become one button with the name of the part and a list: API (7), game server (9), models, web builder.
- The web builder shows the page, with Parts, Layers and Settings as sheets. Select picks several elements. The element menu opens from dots.
- The part editor and colour picker become sheets.
- Texts for a phone: no "drop files here", no "press S", no "right click", no key names. The tour gets phone steps, since today two of them point at things a phone does not draw.
- Messages stand directly above the bar. Targets are 48 px.
- Plain look: the same arrangement and order, without icons and glass. Its menu bar becomes "All commands" in More.

## 11. People used to today's places

- Once after the update Home shows a small card, "Some things moved", with three lines: Shared is in My files. Tabs are in More, Open pages. Add is in the middle. Buttons: **Show me**, **Fine**. It never returns, and Help keeps it.
- Home, My files and More keep their names and order. Photos moves one place to the right. More stays last.
- Whoever wants Shared in the bar chooses it in Settings.
- All addresses (`#/shared`, `#/recent`, `#/files/...`) keep working. Open tabs, pins, filters, list or grid, tool order and locks stay.
- The search knows every old name.
- No choice of "old phone layout". Two arrangements would mean two sets of faults.

## 12. Every feature and its home

Short forms: **H** Home, **F** My files, **A** Add, **P** Photos, **M** More, **S** Settings (M, Settings), **dots** the menu of a file, **Sel** picking, **Q** found by the search. The number is taps.

### Files part

| id | Home on a phone | Taps |
|---|---|---|
| nav-bottom-bar | Foot: Home, My files, Add, Photos, More | 0 |
| nav-more | M, a page with tiles and groups | 1 |
| nav-tabs | M, Open pages. No row | 2 |
| nav-tab-menu | M, Open pages, dots or Select. Docking: one sentence | 3 |
| nav-title-find | Field on H and on each list | 0 |
| nav-palette | The same field on H, or the magnifier | 1 |
| nav-palette-file-actions | Search, chip Actions. Also A, line, and M | 2 |
| nav-title-buttons | Head: bell and face | 1 |
| nav-new | A | 1 |
| nav-page-menu | M, About this page | 2 |
| menu-shell | Sheet from the foot, everywhere | 1 |
| home | H | 0 |
| home-add | A | 1 |
| home-card-places | Safety line | 0 |
| home-card-drive | M, Needs a computer, Drives | 3 |
| home-card-photos | P | 1 |
| home-twins | H, Tidy up, Find twins. Also Q | 1 |
| home-lately | H, Lately | 0 |
| files-folder | F, folder | 2 |
| files-path | Folder name in the head | 1 |
| files-empty | In place of the list | 0 |
| files-header-export | Dots in the folder head, Export | 2 |
| files-header-more | Dots in the folder head, with Paste and Select all | 1 |
| files-details-button | Dots in the head, More info | 2 |
| files-view-switch | Tool row | 1 |
| files-filters | Tool row, Filter | 1 |
| files-sort | Tool row, first button | 1 |
| files-tile | The row or tile, with its state in words | 0 |
| select-start | Tool row, Select; long press; dots, Select | 1 |
| select-all | Sel head, All | 1 |
| select-none | Sel head, cross; Pick by, Pick none | 1 |
| select-bar | In place of the bottom bar | 0 |
| select-bar-bin | The same, on Bin | 0 |
| item-open | Tap; head of the menu | 1 |
| item-new-tab | Folder dots, Marks, Keep in Open pages | 3 |
| item-outside | Computer only. On a phone: dots, Send another way, Send to another app | 3 |
| item-share | Dots, Share; bar | 2 |
| item-send | Dots, Send another way, Send to another app | 3 |
| item-download | Dots, Save to phone; bar | 2 |
| item-download-as | Dots, Send another way, Download as | 3 |
| item-export | Dots, Send, convert or pack, Export: as it is, Zip, 7z, Tar and six more kinds | 3 |
| item-rename | Dots, Rename. Many: bar, More | 2 |
| item-move | Dots, Move; bar | 2 |
| item-copy-to | Dots, Copy, Copy to | 3 |
| item-cut-copy | Dots, Copy, Cut or Copy | 3 |
| item-paste | Strip above the bottom bar; folder dots | 1 |
| item-star | Dots, Star | 2 |
| item-colour | Folder dots, Marks, Folder colour | 3 |
| item-tags | Dots, Marks, Tags and note, with a list of tags in use | 3 |
| item-keep | Dots, Marks, Keep on this phone, and its opposite | 3 |
| item-copy-name | Dots, Copy, Copy the name | 3 |
| item-details | Dots, More info | 2 |
| item-bin | Dots, Move to the bin; bar | 2 |
| area-menu | A for new things; strip for Paste; Select, All | 2 |
| details-panel | Dots, More info | 2 |
| details-copies | More info, first part | 2 |
| details-versions | More info, Versions | 3 |
| details-add-place | More info, Connect a place | 3 |
| add-files | A, Photos and files | 2 |
| add-folder | A, Add a folder | 2 |
| add-photo | A, Take a photo | 2 |
| add-drop | Tablet and desktop. On a phone: A, and Move | 2 |
| add-shared-in | Share sheet of the phone, then the folder sheet | 1 |
| new-folder | A, New folder; folder sheet | 2 |
| new-text | A, New text file | 2 |
| sheet-folder | Opens from Move, Copy to, Add | 0 |
| sheet-clash | Opens by itself | 0 |
| recent | F, Recent tile; H, All recent files | 2 |
| starred | F, Starred | 2 |
| bin | F, Bin | 2 |
| bin-restore | Dots of a file in the bin, Put back; bar | 2 |
| bin-forget | Dots of a file in the bin, Delete forever; bar | 2 |
| bin-empty | F, Bin, Empty; H, Tidy up | 1 to 3 |
| search-page | Field on H | 1 |
| photos | P | 1 |
| photos-menu | Photo open, dots; or long press, More | 2 |
| viewer | Tap a file | 1 |
| viewer-picture | Viewer foot, or two fingers | 2 |
| viewer-media | Viewer | 1 |
| viewer-pdf | Viewer | 1 |
| viewer-text | Viewer foot: search, change | 2 |
| viewer-sheet | Viewer, or the editor once merged | 1 |
| viewer-office | Viewer, or the editor once merged | 1 |
| viewer-slides | Viewer, or the editor once merged | 1 |
| viewer-archive | Viewer, with search over the names | 1 |
| viewer-mail | Viewer, with search | 1 |
| viewer-other | Viewer | 1 |
| viewer-take | Viewer head: Share, dots | 2 |
| share-sheet | Dots, Share | 2 |
| share-live | Share, "Straight to a computer". A page of its own: which computer, how long, packed before or later, the terms of Cloudflare. **New** on a phone | 3 |
| share-link-card | After a link is made; Shared, link | 3 |
| shared-page | F, Shared; M, Shared | 2 |
| shared-link | Shared, the link's dots. Stop asks first | 3 |
| shared-live | Shared, the link opens as a page: time left, more time, orders, requests for time, keep packed, who is held back, stop, take off the list. **New** on a phone | 3 |
| shared-open | Shared, Open a link; A; sign-in form | 2 |
| places | Uploads sheet, Storage places; M, Storage places | 2 |
| places-send | Uploads sheet; Storage places, Send now | 3 |
| places-check | Storage places, dots | 3 |
| places-copies | Storage places, Copies of every file | 3 |
| places-room | H, Tidy up, Make room, which shows first what goes; S, Data | 2 |
| place-menu | Storage places, dots. Connect again is a button on the card | 3 |
| place-connect | A, Connect a storage place | 2 |
| place-connect-computer | Same sheet, under Needs a computer | 2 |
| downloads | M, Work, Downloads | 3 |
| downloads-item | On that page, dots. Q | 4, Q |
| downloads-start | Same page, one sentence: on a computer | 3 |
| drives | M, Needs a computer, Drives | 3 |
| vpn | M, Work, VPN. Both switches disabled, with the reason in view | 3 |
| vpn-add | VPN, Add files. Q | 4, Q |
| vpn-row | VPN, dots on a row. Q | 4, Q |
| host | M, Needs a computer, A host of your own, with "Send the steps" | 3 |
| host-run | Same page, first for the owner of a host | 3 |
| host-people | Same page, with search and Select | 3 |
| account | Face in the head | 1 |
| account-lock | M, Lock now | 2 |
| account-devices | Face, Devices. Taking off asks first | 2 |
| account-add-device | Face, Add a phone or computer | 2 |
| account-password | Face, Password; S, Opening and locking | 2 |
| account-move | Face, Move the account | 2 |
| account-signout | Face, Sign out; lock screen | 2 |
| gate | First screen | 0 |
| gate-host | Sign-in, "Account at: shared host. Change", always in view | 1 |
| gate-lost | Sign-in, I forgot it | 1 |
| gate-place | I forgot it, The host is gone | 2 |
| keep-sheet | After a new account. Also where "Can I delete the app?" explains the key | 0 |
| lock-screen | Covers everything while locked | 0 |
| face-id | Offer after sign-in; lock screen; S, Opening and locking; Face, Account | 0 to 3 |
| safe-line | Under the search field on all file pages | 0 |
| safe-sheet | Press the line: Uploads | 1 |
| safe-mark | Words on every file; Filter, Not safe yet | 0 |
| delete-safe | Dots, More info; or line, Can I delete the app? | 2 |
| work-bar | Strip above the bottom bar | 0 |
| activity | Strip, whole page; M, Work, Right now | 2 |
| notifications | Bell | 1 |
| notice-rules | Bell, What reaches me | 2 |
| history | M, The app, History | 3 |
| data-folder | M, Needs a computer, Data folder | 3 |
| settings-connection (files) | S, Opening and locking, or Places and sending | 3 |
| settings-data (files) | S, Data | 3 |
| settings-other | S, section | 3 |

### Shell, pages and tools part

| id | Home on a phone | Taps |
|---|---|---|
| shell-title-bar | Head with name, bell, face. Search is its own field | 0 |
| shell-bottom-bar | Foot, as nav-bottom-bar | 0 |
| shell-side-list | Wide windows. On a phone: bar, four tiles on F, M | 1 to 2 |
| shell-work-bar | Strip with the number of pieces; sending is in the line | 0 |
| shell-status-line | Safety line | 0 |
| shell-new-menu | A | 1 |
| shell-menu-bar | Plain look: M, All commands | 2 |
| shell-context-menu | M, About this page; viewer dots for drawing; the setting's info sheet for its link | 2 |
| shell-menu-component | Sheet from the foot; the reason is written under a disabled line | 1 |
| shell-update-banner | Thin strip on H only, then the bell | 0 |
| shell-aid-strip | Under the head while an aid is on | 0 |
| shell-sign-in-cover | Covers everything | 0 |
| shell-not-found | In place of the page, with Home and the search | 0 |
| tabs-row | Not drawn. M, Open pages | 2 |
| tabs-new | M itself, or Open pages, plus | 1 |
| tabs-menu | M, Open pages, its dots | 3 |
| tabs-own-menu | M, Open pages, dots of a row | 3 |
| tabs-find | M, Open pages, field | 2 |
| tabs-layouts | M, Open pages, dots, Saved layouts. Q | 4, Q |
| tabs-group | M, Open pages, Select, Name a group. Q | 4, Q |
| catalog | M | 1 |
| palette | Field on H | 1 |
| palette-actions | Same, chip Actions | 2 |
| page-home | H | 0 |
| page-files | F | 1 |
| page-drives | M, Needs a computer | 3 |
| page-photos | P | 1 |
| page-shared | F, Shared | 2 |
| page-recent | F, Recent | 2 |
| page-starred | F, Starred | 2 |
| page-bin | F, Bin | 2 |
| page-search | Field on H | 1 |
| page-places | M, Storage places | 2 |
| page-downloads | M, Work | 3 |
| page-vpn | M, Work | 3 |
| page-host | M, Needs a computer | 3 |
| page-account | Face | 1 |
| page-activity | M, Work, Right now. Computer card and Drives shortcut not drawn | 3 |
| page-notifications | Bell | 1 |
| page-notification-rules | Bell, What reaches me. Desktop column not drawn | 2 |
| page-tools | M, Tools. Usable ones first | 2 |
| page-resets | M, Work, Reset meter | 3 |
| page-draw | M, Make, Draw; viewer dots, Draw on it | 3 |
| page-extensions | M, Make, Extensions | 3 |
| page-appearance | M, You and the look | 3 |
| page-locks | M, You and the look | 3 |
| page-tickets | M, You and the look | 3 |
| page-authenticator | M, Make, Authenticator | 3 |
| page-confusion | M, The app, the duck | 3 |
| page-history | M, The app; details as a page | 3 |
| page-changelog | M, The app | 3 |
| page-updates | M, The app. Says where a phone gets its update | 3 |
| page-questions | M, Help | 3 |
| page-problems | M, The app | 3 |
| page-data | M, Needs a computer | 3 |
| page-help | M, Help; articles open as pages | 3 |
| page-settings | M, Settings | 2 |
| settings-connection | S, Opening and locking, or Places and sending; reset meter under Time | 3 |
| settings-appearance | S, Appearance | 3 |
| settings-motion | S, Motion; or M, You and the look | 3 |
| settings-language | S, Language | 3 |
| settings-wording | S, Language, Own wording in view | 3 |
| settings-accessibility | S, Accessibility | 3 |
| settings-sound | S, Sound and voice | 3 |
| settings-time | S, Time | 3 |
| settings-schedules | S, Schedules. A rule is one line and opens as a sheet | 3 |
| settings-school | S, School mode | 3 |
| settings-name | S, App name | 3 |
| settings-surprise | S, Surprise | 3 |
| settings-help | S, Help and reminders | 3 |
| settings-data | S, Data, with Can I delete the app? | 3 |
| personal-accessibility-panel | M, You and the look, Accessibility | 3 |
| personal-appearance-editor | M, About this page, Change the look of a part | 3 |
| personal-colour-picker | Sheet from any colour field | 1 |
| personal-lock-wizard | M, About this page, Lock a part; Locks | 3 |
| personal-explainer | Press a disabled control | 1 |
| personal-tour | M, Help, Tour, with phone steps | 3 |
| personal-onboarding | First start; M, Help, First setup | 3 |
| personal-guides | Info button beside a heading, as a sheet | 1 |
| shared-bulk-bar | In place of the bottom bar | 0 |
| shared-search-box | Top of every list | 0 |
| shared-export | Sheet from any Export | 1 |
| tool-converter | M, Tools, File converter | 3 |
| tool-base64 | M, Tools, tool; Files and History get search and Save all | 3 |
| tool-types | M, Tools, Make types. Search also by "types", "schema", "interface" | 3 |
| tool-json | M, Tools, tool | 3 |
| tool-web-home | M, Tools, tool | 3 |
| tool-web-build | In a site, Build. Q | 4, Q |
| tool-web-pages | In a site, part list. Q | 5, Q |
| tool-web-versions | In a site, part list. Q | 5, Q |
| tool-web-element-menu | In Build, dots of the element | 1 |
| tool-web-host | In a site, part list. Q | 5, Q |
| tool-writer | M, Tools, tool, with search of pages | 3 |
| tool-regex | M, Tools, tool; builder beside every field | 3 |
| tool-colour | M, Tools, tool | 3 |
| tool-api-requests | M, Tools, tool. The list comes first, a request opens as a page | 3 |
| tool-api-variables | In API, part list. Q | 5, Q |
| tool-api-runs | In API, part list. Q | 5, Q |
| tool-api-share | In API, part list. Q | 5, Q |
| tool-api-docs | In API, part list. Q | 5, Q |
| tool-api-history | In API, part list. Q | 5, Q |
| tool-api-allowed | In API, part list. Q | 5, Q |
| tool-models-find | M, Tools, tool. Without a host: one sentence and how to get one | 3 |
| tool-models-here | In Models, part list. Q | 5, Q |
| tool-models-chat | In Models, part list. Q | 5, Q |
| tool-models-programs | In Models, part list. Q | 5, Q |
| tool-models-settings | In Models, part list. Q | 5, Q |
| tool-servers-list | M, Tools, tool | 3 |
| tool-servers-pages | In a server, part list. Q | 6, Q |
| tool-servers-new-world | In a server, part list. Q | 6, Q |
| tool-servers-door | In a server, part list. Q | 6, Q |
| tool-machines-overview | M, Needs a computer, Test machines | 3 |
| tool-machines-vms | Same page | 3 |
| tool-machines-disks | M, Needs a computer, Virtual disks | 3 |
| tool-machines-quick-pack | M, Needs a computer | 3 |
| tool-machines-installer | M, Needs a computer | 3 |
| tool-machines-runner | M, Needs a computer. Its GitHub route may work on a phone: check, and if so move it to Tools | 3 |

Every row marked Q with more than three taps depends on the new search entries in part 9. Until those exist, the rule is not met for them.

## 13. Boards to draw, in this order

All 390 by 844, English with Cantonese as the existing boards do it, with working controls, made-up files and a note beside each.

1. Home, all safe
2. Home, sending, with the strip
3. Home, a place needs you, and "Some things moved"
4. My files, top level
5. In a folder: filters in use, sort sheet
6. Picking by long press and drag, with Pick by
7. More for 12 picked
8. Menu of a file
9. More info: safe, not safe yet, and a folder
10. Uploads, with search and chips
11. Can I delete the app: Yes, Not yet (files on their way), Not yet (codes), Cannot tell
12. Add
13. Photos, and picking a month
14. Search: empty, all, files with filters
15. More
16. Open pages
17. Shared, with the question before stopping, sharing straight from a computer, and the page of such a link
18. Storage places
19. Bin, and the menu of a file in it
20. Viewer: picture, text with search, video, sound, PDF, sheet, archive and mail
21. Move to, with Paste strip
22. Tags and rename for many, with preview
23. Settings, and Opening and locking with Face ID
24. Lock screen, and after signing out
25. Turned sideways
26. Large text, dark, and the plain look

New words, to be checked by a Cantonese reader:

| English | Cantonese |
|---|---|
| Add | 加嘢 |
| Select | 揀多個 |
| More info | 詳細資料 |
| Save to phone | 存落手機 |
| Uploads | 上載 |
| Pause on this phone | 呢部手機暫停 |
| Try all again | 全部再試 |
| Can I delete the app? | 可唔可以刪除個程式？ |
| Open pages | 開咗嘅頁 |
| Needs a computer | 要用電腦 |
| Paste here | 貼喺呢度 |
| 12 picked | 揀咗 12 個 |
| Not safe yet | 仲未穩陣 |
| Some things moved | 有啲嘢搬咗位 |
| Opening and locking | 開鎖同上鎖 |

## 14. What has to be built

**Pages only, first** (this answers most of the complaint): the head, the bar with Add, no tab row, menus as sheets, the new item menu, Select with long press and drag, one bulk bar, search fields, More as a page, the Settings list, sideways use.

**With the two branches**: take the safety line and its sheet, rename it Uploads, add search and chips. Rename "Details" to "More info". Put Face ID in Opening and locking. Merge both before this work, because all three change `files/view.ts`, `files/pages.ts` and `shell.ts`.

**Engine**:
1. Pause sending on this device only
2. Send first
3. List of uploads that can be searched and read in pages
4. Keep on this device that is remembered and that Make room respects, and its opposite
5. Ids of what was just added
6. "Can I delete the app?" as one answer, including the age of the account record at each place
7. A local check of the recovery key

**Proof before it is called done**:
- A check at 390 and 1440 px that every action on the wide window can be reached on the narrow one.
- A check that every id above has its address or search entry.
- Long press, drag to pick and swipe tried on a real iPhone. They were judged from code only.

## 15. Open points

- **Shared out of the bar** is the one change that may annoy. If the owner shares daily, make Shared the default in place of Photos. The rest stays the same.
- **Authenticator codes and writer pages live only on one phone.** Letting them travel with the account, locked, would make "Yes" possible more often. That is a separate decision about security.
- **When an item was binned** may not be recorded. I did not confirm it.
- Opening single files out of an archive or a mail is a wish beyond this arrangement and is not included.
