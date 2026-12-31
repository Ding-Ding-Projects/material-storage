#!/usr/bin/env sh
# build-installer.sh - build the Linux installer (.deb), the AppImage and the portable tar.gz.
#
#   ./build-installer.sh --silent    no questions (also -s, or SILENT=1)
#
# Releases are made by GitHub Actions, which runs this same file. Nothing is signed.
set -eu
ROOT=$(cd "$(dirname "$0")" && pwd)
sh "$ROOT/build.sh" --silent
VERSION=$(sed -n 's/.*"version": "\([0-9.]*\)".*/\1/p' "$ROOT/dependencies.json" | sed -n 1p)
export PATH="${XDG_DATA_HOME:-$HOME/.local/share}/material-storage/deps/node-v$VERSION-linux-x64/bin:$PATH"
export CSC_IDENTITY_AUTO_DISCOVERY=false
cd "$ROOT/desktop"
echo "==> Building the installer and the portable apps"
npx electron-builder --linux deb AppImage tar.gz --publish never
cd release
: > SHA256SUMS-linux.txt
for pattern in '*-linux-*.deb' '*-linux-*.AppImage' '*-linux-*-portable.tar.gz'; do
  f=$(find . -maxdepth 1 -name "$pattern" | head -1)
  [ -n "$f" ] || { echo "FAILED: no file like $pattern was made"; exit 1; }
  sha256sum "${f#./}" >> SHA256SUMS-linux.txt
done
cat SHA256SUMS-linux.txt
