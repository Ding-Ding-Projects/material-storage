# Setting up an account host with one small Windows program

This is the plan for **Material Storage Host**. It is a small portable Windows program that puts an account host into Docker, on this computer or on another one reached over SSH. The plan also covers the changes that let a phone or another computer connect in one step, and that move an account there and back.

## Implemented host controls

Compose accepts HOST_IMAGE, HOST_BIND, HOST_PORT, HOST_TITLE and FIRST_CODE_HASH. The last setting takes the SHA-256 hex digest of a private random setup code. Enter the original code in the invitation field when creating the owner. Keep the original outside the deployment files. The server only publishes whether a code is needed. Each code works once. After removing the last account, configure a new digest and restart the host. Removing the setting does not reopen a protected host. Existing unprotected deployments retain their old behavior.

Run `node host/src/main.js --facts` against the host data directory to get account count, private storage bytes and shared storage bytes without opening a listener. The regular startup log now prints only the port.

The rest of this document describes the intended deployment workflow. The original design was written against `main` at `be2d3b8`. The code it relies on was read again. Nothing was built, run or tried. Points marked **(check)** are collected in section 15.

## 1. What works today, by hand

On the machine with Docker, after connecting with `ssh`:

```
docker run -d --name material-storage --restart unless-stopped -p 8787:8787 -v material-storage:/data ghcr.io/ding-ding-projects/material-storage
```

1. Open `http://<address of that machine>:8787` on a phone or computer in the same network.
2. Make the first account at once. Today whoever makes the first account owns the host.
3. In an app on another device choose **A host I run myself**, type the address and sign in.
4. At home plain `http` works. From elsewhere the apps send nothing to an `http` address, so `https` is needed.

The image can be fetched without signing in (tried for `latest` while writing this).

**Moving an existing account there** works from the form that moves an account, with two present gaps:

- The new host is not added as a storage place. Afterwards open **Storage places**, choose **Connect your own host**, and give the same address, email and password. Until then no file goes to the host.
- The app does not remember which host it is. **Change its address** therefore refuses with "That is another host", until build step 1 is done.

Keep another copy of the files and the new recovery key. Do not sign out before the files are at a storage place.

A host made this way is not lost later: the program can take it over (section 9).

## 2. Faults in the present code that come first

| What the code does now | What it causes | Repair |
|---|---|---|
| `rehost` in `core/src/storage.js` switches to the new account without setting `hostId` and without adding the host as a place. Only `begin()` does both. | No files go to the new host, and its address cannot be changed. From one own host to another, the old id stays, so requests for the old host's files go to the new one. | Section 11 |
| `rehost` switches at once, and deletes an account that lived on the device, before the recovery key is shown | A failure later leaves no way back | Make, prove and switch become separate steps |
| `moveHost` trusts the id from `/api/v1/about`, which anyone can read | Somebody can copy the id, send a link and receive the sign-in token | The host proves itself (section 10.3) |
| The first account owns the host, whoever makes it | A new host can be taken by a stranger | One-time first code (section 5) |
| `remove` in `host/src/accounts.js` deletes the account but not `files/<id>` | Locked files stay on the disk, and nobody can see or delete them | Section 11, step 8 |
| `host-page.ts` says other devices need `https` | Wrong for the home network | New words (section 12) |
| `web-image.yml` only warns when the image is not public | Every fresh setup would fail | The release stops instead |

## 3. Technology

**C++ with WebView2, as in `drive/`, with pages from `ui/`, packed into one file like `drive/pack.mjs` does.**

| | C++ and WebView2 | Electron portable | C# WPF |
|---|---|---|---|
| One file | Yes | Yes, unpacks at each start | Yes |
| Size | Small, limit set after measuring | Large | Very small |
| Look of the main app | Same components and words | Same | A second interface to maintain |
| Already here | Window, packer, sign-in rules, tests | Yes | Only a small window |

- No runtime folder and no installer. Windows 11 has WebView2. If it is missing, a plain Windows message says so and links to Microsoft. The drive has no fetching step to reuse, so none is assumed.
- **This computer:** `docker.exe` is started directly with a list of arguments, never through a shell.
- **Another computer:** Windows' own `ssh.exe` runs `docker` there. `docker -H ssh://`, which `desktop/src/local/far.mjs` uses, is not used here, because the Docker program would then also be needed on this PC.
- On the far side every argument may hold only `A-Z a-z 0-9 _ . / : @ = , + -`. Names, folders and other free text travel inside the standard input. So no quoting for a far shell is needed.
- Everything that decides something is plain C++ that also builds on Linux as `host-tool`, so GitHub can try it with a real Docker.

### The tracked compose file is the one source

Values cannot simply be set beside `ssh`: they do not reach the far shell, and Compose would also read an `.env` file lying in the folder where it starts over there. Therefore:

1. `scripts/host-pack.mjs` reads `compose.yml` with the `yaml` package the repository already has, and stores it as JSON in the program. Compose accepts JSON.
2. The program fills in every value itself, writes `$` as `$$`, and keeps only the services this host uses, without their `profiles` line. The finished file has nothing left to fill in, so neither an `.env` nor a setting of the far shell can change it.
3. It is sent with `docker compose -p <project> -f - up -d --remove-orphans`.
4. Because the file names every helper in use, `stop`, `down` and updates reach the helpers too. Plain `down` on a file with profiles would leave them running.
5. What was chosen is read back later from `docker inspect`, so a lost list costs nothing.

