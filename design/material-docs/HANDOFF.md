# Material Docs: hand over

The Office editors of Material Storage: documents (docx, odt, rtf), sheets (xlsx, ods, csv) and slides (pptx, odp). This is a design. Nothing in it is built yet.

This file is written by `node design/material-docs/build.mjs`. Change `handoff.mjs` or `words.mjs`, not this file.

## The canvas

`project/canvas.json` and `project/*.dc.html` are 25 boards on 7 pages. Every board has a note beside it, and the same three tweaks: `accent`, `motion` and `dark`.

| Page | Boards |
| --- | --- |
| Start and files | `Main`, `OpenFile` |
| Documents | `Document`, `DocumentFind`, `DocumentTable`, `DocumentHistory` |
| Sheets | `Sheet`, `SheetData`, `SheetChart` |
| Slides | `Slides`, `SlidesPresent` |
| Menus | `MenuTab`, `MenuFile`, `MenuEditors` |
| On a phone | `PhoneDocument`, `PhoneDocumentTools`, `PhoneSheet`, `PhoneSheetTools`, `PhoneSlides`, `PhoneSlidesTools` |
| States | `StateLarge`, `StateSaved`, `StateOffline`, `StateKept`, `StateDamaged` |

## Rules for every screen

- The look is the app's own: `design/material.css`, `design/storage.css`, Google Sans Flex, dark first with a light switch. Glass only on what floats: menus, the find box, sheets on a phone, the bar of the show.
- One task at a time. The tools of a task stand in groups. Nothing is hidden without a home: a phone shows the same tools as tiles, from the same list.
- The save state is always words and an icon beside the name of the file, never a colour alone.
- Buttons with only an icon have a name and a tooltip. Everything works with the keyboard. Targets are at least 40 on the computer and 48 on a phone, cells of a sheet on a phone 44.
- Motion: tools and panels slide in 0.35 to 0.5 s, menus spring open, charts grow, slides move in from the right. All of it stops with `motion` off or when the system asks for less motion. Nothing needs the motion to be understood.
- A menu keeps everyday actions on top. The rest stands in named groups that fold. Its search looks through every group.
- Times are written with 24 hours and dates as 2026-12-31.
- The example files, people and numbers are made up.

## What the engine must offer to every editor

- Open from the storage, unlock on the device, edit, lock on the device, save. No plain copy stays behind.
- Keep every part of a file it does not understand, and write it back unchanged.
- A version for every save, undo and redo without a gap, and a safe copy of unsaved work after a crash.
- One list of actions with name, icon, shortcut and state, which feeds the tools, the menus, the phone and the search of commands.
- Several people: comments and suggested changes carry the person and the time. Writing at the same time is not part of this design.
- Text to speech, spelling and languages run on the device.

## Texts used on many screens

| English | Cantonese |
| --- | --- |
| Align | 對齊 |
| All | 全部 |
| All tools | 所有工具 |
| Back | 返回 |
| Bold | 粗體 |
| Bullets | 點列 |
| Cell colour | 格仔顏色 |
| Centre | 置中 |
| Chart | 圖表 |
| Choose the picture | 揀張圖 |
| Clear the look | 清走樣式 |
| Close tab | 關閉分頁 |
| Close the panel | 閂側欄 |
| Close the tools | 閂工具 |
| Close the window | 閂視窗 |
| Column to the right | 右邊加一欄 |
| Columns | 直欄 |
| Comment | 留言 |
| Copy | 複製 |
| Copy the look | 複製樣式 |
| Crop | 裁剪 |
| Cut | 剪下 |
| Date | 日期 |
| Download | 下載 |
| File | 檔案工作 |
| Files | 檔案 |
| Fill the screen | 放滿畫面 |
| Find and replace | 搵字同取代 |
| Font | 字體 |
| Insert | 加入 |
| Italic | 斜體 |
| Join cells | 合併格仔 |
| Language | 語言 |
| Larger text | 字大啲 |
| Largest first | 大行先 |
| Layout | 版面 |
| Left | 靠左 |
| Line spacing | 行距 |
| Lines | 框線 |
| Link | 連結 |
| Make the window small | 縮細視窗 |
| Money | 銀碼 |
| More decimals | 多啲小數位 |
| New sheet | 新試算表 |
| New tab | 新分頁 |
| None | 冇 |
| Nothing matches | 搵唔到 |
| Numbers | 數字格式 |
| Open tabs | 開緊嘅分頁 |
| Page colour | 頁面顏色 |
| Paragraph style | 段落樣式 |
| Paste | 貼上 |
| Percent | 百分比 |
| Picture | 圖片 |
| Print | 列印 |
| Quick tools | 常用工具 |
| Redo | 重做 |
| Remove it | 攞走佢 |
| Rename | 改名 |
| Right | 靠右 |
| Row above | 上面加一列 |
| Row below | 下面加一列 |
| Saved and locked | 已儲存同上鎖 |
| Search | 搜尋 |
| Shape | 圖形 |
| Share | 分享 |
| Sheet | 試算表 |
| Sheets | 工作表 |
| Show only | 只顯示 |
| Sideways | 打橫 |
| Smaller text | 字細啲 |
| Smallest first | 細行先 |
| Sort and filter | 排序同篩選 |
| Spelling | 串字 |
| Table | 表格 |
| Take the row out | 攞走呢列 |
| Tasks | 工作 |
| Text colour | 文字顏色 |
| Text size | 字體大細 |
| Title | 標題 |
| Tools | 工具 |
| Turn | 轉 |
| Undo | 復原 |
| Upright | 打直 |
| Use a regular expression | 用正則表達式 |
| Version history | 版本記錄 |
| View | 檢視 |
| Write | 書寫 |
| You | 你 |
| Zoom in | 放大 |
| Zoom out | 縮細 |
| of | ／ |

## Page: Start and files

### Material Docs home (`Main`, 1440 by 900)

**Parts**

- Three large actions: new document, new sheet, new slides
- Six templates and All templates
- Recent Office files from every folder of the storage, with name, folder, time and size, a star and a menu for each
- Search by name, plain text or a regular expression; filter by kind

**States**

- Files shown
- Filtered
- No document has that name
- To draw later: first use without any file

**The engine must offer**

- A list of recent Office files with kind, folder, changed time and size, from the storage index, without opening the files
- Create an empty docx, xlsx or pptx, and one from a template, in a chosen folder
- Template files that ship with the app, each with a small picture

**Texts**

| English | Cantonese |
| --- | --- |
| Star | 加星 |
| More for | 更多動作： |
| Search documents | 搵文件 |
| Open a file | 打開檔案 |
| Make something new | 整新嘢 |
| New document | 新文件 |
| Letters, plans, reports | 信、計劃、報告 |
| Lists, sums, charts | 清單、計數、圖表 |
| New slides | 新簡報 |
| Talks and shows | 演講同播放 |
| Start from a template | 由範本開始 |
| All templates | 所有範本 |
| Letter | 信 |
| Report | 報告 |
| Meeting notes | 會議記錄 |
| Budget | 預算 |
| Duty list | 當值表 |
| Talk | 演講 |
| Recent, from your storage | 最近用過，喺你嘅儲存庫 |
| Documents | 文件類 |
| Slides | 簡報 |
| Name | 名 |
| Folder | 資料夾 |
| Changed | 改過 |
| Size | 大細 |
| Actions | 動作 |
| No document has that name | 冇文件叫呢個名 |

