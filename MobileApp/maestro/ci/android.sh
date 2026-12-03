#!/usr/bin/env bash
# Runs inside reactivecircus/android-emulator-runner once the emulator has booted: installs the
# release APK, records the screen, runs every Maestro flow and keeps the logs.
# Usage: maestro/ci/android.sh <apk> <output folder>
set -uo pipefail
APK="${1:?apk}"
OUT="${2:?output folder}"
mkdir -p "$OUT"

adb wait-for-device
adb shell getprop ro.build.version.release
# Chrome opens the sign-in page in a Custom Tab; skip its first-run screens on a fresh emulator.
adb shell am set-debug-app --persistent com.android.chrome || true
adb shell 'echo "_ --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line' || true
adb shell pm list packages | grep -E "chrome|webview" || true

adb install -r -g "$APK" || exit 1

adb logcat -c || true
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LOGCAT=$!
# The emulator records on the host, without screenrecord's 3-minute limit.
adb emu screenrecord start --time-limit 3600 "$OUT/android-run.webm" || true

maestro test maestro/ \
  --format junit --output "$OUT/report.xml" \
  --test-output-dir "$OUT/maestro" \
  --debug-output "$OUT/maestro-debug" \
  -e SERVER_URL=http://localhost:4400
STATUS=$?

adb emu screenrecord stop || true
sleep 3
kill "$LOGCAT" 2>/dev/null || true
exit $STATUS
