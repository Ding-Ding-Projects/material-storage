# Roadmap

A tick means it is on `main` and passed its checks. Anything not tried for real says so.

## Core
- [x] Vault format, written down, with an example that a second program reads
- [x] Locking, folders, versions, bin, merging of changes from several devices
- [x] Several storage places, copies made again when one is lost, tested with places in memory

## Accounts
- [x] A host people run themselves: accounts, invitations, room for each person, locked files; tested over real connections on one computer
- [ ] An app for Windows that sets up such a host by itself ([the plan](docs/HOST-SETUP.md)): on this computer, on one reached over SSH, or from a list of both. It checks Docker, asks for a port and where to keep things, starts it, waits until it answers, shows the address to open and a code for the camera of a phone, and later updates, backs up, moves and removes it. Also `host.bat` for the same from a command window
- [x] Firebase, with its rules, tested on Firebase's own emulator
- [x] The whole app on that emulator: a new account, a second clean device with only the email and the password, the files back, and two accounts with the same password that cannot open each other's record or files (`firebase/app.test.mjs`)
- [x] Firebase, for real ([the steps](docs/SHARED-HOST.md)): one throwaway account from two clean devices, the rules, and deleting it again, with the storage engine
- [x] The sign-in forms of the released app at the real Firebase, on Windows and Linux: new account, restart, second clean device, wrong password, no connection, new password, signing out, and deleting it again (`scripts/firebase-forms.mjs`). The mail for a forgotten password needs a real mailbox and was not tried
- [ ] Google sign-in, with the key in the person's own Drive ([the plan](docs/GOOGLE-SIGN-IN.md)). The engine and the screens for Windows and Linux are built and tried against stand-ins of Google, Drive and Firebase. The client from Google ([the steps](docs/GOOGLE-SIGN-IN.md#what-the-owner-sets-up-once)), phones and a real try are missing
- [x] As many drives as you want in one account ([how](docs/DRIVES.md)), each with its own storage places, files, key and drive letter, so that none sees another's
- [ ] Every drive in the Windows Explorer drive, not only the first one
- [ ] "Delete my account" inside the app. The App Store asks for it
- [ ] The iPhone app in the App Store: signing and sending from GitHub Actions, and Sign in with Apple beside Google, once there is an Apple Developer membership
- [x] Recovery key, at both kinds of host
- [x] Recovery key, from a storage place when the account host is gone: from a folder and from the stand-in for GitHub; Docker Hub goes the same way and Radicle, which holds starred files only, is not offered
- [x] Adding a phone by a code for its camera, at a host of your own

## Storage places
- [x] GitHub, against a stand-in: sign-in with a code, parts in releases, broken uploads, pauses
- [x] Docker Hub, against the registry program it is made from
- [x] Radicle, from the Linux app: starred files, between two real nodes on one computer; read by other devices over a stand-in for its web servers
- [x] GitHub for real, from the storage engine: files sent, then opened on a second device with only GitHub and the recovery key. Requests went through the `gh` command to a private test repository, so signing in from the app and links anyone can open were not part of it
- [x] A repository of one's own choice at GitHub and Docker Hub, made when it is missing. One with other work in it is left alone
- [x] More than one repository at Docker Hub: before one has 1000 tags the next makes itself, and all stay one storage place. Tried with both engines on one stand-in for Docker Hub, and with the engine of release 0.1.153 beside it. Not with a real account
- [x] Quay.io, an extra copy at Hugging Face, and a small restaurant in every image
- [ ] An extra copy at Telegram: built, waits for the registration
- [ ] One line on every page with files that says what is being sent, what waits or that all is safe at named places, with every file behind it. Built and tested with a folder and with places in memory; not tried on a phone or with a screen reader yet
- [ ] Sending that goes on when the iPhone app is left, and a screen that stays on while it sends
- [x] Docker Hub with Docker's own sign-in page instead of a token, on Windows and Linux. Docker's real program gave its code and page here; the yes was only tried with a stand-in. Not in the Windows drive app yet
- [ ] Radicle from Windows, through a node that runs elsewhere, such as a Material Radicle host
- [ ] GitHub for real from the screens of the app, Docker Hub and Radicle for real