### A double click opens it (`OpenFile`, 1440 by 900)

**Parts**

- The file grid of the app, with a chosen file
- Details with Open, More and the setting for a double click
- The opening card: name, progress, three steps, Stop

**States**

- Chosen
- Opening, in three steps
- Open: the editor is in a tab of its own, a second double click goes to that tab
- Stopped: nothing was changed
- Failed: leads to StateDamaged or StateOffline

**The engine must offer**

- Decide the editor by the content of the file, not only by its ending
- Report real progress for fetching, unlocking and drawing
- Stop at any step and forget the plain copy
- One setting per kind: open here, open in another program, only show

**Texts**

| English | Cantonese |
| --- | --- |
| Double click opens it | 撳兩下就打開 |
| Search your files | 搵你嘅檔案 |
| Places | 位置 |
| Home | 主頁 |
| All files | 所有檔案 |
| Photos | 相片 |
| Starred | 加咗星 |
| Recent | 最近 |
| Bin | 垃圾桶 |
| files | 個檔案 |
| Opening in Material Docs | 用 Material Docs 打開緊 |
| Progress | 進度 |
| Fetched from the storage | 由儲存庫攞到 |
| Unlocked on this computer | 喺呢部電腦解鎖 |
| Pages are being drawn | 畫緊啲頁面 |
| Go to the document | 去文件 |
| Go to the sheet | 去試算表 |
| Go to the slides | 去投影片 |
| Back to the files | 返去檔案 |
| Stop | 停 |
| Details | 詳情 |
| Open | 打開 |
| More | 更多 |
| This file | 呢個檔案 |
| Share a locked link | 分享上咗鎖嘅連結 |
| Move to the bin | 掉入垃圾桶 |
| Take it out | 攞出嚟 |
| Open in another program | 用第二個程式開 |
| Send to another app | 送去第二個程式 |
| Export as Zip, 7z, Tar… | 匯出做 Zip、7z、Tar… |
| Move and copy | 搬同複製 |
| Move to… | 搬去… |
| Copy to… | 複製去… |
| Marks and details | 記號同詳情 |
| Star | 加星 |
| Tags and note | 標籤同備註 |
| Keep on this device | 留喺呢部機 |
| Copy the name | 複製個名 |
| Search this menu | 搜尋呢個選單 |
| A double click on an Office file | 喺 Office 檔案上面撳兩下 |
| Opens it in Material Docs | 用 Material Docs 打開 |
| Opens it in another program | 用第二個程式打開 |
| Shows it, without editing | 淨係睇，唔改 |
| Works for docx, odt, rtf, xlsx, ods, csv, pptx and odp | docx、odt、rtf、xlsx、ods、csv、pptx 同 odp 都得 |
| Document | 文件 |
| Slides | 簡報 |
| Archive | 壓縮檔 |

## Page: Documents

### Write a document (`Document`, 1440 by 900)

**Parts**

- Head: back, name, save state, tasks, undo, redo, find, comments, versions, share
- Tools of one task at a time: Write, Insert, Page, Review, View; Table and Picture come up when one is chosen
- Outline, page, comments with one suggested change, foot with page, words, language, spelling and zoom

**States**

- Text, table or picture chosen
- Outline and comments shown or hidden; Only the page hides both
- Suggested change open, accepted, turned down
- No open comments

**The engine must offer**

- A document model with paragraph styles, character looks, lists, tables, pictures, headers, footers, footnotes, contents, sections and page setup
- Pages laid out with the measurements of the paper
- Comments and tracked changes read from and written to docx and odt, with author and time
- Undo and redo over every tool
- Outline from heading styles; moving a heading moves its part
- Word count, spelling per language

**Texts**

| English | Cantonese |
| --- | --- |
| Body text | 內文 |
| Heading 1 | 標題 1 |
| Heading 2 | 標題 2 |
| Quote | 引文 |
| Underline | 底線 |
| Strike through | 刪除線 |
| Marker | 螢光筆 |
| Both sides | 兩邊對齊 |
| Tick list | 剔選清單 |
| Less indent | 縮入少啲 |
| More indent | 縮入多啲 |
| Page break | 分頁符 |
| Header and footer | 頁首同頁尾 |
| Table of contents | 目錄 |
| Footnote | 註腳 |
| Equation | 算式 |
| Symbol | 符號 |
| Signature | 簽名 |
| Paper size | 紙張大細 |
| Direction | 方向 |
| Margins | 邊界 |
| Normal | 正常 |
| Narrow | 窄 |
| Wide | 闊 |
| Page numbers | 頁碼 |
| Suggest changes | 建議改動 |
| Accept all | 全部接受 |
| Turn all down | 全部拒絕 |
| Count words | 數字數 |
| Read aloud | 讀出嚟 |
| Compare with another file | 同另一個檔案比較 |
| Pages | 逐頁 |
| One long page | 一頁過 |
| Outline | 大綱 |
| Comments | 留言 |
| Ruler | 間尺 |
| Only the page | 淨係睇版面 |
| White paper | 白紙 |
| Column to the left | 左邊加一欄 |
| Split the cell | 拆開格仔 |
| Heading row | 標題列 |
| Stripes | 間條 |
| Sort | 排序 |
| Sum the column | 加晒成欄 |
| Take the table out | 攞走個表 |
| Put another picture | 換張圖 |
| Text around it | 文字點樣圍住佢 |
| In the line | 跟住行文 |
| Text beside it | 字喺旁邊 |
| Behind the text | 放喺字後面 |
| Width | 闊度 |
| Narrower | 窄啲 |
| Wider | 闊啲 |
| Describe the picture | 描述張圖 |
| Take the picture out | 攞走張圖 |
| Page | 頁 |
| Review | 審閱 |
| Drag a heading to move its whole part | 拖個標題就搬晒成段 |
| Find | 搵 |
| Previous match | 上一個 |
| Next match | 下一個 |
| Close find | 閂搵字 |
| Put in its place | 換做 |
| Replace | 取代 |
| Same capitals | 大細楷要一樣 |
| Whole words | 成個字 |
| Describe the picture for people who cannot see it | 將張圖寫畀睇唔到嘅人聽 |
| Done | 搞掂 |
| Choose this paragraph | 揀呢段 |
| Choose the table | 揀個表 |
| Close comments | 閂留言 |
| Mark as done | 當做完 |
| No open comments | 冇未處理嘅留言 |
| Write a comment | 寫留言 |
| Add comment | 加留言 |
| Suggested change | 建議嘅改動 |
| Accept | 接受 |
| Turn down | 拒絕 |
| words | 字 |
| English | 英文 |
| Spelling: nothing to fix | 串字：冇嘢要改 |

### Find and replace (`DocumentFind`, 1440 by 900)

**Parts**

- A floating box: what to find, its count, previous, next, what to put there, Replace, All, Same capitals, Whole words, .*

**States**

- Matches with one current
- None
- A regular expression that is not valid finds nothing and must say so in the app

**The engine must offer**

- Find over the whole document, headers, footnotes, tables and comments, with a time limit for regular expressions
- Replace keeps the look of the text it replaces, and is one step to undo

**Texts**

