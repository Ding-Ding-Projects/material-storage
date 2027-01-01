The provider change landed in 06577e2. A separate Windows test used a Unix search path from Node and missed its test doubles. The follow-up selects Git Bash and sets the search path inside the shell. All 17 shell tests passed locally. Follow the latest combined release and Checks on main. The local standalone provider tests passed, but a separate experimental Windows test process stopped during synthetic account creation. Check the drive job before drawing conclusions about the request-level test.
# Windows provider follow-up

Continue from [issue 1](https://github.com/Ding-Ding-Projects/material-storage/issues/1) and [the handoff](HANDOFF.md). Check the combined release for the revision adding both Windows connection handlers. Local provider tests passed. Real account connections and the installed upgrade are still unverified. Preserve active transfers and other work in progress.
# Where to go on

Written on 30 December 2026, after running the app on a real Windows 11 computer. This is a stopping point, not the end of the work.

```text
Continue Material Storage (https://github.com/Ding-Ding-Projects/material-storage) on Windows.
Goal: make the desktop app fully work on a real computer, fix every bug found, push to main often.
Read ROADMAP.md, docs/PLAN.md and docs/VAULT-FORMAT.md first. Two other sessions also push to main
(phones, Radicle and releases; the landing page in site/), so pull before each push. Never force-push.

Done and pushed:
- cb00c36: turning the drive on froze it, because the helper process looked at its own drive letter.
  The packaged app now passes: node scripts/start-check.mjs "desktop/release/win-unpacked/Material Storage.exe" --drive
- 0a7c1a2: buttons inside a form also sent the form. "Make one for me" made the account at once.
  Fixed in ui/src/c.ts, with ui/test/form-buttons.test.ts, and pressed through in the packaged app.
- The same commit makes ui/test/web-people.test.ts wait for its server before it removes its folder.
  That file passed three times by itself. The whole ui suite was not run again after this change; before
  it, all 407 tests passed and only that folder removal failed.
- All 31 pages opened in the packaged app without a console error. Only a few pictures were looked at.

Next, in this order:
(Done since, by another session: opening from a storage place when the account host is gone, with
'fromPlace' in core/src/storage.js and "I forgot it" > "The host is gone?"; the message that covered
the buttons of the setup; "1 items".)
(Also done: opening from a folder with the recovery key, tried in the packaged app with two fresh
profiles. The folder went in through the same call as the form, because the folder window of Windows
cannot be pressed by a script. GitHub and Docker Hub were tried against stand-ins only.)
(Also done: the pictures of all 31 pages were looked at in Cantonese, the plain look and a 420 px window.
 What was wrong is fixed. The changed pages were looked at again, the others were not.)
(Also done: a setting changed within 2.5 seconds of closing the app was lost. ui/src/files/state.ts now keeps
 it, and the packaged app was closed and started again to see it.)
(Also done: 0.1.26 passed scripts/start-check.mjs --drive on this computer.
 The storage engine ran against the real GitHub, through the gh command and a private test repository:
 11 MB sent, opened on a second device with the recovery key, and came back the same.)
(Also done on 31 December: 0.1.26 was installed with its Setup, updated itself to 0.1.72 and opened by itself. An
 account with a text file and a 5 MB file was still there and the same. An earlier note said 0.1.30: that copy had
 gone into the private folder of the program that started it, which Windows itself does not see. Programs started
 from a packaged app write AppData there, so install from an ordinary terminal and look from one too.)
(Material Storage Drive 0.1.2 was tried on this computer on 31 December, Windows 11 build 26300, made-up files and a
 folder as the storage place. Good: setup without an administrator, the folder in the side bar, online only and
 down on opening, keep and free up space, changes, a new name, deleting, the earlier version, upload later, a part of
 one file, one limit for all (6.3 of 8 MB went up, the rest waited), pausing and waiting for several at once, the
 small window, the command, uninstalling and the portable program. To fix:
 - The menu went to the older one, so it is under "Show more options". menu.txt says: "Windows cannot install package
   MaterialStorage.Drive because an unsigned package cannot include Executable activations" (0x80073D2B). The build
   machine passes, most likely because it runs as an administrator. Setup says "Upload choices in the first
   right-click menu" and neither it nor the drive tells that it came out otherwise.
 - With both languages on and a window 1180 wide, the line at the bottom runs off the right edge on every page.
 - "Free up space" right after an upload did nothing the first time and answered that the file was left. Half a second
   later it worked.
 Not seen: the open right-click menu itself, because Windows did not let the new window come to the front.)
1. Try the portable app.
2. Press "Raise it" on the drive page (Windows asks the owner for permission), then open a file over 50 MB there.
   Without it: 45 MB read and written the same, a 60 MB write went in whole, opening 60 MB was refused by Windows.

Sharing through a container and a tunnel is on main, with a 6 hour end (share/, core/src/share.js). The three made-up
shops (npm run shops, share/shops/README.md) were opened on a real Docker host over SSH on 31 December, through the
free tunnel. Menu, order, check and zip worked in a real browser at 1360, 390 and 320 wide; 24 of 24 names in the
family zip were read by two programs. The first one took about a minute to open and the large one about four. All three
together used about 104 MB of memory. A 1.5 GB order came down at about 2.7 MB a second.

Not tried on this computer: the portable app, connecting GitHub from the app's own form, Docker Hub,
and "Raise it" for large files on the drive.
Firebase is set up (both repository variables, the rules, Email/Password). On 31 December the storage engine used it for
real: signing up, a second clean device, the file back, strangers and skipped steps refused, the account deleted again.
Not tried yet: the same from the forms of a released app, and the mail for a forgotten password.
The two variables belong together: with only one of them the release builds stop.
Connecting real accounts needs the owner to sign in.
```
