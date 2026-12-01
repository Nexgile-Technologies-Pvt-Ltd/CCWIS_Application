import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * The approval inbox, CJAMS parity (increment 94; supervisor inbox in the CPS-IR and In-Home Services
 * training videos): each approval kind's tab (Case, Assessment, Finance, Other) and its event
 * description ("Service plan review", "Service agreement submitted", …). An agency renames or
 * regroups them here; an unlisted kind falls into Other with its own title.
 */
const row = (id: string, kinds: readonly string[], group: string, event: string) => ({
  id,
  when: [{ in: kinds }, { any: true as const }],
  then: { group, event },
});
/** Increment 117: a CPS case request's event follows its kind (the approval subject). */
const request = (id: string, requestKind: string, event: string) => ({
  id,
  when: [{ eq: 'investigation.case-request' }, { eq: `investigation.case-request.${requestKind}` }],
  then: { group: 'case', event },
});

export const INBOX_GROUPS: DecisionTable = {
  key: 'work.inbox-groups',
  // v2 (increment 96): service case assessments in the Assessments tab.
  // v3 (increment 117): CPS case requests named by their kind (CJAMS Case Connect Review, Pathway
  // Change Review, CPS Response Timer overdue reason).
  // v4 (increment 158): person merge requests.
  // v5 (increment 249, part B B4/B6/B10/B12-B14): the out-of-home queue labels of the video:
  // placement exit, change and void are "Placement review", the periodic permanency review is
  // "Permanency plan review", and the case plan and the YTP get their own labels.
  // v6 (increment 268, GAP1-26, GAP2-13, GAP3-14): the group "Guardianship and adoption"
  // (`guardianship-adoption`) with "Guardianship … review" events; the subsidy records' approvals
  // (increments 271-278) use the title they are sent with ("Guardianship agreement review").
  // v7 (increment 285, ADR-014): the retired assistance agreement, change and suspension kinds removed.
  version: 7,
  hitPolicy: 'FIRST',
  inputs: ['kind', 'subject'],
  outputs: ['group', 'event'],
  rules: [
    row('screening', ['intake.screening'], 'case', 'Screening decision'),
    request('case-connect', 'service-connection', 'Case connect review'),
    request('pathway-change', 'pathway-change', 'Pathway change review'),
    request('overdue-reason', 'overdue-reason', 'Overdue reason review'),
    row('case-request', ['investigation.case-request'], 'case', 'Case request review'),
    row('disposition', ['investigation.completion'], 'case', 'Disposition review'),
    row('assessment', ['investigation.assessment', 'casework.assessment'], 'assessment', 'Assessment review'),
    row('service-plan', ['casework.service-plan'], 'case', 'Service plan review'),
    row('service-agreement', ['casework.service-agreement'], 'case', 'Service agreement submitted'),
    row('closure', ['casework.closure'], 'case', 'Service case disposition review'),
    row('placement', ['casework.placement', 'casework.living-arrangement'], 'case', 'Placement review'),
    row('removal', ['casework.removal', 'casework.removal-exit'], 'case', 'Removal review'),
    row('permanency', ['casework.permanency-plan'], 'case', 'Permanency plan review'),
    row('safe-care', ['casework.safe-care-plan'], 'case', 'Plan of Safe Care review'),
    row(
      'gap-application',
      ['casework.gap-application'],
      'guardianship-adoption',
      'Guardianship application review',
    ),
    row(
      'gap-disclosure',
      ['casework.gap-disclosure'],
      'guardianship-adoption',
      'Guardianship disclosure review',
    ),
    row(
      'subsidy',
      [
        'finance.subsidy-agreement',
        'finance.subsidy-rate',
        'finance.subsidy-review',
        'finance.subsidy-suspension',
        'finance.subsidy-change',
      ],
      'guardianship-adoption',
      '',
    ),
    row(
      'adoption',
      ['casework.adoption-disclosure', 'casework.break-the-link'],
      'guardianship-adoption',
      'Adoption record review',
    ),
    row('purchase', ['finance.purchase-authorization'], 'finance', 'Purchase authorization'),
    row(
      'finance',
      [
        'finance.ancillary-adjustment',
        'finance.ancillary-payment',
        'finance.maintenance-adjustment',
        'finance.pa-payment',
        'finance.receivable',
        'finance.receivable-write-off',
        'finance.vendor',
        'finance.payment-run',
      ],
      'finance',
      '',
    ),
    // Increment 158 (F5): a caseworker's person merge request.
    row('person-merge', ['person.merge'], 'other', 'Person merge review'),
    // Increment 249: the out-of-home kinds added since (176's placement actions, 235, 239, 240).
    row(
      'placement-action',
      ['casework.placement-exit', 'casework.placement-edit', 'casework.placement-void'],
      'case',
      'Placement review',
    ),
    row('permanency-review', ['casework.permanency-review'], 'case', 'Permanency plan review'),
    row('case-plan', ['casework.case-plan'], 'case', 'Case plan review'),
    row('transition-plan', ['casework.transition-plan'], 'case', 'YTP review'),
    { id: 'other', when: [{ any: true }, { any: true }], then: { group: 'other', event: '' } },
  ],
};