| English | Cantonese |
| --- | --- |
| Body text | 內文 |
| Heading 1 | 標題 1 |
| Heading 2 | 標題 2 |
| Quote | 引文 |
| Underline | 底線 |
| Strike through | 刪除線 |
| Marker | 螢光筆 |
| Both sides | 兩邊對齊 |
| Tick list | 剔選清單 |
| Less indent | 縮入少啲 |
| More indent | 縮入多啲 |
| Page break | 分頁符 |
| Header and footer | 頁首同頁尾 |
| Table of contents | 目錄 |
| Footnote | 註腳 |
| Equation | 算式 |
| Symbol | 符號 |
| Signature | 簽名 |
| Paper size | 紙張大細 |
| Direction | 方向 |
| Margins | 邊界 |
| Normal | 正常 |
| Narrow | 窄 |
| Wide | 闊 |
| Page numbers | 頁碼 |
| Suggest changes | 建議改動 |
| Accept all | 全部接受 |
| Turn all down | 全部拒絕 |
| Count words | 數字數 |
| Read aloud | 讀出嚟 |
| Compare with another file | 同另一個檔案比較 |
| Pages | 逐頁 |
| One long page | 一頁過 |
| Outline | 大綱 |
| Comments | 留言 |
| Ruler | 間尺 |
| Only the page | 淨係睇版面 |
| White paper | 白紙 |
| Column to the left | 左邊加一欄 |
| Split the cell | 拆開格仔 |
| Heading row | 標題列 |
| Stripes | 間條 |
| Sort | 排序 |
| Sum the column | 加晒成欄 |
| Take the table out | 攞走個表 |
| Put another picture | 換張圖 |
| Text around it | 文字點樣圍住佢 |
| In the line | 跟住行文 |
| Text beside it | 字喺旁邊 |
| Behind the text | 放喺字後面 |
| Width | 闊度 |
| Narrower | 窄啲 |
| Wider | 闊啲 |
| Describe the picture | 描述張圖 |
| Take the picture out | 攞走張圖 |
| Page | 頁 |
| Review | 審閱 |
| Drag a heading to move its whole part | 拖個標題就搬晒成段 |
| Find | 搵 |
| Previous match | 上一個 |
| Next match | 下一個 |
| Close find | 閂搵字 |
| Put in its place | 換做 |
| Replace | 取代 |
| Same capitals | 大細楷要一樣 |
| Whole words | 成個字 |
| Describe the picture for people who cannot see it | 將張圖寫畀睇唔到嘅人聽 |
| Done | 搞掂 |
| Choose this paragraph | 揀呢段 |
| Choose the table | 揀個表 |
| Close comments | 閂留言 |
| Mark as done | 當做完 |
| No open comments | 冇未處理嘅留言 |
| Write a comment | 寫留言 |
| Add comment | 加留言 |
| Suggested change | 建議嘅改動 |
| Accept | 接受 |
| Turn down | 拒絕 |
| words | 字 |
| English | 英文 |
| Spelling: nothing to fix | 串字：冇嘢要改 |

### Table and picture tools (`DocumentTable`, 1440 by 900)

**Parts**

- Task Table: rows, columns, join, split, lines, colour, heading row, stripes, sort, sum, remove
- Task Picture: replace, crop, turn, text around it, width, description, remove

**States**

- Table chosen
- Picture chosen, with handles
- Description box open

**The engine must offer**

- Table edits that keep joined cells right
- Sort a table by a column
- Pictures with crop, turn and wrap kept in the file format; the description is written as the alternative text of the picture

**Texts**

| English | Cantonese |
| --- | --- |
| Body text | 內文 |
| Heading 1 | 標題 1 |
| Heading 2 | 標題 2 |
| Quote | 引文 |
| Underline | 底線 |
| Strike through | 刪除線 |
| Marker | 螢光筆 |
| Both sides | 兩邊對齊 |
| Tick list | 剔選清單 |
| Less indent | 縮入少啲 |
| More indent | 縮入多啲 |
| Page break | 分頁符 |
| Header and footer | 頁首同頁尾 |
| Table of contents | 目錄 |
| Footnote | 註腳 |
| Equation | 算式 |
| Symbol | 符號 |
| Signature | 簽名 |
| Paper size | 紙張大細 |
| Direction | 方向 |
| Margins | 邊界 |
| Normal | 正常 |
| Narrow | 窄 |
| Wide | 闊 |
| Page numbers | 頁碼 |
| Suggest changes | 建議改動 |
| Accept all | 全部接受 |
| Turn all down | 全部拒絕 |
| Count words | 數字數 |
| Read aloud | 讀出嚟 |
| Compare with another file | 同另一個檔案比較 |
| Pages | 逐頁 |
| One long page | 一頁過 |
| Outline | 大綱 |
| Comments | 留言 |
| Ruler | 間尺 |
| Only the page | 淨係睇版面 |
| White paper | 白紙 |
| Column to the left | 左邊加一欄 |
| Split the cell | 拆開格仔 |
| Heading row | 標題列 |
| Stripes | 間條 |
| Sort | 排序 |
| Sum the column | 加晒成欄 |
| Take the table out | 攞走個表 |
| Put another picture | 換張圖 |
| Text around it | 文字點樣圍住佢 |
| In the line | 跟住行文 |
| Text beside it | 字喺旁邊 |
| Behind the text | 放喺字後面 |
| Width | 闊度 |
| Narrower | 窄啲 |
| Wider | 闊啲 |
| Describe the picture | 描述張圖 |
| Take the picture out | 攞走張圖 |
| Page | 頁 |
| Review | 審閱 |
| Drag a heading to move its whole part | 拖個標題就搬晒成段 |
| Find | 搵 |
| Previous match | 上一個 |
| Next match | 下一個 |
| Close find | 閂搵字 |
| Put in its place | 換做 |
| Replace | 取代 |
| Same capitals | 大細楷要一樣 |
| Whole words | 成個字 |
| Describe the picture for people who cannot see it | 將張圖寫畀睇唔到嘅人聽 |
| Done | 搞掂 |
| Choose this paragraph | 揀呢段 |
| Choose the table | 揀個表 |
| Close comments | 閂留言 |
| Mark as done | 當做完 |
| No open comments | 冇未處理嘅留言 |
| Write a comment | 寫留言 |
| Add comment | 加留言 |
| Suggested change | 建議嘅改動 |
| Accept | 接受 |
| Turn down | 拒絕 |
| words | 字 |
| English | 英文 |
| Spelling: nothing to fix | 串字：冇嘢要改 |

### Version history (`DocumentHistory`, 1440 by 900)

**Parts**

- The chosen version with what was added and taken out
- List of versions with time, person and name; pin; name; save as a copy
- Bring this version back, with Undo

**States**

- Earlier version shown
- Changes hidden
- Brought back

**The engine must offer**

- Versions from the storage, each opened for reading only
- A comparison of two versions at the level of words, table rows and pictures; for sheets by cell and for slides by slide
- Bringing back makes a new version and never removes one

**Texts**

| English | Cantonese |
| --- | --- |
| Now | 而家 |
| You are looking at an earlier version | 你睇緊舊版本 |
| Nothing changes until you bring it back. The version of now is kept too. | 你攞返之前乜都唔會變。而家嘅版本都會留住。 |
| Bring this version back | 攞返呢個版本 |
| This version is back | 呢個版本返嚟喇 |
| The version from before is in the list, so you can go back. | 之前嘅版本喺清單度，你隨時返得去。 |
| Show what changed | 顯示改咗乜 |
| Added | 加咗 |
| Taken out | 攞走咗 |
| Name this version | 幫呢個版本改名 |
| Save it as a copy | 另存副本 |
| The storage keeps the last 30 versions. Pinned ones stay. | 儲存庫會留住最近 30 個版本。釘住嘅一直都喺度。 |

