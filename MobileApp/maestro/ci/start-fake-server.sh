#!/usr/bin/env bash
# Starts the stand-in CCWIS for the device tests (test/fake-ccwis, port 4400; synthetic data only)
# in the background with its own data file and waits until it answers. The app itself runs against
# the CCWIS API; the stand-in is for tests only. Usage: maestro/ci/start-fake-server.sh <log file>
set -euo pipefail
LOG="${1:?log file}"
export FAKE_CCWIS_DATA="${FAKE_CCWIS_DATA:-${RUNNER_TEMP:-/tmp}/fake-ccwis/state.json}"
rm -f "$FAKE_CCWIS_DATA"
mkdir -p "$(dirname "$LOG")"
nohup npx tsx test/fake-ccwis/src/main.ts > "$LOG" 2>&1 &
echo $! > "${RUNNER_TEMP:-/tmp}/fake-ccwis.pid"
for _ in $(seq 1 90); do
  if curl -fsS http://localhost:4400/__fake/summary > /dev/null 2>&1; then
    echo "Fake CCWIS server is up."
    exit 0
  fi
  sleep 1
done
echo "The fake CCWIS server did not start:" >&2
cat "$LOG" >&2
exit 1
