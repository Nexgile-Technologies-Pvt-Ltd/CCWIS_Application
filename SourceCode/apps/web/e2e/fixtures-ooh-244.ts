import type {
  OohChildRequirements,
  OohRequirementItem,
  OohSummaryView,
  OohTally,
} from '../src/app/core/api/ooh-types';
import { PERSONS } from './fixtures-cps-ir';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';

/**
 * Increment 244: a synthetic out-of-home summary (233's shape) for the in-care service case: two
 * children, every item status (done, due, due soon, overdue, not applicable, not tracked yet, no
 * access), KPIs, B6 next steps and a placement, custody and court timeline. Dates are relative to a
 * fixed synthetic "today" the server sends, so the words do not depend on the test machine's clock.
 */
export const OOH_TODAY = '2026-11-05';
const REMOVED = '2026-10-01';
const PLACED = '2026-10-02';

export const SECOND_CHILD = {
  id: '0199c000-0000-7000-8000-00000000c0b4',
  personNumber: 'P-26-00044',
  givenName: 'Riley',
  familyName: 'Testcase',
  birthDate: '2015-06-01',
  sex: 'm',
  county: null,
};

const item = (
  phase: OohRequirementItem['phase'],
  order: number,
  key: string,
  label: string,
  link: string,
  status: OohRequirementItem['status'],
  over: Partial<OohRequirementItem> = {},
): OohRequirementItem => ({
  phase,
  item: key,
  label,
  order,
  link,
  status,
  dueOn: null,
  dueSoon: false,
  completedOn: null,
  evidence: null,
  recurrenceMonths: 0,
  detail:
    status === 'not-tracked'
      ? 'Not tracked yet.'
      : status === 'no-access'
        ? 'You do not have access to these records.'
        : 'To do.',
  ...over,
});
const done = (on: string | null, label: string) => ({
  completedOn: on,
  evidence: { label, on, recordId: 'SYN-rec' },
});

const ENTRY: OohRequirementItem[] = [
  item('entry', 1, 'facilitated-meeting', 'Facilitated meeting referral', 'case/assessments', 'done', {
    ...done('2026-09-29', 'SYN facilitated meeting referral'),
  }),
  item('entry', 2, 'placement-request', 'Placement request form', 'case/assessments', 'done', {
    ...done('2026-09-30', 'SYN placement request'),
  }),
  item('entry', 3, 'citizenship', 'Citizenship', 'person/profile', 'done', {
    ...done(null, 'Citizenship recorded'),
  }),
  item('entry', 4, 'petition', 'Petition', 'case/court', 'done', {
    ...done('2026-09-30', 'SYN dependency petition'),
  }),
  item('entry', 5, 'court-order', 'Court order', 'case/court', 'overdue', {
    dueOn: '2026-10-31',
    detail: 'Was due by 2026-10-31.',
  }),
  item('entry', 6, 'removal', 'Child removal', 'case/removal', 'done', {
    ...done(REMOVED, 'Removal approved'),
  }),
  item('entry', 7, 'safety-ooh', 'Out-of-home safety assessment', 'case/assessments', 'due', {
    dueOn: '2026-11-07',
    dueSoon: true,
    detail: 'Due by 2026-11-07.',
  }),
  item('entry', 8, 'health', 'Health information', 'person/health', 'no-access'),
  item('entry', 9, 'physical-5-day', '5-day physical', 'person/health', 'not-tracked'),
  item('entry', 10, 'school', 'New school', 'person/education', 'not-applicable', {
    detail: 'Applies from age 5.',
  }),
];
const FIRST60: OohRequirementItem[] = [
  item('first-60', 1, 'cans', 'CANS out-of-home', 'case/assessments', 'due', {
    dueOn: '2026-11-30',
    detail: 'Due by 2026-11-30.',
  }),
  item('first-60', 2, 'permanency-plan', 'Permanency plan', 'case/permanency', 'done', {
    ...done('2026-10-20', 'SYN permanency plan approved'),
    dueOn: '2026-11-30',
  }),
  item('first-60', 3, 'adjudication', 'Adjudication and disposition', 'case/court', 'overdue', {
    dueOn: '2026-10-31',
    detail: 'Was due by 2026-10-31.',
  }),
  item('first-60', 4, 'case-plan', 'Case plan', 'case/case-plan', 'not-tracked'),
];
const ONGOING: OohRequirementItem[] = [
  item('ongoing', 1, 'visit', 'Monthly face-to-face visit', 'case/contacts', 'done', {
    ...done('2026-10-20', 'SYN home visit'),
    dueOn: '2026-11-20',
    recurrenceMonths: 1,
  }),
  item('ongoing', 2, 'contact-parent', 'Contact with parents', 'case/contacts', 'overdue', {
    dueOn: '2026-11-01',
    recurrenceMonths: 1,
    detail: 'Was due by 2026-11-01.',
  }),
  item('ongoing', 3, 'ytp', 'Youth transition plan', 'case/services', 'not-applicable', {
    detail: 'Applies from age 14.',
  }),
];
const NEXT: OohRequirementItem[] = [
  item('next-step', 1, 'court-order-upload', 'Court order upload', 'case/court', 'due', {
    dueOn: '2026-11-06',
    dueSoon: true,
  }),
  item('next-step', 2, 'transportation', 'Transportation plan', 'case/removal', 'due', {
    dueOn: '2026-11-16',
  }),
];

