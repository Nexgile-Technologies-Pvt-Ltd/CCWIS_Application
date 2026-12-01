import { expect } from 'vitest';

/** Increment 268: a steps view as `{ step: [status, lockedReason] }`. */
export const stepMap = (v: {
  steps: { key: string; status: string; locked: boolean; lockedReason: string | null }[];
}) => Object.fromEntries(v.steps.map((x) => [x.key, [x.status, x.lockedReason]]));

/** Increment 268 (GAP1-18, GAP2-7): a new guardianship's seven steps, locks and rail facts. */
export function expectNewSteps(view: {
  steps: { key: string; label: string; status: string; locked: boolean; lockedReason: string | null }[];
  rail: Record<string, unknown> & { monthsWithGuardian: number | null };
}): void {
  expect(view.steps.map((x) => x.label)).toEqual([
    'Application',
    'Agreement',
    'Disclosure checklist',
    'Closing checklist',
    'Subsidy rate',
    'Annual review',
    'Suspension',
  ]);
  expect(stepMap(view)).toMatchObject({
    application: ['not-started', null],
    // Increment 274: the agreement step is real; the disclosure checklist waits for it.
    agreement: ['not-started', 'Complete the application first.'],
    disclosure: ['not-started', 'Complete the agreement first.'],
    closing: ['not-started', 'Complete the disclosure checklist first.'],
  });
  expect(view.rail).toMatchObject({
    child: { name: expect.any(String), birthDate: expect.any(String) },
    planApprovedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    monthsRequired: 6,
    courtOrderOn: null,
    agreement: null,
    pending: [],
  });
  expect(view.rail.monthsWithGuardian).toBeGreaterThanOrEqual(6);
}

/** Increment 268 (GAP1-26, GAP1-27): the inbox row's group, words and link to the step. */
export function expectInboxRow(rows: { kind: string }[], caseId: string, guardianshipId: string): void {
  expect(rows.find((a) => a.kind === 'casework.gap-application')).toMatchObject({
    group: 'guardianship-adoption',
    event: 'Guardianship application review',
    link: `/app/casework/cases/${caseId}/guardianship/${guardianshipId}/application`,
  });
}
