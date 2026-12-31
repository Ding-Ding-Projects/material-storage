# Roadmap

A tick means it is on `main` and passed its checks. Anything not tried for real says so.

## Core
- [x] Vault format, written down, with an example that a second program reads
- [x] Locking, folders, versions, bin, merging of changes from several devices
- [x] Several storage places, copies made again when one is lost, tested with places in memory

## Accounts
- [x] A host people run themselves: accounts, invitations, room for each person, locked files; tested over real connections on one computer
- [x] Firebase, with its rules, tested on Firebase's own emulator
- [ ] Firebase, for real
- [x] Recovery key, at both kinds of host
- [ ] Adding a device by QR code

## Storage places
- [x] GitHub, against a stand-in: sign-in with a code, parts in releases, broken uploads, pauses
- [x] Docker Hub, against the registry program it is made from
- [x] Radicle, from the Linux app: starred files, between two real nodes on one computer; read by other devices over a stand-in for its web servers
- [ ] Each of them for real

## Apps
- [x] The part behind the screens: files in and out, work that can be paused, places, shared links
- [x] Export as it is, Zip, 7z, Tar with gzip, xz, bzip2, Zstandard, Brotli or LZ4, and Gzip
- [x] Linux: explorer and drive, tried for real as a packaged app
- [x] Windows: explorer, tried by GitHub's Windows machine before each release
- [x] Windows: the drive letter, tried on a real Windows 11 by GitHub Actions
- [x] Web version as a container, with accounts, files and a way through to GitHub and Docker Hub (that way only against stand-ins)
- [ ] Android and iPhone, with sharing: built, being tried on pretend phones by GitHub Actions
- [x] Every page looked at in four widths, in English, Cantonese and the plain look, by GitHub Actions
- [x] Releases for Windows and Linux built by GitHub Actions
