#!/usr/bin/env bash
# Builds the Android release APK on the runner: npm ci, expo prebuild and Gradle (no paid build
# service). Run from MobileApp/. Writes the Gradle log to $OUT/gradle.log.
set -euo pipefail
OUT="${1:-${RUNNER_TEMP:-/tmp}/e2e}"
mkdir -p "$OUT"
export CCWIS_E2E=1 APP_VARIANT=development

npm ci
npx expo prebuild --platform android --clean --no-install
cd android
set -o pipefail
./gradlew :app:assembleRelease \
  -PreactNativeArchitectures=x86_64 \
  "-Dorg.gradle.jvmargs=-Xmx6g -XX:MaxMetaspaceSize=1g" 2>&1 | tee "$OUT/gradle.log"
ls -la app/build/outputs/apk/release/
