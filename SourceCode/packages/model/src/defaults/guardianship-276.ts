import type { DecisionTable } from '@ccwis/engine-rules';

/** Increment 276 (GAP3-18…3-20, GAP4-23): the program area a guardianship opens when it becomes active. */
export const GUARDIANSHIP_ASSISTANCE_AREA = 'guardianship-assistance';

/**
 * Increment 276 (GAP3-18, GAP3-19, GAP3-20; "on GAP rate approval the system end-dates the child's
 * out-of-home program assignment at the guardianship start date and opens a guardianship
 * assistance program assignment starting that date, updated by the approving supervisor"): what
 * makes a finalised guardianship active and what that does to the child's program assignments.
 *
 * Input `trigger`, sent by the subsidy model (finance): `first-rate-approved` when the supervisor
 * approves the guardianship's first subsidy rate period (the video's moment). An agency that does
 * not activate guardianships sets `activate` false on that row.
 *
 * Outputs: `activate` (whether this trigger activates the guardianship); `programArea` /
 * `subProgramArea` (the program opened for the child from the guardianship start, which is the
 * agreement start: the custody and guardianship order date); `endProgramArea` and `endReason` (the
 * child's open program ended on that date, code table `program-end-reason`; '' keeps it open).
 */
export const GUARDIANSHIP_ACTIVATION: DecisionTable = {
  key: 'casework.guardianship-activation',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['trigger'],
  outputs: ['activate', 'programArea', 'subProgramArea', 'endProgramArea', 'endReason'],
  rules: [
    {
      id: 'first-rate-approved',
      when: [{ eq: 'first-rate-approved' }],
      then: {
        activate: true,
        programArea: GUARDIANSHIP_ASSISTANCE_AREA,
        subProgramArea: '',
        endProgramArea: 'out-of-home',
        endReason: 'moved-program',
      },
    },
    {
      id: 'other',
      when: [{ any: true }],
      then: { activate: false, programArea: '', subProgramArea: '', endProgramArea: '', endReason: '' },
    },
  ],
};

/**
 * Increment 276 (GAP3-18, GAP3-19, GAP4-23: "Guardianship Assistance Program, Out of Home" on the
 * dashboard row and the combined case code in the case header): how a service case's program label
 * is built. The label lists the case's own program area and every program area open for a person
 * on the case whose row says `include`, in `order`, joined with ", "; the code joins their `code`
 * values with "/". Areas without a row are not listed (their order is 99, code '').
 */
export const CASE_PROGRAM_LABEL: DecisionTable = {
  key: 'casework.case-program-label',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['programArea'],
  outputs: ['include', 'order', 'code'],
  rules: [
    {
      id: 'guardianship-assistance',
      when: [{ eq: GUARDIANSHIP_ASSISTANCE_AREA }],
      then: { include: true, order: 1, code: 'GA' },
    },
    { id: 'out-of-home', when: [{ eq: 'out-of-home' }], then: { include: true, order: 2, code: 'OOH' } },
    { id: 'adoption', when: [{ eq: 'adoption' }], then: { include: true, order: 3, code: 'ADO' } },
    { id: 'in-home', when: [{ eq: 'in-home-services' }], then: { include: false, order: 10, code: 'IHS' } },
    { id: 'cps', when: [{ eq: 'child-protection' }], then: { include: false, order: 11, code: 'CPS' } },
    { id: 'other', when: [{ any: true }], then: { include: false, order: 99, code: '' } },
  ],
};

export const GUARDIANSHIP_276_RULES = [GUARDIANSHIP_ACTIVATION, CASE_PROGRAM_LABEL] as const;
