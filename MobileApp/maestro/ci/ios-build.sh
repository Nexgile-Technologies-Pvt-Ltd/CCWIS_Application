#!/usr/bin/env bash
# Builds the unsigned Release app for the iOS simulator on the runner: npm ci, expo prebuild (pods)
# and xcodebuild (no Apple signing, no paid build service). Run from MobileApp/. Writes APP_PATH to
# $GITHUB_ENV and the Xcode log to $OUT/xcodebuild.log.
set -euo pipefail
OUT="${1:-${RUNNER_TEMP:-/tmp}/e2e}"
mkdir -p "$OUT"
export CCWIS_E2E=1 APP_VARIANT=development
# The simulator reaches the stand-in CCWIS on this Mac at localhost (README.md, "Where the app connects").
export EXPO_PUBLIC_CCWIS_API_URL=http://localhost:4400/api/v1
export EXPO_PUBLIC_CCWIS_ISSUER=http://localhost:4400/realms/ccwis

xcodebuild -version
npm ci
npx expo prebuild --platform ios --clean

WORKSPACE=$(ls -d ios/*.xcworkspace | head -1)
SCHEME=$(basename "$WORKSPACE" .xcworkspace)
echo "Workspace $WORKSPACE, scheme $SCHEME"
if ! xcodebuild \
  -workspace "$WORKSPACE" \
  -scheme "$SCHEME" \
  -configuration Release \
  -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath ios/build \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  COMPILER_INDEX_STORE_ENABLE=NO \
  build > "$OUT/xcodebuild.log" 2>&1; then
  grep -E "error:|fatal error|BUILD FAILED" "$OUT/xcodebuild.log" | head -60 || true
  tail -100 "$OUT/xcodebuild.log"
  exit 1
fi
APP=$(ls -d ios/build/Build/Products/Release-iphonesimulator/*.app | head -1)
echo "Built $APP"
echo "APP_PATH=$PWD/$APP" >> "${GITHUB_ENV:-/dev/null}"
