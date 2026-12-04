import type {
  ApprovalRow,
  CaseKind,
  CasePerson,
  ConflictRule,
  ContactNote,
  IntakeSummary,
  MobileSettings,
  NotificationRow,
  ReferenceTable,
  RelatedReport,
  TimerView,
  WarningView,
} from '../../../src/core/api/types';
import { DEFAULT_SETTINGS } from '../../../src/core/api/types';

/**
 * Everything the stand-in CCWIS knows (API contract §12). Synthetic users, cases and people only
 * (MOB-SEC-12). Saved as one JSON file so it survives restarts.
 */
export interface StandInUser {
  id: string;
  username: string;
  displayName: string;
  unit: string | null;
  roles: string[];
  permissions: Record<string, string>;
  /** CCWIS's optional work phone and extension (db/src/schema/authz.ts). Synthetic 555 numbers. */
  phone: string | null;
  phoneExtension: string | null;
}

export interface StandInCase {
  kind: CaseKind;
  id: string;
  version: number;
  caseNumber: string;
  caseLabel: string;
  status: 'open' | 'closed';
  statusLabel: string;
  pathway: string | null;
  workerId: string | null;
  supervisorId: string | null;
  startedAt: string;
  /** CPS: restricted cases never go to a device. Service: sealed cases never go to a device. */
  restricted: boolean;
  sealed: boolean;
  people: CasePerson[];
  /** Service cases: children in care, whose monthly visit is tracked. */
  inCarePersonIds: string[];
  /** CPS only. */
  reportReceivedAt: string | null;
  intakeSummary: IntakeSummary | null;
  relatedReports: RelatedReport[];
  warnings: WarningView[];
  timers: Omit<TimerView, 'overdue'>[];
  nextDue: { label: string; dueAt: string } | null;
  visitAddress: string | null;
  /** Users who added this case to their briefcase by hand (proposed endpoint, MOB-BRF-02). */
  addedBy: string[];
  /** Users who removed it by hand. */
  removedBy: string[];
  /** Extra fields other features add (assessments, envelopes). */
  extra: Record<string, unknown>;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export interface StandInContact extends Mutable<Omit<ContactNote, 'editable' | 'addenda' | 'author' | 'contactId'>> {
  caseKind: CaseKind;
  caseId: string;
  contactNumber: string | null;
  editableUntil: string;
  addendumOf: string | null;
  deleted: boolean;
}

/** An approval item: CCWIS's ApprovalRow plus what the server keeps about it (approval.service.ts). */
export type StandInApproval = Mutable<ApprovalRow> & {
  assigneeId: string;
  submittedById: string;
  status: 'pending' | 'approved' | 'returned';
  decidedAt?: string;
  decisionNote?: string | null;
};

export interface StandInDevice {
  deviceId: string;
  userId: string | null;
  platform: string;
  osVersion: string;
  appVersion: string;
  model: string | null;
  mdmId: string | null;
  pushToken: string | null;
  posture: unknown;
  status: 'active' | 'revoked' | 'wipe';
  /** Items waiting on the device, as it last reported them. */
  pendingCount: number | null;
  registeredAt: string;
  lastSeenAt: string;
}

export interface StandInDocument {
  id: string;
  userId: string;
  subjectType: string;
  subjectId: string;
  category: string;
  title: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  uploaded: { sha256: string; sizeBytes: number; at: string } | null;
  /** C7: an upload in parts (as CCWIS's documents.document_version multipart_upload_id). */
  multipart?: { partBytes: number; partCount: number } | null;
  complete: boolean;
  uploadToken: string;
  uploadExpiresAt: string;
  createdAt: string;
  /** CCWIS's virus scan (documents/internal/scanner.ts); a completed file is 'clean' unless set. */
  scanStatus?: 'pending' | 'clean' | 'infected';
}

export interface StandInCommandRecord {
  commandId: string;
  userId: string;
  payloadHash: string;
  result: unknown;
  at: string;
}

export interface StandInAudit {
  at: string;
  userId: string | null;
  deviceId: string | null;
  correlationId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  detail?: unknown;
}

export interface StandInSwitches {
  /** Every API call fails as if there were no network. */
  offline: boolean;
  /** The next N command batches are processed, then their responses are lost. */
  loseResponses: number;
  /** The next contact.record or contact.update is refused (422). */
  refuseNextNote: boolean;
  /** Commands answer `retry` (server error) while this is on. */
  serverErrors: boolean;
  /** Extra delay on every API call, ms (slow networks; low-bandwidth tests). */
  latencyMs: number;
  /** Server clock offset from the host clock, ms (device clock skew tests). */
  clockOffsetMs: number;
  /** Commands taken per request before answering 413, at most the contract's 25 (batch-size tests). */
  maxCommandsPerRequest: number;
  /**
   * Device tests only: the phone appearance a flow asks for, and the one the device test script has
   * set on the emulator or simulator (maestro/ci/follow-appearance.sh). The app never reads them.
   */
  appearance?: 'light' | 'dark';
  appearanceApplied?: 'light' | 'dark';
  /** The next N device registrations (POST /mobile/devices) fail with a server error. */
  failDeviceRegistrations: number;
}

export const DEFAULT_SWITCHES: StandInSwitches = {
  offline: false,
  loseResponses: 0,
  refuseNextNote: false,
  serverErrors: false,
  latencyMs: 0,
  clockOffsetMs: 0,
  maxCommandsPerRequest: 25,
  failDeviceRegistrations: 0,
};

export interface OAuthCode {
  userId: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  method: string;
  nonce: string | null;
  expiresAt: number;
}

export interface StandInState {
  schema: 1;
  agencyName: string;
  timeZone: string;
  minimumAppVersion: string;
  settings: MobileSettings;
  conflictRules: ConflictRule[];
  users: StandInUser[];
  cases: StandInCase[];
  contacts: StandInContact[];
  approvals: StandInApproval[];
  notifications: (Mutable<NotificationRow> & { userId: string })[];
  referenceData: ReferenceTable[];
  forms: { key: string; version: number; definition: unknown }[];
  devices: Record<string, StandInDevice>;
  documents: Record<string, StandInDocument>;
  commands: Record<string, StandInCommandRecord>;
  audit: StandInAudit[];
  /** Records other features keep (assessments, body diagrams, safety checks), by collection. */
  records: Record<string, Record<string, unknown>>;
  tokens: {
    access: Record<string, { userId: string; expiresAt: number }>;
    refresh: Record<string, { userId: string; expiresAt: number }>;
    codes: Record<string, OAuthCode>;
  };
  counters: Record<string, number>;
  switches: StandInSwitches;
}

export function emptyState(): StandInState {
  return {
    schema: 1,
    agencyName: 'Example County Children and Family Services (synthetic)',
    timeZone: 'America/Chicago',
    minimumAppVersion: '1.0.0',
    settings: { ...DEFAULT_SETTINGS },
    conflictRules: [],
    users: [],
    cases: [],
    contacts: [],
    approvals: [],
    notifications: [],
    referenceData: [],
    forms: [],
    devices: {},
    documents: {},
    commands: {},
    audit: [],
    records: {},
    tokens: { access: {}, refresh: {}, codes: {} },
    counters: {},
    switches: { ...DEFAULT_SWITCHES },
  };
}

export function nextNumber(state: StandInState, key: string): number {
  const n = (state.counters[key] ?? 0) + 1;
  state.counters[key] = n;
  return n;
}
