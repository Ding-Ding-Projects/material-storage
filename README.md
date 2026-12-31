# Material Storage

Your own files, locked with your password on your own device, then kept at places that cost nothing within
their own limits: GitHub, Docker Hub, Radicle, or a machine of yours.

> **Early.** The app for Windows and Linux can be [downloaded](https://github.com/Ding-Ding-Projects/material-storage/releases).
> The web version and the phone apps are being built. [ROADMAP.md](ROADMAP.md) says what is done and what was
> tested for real. Keep another copy of what matters to you while this is young.

## What it does

- **Feels like a drive in the cloud:** folders, search, previews, versions, a bin and stars.
- **Locks first:** names, sizes and contents are locked before anything is sent. Nobody else has the key.
- **One name and one password:** they bring your files, places and settings back on any device.
- **Is a real drive:** a drive letter on Windows, a folder on Linux.
- **Exports:** zip, 7z, tar and more. Zip and 7z can have a password.
- **Shares one file** with a link that carries its own key.

## Good to know

- **Free has limits.** You use your own accounts. Each place can slow down heavy use, change its rules or close
  an account. [The plan](docs/PLAN.md) lists the limits we found. Two copies of every file are the default.
- **A forgotten password** can only be fixed with the recovery key you get at the start. Nobody can reset it.
- **Public places may keep a copy for ever.** Those copies are under a random key, not under your password, so
  nobody can guess at your password with them.

## For programmers

- [Plan](docs/PLAN.md), [vault format](docs/VAULT-FORMAT.md), [designs](design/README.md)
- `npm ci` and `npm test` with Node 22 or newer
- `python3 core/test/second-reader.py` reads an example vault with none of our code (needs PyNaCl)

MIT with additional terms, see [LICENSE](LICENSE).
