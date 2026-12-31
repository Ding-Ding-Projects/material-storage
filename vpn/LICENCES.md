# Licences

This folder's own files are under this repository's MIT licence. The program that is built from them also holds:

| Part | Version | Licence | Used as |
| --- | --- | --- | --- |
| [OpenVPN 3 Core Library](https://github.com/OpenVPN/openvpn3) | 3.11.9 | Mozilla Public License 2.0 (chosen from "AGPL-3.0 or MPL-2.0") | unchanged |
| [OpenSSL](https://github.com/openssl/openssl) | 3.5.9 | Apache License 2.0 | unchanged |
| [lwIP](https://github.com/lwip-tcpip/lwip) | 2.2.1 | BSD, 3 clauses | with [`lwip.patch`](lwip.patch) |
| [Asio](https://github.com/chriskohlhoff/asio) | 1.38.2 | Boost Software License 1.0 | unchanged |
| [JSON for Modern C++](https://github.com/nlohmann/json) | 3.12.0 | MIT | unchanged |
| GCC's runtime, and mingw-w64's on Windows | of the build | GPL with the runtime exception; ZPL and public domain | unchanged |

The second program, for WireGuard files (`wireguard/`), holds:

| Part | Licence | Used as |
| --- | --- | --- |
| [wireguard-go](https://git.zx2c4.com/wireguard-go) | MIT | unchanged, the official one |
| [gVisor's network](https://github.com/google/gvisor) | Apache License 2.0 | unchanged |
| [Go](https://go.dev) with golang.org/x/crypto, net, sys and time | BSD, 3 clauses | unchanged |
| [google/btree](https://github.com/google/btree) | Apache License 2.0 | unchanged |

Their exact versions are in [`wireguard/go.mod`](wireguard/go.mod), their checksums in `go.sum`. "WireGuard" is a registered
trademark of Jason A. Donenfeld. This program isn't made or approved by the WireGuard project.

The Mozilla Public License asks that whoever gets the program can get the source of the parts under it. They are used
unchanged, at the exact commit that [`deps.sh`](deps.sh) names. The full texts travel with every release in
`material-storage-vpn-licences.txt`.

OpenVPN is a registered trademark of OpenVPN Inc. This program isn't made or approved by OpenVPN Inc., and has nothing to
do with any VPN service.
