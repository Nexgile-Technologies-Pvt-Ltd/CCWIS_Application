/**
 * Family risk assessment answers that score Neglect 2, Abuse 0 (moderate) with no override; synthetic.
 * Increment 211: item 3 is now a count (zero to three, or four or more).
 */
export const MFIRA = {
  initiatedOn: '2026-10-16T09:00',
  currentReport: 'neglect',
  priorCps: 'no',
  priorCase: 'zero-to-three',
  childrenInvolved: 'zero-to-three',
  priorInjury: 'no',
  youngestAge: 'two-plus',
  childCharacteristics: ['none'],
  caregiverAssessment: ['none'],
  physicalCare: 'no',
  caregiverCharacteristics: ['none'],
  mentalHealth: 'no',
  substance: 'no',
  secondarySubstance: 'none',
  historyAsChild: 'no',
  domesticViolence: 'no',
  housing: ['safe'],
  po1: 'no',
  po2: 'no',
  po3: 'no',
  po4: 'no',
  discretionary: 'no',
  criminalHistory: 'no',
};

/** Increment 211 (moved here in 205): safety and reassessment answers; synthetic. */
export const NO_DANGERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));
export const ALL_YES = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`s${i + 1}`, 'yes']));
export const REASSESSMENT = {
  initiatedOn: '2026-11-04T09:00',
  rr1: 'one',
  rr2: 'none',
  rr3: 'no',
  rr4: ['none'],
  rr5: 'no',
  rr6: 'no-history',
  rr7: 'none',
  rr8: 'no-history',
  rr9: 'yes',
  rr10Primary: 'demonstrated',
  rr10Secondary: 'none',
  po1: 'no',
  po2: 'no',
  po3: 'no',
  po4: 'no',
  discretionary: 'no',
};
