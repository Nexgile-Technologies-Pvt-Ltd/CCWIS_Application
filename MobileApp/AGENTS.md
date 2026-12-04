This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## CCWIS Field: project conventions

Read first: `../Documents/Mobile App/PROJECT_DOCUMENTATION.md`, `REQUIREMENTS_TRACEABILITY.md` and `API_CONTRACT.md`. Build only what they document; anything unclear is a question for the product owner, not an assumption.

**Layers** (all plain TypeScript below `src/app` and `src/ui`, so they run in Node tests):

- `src/core/` shared by every feature: API types and client, SQLite schema and repositories, sync engine, security (keys, vault), domain rules copied from CCWIS. Changes here go through the foundation thread; do not edit in a feature thread except to add a clearly separate file.
- `src/services/` one function per user action; each writes local data and its outbox command in one transaction (`ServiceContext`). Nothing is sent from a service; the sync engine sends.
- `src/features/<feature>/` one folder per feature (`visits`, `media`, `body-diagram`, `forms`, `safety`). Its `index.ts` exports a `FeatureModule`: migrations (ids prefixed with the feature's prefix, never reused), sync handlers for its command types, and the file step (media only). The shell wires it through `src/features/registry.ts`.
- `src/platform/` thin adapters over Expo modules (SQLCipher, SecureStore, expo-crypto, file system, network, device). Feature code receives these through the session, not by importing Expo modules in services.
- `src/app/` Expo Router routes. Feature routes live under `src/app/(app)/<feature>/`.
- `src/ui/` theme and shared components (USWDS colours, touch targets of at least 48 dp, dynamic type, screen-reader labels).
- `test/stand-in-ccwis/` a stand-in CCWIS for the automated tests only (API contract §12); the app runs against the CCWIS API (`../SourceCode`, module `mobile`). A feature's stand-in command handlers go in `test/stand-in-ccwis/src/features/<feature>.ts` with `registerCommand`.

**Rules**

- Offline first: save to the encrypted store at once, queue an idempotent command (UUIDv7 ids), let CCWIS decide. Never lose unsynced work.
- Copy CCWIS rules and messages from `../SourceCode` and cite the file; use `@ccwis/*` only through `src/core/shared`. Server changes for the app go in `../SourceCode` (the `mobile` module and the owning modules' services), with their own integration tests.
- Synthetic data only. No case data in logs, notifications or push text.
- Tests: `npm test` (Jest projects `core` in Node with sql.js and the in-process stand-in CCWIS, `ui` with jest-expo and React Native Testing Library). See `test/device.ts` for a simulated phone talking to the stand-in.
- Before handing work back: `npx tsc --noEmit`, `npm test`, `npx expo lint`.
