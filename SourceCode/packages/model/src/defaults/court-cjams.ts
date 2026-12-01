import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 177: the CJAMS Court screens (FD 06, FD 07, FD 15; screen-to-column mapping r304-319,
 * r651-722; suites S-ADP r52-67, S-GAP r64-73). Lists the sources give are copied; lists they do not
 * give are PLACEHOLDERS (marked) for the agency to replace (questions Q177-1 to Q177-4).
 */
const list = (
  key: string,
  label: string,
  values: readonly (readonly [string, string])[],
): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

/** Court Ordered Language Details (MAP r672-698): each a checkbox with details. */
export const COURT_ORDER_LANGUAGE: readonly (readonly [string, string])[] = [
  [
    'not-contrary-to-welfare',
    "Continuation of the child in child's home is not contrary to the child's welfare",
  ],
  ['contrary-to-welfare', "Continuation of the child in the child's home is contrary to the child's welfare"],
  ['emergency-no-efforts', 'Due to emergency nature of the situation, reasonable efforts could not be made'],
  ['efforts-prevent', 'Reasonable efforts were made to prevent removal'],
  ['reunification-waived', 'Court has waived reunification efforts'],
  ['no-efforts-prevent', 'Reasonable efforts were not made to prevent removal'],
  ['efforts-finalize', "Reasonable efforts were made to finalize the child's permanency plan"],
  ['no-efforts-finalize', "Reasonable efforts were not made to finalize the child's permanency plan"],
  ['reunification-may-change', 'Permanency plan of reunification may be changed to another permanency plan'],
  ['voluntary-best-interest', 'Voluntary placement is in the best interest of the child'],
  ['voluntary-not-best-interest', 'Voluntary placement is not in the best interest of the child'],
  ['efforts-undetermined', 'Reasonable efforts were unable to be determined'],
  [
    'removed-from-specified',
    'Court order specifies who the child was physically and/or legally removed from and the date the child last resided with the legal custodian',
  ],
];

export const COURT_CJAMS_CODE_TABLES: readonly CodeTableDefault[] = [
  list('court-order-language', 'Court ordered language', COURT_ORDER_LANGUAGE),
  // "TPR Granted", "Adoption Granted" and "Custody and Guardianship" are seen (S-ADP r61, S-GAP r73);
  // the rest are PLACEHOLDERS (Q177-1: the CJAMS list, referencetypeid 32).
  list('hearing-outcome', 'Hearing outcome', [
    ['shelter-care-granted', 'Shelter Care Granted'],
    ['cina-sustained', 'Dependency Sustained; Committed to the Agency'],
    ['disposition', 'Disposition Ordered'],
    ['review-held', 'Review Held'],
    ['permanency-plan', 'Permanency Plan Ordered'],
    ['return-home', 'Return Home'],
    ['tpr-granted', 'TPR Granted'],
    ['tpr-denied', 'TPR Denied'],
    ['custody-guardianship', 'Custody and Guardianship'],
    ['adoption-granted', 'Adoption Granted'],
    ['dismissed', 'Petition Dismissed'],
    // Increment 267 (ADP1-23): more of the outcomes the adoption walk shows (the list is long and
    // partly hidden in the video; Q177-1 stays open for the rest).
    ['adoption-denied', 'Adoption Denied'],
    ['agency-lost-responsibility', 'Agency Lost Legal Responsibility'],
    ['parent-surrogate', 'Appointment of Parent Surrogate'],
    ['substance-use-assessment', 'Substance Use Assessment'],
    ['temporary-commitment', 'Temporary Commitment'],
    ['voluntary-placement-extended', 'Voluntary Placement Agreement Extended'],
    ['writ-issued', 'Writ Issued'],
  ]),
  // The COHO checklist on the court order (MAP r705-711).
  list('court-order-checklist', 'Court order checklist', [
    ['not-signed', 'Court Orders are not signed by the judge'],
    ['received', 'Court Order Received By the Local Agency'],
    ['other-placement', 'The Court Order Specifies a placement other than what was recommended'],
    ['other-actions', 'The Court Order Specifies action(s) other than what was recommended'],
    ['visitation', 'Visitations Court Ordered'],
    ['services', 'Services Court Ordered'],
  ]),
  // PLACEHOLDER (Q177-2): who decides on psychotropic medication.
  list('hcdm-role', 'Health care decision maker', [
    ['parent', 'Parent'],
    ['guardian', 'Legal guardian'],
    ['agency', 'Agency'],
    ['court-appointed', 'Court-appointed decision maker'],
  ]),
  // PLACEHOLDER (Q177-3): Method of Service (ref 35).
  list('tpr-method-of-service', 'Method of service', [
    ['personal', 'Personal service'],
    ['certified-mail', 'Certified mail'],
    ['publication', 'Service by publication'],
    ['waived', 'Service waived'],
  ]),
  // The first is seen (S-ADP r67); the rest PLACEHOLDERS (Q177-3, ref 30).
  list('tpr-termination', 'Termination', [
    ['without-contact', 'Parental Custodial rights terminated without post adoption contact rights'],
    ['with-contact', 'Parental Custodial rights terminated with post adoption contact rights'],
    ['relinquished', 'Parental rights voluntarily relinquished'],
  ]),
  // PLACEHOLDER (Q177-3): Appeal Decision (ref 29).
  list('tpr-appeal-decision', 'Appeal decision', [
    ['affirmed', 'Affirmed'],
    ['reversed', 'Reversed'],
    ['remanded', 'Remanded'],
    ['dismissed', 'Dismissed'],
  ]),
  // "Biological Mother" is seen (S-ADP r67); the rest are PLACEHOLDERS (Q177-3).
  list('tpr-relationship', 'Relationship to the child', [
    ['biological-mother', 'Biological Mother'],
    ['biological-father', 'Biological Father'],
    ['legal-father', 'Legal Father'],
    ['putative-father', 'Putative Father'],
    ['adoptive-parent', 'Adoptive Parent'],
  ]),
];

