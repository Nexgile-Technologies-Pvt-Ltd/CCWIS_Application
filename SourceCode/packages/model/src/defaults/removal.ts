import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import type { CodeTableDefault } from './cps-ir.code-tables.js';
import {
  HOSPITAL_DISCHARGE_CODE_TABLES,
  LIVING_ARRANGEMENT_CODE_TABLES,
  LIVING_ARRANGEMENT_ENTRY,
  LIVING_ARRANGEMENT_FLOW,
  LIVING_ARRANGEMENT_RULES,
} from './living-arrangement.js';
import { REMOVAL_CJAMS_CODE_TABLES, REMOVAL_CJAMS_RULES } from './removal-cjams.js';

/**
 * Child removal and foster care placement (workflow 9, model2.json flow `removal`, FD 15) as
 * product defaults. A removal lives on a service case (Q8-2): the worker records it, the supervisor
 * approves it, and the child is then in care. Each placement with a provider is approved; a
 * non-kin setting needs a least-restrictive justification. Exit from care is approved too. The
 * shelter care hearing is recorded on the removal (Q8-3); full hearings come with Court.
 * Federal mappings name the AFCARS element values and are placeholders until the AFCARS mapping
 * review (P5-Q7).
 */
export const REMOVAL_EPISODE: WorkflowDefinition = {
  key: 'casework.removal-episode',
  // v3 (increment 176): an approved permanent placement exit ends the removal.
  version: 3,
  initial: 'draft',
  states: [
    { key: 'draft', label: 'Draft' },
    { key: 'submitted', label: 'Waiting for the supervisor' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'in-care', label: 'In care' },
    { key: 'exit-requested', label: 'Exit from care requested' },
    { key: 'ended', label: 'Exited care', terminal: true },
  ],
  transitions: [
    {
      action: 'submit',
      from: ['draft', 'returned'],
      to: 'submitted',
      roles: ['casework.case.use'],
      // Increment 9 (Q8-4): an unsafe safety decision, or a recorded reason when there is none.
      // v3 (increment 176): the CJAMS Removal Start Date Checklist (blocking items only).
      guards: ['removal-recorded', 'unsafe-or-reason', 'start-checklist'],
    },
    {
      action: 'approve',
      from: ['submitted'],
      to: 'in-care',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
    {
      action: 'request-exit',
      from: ['in-care'],
      to: 'exit-requested',
      roles: ['casework.case.use'],
      guards: ['no-placement-pending', 'no-open-living-arrangement'],
    },
    {
      action: 'approve-exit',
      from: ['exit-requested'],
      to: 'ended',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'reject-exit', from: ['exit-requested'], to: 'in-care', roles: ['casework.case.approve'] },
    {
      action: 'end-by-placement-exit',
      from: ['in-care'],
      to: 'ended',
      roles: ['casework.case.approve'],
    },
  ],
};

/**
 * One placement with a provider (event PLACE, FD 15). v2 (increment 176, CJAMS): Review / Approved;
 * a returned placement is edited and sent again (FD 15 ¶197); a response "not accepted" records a
 * declined referral; an approved placement is exited, edited or voided, each approved by the
 * supervisor (Module Regression r32 ADD/EDIT/EXIT/VOID).
 */
const approval = { approverRoles: ['casework.case.approve'] };
export const PLACEMENT: WorkflowDefinition = {
  key: 'casework.placement',
  version: 2,
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Review' },
    { key: 'approved', label: 'Approved' },
    { key: 'returned', label: 'Returned for changes' },
    { key: 'declined', label: 'Not accepted', terminal: true },
    { key: 'ended', label: 'Ended' },
    { key: 'voided', label: 'Voided', terminal: true },
  ],
  transitions: [
    { action: 'approve', from: ['submitted'], to: 'approved', approval },
    { action: 'return', from: ['submitted'], to: 'returned', roles: ['casework.case.approve'] },
    { action: 'resubmit', from: ['returned'], to: 'submitted', roles: ['casework.case.use'] },
    { action: 'decline', from: ['submitted'], to: 'declined', roles: ['casework.case.use'] },
    { action: 'end', from: ['approved'], to: 'ended', roles: ['casework.case.use'] },
    { action: 'approve-exit', from: ['approved'], to: 'ended', approval },
    { action: 'approve-edit', from: ['approved'], to: 'approved', approval },
    { action: 'approve-edit-ended', from: ['ended'], to: 'ended', approval },
    { action: 'approve-void', from: ['approved', 'ended'], to: 'voided', approval },
  ],
};

/**
 * What a placement setting means (PR5): whether it is a kin setting, and whether a non-kin choice
 * needs a least-restrictive justification. Agencies change this table, not code.
 */
