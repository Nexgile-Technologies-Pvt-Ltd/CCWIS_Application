import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 188 (IVE-FC-33; Stage 3 "Title IV-E Test case Matrics" r12–r14 "Court (CTW / RE not in
 * removal month) → Period + Final ER"): month-level claiming of an initial foster care determination.
 *
 * The evaluator marks each month of the period from the removal month: `before-findings` when the
 * contrary-to-the-welfare or reasonable-efforts finding the determination relies on was made in a
 * later month, `findings-met` from the month the last of them was made. This table says whether such
 * a month is claimable. Product default (federal rule): Title IV-E is claimed from the first day of
 * the month in which all eligibility criteria are met (45 CFR 1356.21(b)(1), (c); Child Welfare
 * Policy Manual 8.3A.9), so the months before the finding are eligible but not reimbursable.
 */
export const IVE_MONTHLY_CLAIMING: DecisionTable = {
  key: 'ive.monthly-claiming',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['month'],
  outputs: ['claimable', 'reason'],
  rules: [
    {
      id: 'before-findings',
      when: [{ eq: 'before-findings' }],
      then: {
        claimable: false,
        reason:
          'The court finding was made in a later month: reimbursable from the month it is made (45 CFR 1356.21(b)(1), (c))',
      },
    },
    {
      id: 'findings-met',
      when: [{ any: true }],
      then: { claimable: true, reason: 'Every eligibility criterion is met in the month' },
    },
  ],
};
