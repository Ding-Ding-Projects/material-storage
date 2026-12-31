#!/usr/bin/env sh
# Builds the Radicle programs that the Linux app carries, from their source on crates.io, into
# desktop/app-radicle. These versions run with git 2.31 and later; newer ones ask for git 2.47, which many
# Linux systems do not have yet. Needs Rust. Without it the app is built without Radicle and says so.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd); OUT="$ROOT/desktop/app-radicle"
SET='radicle-node@0.21.1 radicle-cli@0.23.0 radicle-remote-helper@0.18.1'
if [ "$(cat "$OUT/VERSIONS" 2>/dev/null)" = "$SET" ]; then echo "The Radicle programs are there already."; exit 0; fi
command -v cargo > /dev/null || { echo "No Rust here, so this build has no Radicle."; exit 0; }
T=$(mktemp -d)
for c in $SET; do CARGO_PROFILE_RELEASE_STRIP=symbols CARGO_TARGET_DIR="$T/target" cargo install --quiet --locked --root "$T/out" "$c"; done
mkdir -p "$OUT"
for f in rad radicle-node git-remote-rad; do cp "$T/out/bin/$f" "$OUT/$f"; done
echo 'rad, radicle-node and git-remote-rad come from the Radicle project (https://radicle.dev), under the MIT or the Apache-2.0 licence.' > "$OUT/LICENCE.txt"
echo "$SET" > "$OUT/VERSIONS"; rm -rf "$T"; ls -l "$OUT"