export const PLACEMENT_SETTING_RULES: DecisionTable = {
  key: 'casework.placement-setting',
  // v2 (increment 176): CJAMS asks the least-restrictive explanation for every placement (FD 15 ¶183).
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['kin', 'needsJustification'],
  rules: [
    {
      id: 'relative',
      when: [{ eq: 'foster-family-relative' }],
      then: { kin: true, needsJustification: true },
    },
    {
      id: 'trial-home-visit',
      when: [{ eq: 'trial-home-visit' }],
      then: { kin: true, needsJustification: true },
    },
    { id: 'other', when: [{ any: true }], then: { kin: false, needsJustification: true } },
  ],
};

/**
 * Removal prerequisites an agency can make blocking (Q8-4). By default a missing unsafe safety
 * decision is a warning that needs a reason, because emergency removals often come first.
 */
export const REMOVAL_PREREQUISITES: DecisionTable = {
  key: 'casework.removal-prerequisites',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['check'],
  outputs: ['blocking'],
  rules: [
    { id: 'unsafe-decision', when: [{ eq: 'unsafe-decision' }], then: { blocking: false } },
    { id: 'other', when: [{ any: true }], then: { blocking: false } },
  ],
};

/**
 * Agency office hours in its own time zone (Q8-5). Outside them, approving a removal needs the
 * after-hours permission, which the agency grants to supervisors or directors who cover.
 * Weekday 1 is Monday; hours 8 to 16 mean 08:00 to 16:59.
 */
export const OFFICE_HOURS: DecisionTable = {
  key: 'casework.office-hours',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['weekday', 'hour'],
  outputs: ['officeHours'],
  rules: [
    { id: 'weekdays', when: [{ between: [1, 5] }, { between: [8, 16] }], then: { officeHours: true } },
    { id: 'other', when: [{ any: true }, { any: true }], then: { officeHours: false } },
  ],
};

