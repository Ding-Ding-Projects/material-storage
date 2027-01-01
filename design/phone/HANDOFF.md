# Material Storage on a phone: hand over

This is a design. Nothing in it is built yet, apart from two parts that are being built on branches of their own: the line that says whether everything is safe, and Face ID. `ARRANGEMENT.md` says where every feature goes and why. This file says what each board needs.

It is written by `node design/phone/build.mjs`. Change `handoff.mjs` or `words.mjs`, not this file.

## The canvas

`project/` is the folder to publish: 55 boards on 9 pages and `canvas.json`. Each board has the Tweaks accent, motion, dark and cantonese, and a note beside it. All files and people are made up.

- **First screen and getting around**: Home, all safe; Home, sending; Home, a place needs you; More; More, what needs a computer; Open pages; Right now
- **Files and picking many**: My files; In a folder, with filters; The filter sheet; Picking many; More for what is picked; Photos; Photos, a month picked; Move to, and Paste; Rename or tag many; Find twins; Bin; The phone turned sideways; On a tablet
- **One file: open, menu, More info**: The menu of a file; The menu of a folder; More info, safe; More info, not safe yet; More info for many; A picture open; A text with search
- **Search**: Search, before typing; Search, everything; Search, files with filters
- **Adding, and how far it is**: Add; Just added; Uploads; Uploads, waiting only; Can I delete the app? Yes; Can I delete the app? Not yet; Can I delete the app? Cannot tell; Storage places
- **Sharing**: Share a file; Shared; Stop sharing, the question
- **Settings, Face ID and account**: Settings; Opening and locking; The lock screen; Account
- **Tools**: Tools; A tool with many parts; Authenticator
- **Trouble, empty, and other looks**: The first day; Without a connection; A file was not sent; Notifications; Large text, 360 wide; The plain look, 360 wide; In Cantonese

## Sizes and rules

- Phone boards are 390 by 844. Two are 360 by 780, one is 844 by 390, one is a tablet of 820 by 1180.
- 47 px at the top belong to the clock and 34 px at the foot to the home line. Use `env(safe-area-inset-*)`, not these numbers.
- Head 56, search 48, line 48 when all is well and 72 otherwise, row 64, bar 64 above the home line, bar for picks 72. The arrangement says 40 for the quiet line. It is 48 here because it is a button.
- Everything that can be pressed is at least 48 by 48. A chip looks 36 high and takes presses on 48.
- Only what floats is glass: the bar, sheets, the strip, the month strip. Pages are solid.
- Colours come from the tokens of `design/material.css`. Waiting keeps one colour with every accent, so it never looks like "not sent". A state is never told by colour alone: it has an icon and a word.
- Motion: a sheet rises in 420 ms, a fold turns its arrow, the bar of the line glints while something is sent. All of it stops with the motion setting and with reduced motion.
- A sheet closes with its cross, with a press beside it, with Escape and with a pull down. The pull is not drawn.
- A message stands above the bar for 10 seconds, with Undo where there is one. Where there is none, a question comes first.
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
| Home, all safe (`Main`) | home-lately, home-twins, home-add, nav-bottom-bar, nav-title-find, safe-line | The head, the line, Lately with picking, Shared now, Tidy up. Take away the tab row, the greeting card, the card for copies and the Photos card. | The time of the last check at each place, as `safety.ts` has it |
| Home, sending (`HomeSending`) | safe-line, work-bar | The ring on Home, which has words for a screen reader. The strip, which leaves room below the last row. | Share and time left from the sender. Other work counted apart from sending |
| Home, a place needs you (`HomeNeeds`) | safe-line, place-menu | The red mark on Home on every page. The card stands once after the update and is kept in Help. | Nothing |
| More (`More`) | nav-more, catalog, nav-page-menu, shell-context-menu | A page at its own address. Groups remember whether they are open. The search knows old names and both languages. | Nothing |
| More, what needs a computer (`MoreComputer`) | page-drives, page-host, page-data, tool-machines-* | The sentence that says why. Send the link to my computer on each of these pages. | Nothing |
| Open pages (`OpenPages`) | nav-tabs, nav-tab-menu, tabs-* | The stored tabs as a list. Pin, close, order, lock, groups, layouts. | Nothing |
| Right now (`RightNow`) | activity, work-bar | Search, chips, picking. The last ten actions with Undo until the app closes. | Undo for the actions of part 8 of the arrangement |

