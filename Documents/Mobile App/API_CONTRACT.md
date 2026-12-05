# Mobile API Contract

| | |
| --- | --- |
| Product | CCWIS Field Mobile App |
| Document | Mobile API Contract |
| Status | Draft for review. Field-level shapes are proposed by the mobile team and are to be agreed with the CCWIS server team |
| Basis | Technical documentation §6 (sync protocol), §8 (authentication), §12.1 (server answers); CCWIS code at commit `65fc2c5` |
| Implemented by | CCWIS API, module `mobile` (`SourceCode/apps/api/src/modules/mobile/`), running the commands through the owning modules' services (section 14); for the app's automated tests, the stand-in in `MobileApp/test/stand-in-ccwis/` |
| Companion documents | [Project Documentation](PROJECT_DOCUMENTATION.md); [Requirements Traceability](REQUIREMENTS_TRACEABILITY.md) |

## 1. What is fixed and what is proposed

| Item | Source |
| --- | --- |
| Endpoints and their purposes, the command envelope, the command types, how the server runs one command, the result kinds, ordering and retry rules | **Specification**, technical documentation §6.1–§6.5 and §12.1 |
| Error body, HTTP status per category, If-Match, `x-correlation-id`, record shapes (cases, people, contact notes, code values), contact-note request bodies | **Existing CCWIS code**, cited per item |
| JSON field names of the mobile endpoints' requests and responses | **Proposed** in this document |

## 2. Conventions

- Base path: `/api/v1/mobile`. The CCWIS API's global prefix is `api/v1` (Code: `SourceCode/apps/api/src/bootstrap.ts:10`).
- Every request carries `Authorization: Bearer <access token>` and needs permission `mobile.app.use` (Spec, tech §6.1; server change C2).
- Every request carries `x-correlation-id` with a new UUID. CCWIS keeps a caller's id when it matches `^[A-Za-z0-9-]{8,64}$` and echoes it (Code: `apps/api/src/common/correlation-id.middleware.ts:6, 15`).
- Every request carries `x-device-id` with the device id the app registered (Proposed). The specification requires the device id in the audit entry of every synced change (Spec, tech §6.4; MOB-SEC-08). Without a UUID there, bootstrap, briefcase, changes, commands, the upload URL and the briefcase add and remove answer `422` (Code: `mobile.controller.ts`).
- A revoked or wiped device is refused with `403` and code `DEVICE_REVOKED` or `DEVICE_WIPE` on every call except ping, bootstrap and device registration, so it still learns its status at bootstrap (Spec, tech §12.1; Code: `devices.ts`). A device id never registered counts as active.
- Times are ISO 8601 strings with an offset.
- Record ids are UUIDs. Ids the device creates are UUIDv7, which CCWIS can accept because its own ids are UUIDv7 made in application code (Code: `db/src/ids.ts`; Spec, tech §2.1 B2).
- Request and response bodies are JSON.

### Error body (Code)

Every failed call answers with this body (`SourceCode/packages/contracts/src/errors.ts:67`):

```json
{ "code": "VALIDATION_FAILED", "message": "Fill in the required fields of the note.", "details": [{ "field": "endedAt", "code": "REQUIRED", "message": "Enter the end time." }], "correlationId": "…" }
```

| Category | HTTP status | Example codes |
| --- | --- | --- |
| validation | 422 | `VALIDATION_FAILED` |
| rule | 422 | `INVALID_TRANSITION` |
| unauthenticated | 401 | `UNAUTHENTICATED` |
| forbidden | 403 | `FORBIDDEN` |
| not-found | 404 | |
| conflict | 409 | `VERSION_CONFLICT` |
| internal | 500 | `INTERNAL` ("Something went wrong. Quote the reference to support.") |

Source: `errors.ts:57–65`; `apps/api/src/common/domain-error.filter.ts:42–45`.

## 3. Endpoints (Spec, tech §6.1)

| Method and path | Purpose |
| --- | --- |
| `GET /mobile/ping` | Reachability and server time |
| `GET /mobile/bootstrap` | Session, permissions, mobile.settings, minimum app version, reference-data versions, this device's wipe or revoke flag |
| `GET /mobile/briefcase` | Snapshot of eligible cases with record versions |
| `POST /mobile/changes` | Device sends the versions it holds; server returns newer records, records to remove and changed reference data |
| `POST /mobile/commands` | Up to 25 commands; one result per command |
| `POST /mobile/files/:documentId/upload-url` | A fresh upload URL for an upload that has not completed |
| `POST /mobile/devices` | Register or update this device: platform, OS and app versions, MDM id, push token |
| `GET /mobile/admin/devices`, `POST /mobile/admin/devices/:id/revoke`, `.../wipe` | Administration in the CCWIS web app; not called by the mobile app |

Proposed additions, needed by MOB-BRF-02 ("Let the worker add or remove a case the server lets them read"), which §6.1 does not cover:

| Method and path | Purpose |
| --- | --- |
| `POST /mobile/briefcase/cases/:kind/:id` | Add a case the worker may read to their briefcase |
| `DELETE /mobile/briefcase/cases/:kind/:id` | Remove a case from the briefcase (the device removes it after its unsynced work is sent) |

For the supervisor's view of worker safety (C14; TA676), read by CCWIS, not called by the mobile app (section 14.4):

| Method and path | Purpose |
| --- | --- |
| `GET /mobile/safety` | The open visits the user supervises, with the last position of a visit shared with consent, and the emergencies of the last day that alerted them |
| `GET /mobile/safety/visits/:id`, `GET /mobile/safety/emergencies/:id` | One visit or emergency with its positions, for its worker and the supervisor it alerts |

## 4. Ping

`GET /mobile/ping` → `200`

```json
{ "serverTime": "2026-12-01T15:42:11.200-06:00" }
```

The device records its offset from `serverTime`. Probe timeout: 5 s (Spec, tech §3.2).

## 5. Bootstrap

`GET /mobile/bootstrap` → `200`