const tally = (list: readonly OohRequirementItem[]): OohTally => {
  const by = (s: OohRequirementItem['status']) => list.filter((i) => i.status === s).length;
  return {
    total: list.length,
    done: by('done'),
    due: by('due'),
    overdue: by('overdue'),
    notApplicable: by('not-applicable'),
    notTracked: by('not-tracked'),
    noAccess: by('no-access'),
  };
};
const child = (
  person: typeof PERSONS.child,
  removalId: string,
  lists: OohChildRequirements['checklists'],
  over: Partial<OohChildRequirements> = {},
): OohChildRequirements => ({
  childPersonId: person.id,
  child: person,
  removalId,
  removalOn: REMOVED,
  inCare: true,
  placementOn: PLACED,
  checklists: lists,
  tallies: {
    entry: tally(lists.entry),
    first60: tally(lists.first60),
    ongoing: tally(lists.ongoing),
    nextSteps: tally(lists.nextSteps),
  },
  ...over,
});

const FIRST = child(PERSONS.child, '0199c000-0000-7000-8000-0000000000e1', {
  entry: ENTRY,
  first60: FIRST60,
  ongoing: ONGOING,
  nextSteps: NEXT,
});
/** The second child: removal submitted, waiting for approval, no placement yet. */
const SECOND = child(
  SECOND_CHILD,
  '0199c000-0000-7000-8000-0000000000e9',
  {
    entry: ENTRY.map((i) =>
      i.item === 'removal'
        ? { ...i, status: 'due' as const, completedOn: null, evidence: null, detail: 'To do.' }
        : i.item === 'safety-ooh'
          ? {
              ...i,
              dueOn: null,
              dueSoon: false,
              status: 'due' as const,
              detail: 'Counts from the placement: no placement yet.',
            }
          : i,
    ),
    first60: FIRST60,
    ongoing: ONGOING,
    nextSteps: [],
  },
  { inCare: false, placementOn: null, removalOn: '2026-11-03' },
);