## Apps
- [x] The part behind the screens: files in and out, work that can be paused, places, shared links
- [x] Sharing of several files and folders, of any size: a page with a menu, a bag and an order, saving piece by piece, a container of its own for each share here or over SSH, an end after 6 hours, and Grandma at the door. `npm run shops` opens three made-up shops to try it ([how](share/shops/README.md))
- [x] Links that last: one public page in the person's own GitHub repository with a name for each link, a guided sign-in through GitHub's own program, and a watcher that may follow a new address while the app is closed. Tried in Chrome's, Firefox's and Safari's engines, and the watcher in Docker here and over SSH
- [x] Orders that are packed ahead, as a zip, as a Windows disk (VHDX) and as single files. In Docker, here or over SSH, everything is packed and locked before the link opens and stays until the share ends, so the computer that shared may be off when it runs on another one. All ways use the same locked parts. The computer that runs the share never gets the key, so the visitor's browser unlocks while it saves. Windows itself opened such a disk in GitHub Actions, and a share of 5.5 GB was taken as one
- [x] A manager for Proxmox VE and an SSH client, on every version of the app ([what is in it](docs/PROXMOX.md)). Tried against a pretend Proxmox server and a real OpenSSH server
- [x] Export as it is, Zip, 7z, Tar with gzip, xz, bzip2, Zstandard, Brotli or LZ4, and Gzip
- [x] Linux: explorer and drive, tried for real as a packaged app
- [x] Windows: explorer, tried by GitHub's Windows machine before each release (the unpacked app: account, files in, export, restart)
- [x] Windows: the published installer, its Start menu entry, the command, an older version updating itself, the portable `.exe`, the one-command setup and removing it all, on a fresh Windows Server after each release (`setup-check.yml`)
- [x] Windows 11 on a person's own computer: the app with its drive letter, its Setup, and 0.1.26 updating itself to 0.1.72 with its files kept
- [x] Material Storage Drive on a person's own Windows 11: set up, used with made-up files and removed again
- [x] One release that holds every app: Windows, Linux, the drive, Android, iPhone and the web, with one number and from one commit (first one: 0.1.132, 2027-01-01; all 16 files there and equal to their published sums)
- [ ] A rich preview on double click for every format that can have one: sheets, slides, archives, fonts, camera raw, HEIC, TIFF, and a look at the first bytes of anything else
- [ ] "Download as…": convert a file first, then save it
- [x] Material Docs, documents (docx, odt, rtf): open and edit inside the app, looks of letters, headings, lists, alignment, links, pictures, tables with rows and columns, page breaks, find and replace (plain or regular expression, stopped when too slow), count words, zoom, print, versions, a locked safe copy of unsaved work, a phone layout
- [ ] Material Docs, documents: comments and suggestions, spelling, read aloud, compare; page set-up (paper, margins, columns, page numbers, line spacing); headers and footers, contents, footnotes, equations, symbols, shapes, charts; merging, colouring and sorting cells; cropping and sizing pictures; naming versions and showing what changed; copying pictures, tables and looks from one document into another or from other programs (inside one document they move whole)
- [x] Material Docs, documents: a click on the white margin or under the last line puts the caret in the nearest line; the Write, Insert and View buttons move to a row of their own before they would cover the save text, in any width and with both languages
- [x] Material Docs, sheets (xlsx, ods, csv): open and edit inside the app, formulas with the line above the sheet, choosing by mouse, finger and keyboard, copy and paste with other programs, fill, rows and columns, held rows, looks and number formats, joined cells, sheet tabs, sort and filter, find and replace, facts below the sheet, print, versions, a locked safe copy that holds the cell still being typed, a phone layout; tried with 100,000 rows
- [x] Material Docs, sheets: charts are made, changed and moved in xlsx files; in ods files they are shown and kept but not changed, and the app says so
- [ ] Material Docs, sheets: new and changed charts in ods files; filters saved in ods files (the hidden rows are, and the app says so); font and size of letters in cells; colours that follow the value; lists of allowed values; taking out doubles; splitting text into columns; filters such as "at least"; choosing several separate ranges; pointing at another sheet while writing a formula; adding comments, pictures, links and tick boxes
- [ ] Material Docs, sheets: written files opened in other office programs, and the editor used with a real screen reader and on a real phone
- [x] Material Docs, slides (pptx, odp): open and edit inside the app, a list of slides to add, copy, remove, hide and reorder, moving, sizing and turning by mouse, finger and keyboard with guides, text with looks and lists, text boxes, shapes, pictures, tables, order, alignment, groups, backgrounds, slide size, notes, find and replace, print, versions and a locked safe copy of unsaved work, a phone layout, and a show with notes, the next slide, a clock, a light dot, a pen and a black screen
- [ ] Material Docs, slides: changing the layout of a slide that is there, links, cropping, charts, sound and video, comments, slide numbers, locking a thing in place, setting and playing transitions and animations, rows that grow with their words, writing inside a group, copying slides between presentations
- [ ] Material Docs, slides: the whole screen and the window for the audience tried in the desktop app on a real second screen, and our files opened in PowerPoint and LibreOffice
- [ ] Material Storage Drive: its entries in the first right-click menu for a person who is no administrator (they are under Show more options now)
- [x] Windows: the tiny online installer: no internet, cancelling, one press to install, and the app starts
- [x] Linux: the published `.deb` through the one-command setup, used with the drive, on a fresh Ubuntu
- [x] Windows: the drive letter, tried on a real Windows 11 by GitHub Actions (from the source, on ARM: it reads and writes)
- [x] Web version as a container, with accounts, files and a way through to GitHub and Docker Hub (that way only against stand-ins)
- [x] Android, with sharing: tried on a pretend phone before each release (account, files in, a restart, a shared text, the sheet for sending on). The trial key lives in a cache of GitHub Actions; if it is ever lost, the next version does not install over the old one, so a key of the owner is better
- [x] iPhone, with sharing: tried on a pretend iPhone before each release (account, files in, a restart, the sheet for sending on). The file is not signed, so an iPhone installs it only after someone signs it with their own Apple account. The try does what a signing tool such as AltStore does: it gives the app a name of its own, signs it, and later puts a newly signed copy over it; the account and the files are still there
- [ ] iPhone and Android: open with a face, a finger or the code of the phone. It is built, with tests of the engine and of every screen. Before a release, the pretend phones turn it on and open with it, which only warns when it fails. Left: a real iPhone and a real Android, see below
- [ ] iPhone in TestFlight ([the steps](docs/TESTFLIGHT.md)): the newest release is put together for Apple by GitHub, unsigned, and that part works. Signed with the key of the owner and sent on 2026-12-31 (0.1.113). Apple took the upload; the app has not been opened on a real iPhone from there yet
- [x] Android: files go on being added while another app is open, and with the screen off in the deepest sleep. Tried on a pretend phone: 3,351 made-up files went in while the app was away
- [ ] iPhone: the same, through the longer time that iOS 26 gives to work a person began, and half a minute before that. A pretend iPhone does not offer the longer time, so only a real one can show it
- [ ] Before April 2027: build the iPhone app with Xcode 27 (iOS 27 SDK). Apple accepted 0.1.113, built with the iOS 26.5 SDK, and says uploads need the newer one from April 2027 (ITMS-90725). Both `testflight.yml` and `phone-release.yml` use `macos-latest`, so check which Xcode that machine has and choose 27 by name if it is not the default.
- [ ] iPhone: a place of its own in the Files app ([the plan](docs/FILES-APP-PLAN.md)), in the version for the paid account. First looking, opening and downloading, then saving back, then an entry for each drive. The unsigned file for free accounts stays without it. Built so far: the reader, the second Xcode project and a trial with made-up files that is sent only on request. Next: the owner tells Apple about the group, then the trial on a real iPhone
- [ ] iPhone and Android: offer Face ID or the fingerprint when an account is made, and ask for it only after signing out, never when the app starts, is renewed or comes back. Signing out keeps the account on the phone, locked behind it, or forgets the phone. Has a switch in Settings (built and tried on pretend phones, not yet on a real one)
- [ ] Show at any time, and for each file, what is still being sent and what is safely at the storage places
- [ ] On a phone: a tap on the search field opens the search, and a picture can be enlarged with two fingers, moved, and left again with the button at the top
- [x] More info in the first level of the menu of a file: its size and facts, where its copies are, and whether the app may be deleted from this phone without losing anything. Yes only when every file, the index and a copy of the account record are somewhere else, and the person can get in again (account on a host, or the recovery key kept)
- [x] A dot on every file and folder, in the same colours as its details: uploaded, not yet, in progress, or trouble. With a shape for each, so colour is never the only sign; the one in progress has a circle that fills in real time with what the place has really accepted; a folder shows the worst state inside it
- [ ] The app on a phone, arranged for a thumb from the first screen on: every feature keeps a home, more places to search, and more things done to many files at once. Designed on a canvas first, then built
- [x] Pages looked at in four widths, in English, Cantonese and the plain look, for anything cut off or lying over something else (`scripts/layout-check.mjs`)
- [x] Nobody who listens on the network can read files, names, passwords, keys or sign-ins: an upload and a download with made-up files are recorded and searched at every change, with and without a VPN (`scripts/sniff`). An own host outside the home network needs https
- [x] Uploads and downloads through a VPN's own connection file (WireGuard and OpenVPN) on Windows and Linux, without an administrator: tried through made-up servers, also after a drop, when transfers wait and nothing goes out beside it
- [x] Downloads from the browser straight into the locked files, with an extension: tried with a real Chromium on Linux
- [x] Models on this computer through Ollama: fetched, started and asked on Windows and Linux
- [x] Every design compared with the screen that follows it
- [x] Releases for Windows and Linux built by GitHub Actions

