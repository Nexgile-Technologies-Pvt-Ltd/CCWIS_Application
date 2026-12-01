/**
 * Increment 206: synthetic answers to the screening instruments (casework.pads v2, the youth
 * trafficking indicators screen and the exit survey), for the integration specs that submit them.
 */
const no = (keys: readonly string[]): Record<string, string> =>
  Object.fromEntries(keys.map((k) => [k, 'no']));
const PADS_ITEMS = Array.from({ length: 13 }, (_, i) => `q${i + 1}`);

/** A complete Caregiver Substance Use Screening for one client of the case (item 3 answered Yes). */
export const padsAnswers = (personId: string): Record<string, unknown> => ({
  clients: [{ person: personId, dob: null, address: 'SYN 1 Example Street', contact: '555-0100' }],
  ...no(PADS_ITEMS),
  q3: 'yes',
  q3Comment: 'SYN: paraphernalia seen.',
  consent: 'yes',
  dateReferred: '2026-11-03',
  caseworkerComments: 'SYN screening.',
});

/** A complete Youth Trafficking Indicators Screen for a child of the case (item 2 answered Yes). */
export const qyitAnswers = (childId: string) => ({
  youth: [{ person: childId, age: null, personId: null }],
  refused: false,
  ...no(['item1', 'item3', 'item4']),
  item2: 'yes',
  referralRequired: 'yes',
  referralTo: 'regional-navigator',
  completedAt: '2026-11-04T10:00',
});

/** A Transition to Adulthood Exit Survey for a youth who is not eligible (no questions asked). */
export const exitSurveyAnswers = (personId: string, jurisdiction?: string) => ({
  ...(jurisdiction ? { jurisdiction } : {}),
  youth: [{ person: personId, personId: 'SYN-100', firstInitial: 'S', lastInitial: 'Y', dob: null }],
  eligible: 'no-runaway',
});
