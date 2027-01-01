# Inner accounts

One sign-in, several separate accounts inside it. For example Home, Work and Photos.

This is a plan. Nothing in it is built yet. Every statement about today's code was read in the branch `work/face-id` at commit `e345f1e`. No test was run and no build was made for this plan. File names with a line number refer to that commit. "JavaScript apps" means the desktop app, the web app and the phone apps, which share `core/`. "The Explorer drive" means the C++ program in `drive/`.

## 1. What a person gets

- One email and password opens everything. So does the recovery key, and so do Face ID and Google where they are set up.
- Inside are one or more accounts. Each has its own name, colour and picture, files and bin, storage places, key and shares. On Windows each can have its own drive letter.
- Two accounts may use the same GitHub or Docker Hub sign-in. They always use different repositories.
- Adding one needs no second email and no second password. With a storage sign-in that is already connected it takes about four taps on a phone.
- Whoever has an account today keeps everything and sees nothing new, except one line, "Add another account", behind the round picture. Nothing is moved, locked again or sent again.

**Words used here.** The *sign-in* is what the email and password open. An *account* is one of the things inside it. The *first account* is the storage a person has today. A *further account* is one that was added. The *record* is the small locked note at the account host that `core/src/record.js` makes.

### What it does not promise

These limits belong in the help text too.

1. **One password is one lock.** Whoever opens the sign-in opens every account in it. Accounts keep things in order. They are not a wall between two people. Two people need two sign-ins.
2. **The first account's key opens the record, and the record holds the keys of the others.** So the first account's key opens everything. The key of a further account opens only that account.
3. **The owner name is public.** Repositories at GitHub and Docker Hub are public, and two of them under one owner can be seen to belong together. What is in them cannot be read. Another GitHub or Docker Hub sign-in avoids this.
4. **Times can give a hint.** Two repositories that change in the same minutes look related.

## 2. Decisions

| Question | Decision | Why |
| --- | --- | --- |
| Where does the list of accounts live? | In the locked `data` of today's record | One place to save, one change number, and no new host feature. Old apps keep fields they do not know |
| What happens to today's storage? | It is the first account, with the same id, key and fields | Nothing has to be moved or locked again |
| Where does the key of a further account come from? | 32 new random bytes, kept in the record | An account can later be moved out or brought in without locking its files again. A key worked out from the first one could not |
| Does the record get a new version number? | No, it stays `v: 1` | Both engines refuse any other number (`record.js`, `format.cpp`), so old apps would lock people out |
| How do further accounts share one sign-in at a place? | Each has its own repository with a random ending | Mixing two accounts in one repository gives errors on every round and stops tidying (`vault.js:306-308`, `335-350`) |
| What marks a repository as belonging to a further account? | A file or tag with another name than today's `record.json` | Released JavaScript apps then refuse that repository by themselves (`github.js:106-109`, `dockerhub.js:77`) |
| Can one place alone bring everything back? | Yes, with the recovery key | Otherwise losing the account host and the first account's places would lose the others |
| Who sends when several accounts have files? | One account at a time | They share limits at GitHub and Docker Hub, and a phone has little memory |
| When is a removed account erased? | Only when a person presses Erase and types its name | A clock must not destroy the only key |
| When does the button appear? | One released version after the apps can read the new fields | A second device is often one version behind |

## 3. What today's code does, and what must be repaired first

These faults exist today. With one account they are rare or small. With several they could lose a key, so they are repaired before anything is added.

