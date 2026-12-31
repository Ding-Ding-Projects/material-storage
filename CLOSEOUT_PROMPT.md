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
1. Try the published installer, the portable app and updating.
2. Copy files over 50 MB on the drive, and press "Raise it" (Windows asks the owner for permission).
3. Translate the texts of the built-in extensions and the titles of the help articles into Cantonese.

Not tried on this computer: the published installer and portable app, updating, GitHub, Docker Hub and
Firebase for real, "Raise it" for large files on the drive, and files over 50 MB there.
Connecting real accounts needs the owner to sign in.
```
