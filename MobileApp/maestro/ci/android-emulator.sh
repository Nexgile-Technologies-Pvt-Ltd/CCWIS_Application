#!/usr/bin/env bash
# The emulator the Android job boots (read by the workflow into reactivecircus/android-emulator-runner).
# Android 15 with Google APIs, so Chrome is there for the sign-in page; the back camera is the
# emulator's virtual scene, for the photo flow.
cat <<OUT
api-level=35
target=google_apis
arch=x86_64
profile=pixel_7
ram-size=4096M
disk-size=6G
emulator-options=-no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot -camera-back emulated
OUT
