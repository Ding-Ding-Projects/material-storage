# The private vault

It is not in the apps yet: the engine is here, its screens are being built.

One account may have one private vault: a place for files with a lock of its own. The account password does not open it.
This is the format and what has to hold. It follows section 3 of `DRIVES.md` (a drive with `shut`), with the differences named below.

One for the account and not one for each drive: a second lock is only worth something if its password and its recovery code are
remembered and kept, and nobody keeps ten of them. Files can be moved in from any drive.

## 1. Keys

- `NK`: 32 new random bytes, the vault key of the private vault. Sections 1, 3, 4 and 5 of the [vault format](VAULT-FORMAT.md) apply to it, with `NK` in
  place of `VK` and with the id of the private vault. It is not worked out from `VK`.
- In the locked `data` of the account record lies

      nook: { id, rev, at, kind, hidden, word, shut: record }

  `kind` is `password` or `pin`. `record` is a whole account record (section 2 of the format) under `NK`, with its own slots and its own locked `data`.
  The account key opens `nook`, so it can tell that there is a private vault and how it is opened. It does not open `record`.
- `record.slots.recovery` is always made. Its key is the recovery code of the private vault, 160 random bits, shown once. The recovery
  key of the account does not open it.
- **With a password**, `record` also has `kdf` and `slots.password`, exactly like an account. It opens on every device. The password has at least 8
  characters and must not be the one of the account.
- **With a PIN**, `record` has no slot for it, and nothing that a PIN opens ever leaves a device. A PIN has a million or so
  values, so anyone with a copy and the account key could try them all. Each device keeps instead:

      DK   = 32 random bytes, in the key store of the device
      slot = NK locked with hash(32, DK, out[0..32] of pwhash(PIN)), kind "pin"
      left = tries that are left, lowered before a PIN is tried

  After the fifth wrong PIN each try waits: 1, 2, 5, 15 minutes. After the tenth, `slot` and `DK` are erased. Then, and once on each new device, the recovery code is
  needed. What this cannot stop: somebody who can read the key store of that device and run programs on it can try PINs without the counter. A browser has the weakest
  key store of all.
- **A face or a finger** is one more box on the device: `NK`, kept by the key store of the phone (`VaultPlugin` in `phone/`). Only a face or a finger opens it, the code of the
  phone does not, and the phone ends it by itself when a face or a finger is added. A new code for the vault, the recovery code, and erasing the vault end it too. It is never
  the only way in. The apps for a computer and the page in a browser do not have it.

## 2. Names at a storage place

The private vault has no repository of its own. A second one would be seen by anybody who looks at a public place, and it would be one more thing to set up. Its objects lie among the
others, and every one of them has a name that begins with `p`, also its lists of changes. Only the key tells which are its own:

    K_name = hash(32, NK, "ms1 hidden names")
    core   = r || hash(16, K_name, kind || r)[0..8]   r: 8 random bytes, kind: "l" or "p"
    name inside  = kind || base32(core)             used for the key of the object
    name outside = "p"  || base32(core)

Lists are filled up like all objects, so they look like small parts.

**What every other part of the program must keep to:**

1. A `p` object that no list names is not an error and not a stranger's. Nothing may delete it, and a check of all parts skips it. (`vault.verify`, clearing a place, `DRIVES.md`.)
2. Before a place is let go, parts that no list names are copied to another place as they are. That needs no key.
3. Nothing of the private vault is ever in a mounted drive, in the Explorer drive or in the index for the Files app.

## 3. Moving in

1. All versions of the file are locked with `NK` and written down in the private vault.
2. The change waits until every new part is at as many places as the person wants copies, or is on this device where there is no place.
3. Only then, and only if the original is still the version that was copied, it is removed for good with its older versions. Its list of names is
   written anew, so its name is in no list any more.
4. Old parts that hold its contents are marked as not needed, and what other files need from them is stored again. They are erased after 14 days, like all parts: a device that was away
   may still need something from them. Until then somebody with the account key and a program of their own could open them.

A move that was cut off goes on by itself, also while the private vault is closed: what is left needs only the names of the parts.

## 4. Closed

Closing forgets `NK`, every name and every answer that a screen kept. Running work for the vault ends first, behind the closed door. What is not sent yet is already locked, so it
is sent without the key: the device keeps the names of the parts that are still on their way.

Phones take a picture of every app for the list of open apps. On an iPhone a plain page lies over the app before that, while the private vault is open. Android shows no picture
of the app there from version 13 on; before that the window is marked as secret while the vault is open, which also stops pictures of the screen.

## 5. What it does not hide

- A storage place sees that parts exist, their padded sizes and when they came.
- Somebody with the account key and the right knowledge can tell that there is a private vault and, by counting, about how large it is.
- Old parts of a file that was moved in, for up to 14 days. At Radicle nothing can be erased, so the private vault is never sent there.
- Copies that went out before: on a disk, in a shared link, in another program.
