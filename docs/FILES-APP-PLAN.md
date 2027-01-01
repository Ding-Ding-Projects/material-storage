# Material Storage in the Files app: the plan

Nothing was built or run when this plan was written. Steps 1 to 4 and the example of step 5 are built since then, and what they proved wrong is corrected here. No real iPhone has run any of it yet, and nothing was signed by Apple or sent. Paths are relative to the checkout. "Proposed" marks names and numbers chosen here.

## 1. The decision

| Part | Choice |
|---|---|
| Reading engine | Native Swift, with libsodium's C library. No JavaScriptCore. |
| What the extension knows | A sealed index written by the app. It never sees the vault key, the password, the account session or a storage sign-in. |
| Where bytes come from | Public addresses only: GitHub release files, Docker Hub blobs, Radicle. |
| Files already on the phone | Stay where they are. Nothing is moved or deleted. |
| Paid build only | A second Xcode project, `phone/ios/TestFlight/`. `App.xcodeproj` is not edited. |

**Why not JavaScript in the extension.** An Apple engineer states a 20 MB limit (https://developer.apple.com/forums/thread/739839). A WebKit engineer says JSContext on iOS cannot run WebAssembly (https://bugs.webkit.org/show_bug.cgi?id=265151, from 2023). JavaScript would only save rewriting small read requests. The existing GitHub client also deletes unfinished uploads when it lists with a token (`core/src/places/github.js:27-30`), so it must not run there.

**Why public addresses are enough.**
- GitHub: private repositories are refused (`github.js:104`), and a public address already exists (`github.js:63`).
- Docker Hub: parts are meant to be in a public repository (`core/src/places/dockerhub.js:2-3`), and it also has `publicAt`. The app tests each place once without a sign-in before listing its files as openable.
  Even for these it wants a pass that it gives to anybody: the first answer is 401 and says where to get one. The reader does that, and sends the pass to no other host.
- Radicle: read without a sign-in (`core/src/places/radicle.js:25-33`). It hands out whole parts of 3 MiB and knows no ranges, so the reader fetches every part that a range touches.

**What the owner gets.** A location "Material Storage" in Files with folders, names, sizes and dates. Any file whose parts are at a public place opens and downloads.

**What step 1 does not do.**
- Files that exist only on this phone or only on an own host are shown but cannot be opened.
- Files already on the phone are downloaded again when opened in Files.
- Changes from other devices appear after the app has run.
- Opening always fetches the whole file (https://developer.apple.com/forums/thread/776780).

## 2. How it works

**Index**
- One read-only SQLite file in `group.dev.dingding.materialstorage`. Every row is sealed with AES-GCM, which the app already uses (`StoragePlugin.swift:85`).
- Item row: random id, parent, change number, sealed name, size, date and version.
- Chunk blocks of 256 entries: every copy of each chunk as object, offset, stored length, plain length, compressed yes or no, and chunk name.
- Object row: that object's own key (`core/src/object.js:16`), its size and its public addresses. The chunk-check key is stored once.
- Rules: use `tree.where()` for every chunk, not `vault.lies` (`core/src/vault.js:187-192` skips many objects). Leave out everything for which `tree.inTrash` is true.
- The app keeps a private working copy and compares it with the tree. It then publishes a complete new file by rename. The extension opens it as unchangeable, so no database lock is shared. Apple's SQLite stopped reading an index while another took its place, so the reader opens a copy of its own. The copy shares its blocks with the original (`COPYFILE_CLONE`) and is deleted when it is closed.

**Key**
- A new random key at every unlock, in a new keychain item whose access group is the App Group. Apple allows an App Group name for this (https://developer.apple.com/documentation/security/sharing-access-to-keychain-items-among-a-collection-of-apps).
- Readable only while the phone is unlocked. The existing `box` item (`StoragePlugin.swift:71`) is untouched and unshared.
- Key, index file name and Files location all carry the same random run id. If they do not match, the answer is "try again", never "file deleted".
- This key opens every file in the index. It protects the account and sign-ins, not the files, if the extension itself were broken into.

**End time**
- While open, the app keeps renewing an end time. Proposed: 1 hour after the app was last used, or the app's own lock time if that is shorter.
- Afterwards the extension answers `notAuthenticated`, which makes the system show an alert (https://developer.apple.com/documentation/fileprovider/nsfileproviderreplicatedextension/fetchcontents(for:version:request:completionhandler:)).

**Lock and sign-out**
1. Delete the shared key.
2. Delete the index.
3. Remove the location with `removeAll`, described as "Deletes all items in the domain" (https://developer.apple.com/documentation/fileprovider/nsfileprovidermanager/domainremovalmode).

**Opening a file**
1. Join neighbouring chunks into ranges of at most 16 MiB (proposed), one range at a time, each downloaded to disk with a download task. Data tasks let up to 22 MiB pile up in memory (run 53113771388). Apple's downloader can leave its temporary file after a stop, so the reader deletes those when no download runs.
2. Unlock one 256 KiB frame at a time, inflate, append, and check the hash at the end of each chunk. What a damaged chunk wrote is cut off again.
3. Each object's first 24 bytes hold its salt (`object.js:53`). They are fetched once per object.
4. Accept status 206 only with the right `Content-Range`. If a server sends the whole object, cut out the right part, as `github.js:60` does.
5. If a copy is damaged, try the next copy, as `vault.js:113-121` does.

## 3. Steps

Each step can be merged by itself. Steps 1 to 6 change nothing a user can see.

### Step 1. Shared test examples
- **Files:** `core/test/make-vectors.mjs`, new `core/test/reader-vectors.mjs`, `core/test/reader-vectors.json` and `core/test/reader-vectors.test.mjs`.
- **Content:** an object with several frames, a chunk across a frame edge, a chunk in the last frame, one compressed and one plain chunk, an empty file, and two copies with the first one damaged. Wrong cases: changed byte, swapped frames, wrong last-frame mark, short answer, wrong key, wrong chunk name.
- **Proof:** the existing "Checks" workflow, which runs for main and pull requests, and `files-engine.yml`, which also runs on the branch. The test fails if the core's output changes. Compressed bytes are not made again for the comparison, because two versions of Node may compress differently; the stored ones are locked again and compared.

### Step 2. The Swift reader
- **Files:** new package `phone/ios/FilesKit/` (frames, chunks, index reader, downloader, tests), new `.github/workflows/files-engine.yml` on `macos-latest` without secrets, and the licence list.
- **Library:** swift-sodium 0.12.0, commit 19d6edbb70bce36891993518cd399a043153007a, product Clibsodium only (https://github.com/jedisct1/swift-sodium). Inflate with Apple's `COMPRESSION_ZLIB` (https://developer.apple.com/documentation/compression/compression_zlib).
- **Proof on GitHub's Mac:**
  - Every example opens byte for byte, and every wrong one is refused.
  - A local test server covers: range ignored, 404, 429, a cut connection, and a redirect to another host. No sign-in is ever sent.
  - A 300 MiB and a 4 GiB output have the right SHA-256. Memory growth stays under 4 MB for one file, and the second half of the 4 GiB needs no more than the first. Two files at once took about 7 MiB; that is reported, and the phone decides in step 5.
  - Cancel and a full disk leave no partial file.
- **Left for later:** the list of changes and deleted items that the system asks for comes with steps 6 and 8.

### Step 3. The second Xcode project, with an example vault only
- **New in `phone/ios/TestFlight/`:** `TestFlight.xcodeproj` with a shared scheme, `App/` (`FilesPlacePlugin.swift`, `ExamplePlace.swift`), `Files/` (the extension and the example), `FilesTests/`, and for both the app and the extension an entitlements file that contains only the App Group and a privacy manifest. `make-example.mjs` makes the example with the core, and `core/test/files-example.test.mjs` opens it again.
- **Targets:** `AppTestFlight` uses the same source files as the normal app by relative path, with bundle ID `dev.dingding.materialstorage`, product name `App` and the flag `FILES_PLACE`. `Files` has bundle ID `dev.dingding.materialstorage.files`. `FilesTests` runs inside the app and compiles the files of the extension itself, because a program cannot import an extension. It takes FilesKit from the app: Xcode refuses to link a static library twice, and a shared framework of it lacked libsodium (runs 53116094456 and 53116818630). So FilesKit is always static, and the test build sets `ENABLE_DEBUG_DYLIB=NO`.
- **Extension Info.plist:** extension point `com.apple.fileprovider-nonui`, `NSExtensionFileProviderDocumentGroup`, and `NSExtensionFileProviderSupportsEnumeration` = true (https://developer.apple.com/documentation/bundleresources/information-property-list/nsextension/nsextensionfileprovidersupportsenumeration).
- **Privacy reasons:** C617.1 for file details in both parts. E174.1 for free space only in the extension, which looks before it downloads; the app does not ask for it (https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons).
- **Shared file changed:** `phone/ios/App/App/CapacitorView.swift` only, with one plugin registration inside `#if FILES_PLACE`.
- **New guard, `scripts/check-ios-targets.mjs`:** fails if the two apps' sources, resources or settings differ, or if `App.xcodeproj` mentions the flag, the group, libsodium or the extension.
- **Free .ipa:** keep the PlugIns check in `phone-release.yml`. The same script searches the finished app for the group name, libsodium and the reader. It leaves out the web pages, which have a libsodium of their own. In `files-engine.yml` the same search has to find all three in the TestFlight app, or it would prove nothing.
- **Proof on GitHub's Mac:** both apps build. `phone/scripts/try-ios.sh` passes on both, so its personal re-signing is also tried on the new app. In the simulator, tests call the extension's classes directly. Adding the location in the simulator is tried and reported but does not decide the result, because one developer saw it refused there (https://developer.apple.com/forums/thread/710116).

### Step 4. Signing and sending
- **Files:** `.github/workflows/testflight.yml`, `docs/TESTFLIGHT.md`, `phone/scripts/testflight-files.sh` (builds, signs ad hoc, looks at the finished file) and `phone/scripts/try-testflight-files.sh` (tries that look).
- **New choice when starting it:** `release` (default, exactly today's path) or `files-test` (builds `AppTestFlight` from main). This is needed because the workflow otherwise builds only the newest release tag. `files-test` has two jobs of its own, `archive-files` and `send-files`, so the jobs of a release stay as they were, apart from the line that leaves them out of a trial. The trial has the version of the newest release and a build number above it, so the next release goes over it.
- **Archive job, no secrets of Apple:** check that the extension is there, is arm64 and has the same version numbers. Then sign ad hoc: the frameworks first, because a signature holds the ones inside it, then the extension and last the app, both with their entitlements. The answer about encryption goes into the app before that. Other projects report that the group is otherwise lost silently (https://github.com/Nicolapps/let-it-go/pull/5, not an Apple source).
- **Send job:** export once to a file. Read the entitlements and the profile of the app and the extension, in a step that gets no secret. Stop if the group is missing. Compare the checksum and upload that same file with `altool`, which Apple lists as an upload tool (https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/). The key options are the ones that `altool` of Xcode 26.6 names itself: `--api-key`, `--api-issuer` and `--p8-file-path`. `files-engine.yml` asks it again on every change. Whether Apple takes the file this way, only the first run shows.
- **Proof on GitHub's Mac:** the ad hoc signing and the "group missing" stop run in `files-engine.yml` on every change, with the same script. One right file passes and twelve wrong ones are each stopped for their own reason; Apple's profile is a stand-in there. In run 53137512345 Xcode, asked to export without an account, noted the group for both parts and then stopped for want of profiles. The same archive without the ad hoc signature had no group anywhere in those notes. So the signature is needed, and Xcode takes the group from it. Real signing is proved only by the first `files-test` run.

### Step 5. First proof on the iPhone: a gate
No account, vault, real key or moved file is involved. A hidden switch adds "Material Storage (example)" with:
- `hello.txt` with known words
- `big.bin`, 1 GiB, and `big-2.bin`, 512 MiB, made from a few locked example objects read many times. There are two, because two have to open at once. The objects lie in the extension, 3.4 MB, so FilesKit knows one more kind of address: here, in a folder of its own program.
- a folder with 5,000 entries
- `from-the-internet.bin`, one 16 MiB range downloaded from an existing public release file of this project. It is not locked, because nothing locked is public there.
- `report.txt`: iOS version, whether the group and the shared key can be read and if not the error number, the extension's own measured memory (idle, listing, peak), times, how many files opened at once and whether each SHA-256 was right. It is shown even without the group or the key, and the app can send it too. It does not use `os_proc_available_memory`, which returns 0 outside an app (https://developer.apple.com/documentation/os/os_proc_available_memory).

**The hidden switch:** hold three fingers on the app for two seconds. A menu adds the example, takes its key away, sends the report or removes the example.

**Built before the iPhone:** all of the above, with tests that call the extension's classes in the simulator: 5,000 entries in 26 pages, both large files at once with the right SHA-256, the range from GitHub, no key, a wrong or missing list, a stop, and refused changes. Memory in the simulator rose by 2 MB with both files open. That says nothing about the limit on a phone.

**The location in the simulator** (runs 53126285978, 53127183428 and 53129921508): iOS takes it. Twice it was switched off at first and once on, so the menu says how to switch it on and the report says whether it is. With Apple's right for trials, `com.apple.developer.fileprovider.testing-mode`, given to that one build only, iOS starts the extension as a program of its own. There it reads the group and the key, lists the first folder, and has about 11 MB at the start and 11.7 MB after the list, as a debug build. That is close to the 14 MB below, so the first thing to read in the report from the phone is the memory at the start. iOS puts the names in its search index at once. Then it tries to put empty stand-ins for all six on the disk, and each one ends with "POSIX 1", not permitted, the folder too. That looks like a limit of the simulator, but nothing here proves it, so opening through iOS itself is left for the phone.

**Pass:** everything opens, the hash is right, the peak is at most 14 MB (proposed margin) also with two files opening at once, removing the key stops new files, and removing the location removes its copies.

**If signing fails,** fix that first. **If memory fails,** make ranges and pages smaller and measure again. Steps 6 to 8 do not start before this passes.

### Step 6. The app works out the index
- **Files:** new `core/src/files-index.js` and `core/test/files-index.test.mjs`; small read-only calls in `core/src/storage.js`. Nothing uses them yet.
- **Rules:** runs only after a finished sync, because public addresses are known only then. Leaves out places that are off, away, behind a VPN or on an own host. A file counts as openable only if every chunk has a public address.
- **Proof:** Node tests compare the index with `tree.list` for a vault with binned folders, twin names, parts marked idle, several copies and files not yet sent. The Swift reader opens an index built this way.

### Step 7. Writing the index, the switch and locking
- **Files:** `FilesPlacePlugin.swift`; `ui/src/files/phone.ts`, `storage-worker.ts`, `idle.ts`; the settings page; `core/src/storage.js` at `lock` (:313), `signOut` (:306), `reopen` (:267) and `wake` (:498).
- **Switch:** "Show in the Files app", off at first, visible only when the plugin and the group exist. The text says: "While your files are open, iOS can read names and keeps normal copies of files you open there. Locking the app removes them."
- **Writing:** rows arrive in pieces in a private file. One native call then finishes and publishes the index, inside a background task. An interruption leaves the old index in place.
- **In the background:** native code writes the end time itself, because the page's clock stops (`idle.ts:14`). "Lock when the app is left" and Files cannot be used together, and the switch says so.
- **Proof on GitHub's Mac:** lock, sign-out, a stop between any two calls, a second start, a wrong run id, and 50,000 items with time and memory printed. The normal app behaves as before when the plugin is missing.

### Step 8. Real files in the extension
- First: when iOS ends the extension while a file is opening, cancel the running work too, not only the connection, and let the downloader refuse once it is closed. Today its next piece would end the whole process, and half a file would stay until the next start. With a test.
- **Files:** `phone/ios/TestFlight/Files/`, `FilesKit`.
- **Behaviour:**
  - Listing in pages of at most 200. The change number is the sync anchor, and a foreign or too old anchor gives `syncAnchorExpired`.
  - Create, change and delete are refused.
  - Files that cannot be fetched have no reading right.
  - `noSuchItem` only when the matching index opened and the item is really not in it.
  - Partial files are protected with "complete unless open". They are deleted on failure, and at every extension start without a valid key.
  - After the end time, the extension also tries to evict opened copies.
- **Proof on GitHub's Mac:** rename, move, delete, changed file, old anchor, no key, expired key, phone-locked answer from the keychain, unopenable row, no connection.
- **Then** a `files-test` build for the iPhone list in section 4.

### Step 9. Make it the normal TestFlight version
- **Files:** `testflight.yml`, `docs/TESTFLIGHT.md`, `docs/VAULT-FORMAT.md` (a note that the stored format is unchanged), a feature page, `ROADMAP.md`.
- **Order:** publish a release that contains the project, then let `release` use `AppTestFlight`. If a tag does not contain it, use the old scheme. Remove the example vault and the hidden switch.
- **Proof:** the free .ipa of that release passes all its checks, and the exported TestFlight app shows the group in both parts.

**Later, separately:** copies (never moves) of files that are only on the phone, a read-only sign-in for own hosts, and saving back.

## 4. What only a real iPhone can prove

- That signing keeps the App Group and the shared key works.
- That the location appears and behaves in Files, and whether a person has to switch it on first.
- The real memory limit. Mac numbers do not prove it.
- Which answer iOS shows for "phone locked", "time is over" and "cannot be opened yet".
- Whether the extension may evict copies after the end time.
- How long iOS keeps names, and whether its search shows them. In the simulator it does index them.
- How iOS protects the finished copy while the phone is locked.
- Whether a very long download is stopped. No documented time limit was found.
- Opening 1 KB, 300 MB and 4 GB files; locking the phone during a download; locking the app; signing out; airplane mode; restart; an update over the present TestFlight version; then the free version over it.

## 5. What the owner does at Apple, from the phone

Use the browser on the phone. Apple does not say these pages are made for phones; if a button is missing, choose "Request Desktop Website". The role Account Holder or Admin is needed.

**A. Make the group** (https://developer.apple.com/help/account/identifiers/register-an-app-group/)
1. Open https://developer.apple.com/account/resources/identifiers/list and sign in.
2. Tap **+**, choose **App Groups**, tap **Continue**.
3. Description: `Material Storage Files`. Identifier: `group.dev.dingding.materialstorage`.
4. Tap **Continue**, then **Register**.

**B. Register the extension** (https://developer.apple.com/help/account/identifiers/register-an-app-id/)
1. Same page: **+**, **App IDs**, **Continue**, type **App**, **Continue**.
2. Description: `Material Storage Files`. Choose **Explicit**. Bundle ID: `dev.dingding.materialstorage.files`.
3. Tick **App Groups**. Tap **Continue**, then **Register**.
4. Open the new entry, tap **Configure** beside App Groups, tick the group from A, then **Continue**, **Assign**, **Done**. Tap **Save** if it is offered.

**C. Add the group to the existing app** (https://developer.apple.com/help/account/identifiers/enable-app-capabilities/)
1. In the list, open `dev.dingding.materialstorage`.
2. Tick **App Groups**, tap **Configure**, tick the same group, then **Continue**, **Assign**, **Done**.
3. Tap **Save**, then **Confirm**.

Old signing profiles become invalid. The workflow is expected to make new ones; the first run shows whether it does. Nothing new is needed in App Store Connect or in GitHub's secrets.

**D. Send and try the test version** (after step 4 is on main, because GitHub shows the choice only from there; `docs/TESTFLIGHT.md` has all of this too)
1. GitHub, **Actions**, **TestFlight**, **Run workflow**, choose `files-test`.
2. Wait for the build. Apple does not ask about encryption, because the workflow answers that in each build. A group without automatic distribution has to be given the build in App Store Connect, **TestFlight**.
3. Install it, hold three fingers on the app for two seconds, tap **Add it**, and look in **Files**, **Browse**. If it is missing, look for a switch for it in the list of locations.
4. Open `hello.txt`, the large folder, `from-the-internet.bin`, and `big.bin` and `big-2.bin` right after each other. Then hold three fingers again, tap **Take its key away**, and try a file that was not opened yet. At last tap **Send the report**, and **Remove it**.

## 6. Answers to the attack

| Problem | Answer |
|---|---|
| Vault opens empty when the group is missing | Cannot happen. No file is moved, so every version finds them where they are today. |
| Object missed during the move | No move. |
| Mover brings deleted files back | No mover. |
| GitHub client deletes another upload | It does not run in the extension. The Swift reader can only send GET requests. |
| Sign-ins in the shared container | None are stored there. Own hosts are left out until they can give a read-only sign-in. |
| Key never changes | New random key at each unlock. Lock and sign-out delete the key and the index. |
| Readable after the lock | New files: stopped by the end time. **Partly open:** copies already opened stay until the app or the extension runs again. The switch says so. |
| Plain partial files | "Complete unless open", deleted on failure and at starts without a key. **Open:** the class iOS gives the finished copy. |
| Database left open during a pause | Private collection, one native call, a complete new file. |
| Memory limit too generous | At most 4 MB growth on the Mac. The phone proof includes the network, a large folder and two files at once. |
| JavaScriptCore is a likely dead end | Not used. |
| Range ignored, salt fetched twice | Both handled and tested in step 2. |
| Missing privacy manifest | Added for both parts in step 3. |
| Risk to the free version | Separate project, one line behind a flag, and a check of the finished .ipa. **Remaining:** steps 6 and 7 touch shared JavaScript, covered by the existing tests and self-test. |
| Checked file is not the uploaded file | Exported once, checked, and that same file uploaded. |
| Binned files shown | `tree.inTrash` for every item, with a test. |
| Items vanish when the key changes | Shared run id. Anything that does not open is a temporary error. |
| Signing is unproven | **Open until step 5.** The run stops before upload if the group is missing. |

If step 5 fails for good, the cost is an unused project folder. The app people use today is not changed.