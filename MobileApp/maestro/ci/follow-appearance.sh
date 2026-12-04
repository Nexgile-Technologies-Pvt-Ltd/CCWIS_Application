#!/usr/bin/env bash
# Sets the emulator's or simulator's light or dark appearance when a device test flow asks for it
# (scripts/stand-in.js ACTION=appearance stores "appearance" in the stand-in CCWIS's switches), then
# reports it back as "appearanceApplied". The app is not restarted: it has to follow the change while
# it is open. Runs in the background for the whole test run, starting from light.
# Usage: maestro/ci/follow-appearance.sh android | maestro/ci/follow-appearance.sh ios <simulator udid>
set -uo pipefail
PLATFORM="${1:?android or ios}"
UDID="${2:-}"
SWITCHES=http://localhost:4400/__stand-in/switches

apply() {
  if [ "$PLATFORM" = android ]; then
    adb shell cmd uimode night "$([ "$1" = dark ] && echo yes || echo no)"
  else
    xcrun simctl ui "$UDID" appearance "$1"
  fi
}

report() {
  curl -fsS -X POST -H 'Content-Type: application/json' -d "{\"appearanceApplied\":\"$1\"}" "$SWITCHES" > /dev/null
}

applied=light
apply light && report light
while sleep 1; do
  want=$(curl -fsS "$SWITCHES" 2>/dev/null | python3 -c 'import json, sys; print(json.load(sys.stdin).get("appearance") or "light")' 2>/dev/null) || continue
  [ "$want" = "$applied" ] && continue
  if apply "$want"; then
    applied=$want
    report "$applied" || true
    echo "$(date -u +%T) appearance: $applied"
  fi
done
