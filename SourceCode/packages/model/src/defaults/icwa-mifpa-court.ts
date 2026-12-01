import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 179 (fidelity audit ICWA-16 to ICWA-22; product owner Q16 and Q22-3: "check the MN
 * requirements and build it accordingly"): active efforts, placement preferences, qualified expert
 * witnesses, emergency proceedings, transfer-pending reviews and voluntary consent. Sources: 25
 * U.S.C. 1912, 1913, 1915, 1922; 25 CFR 23.2, 23.113, 23.120–23.132; Minn. Stat. 260.758, 260.762,
 * 260.771 subd. 6, 260.773 (as amended through 2024); Minn. R. Juv. Prot. P. 31.01 subd. 7.
 *
 * Timeframes (`icwa.court-timeframes`):
 * - `emergency-hearing-business-days` 3: a hearing within 72 hours, excluding weekends and holidays,
 *   of an emergency removal (260.758 subd. 4(a));
 * - `emergency-max-days` 30: an emergency removal never lasts longer unless the court makes the
 *   three findings of 260.758 subd. 5(c);
 * - `emergency-on-removal` yes: approving an involuntary removal of a child with reason to know
 *   opens the emergency proceeding record;
 * - `transfer-review-days` 90: reviews while a transfer to tribal court is pending (Rule 31.01
 *   subd. 7);
 * - `consent-after-birth-days` 10: consent before or within 10 days after birth is not valid (25
 *   U.S.C. 1913(a); 25 CFR 23.125(e)).
 */
export const ICWA_COURT_TIMEFRAMES: DecisionTable = {
  key: 'icwa.court-timeframes',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    {
      id: 'emergency-hearing-business-days',
      when: [{ eq: 'emergency-hearing-business-days' }],
      then: { value: 3 },
    },
    { id: 'emergency-max-days', when: [{ eq: 'emergency-max-days' }], then: { value: 30 } },
    { id: 'emergency-on-removal', when: [{ eq: 'emergency-on-removal' }], then: { value: 'yes' } },
    { id: 'transfer-review-days', when: [{ eq: 'transfer-review-days' }], then: { value: 90 } },
    { id: 'consent-after-birth-days', when: [{ eq: 'consent-after-birth-days' }], then: { value: 10 } },
  ],
};

/**
 * The placement preference order (Minn. Stat. 260.773 subd. 3 for foster care and preadoptive
 * placements, subd. 4 for adoptive and other permanency placements): the rank of each category.
 * `none` is outside the order. A tribe's own order by resolution (subd. 2) is recorded on the
 * placement and replaces this one for it.
 */
export const ICWA_PLACEMENT_PREFERENCES: DecisionTable = {
  key: 'icwa.placement-preferences',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['proceeding', 'category'],
  outputs: ['rank'],
  rules: [
    { id: 't1', when: [{ eq: 'temporary' }, { eq: 'noncustodial-parent' }], then: { rank: 1 } },
    { id: 't2', when: [{ eq: 'temporary' }, { eq: 'extended-family' }], then: { rank: 2 } },
    { id: 't3', when: [{ eq: 'temporary' }, { eq: 'tribal-foster-home' }], then: { rank: 3 } },
    { id: 't4', when: [{ eq: 'temporary' }, { eq: 'indian-foster-home' }], then: { rank: 4 } },
    { id: 't5', when: [{ eq: 'temporary' }, { eq: 'tribal-institution' }], then: { rank: 5 } },
    { id: 'p1', when: [{ eq: 'permanency' }, { eq: 'noncustodial-parent' }], then: { rank: 1 } },
    { id: 'p2', when: [{ eq: 'permanency' }, { eq: 'extended-family' }], then: { rank: 2 } },
    { id: 'p3', when: [{ eq: 'permanency' }, { eq: 'tribe-member' }], then: { rank: 3 } },
    { id: 'p4', when: [{ eq: 'permanency' }, { eq: 'recognized-resource' }], then: { rank: 4 } },
    { id: 'none', when: [{ any: true }, { any: true }], then: { rank: null } },
  ],
};

/**
 * CJAMS person profile, ICWA follow-up questions (screen-to-column mapping, Person Module r43–r47):
 * shown when the question they follow has the answer, and then mandatory. "Current member or
 * eligible for membership?" and "Name of Federally Recognized Tribe" follow "ICWA Status Inquiry?"
 * Yes; "Indicate whether legal notice was sent to the tribe" follows "Is child ICWA under
 * definition" Yes; "Date of Notification" becomes mandatory when the notice was sent.
 */
export const PROFILE_FOLLOW_UPS: DecisionTable = {
  key: 'person.profile-follow-ups',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['field'],
  outputs: ['parent', 'parentValue', 'required'],
  rules: [
    {
      id: 'icwa-membership',
      when: [{ eq: 'icwaMembership' }],
      then: { parent: 'icwaInquiry', parentValue: 'yes', required: true },
    },
    {
      id: 'icwa-tribe-name',
      when: [{ eq: 'icwaTribeName' }],
      then: { parent: 'icwaInquiry', parentValue: 'yes', required: true },
    },
    {
      id: 'icwa-legal-notice',
      when: [{ eq: 'icwaLegalNotice' }],
      then: { parent: 'icwaUnderDefinition', parentValue: 'yes', required: true },
    },
    {
      id: 'icwa-notified-on',
      when: [{ eq: 'icwaNotifiedOn' }],
      then: { parent: 'icwaLegalNotice', parentValue: 'yes', required: true },
    },
  ],
};

