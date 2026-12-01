import type { Condition, DecisionRule, DecisionTable } from '@ccwis/engine-rules';

/**
 * CPS-IR decision tables shipped as product defaults (PR5, ADR-0005). They stand in for a licensed
 * screening instrument (P2-Q4): an agency with SDM loads its own tables. Every result records the
 * table key and version used.
 */

/** Groups maltreatment types for screening; COLLECT returns one category per type. */
export const MALTREATMENT_CATEGORY: DecisionTable = {
  key: 'cps-ir.maltreatment-category',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['category'],
  rules: [
    {
      id: 'abuse',
      when: [{ in: ['physical-abuse', 'sexual-abuse', 'trafficking'] }],
      then: { category: 'abuse' },
    },
    {
      id: 'neglect',
      when: [{ in: ['neglect', 'medical-neglect', 'mental-injury'] }],
      then: { category: 'neglect' },
    },
    { id: 'risk-of-harm', when: [{ eq: 'risk-of-harm' }], then: { category: 'risk-of-harm' } },
    { id: 'other', when: [{ any: true }], then: { category: 'other' } },
  ],
};

const SCREENING_INPUTS = [
  'immediate',
  'fatality',
  'hasAbuse',
  'youngestAge',
  'onlyRiskOfHarm',
  'sdm',
  'sdmHours',
  'pathwayIr',
  'screenInOverride',
  'screenOutOverride',
] as const;

/** One screening row: conditions by input name (others match anything). */
function rule(
  id: string,
  when: Partial<Record<(typeof SCREENING_INPUTS)[number], Condition>>,
  responseHours: number,
  pathway: string,
  recommendation = 'screen-in',
): DecisionRule {
  return {
    id,
    when: SCREENING_INPUTS.map((i) => when[i] ?? { any: true }),
    then: { responseHours, pathway, recommendation },
  };
}

/**
 * Response time and recommended pathway (model2.json rules: child under 1 or fatality forces IR;
 * IR wins ties; immediate criteria force an immediate response; risk of harm alone is accepted as
 * non-CPS, a service case with no investigation, unless a severity rule applies). Hours: 0 = immediate.
 */
export const SCREENING_RESPONSE: DecisionTable = {
  key: 'cps-ir.screening-response',
  // v3 (increment 85): SDM facts (sdm: not-done | none | sen | ir | ar | roh, the fastest marked
  // item's hours, the screen-in and screen-out overrides) and a recommendation. Reports without SDM
  // (sdm = not-done) are screened exactly as v2 was.
  // v4 (increment 86): pathwayIr (the CJAMS CPS response type criteria) and SEN within 48 hours.
  version: 4,
  hitPolicy: 'FIRST',
  inputs: [
    'immediate',
    'fatality',
    'hasAbuse',
    'youngestAge',
    'onlyRiskOfHarm',
    'sdm',
    'sdmHours',
    'pathwayIr',
    'screenInOverride',
    'screenOutOverride',
  ],
  outputs: ['responseHours', 'pathway', 'recommendation'],
  rules: [
    rule('screen-out-override', { screenOutOverride: { eq: true } }, 120, 'ar', 'screen-out'),
    rule('immediate', { immediate: { eq: true } }, 0, 'ir'),
    rule('fatality', { fatality: { eq: true } }, 24, 'ir'),
    // CJAMS: a substance-exposed newborn is decided last and is accepted as non-CPS.
    rule('sdm-sen', { sdm: { eq: 'sen' } }, 48, 'roh', 'non-cps'),
    rule('sdm-ir-24', { sdm: { eq: 'ir' }, sdmHours: { lte: 24 } }, 24, 'ir'),
    rule('sdm-ir', { sdm: { eq: 'ir' } }, 120, 'ir'),
    // CPS response type: a mandatory or discretionary criterion (or out-of-home placement) means IR.
    rule(
      'sdm-pathway-ir-24',
      { sdm: { eq: 'ar' }, pathwayIr: { eq: true }, sdmHours: { lte: 24 } },
      24,
      'ir',
    ),
    rule('sdm-pathway-ir', { sdm: { eq: 'ar' }, pathwayIr: { eq: true } }, 120, 'ir'),
    rule('sdm-infant', { sdm: { eq: 'ar' }, youngestAge: { lt: 1 } }, 24, 'ir'),
    rule('sdm-ar-24', { sdm: { eq: 'ar' }, sdmHours: { lte: 24 } }, 24, 'ar'),
    rule('sdm-ar', { sdm: { eq: 'ar' } }, 120, 'ar'),
    rule('sdm-roh', { sdm: { eq: 'roh' } }, 120, 'roh', 'non-cps'),
    rule('screen-in-override', { screenInOverride: { eq: true } }, 24, 'ir'),
    rule('sdm-none', { sdm: { eq: 'none' } }, 120, 'ar', 'screen-out'),
    // Without SDM: the v2 rules, in the v2 order.
    rule('abuse', { hasAbuse: { eq: true } }, 24, 'ir'),
    rule('infant', { youngestAge: { lt: 1 } }, 24, 'ir'),
    // After every severity rule, so immediate, fatality and infant reports still go to IR.
    rule('risk-of-harm-only', { onlyRiskOfHarm: { eq: true } }, 120, 'roh', 'non-cps'),
    rule('default', {}, 120, 'ar'),
  ],
};

