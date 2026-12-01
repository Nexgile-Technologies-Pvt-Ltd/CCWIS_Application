import type { DecisionRule } from '@ccwis/engine-rules';

/**
 * Increment 174: the casework.case-config rows of the risk-of-harm service case (roh-service-case.ts),
 * kept apart so rfs.ts can add them to its table without an import cycle.
 *
 * Increment 183 (ROH-25; Risk of Harm document image16, image13 and its "SDM" section, SEN document
 * "SDM"): the case also shows the intake's SDM (read-only) and the Social History. CJAMS's
 * Participation tab is not built (the sources give it no content; open question).
 */
const IN_HOME_TABS =
  'relationships,contacts,sdm,plan,social-history,safe-care,agreement,services,assessments,purchases,removal,permanency,adoption,guardianship,expenses,court,icwa,icpc,credit,signatures,closure';

const row = (id: string, caseLabel: string, subProgramArea: string): DecisionRule => ({
  id,
  when: [{ eq: id }],
  then: {
    workflowKey: 'roh.service-case',
    caseLabel,
    // Risk of Harm image18: Program Area "In-Home Services/Family Preservation", the sub area
    // chosen by the supervisor (open question: which default, and whether it may change).
    programArea: 'in-home-services',
    subProgramArea,
    planWorkflow: 'rfs.service-plan',
    candidacyForm: 'casework.candidacy',
    closureForm: 'casework.closure',
    serviceTimer: '',
    serviceTimerLabel: '',
    // SEN document "Case Closure": the risk-of-harm criteria; no Plan of Safe Care to close (an
    // agency that wants one sets this to true).
    safeCarePlan: false,
    tabs: IN_HOME_TABS,
    // Suite r32: "Response timer should be running" (the intake's response time, SEN 48 hours).
    responseTimer: true,
  },
});

/** casework.case-config rows (added to SERVICE_CASE_CONFIG in rfs.ts). */
export const ROH_CASE_CONFIG_ROWS: readonly DecisionRule[] = [
  row('roh', 'Risk of harm service case', 'consolidated-services'),
  // SEN document: the SEN flag turns Historic when "Services to Families with Children - Intake" ends.
  row('roh-sen', 'Substance-exposed newborn service case', 'services-to-family-and-children'),
];