## Not tried for real yet

For whoever goes on from here, on a computer of their own. Each of these has only its tests or a stand-in behind it.

**On Windows**
- Files over 50 MB on the drive letter, sleep and waking up, and what programs such as Office do with it
- Biometric or PIN unlock: there is none on Windows, only the password
- Virtual machines, and the parts of the other tools that need an account or a licence; [docs/FEATURES.md](docs/FEATURES.md) names each
- The browser extension with Chrome or Edge on Windows: the link that opens the app is set by the installer, and only its tests ran

**On phones**
- Opening with a real face or finger: the key in the Secure Enclave and in the Android keystore, a copy signed with a free Apple account, the same app after a new signature, Android phones with their own face unlock, and the cover in the list of open apps

**Everywhere**
- The private vault with a real face or finger: only pretend phones so far. On the Android one a newly added finger ended the key, as it should. The pretend iPhone cannot add a real new face, so there it is not proven
- A real VPN such as NordVPN: only made-up servers so far. It takes the connection file and, for OpenVPN, the user name and password for manual setup
- A model with a graphics card: GitHub's machines have none, so speed there is only estimated
- GitHub, with a real account: the code sign-in needs a registered app (its client ID goes into the repository variable `OAUTH_CLIENT_ID`), a token works without it
- Docker Hub, Quay.io and Hugging Face, with a real account. Docker Hub was tried against the registry program, Quay.io against Quay's own program, Hugging Face against a stand-in
- Telegram: everything against a stand-in. It needs this app registered first, see [docs/TELEGRAM.md](docs/TELEGRAM.md). Until then the app shows it as not ready
- Radicle's public servers, and reading from them over the web
- The shared account host from the forms of a released app, and its mail for a forgotten password
- Shared links from a storage place: the page that opens them in a browser is online, but no link from a real place has been opened there yet
- Sharing straight from a computer: tried with this computer's own address in place of the tunnel, from the app, from Docker, and from Docker over SSH. No real Cloudflare tunnel has been opened yet, because its terms are for the person who shares to accept. Open: the speed through a real tunnel, and whether a very large download survives one
- Links that last, with a real GitHub account: tried against a stand-in, because the repository and the sign-in are the person's own. A new address showed after 16 to 31 seconds at the real GitHub
- Sharing large files that already lie at GitHub or Docker Hub without a second copy, from a container: tried against stand-ins, not with the real places
- Saving very large shares in Safari on a real iPhone. A zip of 5.8 GB came out whole in the engines of Chrome, Firefox and Safari on computers (`share/test/large.mjs`)
- Very large collections: the largest try had some 30 MB
- A real Proxmox VE server. The jobs for ZFS, LVM, BTRFS and disks ran on disks made of files
- The phone apps on a real phone, and an iPhone renewing its signature there. Deleting the app deletes what is only on that phone, as with every app