### Files and picking many

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| My files (`Files`) | files-*, recent, starred, bin | Tiles, tool row, rows of 64 with the state in words. | Nothing |
| In a folder, with filters (`Folder`) | files-folder, files-path, files-filters, files-header-more | Filters as chips, the path sheet, the menu of the folder. | Filter by place and by safe or not |
| The filter sheet (`FolderFilter`) | files-filters, files-sort | One sheet for filters, one for sorting, the same for list and tiles. The button counts. | The same as above |
| Picking many (`Picking`) | select-* | Long press of 450 ms with pointer events, drag over rows, scroll near the edge, drag on the ticks. When the head grows, the page scrolls by the same amount so that the row under the finger stays. Picks outlive search and filters. | Nothing |
| More for what is picked (`PickingMore`) | select-bar, item-* | The groups of the menu of one file, for many. | Send first, keep and let go. Tags by group, because `mark` sets one value for all |
| Photos (`Photos`) | photos, photos-menu | Months that stick, the strip, state on a photo, no end at 1500. | Nothing |
| Photos, a month picked (`PhotosPick`) | photos, select-* | A tick for each month. | Nothing |
| Move to, and Paste (`MoveTo`) | sheet-folder, item-move, item-copy-to, item-paste | Search and the folders used last. The strip with Paste here follows from folder to folder. | Nothing |
| Rename or tag many (`TagsMany`) | item-rename, item-tags | A preview before anything changes, and what is left out and why. | Undo with the old name and the old tags of each file |
| Find twins (`Twins`) | home-twins | Pick by rule, search. | Nothing |
| Bin (`Bin`) | bin, bin-restore, bin-forget, bin-empty | Put back and Delete forever in the bar. The two keys and the held button of today stay and come after the question. | The day an item was binned, if it is not kept yet |
| The phone turned sideways (`Sideways`) | nav-bottom-bar | The phone arrangement also for a height up to 500 px with a coarse pointer. Safe areas left and right. | Nothing |
| On a tablet (`FilesTablet`) | shell-side-list | The wide arrangement stays. It gains the line, chips and the one bar for picks. | Nothing |

### One file: open, menu, More info

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| The menu of a file (`FileMenu`) | menu-shell, item-* | A sheet from the foot. Opening it does not pick the file. No focus in the search by itself. | Keep on this phone must be remembered, and Make room must respect it |
| The menu of a folder (`FolderMenu`) | item-colour, item-new-tab | The same menu. Folder colour stands only in the menu of a folder in the app, the board shows it for both. | Nothing |
| More info, safe (`InfoSafe`) | details-*, item-details, delete-safe | The word Details becomes More info everywhere. It opens over an open file. | Places that hold all parts of this file and its entry |
| More info, not safe yet (`InfoNot`) | details-copies, delete-safe | The same sheet with the share that was sent. | The same as above |
| More info for many (`InfoMany`) | details-panel | One sheet for a folder and for many picked. | The sum and the files that are not safe |
| A picture open (`ViewPicture`) | viewer-picture, viewer-take | Swipe, two fingers, pull down. The arrows stay. | Nothing |
| A text with search (`ViewText`) | viewer-text | Count, next, previous. | Nothing |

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
| Can I delete the app? Not yet (`DeleteNotYet`) | delete-safe, page-authenticator | What lives only on this phone: codes, written pages, drawings, API collections, tickets, history, locks, kept colours. | A local check of the recovery key. Saving codes and pages as a locked file |
| Can I delete the app? Cannot tell (`DeleteCannot`) | delete-safe | What was known last, and when. | The time of the last answer |
| Storage places (`Places`) | places, place-menu, places-copies | Resting says that it is for all devices. Taking places away is not offered for many. | Nothing |

### Sharing

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Share a file (`Share`) | share-sheet, share-link-card, share-live | How long, password, once, then one button. | Open only once, if the place can do it. If not, leave the switch out |
| Shared (`Shared`) | shared-page, shared-link, shared-live, shared-open | Search, chips, picking. | More time for a link that exists. Without it, offer a new link |
| Stop sharing, the question (`SharedStop`) | shared-link | The question names how many. No Undo. | Nothing |

### Settings, Face ID and account

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Settings (`Settings`) | page-settings, settings-* | A list first. Connection becomes two sections. Old addresses lead to the new ones. | Nothing |
| Opening and locking (`SettingsLock`) | face-id, account-password | Takes the switch from the Face ID branch. | The check of the recovery key |
| The lock screen (`LockScreen`) | lock-screen, face-id | As the Face ID branch has it. | Nothing |
| Account (`Account`) | account-* | Search and picking for devices. It asks before taking one off. | Taking off several devices in one go |

### Tools

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| Tools (`Tools`) | page-tools | What works on a phone first. | Nothing |
| A tool with many parts (`ToolApi`) | tool-api-* | The button with the name of the part. The same for game servers, models and the web builder. | Nothing |
| Authenticator (`Codes`) | page-authenticator | Search, picking, export before removing. | Saving as a locked file |

### Trouble, empty, and other looks

