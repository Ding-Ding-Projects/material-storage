# Plan

Material Storage keeps a person's own files, locked with a password on their own device before
anything is sent. It should feel like a drive in the cloud and ask for as few steps as possible.

One core, five apps: Windows, Linux, Android, iPhone, and a web version that runs from a container.
Every app uses the same core (`core/`) and the same vault format ([VAULT-FORMAT.md](VAULT-FORMAT.md)).

## Decisions

| Question | Decision | Why |
| --- | --- | --- |
| Encryption | libsodium: Argon2id, XChaCha20-Poly1305, BLAKE2b | Reviewed for years, and the same code runs in all five apps. Nothing of our own is invented below the format. |
| Where the password can be guessed | Only at the account host | Public places get data under random 256-bit keys, so nobody can try passwords on a public copy. |
| Compression | On the device, before locking | Locked data does not shrink. |
| What others see | Blocks with random names and padded sizes | No file names, folder names or real sizes. |
| Account host | Firebase by default, or a host people run themselves | Both hold one small locked record behind one interface. Neither gets the password or a key. |
| Forgotten password | A recovery key, shown once | It also works when the account host is gone, from GitHub, Docker Hub or a folder. The key stays the same afterwards. |
| Losing a place | Two copies of every file by default | The app copies back what is missing. |
| Two devices at once | Every device writes its own list of changes; the lists merge | No server has to decide, and nothing is overwritten. |

## Storage places, and what "free" means

Read on 30 December 2026. Each person uses their own accounts, and each place can change its rules.

| Place | How it is used | Limits we found | What we do about it |
| --- | --- | --- | --- |
| GitHub | Files attached to releases of a public repository | Under 2 GiB a file, 1,000 files a release, no limit on the total or the traffic of releases ([releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)). About 500 new items an hour ([rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). Heavy traffic can lead to throttling or suspension ([acceptable use](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies)). | Parts of up to 64 MiB, a steady pace, never Git history. |
| Docker Hub | Parts of a public image repository | 200 downloads in 6 hours signed in, 100 without; large transfer or storage can be throttled or charged ([usage](https://docs.docker.com/docker-hub/usage/)). Its terms do not speak about files that are not images. | Suggested as the second copy. Downloads are counted and shown. |
| Quay.io | The same, in a tar file each | Free for public repositories only, a few requests a second from one address ([help](https://access.redhat.com/articles/quayio-help)). An account nobody uses can be removed. Deleted tags can stay for two weeks. Its terms do not speak about files that are not images. | Like Docker Hub. The person makes the public repository, because a push would make a private one. |
| Hugging Face | A private bucket, through its S3 way in | 100 GB for free ([storage](https://huggingface.co/docs/hub/storage-limits)). Its rules speak against files that have nothing to do with its purpose ([content](https://huggingface.co/content-policy)). | An extra copy only, said before connecting. Never counted as a copy. |
| Telegram | Files in a private group of the person's own | 2 GB a file, no limit on the total ([terms](https://telegram.org/tos)). Accounts used with other apps are watched, and an account unused for 18 months is deleted ([API terms](https://core.telegram.org/api/terms)). Every app has to be registered. | An extra copy only, said before signing in. No bot, because its rules for bots exclude cloud storage. No other chat is opened. |
| Radicle | Small public repositories on the default seeds | The default client takes at most 500 MiB in one fetch. The seeds are run by the project, there is no phone node and no official Windows node, and nothing can be deleted ([user guide](https://radicle.dev/guides/user)). | For the few starred files only. The Linux app writes, everything else reads. |
| Own host | The web version's own disk | The disk | Same interface as the others. |

**GitHub Actions does not touch people's files.** Its terms keep hosted runners for the software
project of the repository they run in. Compressing personal files there would not be that, and it
would have to unlock them first. The device does this work instead.

**Deleting.** The app removes parts from every place that allows it. Copies someone already took,
and everything at Radicle, stay. They stay locked.

## Sign-in and setup

1. One form: email and password, or press "Make one for me".
2. The recovery key, saved as a file with one press.
3. Files work at once, on this device. A storage place can be added then or later.

GitHub is connected with a code the person approves on GitHub's page. Docker Hub has no such way for
other programs, so the app opens the right page and takes one token. Radicle needs no account.
Making an account at a place and accepting its terms is always done by the person.

On another device the same email and password bring back files, places and settings. A QR code from a
signed-in device does the same without typing.

## Mounting

- **Windows:** a small server on this computer only, shown as a drive letter by Windows' own client.
  No driver. Windows limits this to 50 MB a file until one setting is raised, and to 4 GB after that.
- **Linux:** a folder, through FUSE. No limit on size.

## Order of work

1. Core and vault format, with test vectors checked by a second program. Then a local vault.
2. Accounts: the interface, the self-run host, Firebase with its rules, tested on the emulator.
3. The Windows and Linux app: explorer, export, mounting.
4. GitHub, Docker Hub and Radicle.
5. The web version as a container.
6. Android and iPhone, with sharing.

What is tested for real and what only against a stand-in is written in [ROADMAP.md](../ROADMAP.md).
