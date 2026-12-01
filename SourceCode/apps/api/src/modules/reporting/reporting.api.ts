import { eventName } from '@ccwis/contracts';

/** Public contract of the `reporting` module (federal extracts; ADR-006; increment 31). */
export const AFCARS_RUN_RECORD = 'reporting.afcars-run';
/** Increment 159: an NYTD file (45 CFR 1356.80–1356.86). */
export const NYTD_RUN_RECORD = 'reporting.nytd-run';
export const QA_CYCLE_RECORD = 'reporting.qa-cycle';

/**
 * Increment 166: the director approved an AFCARS file (payload: runId, periodStart, periodEnd and
 * the frozen file's id, or null when no file could be built), and a transmission receipt was
 * recorded (runId, outcome). Consumed by the `afcars-file` adapter.
 */
export const AFCARS_EVENTS = {
  approved: eventName('reporting', 'AfcarsRun', 'Approved'),
  receiptRecorded: eventName('reporting', 'AfcarsRun', 'ReceiptRecorded'),
} as const;
/** Increment 163: one sampled case's review (assigned, submitted, approved or returned). */
export const QA_REVIEW_RECORD = 'reporting.qa-review';
