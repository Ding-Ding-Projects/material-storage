# Storage places

![The places a copy can be kept at](../pictures/places.webp)

A storage place keeps locked blocks with random names. It sees how many there are, their rounded sizes and when they came, and nothing else.

- **GitHub:** the main place for most people. The app makes one public repository in your account.
- **Docker Hub:** a good second copy.
- **Quay.io:** like Docker Hub, run by Red Hat. Free for public repositories. You make the repository there yourself, and choose Public.
- **Hugging Face:** an extra copy, private, up to 100 GB for free. It is made for AI work, so your files could be taken away there.
- **Telegram:** an extra copy, in a private group that only you are in. It comes when this app is registered at Telegram.
- **Your own host:** the web version in Docker on a computer of yours.
- **A folder:** a USB disk or another drive.
- **Radicle:** a few starred files, sent from the Linux app.

Connect two, so that every file is in two places. Hugging Face, Telegram and Radicle never count as one of the two. Each place is your own account there and has its own rules and limits. The app slows down by itself when a place asks for it, and says so.

## A small restaurant in every image

Docker Hub and Quay.io keep images, and an image is meant to run. So every image of this app holds a small website: a made-up dim sum restaurant with its menu. Start it with Docker and open port 8080 in a browser. The page asks nobody for anything, and it says that the image also holds locked files.

## Before you sign in at Telegram

- The sign-in opens your whole Telegram account, your chats too. This app only uses its own group.
- Each device signs in by itself. The sign-in stays on that device, locked.
- Telegram watches accounts that are used with other apps, and it can close an account.
- An account that nobody uses for 18 months is deleted, with the files in it.

When a place is taken off the list, choose whether its blocks stay there or are removed.
