import { eventName } from '@ccwis/contracts';

/** Public contract of the `investigation` module (CPS-IR stages 3–12, CPS-AR stages 3–10). */
export const INVESTIGATION_RECORD = 'investigation';
/** Decision table routing a pathway to its case workflow (product default `cps.case-workflow`). */
export const CASE_WORKFLOW_TABLE = 'cps.case-workflow';
export const CASE_REQUEST_WORKFLOW = 'cps-ir.case-request';

export const INVESTIGATION_EVENTS = {
  opened: eventName('investigation', 'Investigation', 'Opened'),
  accepted: eventName('investigation', 'Investigation', 'Accepted'),
  contactRecorded: eventName('investigation', 'Contact', 'Recorded'),
  completionRequested: eventName('investigation', 'Investigation', 'CompletionRequested'),
  completed: eventName('investigation', 'Investigation', 'Completed'),
  cancelled: eventName('investigation', 'Investigation', 'Cancelled'),
  appealAssigned: eventName('investigation', 'Appeal', 'Assigned'),
  appealDecided: eventName('investigation', 'Appeal', 'Decided'),
  expunged: eventName('investigation', 'Investigation', 'Expunged'),
  /** Increment 172: an appeal stage, finalization or expungement of one allegation. */
  allegationAppealed: eventName('investigation', 'Allegation', 'Appealed'),
  allegationExpunged: eventName('investigation', 'Allegation', 'Expunged'),
} as const;

/**
 * Increment 172 (CJAMS SuperUserExpungement "special user"): reads expunged records and the
 * allegation types kept after expungement (cps-ir.expunged-retained-types), and may ask search to
 * show expunged cases. No product role holds it.
 */
export const INVESTIGATION_EXPUNGED_READ = 'investigation.expunged.read';

/** Completion prerequisites (prototype stage 10), checked live and enforced as workflow guards. */
export interface Prerequisite {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
  /** Increment 154: shown on the checklist, never required (CJAMS item without an asterisk). */
  readonly optional?: boolean;
}

/**
 * CCWIS Field mobile app (technical documentation §5.1, §6.3, C4): CPS cases for the briefcase and
 * contact notes from the device, implementing FieldCaseSource (common/field-work.ts).
 */
export const INVESTIGATION_FIELD = Symbol('INVESTIGATION_FIELD');
