#!/bin/bash
# The app for TestFlight with the part for the Files app. testflight.yml uses this for the choice "files-test", and
# files-engine.yml uses the same lines on every change, so what is tried there is what is sent.
#   testflight-files.sh archive <version> <build> <App.xcarchive>   builds it without an account, then marks it with the group
#   testflight-files.sh check <App.ipa> <version> <build>           looks at the finished file before anything is sent
# Xcode takes what an app may do from the signature in the archive. Without one the group gets lost, and nobody says so.
# Hence the archive is signed here for nobody ("ad hoc"), and the file that Xcode makes of it is looked at again.
set -euo pipefail
cd "$(dirname "$0")/../.."
group=group.dev.dingding.materialstorage; id=dev.dingding.materialstorage; here=phone/ios/TestFlight; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
stop() { echo "::error::$* docs/TESTFLIGHT.md says what to do."; exit 1; }
value() { /usr/libexec/PlistBuddy -c "Print :$2" "$1" 2> /dev/null || true; } # file, key
# One line of the list has to be the group, not only begin like it.
has_group() { value "$1" "${2:-}com.apple.security.application-groups" | sed 's/^ *//' | grep -qxF "$group"; } # file, where in it

parts() { # app, version, build: both programs are there, for an iPhone, and belong together
  local app=$1 version=$2 build=$3 name p program
  for name in app extension 'part for the lock screen'; do
    case $name in app) p=$app program=App want=$id ;; extension) p=$app/PlugIns/Files.appex program=Files want=$id.files ;; *) p=$app/PlugIns/Live.appex program=Live want=$id.live ;; esac
    [ -f "$p/Info.plist" ] || stop "The $name is missing."
    [ "$(value "$p/Info.plist" CFBundleIdentifier)" = "$want" ] || stop "The $name has another bundle ID than $want."
    [ "$(value "$p/Info.plist" CFBundleShortVersionString) $(value "$p/Info.plist" CFBundleVersion)" = "$version $build" ] || stop "The $name is not version $version ($build)."
    [ "$(lipo -archs "$p/$program" 2> /dev/null)" = arm64 ] || stop "The $name is not made for an iPhone."
  done
}
signed() { # app: the group is in both signatures
  local name p
  for name in app extension; do
    p=$1; [ "$name" = app ] || p=$1/PlugIns/Files.appex
    codesign -d --entitlements - --xml "$p" > "$tmp/$name.plist" 2> /dev/null && [ -s "$tmp/$name.plist" ] || stop "The $name has no signature with rights in it."
    has_group "$tmp/$name.plist" || stop "The group $group is missing in the signature of the $name."
  done
}

case ${1:-} in
  archive)
    version=$2 build=$3 archive=$4; app=$archive/Products/Applications/App.app
    xcodebuild -quiet -project $here/TestFlight.xcodeproj -scheme AppTestFlight -configuration Release -destination 'generic/platform=iOS' -archivePath "$archive" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO archive
    # The same answer about encryption as for a release, with the reason, is in testflight.yml.
    /usr/libexec/PlistBuddy -c 'Add :ITSAppUsesNonExemptEncryption bool false' "$app/Info.plist"
    parts "$app" "$version" "$build"; node scripts/check-ios-targets.mjs paid "$app"
    # From the inside to the outside: a signature holds the ones of what lies in it.
    find "$app" \( -name '*.dylib' -o -name '*.framework' \) -prune -exec codesign --force --sign - --timestamp=none {} \;
    codesign --force --sign - --timestamp=none --entitlements $here/Files/Files.entitlements "$app/PlugIns/Files.appex"
    # The part for the lock screen asks for no right of its own, so nothing has to be told to Apple for it.
    codesign --force --sign - --timestamp=none "$app/PlugIns/Live.appex"
    codesign --force --sign - --timestamp=none --entitlements $here/App/App.entitlements "$app"
    codesign --verify --deep --strict "$app"; signed "$app"
    for k in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion ITSAppUsesNonExemptEncryption DTXcode DTSDKName; do echo "$k $(value "$app/Info.plist" $k)"; done
    value "$archive/Info.plist" ApplicationProperties
    echo "The group is in the app and in the extension." ;;
  check)
    unzip -q "$2" -d "$tmp/ipa" || stop 'The finished file cannot be opened.'
    app=$tmp/ipa/Payload/App.app; parts "$app" "$3" "$4"; signed "$app"
    for name in app extension; do
      p=$app; [ "$name" = app ] || p=$app/PlugIns/Files.appex
      security cms -D -i "$p/embedded.mobileprovision" > "$tmp/$name.profile" 2> /dev/null && [ -s "$tmp/$name.profile" ] || stop "The $name has no profile from Apple."
      has_group "$tmp/$name.profile" Entitlements: || stop "The group $group is missing in Apple's profile of the $name."
      # A file that may be looked into by a debugger, or for named phones only, is not one for TestFlight.
      [ "$(value "$tmp/$name.plist" get-task-allow)" != true ] || stop "The $name is signed for development."
      [ -z "$(value "$tmp/$name.profile" ProvisionedDevices)" ] || stop "Apple's profile of the $name is for some phones only."
    done
    echo "The app and the extension are version $3 ($4), and both have the group, in the signature and in Apple's profile." ;;
  *) echo 'testflight-files.sh archive <version> <build> <App.xcarchive> | check <App.ipa> <version> <build>'; exit 2 ;;
esac