Hooks a test needs: an `.env` with a hostile port in the far home folder must change nothing.

## 4. Parts

```
hostapp/
  engine/   run, place, check, ports, compose, hosts, prove, outside, keep, adopt, plain, jobs  (.h, .cpp)
  app/      main.cpp                window and bridge
  tool/     main.cpp                host-tool, for tests
  ui/       pages: where, check, settings, start, ready, outside, host, backup, remove
  design/   canvas, boards
  test/     engine.cpp, fake-docker.mjs, fake-ssh.mjs, pages.mjs, fits.mjs, parity.mjs, app.mjs, real.mjs, far.mjs, build.ps1
compose.yml            the tracked file
host.bat               in the root
scripts/host.ps1       what host.bat runs
scripts/host-pack.mjs  puts pages, the compose file and release.json into the program
docs/HOST-SETUP.md, docs/articles/host.md, docs/articles/host.yue.md
```

`drive/app/window.cpp`, `pack.cpp` and `drive/engine/src/http.*` move to `drive/shell/`, and both programs link that. The page address, the mark at the end of the file and the program name become settings. All tests of the drive must stay green after this step alone.

`release.json` inside the program: `{version, image, digest, records, helpers: {tailscale, caddy, cloudflared}}`. Helpers are named by digest too. `records` is the number of the format in which accounts are kept.

## 5. Changes in the host

| Change | Detail |
|---|---|
| `FIRST_CODE_HASH` | The SHA-256 of a random 128-bit code. While there is no account, `POST accounts` needs the code. Compared in constant time; wrong tries count towards the existing limit; a used hash is written to `host.json` and never counts again. |
| When the last account is removed | The used code stays used. The program makes a new one with **New first code**. An old link in a browser history opens nothing. |
| `/api/v1/about` | Keeps `name: "Material Storage"`, because `auth.ts` recognises a host by it. New fields: `title` (the name people gave it), `first: "code"`, `hostKey`. |
| `HOST_TITLE` | The starting title, up to 40 characters. The owner can change it. It is always shown as text. |
| Host key and `POST /api/v1/prove` | Section 10.3 |
| `HOST_ADDRESSES`, and a list on the owner's page | The addresses this host goes by. Not in `about`. |
| `INSIDE_PORT` | A second listener for Caddy or the tunnel. Only it trusts one forwarded address. |
| Quieter log | `main.js` prints the port only, no address |
| `node host/src/main.js --facts` | Prints `{accounts, bytes, shared}` and no name |
| `DELETE account` with `files: true` | Also removes `files/<id>` and the shared parts that account put there |

`OPEN_ACCOUNTS` and `PROXIES` stay as they are. `OPEN_ACCOUNTS` counts only at the very first start, because the host saves it. The program passes it then, and says that the owner changes it later on the host's own page.

A host without a code behaves as today.

## 6. The tracked `compose.yml`

It must go on working with plain `docker compose up -d`.

```yaml
# docker compose up -d        then open http://localhost:8787
services:
  storage:
    image: ${HOST_IMAGE:-ghcr.io/ding-ding-projects/material-storage}
    restart: unless-stopped
    ports: ["${HOST_BIND:-0.0.0.0}:${HOST_PORT:-8787}:8787"]
    volumes: ["storage:/data"]
    environment:
      OPEN_ACCOUNTS: "${OPEN_ACCOUNTS:-}"
      PROXIES: "${PROXIES:-0}"
      FIRST_CODE_HASH: "${FIRST_CODE_HASH:-}"
      HOST_TITLE: "${HOST_TITLE:-}"
      HOST_ADDRESSES: "${HOST_ADDRESSES:-}"
      INSIDE_PORT: "${INSIDE_PORT:-}"
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    stop_grace_period: 30s
    logging: { driver: json-file, options: { max-size: 1m, max-file: "3" } }
  tailscale:
    profiles: [tailscale]
    image: ${TAILSCALE_IMAGE:-tailscale/tailscale}
    network_mode: service:storage
    environment: { TS_STATE_DIR: /var/lib/tailscale, TS_USERSPACE: "true", TS_AUTH_ONCE: "true", TS_HOSTNAME: "${TS_NAME:-storage}" }
    volumes: ["tailscale:/var/lib/tailscale"]
    restart: unless-stopped
  caddy:
    profiles: [caddy]
    image: ${CADDY_IMAGE:-caddy:2}
    command: ["caddy", "reverse-proxy", "--from", "${HOST_DOMAIN:-localhost}", "--to", "storage:8788"]
    ports: ["80:80", "443:443"]
    volumes: ["caddy:/data"]
    restart: unless-stopped
  tunnel:
    profiles: [tunnel]
    image: ${TUNNEL_IMAGE:-cloudflare/cloudflared}
    command: ["tunnel", "--no-autoupdate", "run", "--url", "http://storage:8788", "${TUNNEL_ID:-none}"]
    volumes: ["tunnel:/home/nonroot/.cloudflared"]
    restart: unless-stopped
volumes: { storage: , tailscale: , caddy: , tunnel: }
```

