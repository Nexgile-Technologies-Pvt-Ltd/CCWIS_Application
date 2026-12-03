# CCWIS Field (mobile app)

The offline-first Android and iOS app for caseworkers, built from the documents in
`Documents/Mobile App/`. Each requirement's status is in
[REQUIREMENTS_TRACEABILITY.md](../Documents/Mobile%20App/REQUIREMENTS_TRACEABILITY.md). The endpoints
it calls are in [API_CONTRACT.md](../Documents/Mobile%20App/API_CONTRACT.md).

Expo SDK 58, React Native 0.88, TypeScript and Expo Router. The app needs a development build,
not Expo Go, because it uses SQLCipher, speech recognition, background tasks and other native modules.

## Run it

```bash
npm install
npm run fake-server          # the fake CCWIS server on port 4400 (synthetic data only)
npx expo run:android         # build and start on an Android emulator or device
npx expo run:ios             # build and start on an iOS simulator or device (macOS with Xcode)
```

You can also use EAS. The `development` profile in `eas.json` makes a development client, and the
`production` profile sets `APP_VARIANT=production`.

### Where the app connects

| Setting | Development default | How to change it |
| --- | --- | --- |
| CCWIS API | `http://10.0.2.2:4400/api/v1` (Android emulator to your computer) | `EXPO_PUBLIC_CCWIS_API_URL` |
| Sign-in (OIDC issuer) | `http://10.0.2.2:4400/realms/ccwis` | `EXPO_PUBLIC_CCWIS_ISSUER` |

On the iOS simulator use `http://localhost:4400/...`. On a phone, use your computer's address on the
same network (the fake server prints it when it starts). Production builds allow HTTPS only.

### Fake CCWIS server

`fake-server/` implements the mobile API contract with synthetic cases, people and users. It also
runs the sign-in page, so sign-in works as it will against the agency identity provider.

- Users: `worker1`, `worker2` (caseworkers) and `supervisor1`. The development password is
  `DEV_PASSWORD` in `fake-server/src/oidc.ts`.
- Data is saved in `fake-server/data/state.json`. Run `npm run fake-server:reset` to start over.
- Never point the app at real State data from a development device (MOB-SEC-12).

## Check it

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # Jest: core logic in Node, screens with jest-expo
npm run test:e2e    # Only the end-to-end tests (also part of npm test)
npx expo-doctor     # SDK versions and config
```

The end-to-end tests in `test/e2e/` run the app against the fake server the way a phone would:

- `session`, `sync` and `features.e2e.test.ts` start the fake server as its own process on a free port
  with its own data file, and talk to it over HTTP: sign-in through the OIDC pages with PKCE, the
  session wired as in `src/runtime/app-session.ts`, uploads and downloads through the signed URLs, and
  server restarts. The test switches (`/__fake`) simulate no network, lost responses, server errors,
  clock skew, a smaller batch limit, revoked and wiped devices.
- `journeys.e2e.test.tsx` presses through the real screens (sign-in and PIN, a visit from the Cases tab
  to CCWIS, Needs attention, choosing a version, low-bandwidth mode, search, a person, lock and
  sign-out, a revoked device, approvals). The router test harness runs fake timers, so the server runs
  in-process there.

They do not cover what needs a real phone: the camera, microphone and dictation, the document scanner,
GPS, push delivery through APNs and FCM, SQLCipher and the Keychain or Keystore, biometrics, and how
the screens look on a device.

The device tests in [`maestro/`](maestro/README.md) cover part of that on an Android emulator and an
iPhone simulator in GitHub Actions: the release build, browser sign-in, the PIN pad, the encrypted
store across restarts, the emulator camera, the iOS document picker, sync after reconnect, and revoked
and wiped devices. They run on a push to `main` and on demand, and keep screenshots and a recording.

The screen tests in `test/screens/` render the real routes. They run on a small phone (320 x 568),
a phone in portrait (390 x 844) and landscape (844 x 390), and a tablet in portrait (820 x 1180) and
landscape (1366 x 1024), against the fake server.

## Layout

| Folder | What it holds |
| --- | --- |
| `src/app/` | Routes (Expo Router): sign-in, lock, tabs (My Day, Cases, Sync, More), case, person, search, and each feature's screens |
| `src/core/` | Encrypted store, outbox, sync engine, API client and domain schemas. No React or Expo imports |
| `src/runtime/` | Session controller (sign-in, PIN and biometric unlock, lock, erase), background sync, app wiring |
| `src/services/` | Briefcase, summaries, search, sync center and audit, used by the screens |
| `src/features/` | Visits, media, body diagram, forms, safety and notifications, each registered in `registry.ts` |
| `src/platform/` | Adapters for Expo modules (secure store, database, files, network, device, notifications) |
| `src/ui/` | Design tokens and shared components |
| `plugins/` | Config plugins (iOS backup exclusion) |
| `maestro/` | Device tests (Maestro flows) and the CI scripts that build and run them |
| `fake-server/` | The fake CCWIS server |