/** The approval kinds of an assessment instance (CPS case and service case). */
const ASSESSMENT_KINDS = ['investigation.assessment', 'casework.assessment'];

/**
 * Increment 202 (A-12; owner decision Q6, 2026-11-04: a configurable rule): which pending approvals
 * need a decision within a number of hours of submission, the inbox's "24 hour approval" flag.
 * Inputs: the approval kind, the assessment template and its result. Product defaults: an unsafe
 * safety decision, and a high or very high risk level. An agency adds rows, for example a template
 * that always needs a 24-hour decision (`{ eq: '<template>' }` in the template column), or changes
 * the hours. `hours: 0` means no flag.
 */
export const APPROVAL_24H: DecisionTable = {
  key: 'work.approval-24h',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['kind', 'template', 'result'],
  outputs: ['hours', 'reason'],
  rules: [
    {
      id: 'unsafe',
      when: [{ in: ASSESSMENT_KINDS }, { any: true }, { eq: 'unsafe' }],
      then: { hours: 24, reason: 'Unsafe safety decision' },
    },
    {
      id: 'high-risk',
      when: [{ in: ASSESSMENT_KINDS }, { any: true }, { in: ['high', 'very-high'] }],
      then: { hours: 24, reason: 'High or very high risk level' },
    },
    { id: 'none', when: [{ any: true }, { any: true }, { any: true }], then: { hours: 0, reason: '' } },
  ],
};

/** One row of `work.approval-decisions`. */
const wording = (
  id: string,
  when: { in: readonly string[] } | { any: true },
  returnLabel: string,
  returnedWord: string,
  approvedMessage = '',
) => ({ id, when: [when], then: { returnLabel, returnedWord, approvedMessage, returnedMessage: '' } });

/**
 * Increment 249 (spec part B, B4, B6, B10, B12-B14; Q-A4): how the approval inbox words each kind's
 * decision. The queue has two decisions, approve and return (a return needs a comment and sends the
 * record back to the worker); this table only names them as the video does:
 *
 * - `returnLabel`: the row button and the dialog's confirm button ("Reject" for the removal,
 *   permanency and service plans, "Return to worker" for placements and living arrangements, else
 *   "Return");
 * - `returnedWord`: the word after "Please confirm decision : " and in the history;
 * - `approvedMessage` / `returnedMessage`: the toast, word for word where the video gives one;
 *   empty means "Approved: <item>" / "<returnedWord>: <item>". A handler's own toast (a purchase
 *   authorization's next status, "Forwarded to funding approval") comes first.
 *
 * Q-A4 (open): a Reject that ends the version, beside Return, needs a third queue decision; until
 * the product owner answers, "Reject" is the queue's return.
 */
export const APPROVAL_DECISIONS: DecisionTable = {
  key: 'work.approval-decisions',
  // v2 (increment 270, GAP2-14): the supervisor approves or denies the guardianship documents.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['kind'],
  outputs: ['returnLabel', 'returnedWord', 'approvedMessage', 'returnedMessage'],
  rules: [
    wording(
      'removal',
      { in: ['casework.removal'] },
      'Reject',
      'Rejected',
      'Child removal approved successfully',
    ),
    wording(
      'placement',
      {
        in: [
          'casework.placement',
          'casework.placement-exit',
          'casework.placement-edit',
          'casework.placement-void',
          'casework.living-arrangement',
        ],
      },
      'Return to worker',
      'Returned to worker',
    ),
    wording(
      'permanency',
      { in: ['casework.permanency-plan', 'casework.permanency-review'] },
      'Reject',
      'Rejected',
    ),
    wording('service-plan', { in: ['casework.service-plan'] }, 'Reject', 'Rejected'),
    wording(
      'transition-plan',
      { in: ['casework.transition-plan'] },
      'Return',
      'Returned',
      'YTP approved successfully',
    ),
    wording(
      'guardianship-documents',
      { in: ['casework.gap-application', 'casework.gap-disclosure'] },
      'Deny',
      'Denied',
    ),
    wording('other', { any: true }, 'Return', 'Returned'),
  ],
};

export const WORK_INBOX_RULES = [INBOX_GROUPS, APPROVAL_24H, APPROVAL_DECISIONS] as const;

export const WORK_INBOX_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    key: 'inbox-group',
    label: 'Approval inbox tab',
    values: [
      { key: 'case', label: 'Cases pending approval' },
      { key: 'assessment', label: 'Assessments pending approval' },
      { key: 'finance', label: 'Finance pending approval' },
      { key: 'other', label: 'Other pending approval' },
    ],
  },
];
