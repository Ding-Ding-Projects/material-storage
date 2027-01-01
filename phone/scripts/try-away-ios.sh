#!/bin/sh
set -u
app=$1; id=dev.dingding.materialstorage; log=$PWD/away.txt
phone=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices;const l=Object.entries(d).filter(([k])=>/iOS/.test(k)).sort().reverse().flatMap(([k,v])=>v.map((x)=>({...x,k}))).filter((x)=>/^iPhone/.test(x.name));console.error(l[0].k);console.log(l[0].udid)')
xcrun simctl boot "$phone"; xcrun simctl bootstatus "$phone" > /dev/null; codesign --force --sign - --timestamp=none --deep "$app"; xcrun simctl install "$phone" "$app"
lines() { grep -hoE "TRY .*|StorageWork.*" "$log" "$log.err" 2>/dev/null; }
xcrun simctl launch --stdout="$log" --stderr="$log.err" "$phone" "$id"; i=0; until lines | grep -q "TRY GOING"; do sleep 2; i=$((i+2)); [ $i -lt 700 ] || { lines | tail; tail -40 "$log"; exit 1; }; done
i=0; until lines | grep -qE "going in [1-9]"; do sleep 3; i=$((i+3)); [ $i -lt 600 ] || { lines | tail -20; exit 1; }; done; sleep 5; lines | grep -v "AWAY\|StorageWork" | tail -5; lines | tail -3
echo "--- another app"; xcrun simctl launch "$phone" com.apple.Preferences; for s in 15 15 15 15 30; do sleep $s; date -u +%T; lines | tail -1; done
echo "--- back"; xcrun simctl launch "$phone" "$id"; sleep 12; lines | grep AWAY | tail -5; lines | grep -B3 -A4 -E "HIDDEN|SHOWN" | grep -v StorageWork; lines | grep -E "TOAST|ENDED|SHOWN|HIDDEN|StorageWork"
echo "--- gaps of more than 4 seconds"; lines | grep "AWAY" | grep -oE "[0-9]{2}:[0-9]{2}:[0-9]{2} (going|waiting|paused|trouble|done)" | awk '{split($1,t,":");s=t[1]*3600+t[2]*60+t[3]; if(p && s-p>4) print "gap",s-p,"before",$1; p=s}'
xcrun simctl spawn "$phone" log show --last 6m --style compact --predicate 'process == "App" OR subsystem == "com.apple.BackgroundTasks" OR (process == "runningboardd" AND eventMessage CONTAINS "materialstorage")' 2>/dev/null | grep -iE "StorageWork|BGTask|suspend|assertion.*(expir|Files)|continued" | tail -40 | cut -c1-300
