# The way through a VPN

`material-storage-vpn` is a small program that the app starts when a person has added a VPN's connection file (`.ovpn`).
It connects to that VPN and opens a proxy on this computer, for the app alone. Only what the app sends into that proxy goes
through the VPN. Everything else on the computer stays as it was.

- **No administrator, no driver, nothing installed.** There is no network device. The network lives inside the program: [lwIP](https://github.com/lwip-tcpip/lwip) speaks TCP in there, and [OpenVPN's own core](https://github.com/OpenVPN/openvpn3) locks the packets and carries them.
- **Nothing goes out beside the VPN.** Names are looked up behind it as well. While it isn't connected the proxy answers 503, and connections that were open are cut.
- **The file isn't trusted.** Only options that are known are let through. A file that wants to run a program, load a plugin, read another file or be steered from outside is refused, with the reason.
- **No other server than the file's own** is ever used.

## In and out

The first line that goes in, as JSON. Nothing secret is ever given on the command line, where other programs could read it.

```
{"profile":"<the file's text>","username":"…","password":"…","token":"<at least 16 characters, new each time>","dns":["optional"]}
```

After that `{"op":"stop"}` ends it. It also ends when the app that started it is gone. Out come lines of JSON:

```
{"state":"connecting","why":"","code":"","server":"","ip":"","proxy":49152}
{"state":"connected","why":"","code":"","server":"198.51.100.7:1194","ip":"10.8.0.5","proxy":49152}
{"up":1200,"down":5300}
{"state":"reconnecting","why":"The VPN stopped answering. …","code":"network", …}
{"state":"failed","why":"The VPN didn't take the user name or the password.","code":"auth", …}
{"state":"stopped", …}
```

| Word | Meaning |
| --- | --- |
| `code` | `auth` name or password, `tls` the server couldn't show who it is, `server` it refused or asked for something impossible, `network` no answer, `profile` the file can't be used, `input` the first line is wrong, `other` |
| `why` | One plain sentence, ready to be shown |
| `detail` | Sometimes: what the server or the core said, cleaned, for the log |
| `proxy` | The port on 127.0.0.1. It stays the same as long as the program runs |
| `up`, `down` | Bytes through the VPN since the start, once a second while connected |

It tries for a minute the first time and then says `failed`. Once it was connected it keeps trying until it is stopped.
A VPN that stops answering while something is under way is noticed after about 12 seconds.

The proxy only knows `CONNECT`, with `Proxy-Authorization: Basic` and `storage:<token>`. Its answers: 200 open, 407 wrong
token, 403 an address of a private network, 502 name not found or refused, 503 the VPN isn't connected, 504 no answer.

`material-storage-vpn --version` prints the version, and `--log` writes the core's own log to the error output (it names
servers and addresses, never the user name or the password).

## Which files work

Files with `dev tun`, over UDP or TCP, with everything inside (`<ca>`, and if there are any `<cert>`, `<key>`, `<tls-auth>`,
`<tls-crypt>`), with a user name and password or a certificate. The locks AES-GCM, ChaCha20-Poly1305, and AES-CBC for older
servers. Addresses of version 4 only. Compression is never used on the way out. Not possible: `dev tap`, a second code at
sign-in, keys on a smart card, keys with a password of their own.

## WireGuard files

[`wireguard/`](wireguard) holds a second program, `material-storage-wireguard`, for `.conf` files. It takes the same line in
(`username` and `password` aren't needed), says the same lines and offers the same proxy. The official wireguard-go does the
locking, and gVisor's network speaks TCP inside. WireGuard gives no answer at all to a wrong key, so a file that is out of date
says `network` after 45 seconds. Lines like `PostUp` that would run a program are refused, and so is every line that isn't known.

```
cd vpn/wireguard && go build . && go test -v .
```

IKEv2 has no such file: a VPN service gives a certificate and a user name for the computer's own settings, and the whole
computer goes through it then. It can't be kept to one app without an administrator, so it isn't offered.

## Building and trying

```
vpn/build.sh linux       # or: windows (on Linux, with mingw-w64)
sudo vpn/test/linux.sh vpn/build-linux/material-storage-vpn
```

`deps.sh` fetches each library at one exact commit. `lwip.patch` teaches lwIP two things every other system has today:
filling the gaps the other side tells of (SACK, RFC 6675) and growing the window by time (CUBIC, RFC 9438). The tests run
a made-up server with made-up keys and an option list like a large VPN service writes. No real VPN service is ever asked.
On GitHub they also run on Windows as a user without administrator rights.

The WireGuard program opens no port for others: its socket is connected to the VPN server and hears nobody else. So the
Windows firewall has nothing to ask about, and no setting of it is touched.

[`release.json`](release.json) names the published program with its SHA-256, for whoever puts it into an app. To publish a new
one, raise the version in `package.json`; the workflow publishes `vpn-v<version>` once every test has passed.

The licences are in [LICENCES.md](LICENCES.md).

## Using it from another of our apps

The drive for Windows can use the same files. It needs:

- both programs and their licences, fetched by name and checksum from `release.json` in this folder, as `desktop/scripts/get-vpn.mjs` does;
- the files a person added: the list `vpns` in the account record, each with `id`, `name`, `kind` (`wireguard` or `openvpn`), `proto`, `server`, `text`, `user`, `password` and `added`. It is locked with the rest of the record; `text` and `password` are never shown or logged;
- a choice for each device, not for the account: which file is used, and whether uploads and downloads go through it. `core/src/vpn.js` keeps it in this device's own store;
- the rule that makes it worth having: while the chosen way is not open, a transfer waits. It never goes out beside it. Only real private addresses of the own network are left alone, checked at the moment of connecting. A name never counts by how it reads: `10.example.com` and `fdisk.example.com` are ordinary sites, and `nas.local` counts only when every address behind it is private (`atHome` in `core/src/vpn.js`, `desktop/src/home.mjs`).
