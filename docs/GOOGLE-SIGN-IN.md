# Google sign-in: the plan

**Partly built.** The engine for Windows and Linux is there and passes its tests against stand-ins of Google, Drive and
Firebase: a new account, a second device, joining an account with a password, the lock, and a key file that was deleted.
The screens are there too. Missing: the extra file password, phones and the web, the client from Google, and a try with a real account.
The app shows nothing of it until a build is given `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

One thing to know: Firebase takes the password off an address that was never confirmed as soon as Google vouches for it.
The app puts it back when the person types it. Someone who stops right there has to press **Continue with Google** again
and finish, before the password alone works again.

## How it works for a person

1. They press **Continue with Google** and say yes on Google's own page, in their normal browser.
2. The app says what it will save and where, before it does.
3. It makes the folder **Material Storage** in their Google Drive with two files: **Material Storage key (keep this)**
   and **Read me: what this is**. The note says: this opens your locked files, do not delete it, do not share it.
4. It links to the folder, and the account page always shows that link and whether the file is still there.

On a new device the same Google sign-in finds the file and opens everything. No password is typed.

## What is locked with what

Every account keeps its own random vault key `VK`, as before. The file in Drive holds a random key `D` of 32 bytes,
made on the device. Firebase holds `VK` locked with `D`, as one more slot in the record:

    slots.drive = nonce || aead(D, nonce, ad = "ms1 slot drive " || vault, VK)

The recovery slot stays for everyone. Public copies of the record never hold this slot.

### The extra switch: a file password

Off at first. With it on, a new device needs the Google sign-in **and** the file password. The slot is then locked with a
key made from both `D` and the password (Argon2id, as in section 1.2 of the format), so the file alone opens nothing.

Turning it on also makes a **new** `D`: the slot is locked anew with the new `D` and the password, the old slot leaves the
record, and the file in Drive is written anew. Drive keeps older versions of a file for a while, and somebody may have
copied it. Neither opens the account any more, because no slot fits the old `D`. The app also asks Drive to delete the old
versions. One thing is left, and the app says it: somebody who was **already** inside the Google account and kept both the
old file and the old locked record can still open what that key opens. Only a new vault key, with everything locked and
sent again, would end that. The recovery key keeps working.

## Said honestly

- **Anyone who gets into the person's Google account can open their files**, unless the file password is on.
- The people who run this app see only Firebase, never the Drive, so they cannot open anything.
- Google runs both Drive and Firebase, so Google as a company holds both halves. The file password, or an own host,
  is for those who mind.
- If the file is deleted, a device that is still signed in puts it back. Without one, the recovery key does it.
  If the file was shared by mistake, the app makes a new `D` and locks the slot anew.

## What was read (December 2026)

- **Permission:** `drive.file`. It reaches only files this app made or the person opened with it, and Google lists it as
  *non-sensitive*, with basic verification only. The hidden app folder (`drive.appdata`) is non-sensitive too, but people
  could not see the file. ([Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth))
- **Review:** the deeper reviews are for sensitive and restricted permissions. For the name and the logo to show on
  Google's page, the brand has to be verified: a home page and a privacy page on a domain the owner has proven.
  Without that, people see only the domain.
  ([Branding](https://support.google.com/cloud/answer/15549049))
- **Testing or in production:** while the app is set to *Testing*, only up to 100 listed people can sign in and each
  sign-in ends after seven days. So it has to be set to *In production*.
  ([Audience](https://support.google.com/cloud/answer/15549945))
- **Windows and Linux:** the normal browser opens and answers to the app at `127.0.0.1`, with PKCE. Google refuses
  sign-in pages inside an app's own window. ([Desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app))
- **iPhone:** the system's sign-in window, and the way back is an address made from the client ID.
  ([iOS](https://developers.google.com/identity/sign-in/ios/api-access))
- **Android:** Google's own sign-in service on the phone. The client is tied to the app's name and signing key.
  ([Android](https://developer.android.com/identity/authorization))
- **Firebase:** takes Google's ID token over its plain web address, `accounts:signInWithIdp`, so no extra library.
  ([Method](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/signInWithIdp))

## What the owner sets up, once

Everything is free and happens at Google, in the project that Firebase made already. About 15 minutes, a phone is enough.

1. **Turn Google on in Firebase.** [Firebase console](https://console.firebase.google.com), the project, **Authentication**,
   **Sign-in method**, **Add new provider**, **Google**, switch it on, choose a support email, **Save**.
2. **Turn on the Drive API.** [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), check
   that the same project is chosen at the top, **Enable**.
3. **Say what people see.** [Google Auth Platform](https://console.cloud.google.com/auth/branding): the name
   `Material Storage`, a support email and a contact email, **Save**.
4. **Ask for the one permission.** [Data access](https://console.cloud.google.com/auth/scopes), **Add or remove scopes**,
   tick `.../auth/drive.file`, **Update**, **Save**. Google lists it as not sensitive.
5. **Let everybody in.** [Audience](https://console.cloud.google.com/auth/audience), **External**, **Publish app**. Without
   this step only testers get in, and each sign-in ends after 7 days.
6. **Make the client for Windows and Linux.** [Clients](https://console.cloud.google.com/auth/clients), **Create client**,
   the kind **Desktop app**, the name `Material Storage desktop`, **Create**. Google shows an ID and a secret.
7. **Give both to the builds.** In this repository **Settings**, **Secrets and variables**, **Actions**, **Variables**:
   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

For a desktop app Google says itself that this secret is not treated as one: it travels inside every copy of the app, and
it opens nobody's account. So it is a variable here and not a secret of the repository.

The next release then shows **Continue with Google**. The iPhone, Android and the web need a client each, later.

## Still to be tried before anyone relies on it

- Whether a file made by the desktop app is visible to the phone app of the same project.
- An iPhone app that a signing tool such as AltStore gave another name: whether Google still lets it sign in.
- Android needs a lasting signing key first. The one used for trial builds may change, and Google ties the sign-in to it.
- The web version works only at addresses registered with Google, so not at any address of a home network. There the
  email and password stay.
- Somebody with an email and password account who presses Google with the same address: the app must join the two, and
  not let Firebase put one in place of the other.
- Whether a `github.io` home page is accepted for the brand.
