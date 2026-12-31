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
(Also done: 0.1.26 was installed with its Setup on this computer and passed scripts/start-check.mjs --drive.
 The storage engine ran against the real GitHub, through the gh command and a private test repository:
 11 MB sent, opened on a second device with the recovery key, and came back the same.)
(Also done on 31 December: the installed 0.1.26 updated itself to 0.1.30 on this computer. It opened by itself
 afterwards, and an account with a text file and a 5 MB file was still there and the same.)
1. Try the portable app.
2. Press "Raise it" on the drive page (Windows asks the owner for permission), then open a file over 50 MB there.
   Without it: 45 MB read and written the same, a 60 MB write went in whole, opening 60 MB was refused by Windows.

Sharing through a container and a tunnel is being built by another session, in core/src/share.js, core/src/storage.js,
share/ and design/. What the owner asked for and the code does not do yet, as of 72e4066: a share ends after 6 hours
unless it is made longer (shareLive in core/src/storage.js still says 24).
The three test pages have no computer yet. On this one Docker Desktop is open but its engine does not answer, and
cloudflared is not on PATH.

Not tried on this computer: the portable app, connecting GitHub from the app's own form, Docker Hub and
Firebase for real, and "Raise it" for large files on the drive.
Connecting real accounts needs the owner to sign in.
```
