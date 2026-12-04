/**
 * Mobile API shapes (Documents/Mobile App/API_CONTRACT.md). Record shapes reuse CCWIS's existing
 * views (API contract §6): PersonSummary (apps/web/src/app/core/api/common-types.ts), ContactNote and
 * ContactNoteSettings (apps/web/src/app/shared/contact-notes/contact-note.ts), ApprovalRow
 * (core/api/queue-types.ts), CodeValue (core/api/cps-types.ts).
 */
import type { ErrorDetail } from '../shared';
import type { RichNote } from '../domain/contact-note-schema';

export type CaseKind = 'cps' | 'service';

export interface CodeValue {
  readonly key: string;
  readonly label: string;
}

export interface PersonSummary {
  readonly id: string;
  readonly personNumber: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string | null;
  readonly sex: string | null;
  readonly county: string | null;
}

/** Proposed mobile additions to a person on a case (MOB-SUM-02, MOB-BRF-03). */
export interface CasePersonDetail {
  readonly addresses?: readonly {
    readonly line: string;
    readonly city: string | null;
    readonly state: string | null;
    readonly postalCode: string | null;
    /** Confidential addresses are marked (MOB-SUM-02). */
    readonly confidential: boolean;
    readonly current: boolean;
    /** C19 (MOB-GEO-02, MOB-GEO-03): where the address is, when CCWIS knows; never for a confidential one. */
    readonly latitude?: number | null;
    readonly longitude?: number | null;
  }[];
  readonly phones?: readonly { readonly number: string; readonly kind: string | null }[];
  /** A person photo, only where the person-photo category is permitted (MOB-SUM-02). */
  readonly photoDocumentId?: string | null;
  readonly alerts?: readonly WarningView[];
}

export interface CasePerson extends CasePersonDetail {
  readonly personId: string;
  readonly roles: readonly string[];
  readonly person: PersonSummary | null;
}

export interface ContactNote {
  readonly id: string;
  readonly contactId: string;
  readonly type: string;
  readonly purposes: string[];
  readonly occurredAt: string;
  readonly endedAt: string | null;
  readonly location: string | null;
  readonly locationCode: string | null;
  readonly direction: string | null;
  readonly completed: boolean;
  readonly travelMinutes: number | null;
  readonly participantPersonIds: string[];
  readonly subjectPersonIds: string[];
  readonly otherPersons: { name: string; role?: string }[];
  readonly childSeenAlone: boolean;
  readonly inResidence?: boolean;
  readonly narrative: string;
  readonly notes: RichNote | null;
  readonly source: string;
  readonly pinned: boolean;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly updatedAt: string;
  readonly version: number;
  readonly author: { name: string; unit: string | null; roles: string[] };
  readonly editable: boolean;
  readonly addenda: { id: string; narrative: string; createdAt: string; createdBy: string; authorName?: string }[];
}

export interface ContactNoteSettings {
  readonly required: string[];
  readonly autosaveSeconds: number;
  readonly pageSize: number;
}

export interface TimerView {
  readonly key: string;
  readonly label: string;
  readonly dueAt: string;
  readonly overdue: boolean;
}

export interface WarningView {
  readonly kind: string;
  readonly label: string;
  readonly detail: string | null;
  readonly personId?: string | null;
}

export interface RelatedReport {
  readonly id: string;
  readonly reportNumber: string;
  readonly receivedAt: string;
  readonly decision: string | null;
  readonly caseNumber: string | null;
  readonly people: readonly string[];
}

export interface IntakeSummary {
  readonly reportNumber: string;
  readonly receivedAt: string;
  readonly narrative: string | null;
  readonly allegations: readonly { victimName: string; maltreatment: string; maltreatorName: string | null }[];
  readonly responseLabel: string | null;
}

export interface MonthlyVisit {
  readonly personId: string;
  readonly month: string;
  readonly visitedThisMonth: boolean;
  readonly alert?: boolean;
  readonly inResidenceThisMonth: boolean;
  readonly lastVisitAt: string | null;
}

export interface AssessmentSummary {
  readonly id: string;
  readonly formKey: string;
  readonly formVersion: number;
  readonly label: string;
  readonly status: string;
  readonly version: number;
  readonly answers: Record<string, unknown> | null;
  readonly updatedAt: string;
}

export interface EnvelopeSummary {
  readonly id: string;
  readonly signerId: string;
  readonly title: string;
  readonly documentId: string;
  readonly sha256: string;
  readonly signerName: string;
  readonly status: string;
}

export interface CaseUser {
  readonly id: string;
  readonly name: string;
  readonly phone?: string | null;
  readonly phoneExtension?: string | null;
}

