# Choosing storage places

A storage place keeps locked blocks. It cannot open them. You use your own account at each place, inside the limits that the place sets.

| Place | Use it for | Think twice when |
| --- | --- | --- |
| GitHub | Everything, big files included | You add thousands of tiny changes an hour |
| Docker Hub | The second copy | You download a lot in one day |
| Radicle | A few small files you starred | You may ever want to delete them |
| Your own machine | What must never be public | It is your only copy |

> [radicle] Radicle was tried between two of its programs on one computer, not with its public servers yet.

## Why two

A place can slow you down, change its rules or close an account. With two copies the app reads from the other one, and copies back what is missing. It is the default.

## What this costs

Nothing, as long as you stay within the limits. Docker says it may slow down or charge very heavy use. GitHub says heavy traffic can lead to a slower or suspended account. The limits we found, with their sources, are in [the plan](docs/PLAN.md).

## Files are never handed to GitHub Actions

Its terms keep the free computers for building the software of a repository. Your device squeezes and locks the files itself.
