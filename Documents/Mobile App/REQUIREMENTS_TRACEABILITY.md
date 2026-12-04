# Requirements Traceability

| | |
| --- | --- |
| Product | CCWIS Field Mobile App |
| Document | Requirements Traceability |
| Status | Draft for review |
| Requirement source | `Documents/Mobile App/Client Docs/01 - CCWIS Field Mobile App - Functional Specification Summary.docx`, sections 4, 5.2, 7 and 10 |
| Companion documents | [Project Documentation](PROJECT_DOCUMENTATION.md); [Mobile API Contract](API_CONTRACT.md) |

The columns **ID, Requirement, Priority, Exhibit D and Basis** are the functional specification's own text, copied by script and unedited.

The other columns are added by the mobile team:

- **How the app meets it**: the app's design for the requirement.
- **Platform modules**: the Expo SDK 58 modules used, each checked against the SDK 58 documentation.
- **Depends on**: the CCWIS server change (C1–C20, technical documentation §10), State decision (D1–D24, §12.6) or open item the requirement needs beyond the app. The CCWIS server team and the State own these.
- **Status**: Not started, In progress, Done, Done (needs server change), or Blocked. Updated as work lands.

## Summary

| Area | Requirements |
| --- | --- |
| 4.1 Sign-in and session (AUTH) | 6 |
| 4.2 My day and caseload (CASE) | 5 |
| 4.3 Briefcase: cases ready for the field (BRF) | 5 |
| 4.4 Case and person summary, read-only offline (SUM) | 6 |
| 4.5 Supervisor approvals (APPR) | 3 |
| 4.6 Visit capture: the contact note (VIS) | 9 |
| 4.7 Photos, video, audio and attachments (ATT) | 8 |
| 4.8 Signatures and form delivery (SIG) | 3 |
| 4.9 Assessments and inspections (FORM) | 3 |
| 4.10 Worker safety, location and navigation (SAFE, GEO) | 6 |
| 4.11 Sync center (SYNC) | 8 |
| 4.12 Alerts (NOTE) | 4 |
| 5.2 Requirements | 12 |
| 7. Security, privacy and compliance | 13 |
| **Total** | **91** |

Priorities as the specification gives them: Must: 71, Should: 6, Must (front, back); Should (others): 1, Not stated: 13. The MOB-SEC requirements have no priority column in the specification.

67 of the 91 requirements depend on a CCWIS server change, a State decision or an open item, as the Depends on column shows.


## 4.1 Sign-in and session (AUTH)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-AUTH-01 | Sign in online through the agency identity provider with multi-factor authentication, in the device's system browser (OIDC Authorization Code with PKCE) | Must | MA14 i | The web client already uses this flow (apps/web/src/app/core/auth/auth.ts); Exhibit G 2.i commits State SSO with MFA | Sign-in screen opens the agency identity provider in the system browser: OIDC Authorization Code with PKCE (S256). Tokens go to secure storage, never to logs or URLs. | expo-auth-session, expo-web-browser, expo-secure-store | C9 | Done |
| MOB-AUTH-02 | After one online sign-in, unlock the app offline with the device biometric, with an app PIN as the fallback. Unlocking opens the encrypted local store; it never contacts the server | Must | MA11 b, MA14 b | New | After one online sign-in, the app unlocks offline with the device biometric or the app PIN. Unlocking releases the database key locally and makes no server call. | expo-local-authentication, expo-secure-store, expo-crypto |  | Done |
| MOB-AUTH-03 | Lock after inactivity and after a set time in the background; the agency sets the values | Must | MA14 i | DECISION values | Locks after a period of inactivity and after a set time in the background. Values come from mobile.settings in the bootstrap response. | expo-secure-store | Lock values: State decision | Done |
| MOB-AUTH-04 | Offline use stops when the offline window ends (72 hours after the last online sign-in, proposed). Unsynced work is kept, encrypted, and sent after the next sign-in; expiry never deletes it | Must | MA14 b, MA14 i | Exhibit G 2.aa proposes 72 hours | Stores the offline-window end at each online sign-in or token refresh (72 hours proposed). After it, case data stays locked until an online sign-in; unsynced work is kept encrypted and sent after sign-in. | expo-secure-store | D6 | Done |
| MOB-AUTH-05 | Sign-out with unsynced work is blocked until it syncs or a supervisor approves the discard | Must | MA4 e | Exhibit G 2.aa erases data at sign-out; this keeps that without losing work | Sign-out is refused while the outbox holds unsent items; the screen shows the unsent count. Discard needs a supervisor's approval. |  | Supervisor discard approval: no server change is defined for it in tech §10 (open item) | In progress |
| MOB-AUTH-06 | A shared device, such as a kiosk or hand-held terminal, changes user only after the previous user's work is synced and their data removed | Must | MA14 g | New | On a shared device, a new user can sign in only after the previous user's work has synced; the previous user's data is then crypto-erased. | expo-secure-store, expo-sqlite |  | Done |

## 4.2 My day and caseload (CASE)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-CASE-01 | List the worker's open CPS and service cases and pending tasks with what is due: the face-to-face response time, monthly visit status (alert from day 20) and other due items | Must | MA6 a, MA14 a, BA681 | GET /investigation/cases?scope=mine, GET /casework/cases?scope=mine; monthlyVisits in contact.service.ts; work queue GET /work/queue (work.controller.ts) | My Day lists the worker's open CPS and service cases and pending tasks, with the face-to-face response time, monthly visit status (alert from day 20) and other due items. |  | C1 (briefcase) | Done |
| MOB-CASE-02 | Show for each case whether it is on the device, when it was last refreshed and when its offline copy expires. Online, case screens read CCWIS directly and show current data | Must | BA1048, MA14 b | New | Each case shows that it is on the device, when it was last refreshed and when its offline copy expires. Online, opening a case refreshes it from CCWIS. |  | C1 | Done |
| MOB-CASE-03 | Search the cases on the device offline by name or case number; search all of CCWIS when online, within the worker's permissions | Must | TA148 b, MA14 c | Search runs on the server (apps/api/src/modules/search/) | Search filters the on-device cases by name or case number offline; online it also searches CCWIS through the existing search service, within the worker's permissions. |  |  | Done |
| MOB-CASE-04 | Show the worker's own figures: open cases, visits due and overdue, response timers, items awaiting approval | Must | MA14 a (analytics) | Work queue and approval inbox (work.controller.ts). DECISION which measures the State means by analytics | My figures: open cases, visits due and overdue, response timers and items awaiting approval, computed from the briefcase and the approval inbox. |  | Which measures: State decision | Done |
| MOB-CASE-05 | Record time against case activities (time reporting) | Must | MA14 a | Gap: CCWIS has no time reporting. Contact notes already hold start time, end time and travel minutes (apps/api/src/common/contact-note.ts). DECISION what time reporting must capture | Time reporting against case activities. |  | D18; CCWIS has no time-reporting record | Blocked |

