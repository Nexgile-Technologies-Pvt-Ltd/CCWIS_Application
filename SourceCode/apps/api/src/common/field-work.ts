import type { ActorContext, Tx } from '../infrastructure/unit-of-work.js';

/**
 * The field work a case module offers the CCWIS Field mobile app (technical documentation §5, §6.3;
 * Documents/Mobile App/API_CONTRACT.md §6–§8). The investigation module (CPS cases) and the casework
 * module (service cases) each implement it with their own services, rules and access checks; the
 * mobile module only routes to them. Shapes follow the API contract, which reuses CCWIS's views.
 */
export type FieldCaseKind = 'cps' | 'service';

export interface FieldUser {
  readonly id: string;
  readonly name: string;
  /** The user's optional work phone (authz.app_user phone, phone_extension). */
  readonly phone?: string | null;
  readonly phoneExtension?: string | null;
}

export interface FieldPerson {
  readonly personId: string;
  readonly roles: readonly string[];
  readonly person: {
    readonly id: string;
    readonly personNumber: string;
    readonly givenName: string;
    readonly familyName: string;
    readonly birthDate: string | null;
    readonly sex: string | null;
    readonly county: string | null;
  } | null;
  readonly alerts?: readonly FieldWarning[];
  /** MOB-BRF-03, MOB-SUM-02: the person card's current address (one line) and phones. */
  readonly addresses?: readonly FieldAddress[];
  readonly phones?: readonly { readonly number: string; readonly kind: string | null }[];
  /** A person photo, only for a user the person-photo category allows (the person card's rule). */
  readonly photoDocumentId?: string | null;
}

export interface FieldAddress {
  /** The address on one line, as the person card shows it. */
  readonly line: string;
  readonly city: string | null;
  readonly state: string | null;
  readonly postalCode: string | null;
  readonly confidential: boolean;
  readonly current: boolean;
  /** C19 (MOB-GEO-02, MOB-GEO-03): where the address is, when known; never for a confidential one. */
  readonly latitude?: number | null;
  readonly longitude?: number | null;
}

/** The person card facts the phone shows (the person module's PersonCardFacts, by shape). */
export interface FieldCard {
  readonly personId: string;
  readonly photoDocumentId: string | null;
  readonly phones: readonly { readonly type: string | null; readonly value: string }[];
  readonly address: string | null;
  readonly addressConfidential: boolean;
}

/**
 * A person's contact details for the phone, from the case's person card (MOB-BRF-03, MOB-SUM-02):
 * the current address, already left out when it is confidential and the user may not see it, the
 * phones and the photo the person-photo category allows.
 */
export function fieldContactDetails(
  card: FieldCard | undefined,
  at?: { readonly latitude: number; readonly longitude: number },
): Pick<FieldPerson, 'addresses' | 'phones' | 'photoDocumentId'> {
  if (!card) return { addresses: [], phones: [], photoDocumentId: null };
  return {
    addresses: card.address
      ? [
          {
            line: card.address,
            city: null,
            state: null,
            postalCode: null,
            confidential: card.addressConfidential,
            current: true,
            latitude: card.addressConfidential ? null : (at?.latitude ?? null),
            longitude: card.addressConfidential ? null : (at?.longitude ?? null),
          },
        ]
      : [],
    phones: card.phones.map((p) => ({ number: p.value, kind: p.type })),
    photoDocumentId: card.photoDocumentId,
  };
}

/** MOB-SUM-04: the health records a person's alerts show on the phone (health-record-type keys). */
export const HEALTH_ALERT_TYPES = ['allergy', 'medication', 'condition'] as const;
/** The kind of a health alert; the briefcase audits each case that carries one (person.sensitive-viewed). */
export const HEALTH_ALERT_KIND = 'health';

/** A person's current health records as alerts: the record type's label and its description. */
export function healthAlerts(
  personId: string,
  records: readonly { readonly type: string; readonly description: string }[] | undefined,
  labels: Readonly<Record<string, string>>,
): FieldWarning[] {
  return (records ?? []).map((r) => ({
    kind: HEALTH_ALERT_KIND,
    label: labels[r.type] ?? r.type,
    detail: r.description,
    personId,
  }));
}