- **No `name:` line.** With a fixed name, every setup whose folder is called something else would suddenly look empty. The program gives its own name with `-p`.
- **No `start_interval`.** It needs Docker Engine 25, and older ones refuse the whole file. The program asks the host inside its container every two seconds instead.
- The program labels every service and every volume: `material-storage.host=<setup id>` and `material-storage.part=<which>`. The setup id is random and made by the program. It is not the host's own id.
- The program makes each volume itself, with labels, and enters it in the finished file as `external: true` with its full name. Restoring, moving and going back then only change that name.
- A folder the person chose takes the place of the volume.
- With Caddy or the tunnel, `INSIDE_PORT` is `8788`, which is never published. Only the services of this one host share its Docker network.
- **With Tailscale there is no inner door.** Its container shares the network of the host, so a device in the tailnet could reach such a door directly and invent an address. Tailscale leads to the ordinary door, which trusts nobody. The price: everyone who comes through Tailscale shares one limit on wrong passwords, beside the limit for each email. Tailscale cannot be used together with Caddy or the tunnel for the same host.
- No value is a password, token or key. `FIRST_CODE_HASH` cannot be turned back into the code.

## 7. Screens

Wizard at the first start, list afterwards. Themes, text sizes and words come from the main app. English, Hong Kong Cantonese or both. It can be used by keyboard alone and is complete at 360 px. Each host has its own queue, so one slow step does not hold up another. Movement stops when Windows asks for less.

### 7.1 Where

**"Where should your host live?" / 「你個主機想放喺邊？」**

- **This computer / 呢部電腦**: "It answers only while this computer is awake and Docker is running." / 「部電腦要醒住，Docker 要開住，先用得。」
- **Another computer / 另一部電腦**: type `user@machine`, or choose a name from your own ssh settings. Typed text follows the `HOST` rule of `far.mjs`. A plain name such as `pi` is accepted only when it is in that list. "Passwords are never asked for here." / 「呢度唔會問你攞密碼。」
- **Take over a host that runs already / 接手一個已經行緊嘅主機** (section 9)
- Several can be ticked. Each gets its own host. "They are separate hosts, not copies of each other." / 「佢哋係各自獨立嘅主機，唔係互相嘅備份。」

Then: **"Is that computer at home, or rented somewhere?" / 「嗰部電腦喺屋企，定係喺出面租嘅？」** This is asked, not guessed: a rented server often shows only a private address, and a home computer may have a public IPv6 address. Rented means that the host listens only to itself until `https` works. At home it listens on IPv4.

### 7.2 Check

Five lines, each with a tick or what to do: reached, Docker is there, Docker runs, Compose is there, enough room.

On this computer there are two more:

- **Sleep.** "This computer sleeps after {n} minutes. Then nobody reaches the host." / 「呢部電腦 {n} 分鐘之後會瞓，之後冇人連到個主機。」 The button opens Windows' own power page. The program changes nothing.
- **After a restart.** "Docker Desktop has to start when you sign in. Switch that on in its settings." / 「喺 Docker Desktop 設定度開返『登入時啟動』。」 It is off by default. Also: after a restart of Windows nothing answers until somebody has signed in.

For both reasons the second machine is suggested first.

### 7.3 Settings

- **Name / 名**: "Home" / 「屋企」
- **Port / 連接埠**: a free one is filled in.
- **Where to keep things / 擺喺邊**: "Docker keeps it (recommended)" / 「由 Docker 保管（建議）」, or a folder on that computer.
- **Who may make an account / 邊個可以開戶口**: "Only people I invite" / 「淨係我邀請嘅人」 (chosen), or "Anyone who can open the address" / 「開到個網址嘅人都得」. "You can change this later on the page of your host." / 「之後可以喺主機個頁面改。」

### 7.4 Start

Real steps: fetch, start, wait until it is well, try the address. No percentage where Docker gives none. **Cancel / 取消** says what stays.

### 7.5 Ready

**"Home is ready" / 「「屋企」搞掂」**

- The address, large, to press and to copy.
- A code for the camera. "Your phone must be in the same network." / 「電話要喺同一個網絡。」
- **"The first account is yours" / 「第一個帳戶就係你嘅」**: "The code holds a one-time key, so nobody can take the host before you." / 「個碼有條一次性鎖匙，冇人可以搶先攞咗個主機。」
- **Open here / 喺度開** and **It opened on my phone / 電話開到喇**.
- The page changes to "Your account is made. You are the owner." / 「你個帳戶開咗。你係主人。」 when the host reports an account.
- **Invite someone / 邀請人** opens the owner's page on the host. Making an invitation needs the owner's sign-in, and this program never has it.

### 7.6 My hosts

A card for each: name, where, state, version, number of accounts, room used, last backup. Actions: Open, Show the code, Update, Back up, Restore, Move, Logs, Away from home, Stop or Start, New first code (only without accounts), Remove.

**Find hosts again / 搵返啲主機** looks on a chosen computer for labelled containers **and for labelled volumes without a container**, so data that was kept after a removal is found too.

### 7.7 Logs

Live, with follow, pause and search, for the host and its helper. Addresses, emails, sign-in links and long codes are covered. **Show as it is / 照樣顯示** uncovers them on screen only. Nothing is saved.

### 7.8 Remove

Step one removes the host and its helpers and keeps the data. Step two, **"Delete everything in it too" / 「入面嘅嘢都刪埋」**, shows accounts, size and last backup, and asks for the name of the host to be typed.

## 8. Each step and its failure

`{x}` appears on screen only.

Every `ssh` call uses: `-T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ForwardAgent=no -o ForwardX11=no -o ClearAllForwardings=yes -o PermitLocalCommand=no`. Options on the command line win over the person's own file, so a loose setting there cannot let a strange or changed computer through.