Uploading to a real public place, creating accounts and accepting terms are decisions of the owner of the account.
[docs/FEATURES.md](docs/FEATURES.md) lists what is missing among the features that all of our apps share.

## Windows drive connections
- [x] Verify Quay.io archive interoperability and private Hugging Face transfers with local services.
- [ ] Confirm the release installer and live connections with dedicated accounts. See [#1](https://github.com/Ding-Ding-Projects/material-storage/issues/1).

## Telegram bot
- [x] Test private pairing, encrypted index reopening, chunked reads, tamper rejection and extra-copy handling against a local Bot API.
- [ ] Verify the released drive with a dedicated bot and a live restore. See [#3](https://github.com/Ding-Ding-Projects/material-storage/issues/3).

## Bulk uploads and tag counts
- [x] Exercise a bulk scan through publication and reopen the imported folder. Verify tray states with a simulated bridge.
- [x] Test bounded consolidation, interrupted uploads, missing copies and recovery before and after simulated expiry.
- [ ] Check the installed tray on a real large import and confirm tag retirement after 14 days. See [#4](https://github.com/Ding-Ding-Projects/material-storage/issues/4).

## Windows drive startup

- [ ] Verify recovery after a stalled account or drive status read in the installed native client. The simulated bridge tests pass. The original stall still needs a native reproduction.

## Sheets data tools

- [ ] Verify duplicate removal, split text and numeric filter selection in packaged clients. Local editing tests pass, including undo and XLSX and ODS literal text round trips. Numeric filters select the current value set and must be reapplied after changes.

## iPhone startup recovery

- [ ] Verify a cold start on a physical iPhone with a delayed Live Activities response. The startup views, optional capability timeouts and independent jobs list passed the local tests. Confirm signed TestFlight delivery separately.

## Editor and release checks

- [ ] Verify version names in the packaged desktop and phone editors, including restart, clearing and older files. The JavaScript storage and editor tests passed. The native test is part of the drive workflow.
- [ ] Check local read-aloud voices, spelling suggestions, paragraph comparisons, cell fonts, slide layouts and PowerPoint picture cropping on installed clients. Preserve the full original editor backlog above.

## Phone recovery evidence

- [x] Test startup with Live Activities unavailable, recovery controls for a silent storage read, relaunch with the service restored, file picker dismissal and lock screen in the iOS simulator. [Run 53273925234](https://github.com/Ding-Ding-Projects/material-storage/actions/runs/53273925234) includes the original screenshots.
- [x] Verify the signed TestFlight upload of build 235.18 from release 0.1.235. Apple processing, installation, and physical-device checks remain separate.
