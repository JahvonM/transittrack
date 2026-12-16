#!/usr/bin/env bash
# Checks a McSween Kiosk tablet file before it goes on a bus: a release build
# (not debuggable) that keeps no backups. A debuggable file, or one that allows
# backups, would let a laptop on a USB cable copy the tablet's data, including
# its sign-in key. It also has to stay small enough to download on a bus: build
# 11 tablets allow 60 seconds for a remote update (docs/native-kiosk-updates.md).
#
#   bash tools/kiosk/check-release-apk.sh <Android build-tools folder> <file.apk>
set -euo pipefail
tools="$1"
apk="$2"

if "$tools/aapt2" dump badging "$apk" | grep -q '^application-debuggable'; then
  echo "::error::$apk is a debug build. Build :app:assembleKioskRelease instead."
  exit 1
fi

backup=$("$tools/aapt2" dump xmltree "$apk" --file AndroidManifest.xml | grep -m1 ':allowBackup(' || true)
echo "Manifest: ${backup:-allowBackup not set}"
if ! printf '%s' "$backup" | grep -Eq '=false|\)0x0+$'; then
  echo "::error::$apk allows backups (android:allowBackup must be false)."
  exit 1
fi

listing=$(unzip -l "$apk")
if printf '%s\n' "$listing" | grep -c 'assets/public/help-videos/' >/dev/null; then
  echo "::error::$apk contains the how-to videos (assets/public/help-videos). android/app/build.gradle's ignoreAssetsPattern should leave them out."
  exit 1
fi

bytes=$(wc -c < "$apk")
max=$((30 * 1024 * 1024))
echo "Size: $bytes bytes"
if [ "$bytes" -gt "$max" ]; then
  echo "::error::$apk is $bytes bytes, over 30 MB. Look for website files packed into assets/public that the app doesn't use (it loads pages from the website)."
  exit 1
fi

echo "Tablet file checks passed: release build, no backups, under 30 MB."
