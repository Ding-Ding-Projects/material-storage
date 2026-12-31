# Share with a link

![The share window with its two ways](../pictures/share.webp)

Whoever has the whole link can open what you picked, without an account and without installing anything. The key is the part after the #, and browsers do not send that part to any website.

- **From your storage place:** up to 60 MB from GitHub. The link works while all your computers are off, until you stop it.
- **Straight from a computer:** any size. It ends by itself after 6 hours unless you choose another time, and that computer has to stay on. While somebody is still collecting an order it stays open by itself until that order is there. It can run in this app, in Docker here, or in Docker on another computer over SSH.

A share straight from a computer gets its address from Cloudflare's free tunnel, so their terms apply. Visitors see a menu, put files in a bag and place an order. It is free for them, always.

The order is packed in the visitor's browser first, and only then does the page offer to save it. After a refresh, or when the page was closed, it goes back to the same order and uses what was fetched already. What is packed stays in that browser until the share is over and the page is opened again. A browser without room for the whole order asks for a place first and packs straight into it; then the page has to stay open.

**Shared** lists everything that is open, with the orders. There you add time or stop it. A copy that someone already took stays with them.