| Board | Features, by their id in the arrangement | To build | From below the pages |
| --- | --- | --- | --- |
| The first day (`Empty`) | files-empty, personal-onboarding | Says where files are until a place is connected. | Nothing |
| Without a connection (`Offline`) | safe-line | The line of the other branch. | Nothing |
| A file was not sent (`UploadFailed`) | safe-sheet, safe-line | The reason in words, and its own button. | The last reason for each file |
| Notifications (`Notices`) | notifications, notice-rules | What reaches me at the top, Undo for dismissing. | Nothing |
| Large text, 360 wide (`LargeText`) | all | Text up to a third larger at 360 wide. Nothing scrolls sideways. | Nothing |
| The plain look, 360 wide (`Plain`) | shell-menu-bar | The same order without icons and glass. The dots are the word More. | Nothing |
| In Cantonese (`Cantonese`) | all | Texts can be longer or shorter than in English. Nothing has a fixed width. | Nothing |

## Not drawn

The sheet for a name that exists already, the sign-in pages, the offer of Face ID after signing in, the viewer for video, sound, PDF, archives and mail, downloads, VPN, drives, the host, history, updates, help, appearance, motion, the part editor, the lock wizard, the web builder, models and game servers. They keep what they hold today and take the frame of these boards: head, search, one column, sheets, the bar for picks. The editors have their own phone boards in `design/material-docs`.

## To be tried on a real iPhone

Long press and drag, the drag on the ticks, swipe between pictures, and the bar above the keyboard. They were drawn and tried in a browser on a computer only.

## Texts

741 texts. The Cantonese is to be checked by a Cantonese reader. `{n}` is a number.