## Page: Sheets

### A sheet (`Sheet`, 1440 by 900)

**Parts**

- Name of the chosen cell and the formula bar
- Grid with column letters, row numbers and a total
- Sheet tabs, all sheets, new sheet
- Tasks Cells, Numbers, Data, Insert, View

**States**

- Cell chosen
- Editing in the formula bar
- Formulas shown instead of results
- To draw later: a formula with a mistake

**The engine must offer**

- A calculation engine with the usual functions, references across sheets, and only the changed cells worked out again
- Number formats per cell, read and written as the format codes of the file
- A grid that draws only the visible cells
- csv: ask for the separator and the encoding when they are not clear

**Texts**

| English | Cantonese |
| --- | --- |
| Wrap the text | 自動換行 |
| As it is | 照原樣 |
| Number | 數字 |
| Fewer decimals | 少啲小數位 |
| Currency | 貨幣 |
| Colour by value | 照數值上色 |
| Take doubles out | 攞走重複嘅 |
| Allowed values | 准許嘅數值 |
| Split the text into columns | 將文字分做幾欄 |
| Sum | 總和 |
| Average | 平均 |
| Tick box | 剔格 |
| Function | 函數 |
| Hold the top row | 定住最頂一列 |
| Hold the first column | 定住第一欄 |
| Show the formulas | 顯示公式 |
| Cells | 格仔 |
| Data | 資料 |
| Chosen cell | 揀咗嘅格仔 |
| What is in the cell | 格仔入面係乜 |
| Row | 列 |
| Choose the chart | 揀個圖表 |
| All sheets | 所有工作表 |
| Sort by | 排序根據 |
| Order | 次序 |
| Up | 向上 |
| Down | 向下 |
| Cost of at least | 費用最少 |
| Show every row | 顯示所有列 |
| Name of the chart | 圖表個名 |
| Kind | 種類 |
| Bars | 橫條 |
| More kinds: line, area, scatter, share of a whole | 其他種類：折線、面積、散點、佔比 |
| Cells it reads | 讀邊啲格仔 |
| Write the numbers on it | 寫埋數字 |
| Describe the chart for people who cannot see it | 將個圖表寫畀睇唔到嘅人聽 |
| Copy as a picture | 複製做圖 |
| of all costs | 佔總費用 |
| rows shown | 列顯示緊 |

### Sort, filter and hold rows (`SheetData`, 1440 by 900)

**Parts**

- Panel: sort by, order, a switch per value, a least cost, rows shown, Show every row
- Held top row and first column
- Colour by value

**States**

- Every row
- Some rows hidden
- Rows and columns held or not

**The engine must offer**

- Sort that moves whole rows and corrects their formulas
- Filters kept in the file as its own filter
- Totals that follow the visible rows
- Held rows and columns kept in the file; colour rules read and written

**Texts**

| English | Cantonese |
| --- | --- |
| Wrap the text | 自動換行 |
| As it is | 照原樣 |
| Number | 數字 |
| Fewer decimals | 少啲小數位 |
| Currency | 貨幣 |
| Colour by value | 照數值上色 |
| Take doubles out | 攞走重複嘅 |
| Allowed values | 准許嘅數值 |
| Split the text into columns | 將文字分做幾欄 |
| Sum | 總和 |
| Average | 平均 |
| Tick box | 剔格 |
| Function | 函數 |
| Hold the top row | 定住最頂一列 |
| Hold the first column | 定住第一欄 |
| Show the formulas | 顯示公式 |
| Cells | 格仔 |
| Data | 資料 |
| Chosen cell | 揀咗嘅格仔 |
| What is in the cell | 格仔入面係乜 |
| Row | 列 |
| Choose the chart | 揀個圖表 |
| All sheets | 所有工作表 |
| Sort by | 排序根據 |
| Order | 次序 |
| Up | 向上 |
| Down | 向下 |
| Cost of at least | 費用最少 |
| Show every row | 顯示所有列 |
| Name of the chart | 圖表個名 |
| Kind | 種類 |
| Bars | 橫條 |
| More kinds: line, area, scatter, share of a whole | 其他種類：折線、面積、散點、佔比 |
| Cells it reads | 讀邊啲格仔 |
| Write the numbers on it | 寫埋數字 |
| Describe the chart for people who cannot see it | 將個圖表寫畀睇唔到嘅人聽 |
| Copy as a picture | 複製做圖 |
| of all costs | 佔總費用 |
| rows shown | 列顯示緊 |

### A chart (`SheetChart`, 1440 by 900)

**Parts**

- A chart over the grid beside the cells it reads
- Panel: name, kind, cells, numbers, description, copy as a picture, remove

**States**

- Chart chosen or not
- Bars or columns
- Numbers on or off, a share when a bar is pointed at or focused

**The engine must offer**

- Charts that follow their cells
- Bars, columns, line, area, scatter and share of a whole, read and written as real charts of the file
- Kinds it does not know are kept as they are

**Texts**

| English | Cantonese |
| --- | --- |
| Wrap the text | 自動換行 |
| As it is | 照原樣 |
| Number | 數字 |
| Fewer decimals | 少啲小數位 |
| Currency | 貨幣 |
| Colour by value | 照數值上色 |
| Take doubles out | 攞走重複嘅 |
| Allowed values | 准許嘅數值 |
| Split the text into columns | 將文字分做幾欄 |
| Sum | 總和 |
| Average | 平均 |
| Tick box | 剔格 |
| Function | 函數 |
| Hold the top row | 定住最頂一列 |
| Hold the first column | 定住第一欄 |
| Show the formulas | 顯示公式 |
| Cells | 格仔 |
| Data | 資料 |
| Chosen cell | 揀咗嘅格仔 |
| What is in the cell | 格仔入面係乜 |
| Row | 列 |
| Choose the chart | 揀個圖表 |
| All sheets | 所有工作表 |
| Sort by | 排序根據 |
| Order | 次序 |
| Up | 向上 |
| Down | 向下 |
| Cost of at least | 費用最少 |
| Show every row | 顯示所有列 |
| Name of the chart | 圖表個名 |
| Kind | 種類 |
| Bars | 橫條 |
| More kinds: line, area, scatter, share of a whole | 其他種類：折線、面積、散點、佔比 |
| Cells it reads | 讀邊啲格仔 |
| Write the numbers on it | 寫埋數字 |
| Describe the chart for people who cannot see it | 將個圖表寫畀睇唔到嘅人聽 |
| Copy as a picture | 複製做圖 |
| of all costs | 佔總費用 |
| rows shown | 列顯示緊 |

## Page: Slides

### Make slides (`Slides`, 1440 by 900)

**Parts**

- Slide list, stage with the chosen thing, notes
- Properties of the slide or of the chosen thing
- Tasks Write, Insert, Arrange, Design, Show

**States**

- Slide chosen
- Title, text or picture chosen
- Grid shown
- Notes or properties hidden

**The engine must offer**

