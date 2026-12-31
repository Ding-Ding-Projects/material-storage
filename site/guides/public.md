# What strangers can see

A public storage place can be opened by anyone. This is what they find.

## They see

- How many locked blocks there are.
- The size of each block, rounded up to the next power of two, from 64 KiB to 64 MiB.
- When a block came, and which account put it there.
- Which blocks are lists of changes and which are contents.

## They do not see

- Names of files or folders.
- What kind of file it is, or its real size.
- Your password, or anything that helps to guess it. That record is only at the account host.

## Copies last

Someone may download your blocks today and keep them for ever. Deleting yours does not delete theirs. They stay locked with a random 256-bit key.

Nobody can promise that a lock of today holds in fifty years. If something must never come out, keep it only on a machine of your own.

The exact bytes are described in [the vault format](docs/VAULT-FORMAT.md).