```json
{
  "session": {
    "userId": "…", "displayName": "…", "agencyName": "…",
    "roles": ["…"],
    "permissions": { "mobile.app.use": "use", "investigation.case.use": "use" },
    "timeZone": "America/Chicago"
  },
  "settings": {
    "offlineWindowHours": 72,
    "historyDays": 90,
    "maxFilesBytes": 2147483648,
    "uploadMaxBytes": 26214400,
    "caseWarnCount": 100,
    "inactivityLockSeconds": 300,
    "backgroundLockSeconds": 60,
    "foregroundSyncSeconds": 120,
    "probeTimeoutSeconds": 5,
    "backoffMinSeconds": 5,
    "backoffMaxSeconds": 900,
    "clockWarnSeconds": 120,
    "batchMaxCommands": 25,
    "batchMaxBytes": 1048576,
    "requestTimeoutSeconds": 30,
    "lowBandwidthKbps": 64
  },
  "minimumAppVersion": "1.0.0",
  "referenceData": [{ "key": "contact-type", "version": 3 }],
  "device": { "status": "active" }
}
```

- `session` takes the fields of CCWIS's existing session view (Code: `apps/api/src/modules/platform/internal/session.controller.ts:18–38`).
- `settings` is the decision table `mobile.settings`, with these defaults:
  - **From the specification:** the offline window, history depth, file and case limits (tech §5.3), and the probe, backoff, foreground interval and clock warning (tech §3.2). Batch limits and request timeout come from tech §6.5.
  - **Placeholders:** the two lock times and `lowBandwidthKbps` are not set by the specification. The agency decides them (MOB-AUTH-03).
  - **`uploadMaxBytes`** (C7, "a size limit the agency sets"): the largest single file the app may attach, 25 MiB unless the agency sets another. The device checks it before storing a file and caps video recording at it; `file.attach` refuses a larger file with `TOO_LARGE`.
- `device.status` is `active`, `revoked` or `wipe`. On `wipe` the app crypto-erases at once; on `revoked` it locks and stops syncing (Spec, tech §12.1).
- If the app's version is below `minimumAppVersion`, the app stops sending, keeps its queue and asks for an update (Spec, tech §12.1).

## 6. Briefcase

`GET /mobile/briefcase` → `200`

```json
{
  "asOf": "2026-12-01T15:42:11Z",
  "cases": [
    {
      "kind": "cps",
      "id": "…", "version": 4,
      "caseNumber": "…", "caseLabel": "…", "status": "open", "statusLabel": "…",
      "pathway": "…",
      "worker": { "id": "…", "name": "…" }, "supervisor": { "id": "…", "name": "…" },
      "startedAt": "…",
      "nextDue": { "label": "…", "dueAt": "…" },
      "people": [{ "personId": "…", "roles": ["…"], "person": { "id": "…", "personNumber": "…", "givenName": "…", "familyName": "…", "birthDate": "2016-04-02", "sex": null, "county": null } }],
      "contacts": [ { "…": "ContactNote" } ],
      "contactSettings": { "required": ["purposes", "type"], "autosaveSeconds": 30, "pageSize": 10 },
      "contactPurposes": ["case-management", "safety-check"],
      "timers": [{ "key": "face-to-face", "label": "…", "dueAt": "…", "overdue": false }],
      "intakeSummary": null,
      "relatedReports": [],
      "warnings": [],
      "expiresAt": "2026-12-04T15:42:11Z"
    }
  ],
  "approvals": [],
  "notifications": []
}
```

Values shown as "…" are placeholders. Record shapes reuse CCWIS's existing views, so one case record means the same thing to the web and the app:

| Field | Existing shape | Code |
| --- | --- | --- |
| CPS case fields | `CaseView` | `SourceCode/apps/web/src/app/core/api/cps-types.ts:234` |
| Service case fields | `ServiceCaseView` (with `members` in place of `people`, and `visits`) | `casework-types.ts:96`, `casework-types.ts:379` |
| `people[].person` | `PersonSummary` | `common-types.ts:9` |
| `contacts[]` | `ContactNote` | `apps/web/src/app/shared/contact-notes/contact-note.ts:26` |
| `contactSettings` | `ContactNoteSettings` | `contact-note.ts:56` |
| `timers[]` | `TimerView` plus `overdue` | `common-types.ts:21`; `cps-types.ts` |
| `approvals[]` | `ApprovalRow` | `queue-types.ts` |

Eligibility is decided by the server (Spec, tech §5.1):

- A CPS case is included when the user is its worker, it is open and not restricted.
- A service case is included when the user is its family worker, it is open and not sealed.
- Sealed members are never included.

CCWIS's existing caseload lists are not the same thing. They also return cases the user supervises, in any status (Code: `investigation.views.ts:94`, `casework.views.ts:80`), so the briefcase applies its own rules.

Contact notes are limited to the history window (`historyDays`).

## 7. Changes

`POST /mobile/changes`

```json
{
  "held": {
    "cases": [{ "kind": "cps", "id": "…", "version": 4 }],
    "contacts": [{ "id": "…", "version": 2 }],
    "referenceData": [{ "key": "contact-type", "version": 3 }]
  }
}
```

→ `200`

```json
{
  "cases": [ { "…": "briefcase case, as in section 6" } ],
  "removedCases": [{ "kind": "service", "id": "…", "reason": "reassigned" }],
  "contacts": [ { "caseKind": "cps", "caseId": "…", "…": "ContactNote" } ],
  "removedContacts": ["…"],
  "referenceData": [{ "key": "contact-type", "version": 4, "values": [{ "key": "face-to-face", "label": "Face-to-face" }] }]
}
```

The server returns records with a higher version, ids to remove and reference tables whose version changed. This catches removals that a timestamp cursor would miss (Spec, tech §6.7). Code values have CCWIS's `CodeValue` shape `{key, label}` (Code: `cps-types.ts:403`).

## 8. Commands

`POST /mobile/commands`

```json
{ "commands": [ { "…": "CommandEnvelope" } ] }
```

At most 25 commands or 1 MB per request (Spec, tech §6.5).

### 8.1 Command envelope (Spec, tech §6.2)

