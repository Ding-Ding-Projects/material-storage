# Material Storage on a phone: hand over

This is a design. Nothing in it is built yet, apart from two parts that are being built on branches of their own: the line that says whether everything is safe, and Face ID. `ARRANGEMENT.md` says where every feature goes and why. This file says what each board needs.

It is written by `node design/phone/build.mjs`. Change `handoff.mjs` or `words.mjs`, not this file.

## The canvas

`project/` is the folder to publish: 67 boards on 9 pages and `canvas.json`. Each board has the Tweaks accent, motion, dark and cantonese, and a note beside it. All files and people are made up.

- **First screen and getting around**: Home, all safe; Home, sending; Home, a place needs you; More; More, what needs a computer; Open pages; Right now
- **Files and picking many**: My files; In a folder, with filters; The filter sheet; Picking many; More for what is picked; Photos; Photos, a month picked; Move to, and Paste; Rename or tag many; Find twins; Bin; Bin, the menu of a file; The phone turned sideways; On a tablet
- **One file: open, menu, More info**: The menu of a file; The menu of a folder; More info, safe; More info, not safe yet; More info, a folder; More info for many; A picture open; A text with search; A video open; A sound open; A PDF open; A sheet open; An archive open; A mail open
- **Search**: Search, before typing; Search, everything; Search, files with filters
- **Adding, and how far it is**: Add; Just added; Uploads; Uploads, waiting only; Can I delete the app? Yes; Can I delete the app? Not yet, files are on their way; Can I delete the app? Not yet, codes are only here; Can I delete the app? Cannot tell; Storage places
- **Sharing**: Share a file; Share straight from a computer; Shared; A link from a computer, its page; Stop sharing, the question
- **Settings, Face ID and account**: Settings; Opening and locking; The lock screen; After signing out; Account
- **Tools**: Tools; A tool with many parts; Authenticator
- **Trouble, empty, and other looks**: The first day; Without a connection; A file was not sent; Notifications; Large text, 360 wide; The plain look, 360 wide; In Cantonese

## Sizes and rules

- Phone boards are 390 by 844. Two are 360 by 780, one is 844 by 390, one is a tablet of 820 by 1180.
- 47 px at the top belong to the clock and 34 px at the foot to the home line. Use `env(safe-area-inset-*)`, not these numbers.
- Head 56, search 48, line 48 when all is well and 72 otherwise, row 64, bar 64 above the home line, bar for picks 72. The arrangement says 40 for the quiet line. It is 48 here because it is a button.
- Everything that can be pressed is at least 48 by 48. A chip looks 36 high and takes presses on 48.
- Only what floats is glass: the bar, sheets, the strip. Pages are solid.
- Colours come from the tokens of `design/material.css`. Waiting keeps one colour with every accent, so it never looks like "not sent". A state is never told by colour alone: it has an icon and a word.
- Motion: a sheet rises in 420 ms, a fold turns its arrow, the bar of the line glints while something is sent. All of it stops with the motion setting and with reduced motion.
- A sheet closes with its cross, with a press beside it, with Escape and with a pull down. The pull is not drawn.
- A message stands above the bar for 10 seconds. It has Undo only where the app can keep that word. In `kit.mjs` a message has none unless it is written with `undoes`, or with `gone:` and `keep:` in a list. What cannot be undone and does harm asks first. What made a file offers to open it.
- Focus goes into a sheet when it opens and back to where it came from. The boards do not do this.

## In which order

1. Merge the branches for the line and for Face ID. They change `files/view.ts`, `files/pages.ts` and `shell.ts`, as this work does.
2. Pages only: the rule for a phone, the head, the bar with Add, no tab row, menus as sheets, the menu of a file, picking, the one bar for picks, search fields, More, Open pages, Settings as a list, sideways. This answers most of what was asked for.
3. Uploads with its search and chips, More info with the sentence about deleting the app.
4. What needs the engine, in the order of part 14 of the arrangement.

## Board by board

### First screen and getting around

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Home, all safe (`Main`) | home-lately, home-twins, places-room, home-add, nav-bottom-bar, nav-title-find, safe-line | The head, the line, Lately with picking, Shared now, Tidy up. Make room shows first what goes and what stays. Take away the tab row, the greeting card, the card for copies and the Photos card. | The time of the last check at each place, as `safety.ts` has it |
| Home, sending (`HomeSending`) | safe-line, work-bar | The ring on Home, which has words for a screen reader. The strip for other work has no figure, so one share on the page answers whether the files are finished. The list ends above it. | Share and time left from the sender. Other work counted apart from sending |
| Home, a place needs you (`HomeNeeds`) | safe-line, place-menu | The red mark on Home on every page. The card stands once after the update and is kept in Help. | Nothing |
| More (`More`) | nav-more, catalog, nav-page-menu, shell-context-menu | A page at its own address. Groups remember whether they are open. The search goes through every page, every tool and every setting, and knows old names and both languages. | Nothing |
| More, what needs a computer (`MoreComputer`) | page-drives, page-host, page-data, tool-machines-* | The sentence that says why. Send the link to my computer on each of these pages. | Nothing |
| Open pages (`OpenPages`) | nav-tabs, nav-tab-menu, tabs-* | The stored tabs as a list. Pin, close, order, lock, groups and layouts from the dots of a page, and the same for many. | Nothing |
| Right now (`RightNow`) | activity, work-bar | Search, chips, picking. Stop asks first. The last ten actions with Undo until the app closes, but only those that can be undone. | Undo for the actions of part 8 of the arrangement |

### Files and picking many

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| My files (`Files`) | files-*, recent, starred, bin | Tiles, tool row, rows of 64 with the state in words. | Nothing |
| In a folder, with filters (`Folder`) | files-folder, files-path, files-filters, files-header-more | Filters as chips, the path sheet, the menu of the folder. Export asks for the kind, as `askExport` does, for a folder as for a file. Paste stands in the menu only while something is copied. | Filter by place and by safe or not |
| The filter sheet (`FolderFilter`) | files-filters, files-sort | One sheet for filters, one for sorting, the same for list and tiles. The button counts. | The same as above |
| Picking many (`Picking`) | select-* | Long press of 450 ms with pointer events, drag over rows, scroll near the edge, drag on the ticks. When the head grows, the page scrolls by the same amount so that the row under the finger stays. Picks outlive search and filters. One button, Pick by, opens kind, date, state and the others instead, so the list starts where it stood before. Save, hand over, pack and copy a link have no Undo. | Nothing |
| More for what is picked (`PickingMore`) | select-bar, item-* | The groups of the menu of one file, for many. | Send first, keep and let go. Tags by group, because `mark` sets one value for all |
| Photos (`Photos`) | photos, photos-menu | Months that stick, the calendar button for the jump, state on a photo, no end at 1500. | Nothing |
| Photos, a month picked (`PhotosPick`) | photos, select-* | A tick for each month. | Nothing |
| Move to, and Paste (`MoveTo`) | sheet-folder, item-move, item-copy-to, item-paste | Search and the folders used last. The strip with Paste here follows from folder to folder. | Nothing |
| Rename or tag many (`TagsMany`) | item-rename, item-tags | A preview before anything changes, and what is left out and why. | Undo with the old name and the old tags of each file |
| Find twins (`Twins`) | home-twins | Pick by rule, search. The sentence about room and the warning when every copy is picked stay from today. | Nothing |
| Bin (`Bin`) | bin, bin-restore, bin-forget, bin-empty | Put back and Delete forever in the bar. The two keys and the held button of today stay and come after the question. | The day an item was binned, if it is not kept yet |
| Bin, the menu of a file (`BinMenu`) | bin-restore, bin-forget | A file in the bin never gets the menu of other files. | Nothing |
| The phone turned sideways (`Sideways`) | nav-bottom-bar | The phone arrangement also for a height up to 500 px with a coarse pointer. Safe areas left and right. While picking, count and actions share one row. Menus have two columns. | Nothing |
| On a tablet (`FilesTablet`) | shell-side-list | The list at the side stays, with Add on top. Back, the path and the dots of the folder stand in the head. It gains the line and the one bar for picks. More stands at the end of the list and the face in the head, so every page can be reached. | Nothing |

