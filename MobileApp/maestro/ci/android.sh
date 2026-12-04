#!/usr/bin/env bash
# Runs inside reactivecircus/android-emulator-runner once the emulator has booted: installs the
# release APK, records the screen, runs every Maestro flow and keeps the logs.
# Usage: maestro/ci/android.sh <apk> <output folder>
set -uo pipefail
APK="${1:?apk}"
OUT="${2:?output folder}"
mkdir -p "$OUT"

echo "Runner: $(nproc) CPUs"; free -m
# Memory and the busiest processes every minute, kept with the artifact.
( while true; do { date -u +%T; free -m | sed -n 2,3p; ps -eo rss,pcpu,comm --sort=-rss | head -6; } >> "$OUT/resources.txt"; sleep 60; done ) >/dev/null 2>&1 &
MONITOR=$!

adb wait-for-device
adb shell getprop ro.build.version.release
# Chrome opens the sign-in page in a Custom Tab; skip its first-run screens on a fresh emulator.
adb shell am set-debug-app --persistent com.android.chrome || true
adb shell 'echo "_ --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line' || true
adb shell pm list packages | grep -E "chrome|webview" || true
# No "isn't responding" dialogs: on a busy emulator the launcher can stall after boot, and its dialog
# covered the app in every flow (Android run 12). Android then closes the stalled app instead; the
# app's own crashes and stalls are still in logcat.txt.
adb shell settings put global hide_error_dialogs 1 || true

adb install -r -g "$APK" || exit 1

adb logcat -c || true
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LOGCAT=$!
# The emulator records on the host, without screenrecord's 3-minute limit. Half size and a low frame
# rate keep the encoder from taking CPU from the emulator.
adb emu screenrecord start --time-limit 3600 --size 540x1200 --fps 8 "$OUT/android-run.webm" || true

# A flow can turn the emulator light or dark while the app is open (flow 10).
maestro/ci/follow-appearance.sh android > "$OUT/appearance.txt" 2>&1 &
APPEARANCE=$!

# Ends the flows in time for the summary and the artifact if something hangs (job limit 120 minutes).
timeout --signal=INT --kill-after=2m 85m maestro test maestro/ \
  --format junit --output "$OUT/report.xml" \
  --test-output-dir "$OUT/maestro" \
  --debug-output "$OUT/maestro-debug" \
  -e SERVER_URL=http://localhost:4400
STATUS=$?

adb emu screenrecord stop || true
sleep 3
kill "$LOGCAT" "$MONITOR" "$APPEARANCE" 2>/dev/null || true
[ "$STATUS" = 124 ] && echo "::error title=Android::The flows did not finish in 85 minutes"
exit $STATUS
