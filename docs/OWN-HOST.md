# Your own host

The web version is the whole app in a browser, together with a host that keeps accounts and locked files on
a machine of yours. The host cannot open the files.

```
docker run -d --name material-storage --restart unless-stopped -p 8787:8787 -v material-storage:/data ghcr.io/ding-ding-projects/material-storage
```

Then open `http://localhost:8787`, or the address of that machine from another device. There is a
[compose.yml](../compose.yml) too. Without Docker, `npm ci`, `npm run build -w ui` and
`WEB_DIR=ui/dist npm start --workspace host` do the same.
 The first account made there owns the host. Others need an invitation, unless
`OPEN_ACCOUNTS=1` is set.

| Setting | Meaning | When not set |
| --- | --- | --- |
| `STORAGE_DIR` | Where everything is kept. Back this folder up. | `./data` |
| `PORT`, `ADDRESS` | Where it listens | `8787`, everywhere |
| `OPEN_ACCOUNTS` | `1`: anyone who reaches it can make an account | invitations only |
| `PROXIES` | How many programs of yours stand in front of it, for the right address in its limits on wrong passwords | `0` |

## GitHub and Docker Hub from the browser

A browser may not ask those two everything itself. The host hands such requests on, for people who are
signed in at it and to those two only. What passes is locked, and nothing of it is kept. The token of the
person passes through the memory of the host on its way.

## Proxmox from the browser

A browser may not ask a Proxmox server anything either, and the certificate of such a server is usually its own. So the
host hands those requests and consoles on too. It reaches only the addresses that **the owner of this host** allowed:
add the server in the app, and the owner gets a button for it. The host compares the certificate with the one you agreed
to before it sends anything, and keeps nothing of what passes. The app's key for Proxmox passes through the memory of the
host on its way, so use a host you trust. A program in front of it that adds https has to let WebSocket connections
through for the consoles. Caddy does so by itself.

## Over plain http

At home the app works over plain `http` too. The browser then cannot keep the sign-in, so it asks for the
password after each reload.

**From outside your own network it needs https.** The apps send nothing to an `http` address there, because the
sign-in could be read on the way. In your own network they take a private address such as
`http://192.168.1.5:8787`, or a name such as `http://nas:8787` or `http://nas.local:8787`. Anyone in that
network who listens could still read the sign-in to the host, so https is better there too. Put it behind a program that adds https, such as
Caddy, and set `PROXIES=1`. Without https someone on the way could change the app that a browser loads.
Files themselves are locked either way.

## Starting with host.bat

On Windows, run `host.bat --help` for the choices or double-click to use the arrow keys and Enter. The launcher requires Docker Desktop with Linux containers, Compose v2 and GitHub CLI for the first download. It targets the local Docker Desktop pipe regardless of the currently selected context. Use `--check` for a read-only preflight and `--detached` to start. The default address is local to this computer. The launcher verifies the published service before reporting readiness.

Use `--name` to keep setups separate, `--port` to choose an unprivileged port and `--bind` for a private address. Remote operation additionally requires `--where user@computer`, an existing SSH key and a verified host key. A new network deployment needs FIRST_CODE_HASH as described in [the host setup guide](HOST-SETUP.md#implemented-host-controls). Never put the code in a command or a URL. No public binding is supported. Retain the same name, address and port when reopening a host. The launcher refuses to replace an unknown service or reuse a detached data volume.

Use `--status` for the project state, `--logs` to start and view recent output (F to follow or pause, S to cycle services and Q to leave), and `--stop` to stop the managed service without deleting data. The launcher does not install Docker or migrate an old setup.

## Public host title

The owner can rename a compatible host on its management page. The title is visible before sign-in and limited to 40 characters. Leave it empty to use the address. Never use personal identifiers or sensitive data in this field. The invitation field also accepts a protected host's first account code.
