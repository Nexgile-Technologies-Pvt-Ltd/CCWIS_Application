import { describe, expect, it } from 'vitest';
import {
  AGENCY_STEPS,
  approvalStatus,
  incompleteFrom,
  nextSubStep,
  subStepMenu,
  subStepRoute,
  subStepStatus,
} from './planning-steps';

const steps = [
  { key: 'efforts', order: 1, label: 'Adoption efforts', required: true, complete: true },
  { key: 'ties', order: 2, label: 'Emotional ties', required: true, complete: false },
  { key: 'aca', order: 4, label: 'Applicable child assessment', required: false, complete: false },
];

/** Increment 281: the adoption planning stop's sub-step helpers. */
describe('adoption planning sub-steps', () => {
  it('the sub-step bar: each with an icon, complete ones ticked, then the agency steps', () => {
    const items = subStepMenu(steps)[0]!.items;
    expect(items.map((i) => i.id)).toEqual(['efforts', 'ties', 'aca', AGENCY_STEPS]);
    expect(items.every((i) => Boolean(i.icon))).toBe(true);
    expect(items[0]!.marks).toEqual({ done: true });
    expect(items[1]!.marks).toMatchObject({ required: true });
  });

  it('status words, next sub-step and the route', () => {
    expect(subStepStatus(steps[0]!)).toBe('Complete');
    expect(subStepStatus(steps[2]!)).toBe('Not complete (optional)');
    expect(nextSubStep(steps, 'efforts')).toBe('ties');
    expect(nextSubStep(steps, 'aca')).toBe('aca');
    expect(subStepRoute('c1', 'a1', 'ties')).toEqual([
      '/app/casework/cases',
      'c1',
      'adoption',
      'a1',
      'adoption-planning',
      'ties',
    ]);
  });

  it("the approval status in the video's words; the planning validation's sub-steps", () => {
    const a = (status: string) => ({
      approval: { status, submittedByName: null, submittedAt: null, decidedByName: null, decidedAt: null, note: null },
    });
    expect(approvalStatus(a('submitted'))).toBe('Review');
    expect(approvalStatus(a('approved'))).toBe('Approved');
    expect(
      incompleteFrom([
        { field: 'efforts', code: 'PLANNING_INCOMPLETE', message: 'Adoption efforts' },
        { field: 'x', code: 'REQUIRED', message: 'Other' },
      ]),
    ).toEqual([{ key: 'efforts', label: 'Adoption efforts' }]);
  });
});
