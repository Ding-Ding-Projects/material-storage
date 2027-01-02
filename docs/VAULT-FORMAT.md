# Vault format, version 1

This is the whole format, so another program can read a vault. `core/test/vectors.json` holds
examples with fixed keys, and `core/test/second-reader.py` reads them without using our code.

All numbers are little-endian. `||` joins bytes. Text is UTF-8. `b64` is base64url without padding.
JSON has no required key order. The primitives are libsodium's:

- `pwhash`: Argon2id, version 1.3 (`crypto_pwhash_ALG_ARGON2ID13`)
- `aead`: XChaCha20-Poly1305-IETF, 24-byte nonce, 16-byte tag
- `hash(n, key, data)`: BLAKE2b with `n` bytes of output and a key

## 1. Keys

`VK` is the vault key: 32 random bytes made on the first device. It never changes and never leaves a
device unlocked. Every other key comes from it:

| Key | Value | Use |
| --- | --- | --- |
| `K_obj` | `hash(32, VK, "ms1 objects")` | Keys of stored objects |
| `K_id` | `hash(32, VK, "ms1 chunks")` | Names of chunks |
| `K_rec` | `hash(32, VK, "ms1 record")` | The locked part of the account record |

### 1.1 Password

    P    = NFKC(password)
    out  = pwhash(64, P, salt, ops, mem)
    K_pw = out[0..32]      opens VK
    A    = b64(out[32..64])  proves the password to the account host

The host only gets `A`. It cannot work out `K_pw` from it. The host stores a hash of `A`, never `A`.

    salt = hash(16, "", "ms1 salt" || 0x00 || lower(trim(NFKC(email))))

The salt must be known before signing in, so it comes from the email address. A vault without an
account uses a random salt. The defaults are `ops = 3` and `mem = 268435456` (256 MiB). A reader
refuses less than 64 MiB or `ops` below 2, and more than 1 GiB or `ops` above 10.

### 1.2 Recovery key

20 random bytes `R`, written as 32 characters of `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` in 8 groups of 4.
A reader ignores spaces, dashes and case.

    K_r   = hash(32, "", "ms1 recovery" || R)
    A_r   = b64(hash(32, "", "ms1 recovery proof" || R))

`R` has 160 bits, so a slow hash is not needed.

### 1.3 Slots

A slot is `VK` locked with one of the keys above:

    slot = nonce || aead(key, nonce, ad = "ms1 slot " || kind || " " || vault, VK)

`kind` is `password`, `recovery` or `drive`, and `vault` is the vault's id. The key of `drive` is 32 random bytes
that lie only in a file in the person's own Google Drive ([Google sign-in](GOOGLE-SIGN-IN.md)). An account always has
`recovery`, and at least one of the other two. Without `password` there is no `kdf`.

## 2. Account record

    { "v": 1, "vault": id, "rev": 7,
      "kdf": { "alg": "argon2id13", "ops": 3, "mem": 268435456, "salt": b64 },
      "slots": { "password": b64, "recovery": b64 },
      "data": b64 }

`data` is `nonce || aead(K_rec, nonce, ad = "ms1 record " || vault || " " || rev, JSON)`. The JSON holds
storage places with their sign-ins, settings and device names. It may also hold `key`: the day on which the person
typed the recovery key or said that it is at hand, with a hash of the slot it belongs to, and never the key. `rev` goes up by one with each change,
and a host refuses a change that is not based on the newest one. An account that moves to another host, or that is made again from a
storage place, counts from 1 again. `past` is then how far it had come, and the copy at a storage place carries `rev + past`. So the
copy with the highest number is always the newest one, also where nobody may take away an older one.

**Where it is kept.** The full record is at the account host and on the person's devices. A storage
place holds a copy *with the recovery slot only and without sign-ins*. So a public copy cannot be used
to guess a password, and the recovery key still opens the vault from any single place.

## 3. Objects