```json
{
  "commandId": "01936f5e-8a2b-7c3d-9e4f-0a1b2c3d4e5f",
  "type": "contact.record",
  "deviceSeq": 42,
  "caseRef": { "kind": "cps", "id": "<case uuid>" },
  "recordId": "01936f5e-7d10-7aa0-b1c2-d3e4f5a6b7c8",
  "dependsOn": [],
  "baseVersion": null,
  "capturedAt": "2026-12-01T15:42:10-06:00",
  "deviceClockOffsetMs": -1200,
  "payload": { "type": "home-visit", "occurredAt": "2026-12-01T14:05:00-06:00", "participantPersonIds": ["<person uuid>"], "narrative": "..." }
}
```

`payload` is exactly the existing request body for that action, so validation stays in one place (Spec, tech §6.2).

### 8.2 Command types (Spec, tech §6.3)

| Type | Payload | Runs in CCWIS |
| --- | --- | --- |
| `contact.record` | Contact-note body of the case type ([Project Documentation](PROJECT_DOCUMENTATION.md) §9) | Contact record service, with `recordId` as the row id (C4) |
| `contact.update` | Contact-note body; `baseVersion` = the version the device had | The note's PUT with If-Match = `baseVersion` |
| `contact.revise` | `{ "narrative": "…" }` | Revise: a correction inside the edit window, an addendum after it |
| `assessment.save`, `assessment.submit` | Existing assessment bodies | Assessment create, update and submit (C16) |
| `esign.sign` | Existing `SignInput` (typed name, drawn image, identity check, attestation) | `POST /esign/envelopes/:id/signers/:signerId/sign` |
| `body-diagram.save` | Diagram and markers (technical documentation §11.2) | Body-diagram service (C8) |
| `file.attach` | `{ "subjectType", "subjectId", "category", "title", "fileName", "contentType", "sizeBytes", "sha256" }` | Document upload request; the result carries the upload URL |
| `file.complete` | `{ "documentId" }` | `POST /documents/:id/complete`; "already complete" with the same SHA-256 counts as success |
| `file.annotate` | `{ "documentId", "shapes", "label", "comment" }` | Photo annotation (C20) |
| `record.viewed`, `ui.event` | `{ "entityType", "entityId", "event", "at" }` | Audit (C11) |
| `safety.check-in`, `safety.check-out`, `location.track` | Check-in with expected end; check-out; points `{ "time", "latitude", "longitude", "accuracy" }` | Safety service (C14) |
| `inspection.save` | To be designed | Licensing (C18) |

#### Safety payloads (MOB-SAFE-01..03, server change C14; Code: `safety.ts`)

Safety commands carry `caseRef: null` in the envelope, so a paused or busy case queue never holds them back (tech §6.5 sends safety events first); the case is named in the payload. `recordId` is the visit's check-in id (a UUIDv7 made on the device), or the emergency's id.

```json
{ "type": "safety.check-in", "recordId": "<check id>", "caseRef": null,
  "payload": { "caseKind": "cps", "caseId": "<case uuid>", "checkedInAt": "2026-12-03T09:00:00-06:00", "expectedEndAt": "2026-12-03T10:00:00-06:00", "locationConsent": true } }

{ "type": "safety.check-out", "recordId": "<check id>", "caseRef": null, "dependsOn": ["<check-in command id>"],
  "payload": { "checkedOutAt": "2026-12-03T09:52:00-06:00" } }

{ "type": "location.track", "recordId": "<check id>", "caseRef": null, "dependsOn": ["<check-in command id>"],
  "payload": { "reason": "tracking", "activityId": "<check id>", "points": [{ "time": "2026-12-03T09:05:00-06:00", "latitude": 39.7817, "longitude": -89.6501, "accuracy": 12.3 }] } }

{ "type": "location.track", "recordId": "<emergency id>", "caseRef": null, "dependsOn": [],
  "payload": { "reason": "emergency", "emergencyId": "<emergency id>", "activityId": "<check id or null>", "called": "911", "points": [] } }
```

- CCWIS alerts the case's supervisor when `expectedEndAt` passes with no check-out: at once when a check-in arrives already overdue (the device's first connection), otherwise by a sweep every `MOBILE_SAFETY_SWEEP_SECONDS` (60 by default) in each API instance. Each visit is alerted once. The supervisor is the case's supervisor when the check-in arrived, or else its supervisor now; the worker's access to the case is not checked, so a visit is never refused for it.
- `reason: "emergency"` alerts the supervisor once per `emergencyId`; later commands for the same emergency add positions. `called` is `"911"`, `"supervisor"` or null. `points` may be empty when the device has no position. The supervisor is the one of the visit in `activityId` once its check-in has reached CCWIS, otherwise the supervisor of most of the worker's open cases (CCWIS keeps a supervisor per case, not per worker).
- `reason: "tracking"` is accepted only for a check-in with `locationConsent: true`, and only for points between check-in and check-out (MOB-SEC-11). Otherwise 422 with detail code `NO_CONSENT`.
- The alerts are CCWIS notifications with types `safety-overdue` and `safety-emergency` (product defaults in `notification-type`, `notify.templates` and `notify.type-settings`): urgent, mandatory in the inbox (the user cannot turn them off) and sent by e-mail at once, which waits for the user's quiet hours where the agency allows them. Push waits for C10. The text names the worker and the time, never a position.

Approval decisions are not commands. Approve or return is an online call to the existing `POST /api/v1/work/approvals/:id/decide` with `If-Match` and body `{ "decision": "approve" | "return", "note"?: "…" }` (Code: `apps/api/src/modules/workflow/internal/work.controller.ts:14–15, 141`).

### 8.3 Results (Spec, tech §6.4 and §12.1)

→ `200`, with one result per command, in order:

```json
{
  "results": [
    { "commandId": "…", "result": "applied", "record": { "id": "…", "version": 0, "contactNumber": "…" } },
    { "commandId": "…", "result": "rejected", "error": { "code": "VALIDATION_FAILED", "message": "…", "details": [], "correlationId": "…" } }
  ]
}
```

| `result` | Meaning | Device behaviour |
| --- | --- | --- |
| `applied` | Committed; `record` carries id, version and, for notes, the contact number | Mark sent; show the CCWIS id |
| `duplicate` | Same command id and payload seen before; `record` as first applied | Same as applied |
| `dependency-pending` | A command in `dependsOn` is not applied yet | Resend after it |
| `conflict` | 409, version changed in CCWIS | Conflict flow (Project Documentation §8) |
| `rejected` | 422 with field details | Needs attention, at the field named |
| `forbidden` | 403 | Needs attention; no automatic retry |
| `not-found` | 404 | Needs attention; no automatic retry |
| `retry` | Server error | Retry with backoff |