/** The profile fields `person.profile-follow-ups` names. */
export const PROFILE_FOLLOW_UP_FIELDS = [
  'icwaMembership',
  'icwaTribeName',
  'icwaLegalNotice',
  'icwaNotifiedOn',
] as const;

const list = (key: string, label: string, values: [string, string][]): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

export const ICWA_COURT_CODE_TABLES: readonly CodeTableDefault[] = [
  // Minn. Stat. 260.762 subd. 2a(b), clauses (1) to (10), in the statute's order.
  list('active-effort-element', 'Active efforts element (Minn. Stat. 260.762 subd. 2a(b))', [
    ['early-inquiry', '(1) Early inquiry into heritage, tribes identified and notified, participation asked'],
    ['tribal-representative', '(2) Tribal representative involved in assessment and planning'],
    ['information-shared', '(3) Information shared with the tribal representative; help with services asked'],
    ['tribal-guidance', "(4) The tribe's guidance sought on family structure, resources and barriers"],
    ['visitation-arranged', '(5) Tribal representative helped arrange visits in the most natural setting'],
    ['extended-family', '(6) Extended family identified, located and included as supports'],
    ['preference-placement', '(7) Efforts to place the child within the placement preferences'],
    ['extended-family-services', '(8) Services to extended family to overcome licensing and other barriers'],
    ['concrete-services', '(9) Concrete tribal and non-tribal services to parents and extended family'],
    ['natural-visits', '(10) Visits in a family home or other noninstitutional setting'],
  ]),
  list('active-efforts-adequacy', 'Active efforts determination', [
    ['adequate', 'Active efforts were made'],
    ['not-adequate', 'Active efforts were not adequate'],
  ]),
  list('active-efforts-determined-by', 'Determined by', [
    ['supervisor', 'Agency supervisor review'],
    ['court', 'The court'],
  ]),
  list('icwa-preference-temporary', 'Preference: foster care or preadoptive (Minn. Stat. 260.773 subd. 3)', [
    ['noncustodial-parent', '(1) A noncustodial parent or Indian custodian'],
    ['extended-family', '(2) A member of the extended family'],
    ['tribal-foster-home', '(3) A foster home licensed, approved or specified by the tribe'],
    ['indian-foster-home', '(4) An Indian foster home licensed by a non-Indian authority'],
    ['tribal-institution', '(5) An institution approved by a tribe or run by an Indian organization'],
    ['none', 'Outside the preferences'],
  ]),
  list('icwa-preference-permanency', 'Preference: adoptive or permanency (Minn. Stat. 260.773 subd. 4)', [
    ['noncustodial-parent', '(1) A noncustodial parent or Indian custodian'],
    ['extended-family', '(2) A member of the extended family'],
    ['tribe-member', "(3) Other members of the child's tribe"],
    [
      'recognized-resource',
      '(4) Others recognised as a permanency resource by the parents, custodian or tribe',
    ],
    ['none', 'Outside the preferences'],
  ]),
  // 260.773 subd. 10(2)(i)–(iv). Bonding to the foster family alone is not good cause (subd. 11).
  list('preference-good-cause', 'Good cause to depart from the preferences (Minn. Stat. 260.773 subd. 10)', [
    ['parent-request', "(i) The parents' reasonable request, having reviewed compliant placements"],
    ['child-request', "(ii) The child's reasonable request"],
    ['extraordinary-needs', '(iii) Extraordinary physical or emotional needs, by qualified expert testimony'],
    ['no-suitable-family', '(iv) A diligent search found no suitable preferred family'],
  ]),
  list('tribal-placement-input', "The tribe's input", [
    ['concur', 'Concurs'],
    ['object', 'Objects'],
    ['alternative', 'Proposes an alternative placement'],
  ]),
  // 260.771 subd. 6(b), (d)(1), (d)(2) and the Rule 702 expert, in order of preference.
  list('qew-qualification', 'Qualification of the expert (Minn. Stat. 260.771 subd. 6)', [
    ['tribe-designated', 'Designated by the child’s tribe'],
    ['tribal-member', 'A member of the tribe recognised as knowledgeable in tribal customs'],
    ['indian-community', 'An Indian person with substantial experience with Indian families'],
    ['rule-702', 'An expert under Minn. R. Evid. 702 with experience serving Indian families'],
  ]),
  list('qew-proceeding', 'Proceeding', [
    ['placement', 'Foster care placement or temporary custody (clear and convincing)'],
    ['permanency', 'Permanency or transfer of custody (clear and convincing)'],
    ['tpr', 'Termination of parental rights (beyond a reasonable doubt)'],
  ]),
  list('emergency-end-reason', 'Why the emergency removal ended (Minn. Stat. 260.758 subd. 5)', [
    ['returned', 'Returned to the parent or Indian custodian'],
    ['transferred', "Transferred to the tribe's jurisdiction"],
    ['placement-ordered', 'The court ordered placement after notice, with expert testimony'],
  ]),
  list('consent-by', 'Who consented', [
    ['parent', 'Parent'],
    ['indian-custodian', 'Indian custodian'],
  ]),
  list('consent-type', 'Consent to (25 U.S.C. 1913)', [
    ['foster-care', 'Foster care placement'],
    ['tpr', 'Termination of parental rights'],
    ['adoption', 'Adoptive placement'],
  ]),
  list('consent-language', 'Explained in', [
    ['english', 'English'],
    ['interpreted', 'Interpreted into a language the parent understood'],
  ]),
];

export const ICWA_COURT_RULES = [
  ICWA_COURT_TIMEFRAMES,
  ICWA_PLACEMENT_PREFERENCES,
  PROFILE_FOLLOW_UPS,
] as const;
