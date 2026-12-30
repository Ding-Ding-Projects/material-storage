# Your own host

The host keeps accounts and locked files on a machine of yours. It cannot open the files.

```
npm ci
npm start --workspace host
```

It prints its address. The first account made there owns the host. Others need an invitation, unless
`OPEN_ACCOUNTS=1` is set.

| Setting | Meaning | When not set |
| --- | --- | --- |
| `STORAGE_DIR` | Where everything is kept. Back this folder up. | `./data` |
| `PORT`, `ADDRESS` | Where it listens | `8787`, everywhere |
| `OPEN_ACCOUNTS` | `1`: anyone who reaches it can make an account | invitations only |
| `PROXIES` | How many programs of yours stand in front of it, for the right address in its limits on wrong passwords | `0` |

**Use https when others reach it over the internet.** Put it behind a program that adds https, such as
Caddy, and set `PROXIES=1`. Without https someone on the way could change the app that a browser loads.
Files themselves are locked either way.
