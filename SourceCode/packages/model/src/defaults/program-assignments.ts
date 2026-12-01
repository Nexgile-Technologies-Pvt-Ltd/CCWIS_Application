import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Program assignments and active persons (increment 143; CJAMS videos 1 and 3). Policy choices are
 * decision tables (PR5); agencies change them through change packages.
 */

/**
 * Whether the people on a case start with an open program assignment when the case opens or a
 * person is added (`active` true), or start Inactive until the worker adds one ("Identify Active
 * Persons", `active` false).
 *
 * - CPS case: true. Video 1 (f0072, f0082–f0084): the supervisor's Assign Case sets Program Area CPS
 *   and Sub Area Investigative Response, and every person is then Active In Household with an
 *   assignment updated by the supervisor.
 * - Service case: false. Video 3 (f0064–f0071): the case opens with every person Inactive (Program
 *   Area N/A), the "Identify Active Persons" action notification shows, and the worker activates
 *   each person with Add Program Assignment.
 *
 * Agencies that want the earlier product behaviour on service cases set the row to true.
 */
export const PERSONS_START_ACTIVE: DecisionTable = {
  key: 'casework.persons-start-active',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['recordType'],
  outputs: ['active'],
  rules: [
    { id: 'cps-case', when: [{ eq: 'investigation.case' }], then: { active: true } },
    { id: 'service-case', when: [{ eq: 'casework.service-case' }], then: { active: false } },
    { id: 'other', when: [{ any: true }], then: { active: false } },
  ],
};

/**
 * Add Program Assignment (video 3 f0067, f0071): the Program Sub Area list depends on the Program
 * Area; `subAreas` lists the sub-program-area keys offered (comma-separated, in order) and
 * `disabled` those shown but not selectable (CJAMS greys out Kinship Navigator). An area with an
 * empty list takes no sub area; otherwise a sub area is required.
 */
export const PROGRAM_SUB_AREAS: DecisionTable = {
  key: 'person.program-sub-areas',
  // v2 (increment 173): Services to Families with Children - Intake (the SEN Historic trigger).
  // v3 (increment 175, CJAMS Kinship Navigator document): kinship Formal, Informal or None.
  // v4 (increment 234, OOH-25): Auxiliary services, for a parent of a child in out-of-home placement.
  version: 4,
  hitPolicy: 'FIRST',
  inputs: ['programArea'],
  outputs: ['subAreas', 'disabled'],
  rules: [
    {
      id: 'in-home',
      when: [{ eq: 'in-home-services' }],
      then: {
        subAreas:
          'consolidated-services,continuing-protective-services,family-preservation,intensive-family-services,interagency-family-preservation,services-to-family-and-children,kinship-navigator-services',
        disabled: 'kinship-navigator-services',
      },
    },
    {
      id: 'cps',
      when: [{ eq: 'child-protection' }],
      then: { subAreas: 'cps-ir,cps-ar,cps-roh,ongoing-cps,sen', disabled: '' },
    },
    {
      id: 'kinship',
      when: [{ eq: 'kinship-navigation' }],
      then: { subAreas: 'formal,informal,none', disabled: '' },
    },
    { id: 'adoption', when: [{ eq: 'adoption' }], then: { subAreas: 'post-adoption', disabled: '' } },
    { id: 'icpc', when: [{ eq: 'icpc-courtesy' }], then: { subAreas: 'icpc-incoming', disabled: '' } },
    {
      id: 'auxiliary',
      when: [{ eq: 'auxiliary-services' }],
      then: { subAreas: 'parent-guardian-out-of-home', disabled: '' },
    },
    { id: 'other', when: [{ any: true }], then: { subAreas: '', disabled: '' } },
  ],
};

/**
 * Which participant roles place a person in the Collateral group of Persons Involved / Persons
 * (comma-separated role codes). The videos show the Collateral tab with 0 and never say what makes
 * a person collateral, and the product has no collateral participant role, so the default is empty
 * (open question for the product owner).
 */
export const COLLATERAL_ROLES: DecisionTable = {
  key: 'person.collateral-roles',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['roles'],
  rules: [{ id: 'roles', when: [{ any: true }], then: { roles: '' } }],
};

/**
 * Increment 234 (OOH-25, spec part B §B4): whether a worker may add or move a person into a program
 * area by hand (`manual` true). The Out of Home program is opened only by the system, when a
 * supervisor approves the child's removal (`casework.removal-program`); the add and move routes
 * refuse it and the screens leave it out of their lists.
 */
export const PROGRAM_AREA_ENTRY: DecisionTable = {
  key: 'person.program-area-entry',
  // v2 (increment 276, GAP3-20): guardianship assistance opens only when a guardianship becomes active.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['programArea'],
  outputs: ['manual'],
  rules: [
    { id: 'out-of-home', when: [{ eq: 'out-of-home' }], then: { manual: false } },
    { id: 'guardianship-assistance', when: [{ eq: 'guardianship-assistance' }], then: { manual: false } },
    { id: 'other', when: [{ any: true }], then: { manual: true } },
  ],
};

/**
 * Increment 234 (OOH-25, spec part B §B4 "the parents get the auxiliary program"): after a child's
 * removal is approved, the case members holding one of `memberRoles` (comma-separated
 * case-member-role keys) are offered this program, starting on the removal date. The worker
 * confirms each one in the Add assignment pop-up; nothing is opened for them automatically.
 */
export const REMOVAL_PARENT_PROGRAM: DecisionTable = {
  key: 'casework.removal-parent-program',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['event'],
  outputs: ['programArea', 'subProgramArea', 'memberRoles'],
  rules: [
    {
      id: 'approved',
      when: [{ eq: 'removal-approved' }],
      then: {
        programArea: 'auxiliary-services',
        subProgramArea: 'parent-guardian-out-of-home',
        memberRoles: 'parent',
      },
    },
    { id: 'other', when: [{ any: true }], then: { programArea: '', subProgramArea: '', memberRoles: '' } },
  ],
};

export const PROGRAM_ASSIGNMENT_RULES: readonly DecisionTable[] = [
  PERSONS_START_ACTIVE,
  PROGRAM_SUB_AREAS,
  COLLATERAL_ROLES,
  // Increment 234.
  PROGRAM_AREA_ENTRY,
  REMOVAL_PARENT_PROGRAM,
];
