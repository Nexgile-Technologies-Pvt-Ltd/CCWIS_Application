#!/usr/bin/env bash
# After the device tests (always runs): the job summary, an annotation per failed flow, and the end
# of the relevant logs when something failed. Usage: maestro/ci/after.sh <platform> [output folder]
PLATFORM="${1:?platform}"
OUT="${2:-${RUNNER_TEMP:-/tmp}/e2e}"
node maestro/ci/summary.js "$OUT/report.xml" "$PLATFORM"
if [ ! -f "$OUT/report.xml" ] || grep -qE "<(failure|error)\b" "$OUT/report.xml"; then
  [ -f "$OUT/report.xml" ] || [ ! -f "$OUT/gradle.log" ] || maestro/ci/annotate-log.sh "$PLATFORM Gradle" "$OUT/gradle.log" 80
  if [ -f "$OUT/xcodebuild.log" ] && [ ! -f "$OUT/report.xml" ]; then
    grep -E "error:" "$OUT/xcodebuild.log" > "$OUT/xcodebuild-errors.log" 2>/dev/null || true
    maestro/ci/annotate-log.sh "$PLATFORM Xcode errors" "$OUT/xcodebuild-errors.log" 40
    maestro/ci/annotate-log.sh "$PLATFORM Xcode" "$OUT/xcodebuild.log" 60
  fi
  maestro/ci/annotate-log.sh "$PLATFORM Maestro" "$OUT/maestro-debug/maestro.log" 60
  maestro/ci/annotate-log.sh "$PLATFORM fake CCWIS server" "$OUT/fake-ccwis-server.log" 30
fi
exit 0
