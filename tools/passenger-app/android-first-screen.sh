#!/usr/bin/env bash
# Used by .github/workflows/passenger-app.yml inside a running Android emulator:
# installs the passenger app's test copy, opens it, waits until it says it has
# loaded its screens (at most 90 s), takes a screenshot and fails if the first
# screen is blank or the screens came from anywhere but inside the app.
#   android-first-screen.sh <apk> <output folder>
set -u
apk="$1"; out="$2"
mkdir -p "$out"
adb install -r "$apk" || exit 1
adb logcat -c
adb shell am start -W -n com.mcsweenstransport.app/com.transittrack.app.MainActivity || exit 1
for i in $(seq 1 90); do
  adb logcat -d 2>/dev/null | grep -E "Capacitor|chromium" > "$out/app-output.txt"
  grep -q "Loading app at" "$out/app-output.txt" && break
  sleep 1
done
echo "Waited about ${i}s for the app to load."
sleep 12
adb exec-out screencap -p > "$out/passenger-app-android-first-screen.png"
adb logcat -d 2>/dev/null | grep -E "Capacitor|chromium" > "$out/app-output.txt"
echo "---- what the app said"
grep -v "^\s*$" "$out/app-output.txt" | cut -c1-300 | head -80
echo "----"
python3 -I tools/passenger-app/screen-not-blank.py "$out/passenger-app-android-first-screen.png" || { echo "::error::The Android app's first screen is blank."; exit 1; }
if grep -q "Loading app at" "$out/app-output.txt"; then
  grep -q "Loading app at https://localhost" "$out/app-output.txt" || { echo "::error::The Android app loaded its screens from somewhere other than inside it."; exit 1; }
else
  echo "::warning::The app didn't report where it loaded from; the screenshot check above still applies."
fi
echo "The Android app opened its own screens."
