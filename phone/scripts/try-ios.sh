#!/bin/sh
# Starts the app on a pretend iPhone and lets it try itself. The app says in the log how it went.
set -eu
app=$1; id=dev.dingding.materialstorage; out=${2:-try}; mkdir -p "$out"
phone=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const l=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort().reverse().flatMap(([,v])=>v).filter((x)=>/^iPhone/.test(x.name));console.log(l[0].udid)')
echo "$(date +%T) starting $phone"; xcrun simctl boot "$phone"
xcrun simctl list runtimes; xcrun simctl list devices booted
# The first start of a new one takes about six minutes on these computers.
( xcrun simctl bootstatus "$phone" > /dev/null & w=$!; ( sleep 540; kill "$w" ) > /dev/null 2>&1 & wait "$w" ) || { echo 'The pretend iPhone did not start.'; exit 1; }
echo "$(date +%T) it is up"; xcrun simctl install "$phone" "$app"; echo "$(date +%T) the app is on it"
# A small picture goes into the log as text too, so it can be seen where files of a run cannot be fetched.
look() { xcrun simctl io "$phone" screenshot "$out/$1.png" 2> /dev/null; sips -Z 420 -s format jpeg -s formatOptions 45 "$out/$1.png" --out "$out/$1.jpg" > /dev/null; echo "PICTURE $1 $(base64 -i "$out/$1.jpg" | tr -d '\n')"; }
run() { # what, seconds, log
  echo "$(date +%T) opening the app"
  xcrun simctl launch --terminate-running-process --stdout="$PWD/$out/$3" --stderr="$PWD/$out/$3.err" "$phone" "$id"
  i=0; while [ "$i" -lt "$2" ]; do
    if grep -q "TRY FAILED" "$out/$3" "$out/$3.err" 2>/dev/null; then grep -h "TRY" "$out/$3" "$out/$3.err"; look failed; exit 1; fi
    if grep -q "TRY $1" "$out/$3" "$out/$3.err" 2>/dev/null; then return 0; fi
    sleep 2; i=$((i + 2)); done
  echo "Nothing heard of: $1"; tail -40 "$out/$3" "$out/$3.err"; xcrun simctl spawn "$phone" log show --last 5m --style compact --predicate 'process == "App" OR process CONTAINS "WebContent"' 2> /dev/null | grep -iE 'error|fault|TRY|exception|terminat' | tail -40; look failed; exit 1
}
run 'FIRST DONE' 240 first.txt; look 1-files
# The sheet for sharing stays open until a person closes it, so it is only looked at.
run 'SECOND DONE' 240 second.txt; sleep 8; look 2-sheet
grep -ho "TRY .*" "$out"/*.txt "$out"/*.err | sort -u; echo "The app works on this iPhone."
