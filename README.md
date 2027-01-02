# Material Storage

Your own files, locked with your password on your own device, then kept at places that cost nothing within
their own limits: GitHub, Docker Hub, Quay.io, Hugging Face, Radicle, or a machine of yours.

> **Early.** Every app can be [downloaded](https://github.com/Ding-Ding-Projects/material-storage/releases/latest) from one release.
> The web version [runs in Docker](docs/OWN-HOST.md). The phone apps are there too, tried on pretend phones only; the one for iPhone still has to be signed with an Apple account. [ROADMAP.md](ROADMAP.md) says what is done and what was
> tested for real. Keep another copy of what matters to you while this is young.

<p align="center"><img src="docs/pictures/walkthrough.webp" width="820" alt="A recording of the app: an account is made, a folder opens with two presses, a picture is looked at, and a file is found again"></p>
<p align="center"><sub>Recorded from the running app itself by <a href="scripts/record.mjs">scripts/record.mjs</a>, with made-up files in a throwaway account.</sub></p>
<p align="center"><img src="docs/pictures/files.webp" width="820" alt="The files page: folders and files as cards, with a search bar, filters and a details panel"></p>
<p align="center"><img src="docs/pictures/phone-files.webp" width="240" alt="The same files at the width of a phone"> <img src="docs/pictures/phone-dark.webp" width="240" alt="The home page of a phone in the dark theme"></p>

More pictures: [home](docs/pictures/home.webp), [storage places](docs/pictures/places.webp), [drives](docs/pictures/drives.webp), [photos](docs/pictures/photos.webp), [dark](docs/pictures/files-dark.webp), [Cantonese](docs/pictures/files-cantonese.webp), [the plain look](docs/pictures/files-plain.webp).

## Get it

Windows, in PowerShell:

```
irm https://raw.githubusercontent.com/Ding-Ding-Projects/material-storage/main/setup.ps1 | iex
```

Linux:

```
curl -fsSL https://raw.githubusercontent.com/Ding-Ding-Projects/material-storage/main/setup.sh | bash
```

It asks for the language and the look, then installs the newest release after checking it. The installers and
portable versions are in the [newest release](https://github.com/Ding-Ding-Projects/material-storage/releases/latest).
Nothing is signed yet, so Windows may show a warning.

One release holds every app, with one version number and made from one commit: the app for Windows and for
Linux, the drive for Windows, the Android and iPhone apps, and the matching container of the web version
(`ghcr.io/ding-ding-projects/material-storage`). The app's files begin with `Material-Storage-` and the
version, the drive's with `Material-Storage-Drive-`. `SHA256SUMS.txt` names every file of the release. A
release is made only when every app was built and passed its tries, and is out about 35 minutes after a
change. Releases from before this held one system each.

## What it does

- **Feels like a drive in the cloud:** folders, search, previews, versions, a bin and stars.
- **Locks first:** names, sizes and contents are locked before anything is sent. Nobody else has the key.
- **Has a private vault:** a second lock for a few files, with its own PIN or password, and a face or finger on a phone. It can
  hide itself. [What it hides, and what not](docs/PRIVATE-VAULT.md)
- **One name and one password:** they bring your files, places and settings back on any device.
- **Is a real drive:** a drive letter on Windows, a folder on Linux.
- **Exports:** zip, 7z, tar and more. Zip and 7z can have a password.
- **Shares files and folders** with a link that carries its own key: small ones from a free storage place, any size straight from a computer. Whoever gets the link picks from a menu, orders, and saves files or a zip, without an account.
- **Goes through your VPN** when you want: add its WireGuard or OpenVPN file, and only this app's uploads and downloads use it. They wait when it drops.
- **Takes downloads from your browser** straight into the locked files, after it asked you.
- **Manages Proxmox servers and talks SSH:** machines, backups, networks, terminals, files and keys, with buttons
  for what otherwise needs a command. [Everything in it](docs/PROXMOX.md).
- **Runs language models on your computer** through Ollama, with chats that stay locked there.

## Good to know

- **Free has limits.** You use your own accounts. Each place can slow down heavy use, change its rules or close
  an account. [The plan](docs/PLAN.md) lists the limits we found. Two copies of every file are the default.
- **A forgotten password** can only be fixed with the recovery key you get at the start. Nobody can reset it.
- **Public places may keep a copy for ever.** Those copies are under a random key, not under your password, so
  nobody can guess at your password with them.

## Questions

<!-- faq:start -->
<details><summary>How do I start?</summary>

Type an email and a password, or let the app make one. Keep the recovery key it shows. Then drop files on the window. That is all: they are locked on this device at once. Connect a free storage place whenever you like.

</details>

<details><summary>Is it really free?</summary>

The app costs nothing, and it uses your own free accounts. Those have limits of their own. GitHub sets no limit on the total size but may slow down or stop heavy use. Docker Hub allows 200 downloads in 6 hours and can slow down or charge very heavy use. Radicle takes a few starred files, sent from the Linux app. The places can change their rules, so keep two copies.

</details>

<details><summary>Can GitHub or Docker Hub see my files?</summary>

No. Before anything leaves this device it is squeezed, locked and cut into blocks with random names. They see how many blocks there are, their rounded sizes and when they came. They do not see names, folders, real sizes or contents.

</details>

<details><summary>What if I forget my password?</summary>

Use the recovery key you kept when you made the account. Press "I forgot it" on the sign-in screen and choose a new password. Without the password and without the key nobody can open the files, and that includes the people who made this app.

</details>

<details><summary>Can I delete the app from my phone?</summary>

Ask the app: press "Can I delete the app from this phone?" on the page Storage places or in the settings. It says Yes only when everything is at a place outside the phone and you can get in again, with your account or with the recovery key. Otherwise it says what is missing. "Make room" is something else and always fine: it only takes contents off the phone that are safe elsewhere.

</details>

<details><summary>What if the account host disappears?</summary>

Every storage place also holds a locked copy of what is needed to begin again. It opens with your recovery key only. On the sign-in screen press "I forgot it", then "The host is gone?", and choose GitHub, Docker Hub or a folder. The account then lives on that device, and you can move it to another host later. Radicle holds starred files only, so begin from another place. With more places than copies, connect the others again too, because each file is only at some of them.

</details>

<details><summary>Can I run everything myself?</summary>

Yes. The web version runs in Docker on any computer. It keeps accounts and locked files, and it opens the whole app in a browser.

</details>

<details><summary>How do I get my files on my phone?</summary>

Sign in there with the same email and password. If your account lives on one device only, first move it to a host on the Account page.

</details>

<details><summary>Can I open it with my face or finger?</summary>

Yes, in the iPhone, iPad and Android apps. Turn on Open with Face ID, or whatever your phone calls it, in Settings or on the Account page. It asks only after you sign out. Until then the app opens without a question, so anybody who can use the unlocked phone can open it. For a lock after some time away, choose a time at "Lock by itself" in Settings. When you sign out, the account, the files and what was not sent yet stay on the phone, all locked, and "Sign out and forget this phone" takes them away. Your password always works too, and whoever knows the code of the phone can open the files as well.

</details>

<details><summary>Can I use it like a normal disk?</summary>

Yes, on Windows and Linux. Turn on the drive and every program can open and save your files. Windows opens files of up to 50 MB there until you raise one setting, and up to 4 GB after that. Inside the app there is no such limit.

</details>

<details><summary>How many drives can I have?</summary>

As many as you like, in one account with one sign-in. Each has its own files, storage places and key, and its own colour. What you had before is the first one. A new drive can sit at the storage places you use already, where nobody sees how many there are, or get a repository of its own. You can change that later. The limits of the places stay: drives that share one also share its pace. Windows has 23 letters for disks, and a drive without one opens in the app.

</details>

<details><summary>Can I take everything out again?</summary>

Always. Pick files or folders and press Export: as they are, or as Zip, 7z, Tar with several kinds of squeezing, or Gzip. Zip and 7z can have a password of their own.

</details>

<details><summary>Can I really delete something?</summary>

From this app, yes: empty the bin and the blocks nobody needs are removed from GitHub, Docker Hub and your own host after two weeks. A copy that someone made of a public place cannot be taken back, and Radicle never deletes. Those copies stay locked.

</details>

<details><summary>What does a shared link give away?</summary>

The files and folders you picked, and nothing else. They are locked again with a key of their own, and that key is the part of the link after the #. Browsers do not send that part to any website. Whoever has the whole link can open them until you stop sharing. A link straight from a computer also ends by itself, after 6 hours when you do not say otherwise.

</details>

<details><summary>Can it use my VPN?</summary>

Yes, on Windows and Linux. Add the WireGuard or OpenVPN file your VPN gives you, for example from NordVPN's manual setup. Only this app's uploads and downloads go through it, and no administrator is needed. When the VPN drops, they wait. IKEv2 files cannot be used, because that is a setting of the whole computer.

</details>

<details><summary>Can my browser download straight into it?</summary>

Yes. The extension in the app's folder adds an entry to the menu on links in Chrome, Edge and Brave. The app asks before anything starts, and the file is locked while it arrives. You can also paste an address on the Downloads page.

</details>

<details><summary>Why is a button grey?</summary>

The reason is written beside the button or shown when you hold the pointer over it.

</details>

<details><summary>When do my Codex limits reset?</summary>

Codex itself shows your own times. Type them into the Codex reset meter and it counts them down, together with the last reset for everyone and a community estimate of the next one. The estimate is a guess, not OpenAI's word, and this app is not tied to OpenAI.

</details>
<!-- faq:end -->

## For programmers

- [Plan](docs/PLAN.md), [vault format](docs/VAULT-FORMAT.md), [designs](design/README.md)
- `npm ci` and `npm test` with Node 22 or newer
- `python3 core/test/second-reader.py` reads an example vault with none of our code (needs PyNaCl)

MIT with additional terms, see [LICENSE](LICENSE).

The Windows drive [storage connection guide](drive/README.md#quayio-and-hugging-face-on-windows) covers Quay.io and private Hugging Face buckets.

Windows Drive can also [pair a dedicated Telegram bot for an extra encrypted copy](drive/README.md#telegram-bot-on-windows).

[Follow bulk uploads and understand automatic tag consolidation](drive/README.md#bulk-uploads-and-tag-counts) in Windows Drive.

If the Windows drive opens with only the title bar, see [how to retry startup safely](drive/README.md#if-the-drive-window-stays-blank).

## Sheet data tools

Select a rectangle of plain data without its heading. In Data, Remove duplicates keeps the first occurrence of each typed row and moves cells up only inside that selection. Hidden rows, formulas, tables and anchored objects are protected. Undo restores the selection. To split one text column, choose Split text into columns and a separator. Quoted fields stay together and occupied destinations stop the change. Sort and filter can select current numeric values by a threshold. Reapply it after editing.

Under Cells, choose a font and point size for the selected cells. Fit the row height for large text. Printing and copying formatting use the selected font. XLSX and ODS store the choice. A device without that font substitutes a locally available one.

## Host setup

The server accepts an optional one-time owner code through the invitation field, a host title and configurable Compose bindings. See [host setup](docs/HOST-SETUP.md#implemented-host-controls) before publishing a new host on your network.

## Phone startup

If the phone stays on Opening your files, wait 12 seconds for the recovery controls. Copy the diagnostic summary or try again. The summary names the stalled step and elapsed time, without file names. Keep the app installed so local files that have not finished uploading remain available.

## Slide layout and picture framing

In Slides, open Properties and choose Slide to apply one of the presentation's existing layouts to the selected slides. Existing content stays on each slide. In a PowerPoint presentation, select a picture and open Chosen thing to crop each edge by percentage or reset the crop. The original picture remains in the file. Use Undo to restore the previous framing. OpenDocument picture cropping is not available.

## Reading documents

In a text document, use View > Read aloud for the selected text or the full document. Choose Stop reading to end it. Reading stops when the window is hidden or the document is closed. This requires a local speech voice. In an editable document, Write > Check spelling toggles the browser spelling service, which follows your device settings. Spelling is off by default.

## Compare an earlier document

Open Version history, select an earlier version, then select Compare with current text. The editor lists the first 100 added or removed paragraphs with their positions, showing up to 1,000 characters per paragraph. It compares text only and leaves both versions untouched. Very large rewrites may exceed the local comparison limit.

In an editable document, use Name version beside a saved revision to label it. Clear the name to remove it. Names belong to the saved revision, so saving a later version does not move them. A drive can keep up to 100 single-line names of up to 120 UTF-8 bytes each in its encrypted record. The option is absent inside the separate private vault.

## Keep the screen on during transfers

On iPhone and Android, Settings > Connection includes a switch for keeping the display on during foreground file transfers. It starts off and is stored only on that device. Leaving the app, pausing or finishing releases the display. The app also releases its request if progress updates stop for 35 seconds. This feature does not extend the time the operating system allows in the background.

### Waiting for the phone to respond

If the phone does not answer, the app explains which step is waiting. Try again reloads the interface. Keep the app installed to preserve unsent files.

![English phone startup recovery at 390 pixels](docs/pictures/phone-recovery/fit-retry-en.png)
![Bilingual phone startup recovery at 320 pixels](docs/pictures/phone-recovery/fit-retry-both.png)

These images show the built interface in a browser with a simulated iOS storage bridge that withheld the first read. The retry test restored the bridge and reached sign-in. They illustrate recovery, not physical device testing.

### Native iPhone startup test

| Storage read deliberately stalled | Reopened after storage responded |
| --- | --- |
| ![Recovery controls after a stalled read](docs/pictures/phone-recovery/simulator-waiting.jpg) | ![The file list returns after a normal launch](docs/pictures/phone-recovery/simulator-reopened.jpg) |

These are the original 84-silent and 85-well screenshots from [the iOS simulator test](https://github.com/Ding-Ding-Projects/material-storage/actions/runs/53273925234) at [9f7b812](https://github.com/Ding-Ding-Projects/material-storage/commit/9f7b812a8d44311c05e85e12cab41e9526fb34ce), using synthetic files. The test also opened files while Live Activities did not respond. It did not access a personal account or test a physical device.

[Signed TestFlight upload 235.18](https://github.com/Ding-Ding-Projects/material-storage/actions/runs/53275521189/attempts/2) used [release 0.1.235](https://github.com/Ding-Ding-Projects/material-storage/releases/tag/desktop-v0.1.235-235-fc53d6dd975b). Update through TestFlight without deleting the installed app. The release download is unsigned.
