import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `mobile` (CCWIS Field mobile app; technical documentation §6, §10 C3 and Figure 13). The
 * phone keeps its own encrypted SQLite store and sends business commands that the existing services
 * run; these tables hold what the server needs for that: the device registry, the ledger of applied
 * commands (idempotency), the exception queue for refused work, and the cases a worker added to or
 * removed from their briefcase, worker safety in the field (C14: visit check-ins, emergencies and
 * location during a visit), and the child body diagrams recorded on the device (C8). `mobile.settings` and `mobile.conflict-rules` are decision tables
 * (configuration), not tables here.
 */
export const mobileSchema = pgSchema('mobile');

/**
 * A phone or tablet registered by a worker (POST /mobile/devices). The id is the one the app makes
 * on first launch. `status` is active, revoked or wipe; a revoked or wiped device is refused on every
 * mobile call and wipes its local store when it is told (MOB-SEC-03).
 */
export const device = mobileSchema
  .table(
    'device',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      /** The worker who last registered or used the device. */
      userId: uuid('user_id').notNull(),
      /** ios | android. */
      platform: text('platform').notNull(),
      osVersion: text('os_version').notNull(),
      appVersion: text('app_version').notNull(),
      model: text('model'),
      mdmId: text('mdm_id'),
      /** The native APNs or FCM token; no case data is ever sent in a push (MOB-SEC-05). */
      pushToken: text('push_token'),
      /** Compliance and attestation verdicts the app reports (MOB-SEC-04). */
      posture: jsonb('posture'),
      /** active | revoked | wipe. */
      status: text('status').notNull().default('active'),
      statusChangedAt: timestamp('status_changed_at', { withTimezone: true }),
      statusChangedBy: uuid('status_changed_by'),
      /** Items waiting on the device, when the app reports them (device administration, C12). */
      pendingCount: integer('pending_count'),
      registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
      lastContactAt: timestamp('last_contact_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [index('device_user_idx').on(t.agencyId, t.userId), tenantIsolation('device')],
  )
  .enableRLS();

/**
 * The ledger (technical documentation §6.4): one row per command CCWIS applied, written in the same
 * transaction as the change. A command id sent again with the same payload hash gets the stored
 * response (`duplicate`); with a different hash it is refused (IDEMPOTENCY_MISMATCH).
 */
export const syncCommand = mobileSchema
  .table(
    'sync_command',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      commandId: uuid('command_id').notNull(),
      deviceId: uuid('device_id').notNull(),
      /** The command type, e.g. contact.record. */
      type: text('type').notNull(),
      /** SHA-256 of the command's type, case, record id, base version and payload. */
      payloadHash: text('payload_hash').notNull(),
      /** applied. */
      result: text('result').notNull(),
      /** The result sent to the device, returned again for a duplicate. */
      response: jsonb('response').notNull(),
      recordId: uuid('record_id'),
      /** When the worker captured the item, as the device's clock read it (the envelope's capturedAt). */
      capturedAt: timestamp('captured_at', { withTimezone: true }),
    },
    (t) => [
      uniqueIndex('sync_command_command_uq').on(t.agencyId, t.userId, t.commandId),
      index('sync_command_device_idx').on(t.deviceId, t.createdAt),
      tenantIsolation('sync_command'),
    ],
  )
  .enableRLS();

/**
 * Work CCWIS refused because the worker lost access to the case while offline (technical
 * documentation §7): the device keeps the item, and a copy waits here, encrypted, for the supervisor.
 */
export const syncException = mobileSchema
  .table(
    'sync_exception',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      deviceId: uuid('device_id').notNull(),
      commandId: uuid('command_id').notNull(),
      commandType: text('command_type').notNull(),
      /** cps | service. */
      caseKind: text('case_kind'),
      caseId: uuid('case_id'),
      /** access-lost. */
      reason: text('reason').notNull(),
      /** The command envelope, AES-256-GCM encrypted with MOBILE_EXCEPTION_KEY (iv:tag:data). */
      itemEncrypted: text('item_encrypted'),
      /** What the supervisor did with it. */
      supervisorAction: text('supervisor_action'),
      resolvedAt: timestamp('resolved_at', { withTimezone: true }),
      resolvedBy: uuid('resolved_by'),
    },
    (t) => [
      uniqueIndex('sync_exception_command_uq').on(t.agencyId, t.userId, t.commandId),
      index('sync_exception_open_idx').on(t.agencyId, t.resolvedAt),
      tenantIsolation('sync_exception'),
    ],
  )
  .enableRLS();

