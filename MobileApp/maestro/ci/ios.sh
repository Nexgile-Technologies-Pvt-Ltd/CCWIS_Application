#!/usr/bin/env bash
# Boots an iPhone simulator, installs the unsigned Release build, puts a test photo in the Files app,
# records the screen and runs every Maestro flow.
# Usage: maestro/ci/ios.sh <path to .app> <output folder>
set -uo pipefail
APP="${1:?.app}"
OUT="${2:?output folder}"
mkdir -p "$OUT"

# The newest iOS runtime's iPhone 17, or else its first iPhone.
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = json.load(sys.stdin)["devices"]
runtimes = sorted((k for k in devices if ".iOS-" in k), key=lambda k: [int(x) for x in k.split(".iOS-")[1].split("-")])
for rt in reversed(runtimes):
    phones = [d for d in devices[rt] if d["name"].startswith("iPhone") and d.get("isAvailable", True)]
    if not phones:
        continue
    pick = next((d for d in phones if d["name"] == "iPhone 17"), phones[0])
    print(pick["udid"], file=sys.stdout)
    print("Simulator:", pick["name"], rt, file=sys.stderr)
    break
')
[ -n "$UDID" ] || { echo "No iPhone simulator found" >&2; xcrun simctl list devices available; exit 1; }
echo "$UDID" > "$OUT/simulator-udid.txt"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b || exit 1

# Password AutoFill off (Settings > General > AutoFill & Passwords), so iOS does not offer to save the
# password after the sign-in page: that "Save Password?" sheet holds the redirect back to the app, and
# Maestro cannot see it because another process draws it. The setting lives in the simulator's
# configuration profile files, which exist after the first boot, so they are changed with the
# simulator shut down and read again at the next boot.
DATA="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data"
xcrun simctl shutdown "$UDID" || true
python3 - "$DATA" <<'PY'
import os, plistlib, sys
data = sys.argv[1]
for rel in (
    "Containers/Shared/SystemGroup/systemgroup.com.apple.configurationprofiles/Library/ConfigurationProfiles/UserSettings.plist",
    "Library/UserConfigurationProfiles/EffectiveUserSettings.plist",
    "Library/UserConfigurationProfiles/PublicInfo/PublicEffectiveUserSettings.plist",
):
    path = os.path.join(data, rel)
    if not os.path.exists(path):
        print("Password AutoFill: not found", rel)
        continue
    with open(path, "rb") as f:
        raw = f.read()
    settings = plistlib.loads(raw)
    settings.setdefault("restrictedBool", {})["allowPasswordAutoFill"] = {"value": False}
    fmt = plistlib.FMT_BINARY if raw.startswith(b"bplist") else plistlib.FMT_XML
    with open(path, "wb") as f:
        plistlib.dump(settings, f, fmt=fmt)
    print("Password AutoFill off in", rel)
PY
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b || exit 1

xcrun simctl install "$UDID" "$APP" || exit 1

# The photo the iOS flow attaches: the simulator has no camera, so it goes in Files > On My iPhone.
FILES=$(xcrun simctl get_app_container "$UDID" com.apple.DocumentsApp groups 2>/dev/null | awk '/FileProvider.LocalStorage/ {print $2}')
if [ -n "$FILES" ]; then
  mkdir -p "$FILES/File Provider Storage"
  cp maestro/assets/bedroom-photo.jpg "$FILES/File Provider Storage/"
  echo "Test photo copied to On My iPhone."
else
  echo "Could not find the Files app's local storage; the photo flow will fail." >&2
fi

# Settings opened and closed once, so the simulator has finished starting its system apps before
# Maestro's driver starts. On a slow runner the launch itself waited 11 minutes (run 15), and
# Maestro's driver then started at once; it is given at most 15 minutes.
START=$SECONDS
xcrun simctl launch "$UDID" com.apple.Preferences > /dev/null 2>&1 &
WARM=$!
for _ in $(seq 180); do kill -0 "$WARM" 2>/dev/null || break; sleep 5; done
kill "$WARM" 2>/dev/null || true
echo "Settings opened on the simulator after $((SECONDS - START)) s."
sleep 5
xcrun simctl terminate "$UDID" com.apple.Preferences > /dev/null 2>&1 || true
# Files too, so the document picker (drawn by the same system services) is quick the first time
# flow 04 opens it: in run 21 its sheet stayed blank for more than 30 seconds.
START=$SECONDS
xcrun simctl launch "$UDID" com.apple.DocumentsApp > /dev/null 2>&1 &
WARM=$!
for _ in $(seq 60); do kill -0 "$WARM" 2>/dev/null || break; sleep 5; done
kill "$WARM" 2>/dev/null || true
echo "Files opened on the simulator after $((SECONDS - START)) s."
sleep 10
xcrun simctl terminate "$UDID" com.apple.DocumentsApp > /dev/null 2>&1 || true

