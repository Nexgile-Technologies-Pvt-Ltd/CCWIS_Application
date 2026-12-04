#!/usr/bin/env bash
# Builds the Android release APK on the runner: npm ci, expo prebuild and Gradle (no paid build
# service). Run from MobileApp/. Writes the Gradle log to $OUT/gradle.log.
set -euo pipefail
OUT="${1:-${RUNNER_TEMP:-/tmp}/e2e}"
mkdir -p "$OUT"
export CCWIS_E2E=1 APP_VARIANT=development
# The emulator reaches the stand-in CCWIS on this runner at 10.0.2.2 (README.md, "Where the app
# connects"); the app's own defaults point at the CCWIS API and Keycloak.
export EXPO_PUBLIC_CCWIS_API_URL=http://10.0.2.2:4400/api/v1
export EXPO_PUBLIC_CCWIS_ISSUER=http://10.0.2.2:4400/realms/ccwis

npm ci
npx expo prebuild --platform android --clean --no-install
cd android
set -o pipefail
./gradlew :app:assembleRelease \
  -PreactNativeArchitectures=x86_64 \
  "-Dorg.gradle.jvmargs=-Xmx6g -XX:MaxMetaspaceSize=1g" 2>&1 | tee "$OUT/gradle.log"
ls -la app/build/outputs/apk/release/