/**
 * Cases a worker added to their briefcase (one they may read but are not assigned to) or removed
 * from it (MOB-BRF-02). Assigned open cases are in the briefcase without a row here.
 */
export const briefcaseCase = mobileSchema
  .table(
    'briefcase_case',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      /** cps | service. */
      caseKind: text('case_kind').notNull(),
      caseId: uuid('case_id').notNull(),
      /** added | removed. */
      action: text('action').notNull(),
    },
    (t) => [
      uniqueIndex('briefcase_case_uq').on(t.agencyId, t.userId, t.caseKind, t.caseId),
      tenantIsolation('briefcase_case'),
    ],
  )
  .enableRLS();

/**
 * A visit check-in from the device (C14; MOB-SAFE-01): the worker checked in to a visit on a case
 * with an expected end. The id is the one the app made. The case's supervisor when it arrived is
 * told once when the expected end passes with no check-out (`overdue_alerted_at`).
 */
export const safetyCheck = mobileSchema
  .table(
    'safety_check',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      deviceId: uuid('device_id').notNull(),
      /** cps | service. */
      caseKind: text('case_kind').notNull(),
      caseId: uuid('case_id').notNull(),
      /** The case's supervisor when the check-in arrived: the one alerted. */
      supervisorId: uuid('supervisor_id'),
      checkedInAt: timestamp('checked_in_at', { withTimezone: true }).notNull(),
      expectedEndAt: timestamp('expected_end_at', { withTimezone: true }).notNull(),
      checkedOutAt: timestamp('checked_out_at', { withTimezone: true }),
      /** The worker agreed on screen to share their location during this visit (MOB-SAFE-03). */
      locationConsent: boolean('location_consent').notNull().default(false),
      overdueAlertedAt: timestamp('overdue_alerted_at', { withTimezone: true }),
    },
    (t) => [
      index('safety_check_user_idx').on(t.agencyId, t.userId, t.checkedInAt),
      index('safety_check_supervisor_idx').on(t.agencyId, t.supervisorId, t.checkedOutAt),
      // The overdue sweep: open check-ins not yet alerted, by expected end.
      index('safety_check_overdue_idx')
        .on(t.agencyId, t.expectedEndAt)
        .where(sql`checked_out_at is null and overdue_alerted_at is null`),
      tenantIsolation('safety_check'),
    ],
  )
  .enableRLS();

/**
 * The emergency control on the device (C14; MOB-SAFE-02). The id is the one the app made; the
 * supervisor is alerted once per emergency, and later commands for it add positions.
 */
export const safetyEmergency = mobileSchema
  .table(
    'safety_emergency',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      deviceId: uuid('device_id').notNull(),
      /**
       * The visit in progress when it was raised (its check-in id), if any. No foreign key: the
       * emergency is sent without waiting for anything, so it may reach CCWIS before the check-in.
       */
      activityId: uuid('activity_id'),
      /** 911 | supervisor, or null: who the worker called from the device. */
      called: text('called'),
      /** When the worker raised it, as the device's clock read it. */
      raisedAt: timestamp('raised_at', { withTimezone: true }).notNull(),
      supervisorId: uuid('supervisor_id'),
      /** When the supervisor was told; null when no supervisor could be found. */
      alertedAt: timestamp('alerted_at', { withTimezone: true }),
    },
    (t) => [index('safety_emergency_user_idx').on(t.agencyId, t.userId), tenantIsolation('safety_emergency')],
  )
  .enableRLS();

/**
 * A position from the device (C14; MOB-SAFE-02, MOB-SAFE-03, MOB-SEC-11): during a visit the worker
 * agreed to share (`tracking`), or with an emergency. The row audit masks the coordinates.
 */