export interface FieldWarning {
  readonly kind: string;
  readonly label: string;
  readonly detail: string | null;
  readonly personId?: string | null;
}

export interface FieldTimer {
  readonly key: string;
  readonly label: string;
  readonly dueAt: string;
  readonly overdue: boolean;
}

/** One note as contactNoteViews (common/contact-note-view.ts) shapes it. */
export type FieldContactNote = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly occurredAt: string;
};

/** A template the case's assessment catalogue lists (workflow catalogueFor; API contract §6). */
export interface FieldAssessmentTemplate {
  readonly template: string;
  readonly form: string;
  readonly perChild: boolean;
  readonly noApproval: boolean;
  readonly legacy: boolean;
  /** Startable on this case: enabled, not legacy, offered for its program areas. */
  readonly offered: boolean;
  readonly dueDays: number;
}

/** An assessment of the case (not deleted), with the answers and the form version they were given on. */
export interface FieldAssessment {
  readonly id: string;
  readonly template: string;
  readonly label: string;
  readonly formKey: string;
  /** 0 when the stored answers cannot be read (then `answers` is null). */
  readonly formVersion: number;
  readonly status: string;
  readonly version: number;
  readonly answers: Readonly<Record<string, unknown>> | null;
  readonly childPersonId: string | null;
  readonly childPersonIds: readonly string[];
  readonly result: string | null;
  readonly submittedAt: string | null;
  readonly decisionNote: string | null;
  readonly routedTo: string | null;
  readonly updatedAt: string;
}

/** One signer of an envelope out for signature or signed, in signing order (module esign). */
export interface FieldEnvelopeSigner {
  /** The envelope. */
  readonly id: string;
  readonly signerId: string;
  readonly title: string;
  readonly documentId: string;
  /** The SHA-256 of the document the envelope was made for. */
  readonly sha256: string;
  readonly signerName: string;
  /** The signer's status: pending or signed. */
  readonly status: string;
  readonly envelopeStatus: string;
  readonly position: number;
  readonly role: string;
  readonly delivery: string;
  /** The agency's accepted signature methods (esign.settings `methods`). */
  readonly methods: readonly string[];
}

/** A case as the phone holds it; the mobile module adds `version` and `expiresAt`. */
export interface FieldCase {
  readonly kind: FieldCaseKind;
  readonly id: string;
  readonly caseNumber: string;
  readonly caseLabel: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly pathway: string | null;
  readonly worker: FieldUser | null;
  readonly supervisor: FieldUser | null;
  readonly startedAt: string;
  readonly nextDue: { readonly label: string; readonly dueAt: string } | null;
  readonly people: readonly FieldPerson[];
  readonly contacts: readonly FieldContactNote[];
  readonly contactSettings: {
    readonly required: readonly string[];
    readonly autosaveSeconds: number;
    readonly pageSize: number;
  };
  readonly contactPurposes: readonly string[];
  readonly timers: readonly FieldTimer[];
  readonly intakeSummary: {
    readonly reportNumber: string;
    readonly receivedAt: string;
    readonly narrative: string | null;
    readonly allegations: readonly {
      readonly victimName: string;
      readonly maltreatment: string;
      readonly maltreatorName: string | null;
    }[];
    readonly responseLabel: string | null;
  } | null;
  readonly relatedReports: readonly {
    readonly id: string;
    readonly reportNumber: string;
    readonly receivedAt: string;
    readonly decision: string | null;
    readonly caseNumber: string | null;
    readonly people: readonly string[];
  }[];
  readonly warnings: readonly FieldWarning[];
  /** Service cases: the monthly caseworker visit status (CaseContactsView.visits). */
  readonly visits?: readonly unknown[];
  /** CPS cases: when the report was received (contacts may not be earlier). */
  readonly reportReceivedAt?: string | null;
  /** The case's assessment catalogue and its assessments (C16). */
  readonly assessmentTemplates?: readonly FieldAssessmentTemplate[];
  readonly assessments?: readonly FieldAssessment[];
  /** Service cases: the envelopes whose in-person signatures the user collects (module esign). */
  readonly envelopes?: readonly FieldEnvelopeSigner[];
}

/** Why a case the device holds is no longer in the briefcase (API contract §7). */
export type FieldRemovalReason = 'deleted' | 'closed' | 'restricted' | 'sealed' | 'reassigned';