- Slides with masters, layouts and themes
- Things with place, size, order, turn and groups
- Drag, resize and lines to align to
- Transitions and movements of the file kept, the common ones played
- Export as PDF

**Texts**

| English | Cantonese |
| --- | --- |
| Slide | 投影片 |
| Text | 文字 |
| Sound or video | 聲音或者影片 |
| Slide number | 投影片編號 |
| Bring to the front | 放去最前 |
| Send to the back | 放去最後 |
| Keep together | 綁埋一齊 |
| Show the grid | 顯示格線 |
| Theme | 主題 |
| Slide size | 投影片大細 |
| Change to the next slide | 轉去下一張嘅方式 |
| Slide in | 滑入 |
| Fade | 淡入 |
| Movement of the chosen thing | 揀咗嗰樣嘢嘅動作效果 |
| Rise | 升起 |
| Grow | 變大 |
| Notes | 備註 |
| Try the timing | 試吓時間 |
| Export as PDF | 匯出做 PDF |
| Arrange | 排位 |
| Design | 設計 |
| Show | 播放 |
| Properties | 屬性 |
| Start the show | 開始播放 |
| Slides | 簡報 |
| New slide | 新投影片 |
| Choose the title | 揀個標題 |
| Choose the text | 揀啲字 |
| Notes for the speaker | 講者備註 |
| Only you see them | 淨係你見到 |
| Properties of | 邊樣嘅屬性 |
| Chosen thing | 揀咗嘅嘢 |
| Blue | 藍色 |
| Sand | 沙色 |
| Green | 綠色 |
| White | 白色 |
| Title and three cards | 標題同三張卡 |
| Title and text | 標題同文字 |
| Text beside a picture | 圖片旁邊有字 |
| Picture over the whole slide | 圖片鋪滿投影片 |
| Leave out of the show | 播放嗰陣唔出 |
| Size of the title | 標題大細 |
| Width of the picture | 圖片闊度 |
| Movement | 動作效果 |
| Describe it for people who cannot see it | 寫畀睇唔到嘅人聽 |
| To the front | 放到前面 |
| English | 英文 |

### Show the slides (`SlidesPresent`, 1440 by 900)

**Parts**

- The slide on the whole screen
- Bar: back, number, next, light dot, pen, black screen, notes, end
- Speaker side: time, next slide, notes, keys

**States**

- Running or paused
- Black screen
- Light dot, pen
- Last slide

**The engine must offer**

- A second window for the second screen that shows the slide only
- Keys: arrows, space, B, Esc
- Pen lines are not written to the file unless the person says so
- Keep the screen awake during the show

**Texts**

| English | Cantonese |
| --- | --- |
| The show | 播放畫面 |
| Next slide | 下一張投影片 |
| The screen is black. Your notes stay here. | 畫面熄黑咗。你嘅備註仲喺度。 |
| Previous slide | 上一張投影片 |
| Light dot | 光點 |
| Draw on the slide | 喺投影片上面畫 |
| Black screen | 熄黑畫面 |
| Notes and next slide | 備註同下一張 |
| End the show | 完場 |
| Only you see this | 呢邊淨係你見到 |
| since the start | 由開始計 |
| Pause | 暫停 |
| Go on | 繼續 |
| Next | 下一張 |
| This is the last slide | 呢張係最後一張 |
| Notes for the speaker | 講者備註 |
| Arrow keys turn the slides. B makes the screen black. Esc ends the show. | 箭咀掣轉投影片。B 會熄黑個畫面。Esc 完場。 |

## Page: Menus

### The menu of a tab (`MenuTab`, 1080 by 900)

**Parts**

- Search with .*
- On top: pin, close, close others, reopen, lock
- Groups: Move this tab, Size, Open tabs

**States**

- Group open or folded
- Search results from every group
- Nothing matches

**The engine must offer**

- The actions the app has today for tabs
- Remember which groups were left open
- Arrow keys move, right and left open and fold a group, Esc closes

**Texts**

| English | Cantonese |
| --- | --- |
| This tab | 呢個分頁 |
| Pin tab | 釘住分頁 |
| Close other tabs | 關閉其他分頁 |
| Reopen closed tab | 重開關閉咗嘅分頁 |
| Lock tab | 鎖住分頁 |
| Move this tab | 搬呢個分頁 |
| Move tab left | 分頁移向左 |
| Move tab right | 分頁移向右 |
| Move to the right | 移去右邊 |
| Move to the bottom | 移去下面 |
| Move to the first group | 移返第一組 |
| Float over the page | 浮喺版面上 |
| Size | 大細 |
| Fill the page with this group | 呢組放大 |
| Make this group wider | 呢組闊啲 |
| Make this group narrower | 呢組窄啲 |
| Make this group taller | 呢組高啲 |
| Make this group shorter | 呢組矮啲 |
| Open every tab | 打開所有分頁 |
| Go to: | 去： |
| Search this menu | 搜尋呢個選單 |

### The menu of a file (`MenuFile`, 1080 by 900)

**Parts**

- On top: open, share a locked link, download, rename, move to the bin
- Groups: Take it out, Move and copy, Marks and details

**States**

- Same as the menu of a tab
- More than one file chosen: actions for one file are not shown

**The engine must offer**

- The actions the app has today for files

**Texts**

| English | Cantonese |
| --- | --- |
| This file | 呢個檔案 |
| Open | 打開 |
| Share a locked link | 分享上咗鎖嘅連結 |
| Move to the bin | 掉入垃圾桶 |
| Take it out | 攞出嚟 |
| Open in another program | 用第二個程式開 |
| Send to another app | 送去第二個程式 |
| Export as Zip, 7z, Tar… | 匯出做 Zip、7z、Tar… |
| Move and copy | 搬同複製 |
| Move to… | 搬去… |
| Copy to… | 複製去… |
| Marks and details | 記號同詳情 |
| Star | 加星 |
| Tags and note | 標籤同備註 |
| Keep on this device | 留喺呢部機 |
| Copy the name | 複製個名 |
| Details | 詳情 |
| Search this menu | 搜尋呢個選單 |

### The menus of the editors (`MenuEditors`, 1200 by 900)

**Parts**

- Text: cut, copy, paste, comment, link; Look, Paragraph, Look it up
- Cell: cut, copy, paste, empty, comment; Rows and columns, Number look, Sort and filter
- Thing on a slide: cut, copy, make another, remove; Front and back, Size and place, Movement

**States**

- Same as the menu of a tab

**The engine must offer**

- The same action list feeds the tools, the menus, the shortcuts and the search of commands

**Texts**

| English | Cantonese |
| --- | --- |
| In a document | 喺文件入面 |
| This text | 呢段字 |
| Look | 樣式 |
| Paragraph | 段落 |
| Look it up | 查一查 |
| Find it in this file | 喺呢個檔案搵 |
| Search this menu | 搜尋呢個選單 |
| In a sheet | 喺試算表入面 |
| This cell | 呢個格仔 |
| Empty the cell | 清空格仔 |
| Rows and columns | 列同欄 |
| Number look | 數字樣式 |
| Only rows like this one | 只睇同呢列一樣嘅 |
| On a slide | 喺投影片上面 |
| This thing | 呢樣嘢 |
| Make another one | 整多個 |
| Front and back | 前後次序 |
| Bring to the front | 放去最前 |
| Send to the back | 放去最後 |
| Keep together | 綁埋一齊 |
| Size and place | 大細同位置 |
| Put in the middle | 放喺正中 |
| Hold it in place | 鎖住位置 |
| Movement | 動作效果 |
| Rise | 升起 |
| Grow | 變大 |

