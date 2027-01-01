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

**Shared** lists everything that is open, with the orders. There you add time or stop it. A copy that someone already took stays with them.
