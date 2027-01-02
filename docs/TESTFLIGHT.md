# The iPhone app in TestFlight

`.github/workflows/testflight.yml` sends the iPhone and iPad app of the newest release to TestFlight. It needs a paid
membership in the Apple Developer Program. Nothing of Apple's is in this repository: the owner puts four values into
GitHub, once.

## 1. Register the app at Apple

1. Open [Identifiers](https://developer.apple.com/account/resources/identifiers/list) and press **+**. Choose **App IDs**, then **App**.
2. Description: `Material Storage`. Bundle ID: **Explicit**, `dev.dingding.materialstorage`. Leave the capabilities as they are; only the trial in step 5 needs one of them. **Continue**, **Register**.
3. Open [Apps](https://appstoreconnect.apple.com/apps) and press **+**, **New App**. Platform **iOS**, a name that nobody else has in the App Store, the main language, the bundle ID from step 2, and any SKU, such as `material-storage`. Full access. **Create**.

The bundle ID cannot be changed after the first upload.

## 2. Make a key for GitHub

1. Open [Users and Access, Integrations](https://appstoreconnect.apple.com/access/integrations/api), **App Store Connect API**, **Team Keys**. The first time, the account holder presses **Request Access**. Apple looks at each request, so it may take a while.
2. Press **+**. Name: `GitHub`. Access: **Admin**, so that Apple may make and keep the certificate for the App Store.
3. Download the `AuthKey_….p8` file. Apple gives it out once. Keep it somewhere safe and show it to nobody.

## 3. Give it to GitHub

In the repository: **Settings**, **Environments**, **app-store**, **Add environment secret**. Only the main branch may use them.

| Name | What goes in |
| --- | --- |
| `APPLE_KEY_P8` | The whole text of the `.p8` file, with its first and last line |
| `APPLE_KEY_ID` | The key ID, next to the key in the list |
| `APPLE_ISSUER_ID` | The issuer ID, above the list |
| `APPLE_TEAM_ID` | The team ID, under **Membership details** in the [developer account](https://developer.apple.com/account) |

## 4. Send it

**Actions**, **TestFlight**, **Run workflow**. Leave **What to send** at `release`. Apple works on a build for some minutes after it arrived. Then, in App Store Connect under **TestFlight**:

1. Apple does not ask about encryption any more. The workflow answers for each build that no papers are needed (`ITSAppUsesNonExemptEncryption` is `NO`). That does not mean the app has no encryption: it locks files with standard, published algorithms, and [Apple asks for the French form](https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption) for those only when an app is offered in France. The owner decided on 2027-01-01 to offer it in Canada only. Decide this again before choosing another country, and read [Apple's rules](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations), which also mention a yearly report to the US government for some. Builds from before that day still have to be answered by hand.
2. Make a group under **Internal Testing** and add yourself. Apple's review is meant for testers from outside.
3. Install **TestFlight** on the iPhone and accept the invitation.

Choose `main` instead when the iPhone should have something before the next release of all apps: that builds what is on main. Look first that the
checks of the iPhone are green there.

A build works for 90 days in TestFlight. The same release can be sent again, because the build number rises with every run.

## 5. The trial of the Files app

The choice `files-test` sends another version: the app as it is on the main branch, with a part that shows a location in the
Files app of the iPhone. For now that location holds only made-up files, to find out whether an iPhone allows all of it. Nothing
of an account or a vault is used. [The plan](FILES-APP-PLAN.md) says what comes after it. `release` is not changed by any of this.

Everything here can be done in the browser of a phone. Apple does not say that its pages are made for one. If a button is missing,
choose **Request Desktop Website** in the menu of the browser. Sign in at Apple as the account holder or an admin.

### Once: tell Apple about the group

The app and its new part hand each other things through an App Group, and Apple has to know it. Type the three names exactly.

**Make the group**

1. Open [Identifiers](https://developer.apple.com/account/resources/identifiers/list) and press **+**.
2. Choose **App Groups**, **Continue**.
3. Description: `Material Storage Files`. Identifier: `group.dev.dingding.materialstorage`. **Continue**, **Register**.

**Register the new part**

1. Go back to [Identifiers](https://developer.apple.com/account/resources/identifiers/list) and press **+**. Choose **App IDs**, **Continue**, then **App**, **Continue**.
2. Description: `Material Storage Files`. Bundle ID: **Explicit**, `dev.dingding.materialstorage.files`.
3. Under **Capabilities** tick **App Groups**. **Continue**, **Register**.
4. Open the new entry in the list. Beside **App Groups** press **Configure**, tick the group from above, **Continue**, **Assign**, **Done**. Press **Save** if it is there.

**Give the app the same group**

1. In the list open `dev.dingding.materialstorage`, the entry without `.files`.
2. Tick **App Groups**, press **Configure**, tick the same group, **Continue**, **Assign**, **Done**.
3. Press **Save**, and **Confirm** if Apple asks.

Apple says that the signing profiles of an app become invalid when this changes. The workflow asks for new ones each time it runs,
so nothing should be left to do. The first run shows whether that is so. GitHub's four secrets stay as they are.

### Send the trial

1. Open [the workflow](https://github.com/Ding-Ding-Projects/material-storage/actions/workflows/testflight.yml) while signed in to GitHub, and press **Run workflow**.
2. **Branch**: `main`. **What to send**: `files-test`. Press the green **Run workflow**.
3. Wait until the run is green. If it turns red, open it and read the line that begins with **Error**, then look below.
4. Give Apple some minutes. The build has the version of the newest release and a build number above it. If the phone does not offer it, open the app in App Store Connect, **TestFlight**, press your internal group, **+** beside **Builds**, and add it. A group with automatic distribution gets it by itself.

The trial goes over the app from TestFlight that is on the phone, and its accounts and files should stay. That was not tried on a real
iPhone yet, so first make sure that every file is at a storage place and that the recovery key is kept. Only people in the group get it.

### Try it on the iPhone

1. Open the app. Hold **three fingers** on it for two seconds. A menu opens; press **Add it**.
2. Open **Files**, **Browse**, **Material Storage**. If it is not there, press the three dots, **Edit**, and switch it on.
3. Open `hello.txt`, the folder with 5,000 entries, and `from-the-internet.bin`.
4. Open `big.bin` and, right after it, `big-2.bin`. They are large, so give them time and about 3 GB of free space.
5. Back in the app, three fingers again: **Take its key away**. Then touch a file in Files that was not opened before. It must not open.
6. Three fingers again: **Send the report**. It says how much memory was used and whether each file was right. It holds nothing of yours.
7. Three fingers once more: **Remove it**. The location goes away with all its copies.

### Back to the normal version

Send `release` with the next release, or again with the present one: its build number is then above the one of the trial. Nothing at
Apple has to be undone.

## When it stops

- **is not set in the environment**: a value from step 3 is missing, or its name is different.
- **No profiles / cloud signing permission**: the key does not have the role Admin.
- **No suitable application records**: the app from step 1.3 is missing, or has another bundle ID.

Only with `files-test`. Nothing was sent in any of these cases:

- **The group … is missing in the signature** or **in Apple's profile**: one of the two entries at Apple does not have the group. Look at both in step 5: App Groups is ticked, and **Configure** shows the group ticked.
- **No profiles for 'dev.dingding.materialstorage.files'**: the new part is not registered, or its bundle ID has a typing mistake.
- **has no profile from Apple**, **is signed for development** or **is for some phones only**: Xcode made another kind of file than one for TestFlight. That is a mistake of the workflow and not yours.

If the step **Send that same file** stops, the file was right and the upload was refused. Apple's reason is in the lines above the end.

To take the key away, press **Revoke** at Apple and delete the four secrets.