## Page: On a phone

### A document on a phone (`PhoneDocument`, 390 by 844)

**Parts**

- Head: back, name, save state, undo, find, versions
- The page at the width of the phone
- Bar: bold, italic, bullets, marker, comments, Tools

**States**

- Find open
- Comments open
- Keyboard open: the bar sits on top of it

**The engine must offer**

- The same document model, laid out as one long page
- Reading and writing without a network, sent later

**Texts**

| English | Cantonese |
| --- | --- |
| Body text | 內文 |
| Heading 1 | 標題 1 |
| Heading 2 | 標題 2 |
| Quote | 引文 |
| Underline | 底線 |
| Strike through | 刪除線 |
| Marker | 螢光筆 |
| Both sides | 兩邊對齊 |
| Tick list | 剔選清單 |
| Less indent | 縮入少啲 |
| More indent | 縮入多啲 |
| Page break | 分頁符 |
| Header and footer | 頁首同頁尾 |
| Table of contents | 目錄 |
| Footnote | 註腳 |
| Equation | 算式 |
| Symbol | 符號 |
| Signature | 簽名 |
| Paper size | 紙張大細 |
| Direction | 方向 |
| Margins | 邊界 |
| Normal | 正常 |
| Narrow | 窄 |
| Wide | 闊 |
| Page numbers | 頁碼 |
| Suggest changes | 建議改動 |
| Accept all | 全部接受 |
| Turn all down | 全部拒絕 |
| Count words | 數字數 |
| Read aloud | 讀出嚟 |
| Compare with another file | 同另一個檔案比較 |
| Pages | 逐頁 |
| One long page | 一頁過 |
| Outline | 大綱 |
| Comments | 留言 |
| Ruler | 間尺 |
| Only the page | 淨係睇版面 |
| White paper | 白紙 |
| Column to the left | 左邊加一欄 |
| Split the cell | 拆開格仔 |
| Heading row | 標題列 |
| Stripes | 間條 |
| Sort | 排序 |
| Sum the column | 加晒成欄 |
| Take the table out | 攞走個表 |
| Put another picture | 換張圖 |
| Text around it | 文字點樣圍住佢 |
| In the line | 跟住行文 |
| Text beside it | 字喺旁邊 |
| Behind the text | 放喺字後面 |
| Width | 闊度 |
| Narrower | 窄啲 |
| Wider | 闊啲 |
| Describe the picture | 描述張圖 |
| Take the picture out | 攞走張圖 |
| Find | 搵 |
| Previous match | 上一個 |
| Next match | 下一個 |
| Close find | 閂搵字 |
| Put in its place | 換做 |
| Replace | 取代 |
| Same capitals | 大細楷要一樣 |
| Whole words | 成個字 |
| Page | 頁 |
| Choose this paragraph | 揀呢段 |
| Choose the table | 揀個表 |
| Review | 審閱 |
| Close comments | 閂留言 |
| Mark as done | 當做完 |
| No open comments | 冇未處理嘅留言 |
| Write a comment | 寫留言 |
| Add comment | 加留言 |
| Suggested change | 建議嘅改動 |
| Accept | 接受 |
| Turn down | 拒絕 |
| Drag a heading to move its whole part | 拖個標題就搬晒成段 |
| Done | 搞掂 |

### All document tools (`PhoneDocumentTools`, 390 by 844)

**Parts**

- Sheet with a chip per task: Write, Insert, Page, Review, View, Table, Picture, File
- A tile or a line for every tool

**States**

- One task shown
- Closed with the button, a tap beside it, or a swipe down

**The engine must offer**

- One tool list for computer and phone

**Texts**

| English | Cantonese |
| --- | --- |
| Body text | 內文 |
| Heading 1 | 標題 1 |
| Heading 2 | 標題 2 |
| Quote | 引文 |
| Underline | 底線 |
| Strike through | 刪除線 |
| Marker | 螢光筆 |
| Both sides | 兩邊對齊 |
| Tick list | 剔選清單 |
| Less indent | 縮入少啲 |
| More indent | 縮入多啲 |
| Page break | 分頁符 |
| Header and footer | 頁首同頁尾 |
| Table of contents | 目錄 |
| Footnote | 註腳 |
| Equation | 算式 |
| Symbol | 符號 |
| Signature | 簽名 |
| Paper size | 紙張大細 |
| Direction | 方向 |
| Margins | 邊界 |
| Normal | 正常 |
| Narrow | 窄 |
| Wide | 闊 |
| Page numbers | 頁碼 |
| Suggest changes | 建議改動 |
| Accept all | 全部接受 |
| Turn all down | 全部拒絕 |
| Count words | 數字數 |
| Read aloud | 讀出嚟 |
| Compare with another file | 同另一個檔案比較 |
| Pages | 逐頁 |
| One long page | 一頁過 |
| Outline | 大綱 |
| Comments | 留言 |
| Ruler | 間尺 |
| Only the page | 淨係睇版面 |
| White paper | 白紙 |
| Column to the left | 左邊加一欄 |
| Split the cell | 拆開格仔 |
| Heading row | 標題列 |
| Stripes | 間條 |
| Sort | 排序 |
| Sum the column | 加晒成欄 |
| Take the table out | 攞走個表 |
| Put another picture | 換張圖 |
| Text around it | 文字點樣圍住佢 |
| In the line | 跟住行文 |
| Text beside it | 字喺旁邊 |
| Behind the text | 放喺字後面 |
| Width | 闊度 |
| Narrower | 窄啲 |
| Wider | 闊啲 |
| Describe the picture | 描述張圖 |
| Take the picture out | 攞走張圖 |
| Find | 搵 |
| Previous match | 上一個 |
| Next match | 下一個 |
| Close find | 閂搵字 |
| Put in its place | 換做 |
| Replace | 取代 |
| Same capitals | 大細楷要一樣 |
| Whole words | 成個字 |
| Page | 頁 |
| Choose this paragraph | 揀呢段 |
| Choose the table | 揀個表 |
| Review | 審閱 |
| Close comments | 閂留言 |
| Mark as done | 當做完 |
| No open comments | 冇未處理嘅留言 |
| Write a comment | 寫留言 |
| Add comment | 加留言 |
| Suggested change | 建議嘅改動 |
| Accept | 接受 |
| Turn down | 拒絕 |
| Drag a heading to move its whole part | 拖個標題就搬晒成段 |
| Done | 搞掂 |

### A sheet on a phone (`PhoneSheet`, 390 by 844)

**Parts**

- Formula bar, grid with held row and column, sheet tabs
- Bar: bold, money, filter, row, chart, Tools

**States**

- Cell chosen
- Filter open
- Chart open

**The engine must offer**

- Scroll in both directions with held parts
- Cells at least 44 high

**Texts**

