# The Proxmox manager, drawn

35 screens: 29 for a window and 6 for a phone. They use the look of [the other drawings](../README.md), and everything
on them can be pressed.

- `boards.mjs`: the screens. `kit.mjs`, `proxmox.css`, `icons.json`: what they add to the shared controls.
- `heights.json`: how tall each one has to be, measured in a browser.
- `notes.mjs`: the title, and the function that may rewrite every text for another canvas.

Run `node design/proxmox/build.mjs`. It writes `boards/`, which is not kept here. Names, addresses and numbers are
examples. Proxmox is a trademark of Proxmox Server Solutions GmbH; nothing here is made or checked by them.