- On a refusal caused by lost access (case reassigned, closed, sealed or restricted), `reason` is `"access-lost"`. The device keeps the item and the server copies it to its exception queue (Spec, tech §7).
- On a command id seen before with a different payload, the server answers `IDEMPOTENCY_MISMATCH`. The device stops that case's queue and keeps both copies (Spec, tech §12.1).
- A batch is not one transaction: each command commits on its own (Spec, tech §6.4).

## 9. Files

- `file.attach` returns `{ "documentId": "…", "uploadUrl": "…", "expiresInSeconds": 300 }`. This matches CCWIS's existing upload request, which returns `{ document, uploadUrl, expiresInSeconds }` with a 300-second URL (Code: `apps/api/src/modules/documents/internal/documents.controller.ts:35, 208`).
- The device sends `PUT <uploadUrl>` with the declared content type and exact size.
- `POST /mobile/files/:documentId/upload-url` → `{ "uploadUrl": "…", "expiresInSeconds": 300 }`, for an upload that has not completed (Spec, tech §6.1).
- Accepted types: PDF, JPEG, PNG and DOCX, and from the app also MP4 and MOV video and M4A audio (`video/mp4`, `video/quicktime`, `audio/mp4`; `FIELD_MEDIA_TYPES`, C7), up to the agency's `uploadMaxBytes` (§5; Code: `documents.api.ts`, `mobile/internal/file-commands.ts`).
- **Upload in parts** (C7; MOB-ATT-06; Spec, tech §6.6 step 4, "Large files … upload in parts through S3 multipart presigning and resume from the last confirmed part"). A file of 8 MiB or more goes in parts (the device's `MULTIPART_FROM_BYTES`):
  - `POST /mobile/files/:documentId/multipart` → `{ "partBytes": 5242880, "partCount": 3, "uploaded": [1, 2] }`: starts the upload in parts once and names the parts CCWIS already holds, so a broken upload resumes from the last confirmed part. Each part but the last is `partBytes` long.
  - `POST /mobile/files/:documentId/multipart/urls` with `{ "partNumbers": [3] }` (1 to 20) → `{ "urls": [{ "partNumber": 3, "url": "…" }], "expiresInSeconds": 300 }`; the device sends `PUT <url>` with that part's bytes.
  - `file.complete` joins the parts, then checks the size and the SHA-256 as for any upload; a missing part is refused with `PARTS_MISSING`, and the device sends it on its next try.
  - The same rules as `upload-url`: the upload permission, the uploader only, an upload not completed (`422` after completion).
- The device uses its attachment id as the `file.attach` `recordId`, and CCWIS uses it as the document id (C7, idempotent uploads). `file.complete` and `file.annotate` name that id as `documentId` (Proposed).
- `file.attach` may carry `indexFields`, the category's index field values that CCWIS's upload request already accepts (Code: `documents.controller.ts:33`; checked by `index-fields.ts`, which refuses unknown fields).
- `file.annotate` `shapes` (Code, C20: `documents/internal/document-annotations.ts` checks the same schema): marks in fractions of the photo's width and height (`x` and `rx` of its width, `y` and `ry` of its height), each `{ "kind": "path", "points": [[x, y], …] }`, `{ "kind": "arrow", "from": [x, y], "to": [x, y] }` or `{ "kind": "ellipse", "center": [x, y], "rx", "ry" }`, with `colour` and `width` (the line width, a fraction of the photo's width). `label` up to 200 characters and `comment` up to 2,000, or null. The device's schema is `MobileApp/src/features/media/annotations.ts`.

## 10. Devices

`POST /mobile/devices`

```json
{ "deviceId": "<uuid made on first launch>", "platform": "android", "osVersion": "…", "appVersion": "1.0.0", "model": "…", "mdmId": null, "pushToken": null, "pendingCount": 0 }
```

→ `200` `{ "deviceId": "…", "status": "active" }`

- `pendingCount` is the number of items still waiting on the device to reach CCWIS (queued, sending or in Needs attention, and files still uploading), which supervisors see on the device list (C12; Spec, tech §12.2).
- The app registers at first use; when that fails (offline right after sign-in) it tries again at each unlock until CCWIS has it, since CCWIS can revoke or wipe only a device it knows (MOB-SEC-03). A new push token registers again. After each sync cycle that reached CCWIS, a registered device registers again only when its pending count changed since the one CCWIS last received; otherwise nothing is sent, since CCWIS audits each registration (Code: `MobileApp/src/runtime/session.ts` `registerDevice`, `registerIfNeeded`, `reportPending`).

The push token is the native APNs or FCM token (Docs: `expo-notifications` `getDevicePushTokenAsync`). No case data is ever sent in a push (MOB-SEC-05).

### Push (Proposed; server change C10)

- CCWIS sends pushes to the native token through APNs and FCM. The text is only "New item" (decision D15 as the specification recommends) and the data is empty, so a push only wakes the app; opening it syncs and the item shows after unlock (MOB-NOTE-02, -03).
- Android channel id `ccwis-alerts` (high importance, content hidden on a locked screen). Emergency reports use high priority (BA1072).
- A device whose status is not `active` gets no push.

## 11. Sign-in (Spec, tech §8.1)

- OIDC Authorization Code with PKCE (S256), public client `ccwis-mobile`, no secret, redirect through the app's registered scheme or claimed HTTPS link (server change C9).
- Tokens carry the audience `ccwis-api` (Code: `apps/api/src/infrastructure/app-config.ts:18`).
- The development realm's existing public clients use the redirects `http://localhost:4200/*` (`ccwis-web`) and `http://localhost:4300/*` (`ccwis-portal`), each with a `ccwis-api` audience mapper (Code: `infra/docker/keycloak/realm-ccwis.json`). `ccwis-mobile` has the same mapper and the redirect `ccwisfield://auth/callback` (`tools/gen-keycloak-realm.mjs`; `tools/seed-dev.mjs` adds it to a realm imported before it existed).
- How long queued work can sync without a new sign-in is Decision D3 (Spec, tech §8.2).