| Step | What is done | English | 廣東話 | Way on |
|---|---|---|---|---|
| Write the address | Rule in 7.1 | "Write it as name@computer, for example pi@192.168.1.20." | 「要寫成 名@電腦，例如 pi@192.168.1.20。」 | Stay |
| Reach it | `ssh` as above | "That computer did not answer. Is it on, and in the same network?" | 「嗰部電腦冇回應。開咗未？係咪同一個網絡？」 | Try again |
| First time | The key is fetched with `ssh-keyscan` and its fingerprint shown. Only after the person compared it is that exact key added to `known_hosts`. Behind a jump host this is done in a terminal instead. | "This computer has not met that one before. Compare this with the one shown there." | 「呢部電腦未見過嗰部。同嗰邊顯示嘅對一對。」 | It is the same / Stop |
| Key changed | Stop. No button to go on. | "That computer shows a different key from last time. Nothing was sent." | 「嗰部電腦條鎖匙同上次唔同。乜都冇送出。」 | How to check |
| Sign in | Keys or the ssh agent only | "It did not let you in with a key. Open a window where ssh itself sets one up." | 「用鎖匙入唔到。開個窗，由 ssh 自己整返條。」 | Opens a terminal; the person types there |
| Docker is there | `docker version --format json`; also the usual folders when ssh does not find it | "Docker is not on {where}." | 「{where} 冇 Docker。」 | Section 8.1 |
| Docker runs | Server half of that answer | "Docker is installed but is not running." | 「裝咗 Docker，但係未開。」 | How to start it |
| May use Docker | "permission denied" | "You may not use Docker there. Whoever looks after it can add you. That gives the same power as an administrator." | 「你喺嗰度用唔到 Docker。叫管理嗰個人加你。加咗等於有管理員權力。」 | Shows the line; never runs it |
| Linux containers | The server says `windows` | "Docker is set to Windows containers. Switch it to Linux containers in its menu." | 「Docker 而家用緊 Windows 容器。喺選單轉返 Linux。」 | Try again |
| Compose | `docker compose version` | "The Compose part of Docker is missing or too old." | 「Docker 嘅 Compose 部分冇咗或者太舊。」 | Docker's own page |
| Kind of machine | amd64 or arm64 | "There is no version for this kind of computer." | 「冇呢款電腦用嘅版本。」 | Other computer |
| Free port | From 8787 up; the start itself is the real check | "Port {n} is taken. {m} is free." | 「{n} 有人用緊。{m} 得閒。」 | Use {m} |
| Folder | Absolute, not a system folder, empty or ours; written and read by a throwaway container of the same image | "The host cannot write in that folder." | 「主機寫唔到入嗰個資料夾。」 | Let Docker keep it / other folder. Rights are never changed. |
| Room | Measured in a container on the data. The host stops taking files below 256 MB. On Docker Desktop this is the room of its own disk. | "Only {n} is left there." | 「嗰度淨返 {n}。」 | Go on / other place |
| Fetch | `docker pull image@sha256:...`, three tries | "The download stopped. What arrived is kept." | 「下載停咗。落咗嘅會留返。」 | Try again |
| Not allowed | "denied" or 401 | "GitHub did not give out this version. Try later, or get a newer program." | 「GitHub 唔畀呢個版本。遲啲再試，或者攞個新啲嘅程式。」 | Try again |
| The right one | Digest compared with `release.json` | "What arrived is not what was published, so it was not started." | 「收到嘅同發佈嘅唔同，所以冇開。」 | Try again |
| Start | Section 3 | "It did not start: {reason}." | 「開唔到：{reason}。」 | Logs / other port / undo |
| Well | Asked inside every 2 s, up to 120 s | "It started, but it is not well yet." | 「開咗，但係未正常。」 | Wait / logs / stop |
| Answers from the network | `about` at the network address must show the same id and version as inside | "It runs, but {address} does not answer. A firewall may be in the way." | 「行緊，但 {address} 冇回應。可能俾防火牆擋住。」 | Section 8.2 |
| Something else answers | Another id, or not a host | "Something else answers at that address." | 「嗰個網址係第二樣嘢應門。」 | Other port |
| It sleeps later | The card says when it was last seen | "No answer since {time}. That computer may be asleep." | 「由 {time} 起冇回應。可能瞓咗。」 | Look again |
| Many at once | Each separate | "Home is ready. Attic did not work." | 「「屋企」得咗。「閣樓」唔得。」 | Only that one again |

If the window is closed in the middle, the next start reads what is there by label and offers **Go on / 繼續** or **Undo / 還原**.

### 8.1 When Docker is missing

**This computer.** Docker offers an installation for one user that needs no administrator. It is suggested. Switching on WSL for the first time does need an administrator, once.

1. The page says exactly what is missing and whether Windows will ask for an administrator.
2. After a press the official installer is fetched, its signature is checked, and it is started the ordinary Windows way.
3. **The person answers any question of Windows.** The program never answers, hides or avoids it. After a "no": "Nothing was installed. You can use another computer instead." / 「冇裝到嘢。你可以用另一部電腦。」
4. Docker is looked at again. The word of the installer is not enough.

If Windows needs a restart the page says so; the program never restarts anything. Docker Desktop has its own licence and is not free for larger companies. The person accepts it in Docker's own window.

**Another computer.** The program installs nothing there. It shows Docker's page for that system.

