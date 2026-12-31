#!/bin/sh
# Starts the app on the pretend phone that is running and lets it try itself. The app says in the log how it went.
set -eu
apk=$1; app=dev.dingding.materialstorage; out=${2:-try}; mkdir -p "$out"
heard() { # what, seconds
  i=0; while [ "$i" -lt "$2" ]; do
    adb logcat -d -s Capacitor/Console:* chromium:* AndroidRuntime:E > "$out/log.txt"
    if grep -q "TRY FAILED\|FATAL EXCEPTION" "$out/log.txt"; then grep "TRY\|FATAL" -A12 "$out/log.txt" | tail -40; adb exec-out screencap -p > "$out/failed.png"; exit 1; fi
    if grep -q "TRY $1" "$out/log.txt"; then return 0; fi
    sleep 2; i=$((i + 2)); done
  echo "Nothing heard of: $1"; tail -60 "$out/log.txt"; adb exec-out screencap -p > "$out/failed.png"; exit 1
}
adb install -r "$apk"; adb logcat -c
adb shell am start -W -n "$app/.MainActivity"; heard 'the sign-in screen' 120; adb exec-out screencap -p > "$out/1-start.png"
heard 'FIRST DONE' 180; adb exec-out screencap -p > "$out/2-files.png"
adb shell am force-stop "$app"; sleep 2; adb shell am start -W -n "$app/.MainActivity"; heard 'SECOND DONE' 120
adb shell am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT hello -n "$app/.MainActivity"; sleep 4; adb exec-out screencap -p > "$out/3-shared.png"
heard 'SHARED DONE' 150; sleep 3; adb exec-out screencap -p > "$out/4-sheet.png"
grep -o "TRY .*" "$out/log.txt" | sort -u; echo "The app works on this phone."
