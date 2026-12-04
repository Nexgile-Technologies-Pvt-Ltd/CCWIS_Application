#!/usr/bin/env bash
# Starts the stand-in CCWIS for the tests and installs Maestro. Run from MobileApp/.
set -euo pipefail
OUT="${1:-${RUNNER_TEMP:-/tmp}/e2e}"
mkdir -p "$OUT"
maestro/ci/start-stand-in-ccwis.sh "$OUT/stand-in-ccwis.log"
maestro/ci/install-maestro.sh