### 8.2 What "answers from the network" proves

- **Another computer:** this PC asks over the network, so it is real proof for that network.
- **This computer:** asking its own address does not show that the Windows firewall lets a phone in. "This computer can open it. Now try your phone." / 「呢部電腦開到。而家試吓電話。」 It counts as proven when the person says that it opened on the phone.
- If the phone cannot open it, the page explains the two usual causes: the network is set to Public, or there is no rule for the port. It opens Windows' own page and adds no rule by itself.
- A home address can change. The page suggests a fixed one in the router, and **Find it again / 搵返佢** looks for the same host.

## 9. Taking over an older host

For a host from section 1 or from an older compose file. It is recognised by the title that the image carries, and the person confirms it. Nothing is taken over silently.

1. Read its port, its settings and the place of its data.
2. Fetch the image of this version while the old one runs.
3. Stop the old container and keep it, with automatic restart off.
4. Start the new one on the **same data** and port. An old Compose setup keeps its project name.
5. Wait and prove, and compare the host's own id and number of accounts.
6. If anything is wrong, remove the new container and start the old one again.
7. Later, with a press, remove the old stopped container. Its data is never touched.

An old volume has no label and cannot get one. Before such a host is removed with its data kept, the page shows the name of the volume and explains how to take it over again by that name. For a setup made with a compose file, the page also says not to run that file again.

## 10. Away from home, and proving which host it is

### 10.1 The three ways

**"Do you want to reach it when you are out?" / 「出咗街都想用？」** "No, only at home" / 「唔使，淨係屋企」 is chosen.

| | Tailscale (suggested) | Caddy with your own name | Cloudflare tunnel |
|---|---|---|---|
| Who can open the sign-in page | Devices in your tailnet | Everybody | Everybody |
| Needs | A Tailscale account, its app on each device | A domain, ports 80 and 443 opened in the router | A Cloudflare account and a domain there |
| Who can read what passes | Nobody in between | Nobody in between | **Cloudflare can.** Files stay locked; emails, sign-in proofs, sizes and times do not, and it could change the page |
| In plain words | "Safest for you and your family." / 「自己同屋企人用，最穩陣。」 | "Good, but the whole internet can knock." / 「幾好，不過全世界都可以嚟敲門。」 | "No ports to open, but you trust Cloudflare." / 「唔使開埠，但你要信得過 Cloudflare。」 |

For the two public ways the page also asks for invitations only and a long password.

**Tailscale.** A container of its own, its state in its own volume.

1. No key is asked for, kept or built in. The sign-in link is read from the container's state and shown as a button and a camera code. Signing in happens only on Tailscale's page.
2. Shown states: waiting, joined, failed.
3. The person switches on HTTPS in Tailscale's console. The machine name then appears in a public list of certificates, so a dull name such as `storage` is suggested.
4. `tailscale serve` passes https to the host. The feature that opens it to the internet stays off, and the program stops if it finds it on.
5. Whenever the host's container is replaced, the Tailscale container is replaced too, because it shares its network. Its address is proven again afterwards.
6. If this PC is not in the tailnet, the page says that it could not check and asks for a try on the phone.

Plain `http` at a `100.x` address does not work: `privateIp` in `core/src/vpn.js` does not count those as home. That stays.

**Caddy.** Before starting: does the name lead here, and are 80 and 443 free? One host for each machine. Failures: "The name does not lead here yet." / 「個名未指到嚟呢度。」 "Port 80 or 443 is used by something else." / 「80 或者 443 有人用緊。」 "No certificate came. The router may not pass port 80 on." / 「攞唔到證書。可能路由器冇放 80 過嚟。」

**Cloudflare tunnel.** The person first agrees to Cloudflare's terms. In the container: sign in (on Cloudflare's page), create the tunnel, give it a name, run it **by its id**. The account certificate left by the sign-in can do more than run one tunnel, so it is deleted once the tunnel exists. The free quick address is not offered for a host with accounts: it changes each time and is meant for testing.

### 10.2 After it works

The card shows both addresses and the code uses the `https` one. The new address goes on the host's list, and the apps are offered the change.

### 10.3 The same host, proven

The public id alone proves nothing. So:

- The host makes an Ed25519 key once and keeps it in `host.json`. `about` shows the public half. An app remembers it when it signs in.
- Before an app uses a new address with an existing sign-in, it sends a random number and **that address** to `POST /api/v1/prove`. The host signs both, and only for an address on its own list. A stranger who passes the question on to the real host gets no signature for their own address.
- The token goes to the new address only when the signature is right.
- The list is filled by this program, or by the owner on the host's page while signed in at the old address.
- Otherwise the app says: "This address could not prove that it is your host. Sign in there only if you know it is yours." / 「呢個網址證明唔到係你部主機。你肯定係你嘅先好喺嗰度登入。」 The person then signs in again with the password, as at any new host.
- An older host without a key: the app goes over by itself only from `http` to `https` under the same name, where the certificate speaks for the name. Any other address needs a new sign-in.

## 11. Afterwards, and moving accounts

### 11.1 Looking after a host

**Update.**

