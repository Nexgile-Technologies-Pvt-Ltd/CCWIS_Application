#!/usr/bin/env bash
# Installs the Maestro CLI (open source, https://github.com/mobile-dev-inc/maestro) at MAESTRO_VERSION.
set -euo pipefail
export MAESTRO_VERSION="${MAESTRO_VERSION:?set MAESTRO_VERSION}"
curl -fsSL "https://get.maestro.mobile.dev" | bash
echo "$HOME/.maestro/bin" >> "${GITHUB_PATH:-/dev/null}"
"$HOME/.maestro/bin/maestro" --version
