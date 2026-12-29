#!/usr/bin/env bash
# The phone app's screen updates, end to end in the iPhone simulator
# (.github/workflows/passenger-app.yml). This machine stands in for the
# website, at http://127.0.0.1:8787, which the test build of the app was
# built to look at.
#
#   A  the screens built into the app
#   B  newer screens "published" on the website
#   C  broken screens published after B: they never say they're ready
#
# 1. The app opens A, finds B, downloads only the files it doesn't have.
# 2. The person leaves the app (it switches to B then) and comes back: B
#    shows; meanwhile it finds C and downloads it.
# 3. Left and opened again, C opens and never says it's ready, so the app
#    goes back to B by itself, and doesn't try C again.
#
#   tools/passenger-app/update-test.sh <simulator> <App.app> <site B> <site C> <output folder>
set -euo pipefail
SIM="$1"; APP="$2"; SITE_B="$3"; SITE_C="$4"
# A full path: the simulator writes the app's output there itself, and it
# can't resolve a relative one (the launch then fails as "read-only").
mkdir -p "$5"; OUT="$(cd "$5" && pwd)"
# The id the app was built with (com.mcsweenstransport.app), read from the app
# itself so this test follows the Xcode project.
ID=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$APP/Info.plist")
PORT=8787
SERVER=""

version() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$1/app-update/latest.json"; }
count() { python3 -I -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["files"]))' "$1/app-update/latest.json"; }

stop_server() { if [ -n "$SERVER" ]; then kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; SERVER=""; fi; }
trap stop_server EXIT
serve() { # serve <site> <name>: the "website" now publishes that site
  stop_server
  python3 -I -m http.server "$PORT" --bind 127.0.0.1 --directory "$1" >"$OUT/server-$2.txt" 2>&1 &
  SERVER=$!
  for _ in $(seq 1 40); do
    curl -fsS -o /dev/null "http://127.0.0.1:$PORT/app-update/latest.json" && return 0
    sleep 0.5
  done
  echo "::error::The stand-in website didn't start."; exit 1
}

said() { cat "$OUT/launch-$1-out.txt" "$OUT/launch-$1-err.txt" 2>/dev/null | grep -q -- "$2"; }
show() {
  echo "---- what the app said (open $1)"
  cat "$OUT/launch-$1-out.txt" "$OUT/launch-$1-err.txt" 2>/dev/null \
    | grep -E "screens|Loading app|WebView loaded|updater|Updater|notifyAppReady|roll|rror" | cut -c1-260 | head -120 || true
  echo "----"
}
wait_for() { # wait_for <open> <text> <seconds>
  for i in $(seq 1 "$3"); do
    if said "$1" "$2"; then echo "  open $1, after about ${i}s: $2"; return 0; fi
    sleep 1
  done
  echo "::error::Open $1: waited $3 s for \"$2\"."; show "$1"; exit 1
}
diagnose() { # what the simulator knows when the app won't open (never fails the script itself)
  set +e +o pipefail
  echo "---- the app as the simulator sees it"
  xcrun simctl listapps "$SIM" 2>/dev/null | grep -A6 "\"$ID\"" | head -8
  echo "---- crash reports"
  ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | head -5
  for f in $(ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i "^App" | head -2); do
    echo "== $f"; head -80 ~/Library/Logs/DiagnosticReports/"$f"
  done
  echo "---- system log (last 3 minutes)"
  xcrun simctl spawn "$SIM" log show --last 3m --style compact \
    --predicate 'eventMessage CONTAINS[c] "transittrack" OR process == "App"' 2>/dev/null | grep -v "^Timestamp" | tail -120
  echo "----"
  set -e -o pipefail
}
launch() { # launch <open>: close the app if it's running, then open it (3 tries)
  xcrun simctl terminate "$SIM" "$ID" >/dev/null 2>&1 || true
  sleep 2
  for attempt in 1 2 3; do
    if SIMCTL_CHILD_NSUnbufferedIO=YES xcrun simctl launch \
      --stdout="$OUT/launch-$1-out.txt" --stderr="$OUT/launch-$1-err.txt" "$SIM" "$ID"; then return 0; fi
    echo "::warning::Open $1: the simulator didn't open the app (try $attempt of 3)."
    [ "$attempt" = 1 ] && diagnose
    sleep 10
  done
  echo "::error::Open $1: the simulator wouldn't open the app."; diagnose; exit 1
}
leave() { # the person leaves the app (opens another one): that's when it switches to newer screens
  xcrun simctl launch "$SIM" com.apple.Preferences >/dev/null 2>&1 || xcrun simctl launch "$SIM" com.apple.mobilesafari >/dev/null 2>&1 || true
  sleep 8
}
shot() { # shot <name>: the screen must show something
  sleep 6
  xcrun simctl io "$SIM" screenshot "$OUT/$1.png" >/dev/null
  python3 -I tools/passenger-app/screen-not-blank.py "$OUT/$1.png" || { echo "::error::$1: the screen is blank."; exit 1; }
}
fetched() { awk '/"GET \// && !/app-update\/latest\.json/ {n++} END {print n+0}' "$OUT/server-$1.txt"; }

VB=$(version "$SITE_B"); VC=$(version "$SITE_C")
echo "Published first: B = $VB ($(count "$SITE_B") files). Then: C = $VC, broken on purpose."

xcrun simctl install "$SIM" "$APP"
sleep 5

echo "1. The screens built into the app open; the app finds B and downloads it."
serve "$SITE_B" B
launch 1
wait_for 1 "WebView loaded" 120
wait_for 1 "\[screens\] ready" 60
if said 1 "Loading app at"; then
  said 1 "Loading app at capacitor://localhost" || { echo "::error::The app loaded its screens from somewhere other than inside it."; show 1; exit 1; }
fi
shot 1-built-in
wait_for 1 "\[screens\] next downloaded $VB" 240
echo "  Files fetched for B: $(fetched B) of $(count "$SITE_B") (the rest were already in the app)."

echo "2. The person leaves the app and comes back: it shows B. The website now publishes C."
serve "$SITE_C" C
leave
launch 2
wait_for 2 "\[screens-test\] this is B" 90
wait_for 2 "\[screens\] ready" 60
shot 2-updated
wait_for 2 "\[screens\] next downloaded $VC" 240

echo "3. Left and opened again, C never says it's ready: the app must go back to B by itself."
leave
launch 3
wait_for 3 "\[screens-test\] C opened" 90
wait_for 3 "\[screens-test\] this is B" 90
wait_for 3 "\[screens\] ready" 60
wait_for 3 "\[screens\] none failed before" 90
shot 3-back-to-B

echo "Screen updates work: B downloaded and opened, broken C dropped by itself and not tried again."
show 3