## 12. Stand-in CCWIS for the app's tests

`MobileApp/test/stand-in-ccwis/` follows sections 4–11 so the app's automated tests run without a server. It is not part of the app and the app is never run against it:

- Synthetic users, cases and people only.
- The real CCWIS code-table values from `SourceCode/packages/model/src/defaults/contacts.ts` and `cps-ir.code-tables.ts`.
- The contact-note validation of the CCWIS code: required fields, `IN_FUTURE` with the CPS 5-minute allowance, `BEFORE_START`, members, lengths.
- A small OIDC provider (discovery, authorize and token endpoints with PKCE), so the app's sign-in code is the same as against Keycloak.
- The end-to-end tests start it as a process with a data file of their own; the other tests run it in process.
- Test switches simulate no network, a lost response, a version conflict, a refused note and loss of access.
- For the device tests, a flow asks for the phone's light or dark appearance with the `appearance` switch; `MobileApp/maestro/ci/follow-appearance.sh` sets it on the emulator or simulator and reports it as `appearanceApplied`. `GET /__stand-in/switches?appearanceApplied=dark&waitMs=8000` answers once the named switch has that value, or after `waitMs` (at most 10 s). The app never reads these switches.
- A device test can wait for what the app sends in the background without reading the phone's screen meanwhile: `GET /__stand-in/audit?action=mobile.file.complete&since=<ISO time>&waitMs=8000` answers once the audit has that action at or after `since`, or after `waitMs` (at most 10 s).

## 13. Existing CCWIS endpoints used online

Two features call CCWIS endpoints that already exist, outside the mobile API above. They need a connection and the worker's usual permissions; nothing is queued for them. The stand-in for the app's tests implements both with synthetic files (`MobileApp/test/stand-in-ccwis/src/features/media-documents.ts`).

| Endpoint | Used for | Behaviour the app relies on |
| --- | --- | --- |
| `GET /documents?subjectType=&subjectId=` | The case's Documents screen (MOB-BRF-03) | Needs `documents.document.read` and read access to the record; lists the newest 200 documents, only in the categories the worker may read, leaving out uploads that never arrived (Code: `documents.controller.ts:100–135`). The case is `investigation.case` (CPS) or `casework.service-case` (service). The list carries no file size, so the app checks the size as the file downloads. |
| `GET /documents/:id/download` | Keeping a document on the device; person photos (MOB-SUM-02) | Returns `{ url, expiresInSeconds: 300 }`, a signed link the app fetches once, straight into the vault. 409 while the virus scan is not clean ("This document is still being checked for viruses. Try again shortly."), 403 without the category permission, 404 when the document is gone. CCWIS audits each download as `document.downloaded` (Code: `documents.controller.ts:212–230`). |

- A kept document is checked against the SHA-256 in the list, counts against `maxFilesBytes` (§5), and is deleted when its case leaves the device (MOB-BRF-05). Opening it offline is logged as `record.viewed` with entity type `documents.document` (§8).
- A person's `photoDocumentId` comes in the briefcase only for a worker with `documents.category-person-photo.access`, so the app asks for the photo only where the category is permitted; a 403 or 404 shows "photo on file" and is asked about again after a day.

## 14. Implementation in CCWIS

The mobile module (`SourceCode/apps/api/src/modules/mobile/`) implements sections 3–11. Cases, notes, assessments, signatures and documents stay with their modules, which expose the field work through their public contracts (`INVESTIGATION_FIELD`, `CASEWORK_FIELD`, `ESIGN_FIELD`, `FIELD_DOCUMENTS`, `APPROVAL_INBOX`, `INBOX_READER`). The module keeps its own records (devices, the ledger, exceptions, briefcase choices, worker safety) and the child body diagrams, which only the app records and which the case modules check. Its tests are `SourceCode/apps/api/test/mobile.int.spec.ts`, `mobile-access.int.spec.ts`, `mobile-forms.int.spec.ts`, `mobile-safety.int.spec.ts`, `mobile-body-diagram.int.spec.ts`, `mobile-people.int.spec.ts` and `mobile-exceptions.int.spec.ts` (real PostgreSQL with row-level security).

### 14.1 Briefcase and changes (Code)

