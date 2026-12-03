#!/usr/bin/env bash
# Starts the fake CCWIS server (npm run fake-server) in the background with its own data file and
# waits until it answers. Usage: maestro/ci/start-fake-server.sh <log file>
set -euo pipefail
LOG="${1:?log file}"
export FAKE_CCWIS_DATA="${FAKE_CCWIS_DATA:-${RUNNER_TEMP:-/tmp}/fake-ccwis/state.json}"
rm -f "$FAKE_CCWIS_DATA"
mkdir -p "$(dirname "$LOG")"
nohup npm run fake-server > "$LOG" 2>&1 &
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