| English | Cantonese |
| --- | --- |
| Wrap the text | 自動換行 |
| As it is | 照原樣 |
| Number | 數字 |
| Fewer decimals | 少啲小數位 |
| Currency | 貨幣 |
| Colour by value | 照數值上色 |
| Take doubles out | 攞走重複嘅 |
| Allowed values | 准許嘅數值 |
| Split the text into columns | 將文字分做幾欄 |
| Sum | 總和 |
| Average | 平均 |
| Tick box | 剔格 |
| Function | 函數 |
| Hold the top row | 定住最頂一列 |
| Hold the first column | 定住第一欄 |
| Show the formulas | 顯示公式 |
| Chosen cell | 揀咗嘅格仔 |
| What is in the cell | 格仔入面係乜 |
| Row | 列 |
| Choose the chart | 揀個圖表 |
| All sheets | 所有工作表 |
| Cells | 格仔 |
| Data | 資料 |
| Sort by | 排序根據 |
| Order | 次序 |
| Up | 向上 |
| Down | 向下 |
| Cost of at least | 費用最少 |
| Show every row | 顯示所有列 |
| Name of the chart | 圖表個名 |
| Kind | 種類 |
| Bars | 橫條 |
| More kinds: line, area, scatter, share of a whole | 其他種類：折線、面積、散點、佔比 |
| Cells it reads | 讀邊啲格仔 |
| Write the numbers on it | 寫埋數字 |
| Describe the chart for people who cannot see it | 將個圖表寫畀睇唔到嘅人聽 |
| Copy as a picture | 複製做圖 |
| of all costs | 佔總費用 |
| rows shown | 列顯示緊 |

### All sheet tools (`PhoneSheetTools`, 390 by 844)

**Parts**

- Chips: Cells, Numbers, Data, Insert, View, File

**States**

- One task shown

**The engine must offer**

- One tool list for computer and phone

**Texts**

| English | Cantonese |
| --- | --- |
| Wrap the text | 自動換行 |
| As it is | 照原樣 |
| Number | 數字 |
| Fewer decimals | 少啲小數位 |
| Currency | 貨幣 |
| Colour by value | 照數值上色 |
| Take doubles out | 攞走重複嘅 |
| Allowed values | 准許嘅數值 |
| Split the text into columns | 將文字分做幾欄 |
| Sum | 總和 |
| Average | 平均 |
| Tick box | 剔格 |
| Function | 函數 |
| Hold the top row | 定住最頂一列 |
| Hold the first column | 定住第一欄 |
| Show the formulas | 顯示公式 |
| Chosen cell | 揀咗嘅格仔 |
| What is in the cell | 格仔入面係乜 |
| Row | 列 |
| Choose the chart | 揀個圖表 |
| All sheets | 所有工作表 |
| Cells | 格仔 |
| Data | 資料 |
| Sort by | 排序根據 |
| Order | 次序 |
| Up | 向上 |
| Down | 向下 |
| Cost of at least | 費用最少 |
| Show every row | 顯示所有列 |
| Name of the chart | 圖表個名 |
| Kind | 種類 |
| Bars | 橫條 |
| More kinds: line, area, scatter, share of a whole | 其他種類：折線、面積、散點、佔比 |
| Cells it reads | 讀邊啲格仔 |
| Write the numbers on it | 寫埋數字 |
| Describe the chart for people who cannot see it | 將個圖表寫畀睇唔到嘅人聽 |
| Copy as a picture | 複製做圖 |
| of all costs | 佔總費用 |
| rows shown | 列顯示緊 |

### Slides on a phone (`PhoneSlides`, 390 by 844)

**Parts**

- The chosen slide, previous and next, all slides, notes
- Bar: new slide, bold, picture, properties, notes, Tools

**States**

- Properties open
- Notes hidden

**The engine must offer**

- The show on the phone, or the phone as the speaker side for another screen

**Texts**

| English | Cantonese |
| --- | --- |
| Slide | 投影片 |
| Text | 文字 |
| Sound or video | 聲音或者影片 |
| Slide number | 投影片編號 |
| Bring to the front | 放去最前 |
| Send to the back | 放去最後 |
| Keep together | 綁埋一齊 |
| Show the grid | 顯示格線 |
| Theme | 主題 |
| Slide size | 投影片大細 |
| Change to the next slide | 轉去下一張嘅方式 |
| Slide in | 滑入 |
| Fade | 淡入 |
| Movement of the chosen thing | 揀咗嗰樣嘢嘅動作效果 |
| Rise | 升起 |
| Grow | 變大 |
| Notes | 備註 |
| Try the timing | 試吓時間 |
| Export as PDF | 匯出做 PDF |
| Start the show | 開始播放 |
| Choose the title | 揀個標題 |
| Choose the text | 揀啲字 |
| Previous slide | 上一張投影片 |
| Next slide | 下一張投影片 |
| Slides | 簡報 |
| Notes for the speaker | 講者備註 |
| New slide | 新投影片 |
| Properties | 屬性 |
| Arrange | 排位 |
| Design | 設計 |
| Show | 播放 |
| Properties of | 邊樣嘅屬性 |
| Chosen thing | 揀咗嘅嘢 |
| Blue | 藍色 |
| Sand | 沙色 |
| Green | 綠色 |
| White | 白色 |
| Title and three cards | 標題同三張卡 |
| Title and text | 標題同文字 |
| Text beside a picture | 圖片旁邊有字 |
| Picture over the whole slide | 圖片鋪滿投影片 |
| Leave out of the show | 播放嗰陣唔出 |
| Size of the title | 標題大細 |
| Width of the picture | 圖片闊度 |
| Movement | 動作效果 |
| Describe it for people who cannot see it | 寫畀睇唔到嘅人聽 |
| To the front | 放到前面 |

### All slide tools (`PhoneSlidesTools`, 390 by 844)

**Parts**

- Chips: Write, Insert, Arrange, Design, Show, File

**States**

- One task shown

**The engine must offer**

- One tool list for computer and phone

**Texts**

| English | Cantonese |
| --- | --- |
| Slide | 投影片 |
| Text | 文字 |
| Sound or video | 聲音或者影片 |
| Slide number | 投影片編號 |
| Bring to the front | 放去最前 |
| Send to the back | 放去最後 |
| Keep together | 綁埋一齊 |
| Show the grid | 顯示格線 |
| Theme | 主題 |
| Slide size | 投影片大細 |
| Change to the next slide | 轉去下一張嘅方式 |
| Slide in | 滑入 |
| Fade | 淡入 |
| Movement of the chosen thing | 揀咗嗰樣嘢嘅動作效果 |
| Rise | 升起 |
| Grow | 變大 |
| Notes | 備註 |
| Try the timing | 試吓時間 |
| Export as PDF | 匯出做 PDF |
| Start the show | 開始播放 |
| Choose the title | 揀個標題 |
| Choose the text | 揀啲字 |
| Previous slide | 上一張投影片 |
| Next slide | 下一張投影片 |
| Slides | 簡報 |
| Notes for the speaker | 講者備註 |
| New slide | 新投影片 |
| Properties | 屬性 |
| Arrange | 排位 |
| Design | 設計 |
| Show | 播放 |
| Properties of | 邊樣嘅屬性 |
| Chosen thing | 揀咗嘅嘢 |
| Blue | 藍色 |
| Sand | 沙色 |
| Green | 綠色 |
| White | 白色 |
| Title and three cards | 標題同三張卡 |
| Title and text | 標題同文字 |
| Text beside a picture | 圖片旁邊有字 |
| Picture over the whole slide | 圖片鋪滿投影片 |
| Leave out of the show | 播放嗰陣唔出 |
| Size of the title | 標題大細 |
| Width of the picture | 圖片闊度 |
| Movement | 動作效果 |
| Describe it for people who cannot see it | 寫畀睇唔到嘅人聽 |
| To the front | 放到前面 |

