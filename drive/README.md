# Material Storage Drive for Windows

An ordinary folder in Explorer that shows every file of your storage. A file comes down when you open it. What you save goes up by itself, locked before it leaves. It is written in C++ and uses the same accounts, storage places and locked format as the other Material Storage apps, so a file saved here opens on the phone and the other way round.

- **Get it:** the newest release whose name begins with `Drive`. `…-Setup.exe` installs it for you alone, without an administrator. `…-Online-Installer.exe` is a small file that fetches the newest Setup, checks it and opens it. `…-Portable.exe` installs nothing and keeps its lists in a folder beside itself.
- **Unsigned:** Windows may show a warning about an unknown publisher.
- **Setup** lets you choose the place, says which right-click menu the upload choices ended up in, and has English, Cantonese or both, a plain look and the accessibility tools. Without a window: `Setup.exe /S`, or `Setup.exe /S --to=D:\Programs` for a place of your own.
- **Windows 10 (version 1809 or newer) and Windows 11, 64-bit.** *Always keep on this device* and *Free up space* are in the first right-click menu of Windows 11, since Windows shows them itself. The upload choices are there only when an administrator put the program in: the program is unsigned, and Windows takes that from nobody else. For everyone else they are behind *Show more options*, which Shift and right-click opens at once. Setup says which one it became. Windows 10 has one menu, and they are in it.
- **What it needs comes with it.** On an older Windows without the part that shows pages (WebView2), it fetches that from Microsoft by itself.

| | |
| --- | --- |
| ![Setup, with the place, three choices and the build at the foot](pictures/setup.webp) | ![The end of Setup, which says that the upload choices are behind Show more options](pictures/setup-second-menu.webp) |
| ![The overview of the drive](pictures/overview.webp) | ![Files on their way up](pictures/uploads.webp) |
| ![What would come back if the disk were lost](pictures/lost.webp) | ![The right-click menu of Windows with the entry of the drive](pictures/menu.webp) |

Real pictures, taken by GitHub Actions on Windows Server 2025. What it shares with our other apps: [SHARED.md](SHARED.md).

## How it keeps up

- Your changes leave 2.5 seconds after you save. Changes from other devices are looked for every 60 seconds. Without a connection, changes wait and leave later.
- Files are **online only** (shown, no room used), **here for now** (opened or changed here) or **always here** (you chose *Always keep on this device*).
- The drive's own lists hold names, sizes, dates and which locked part is where. They are encrypted on this computer too, and only your Windows account opens them. Windows itself still shows the names in the folder, and the files that are here, to whoever uses your Windows account. Its search index may keep the names, and the words inside files that are here.
- When two devices change one file, both versions stay and you choose which one has the name. When many files vanish at once, the drive asks before anything goes to the bin.

## If the disk is lost

Install the drive on the new Windows and sign in, or use the recovery key with a storage place. Every file shows at once, online only. *Download everything* brings all of it down, goes on after a restart and says how much is left. Backed-up folders such as Desktop go back to their places; a file that is already there is never replaced.

An account that is kept only on one computer is lost with it. The recovery key and an online storage place still bring the files back then. The page *If this disk is lost* says at any time which files would come back and which exist only on this disk.

## Building it

`drive\test\build.ps1` on Windows with Visual Studio, vcpkg and Node after `npm ci`. The engine and its tests also build on Linux: `cmake -S drive/engine -B build -G Ninja && ninja -C build`.

What it does beside other drives for desktops: [FEATURES.md](FEATURES.md).
