#!/bin/sh
set -u
app=dev.dingding.materialstorage; lines() { adb logcat -d -s Capacitor/Console:* AndroidRuntime:E | grep -oE "TRY .*|FATAL.*|Exception.*"; }
adb install -r phone/android/app/build/outputs/apk/debug/app-debug.apk; adb shell pm grant $app android.permission.POST_NOTIFICATIONS; adb logcat -G 8M; adb logcat -c
adb shell am start -W -n $app/.MainActivity; i=0; until lines | grep -q "TRY GOING"; do sleep 2; i=$((i+2)); [ $i -lt 240 ] || { lines | tail -20; adb logcat -d | tail -60; exit 1; }; done
sleep 8; lines | grep -v AWAY | tail -5; lines | tail -3; adb shell df -h /data | tail -1
echo "--- another app"; adb shell am start -a android.settings.SETTINGS; sleep 45; lines | tail -4; adb shell dumpsys activity services $app | grep -E "ServiceRecord|isForeground|foregroundId" | head; adb shell dumpsys notification --noredact | grep -A25 "pkg=$app" | grep -E "android.title|android.text|android.progress|actions" | head
echo "--- screen off, and as deep asleep as it gets"; adb shell input keyevent 223; adb shell dumpsys battery unplug; sleep 5; adb shell dumpsys deviceidle force-idle; sleep 90; lines | tail -4
adb shell dumpsys deviceidle unforce; adb shell dumpsys battery reset; adb shell input keyevent 224; adb shell wm dismiss-keyguard; adb shell am start -W -n $app/.MainActivity; sleep 8; lines | tail -6; lines | grep -E "TOAST|SHOWN|HIDDEN|FATAL"
echo "--- gaps of more than 4 seconds"; lines | grep "AWAY" | grep -oE "[0-9]{2}:[0-9]{2}:[0-9]{2} (going|waiting|paused|trouble|done)" | awk '{split($1,t,":");s=t[1]*3600+t[2]*60+t[3]; if(p && s-p>4) print "gap",s-p,"before",$1; p=s}'
