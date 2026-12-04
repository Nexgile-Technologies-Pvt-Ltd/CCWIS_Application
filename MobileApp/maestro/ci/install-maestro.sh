#!/usr/bin/env bash
# Installs the Maestro CLI (open source, https://github.com/mobile-dev-inc/maestro) at MAESTRO_VERSION
# (set in the workflow), or at MINIMUM if that is older.
set -euo pipefail
# 2.13.0: older iOS drivers count the SafariViewService web views after the sign-in browser closes, and
# when that query times out the driver stops (DeviceUnreachableException in every later flow).
MINIMUM=2.13.0
VERSION="${MAESTRO_VERSION:?set MAESTRO_VERSION}"
older() { # older A B: A < B, both x.y.z
  local a b i
  IFS=. read -r -a a <<< "$1"
  IFS=. read -r -a b <<< "$2"
  for i in 0 1 2; do
    [ "${a[i]:-0}" -lt "${b[i]:-0}" ] && return 0
    [ "${a[i]:-0}" -gt "${b[i]:-0}" ] && return 1
  done
  return 1
}
if older "$VERSION" "$MINIMUM"; then
  echo "::notice title=Maestro::MAESTRO_VERSION $VERSION is older than $MINIMUM, installing $MINIMUM"
  VERSION=$MINIMUM
fi
export MAESTRO_VERSION=$VERSION
curl -fsSL "https://get.maestro.mobile.dev" | bash
echo "$HOME/.maestro/bin" >> "${GITHUB_PATH:-/dev/null}"
"$HOME/.maestro/bin/maestro" --version