export const OOH_SUMMARY: OohSummaryView = {
  caseId: SERVICE_CASE_IN_CARE.id,
  today: OOH_TODAY,
  table: { key: 'casework.ooh-requirements', version: 1 },
  sources: [
    { key: 'assessment', visible: true },
    { key: 'court', visible: true },
    { key: 'person-health', visible: false },
  ],
  children: [FIRST, SECOND],
  kpis: {
    children: [
      {
        childPersonId: PERSONS.child.id,
        daysInCare: 35,
        currentPlacement: {
          kind: 'placement',
          name: 'SYN Maple Foster Home',
          detail: 'Family foster home',
          startOn: PLACED,
          recordId: 'SYN-pl-1',
        },
        legalStatus: {
          label: 'Agency',
          detail: 'SYN County agency',
          fromOn: REMOVED,
          recordId: 'SYN-cu-1',
        },
      },
      { childPersonId: SECOND_CHILD.id, daysInCare: null, currentPlacement: null, legalStatus: null },
    ],
    nextHearing: {
      on: '2026-11-20',
      label: 'Adjudication hearing',
      childPersonId: PERSONS.child.id,
      recordId: 'SYN-h-2',
    },
    nextDue: [
      { ...ENTRY[4]!, childPersonId: PERSONS.child.id },
      { ...FIRST60[2]!, childPersonId: PERSONS.child.id },
      { ...ONGOING[1]!, childPersonId: PERSONS.child.id },
      { ...ENTRY[6]!, childPersonId: PERSONS.child.id },
    ],
    courtVisible: true,
  },
  timeline: [
    {
      kind: 'hearing',
      childPersonId: PERSONS.child.id,
      on: '2026-11-20',
      until: null,
      label: 'Adjudication hearing',
      detail: null,
      status: 'scheduled',
      recordId: 'SYN-h-2',
    },
    {
      kind: 'placement',
      childPersonId: PERSONS.child.id,
      on: PLACED,
      until: null,
      label: 'SYN Maple Foster Home',
      detail: 'Family foster home',
      status: null,
      recordId: 'SYN-pl-1',
    },
    {
      kind: 'hearing',
      childPersonId: PERSONS.child.id,
      on: REMOVED,
      until: null,
      label: 'Shelter care hearing',
      detail: null,
      status: 'held',
      recordId: 'SYN-h-1',
    },
    {
      kind: 'custody',
      childPersonId: PERSONS.child.id,
      on: REMOVED,
      until: null,
      label: 'Legal custody: Agency',
      detail: 'SYN County agency',
      status: null,
      recordId: 'SYN-cu-1',
    },
    {
      kind: 'removal',
      childPersonId: PERSONS.child.id,
      on: REMOVED,
      until: null,
      label: 'Child removal',
      detail: 'Court ordered',
      status: null,
      recordId: '0199c000-0000-7000-8000-0000000000e1',
    },
    {
      kind: 'petition',
      childPersonId: null,
      on: '2026-09-30',
      until: null,
      label: 'SYN dependency petition',
      detail: null,
      status: 'filed',
      recordId: 'SYN-pe-1',
    },
  ],
  nextSteps: [
    {
      childPersonId: PERSONS.child.id,
      source: 'placement',
      phase: 'next-step',
      item: 'court-order-upload',
      label: 'Court order upload',
      link: 'case/court',
      status: 'due',
      dueOn: '2026-11-06',
    },
    {
      childPersonId: PERSONS.child.id,
      source: 'placement',
      phase: 'next-step',
      item: 'transportation',
      label: 'Transportation plan',
      link: 'case/removal',
      status: 'due',
      dueOn: '2026-11-16',
    },
    {
      childPersonId: PERSONS.child.id,
      source: 'checklist',
      phase: 'entry',
      item: 'court-order',
      label: 'Court order',
      link: 'case/court',
      status: 'overdue',
      dueOn: '2026-10-31',
    },
  ],
};

/** The same case for a viewer who may not read court records (233: court figures withheld). */
export const OOH_SUMMARY_NO_COURT: OohSummaryView = {
  ...OOH_SUMMARY,
  children: [OOH_SUMMARY.children[0]!],
  kpis: {
    ...OOH_SUMMARY.kpis,
    nextHearing: null,
    courtVisible: false,
    children: [{ ...OOH_SUMMARY.kpis.children[0]!, legalStatus: null }],
  },
  timeline: OOH_SUMMARY.timeline.filter((e) => !['custody', 'petition', 'hearing', 'order'].includes(e.kind)),
};
