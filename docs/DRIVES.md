# Drives

One account holds as many drives as a person wants. Each drive has files, a bin, storage places, shared links and a key of its own. What an account
held before there were drives is its first drive: nothing of it is moved, locked again or sent again.

## 1. Keys

- **The account key** is the vault key `VK` ([vault format](VAULT-FORMAT.md), section 1). The password, the recovery key, a key in Google Drive, a face or a
  finger open it, as before. It is also the key of the first drive.
- **Every other drive has a vault key of its own**: 32 new random bytes. Sections 1, 3, 4 and 5 of the vault format apply to it unchanged, with that key and with
  the id of the drive as the vault id. It is not worked out from `VK`.
- The keys of the other drives lie in the locked `data` of the account record. Whoever opens the account opens every drive in it. The key of one drive opens only that drive.
- **Every storage place of any drive gets the copy of the account record** (section 2 of the format). So the recovery key and any one place bring back every
  drive, also when the account host and everything else is gone.
- **The key goes first.** No part of another drive goes to a place before the record that lies there has the key of that drive. The app reads that record, and writes the newest
  one when the key is missing. When that fails it is trouble at that place, and the files do not count as copied. The private vault does the same.

## 2. In the account record

It stays `v: 1`. Every field is optional, and apps that do not know them keep them as they are.

    data = { ...as before, which belongs to the first drive and to the account,
      first:   { name, color, icon },         how the first drive looks
      drives:  text,                          b64(DEFLATE(JSON)) of { v: 1, list: [drive, ...], gone: [[id, time], ...] }
      signIns: { ref: { token, ... } } }      sign-ins at storage places, each kept once however many drives use it

    drive = { id, vk, at, name, color, icon, aside?, leaving?, data: { made, copies, places, off, shares } }

- Fields called `token`, `secret`, `password`, `refresh` and `key` never lie inside `drives`. An object that has some carries `$: ref` instead, and they are in
  `signIns[ref]` in plain JSON. So an older app, too, leaves them out of the copy at a storage place. The `key` of a shared link is its `link`, written as `$k: 1`.
- `drives` is squeezed because a host takes records of up to 200,000 characters. About 1,250 drives with two repositories of their own fit, measured in `core/test/drives.test.mjs`.
  An account that lives on one device only has no such limit.
- `gone` lists drives that were removed for good, so that other devices let go of their copies. A drive that is missing for any other reason is left alone.
- `aside`: kept at its places, opened nowhere. `leaving`: its parts are being erased. Its key goes last, so a removal that was cut off can go on.

## 3. Names at a storage place

The first drive names its parts as the vault format says. Every other drive uses names that only its key can tell from others, so drives can lie in one repository:

    K_name = hash(32, key of the drive, "ms1 hidden names")
    core   = r || the first 8 bytes of hash(16, K_name, kind || r)        r: 8 random bytes, kind: "l" or "p"
    name inside  = kind || base32(core)             used for the key of the object and in lists of changes
    name outside = "p"  || base32(core)             what the place sees

- A place cannot tell which part belongs to which drive, which are lists of changes, or how many drives there are. It sees that there are more parts than one drive names, their
  padded sizes and when they came.
- The person chooses for each drive: together with the others, or repositories of its own. `drives.move` changes it later. Every part is copied to the new place
  first and only then leaves the old one.
- **A `p` part that no list names is never deleted, and never called damaged.** Clearing a place takes only the parts of the drive that is cleared. Before the first drive lets
  go of a place, parts that no drive knows are copied to another place as they are, or the place stays ([the private vault](PRIVATE-VAULT.md) keeps its parts so).

An app from before there were drives calls the parts of other drives unreadable when it checks every part, and leaves them where they are. It takes them along when a person lets it
erase a whole place. Another copy, or the device that has them, then sends them again. So a device notes in the account that its app knows of drives (`drives: 1` beside its name),
and before a new drive is put together with others the app names the devices that do not say so.

## 4. Engines

`core/src/drives.js` looks like one storage from outside. Inside, the engine of the first drive also looks after the account, and each other drive has an engine of its own while it is
needed: when it is shown, when something of it waits to be sent, when work of it runs, or when it has a letter. A phone keeps two open and a computer twelve. Going to another drive stops nothing.

- A request names its drive with `in`, or goes to the one that is shown. A file is found in whichever drive has it, so an editor saves into the drive its file came from.
- Drives that use the same repository and sign-in share one object for it: they never send at the same moment, and one list serves all of them. All repositories of one person at one service keep one pace.
- What a device knows of drives that are closed (how many files, what waits) lies on that device, locked with a key of the account.

## 5. Limits that are not ours

- Windows has 23 letters for drives, and disks take some of them. Drives without a letter open in the app. On Linux each one is a folder.
- GitHub takes files of up to 2 GB and asks for about one new file a second. Docker Hub lets 200 downloads through in 6 hours. Drives that share a place share these.
- Quay.io, Hugging Face and Telegram let only the person make a repository, a bucket or a group, so a drive shares the one that is there unless they make another. Your own host keeps all drives together.
- Radicle works with the first drive only.

## 6. Open

- The C++ drive of Windows knows the other drives and leaves their parts alone, but shows the first one only.
- Two different accounts in one repository: the copy of the record there would be that of the one that wrote last. The app does not stop this yet.
