# Questions and answers

## How do I start? {#start}
Type an email and a password, or let the app make one. Keep the recovery key it shows. Then drop files on the window. That is all: they are locked on this device at once. Connect a free storage place whenever you like.
[Open Storage places](#/places)

## Is it really free? {#free}
The app costs nothing, and it uses your own free accounts. Those have limits of their own. GitHub sets no limit on the total size but may slow down or stop heavy use. Docker Hub allows 200 downloads in 6 hours and can slow down or charge very heavy use. Radicle takes a few starred files, sent from the Linux app. The places can change their rules, so keep two copies.
[See your places](#/places)

## Can GitHub or Docker Hub see my files? {#who-sees}
No. Before anything leaves this device it is squeezed, locked and cut into blocks with random names. They see how many blocks there are, their rounded sizes and when they came. They do not see names, folders, real sizes or contents.

## What if I forget my password? {#forgot}
Use the recovery key you kept when you made the account. Press "I forgot it" on the sign-in screen and choose a new password. Without the password and without the key nobody can open the files, and that includes the people who made this app.
[Open Account](#/account)

## Can I delete the app from my phone? {#delete-app}
Ask the app: press "Can I delete the app from this phone?" on the page Storage places or in the settings. It says Yes only when everything is at a place outside the phone and you can get in again, with your account or with the recovery key. Otherwise it says what is missing. "Make room" is something else and always fine: it only takes contents off the phone that are safe elsewhere.
[Open Storage places](#/places)

## What if the account host disappears? {#host-gone}
Every storage place also holds a locked copy of what is needed to begin again. It opens with your recovery key only. On the sign-in screen press "I forgot it", then "The host is gone?", and choose GitHub, Docker Hub or a folder. The account then lives on that device, and you can move it to another host later. Radicle holds starred files only, so begin from another place. With more places than copies, connect the others again too, because each file is only at some of them.

## Can I run everything myself? {#own-host}
Yes. The web version runs in Docker on any computer. It keeps accounts and locked files, and it opens the whole app in a browser.
[See how](#/host)

## How do I get my files on my phone? {#phone}
Sign in there with the same email and password. If your account lives on one device only, first move it to a host on the Account page.
[Open Account](#/account)

## Can I open it with my face or finger? {#face}
Yes, in the iPhone, iPad and Android apps. Turn on Open with Face ID, or whatever your phone calls it, in Settings or on the Account page. It asks only after you sign out. Until then the app opens without a question, so anybody who can use the unlocked phone can open it. For a lock after some time away, choose a time at "Lock by itself" in Settings. When you sign out, the account, the files and what was not sent yet stay on the phone, all locked, and "Sign out and forget this phone" takes them away. Your password always works too, and whoever knows the code of the phone can open the files as well.
[Open Settings](#/settings)

## Can I use it like a normal disk? {#drive}
Yes, on Windows and Linux. Turn on the drive and every program can open and save your files. Windows opens files of up to 50 MB there until you raise one setting, and up to 4 GB after that. Inside the app there is no such limit.
[Open Drives](#/drives)

## How many drives can I have? {#many-drives}
As many as you like, in one account with one sign-in. Each has its own files, storage places and key, and its own colour. What you had before is the first one. A new drive can sit at the storage places you use already, where nobody sees how many there are, or get a repository of its own. You can change that later. The limits of the places stay: drives that share one also share its pace. Windows has 23 letters for disks, and a drive without one opens in the app.
[See your drives](#/drives)

## Can I take everything out again? {#export}
Always. Pick files or folders and press Export: as they are, or as Zip, 7z, Tar with several kinds of squeezing, or Gzip. Zip and 7z can have a password of their own.
[Open your files](#/files)

## Can I really delete something? {#delete}
From this app, yes: empty the bin and the blocks nobody needs are removed from GitHub, Docker Hub and your own host after two weeks. A copy that someone made of a public place cannot be taken back, and Radicle never deletes. Those copies stay locked.
[Open the bin](#/bin)

## What does a shared link give away? {#share}
The files and folders you picked, and nothing else. They are locked again with a key of their own, and that key is the part of the link after the #. Browsers do not send that part to any website. Whoever has the whole link can open them until you stop sharing. A link straight from a computer also ends by itself, after 6 hours when you do not say otherwise.
[Open Shared](#/shared)

## Can it use my VPN? {#vpn}
Yes, on Windows and Linux. Add the WireGuard or OpenVPN file your VPN gives you, for example from NordVPN's manual setup. Only this app's uploads and downloads go through it, and no administrator is needed. When the VPN drops, they wait. IKEv2 files cannot be used, because that is a setting of the whole computer.
[Open the VPN page](#/vpn)

## Can my browser download straight into it? {#browser}
Yes. The extension in the app's folder adds an entry to the menu on links in Chrome, Edge and Brave. The app asks before anything starts, and the file is locked while it arrives. You can also paste an address on the Downloads page.
[Open Downloads](#/downloads)

## Why is a button grey? {#grey-buttons}
The reason is written beside the button or shown when you hold the pointer over it.

## When do my Codex limits reset? {#codex-resets}
Codex itself shows your own times. Type them into the Codex reset meter and it counts them down, together with the last reset for everyone and a community estimate of the next one. The estimate is a guess, not OpenAI's word, and this app is not tied to OpenAI.
[Open the Codex reset meter](#/resets)