- **Eligible cases** (Spec, tech §5.1): the open CPS cases whose worker is the user and the open service cases whose family worker is the user, plus cases the user added and may still read, minus cases the user removed. A restricted or sealed case never goes offline. These are the same rules as the case work rules (`InvestigationService.work`, `assertFamilyWorker`).
- **The case** is the case page's own view (`InvestigationViews.view`, `CaseworkViews.view`, and for a service case the Contacts tab's notes, monthly visits and settings), read without a record-view entry. Each case sent is audited as `mobile.case-downloaded` with the device.
- **`version` of a case and of a code table** is a number made from its content (48 bits of the SHA-256 of the record as sent, without `expiresAt`). A case changes in more places than its own row (its notes and their addenda, timers, people and their alerts), and the device only stores the number and sends it back, so `POST /mobile/changes` returns every case whose content differs from what the device holds (Design). A note's `version` is the note's own row version, as `contact.update` needs it for `baseVersion`.
- **Removal reasons** in `removedCases`: `deleted`, `closed`, `restricted`, `sealed`, `reassigned` and `removed-by-worker`.
- **Fields CCWIS has no value for** are sent empty rather than made up: `relatedReports[].caseNumber` is null and `people` is empty; `intakeSummary.responseLabel` is null; a service case's `intakeSummary.allegations` is empty and its `pathway` null. A person CCWIS flags as a danger to the worker (`PersonDirectory.dangerToWorker`) comes as a warning with kind `safety` and label "Danger to worker".
- **People** (MOB-BRF-03, MOB-SUM-02, MOB-SUM-04): each person carries what the case's person cards show online (`CasePersonCardsService`, `CaseworkPersonCardsService`), under their rules: the current address as one `addresses` entry (`line`; `city`, `state` and `postalCode` null; `confidential` as the card marks it; `current` true), the phone numbers (`phones`, each `{ "number", "kind" }`; e-mail addresses are not sent) and `photoDocumentId`. A user who holds `person.sensitive.read` also gets the person's current allergies, medications and conditions as alerts with kind `health` (`PERSON_HEALTH.currentOf`). Each send of a case that carries them is audited as `person.sensitive-viewed` with purpose `mobile-briefcase`; a sync that sends nothing new adds no entry.
- **Where an address is** (C19; MOB-GEO-02, MOB-GEO-03): each address carries `latitude` and `longitude`, or null. CCWIS looks the current address up with the address provider its address lookup already uses (Geoapify forward geocoding, US, the best match at house or street level; `platform/internal/address-geocoder.ts`), only when the API setting `ADDRESS_GEOCODING` is on, since sending the agency's stored addresses to the provider is the agency's decision. A confidential address is never sent and never has a location. The lookup runs after the answer, in the background (`person-coordinates.ts`), so a case gets its locations with a later sync; coordinates apply while the address reads as it did when looked up, and a changed address is looked up again. The provider's requests share the address lookup's daily allowance (`ADDRESS_LOOKUP_DAILY_LIMIT`).
- **`POST /mobile/map`** (C19, MOB-GEO-03) with `{ "width", "height", "pins": [{ "latitude", "longitude", "label" }] }` (200 to 1,280 points, 1 to 50 pins, labels of 1 to 3 letters or digits) → `{ "available": true, "contentType": "image/png", "base64": "…", "attribution": "Powered by Geoapify · © OpenStreetMap contributors" }`: a map fitted to the pins, drawn by the provider's Static Maps API so its key stays in CCWIS. `{ "available": false }` when geocoding is off or the provider cannot answer; the app then shows the list only. The pins are the homes the device already holds; nothing is stored.
- **Assessments** (C16): each case carries `assessmentTemplates`, its assessment catalogue as the case page lists it (`template`, `form`, `perChild`, `noApproval`, `legacy`, `offered`, `dueDays`), and `assessments`, the case's assessments that are not deleted, newest first, with their answers, `status`, `result`, `version`, the template's label and the form key and version the answers were given on (`formVersion` is 0 when the stored answers cannot be read; then `answers` is null).
- **`forms`** holds the definition of every form the case catalogues list and every form an assessment was given on, at its effective version (`DefinitionReader.form`). `referenceData` adds every code table those forms use (`codeTables`, `@ccwis/engine-forms`) and the template tables `assessment-type` and `inhome-assessment-type`. `POST /mobile/changes` returns a form only when its version differs from the one in `held.forms`. With the product defaults, a caseworker's first briefcase carries 16 form definitions, about 266 KB (measured in `mobile-forms.int.spec.ts`).
- **Envelopes** (service cases; MOB-SIG-01, MOB-SIG-02): `envelopes` has one row per signer, in signing order, of the case's envelopes out for signature or signed, with the document id, its SHA-256 and the agency's accepted methods (`esign.settings` `methods`). Only the family worker who may capture signatures (`esign.envelope.use`, case not sealed) gets them; for anyone else the list is empty. A draft, executed or voided envelope is not sent.
- **Approvals** come from the approval inbox (`GET /work/approvals`) for a user who holds `workflow.approval.decide`; **notifications** are the newest 100 of the user's inbox. A scheduled hearing whose details are saved, or that is continued or cancelled, notifies the case's family worker (`hearing-changed`, C15; event `court.Hearing.Changed`) and reaches the app through this list; a push to the phone waits for C10.

### 14.2 Commands (Code)

| Type | Runs in CCWIS |
| --- | --- |
| `contact.record` | The case type's contact service (`InvestigationContactsService.record`, `ContactService.record`) with `recordId` as the note's id; a resent `recordId` is refused |
| `contact.update` | The note's update with `baseVersion` as the expected version (`409 VERSION_CONFLICT` when it changed) |
| `contact.revise` | `InvestigationContactsService.edit`, `ContactService.revise`; `record.version` is the note's version afterwards |
| `assessment.save` | `recordId` is the assessment's id. With `baseVersion` null, the case type's create (`CpsAssessmentsService.submit`, `CaseAssessmentsService.submit`) with the existing create body, keeping the device's id; an id already used is refused. Otherwise the change of a draft or returned assessment (`revise`) at `baseVersion` (`409 VERSION_CONFLICT` when it changed). `record` carries `version`, `status` and `result` |
| `assessment.submit` | The send of a draft or returned assessment (`send`) with the existing send body: to the supervisor's approval queue, or completed when the template needs no approval. `record` carries `version`, `status` and `result` |
| `body-diagram.save` | `recordId` is the diagram's id (tech §11.5). Needs `documents.category-injury-media.access`; the case module applies the case's work rule and checks that the note is on the case (not an addendum) and the child one of its people; region and injury types must be current `injury-area` and `injury-characteristic` values (`UNKNOWN_CODE`, field `markers[i].region` or `.types`); either markers or `noVisibleInjuries`, not both (`REQUIRED`, `CONFLICTING`). A correction names `previousId`, of the same note and child; a diagram is corrected once (`409 VERSION_CONFLICT`, `STALE_VERSION`), and the earlier one is kept. The audit entry counts the markers and never holds what was seen |
| `safety.check-in`, `safety.check-out`, `location.track` | Section 8.2, safety payloads |
| `esign.sign` | `recordId` is the signer (the `esign.signature` row) of an envelope of the service case in `caseRef`; the payload is the existing `SignBody`. `EsignService.sign` runs its own checks: signing order, in-person delivery, the agency's methods, the identity check, the attestation, the typed name and the document's SHA-256. `record` carries `envelopeId` and `envelopeStatus` (`signed` after the last signature, when the envelope goes to the case supervisor to execute) |
| `file.attach` | The documents upload request with `recordId` as the document id; `record` carries `uploadUrl` and `expiresInSeconds`, which a duplicate answer leaves out (the app asks for a fresh URL) |
| `file.complete` | The documents completion, checked against the SHA-256 declared in `file.attach`: another file is refused with `HASH_MISMATCH` before anything is recorded, and a completion of a file already completed with that hash is `applied` |
| `file.annotate` | C20: `recordId` is the annotation's id. The documents module checks the photo as any change to a document (its category at "use", its record readable), that its upload is completed and that it is an image (`NOT_UPLOADED`, `NOT_A_PHOTO`); marks that do not follow section 9 are refused. A new save of the same annotation replaces its marks, label and comment and raises its version; only the worker who made it changes it. The photo never changes. `record` carries `version` and `documentId` |
| `record.viewed` | The audit trail's record view (`<entityType>.viewed`, following `audit.settings`), with the time on the device |
| `ui.event` | An audit entry `mobile.ui.<event>`, with the time on the device |