1. Fetch the new image while the old one runs.
2. Stop the old host. Copy `accounts/` and `host.json` into a labelled volume of their own. `shared/` is **not** copied: it holds parts of up to 80 MB each, and files never change once written.
3. Start the new version on the same data, listening only to the machine itself on a spare port. Wait until it is well and compare id and number of accounts.
4. Good: open it on the usual address and prove it. Bad: stop it, put the copied records back, start the old digest. "The new version did not get well, so the old one is back. Nothing was lost." / 「新版本唔正常，所以用返舊嗰個。乜都冇唔見。」 This is true, because no device could reach the new version yet.
5. Once it was open, the program never puts old records back by itself. Going back is offered only when both versions have the same `records` number, and then with today's records.

The program itself: it looks for a newer release, fetches the new file beside itself after a press, checks it against `SHA256SUMS.txt`, and starts it.

**Back up.** The host stops so that the copy agrees with itself, and starts again even when the backup fails or is cancelled. A throwaway container without network and with read-only data sends the files to this PC. The result is one file and a small `.json` with version, size and sum, and it is read back before "done" appears. "Files in it are locked. Email addresses and sign-in proofs are not, unless this backup has a password." / 「入面啲檔案係鎖住嘅。電郵同登入證明就唔係，除非備份有密碼。」 A password is chosen from the start and uses libsodium.

**Restore.** Check the sum, and that the file holds only `accounts/`, `files/`, `shared/` and `host.json`, with no links and no paths leading out. Put it into a **new** labelled volume, start it privately as in an update, then switch. The old data stays until the person removes it.

**Move.** Stop, back up, restore on the other computer, prove it, mark the old one as moved with automatic restart off. Two hosts with the same key must never run together, so **Start** on the old one warns first. Apps then need the new address once, with the proof from 10.3.

**Stop.** Stops the host and its helpers, and they stay stopped after a restart of the machine.

**Remove.** `down` for that project with all its helpers, so no way in from the internet stays open. The sign-ins of helpers are deleted, and the page names what the person should also remove at Tailscale or Cloudflare. Never `prune`. Never a container without our label, except one the person takes over. A chosen folder is never deleted; the program shows where it is.

**Nothing private is written down.** The list of hosts is sealed for this Windows user under the local app data folder. The program's log holds step names, times, result codes and versions. A report is shown in full before it is copied, with addresses, names, emails, folders and long codes replaced by words. The first code is only kept in memory; if the program closes before it is used, a new one is made. While `ssh` runs, the far address is visible in this PC's list of running programs, which cannot be avoided. The settings of a container, its addresses included, are visible to whoever may use Docker on that machine.

### 11.2 Moving an account

| From, to | Today | To add |
|---|---|---|
| This device to own host | Account moves, host not fully connected | The repair in section 2 |
| Firebase to own host | The same; the old account stays | The repair, then closing the old one |
| Own host to own host | The same, and the old host's files look missing | The repair; for a whole host use **Move** |
| Own host to Firebase | Account moves; files stay on the host | Files first |
| Any host to this device | The core accepts it, no screen offers it | "Only on this device. Your other devices cannot use it." / 「淨係喺呢部機。你其他機用唔到。」 |

Firebase keeps one small locked record and never a file. An account that leaves its own host for Firebase therefore needs another storage place first.

Order, each step shown with its tick:

1. **Sync.** Everything is out. If not: "Some changes are not saved yet. Connect and try again." / 「有啲改動未儲存。連返線再試。」
2. **Keep the old host as a place of its own.** Today it uses the account's own sign-in. It gets a separate one through `place.host` before anything moves.
3. **Make the new account** without switching. An unfinished move is kept sealed on the device, so it can go on after a restart.
4. **Show the new recovery key** and ask for a few of its characters. "The old key does not open the new account." / 「舊鎖匙開唔到新帳戶。」
5. **Prove it.** Read the record back. At an own host also write, read and remove one small test part.
6. **Switch.** Take the newest record along, set the host's id and key, add the host as a place. Only now does the old account stop being the one in use.
7. **Other devices.** A note inside the old locked record says where the account went. Devices that still use it offer the new host by name and address; the person signs in there.
8. **Close the old account**, later and as a separate step with the password. First every file must be safe somewhere else, and the old host is taken off the list of places. At an own host its files and shared links go too; links that were sent from there stop working, and the page says so. If it fails, both accounts stay and a reminder remains. The owner of a host with other people cannot be removed before them.

If steps 1 to 5 fail, the old account is still the one in use and nothing was deleted. This also holds for an account on the device. To go back, run the same the other way. An email that still has an account there is refused, so close that one first or use another email.

## 12. Connecting in one step

```
http://192.168.1.20:8787/#first=<code>     the first account, once
https://storage.example.net/#join=<code>   an invitation, once, seven days
https://storage.example.net/#in=<email>    my second device (exists today)
https://storage.example.net/#here          only the address
```

What follows `#` is not sent and not logged. The page takes it out of the address bar at once.

1. The camera opens the host's own page. It works there without any app.
2. At the top: **Open in the app / 用個 app 開**, through `material-storage://connect?to=<address>#join=<code>`. If nothing opens, the page stays and says why.
3. The app asks the host who it is and shows **"Connect to Home?" / 「連去「屋企」？」** with the full address and one of these:
   - https: "The connection is locked." / 「連線有鎖。」
   - http at home: "At home only. Others in this network could look on." / 「淨係喺屋企用。同一個網絡嘅人有機會睇到。」
   - http elsewhere: "This address has no https, so your sign-in could be read on the way. Nothing was sent. Ask for its https address." / 「呢個網址冇 https，登入資料有機會俾人睇到。乜都冇送出。問佢攞 https 網址。」 There is no button to go on.
   - No answer: "It does not answer from here. At home? Try the same Wi-Fi." / 「喺度連唔到。喺屋企？試吓同一個 Wi-Fi。」