/** Durations of the CPS-IR timers (model2.json timers), in hours. */
export const TIMER_DURATIONS: DecisionTable = {
  key: 'cps-ir.timer-durations',
  // v2 (increment 89): case closure by pathway (case-closure-ir, case-closure-ar; CJAMS: 60 days for both,
  // the agency sets its own), falling back to case-closure.
  version: 2,
  hitPolicy: 'UNIQUE',
  inputs: ['timer'],
  outputs: ['hours'],
  rules: [
    { id: 'submission', when: [{ eq: 'intake-submission' }], then: { hours: 120 } },
    { id: 'approval', when: [{ eq: 'screening-approval' }], then: { hours: 2 } },
    { id: 'override', when: [{ eq: 'override-window' }], then: { hours: 120 } },
    { id: 'contact-edit', when: [{ eq: 'contact-edit-window' }], then: { hours: 24 } },
    { id: 'closure', when: [{ eq: 'case-closure' }], then: { hours: 1440 } },
    { id: 'closure-ir', when: [{ eq: 'case-closure-ir' }], then: { hours: 1440 } },
    { id: 'closure-ar', when: [{ eq: 'case-closure-ar' }], then: { hours: 1440 } },
    { id: 'appeal-window', when: [{ eq: 'appeal-visibility' }], then: { hours: 2880 } },
    { id: 'case-request', when: [{ eq: 'case-request-approval' }], then: { hours: 48 } },
    // Product default, not in the prototype: time for the appeal worker to decide (configurable).
    { id: 'appeal-decision', when: [{ eq: 'appeal-decision' }], then: { hours: 720 } },
  ],
};

/** Years from report received to expungement eligibility, by finding (model2.json timers). */
export const EXPUNGEMENT_PERIOD: DecisionTable = {
  key: 'cps-ir.expungement-period',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['disposition'],
  outputs: ['years'],
  rules: [
    { id: 'indicated', when: [{ eq: 'indicated' }], then: { years: 25 } },
    { id: 'unsubstantiated', when: [{ eq: 'unsubstantiated' }], then: { years: 5 } },
    { id: 'ruled-out', when: [{ eq: 'ruled-out' }], then: { years: 2 } },
  ],
};

export const CPS_IR_RULES = [
  MALTREATMENT_CATEGORY,
  SCREENING_RESPONSE,
  TIMER_DURATIONS,
  EXPUNGEMENT_PERIOD,
] as const;
