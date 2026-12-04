#!/usr/bin/env bash
# Starts the fake CCWIS server and installs Maestro. Run from MobileApp/.
set -euo pipefail
OUT="${1:-${RUNNER_TEMP:-/tmp}/e2e}"
mkdir -p "$OUT"
maestro/ci/start-fake-server.sh "$OUT/fake-ccwis-server.log"
maestro/ci/install-maestro.sh
