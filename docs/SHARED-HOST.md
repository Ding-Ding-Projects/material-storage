# The shared account host (Firebase)

The host keeps one small locked record for each account, and nothing else. Every account makes a random key of its
own on the person's device. Files never go to Firebase: they go to the storage places the person connects. Without
such a place they stay on the one device, whatever the account host is.

`firebase/test.mjs` and `firebase/app.test.mjs` run all of this on Firebase's own emulator after every change: a new
account, a second clean device, the files back, two accounts with the same password, and the rules.

## Setting it up, once

It works in the browser of a phone. The project needs **Email/Password** sign-in and a **Firestore** database (the one
called `(default)`), started in production mode. The free Spark plan is enough to begin.

1. **Publish the rules.** Firebase console, your project, **Firestore**, tab **Rules**. Replace everything there with
   the whole of [`firebase/firestore.rules`](../firebase/firestore.rules), then press **Publish**. It can take some
   minutes until they count. Until then nobody can make an account, because production mode refuses everything.
2. **Register a web app.** **Project Overview**, the web sign `</>`, any name, no Hosting, **Register app**. The page
   then shows `apiKey` and `projectId`. They are also under **Project settings**, **General**, **Your apps**.
3. **Tell the builds.** On GitHub, this repository, **Settings**, **Secrets and variables**, **Actions**, tab
   **Variables**, **New repository variable**, twice:
   - `FIREBASE_API_KEY` with the `apiKey`
   - `FIREBASE_PROJECT_ID` with the `projectId`

   They are variables and not secrets: every app and web page that uses Firebase shows them. The rules protect the
   accounts, not these two names. A server key (a file with a `private_key`) is never needed; do not put one anywhere.
4. **Build.** The next change on `main`, or **Run workflow** on the releases, builds apps that offer the shared host.

An index, a storage bucket, Hosting, Functions or a billing account is not needed.

## Limits worth knowing

- Firebase sees the email address, when somebody signs in, and the locked record. It never gets the password: the app
  sends a value worked out from it.
- The mail for a forgotten password comes from Firebase. Its link is pasted into the app. Opening the link and typing
  a new password on that page does not work, because the page does not know how the app works out its value.
- Whoever owns the project can delete accounts. The recovery key with a storage place opens the files even then.
