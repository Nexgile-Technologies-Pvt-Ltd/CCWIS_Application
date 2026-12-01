import { SERVICE_CASE_OPEN } from './fixtures-casework';
import { CASE, PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/**
 * Increment 213 (C-1.1–C-1.3): the persons section of the mocked CPS case and service cases, the
 * program history and the removal and placement history pop-ups. The child has an open program
 * assignment (Active in household); the parent has none (Inactive). Synthetic data only.
 */
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function card(
  who: 'child' | 'parent',
  roles: string[],
  extra: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  const p = PERSONS[who];
  const child = who === 'child';
  return {
    personId: p.id,
    personNumber: p.personNumber,
    birthDate: p.birthDate,
    birthDateEstimated: false,
    sex: p.sex,
    phones: child ? [] : [{ type: 'mobile', value: '555-0142', preferred: true }],
    address: '1 SYN Lane, SYN Town, MN 55101',
    addressConfidential: false,
    programs: child
      ? [{ programArea: 'child-protection', subProgramArea: 'cps-ir', startOn: iso(-20).slice(0, 10) }]
      : [],
    programHistoryCount: child ? 2 : 0,
    group: child ? 'household' : 'inactive',
    roles,
    personRole: child ? 'in-household' : 'other',
    headOfHousehold: !child,
    ...extra,
  };
}

const LOG = [
  {
    id: 'syn-qpl-2',
    recordType: 'intake.report',
    cardId: 'syn-qp-1',
    givenName: 'SYN',
    familyName: 'Quickcard',
    personId: null,
    activity: 'added',
    at: iso(-29),
    userName: 'SYN Intake Worker',
  },
];

const section = (cards: unknown[]) => ({ referralAt: iso(-30), cards, quickPersonLog: LOG });

const PROGRAM_HISTORY = [
  {
    id: 'syn-ph-2',
    recordType: 'investigation.case',
    programArea: 'child-protection',
    subProgramArea: 'cps-ir',
    startOn: iso(-20).slice(0, 10),
    endOn: null,
    endReason: null,
    active: true,
  },
  {
    id: 'syn-ph-1',
    recordType: 'casework.service-case',
    programArea: 'in-home-services',
    subProgramArea: 'consolidated-services',
    startOn: iso(-400).slice(0, 10),
    endOn: iso(-300).slice(0, 10),
    endReason: 'services-completed',
    active: false,
  },
];

const OUT_OF_HOME = {
  removals: [
    {
      id: 'syn-rm-1',
      caseId: SERVICE_CASE_IN_CARE.id,
      caseNumber: SERVICE_CASE_IN_CARE.caseNumber,
      episodeNo: 1,
      status: 'in-care',
      manner: 'court-ordered',
      reasons: ['neglect'],
      removedAt: iso(-12),
      exitAt: null,
      exitReason: null,
    },
  ],
  placements: [
    {
      id: 'syn-pl-1',
      caseId: SERVICE_CASE_IN_CARE.id,
      caseNumber: SERVICE_CASE_IN_CARE.caseNumber,
      setting: 'foster-family-relative',
      providerName: 'SYN Kin Home',
      status: 'approved',
      startAt: iso(-12),
      endAt: null,
      endReason: null,
    },
  ],
};

/** The mocked body for an increment 213 path, or undefined. */
export function personCardMock(path: string): unknown {
  if (path === `/investigation/cases/${CASE.id}/persons-section`)
    return section([
      card('child', ['alleged-victim']),
      card('parent', ['alleged-maltreator', 'initial-contact-caregiver']),
    ]);
  if (/^\/casework\/cases\/[^/]+\/persons-section$/.test(path))
    return section([card('child', ['child']), card('parent', ['parent'])]);
  if (/^\/persons\/[^/]+\/program-history$/.test(path)) return PROGRAM_HISTORY;
  if (/^\/casework\/persons\/[^/]+\/out-of-home-history$/.test(path)) return OUT_OF_HOME;
  return undefined;
}

export const PERSON_CARD_CASES = { cps: CASE.id, service: SERVICE_CASE_OPEN.id };