## 4.3 Briefcase: cases ready for the field (BRF)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-BRF-01 | While online, keep every assigned open case ready offline automatically, within agency limits (cases, history depth, document size) | Must | MA14 b, MA14 c, TA276 | DECISION limits | While online, the app keeps every assigned open case on the device automatically, within the agency limits in mobile.settings. |  | C1; D6 | Done |
| MOB-BRF-02 | Let the worker add or remove a case the server lets them read. Restricted and sealed cases never go offline | Must | MA14 i | Exhibit G 2.aa; sealedAt on service cases and persons, restricted on intake reports (db/src/schema/) | The worker can add or remove a case the server lets them read. Restricted and sealed cases are never offered; the server decides eligibility. |  | C1 (add and remove are not among the endpoints listed in tech §6.1; see API contract) | Done |
| MOB-BRF-03 | Per case, download: header, people and roles, addresses and phones, photos where permitted, the intake summary, prior reports on the same people, CPS allegations summary, recent contact notes, open timers, assessments in progress, and documents the worker selects | Must | MA14 d, TA101 j, TA276 | Existing read APIs; summary and relatedReports in intake.api.ts. DECISION history depth | Per case the app stores the header, people and roles, addresses and phones, permitted photos, intake summary, prior reports, CPS allegations summary, recent notes, open timers, assessments in progress and the documents the worker selects. | expo-sqlite, expo-file-system | C1; D6 history depth. C1 is in CCWIS; it does not send people's addresses, phones and photos yet | Done (needs server change) |
| MOB-BRF-04 | Download, with their versions, the code tables, decision tables and form definitions the screens use, for example contact-type, contact-purpose, contact-location, contacts.required-fields, injury-area, injury-characteristic and each assessment form | Must | MA14 b, MA14 d | packages/model/src/defaults/contacts.ts, cps-findings-cjams.ts; GET /work/forms/:key | Code tables, decision tables and form definitions are downloaded with their versions and refreshed when their version changes. | expo-sqlite | C1, C16. Both are in CCWIS: the code tables, and the form definitions with the code tables they use | Done |
| MOB-BRF-05 | Remove a case from the device after the server reassigns, closes, seals or restricts it, once its unsynced work has been sent | Must | MA14 i | New | A case the server reassigns, closes, seals or restricts is removed from the device once its unsynced work has been sent. | expo-sqlite | C1 | Done |

## 4.4 Case and person summary, read-only offline (SUM)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-SUM-01 | Case summary: number, type, CPS pathway, status, supervisor, key dates | Must | MA14 a | db/src/schema/investigation.ts, casework.ts | Read-only case summary offline: number, type, CPS pathway, status, supervisor, key dates. |  | C1 | Done |
| MOB-SUM-02 | People: name, date of birth and age, role on the case, photo where the person-photo category is permitted, confidential addresses marked | Must | MA14 a (demographics) | db/src/schema/person.ts | People: name, date of birth and age, role on the case, photo where the person-photo category is permitted, confidential addresses marked. | expo-file-system | C1. C1 is in CCWIS; it does not send photos and addresses yet | Done (needs server change) |
| MOB-SUM-03 | Recent contact notes with author and date, pinned notes first, and prior reports on the same people | Must | MA14 d | Pin exists (contact.controller.ts); relatedReports in intake.api.ts | Recent contact notes with author and date, pinned notes first, and prior reports on the same people. |  | C1 | Done |
| MOB-SUM-04 | Warnings and alerts on the case and its people, for example a child's health alerts and medications | Must | MA14 a | apps/api/src/modules/person/internal/health-medication.controller.ts | Warnings and alerts on the case and its people, such as health alerts and medications. |  | C1. C1 is in CCWIS with danger-to-worker warnings; health alerts and medications are not sent yet | Done (needs server change) |
| MOB-SUM-05 | The intake summary of a CPS case, read-only, so the worker can carry its information into notes and assessments | Must | MA14 d | summary in intake.api.ts ("the intake as a case's Summary tab shows it") | The intake summary of a CPS case, read-only. |  | C1 | Done |
| MOB-SUM-06 | Record views, data entry and screen changes made offline are logged on the device and added to the CCWIS audit trail at the next sync | Must | TA652 | Record views are audited (apps/api/src/modules/audit/audit.api.ts) | Record views, data entry and screen changes made offline are written to a local audit table and sent at the next sync as record.viewed and ui.event commands. | expo-sqlite | C11 | Done |

## 4.5 Supervisor approvals (APPR)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-APPR-01 | Supervisors see their approval inbox on the device: assessments and other items waiting for them, with urgency flags | Must | MA1 | GET /work/approvals (work.controller.ts); assessment rows and the 24-hour flag (apps/api/test/approval-inbox-assessments.int.spec.ts) | The supervisor's approval inbox is cached for reading offline, with urgency flags. | expo-sqlite | C1 (approval inbox in the briefcase and changes) | Done |
| MOB-APPR-02 | Open an item read-only, then approve it or return it with a note. A decision needs a connection, because CCWIS re-checks the item as it stands; the inbox stays readable offline | Must | MA1 | POST /work/approvals/:id/decide (approve or return, optional note) | An item opens read-only; Approve and Return with a note are online calls to the existing decision service with the item's version. Offline, the buttons are disabled with the reason shown. |  | C1 (approval inbox in the briefcase and changes) | Done |
| MOB-APPR-03 | Approve case notes from the field | Must | MA1 | Gap: contact notes have no approval step today (contact.service.ts, investigation-contacts.ts). DECISION which notes need approval; once defined they use the same inbox | Approving case notes from the field, through the same inbox. |  | D17; contact notes have no approval step in CCWIS | Blocked |