### One file: open, menu, More info

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| The menu of a file (`FileMenu`) | menu-shell, item-* | A sheet from the foot. Opening it does not pick the file. The bin stays at the foot, also with a group open. No focus in the search by itself. | Keep on this phone must be remembered, and Make room must respect it |
| The menu of a folder (`FolderMenu`) | item-colour, item-new-tab | The same menu. Folder colour and Keep in Open pages stand only here, Download as another kind only for files. The search of the menu still finds them and says for what they are. | Nothing |
| More info, safe (`InfoSafe`) | details-*, item-details, delete-safe | The word Details becomes More info everywhere. It opens over an open file. | Places that hold all parts of this file and its entry |
| More info, not safe yet (`InfoNot`) | details-copies, delete-safe | The same sheet with the share that was sent. | The same as above |
| More info, a folder (`InfoFolder`) | details-*, delete-safe | A folder speaks for the files inside it, with their number and how many are safe. | The count of files and of unsafe files below a folder. The line branch has it as `stand.files` and `stand.open` |
| More info for many (`InfoMany`) | details-panel | How many are picked, how large they are, how many are safe, and the names of those that are not. A folder has a sheet of its own. | The sum and the files that are not safe |
| A picture open (`ViewPicture`) | viewer-picture, viewer-take | Swipe, two fingers, pull down. The arrows stay. | Nothing |
| A text with search (`ViewText`) | viewer-text | Count, next, previous. | Nothing |
| A video open (`ViewVideo`) | viewer-media, viewer-take | Own buttons of 48 px under the picture: 10 s back, Play, 10 s on, Turn, and the slider. Every file opens in a viewer, never in its menu. | Nothing |
| A sound open (`ViewSound`) | viewer-media | The same row of buttons. | Nothing |
| A PDF open (`ViewPdf`) | viewer-pdf | Pages drawn by the app, with a list of pages. An `iframe` may show only the first page on an iPhone. | Nothing |
| A sheet open (`ViewSheet`) | viewer-sheet | The first row and column stay. Search marks cells. Change opens the editor. | Nothing |
| An archive open (`ViewArchive`) | viewer-archive | A search over the names. | Nothing |
| A mail open (`ViewMail`) | viewer-mail | Search in the text. Nothing is fetched from the internet. | Nothing |

### Search

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Search, before typing (`Search`) | search-page, palette | One page instead of the palette and the old search page. Last searches stay on this phone. | Nothing |
| Search, everything (`SearchAll`) | palette, palette-actions | Groups with counts, switches in the results, old names. | Tags, notes and folders in the search, with a pattern too |
| Search, files with filters (`SearchFiles`) | search-page, files-filters | No end at 80 files. The whole bar for picks. | The same as above |

### Adding, and how far it is

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Add (`Add`) | nav-new, add-*, new-* | The sheet says where things go and lets the person change it. The same sheet takes what another app shares. | Nothing |
| Just added (`Added`) | add-files, safe-line | Locking belongs to the line. New files stay marked until the person leaves the folder. | The ids of what was just added |
| Uploads (`Uploads`) | safe-sheet | The sheet of the other branch gets this name, a search, chips and picking. On a phone it may be a page or a tall sheet. | A list that can be searched and read in pages. Pause on this device only, never `place.off`. Send first |
| Uploads, waiting only (`UploadsPause`) | safe-sheet | One chip at a time. | The same as above |
| Can I delete the app? Yes (`DeleteYes`) | delete-safe | The page never has a button that says delete. | One answer from all checks, with the age of the account record at each place |
| Can I delete the app? Not yet, files are on their way (`DeleteSending`) | delete-safe, safe-sheet | Opened from Uploads and from More info while something is not sent. The number that would be lost, the share, the time left. It changes by itself when the last file is there. | The same numbers as the line |
| Can I delete the app? Not yet, codes are only here (`DeleteNotYet`) | delete-safe, page-authenticator | What lives only on this phone: codes, written pages, drawings, API collections, tickets, history, locks, kept colours. | A local check of the recovery key. Saving codes and pages as a locked file |
| Can I delete the app? Cannot tell (`DeleteCannot`) | delete-safe | What was known last, and when. | The time of the last answer |
| Storage places (`Places`) | places, place-menu, places-copies | Resting says that it is for all devices. Taking places away is not offered for many. | Nothing |

### Sharing

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Share a file (`Share`) | share-sheet, share-link-card | Two ways with what each means, then one button. The size limit of the connected place instead of 60 MB, which is the one of GitHub. Without a place the first way offers to connect one. | Nothing |
| Share straight from a computer (`ShareLive`) | share-live | Which computer, how long, packed before or later, the terms. Hours from 1 to 168 as today. | **New.** A phone cannot open a live link today (`ways.live` is empty there). Either the phone asks an app that is open on a computer, or it signs in to a server by itself. Until then this way says: open the app on a computer |
| Shared (`Shared`) | shared-page, shared-link, shared-open | Search, chips for the two kinds, picking. Only what is known is shown: size, when it was made, where it lies, and the time left of a live link. | Nothing |
| A link from a computer, its page (`SharedLive`) | shared-live | One page instead of a tall row: time left, more time, orders, requests for time, keep packed, held back, stop, take off the list. | **New on a phone.** Reading and steering a live link that runs on another computer. Today `shareMore` is refused when the link runs on another device |
| Stop sharing, the question (`SharedStop`) | shared-link | The question names how many. No Undo. | Nothing |

### Settings, Face ID and account

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Settings (`Settings`) | page-settings, settings-* | A list first. Connection becomes two sections. Old addresses lead to the new ones. | Nothing |
| Opening and locking (`SettingsLock`) | face-id, account-password | Takes the switch from the Face ID branch, but its sentence must change: that branch still says that it asks when the app opens and when you come back. The times are those of `files-idle`. | The check of the recovery key |
| The lock screen (`LockScreen`) | lock-screen, face-id | Locked by hand or after a time. Face ID never asks by itself here, so its button waits for a press. | Nothing |
| After signing out (`SignedOut`) | lock-screen, face-id, account-signout | The only screen on which Face ID asks by itself, once. The owner made this rule on the Face ID branch. | A way to sign in with Face ID after signing out, if the key may stay on the phone for it |
| Account (`Account`) | account-* | Search and picking for devices. Rename this device stays at its own row. It asks before taking one off, and signing out asks in a sheet, as today. | **New.** Taking off and locking other devices. Today only a new password locks them out |

### Tools

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Tools (`Tools`) | page-tools | What works on a phone first. | Nothing |
| A tool with many parts (`ToolApi`) | tool-api-* | The button with the name of the part. The same for Minecraft servers, models and the web builder. Sending anything but GET from a pick asks first, with the list of those requests. | Nothing |
| Authenticator (`Codes`) | page-authenticator | Search, picking, export before removing. The message after saving says where the file is and opens it. | Saving as a locked file |

### Trouble, empty, and other looks

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| The first day (`Empty`) | files-empty, personal-onboarding | Says where files are until a place is connected. | Nothing |
| Without a connection (`Offline`) | safe-line | The line of the other branch. | Nothing |
| A file was not sent (`UploadFailed`) | safe-sheet, safe-line | The reason in words, and its own button. The button in the line tries everything again. | The last reason for each file |
| Notifications (`Notices`) | notifications, notice-rules | What reaches me at the top, Undo for dismissing. | Nothing |
| Large text, 360 wide (`LargeText`) | all | Text up to a third larger at 360 wide. Nothing scrolls sideways. | Nothing |
| The plain look, 360 wide (`Plain`) | shell-menu-bar | The same order without icons and glass. The dots are the word More. | Nothing |
| In Cantonese (`Cantonese`) | all | Texts can be longer or shorter than in English. Nothing has a fixed width. | Nothing |

## Left out on purpose

An end, a password, opening only once and a count of openings for links at a storage place. The app cannot do them: such a link is open to everyone who has it until sharing is stopped. They would be new work in the engine and at the places. Sending only on Wi-Fi is not in the app either and is not drawn.