RECORDER=
start_recording() {
  xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/ios-run.mp4" > "$OUT/recordVideo.log" 2>&1 &
  RECORDER=$!
  sleep 2
}
stop_recording() {
  kill -INT "$RECORDER" 2>/dev/null || true
  wait "$RECORDER" 2>/dev/null || true
}

# Maestro's iOS driver (an XCTest runner started with xcodebuild) normally starts in under a minute.
# On a slow runner (this simulator once took 8 minutes to boot) it can also never start: xcodebuild
# waits and the test runner is never launched. Waiting longer did not help, so after 5 minutes the
# simulator is restarted and Maestro tries once more.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=300000

run_flows() {
  maestro --device "$UDID" test maestro/ \
    --format junit --output "$OUT/report.xml" \
    --test-output-dir "$OUT/maestro" \
    --debug-output "$OUT/maestro-debug" \
    -e SERVER_URL=http://localhost:4400
}

# A flow can turn the simulator light or dark while the app is open (flow 10).
maestro/ci/follow-appearance.sh ios "$UDID" > "$OUT/appearance.txt" 2>&1 &
APPEARANCE=$!

start_recording
run_flows
STATUS=$?
if [ ! -s "$OUT/report.xml" ]; then
  echo "::warning::Maestro's iOS driver did not start. Restarting the simulator and trying once more."
  stop_recording
  pkill -f maestro-driver-ios || true
  xcrun simctl shutdown "$UDID" || true
  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b || exit 1
  start_recording
  run_flows
  STATUS=$?
fi

# The driver can also die during a flow ("Failed to terminate" the app when a flow restarts it, run
# 19); every flow after that fails with DeviceUnreachableException. Those flows, and only those, run
# once more on a restarted simulator. Their first results stay in report-first-try.xml, and the
# report gets the second results.
UNREACHABLE=$(python3 - "$OUT/report.xml" <<'PY2'
import sys, xml.etree.ElementTree as ET
try:
    cases = ET.parse(sys.argv[1]).getroot().iter("testcase")
except Exception:
    sys.exit()
for c in cases:
    if any("DeviceUnreachableException" in (f.text or "") for f in list(c.findall("failure")) + list(c.findall("error"))):
        print(c.get("file"))
PY2
)
if [ -n "$UNREACHABLE" ]; then
  echo "::warning::Maestro lost the iOS simulator. Running these flows again on a restarted simulator: $(echo $UNREACHABLE)"
  stop_recording
  mv "$OUT/ios-run.mp4" "$OUT/ios-run-first-try.mp4" 2>/dev/null || true
  cp "$OUT/report.xml" "$OUT/report-first-try.xml"
  pkill -f maestro-driver-ios || true
  xcrun simctl shutdown "$UDID" || true
  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b || exit 1
  start_recording
  # shellcheck disable=SC2086
  maestro --device "$UDID" test $UNREACHABLE \
    --format junit --output "$OUT/report-second-try.xml" \
    --test-output-dir "$OUT/maestro-second-try" \
    --debug-output "$OUT/maestro-debug-second-try" \
    -e SERVER_URL=http://localhost:4400
  python3 - "$OUT/report.xml" "$OUT/report-second-try.xml" <<'PY2'
import sys, xml.etree.ElementTree as ET
first, second = sys.argv[1], sys.argv[2]
tree = ET.parse(first)
try:
    again = {c.get("name"): c for c in ET.parse(second).getroot().iter("testcase")}
except Exception:
    sys.exit()
for suite in tree.getroot().iter("testsuite"):
    cases = list(suite.findall("testcase"))
    for i, c in enumerate(cases):
        if c.get("name") in again:
            suite.remove(c)
            suite.insert(i, again[c.get("name")])
    failed = sum(1 for c in suite.findall("testcase") if c.find("failure") is not None or c.find("error") is not None)
    suite.set("failures", str(failed))
tree.write(first, encoding="UTF-8", xml_declaration=True)
PY2
  if grep -qE "<(failure|error)\b" "$OUT/report.xml"; then STATUS=1; else STATUS=0; fi
fi

stop_recording
kill "$APPEARANCE" 2>/dev/null || true
xcrun simctl spawn "$UDID" log show --last 90m --predicate 'process CONTAINS "CCWIS"' > "$OUT/simulator-app.log" 2>&1 || true
exit $STATUS