## 4.6 Visit capture: the contact note (VIS)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-VIS-01 | Record a contact note on a CPS case or a service case with every field the web form has (section 3), including an attempted visit | Must | BA447, BA1056, MA14 a, MA14 e | ContactBody in both controllers | The visit form has every field of the case type's contact-note body, including an attempted visit. | zod |  | Done |
| MOB-VIS-02 | Apply the agency's required fields offline, with the same messages the server returns | Must | BA1056 | assertContactRequired in contact-note.ts | The agency's required fields (settings.required) are applied offline with the server's own messages, using exact copies of the server schemas. | zod |  | Done |
| MOB-VIS-03 | Save every change to the encrypted store at once, so a call, crash or flat battery loses nothing | Must | MA4 e, MA7 | The web autosaves every 30 seconds; the app saves locally on each change | Every change is written to the encrypted database at once, so a call, crash or flat battery loses nothing. | expo-sqlite |  | Done |
| MOB-VIS-04 | Start and End buttons capture the visit times; the worker can correct them; a time in the future is refused | Must | MA14 e | Server refuses IN_FUTURE (contact.service.ts) | Start and End buttons capture the visit times using server-corrected time; the worker can correct them; a time in the future is refused, as the server does. |  |  | Done |
| MOB-VIS-05 | Talk-to-text into every narrative field with the device's speech recognition, offline where the device supports on-device recognition | Must | MA7, MA16 | Dictation exists on web intake only (apps/web/src/app/shared/dictation-button.component.ts); offline support to be confirmed per OS and language | Talk-to-text into every narrative field, offline where the device supports on-device recognition. | No first-party Expo module in SDK 58: a speech-recognition library is to be selected (open item) |  | In progress |
| MOB-VIS-06 | Pick participants and subjects from the case members; add other persons by name and role | Must | MA14 e | Server accepts only case members (NOT_A_MEMBER) | Participants and subjects are picked from the case members; other persons are added by name and role. |  |  | Done |
| MOB-VIS-07 | Submit: the note becomes read-only and is queued. The worker can review it at any time and correct it within the 24-hour edit window; later corrections are addenda | Must | MA13 | revise in contact.service.ts. DECISION whether addenda after 24 hours satisfy MA13's "edit" | Submit makes the note read-only and queues it. The worker can review it at any time and correct it within the 24-hour edit window; later corrections are addenda. |  | D5 | Done |
| MOB-VIS-08 | Record audio during an interview with a client or collateral and attach it to the case record | Must | BA1037, MA8 | Gap: CCWIS accepts no audio files today (ALLOWED_CONTENT_TYPES in documents.api.ts). DECISION consent and retention. Automatic note writing stays excluded: Exhibit G states the application contains no AI | Interview audio is recorded into the encrypted vault and attached to the case record. Automatic note writing is excluded (Exhibit G §2.gg). | expo-audio, expo-file-system | C7 (audio types); D23 | Blocked |
| MOB-VIS-09 | Read notes and reports aloud with the device's text-to-speech | Should | BA1079 | New | Notes and reports are read aloud with the device's text-to-speech. | expo-speech |  | Done |

## 4.7 Photos, video, audio and attachments (ATT)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-ATT-01 | Take photos and videos inside the app. They live only in the encrypted vault, never in the device gallery, shared file system or cloud backup | Must | MA10, MA8 | New | Photos and videos are taken inside the app and moved straight into the encrypted vault in app-private storage, never the gallery, shared storage or cloud backup. | expo-camera, expo-file-system, expo-crypto | C7 (video types) | In progress |
| MOB-ATT-02 | Attach photos, videos, audio and scanned papers to a contact note, a body-diagram marker or another case record, with category and title | Must | MA10, TA101 a | Contact-note subjects investigation.contact, casework.contact and the other document subjects (documents.api.ts) | Photos, videos, audio and scans attach to a contact note, a body-diagram marker or another case record, with category and title. | expo-file-system | C7 | In progress |
| MOB-ATT-03 | Convert photos to an accepted type (for example HEIC to JPEG) and keep within the size limit | Must | MA10 | ALLOWED_CONTENT_TYPES and MAX_UPLOAD_BYTES (25 MB) in documents.api.ts. Gap: video and audio need new types and a larger limit | Photos are converted to JPEG and compressed to stay within the size limit (25 MB in CCWIS). | expo-image-manipulator | C7 (video, audio and a larger limit) | In progress |
| MOB-ATT-04 | Record each file's SHA-256 at capture and match it to the server's hash after upload | Must | MA4 b | The server stores sha256 on completion | Each file's SHA-256 is recorded at capture and matched to the server's hash after upload. | expo-file-system (file.digest) |  | Done |
| MOB-ATT-05 | Scan a paper (for example a signed shelter authorization) to PDF with edge detection | Must | BA305, MA14 g (document scanners) | Demo notes 00:59:19 | Paper is scanned to PDF with the system document scanner (edge detection). | expo-camera (scanDocumentAsync) |  | In progress |
| MOB-ATT-06 | Retry failed uploads automatically; large files resume where they stopped | Must | MA4 e, MA11 c | Today's upload is one signed PUT; resuming needs a backend change | Failed uploads retry automatically with a fresh upload URL; large files resume from the last confirmed part. | expo-file-system | C7 (URL re-issue, multipart) | In progress |
| MOB-ATT-07 | Annotate, label and comment on a photo. The original stays unchanged and the annotation is stored beside it | Must | BA1035 | New. Keeping the original matters for evidence | A photo can be annotated with marks, a label and a comment, stored beside the original file, which never changes. | react-native-svg, react-native-gesture-handler | C20 | In progress |
| MOB-ATT-08 | Low-bandwidth mode: send text first, hold photos, video and audio until a better connection or the worker's choice, and show compressed previews | Must | MA11 c, MA4 d | New | Low-bandwidth mode sends text first and holds photos, video and audio until a better connection or the worker's choice; previews use compressed copies. | expo-network, expo-image-manipulator |  | In progress |