Everything at a storage place is an object with a random name: 26 characters of `a-z2-7` (16 random
bytes in base32), with one letter in front. `p` holds file contents, `l` holds a list of changes, `r`
is the record from section 2, `s` is something shared.

    object = "MSV1" || 0x01 || 0 0 0 || N (16 random bytes) || frame 0 || frame 1 || ...
    K      = hash(32, K_obj, name)
    frame i = aead(K, N || i as 8 bytes, ad = last ? 0x01 : 0x00, up to 262144 bytes of plain)

Only the last frame may be shorter, and it is the only one with `ad = 0x01`. So a part that was
changed, moved, swapped, renamed or cut off does not open. Any frame can be read by itself.

The plain bytes are:

    length of content, 8 bytes || content || zeros

The zeros fill the plain bytes up to the next power of two, from 64 KiB to 64 MiB.

## 4. Files

A file is cut into chunks of 1,044,480 bytes, or 4,177,920 bytes when it is larger than 256 MiB, so that a whole number of them fills an object. The last one is shorter.

- **Name of a chunk:** `b64(hash(16, K_id, chunk))`. Equal chunks are kept once in a vault. Nobody
  without the key can test whether a vault holds a known file.
- **Stored form:** raw DEFLATE when that is at least 3 percent smaller, else the chunk itself.

Stored chunks are put one after another into `p` objects. The list of changes says where each one is.

## 5. Changes

An `l` object holds DEFLATE-compressed JSON:

    { "v": 1, "dev": device id, "seq": 12, "ops": [ ... ] }

`seq` counts up from 1 for each device. Each operation has a time `t`: `[milliseconds, counter, device]`,
compared in that order. A device's next time is always later than every time it has seen.

| Operation | Fields |
| --- | --- |
| `set` | `n` node id, `f` field, `x` value, `t` |
| `ver` | `n` node id, `id`, `size`, `mtime`, `cs` chunk size, `c` list of chunk names, `t` |
| `pack` | `p` object name, `c` list of `[chunk name, offset, stored length, plain length, compressed 0 or 1]` |
| `idle` | `p` object name that no file needs at the moment, `t` |
| `drop` | `p` object name that is no longer used, `t` |
| `forget` | `n` node id removed for good, `t` |

Node fields are `parent`, `name`, `kind` (`file` or `folder`), `trash`, `star`, `color`, `note`, `tags`
and `cur` (the version shown). The top folder is the node `root`.

**Merging.** For each field the value with the latest time wins. Versions are only added. The result is
the same in whatever order lists arrive. Two rules settle what is left:

- If moves made on two devices put folders inside each other, the one with the smallest id in the loop is
  shown at the top.
- If two items in a folder have the same name, the one made later is shown with ` (2)`, ` (3)` and so on.

**Removing.** A `p` object is first marked `idle`. New files are never put onto an idle object. After 14 days,
if still nobody needs it, it is dropped and removed. A device that finds a chunk missing that it still holds
writes it again.

**Small files.** Before anything is offered to a place for the first time, the small `p` objects of many files are
written anew as a few full ones, of up to 16 MiB, and the lists that name them as one list with the number of the
first. The old ones are removed from the device after that. What was offered once stays as it is. Small objects that
are at the places already, and ones that hold mostly what nobody needs, are joined later, one step at a time: the new
object is sent and read back from every place, and only then the old ones are marked `idle`, as above. The device
that does it says so in the account data, as `joining: { dev, until }`, so that two do not do the same work.

**Snapshots.** `{ "v": 1, "snap": { device: seq, ... }, "ops": [ ... ] }` holds everything up to those
numbers. The lists it covers may then be removed.

## 6. Shared links

What is shared gets a key of its own: 32 new random bytes instead of `K`. The key is only in the link, after the `#`,
which browsers do not send. A link is `<page>#<kind>.<where>.<id>.<key>`, where `where` is JSON in base64url:
`{h}` a host of one's own, `{g:[owner,repo]}` the branch `shared` at GitHub, `{a}` a release, `{s:1}` beside the page itself.

