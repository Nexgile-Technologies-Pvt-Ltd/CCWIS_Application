import { DRAFT_READY_ID, OOH_228_DRAFTS, OOH_228_OPEN } from './fixtures-ooh-228';

/**
 * Increment 242 (spec part B, B4): the removal form's code tables as the product defaults give them
 * (B4 wording; synthetic subsets where the list is long), the case views and the supervisor's
 * approval trail. Synthetic only.
 */
const values = (rows: readonly (readonly [string, string])[]) => rows.map(([key, label]) => ({ key, label }));

export const B4_CODES: Record<string, { key: string; label: string }[]> = {
  'placement-on-entry': values([
    ['adult-correctional', 'Adult Correctional Facility'],
    ['foster-home', 'Agency Foster Home'],
    ['detention', 'Detention'],
    ['group-home', 'Group Home'],
    ['kinship-home', 'Kinship Home (Relative or "Fictive Kin")'],
    ['hospital', 'Medical Hospital'],
  ]),
  'removal-reason': values([
    ['abandonment', 'Abandonment'],
    ['neglect', 'Neglect'],
    ['sex-trafficking', 'Sex Trafficking'],
    ['sexual-abuse', 'Sexual Abuse'],
  ]),
  'reasonable-efforts': values([
    ['child-care', 'Child Care'],
    ['child-oriented-activity', 'Child Oriented Activity'],
    ['chore-services', 'Chore Services'],
    [
      'emergency-reasonable',
      'Due to an alleged emergency situation, removal from the home is reasonable under the circumstances',
    ],
    [
      'emergent-no-efforts',
      'Due to the Emergent Nature of the Situation, Reasonable Efforts could not be made',
    ],
  ]),
  'no-efforts-reason': values([
    ['aggravated-circumstances', 'Aggravated circumstances exists'],
    ['imminent-danger', 'Imminent danger exists'],
    ['safety-influences', 'Safety Influences exists and can not be controlled with an in-home safety plan'],
    [
      'youth-community-safety',
      'Youth and/or community safety influences exist and cannot be controlled by in-home safety plan',
    ],
  ]),
  'afcars-condition': values([
    ['adhd', 'ADHD'],
    ['autism', 'Autism Spectrum Disorder'],
    ['developmental-delay', 'Developmental Delay'],
  ]),
};

/** The open case (two children, no removal) and the server's evaluated efforts table. */
export const OOH_242_OPEN = { ...OOH_228_OPEN, effortsAskingReason: ['emergent-no-efforts'] };

/** Riley's removal waits for the supervisor (Avery's is still a draft). */
export const OOH_242_SUBMITTED = {
  ...OOH_228_DRAFTS,
  effortsAskingReason: ['emergent-no-efforts'],
  removals: OOH_228_DRAFTS.removals.map((r) =>
    r.id === DRAFT_READY_ID ? { ...r, status: 'submitted', statusLabel: 'Waiting for the supervisor' } : r,
  ),
};

export const PENDING_APPROVAL_ID = '0199c000-0000-7000-8000-0000000242a1';
export const REMOVAL_TRAIL = [
  {
    id: '0199c000-0000-7000-8000-0000000242a0',
    kind: 'casework.removal',
    title: 'Removal · SVC-26-00001',
    status: 'returned',
    requestedAt: '2026-11-01T14:00:00Z',
    requestedByName: 'SYN Case Worker',
    assignedToName: 'SYN Case Supervisor',
    decidedAt: '2026-11-01T16:00:00Z',
    decidedByName: 'SYN Case Supervisor',
    justification: 'Removal episode 1',
    note: 'SYN: add the secondary caregiver.',
    version: 2,
  },
  {
    id: PENDING_APPROVAL_ID,
    kind: 'casework.removal',
    title: 'Removal · SVC-26-00001',
    status: 'pending',
    requestedAt: '2026-11-02T14:00:00Z',
    requestedByName: 'SYN Case Worker',
    assignedToName: null,
    decidedAt: null,
    decidedByName: null,
    justification: 'Removal episode 1',
    note: null,
    version: 3,
  },
];

/** GET HISTORY: the child's profile has ADHD current. */
export const PROFILE_DISABILITIES = { diagnosed: 'select-disability', conditions: { adhd: 'yes' } };