## 4.8 Signatures and form delivery (SIG)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-SIG-01 | Capture a drawn signature with typed name, identity check and attestation, as the e-signature flow requires | Must | BA449, BA339 | SignInput in esign.service.ts; ds-signature-pad | A drawn signature with typed name, identity check and attestation, as the e-signature service requires. | react-native-svg (strokes captured with React Native's PanResponder) | C1 (`esign.sign` command; envelopes in the case payload). Both are in CCWIS | Done |
| MOB-SIG-02 | Sign offline an envelope sent before going offline; the server re-checks the document hash when the signature syncs | Should | BA339 | E-sign re-reads the file and compares its hash today | An envelope already on the device can be signed offline; the server re-checks the document hash when the signature syncs. |  | C1 (`esign.sign` command; envelopes in the case payload). Both are in CCWIS; the hash is checked by `EsignService.sign` | Done |
| MOB-SIG-03 | Deliver a completed form to the family by e-mail from CCWIS, or print it on an approved printer | Must | BA449, BA1053 | CCWIS sends e-mail from the worker today for notifications (apps/worker/src/notify/email-sender.ts); sending forms is new. DECISION printing, which the copy-out controls in section 7 otherwise block | A completed form is delivered to the family by e-mail from CCWIS, or printed on an approved printer. |  | D16; CCWIS has no production e-mail sender | Blocked |

## 4.9 Assessments and inspections (FORM)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-FORM-01 | Complete the agency's assessments in the field, online and offline, from the same form definitions and rules the web uses | Must | MA14 d, MA14 b, TA654 | Assessment routes on both case types (cps-assessments.controller.ts, case-assessments.controller.ts); GET /work/forms/:key; pure TypeScript engines (packages/engine-forms, packages/engine-rules) | Assessments are completed online and offline from the same downloaded form definitions and decision tables the web uses. | expo-sqlite; CCWIS form and rules engines | C16; C1 (assessment templates and assessments in the case payload). Both are in CCWIS | Done |
| MOB-FORM-02 | Submit a completed assessment for supervisor approval; it reaches the inbox in MOB-APPR-01 | Must | MA1, MA14 d | Assessment submit routes | A completed assessment is submitted for supervisor approval and reaches the approval inbox. |  | C16; C1 (`assessment.submit` command). Both are in CCWIS | Done |
| MOB-FORM-03 | Residential licensing inspections and walkthroughs: configurable forms filled in on the device, a printable version for on-site use, results uploaded after the visit, and each site visit recorded with its history and status | Must | MA2, BA264 | Gap: CCWIS has no licensing inspection or site-visit records; licence data comes from an external system of record (apps/api/src/modules/provider/internal/provider-sync.ts). Assessments already print to PDF | Licensing inspections and walkthroughs. |  | C18; D24 | Blocked |

## 4.10 Worker safety, location and navigation (SAFE, GEO)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-SAFE-01 | Check in and out of each visit with an expected duration; an overdue check-out alerts the supervisor once the device has any connection | Must | MA14 f | Demo notes 00:08:26 | Check-in of a visit on a briefcase case with an expected duration (whole minutes, 1 to 1,440, placeholder maximum); one visit at a time. Check-in and check-out are saved at once and queued as safety.check-in and safety.check-out with the safety priority and no case reference in the envelope, so no case queue holds them back. A local reminder near the end (10 minutes before, placeholder), scheduled by the device clock. CCWIS alerts the supervisor when the expected end passes with no check-out, as soon as the check-in reaches it. Built in src/features/safety (checkins.ts); CCWIS runs it (module mobile, `safety.ts`): the supervisor is alerted at once when a check-in arrives already overdue, otherwise by a sweep every 60 seconds (`MOBILE_SAFETY_SWEEP_SECONDS`). Screens: Check in (case, expected length with quick choices, location consent) from each case and from Visit safety; Visit safety shows the visit in progress with time left, due-soon and overdue states, whether CCWIS has the check-in, and Check out; My Day lists the open visit, urgent once overdue. | expo-notifications | C14. C14 is in CCWIS | Done |
| MOB-SAFE-02 | An emergency control calls 911 or the supervisor and, with any connection, sends the worker's location to the supervisor | Must | MA14 f, TA676 | New. DECISION the emergency workflow | The emergency control queues the alert with the last known position as location.track with reason emergency (safety priority, no dependency) before the dialer opens, then dials 911 or the supervisor's CCWIS work phone (tel:), then adds a fresh position if the OS gives one within 15 s (placeholder). CCWIS alerts the supervisor once per emergency. Without a position the alert still goes. Built to the specification's recommendation while D22 (emergency workflow) is open. Screen: Visit safety (More tab and My Day) has Call 911 and Call your supervisor, and says whether the alert and location are saved or already with CCWIS. | expo-linking, expo-location | C14; D22. C14 is in CCWIS; the emergency workflow is still to decide (D22) | Done |
| MOB-SAFE-03 | Track the worker's location only while a field activity is in progress, with the worker's consent shown on screen; supervisors see it during the activity | Must | MA15, TA676 | No GPS today. DECISION consent wording, retention and who may see it | Location is recorded only between check-in and check-out of a visit the worker agreed on screen to share; other points are dropped. Points are queued as location.track (at most 50 per command; the first at once, then every 5 minutes, placeholders) and deleted from the device once CCWIS holds them. Background updates through expo-location with a TaskManager task; while the store is closed points wait in memory until unlock. Consent wording, retention and viewers wait for D22; the supervisor's view is on the CCWIS side (C14). The consent is a switch on the Check in screen, off by default; Visit safety shows whether the location is being shared and how many points wait to send, and links to Settings when location access is off. Tracking resumes after unlock for a consented visit and stops at check-out, sign-out or erase. | expo-location, expo-task-manager | C14; D22. C14 is in CCWIS with the supervisor's read API (`GET /mobile/safety`); its web screen, consent wording, retention and viewers wait for D22 | Done |
| MOB-GEO-01 | Open the visit address in the device's navigation app for turn-by-turn directions | Must | MA9, BA1047 | New. DECISION the approved navigation app | The visit address (or one the worker types) opens in the platform's maps app: Apple Maps unified directions URL on iOS, a geo: address query on Android, which Android offers to the installed maps apps. Only the address leaves the app; the hand-off is logged as an interface action. The approved app (D22) changes one function. Screen: Directions, from each case and from the visit in progress, with the visit address prefilled and editable. | expo-linking | D22 (approved navigation app) | Done |
| MOB-GEO-02 | Sort and filter pending tasks by distance from the worker's current location | Must | MA12 | Gap: CCWIS stores no coordinates for addresses (db/src/schema/) | Pending tasks sort and filter by distance from the worker. | expo-location | C19 (no address coordinates in CCWIS) | Blocked |
| MOB-GEO-03 | Show the worker's assigned clients' residences on a map | Should | TA656 | Same gap as MOB-GEO-02 | Assigned clients' homes are shown on a map. | Map library to be selected (no first-party Expo map module checked) | C19 | Blocked |

