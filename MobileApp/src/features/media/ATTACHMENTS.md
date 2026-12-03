# Media: the attachment API

Photos, video, audio, scans and files on the device, and their way into CCWIS documents
(MOB-ATT-01..08, MOB-VIS-08; technical documentation §6.6; API contract §8.2 and §9).
Other features (the body diagram's marker photos and PDF, MOB-BODY-06/07) use the same API.

## Life of a file

| State | Meaning | Next |
| --- | --- | --- |
| `captured` | Sealed in the vault with its SHA-256 and size. No command yet | `file.attach` is queued when CCWIS holds the owner |
| `attaching` | `file.attach` is queued (held in low-bandwidth mode for photos, video and audio) | CCWIS makes the document and returns a 300-second upload URL |
| `upload` | The document exists; the file step uploads the bytes | Success queues `file.complete`; failure retries with backoff and a fresh URL |
| `completing` | `file.complete` is queued | CCWIS hashes, checks size and scans |
| `complete` | CCWIS holds the file and its hash matches the capture hash | The annotation, if any, is queued |
| `attention` | Refused, not found, access lost, or a hash mismatch. The file stays on the device | The worker retries (`retryAttachment`) or, before CCWIS has a document, discards it |

The attachment id is every command's `recordId`, so the CCWIS document id is the attachment id
(server change C7, idempotent uploads).

## Owners

| Owner type | Filed on (subject) | `file.attach` queued |
| --- | --- | --- |
| `contact` | `investigation.contact` (CPS) or `casework.contact` (service case), the note's id | When CCWIS applies the note (`contact.record` or `contact.update` applied), in the same transaction, so the same sync sends it. At once for a note CCWIS already holds |
| `case` | `investigation.case` or `casework.service-case` | At once |
| `person` | `person.person` | At once |
| anything else (`body-marker`, `body-diagram`, ...) | Chosen by the owning feature | Only when that feature calls `queueAttach` |

Subject types are CCWIS's (`SourceCode/apps/api/src/modules/documents/documents.api.ts`, `DOCUMENT_SUBJECTS`).

## Functions (`@/features/media/api`)

```ts
// Media services need the vault as well as the service context.
type MediaContext = ServiceContext & { vault: Vault };

// Seal bytes into the vault and record the attachment (state 'captured', or 'attaching' when the
// owner is already in CCWIS). Throws MediaInputError with field problems before storing anything.
storeFile(ctx: MediaContext, {
  caseRef, owner: { type, id }, kind, category, title, fileName, contentType, bytes,
  preview?, facts?: { width, height, durationMs, pageCount, convertedFrom }, indexFields?,
}): Promise<{ attachmentId }>

// Queue file.attach inside the caller's transaction. Calling it again supersedes an unsent one;
// once one is sending or applied it throws ATTACHMENT_ALREADY_ATTACHED.
queueAttach(tx, ctx: { random, clock, timeZone }, {
  attachmentId, caseRef, subjectType, subjectId, category, title, indexFields?, dependsOn?, now,
}): Promise<commandId>

readFile(ctx, id) / readPreview(ctx, id)      // decrypted in memory only
listOwnerAttachments(db, owner, lowBandwidth) / listCaseAttachments(db, caseRef, lowBandwidth)
getAttachmentView(db, id, lowBandwidth)        // attachment, media facts, annotation, status for the worker
updateDetails(ctx, id, { title?, category? }) // before CCWIS has a document
retryAttachment(ctx, id)                       // a refused file, sent again as a new command
discardAttachment(ctx, id)                     // only before CCWIS has a document
sendNow(ctx, ids | 'all')                      // low-bandwidth mode, the worker's choice (MOB-ATT-08)
saveAnnotation(ctx, id, { shapes, label, comment }) / getAnnotation(db, id)   // MOB-ATT-07
unsentFileCount(db)                            // files not yet complete (sign-out rule, sync center)
documentCategories(db)                         // the agency's document-category table, or CCWIS's defaults
```

Capture from the device (`@/features/media/device/capture`, Expo modules): `savePhoto`,
`saveVideo`, `saveAudio`, `scanPaper`, `pickFile`. Each reads the platform's temporary file,
converts it if needed (HEIC to JPEG, size limit), seals it with `storeFile`, and deletes the temporary
file.

## Session binding

`FeatureModule.fileStep` and the sync handlers get no session, so the media module binds the unlocked
session itself (`bindMedia({ ...ctx, vault })`). Unbound, the file step does nothing and the note
handler skips queuing; the file step's sweep queues the files on the next sync after binding.

## Low-bandwidth mode (MOB-ATT-08)

`file.attach` for photos, video and audio is flagged as media, so the batch selector holds it; an
upload whose document already exists is held by the file step too. Scans and documents are not held.
`sendNow` releases chosen files, or all of them.

## What CCWIS does not support yet

| Need | Server change | Device behaviour today |
| --- | --- | --- |
| Video and audio types, a larger limit | C7 (Gap) | Captured and queued like any file; CCWIS's refusal keeps the file on the device in Needs attention |
| Resume a large upload from its last part | C7 | A retry sends the whole file again, with a fresh URL |
| Restricted injury category for body-diagram photos | C7 | The category is a parameter; the body diagram chooses it |
| Photo annotations beside the original | C20 | `file.annotate` with the proposed `shapes` below; the fake server stores it |
| Interview audio consent and retention | D23 (Decision) | Not decided; MOB-VIS-08 stays Blocked |

## Proposed `shapes` for `file.annotate`

Coordinates are fractions of the photo's width and height (0 to 1). Colours are a fixed USWDS set.

```json
[
  { "kind": "path", "points": [[0.1, 0.2], [0.12, 0.25]], "colour": "#d83933", "width": 0.01 },
  { "kind": "arrow", "from": [0.1, 0.1], "to": [0.4, 0.4], "colour": "#ffbe2e", "width": 0.01 },
  { "kind": "ellipse", "center": [0.5, 0.5], "rx": 0.1, "ry": 0.08, "colour": "#00bde3", "width": 0.008 }
]
```

At most 100 marks, 2,000 points per path, a label of 200 characters and a comment of 2,000.
