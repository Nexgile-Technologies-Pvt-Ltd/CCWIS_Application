import type { AssessmentSummary, EnvelopeSummary } from '@/core/api/types';

/**
 * What the forms feature reads from a briefcase case (API contract §6). The field names are proposed
 * by the mobile team (API contract §1) and reuse CCWIS's own views, so the server can fill them from
 * what it already builds:
 * - `assessmentTemplates`: CatalogueFields (SourceCode/apps/web/src/app/core/api/casework-assessment-types.ts:17),
 *   the case's catalogue as both case pages list it (workflow/internal/assessment-lifecycle.ts catalogueFor).
 * - `assessments`: the core AssessmentSummary plus fields of the case assessment item
 *   (casework-assessment-types.ts:38 and CpsAssessmentRecord, cps-assessment-types.ts:2).
 * - `envelopes`: the core EnvelopeSummary (one row per signer, in signing order) plus fields of the
 *   e-sign signer and envelope rows (apps/api/src/modules/esign/internal/esign.service.ts list()).
 * All are optional: a server without C16 sends none and the screens show nothing to do.
 */
export interface CatalogueFields {
  readonly template: string;
  readonly form: string;
  readonly perChild: boolean;
  readonly noApproval?: boolean;
  readonly legacy?: boolean;
  /** Startable on this case (enabled, not legacy, offered for its program areas). */
  readonly offered?: boolean;
  readonly dueDays?: number;
}

export interface BriefcaseAssessment extends AssessmentSummary {
  readonly template?: string;
  readonly childPersonId?: string | null;
  readonly childPersonIds?: readonly string[];
  readonly result?: string | null;
  readonly submittedAt?: string | null;
  /** The supervisor's note when it was returned (casework-assessment-types.ts `decisionNote`). */
  readonly decisionNote?: string | null;
  readonly routedTo?: string | null;
}

export interface BriefcaseEnvelope extends EnvelopeSummary {
  /** The envelope's own status (`out-for-signature`, ESIGN_ENVELOPE in packages/model/src/defaults/esign.ts). */
  readonly envelopeStatus?: string;
  /** Signing order (signature.position). */
  readonly position?: number;
  /** signer-role code. */
  readonly role?: string;
  /** signature-delivery code: only `in-person` signers sign on the worker's device. */
  readonly delivery?: string;
  /** The agency's accepted methods (esign.settings `methods`, default "typed,drawn"). */
  readonly methods?: readonly string[];
}

export interface FormsCaseFields {
  readonly assessmentTemplates?: readonly CatalogueFields[];
  readonly assessments?: readonly BriefcaseAssessment[];
  readonly envelopes?: readonly BriefcaseEnvelope[];
}