## 4.11 Sync center (SYNC)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-SYNC-01 | Always show the state: Online, Offline, Syncing or Needs attention, with the count of unsynced items | Must | MA14 b, MA4 b | Exhibit G 2.aa | A status bar always shows Online, Offline, Syncing or Needs attention, with the count of unsent items. | expo-network |  | Done |
| MOB-SYNC-02 | Sync on its own when a usable connection returns, at the agency's configured frequency while online, and on "Sync now" | Must | MA4 a, BA447 | New; the frequency is an agency setting | Sync starts when CCWIS becomes reachable, at the agency's configured interval while online, and on Sync now. | expo-network | C1 | Done |
| MOB-SYNC-03 | Show every item sent and its outcome: queued, sending, applied in CCWIS (with its CCWIS ID) or needs attention (with the reason and the fix). CCWIS keeps the same record | Must | MA4 b | The server assigns the contact ID (numbering.next); same-transaction audit (unit-of-work.ts) | The sync center lists every item and its outcome: queued, sending, applied in CCWIS (with its CCWIS id) or needs attention (with reason and fix). | expo-sqlite | C1, C3 | Done |
| MOB-SYNC-04 | Never lose work: an interrupted or failed sync leaves nothing half-applied and resumes; a refused item stays on the device until the worker fixes it or a supervisor resolves it | Must | MA4 e, BA1056 | One transaction per change today (unit-of-work.ts) | Each command commits on its own; an interrupted sync resumes; a refused item stays on the device until fixed or resolved by a supervisor. | expo-sqlite | C1, C3, C12 | Done (needs server change) |
| MOB-SYNC-05 | Detect conflicts and resolve them by agency-configured rules per record type and field: CCWIS wins, the worker chooses, or an administrator is alerted. When the worker chooses, show both versions in plain words | Must | MA4 c, TA662 | 409 VERSION_CONFLICT today | Conflicts are settled by the agency's rule per record type and field; when the worker chooses, both versions are shown in plain words. |  | C17 | Done (needs server change) |
| MOB-SYNC-06 | On a slow network, send CPS face-to-face contacts first, then other text, then files | Must | MA4 d | Response timer (section 3) | On a slow network the queue sends safety events, then CPS face-to-face contacts, then other text, then files. |  |  | Done |
| MOB-SYNC-07 | Sync in the background without locking the device or the app | Must | MA4 f | OS background schedulers | Sync runs in the background through the OS schedulers without locking the device or the app. | expo-background-task, expo-task-manager |  | Done |
| MOB-SYNC-08 | Work with the sync topology the State uses. The design syncs each device directly with CCWIS, with no intermediary database | Must | MA4 g | DECISION whether the State needs intermediary databases | Each device syncs directly with CCWIS, with no intermediary database. |  | D20 | Done |

