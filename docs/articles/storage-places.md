# Storage places

![The places a copy can be kept at](../pictures/places.webp)

A storage place keeps locked blocks with random names. It sees how many there are, their rounded sizes and when they came, and nothing else.

- **GitHub:** the main place for most people. The app makes one public repository in your account.
- **Docker Hub:** a good second copy. On Windows and Linux you sign in on Docker's own page with a code, and the app never sees your password. A token made by hand works everywhere.
- **Quay.io:** like Docker Hub, run by Red Hat. Free for public repositories. You make the repository there yourself, and choose Public.
- **Hugging Face:** an extra copy, private, up to 100 GB for free. It is made for AI work, so your files could be taken away there.
- **Telegram:** an extra copy, in a private group that only you are in. It comes when this app is registered at Telegram.
- **Your own host:** the web version in Docker on a computer of yours.
- **A folder:** a USB disk or another drive.
- **Radicle:** a few starred files, sent from the Linux app.

Connect two, so that every file is in two places. Hugging Face, Telegram and Radicle never count as one of the two. Each place is your own account there and has its own rules and limits. The app slows down by itself when a place asks for it, and says so.

## Many parts at Docker Hub

Each part is one tag in your repository. Docker Hub gets slow to look through when a repository has very many, so this app starts another one before there are 1000. From 800 tags on, new parts go to a repository beside the first, such as `material-storage-files_more-2`. It makes itself, and it is still one storage place for you.

Under Storage places you see how many repositories there are, how many tags each holds and what the next one will be called, with a link to each. Keep all of them: each holds other parts.

- **Older apps:** they know only the first repository. While your account has a device with one, everything goes into the first. The page names those devices. Update the app there.
- **Public or private:** the app asks Docker Hub for a public repository. If your access token may not do that, the first part makes it, and then your setting at Docker Hub under Settings, Default privacy decides. A private one works for you, but shared links cannot fetch from it, and a free account may have one only. To change it, open the repository at Docker Hub, then Settings, Visibility settings, Make public.
- **A token that may do everything here** has the permission Read, Write, Delete.
- **If you delete one of them by hand,** the place stops and says which one is missing, so that missing files are never taken for deleted ones. You can then choose to go on without it.

At Quay.io there is always one repository. New ones are private there and the free plan has public ones only, so the app cannot make the next one by itself.

## A small restaurant in every image

Docker Hub and Quay.io keep images, and an image is meant to run. So every image of this app holds a small website: a made-up dim sum restaurant with its menu. Start it with Docker and open port 8080 in a browser. The page asks nobody for anything, and it says that the image also holds locked files.

## Before you sign in at Telegram

- The sign-in opens your whole Telegram account, your chats too. This app only uses its own group.
- Each device signs in by itself. The sign-in stays on that device, locked.
- Telegram watches accounts that are used with other apps, and it can close an account.
- An account that nobody uses for 18 months is deleted, with the files in it.

## Is everything there yet?

One line stands at the top of every page with files. It says what is true right now: how much is being sent, what waits and why, what needs you, or that all files are safe, at which places and since when. Press it to see every file by itself. Each file says it too.

A file is called safe at a place only when the place has taken every part of it and the list that names it. Until then it says so. If a place is not there any more, the files in it are no longer called safe there, and the line names that place first. If what is missing is at a place that is resting, it says so and offers to use that place again. A part that turned out to be damaged or cut short at a place counts as missing there until a good copy was sent again and read back. Until then **Make room** leaves that part on this device.

Every file and folder has a small dot, with a shape of its own for each state:

- **Uploaded**, a green check: every part and the list that names it are at as many places as you asked for.
- **On its way**, a turning arrow in a blue circle: the circle fills with what the place has really accepted. It is full before the list has arrived, so wait for the check.
- **Not yet**, an amber ring: only on this device, waiting for its turn, or with fewer copies than you asked for. That is also so when the next place is full or needs a new sign-in.
- **Needs you**, a red triangle: it cannot go on without you.

A folder shows what matters most of everything inside it. The filter **Upload** above a list shows only one of the states. **More info** in the menu of a file, a folder or several picked ones shows the same dot larger, with the amounts, the facts and what is at each place.

When a file is safe at one place and the next copy has to wait, the line says where it is safe, which place it waits for and, if the place gave a time, when it goes on. A folder on a disk that is not plugged in is not a lost file: plug the disk in and it goes on by itself.

On an iPhone, sending stops when you leave the app or the screen locks, and goes on when you come back. On Android it may stop. It also stops while your files are locked, and goes on once you open them. How it ended is told then.

Every part is opened on this device before it is sent. When one is damaged here, a good copy from another place takes its place. When there is none, the line says that the file is damaged on this device: add it again from the original. Everything else is sent all the same.

## Can I delete the app?

Press **Can I delete the app from this phone?** on this page, in More info or in the settings. The app looks at your places once more and answers Yes or No. Yes means that every file, also older versions and what is in the bin, its list and a copy of your account are at a place outside this device, that nothing waits, and that you can get in again. With an account at a host you need its password. An account that lives on this device only needs your recovery key, so the app asks whether you still have it. Type it to be sure: it is checked on this device and not kept. If it is lost, make a new one there.

A place that does not answer within about 20 seconds counts as missing, whatever was known of it before. Other accounts that you use on the same device go with the app too, so they are named, and the answer is No. Sign out, open such an account and ask the same there. What its places said then counts for an hour from the moment they answered, not from when you signed out. It does not count when one of them had trouble since, or when the clock of the device was set back. Chats and unfinished downloads of those accounts are named too. Words in a document that you did not save yet are named as well.

Otherwise the answer says what is missing, each with a button. Some things go with the app in any case, such as the key behind Face ID, chats and the list of downloads. That is different from **Make room**, which only takes contents off this device that are safe elsewhere.

When a place is taken off the list, choose whether its blocks stay there or are removed.
