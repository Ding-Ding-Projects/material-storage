#!/bin/bash
# Tries the look at the finished file in testflight-files.sh: a right one passes, and each wrong one is stopped for its own reason.
# The signature is ad hoc and Apple's profile is a stand-in that is signed by nobody known. Only Apple can make real ones.
#   try-testflight-files.sh <App.app, as it lies in the archive> <version> <build>
set -euo pipefail
from=$1 version=$2 build=$3; here=$(cd "$(dirname "$0")" && pwd); ios=$here/../ios/TestFlight; w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
group=group.dev.dingding.materialstorage; id=dev.dingding.materialstorage; pb=/usr/libexec/PlistBuddy
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Stand-in' -keyout "$w/key.pem" -out "$w/cert.pem" 2> /dev/null

profile() { # folder, bundle ID, groups...
  local p=$1 n=$2 i=0 g; shift 2; rm -f "$w/profile.plist"
  $pb -c 'Add :Entitlements dict' -c "Add :Entitlements:application-identifier string ABCDE12345.$n" -c 'Add :Entitlements:com.apple.security.application-groups array' "$w/profile.plist" > /dev/null
  for g in "$@"; do $pb -c "Add :Entitlements:com.apple.security.application-groups:$i string $g" "$w/profile.plist"; i=$((i + 1)); done
  openssl cms -sign -binary -nodetach -outform DER -signer "$w/cert.pem" -inkey "$w/key.pem" -in "$w/profile.plist" -out "$p/embedded.mobileprovision"
}
sign() { # folder, entitlements, or nothing for none
  if [ -n "${2:-}" ]; then codesign --force --sign - --timestamp=none --entitlements "$2" "$1" 2> /dev/null; else codesign --force --sign - --timestamp=none "$1" 2> /dev/null; fi
}
n=0 bad=0
try() { # what it must say, what is different
  local says=$1 what=$2; n=$((n + 1)); rm -rf "$w/Payload" "$w/App.ipa"; mkdir "$w/Payload"; cp -R "$from" "$w/Payload/App.app"
  app=$w/Payload/App.app part=$w/Payload/App.app/PlugIns/Files.appex app_rights=$ios/App/App.entitlements part_rights=$ios/Files/Files.entitlements
  live=$app/PlugIns/Live.appex live_rights=$ios/Live/Live.entitlements
  profile "$app" $id $group; profile "$part" $id.files group.another.one $group; profile "$live" $id.live $group
  eval "$what"
  [ ! -d "$part" ] || sign "$part" "$part_rights"; [ ! -d "$live" ] || sign "$live" "$live_rights"; sign "$app" "$app_rights"
  (cd "$w" && zip -qry App.ipa Payload)
  if out=$(bash "$here/testflight-files.sh" check "$w/App.ipa" "$version" "$build" 2>&1); then ok=passed; else ok=stopped; fi
  # The words of an error are not shown as an error of this run.
  out=${out//::error::/}; echo "$ok: $out"
  if [ -z "$says" ]; then [ $ok = passed ] || bad=1; else [ $ok = stopped ] && [[ $out == *"$says"* ]] || bad=1; fi
  [ $bad = 0 ] || { echo "Expected: ${says:-that it passes}"; exit 1; }
}
other() { sed "s/$group/$group.old/" "$1" > "$w/other.entitlements"; echo "$w/other.entitlements"; }

try '' ':'
try 'missing in the signature of the app' 'app_rights=$(other "$app_rights")'
try 'missing in the signature of the extension' 'part_rights=$(other "$part_rights")'
try 'The app has no signature with rights' 'app_rights='
try 'The extension has no signature with rights' 'part_rights='
try "missing in Apple's profile of the app" 'profile "$app" $id'
try "missing in Apple's profile of the extension" 'profile "$part" $id.files $group.old'
try 'The app has no profile' 'rm "$app/embedded.mobileprovision"'
try 'The extension has no profile' 'rm "$part/embedded.mobileprovision"'
try 'The extension is missing' 'rm -r "$app/PlugIns"'
try 'The widget part is missing' 'rm -r "$live"'
try 'missing in the signature of the widget part' 'live_rights=$(other "$live_rights")'
try "The extension is not version $version ($build)" '$pb -c "Set :CFBundleVersion 1" "$part/Info.plist"'
try 'The extension has another bundle ID' '$pb -c "Set :CFBundleIdentifier $id.other" "$part/Info.plist"'
try 'The app is signed for development' 'cp "$app_rights" "$w/dev.entitlements"; $pb -c "Add :get-task-allow bool true" "$w/dev.entitlements"; app_rights=$w/dev.entitlements'
echo "$n files: the right one passes and each wrong one is stopped."
