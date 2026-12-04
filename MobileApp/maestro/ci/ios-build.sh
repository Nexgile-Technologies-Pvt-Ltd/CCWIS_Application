#!/usr/bin/env bash
# Builds the Release app for the iOS simulator on the runner: npm ci, expo prebuild (pods) and
# xcodebuild (no Apple account, certificate or paid build service). Run from MobileApp/. Writes
# APP_PATH to $GITHUB_ENV and the Xcode log to $OUT/xcodebuild.log.
#
# Code signing is left on, as `expo run:ios` leaves it: for the simulator Xcode signs "to run locally"
# (ad hoc, no team) and writes the app's entitlements into the binary. Without them the Keychain
# refuses every call (-34018, "neither application-identifier nor keychain-access-groups
# entitlements"), expo-secure-store fails and the app cannot start.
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
  COMPILER_INDEX_STORE_ENABLE=NO \
  build > "$OUT/xcodebuild.log" 2>&1; then
  grep -E "error:|fatal error|BUILD FAILED" "$OUT/xcodebuild.log" | head -60 || true
  tail -100 "$OUT/xcodebuild.log"
  exit 1
fi
APP=$(ls -d ios/build/Build/Products/Release-iphonesimulator/*.app | head -1)
echo "Built $APP"
EXE=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Info.plist")
# The simulator reads the entitlements from the binary's __entitlements section.
if grep -a -q 'application-identifier' "$APP/$EXE"; then
  echo "Simulator entitlements:"
  codesign -d --entitlements - --xml "$APP" 2>/dev/null | plutil -p - 2>/dev/null || true
else
  echo "::warning title=iOS build::$EXE has no application-identifier entitlement, so the Keychain will refuse the app"
fi
echo "APP_PATH=$PWD/$APP" >> "${GITHUB_ENV:-/dev/null}"