/** What a command returns to the device (API contract §8.3 `record`). */
export interface FieldRecord {
  readonly id: string;
  readonly version: number;
  readonly contactNumber?: string;
  readonly [extra: string]: unknown;
}

/**
 * Runs inside the change's own transaction, after the change, with the saved record: the mobile
 * module writes its ledger row there, so the row and the change commit together (technical
 * documentation §6.4). The actor passed with it carries the device command (ActorContext.device).
 */
export type FieldCommit = (tx: Tx, record: FieldRecord) => Promise<void>;

/** The same actor, with `commit` as the device command's in-transaction step. */
export function committing(actor: ActorContext, commit: (tx: Tx) => Promise<void>): ActorContext {
  if (!actor.device) throw new Error('A field command needs the device command on the actor');
  return { ...actor, device: { ...actor.device, inTransaction: commit } };
}

/**
 * The actor for a field change whose in-transaction step reads the saved record (`read`) and hands
 * it to `commit`, and the record that step read once the change has committed.
 */
export function savingRecord(
  actor: ActorContext,
  commit: FieldCommit,
  read: (tx: Tx) => Promise<FieldRecord>,
): { actor: ActorContext; record: () => FieldRecord } {
  let saved: FieldRecord | null = null;
  return {
    actor: committing(actor, async (tx) => {
      saved = await read(tx);
      await commit(tx, saved);
    }),
    record: (): FieldRecord => {
      if (!saved) throw new Error('The field change was not saved');
      return saved;
    },
  };
}

export interface FieldCaseSource {
  readonly kind: FieldCaseKind;
  /**
   * Open cases the user is assigned to work and may hold offline (technical documentation §5.1):
   * the CPS worker of an open, unrestricted case; the family worker of an open, unsealed service case.
   */
  assignedCaseIds(actor: ActorContext): Promise<string[]>;
  /**
   * Why the user may not hold the case offline any more, or null when they may: assigned (or added
   * and still readable), open, not restricted or sealed. `added` is true when the worker added it.
   */
  offlineRefusal(
    actor: ActorContext,
    id: string,
    caps: readonly string[],
    added: boolean,
  ): Promise<FieldRemovalReason | null>;
  /**
   * Worker safety (C14): the case's supervisor, who is alerted about a visit on it, or null when the
   * case does not exist. A visit's alert never depends on the worker's access to the case.
   */
  caseSupervisor(actor: ActorContext, id: string): Promise<{ supervisorId: string } | null>;
  /** The supervisor of each open case the user is assigned to work (one entry per case). */
  assignedSupervisors(actor: ActorContext): Promise<string[]>;
  /**
   * A child body diagram (C8; technical documentation §11.5): refuses one the user may not record on
   * this case. The case's work rule applies, the note must be on this case (not an addendum) and the
   * child one of the case's people.
   */
  assertBodyDiagram(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    childPersonId: string,
    caps: readonly string[],
  ): Promise<void>;
  /** The case for the phone. The caller checked offlineRefusal first. */
  fieldCase(actor: ActorContext, id: string, caps: readonly string[], historyFrom: Date): Promise<FieldCase>;
  /**
   * Contact notes: the existing services and their validation, with the device's id (C4). The
   * payload is the existing request body. `commit` runs in the change's transaction.
   */
  recordContact(
    actor: ActorContext,
    caseId: string,
    payload: unknown,
    caps: readonly string[],
    contactId: string,
    commit: FieldCommit,
  ): Promise<FieldRecord>;
  updateContact(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    payload: unknown,
    expectedVersion: number,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord>;
  reviseContact(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord>;
  /**
   * Assessments (C16), through the case type's assessment service and its validation. With
   * `baseVersion` null the payload is the create body and the assessment gets the device's id;
   * otherwise it is the change body for a draft or returned assessment at that version.
   */
  saveAssessment(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    payload: unknown,
    baseVersion: number | null,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord>;
  /** Sends a draft or returned assessment to the supervisor (or completes it); the send body. */
  submitAssessment(
    actor: ActorContext,
    caseId: string,
    assessmentId: string,
    payload: unknown,
    caps: readonly string[],
    commit: FieldCommit,
  ): Promise<FieldRecord>;
}
