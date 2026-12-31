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
1. Opening a vault from a storage place when the account host is gone. docs/PLAN.md and the recovery key
   file promise it, and every place stores a copy (publicCopy in core/src/record.js), but only tests call
   readRecord. No code for it is written. An idea: a new operation in core/src/storage.js that reads the
   record from a place, opens it with openWithRecovery, and makes an account with the same vault and keys
   through moveAccount, which also gives a new recovery key. The copy holds no sign-ins, and a folder
   place belongs to the device that added it, so the chosen place has to be added again for this device.
   Then a way in on the "I forgot it" form (ui/src/files/auth.ts), and tests with a folder place.
2. On first start the message "3 files are in your storage" covers the Skip setup and Next buttons.
3. The details panel says "1 items".
4. Look at the pictures of every page, also in Cantonese, the plain look and narrow windows.

Not tried on this computer: the published installer and portable app, updating, GitHub, Docker Hub and
Firebase for real, "Raise it" for large files on the drive, and files over 50 MB there.
Connecting real accounts needs the owner to sign in.
```