## 4.12 Alerts (NOTE)

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-NOTE-01 | Show the worker's CCWIS notifications, refreshed at each sync | Must | MA14 a | GET /notifications (inbox.controller.ts) | The worker's CCWIS notifications (CCWIS's NotificationView) are stored at each sync and listed newest first, with unread count; an alert opens the case or person it names when it is on the device. Read marks stay on the device: the mobile API has no call for them. Screens: Alerts (More tab, unread count as the badge) with new, urgent and high-priority marks and Mark all read; an alert opens with its details and the case or person it names. |  |  | Done |
| MOB-NOTE-02 | Push alert for a new assignment; opening it shows the response time, call number, location and report type | Must | MA6 | Assignment notifications exist for new CPS cases and service-case assignments (packages/model/src/defaults/notify.ts); channels are email and in-app only (packages/engine-notify/src/template.ts). DECISION how much detail may show on a locked screen | The device registers its native APNs or FCM token; a CCWIS push says only "New item" (D15 recommendation) and carries no data. Opening it syncs, then Alerts opens the new case with its response time, call (report) number and location; MA6's report type is shown as the case pathway, to be confirmed. Android channel ccwis-alerts, high importance, content hidden on a locked screen. Opening a push syncs, then opens the newest unread alert; the alert screen shows the response time, call number, location and report type with Open case and Directions. A replaced push token is registered again. | expo-notifications (device push token) | C10; D15 | Done (needs server change) |
| MOB-NOTE-03 | Immediate push alert to the assigned investigator when an emergency report is received | Must | BA1072 | As MOB-NOTE-02 | Same push path as MOB-NOTE-02 at high priority on the high-importance channel; the stand-in CCWIS for the app's tests emulates an emergency report assignment; CCWIS has no push sender yet (C10). Same screens as MOB-NOTE-02; an urgent alert is marked Urgent. | expo-notifications | C10 | Done (needs server change) |
| MOB-NOTE-04 | Push alert when a court hearing's schedule, courtroom or parties change | Must | MA3 | Gap: the court module publishes no hearing-change event and no notification rule covers court (apps/api/src/modules/court/court.api.ts, notify.ts) | A push alert when a court hearing's schedule, courtroom or parties change. | expo-notifications | C10, C15 | Blocked |

## 5.2 Requirements

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-BODY-01 | Outlines: front and back views; left side, right side and head-and-face detail | Must (front, back); Should (others) | None (requested addition) |  | Front and back outlines; left side, right side and head-and-face detail. | react-native-svg | C8. C8 is in CCWIS | Done |
| MOB-BODY-02 | Sex-neutral outlines in age bands; the genital area is a labelled region with no anatomical drawing | Must | None (requested addition) |  | Sex-neutral outlines in age bands; the genital area is a labelled region with no anatomical drawing. | react-native-svg | C8; D12 (age bands) | Blocked |
| MOB-BODY-03 | Store each marker's position as fractions of the outline (0 to 1) with the outline's ID and version, so it draws the same on phone, tablet and web | Must | None (requested addition) |  | Each marker stores its position as fractions (0 to 1) with the outline id and version. |  | C8. C8 is in CCWIS | Done |
| MOB-BODY-04 | Region and type come from the existing code tables injury-area and injury-characteristic; outline regions map to injury-area values | Must | None (requested addition) |  | Region and type come from the injury-area and injury-characteristic code tables; outline regions map to injury-area values. |  | C8; Q-153-2 (final lists). C8 is in CCWIS; the lists are still placeholders | Done |
| MOB-BODY-05 | Each marker records size (cm), colour, shape or pattern, count, description, explanations, observed time and observer | Must | None (requested addition) |  | Each marker records size, colour, shape or pattern, count, description, explanations, observed time and observer. |  | C8. C8 is in CCWIS | Done |
| MOB-BODY-06 | Photos link to markers and are stored as CCWIS documents in a restricted category | Must | None (requested addition) |  | Marker photos are stored as CCWIS documents in a restricted category. | expo-camera, expo-file-system | C7 (restricted category), C8. Both are in CCWIS: the `injury-media` category with the `marker-id` and `body-diagram-id` index fields; no product role holds it (D12) | Done |
| MOB-BODY-07 | The app renders the diagram to PDF and stores it as a document, so CCWIS shows it before a web viewer exists | Should | None (requested addition) |  | The app renders the diagram to PDF and stores it as a document. | expo-print | C8. C8 is in CCWIS | Done |
| MOB-BODY-08 | Editable until the note is submitted; later corrections create a new version and keep the earlier one | Must | None (requested addition) |  | Editable until the note is submitted; later corrections create a new version and keep the earlier one. |  | C8. C8 is in CCWIS | Done |
| MOB-BODY-09 | The worker may copy regions and types into the allegation's "Area of Injuries" on the web; the app never changes allegations or findings itself | Should | None (requested addition) |  | The worker may copy regions and types into the allegation on the web; the app never changes allegations or findings. |  | CCWIS web | Not started |
| MOB-BODY-10 | Visible only to users who can read the case and the restricted category; never in notification or push text; screenshots blocked where the OS allows | Must | None (requested addition) |  | Visible only to users who can read the case and the restricted category; never in push text; screenshots blocked where the OS allows. | expo-screen-capture | C8. C8 is in CCWIS | Done |
| MOB-BODY-11 | Every marker is also listed as text, and the screen works with a screen reader and without precise touch (Section 508 and WCAG 2.2 AA, Exhibit D TA648) | Must | None (requested addition) |  | Every marker is also listed as text, and the screen works with a screen reader and without precise touch. | react-native-svg |  | Done |
| MOB-BODY-12 | A read-only viewer in the CCWIS web app for supervisors | Should | None (requested addition) |  | A read-only viewer in the CCWIS web app for supervisors. |  | C8 (web, not the mobile app) | Not started |

## 7. Security, privacy and compliance

| ID | Requirement | Priority | Exhibit D | Basis (specification) | How the app meets it | Platform modules | Depends on | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOB-SEC-01 | Encrypt all content on the device (database, documents, photos, video, audio) inside the app's own container with AES-256; keys held by the iOS Keychain or Android Keystore, hardware-backed where available; nothing in the device's shared file system, caches, logs or temporary files | Not stated | MA8, TA449, TA448 e (NIST SP 800-111), MA14 i | Exhibit G 2.aa "Offline data will be encrypted"; 2.p "a lost disk or device does not expose State data" | Database encrypted with SQLCipher (AES-256); the app refuses to open a database without SQLCipher. Vault files encrypted with AES-GCM. Keys in Keychain or Keystore. Nothing in shared storage, caches, logs or temporary files. | expo-sqlite (useSQLCipher), expo-crypto, expo-secure-store, expo-file-system | D9 (validated modules) | Done |
| MOB-SEC-02 | Bind offline data to the signed-in worker and limit it to cases they may read | Not stated | MA14 i | Exhibit G 2.aa | Offline data is tied to the signed-in worker and holds only cases the server marks eligible for them. |  | C1 | Done |
| MOB-SEC-03 | Remote revoke and wipe: by MDM at once; by CCWIS at the device's next contact; local wipe after a set number of failed unlocks | Not stated | MA14 i | Exhibit G 2.aa | Wipe by MDM at once; by CCWIS wipe flag at the next bootstrap; local crypto-erase after the failed-unlock limit. | expo-secure-store, expo-sqlite | C1; D7, D8. C1 is in CCWIS (revoke and wipe through the API); the web screen is C12 | Done (needs server change) |
| MOB-SEC-04 | Run only on compliant devices: MDM-managed, passcode set, not jailbroken or rooted, OS at or above the minimum, app integrity attested | Not stated | MA14 i | DECISION MDM product | Runs only on compliant devices: passcode set, not jailbroken or rooted, OS at or above the minimum, app integrity attested. | @expo/app-integrity, expo-device, expo-local-authentication | D8 (MDM); server verification of attestation | In progress |
| MOB-SEC-05 | No personal data in push text on a locked screen, logs, crash reports or analytics | Not stated | MA14 i | Exhibit G 2.i "No sensitive data in logs" | No personal data in push text, logs, crash reports or analytics: logs carry ids and codes only. |  |  | Done |
| MOB-SEC-06 | Block copy-out, sharing to other apps and device backup; block screenshots where the OS allows; hide content in the app switcher. Printing only as MOB-SIG-03 allows | Not stated | MA8 | New | Copy-out, sharing to other apps and device backup are blocked; screenshots blocked where the OS allows; content hidden in the app switcher. | expo-screen-capture, expo-secure-store | D16 (printing) | Done |
| MOB-SEC-07 | TLS for all traffic to CCWIS through its standards-based REST API; tokens never in URLs or logs | Not stated | TA237, TA668 | Existing ALB ingress with WAF option (infra/helm/ccwis/values.yaml) | All traffic over TLS to the CCWIS REST API; tokens never in URLs or logs. |  | D10 (pinning) | Done |
| MOB-SEC-08 | Audit every synced change in CCWIS with user, device, capture time and sync time | Not stated | MA4 b, TA652 | Existing same-transaction audit (unit-of-work.ts) plus new device fields | Every command carries the device id, capture time and command id for the CCWIS audit trail. |  | C1, C3 | Done |
| MOB-SEC-09 | CCWIS re-checks access for every synced item as of sync time | Not stated | MA14 i | Existing default-deny permission guard (apps/api/src/app.module.ts) | CCWIS re-checks access for every synced item; the app treats the server's answer as final. |  | C1 | Done |
| MOB-SEC-10 | Use FIPS 140-2 or 140-3 validated cryptographic modules for data on the device and for synchronization | Not stated | TA237, TA449 | Required by Exhibit D; the modules are chosen and their validation confirmed in the technical spike | FIPS 140-2 or 140-3 validated cryptographic modules for data on the device and for sync. |  | D9 | Blocked |
| MOB-SEC-11 | Capture location only during a field activity, with the worker's consent; keep and show it under agency privacy rules | Not stated | MA15 | DECISION retention and viewers | Location is captured only between check-in and check-out of a visit the worker agreed on screen to share (MOB-SAFE-03); points outside it are dropped on the device and refused by CCWIS (`NO_CONSENT` for a visit not shared; points outside the visit are dropped); the row audit masks the coordinates, and deleted from the device once CCWIS holds them. Retention and who may see it wait for D22. | expo-location | D22 | In progress |
| MOB-SEC-12 | Contractor staff never hold State data on their own devices; development and testing use synthetic data only | Not stated | TA495 | Existing tests use synthetic data (apps/api/test/approval-inbox-assessments.int.spec.ts) | Development and test devices hold synthetic data only (a local CCWIS seeded with synthetic data, CCWIS dev and demo environments; the stand-in CCWIS of the app's tests). |  |  | Done |
| MOB-SEC-13 | Criminal justice information is never cached on the device, which keeps devices outside CJIS Security Policy scope | Not stated | None (scoping statement) | DECISION confirm with the State; CJIS is not among the frameworks Exhibit G 2.i names | Criminal justice information is never downloaded or cached on the device. |  | D11 | Done |

## Exhibit D rows

All 68 rows from functional specification §10 and technical documentation §14; the two lists and their statuses are identical. M = Mandatory, HD = Highly Desirable. Rows with status Web are met by the responsive web solution, not by this app.

| Exhibit D | Requirement (summary) | M / HD | Met by (functional specification) | Designed in (technical documentation) | Status (specification) |
| --- | --- | --- | --- | --- | --- |
| MA1 | Supervisors approve items such as assessments and case notes from the field | M | MOB-APPR-01 to 03, MOB-FORM-02 | 5.2 (approval inbox), 6.3 (decisions online), C16; D17 | Partly designed: case-note approval is a gap |
| MA2 | Configurable licensing inspection and walkthrough forms: mobile entry, printable, uploaded after the visit | M | MOB-FORM-03 | C18; D24 | Gap |
| MA3 | Alerts for court schedule, courtroom and party changes | M | MOB-NOTE-04 | C10, C15; D15 | Gap: needs a court event |
| MA4 a | Configurable sync frequency online and after offline periods | M | MOB-SYNC-02 | 3.2, 5.3 (mobile.settings) | Designed |
| MA4 b | Track every change sent and applied | M | MOB-SYNC-03, MOB-ATT-04, MOB-SEC-08 | 6.4 (ledger and results), 6.6 (file hashes), 9 (audit) | Designed |
| MA4 c | Conflict detection and resolution by configurable rules or administrator alerts | M | MOB-SYNC-05 | 7, C17 (mobile.conflict-rules) | Designed |
| MA4 d | Slow-network handling by prioritising | M | MOB-SYNC-06, MOB-ATT-08 | 6.5 (priority, low-bandwidth mode) | Designed |
| MA4 e | Rollback and recovery from sync failures and interruptions | M | MOB-SYNC-04, MOB-ATT-06, MOB-VIS-03 | 6.4, 6.5, 6.6 (multipart resume), 12.1 | Designed |
| MA4 f | Background sync that does not lock the device | M | MOB-SYNC-07 | 3.2, 6.5 (background sync) | Designed |
| MA4 g | Multiple sync topologies with more than one intermediary database | M | MOB-SYNC-08 | 6 (direct device-to-CCWIS sync); D20 | Gap: one topology designed |
| MA5 | Android and iOS | M | Sections 2 and 8 | 4.1, 12.3 (device matrix) | Designed |
| MA6 | Alerts with response time, call number, location and report type | M | MOB-NOTE-02, MOB-CASE-01 | C10; D15 | Conflict: locked-screen detail |
| MA7 | Reliable app interface with talk-to-text | M | MOB-VIS-05; section 8 | 4.1 (spike acceptance tests), 4.2, 12.2 | Designed |
| MA8 | All content encrypted inside the app container, not in the device file structure | M | MOB-SEC-01, MOB-SEC-06, MOB-ATT-01 | 4.4, 9 | Designed |
| MA9 | GPS, or integration with a navigation product | M | MOB-GEO-01, MOB-SAFE-03 | 4.2 (platform adapters); D22 | Designed |
| MA10 | Capture photos and videos and upload them to cases or records | M | MOB-ATT-01 to 03 | 6.3, 6.6, C7 | Designed; CCWIS must accept video |
| MA11 a | Touch targets and gestures per platform guidance | M | Section 8 | 11.4; functional specification section 8 | Designed |
| MA11 b | Camera, GPS and biometrics with permissions and fallbacks | M | Section 8; MOB-AUTH-02 | 4.2, 8.3 | Designed |
| MA11 c | Low-bandwidth mode | M | MOB-ATT-08 | 6.5 (low-bandwidth mode), 6.6 | Designed |
| MA12 | Sort and filter pending tasks by current location | M | MOB-GEO-02 | C19 | Partly designed: needs coordinates |
| MA13 | Review and edit information saved from mobile | M | MOB-VIS-07 | 6.3, 7; D5 | Conflict: 24-hour edit window |
| MA14 a | Time reporting, case notes, demographics, analytics, warnings and alerts in the field | M | MOB-VIS-01, MOB-SUM-02, MOB-SUM-04, MOB-CASE-04, MOB-CASE-05, MOB-NOTE-01 | 5.2, 6.3; D18 | Partly designed: time reporting is a gap |
| MA14 b | Online and offline modes | M | Sections 4.3, 4.11 and 6 | 3, 5, 6 | Designed |
| MA14 c | No unnecessary trips to the office | M | MOB-BRF-01, MOB-CASE-03 | 5 | Designed |
| MA14 d | Prior history, intake carried forward, documentation and assessments in the field | M | MOB-BRF-03, MOB-SUM-03, MOB-SUM-05, MOB-FORM-01 | 5.2, 6.3, C16 | Designed |
| MA14 e | Effective site visits with children and families | M | MOB-VIS-01, MOB-VIS-04, MOB-VIS-06 | 6.3 | Designed |
| MA14 f | Early warning for worker safety | M | MOB-SAFE-01, MOB-SAFE-02 | 6.3, 6.5, C14; D22 | Designed |
| MA14 g | iOS, Android and other devices (kiosks, scanners, hand-held terminals) through native apps and a responsive version | M | Sections 2 and 8; MOB-AUTH-06; MOB-ATT-05 | 4.1; D19 | Partly designed: kiosks, bar-code scanners and hand-held terminals |
| MA14 h | Common functions accessible on mobile platforms | M | Section 4 | 4.2 | Designed |
| MA14 i | Privacy and security of data on the device; a copy viewable when CCWIS is unavailable | M | Section 7; MOB-BRF-01 | 4.4, 5, 8, 9 | Designed |
| MA15 | Worker location tracking during field activities, with privacy controls and consent | M | MOB-SAFE-03, MOB-SEC-11 | 4.3, 9, C14; D22 | Designed; consent policy to decide |
| MA16 | Voice-to-text | M | MOB-VIS-05 | 4.2 (speech adapter) | Designed |
| BA264 | Record, update and track site visits (residential licensing) | M | MOB-FORM-03 | C18; D24 | Gap |
| BA305 | Paper forms in the field; scan and fill the electronic form | M | MOB-ATT-05 | 6.6 | Partly designed: filling from the scan is a platform feature |
| BA339 | Complete and sign documents on mobile devices | HD | MOB-SIG-01, MOB-SIG-02 | 6.3 (esign.sign) | Designed |
| BA447 | Document visits and contacts from the field, offline, updated when connectivity returns | M | MOB-VIS-01, MOB-SYNC-02 | 3, 6.3 | Designed |
| BA449 | Mobile web access to FCS screens; complete, sign, deliver or print FCS forms | M | MOB-SIG-01, MOB-SIG-03 | 6.3 (esign.sign); D16 | Web for the screens; conflict on printing |
| BA681 | Track when home visits are due | M | MOB-CASE-01 | 5.2 (work queue, monthly visit status) | Designed |
| BA783 | Offline repository for hotline intake while CCWIS is down | M | None | None; D21 | Gap; conflicts with Exhibit G 2.aa |
| BA784 | Manual entry of the intake received date and time when offline | M | None | None; D21 | Gap |
| BA1035 | Annotate, label and comment on pictures | M | MOB-ATT-07 | 6.3, 6.6, C20 | Designed |
| BA1037 | Text, visual and recorded audio from interviews, uploaded to the case | M | MOB-VIS-08, MOB-ATT-02 | 6.3, 6.6, C7; D23 | Designed; CCWIS must accept audio |
| BA1046 | Mobile-compatible web access to agency-specified screens in the field | M | Web; this app for field tasks | None (web) | Web |
| BA1047 | Turn-by-turn navigation to investigation locations | HD | MOB-GEO-01 | 4.2; D22 | Designed |
| BA1048 | Real-time access to current case records in the field | M | MOB-CASE-02 | 3, 6.7 | Designed: live online; the offline copy shows its age |
| BA1053 | Securely e-mail or print documents in the field | HD | MOB-SIG-03 | D16 | Conflict: printing |
| BA1056 | Enter and save data offline, with automatic sync | M | Sections 4.6 and 4.11 | 3, 6 | Designed |
| BA1072 | Immediate notification to the investigator when an emergency report arrives | M | MOB-NOTE-03 | C10; D15 | Designed |
| BA1079 | Reports read aloud | HD | MOB-VIS-09 | 4.2 | Designed |
| TA72 a | Product roadmap including mobile device support | HD | Technical documentation 12.4 | 12.4 | Designed |
| TA101 a, j | Photos, video and audio; documents on mobile devices with offline sync | M | MOB-ATT-02, MOB-BRF-03 | 5.2, 6.6, C7 | Designed; CCWIS must accept video and audio |
| TA148 b | Search with mobile access | M | MOB-CASE-03 | 5.2; search runs online | Designed |
| TA162 | Synchronized time sources | M | Technical documentation 3.2 | 3.2 (server clock offset) | Designed on the device; the server's time source is not in the repository |
| TA236 | Fully browser-based, no local client; responsive design | M | Section 9 | D1 | Conflict |
| TA237 | FIPS 140-2 or 140-3 encryption at rest, in transit and for mobile synchronization | M | MOB-SEC-07, MOB-SEC-10 | 9; D9 | Designed |
| TA276 | Offline access to case documents | HD | MOB-BRF-01, MOB-BRF-03 | 5.2, 5.3 | Designed |
| TA448 e | NIST SP 800-111 for end-user devices | M | MOB-SEC-01 | 4.4, 9 | Designed |
| TA449 | Encryption of data on any mobile device, FIPS 140-2 validated, AES | M | MOB-SEC-01, MOB-SEC-10 | 4.4, 9; D9 | Designed |
| TA495 | Contractor staff never store State data on mobile devices | M | MOB-SEC-12 | 9, 12.3 | Designed |
| TA648 | Section 508 and WCAG 2.2 AA | M | Section 8 | 12.3 | Designed |
| TA652 | Log user interface actions | M | MOB-SUM-06, MOB-SEC-08 | 4.3, 6.3, C11 | Designed |
| TA654 | Assessments and forms viewable and modifiable on a mobile device through the browser | M | Web; MOB-FORM-01 adds offline | 5.2, 6.3 (offline assessments in the app) | Web |
| TA656 | Map of assigned clients' residences | HD | MOB-GEO-03 | C19 | Partly designed: needs coordinates |
| TA658 | Every device type without loss of function | M | Web; section 8 | None (web) | Web |
| TA662 | Offline capture, automatic sync and conflict handling | HD | Sections 4.6 and 4.11 | 6, 7 | Designed |
| TA668 | Mobile data over secure standards-based REST APIs | M | MOB-SEC-07 | 6.1, 9 | Designed |
| TA674 | Responsive web design | M | None in this app | None (web) | Web |
| TA676 | Worker safety: contact the supervisor or police; supervisor sees the worker's location | HD | MOB-SAFE-02, MOB-SAFE-03 | 6.3, C14; D22 | Designed |

## Notes on the specification's traceability

- MOB-CASE-01 cites Exhibit D row "MA6 a"; Exhibit D has a row MA6 with no sub-letter.
- MOB-AUTH-01, -03, -04, -05 and MOB-SUM-01 cite Exhibit D rows (MA14 i, MA14 b, MA4 e, MA14 a) whose "Met by" entries in §10 do not list them.
- The 12 MOB-BODY requirements have no Exhibit D row: the body diagram is a requested addition (functional specification §5).
