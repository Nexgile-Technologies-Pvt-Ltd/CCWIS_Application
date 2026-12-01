import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import { COURT_CJAMS_CODE_TABLES, COURT_CJAMS_RULES } from './court-cjams.js';
import { COURT_241_RULES } from './court-hearing-alerts.js';
import { COURT_267_RULES } from './court-tpr-custody.js';

/**
 * Court (model2.json flow `court`; data model §2.8; increment 11) as product defaults. The
 * reference recorded petitions, hearings and orders without approvals and had no timeframes in
 * code; these defaults add the federal and common state timeframes as configuration.
 */
export const COURT_TIMERS: DecisionTable = {
  key: 'court.timer-durations',
  // v3 (increment 189, OOH-55, ADP-6): working-day timers (`workingDays`, the agency's calendar).
  version: 3,
  hitPolicy: 'UNIQUE',
  inputs: ['timer'],
  outputs: ['hours', 'label', 'workingDays'],
  rules: [
    // v2 (increment 44, FD 06): a guardianship review hearing at least once a year after the order of
    // custody and guardianship, until the court's jurisdiction ends.
    {
      id: 'guardianship-review',
      when: [{ eq: 'guardianship-review-due' }],
      then: { hours: 8760, label: 'Guardianship review hearing due' },
    },
    // Adjudication within 30 days of the shelter care hearing (FD 15; state law varies).
    {
      id: 'adjudication',
      when: [{ eq: 'adjudication-due' }],
      then: { hours: 720, label: 'Adjudicatory hearing due' },
    },
    // Permanency planning hearing every six months while in care (FD 15 Mandatory Court Review).
    {
      id: 'permanency',
      when: [{ eq: 'permanency-hearing-due' }],
      then: { hours: 4380, label: 'Permanency hearing due' },
    },
    // Reasonable efforts to finalise the permanency plan: within 12 months and every 12 months (45 CFR 1356.21(b)(2)).
    {
      id: 'refpp',
      when: [{ eq: 'refpp-due' }],
      then: { hours: 8760, label: 'Finding of reasonable efforts to finalise the permanency plan due' },
    },
    // Increment 189 (OOH-55, FD 15 ¶23): the dependency (CINA) petition is filed the next day the
    // court is in session after the removal: one working day of the agency's calendar.
    {
      id: 'cina-petition',
      when: [{ eq: 'cina-petition-due' }],
      then: { hours: 0, workingDays: 1, label: 'Dependency petition due' },
    },
    // Increment 189 (OOH-55, FD 15 ¶32): shelter care is ordered for at most 30 days initially; the
    // adjudicatory hearing, a disposition, a return home or a dismissal ends it.
    {
      id: 'shelter-care-limit',
      when: [{ eq: 'shelter-care-ends' }],
      then: { hours: 720, label: 'Shelter care order ends (30 days)' },
    },
    // Increment 189 (ADP-6, FD 07 ¶42): the initial matching review within 15 working days of the
    // court changing the permanency plan to adoption.
    {
      id: 'adoption-matching-review',
      when: [{ eq: 'adoption-matching-review' }],
      then: { hours: 0, workingDays: 15, label: 'Adoption matching review due' },
    },
    // A QRTP placement the court disapproves: move the child within 30 days (45 CFR 1356.22).
    {
      id: 'qrtp',
      when: [{ eq: 'qrtp-move' }],
      then: { hours: 720, label: 'Move the child out of the QRTP' },
    },
  ],
};

