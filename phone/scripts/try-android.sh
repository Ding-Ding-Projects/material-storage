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
# The list of open apps, where nobody chose anything yet. Right from the app Android shows the app as it is; the picture that it
# keeps is seen once another app was opened, and that one shows no files.
adb shell am start -W -a android.settings.SETTINGS > /dev/null; sleep 4; adb shell input keyevent KEYCODE_APP_SWITCH; sleep 5; adb exec-out screencap -p > "$out/2-open-apps.png"; adb shell input swipe 250 1100 950 1100 400; sleep 3; adb exec-out screencap -p > "$out/2-open-apps-next.png"; adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell am force-stop "$app"; sleep 2; adb shell am start -W -n "$app/.MainActivity"; heard 'SECOND DONE' 120
adb shell am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT hello -n "$app/.MainActivity"; sleep 4; adb exec-out screencap -p > "$out/3-shared.png"
heard 'SHARED DONE' 150; sleep 3; adb exec-out screencap -p > "$out/4-sheet.png"
grep -o "TRY .*" "$out/log.txt" | sort -u; echo "The app works on this phone."
# The lock with the code of the phone. A pretend phone has no finger, so its screen lock answers. This part only warns: each
# Android shows that window in its own way.
shot=5
face() { # what to wait for
  adb logcat -c; adb shell am force-stop "$app"; adb shell am start -W -n "$app/.MainActivity" > /dev/null; i=0; asked=0; pictures=0; no=0
  while [ "$i" -lt 240 ]; do
    adb logcat -d -s Capacitor/Console:* chromium:* AndroidRuntime:E > "$out/face.txt"
    if grep -q "TRY FACE FAILED\|TRY FACE NOT HERE\|FATAL EXCEPTION" "$out/face.txt"; then break; fi
    if grep -q "TRY $1" "$out/face.txt"; then grep -o "TRY .*" "$out/face.txt" | sort -u; return 0; fi
    if [ ! -f "$out/5-line.png" ] && grep -q "TRY FILES SHOWN" "$out/face.txt"; then adb exec-out screencap -p > "$out/5-line.png"; fi
    for s in INFO LEAVE; do if [ ! -f "$out/5-$s.png" ] && grep -q "TRY $s SHOWN" "$out/face.txt"; then adb exec-out screencap -p > "$out/5-$s.png"; fi; done
    n=$(grep -c "TRY FACE SHOWN" "$out/face.txt" || true); if [ "$n" -gt "$pictures" ]; then pictures=$n; shot=$((shot + 1)); adb exec-out screencap -p > "$out/$shot-shown.png"; fi
    # Once the window is closed without an answer.
    if [ "$no" = 0 ] && grep -q "TRY FACE NO$\|TRY FACE NO\"" "$out/face.txt"; then no=1; sleep 3; adb shell input keyevent 4; sleep 1; adb shell input keyevent 4; fi
    n=$(grep -c "TRY FACE ASKS" "$out/face.txt" || true); if [ "$n" -gt "$asked" ]; then asked=$n; sleep 3; shot=$((shot + 1)); adb exec-out screencap -p > "$out/$shot-asks.png"; adb shell input text 1111; adb shell input keyevent 66; fi
    sleep 2; i=$((i + 2)); done
  grep "TRY\|FATAL" -A12 "$out/face.txt" | tail -40 || true; adb exec-out screencap -p > "$out/face-failed.png"; echo "::warning::The lock with the code was not proved on the pretend phone: $1."; return 1
}
adb shell locksettings set-pin 1111 || true
if face 'FACE ON' && face 'FACE OUT' && face 'FACE DONE'; then echo "The lock with the code works on this phone."; fi
adb shell locksettings clear --old 1111 || true
