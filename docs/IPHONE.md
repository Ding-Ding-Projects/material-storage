# The app on an iPhone

On an iPhone, Swift draws what a finger touches most, and the pages of the app do the rest inside that frame.
`phone/ios/Look` is the Swift part. It knows nothing of files or keys: `ui/src/ios` tells it what to show, as text, and hears
what was pressed. Locking, storage and every rule stay in one place, the same as on a computer.

The look is **switched off** until all of it was tried. `-newLook YES` at the start turns it on for a try
(`LookPlugin.on`). iPad, Android and computers keep theirs.

## What Swift draws, and what stays a page

| Swift | Page |
| --- | --- |
| The bar at the foot, the title, the way back with a swipe from the edge | Tools, VPN, storage places, accounts, documents |
| Home, My files, folders, Photos, Recent, Starred, Bin, Search, More, the first page of the settings | Each part of the settings, the whole colour picker |
| Menus, the sheets for adding, for a file, for the person, for colours and for the lock screen | Dialogs with fields, drawn as sheets that are pulled down to close |
| Pictures, with zoom and the swipe to the next one | Video, sound, PDF, text and office files |

## With a finger

| What | How | Without a swipe |
| --- | --- | --- |
| Back | Swipe from the left edge | The arrow in the title |
| Star | Swipe a file from the left | Three dots, Star |
| Share, move, bin | Swipe a file from the right; a full swipe puts it into the bin, and **Undo** brings it back | Three dots |
| Menu with a preview | Hold a file | Three dots |
| Pick several | Hold and move on, or **Select** and drag over the circles | **Select**, then tap; **All** |
| Look for changes | Pull the list down | The person, Look for changes now |
| Close a sheet or a picture | Pull it down | Close, or tap beside it |
| To the top, or to the first page of a tab | Tap the tab again | |

A swipe never deletes for good. Every menu, list and sheet has a search bar with patterns, and the keyboard comes only when
the bar is tapped.

## Where everything is

`ui/test/iphone-complete.test.ts` fails when a page, a part of the settings or an action of a file is missing here.

| Before | On the iPhone now |
| --- | --- |
| Tabs on top, tab menu, saved layouts, find a tab | More, Open pages |
| Bar at the foot: Home, My files, Photos, Shared, More | The same five, with **New** above the bar |
| Side list and catalogue | More, in groups, with a search over every page |
| Command palette | The button beside every search bar; More, Open pages |
| New menu, adding files, photos, a camera picture, folders, text files, documents | **New** |
| Card of the storage places, work going on | Top of Home; ring around the person; lock screen |
| Three large cards on Home | Below the newest files |
| Type, changed, place and sort | One row of chips that scrolls; each opens a list with search |
| List or grid | Button in the title |
| Menu of a file: open, share, send, download, download as, export, rename, move, copy, cut, star, colour, tags, keep here, copy the name, details, bin | Three dots, or holding. The same list is used everywhere |
| Menu of a folder and of empty ground, paste | Dots in the title; **New** |
| Several files: share, move, star, download, bin, and the rest | Bar at the foot while picking, and **More** |
| Bin: put back, delete for good, empty | Bin, with the same swipes; deleting for good asks first |
| Photos by month, pick a month | Photos; **Select all** beside a month |
| Notices, account, help, accessibility | Bell and person in the title; More |
| Settings, search in them, motion, reset one or all | Settings |
| Colours, rainbow, glass, plain look, each part's own look | Settings, Colours; More, Colours |
| Drives: change, add, all of them | Person in the title, Drives; More, Drives |
| Private vault | More, when it is named; holding the title for three seconds when it is hidden |
| Tools, among them the Proxmox manager | More, Tools |