const BASE_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'petition-type',
    label: 'Petition',
    values: [
      // Increment 241 (OOH-11): the shelter petition after a removal, first and the form's default.
      { key: 'shelter', label: 'Shelter' },
      { key: 'cina', label: 'Dependency petition (child in need of assistance)' },
      { key: 'general', label: 'General petition' },
      // Increment 189: AFCARS 1355.44(c)(5)(i) reads the petitions mapped 'tpr-petition'.
      { key: 'tpr', label: 'Termination of parental rights', federalMapping: { afcars: 'tpr-petition' } },
      { key: 'guardianship', label: 'Guardianship' },
      { key: 'adoption', label: 'Adoption' },
      // Increment 189 (ADP-9, GAP-12): the CJAMS combined petition, spelt as the screenshots and the
      // suite show it (FD 06 writes "Guardianship/TTR", taken as a typing error).
      { key: 'guardianship-tpr', label: 'Guardianship/TPR', federalMapping: { afcars: 'tpr-petition' } },
    ],
  },
  {
    key: 'hearing-type',
    label: 'Hearing',
    values: [
      { key: 'shelter', label: 'Shelter care' },
      { key: 'adjudicatory', label: 'Adjudicatory' },
      { key: 'disposition', label: 'Disposition' },
      { key: 'review', label: 'Review' },
      { key: 'permanency', label: 'Permanency planning' },
      { key: 'tpr', label: 'Termination of parental rights' },
      { key: 'guardianship-review', label: 'Guardianship review' },
      { key: 'adoption', label: 'Adoption' },
      // Increment 184 (ADP-10, GAP-12; S-ADP test data "TPR/Guardianship - Uncontested"): the CJAMS
      // contested and uncontested TPR or guardianship hearings. "Contested" mirrors the label seen
      // (Q177-1 still open for the full list).
      { key: 'tpr-guardianship-contested', label: 'TPR/Guardianship - Contested' },
      { key: 'tpr-guardianship-uncontested', label: 'TPR/Guardianship - Uncontested' },
      // Increment 267 (ADP1-17, GAP2-24): more of the hearing types the walks show.
      { key: 'adjudication-disposition', label: 'Adjudication/Disposition' },
      { key: 'appeal', label: 'Appeal hearing' },
      { key: 'dependency-review', label: 'Dependency review' },
      { key: 'contested-adoption', label: 'Contested adoption' },
      { key: 'contested-dependency', label: 'Contested dependency' },
    ],
  },
  {
    key: 'order-type',
    label: 'Court order',
    values: [
      { key: 'shelter-care', label: 'Shelter care order' },
      { key: 'cina-finding', label: 'Child found in need of assistance; committed to the agency' },
      { key: 'disposition', label: 'Disposition order' },
      { key: 'review', label: 'Review order' },
      { key: 'permanency', label: 'Permanency plan order' },
      { key: 'return-home', label: 'Return home' },
      { key: 'tpr-granted', label: 'Parental rights terminated' },
      { key: 'guardianship-granted', label: 'Guardianship granted' },
      { key: 'adoption-decree', label: 'Adoption decree' },
      { key: 'dismissed', label: 'Petition dismissed' },
    ],
  },
  {
    key: 'permanency-goal',
    label: 'Permanency goal',
    values: [
      { key: 'reunification', label: 'Reunification' },
      { key: 'adoption', label: 'Adoption' },
      // Increment 178 (FD 07 ¶19-26, FD 06 ¶33-34): the CJAMS relative / non-relative variants.
      { key: 'adoption-relative', label: 'Adoption by a relative' },
      { key: 'adoption-non-relative', label: 'Adoption by a non-relative' },
      { key: 'guardianship', label: 'Guardianship' },
      // Increment 265 (GAP1-5, GAP1-17): the guardianship goals as the plan form names them.
      { key: 'guardianship-relative', label: 'Guardianship by a relative' },
      { key: 'guardianship-non-relative', label: 'Guardianship by a non-relative' },
      { key: 'relative', label: 'Live with other relatives' },
      { key: 'appla', label: 'Another planned permanent living arrangement' },
    ],
  },
  {
    key: 'qrtp-decision',
    label: 'Court decision on a QRTP placement',
    values: [
      { key: 'approved', label: 'Approved' },
      { key: 'disapproved', label: 'Disapproved' },
    ],
  },
  {
    key: 'custodian-type',
    label: 'Legal custodian',
    values: [
      { key: 'agency', label: 'The agency' },
      { key: 'parent', label: 'Parent' },
      { key: 'relative', label: 'Relative' },
      { key: 'guardian', label: 'Guardian' },
      { key: 'other-agency', label: 'Another public agency or tribe' },
      // Increment 177: seen in CJAMS (S-ADP r17-22); the full list (ref 28) is Q177-4.
      { key: 'caretaker-guardianship', label: 'Caretaker Guardianship' },
      { key: 'guardianship-to-agency', label: 'Guardianship to the agency' },
      // Increment 241 (OOH-14, OOH-15): shelter custody first, then the commitment after adjudication.
      { key: 'shelter-care-agency', label: 'Shelter care order to agency' },
      { key: 'committed-agency', label: 'Committed to the agency' },
      // Increment 267 (ADP1-27, ADP4-7, GAP2-32): the custody values the guardianship and adoption
      // walks use. The partner agencies of the co-commitments are PLACEHOLDERS (Q177-4) for the
      // agency's own list. Who holds each custody is the decision table `court.custodian-holder`.
      { key: 'caretaker-non-relative-custody', label: 'Caretaker (non-relative) custody' },
      {
        key: 'caretaker-non-relative-guardianship',
        label: 'Caretaker (non-relative) custody and guardianship',
      },
      { key: 'emancipated', label: 'Child emancipated via marriage or court order' },
      {
        key: 'co-committed-disability',
        label: 'Co-committed to the agency and the developmental disabilities agency',
      },
      { key: 'co-committed-health', label: 'Co-committed to the agency and the health department' },
      {
        key: 'co-committed-juvenile',
        label: 'Co-committed to the agency and the juvenile services agency',
      },
      {
        key: 'co-committed-juvenile-health',
        label: 'Co-committed to the agency, the juvenile services agency and the health department',
      },
      { key: 'committed-other-state-agency', label: 'Committed to another state agency' },
      { key: 'committed-disability', label: 'Committed to the developmental disabilities agency' },
      { key: 'committed-juvenile', label: 'Committed to the juvenile services agency' },
      { key: 'custody-guardianship-relative', label: 'Custody and Guardianship to Relative' },
      { key: 'custody-guardianship-non-relative', label: 'Custody and Guardianship to Non-Relative' },
      { key: 'custody-father', label: 'Custody to Father' },
      { key: 'custody-mother', label: 'Custody to Mother' },
      { key: 'custody-relative', label: 'Custody to Relative' },
      { key: 'final-decree-adoption', label: 'Final Decree of Adoption' },
    ],
  },
  {
    key: 'tpr-status',
    label: 'Parental rights',
    values: [
      { key: 'terminated', label: 'Terminated by the court' },
      { key: 'relinquished', label: 'Voluntarily relinquished' },
      { key: 'deceased-parent', label: 'Parent deceased' },
    ],
  },
];

export const COURT_CODE_TABLES: readonly CodeTableDefault[] = [
  ...BASE_CODE_TABLES,
  ...COURT_CJAMS_CODE_TABLES,
];
export const COURT_RULES = [
  COURT_TIMERS,
  ...COURT_CJAMS_RULES,
  ...COURT_241_RULES,
  ...COURT_267_RULES,
] as const;
