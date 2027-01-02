# Material Storage Drive for Windows

An ordinary folder in Explorer that shows every file of your storage. A file comes down when you open it. What you save goes up by itself, locked before it leaves. It is written in C++ and uses the same accounts, storage places and locked format as the other Material Storage apps, so a file saved here opens on the phone and the other way round.

- **Get it:** the [newest release](https://github.com/Ding-Ding-Projects/material-storage/releases/latest) of Material Storage. It holds every app, and the drive's files are the ones that begin with `Material-Storage-Drive-`. `…-Setup.exe` installs it for you alone, without an administrator. `…-Online-Installer.exe` is a small file that fetches the newest Setup, checks it and opens it. `…-Portable.exe` installs nothing and keeps its lists in a folder beside itself.
- **Unsigned:** Windows may show a warning about an unknown publisher.
- **Setup** lets you choose the place, says which right-click menu the upload choices are in and offers the first one, and has English, Cantonese or both, a plain look and the accessibility tools. Without a window: `Setup.exe /S`, or `Setup.exe /S --to=D:\Programs` for a place of your own.
- **Windows 10 (version 1809 or newer) and Windows 11, 64-bit.** It runs on ARM processors too, with a menu made for them. *Always keep on this device* and *Free up space* are in the first right-click menu of Windows 11, since Windows shows them itself. The upload choices can be there too: see [the first right-click menu](#the-first-right-click-menu). Windows 10 has one menu, and they are in it.
- **What it needs comes with it.** On an older Windows without the part that shows pages (WebView2), it fetches that from Microsoft by itself.

| | |
| --- | --- |
| ![Setup, with the place, three choices and the build at the foot](pictures/setup.webp) | ![The offer at the end of Setup, with what Windows asks and why](pictures/setup-offer.webp) |
| ![The overview of the drive](pictures/overview.webp) | ![Files on their way up](pictures/uploads.webp) |
| ![What would come back if the disk were lost](pictures/lost.webp) | ![The first right-click menu of Windows with the entry of the drive](pictures/menu.webp) |
| ![After a no: everything is in place, and Setup shows how to reach the choices](pictures/setup-second-menu.webp) | |

Real pictures, taken by GitHub Actions on Windows Server 2025. What it shares with our other apps: [SHARED.md](SHARED.md).

## Several drives in one account

One account can hold many drives, each with its own files, its own key and its own storage places. Each one in use here gets a folder of its own beside the first, such as `Material Storage - Family photos`, up to 12 by themselves. All of them work at the same time.

- **The small window** beside the clock names the drive it shows. Press the name to see the others and change to one. With a single drive nothing about drives is shown.
- **Before the first file of a drive is sent**, the account's own record with the key of that drive is at the storage place. So a lost disk never leaves files behind that nobody can open. When that record is missing there and the account's host does not answer, the files of that drive wait, and the drive says why. Only a record that the host has just confirmed replaces the one at a place.
- **A drive that is set aside or removed** is no longer kept up on this computer. Its online-only files go from the folder, and the files that are here stay as ordinary files.

## How it keeps up

- Your changes leave 2.5 seconds after you save. Changes from other devices are looked for every 60 seconds. Without a connection, changes wait and leave later.
- Files are **online only** (shown, no room used), **here for now** (opened or changed here) or **always here** (you chose *Always keep on this device*).
- The drive's own lists hold names, sizes, dates and which locked part is where. They are encrypted on this computer too, and only your Windows account opens them. Windows itself still shows the names in the folder, and the files that are here, to whoever uses your Windows account. Its search index may keep the names, and the words inside files that are here.
- When two devices change one file, both versions stay and you choose which one has the name. When many files vanish at once, the drive asks before anything goes to the bin.

## The first right-click menu

*Upload later*, *How much for now*, *Copy a locked link* and the rest are behind *Show more options* at first, which Shift and right-click opens at once. Windows 11 takes an unsigned program into its first menu only when an administrator says yes. Setup offers that after everything is in place, and *Drive settings* offers it later.

- **It is asked once.** The question is the one of Windows itself, and it says *Unknown publisher*. Leaving it out, saying no or not answering changes nothing.
- **What runs as an administrator:** this program, for about a second, with one task: `--menu-for-this-computer`. It gives Windows a small package that travels inside the program itself, never one from a file that something else could have changed, and Windows keeps it where only Windows can write. The drive itself never runs that way. No setting of Windows changes, and no certificate is added.
- **Newer versions** keep the place and do not ask. Only when the menu itself gets new entries does the drive offer the newer one, in its settings. Until someone says yes, the one in place goes on working. A silent update never asks.
- **Taking it back** or removing the drive needs no administrator. Putting it back in the first menu after that asks again.
- **What to keep in mind:** the drive is installed in your own folder, where anything that runs as you can change it. Say yes only when you have just pressed the button.

## Through a VPN

*Transfers through a VPN*, under *More* or in the drive's settings, takes the file a VPN service gives for manual setup: WireGuard
(`.conf`) or OpenVPN (`.ovpn`). From then on what goes to GitHub, Docker Hub or a host of your own on the internet goes through it.
The rest of the computer stays as it was, and nobody needs to be an administrator.

- **Nothing goes out beside it.** When the VPN drops, uploads wait and go on by themselves. A file that has to come down says so after 20 seconds at most, instead of going around. Files that are here open as always.
- **Uploads and downloads have a switch each.** Lists of what is stored go through it when either is on.
- **What stays outside:** signing in to the account, a folder, a host at home, updates of the drive. A host counts as at home when its address is a private one. A name such as `nas.local` only does when it leads to such an address, and that is checked again whenever the drive connects. A proxy from the settings isn't used for what goes through the VPN.
- **The files and their passwords** are in the locked record of the account and are never shown again. Which one is used is chosen on each computer.
- While a VPN is used, Windows isn't asked whether a certificate was taken back, since it would ask beside the VPN.

The two programs that connect are described in [vpn/README.md](../vpn/README.md).

## What someone who watches the network can see

Files, their names and the lists of them are locked before they leave the computer. On top of that everything goes over https, and a certificate that Windows does not trust gets nothing.

- **They cannot read** what is in a file, what it is called, a password, a sign-in or a key.
- **They still see**, as with every https site: which sites are asked (GitHub, Docker Hub, your own host), when, and about how much goes up or down.
- **With a VPN file in use** they see only the VPN server, when, and how much. Signing in to the account and looking for a newer drive still go the usual way, so those sites can be seen.
- **Without https** the drive talks to your own host only inside your own network. Anywhere else it sends nothing and says so. If the host has https at the same name, the drive goes over to that by itself.

This is tried with every version: made-up files go up and come down while the only cable of a made-up computer is recorded, and everything recorded is searched ([the test](engine/test/watch.test.mjs)).

## If the disk is lost

Install the drive on the new Windows and sign in, or use the recovery key with a storage place. Every file shows at once, online only. *Download everything* brings all of it down, goes on after a restart and says how much is left. Backed-up folders such as Desktop go back to their places; a file that is already there is never replaced.

An account that is kept only on one computer is lost with it. The recovery key and an online storage place still bring the files back then. The page *If this disk is lost* says at any time which files would come back and which exist only on this disk.

## Building it

`drive\test\build.ps1` on Windows with Visual Studio, vcpkg and Node after `npm ci`. The engine and its tests also build on Linux: `cmake -S drive/engine -B build -G Ninja && ninja -C build`.

What it does beside other drives for desktops: [FEATURES.md](FEATURES.md).

## Quay.io and Hugging Face on Windows

In Storage places, connect Quay.io with a robot account that can write to a dedicated public repository. The name before the plus sign identifies the namespace. Leave the repository field empty for `material-storage-files` or enter the existing name. The drive checks public visibility and rejects unrelated image tags before saving the connection.

Connect a regular destination before adding Hugging Face. Use a dedicated private bucket and its S3 access pair. The drive checks access and privacy and writes a description in `README.md`. This destination is an extra copy. It cannot by itself make a file safe to remove locally. Keep sign-in values out of support reports.

## Telegram bot on Windows

1. Connect and enable a regular storage place. Telegram is an extra encrypted copy and never counts toward your required copies.
2. In Storage places choose **Telegram bot**. Open [@BotFather](https://t.me/BotFather), send `/newbot`, and create a dedicated bot. Keep its token private. Paste it only in the masked field in Drive and select **Verify bot**.
3. Check the bot name, choose **Open Telegram**, press **Start** in the private chat and return to **Check connection** within ten minutes. Back or Cancel clears the pending link. Do not forward the link.
4. Keep the encrypted index message pinned. The drive uses it to find the encrypted pieces after a restart. Use one writing device per bot. A bot with an active webhook or another listener cannot be used reliably. Keep your regular copy and account recovery information.
5. To reconnect on another installation, stop the original writer, open the same storage account and choose **Connect again** from the destination menu. Use the same bot and Telegram account. If the index is missing, re-pin the original index before trying again. A different account cannot open its contents.

The bot token is protected by Windows on this computer and excluded from the synced account. A bot chat is not a Telegram Secret Chat. Drive encrypts file contents before sending, but Telegram can see the delivery times, sizes and chat identifiers. The bot sends pieces of at most 16 MiB to stay below the hosted API download limit. Removing a destination does not guarantee that old documents have disappeared from Telegram. Review the chat separately, especially for older messages Telegram no longer lets a bot delete. Revoke unused tokens in BotFather.

The other editions retain their existing personal-account connector. The bot destination requires the Windows drive. See [verification status](https://github.com/Ding-Ding-Projects/material-storage/issues/3).

## Bulk uploads and tag counts

The tray distinguishes scanning, preparation, outstanding storage copies and completion. A file can leave the preparation queue while its encrypted data or change list is still waiting to reach a destination. An entry count is scan progress, not a count of completed uploads. Keep the original files in place until the required copies finish.

Files that are saved one after the other go out as a few full parts with one list, and each storage place gets them in a line of its own, so a slow place does not hold up the other. With an upload speed limit the places take turns.

Windows Drive automatically combines existing and newly uploaded small packs on drives using Quay.io or Docker Hub. After ten quiet minutes it selects four to sixteen eligible packs of at most 8 MiB each, with up to 32 MiB of combined content before encryption. It does one batch at a time, and the next one 20 seconds later while it stays quiet. This uses download and upload bandwidth. Pausing, pending transfers, a configured transfer limit, active share records, missing required copies or unavailable destinations can defer maintenance. A running network operation may finish before the next idle check.

The replacement uses the same encrypted storage format. Drive authenticates the inputs, reads the replacement back from its destinations and publishes the changed locations. Original packs stay available for at least 14 days. The native drive rechecks replacement coverage and integrity before retiring redundant originals. The visible tag count can grow during that period. Registry caching, deletion permissions and the provider's own retention rules affect when tags disappear. There is no fixed final count. Do not manually delete tags to accelerate it.

See [bulk import and consolidation verification](https://github.com/Ding-Ding-Projects/material-storage/issues/4).

## Cross-device coordination

The Windows drive and the JavaScript clients use the same short-lived `joining` reservation in the account. A device that sees another current reservation defers consolidation. A reservation lasts 20 minutes and expires automatically after an interruption. Devices that cannot reach the account should not start consolidation. Keep regular copies available throughout recovery.

## If the drive window stays blank

Opening storage checks the account before showing files. If that takes more than 15 seconds, wait or select **Try again**. A late reply cannot replace a newer lock or sign-out. The desktop can show the workspace before its background job list arrives.

**Loading drive details** means the account has answered and the drive is still preparing its overview. A status read that has no reply after 20 seconds releases the refresh queue. Account reads expire after 60 seconds. These limits never cancel uploads or writes. If the window still cannot open, record the version, the last message and how long it stayed there. Keep the drive folder and local data intact. Do not include account details or file names in a public report.
