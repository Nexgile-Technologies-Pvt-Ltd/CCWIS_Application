# CCWIS Field (mobile app)

The offline-first Android and iOS app for caseworkers, built from the documents in
`Documents/Mobile App/`. Each requirement's status is in
[REQUIREMENTS_TRACEABILITY.md](../Documents/Mobile%20App/REQUIREMENTS_TRACEABILITY.md). The endpoints
it calls are in [API_CONTRACT.md](../Documents/Mobile%20App/API_CONTRACT.md).

Expo SDK 58, React Native 0.88, TypeScript and Expo Router. The app needs a development build,
not Expo Go, because it uses SQLCipher, speech recognition, background tasks and other native modules.

The app keeps its data in an encrypted SQLite database on the device. CCWIS keeps its data in
PostgreSQL. The app talks to the CCWIS API (`../SourceCode`, module `mobile` under `/api/v1/mobile`);
there is no separate server for the app.

## Run it

1. Start CCWIS from `../SourceCode`: PostgreSQL 16, Keycloak and the API (see its `README.md` and
   `.env.example`). Apply the migrations (`pnpm db:migrate`, which adds the `mobile` schema), load the
   development data (`node tools/seed-dev.mjs`, which also creates the `ccwis-mobile` sign-in client
   and gives the synthetic caseworkers and supervisors `mobile.app.use`), and start the API on port 3000.
   The seed reads `docs/inputs/phase4/src/data/model2.json`, which is not in this repository: get it
   from the CCWIS team before seeding.
2. Start the app:

```bash
npm install
npx expo run:android         # build and start on an Android emulator or device
npx expo run:ios             # build and start on an iOS simulator or device (macOS with Xcode)
```

You can also use EAS. The `development` profile in `eas.json` makes a development client, and the
`production` profile sets `APP_VARIANT=production`.

### Where the app connects

| Setting | Development default | How to change it |
| --- | --- | --- |
| CCWIS API | `http://10.0.2.2:3000/api/v1` (Android emulator to the API on your computer) | `EXPO_PUBLIC_CCWIS_API_URL` |
| Sign-in (OIDC issuer) | `http://10.0.2.2:8080/realms/ccwis` (Keycloak on your computer) | `EXPO_PUBLIC_CCWIS_ISSUER` |
| Sign-in client | `ccwis-mobile`, redirect `ccwisfield://auth/callback` | `extra.ccwis` in `app.json` |

- On the iOS simulator use `http://localhost:3000/...` and `http://localhost:8080/...`. On a phone,
  use your computer's address on the same network. Production builds allow HTTPS only.
- The API accepts a token only when its issuer is exactly the API's `OIDC_ISSUER`. When the phone
  reaches Keycloak by another host name than the API does (for example `10.0.2.2` and `localhost`),
  give Keycloak one public host name (`KC_HOSTNAME`) and use the same address in `OIDC_ISSUER` and
  `EXPO_PUBLIC_CCWIS_ISSUER`.
- Photos and documents are uploaded straight to the object store with signed URLs, so `S3_ENDPOINT`
  must be an address the phone can reach.
- A user needs `mobile.app.use` (granted through a role) for every call; device administration needs
  `mobile.device.manage`. Never point the app at real State data from a development device (MOB-SEC-12).

## Check it

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # Jest: core logic in Node, screens with jest-expo
npm run test:e2e    # Only the end-to-end tests (also part of npm test)
npx expo-doctor     # SDK versions and config
```

The server side has its own tests in `../SourceCode/apps/api/test/mobile*.int.spec.ts` (real
PostgreSQL with row-level security): bootstrap, the briefcase and changes, commands through the
contact, assessment, e-signature and documents services, body diagrams, visit check-ins with the
overdue and emergency alerts, the permission each command needs, the ledger, the exception queue
and revoked devices.

The app's tests run against a stand-in CCWIS in `test/stand-in-ccwis/`, so they need no server. It is
used by the tests only and is not part of the app:

- The end-to-end tests in `test/e2e/` start it as its own process on a free port with its own data
  file, and talk to it over HTTP: sign-in through OIDC pages with PKCE, the session wired as in
  `src/runtime/app-session.ts`, uploads and downloads through signed URLs, and server restarts. Its
  test switches (`/__stand-in`) simulate no network, lost responses, server errors, clock skew, a smaller
  batch limit, revoked and wiped devices.
- `journeys.e2e.test.tsx` presses through the real screens (sign-in and PIN, a visit from the Cases tab
  to CCWIS, Needs attention, choosing a version, low-bandwidth mode, search, a person, lock and
  sign-out, a revoked device, approvals). The router test harness runs fake timers, so the stand-in
  runs in-process there.

They do not cover what needs a real phone: the camera, microphone and dictation, the document scanner,
GPS, push delivery through APNs and FCM, SQLCipher and the Keychain or Keystore, biometrics, and how
the screens look on a device.

The device tests in [`maestro/`](maestro/README.md) cover part of that on an Android emulator and an
iPhone simulator in GitHub Actions: the release build, browser sign-in, the PIN pad, the encrypted
store across restarts, the emulator camera, the iOS document picker, sync after reconnect, and revoked
and wiped devices, against the stand-in CCWIS (`test/stand-in-ccwis/`). They run on a push to `main` and
on demand, and keep screenshots and a recording.

The screen tests in `test/screens/` render the real routes. They run on a small phone (320 x 568),
a phone in portrait (390 x 844) and landscape (844 x 390), and a tablet in portrait (820 x 1180) and
landscape (1366 x 1024).

## Layout

| Folder | What it holds |
| --- | --- |
| `src/app/` | Routes (Expo Router): sign-in, lock, tabs (My Day, Cases, Sync, More), case, person, search, and each feature's screens |
| `src/core/` | Encrypted store, outbox, sync engine, API client and domain schemas. No React or Expo imports |
| `src/runtime/` | Session controller (sign-in, PIN and biometric unlock, lock, erase), background sync, app wiring |
| `src/services/` | Briefcase, summaries, search, sync center and audit, used by the screens |
| `src/features/` | Visits, media, body diagram, forms, safety and notifications, each registered in `registry.ts` |
| `src/platform/` | Adapters for Expo modules (secure store, database, files, network, device, notifications) |
| `src/ui/` | Design tokens (IBM Plex Sans, colours, spacing) and shared components |
| `plugins/` | Config plugins (iOS backup exclusion) |
| `maestro/` | Device tests (Maestro flows) and the CI scripts that build and run them |
| `test/stand-in-ccwis/` | The stand-in CCWIS for the automated tests and the device tests |
