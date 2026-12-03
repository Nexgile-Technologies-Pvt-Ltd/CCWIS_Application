#!/usr/bin/env bash
# Shows the end of a log as an annotation on the workflow run (for a failed build or device step).
# Usage: maestro/ci/annotate-log.sh <title> <log file> [lines]
TITLE="${1:?title}"
LOG="${2:?log}"
LINES="${3:-60}"
[ -f "$LOG" ] || { echo "::warning title=$TITLE::No log at $LOG"; exit 0; }
BODY=$(tail -n "$LINES" "$LOG" | sed -e 's/\x1b\[[0-9;]*m//g' | sed -e 's/%/%25/g' | awk 'BEGIN{ORS="%0A"} {print}')
echo "::error title=$TITLE::$BODY"