export const safetyLocation = mobileSchema
  .table(
    'safety_location',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      userId: uuid('user_id').notNull(),
      checkId: uuid('check_id').references(() => safetyCheck.id),
      emergencyId: uuid('emergency_id').references(() => safetyEmergency.id),
      /** tracking | emergency. */
      reason: text('reason').notNull(),
      /** When the device took the position. */
      recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
      latitude: doublePrecision('latitude').notNull(),
      longitude: doublePrecision('longitude').notNull(),
      /** Metres, as the device reports it. */
      accuracyM: doublePrecision('accuracy_m'),
    },
    (t) => [
      index('safety_location_check_idx').on(t.checkId, t.recordedAt),
      index('safety_location_emergency_idx').on(t.emergencyId, t.recordedAt),
      check('safety_location_owner_check', sql`check_id is not null or emergency_id is not null`),
      tenantIsolation('safety_location'),
    ],
  )
  .enableRLS();

/**
 * A child body diagram (technical documentation §11.2; C8; MOB-BODY): markers on versioned outlines,
 * owned by one contact note and one child. The id is the one the app made. A correction is a new
 * diagram naming the one it replaces (`previous_id`), which is kept; a diagram is corrected once.
 * Its photos and rendered PDF are documents in the restricted `injury-media` category whose index
 * fields name the marker or the diagram (body-diagram-id, marker-id).
 */
export const bodyDiagram = mobileSchema
  .table(
    'body_diagram',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      deviceId: uuid('device_id').notNull(),
      /** cps | service: which table the case and the note are in. */
      caseKind: text('case_kind').notNull(),
      caseId: uuid('case_id').notNull(),
      /** investigation.contact or casework.case_contact, by case kind. */
      contactId: uuid('contact_id').notNull(),
      childPersonId: uuid('child_person_id').notNull(),
      /** submitted (the app sends a diagram when its note is finished). */
      status: text('status').notNull().default('submitted'),
      noVisibleInjuries: boolean('no_visible_injuries').notNull(),
      /** The diagram this one corrects; null for the first. */
      previousId: uuid('previous_id'),
      /** When the worker captured it, as the device's clock read it. */
      capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      index('body_diagram_contact_idx').on(t.agencyId, t.contactId, t.childPersonId),
      // One correction per diagram (MOB-BODY-08): a second one is a version conflict.
      uniqueIndex('body_diagram_previous_uq')
        .on(t.previousId)
        .where(sql`previous_id is not null`),
      tenantIsolation('body_diagram'),
    ],
  )
  .enableRLS();

/** One injury marked on a diagram (technical documentation §11.2, §11.3). The id is the device's. */
export const bodyMarker = mobileSchema
  .table(
    'body_marker',
    {
      ...standardColumns,
      agencyId: agencyIdColumn().references(() => agency.id),
      diagramId: uuid('diagram_id')
        .notNull()
        .references(() => bodyDiagram.id),
      /** The outline and its version, so a redrawn outline never moves an old marker. */
      outlineId: text('outline_id').notNull(),
      outlineVersion: integer('outline_version').notNull(),
      /** front | back | left | right | head. */
      view: text('view').notNull(),
      /** Position on the outline, 0 to 1 of its width and height. */
      x: doublePrecision('x').notNull(),
      y: doublePrecision('y').notNull(),
      /** Code value from `injury-area`. */
      region: text('region').notNull(),
      /** Code values from `injury-characteristic`. */
      types: text('types').array().notNull(),
      lengthCm: doublePrecision('length_cm'),
      widthCm: doublePrecision('width_cm'),
      colour: text('colour'),
      pattern: text('pattern'),
      count: integer('count'),
      description: text('description'),
      childStatement: text('child_statement'),
      caregiverExplanation: text('caregiver_explanation'),
      observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
      observedBy: uuid('observed_by').notNull(),
      /** The marker's photos: documents in the injury-media category. */
      photoIds: uuid('photo_ids').array().notNull().default([]),
    },
    (t) => [index('body_marker_diagram_idx').on(t.diagramId), tenantIsolation('body_marker')],
  )
  .enableRLS();
