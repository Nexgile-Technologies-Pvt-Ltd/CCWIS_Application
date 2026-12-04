# CCWIS Field Mobile App: Project Documentation

| | |
| --- | --- |
| Product | CCWIS Field Mobile App (working name) |
| Document | Project Documentation |
| Status | Draft for review |
| Date | 3 December 2026 |
| Platforms | iOS and Android, phones and tablets, from one React Native codebase |
| Requirement source | `Documents/Mobile App/Client Docs/`: Functional Specification Summary, Architecture, Offline-First and Sync Technical Documentation (draft, 1 December 2026), and Exhibit D as they summarise it |
| Companion documents | [Requirements Traceability](REQUIREMENTS_TRACEABILITY.md); [Mobile API Contract](API_CONTRACT.md) |

## Contents

1. [Document control](#1-document-control)
2. [Purpose and scope](#2-purpose-and-scope)
3. [Users, devices and field context](#3-users-devices-and-field-context)
4. [Requirements](#4-requirements)
5. [Tech stack](#5-tech-stack)
6. [Architecture](#6-architecture)
7. [Integration with CCWIS](#7-integration-with-ccwis)
8. [Offline and sync behaviour](#8-offline-and-sync-behaviour)
9. [Contact-note contract](#9-contact-note-contract)
10. [Data on the device](#10-data-on-the-device)
11. [Features by requirement area](#11-features-by-requirement-area)
12. [Security and privacy](#12-security-and-privacy)
13. [Non-functional requirements](#13-non-functional-requirements)
14. [Environments and test data](#14-environments-and-test-data)
15. [Dependencies, ownership and decisions](#15-dependencies-ownership-and-decisions)
16. [Getting started](#16-getting-started)
17. [Testing](#17-testing)
18. [Rules for contributors](#18-rules-for-contributors)
19. [Glossary](#19-glossary)
20. [Sources](#20-sources)

---

## 1. Document control

This document describes how the CCWIS Field Mobile App is built: its scope, technology, architecture, integration with CCWIS, data, security, test approach and the work it depends on outside the app. It follows the three specifications and uses their requirement ids (MOB-xxx-nn), backend change numbers (C1–C20) and decision numbers (D1–D24).

Every statement carries its source:

| Label | Meaning |
| --- | --- |
| **Spec** | Stated in the three specifications (functional, architecture, tech) |
| **Code** | True in the CCWIS repository at commit `65fc2c5`, whose server source is identical to `f899a61`, the commit the specifications cite. File and line given |
| **Docs** | Stated in the official documentation or source of a library or platform. Link given |
| **Design** | This project's design for meeting a requirement |
| **Decision** | Open; the owner named in the specifications decides |

---

## 2. Purpose and scope

The app lets caseworkers complete home visits with or without a network, and have that work land in CCWIS automatically (Spec, functional §1). It saves every change on the device first and sends it to CCWIS when CCWIS answers. Online it behaves like any online app; offline it keeps working and catches up by itself. The worker never chooses a mode (Spec, functional §6).

### In scope

- The iOS and Android app: every screen, the encrypted on-device store, the sync engine, and the device security controls in the 91 requirements.
- The CCWIS server changes the app needs to connect and sync (section 15.2 shows which are done), made in `SourceCode` with their own integration tests.
- A stand-in CCWIS (`MobileApp/test/stand-in-ccwis/`) that follows the mobile API contract with synthetic data, used by the app's automated tests only.

### Out of scope

- **The server changes not done yet** (section 15.2). The specifications define them but name no team to build them. Exhibit G §2.b states: "SMZ owns the CCWIS engineering and configuration developed on Compass AI"; who builds the rest is to be confirmed with Strategic MindZ.
- **The responsive web screens**: the Exhibit D rows marked Web (TA236, TA654, TA658, TA674, BA1046, and the screen part of BA449) (Spec, functional §9).
- **Changes under `SourceCode/`.** The app lives in `MobileApp/` at the repository root, outside the server's pnpm workspace. It reads CCWIS's shared TypeScript packages without modifying them (section 6.3).

---

## 3. Users, devices and field context

### Users (Spec, functional §2)

| User | Uses the app to |
| --- | --- |
| CPS caseworker (investigation or alternative response) | Record initial face-to-face and follow-up contacts and complete assessments on a CPS case |
| Family (ongoing) worker | Record monthly caseworker visits and complete assessments on a service case |
| Supervisor | Approve assessments and other items from the field; review synced visits; resolve items that could not sync |
| Licensing worker | Complete residential licensing inspections on site (a CCWIS gap: C18, D24) |
| Device administrator (State IT) | Enrol devices, set policy, revoke access, wipe |

### Devices and context (Spec, functional §2 and §8)

| Aspect | Requirement |
| --- | --- |
| Platforms | iOS and iPadOS, and Android; current and previous major versions (minimums are a Decision) |
| Form factors | Phone: one column. Tablet: two panes, case on the left and form on the right. Portrait and landscape |
| Device ownership | State-issued, MDM-enrolled devices; BYOD is a Decision (D8) |
| Connectivity | No network, weak or intermittent signal, captive Wi-Fi portals, normal LTE or Wi-Fi |
| Time zone | Visit dates follow the agency's time zone: America/Chicago for Missouri (Code: `SourceCode/tenants/missouri/pack.json:7`) |

Field facts from the 30 November demo notes (Spec, functional §2):
- Missouri requires offline capability, with sync once access returns.
- Missouri requires tracking worker locations during field visits for worker safety.
- Urgent visits when a child is unsafe differ from scheduled appointments.
- At an initial face-to-face visit, workers often hand caregivers a printed shelter authorization before entering it in the system.

---

## 4. Requirements

The app meets **91 requirements**: 78 functional requirements in 14 areas and 13 security requirements (Spec, functional §4, §5.2, §7). They cover **68 Exhibit D rows**: 47 designed, 6 partly designed, 6 gaps, 4 conflicts and 5 met by the responsive web (Spec, architecture §7). The child body diagram (MOB-BODY) is the one feature outside Exhibit D.

| Area | Count | Area | Count |
| --- | --- | --- | --- |
| AUTH Sign-in and session | 6 | SIG Signatures and form delivery | 3 |
| CASE My Day and caseload | 5 | FORM Assessments and inspections | 3 |
| BRF Briefcase | 5 | SAFE Worker safety | 3 |
| SUM Case and person summary | 6 | GEO Location and navigation | 3 |
| APPR Supervisor approvals | 3 | SYNC Sync center | 8 |
| VIS Visit capture | 9 | NOTE Alerts | 4 |
| ATT Photos, video, audio, attachments | 8 | BODY Child body diagram | 12 |
| | | SEC Security, privacy, compliance | 13 |

**[REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md) is the list of record.** For every requirement it holds:
- the specification's own text, copied by script
- how the app meets it
- the platform modules it uses
- what it depends on outside the app
- its status

It also lists all 68 Exhibit D rows.

### Principles the requirements fix (Spec, tech §3.1)

1. CCWIS stays the only system of record. The device holds a working copy and a queue, never a second source of truth.
2. Commands, not table replication. The device sends business commands that CCWIS's existing services run with their own rules.
3. Idempotent by construction. Every command and every new record carries a UUIDv7 made on the device.
4. The server decides. Validation and authorization run again at sync; device checks give fast feedback only.
5. Never lose work. A refused item stays on the device; nothing is deleted until CCWIS confirms it holds the item.
6. Minimum necessary, for a limited time. Only eligible assigned cases, only what field work needs, until the offline window ends.
7. Reuse the platform: CCWIS's services, document pipeline, code tables, decision tables and shared packages.

---

## 5. Tech stack

### 5.1 App framework and core modules (installed; versions from `MobileApp/package.json`)

| Technology | Version | Purpose | Requirements |
| --- | --- | --- | --- |
| Expo SDK | `expo` ~58.1.1 | One codebase for iOS and Android. Native projects are generated from configuration | MA5 |
| React Native | 0.88.1 | Native iOS and Android UI | MA5 |
| React | 19.3.0 | Components and state | |
| TypeScript | ~6.0.3 | Typed code, shared with CCWIS's TypeScript packages | |
| Expo Router | ~58.0.34 | File-based screens in `src/app/` | |
| react-native-screens, react-native-safe-area-context | ~4.30.1, ~5.11.1 | Native navigation containers; safe areas | MA11 a |
| expo-sqlite, with SQLCipher | ~58.0.18 | Encrypted on-device database (AES-256) | MOB-SEC-01, MOB-VIS-03 |
| expo-secure-store | ~58.0.3 | iOS Keychain and Android Keystore | MOB-SEC-01, MOB-AUTH-02 |
| expo-local-authentication | ~58.0.3 | Face ID, Touch ID, fingerprint | MOB-AUTH-02 |
| expo-crypto | ~58.0.9 | Secure random bytes, digests, AES-GCM | MOB-SEC-01, MOB-ATT-04 |
| expo-network | ~58.0.6 | Network change events | MOB-SYNC-01, MOB-SYNC-02 |
| expo-linking, expo-constants, expo-status-bar | ~58.0.17, ~58.0.16, ~58.0.5 | Redirects and deep links; configuration; status bar | MOB-AUTH-01 |
| zod | 3.25.76 | Validation. The same library as the CCWIS API (`zod ^3.24.1`) and CCWIS's shared packages | MOB-VIS-02 |
| react-dom | 19.3.0 | Pinned to React's version. Required by a sub-dependency of Expo Router | |

### 5.2 Feature modules

Each is checked against the Expo SDK 58 documentation and installed with `npx expo install`, which picks the SDK-compatible version.

| Module | Purpose | Requirements |
| --- | --- | --- |
| expo-auth-session, expo-web-browser | OIDC Authorization Code with PKCE in the system browser. PKCE is on by default with S256 (Docs). `openAuthSessionAsync` uses ASWebAuthenticationSession on iOS (Docs and source: `ios/WebAuthSession.swift`) and Chrome Custom Tabs on Android (Docs) | MOB-AUTH-01 |
| expo-camera | Photos and video in the app; system document scanner with edge detection (`scanDocumentAsync`: VisionKit on iOS, ML Kit on Android; Docs) | MOB-ATT-01, MOB-ATT-05, MOB-BODY-06 |
| expo-audio | Interview audio recording | MOB-VIS-08 |
| expo-file-system | Encrypted vault files in app-private storage; SHA-256 via `file.digest` | MOB-ATT-01, MOB-ATT-04 |
| expo-image-manipulator | JPEG conversion and compression | MOB-ATT-03, MOB-ATT-08 |
| expo-speech | Read aloud | MOB-VIS-09 |
| expo-location, expo-task-manager | Location during a field activity, foreground and background | MOB-SAFE-02, MOB-SAFE-03, MOB-GEO-02 |
| expo-background-task | Background sync: WorkManager on Android, BGTaskScheduler on iOS; minimum interval 15 minutes (Docs) | MOB-SYNC-07 |
| expo-notifications | Native push token (APNs, FCM) and local reminders | MOB-NOTE-02 to 04, MOB-SAFE-01 |
| expo-screen-capture | Screenshot blocking (FLAG_SECURE on Android), screenshot detection, iOS app-switcher protection | MOB-SEC-06, MOB-BODY-10 |
| react-native-svg, react-native-gesture-handler, react-native-reanimated | Body diagram, signature pad, photo annotation; pinch-zoom and pan | MOB-BODY, MOB-SIG-01, MOB-ATT-07 |
| expo-print | Body-diagram PDF (`printToFileAsync`) | MOB-BODY-07 |
| @expo/app-integrity | App Attest (iOS) and Play Integrity (Android) | MOB-SEC-04 |
| expo-device, expo-application | Device and app identity; root and jailbreak check (`isRootedExperimentalAsync`, which the Expo docs describe as "not completely reliable") | MOB-SEC-04, MOB-SEC-08 |
| expo-document-picker | Attach an existing file when the camera is refused | MA11 b fallback |

Open items: no first-party Expo module exists for these needs.

| Need | Requirement | Status |
| --- | --- | --- |
| Speech-to-text | MOB-VIS-05 | Expo SDK 58 has no first-party speech-recognition module (Docs). The app uses `expo-speech-recognition` (a community module), on-device where the OS offers it, on every narrative field: the visit note and its addenda, the body diagram's observations, assessment text answers, the approval note and the photo comment |
| Map of clients' homes | MOB-GEO-03 | No map module: CCWIS draws the map as a picture (`POST /mobile/map`, the address provider's Static Maps API), so no Google or Apple map key or account is needed on the phone; the numbered list of homes works offline |

### 5.3 Development and test tools (installed)

| Tool | Version | Use |
| --- | --- | --- |
| Jest | ~30.5.2 | Test runner. Expo SDK 58's jest-expo requires Jest 30 (Docs) |
| jest-expo | ~58.0.16 | Jest preset for Expo |
| @testing-library/react-native | ^14.1.1 | Screen tests. It replaces `react-test-renderer`, which does not support React 19 (Docs) |
| sql.js | ^1.17.0 | SQLite compiled to WebAssembly (SQLite 3.54.1), so the app's SQL runs in tests on any computer |
| tsx | ^4.23.15 | Runs the stand-in CCWIS as a process in the end-to-end tests |

### 5.4 Library decisions

These are the app's choices. Some earlier review documents named other candidates, which these replace:

| Need | Chosen | Replaces earlier candidate | Reason |
| --- | --- | --- | --- |
| Encrypted database | expo-sqlite with SQLCipher | op-sqlite | First-party Expo module with SQLCipher on iOS and Android (Docs); `MobileApp/AGENTS.md` prefers Expo modules |
| Sign-in | expo-auth-session with expo-web-browser | react-native-app-auth | First-party; ASWebAuthenticationSession on iOS and Custom Tabs on Android, as the specification requires |
| Key storage | expo-secure-store | react-native-keychain | First-party Keychain and Keystore access |
| Camera | expo-camera | react-native-vision-camera | First-party; also provides document scanning |
| Network events | expo-network | @react-native-community/netinfo | First-party |
| Read aloud | expo-speech | react-native-tts | First-party |
| Push | expo-notifications | @react-native-firebase/messaging | First-party; native APNs and FCM tokens |

FIPS 140-2/140-3 validation is required (Exhibit D TA237, TA449). The validated SQLCipher build is a separate product, "SQLCipher Enterprise FIPS" (NIST CMVP certificate #5185). Whether the SQLCipher in expo-sqlite is acceptable is Decision D9. If State security requires the validated build, only the database adapter in `src/platform/` changes.

### 5.5 CCWIS platform (Code)

| Part | Technology | Evidence |
| --- | --- | --- |
| API | NestJS 11 modular monolith; global prefix `/api/v1` | `SourceCode/apps/api/package.json`; `apps/api/src/bootstrap.ts:10` |
| Staff web app | Angular 21, USWDS 3.14 | `SourceCode/apps/web/package.json` |
| Database | PostgreSQL 16, row-level security by agency | `infra/terraform/modules/platform/main.tf:132`; `db/src/schema/tenancy.ts` |
| Identity | Keycloak, OIDC, RS256 tokens, audience `ccwis-api` | `infra/docker/keycloak/realm-ccwis.json`; `oidc-token-verifier.ts:26` |
| Documents | S3 presigned uploads (300 s), SHA-256, virus scan before download | `documents.controller.ts:35`; `document-pipeline.ts` |
| Shared packages | `@ccwis/contracts`, `@ccwis/engine-rules`, `@ccwis/engine-forms`: pure TypeScript | `SourceCode/packages/*/package.json` |

---

## 6. Architecture

### 6.1 Layers (Spec, tech §4.2)

One codebase serves iOS and Android. Screens call one application service per user action; each service writes local data and the outbox in one local transaction. The sync engine sends the outbox and pulls changes through the transport. The platform adapters wrap the operating system (Spec, architecture §3.1).

```mermaid
flowchart TB
  subgraph App["MobileApp: one codebase for iOS and Android"]
    UI["Screens<br/>src/app"]
    SVC["Application services<br/>data + outbox in one local transaction"]
    RULES["Domain rules<br/>contact-note rules, CCWIS engines"]
    REPO["Repositories<br/>encrypted database, file vault"]
    SYNC["Sync engine<br/>outbox, change puller, conflicts, files, connectivity"]
    NET["Transport<br/>HTTPS, token refresh, x-correlation-id, retry"]
    PLAT["Platform adapters<br/>SQLCipher, Keychain/Keystore, biometrics, camera,<br/>location, push, background tasks, MDM"]
  end
  SHARED["CCWIS shared packages<br/>@ccwis/contracts, engine-rules, engine-forms"]
  CCWIS["CCWIS API /api/v1/mobile<br/>(SourceCode, module mobile)"]
  S3["S3 presigned upload"]
  UI --> SVC --> RULES
  RULES --> SHARED
  SVC --> REPO
  SYNC --> REPO
  SYNC --> NET --> CCWIS
  NET --> S3
  REPO --> PLAT
```

### 6.2 Folder structure (Design)

| Folder | Layer | Contents |
| --- | --- | --- |
| `src/app/` | Screens | Expo Router routes: sign-in, unlock, My Day, case, person, visit note, assessments, approvals, alerts, media capture, body diagram, signature, safety, sync center, settings |
| `src/ui/` | Screens | Shared components, phone and tablet layouts, accessibility helpers |
| `src/services/` | Application services | One per user action |
| `src/core/domain/` | Domain rules | Contact-note schemas and validation, time rules, ids |
| `src/core/db/` | Repositories | Schema, migrations, repositories |
| `src/core/sync/` | Sync engine | Outbox processor, change puller, conflict handler, file uploader, connectivity monitor |
| `src/core/api/` | Transport | Mobile API client and types |
| `src/core/shared/` | Shared packages | The one entry point for `@ccwis/*` imports |
| `src/platform/` | Platform adapters | Expo module wrappers |
| `test/stand-in-ccwis/` | Tests | Stand-in CCWIS mobile API and identity provider for the automated tests |

`src/core/` imports no React Native or Expo module, so all of its logic runs and is tested in Node.

### 6.3 Use of CCWIS shared packages (Spec, tech §4.1 and §12.3)

The technical documentation lists reuse of "the TypeScript packages (contracts, engines)" as what React Native keeps from the repository. It also plans contract tests in which the app and the API "both use the Zod schemas in @ccwis/contracts". FORM-01 rests on the "pure TypeScript engines (packages/engine-forms, packages/engine-rules)".

The app reads these packages from their source, `../SourceCode/packages/<name>/src`, and changes nothing in `SourceCode/`:

| Tool | Setting | File |
| --- | --- | --- |
| TypeScript | `paths` maps `@ccwis/contracts`, `@ccwis/engine-rules`, `@ccwis/engine-forms` to their `src/index.ts` | `MobileApp/tsconfig.json` |
| Metro (bundler) | Watches `../SourceCode/packages`; resolves the packages' NodeNext-style `./x.js` imports to `./x.ts`; resolves `zod` from the app's `node_modules` | `MobileApp/metro.config.js` |
| Jest | Same mappings, through a resolver limited to the shared packages | `MobileApp/jest.config.js`, `MobileApp/jest.resolver.js` |

Verified:
- `npx tsc --noEmit` passes.
- The test `src/core/shared/ccwis.test.ts` evaluates CCWIS's `contacts.required-fields` decision table with `@ccwis/engine-rules` and builds a `@ccwis/contracts` `ValidationError` (3 of 3 pass).
- `npx expo export --platform android --platform ios` bundles both platforms, with the package code inside both bundles.

The packages import only each other and `zod` (Code: no other bare import in their non-test sources). The contact-note request schemas are not in `@ccwis/contracts`: they are defined in the API controllers (Code: `casework/internal/contact.controller.ts:16`, `investigation-contact-notes.controller.ts:14`). The app therefore keeps an exact copy, and a test compares that copy with the server source (section 9).

---

## 7. Integration with CCWIS

The app talks to CCWIS only through the new mobile module, `/api/v1/mobile`, and uploads files through presigned S3 URLs (Spec, architecture §1). The full contract, with every request and response, is in [API_CONTRACT.md](API_CONTRACT.md).

| Endpoint | Purpose (Spec, tech §6.1) |
| --- | --- |
| `GET /mobile/ping` | Reachability and server time |
| `GET /mobile/bootstrap` | Session, permissions, mobile.settings, minimum app version, reference-data versions, wipe or revoke flag |
| `GET /mobile/briefcase` | Snapshot of eligible cases with record versions |
| `POST /mobile/changes` | Newer records, records to remove, changed reference data |
| `POST /mobile/commands` | Up to 25 commands; one result per command |
| `POST /mobile/files/:documentId/upload-url` | Fresh upload URL for an incomplete upload |
| `POST /mobile/devices` | Register or update the device |

CCWIS facts the integration relies on (Code):

| Fact | Evidence |
| --- | --- |
| Error body `{code, message, details[], correlationId}`; 422 validation and rule, 401, 403, 404, 409 conflict, 500 | `packages/contracts/src/errors.ts:57–67` |
| `If-Match` carries the version as a plain number | `apps/web/src/app/core/api/ccwis-api.ts:66` |
| `x-correlation-id` kept when it matches `^[A-Za-z0-9-]{8,64}$`, and echoed | `apps/api/src/common/correlation-id.middleware.ts:6, 15` |
| Record ids are UUIDv7 made in application code | `db/src/ids.ts`, `db/src/schema/columns.ts:8` |
| Contact-note creation inserts a new row and number on each call, so idempotency must come from the mobile module's ledger (C3, C4) | `contact.service.ts:125, 131`; `investigation-contacts.ts:134, 139` |
| Upload URLs last 300 s; completion is one-time and checks size | `documents.controller.ts:35`; `document-pipeline.ts:40–49` |
| Caseload lists return cases where the user is worker or supervisor, in any status; the briefcase applies the eligibility rules of tech §5.1 | `investigation.views.ts:94`; `casework.views.ts:80` |

Reference data is CCWIS's own:
- `contact-type`: 8 values (Code: `packages/model/src/defaults/cps-ir.code-tables.ts:144`)
- `contact-purpose`: 22 values; a CPS case offers all except 6 service-case-only purposes (`contacts.ts:26, 131`)
- `contact-location`: 11 values (`contacts.ts:57`)
- `contact-direction`: initiated, received (`contacts.ts:76`)
- `injury-area`: 14 values, and `injury-characteristic`: 10 values. Both are placeholders until open question Q-153-2 closes (`cps-findings-cjams.ts:112–154`)

---

## 8. Offline and sync behaviour

### 8.1 States the worker sees (Spec, functional §6)

| State | When | What the worker sees | What happens to their work |
| --- | --- | --- | --- |
| Online | CCWIS answers | "Online"; case data current | Saved on the device, then in CCWIS within seconds; the CCWIS contact ID appears |
| Offline | No connection, or CCWIS does not answer | "Offline" with the count waiting to send | Saved on the device and queued in order |
| Syncing | A usable connection returns | "Sending 3 of 7" | Sent in priority order; case data refreshed |
| Needs attention | CCWIS refused an item or found a conflict | A banner with the count, each item with its reason | Kept on the device until the worker fixes it or a supervisor resolves it |
| Locked | The offline window passed without an online sign-in | "Connect and sign in" | Kept, encrypted and unreadable until sign-in; then sent |

### 8.2 Knowing CCWIS is reachable (Spec, tech §3.2)

- Reachable means CCWIS answered `GET /mobile/ping` within 5 s, not that the OS reports a network.
- Triggers: network change, app to foreground, every submit, every 2 minutes in the foreground, OS background tasks.
- Backoff: exponential with full jitter, 5 s to 15 minutes, reset by any success.
- Clock: each ping records the device's offset from server time. Times use corrected time and raw device time is stored too. An offset over 2 minutes shows a warning.
- All values come from `mobile.settings`.

### 8.3 Order, priority and retry (Spec, tech §6.5)

- Within a case, commands go in `deviceSeq` order; a blocking failure pauses that case only.
- Across cases: safety events, then CPS contacts that may meet the face-to-face timer, then other contacts and assessments, then diagrams and annotations, then files, then record views and interface events.
- Network errors, timeouts, 5xx: retry with backoff. 401: refresh the token once, then ask for sign-in; the queue waits. 403, 404, 409, 422: Needs attention, no automatic retry; a fixed item is sent as a new command.
- Batches of up to 25 commands or 1 MB; request timeout 30 s.
- Low-bandwidth mode (below the `mobile.settings` threshold, or switched on by the worker): text only; media held; compressed previews.

### 8.4 Files (Spec, tech §6.6)

1. At capture, the file goes into the encrypted vault with its SHA-256 and size.
2. Once the owning note is applied, `file.attach` returns a 300-second upload URL.
3. The device uploads with the declared type and exact size.
4. An expired URL or broken upload gets a fresh URL for the same document. Large files resume from the last confirmed part (C7).
5. `file.complete` runs CCWIS's hash, size check and virus scan. "Already complete" with the same hash counts as success.
6. A hash mismatch goes to Needs attention, and the file stays on the device.

### 8.5 Pulling changes (Spec, tech §6.7)

The device sends the id and version of every case, person and note it holds. CCWIS returns newer records, ids to remove and changed reference data.

### 8.6 Conflicts (Spec, tech §7)

| Situation | Resolution |
| --- | --- |
| New note, diagram or file | Nothing to detect: unique device-made id; repeats return the first outcome |
| Edit of a synced note inside the 24-hour window | On 409 the device compares field by field: device-only changes are re-applied; a field changed on both sides is shown side by side and the worker's choice is audited |
| Correction after the window | Becomes an addendum; no conflict |
| Code value retired, or a required field added, while offline | Needs attention at the field named |
| Case reassigned, closed or sealed while offline | Kept on the device; an encrypted copy goes to the server's exception queue; cleared only after the server confirms custody |
| Person merged while offline | The server maps the id to the survivor |
| Reference data changed | Server wins; queued drafts are re-validated |

The agency sets conflict rules per record type and field (`mobile.conflict-rules`, C17): CCWIS wins, the worker chooses, or an administrator is alerted.

### 8.7 What the worker sees for each server answer (Spec, tech §12.1)

| Server answer | Message |
| --- | --- |
| No answer, timeout, connection or TLS error | "Saved on this device. It will send when CCWIS is reachable." |
| 5xx | "CCWIS could not take this yet. It will try again." (with the reference after 5 attempts) |
| 401 | "Sign in to send your work." |
| 409 | A side-by-side choice, only for fields changed on both sides |
| 422 with field details | The server's message beside the field |
| Access lost | "You can no longer work on this case. Your supervisor has your note." |
| IDEMPOTENCY_MISMATCH | "This item needs support. Your work is safe on this device." |
| App below the minimum version | "Update the app to send your work." |
| Device revoked or wipe flag | The sign-in screen; on wipe, crypto-erase at once |

---

## 9. Contact-note contract

The app records the same contact note the web saves, through the same server rules (Spec, functional §3). The rules below are the CCWIS code's.

### 9.1 Request body by case type (Code)

Sources: service case `SourceCode/apps/api/src/modules/casework/internal/contact.controller.ts:16–39`; CPS case `investigation-contact-notes.controller.ts:14–29`; shared parts `apps/api/src/common/contact-note.ts:12–55`.

| Field | Service case | CPS case |
| --- | --- | --- |
| type | Code value, required | Code value, required |
| purpose | Code value, optional | Not in the schema |
| purposes | Up to 10; at least one of purpose or purposes | Up to 20, optional |
| occurredAt | ISO date-time with offset, required | Same |
| endedAt | ISO date-time with offset, optional | Same |
| location | Text up to 200, optional | Same |
| locationCode | Code value, optional | Same |
| direction | `initiated` or `received`, optional | Code value, optional |
| completed | Boolean, optional (attempted or completed) | Same |
| participantPersonIds | At least 1 person id | Same |
| subjectPersonIds | Up to 50 | Up to 30 |
| childSeenAlone | Boolean, optional | Same |
| inResidence | Boolean, optional | Not in the schema |
| narrative | Text 1 to 20,000 | Same |
| travelMinutes | Whole number 0 to 1,440, optional | Same |
| otherPersons | Up to 20: name 1–200, role up to 100 | Same |
| notes | Rich note: structured JSON blocks (`p`, `h`, `ul`, `ol`; bold, italic, underline, strike; alignment), never HTML | Same |

A code value matches `^[a-z][a-z0-9-]*$`.

### 9.2 Validation (Code)

| Rule | Error | Where |
| --- | --- | --- |
| A service-case contact cannot be in the future | 422 `IN_FUTURE` on `occurredAt` | `contact.service.ts:88–89` |
| A CPS contact cannot be more than 5 minutes in the future | 422 `IN_FUTURE` on `occurredAt` | `investigation-contacts.ts:74–76` |
| A CPS contact cannot precede the report | 422 `BEFORE_REPORT` | `investigation-contacts.ts:79–81` |
| The end cannot precede the start | 422 `BEFORE_START` on `endedAt` | `contact-note.ts:159–162` |
| Service case: people must be case members | 422 `NOT_A_MEMBER` | `contact.service.ts:94` |
| CPS case: people must be on the case | 422 with no detail code | `investigation-contacts.ts:84–86` |
| Fields the agency requires | 422, one `REQUIRED` detail per empty field | `contact-note.ts:119–142` |
| Note text over 20,000 characters | 422 `TOO_LONG` | `contact-note.ts:77` |

The agency's required fields come from the decision table `contacts.required-fields`. CCWIS's default requires all nine: purposes, type, location, end-time, participants, direction, outcome, subjects, notes (`packages/model/src/defaults/contacts.ts`). The app always applies the `settings.required` list it receives, with the server's messages, for example "Choose the contact purpose." and "Enter the end time." (`contact-note.ts:106–116`).

### 9.3 Other rules (Code)

- The author can correct a note for 24 hours after saving; later changes become addenda (`cps-ir.rules.ts:130`, `rfs.ts:429`). The window starts at server time (`contact.service.ts:133`); counting it from visit time is Decision D5 (C6).
- The CPS face-to-face timer is met by a completed contact of type initial face-to-face, face-to-face or home visit that includes every required person (`contacts.ts:96–104`, `investigation-contacts.ts:123–124`). It is met at server time; crediting the visit time is Decision D4 (C5).
- Monthly visits count face-to-face and home-visit contacts, in the agency's time zone, with an alert from day 20 (`contacts.ts:18`, `switches.ts:47`).
- Documents attach to a note through subjects `investigation.contact` and `casework.contact` (`documents.api.ts:175–176`).

### 9.4 Keeping the copy identical

The contact-note schemas sit in the API controllers, not in `@ccwis/contracts`, so the app keeps an exact copy in `src/core/domain/`. A test reads the server source files and fails if the copied schema and the server's differ. If the CCWIS server team moves the schemas into `@ccwis/contracts`, the app imports them from there instead (section 6.3).

---

## 10. Data on the device

### 10.1 Local data model (Spec, tech §4.3)

| Table | Holds |
| --- | --- |
| meta | Device id, user id, offline window end, server clock offset, schema version |
| ref_data | Code tables, decision tables and contact-note settings, with versions |
| case | Briefcase cases (CPS and service): number, status, server version, payload JSON, expiry |
| person | People on those cases |
| contact | Notes from draft to synced: device or server id, state, payload JSON, version, contact number, captured, submitted and synced times |
| assessment | Assessments from draft to submitted: form key and version, answers JSON, server version |
| form_definition | Form definitions with decision tables resolved |
| approval_item | A supervisor's approval inbox, read-only offline |
| body_diagram, body_marker | Diagrams and markers |
| attachment | Photos, video, audio and scans: vault path, SHA-256, size, type, server document id, state |
| annotation | Marks, label and comment on a photo; the original is never changed |
| safety_check | Visit check-in and expected check-out |
| location_point | Location during a field activity with consent |
| outbox | Commands waiting to send: sequence, command id, type, case, depends on, priority, attempts, next attempt, state, last error |
| conflict | Items needing the worker's decision |
| local_audit | Record views, interface actions and sync events made offline |

Payload columns hold the API's own JSON, so a server field added later needs no device migration. Each release carries ordered migrations that never drop unsynced rows.

### 10.2 Encryption and keys (Spec, tech §4.4; Docs)

- **Database.** Encrypted with SQLCipher (AES-256) through `expo-sqlite`'s `useSQLCipher` option. The Expo docs warn: "If the app binary does not include SQLCipher, `PRAGMA key` has no effect and does not throw an error." So the app checks `PRAGMA cipher_version` before use and refuses to open a database without SQLCipher.
- **Files.** Vault files are encrypted with AES-GCM, with a separate key per file wrapped by the data key.
- **Data key.** A random 256-bit key held in iOS Keychain or Android Keystore. Its release requires user presence: biometric or the app PIN. Secure-store values protected by biometrics are invalidated when biometrics change (Docs), so a PIN-protected copy of the key also exists. Unsynced work therefore survives a fingerprint change.
- **App PIN.** Checked locally with a slow key-derivation function and limited attempts. After the limit, the device crypto-erases (Decision D7).
- **Wipe.** Destroy the wrapped key first (crypto-erase), then delete files. Works with no network.
- **Storage location.** Database and vault stay in app-private storage, are excluded from backups, and never go to the gallery, shared storage, caches, logs or temporary files.
- **Development build only.** SQLCipher is not supported in Expo Go, so the app runs only as a development build (Docs).

### 10.3 Limits and retention (Spec, tech §5.3, §5.4)

| Setting | Default | Owner |
| --- | --- | --- |
| Offline window after the last online sign-in | 72 hours | Decision D6 |
| Contact-note history per case | Last 90 days | Decision D6 |
| Files per device | 2 GB | Decision D6 |
| Cases per device | All eligible; warn above 100 | Strategic MindZ |

- A case no longer eligible is removed after its unsynced work has gone.
- A synced note is kept read-only for the history window.
- When the offline window ends, the store locks; unsynced work is never purged by time.
- Sign-out, user change, MDM wipe, CCWIS wipe flag or too many failed unlocks cause crypto-erase. Sign-out with unsynced work is blocked.

---

## 11. Features by requirement area

Each requirement's design, modules and dependency are in [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md). Summary by screen:

| Screen or function | What it does | Requirements |
| --- | --- | --- |
| Sign-in and unlock | Online sign-in with MFA in the system browser; offline unlock by biometric or PIN; inactivity and background lock; offline window; sign-out rules; shared devices | MOB-AUTH-01 to 06 |
| My Day | Open cases and pending tasks with due items, response timers and monthly visit status; on-device status, refresh and expiry; search; own figures | MOB-CASE-01 to 05 |
| Briefcase | Eligible cases kept offline; add and remove; per-case data; reference data; removal when no longer eligible | MOB-BRF-01 to 05 |
| Case and person summary | Read-only case header, people, notes, prior reports, warnings, intake summary; offline audit | MOB-SUM-01 to 06 |
| Approvals | Inbox offline; decisions online; case-note approval when defined | MOB-APPR-01 to 03 |
| Visit note | Every web field, required fields, instant local save, start and end times, talk-to-text, participants and subjects, submit and correction rules, interview audio, read aloud | MOB-VIS-01 to 09 |
| Media | Photos and video in the vault, attach to records, JPEG conversion, SHA-256, document scan, resumable upload, annotation, low-bandwidth mode | MOB-ATT-01 to 08 |
| Signature | Drawn signature with identity check and attestation; offline signing; form delivery | MOB-SIG-01 to 03 |
| Assessments | Forms from CCWIS definitions with CCWIS engines; submit for approval; licensing inspections when designed | MOB-FORM-01 to 03 |
| Safety and location | Check-in and check-out, emergency control, location with consent, navigation hand-off, distance sort, map | MOB-SAFE-01 to 03, MOB-GEO-01 to 03 |
| Sync center | Status, automatic sync, outcomes, no lost work, conflicts, priorities, background sync, direct topology | MOB-SYNC-01 to 08 |
| Alerts | CCWIS notifications; push for assignments, emergency reports and court changes | MOB-NOTE-01 to 04 |
| Body diagram | Outlines, markers, injury codes, marker details, photos, PDF, versions, access, accessibility | MOB-BODY-01 to 12 |

---

## 12. Security and privacy

| Requirement | Design | Modules |
| --- | --- | --- |
| MOB-SEC-01 Encryption on the device | SQLCipher database; AES-GCM vault; key in Keychain or Keystore behind user presence; refuses an unencrypted database; nothing in shared storage, caches, logs or temporary files | expo-sqlite, expo-crypto, expo-secure-store, expo-file-system |
| MOB-SEC-02 Bound to the worker | Data tied to the signed-in user; only cases the server marks eligible | |
| MOB-SEC-03 Revoke and wipe | MDM wipe; CCWIS wipe flag at bootstrap; crypto-erase after the failed-unlock limit (D7) | expo-secure-store |
| MOB-SEC-04 Compliant devices only | Passcode set, not rooted or jailbroken, OS at or above the minimum, attestation verdicts sent at registration and sync | @expo/app-integrity, expo-device, expo-local-authentication |
| MOB-SEC-05 No personal data in push, logs, crash reports, analytics | Logs carry ids and codes only; push text carries no case data (D15) | |
| MOB-SEC-06 Block copy-out, sharing, backup, screenshots | No share sheet or clipboard export of case content; FLAG_SECURE on Android; screenshot detection and app-switcher protection on iOS; printing only as D16 allows | expo-screen-capture |
| MOB-SEC-07 TLS | HTTPS to the CCWIS REST API only; tokens never in URLs or logs; certificate pinning per D10 | |
| MOB-SEC-08 Audit | Every command carries device id, capture time and command id | expo-application |
| MOB-SEC-09 Server re-checks access | Every command is authorized by CCWIS as of sync time | |
| MOB-SEC-10 FIPS 140-2/140-3 modules | Module choice confirmed with State security (D9) | |
| MOB-SEC-11 Location privacy | Location only during a field activity, with on-screen consent; retention and viewers per D22 | expo-location |
| MOB-SEC-12 No State data on contractor devices | Development and test devices hold synthetic data only (section 14) | |
| MOB-SEC-13 No criminal justice information | Never downloaded or cached (D11) | |

The controls extend the CCWIS System Security Plan, mapped to NIST SP 800-53 Rev. 5 (Spec, tech §9). App security is verified independently against OWASP MASVS L2 and its resilience profile (Spec, tech §9, §12.3).

---

## 13. Non-functional requirements

Targets for agreement, measured on a reference device list the agency approves (Spec, functional §8):

| Area | Target | Exhibit D |
| --- | --- | --- |
| Reliability | Every briefcase function works for the full offline window (72 hours proposed) with no connection; no note is lost or duplicated | MA7, MA14 b |
| Local save | Each change on the device in under 200 ms | MA7 |
| Start | From unlock to My Day in under 3 s | MA7 |
| Sync latency | A text-only visit reaches CCWIS within 10 s of a usable connection; files upload at line speed and resume | MA4 d |
| Low bandwidth | Text first; media held and previews compressed (MOB-ATT-08) | MA11 c |
| Capacity | Sized from Missouri caseload data (Decision); design target 100 cases and 2 GB of files per device | MA14 b |
| Battery | Location only during field activities; background sync only through the OS schedulers | MA15, MA4 f |
| Platforms | iOS and Android, current and previous major versions (Decision); phones and tablets, portrait and landscape | MA5, TA658 |
| Touch and gestures | Touch targets of at least 44 by 44 points on iOS and 48 by 48 dp on Android; every gesture also has a button | MA11 a |
| Device capabilities | Camera, microphone, location and biometrics ask permission when first needed, and each has a fallback: type the address, use the PIN, attach a file | MA11 b |
| Accessibility | Section 508 and WCAG 2.2 AA; VoiceOver, TalkBack, dynamic text size | TA648 |
| Appearance | Light and dark. The app follows the phone's setting and changes while it is open; Theme in More chooses System preference (the default), Light or Dark, kept on the phone across restarts and sign-out. Every colour pairing meets WCAG 2.2 contrast in both (`src/ui/palette.test.tsx`). Photos, the camera and drawn signatures look the same in both; PDF pages stay white | Not in the specification |
| Supportability | Remote diagnostics without personal data; the server can require a minimum app version | MA7 |
| Upgrade safety | App updates migrate the local database without losing unsynced work | MA4 e |

---

## 14. Environments and test data

| Environment | What it is | Data |
| --- | --- | --- |
| Local CCWIS | `SourceCode` on the developer's machine: PostgreSQL 16, Keycloak, an S3-compatible object store and the API | Synthetic, from `SourceCode/tools/seed-dev.mjs` |
| CCWIS dev | One host behind CloudFront (Code: `SourceCode/infra/terraform/envs/dev/main.tf`) | "Synthetic data only" (same file) |
| CCWIS demo | AWS GovCloud (Code: `SourceCode/infra/terraform/envs/demo/main.tf`) | "Synthetic data only" (same file) |
| Production | Not defined in the repository | Real State data. Not used for development or testing |

The CCWIS README states: "All data in every non-production environment is synthetic." Development and test devices hold synthetic data only (MOB-SEC-12, Exhibit D TA495).

Connecting the app to a CCWIS environment needs its database migrated to `0228_address_coordinates.sql` (the mobile migrations are `0223`–`0225`, `0226` for photo annotations, `0227` for uploads in parts and `0228` for address locations), the `ccwis-mobile` login client in its identity provider (C9; the development realm has it, with the `ccwis-api` audience mapper: `infra/docker/keycloak/realm-ccwis.json`), `mobile.app.use` granted to a role, and, for the exception queue's encrypted copies, `MOBILE_EXCEPTION_KEY` in the API's configuration. The overdue-visit sweep runs in each API instance every `MOBILE_SAFETY_SWEEP_SECONDS` (60 by default). The API, the identity provider's issuer and the object store must be reachable at the addresses the phone uses (`MobileApp/README.md`).

---

## 15. Dependencies, ownership and decisions

### 15.1 Ownership

| Work | Owner |
| --- | --- |
| The iOS and Android app, its documentation, its stand-in CCWIS for tests, and the server changes marked done in 15.2 | Mobile team |
| The server changes not done yet in 15.2 | To be confirmed with Strategic MindZ. Exhibit G §2.b: "SMZ owns the CCWIS engineering and configuration developed on Compass AI" |
| Decisions D1–D24 | The owners named in tech §12.6: the State, the Children's Division, Strategic MindZ |

### 15.2 CCWIS server changes the app needs (Spec, tech §10)

| # | Change | App requirements that need it | Status |
| --- | --- | --- | --- |
| C1 | Mobile module: ping, bootstrap, briefcase, changes, commands, file URL re-issue, devices, admin | All sync and briefcase requirements; MOB-SEC-03 | Done: `SourceCode/apps/api/src/modules/mobile/`. Device administration is an API (list, revoke, wipe) with its web screen (C12) |
| C2 | Permissions `mobile.app.use`, `mobile.device.manage` | Every mobile API call | Done: declared by the mobile module; no product role holds them, an agency grants them by role (tech §12.4) |
| C3 | Sync ledger, device registry, sync exceptions, `mobile.settings` | MOB-SYNC-03, MOB-SYNC-04, MOB-SEC-08 | Done: migration `0223_mobile.sql` (`mobile.device`, `mobile.sync_command`, `mobile.sync_exception`, `mobile.briefcase_case`) and the decision table `mobile.settings` |
| C4 | Contact services accept a device-made id and capture metadata | MOB-SYNC-02 (no duplicates) | Done: both contact services keep the device's id; the device, command and capture time are on the ledger row and on every audit entry of the command |
| C5 | Response timer credited at visit time (D4) | MOB-SYNC-06 | Not done: waits for Decision D4 |
| C6 | Edit window from visit time or sync time (D5) | MOB-VIS-07 | Not done: waits for Decision D5 |
| C7 | Idempotent uploads, URL re-issue, multipart resume, video and audio, restricted injury category | MOB-ATT-01 to 03, MOB-ATT-06, MOB-VIS-08, MOB-BODY-06 | Done: the upload request keeps the device's document id, a fresh URL for an upload not completed, completion checked against the SHA-256 the device declared; the restricted category `injury-media` with the index fields `marker-id` and `body-diagram-id`, which no product role holds until D12; the video and audio the app records (`video/mp4`, `video/quicktime`, `audio/mp4`, `FIELD_MEDIA_TYPES`); uploads in parts that resume from the last confirmed part (`document-multipart.ts`, migration `0227_document_multipart.sql`); the size limit the agency sets (`mobile.settings` `upload-max-bytes`, 25 MiB by default) |
| C8 | Body diagram service, tables, web viewer | MOB-BODY-01 to 12 | Done: `mobile.body_diagram` and `mobile.body_marker` (migration `0225_mobile_body_diagram.sql`) and the `body-diagram.save` command (`body-diagrams.ts`): the injury category, the case's work rule, the note and the child on the case, current injury codes, one correction per diagram; the read-only web viewer in the CPS and service case notes (MOB-BODY-12; `GET /mobile/body-diagrams`, `apps/web/src/app/shared/body-diagram/`, drawn on the app's own outlines) and copying the areas and types into an allegation (MOB-BODY-09). The pilot uses the diagram only after D12 |
| C9 | Mobile Keycloak client with PKCE and app redirect | MOB-AUTH-01 | Done for development: `ccwis-mobile` in `tools/gen-keycloak-realm.mjs` and `tools/seed-dev.mjs`. Each other environment registers it in its own identity provider |
| C10 | Push channel (APNs, FCM) | MOB-NOTE-02 to 04 | Not done: the device's push token is stored; no sender |
| C11 | Offline record views and interface actions in the audit trail | MOB-SUM-06 | Done: `record.viewed` and `ui.event` commands, in the audit trail with the time on the device |
| C12 | Web screens: device administration, sync exception queue | MOB-SYNC-04 | Done: the exception queue's API for supervisors and device administrators (`exception-views.ts`; [API_CONTRACT.md](API_CONTRACT.md) §14.5) and the web screens "Mobile sync exceptions" (Workload) and "Mobile devices" (Administration) in `apps/web/src/app/features/admin/mobile/` |
| C13 | Request limits on /mobile/commands | Service protection | Part: at most 25 commands and 1 MB per request. Not done: rate limits |
| C14 | Safety check-ins, overdue and emergency alerts, location | MOB-SAFE-01 to 03 | Part: `safety.check-in`, `safety.check-out` and `location.track` (`safety.ts`; migration `0224_mobile_safety.sql`); the overdue alert at once for a late check-in, otherwise by a sweep every 60 seconds; the emergency alert; both as mandatory CCWIS notifications (`safety-overdue`, `safety-emergency`); positions only for a visit shared with consent, masked in the row audit; the supervisor's read API `GET /mobile/safety`. Not done: the supervisor's web screen; push (C10). Consent wording, retention and viewers wait for D22 |
| C15 | Court hearing-change event and notification rule | MOB-NOTE-04 | Done: the court module publishes `court.Hearing.Changed` when a scheduled hearing's details are saved or it is continued or cancelled (`hearing-changed.ts`); the subscription `hearing-changed` tells the case's family worker in CCWIS and in the app's notification list. The push waits for C10 |
| C16 | Assessments in the field; create accepts the device's id | MOB-FORM-01, MOB-FORM-02 | Done: `assessment.save` and `assessment.submit` run both case types' assessment services, whose create keeps the device's id; the catalogue, the assessments and the form definitions with their code tables are in the briefcase (`field-assessments.ts` in modules investigation and casework). In-person e-signatures (`esign.sign`, MOB-SIG-01, MOB-SIG-02) run the e-signature service the same way (`field-signatures.ts`, module esign) |
| C17 | Conflict rules `mobile.conflict-rules` | MOB-SYNC-05 | Done: the decision table `mobile.conflict-rules`, sent at bootstrap; a conflict on a record type whose rules give `alert-admin` waits in the exception queue, and each holder of `mobile.device.manage` gets a `sync-conflict` notification |
| C18 | Licensing inspections and site visits | MOB-FORM-03 | Not done (Decision D24) |
| C19 | Coordinates for addresses | MOB-GEO-02, MOB-GEO-03 | Done: `person.person_address` latitude, longitude and the address text they were found for (migration `0228_address_coordinates.sql`), looked up with the address provider CCWIS already uses for its address lookup, only when `ADDRESS_GEOCODING` is on (the agency's decision, tech §10); confidential addresses are never sent; `POST /mobile/map` draws the map of homes |
| C20 | Photo annotations beside the original | MOB-ATT-07 | Done: `file.annotate` keeps marks, a label and a comment beside a completed photo, which never changes (`document-annotations.ts`; `documents.document_annotation`, migration `0226_document_annotation.sql`) |

Further server needs found in the CCWIS code:

- **Production e-mail sender.** The worker only logs messages or uses a local test sink, and messages carry no attachments (Code: `apps/worker/src/notify/email-sender.ts:5, 11, 18, 22`). MOB-SIG-03 needs it.
- **Virus scanner configuration.** The scanner setting defaults to `none` (Code: `apps/api/src/infrastructure/app-config.ts:26`), and files cannot be downloaded until scanned clean. Every environment the app uses needs a scanner.
- **Briefcase add and remove.** MOB-BRF-02 needs endpoints that tech §6.1 does not list (proposed in [API_CONTRACT.md](API_CONTRACT.md) §3).
- **Discard approval.** MOB-AUTH-05 lets a supervisor approve discarding unsynced work; no server change covers it.

### 15.3 Decisions required before release (Spec, tech §12.6)

| # | Decision | Recommendation in the specifications | Owner |
| --- | --- | --- | --- |
| D1 | A native app for field work, where TA236 and Exhibit G §2.aa describe a browser-only solution | Native app; TA236 applies to the browser solution | State, Strategic MindZ |
| D2 | App framework | Angular with Ionic Capacitor. **Chosen: React Native.** Strategic MindZ sign-off required | Strategic MindZ |
| D3 | How queued work syncs after the access token expires | Offline sessions with an idle limit of at least the offline window | State security |
| D4 | Response timer credit for a synced visit | The visit's time, with capture and sync times audited | State policy |
| D5 | Edit window for an entry made on the device | Sync time; later corrections are addenda | State policy |
| D6 | Offline window, history depth, file and case limits | 72 hours, 90 days, 2 GB, warn above 100 cases | State |
| D7 | Failed-unlock limit before crypto-erase | A limit with a warning showing the unsent count | State security |
| D8 | Device ownership and MDM product | State-issued, MDM-managed devices | State |
| D9 | FIPS 140-2 or 140-3 validated modules | Confirmed for database, file encryption and TLS on both systems | Strategic MindZ, State security |
| D10 | Certificate pinning | Pin the issuing CA's keys with a backup pin | Strategic MindZ, State |
| D11 | CJIS scope | Keep criminal justice information off devices | State |
| D12 | Body diagram policy, age bands, final injury lists (Q-153-2) | Use after all are settled | Children's Division |
| D13 | Crash, metrics and log tooling inside the authorization boundary | The State's operations stack | State operations |
| D15 | Push content on a locked screen | "New item" only; details after unlock | State security, Children's Division |
| D16 | Printing and e-mailing forms | E-mail from CCWIS; printing to approved printers only, if at all | State |
| D17 | Which case notes need supervisor approval | Define a note-approval rule | Children's Division |
| D18 | Time reporting measures and analytics | Agree the measures | State |
| D20 | Sync topology | Direct device-to-CCWIS | State |
| D22 | Location consent, retention, viewers; emergency workflow; navigation app | Location only during a field activity, with consent | State, Children's Division |
| D23 | Interview audio consent and retention | Consent noted in the contact note | State legal |
| D24 | Where licensing inspections live | Decide between a new CCWIS record and the licensing system | State |

Also open: the minimum iOS and Android versions and the reference device list (Spec, functional §9).

### 15.4 Gaps and conflicts in the requirements (Spec, functional §9)

- **Gaps:**
  - MA2 and BA264: licensing inspections.
  - MA3: court hearing-change alerts.
  - MA1: case-note approval.
  - MA14 a: time reporting.
  - MA14 g: kiosks, scanners and hand-held terminals.
  - MA4 g: several sync topologies.
  - MA12 and TA656: address coordinates.
  - MA10, BA1037 and TA101 a: video and audio in CCWIS.
  - BA305: filling a form from a scan.
  - BA783 and BA784: offline hotline intake.
- **Conflicts:**
  - TA236 (browser only) against MA5, MA8 and MA14 g.
  - MA6 (alert detail) against MOB-SEC-05.
  - MA13 (editing) against the 24-hour edit window.
  - BA449 and BA1053 (printing) against MA8.

---

## 16. Getting started

### 16.1 Repository layout

```
CCWIS_Application/
├── Documents/            Exhibit G, demo notes
│   └── Mobile App/
│       ├── Client Docs/  the three client specifications (.docx)
│       ├── PROJECT_DOCUMENTATION.md
│       ├── REQUIREMENTS_TRACEABILITY.md
│       └── API_CONTRACT.md
├── SourceCode/           CCWIS server, web and shared packages; the app's server side is its module `mobile`
└── MobileApp/            this app
    ├── AGENTS.md         rules for coding agents (Expo template)
    ├── app.json          Expo configuration and config plugins
    ├── metro.config.js   bundler settings, including the CCWIS shared packages
    ├── jest.config.js    test settings
    ├── src/              app source (section 6.2)
    └── test/stand-in-ccwis/  stand-in CCWIS for the automated tests
```

The app builds only from a full clone of the repository, because it reads `../SourceCode/packages`.

### 16.2 Machines

- **Mac**: builds and runs both platforms. Needs Xcode (iOS), Android Studio with the Android SDK (Android) and Node.js. Use the Node version Expo SDK 58 supports ([Expo docs](https://docs.expo.dev/)).
- **Windows**: development, tests, type check and bundling. A local CCWIS needs PostgreSQL 16, Keycloak and an S3-compatible object store. iOS builds need a Mac.

### 16.3 Commands

| Command | What it does |
| --- | --- |
| `npm install` | Installs dependencies |
| `npx expo run:android` | Builds and runs the development build on an Android emulator or USB phone |
| `npx expo run:ios` | Builds and runs on the iOS simulator or an iPhone (Mac only) |
| `npx expo start` | Starts the bundler for an installed development build |
| `npm test` | Runs all tests |
| `npm run typecheck` | Type check |
| `npx expo-doctor` | Checks dependencies and configuration |

- The app needs a development build; it cannot run in Expo Go, because SQLCipher and OAuth sign-in need one (Docs).
- Libraries are added with `npx expo install <package>`.
- The `ios/` and `android/` folders are generated by `npx expo prebuild` and never edited by hand (`AGENTS.md`).
- A phone reaches a local CCWIS through the computer's LAN address, not `localhost`. The API's `OIDC_ISSUER` must be the issuer the phone signs in with, and `S3_ENDPOINT` an address the phone reaches (`MobileApp/README.md`). Release builds use HTTPS only (MOB-SEC-07).

---

## 17. Testing

| Level | What it proves | How |
| --- | --- | --- |
| Unit | Domain rules, ids, time rules, outbox decisions | Jest in Node on `src/core/` |
| Database | The app's SQL schema, migrations and queries | The same SQL on sql.js |
| Shared packages | CCWIS engines and contracts run in the app | `src/core/shared/ccwis.test.ts`; bundling for both platforms |
| Validation parity | The app accepts and refuses the same notes as CCWIS | Shared fixtures; a test comparing the copied schemas with the server source |
| API contract | App and CCWIS agree on every request and response | The server's integration tests (`SourceCode/apps/api/test/mobile*.int.spec.ts`, real PostgreSQL with row-level security); the app's tests against the stand-in, which follows the same contract |
| Sync scenarios | No lost or duplicated work (Spec, tech §12.3) | Airplane mode in the middle of a batch; response lost after commit; app killed during upload; upload URL expired; 72 hours offline; token expired; case reassigned or closed while offline; code value retired; person merged; two devices for one user |
| Time | Correct times whatever the device clock says | Clock 10 minutes fast and 1 day slow; time zone change; daylight-saving change; America/Chicago |
| Screens | Screens render and respond, including accessibility labels | React Native Testing Library with jest-expo |
| Device | Both platforms work on hardware | On the Mac, with an Android device and an iPhone: the tests below |
| Security | The app resists attack | OWASP MASVS L2 and resilience verification with MASTG tests (Spec, tech §12.3) |
| Accessibility | Section 508 and WCAG 2.2 AA | Platform accessibility scanners; manual VoiceOver and TalkBack passes |
| Requirement coverage | Each requirement marked Done has a test | Test names start with the requirement id, for example `MOB-VIS-04 refuses a time in the future` |

Device tests from the specification (tech §4.1), run on both operating systems:

- [ ] The encrypted database opens only after unlock
- [ ] A photo goes to the vault without touching the gallery
- [ ] Sync completes after airplane mode is turned off, with the app in the foreground and in the background
- [ ] MDM app configuration is read and a wipe command works
- [ ] The body diagram stays smooth on the lowest reference device
- [ ] Start to My Day takes under 3 seconds
- [ ] FIPS 140-2 or 140-3 validated modules are confirmed for the database, file encryption and TLS

Not testable on Windows or in CI: biometrics, Keychain and Keystore behaviour, SQLCipher on device, camera, push and background tasks. These run on devices.

---

## 18. Rules for contributors

1. Every change names its requirement ids in the code, the test and the commit.
2. No guessing. CCWIS behaviour comes from the CCWIS code; library and platform behaviour from the official documentation for Expo SDK 58. Cite the file or page.
3. `src/core/` imports no React Native or Expo module.
4. CCWIS shared packages are imported only through `src/core/shared/`.
5. No personal data in logs, fixtures or screenshots. Synthetic data only.
6. Run `npm run typecheck` and `npm test` before every commit.
7. Never edit `ios/` or `android/` by hand; configure through `app.json` and config plugins.
8. Do not change files under `SourceCode/`. Server needs go to the CCWIS server team.
9. Update `Documents/Mobile App/REQUIREMENTS_TRACEABILITY.md` when a requirement's status changes.
10. Colours come from `useColors()` or `makeStyles()` in `src/ui/theme.ts`, never a fixed value, so every screen follows light and dark. A new colour is a role with a light and a dark value in `src/ui/tokens.ts`, and its pairings go in `src/ui/palette.test.tsx`.

---

## 19. Glossary

| Term | Meaning |
| --- | --- |
| CCWIS | Comprehensive Child Welfare Information System: the State system of record |
| CPS case | Child protective services case (investigation or alternative response) |
| Service case | An ongoing case worked by a family worker |
| Contact note | The record of a visit or contact with a child, family or collateral |
| Briefcase | The cases kept on the device for field work |
| Outbox | The queue of commands waiting to be sent to CCWIS |
| Command | One business action sent to CCWIS, with an id made on the device |
| Offline window | How long the app works offline after the last online sign-in |
| Development build | A build of the app that includes its native modules; Expo Go cannot run this app |
| Exhibit D | The State's Requirements Traceability Matrix (MA, BA and TA rows) |
| C1–C20, D1–D24 | Backend changes and open decisions, numbered as in the technical documentation |

---

## 20. Sources

- `Documents/Mobile App/Client Docs/01 - CCWIS Field Mobile App - Functional Specification Summary.docx` (functional)
- `Documents/Mobile App/Client Docs/02 - CCWIS Field Mobile App - Architecture.docx` (architecture)
- `Documents/Mobile App/Client Docs/03 - CCWIS Field Mobile App - Offline-First and Sync Technical Documentation.docx` (tech)
- `Documents/Exhibit G - Without Mobile - v3.docx`; `Documents/CW Demo - 2026_11_30 17_57 EST - Notes by Gemini.docx`
- CCWIS code under `SourceCode/`, cited by file and line
- Expo SDK 58 documentation, including:
  - [SQLite](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/), [SecureStore](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/), [LocalAuthentication](https://docs.expo.dev/versions/v58.0.0/sdk/local-authentication/), [Crypto](https://docs.expo.dev/versions/v58.0.0/sdk/crypto/), [Network](https://docs.expo.dev/versions/v58.0.0/sdk/network/)
  - [AuthSession](https://docs.expo.dev/versions/v58.0.0/sdk/auth-session/), [WebBrowser](https://docs.expo.dev/versions/v58.0.0/sdk/webbrowser/)
  - [Camera](https://docs.expo.dev/versions/v58.0.0/sdk/camera/), [Audio](https://docs.expo.dev/versions/v58.0.0/sdk/audio/), [FileSystem](https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/), [ImageManipulator](https://docs.expo.dev/versions/v58.0.0/sdk/imagemanipulator/)
  - [Location](https://docs.expo.dev/versions/v58.0.0/sdk/location/), [TaskManager](https://docs.expo.dev/versions/v58.0.0/sdk/task-manager/), [BackgroundTask](https://docs.expo.dev/versions/v58.0.0/sdk/background-task/), [Notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/)
  - [Speech](https://docs.expo.dev/versions/v58.0.0/sdk/speech/), [ScreenCapture](https://docs.expo.dev/versions/v58.0.0/sdk/screen-capture/), [Print](https://docs.expo.dev/versions/v58.0.0/sdk/print/), [AppIntegrity](https://docs.expo.dev/versions/v58.0.0/sdk/app-integrity/), [Device](https://docs.expo.dev/versions/v58.0.0/sdk/device/)
  - [Router installation](https://docs.expo.dev/router/installation/), [Unit testing](https://docs.expo.dev/develop/unit-testing/)
- iOS, Android and FIPS facts were checked against Apple, Google and NIST pages in the companion document "CCWIS Field Mobile App: iOS and Android Technical Documentation"