- `inspection.save` is `rejected` with code `UNSUPPORTED_COMMAND` until its server change (C18) is done (PROJECT_DOCUMENTATION §15.2). The device keeps the item in Needs attention; nothing is lost.
- A command needs the permission its web endpoint needs, at "use": `investigation.case.use` or `casework.case.use` for the contact, assessment and body-diagram commands, `esign.envelope.use` for `esign.sign`, `documents.document.upload` for `file.attach`, `file.complete` and `file.annotate` (`command-permissions.ts`). Without it the answer is `forbidden` with code `FORBIDDEN` and no `reason`; it is not copied to the exception queue. `POST /mobile/files/:documentId/upload-url` needs `documents.document.upload` too.
- The ledger row is written in the transaction of the change, and every audit entry of the command carries the device id, the command id and `capturedAt` (Spec, tech §6.4). Only applied commands are kept, so a refused command can be corrected and sent again with the same id.
- `dependsOn` names commands that must be in the ledger first; otherwise `dependency-pending`.
- A refusal for lost access (`forbidden`, `reason: "access-lost"`) copies the command, encrypted with `MOBILE_EXCEPTION_KEY` (AES-256-GCM), to `mobile.sync_exception` (Spec, tech §7). Without the key the row records the refusal without the copy.
- A `conflict` on a record type (the command's prefix, such as `contact`) whose `mobile.conflict-rules` give `alert-admin` for any field also goes to `mobile.sync_exception`, with reason `conflict`, and each holder of `mobile.device.manage` gets a `sync-conflict` notification that names no case (C17, MOB-SYNC-05). Rules are matched as the device matches them: the field's own rule first, then the record type's `*` rule. CCWIS cannot tell which fields changed on both sides (only the device holds the copy it changed), so it alerts for the record; the device shows the fields. The same command sent again is not queued or announced twice.
- More than 25 commands (or `batchMaxCommands` when lower) answers `413`; the request body may be up to 1 MB on this route only (`applyRequestLimits`, `SourceCode/apps/api/src/bootstrap.ts`).
- Accepted file types are those of the documents module (PDF, JPEG, PNG, DOCX) and the video and audio the app records (`video/mp4`, `video/quicktime`, `audio/mp4`), up to `mobile.settings` `upload-max-bytes` (C7); another type is refused with `UNSUPPORTED_TYPE`, a larger file with `TOO_LARGE`. Uploads from the web keep the documents module's types and 25 MB.
- An upload in parts (§9) runs in the documents module (`document-multipart.ts`): the object store's multipart upload, its id kept on the document's version 1 until completion joins the parts (`documents.document_version.multipart_upload_id`, migration `0227_document_multipart.sql`).

### 14.3 Server data (PostgreSQL)

New schema `mobile` (migration `SourceCode/db/migrations/0223_mobile.sql`; Drizzle `db/src/schema/mobile.ts`). Every table has the standard columns, `agency_id` with the tenant policy, forced row-level security, no DELETE grant and the row audit, as every CCWIS table.

| Table | Columns besides the standard ones | Source |
| --- | --- | --- |
| `mobile.device` | `user_id`, `platform`, `os_version`, `app_version`, `model`, `mdm_id`, `push_token`, `status` (active, revoked, wipe), `status_changed_at`, `status_changed_by`, `pending_count`, `registered_at`, `last_contact_at` | Spec, tech Figure 13 |
| | `posture` (passcode set, rooted, attestation; MOB-SEC-04) | Design |
| `mobile.sync_command` | unique (`agency_id`, `user_id`, `command_id`); `device_id`, `type`, `payload_hash`, `result`, `record_id`, `captured_at` | Spec, tech Figure 13 |
| | `response` (the answer returned again for a duplicate) | Design |
| `mobile.sync_exception` | `user_id`, `device_id`, `command_id`, `command_type`, `case_id`, `reason` (`access-lost`, or `conflict` for C17), `item_encrypted`, `supervisor_action` (section 14.5), `resolved_at`, `resolved_by` | Spec, tech Figure 13 |
| | `case_kind` (CPS and service cases are different tables) | Design |
| `mobile.briefcase_case` | `user_id`, `case_kind`, `case_id`, `action` (added, removed) | Design (MOB-BRF-02, section 3) |
| `mobile.safety_check` (migration `0224_mobile_safety.sql`) | `user_id`, `device_id`, `case_kind`, `case_id`, `supervisor_id` (alerted), `checked_in_at`, `expected_end_at`, `checked_out_at`, `location_consent`, `overdue_alerted_at` | Design (C14; tech Figure 13 lists the device's own check-in table) |
| `mobile.safety_emergency` | `user_id`, `device_id`, `activity_id` (the visit's check-in id, no foreign key: the emergency may arrive first), `called`, `raised_at`, `supervisor_id`, `alerted_at` | Design (C14) |
| `mobile.safety_location` | `user_id`, `check_id` or `emergency_id`, `reason` (tracking, emergency), `recorded_at`, `latitude`, `longitude`, `accuracy_m`; the row audit masks the coordinates | Design (C14; MOB-SEC-11) |
| `mobile.body_diagram` (migration `0225_mobile_body_diagram.sql`) | `device_id`, `case_kind`, `case_id`, `contact_id`, `child_person_id`, `status`, `no_visible_injuries`, `previous_id` (one correction per diagram), `captured_at` | Spec, tech §11.2 |
| `mobile.body_marker` | `diagram_id`, `outline_id`, `outline_version`, `view`, `x`, `y`, `region`, `types`, `length_cm`, `width_cm`, `colour`, `pattern`, `count`, `description`, `child_statement`, `caregiver_explanation`, `observed_at`, `observed_by`, `photo_ids` | Spec, tech §11.2, §11.3 |

- A person merge moves a diagram's `child_person_id` to the surviving person, and an unmerge back (`mobile-person-merge.ts`, as every module registers its person columns).
- Tech §11.2 also lists a rendered document id on the diagram; it is not a column here, because the device attaches the PDF as a document after the diagram and names the diagram in its `body-diagram-id` index field.
- How long positions are kept and who may see them is decision D22; nothing is removed until then. Body diagrams follow the case, as tech §11.6 states.

Existing tables:

| Table | Change | Source |
| --- | --- | --- |
| `audit.audit_event` | New nullable `device_id`, `command_id`, `captured_at`. The tamper-evidence hash leaves these columns out while they are null, so rows sealed before the migration still verify (`audit-chain.ts`) | Spec, tech Figure 13 |
| `investigation.contact`, `casework.case_contact`, `documents.document`, `investigation.assessment`, `casework.case_assessment` | None: their ids already are UUIDs; the services now take the device's id. The web's create bodies cannot set it (their schemas drop an `id`) | Code |
| `esign.signature_envelope`, `esign.signature` | None: a signature from the device updates its existing signature row | Code |
| `person.person_address` | New nullable `latitude`, `longitude`, `geocoded_address` (the address text the coordinates were found for) and `geocoded_at` (migration `0228_address_coordinates.sql`) | Design (C19, MOB-GEO-02, MOB-GEO-03) |
| `documents.document_version` | New nullable `multipart_upload_id` (migration `0227_document_multipart.sql`): the object store's upload id while a file arrives in parts | Design (C7, MOB-ATT-06) |
| `documents.document_annotation` (new; migration `0226_document_annotation.sql`) | `document_id`, `shapes` (section 9), `label`, `comment`; the annotation's id is the device's. Forced row-level security, the row audit, no DELETE grant | Design (C20, MOB-ATT-07) |

Product defaults added with them: the notification types `safety-overdue`, `safety-emergency`, `sync-conflict` and `hearing-changed`, with the subscription that sends `hearing-changed` to the case's family worker (`notify.ts`), and the document category `injury-media` with its index fields (`esign.ts`, `documents.ts`).

`mobile.settings` and `mobile.conflict-rules` are decision tables in the product defaults (`SourceCode/packages/model/src/defaults/mobile.ts`), not tables: an agency changes them by configuration. Product release `2026.11-increment-289-mobile-field-app` brings them to existing tenants; the increment number is to be confirmed by the CCWIS team.

### 14.4 Worker safety: the supervisor's view (Code)

- `GET /mobile/safety`, `GET /mobile/safety/visits/:id` and `GET /mobile/safety/emergencies/:id` (`safety-views.ts`) need only a signed-in user; each visit or emergency is read by its worker and by the supervisor it alerts, and by nobody else (404). Until D22 decides the viewers, this follows the specification's recommendation (TA676: the supervisor sees the worker's location).
- Every read that returns positions is audited as `mobile.safety-location-viewed`.
- CCWIS's web screen for it is not built; the alerts link to the case.

### 14.5 The sync exception queue (Code)

- `GET /mobile/admin/exceptions` (`?state=open`, the default, or `resolved`, the newest 200), `GET /mobile/admin/exceptions/:id` and `POST /mobile/admin/exceptions/:id/resolve` (`exception-views.ts`; C12, MOB-SYNC-04) need only a signed-in user. A device administrator (`mobile.device.manage`) sees every item; a supervisor sees the items of the cases they supervise now; anyone else gets an empty list or `404`.
- Each item carries `reason`, `commandType`, `caseKind`, `caseId`, `recordType`, the worker (`userId`, `workerName`), `deviceId`, `queuedAt`, `readable`, `supervisorAction`, `resolvedAt` and `resolvedByName`.
- The queued copy is case content: only the case's supervisor gets it (`item`: `type`, `recordId`, `capturedAt`, `payload`, decrypted with `MOBILE_EXCEPTION_KEY`), and each read is audited as `mobile.exception-viewed`. A device administrator sees the facts only.
- `resolve` takes `{ "action": "reassigned" | "recorded" | "filed" | "reviewed", "note": "…" }`: the supervisor gave the case back to the worker, had the case's new worker record it, or filed it as a document (Spec, tech §7), or an administrator reviewed a conflict (C17). An item is resolved once (`422 INVALID_TRANSITION` after that); the entry is audited as `mobile.exception-resolved` with the note. The device is not told; it keeps the item until its worker deals with it.
- The CCWIS web app shows the queue under Workload, "Mobile sync exceptions" (`/app/work/sync-exceptions`, for `workflow.workload.read` or `mobile.device.manage`), and the devices under Administration, "Mobile devices" (`/app/admin/mobile-devices`, `mobile.device.manage`): each device's worker, model, app version, status, items waiting and last contact, with Revoke and Wipe after a confirmation (C12; `GET /mobile/admin/devices` names each device's worker in `workerName`).

### 14.6 Body diagrams in the CCWIS web app (Code)

- `GET /mobile/body-diagrams?caseKind=cps|service&caseId=…[&contactId=…]` (`body-diagram-views.ts`; MOB-BODY-12) lists a case's diagrams, newest first, each with its markers (outline id and version, view, position as fractions of the outline, region, types, size, colour, pattern, count, what was seen, the child's statement, the caregiver's explanation, when and by whom, photo ids), `previousId` and `replacedBy` for a correction. It needs the restricted category `injury-media` at "read" (otherwise `403`) and a readable case; who holds the category is D12. Each diagram returned is audited as `mobile.body-diagram-viewed`.
- The web app draws them read-only in a contact note's Notes dialog, on the CPS and the service case (`apps/web/src/app/shared/body-diagram/`), on the same outline and version each marker was placed on. The outlines are the app's own, written for the web by `MobileApp/scripts/export-web-outlines.ts` (`apps/web/src/app/shared/body-diagram/generated/body-outlines.ts`); the app's test `web-outlines.test.ts` fails while the two differ.
- MOB-BODY-09: on the CPS case's Maltreatment allegation tab, "Add the injuries from the body diagram" adds the regions and types of the allegation's child's current diagrams to the allegation's Area of Injuries and Injury Characteristics (the same code tables, `injury-area` and `injury-characteristic`); the worker reviews them and saves the allegation as usual. The app never changes an allegation.