/** One case in the briefcase (API contract §6). */
export interface BriefcaseCase {
  readonly kind: CaseKind;
  readonly id: string;
  readonly version: number;
  readonly caseNumber: string;
  readonly caseLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly pathway: string | null;
  /** Phone and extension are CCWIS's optional work phone (db/src/schema/authz.ts `phone`, `phone_extension`). */
  readonly worker: CaseUser | null;
  readonly supervisor: CaseUser | null;
  readonly startedAt: string;
  readonly nextDue: { label: string; dueAt: string } | null;
  readonly people: readonly CasePerson[];
  readonly contacts: readonly ContactNote[];
  readonly contactSettings: ContactNoteSettings;
  readonly contactPurposes: readonly string[];
  readonly timers: readonly TimerView[];
  readonly intakeSummary: IntakeSummary | null;
  readonly relatedReports: readonly RelatedReport[];
  readonly warnings: readonly WarningView[];
  readonly expiresAt: string;
  /** Service cases: monthly caseworker visit status (CaseContactsView.visits). */
  readonly visits?: readonly MonthlyVisit[];
  /** CPS cases: when the report was received (BEFORE_REPORT). */
  readonly reportReceivedAt?: string | null;
  /** Assessments in progress (MOB-BRF-03; needs C16). */
  readonly assessments?: readonly AssessmentSummary[];
  /** E-signature envelopes sent to the device before going offline (MOB-SIG-02). */
  readonly envelopes?: readonly EnvelopeSummary[];
  /** The visit address for navigation (MOB-GEO-01). */
  readonly visitAddress?: string | null;
}

export interface ApprovalRow {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly title: string;
  readonly summary: string;
  readonly submittedAt: string;
  readonly dueAt: string | null;
  readonly ownSubmission: boolean;
  readonly link: string;
  readonly submittedByName?: string;
  readonly within?: { readonly hours: number; readonly reason: string; readonly by: string } | null;
  readonly subjectType?: string;
  readonly subjectId?: string;
}

/** CCWIS's NotificationView (apps/api/src/modules/notify/internal/inbox.service.ts). */
export interface NotificationRow {
  readonly id: string;
  readonly type: string;
  readonly typeLabel: string;
  readonly source: string;
  readonly priority: string;
  readonly subject: string;
  readonly body: string;
  readonly recordType: string | null;
  readonly recordId: string | null;
  readonly recordLabel: string | null;
  readonly link: string;
  readonly dueAt: string | null;
  readonly receivedAt: string;
  readonly read: boolean;
  readonly readAt: string | null;
}

export interface MobileSettings {
  readonly offlineWindowHours: number;
  readonly historyDays: number;
  readonly maxFilesBytes: number;
  /** C7: the largest single file the agency lets the app attach (mobile.settings upload-max-bytes). */
  readonly uploadMaxBytes: number;
  readonly caseWarnCount: number;
  readonly inactivityLockSeconds: number;
  readonly backgroundLockSeconds: number;
  readonly foregroundSyncSeconds: number;
  readonly probeTimeoutSeconds: number;
  readonly backoffMinSeconds: number;
  readonly backoffMaxSeconds: number;
  readonly clockWarnSeconds: number;
  readonly batchMaxCommands: number;
  readonly batchMaxBytes: number;
  readonly requestTimeoutSeconds: number;
  readonly lowBandwidthKbps: number;
}

/** Defaults from the specification and the API contract §5 (placeholders marked there). */
export const DEFAULT_SETTINGS: MobileSettings = {
  offlineWindowHours: 72,
  historyDays: 90,
  maxFilesBytes: 2147483648,
  uploadMaxBytes: 26214400,
  caseWarnCount: 100,
  inactivityLockSeconds: 300,
  backgroundLockSeconds: 60,
  foregroundSyncSeconds: 120,
  probeTimeoutSeconds: 5,
  backoffMinSeconds: 5,
  backoffMaxSeconds: 900,
  clockWarnSeconds: 120,
  batchMaxCommands: 25,
  batchMaxBytes: 1048576,
  requestTimeoutSeconds: 30,
  lowBandwidthKbps: 64,
};

export interface Session {
  readonly userId: string;
  readonly displayName: string;
  readonly agencyName: string;
  readonly roles: readonly string[];
  readonly permissions: Readonly<Record<string, string>>;
  readonly timeZone: string;
}

export interface BootstrapResponse {
  readonly session: Session;
  readonly settings: MobileSettings;
  readonly minimumAppVersion: string;
  readonly referenceData: readonly { key: string; version: number }[];
  readonly device: { status: 'active' | 'revoked' | 'wipe' };
  /** Conflict rules per record type and field (`mobile.conflict-rules`, C17). */
  readonly conflictRules?: readonly ConflictRule[];
}

