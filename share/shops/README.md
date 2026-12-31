# Three made-up shops to try sharing with

Each shop is a real shared page in a container of its own, with files that were drawn and written for this. Nothing comes from anyone's account.

- **small**: seven files, ready at once.
- **family**: folders in folders, an empty one, long and Chinese names, and names Windows does not allow.
- **banquet**: 260 files, one of them large, and one that is damaged on purpose.

## Open them

On a computer with Node 22 or newer and Docker's own program (`docker`), in this repository:

```
npm ci --ignore-scripts
npm run shops -- --on user@computer
```

`user@computer` is where Docker runs. Your own SSH keys are used, and a password is never asked for. `--on here` means the Docker of this computer. Without `--on` it asks. Keep the address out of files and commits.

It asks once whether the free Cloudflare tunnel is fine, because Cloudflare's terms apply to it (`--tunnel-ok` says so ahead). Then it prints one link for each shop. The tunnel runs in the container, so the computer you start from may be off afterwards.

| Do | Command |
| --- | --- |
| See the links, the orders and who was slowed | `npm run shops -- --on user@computer --status` |
| Six more hours | `npm run shops -- --on user@computer --more 6` |
| Close them, with everything in them | `npm run shops -- --on user@computer --stop` |
| Only one of them | add `--only small` |
| A larger large file, in GB | add `--big 5` |

All three together use at most 15 percent of that computer's processor and memory (`--part 0.15`), and only two orders are prepared at once. They end by themselves after 6 hours (`--hours 6`), and the containers with everything in them are gone then. The image `material-storage-share` stays for the next time.

## Try it without Docker

`node share/shops/here.mjs` opens the same three on this computer alone.
