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
session itself in `onUnlocked` (`bindMedia({ ...s.ctx, vault: s.vault })`). The binding is kept while
the app is locked, because the store stays open behind the lock screen and uploads continue in the
background; when the store closes the engine stops, and the next unlock rebinds. Unbound, the file
step does nothing and the note handler skips queuing; the file step's sweep queues the files on the
next sync after binding. `mediaFeature.unsentCount` adds files not yet complete in CCWIS to the
session's unsent total (sign-out and user change wait for them, MOB-AUTH-05, -06).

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
| Photo annotations beside the original | C20 | `file.annotate` with the proposed `shapes` below; the stand-in CCWIS stores it |
| Interview audio consent and retention | D23 (Decision) | Not decided; MOB-VIS-08 stays Blocked |

## Proposed `shapes` for `file.annotate`

Coordinates are fractions of the photo's width and height (0 to 1): `x` and `rx` of its width, `y` and `ry` of its height. `width` is the line width as a fraction of the photo's width. Colours are a fixed USWDS set.

```json
[
  { "kind": "path", "points": [[0.1, 0.2], [0.12, 0.25]], "colour": "#d83933", "width": 0.01 },
  { "kind": "arrow", "from": [0.1, 0.1], "to": [0.4, 0.4], "colour": "#ffbe2e", "width": 0.01 },
  { "kind": "ellipse", "center": [0.5, 0.5], "rx": 0.1, "ry": 0.08, "colour": "#00bde3", "width": 0.008 }
]
```

At most 100 marks, 2,000 points per path, a label of 200 characters and a comment of 2,000.

## Screens and links (`src/features/routes.ts`)

Other features open the media screens only through these links; the screens live in `src/app/(app)/media/`.

| Link | Screen |
| --- | --- |
| `routes.media({ kind, caseId, ownerType, ownerId, label? })` | Files of one owner: take a photo or video, scan paper, attach a file, send held files now. On the case it also lists the files on its notes, people and marks. |
| `routes.mediaCamera({ ...target, mode?: 'photo' \| 'video', category?, title?, prompt? })` | The in-app camera. A preset `category` is fixed on the review form; `title` is prefilled and editable; `prompt` shows above the viewfinder (the body diagram passes "Include a scale reference, such as a ruler, in the frame."). Saves through `storeFile` and goes back, so the caller picks the file up with `listOwnerAttachments`. When the camera is refused, the worker can attach a file instead (MA11 b). |
| `routes.mediaAudio(target)` | Interview audio (MOB-VIS-08). Hidden behind `AUDIO_RECORDING_ENABLED` in `ui/flags.ts` until D23 and C7. |
| `routes.attachment(id)` | One file: the photo with its marks, details, status; edit details, discard, try again, send now. |
| `routes.annotate(id)` | Marks (line, arrow, circle in five colours and three widths), a label and a comment on a photo. |
| `routes.caseDocuments(kind, caseId)` | The case's documents in CCWIS, each with "Keep on this device" (MOB-BRF-03). Offline, only kept documents. |
| `routes.keptDocument(documentId)` | A kept document in the app's own viewer: PDF pages, a photo, or a Word file's details. "Remove from this device". |

The case summary gets "Photos and files" and "Documents" buttons from `mediaFeature.caseActions`. Photos and saved thumbnails are decrypted into memory and shown as data URIs. The camera review plays the temporary video in the app before the worker saves it. New videos get an encrypted thumbnail when the phone can extract a frame. Saved video and audio details show the file status.

## Kept documents and person photos (`documents.ts`; MOB-BRF-03, MOB-SUM-02)

Documents already in CCWIS come from two existing endpoints, called online only (API contract §13): `GET /documents?subjectType=&subjectId=` and `GET /documents/:id/download`.

- **Keep on this device.** The signed link is fetched once and the bytes go straight into the vault (`vault.put`), never to a cache file. The file must fit in `maxFilesBytes` less what the device already holds (captured files and kept documents); the size is checked from `content-length` and again on the bytes, because the CCWIS list has no size. The SHA-256 must match the list's, or the file is removed. Rows live in `kept_document` (migration `media-002`).
- **Errors** (`DocumentError`): `OFFLINE`, `SCAN_PENDING` (CCWIS's 409 "still being checked for viruses"), `FORBIDDEN`, `NOT_FOUND`, `NO_ROOM`, `HASH_MISMATCH`, `DOWNLOAD_FAILED`.
- **Viewer.** PDFs are drawn by pdf.js (Mozilla, Apache License 2.0; `pdfjs-dist`, inlined by `scripts/build-pdf-viewer.js` into `viewer/pdfjs.generated.ts`) in a `react-native-webview` that loads only the bundled page: every navigation is refused, the page's Content-Security-Policy blocks the network, there is no cache, cookie, storage or file access, and pages are canvases with selection, copy and the context menu turned off (MOB-SEC-06). The bytes are passed in a message, in memory. Photos show as data URIs. Word files show their details: they open in CCWIS on the web. Opening a kept document is logged as `record.viewed` on `documents.document`.
- **Person photos.** After each pull (`onPulled`), up to 20 photos named by a person's `photoDocumentId` are fetched into the vault, unless low-bandwidth mode is on. CCWIS gives that id only to a worker with the person-photo category; a 403 or 404 is remembered and asked about again after a day. `PersonAvatar` shows the photo on the person screen and in the case's People rows; until it is on the device, "photo on file".
- **Leaving the device (MOB-BRF-05).** After each pull, kept documents of cases no longer on the device, photos of people no longer on any case, and files already in CCWIS whose case has gone are deleted with their vault files. `mediaFeature.caseHasUnsent` keeps a case on the device while any of its files is still on its way (state other than `complete` and `captured`).
- **Updating pdf.js.** Change the `pdfjs-dist` version, run `node scripts/build-pdf-viewer.js`, and run the viewer tests.