| No. | Fault | Where |
| --- | --- | --- |
| F1 | Changing the password, and connecting Google, replace the record in memory but not the opened `data`. Later steps then work with old data | `storage.js:407`, `438` |
| F2 | Moving the account to another host uses the data in memory and does not ask the old host for the newest record. An account added on another device a minute earlier would be lost, with its key | `storage.js:440-446`, `ops.cpp:184`, `account.cpp:86-88` |
| F3 | After a move, both hosts hold a valid record. Another device can go on working at the old one without knowing | `storage.js:440-446` removes the old one only for a device-only account. The C++ move removes nothing |
| F4 | When the account lived on a person's own host and moves away, that host stays a storage place but loses its sign-in, because its entry was saved without one | `storage.js:143`, `440-446` |
| F5 | If the newest record cannot be read, the round goes on and may write an older copy over a newer one at the storage places. Nothing compares the two | `storage.js:251-279`, `drive.cpp` in `talk()` |
| F6 | At Docker Hub the copy with the highest number is read. After a move the number starts at 1 again, so an old `record-57` can keep winning. A failed delete is not reported | `dockerhub.js:40`, `62`, `73`, `places.cpp:144`, `161` |
| F7 | The default repository `material-storage-files` is accepted even if it holds the storage of another sign-in | `github.js:95-113`, `ops.cpp:55`, `places.cpp:186-187` |
| F8 | Removing a place with "clear" deletes every part found there, not only the parts of this storage. The places page of the JavaScript apps never asks for it, but the request exists | `storage.js:526-531`, `ops.cpp:61` |
| F9 | Starting again from a storage place reads the copy of that one place only | `storage.js:424-436`, `account.cpp:80-85` |
| F10 | Connecting a place again replaces its whole entry, so a field added later would be lost | `storage.js:361`, `522`, `ops.cpp:50`, `57` |
| F11 | Each place object has its own pause between requests, and it is made new each time the places are set up. Two repositories of one sign-in would ask twice as fast as intended | `places/web.js`, `talker` |
| F12 | Waiting for a VPN has no end. One waiting account would hold up all the others | `vpn.js`, `open` and `guard` |

What already works in our favour:

- The Explorer drive changes the record by taking all of it, changing one field and writing all of it back (`account.cpp:89`). Its own restart from a place keeps the other fields too (`account.cpp:81-84`). So unknown fields survive. This was read, not tried, and step 1 adds a test.
- The phone, the browser and the computer all keep locked parts under the id of a storage (`phone.js`, `web.js`, `node.js`). Several accounts on one device do not mix.
- Opening with a face, a finger or Google gives the key of the sign-in. Nothing about them has to change.

## 4. The record

### 4.1 New fields inside the locked data

All are optional. None is written until somebody adds an account, changes the look of the first one, or gives the recovery key for 4.4.

```
data = {
  places, off, copies, shares, made,        today: these belong to the first account
  devices, settings, vpns,                  today: these belong to the sign-in

  first:  { name, color, icon, pic, at },
  inner:  [ { id, vk, rev, at,
              name, color, icon, pic,
              slot,                         the lock of 4.3, made once
              state, stateAt,               absent, "aside" or "ending"
              wish,                         a place that still has to be connected
              data: { places, off, copies, shares, made } } ],
  ended:  [ [ id, time ] ],                 accounts that were erased, kept for good
  lines:  [ hash, ... ],                    earlier records of this sign-in, see 4.5
  out:    { k, of }                         see 4.4
}
```

- `id` comes from `newId()` and is the vault id of that account. `vk` is 32 random bytes. Everything in sections 1 to 6 of `VAULT-FORMAT.md` then applies to that account unchanged, with `vk` as its vault key.
- The field is called `vk` and never `key`. `withoutSignIns` removes every field called `token`, `secret`, `password`, `refresh` or `key` at any depth before a copy goes to a storage place. Under the name `key`, the key would be missing from exactly the copy that is needed after a loss.
- `name` has 1 to 40 characters and is different from the others, ignoring case. `pic` is a WebP picture of at most 2,048 bytes. Without one, the icon and colour are shown.
- `rev` of an account goes up by one with each change to that account.
- Settings, devices and VPN files stay with the sign-in.

### 4.2 Limits

Both hosts refuse records above 200,000 characters (`firebase/firestore.rules`, `host/src/accounts.js`). Settings alone may have 200,000 characters today (`storage.js:363`), and 50 VPN files can be kept. So:

