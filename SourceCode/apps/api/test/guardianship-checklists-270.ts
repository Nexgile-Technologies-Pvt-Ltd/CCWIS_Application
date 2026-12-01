import { expect } from 'vitest';
import { stepMap } from './guardianship-steps-268.js';

type Check = { key: string; met: boolean; required: boolean; manual: boolean; endsOnSave: boolean };
type G = {
  documents: {
    disclosure: {
      answers: Record<string, unknown> | null;
      derived: { key: string; value: string; detail: string }[];
      prefill: { disclosureOn: string; planningMeetingOn: string | null; successorGuardian: string | null };
    };
    closing: { completedOn: string | null; homeStudyConfirmed: boolean; checks: Check[] };
  };
};

/** Increment 270 (GAP2-8): items 1-5 from the records, the date of the first save, the application's meeting. */
export function expectDisclosureDerived(g: G, today: string, planningMeetingOn: string): void {
  const d = g.documents.disclosure;
  expect(d.derived.map((x) => [x.key, x.value])).toEqual([
    ['committedSixMonths', 'yes'],
    ['providerApproved', 'yes'],
    ['under18', 'yes'],
    ['reunificationRuledOut', 'yes'],
    ['adoptionRuledOut', 'yes'],
  ]);
  expect(d.derived[0]!.detail).toMatch(/^\d+ months with the guardian's home \(6 needed\)$/);
  expect(d.prefill).toMatchObject({ disclosureOn: today, planningMeetingOn });
  // The worker's "No" on a system item is replaced by the records' answer; the date is the first save's.
  expect(d.answers).toMatchObject({ committedSixMonths: 'yes', disclosureOn: today });
}

/** Increment 270 (GAP2-19, GAP3-9): the five closing items, who ticks them and which are required. */
export function closingMap(g: G): Record<string, [boolean, boolean, boolean, boolean]> {
  return Object.fromEntries(
    g.documents.closing.checks.map((c) => [c.key, [c.met, c.required, c.manual, c.endsOnSave]]),
  );
}

/** Increment 270 (Q6, GAP2-19): before the court's order and the exit, only items 4-5 are met. */
export function expectClosingBeforeCourt(g: G): void {
  expect(closingMap(g)).toEqual({
    'home-study': [false, true, true, false],
    'court-award': [false, true, false, false],
    'removals-ended': [false, true, false, false],
    'arrangements-ended': [true, false, false, false],
    'logs-ended': [true, false, false, false],
  });
}

/**
 * Increment 270 (Q6, GAP3-9): saving the closing checklist granted the guardianship (status, order
 * date, the worker's tick, today's save) and unlocked the Subsidy rate step (gap-step-order v2).
 */
export function expectGranted(
  g: G & Record<string, unknown>,
  view: Parameters<typeof stepMap>[0] & { rail: { monthsWithGuardian: number | null } },
  orderedOn: string,
  today: string,
): void {
  expect(g).toMatchObject({
    status: 'finalised',
    finalisedOn: orderedOn,
    relationship: ['relative', 'foster-parent'],
    homeStudyConfirmed: true,
  });
  expect(g.documents.closing.completedOn).toBe(today);
  expect(g.documents.closing.checks.every((c) => c.met)).toBe(true);
  // Increment 275: the Subsidy rate step has its page (finance's step source): open, nothing saved yet.
  expect(stepMap(view)).toMatchObject({ closing: ['saved', null], 'subsidy-rate': ['not-started', null] });
  expect(view.steps.find((x) => x.key === 'subsidy-rate')).toMatchObject({ locked: false });
  // Months with the guardian still count after the exit (start to the placement's end).
  expect(view.rail.monthsWithGuardian).toBeGreaterThanOrEqual(6);
}

/** The fields of a refused request (422 details), in order. */
export const fieldsOf = (body: { details?: { field: string }[] }): string[] =>
  (body.details ?? []).map((d) => d.field);