const BASE_CODE_TABLES: readonly CodeTableDefault[] = [
  // AFCARS 1355.44(d)(3), (e)(5), (g)(4) (increment 34); federal wording is in reporting.afcars-mapping.
  {
    key: 'removal-environment',
    label: 'Where the child lived at removal',
    values: [
      { key: 'parent', label: 'With a parent' },
      { key: 'relative', label: 'With a relative (not a legal guardian)' },
      { key: 'guardian', label: 'With a legal guardian (not a relative)' },
      { key: 'relative-guardian', label: 'With a relative who is the legal guardian' },
      { key: 'justice-facility', label: 'In a detention centre, jail or similar' },
      { key: 'health-facility', label: 'In a hospital or residential treatment' },
      { key: 'other', label: 'Other (living independently, homeless)' },
    ],
  },
  {
    key: 'placement-location',
    label: 'Where the placement is',
    values: [
      { key: 'in-state', label: 'In the state or tribal service area' },
      { key: 'out-of-state', label: 'Another state or tribal service area' },
      { key: 'out-of-country', label: 'Outside the United States' },
    ],
  },
  {
    key: 'transfer-agency',
    label: 'Agency the child was transferred to',
    values: [
      { key: 'state-ive', label: 'State title IV-E agency' },
      { key: 'tribal-ive', label: 'Tribal title IV-E agency' },
      { key: 'tribe', label: 'Indian tribe or tribal agency (non-IV-E)' },
      { key: 'juvenile-justice', label: 'Juvenile justice agency' },
      { key: 'mental-health', label: 'Mental health agency' },
      { key: 'other-public', label: 'Other public agency' },
      { key: 'private', label: 'Private agency' },
    ],
  },
  {
    key: 'removal-manner',
    // Increment 226 (Q-3, answered by the walkthrough videos): the reference Removal Type list is
    // Judicial determination (pre-selected), Voluntary placement and Safe haven; there is no
    // Emergency type. The first value is the form's default. "Not yet determined" leaves the list
    // (retired: removals that hold it keep the key and still read its label). Safe haven
    // maps to the AFCARS "not yet determined" manner: neither a court order nor a voluntary
    // agreement removes the child (second review: AFCARS mapping).
    label: 'Removal type',
    values: [
      { key: 'court-ordered', label: 'Judicial determination', federalMapping: { afcars: 'court-ordered' } },
      { key: 'voluntary', label: 'Voluntary placement', federalMapping: { afcars: 'voluntary' } },
      { key: 'safe-haven', label: 'Safe haven', federalMapping: { afcars: 'not-yet-determined' } },
    ],
  },
  {
    key: 'caretaker-structure',
    label: 'Family structure of the removal home',
    values: [
      { key: 'married-couple', label: 'Married couple', federalMapping: { afcars: 'married-couple' } },
      { key: 'unmarried-couple', label: 'Unmarried couple', federalMapping: { afcars: 'unmarried-couple' } },
      { key: 'single-female', label: 'Single female', federalMapping: { afcars: 'single-female' } },
      { key: 'single-male', label: 'Single male', federalMapping: { afcars: 'single-male' } },
    ],
  },
  {
    key: 'legal-custody',
    label: 'Legal custody',
    values: [
      { key: 'agency', label: 'Agency custody' },
      { key: 'shared', label: 'Shared with parents (voluntary)' },
      { key: 'other-agency', label: 'Another public agency or tribe' },
    ],
  },
  {
    key: 'placement-setting',
    label: 'Placement setting',
    values: [
      ['foster-family-relative', 'Foster family home, relative'],
      ['foster-family-non-relative', 'Foster family home, non-relative'],
      ['pre-adoptive-home', 'Pre-adoptive home'],
      ['group-home-family', 'Group home, family-operated'],
      ['group-home-staff', 'Group home, staff-operated'],
      ['residential-facility', 'Residential care facility'],
      ['qualified-residential', 'Qualified residential treatment program'],
      ['supervised-independent-living', 'Supervised independent living'],
      ['trial-home-visit', 'Trial home visit'],
    ].map(([key, label]) => ({ key: key!, label: label!, federalMapping: { afcars: key! } })),
  },
  {
    key: 'placement-end-reason',
    label: 'Why the placement ended',
    values: [
      { key: 'moved', label: 'Child moved to another placement' },
      { key: 'provider-request', label: 'Provider asked for the child to move' },
      { key: 'exit', label: 'Child exited care' },
      // Increment 266: an exit that only changes the placement structure.
      { key: 'structure-changed', label: 'Placement structure changed' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'discharge-reason',
    label: 'Reason for exiting care',
    values: [
      ['reunification', 'Reunified with parents or primary caretakers'],
      ['relative', 'Living with other relatives'],
      ['adoption', 'Adoption'],
      ['guardianship', 'Guardianship'],
      ['emancipation', 'Emancipation'],
      ['transfer', 'Transfer to another agency'],
      ['runaway', 'Runaway'],
      ['death', 'Death of the child'],
    ].map(([key, label]) => ({ key: key!, label: label!, federalMapping: { afcars: key! } })),
  },
  // Q38-1 (increment 56): a family home's household, from the provider interface (AFCARS (e)(7)).
  {
    key: 'household-marital-status',
    label: 'Marital status of the caregivers in a home',
    values: [
      { key: 'married-couple', label: 'Married couple' },
      { key: 'unmarried-couple', label: 'Unmarried couple' },
      { key: 'separated', label: 'Separated' },
      { key: 'single', label: 'Single adult' },
    ],
  },
  {
    key: 'provider-type',
    label: 'Provider type',
    values: [
      { key: 'kin-home', label: 'Kinship home' },
      { key: 'foster-home', label: 'Foster home' },
      { key: 'group-home', label: 'Group home' },
      { key: 'residential', label: 'Residential facility' },
      { key: 'independent-living', label: 'Supervised independent living' },
    ],
  },
  {
    key: 'licence-status',
    label: 'Licence status',
    values: [
      { key: 'licensed', label: 'Licensed' },
      { key: 'provisional', label: 'Provisional (kin, pending licensure)' },
      { key: 'suspended', label: 'Suspended' },
    ],
  },
];

export const REMOVAL_CODE_TABLES: readonly CodeTableDefault[] = [
  ...BASE_CODE_TABLES,
  ...REMOVAL_CJAMS_CODE_TABLES,
  ...LIVING_ARRANGEMENT_CODE_TABLES,
  // Increment 229 (OOH-D-45).
  ...HOSPITAL_DISCHARGE_CODE_TABLES,
];

export { LIVING_ARRANGEMENT_FLOW, LIVING_ARRANGEMENT_RULES };
export const REMOVAL_WORKFLOWS = [REMOVAL_EPISODE, PLACEMENT, LIVING_ARRANGEMENT_FLOW] as const;
export const REMOVAL_RULES = [
  PLACEMENT_SETTING_RULES,
  REMOVAL_PREREQUISITES,
  OFFICE_HOURS,
  LIVING_ARRANGEMENT_RULES,
  ...REMOVAL_CJAMS_RULES,
  // Increment 229 (the out-of-home rule).
  LIVING_ARRANGEMENT_ENTRY,
] as const;
