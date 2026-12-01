import type { DecisionTable } from '@ccwis/engine-rules';
import type { WorkflowDefinition } from '@ccwis/engine-workflow';
import { SERVICE_CASE } from './rfs.js';

/**
 * Increment 174 (CJAMS Risk of Harm document: Screen In note, images 13, 16, 17, 18; SEN document;
 * application overview diagram "Risk of Harm → Non-CPS service case"; regression suite "Risk of Harm"
 * TC_001 r26-32): a CPS intake screened in on the risk-of-harm pathway opens a service case in the
 * casework module, not a CPS case. The case reads Open from the start (no accept step), shows the
 * in-home tabs, closes with the Status/Decision dialog and the four-item CJAMS checklist.
 */

/**
 * Which kind of case a screened-in CPS pathway opens (rules are data): `service` and the
 * casework.case-config row, or `investigation` (the cps.case-workflow row of the pathway). `sen`:
 * the screening tool ticked "Substance Exposed Newborn". Risk-of-harm cases opened before this
 * increment stay CPS cases on their own workflow version.
 */
export const PATHWAY_ROUTING: DecisionTable = {
  key: 'cps.pathway-routing',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['pathway', 'sen'],
  outputs: ['caseKind', 'caseType'],
  rules: [
    {
      id: 'roh-sen',
      when: [{ eq: 'roh' }, { eq: true }],
      then: { caseKind: 'service', caseType: 'roh-sen' },
    },
    { id: 'roh', when: [{ eq: 'roh' }, { any: true }], then: { caseKind: 'service', caseType: 'roh' } },
    { id: 'cps', when: [{ any: true }, { any: true }], then: { caseKind: 'investigation', caseType: '' } },
  ],
};

/**
 * The risk-of-harm service case: the in-home service case workflow whose closure request checks only
 * the four CJAMS checklist items (Risk of Harm image17): no open legal custody with the agency; no
 * incomplete assessment (MFRA, MFIRA) waiting for approval; all persons confirmed; all service logs
 * completed with an actual start and end date. FD5/FD8: no service plan or Plan of Safe Care is
 * required to close.
 */
export const ROH_SERVICE_CASE: WorkflowDefinition = {
  ...SERVICE_CASE,
  key: 'roh.service-case',
  version: 1,
  transitions: SERVICE_CASE.transitions.map((t) =>
    t.action === 'request-closure'
      ? {
          ...t,
          guards: ['no-open-custody', 'assessments-decided', 'persons-confirmed', 'service-logs-complete'],
        }
      : t,
  ),
};

export const ROH_SERVICE_WORKFLOWS = [ROH_SERVICE_CASE] as const;
export const ROH_SERVICE_RULES = [PATHWAY_ROUTING] as const;
