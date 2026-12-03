# Mobile API Contract

| | |
| --- | --- |
| Product | CCWIS Field Mobile App |
| Document | Mobile API Contract |
| Status | Draft for review. Field-level shapes are proposed by the mobile team and are to be agreed with the CCWIS server team |
| Basis | Technical documentation §6 (sync protocol), §8 (authentication), §12.1 (server answers); CCWIS code at commit `65fc2c5` |
| Implemented by | CCWIS API (server changes C1–C4, C9 and others, technical documentation §10); the fake server in `MobileApp/fake-server/` |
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
- Every request carries `x-device-id` with the device id the app registered (Proposed). The specification requires the device id in the audit entry of every synced change (Spec, tech §6.4; MOB-SEC-08).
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

#### Safety payloads (Proposed; MOB-SAFE-01..03, server change C14)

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

- CCWIS alerts the case's supervisor when `expectedEndAt` passes with no check-out, including at once when a check-in arrives already overdue (the device's first connection).
- `reason: "emergency"` alerts the supervisor once per `emergencyId`; later commands for the same emergency add positions. `called` is `"911"`, `"supervisor"` or null. `points` may be empty when the device has no position.
- `reason: "tracking"` is accepted only for a check-in with `locationConsent: true`, and only for points between check-in and check-out (MOB-SEC-11). Otherwise 422 with detail code `NO_CONSENT`.
- The alerts are in-app notifications with types `safety-overdue` and `safety-emergency` (new keys for CCWIS's `notification-type` table), pushed as in §10.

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
- Accepted types: PDF, JPEG, PNG and DOCX, up to 25 MB (Code: `documents.api.ts:94–101`). Video and audio wait for C7.
- The device uses its attachment id as the `file.attach` `recordId`, and CCWIS uses it as the document id (C7, idempotent uploads). `file.complete` and `file.annotate` name that id as `documentId` (Proposed).
- `file.attach` may carry `indexFields`, the category's index field values that CCWIS's upload request already accepts (Code: `documents.controller.ts:33`; checked by `index-fields.ts`, which refuses unknown fields).
- `file.annotate` `shapes` (Proposed, C20): marks in fractions of the photo's width and height (`x` and `rx` of its width, `y` and `ry` of its height), each `{ "kind": "path", "points": [[x, y], …] }`, `{ "kind": "arrow", "from": [x, y], "to": [x, y] }` or `{ "kind": "ellipse", "center": [x, y], "rx", "ry" }`, with `colour` and `width` (the line width, a fraction of the photo's width). `label` up to 200 characters and `comment` up to 2,000, or null. The device's schema is `MobileApp/src/features/media/annotations.ts`.

## 10. Devices

`POST /mobile/devices`

```json
{ "deviceId": "<uuid made on first launch>", "platform": "android", "osVersion": "…", "appVersion": "1.0.0", "model": "…", "mdmId": null, "pushToken": null }
```

→ `200` `{ "deviceId": "…", "status": "active" }`

The push token is the native APNs or FCM token (Docs: `expo-notifications` `getDevicePushTokenAsync`). No case data is ever sent in a push (MOB-SEC-05).

### Push (Proposed; server change C10)

- CCWIS sends pushes to the native token through APNs and FCM. The text is only "New item" (decision D15 as the specification recommends) and the data is empty, so a push only wakes the app; opening it syncs and the item shows after unlock (MOB-NOTE-02, -03).
- Android channel id `ccwis-alerts` (high importance, content hidden on a locked screen). Emergency reports use high priority (BA1072).
- A device whose status is not `active` gets no push.

## 11. Sign-in (Spec, tech §8.1)

- OIDC Authorization Code with PKCE (S256), public client `ccwis-mobile`, no secret, redirect through the app's registered scheme or claimed HTTPS link (server change C9).
- Tokens carry the audience `ccwis-api` (Code: `apps/api/src/infrastructure/app-config.ts:18`).
- The development realm's existing public clients use the redirects `http://localhost:4200/*` (`ccwis-web`) and `http://localhost:4300/*` (`ccwis-portal`), each with a `ccwis-api` audience mapper (Code: `infra/docker/keycloak/realm-ccwis.json`). `ccwis-mobile` needs the same mapper and the app's redirect.
- How long queued work can sync without a new sign-in is Decision D3 (Spec, tech §8.2).

## 12. Fake server

`MobileApp/fake-server/` implements sections 4–11 for development and tests:

- Synthetic users, cases and people only.
- The real CCWIS code-table values from `SourceCode/packages/model/src/defaults/contacts.ts` and `cps-ir.code-tables.ts`.
- The contact-note validation of the CCWIS code: required fields, `IN_FUTURE` with the CPS 5-minute allowance, `BEFORE_START`, members, lengths.
- A small OIDC provider (discovery, authorize and token endpoints with PKCE), so the app's sign-in code is the same as against Keycloak.
- Data is saved to a JSON file and survives restarts. `npm run fake-server:reset` starts it fresh.
- Test switches simulate no network, a lost response, a version conflict, a refused note and loss of access.

## 13. Existing CCWIS endpoints used online

Two features call CCWIS endpoints that already exist, outside the mobile API above. They need a connection and the worker's usual permissions; nothing is queued for them. The fake server implements both with synthetic files (`fake-server/src/features/media-documents.ts`).

| Endpoint | Used for | Behaviour the app relies on |
| --- | --- | --- |
| `GET /documents?subjectType=&subjectId=` | The case's Documents screen (MOB-BRF-03) | Needs `documents.document.read` and read access to the record; lists the newest 200 documents, only in the categories the worker may read, leaving out uploads that never arrived (Code: `documents.controller.ts:100–135`). The case is `investigation.case` (CPS) or `casework.service-case` (service). The list carries no file size, so the app checks the size as the file downloads. |
| `GET /documents/:id/download` | Keeping a document on the device; person photos (MOB-SUM-02) | Returns `{ url, expiresInSeconds: 300 }`, a signed link the app fetches once, straight into the vault. 409 while the virus scan is not clean ("This document is still being checked for viruses. Try again shortly."), 403 without the category permission, 404 when the document is gone. CCWIS audits each download as `document.downloaded` (Code: `documents.controller.ts:212–230`). |

- A kept document is checked against the SHA-256 in the list, counts against `maxFilesBytes` (§5), and is deleted when its case leaves the device (MOB-BRF-05). Opening it offline is logged as `record.viewed` with entity type `documents.document` (§8).
- A person's `photoDocumentId` comes in the briefcase only for a worker with `documents.category-person-photo.access`, so the app asks for the photo only where the category is permitted; a 403 or 404 shows "photo on file" and is asked about again after a day.