**Kind 1**, one file of up to 20 MB: an `s` object whose content is JSON with the name and type, one zero byte, and
the file.

**Kind 2**, any number of files and folders of any size: all files lie one after another and are cut into pieces of
2^23 - 8 bytes. Piece `i` is an `s` object named after `BLAKE2b(16, key = link key, "part i")`, so its name says
nothing and nobody can put one piece in the place of another. The object named in the link is the list, in JSON:
`{v: 2, title, made, until, look, cut, parts, files: [[path, size, time, offset]], folders}`. The list is written last.

A large file that already lies at a public storage place need not be copied. Then its row has a fifth field, one entry for
each of its chunks: `[object, offset, stored length, plain length, compressed 0 or 1]`, or a number of bytes that come from
the pieces like everything else. `object` counts in `objects: [[name, key, size]]`, and `key` is `K` from section 3, which
opens that one object. Only an object that holds nothing but the shared files is used, because `K` opens all of it. The
computer that serves the share passes these objects on, still locked. **What this means:** the page stops at its end like
any other, but the object stays at the storage place, so someone who opened the link while it worked and kept its keys
could still fetch and open those files later. They could have saved the files themselves just as well.

A computer that serves a share holds the pieces and the name of the list. It never has the key, so it sees how many
pieces there are and which are fetched, and no name, no type and no content. The zip is made in the visitor's browser.

### What a phone keeps to open by itself

This is no part of the format and never leaves the phone. While somebody is signed in, one box holds the sign-in and the vault
key, locked with a key that the phone keeps for this app and gives to it without a question. That is so with and without a face:
the app opens without asking, and whoever can use the unlocked phone can open it.

With a face, a finger or the code of the phone turned on, there is a second box. It holds the vault key. Its lock is a key pair
in the Secure Enclave of an iPhone or iPad, or in the keystore of Android 11 and later. The public half closes the box without a
question. The private half opens it only after the phone has seen the face, the finger or the code.

Two things take the vault key out of the first box, so that only the second one and the password are left:

- A lock that the person chose, by hand or after a time. The first box then holds the sign-in at the account host, and the
  sign-ins of storage places locked with a key made from the vault key. It does not open a file.
- Signing out. The first box is erased. The phone keeps the account record, which the password and the recovery key open, the
  second box, the files that were there, and what waits to be sent. The sign-in at the host and those of storage places are
  locked with a key made from the vault key. The host is not told, so sending goes on after the files are open again.

"Sign out and forget this phone" erases all of that, and the key pair with it.

The code of the phone opens the second box too, so whoever knows that code can open the files on that phone. A face or finger that
was added or removed ends it: the phone is not asked, and the password opens the files once and makes a new key. The app cannot
see that a code was changed to another code. When the code is removed, or after a copy of the app with another signature, the key
is gone, and the password makes a new one. Before files open with a face, the account host is asked when it can be reached. If it does
not accept the phone any more, or shows another password than the one the phone knows, or does not have the account any more, the face
opens nothing until the password was typed. That password is checked at the host. While the host is away, the password that the phone
knows opens what is on the phone, except when the host showed that it is another one now. The recovery key always opens it. Without a
connection none of this can be known, and the face opens what is on the phone.

On Android 8 to 10, and on phones whose face unlock Android calls weak, the key cannot be tied to the answer. The vault key then
stays in the first box, also after signing out. The phone is asked before the files open, and the app says that the key is not
tied. While files are open, their key is in the memory of the app. A sign-in at a storage place that was begun before the lock, and
files that were picked while the app was away, wait in that memory until the files are open again.

### Links that last