- At most 12 accounts, counting those that were put aside. The check is made inside the change itself, so two devices cannot pass it together.
- A change that would bring the record above 190,000 characters is refused with words that say what takes the room: VPN files, shares, settings or pictures. Removing something always works.
- **Padding.** The text of `data` is filled up with spaces at its end to the next 8 KiB before it is locked, unless that would pass the limit. This is done for everybody. Adding an account is then not visible as a jump of a typical size. JSON allows spaces at the end, so released apps should read it. Step 2 proves this for the three readers.

### 4.3 The copy at a further account's storage place

The first account keeps its copy exactly as today. A further account gets this at each of its places:

| Place | Name |
| --- | --- |
| GitHub, folder | `account.json` |
| Docker Hub | tag `account-<number>-<size>-<digest>`, without dots |

```
{ v: 2,
  vault: <the id of this account>,
  rev:   <its own rev>,
  slots: { inner: <slot> },
  data:  <locked with this account's own record key>,
  all:   <see 4.4> }
```

- `data` holds the account's look, places, resting places, number of copies, shares, and `by`, the short hash of the sign-in's record line. All sign-ins at places are removed first, as today.
- Nothing readable in it names another account or the sign-in.
- It is written before the first part, so a repository is never without its mark.

### 4.4 Getting everything back from any one place

Let `R` be the recovery key.

- `out.k` = hash of 32 bytes over `"ms1 recovery inner"` and `R`. It is kept in the record, so no device has to ask for the recovery key each time.
- `out.of` is a short hash of the recovery slot that it belongs to. If an old app moves the account and makes a new recovery key, the two no longer match, and the app asks again.
- The lock `slot` of an account holds its `vk`, locked with a key made from `out.k` and its id, with the additional text `ms1 slot inner <id>`.
- `all` is a box locked with another key made from `out.k`. It holds the id and key of the sign-in, and for each account its id, key, look and places without sign-ins. It is filled up to steps of 16 KiB. It is written again only when an account or place is added, changed or removed.

So the recovery key and the repository of Work bring back Home, Work and Photos. The key of Work alone opens neither `slot` nor `all`.

**People who have an account today.** The app does not know their recovery key. When they add their first further account it asks for the key once and explains why. "Later" is allowed. Until it is given, the account page says: "Only your sign-in and the storage places of Home can open Work." New sign-ins, and sign-ins that were recovered or moved, have the key at hand and need no question.

### 4.5 Which copy is newer

The change number alone cannot answer this, because it starts again at 1 after a move or a restart. The recovery slot can. It is made new with random bytes each time, so it names one line of records. `lines` keeps the hashes of the earlier lines of this sign-in.

Before writing any copy, an app must have read the newest record from the account host in that same round. Then it reads what lies at the place:

1. **Same line.** The higher number wins. If the place has the higher one, nothing is written and the record is read again.
2. **An earlier line of ours, or a line that holds nothing we do not know.** It is replaced.
3. **Another line that holds an account we do not know.** That account is taken into the record, unless it is in `ended`. Then the copy is replaced.
4. **Another line that holds places we do not know.** Nothing is written. The place says that another sign-in uses this storage too, and offers "Use this one".

At Docker Hub the new copy gets the highest number found there plus one, while the number inside stays the real one. Released readers take the highest number, so they find the right copy. A failed delete or write is shown at the place and tried again.

## 5. Storage places

### 5.1 Names and claiming

The repository of a further account is called `material-storage-files-` and five random letters or digits, for example `material-storage-files-k7m2q`. It never uses the plain default name, a number that counts accounts, or the name of the account.

A place is claimed in this order:

1. Save the name in the record. Inside the change, compare it with all places of all accounts, also those put aside or being erased. GitHub names are compared without regard to case.
2. Make the repository.
3. Write the mark of 4.3 and read it back.
4. Only then send parts.

