import type { FormDefinition } from '@ccwis/engine-forms';
import type { DecisionTable } from '@ccwis/engine-rules';
import { ADOPTION_PLANNING } from './permanency-cjams.js';

/**
 * Increment 280 (ADP1-13, ADP1-30): the TPR recommendation, stop 1 of the adoption planning page. The
 * worker ticks the two worker items and chooses the reason; the four starred items come from the
 * records (court and permanency plan) and are not part of the form. Saved once, then read-only.
 */
export const ADOPTION_TPR_RECOMMENDATION: FormDefinition = {
  key: 'casework.adoption-tpr-recommendation',
  version: 1,
  sections: [
    {
      key: 'tpr',
      label: 'TPR recommendation checklist',
      fields: [
        {
          key: 'inCare15of22',
          label: 'Child in care 15 out of the last 22 months / Court has waived reunification efforts',
          type: 'checkbox',
        },
        { key: 'parentUnknown', label: 'Information for either parent is unknown', type: 'checkbox' },
        {
          key: 'recommendationReason',
          label: 'Reason for recommendation',
          type: 'select',
          codeTable: 'tpr-recommendation-reason',
          required: true,
        },
      ],
    },
  ],
};

/**
 * Increment 280: the adoption planning sub-steps, v2 = v1 without the TPR recommendation section
 * (now its own stop and form). Answers saved under v1 keep v1. Increment 281 extends this form.
 */
export const ADOPTION_PLANNING_V2: FormDefinition = {
  ...ADOPTION_PLANNING,
  version: 2,
  sections: ADOPTION_PLANNING.sections.filter((s) => s.key !== 'tpr'),
};

/**
 * Increment 280 (ADP1-13, ADP2-32, ADP2-33, ADP3-22, ADP4-21, ADP4-33): the stops of the adoption
 * planning page in the video's order, what each needs before the worker can work in it, and what
 * completes it. One row per stop (COLLECT; the page sorts by `order`).
 * - `requires`: stops (comma list) that must be complete first; the API refuses the stop's writes
 *   until they are, and the page shows the stop locked.
 * - `complete`: the fact that completes the stop:
 *   - `recommendation-saved`: the TPR recommendation is saved;
 *   - `custody:<values>`: the child's open legal custody is one of the custody values (| list);
 *   - `legally-free`: every parent's rights ended, none under appeal;
 *   - `disclosure-approved`: the planning approval (today the disclosure approval; increment 281);
 *   - `subsidy-approved`: the adoption subsidy agreement is approved (increment 282; until then never);
 *   - `break-approved`: break the link is approved.
 * Break the link requires the adoption planning stop in v1; increment 282 can make it require the
 * subsidy. Agencies change this table, not code (PR5).
 */
export const ADOPTION_STOP_ORDER: DecisionTable = {
  key: 'casework.adoption-stop-order',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['program'],
  outputs: ['stop', 'order', 'label', 'requires', 'complete'],
  rules: [
    {
      id: 'tpr-recommendation',
      when: [{ eq: 'adoption' }],
      then: {
        stop: 'tpr-recommendation',
        order: 1,
        label: 'TPR recommendation',
        requires: '',
        complete: 'recommendation-saved',
      },
    },
    {
      id: 'legal-custody',
      when: [{ eq: 'adoption' }],
      then: {
        stop: 'legal-custody',
        order: 2,
        label: 'Legal custody',
        requires: 'tpr-recommendation',
        complete: 'custody:guardianship-to-agency|final-decree-adoption',
      },
    },
    {
      id: 'termination-of-parental-rights',
      when: [{ eq: 'adoption' }],
      then: {
        stop: 'termination-of-parental-rights',
        order: 3,
        label: 'Termination of parental rights',
        requires: 'tpr-recommendation',
        complete: 'legally-free',
      },
    },
    {
      id: 'adoption-planning',
      when: [{ eq: 'adoption' }],
      then: {
        stop: 'adoption-planning',
        order: 4,
        label: 'Adoption planning',
        requires: 'tpr-recommendation',
        complete: 'disclosure-approved',
      },
    },
    {
      id: 'adoption-subsidy',
      when: [{ eq: 'adoption' }],
      then: {
        stop: 'adoption-subsidy',
        order: 5,
        label: 'Adoption subsidy',
        requires: 'adoption-planning',
        complete: 'subsidy-approved',
      },
    },
    {
      id: 'break-the-link',
      when: [{ eq: 'adoption' }],
      then: {
        stop: 'break-the-link',
        order: 6,
        label: 'Break the link',
        requires: 'adoption-planning',
        complete: 'break-approved',
      },
    },
  ],
};

/**
 * Increment 280 (decision Q12): the product's adoption steps the video does not show stay, as agency
 * settings ON by default (1 = required, 0 = not required): diligent search, matching review, home
 * study (finding the family), the supervision period and the post-placement visits (finalisation),
 * and the ICPC approval of an interstate adoptive placement. The numbers and the removal rule are
 * unchanged from v2.
 */
export const ADOPTION_REQUIREMENTS_V3: DecisionTable = {
  key: 'casework.adoption-requirements',
  version: 3,
  hitPolicy: 'UNIQUE',
  inputs: ['requirement'],
  outputs: ['value'],
  rules: [
    { id: 'supervision', when: [{ eq: 'supervision-days' }], then: { value: 180 } },
    { id: 'visits', when: [{ eq: 'post-placement-visits' }], then: { value: 3 } },
    { id: 'ends-removal', when: [{ eq: 'finalisation-ends-removal' }], then: { value: 0 } },
    { id: 'step-search', when: [{ eq: 'step-diligent-search' }], then: { value: 1 } },
    { id: 'step-matching', when: [{ eq: 'step-matching-review' }], then: { value: 1 } },
    { id: 'step-home-study', when: [{ eq: 'step-home-study' }], then: { value: 1 } },
    { id: 'step-supervision', when: [{ eq: 'step-supervision-period' }], then: { value: 1 } },
    { id: 'step-visits', when: [{ eq: 'step-post-placement-visits' }], then: { value: 1 } },
    { id: 'step-icpc', when: [{ eq: 'step-icpc' }], then: { value: 1 } },
  ],
};
