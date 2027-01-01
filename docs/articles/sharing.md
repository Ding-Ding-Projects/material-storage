# Share with a link

![The share window with its two ways](../pictures/share.webp)

Whoever has the whole link can open what you picked, without an account and without installing anything. The key is the part after the #, and browsers do not send that part to any website.

- **From your storage place:** up to 60 MB from GitHub. The link works while all your computers are off, until you stop it.
- **Straight from a computer:** any size. It ends by itself after 6 hours unless you choose another time, and that computer has to stay on. While somebody is still collecting an order it stays open by itself until that order is there. It can run in this app, in Docker here, or in Docker on another computer over SSH.

A share straight from a computer gets its address from Cloudflare's free tunnel, so their terms apply. Visitors see a menu, put files in a bag and place an order. It is free for them, always.

The order is packed in the visitor's browser first, and only then does the page offer to save it. After a refresh, or when the page was closed, it goes back to the same order and uses what was fetched already. What is packed stays in that browser until the share is over and the page is opened again. A browser without room for the whole order asks for a place first and packs straight into it; then the page has to stay open.

## As a zip, a Windows disk, or file by file

Everyone picks how to take an order, before ordering or afterwards. Each way is made of the same locked parts, so changing your mind fetches nothing twice.

- **Zip:** opens on every phone and computer, Macs too.
- **Windows disk (VHDX):** opens as a drive of its own. Only for Windows, and Windows itself may ask for an administrator when someone opens it. Making it asks for none, neither here nor there.
- **File by file:** each one by itself.

## Packed before the link opens

When a share runs in Docker, everything is packed there first and only then the link opens. It stays there, locked, until the link ends, so every order is ready at once. The hours count from the moment the link opens. Without room for all of it, or with the switch off, the link opens at once and large files are collected when someone orders them. With Docker on another computer your own may be off, and visitors can close their page and come back with the way back. **Shared** shows how much room it takes there, and has the switch. More time for the link keeps what is ready, and the room comes back when the link ends.

The computer that shares never has the key. That is why the last step, unlocking and putting the files into the zip or disk, happens in the visitor's browser while they save.

## A link that lasts

The address from Cloudflare changes each time. With a small free page of your own at GitHub, people can keep using the same link.

1. In **Shared**, press **Set it up** and sign in at GitHub with the code that the app shows.
2. Press **Open the form**. It is filled in already, so press Create at GitHub. One public repository is enough for all your links.
3. The app puts the page there. From then on, choose **My own lasting link** when you share straight from a computer.

Each link has a name of its own, such as `har-gow-27`, and you can have many of them on the same page. While nothing is shared with a link, visitors see that the shop is closed. Whoever has a link can also open what you share with it later, so make a new one for other people.

The page and the names of your links are public. What you share, its key and the address where it runs are locked, and only the part after the # opens them. GitHub never gets that part. The sign-in of GitHub's own program reaches all your repositories, so it stays locked in your account and is never given to another computer.

When the tunnel gets a new address, the app tells your page, and the link follows in about half a minute. With Docker, **Watch it while this computer is off** lets a second small container do that while the app is closed. It gets a key for a second public repository only, which holds nothing but locked notes. So whoever takes over that computer can't change your page. Your page follows a new address only when the watcher has signed it. Its key is taken away when the share ends.

GitHub's free pages are not made for running a business, so use this for sharing and not for selling.

**Shared** lists everything that is open, with the orders. There you add time or stop it. A copy that someone already took stays with them.