Stopped after any of these, the next round goes on from there. If a place cannot be made, for example because the device is offline or the sign-in may not make another repository, the account exists all the same and keeps its files on the device. `wish` says what is missing, and the app offers to try again or to use another sign-in.

### 5.2 Is this place ours?

Both engines check this before a place is used for the first time and before anything is cleared:

| Found there | Result |
| --- | --- |
| Nothing | Claim it |
| The copy of this account | Use it |
| The copy of another account of this sign-in | Refuse, and name that account |
| The copy of somebody else | Refuse: "This repository holds another storage. Choose another name." |
| Parts without any copy | Try to open the first frame of one list. Use the place only if it opens |

People who already have two storages in one repository are not locked out. The check above applies to new places. Where a mixed repository is found, lists that open with the key of another account of the same sign-in are skipped without an error, and the app offers to move the two apart.

**Clearing** a place deletes only names that this account's own lists know, or parts whose first frame opens with its key. What else lies there is counted and reported. It stays.

### 5.3 Each kind of place

| Kind | Further accounts |
| --- | --- |
| GitHub | Own repository. Public, as today |
| Docker Hub | Own repository |
| Folder | Own folder. The real path is compared. A folder inside another account's folder is refused, also the other way round |
| Radicle | Linux only, as today. One per account. Its node runs only while that account is sending |
| Own host | Needs a newer host, see 5.4. Until then: "Your host needs an update for this" |

### 5.4 Own hosts

Today a host keeps all parts of one user in one flat store, under `/api/v1/parts`. A newer host answers `spaces: 1` in `about` and offers `/api/v1/spaces/<random id>/parts`. The limit of a user counts all spaces. The place entry keeps `space`, and its id includes it. Connecting the host again keeps the field (F10). The first account stays in the flat store.

### 5.5 Shared limits

The waiting time and the pause after a "slow down" answer belong to the storage sign-in, not to the place object. A new small module `places/pace.js` keeps them, found by kind, address and user. All accounts that use the same sign-in share one.

## 6. The engine

### 6.1 Parts

- `core/src/storage.js` stays the sign-in: host, record, password, recovery, lock, VPN, devices, settings and the turns of 6.3.
- New `core/src/space.js` is one account: its vault, places, sending, jobs, shares and web downloads. `storage.js` makes one for each account that is open.
- An account changes its own part of the record through one function that finds the account by id in the newest record, each time it tries again. It never writes back a list it read earlier.

### 6.2 Every request says which account

Every request, answer, event, job and local row about files carries `in`, the id of the account.

- With one account, `in` may be missing. Old calls go on working.
- With two or more, a request about files without `in` is refused with the code `which-account`. It is never guessed. A guess could put a private file into Work.
- The screens keep answers under a key that includes the account. Today the keys are plain, such as `everything` or `folder <id>` (`ui/src/files/state.ts`), so a late answer could show in the wrong account.
- Addresses of pages and remembered tabs include the account too.

### 6.3 Taking turns

One account sends at a time. The one on the screen goes first. Then comes the one that has waited longest. The turn can change between two parts. This needs a new check inside `vault.sync`, which today goes from one part straight to the next. Waiting for a VPN, for a pause or for the network gives the turn back.

A computer keeps an account open while it has a drive, a job or a live share. A phone or browser keeps at most two open and closes the other after its work is saved. No code for sending in the background was found in `phone/`. On a phone, files of every account are sent only while the app is open, as today, and the account list shows what still waits.

### 6.4 On the device

| Row | Content | Readable while locked |
| --- | --- | --- |
| `me` | As today, plus the plain ids of all accounts kept here | yes |
| `shown` | The account that was open last | yes |
| `waits <id>` | Whether files are only on this device. Written with each save. Missing counts as "yes" | yes |
| Existing drawers such as `web <id>` | As today, each locked with the key of its account | content no |

The ids are random. Names stay locked. The list is needed because the sign-out button also exists on the lock screen, where the record is closed.