## Not drawn

The sheet for a name that exists already, the sign-in pages, the offer of Face ID after signing in, the viewer for slides, fonts and other rare kinds, downloads, VPN, drives, the host, history, updates, help, appearance, motion, the part editor, the lock wizard, the web builder, models and game servers. They keep what they hold today and take the frame of these boards: head, search, one column, sheets, the bar for picks. The editors have their own phone boards in `design/material-docs`.

## To be tried on a real iPhone

Long press and drag, the drag on the ticks, swipe between pictures, and the bar above the keyboard. They were drawn and tried in a browser on a computer only.

## Texts

904 texts. The Cantonese is to be checked by a Cantonese reader. `{n}` is a number.

| English | Cantonese |
| --- | --- |
| {n} at the top | {n} 個擺咗喺最上面 |
| {n} closed | 關咗 {n} 個 |
| {n} codes are locked in My files, as Sign-in codes | {n} 個碼鎖好，喺「我嘅檔案」，叫 Sign-in codes |
| {n} copied | 複製咗 {n} 個 |
| {n} deleted | 刪除咗 {n} 個 |
| {n} deleted forever | 永久刪除咗 {n} 個 |
| {n} dismissed | 收起咗 {n} 個 |
| {n} exported | 匯出咗 {n} 個 |
| {n} files | {n} 個檔案 |
| {n} found | 搵到 {n} 個 |
| {n} go on | {n} 件繼續 |
| {n} handed to the other app | 交咗 {n} 個俾第二個程式 |
| {n} kept on this phone | {n} 個留喺呢部手機 |
| {n} links copied | 複製咗 {n} 條連結 |
| {n} lock when they are online next | {n} 部下次上網就會鎖 |
| {n} locked | 鎖咗 {n} 個 |
| {n} marked as read | {n} 個當睇咗 |
| {n} moved | 搬咗 {n} 個 |
| {n} moved down | {n} 個移咗落去 |
| {n} moved to the bin | {n} 個掉咗入垃圾桶 |
| {n} moved up | {n} 個移咗上去 |
| {n} not safe yet | {n} 個仲未穩陣 |
| {n} not shown | {n} 個而家睇唔到 |
| {n} pasted | 貼咗 {n} 個 |
| {n} paused | {n} 件暫停咗 |
| {n} pinned | 釘住咗 {n} 個 |
| {n} put back | 放返咗 {n} 個出嚟 |
| {n} put in a group | {n} 個入咗組 |
| {n} ready to paste | {n} 個等緊貼上 |
| {n} safe at GitHub | {n} 個穩陣，喺 GitHub |
| {n} saved to the phone | 存咗 {n} 個落手機 |
| {n} start again | {n} 件由頭做過 |
| {n} stopped | 停咗 {n} 件 |
| {n} will be sent first | {n} 個會先送 |
| 1 at the door now | 而家 1 個喺門口 |
| 1 Dec | 12 月 1 日 |
| 1 file was not sent | 1 個檔案送唔到 |
| 1 hour | 1 個鐘 |
| 1 person is taking a file right now. | 而家有 1 個人攞緊檔案。 |
| 1.8 GB made free | 騰咗 1.8 GB 出嚟 |
| 10 s back | 倒返 10 秒 |
| 10 s on | 快進 10 秒 |
| 114 files exported | 匯出咗 114 個檔案 |
| 12 Dec | 12 月 12 日 |
| 12 files | 12 個檔案 |
| 12 files are safe | 12 個檔案穩陣 |
| 12 hours | 12 個鐘 |
| 12 picked | 揀咗 12 個 |
| 12 pictures are on the phone | 12 張相存咗落手機 |
| 17 Dec | 12 月 17 日 |
| 18 Dec | 12 月 18 日 |
| 2 Dec | 12 月 2 日 |
| 2 earlier ones | 2 個舊版本 |
| 2 Nov | 11 月 2 日 |
| 20 Dec | 12 月 20 日 |
| 200, 84 ms | 200，84 毫秒 |
| 22 Nov | 11 月 22 日 |
| 23 Dec | 12 月 23 日 |
| 24 Dec | 12 月 24 日 |
| 24 hours | 24 個鐘 |
| 25 Dec | 12 月 25 日 |
| 26 Dec | 12 月 26 日 |
| 26 Nov | 11 月 26 日 |
| 27 Dec | 12 月 27 日 |
| 28 Dec | 12 月 28 日 |
| 28 Nov | 11 月 28 日 |
| 29 Dec | 12 月 29 日 |
| 29 Nov | 11 月 29 日 |
| 3 days | 3 日 |
| 3 files added to Holidays | 加咗 3 個檔案入旅行 |
| 3 files are in the bin | 3 個檔案入咗垃圾桶 |
| 3 files wait. They go out when it is back and the app is open. | 3 個檔案等緊。有返網，又開住個程式，就會送出去。 |
| 3 other jobs are running | 仲有 3 件其他嘢做緊 |
| 30 Dec | 12 月 30 日 |
| 6 codes are locked in My files, as Sign-in codes | 6 個碼鎖好，喺「我嘅檔案」，叫 Sign-in codes |
| 6 hours | 6 個鐘 |
| 6 sign-in codes, 2 written pages, 1 drawing | 6 個登入碼、2 頁文字、1 幅畫 |
| 7 days | 7 日 |
| 7 files are not at GitHub. They would be lost. | 7 個檔案未去到 GitHub，會冇咗。 |
| 7 of 214 files are not at GitHub | 214 個檔案有 7 個未去到 GitHub |
| A button on the lock screen. It asks by itself only after you sign out. | 鎖屏有粒掣。淨係登出之後，佢先會自己問。 |
| A copy that someone already took stays with them. | 人哋已經攞咗嗰份，會留喺佢哋度。 |
| A host is a computer of yours that stays on. More, Needs a computer shows how to get one. | 主機即係你一部長開嘅電腦。「更多」嘅「要用電腦」有教點整。 |
| A host of your own | 自己嘅主機 |
| A link at GitHub has no end, and nobody counts who opens it. A link from a computer ends by itself and shows who orders. | 喺 GitHub 嘅連結冇限期，亦冇人數住邊個開過。由電腦嘅連結會自己完，仲見到邊個攞緊。 |
| A link from a computer ends in 30 min | 有條由電腦嘅連結仲有 30 分鐘就完 |
| A new tag | 新標籤 |
| A new version is there | 有新版本 |
| a page of your own | 自己嘅網頁 |
| A password, if you want one | 想要嘅話，加個密碼 |
| A phone may not do these things by itself. Open the app on a computer, or send the link there. | 手機自己做唔到呢啲。喺電腦開個程式，或者送條連結過去。 |
| A server by SFTP | 用 SFTP 嘅伺服器 |
| A short tour | 短短嘅導覽 |
| A to Z | A 至 Z |
| About this page | 關於呢一頁 |
| Accessibility | 無障礙 |
| Account | 帳戶 |
| account, look, motion, locks | 帳戶、外觀、動畫、鎖 |
| Actions | 動作 |
| Add | 加嘢 |
| Add a book | 加本書 |
| Add a code | 加個碼 |
| Add a folder | 加成個資料夾 |
| Add a phone or computer | 加部手機或者電腦 |
| Add files to Japan 2026 | 加檔案入 Japan 2026 |
| Add is in the middle. | 「加嘢」喺正中間。 |
| Added | 加入 |
| after 1 hour | 1 個鐘後 |
| after 1 minute | 1 分鐘後 |
| after 15 minutes | 15 分鐘之後 |
| after 5 minutes | 5 分鐘後 |
| Again | 再做 |
| All | 全部 |
| All 214 files are at GitHub | 214 個檔案全部喺 GitHub |
| All 214 files are safe | 214 個檔案全部穩陣 |
| All are tried again | 全部再試緊 |
| all day | 成日 |
| All picked | 揀咗嘅全部 |
| All recent files | 所有最近嘅檔案 |
| Allowed addresses | 准許嘅地址 |
| and 8 more. | 仲有 8 個。 |
| and 8 more. 11 of 12 change, 1 is left out because the name exists already. | 仲有 8 個。12 個入面改 11 個，1 個唔改，因為已經有呢個名。 |
| and quiet hours | 同安靜時段 |
| And the list with their names. | 連埋寫住佢哋個名嘅清單。 |
| another app, another kind, Zip | 第二個程式、第二種檔、Zip |
| Another computer | 第二部電腦 |
| Answered: {n} | 有回覆：{n} 個 |
| Any letters | 任何字 |
| Any size, and it ends by itself. That computer has to stay on. | 幾大都得，到時會自己完。嗰部電腦要一直開住。 |
| Anything between | 中間乜都得 |
| API client | API 客戶端 |
| App name | 程式名 |
| Appearance | 外觀 |
| Archive | 壓縮檔 |
| Archives | 壓縮檔 |
| Are all files there? | 檔案齊唔齊？ |
| As it is | 照原樣 |
| as it is, or as Zip, 7z or Tar | 照原樣，或者 Zip、7z、Tar |
| Ask again | 再問 |
| Asking | 問緊 |
| asks first | 會先問 |
| asks first where the copies should go | 會先問啲備份擺去邊 |
| At a place | 喺儲存地方 |
| at GitHub | 喺 GitHub |
| At GitHub | 喺 GitHub |
| At GitHub, today 14:20 | 喺 GitHub，今日 14:20 |
| at the shared host | 喺公用主機 |
| Authenticator | 驗證器 |
| Back | 返去 |
| Back to the requests | 返去請求 |
| Base64 | Base64 |
| Begins with | 開頭係 |
| Bin | 垃圾桶 |
| Book shop | 書店 |
| Bring back | 攞返 |
| build and try .* | 砌同試 .* |
| Came with it | 附件 |
| can go, the copies stay | 可以清走，備份仲喺度 |
| Can I delete the app? | 可唔可以刪除個程式？ |
| Cancel | 取消 |
| Cannot tell | 講唔到 |
| Change | 更改 |
| Change it | 改 |
| Change its name | 改佢個名 |
| Change the look of a part | 轉一部分嘅樣 |
| Change the name | 改名 |
| Change the password | 改密碼 |
| Changed | 改過 |
| Check | 檢查 |
| Check it | 驗下佢 |
| Checked just now, 14:20 | 啱啱查過，14:20 |
| Checking now: {n} | 查緊：{n} 個 |
| Choose the computer | 揀電腦 |
| Choose where | 揀放喺邊 |
| Clear | 清走 |
| Clear the search | 清走搜尋 |
| clock, zone, reset meter | 鐘、時區、重設計時 |
| Close | 關閉 |
| Close all others | 關晒其他 |
| Closed | 關咗 |
| Code | 碼 |
| Code copied | 複製咗個碼 |
| codes | 個碼 |
| Codes, written pages and drawings are in your files too. | 登入碼、文字同畫都喺你啲檔案入面。 |
| colour of folders, on this phone | 資料夾顏色、留喺手機 |
| Colour picker | 揀色 |
| colour, light or dark, the bar below | 顏色、光定暗、下面條列 |
| complete, today 14:20 | 齊晒，今日 14:20 |
| Connect | 接駁 |
| Connect a storage place | 接駁儲存地方 |
| Connect again | 再接駁 |
| Copies of every file | 每個檔案有幾多份 |
| Copy | 複製 |
| Copy 4 files to Family | 複製 4 個檔案去 Family |
| Copy here | 複製嚟呢度 |
| Copy or cut | 複製或者剪下 |
| Copy the code of | 複製個碼： |
| Copy the link | 複製連結 |
| Copy the link to this page | 複製呢頁嘅連結 |
| Copy the name | 複製個名 |
| Copy to | 複製去 |
| Copy to a folder | 複製去資料夾 |
| Copy, then paste | 複製，之後貼上 |
| Cut, then paste | 剪下，之後貼上 |
| Dark look | 暗色 |
| Data | 資料 |
| Data folder | 資料位置 |
| Date | 日期 |
| Date in front | 前面加日期 |
| December | 12 月 |
| December 2026 | 2026 年 12 月 |
| Delete | 刪除 |
| Delete forever | 永久刪除 |
| Delete forever? | 永久刪除？ |
| Description | 說明 |
| Direction | 次序 |
| Dismiss | 收起 |
| Do not pick | 唔揀 |
| Do not send | 唔好送 |
| Do you still have your recovery key? | 你仲有冇條救援匙？ |
| Docker is ready there | 嗰度 Docker 準備好 |
| Docker must run there. The app signs in with a key and never asks for a password. | 嗰度要行緊 Docker。個程式用鎖匙登入，唔會問你攞密碼。 |
| Document | 文件 |
| Documents | 文件 |
| documents, pictures, sound, tables | 文件、圖片、聲音、表格 |
| done | 搞掂 |
| Done | 搞掂 |
| done, nothing more can go | 搞掂，冇嘢再放得走 |
| Down | 下 |
| Download as another kind | 下載做第二種檔 |
| Downloads | 下載 |
| Draw | 畫畫 |
| draw, codes, extensions | 畫畫、驗證碼、外掛 |
| Drives | 磁碟 |
| drives, a host, test machines | 磁碟、主機、測試機 |
| Earlier version is back | 攞返咗舊版本 |
| Empty the bin | 清空垃圾桶 |
| Ends with | 結尾係 |
| English and Cantonese, own wording | 英文同廣東話、自己嘅字眼 |
| Equal files are stored once, so twins take no extra room. This is only for tidying. | 一樣嘅檔案淨係儲存一次，孖仔唔會佔多位。呢度淨係俾你執靚啲。 |
| Every page is open | 全部頁開晒 |
| Everyone who has the whole link can open it, without signing in, until you stop sharing. | 有成條連結嘅人，唔使登入就開到，直到你唔再分享。 |
| Everything else | 其他 |
| Everything is at GitHub, and you can get in again. | 所有嘢都喺 GitHub，你亦入得返嚟。 |
| Everything is locked on this phone before it goes anywhere. | 所有嘢喺呢部手機鎖好先會出去。 |
| Everything is sent now | 而家全部送晒 |
| Export | 匯出 |
| Export as it is, or as Zip, 7z or Tar | 照原樣匯出，或者 Zip、7z、Tar |
| Export this folder | 匯出呢個資料夾 |
| Extensions | 外掛 |
| Face ID waits until you press the button. | Face ID 會等你撳粒掣先問。 |
| Face ID, password, recovery key | Face ID、密碼、救援匙 |
| Facts | 資料 |
| fast and small | 又快又細 |
| File converter | 檔案轉換 |
| files | 個檔案 |
| Files | 檔案 |
| files found | 個檔案搵到 |
| files inside are not safe | 個檔案喺入面未穩陣 |
| files inside, all safe | 個檔案喺入面，全部穩陣 |
| Files stay only on this phone until you connect one. | 未接駁之前，檔案淨係喺呢部手機。 |
| Filter | 篩選 |
| Filter and pick these files | 篩選同揀呢啲檔案 |
| Find | 搵 |
| Find a code | 搵個碼 |
| Find a device | 搵部機 |
| Find a file or a folder | 搵檔案或者資料夾 |
| Find a folder | 搵資料夾 |
| Find a job | 搵一件工作 |
| Find a layout | 搵版面 |
| Find a page, setting or tool | 搵頁面、設定或者工具 |
| Find a request | 搵請求 |
| Find a setting | 搵設定 |
| Find a storage place | 搵儲存地方 |
| Find a tool | 搵工具 |
| Find an open page | 搵開咗嘅頁 |
| Find an order | 搵張單 |
| find and mix | 搵同撈 |
| Find and replace | 搵同換 |
| Find twins | 搵孖仔檔案 |
| Fine | 知道喇 |
| Finished | 搞掂咗 |
| First agree to the terms of Cloudflare. | 要先同意 Cloudflare 嘅條款。 |
| First setup | 第一次設定 |
| Folder | 資料夾 |
| Folder colour | 資料夾顏色 |
| Folder colour changed | 轉咗資料夾顏色 |
| Folders | 資料夾 |
| for all your devices | 你所有機都係 |
| For this file | 呢個檔案用 |
| For what is picked | 揀咗嘅可以點做 |
| For your information | 俾你知下 |
| Forget them | 唔好記住 |
| Forgotten | 唔記住喇 |
| Fourth place in the bar | 下面第四個位 |
| Free 1.8 GB | 騰出 1.8 GB |
| From | 寄件人 |
| From a computer | 由電腦 |
| from Desk computer, 3 h 20 min more | 由 Desk computer，仲有 3 個鐘 20 分鐘 |
| From Desk computer. It has to stay on. | 由 Desk computer。佢要一直開住。 |
| game servers, start and look after them | 遊戲伺服器，開同睇住佢哋 |
| GitHub is connected again | GitHub 接駁返 |
| GitHub needs you | GitHub 要你幫手 |
| GitHub said no, twice | GitHub 拒絕咗兩次 |
| GitHub said no, twice. It is still on this phone. | GitHub 拒絕咗兩次。檔案仲喺呢部手機。 |
| Give it | 俾 |
| Go on | 繼續 |
| Group | 組 |
| Held back by Grandma | 俾婆婆擋住 |
| Help | 幫手 |
| Help and reminders | 幫手同提醒 |
| here | 喺度 |
| History | 紀錄 |
| history, news, updates, problems | 紀錄、新嘢、更新、問題 |
| Holidays | 旅行 |
| Home | 主頁 |
| How | 點樣 |
| how much moves | 郁幾多 |
| How strong is it? | 有幾穩陣？ |
| I agree to them | 我同意 |
| I have files on a computer | 我有檔案喺電腦 |
| If the app is deleted now, this file would be lost. | 而家刪除個程式，呢個檔案就冇咗。 |
| If the app is deleted now, those files would be lost. The others are at GitHub. | 而家刪除個程式，嗰啲檔案就冇咗。其他喺 GitHub。 |
| If the app is deleted, every file in this folder stays. They are at GitHub. | 刪除咗個程式，呢個資料夾入面每個檔案仲喺度。佢哋喺 GitHub。 |
| If the app is deleted, these stay. | 就算刪除個程式，呢啲都仲喺度。 |
| If the app is deleted, this file stays. It is at GitHub. | 刪除咗個程式，呢個檔案仲喺度。佢喺 GitHub。 |
| in Holidays | 喺旅行入面 |
| In use on all your devices: {n} | 所有機都用緊：{n} 個 |
| Inside | 入面 |
| Installer builder | 安裝檔製作 |
| Into | 放入 |
| Is the list of the account there? | 帳戶清單喺唔喺嗰度？ |
| It does not accept the sign-in any more. | 佢唔再收呢個登入。 |
| It goes on | 繼續緊 |
| It goes on while this screen is open. | 呢個畫面開住就會繼續做。 |
| It hides the names of the files too. | 連檔名都收埋。 |
| It is asked whether Docker runs there | 問緊佢有冇行 Docker |
| It is locked the next time it is online, and its files are removed from it. It can sign in again with the password. | 佢下次上網就會鎖住，入面嘅檔案會清走。用密碼可以再登入。 |
| it is nowhere else | 第二度冇呢份 |
| It is off the list | 喺清單攞走咗 |
| It opens everything when the password is lost. Keep it on paper, not on this phone. | 唔記得密碼時，佢開到所有嘢。寫喺紙度，唔好擺喺呢部手機。 |
| It rests, for all your devices | 佢休息緊，所有機都係 |
| It saw me | 認到我 |
| It sends now | 而家送緊 |
| Its link is dead, and nothing of it is left there. | 條連結冇用喇，嗰度乜都冇留低。 |
| Japan | 日本 |
| JSON editor | JSON 編輯器 |
| Jump to a month | 跳去一個月 |
| just the files and folders | 淨係檔案同資料夾 |
| Keep | 留低 |
| Keep a locked copy, or they are gone with the app. | 存份鎖好嘅，如果唔係會同個程式一齊冇咗。 |
| Keep all | 全部留低 |
| Keep everything packed | 全部包定喺度 |
| Keep in Open pages | 留喺開咗嘅頁 |
| Keep it | 留低 |
| Keep on this phone | 留喺呢部手機 |
| keep on this phone, or let go | 留喺呢部手機，或者放手 |
| Keep the app open. About 3 min left. | 唔好離開個程式。大約仲要 3 分鐘。 |
| Keep them | 留低佢哋 |
| Kept in Open pages | 留咗喺開咗嘅頁 |
| Kind | 種類 |
| Language | 語言 |
| Larger | 大啲 |
| Largest first | 大嘅行先 |
| Last 7 days | 最近 7 日 |
| Last seen yesterday 21:05. Since then 7 files were added. | 上次睇到係琴日 21:05。之後加咗 7 個檔案。 |
| Lately | 最近 |
| Layout deleted | 刪除咗版面 |
| Let go. The copy at GitHub stays. | 放手咗。GitHub 嗰份仲喺度。 |
| Let in | 放行 |
| Let it go from this phone | 唔使留喺呢部手機 |
| Let it go on | 由佢繼續 |
| Let it rest | 俾佢休息 |
| Link copied | 複製咗連結 |
| Link someone sent you | 人哋俾你嘅連結 |
| link, look, lock | 連結、外觀、鎖 |
| links | 條連結 |
| List of books | 書嘅清單 |
| Load again | 再載入 |
| Loaded again | 載入咗 |
| Lock | 鎖 |
| Lock a part | 鎖住一部分 |
| Lock by itself | 自己上鎖 |
| Lock now | 即刻鎖 |
| Lock them | 鎖住佢哋 |
| Locked | 鎖住咗 |
| Locking 3 files, 1 done | 鎖緊 3 個檔案，1 個搞掂 |
| Locks | 鎖 |
| Locks on single parts | 個別部分嘅鎖 |
| Look again | 再睇 |
| Look at them | 睇下佢哋 |
| made | 整嗰日： |
| Mail | 電郵 |
| Make | 整嘢 |
| Make a new one | 整條新嘅 |
| Make room on this phone | 喺呢部手機騰位 |
| Make the link | 整條連結 |
| Make types | 整類型 |
| Marks | 記號 |
| Minecraft servers | Minecraft 伺服器 |
| Models | 模型 |
| More | 更多 |
| More for | 更多： |
| More for open pages | 開咗嘅頁仲可以點做 |
| More for this file | 呢個檔案仲可以點做 |
| More for this folder | 呢個資料夾仲可以點做 |
| More for what is picked | 揀咗嘅仲可以點做 |
| More info | 詳細資料 |
| More time | 加時間 |
| Motion | 動畫 |
| Move | 搬 |
| Move here | 搬嚟呢度 |
| Move the account to another host | 將帳戶搬去第二部主機 |
| Move to | 搬去 |
| Move to the bin | 掉入垃圾桶 |
| My files | 我嘅檔案 |
| Name | 名 |
| Name a group | 幫一組改名 |
| Name and address | 名同地址 |
| Name changed | 改咗名 |
| Name copied | 複製咗個名 |
| Name of the group | 組名 |
| Names | 名 |
| Need your own host | 要自己嘅主機 |
| Needs a computer | 要用電腦 |
| needs the sign-in again | 要再登入 |
| Needs you | 要你幫手 |
| never | 永遠唔會 |
| New document made | 開咗新文件 |
| New document, sheet or slides | 新文件、試算表或者投影片 |
| New folder | 新資料夾 |
| New folder here | 喺呢度開新資料夾 |
| New folder made | 開咗新資料夾 |
| New names are set | 改咗新名 |
| New password | 新密碼 |
| New request | 新請求 |
| New request made | 開咗新請求 |
| New text file | 新文字檔 |
| New text file made | 開咗新文字檔 |
| Newest first | 新嘅行先 |
| News about the app | 程式嘅新消息 |
| no | 冇 |
| No file is in this state. | 冇檔案係呢個狀態。 |
| No storage place yet | 仲未有儲存地方 |
| Nobody can be asked now, so only what was seen at GitHub yesterday counts as safe. | 而家冇得問，所以淨係琴日喺 GitHub 見到嘅先當穩陣。 |
| Nobody can bring these back, not even you. The copies at GitHub go too. | 冇人可以攞返，你都唔得。GitHub 嗰份都會冇埋。 |
| Nobody could be asked. | 問唔到。 |
| none | 冇 |
| not safe yet | 個仲未穩陣 |
| Not safe yet | 仲未穩陣 |
| Not sent | 送唔到 |
| not squeezed, for Linux | 唔壓縮，Linux 啱用 |
| not there yet | 仲未去到 |
| not used yet | 仲未用過 |
| Not used yet | 仲未用過 |
| Not yet | 仲未得 |
| Not yet: it waits | 仲未得：等緊 |
| Nothing else would be lost | 冇其他嘢會唔見 |
| Nothing here | 呢度冇嘢 |
| Nothing matches | 冇嘢啱 |
| Notifications | 通知 |
| November | 11 月 |
| November 2026 | 2026 年 11 月 |
| now Open pages, in More | 而家叫「開咗嘅頁」，喺「更多」 |
| Number them | 加編號 |
| Numbers | 數字 |
| of | / |
| Older | 更舊 |
| Older than a month | 舊過一個月 |
| Oldest first | 舊嘅行先 |
| on a wide window | 喺闊嘅視窗 |
| on its way | 攞緊 |
| On this board every key fits. | 呢塊板上邊，打乜都當啱。 |
| On this phone. Sending comes next. | 喺呢部手機。跟住就送出去。 |
| One book | 一本書 |
| Only a mixed-up mark is shown. Nobody keeps an address. | 淨係見到一個亂咗嘅記號。冇人留低地址。 |
| Only files that are safe are let go. You still see them in every list, and a press brings them back. | 淨係放走已經穩陣嘅檔案。你喺每個清單照見到佢哋，撳一下就攞返。 |
| only for files | 淨係檔案先有 |
| only for folders | 淨係資料夾先有 |
| Only need space? | 淨係想要位？ |
| Only on this phone | 淨係喺呢部手機 |
| Only on this phone, waiting | 淨係喺呢部手機，等緊 |
| only when the app is closed | 淨係閂咗個程式先鎖 |
| Open | 打開 |
| Open a link | 開連結 |
| Open a tool | 開工具 |
| Open again | 開返咗 |
| Open every page | 開晒所有頁 |
| Open for | 開幾耐 |
| Open for 1 hour more | 開多 1 個鐘 |
| Open for 24 hours more | 開多 24 個鐘 |
| Open for 27 h 20 min more | 仲會開 27 個鐘 20 分鐘 |
| open for 3 h 20 min more | 仲開 3 個鐘 20 分鐘 |
| Open for 3 h 20 min more | 仲會開 3 個鐘 20 分鐘 |
| Open for 4 h 20 min more | 仲會開 4 個鐘 20 分鐘 |
| Open for 6 hours more | 開多 6 個鐘 |
| Open for 9 h 20 min more | 仲會開 9 個鐘 20 分鐘 |
| Open in the browser | 喺瀏覽器打開 |
| Open it at the start | 一開就用佢 |
| Open pages | 開咗嘅頁 |
| Open the last closed page again | 再開啱啱關咗嗰頁 |
| Open to everyone who has it, until you stop it. | 有條連結嘅人都開到，直到你停佢。 |
| open until you stop it | 一直開住，直到你停佢 |
| Open with Face ID | 用 Face ID 打開 |
| Opening and locking | 開鎖同上鎖 |
| Opening hours | 開放時間 |
| opens everywhere | 邊度都開到 |
| or | 或者 |
| Order 1 | 1 號單 |
| Order 2 | 2 號單 |
| Order 3 | 3 號單 |
| Order 3 asks for 6 more hours | 3 號單想要多 6 個鐘 |
| Order 4 | 4 號單 |
| orders | 張單 |
| Others closed | 其他關晒 |
| Over | 完咗 |
| over, its link is dead | 完咗，條連結冇用喇 |
| Pack everything before the link opens | 全部包好晒先開條連結 |
| Pack Family as Zip | 將 Family 包做 Zip |
| Pack Music as Zip | 將 Music 包做 Zip |
| Packed when somebody orders. The link opens at once. | 有人要先包。條連結即刻開。 |
| Page | 頁 |
| Pages | 頁面 |
| pages side by side | 頁並排 |
| pages with pictures | 有圖嘅頁 |
| Pages with the same name stand together. | 同一個名嘅頁會擺埋一齊。 |
| Part | 部分 |
| Parts of this page | 呢頁嘅部分 |
| Password | 密碼 |
| Password changed | 改咗密碼 |
| Password now | 而家嘅密碼 |
| Past answers | 以前嘅回覆 |
| Paste here | 貼喺呢度 |
| Pattern | 格式 |
| Pause | 暫停 |
| Pause on this phone | 呢部手機暫停 |
| paused | 暫停咗 |
| Paused | 暫停咗 |
| Paused on this phone | 呢部手機暫停咗 |
| People ask | 好多人問 |
| People take it as a Zip, as a Windows disk, or file by file. | 人哋可以攞 Zip、Windows 磁碟，或者逐個檔案攞。 |
| Phones and computers | 手機同電腦 |
| Photos | 相片 |
| Photos and files | 相片同檔案 |
| Pick all of | 揀晒 |
| Pick all the others | 揀晒其他 |
| Pick by | 按…揀 |
| Pick none | 一個都唔揀 |
| Pick the others instead | 掉轉，揀其他嗰啲 |
| Pick what is older than 30 days | 揀舊過 30 日嘅 |
| picked | 個揀咗 |
| Picture | 圖片 |
| Pictures | 圖片 |
| pictures from Japan 2026 | Japan 2026 嘅相 |
| Pin | 釘住 |
| Pin taken off | 冇再釘住 |
| pinned | 釘住咗 |
| Pinned | 釘住咗嘅 |
| Place | 地方 |
| places | 個地方 |
| Places | 地方 |
| Places and sending | 地方同傳送 |
| places, copies, downloads, VPN | 地方、備份、下載、VPN |
| Play | 播放 |
| Play or pause | 播放或者暫停 |
| Press the part you want to change | 撳你想改嘅部分 |
| Press the part you want to lock | 撳你想鎖嘅部分 |
| Problems | 問題 |
| Progress | 進度 |
| Put back | 放返出嚟 |
| questions, tour, first setup | 問題、導覽、第一次設定 |
| Quick pack | 快速打包 |
| Quiet hours | 安靜時段 |
| quiet, without surprises | 靜啲，冇驚喜 |
| Random bytes with a random name. Not the name, the real size or the folder. | 亂碼同一個亂改嘅名。睇唔到個名、真正大細同資料夾。 |
| Read | 睇咗 |
| Read everything back | 全部讀返嚟對一次 |
| Read the terms | 睇條款 |
| read, change and check | 睇、改同檢查 |
| Reading back has begun | 開始讀返嚟 |
| ready | 得喇 |
| Ready at once for everyone. It starts a little later and takes this room there: | 個個一撳就有。會遲少少開，嗰度要用嘅位： |
| Ready for your files | 等你擺檔案 |
| ready, 22 MB | 得喇，22 MB |
| ready, taken once | 得喇，攞過一次 |
| Recent | 最近嘅 |
| Recovery key | 救援匙 |
| Regex builder | Regex 砌機 |
| Remove | 移除 |
| Remove these codes? | 移除呢啲碼？ |
| Removed | 移除咗 |
| Rename | 改名 |
| Rename them | 改名 |
| Rename this device | 改呢部機個名 |
| Replace with | 換做 |
| Requests | 請求 |
| Reset meter | 重設計時 |
| Rest | 休息 |
| Resting on all your devices: {n} | 所有機都休息：{n} 個 |
| rests | 休息緊 |
| Right now | 而家做緊 |
| right now, downloads, VPN | 而家、下載、VPN |
| Run | 執行 |
| Runner pack | 執行器包 |
| Running | 做緊 |
| Runs | 執行紀錄 |
| Safe | 穩陣 |
| Safe at GitHub | 穩陣，喺 GitHub |
| Save | 存 |
| Save 12 pictures to the phone | 存 12 張相落手機 |
| Save all, locked, in my files | 全部鎖好，存入我嘅檔案 |
| Save from a link someone sent | 由人哋俾嘅連結存低 |
| Save them locked in my files | 鎖好，存入我嘅檔案 |
| Save to phone | 存落手機 |
| Saved layouts | 存低咗嘅版面 |
| Say no | 唔得 |
| Schedules | 時間表 |
| School mode | 返學模式 |
| Search | 搵 |
| Search everything | 搵晒所有嘢 |
| Search files | 搵檔案 |
| Search in Holidays | 喺旅行入面搵 |
| Search in this file | 喺呢個檔案搵 |
| Search my files | 搵我嘅檔案 |
| Search notifications | 搵通知 |
| Search photos | 搵相片 |
| Search the bin | 喺垃圾桶搵 |
| Search the links | 搵連結 |
| Search the uploads | 搵上載 |
| Search this menu | 喺呢個選單搵 |
| Search with a pattern | 用格式搵 |
| Searched last | 最近搵過 |
| See | 睇 |
| See all links | 睇晒所有連結 |
| See all uploads | 睇晒所有上載 |
| See what would be lost | 睇下有咩會冇咗 |
| Select | 揀多個 |
| Select everything here | 揀晒呢度所有嘢 |
| Send | 送出 |
| send a request | 送個請求 |
| Send first | 先送 |
| Send now | 即刻送 |
| Send the file to another app | 將檔案送去第二個程式 |
| Send these first | 先送呢啲 |
| Send these too? | 呢啲都送？ |
| Send to another app | 送去第二個程式 |
| Send, convert or pack | 送出、轉檔或者打包 |
| Sending | 送緊 |
| Sending 12 files, 5 done | 送緊 12 個檔案，5 個搞掂 |
| Sending files to your places stands in Uploads, not here. | 送檔案去你啲地方，喺「上載」度睇，唔喺呢度。 |
| Sending, 40% is there | 送緊，去咗 40% |
| sent | 送咗 |
| Set the tags of 12 | 設定 12 個嘅標籤 |
| Settings | 設定 |
| Share | 分享 |
| Share and export | 分享同匯出 |
| Share this folder | 分享呢個資料夾 |
| Shared | 分享咗 |
| Shared is in My files. | 「分享咗」喺「我嘅檔案」入面。 |
| Shared now | 而家分享緊 |
| Sheet | 試算表 |
| Sheets | 工作表 |
| Show | 睇 |
| Show {n} | 睇呢 {n} 個 |
| Show 204 more | 睇多 204 個 |
| Show 3 more | 睇多 3 個 |
| Show 4 more | 睇多 4 個 |
| Show as a code | 用碼顯示 |
| Show as a list | 用清單睇 |
| Show as tiles | 用格仔睇 |
| Show me | 帶我睇 |
| Show the 7 | 睇嗰 7 個 |
| Show the whole path | 睇晒成條路徑 |
| Side by side works on a wider screen. | 並排要闊啲嘅螢幕先得。 |
| Sign out | 登出 |
| Sign out? | 登出？ |
| sign-in codes | 登入碼 |
| Signed out | 登出咗 |
| single files | 逐個檔案 |
| Six more kinds | 仲有六種 |
| Size | 大細 |
| size, contrast, reading aloud | 大細、對比、讀出嚟 |
| sketch and write by hand | 手畫同手寫 |
| Slides | 輪流播 |
| small for text | 文字特別細 |
| small treats | 小驚喜 |
| small, for older programs | 細，舊程式都開到 |
| Smaller | 細啲 |
| Smallest first | 細嘅行先 |
| smallest, can hide the names | 最細，可以收埋檔名 |
| solves a puzzle before each order | 每次都要先解個謎 |
| Some things moved | 有啲嘢搬咗位 |
| Sort | 排序 |
| Sound | 聲音 |
| Sound and voice | 聲音同讀音 |
| Sounds | 音效 |
| sounds, volume | 音效、音量 |
| space, export, can I delete the app? | 空間、匯出、可唔可以刪除個程式？ |
| stands behind the others | 排喺後面 |
| Star | 加星 |
| Star added | 加咗星 |
| Star taken off | 除咗粒星 |
| Starred | 有星嘅 |
| State | 狀態 |
| Stay | 留低 |
| Still no connection | 仲係冇網絡 |
| Still working | 仲做緊嘢 |
| Stop | 停 |
| Stop picking | 唔揀喇 |
| Stop sharing | 唔再分享 |
| Stop sharing? | 唔再分享？ |
| Stop this work? | 停咗佢？ |
| Stopped. Nobody can open them any more. | 停咗。冇人再開到。 |
| Storage places | 儲存地方 |
| Straight from a computer | 直接由電腦 |
| Straight to a computer | 直接去一部電腦 |
| Support tickets | 求助單 |
| Surprise | 驚喜 |
| Tabs are in More, Open pages. | 分頁喺「更多」嘅「開咗嘅頁」。 |
| Tags | 標籤 |
| Tags and note | 標籤同備註 |
| Tags in use | 用緊嘅標籤 |
| Tags of 12 files set | 設定咗 12 個檔案嘅標籤 |
| tags, colour, Open pages, on this phone | 標籤、顏色、開咗嘅頁、留喺手機 |
| tags, note, on this phone | 標籤、備註、留喺手機 |
| Take a book away | 拎走本書 |
| Take a photo | 影相 |
| Take all away | 全部拎走 |
| Take away | 拎走 |
| Take it off the list | 喺清單攞走 |
| Take off | 移除 |
| Take off? | 移除？ |
| Take the filters away | 拎走篩選 |
| Take the pin off | 唔釘喇 |
| Take the star off | 除咗粒星 |
| Take this place away | 拎走呢個地方 |
| taken | 攞咗 |
| Taken off | 移除咗 |
| takes this room there until the link ends: | 條連結完之前，嗰度要用嘅位： |
| talk to a model on your host | 同你主機上嘅模型傾偈 |
| Test machines | 測試機 |
| text and files to letters and back | 文字同檔案轉做字母，再轉返 |
| That did not work | 唔得 |
| That would leave none of these. | 咁樣一個都唔剩。 |
| The account is there too | 帳戶都喺嗰度 |
| The address comes from the free tunnel of Cloudflare, and the terms of Cloudflare apply to it. | 個地址來自 Cloudflare 嘅免費通道，要跟 Cloudflare 嘅條款。 |
| The app | 呢個程式 |
| the app is open there | 嗰度開住個程式 |
| The browser opens | 會打開瀏覽器 |
| The code is shown | 顯示咗個碼 |
| The copies are in the bin | 複製嗰啲入咗垃圾桶 |
| The duck | 隻鴨 |
| The ending stays as it is. | 副檔名唔變。 |
| the fastest | 最快 |
| The files leave this phone and stay at GitHub. What was not sent yet is sent first. | 啲檔案會離開呢部手機，留喺 GitHub。未送嘅會先送出去。 |
| The key fits | 條匙啱 |
| The key is in the part after #. It is never sent to GitHub. | 條匙喺 # 後面。永遠唔會送去 GitHub。 |
| The key to your files is kept in the safe part of this phone. It is handed out only after Face ID. | 開你啲檔案條匙擺喺呢部手機嘅保險部分。過咗 Face ID 先會交出嚟。 |
| The link is ready | 連結整好咗 |
| The links stop at once for everybody. This cannot be undone. You can make a new link at any time. | 連結即刻冇人用得。呢樣還原唔到。你隨時可以整條新嘅。 |
| The new key is shown once | 新匙淨係顯示一次 |
| the newest | 最新嗰個 |
| The next one | 下一個 |
| The next ones are shown | 之後嗰啲出咗嚟 |
| the oldest | 最舊嗰個 |
| The one before | 上一個 |
| The other tags of each file stay. Undo brings every file back to its own tags. | 每個檔案其他標籤唔郁。還原會俾返每個檔案自己嘅標籤。 |
| The part after # stays on this phone. | # 後面嗰段留喺呢部手機。 |
| the same file in two folders | 同一個檔案喺兩個資料夾 |
| The same order for the list and the tiles. | 清單同格仔用同一個次序。 |
| The share sheet of the phone opens | 會打開手機嘅分享頁 |
| The sheet editor opens | 打開試算表編輯器 |
| the top folder | 最上面嗰層 |
| the usual one on Linux | Linux 最常見 |
| then it cannot be closed by mistake | 咁就唔會撳錯關咗 |
| then press the part | 之後撳嗰部分 |
| There is no connection, so GitHub could not be asked. | 冇網絡，問唔到 GitHub。 |
| These codes are only on this phone. | 呢啲碼淨係喺呢部手機。 |
| They can go | 唔要都得 |
| They change something at the other side. What was sent cannot be taken back. | 佢哋會改到對面啲嘢。送咗就攞唔返。 |
| They stay until you empty the bin. | 你唔清空，佢哋就一直喺度。 |
| They would be lost. | 會冇咗。 |
| This goes | 呢啲會走 |
| This is how it will look | 之後會係咁 |
| This is not drawn on a board | 呢樣仲未畫出嚟 |
| This link | 呢條連結 |
| This month | 呢個月 |
| This or that | 呢個或者嗰個 |
| This page | 呢一頁 |
| This pattern is not complete yet | 呢個格式仲未寫完 |
| This phone | 呢部手機 |
| this phone, now | 呢部手機，而家 |
| This place | 呢個地方 |
| This stays | 呢啲會留低 |
| those in Family | Family 入面嗰啲 |
| Tickets | 飛 |
| Tidy up | 執嘢 |
| Time | 時間 |
| tips, tour | 貼士、導覽 |
| To | 收件人 |
| to a folder, or to paste later | 去資料夾，或者之後貼上 |
| To delete it, hold the picture of the app on your home screen. This page deletes nothing. | 要刪除佢，喺主畫面㩒住個程式圖示。呢頁唔會刪除任何嘢。 |
| To GitHub | 去 GitHub |
| To the top | 去最上面 |
| today | 今日 |
| Today | 今日 |
| today 09:12 | 今日 09:12 |
| Today and yesterday | 今日同琴日 |
| too large for a link to GitHub | 太大，去 GitHub 嘅連結放唔落 |
| Tools | 工具 |
| Tour | 導覽 |
| Try | 試下 |
| Try again | 再試 |
| Try again, or type your password. | 再試過，或者打密碼。 |
| Try all again | 全部再試 |
| Try fewer letters, or take a filter away. | 試下打少啲字，或者拎走一個篩選。 |
| Try my key | 試下我條匙 |
| Trying again | 再試緊 |
| Trying again: {n} | 再試緊：{n} 個 |
| Turn | 轉 |
| Turn 3 videos into MP4 | 將 3 條片轉做 MP4 |
| Twins are files with exactly the same contents. Nothing is picked until you ask for it. | 孖生檔案即係內容一模一樣嘅檔案。你唔出聲，就乜都唔會幫你揀。 |
| Two copies at two places survive when one place closes. | 兩個地方各一份，一個執笠都唔怕。 |
| Type the recovery key you kept. It is checked on this phone and sent nowhere. | 打你收埋嗰條救援匙。喺呢部手機度驗，唔會送去邊。 |
| types for your code from JSON | 由 JSON 整出程式用嘅類型 |
| Undo | 還原 |
| unpacked | 解壓之後 |
| Until it locks you come straight back to your files, and nothing asks. Once it is locked, Face ID waits until you press its button. | 未鎖之前，返嚟就直接見到啲檔案，唔會問你。鎖咗之後，Face ID 會等你撳粒掣先問。 |
| Up | 上 |
| Up to 60 MB. It stays until you stop it, also while every computer is off. | 最多 60 MB。你唔停佢就一直喺度，全部電腦熄咗都得。 |
| Updates | 更新 |
| Uploads | 上載 |
| Use | 用 |
| Use another account | 用第二個戶口 |
| Use as a pattern | 當格式用 |
| Use it | 用佢 |
| Use this folder | 用呢個資料夾 |
| Used last | 最近用過 |
| Used lately | 最近用過 |
| used today | 今日用過 |
| used yesterday | 琴日用過 |
| Variables | 變數 |
| Versions | 版本 |
| very small, slow | 好細，但慢 |
| Video | 影片 |
| Videos | 影片 |
| Virtual disks | 虛擬磁碟 |
| VPN | VPN |
| Waiting | 等緊 |
| Waiting for the internet | 等緊網絡 |
| Waiting its turn | 排緊隊 |
| was | 原本係 |
| Was in | 原本喺 |
| was: details | 以前叫詳情 |
| was: tabs | 以前叫分頁 |
| Web app builder | 網站整作台 |
| what happens when | 幾時做乜 |
| What is exported comes out open, without your lock. | 匯出嚟嘅嘢冇咗你把鎖。 |
| What is half done is thrown away. Your files stay as they are. | 做咗一半嘅會掉咗。你啲檔案唔會變。 |
| What is new | 有咩新嘢 |
| What is not safe yet | 有咩仲未穩陣 |
| What is not safe yet would be lost with the app. | 未穩陣嗰啲會同個程式一齊冇咗。 |
| what is picked now is left, the rest is picked | 而家揀咗嘅唔要，未揀嘅就揀晒 |
| What is safe stays when the app is deleted. Everything else would be lost with it. | 刪除個程式，穩陣嗰啲仲喺度，其他會一齊冇咗。 |
| What others see | 人哋睇到乜 |
| What reaches me | 咩會通知我 |
| what the app is called here | 喺呢度叫乜名 |
| What to change | 改乜 |
| What to do with this file | 呢個檔案可以點做 |
| What you keep on this phone | 你揀咗留喺呢部手機嘅 |
| When a link from a computer ends soon | 由電腦嘅連結就快完嗰陣 |
| When a place needs me | 有地方要我幫手 |
| When everything is safe | 全部穩陣嗰陣 |
| when I leave the app | 離開個程式就鎖 |
| Where are my tabs? | 我啲分頁去咗邊？ |
| Where it is | 播到邊 |
| Where should it go? | 放去邊？ |
| Where the link leads | 條連結去邊 |
| Where you are | 你喺邊 |
| Which computer | 邊部電腦 |
| who asks too often | 問得太密嘅人 |
| Windows disk | Windows 磁碟 |
| Without it and without a host nobody can open your files again. | 冇佢又冇主機，就冇人再開到你啲檔案。 |
| Without them you may not get into those accounts again. Save them first if you are not sure. | 冇咗佢哋，你可能入唔返嗰啲帳戶。唔肯定就先存低。 |
| Words inside files are not searched. | 唔會搵檔案入面嘅字。 |
| Work | 做嘢 |
| Work on this phone | 喺呢部手機用到 |
| Writer | 寫嘢 |
| Yes | 可以 |
| yes, one link | 有，一條連結 |
| yesterday | 琴日 |
| You and the look | 你同外觀 |
| you are here | 你喺呢度 |
| You can get in again | 你入得返嚟 |
| You can type now | 可以打字喇 |
| You do not have to delete the app for that. Only files that are safe are let go, and you see first what goes. | 唔使為咗咁刪除個程式。淨係放走已經穩陣嘅檔案，而且會先俾你睇有咩會走。 |
| You said no | 你話唔得 |
| Your 6 sign-in codes are only on this phone. | 你 6 個登入碼淨係喺呢部手機。 |
| Your other devices go on sending. | 你其他機會繼續送。 |
| Your other devices show this name. | 你其他機會見到呢個名。 |
| Your password stays the way in when Face ID fails or the phone is new. | Face ID 唔得或者換咗新機，仲可以用密碼入。 |
| Your recovery key fits. | 你條救援匙啱。 |
| Z to A | Z 至 A |
| Zip | Zip |