| English | Cantonese |
| --- | --- |
| {n} are checked | 查緊 {n} 個 |
| {n} are locked | 鎖咗 {n} 部 |
| {n} are tried again | {n} 個再試緊 |
| {n} closed | 關咗 {n} 個 |
| {n} copied | 複製咗 {n} 個 |
| {n} deleted | 刪除咗 {n} 個 |
| {n} deleted forever | 永久刪除咗 {n} 個 |
| {n} dismissed | 收起咗 {n} 個 |
| {n} end a week later | {n} 條遲一個禮拜先完 |
| {n} exported | 匯出咗 {n} 個 |
| {n} found | 搵到 {n} 個 |
| {n} go on | {n} 件繼續 |
| {n} handed to the other app | 交咗 {n} 個俾第二個程式 |
| {n} in use, for all your devices | {n} 個用緊，所有機都係 |
| {n} kept on this phone | {n} 個留喺呢部手機 |
| {n} links copied | 複製咗 {n} 條連結 |
| {n} locked | 鎖咗 {n} 個 |
| {n} marked as read | {n} 個當睇咗 |
| {n} moved | 搬咗 {n} 個 |
| {n} moved to the bin | {n} 個掉咗入垃圾桶 |
| {n} moved up | {n} 個移咗上去 |
| {n} not shown | {n} 個而家睇唔到 |
| {n} packed as a Zip | {n} 個包咗做 Zip |
| {n} pasted | 貼咗 {n} 個 |
| {n} paused | {n} 件暫停咗 |
| {n} pinned | 釘住咗 {n} 個 |
| {n} put back | 放返咗 {n} 個出嚟 |
| {n} ready to paste | {n} 個等緊貼上 |
| {n} requests answered | {n} 個請求有回覆 |
| {n} rest, for all your devices | {n} 個休息，所有機都係 |
| {n} saved to the phone | 存咗 {n} 個落手機 |
| {n} saved, locked, in my files | {n} 個鎖好，存咗入我嘅檔案 |
| {n} start again | {n} 件由頭做過 |
| {n} stopped | 停咗 {n} 件 |
| {n} will be sent first | {n} 個會先送 |
| 1 file was not sent | 1 個檔案送唔到 |
| 1 of them | 其中 1 個 |
| 1.8 GB made free | 騰咗 1.8 GB 出嚟 |
| 12 files are safe | 12 個檔案穩陣 |
| 12 picked | 揀咗 12 個 |
| 12 pictures are on the phone | 12 張相存咗落手機 |
| 18 files packed as a Zip | 18 個檔案包咗做 Zip |
| 18 files, 1.6 GB. 15 are safe at GitHub, 3 are not yet. | 18 個檔案，1.6 GB。15 個喺 GitHub 穩陣，3 個仲未。 |
| 18 kept on this phone | 18 個留喺呢部手機 |
| 2 earlier ones | 2 個舊版本 |
| 200, 84 ms | 200，84 毫秒 |
| 3 are not safe yet | 3 個仲未穩陣 |
| 3 files added to Holidays | 加咗 3 個檔案入旅行 |
| 3 files are in the bin | 3 個檔案入咗垃圾桶 |
| 3 files wait. It goes on by itself. | 3 個檔案等緊。有返網會自己繼續。 |
| 3 running | 3 件做緊 |
| 3 times, last today 11:02 | 3 次，最後今日 11:02 |
| 3 will be sent first | 3 個會先送 |
| 6 codes saved, locked, in my files | 6 個碼鎖好，存咗入我嘅檔案 |
| 6 sign-in codes, 2 written pages, 1 drawing | 6 個登入碼、2 頁文字、1 幅畫 |
| 8 pictures, 6 documents, 4 others | 8 張圖片、6 份文件、4 個其他 |
| a day | 一日 |
| A host is a computer of yours that stays on. More, Needs a computer shows how to get one. | 主機即係你一部長開嘅電腦。「更多」嘅「要用電腦」有教點整。 |
| A host of your own | 自己嘅主機 |
| a month | 一個月 |
| A new tag | 新標籤 |
| A new version is there | 有新版本 |
| a page of your own | 自己嘅網頁 |
| A phone may not do these things by itself. Open the app on a computer, or send the link there. | 手機自己做唔到呢啲。喺電腦開個程式，或者送條連結過去。 |
| A server by SFTP | 用 SFTP 嘅伺服器 |
| A short tour | 短短嘅導覽 |
| A to Z | A 至 Z |
| a week | 一個禮拜 |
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
| after 10 seconds | 10 秒之後 |
| after 15 minutes | 15 分鐘之後 |
| after a minute | 一分鐘之後 |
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
| and more | 仲有 |
| and quiet hours | 同安靜時段 |
| And the list with their names. | 連埋寫住佢哋個名嘅清單。 |
| another app, another kind, Zip | 第二個程式、第二種檔、Zip |
| Any letters | 任何字 |
| Anything between | 中間乜都得 |
| API tester | API 測試器 |
| App name | 程式名 |
| Appearance | 外觀 |
| Archive | 壓縮檔 |
| Archives | 壓縮檔 |
| Are all files there? | 檔案齊唔齊？ |
| Ask again | 再問 |
| Ask for a password | 要打密碼 |
| Asking | 問緊 |
| asks first where the copies should go | 會先問啲備份擺去邊 |
| Asks when the app opens and when you come back. | 打開個程式同返嚟嗰陣會問。 |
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
| By date | 按日期 |
| By kind | 按種類 |
| By place | 按地方 |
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
| colour, light or dark, the bar below | 顏色、光定暗、下面條列 |
| Colours | 顏色 |
| complete, today 14:20 | 齊晒，今日 14:20 |
| Connect | 接駁 |
| Connect a storage place | 接駁儲存地方 |
| Connect again | 再接駁 |
| Converter | 轉換器 |
| Copies of every file | 每個檔案有幾多份 |
| Copy | 複製 |
| Copy 4 files to Family | 複製 4 個檔案去 Family |
| Copy here | 複製嚟呢度 |
| Copy the code of | 複製個碼： |
| Copy the link | 複製連結 |
| Copy the link to this page | 複製呢頁嘅連結 |
| Copy the name | 複製個名 |
| Copy to | 複製去 |
| Copy to a folder | 複製去資料夾 |
| Copy, then paste | 複製，之後貼上 |
| Counts from when you leave the app. Sending goes on while the lock screen is open. | 由你離開個程式開始計。鎖定畫面開住就會繼續送。 |
| Cut, then paste | 剪下，之後貼上 |
| Dark look | 暗色 |
| Data | 資料 |
| Data folder | 資料位置 |
| Date | 日期 |
| Date in front | 前面加日期 |
| Dec | 12 月 |
| December | 12 月 |
| Delete | 刪除 |
| Delete forever | 永久刪除 |
| Delete forever? | 永久刪除？ |
| Description | 說明 |
| Direction | 次序 |
| Dismiss | 收起 |
| Do not pick | 唔揀 |
| Do you still have your recovery key? | 你仲有冇條救援匙？ |
| Document | 文件 |
| Documents | 文件 |
| done | 搞掂 |
| Done | 搞掂 |
| Download as another kind | 下載做第二種檔 |
| Downloads | 下載 |
| Draw | 畫畫 |
| draw, codes, extensions | 畫畫、驗證碼、外掛 |
| Drives | 磁碟 |
| drives, a host, test machines | 磁碟、主機、測試機 |
| Earlier version is back | 攞返咗舊版本 |
| Empty the bin | 清空垃圾桶 |
| ends in 2 days, opened 3 times | 仲有 2 日，開過 3 次 |
| Ends soon | 就快完 |
| ends today, not opened | 今日完，冇人開過 |
| Ends with | 結尾係 |
| English and Cantonese, own wording | 英文同廣東話、自己嘅字眼 |
| Every page is open | 全部頁開晒 |
| Everything is at GitHub, and you can get in again. | 所有嘢都喺 GitHub，你亦入得返嚟。 |
| Everything is locked on this phone before it goes anywhere. | 所有嘢喺呢部手機鎖好先會出去。 |
| Export | 匯出 |
| Export as Zip, 7z or Tar | 匯出做 Zip、7z 或者 Tar |
| Export this folder | 匯出呢個資料夾 |
| Extensions | 外掛 |
| Face ID, password, recovery key | Face ID、密碼、救援匙 |
| Facts | 資料 |
| File kinds | 檔案種類 |
| files | 個檔案 |
| Files | 檔案 |
| files found | 個檔案搵到 |
| Files stay only on this phone until you connect one. | 未接駁之前，檔案淨係喺呢部手機。 |
| Filter | 篩選 |
| Filter and pick these files | 篩選同揀呢啲檔案 |
| Find | 搵 |
| Find a code | 搵個碼 |
| Find a device | 搵部機 |
| Find a file or a folder | 搵檔案或者資料夾 |
| Find a folder | 搵資料夾 |
| Find a page, setting or tool | 搵頁面、設定或者工具 |
| Find a request | 搵請求 |
| Find a setting | 搵設定 |
| Find a storage place | 搵儲存地方 |
| Find a tool | 搵工具 |
| Find an open page | 搵開咗嘅頁 |
| find and mix | 搵同撈 |
| Find and replace | 搵同換 |
| Find in right now | 喺做緊嘅嘢入面搵 |
| Find twins | 搵孖仔檔案 |
| Fine | 知道喇 |
| Finished | 搞掂咗 |
| first see whether everything is safe | 先睇下係咪全部穩陣 |
| First setup | 第一次設定 |
| Folder | 資料夾 |
| Folder colour | 資料夾顏色 |
| Folder colour changed | 轉咗資料夾顏色 |
| folder colour, on this phone | 資料夾顏色、留喺手機 |
| Folders | 資料夾 |
| for all your devices | 你所有機都係 |
| For this file | 呢個檔案用 |
| For what is picked | 揀咗嘅可以點做 |
| For your information | 俾你知下 |
| Forget them | 唔好記住 |
| Forgotten | 唔記住喇 |
| Fourth place in the bar | 下面第四個位 |
| from 29 Nov to today | 由 11 月 29 日到今日 |
| from my computer, open now | 由我部電腦，而家開住 |
| Game servers | 遊戲伺服器 |
| GitHub is connected again | GitHub 接駁返 |
| GitHub needs you | GitHub 要你幫手 |
| GitHub said no, twice | GitHub 拒絕咗兩次 |
| GitHub said no, twice. It is still on this phone. | GitHub 拒絕咗兩次。檔案仲喺呢部手機。 |
| Go on | 繼續 |
| Group named | 改咗組名 |
| Help | 幫手 |
| Help and reminders | 幫手同提醒 |
| here | 喺度 |
| Hide them again | 收返埋 |
| History | 紀錄 |
| history, news, updates, problems | 紀錄、新嘢、更新、問題 |
| Holidays | 旅行 |
| Home | 主頁 |
| How | 點樣 |
| how much moves | 郁幾多 |
| How strong is it? | 有幾穩陣？ |
| I have files on a computer | 我有檔案喺電腦 |
| If the app is deleted now, this file would be lost. | 而家刪除個程式，呢個檔案就冇咗。 |
| If the app is deleted, this file stays. It is at GitHub. | 刪除咗個程式，呢個檔案仲喺度。佢喺 GitHub。 |
| in Holidays | 喺旅行入面 |
| Installer builder | 安裝檔製作 |
| Into | 放入 |
| Is the list of the account there? | 帳戶清單喺唔喺嗰度？ |
| It does not accept the sign-in any more. | 佢唔再收呢個登入。 |
| It ends a week later | 遲一個禮拜先完 |
| It ends after | 幾耐之後完 |
| It goes on | 繼續緊 |
| It goes on while this screen is open. | 呢個畫面開住就會繼續做。 |
| It is locked the next time it is online, and its files are removed from it. It can sign in again with the password. | 佢下次上網就會鎖住，入面嘅檔案會清走。用密碼可以再登入。 |
| It is tried again | 再試緊 |
| It opens everything when the password is lost. Keep it on paper, not on this phone. | 唔記得密碼時，佢開到所有嘢。寫喺紙度，唔好擺喺呢部手機。 |
| It rests, for all your devices | 佢休息緊，所有機都係 |
| It saw me | 認到我 |
| It sends now | 而家送緊 |
| Japan | 日本 |
| JSON | JSON |
| Jump to a month | 跳去一個月 |
| Keep | 留低 |
| Keep a locked copy, or they are gone with the app. | 存份鎖好嘅，如果唔係會同個程式一齊冇咗。 |
| Keep in Open pages | 留喺開咗嘅頁 |
| Keep it | 留低 |
| Keep on this phone | 留喺呢部手機 |
| Keep the app open. About 3 min left. | 唔好離開個程式。大約仲要 3 分鐘。 |
| Keep them | 留低佢哋 |
| Kept in Open pages | 留咗喺開咗嘅頁 |
| Kind | 種類 |
| Kinds | 種類 |
| Language | 語言 |
| Larger | 大啲 |
| Largest first | 大嘅行先 |
| Last 7 days | 最近 7 日 |
| Last seen yesterday 21:05. Since then 7 files were added. | 上次睇到係琴日 21:05。之後加咗 7 個檔案。 |
| Lately | 最近 |
| Leave them | 由得佢 |
| Let go. The copy at GitHub stays. | 放手咗。GitHub 嗰份仲喺度。 |
| Let it go from this phone | 唔使留喺呢部手機 |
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
| Look at them | 睇下佢哋 |
| Make | 整嘢 |
| Make a new one | 整條新嘅 |
| Make room on this phone | 喺呢部手機騰位 |
| Make the link | 整條連結 |
| Marks | 記號 |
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
| Name changed | 改咗名 |
| Name copied | 複製咗個名 |
| Names | 名 |
| Need your own host | 要自己嘅主機 |
| Needs a computer | 要用電腦 |
| Needs a computer that is on | 要有部開住嘅電腦 |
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
| no copy at a place, it must stay on | 唔會存去邊，部機要開住 |
| no end, opened 12 times | 冇限期，開過 12 次 |
| No file is in this state. | 冇檔案係呢個狀態。 |
| No storage place yet | 仲未有儲存地方 |
| Nobody can bring these back, not even you. The copies at GitHub go too. | 冇人可以攞返，你都唔得。GitHub 嗰份都會冇埋。 |
| Nobody could be asked. | 問唔到。 |
| none | 冇 |
| None | 一個都唔要 |
| not safe yet | 個仲未穩陣 |
| Not safe yet | 仲未穩陣 |
| Not sent | 送唔到 |
| not there yet | 仲未去到 |
| not used yet | 仲未用過 |
| Not used yet | 仲未用過 |
| Not yet | 仲未得 |
| Not yet: it waits | 仲未得：等緊 |
| Nothing changed | 乜都冇改 |
| Nothing else would be lost | 冇其他嘢會唔見 |
| Nothing here | 呢度冇嘢 |
| Nothing matches | 冇嘢啱 |
| Notifications | 通知 |
| Nov | 11 月 |
| November | 11 月 |
| now Open pages, in More | 而家叫「開咗嘅頁」，喺「更多」 |
| Number them | 加編號 |
| Numbers | 數字 |
| numbers, units, files | 數字、單位、檔案 |
| of | / |
| Older | 更舊 |
| Older than a month | 舊過一個月 |
| Oldest first | 舊嘅行先 |
| On this board every key fits. | 呢塊板上邊，打乜都當啱。 |
| On this phone. Sending comes next. | 喺呢部手機。跟住就送出去。 |
| One book | 一本書 |
| only by hand | 淨係手動 |
| Only need space? | 淨係想要位？ |
| Only on this phone | 淨係喺呢部手機 |
| Only on this phone, waiting | 淨係喺呢部手機，等緊 |
| Open | 打開 |
| Open a link | 開連結 |
| Open a tool | 開工具 |
| Open again | 開返咗 |
| Open every page | 開晒所有頁 |
| Open for long | 仲有排 |
| Open only once | 淨係開一次 |
| Open pages | 開咗嘅頁 |
| Open the last closed page again | 再開啱啱關咗嗰頁 |
| Open with Face ID | 用 Face ID 打開 |
| opened 3 times, ends in 2 days | 開過 3 次，仲有 2 日 |
| Opening and locking | 開鎖同上鎖 |
| Opening hours | 開放時間 |
| or | 或者 |
| Order | 次序 |
| Others closed | 其他關晒 |
| Pack Family as Zip | 將 Family 包做 Zip |
| Pack Music as Zip | 將 Music 包做 Zip |
| Pages | 頁面 |
| pages with pictures | 有圖嘅頁 |
| Part | 部分 |
| Parts of this page | 呢頁嘅部分 |
| Password | 密碼 |
| Password changed | 改咗密碼 |
| Password for the link | 連結嘅密碼 |
| Password now | 而家嘅密碼 |
| Past answers | 以前嘅回覆 |
| Paste here | 貼喺呢度 |
| Pattern | 格式 |
| Patterns | 格式 |
| Pause | 暫停 |
| Pause on this phone | 呢部手機暫停 |
| paused | 暫停咗 |
| Paused | 暫停咗 |
| Paused on this phone | 呢部手機暫停咗 |
| People ask | 好多人問 |
| Phones and computers | 手機同電腦 |
| Photos | 相片 |
| Photos and files | 相片同檔案 |
| Pick all of | 揀晒 |
| Pick all the others | 揀晒其他 |
| Pick by date | 按日期揀 |
| Pick by kind | 按種類揀 |
| Pick by place | 按地方揀 |
| Pick what is older than 30 days | 揀舊過 30 日嘅 |
| picked | 個揀咗 |
| Picture | 圖片 |
| Pictures | 圖片 |
| pictures from Japan 2026 | Japan 2026 嘅相 |
| pieces of work | 件嘢 |
| Pin | 釘住 |
| Pin taken off | 冇再釘住 |
| pinned | 釘住咗 |
| Pinned | 釘住咗嘅 |
| Place | 地方 |
| places | 個地方 |
| Places | 地方 |
| Places and sending | 地方同傳送 |
| places, copies, downloads, VPN | 地方、備份、下載、VPN |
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
| read and check | 睇同檢查 |
| Read everything back | 全部讀返嚟對一次 |
| Reading back has begun | 開始讀返嚟 |
| Ready for your files | 等你擺檔案 |
| ready, 22 MB | 得喇，22 MB |
| Recent | 最近嘅 |
| Recovery key | 救援匙 |
| Remove | 移除 |
| Remove these codes? | 移除呢啲碼？ |
| Removed | 移除咗 |
| Rename | 改名 |
| Rename them | 改名 |
| Replace with | 換做 |
| Requests | 請求 |
| Reset meter | 重設計時 |
| Rest | 休息 |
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
| Select | 揀多個 |
| Select everything here | 揀晒呢度所有嘢 |
| Send | 送出 |
| send a request | 送個請求 |
| Send first | 先送 |
| Send now | 即刻送 |
| Send only on Wi-Fi | 有 Wi-Fi 先送 |
| Send or save another way | 用第二個方法送或者存 |
| Send the file to another app | 將檔案送去第二個程式 |
| Send these first | 先送呢啲 |
| Send to another app | 送去第二個程式 |
| Sending | 送緊 |
| Sending 12 files, 5 done | 送緊 12 個檔案，5 個搞掂 |
| Sending files to your places stands in Uploads, not here. | 送檔案去你啲地方，喺「上載」度睇，唔喺呢度。 |
| Sending, 40% is there | 送緊，去咗 40% |
| sent | 送咗 |
| Set the tags of 12 | 設定 12 個嘅標籤 |
| Settings | 設定 |
| Share | 分享 |
| Share and export | 分享同匯出 |
| Share from my computer | 由我部電腦分享 |
| Share this folder | 分享呢個資料夾 |
| Shared | 分享咗 |
| Shared is in My files. | 「分享咗」喺「我嘅檔案」入面。 |
| Shared now | 而家分享緊 |
| Sheet | 試算表 |
| Show | 睇 |
| Show {n} | 睇呢 {n} 個 |
| Show as a code | 用碼顯示 |
| Show as a list | 用清單睇 |
| Show as tiles | 用格仔睇 |
| Show me | 帶我睇 |
| Show the 3 that are not | 睇仲未穩陣嗰 3 個 |
| Show the whole path | 睇晒成條路徑 |
| Side by side works on a wider screen. | 並排要闊啲嘅螢幕先得。 |
| Sign out | 登出 |
| sign-in codes | 登入碼 |
| Size | 大細 |
| size, contrast, reading aloud | 大細、對比、讀出嚟 |
| Slides | 輪流播 |
| small treats | 小驚喜 |
| Smaller | 細啲 |
| Smallest first | 細嘅行先 |
| Some things moved | 有啲嘢搬咗位 |
| Sort | 排序 |
| Sound | 聲音 |
| Sound and voice | 聲音同讀音 |
| Sounds | 音效 |
| sounds, volume | 音效、音量 |
| space, export, can I delete the app? | 空間、匯出、可唔可以刪除個程式？ |
| Star | 加星 |
| Star added | 加咗星 |
| Star taken off | 除咗粒星 |
| Starred | 有星嘅 |
| start and look after them | 開同睇住佢哋 |
| State | 狀態 |
| Still no connection | 仲係冇網絡 |
| Still working | 仲做緊嘢 |
| Stop | 停 |
| Stop picking | 唔揀喇 |
| Stop sharing | 唔再分享 |
| Stop sharing? | 唔再分享？ |
| Stopped. Nobody can open them any more. | 停咗。冇人再開到。 |
| Storage places | 儲存地方 |
| Support tickets | 求助單 |
| Surprise | 驚喜 |
| Switch over | 調轉揀 |
| Tabs are in More, Open pages. | 分頁喺「更多」嘅「開咗嘅頁」。 |
| Tags | 標籤 |
| Tags and note | 標籤同備註 |
| Tags in use | 用緊嘅標籤 |
| Tags of 12 files set | 設定咗 12 個檔案嘅標籤 |
| tags, colour, on this phone | 標籤、顏色、留喺手機 |
| Take a book away | 拎走本書 |
| Take a photo | 影相 |
| Take all away | 全部拎走 |
| Take away | 拎走 |
| Take off | 移除 |
| Take off? | 移除？ |
| Take the filters away | 拎走篩選 |
| Take the pin off | 唔釘喇 |
| Take the star off | 除咗粒星 |
| Take this place away | 拎走呢個地方 |
| Taken off | 移除咗 |
| talk to a model on your host | 同你主機上嘅模型傾偈 |
| Test machines | 測試機 |
| That did not work | 唔得 |
| The account is there too | 帳戶都喺嗰度 |
| The app | 呢個程式 |
| The code is shown | 顯示咗個碼 |
| The duck | 隻鴨 |
| The ending stays as it is. | 副檔名唔變。 |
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
| the top folder | 最上面嗰層 |
| then press the part | 之後撳嗰部分 |
| There is no connection, so GitHub could not be asked. | 冇網絡，問唔到 GitHub。 |
| These codes are only on this phone. | 呢啲碼淨係喺呢部手機。 |
| They can go | 唔要都得 |
| They stay until you empty the bin. | 你唔清空，佢哋就一直喺度。 |
| This is how it will look | 之後會係咁 |
| This is not drawn on a board | 呢樣仲未畫出嚟 |
| This month | 呢個月 |
| This or that | 呢個或者嗰個 |
| This pattern is not complete yet | 呢個格式仲未寫完 |
| This phone | 呢部手機 |
| this phone, now | 呢部手機，而家 |
| This place | 呢個地方 |
| those in Family | Family 入面嗰啲 |
| Tickets | 飛 |
| Tidy up | 執嘢 |
| Time | 時間 |
| time zones, Japan is 14 hours ahead | 時區，日本快 14 個鐘 |
| tips, tour | 貼士、導覽 |
| to a folder, the file, its name | 去資料夾、成個檔、個名 |
| To delete it, hold the picture of the app on your home screen. This page deletes nothing. | 要刪除佢，喺主畫面㩒住個程式圖示。呢頁唔會刪除任何嘢。 |
| today | 今日 |
| Today | 今日 |
| today 09:12 | 今日 09:12 |
| Today and yesterday | 今日同琴日 |
| Tools | 工具 |
| Tour | 導覽 |
| Try | 試下 |
| Try again | 再試 |
| Try again, or type your password. | 再試過，或者打密碼。 |
| Try all again | 全部再試 |
| Try fewer letters, or take a filter away. | 試下打少啲字，或者拎走一個篩選。 |
| Try my key | 試下我條匙 |
| Turn | 轉 |
| Turn 3 videos into MP4 | 將 3 條片轉做 MP4 |
| turn files into text | 將檔案變做文字 |
| Twins are files with exactly the same contents. Nothing is picked for you without asking. | 孖仔檔案係內容一模一樣嘅檔案。唔會冇問過你就幫你揀。 |
| Two copies at two places survive when one place closes. | 兩個地方各一份，一個執笠都唔怕。 |
| Type the recovery key you kept. It is checked on this phone and sent nowhere. | 打你收埋嗰條救援匙。喺呢部手機度驗，唔會送去邊。 |
| Undo | 還原 |
| Updates | 更新 |
| Uploads | 上載 |
| Use | 用 |
| Use as a pattern | 當格式用 |
| Use this folder | 用呢個資料夾 |
| Used last | 最近用過 |
| Used lately | 最近用過 |
| used today | 今日用過 |
| used yesterday | 琴日用過 |
| Variables | 變數 |
| Versions | 版本 |
| Video | 影片 |
| Videos | 影片 |
| Virtual disks | 虛擬磁碟 |
| VPN | VPN |
| Waiting | 等緊 |
| Waiting for the internet | 等緊網絡 |
| Waiting its turn | 排緊隊 |
| was | 原本係 |
| was: details | 以前叫詳情 |
| was: tabs | 以前叫分頁 |
| Web builder | 網頁製作 |
| what happens when | 幾時做乜 |
| What is new | 有咩新嘢 |
| What is not safe yet | 有咩仲未穩陣 |
| what is this file | 呢個係咩檔案 |
| What others see | 人哋睇到乜 |
| What reaches me | 咩會通知我 |
| what the app is called here | 喺呢度叫乜名 |
| What to change | 改乜 |
| What to do with this file | 呢個檔案可以點做 |
| When a place needs me | 有地方要我幫手 |
| When everything is safe | 全部穩陣嗰陣 |
| When someone opens a link | 有人開連結 |
| Where are my tabs? | 我啲分頁去咗邊？ |
| Where should it go? | 放去邊？ |
| Where you are | 你喺邊 |
| Who has a link can open that file and nothing else. GitHub cannot read it. | 有連結嘅人開到嗰個檔案，其他乜都開唔到。GitHub 睇唔到內容。 |
| Who opened it | 邊個開過 |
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
| You do not have to delete the app for that. | 咁唔使刪除個程式。 |
| Your 6 sign-in codes are only on this phone. | 你 6 個登入碼淨係喺呢部手機。 |
| Your link was opened | 有人開咗你條連結 |
| Your other devices go on sending. | 你其他機會繼續送。 |
| Your password stays the way in when Face ID fails or the phone is new. | Face ID 唔得或者換咗新機，仲可以用密碼入。 |
| Your recovery key fits. | 你條救援匙啱。 |
| Z to A | Z 至 A |