4. **Connect / 連接** fills in the right form. The person still types the password.
5. When already signed in, the app offers **Use the new address / 用新網址** after the proof in 10.3, or **Move my account here / 將我個帳戶搬過嚟**, or **Not now / 唔使住**.

A link never signs in, moves or replaces anything without a press. The name of a host is never trusted alone. Another app can claim the same kind of link, so it carries only one-time codes.

| Part | Change |
|---|---|
| `core/src/accounts/connect.js` (new) | Reads and checks links: only `http` and `https`, no name or password in the address, nothing unknown |
| `core/src/accounts/own.js`, `storage.js` | First code, title, proof, the split move |
| `ui/src/files/connect.ts` (new) | The question above, for every app |
| `ui/src/files/auth.ts`, `invite.ts` | The new links; **Scan a code / 掃個碼** beside the address |
| `ui/src/files/host-page.ts` | Invitation as link and camera code; the list of addresses; "At home http works. From elsewhere it needs https." / 「喺屋企用 http 得。喺出面就要 https。」; the same lines as `compose.yml` |
| `desktop/src/handoff.mjs`, `main.mjs` | `parseLink` also accepts `connect`. **The portable app does not answer links until the person allows it**, which exists today as `links:state`. The setup text says so and the address can be pasted. |
| Android and iOS | The link type in both. Scanning inside the app comes last, because the phone's own camera already does it. |

Until the drive program has the same question, the address is typed there.

### With only a phone

The program runs on Windows, so a phone alone cannot use it. The guide gives the honest way: an ssh app on the phone, the line from section 1, and then the host's page in the phone's browser. The owner's page shows the version, the people, the room, invitations, and the two lines that update a host started by hand. Once the host runs, the phone needs the PC only for backup, moving and repair.

## 13. `host.bat`

It runs `scripts/host.ps1`, which takes the filled-in service list from the newest release. It uses the same labels and names as the program, so each can manage hosts of the other.

- `host.bat --detached`: check Docker, fetch by digest, start, wait up to 120 s, show the address, the port and the whole link, and return. On failure it says why and returns a number other than 0.
- `host.bat --logs`: state and live logs. **F** follow, **S** next service, **Q** leave. Leaving stops nothing.
- Double press: a menu for the arrow keys with Start, Logs, Stop, Open, Leave.
- `--where name@computer` works over SSH with the same options as section 8. `--name` chooses a host. A host that exists keeps its port, place and data.
- It asks for no administrator and installs nothing. The first code is shown once, on the screen only.

## 14. Tests, release and build steps

### 14.1 Tests with stand-ins, on every push

1. `engine.cpp` on Linux and Windows: addresses, allowed characters, filling in the service list, covering private things, backups with bad paths.
2. A made-up answer for **every row** of section 8. A hand-written list fails the test when a row has no case.
3. **Nothing private gets out:** a run with marked addresses, names, emails and codes, then a search through log, report, list and output. With the covering switched off the test must fail.
4. **Only ours:** each recorded command is compared with a list. `prune`, a volume removed without the second step, or a foreign container fails.
5. Every `ssh` call has all options of section 8, also when the person's own file says the opposite.
6. Pages: 360, 700 and 1040 px, three language settings, text at 100, 160 and 200 percent, keyboard only, less movement, and comparison with the boards.
7. The real program on Windows for x64 and on Windows for ARM, as an ordinary user, from an empty folder.
8. Host and core: first code right, wrong, twice, two at once, and after the last account is gone; a copied id with another key; a proof passed on by a stranger; a forged address on both doors; every row and every step of 11.2 with the network cut; each kind of link.

### 14.2 Tests with a real Docker, on `ubuntu-24.04`

1. Start, first account, invited account, files, restart, everything still there.
2. Three hosts side by side. Stopping and removing one leaves the others and a stranger's container alone.
3. A second machine: a Docker of its own with an ssh server and its own disk, and a hostile `.env` in its home folder.
4. Update from the last published image, then to a broken one that must go back. Records are the same before and after.
5. Back up, damage one byte (refused), restore, move, sign in, open the file.
6. Port taken, disk nearly full, folder without rights, network cut, program ended in each step.
7. Old compose file in a folder with **another name**, then the new file: same data. The `docker run` line of section 1, then taken over: same data.
8. Caddy with its own test certificates. After Stop and after Remove no helper runs and 80 and 443 are free.
9. Data kept after Remove is found again and started.
10. `host.ps1` in all modes; its service list equals the program's.

**GitHub cannot show:** Docker Desktop with Linux containers, the administrator question, sleep, a phone coming through the Windows firewall, a real Tailscale or Cloudflare account. These are tried by hand before the roadmap item is ticked, and a release does not claim them before.

### 14.3 Release

1. `web-image.yml` gives out the digest of the image it pushed, compares it with the registry, and **fails** when the image cannot be fetched without signing in.
2. In `desktop-release.yml`, `host-app` compiles beside the others. `host-pack` needs it and `web`, puts everything together and starts the packed program once. `publish` needs `host-pack`.
3. Exact names in `scripts/release-files.mjs` and its test: `Material-Storage-Host-<version>-Portable.exe`, `Material-Storage-Host-<version>-compose.yml` with the digest in it, and `Material-Storage-Host-<version>-release.json` for `host.bat`. All are in `SHA256SUMS.txt`, the notes and the download page.
4. `paths` already begins with everything. Only **exclusions** are added: `!hostapp/design/**` and `!hostapp/*.md`.
5. Runs that are not for `main` push no image, use a stand-in digest, are named `TEST` and cannot publish.
6. After publishing: fetch the program, check its sum, read its digest, pull that digest without signing in.

