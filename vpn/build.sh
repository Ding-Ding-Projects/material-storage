#!/bin/bash
# Builds the program into build-<system>/. Usage: build.sh [linux|windows] (windows is built on Linux, with mingw-w64)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; for_="${1:-linux}"; "$here/deps.sh" "$for_" 2>/dev/null
more=(); [ "$for_" = windows ] && more=(-DCMAKE_SYSTEM_NAME=Windows -DCMAKE_C_COMPILER=x86_64-w64-mingw32-gcc-posix -DCMAKE_CXX_COMPILER=x86_64-w64-mingw32-g++-posix)
cmake -S "$here" -B "$here/build-$for_" -G Ninja -DCMAKE_BUILD_TYPE=Release -DSSL="$here/deps/ssl-$for_-$(uname -m)" "${more[@]}" >/dev/null
cmake --build "$here/build-$for_"
f="$here/build-$for_/material-storage-vpn"; [ "$for_" = windows ] && { f="$f.exe"; x86_64-w64-mingw32-strip "$f"; } || strip "$f"
ls -l "$f"