export type ConflictRuleAction = 'server-wins' | 'worker-chooses' | 'alert-admin';
export interface ConflictRule {
  readonly recordType: string;
  readonly field: string | '*';
  readonly action: ConflictRuleAction;
}

export interface ReferenceTable {
  readonly key: string;
  readonly version: number;
  readonly values: readonly CodeValue[];
}

export interface BriefcaseResponse {
  readonly asOf: string;
  readonly cases: readonly BriefcaseCase[];
  readonly approvals: readonly ApprovalRow[];
  readonly notifications: readonly NotificationRow[];
  /** Code tables the screens use, with versions (MOB-BRF-04). */
  readonly referenceData?: readonly ReferenceTable[];
  /** Form definitions with decision tables resolved (MOB-BRF-04, MOB-FORM-01). */
  readonly forms?: readonly { key: string; version: number; definition: unknown }[];
}

export interface ChangesRequest {
  readonly held: {
    readonly cases: readonly { kind: CaseKind; id: string; version: number }[];
    readonly contacts: readonly { id: string; version: number }[];
    readonly referenceData: readonly { key: string; version: number }[];
    /** Proposed (MOB-BRF-04): form definitions held, so new versions arrive without a full briefcase. */
    readonly forms?: readonly { key: string; version: number }[];
  };
}

export interface ChangesResponse {
  readonly cases: readonly BriefcaseCase[];
  readonly removedCases: readonly { kind: CaseKind; id: string; reason: string }[];
  readonly contacts: readonly (ContactNote & { caseKind: CaseKind; caseId: string })[];
  readonly removedContacts: readonly string[];
  readonly referenceData: readonly ReferenceTable[];
  /** Proposed (MOB-BRF-04): form definitions whose version changed. */
  readonly forms?: readonly { key: string; version: number; definition: unknown }[];
  readonly approvals?: readonly ApprovalRow[];
  readonly notifications?: readonly NotificationRow[];
}

export type CommandType =
  | 'contact.record'
  | 'contact.update'
  | 'contact.revise'
  | 'assessment.save'
  | 'assessment.submit'
  | 'esign.sign'
  | 'body-diagram.save'
  | 'file.attach'
  | 'file.complete'
  | 'file.annotate'
  | 'record.viewed'
  | 'ui.event'
  | 'safety.check-in'
  | 'safety.check-out'
  | 'location.track'
  | 'inspection.save';

/** Command envelope (Spec, tech §6.2). */
export interface CommandEnvelope {
  readonly commandId: string;
  readonly type: CommandType;
  readonly deviceSeq: number;
  readonly caseRef: { kind: CaseKind; id: string } | null;
  readonly recordId: string | null;
  readonly dependsOn: readonly string[];
  readonly baseVersion: number | null;
  readonly capturedAt: string;
  readonly deviceClockOffsetMs: number;
  readonly payload: unknown;
}

export interface ApiErrorBody {
  readonly code: string;
  readonly message: string;
  readonly details: readonly ErrorDetail[];
  readonly correlationId: string;
}

export type CommandResultKind =
  | 'applied'
  | 'duplicate'
  | 'dependency-pending'
  | 'conflict'
  | 'rejected'
  | 'forbidden'
  | 'not-found'
  | 'retry';

export interface CommandResult {
  readonly commandId: string;
  readonly result: CommandResultKind;
  readonly record?: { id: string; version: number; contactNumber?: string; [k: string]: unknown };
  readonly error?: ApiErrorBody;
  /** "access-lost" when the case was reassigned, closed, sealed or restricted (API contract §8.3). */
  readonly reason?: 'access-lost';
}

export interface CommandsResponse {
  readonly results: readonly CommandResult[];
}

export interface DeviceRegistration {
  readonly deviceId: string;
  readonly platform: 'ios' | 'android';
  readonly osVersion: string;
  readonly appVersion: string;
  readonly model: string | null;
  readonly mdmId: string | null;
  readonly pushToken: string | null;
  /** Compliance and attestation verdicts (MOB-SEC-04). */
  readonly posture?: {
    readonly passcodeSet: boolean;
    readonly rooted: boolean | null;
    readonly attestation: string | null;
  };
  /** Items still waiting on the device to reach CCWIS, for the supervisors' device list (C12). */
  readonly pendingCount?: number | null;
}

export interface SearchHit {
  readonly type: 'person' | 'report' | 'case' | 'provider' | 'document';
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly caseKind?: CaseKind;
  readonly onDevice?: boolean;
}