The program is unsigned unless the project gets a certificate. The download page says that Windows may warn, and shows how to compare the sum.

### 14.4 Build steps

Each can go to `main` alone.

| # | Step | Done when |
|---|---|---|
| 1 | Repair `rehost`: make, prove, switch; host id and place are set | After each direction of a move to an own host a second device opens a file, and the address can be changed. With a cut in each step the old account still works. |
| 2 | Host: key and proof, address list; apps use them | A copied id and a passed-on proof never receive a token |
| 3 | Host: first code, title, inner door, facts, quieter log | Host tests pass; an old host starts unchanged |
| 4 | `compose.yml` | Test 7 of 14.2 for folders with other names; plain `up -d` still works |
| 5 | Boards for every screen, in both languages, wide and narrow | The owner has seen them |
| 6 | Shared shell; empty packed program; size limit from the measured size | All drive tests green; it opens alone in an empty folder |
| 7 | `run`, `place`, `check`, `plain` | A case for each row up to "Kind of machine" |
| 8 | `ports`, `compose`, `prove`, `hosts` | `host-tool` starts a real host and finds it again |
| 9 | The same over ssh | Second-machine test green, hostile `.env` included |
| 10 | Pages from Where to Ready, with sleep and restart checks | Program and page tests green |
| 11 | Logs, stop, start, remove, find again | "Only ours" green; kept data is found |
| 12 | Taking over an older host | Both old kinds keep their data; a failure brings the old one back |
| 13 | Digest, packing, release files | A release holds the program; its digest pulls without signing in |
| 14 | Connect links, the question, invitations as codes, new words on the host page | Each link ends at the right filled-in form in a browser |
| 15 | Links in the desktop, Android and iOS apps | Tried with the app closed, open and signed in |
| 16 | Update, back up, restore, move | Tests 4 to 6 of 14.2 green |
| 17 | Tailscale, then Caddy, then Cloudflare | Stand-in tests green; each tried once by hand with the owner's account |
| 18 | The rest of 11.2: files first, note for other devices, closing, back to the device | Every row green, also with a cut in each step |
| 19 | `host.bat` | All modes tried on Windows; failures return a number other than 0 |
| 20 | Guides, `OWN-HOST.md`, `README`, download page, pictures of the built program | Links and words checked |
| 21 | The hand list on the PC, the second machine and the phone | What was seen is written down; only then is the roadmap ticked |

After step 13 the owner can set up and keep a host at home with the program. Steps 14 and 15 make connecting one press.

**Done as a whole** means: from the published program on a Windows 11 PC, a host on the second machine is running and proven; a phone made the first account from the code; a second person joined by invitation; an account moved there and back with its files; a backup was restored on another machine; and removing it left the data, until the second step was chosen.

## 15. To check while building

- Tailscale's container without a key: where the link appears, whether it waits or restarts, and `serve` with the shared network. Its pages did not say.
- `cloudflared` running by id after the account certificate is deleted, and the folder its image uses.
- That Caddy replaces a forwarded address sent by a stranger.
- That step 2 of 11.2 keeps the old host's files readable. This is from reading the code only.
- Docker's one-user installation: how the installer is started for it, and whether `docker` is then found at once.
- Older Compose versions with JSON from the standard input.
- The speed of a Windows folder through Docker Desktop. "Docker keeps it" stays the suggestion.
- A far computer that itself runs Windows. Until tried, the page says that only Linux is tested.

Sources for outside facts: [project name](https://docs.docker.com/compose/how-tos/project-name/), [profiles](https://docs.docker.com/compose/how-tos/profiles/), [volumes](https://docs.docker.com/reference/compose-file/volumes/), [settings files](https://docs.docker.com/compose/how-tos/environment-variables/envvars/), [Docker Desktop on Windows](https://docs.docker.com/desktop/setup/install/windows-install/), [tunnel run settings](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/run-parameters/), [Tailscale in Docker](https://tailscale.com/docs/features/containers/docker/docker-params), [Tailscale HTTPS](https://tailscale.com/kb/1153/enabling-https), [Caddy](https://caddyserver.com/docs/command-line).

## 16. Choices for the owner

Work goes on with the proposal until the owner says otherwise.

| Choice | Proposal | Why |
|---|---|---|
| Where the first host lives | The second machine, over SSH | A PC sleeps, and Docker Desktop needs somebody signed in |
| Away from home | Tailscale, and only if needed | Only the owner's devices can open the page |
| Who may make an account | Invitations only | Safe when the address becomes known |
| How Docker is installed on the PC | Docker's own installer for one user | It needs no administrator, except for WSL the first time. Chocolatey would be the other way and usually needs one. |
| Password on backups | On, can be switched off | A backup holds emails and sign-in proofs |
| Files of an account that is closed | Deleted with it, after they are safe elsewhere | Otherwise nobody can see or remove them |
| An existing host | Taken over, old container kept until a later press | No data is copied or lost |
| A signing certificate | Go on without one | It costs money; the page explains the warning |
| Name | Material Storage Host | It says what it is |
