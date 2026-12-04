# Device tests (Maestro)

These flows drive the real app on an Android emulator and an iPhone simulator, the way a worker
uses it, against the stand-in CCWIS for tests (`test/stand-in-ccwis/`, synthetic data only). They use
[Maestro](https://github.com/mobile-dev-inc/maestro), which is free and open source.

They cover what the Jest tests in `test/` cannot: the release build on a device, the system
browser sign-in, the PIN pad, SQLCipher and the Keychain or Keystore, the camera (Android emulator),
the document picker (iOS), app restarts, and what each screen looks like.

| Flow | What it checks |
| --- | --- |
| `01-sign-in` | Sign-in through the agency sign-in page, PIN rules, My Day, device registered in CCWIS (MOB-AUTH-01, -02) |
| `02-visit-offline-then-sync` | A visit note recorded while CCWIS is unreachable is kept across an app restart and sent after reconnect (MOB-VIS-01..04, MOB-SYNC-01..03) |
| `03-body-diagram` | A mark placed on the body outline with type and size, sent with the note (MOB-BODY-01..05, -08) |
| `04-photo-upload` | A photo for a case (camera on Android, attached file on iOS) uploads at sync (MOB-ATT-01..05) |
| `05-e-signature` | An in-person signature: identity check, typed name, drawn signature, attestation (MOB-SIG-01, -02) |
| `06-lock-and-unlock` | Lock now, a wrong PIN counted, unlock (MOB-AUTH-03, MOB-SEC-02) |
| `07-revoked-device` | The agency stops the device: blocked, sign-in refused, let back in (MOB-SEC-03) |
| `08-wiped-device` | The agency erases the device: data erased, sign-in asked (MOB-SEC-03) |
| `09-homes-by-distance` | The homes on the worker's cases on a map, and what is due sorted by distance from the device (MOB-GEO-02, -03) |
| `10-light-and-dark` | The app turns dark and back with the phone while it is open, starts dark when the phone is dark, and the Theme setting in More (Dark kept after a restart, then System preference); screenshots of the main screens in both |

Each flow after the first starts by reopening the app (`subflows/open-app.yaml`), so a failure does
not stop the flows after it. Flows that send something also check that CCWIS (the stand-in CCWIS)
accepted it, through `scripts/stand-in.js`.

## In GitHub Actions

`.github/workflows/mobile-android.yml` and `.github/workflows/mobile-ios.yml` run on a push to `main`
that changes `MobileApp/`, and on demand (Actions, choose the workflow, **Run workflow**). The steps
are the scripts in `ci/`:

- Android (`ubuntu-24.04`): `ci/android-build.sh` builds the release APK with Gradle; the emulator
  (`ci/android-emulator.sh`) boots with KVM; `ci/android.sh` installs the APK, records the screen and
  runs the flows.
- iOS (`macos-26`): `ci/ios-build.sh` builds a Release app for the simulator with xcodebuild, signed
  to run locally (no Apple account) so the Keychain works; `ci/ios.sh` boots an iPhone simulator,
  installs the app, puts the test photo in Files, records the screen and runs the flows.

Each run's summary lists the flows and their results. The artifact (`android-device-tests` or
`ios-device-tests`) holds the screenshots (`maestro/`), the screen recording, the JUnit report,
logcat or the simulator log, and the stand-in CCWIS's log.

Test builds set `CCWIS_E2E=1`, which leaves screen protection off so the screenshots are not black.
`app.config.ts` refuses that flag together with `APP_VARIANT=production`.

## On your computer

You need the Maestro CLI (`curl -fsSL https://get.maestro.mobile.dev | bash`), an emulator or
simulator with a development or release build of the app installed, and the stand-in CCWIS:

```bash
# fresh synthetic data on port 4400 (a data file that does not exist yet)
STAND_IN_CCWIS_DATA=/tmp/stand-in-ccwis/state.json npx tsx test/stand-in-ccwis/src/main.ts
maestro test maestro/ -e SERVER_URL=http://localhost:4400
maestro test maestro/flows/01-sign-in.yaml   # one flow
```

`10-light-and-dark` asks for the phone's appearance through the stand-in CCWIS; `ci/follow-appearance.sh`
sets it on the device (`adb shell cmd uimode night yes|no`, `xcrun simctl ui <udid> appearance dark|light`).
On your computer, run that script next to Maestro (`maestro/ci/follow-appearance.sh android`).

`01-sign-in` clears the app's data first. The app's own defaults point at the CCWIS API, so build
with `EXPO_PUBLIC_CCWIS_API_URL` and `EXPO_PUBLIC_CCWIS_ISSUER` set to the stand-in: on iOS
`http://localhost:4400/api/v1` and `http://localhost:4400/realms/ccwis`, on the Android emulator
`http://10.0.2.2:4400/api/v1` and `http://10.0.2.2:4400/realms/ccwis` (as `ci/ios-build.sh` and
`ci/android-build.sh` do). For iOS, copy `assets/bedroom-photo.jpg` to
the simulator's Files app (see `ci/ios.sh`).
