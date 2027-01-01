# Drives

One account holds as many drives as a person wants. Each drive has files, a bin, storage places, shared links and a key
of its own. What an account holds today is its first drive: nothing is moved, locked again or sent again.

This replaces the plan for several accounts inside one sign-in (`INNER-ACCOUNTS.md`).

## 1. Keys

- **The account key** is the vault key `VK` of today ([vault format](VAULT-FORMAT.md), section 1). The password, the
  recovery key, a key in Google Drive, a face or a finger open it, as before. It is also the key of the first drive.
- **Every other drive has a vault key of its own**: 32 new random bytes. Sections 1, 3, 4 and 5 of the vault format apply to
  it unchanged, with that key and with the id of the drive as the vault id. It is not worked out from `VK`, so a drive can
  later be moved out or brought in without locking a file again.
- The keys of the other drives lie in the locked `data` of the account record. So whoever opens the account opens every
  drive in it, and the key of one drive opens only that drive.
- The recovery key also locks each drive's own key (a `recovery` slot like the one of an account). So the recovery key and
  any one storage place of a drive bring back that drive, also when the account host and everything else is gone.

## 2. What is new in the account record

It stays `v: 1`. Every field is optional, and apps that do not know them keep them as they are.

    data = { ...as today, which belongs to the first drive and to the account,
      first:   { name, color, icon },         how the first drive looks
      drives:  text,                          b64(DEFLATE(JSON)) of { v: 1, list: [drive, ...], gone: [[id, time], ...] }
      signIns: { ref: { token, ... } },       sign-ins at storage places, each kept once however many drives use it
      back:    text }                         b64(K_r), the key that the recovery key gives (section 1.2 of the format)

    drive = { id, vk, rev, at, name, color, icon, slot, data: { places, off, copies, shares, made } }

- `vk` is never called `key`: the copy at a storage place leaves out every field called `token`, `secret`, `password`,
  `refresh` or `key`, and the keys of the drives must be in it.
- A place inside a drive names its sign-in with `ref`. The secrets lie in `signIns` in plain JSON, so that also an older app
  leaves them out of the copy at a storage place.
- `drives` is squeezed because a host takes records of up to 200,000 characters. `core/test/drives.test.mjs` measures how
  many drives fit.
- `back` is safe there: it opens `VK`, and only `VK` opens the record. It is checked against the recovery slot before it is
  used, because an older app may have made a new recovery key.
- `gone` lists drives that were removed for good, so that other devices let go of their copies.

## 3. Room for a second lock

A drive may have `shut` in place of `vk`, `slot` and `data`:

    drive = { id, rev, at, of, shut: record }

`of` is the id of the drive it belongs to. `record` is a whole account record as in section 2 of the vault format, with its
own `kdf`, its own `password` slot and its own locked `data`, in which its name, its places and its shares lie. The account
key does not open it. Nobody who has only the account password can read more than that something is there.

- The engine treats it as one more drive once it is open. While it is shut, the engine gives its id and `of`, nothing else.
- Whether the recovery key opens it is decided by whether `record.slots.recovery` is made. Without it, a forgotten second
  password means that its files are lost, and the screen has to say so.
- It has repositories of its own. Their number can be seen at GitHub or Docker Hub, as for every drive.
