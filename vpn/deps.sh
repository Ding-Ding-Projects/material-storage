#!/bin/bash
# Fetches the libraries, each at one exact commit, and builds OpenSSL. Usage: deps.sh [linux|windows|none]
# git checks every byte against the commit's own hash, so nothing else can come in.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; d="$here/deps"; mkdir -p "$d"
take() { # folder repository tag commit
  if [ "$(git -C "$d/$1" rev-parse HEAD 2>/dev/null)" != "$4" ]; then rm -rf "${d:?}/$1"; git -c advice.detachedHead=false clone -q --depth 1 -b "$3" "https://github.com/$2" "$d/$1"; fi
  [ "$(git -C "$d/$1" rev-parse HEAD)" = "$4" ] || { echo "$2 $3 isn't the commit that was looked at."; exit 1; }
}
take openvpn3 OpenVPN/openvpn3 release/3.11.9 268396ca6762d0fbc29f3a5fa619765c3a664fa1
take asio chriskohlhoff/asio asio-1-38-2 8806a6803cde7054c3049d3666d3ec36786568c5
take lwip lwip-tcpip/lwip STABLE-2_2_1_RELEASE 77dcd25a72509eb83f72b033d219b1d40cd8eb95
take json nlohmann/json v3.12.0 55f93686c01528224f448c19128836e7df245f72
git -C "$d/lwip" checkout -q . && git -C "$d/lwip" apply "$here/lwip.patch"
for_="${1:-linux}"; [ "$for_" = none ] && exit 0
take openssl openssl/openssl openssl-3.5.9 45e844fa2a14ec92d146bd8f5778ac130b6625fb
out="$d/ssl-$for_-$(uname -m)"; [ -f "$out/lib/libssl.a" ] && exit 0
[ "$for_" = windows ] && how=(mingw64 --cross-compile-prefix=x86_64-w64-mingw32-) || how=()
rm -rf "$d/build-ssl"; mkdir "$d/build-ssl"; cd "$d/build-ssl"
"$d/openssl/Configure" "${how[@]}" --prefix="$out" --libdir=lib --openssldir=/nowhere no-shared no-tests no-apps no-docs no-module no-engine no-legacy no-dso no-autoload-config no-ssl3 no-tls1 no-tls1_1 no-dtls no-quic no-comp no-zlib no-srp no-psk no-cms no-ts no-ocsp no-ct no-weak-ssl-ciphers no-idea no-seed no-camellia no-aria no-bf no-cast no-rc2 no-rc4 no-rc5 no-md2 no-md4 no-mdc2 no-rmd160 no-whirlpool no-sm2 no-sm3 no-sm4 no-gost no-siphash no-ui-console no-stdio >/dev/null || exit 1
make -s -j"$(nproc)" build_libs >/dev/null && make -s install_dev >/dev/null