/**
 * What a court ordered language item means for the IV-E findings (MAP r672-698): the order field
 * it sets and the value. Items without a finding set nothing.
 */
const finding = (key: string, field: string, value: boolean) => ({
  id: key,
  when: [{ eq: key }],
  then: { field, value },
});
export const COURT_ORDER_LANGUAGE_RULES: DecisionTable = {
  key: 'court.order-language',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['language'],
  outputs: ['field', 'value'],
  rules: [
    finding('contrary-to-welfare', 'contraryToWelfare', true),
    finding('not-contrary-to-welfare', 'contraryToWelfare', false),
    finding('efforts-prevent', 'reasonableEffortsPrevent', true),
    finding('no-efforts-prevent', 'reasonableEffortsPrevent', false),
    finding('efforts-finalize', 'reasonableEffortsPermanency', true),
    finding('no-efforts-finalize', 'reasonableEffortsPermanency', false),
    finding('voluntary-best-interest', 'bestInterest', true),
    finding('voluntary-not-best-interest', 'bestInterest', false),
    { id: 'other', when: [{ any: true }], then: { field: '', value: false } },
  ],
};

/**
 * The court order type (order-type) a hearing outcome stands for, with its priority when several
 * outcomes are chosen (the lowest wins). TPR and adoption keep their effects (hearing lock, decree).
 */
const outcome = (key: string, orderType: string, priority: number) => ({
  id: key,
  when: [{ eq: key }],
  then: { orderType, priority },
});
export const HEARING_OUTCOME_RULES: DecisionTable = {
  key: 'court.hearing-outcome',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['outcome'],
  outputs: ['orderType', 'priority'],
  rules: [
    outcome('adoption-granted', 'adoption-decree', 1),
    outcome('tpr-granted', 'tpr-granted', 2),
    outcome('custody-guardianship', 'guardianship-granted', 3),
    outcome('return-home', 'return-home', 4),
    outcome('cina-sustained', 'cina-finding', 5),
    outcome('permanency-plan', 'permanency', 6),
    outcome('disposition', 'disposition', 7),
    outcome('shelter-care-granted', 'shelter-care', 8),
    outcome('review-held', 'review', 9),
    outcome('tpr-denied', 'review', 10),
    outcome('dismissed', 'dismissed', 11),
    // v2 (increment 267): the added outcomes record a review order unless a weightier one is chosen.
    outcome('temporary-commitment', 'disposition', 12),
    outcome('adoption-denied', 'review', 13),
    outcome('agency-lost-responsibility', 'review', 14),
    outcome('voluntary-placement-extended', 'review', 15),
    outcome('parent-surrogate', 'review', 16),
    outcome('substance-use-assessment', 'review', 17),
    outcome('writ-issued', 'review', 18),
    { id: 'other', when: [{ any: true }], then: { orderType: '', priority: 99 } },
  ],
};

/**
 * Whether a TPR under appeal still counts as appealed (pending) after the appeal decision: an
 * affirmed or dismissed appeal ends it; a reversal or remand keeps the rights in question.
 */
export const TPR_APPEAL_RULES: DecisionTable = {
  key: 'court.tpr-appeal',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['appealDecision'],
  outputs: ['pending'],
  rules: [
    { id: 'affirmed', when: [{ in: ['affirmed', 'dismissed'] }], then: { pending: false } },
    { id: 'other', when: [{ any: true }], then: { pending: true } },
  ],
};

export const COURT_CJAMS_RULES = [
  COURT_ORDER_LANGUAGE_RULES,
  HEARING_OUTCOME_RULES,
  TPR_APPEAL_RULES,
] as const;
