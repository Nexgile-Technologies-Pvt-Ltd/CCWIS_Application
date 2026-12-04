#!/usr/bin/env bash
# Starts the stand-in CCWIS for the device tests (test/stand-in-ccwis, port 4400; synthetic data only)
# in the background with its own data file and waits until it answers. The app itself runs against
# the CCWIS API; the stand-in is for tests only. Usage: maestro/ci/start-stand-in-ccwis.sh <log file>
set -euo pipefail
LOG="${1:?log file}"
export STAND_IN_CCWIS_DATA="${STAND_IN_CCWIS_DATA:-${RUNNER_TEMP:-/tmp}/stand-in-ccwis/state.json}"
rm -f "$STAND_IN_CCWIS_DATA"
mkdir -p "$(dirname "$LOG")"
nohup npx tsx test/stand-in-ccwis/src/main.ts > "$LOG" 2>&1 &
echo $! > "${RUNNER_TEMP:-/tmp}/stand-in-ccwis.pid"
for _ in $(seq 1 90); do
  if curl -fsS http://localhost:4400/__stand-in/summary > /dev/null 2>&1; then
    echo "Stand-in CCWIS is up."
    exit 0
  fi
  sleep 1
done
echo "The stand-in CCWIS did not start:" >&2
cat "$LOG" >&2
exit 1
