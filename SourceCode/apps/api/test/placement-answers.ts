/**
 * Increments 209–210: complete synthetic answers for the placement instruments (the required
 * answers of each form, for the integration specs). Synthetic data only.
 */

const NOW = '2026-11-04T10:00';

/** The facilitated meeting referral with an FTDM for Placement Change/Stability. */
export const meetingReferral = (child: string) => ({
  referralOn: '2026-11-04',
  youth: [{ personId: child }],
  orderControllingConduct: 'no',
  orderProtectiveSupervision: 'no',
  purpose: 'SYN: the family understands the meeting is about placement stability.',
  parentsInFacility: 'no',
  writNeeded: 'no',
  preferredLocation: 'SYN agency office',
  specialNeeds: 'no',
  mtFtdm: true,
  kdPlacementChange: true,
  submitForApproval: 'review',
  completedAt: NOW,
});

export const placementRequest = (child: string) => ({
  personsVerified: 'confirmed',
  youth: [{ personId: child }],
  reason: 'SYN: the current placement cannot meet the youth’s needs.',
  cansReview: 'SYN: the team agrees with the scoring.',
  youthFeelings: 'SYN',
  youthAttitude: 'SYN',
  parentAttitude: 'SYN',
  familyInvolvement: 'SYN',
  visitationPlan: 'SYN: weekly visits.',
  docCans: true,
  docCansStatus: 'pending',
  schoolLast90Days: 'SYN: attending regularly.',
  medicationsPrescribed: 'yes',
  medications: [{ medicationName: 'SYN medication', available: 'yes', taking: 'yes' }],
  ftdmSignedAt: NOW,
  ftdmDetermination: 'clinical-needs',
  initiatedAt: NOW,
  caseworkerSignedAt: NOW,
  caseworkerComments: 'SYN comments',
});

const SANITATION = [
  'hotColdWater',
  'heating',
  'cooking',
  'lighting',
  'refrigeration',
  'toilet',
  'exposedWiring',
  'smokeDetectors',
  'peelingPaint',
  'peelingPlaster',
  'electricalWorking',
  'peelingWallPaper',
  'brokenWindows',
  'brokenDoors',
  'brokenSteps',
  'holesWalls',
  'holesFloors',
  'holesCeilings',
  'rodents',
  'insects',
  'sanitationOther',
];

export const homeHealth = (child: string, reassessDays: number) => ({
  caretaker: child,
  children: [{ personId: child }],
  bedrooms: 2,
  ...Object.fromEntries(SANITATION.map((k) => [k, 'no'])),
  summary: 'SYN: no problems identified.',
  inventoryResult: 'meets',
  reassessDays,
  completedAt: NOW,
  submitForApproval: 'review',
});

export const placementNotice = (child: string, entryType: 'entry' | 'exit') => ({
  startOn: '2026-11-04',
  entryType,
  child: [{ personId: child }],
  ...(entryType === 'entry' ? { entryAt: NOW } : { exitAt: NOW }),
  providerName: 'SYN Provider Organization',
  placementType: 'foster-family-relative',
});
