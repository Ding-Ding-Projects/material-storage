#!/bin/sh
# Starts the app on a pretend iPhone and lets it try itself. The app says in the log how it went.
set -eu
app=$1; id=dev.dingding.materialstorage; out=${2:-try}; mkdir -p "$out"
phone=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const l=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort().reverse().flatMap(([,v])=>v).filter((x)=>/^iPhone/.test(x.name));console.log(l[0].udid)')
echo "$(date +%T) starting $phone"; xcrun simctl boot "$phone"
xcrun simctl list runtimes; xcrun simctl list devices booted
# It says by itself what it is busy with. The first start of a new one takes some minutes.
( xcrun simctl bootstatus "$phone" -d & w=$!; ( sleep 540; kill "$w" 2> /dev/null ) & wait "$w" ) || { echo 'The pretend iPhone did not start.'; exit 1; }
echo "$(date +%T) it is up"; xcrun simctl install "$phone" "$app"; echo "$(date +%T) the app is on it"
run() { # what, seconds, log
  echo "$(date +%T) opening the app"
  xcrun simctl launch --terminate-running-process --stdout="$PWD/$out/$3" --stderr="$PWD/$out/$3.err" "$phone" "$id"
  i=0; while [ "$i" -lt "$2" ]; do
    if grep -q "TRY FAILED" "$out/$3" "$out/$3.err" 2>/dev/null; then grep -h "TRY" "$out/$3" "$out/$3.err"; xcrun simctl io "$phone" screenshot "$out/failed.png"; exit 1; fi
    if grep -q "TRY $1" "$out/$3" "$out/$3.err" 2>/dev/null; then return 0; fi
    sleep 2; i=$((i + 2)); done
  echo "Nothing heard of: $1"; tail -40 "$out/$3" "$out/$3.err"; xcrun simctl io "$phone" screenshot "$out/failed.png"; exit 1
}
run 'FIRST DONE' 240 first.txt; xcrun simctl io "$phone" screenshot "$out/1-files.png"
run 'SHARED DONE' 180 second.txt || true; grep -q 'TRY SECOND DONE' "$out/second.txt" "$out/second.txt.err"; sleep 2; xcrun simctl io "$phone" screenshot "$out/2-sheet.png"
grep -ho "TRY .*" "$out"/*.txt "$out"/*.err | sort -u; echo "The app works on this iPhone."