### 6.5 Lock and sign-out

- **Lock** stops the running turn and every waiting one, closes all accounts, and forgets all keys.
- **Sign-out** first sends what waits in every account, not only the one on the screen. It then names the accounts that still have files only here. Today it looks at the shown places only and skips sending while locked (`ui/src/files/auth.ts`). On the lock screen it uses the rows above and warns.
- After that it removes the parts and drawers of every account. A sign-in that lives only on this device keeps its files, as today.

### 6.6 Putting aside, restoring, erasing

1. **Put aside.** The account leaves the list and its drive is taken off. Nothing is deleted. It can be restored at any time and has no end date.
2. **Erase.** A person opens "Accounts put aside", presses Erase, reads what will go, and types the name. First `ending` is saved. From then on it cannot be restored. Then its places are cleared as in 5.2. Last, the entry with its key is replaced by a line in `ended`.
3. Stopped half way, any device that is signed in to those places goes on. If a place cannot be reached, the account stays at "Being erased" with the reason, and the person may choose to finish without that place.
4. **Another device with files that were never sent** keeps them and the key on that device, and asks: save them, move them to another account, or erase them.

The app says what it cannot remove: the empty repository, parts at Docker Hub if the sign-in may not delete, everything at Radicle, and older copies in the history of a GitHub repository. All of it stays locked.

The first account can be renamed and emptied. It cannot be erased, because its key is the key of the sign-in.

### 6.7 Between accounts

Moving a file to another account opens it, locks it with the other key and sends it again. The original goes to the bin only when the copy is safe at a place and only if the original did not change meanwhile. The job goes on after a restart. Shares do not move with a file.

## 7. Drives

**Before the account switch appears on any screen**, everything that works outside the window must belong to one fixed account. Today `desktop/src/engine.mjs:31-34` gives the drive and the outside editor "the storage that is open now". If a person switched from Work to Home while a Work document was open in Word, saving would find no such file and return without a word (`desktop/src/outside.mjs`, `save`). The edit would not be stored.

The drive, the outside editor, `app://files/` previews, live shares and downloads each keep the account they were started for.

**Windows, desktop app.** One server, port, secret address, letter, label and temporary folder per account that has a drive. The label is the account's name.

- Choosing a free letter leaves out all letters of this app. Asking Windows about a letter that this same program serves would wait for itself. Today only one such letter is left out.
- The label that is written to the registry is removed when the drive is taken off. Today it stays.
- A new account gets no drive by itself. A switch on its page turns it on and remembers the letter.

**Linux.** One folder per account. The first stays `~/Material Storage`. Each gets its own folder for open files. Today all would share `drive-open`, which is deleted at every start and stop.

**The Explorer drive** shows the first account only at first, and says so when there are more. It has one session, one folder and one registration with Windows (`drive.cpp`, `disk.cpp:57`, `machine.cpp:45`). Later it gets one folder per account. Its registration id must then contain the account, and the existing one must stay as it is, or Windows would drop the files it already shows.

**Files on iPhone** (`FILES-APP-PLAN.md`) is not built. When it is, each account gets its own location, index and key. It should be designed that way from its step 6 on.

## 8. Screens

English and Cantonese, as everywhere. Boards in `design/` come first.

