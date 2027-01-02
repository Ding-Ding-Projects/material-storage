#!/bin/sh
# Starts the app on a pretend iPhone and lets it try itself. The app says in the log how it went.
set -eu
app=$1; out=${2:-try}; mkdir -p "$out"
# A person without a paid Apple account signs the app with a tool such as AltStore. It gives the app a name of its own, signs it
# with a personal certificate, and puts a freshly signed copy over it every few days. The same happens here, with a signature
# that only a pretend iPhone accepts.
id=dev.dingding.materialstorage.ABCDE12345
personal() { # folder, version
  rm -rf "$1"; mkdir -p "$1"; cp -R "$app" "$1/App.app"
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $id" -c "Set :CFBundleVersion $2" "$1/App.app/Info.plist"
  # The version for TestFlight has a part of its own, whose name has to begin with the one of the app.
  for part in "$1/App.app/PlugIns/"*.appex; do [ -d "$part" ] || continue
    /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $id.$(basename "$part" .appex | tr A-Z a-z)" -c "Set :CFBundleVersion $2" "$part/Info.plist"; done
  find "$1/App.app" \( -name '*.dylib' -o -name '*.framework' \) -exec codesign --force --sign - --timestamp=none {} \;
  for part in "$1/App.app/PlugIns/"*.appex; do [ ! -d "$part" ] || codesign --force --sign - --timestamp=none "$part"; done
  codesign --force --sign - --timestamp=none "$1/App.app"; codesign --verify --deep --strict "$1/App.app"
}
personal "$out/signed-1" 1
phone=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const l=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort().reverse().flatMap(([,v])=>v).filter((x)=>/^iPhone/.test(x.name));console.log(l[0].udid)')
# Runs something, but not for longer than so many seconds.
within() { s=$1; shift; "$@" & w=$!; ( sleep "$s"; kill "$w" ) > /dev/null 2>&1 & k=$!; r=0; wait "$w" || r=$?; kill "$k" 2> /dev/null || true; return "$r"; }
# These computers sometimes switch the pretend iPhone off by themselves. What is on it stays, so it is switched on again.
awake() { xcrun simctl list devices booted | grep -q "$phone" && return 0; echo "$(date +%T) the pretend iPhone went off, switching it on again"; xcrun simctl boot "$phone" || true; within 540 xcrun simctl bootstatus "$phone" > /dev/null; }
echo "$(date +%T) starting $phone"; xcrun simctl boot "$phone"
xcrun simctl list runtimes; xcrun simctl list devices booted
# The first start of a new one takes about six minutes on these computers.
( xcrun simctl bootstatus "$phone" > /dev/null & w=$!; ( sleep 540; kill "$w" ) > /dev/null 2>&1 & wait "$w" ) || { echo 'The pretend iPhone did not start.'; exit 1; }
echo "$(date +%T) it is up"; xcrun simctl install "$phone" "$out/signed-1/App.app"; echo "$(date +%T) the app is on it"
# A small picture goes into the log as text too, so it can be seen where files of a run cannot be fetched.
# A picture is only to look at: a slow computer that cannot make one says nothing about the app.
look() { snap "$1" || echo "No picture of $1 this time."; }
snap() { within 90 xcrun simctl io "$phone" screenshot "$out/$1.png" 2> /dev/null || return 1; sips -Z 420 -s format jpeg -s formatOptions 45 "$out/$1.png" --out "$out/$1.jpg" > /dev/null || return 1; echo "PICTURE $1 $(base64 -i "$out/$1.jpg" | tr -d '\n')"; }
run() { # what, seconds, log
  awake; echo "$(date +%T) opening the app"
  xcrun simctl launch --terminate-running-process --stdout="$PWD/$out/$3" --stderr="$PWD/$out/$3.err" "$phone" "$id"
  i=0; while [ "$i" -lt "$2" ]; do
    if grep -q "TRY FAILED" "$out/$3" "$out/$3.err" 2>/dev/null; then grep -h "TRY" "$out/$3" "$out/$3.err"; look failed; exit 1; fi
    if grep -q "TRY $1" "$out/$3" "$out/$3.err" 2>/dev/null; then grep -ho "TRY .*" "$out/$3" "$out/$3.err" | sort -u; return 0; fi
    sleep 2; i=$((i + 2)); done
  echo "Nothing heard of: $1"; tail -40 "$out/$3" "$out/$3.err"; xcrun simctl spawn "$phone" log show --last 5m --style compact --predicate 'process == "App" OR process CONTAINS "WebContent"' 2> /dev/null | grep -iE 'error|fault|TRY|exception|terminat' | tail -40; look failed; exit 1
}
run 'FIRST DONE' 780 first.txt; look 1-files
# The renewal: signed again and put over the app that is there. Its files and its sign-in have to be there afterwards.
xcrun simctl terminate "$phone" "$id" || true; personal "$out/signed-2" 2; awake; xcrun simctl install "$phone" "$out/signed-2/App.app"; rm -rf "$out/signed-1" "$out/signed-2"; echo "$(date +%T) signed again and put over the first one"
# The sheet for sharing stays open until a person closes it, so it is only looked at.
run 'SECOND DONE' 600 second.txt; sleep 8; look 2-sheet
echo "The app works on this iPhone."
# The lock with a face. A pretend iPhone has a pretend face, and these messages show it. This part only warns: the messages are
# not promised by Apple, and a pretend iPhone may keep keys in another way than a real one.
bio=com.apple.BiometricKit; tell() { xcrun simctl spawn "$phone" notifyutil "$@" > /dev/null 2>&1 || true; }
tell -s $bio.enrollmentChanged 1; tell -p $bio.enrollmentChanged
face() { # what to wait for, log
  xcrun simctl launch --terminate-running-process --stdout="$PWD/$out/$2" --stderr="$PWD/$out/$2.err" "$phone" "$id" > /dev/null; i=0; asked=0
  while [ "$i" -lt 360 ]; do
    if grep -qh "TRY FACE FAILED\|TRY FACE NOT HERE" "$out/$2" "$out/$2.err" 2> /dev/null; then break; fi
    if grep -qh "TRY $1" "$out/$2" "$out/$2.err" 2> /dev/null; then grep -ho "TRY .*" "$out/$2" "$out/$2.err" | sort -u; return 0; fi
    if [ ! -f "$out/3-line.png" ] && grep -qh "TRY FILES SHOWN" "$out/$2" "$out/$2.err" 2> /dev/null; then look 3-line; fi
    for s in INFO LEAVE; do if [ ! -f "$out/3-$s.png" ] && grep -qh "TRY $s SHOWN" "$out/$2" "$out/$2.err" 2> /dev/null; then look "3-$s"; fi; done
    n=$(cat "$out/$2" "$out/$2.err" 2> /dev/null | grep -c "TRY FACE ASKS" || true); if [ "$n" -gt "$asked" ]; then sleep 4; [ "$asked" = 0 ] && look "face-$2"; asked=$n; fi
    [ "$asked" -gt 0 ] && ! grep -qh "TRY FACE QUIET" "$out/$2" "$out/$2.err" 2> /dev/null && tell -p ${bio}_Sim.pearl.match
    sleep 2; i=$((i + 2)); done
  grep -ho "TRY .*" "$out/$2" "$out/$2.err" | sort -u || true; echo "::warning::The lock with a face was not proved on the pretend iPhone: $1."; return 1
}
if face 'FACE ON' third.txt && face 'FACE OUT' fourth.txt && face 'FACE DONE' fifth.txt; then echo "The lock with a face works on this iPhone."; fi