`https://<owner>.github.io/<repository>/<name>/#<key>` is a page in the person's own public repository. `key` is 32
random bytes in base64url. It opens one note, `<name>.txt` on the branch `addresses`, which says where the share runs now:
AES-256-GCM with the key, 12 random bytes in front, the name as additional data, and the content filled up to 1024 bytes so
that its length says nothing. Inside is JSON: `{open, at, to, key, until, watch}`. `to` is the address of the tunnel and
`key` the part after the `#` of the share's own link. The page only ever leads to an address of Cloudflare's free tunnel.

A watcher is a container beside the share that may tell a new address while the app is closed. Its notes lie in a second
public repository, because a key that may write to the first could replace the page and then read the keys of visitors.
It has an SSH key for that one repository, a key that locks its notes, and a signing key (ECDSA, P-256). The note of the
app holds the other halves, so the page follows a watcher only when its note opens, its signature fits, and it is newer. The
watcher never has the key of the link or of the share. Its keys are put into its memory after it starts, so they are in
no image and no setting of the container, and the app takes the SSH key away at GitHub when the share ends.

**What stays readable at GitHub:** the page, the names of the links, and when a note changed.

## 7. How a place keeps the objects

The object is the same everywhere. Only its wrapping differs, and nothing in the wrapping has to be trusted.

- **Docker Hub:** a tag `name.size.digest` for each object, where `digest` is the SHA-256 of the blob. A reader needs the
  list of tags and the blob, never a manifest, so no download of an image is counted. The tag points to an index with a
  small web server for `linux/amd64` and `linux/arm64`, and a third manifest of the kind
  `application/vnd.material-storage.part` with the annotation "Locked part of Material Storage". Older tags
  point to that third part alone and stay valid.
- **More repositories at Docker Hub:** a repository gets no new parts once it has 800 tags, so that it stays below 1000 with
  the record, the lists of changes, and other devices that send at the same moment. The next parts go to the repository
  `<name>_more-2`, then `<name>_more-3` and so on, always to the first one with room. Before the first part goes to
  number `n`, two tags are written, whose blob is the text `material-storage more <user>/<name> <n>` with the name of the first
  repository: `follows.size.digest` in number `n`, and then `more-<n>.size.digest` in the first one.
  - A reader lists the first repository and then each one that a `more-<n>` tag there names. Nobody has to know how many
    there are, and ten repositories take ten lists. If one that is named is not there, or any list fails, the whole list
    is an error. If the first one is not there but number 2 follows it, that is an error too.
  - Names that begin with `l` and `s`, the record, and lists of changes of a hidden drive or private vault are always in the first
    repository, also when it is full.
  - A repository that has tags but not the right `follows` tag belongs to somebody else. Its number is left out, and nothing
    is written or deleted there. Names of further drives end in `-` and letters or digits, never in `_more-<n>`, and the apps do
    not take such a name for a place.
  - The same part may lie in two repositories. Either one is read, and deleting takes both.
  - An app from before this sees only the first repository. So each app that knows more writes `repos: 1` beside its device in the
    account record. While the account has a device without it, new parts go to the first repository, whatever it holds. Parts
    that lie elsewhere already are copied there, and no part is given up until that is done.
- **Quay.io:** the same, but the blob is a tar file with the object as its only entry, because Quay takes only known kinds
  of layers. The object begins at byte 512.
- **Hugging Face:** a file with the name of the object in a private bucket, through the S3 way in.
- **Telegram:** a file with the name of the object in a private group. The record is `record-<rev>.json`, and the highest
  number counts. The invitation to the group is in the locked record, so that another device finds the same group. Nobody
  gets in with it alone. The sign-in itself is on each device and in no record.

## 8. What this does not hide

- How many objects there are, their padded sizes, when they came, and which account put them there.
- Which objects are lists of changes and which are contents.
- A place can hide new objects or bring back old ones. A device notices when a list it has seen is gone or a
  number is missing, and says so. A brand-new device cannot know.
- Changing the password does not lock out a person who already has the vault key.
- Someone who controls the account host can try passwords on its record. That is why the password has to be
  long, and why people can run their own host.