- **One account:** nothing changes, except "Add another account" behind the round picture and on the account page.
- **Adding:** picture, "Add another account", a tile (Work, Family, Photos, School, or a name of one's own), Add. The sheet already chose a new repository at the GitHub or Docker Hub sign-in that the shown account uses, and says so in one line. Below it: "Anyone can see that both repositories belong to the same owner. Nobody can see what is in them." and "Use another sign-in". The first time, the sheet also asks what to call the existing account, with "Home" filled in, and for the recovery key (4.4).
- **Switching:** the round picture shows the account. Tapping it opens the list with names, pictures, and what each is doing or waiting for. On a wide window the list can stay open at the side.
- **Everywhere else** the account is named when it matters: in jobs, messages, the share sheet, "Save to", sign-out, the storage places page and the drives page. A message about a file of Work says Work.
- **Words.** With one account the texts stay as they are. With more, "account" is what is inside, and "sign-in" is the email and password.

## 9. Build steps

Each step is merged by itself, and its tests run in the repository's GitHub workflows. Steps 1 to 9 show nothing new, apart from better messages where a fault of section 3 was hidden. Work begins after `work/face-id` is merged, because it changes the same file.

### Step 0. Keep an old app for the tests
- **Do:** a script that takes `core/` from one fixed released commit with `git archive`, and starts that engine in tests.
- **Tests:** the old engine creates, opens and changes an account against the stand-ins for GitHub, Docker Hub and the hosts.
- **Done means:** any later test can run "old app" and "new app" against the same account. If the old commit is missing, the test fails and does not skip.

### Step 1. Repair today's faults
- **Do:** F1 to F10 in `core/`, and F2, F3 and F5 to F10 in `drive/engine/`. A move reads the newest record inside the line in which writes wait, refuses if the old host cannot be read unless the person agrees, and leaves a mark `moved` in the old record. The old host's sign-in is kept for its place. Copies follow 4.5. Places follow 5.2.
- **Tests:** two devices, one adds a place while the other moves the account. A move with the old host offline. A device that is still at the old host. Docker Hub with `record-57` before a move. A delete that is refused. A repository of another sign-in, for both engines. Clearing a repository with foreign parts. A restart when two places hold different copies. The Explorer drive changes a record with an unknown field `inner`, and the field is still there, also after a move, a password change and a restart.
- **Done means:** each test fails on the old code and passes now. Ordinary use looks the same.

### Step 2. The format
- **Do:** section 8 of `VAULT-FORMAT.md`, reading and writing of 4.1 to 4.5 in a new `core/src/inner.js`, padding in both engines, and examples in `core/test/vectors.json`.
- **Tests:** `second-reader.py` opens the examples without using our code. The old engine and the Explorer drive read a padded record. The record stays within its limit with 12 accounts with pictures. The key of a further account opens neither `slot` nor `all`. A search of every copy finds no id of another account in readable form. `vk` is still in the public copy of the first account.
- **Done means:** the document alone is enough to write a reader. No app writes the new fields yet.

### Step 3. Shared pace
- **Do:** `places/pace.js` (F11), and waiting that gives way (F12).
- **Tests:** two repositories of one sign-in, with the times of all requests measured at the stand-in. A "slow down" answer to one pauses the other. Setting up the places again does not forget the pause.
- **Done means:** the number of requests per minute is the same for one and for three repositories.

### Step 4. Split the engine
- **Do:** move what belongs to one account from `storage.js` to `space.js`. No change in behaviour.
- **Tests:** all existing tests, unchanged. A new test opens two accounts in one process and checks that no state is shared: places, trouble, jobs, batch and counters.
- **Done means:** `storage.js` names no single vault any more, and no existing test was edited to pass.

### Step 5. Say which account
- **Do:** `in` on everything (6.2). Bind the drive, the outside editor, previews, live shares and downloads (section 7).
- **Tests:** one test goes through the list of all requests and fails if a new one was not sorted into "sign-in" or "account". With two accounts, every account request without `in` is refused. A document opened from Work, then a switch to Home, then a save: the new version is in Work. A late answer for Work does not appear in Home. Closing one account stops only its own shares and drive.
- **Done means:** no code outside `storage.js` asks for "the open storage".

### Step 6. Add, list, change, claim
- **Do:** the requests `accounts.list`, `accounts.add`, `accounts.change` and `accounts.show`, and claiming (5.1). The requests are hidden behind a test switch.
- **Tests:** stop after each of the four claiming steps and start again. Two devices add at the same moment: both accounts exist. Two devices add number 12: one is refused. Offline: the account exists and connects later. A sign-in that may not make repositories. The old app is pointed at the repository of a further account and refuses. A full record gives the right words.
- **Done means:** after any stop there is no account without a key, no repository without a mark that the app does not know of, and no two accounts at one place.

### Step 7. Turns, lock and sign-out
- **Do:** 6.3 to 6.5.
- **Tests:** three accounts with files, in the right order, and no account waits for ever. A large file in Photos gives way to a small one in Work between two parts. A VPN that never connects in front of a folder place that needs none. Lock during each stage of sending: no key and no name is left in memory that the test can reach. Sign-out with files waiting in an account that is not on the screen, both open and locked. Afterwards no part and no drawer of any account is left. A device-only sign-in keeps all of them.
- **Done means:** signing out never loses a file without naming its account first.

### Step 8. Copies and recovery
- **Do:** 4.3 to 4.5 switched on for further accounts, and recovery from any place in `core/` and in the sign-in screen.
- **Tests:** the account host is gone. For each place of each account in turn: this place and the recovery key bring back all accounts with the same files. The same after the recovery key was changed by a move. An old app moves the account: the new app notices and asks for the key. Two sign-ins made from one place. An erased account does not come back from an old copy. Without the recovery key, the line that says so is there.
- **Done means:** the sentence "any one place and your recovery key bring everything back" is true for every kind of place that can be written to, or the screen says where it is not.

### Step 9. Put aside, restore, erase
- **Do:** 6.6.
- **Tests:** stop after every single delete and go on from another device. A place that cannot be reached. A device that was offline for a month with files never sent. Erasing one of two accounts at the same GitHub sign-in leaves the other one untouched, byte for byte.
- **Done means:** no path leads from "put aside" to "erased" without a person typing the name.

### Step 10. Release the readers
- **Do:** release steps 1 to 9 in all apps, without the button. The Explorer drive says "This drive shows Home. Your other accounts are in the Material Storage app." when it finds more.
- **Tests:** a released build of each kind opens a sign-in with three accounts that a test made, changes something in the first account, and all three are still complete.
- **Done means:** the version is published for every platform and can be downloaded.

### Step 11. Screens, and the first visible release
- **Do:** section 8, boards first. Search, command palette and help included.
- **Tests:** add an account by touch at 360 pixels wide, counting the taps: at most four after the first time, with a connected sign-in. Keyboard and screen reader. Both languages without cut-off text. With one account, comparison pictures of the existing screens differ only where "Add another account" was added. Messages name the right account.
- **Done means:** on a real iPhone, a real Android phone and a Windows computer, a second account is added, gets a file, and appears on the other two with that file. The help pages say what section 1 says, including what is not promised.

### Step 12. A drive for each account
- **Do:** letters, labels and folders on Windows and Linux (section 7).
- **Tests:** three drives at once with a file written to each at the same time. Restart: each gets its letter back. The letter is taken by a USB disk: the drive gets another one and says so. Signing out removes all letters and all labels. Choosing a letter never waits for our own server.
- **Done means:** on a real Windows computer, three letters show three sets of files, and after sign-out nothing of them is left in Explorer.

### Step 13. Own hosts
- **Do:** 5.4 in `host/` and `core/`.
- **Tests:** an old host with a new app gives the sentence, not an error. A new host with an old app works as before. Two spaces do not see each other. The limit counts both. Connecting again keeps the space.
- **Done means:** a further account can live on a person's own host alone.

### Step 14. Move and copy between accounts
- **Do:** 6.7, with "Move to another account" in the file menu.
- **Tests:** stop at each stage. The original changes during the copy. No room. A folder with 1,000 files. The original is never binned before the copy is safe.
- **Done means:** after any stop, each file is complete in at least one account.

### Step 15. Search in all accounts, and sharing into the app
- **Do:** a switch "All accounts" in the search, with the account named at each result. When another app shares a file into this one, the person chooses the account. The last choice is offered first.
- **Tests:** an account that is not open is opened for the search and closed again. On a phone never more than two are open. A file never goes to an account without the choice being visible.
- **Done means:** a person who forgot where a file is finds it with one search.

### Step 16. Bring in an existing second sign-in
- **Do:** for people who already made two sign-ins. They type the second email and password once, and its storage becomes an account here with the same key and places. The old sign-in is closed only after a place copy was written and read back.
- **Tests:** stop at each step. The second one has further accounts of its own. The same storage is already here. Too many accounts.
- **Done means:** no file is sent again, and nothing is closed before it opens here.

### Step 17. The Explorer drive shows every account
- **Do:** one folder and one registration per account. The existing one keeps its id.
- **Tests:** an update from the released version keeps every file that is already on the disk. Two accounts with the same file names. Signing out removes all registrations.
- **Done means:** on a real Windows computer with the released version installed, the update changes nothing for one account and shows a folder each for three.

### Step 18. Files on iPhone
- **Do:** follow `FILES-APP-PLAN.md` with one location per account.
- **Tests:** those of that plan, with two accounts: locking removes both, and putting one aside removes only that one.
- **Done means:** both appear by name in the Files app, and neither shows the other's files.

Steps 12 to 18 do not depend on each other, except that step 18 also needs the proofs in its own plan.

## 10. Risks that remain

1. **Old apps.** An app that was not updated for a long time shows only the first account. In the cases of step 1 it still has today's faults: it can write an older copy to a storage place, or lose an account when it moves the sign-in. The new apps notice and repair a copy. They cannot repair a move that lost a key if no storage place had a newer copy.
2. **Everything hangs on one record.** It was small before. Now it holds the keys of several accounts. Copies at every place and the recovery key are the protection, so a further account without any storage place must be shown clearly as not safe.
3. **No recovery key given.** People who press "Later" can lose further accounts if the account host and all places of the first account are gone.
4. **Linking.** The same owner, similar repository names and similar times show that accounts belong together.
5. **History at GitHub.** Older versions of the copy stay in the history of the repository after an erase. They are locked, but whoever has an old recovery key can still open them.
6. **Two apps claim at the same second.** GitHub and Docker Hub offer no lock. Random names make a clash very unlikely, and reading the mark back finds it, but there is no proof against it.
7. **Limits of free services.** More accounts at one sign-in share the same limits. They do not get faster, and heavy use can still be slowed down or stopped by the service.
8. **Memory on phones.** Two open accounts with many files have not been measured.
9. **The size of step 4.** `storage.js` is one large closure. Splitting it is the step most likely to break something quietly, which is why it changes nothing else.
10. **Not tried.** This plan rests on reading. In particular, the old apps with padded records, several network drives from one program on Windows, and several Radicle nodes on one computer are not proven until their tests run.

## 11. Choices only the owner can make

| No. | Choice | Proposal |
| --- | --- | --- |
| 1 | The words | "Account" for what is inside, "sign-in" for the email and password |
| 2 | How many accounts at most | 12 |
| 3 | Should an account that was put aside be erased by itself after some time? | No. Only when a person erases it |
| 4 | Is it acceptable that anyone can see two repositories with the same owner? | Yes, with the sentence on the sheet and the offer of another sign-in |
| 5 | Ask existing people for their recovery key when they add their first account? | Yes, once, with "Later" and a lasting line on the account page |
| 6 | Which account opens first on a phone? | The one that was open last |
| 7 | Own hosts before or after the first visible release? | After. Before, if most people who matter here run their own host |
| 8 | Wait one released version between step 10 and step 11? | Yes, at least two weeks |
| 9 | May the first account be erased? | No. It can be emptied and renamed |
| 10 | Should one account be lockable with a PIN of its own? | Not now. It would look like a wall that it is not, because the sign-in opens all keys |
| 11 | Does a new account get a drive letter by itself? | No. One switch turns it on |