## Page: States

### Opening a large file (`StateLarge`, 1200 by 800)

**Parts**

- Progress with share, sheet and size; Stop
- The first rows, grey bars for the rest
- Steps, and two lighter ways to open

**States**

- Opening
- Stopped
- Everything is there

**The engine must offer**

- Read the file in parts and hand over the first rows early
- Real numbers for the progress
- Open one sheet only; open for reading only
- A limit for memory, with a plain message when it is reached

**Texts**

| English | Cantonese |
| --- | --- |
| Opening | 打開緊 |
| Progress | 進度 |
| Stop | 停 |
| Open it again | 再打開 |
| What is happening | 發生緊乜 |
| Fetched from the storage | 由儲存庫攞到 |
| Unlocked on this computer | 喺呢部電腦解鎖 |
| Sheets are being read | 讀緊工作表 |
| Sums are being worked out | 計緊數 |
| You can read the first rows already. Typing starts when everything is there. | 頭嗰幾列已經睇到。全部到齊就打得字。 |
| For a file this large | 咁大嘅檔案 |
| Open only the first sheet | 淨係打開第一張工作表 |
| Open it for reading only | 只供閱讀咁打開 |
| rows | 列 |
| Stopped | 停咗 |
| Everything is there | 全部到齊 |
| Opening a large sheet | 打開緊一個大試算表 |

### Saved and locked (`StateSaved`, 1200 by 800)

**Parts**

- Lock, words for what it means, last save, versions, copies, read back
- Save while I write, Save now

**States**

- Saved and locked
- Saving

**The engine must offer**

- Lock before sending, send, read back, compare, and only then say saved
- The number of copies and versions from the storage

**Texts**

| English | Cantonese |
| --- | --- |
| Save now | 即刻儲存 |
| How it is saved | 點樣儲存 |
| Locked on this computer before it left. The storage keeps only the locked file. | 離開呢部電腦之前已經上鎖。儲存庫只係收住上咗鎖嘅檔案。 |
| Saving | 儲存緊 |
| Locking, sending, then checking what arrived | 上鎖、送出，再檢查收到嘅嘢 |
| Last save | 上次儲存 |
| Versions kept | 留住嘅版本 |
| Copies in the storage | 儲存庫入面嘅副本 |
| Read back and compared | 讀返對過 |
| Yes | 係 |
| Save while I write | 邊寫邊儲存 |

### Not saved while offline (`StateOffline`, 1200 by 800)

**Parts**

- Banner with Try again
- List of changes that wait
- Save a copy, with the warning that it is not locked

**States**

- Offline
- Connected again
- Changed elsewhere meanwhile: both versions, the person chooses (to draw later)

**The engine must offer**

- A locked store on the device for changes that wait
- Send in order; try again every minute and when the network comes back
- Find out that the file changed elsewhere before writing over it

**Texts**

| English | Cantonese |
| --- | --- |
| Not in the storage yet | 未入儲存庫 |
| No connection to the storage | 連唔到儲存庫 |
| Keep writing. Your changes are locked and kept on this computer. | 照寫得。你嘅改動已經上鎖，留喺呢部電腦。 |
| Try again | 再試 |
| Connected again. Everything is in the storage. | 連返線喇。所有嘢都喺儲存庫。 |
| 3 changes were sent, in the order you made them. | 已經照你改嘅次序送出 3 個改動。 |
| Show it offline again | 再睇離線嘅樣 |
| Waiting to be sent | 等緊送出 |
| Nothing is waiting | 冇嘢等緊 |
| It tries again by itself every minute. If the file was changed elsewhere meanwhile, you see both versions and choose. | 每分鐘會自己再試。如果其間第二度改過呢個檔案，你會見到兩個版本，由你揀。 |
| Save a copy on this computer | 喺呢部電腦儲存副本 |
| A copy outside the storage is not locked. | 放喺儲存庫外面嘅副本冇上鎖。 |

### Parts kept as they are (`StateKept`, 1200 by 800)

**Parts**

- Banner with the number of parts
- Each part where it stands in the page, and in a list with what happens to it

**States**

- A part chosen
- A part without a place in the page, such as macros

**The engine must offer**

- Read the whole file, keep every part it does not know, byte for byte, and write it back
- Never run macros
- Ask before saving as a kind of file that cannot hold these parts

**Texts**

| English | Cantonese |
| --- | --- |
| 3 parts of this file cannot be edited here | 呢個檔案有 3 個部分喺度改唔到 |
| They are kept and written back unchanged. Everything else can be edited. | 佢哋會留住，原封不動咁寫返入去。其他嘢都改得。 |
| Cannot be edited here. It stays as it is. | 喺度改唔到，會原封不動。 |
| Parts kept as they are | 原封不動嘅部分 |
| A picture of it is shown. Its shapes and words are kept in the file. | 而家見到嘅係佢嘅圖。入面嘅圖形同文字會留喺檔案度。 |
| They never run here. They are kept in the file and work again in the program that made them. | 佢哋喺度唔會執行。會留喺檔案入面，喺原本嘅程式又用得返。 |
| The chosen date is shown. The list behind it is kept in the file. | 會顯示揀咗嘅日期。後面嘅清單留喺檔案度。 |
| Open in another program | 用第二個程式開 |
| Saving as another kind of file leaves these parts out. You are asked first. | 存做另一種檔案會冇咗呢啲部分。會問過你先。 |

### A damaged file (`StateDamaged`, 1200 by 800)

**Parts**

- What is wrong and that nothing was changed
- Three ways out: open what can be read, last good version, download
- What was found, to copy

**States**

- One way chosen

**The engine must offer**

- Check the file in steps: arrived whole, unlocked, readable
- Read what can be read, and mark what is missing
- Find the newest version that opens whole
- Facts without the content of the file

**Texts**

| English | Cantonese |
| --- | --- |
| Not opened | 未打開 |
| This file is damaged | 呢個檔案損壞咗 |
| A part in the middle of the file is missing. The file in the storage has not been changed. | 檔案中間唔見咗一部分。儲存庫入面嗰個檔案冇改過。 |
| What to do | 可以點做 |
| Open what can be read | 打開讀到嘅部分 |
| 18 of 21 pages are whole. Three pages show a grey block in their place. | 21 頁入面有 18 頁完整。其餘三頁會用灰色格代替。 |
| Go back to the last good version | 返去上一個好嘅版本 |
| From yesterday, 18:05. It was read and is whole. | 尋日 18:05 嘅版本。讀過，係完整嘅。 |
| Download it as it is | 照原樣下載 |
| For another program to try. | 畀第二個程式試吓。 |
| Look at that version | 睇吓嗰個版本 |
| Back to the files | 返去檔案 |
| What was found | 發現咗乜 |
| Arrived whole from the storage | 由儲存庫完整送到 |
| The lock opened | 鎖打開咗 |
| A part ends too early | 有一部分太早完咗 |
| Pictures | 所有圖片 |
| It was already damaged when it was put into the storage. | 放入儲存庫嗰陣已經損壞。 |
| Copy these facts | 複製呢啲資料 |
