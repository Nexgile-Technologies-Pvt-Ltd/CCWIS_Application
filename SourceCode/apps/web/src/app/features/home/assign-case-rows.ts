import type { CaseRow, ServiceCaseRow } from '../../core/api/ccwis-api';

/**
 * Increment 246 (out-of-home part B, B1; replaces the five tabs of increment 181): the supervisor's
 * assign inbox. One tab per kind of case, ASSIGN CASE (CPS cases), ASSIGN SERVICE CASE and ASSIGN
 * ADOPTION CASE (the confidential adoption case that breaking the link opens, increment 29), each
 * with the sub-tabs TO BE ASSIGNED, ASSIGNED and CLOSED:
 * - TO BE ASSIGNED: a service case waiting for its family worker; a CPS case still with the
 *   approving supervisor (its first status, worker and supervisor the same person);
 * - ASSIGNED: a case being worked, including one waiting for the supervisor (closure or completion)
 *   or under appeal;
 * - CLOSED: a closed service case; a completed CPS case, or one whose appeal is decided.
 * Cancelled (intake overridden) and expunged cases are in no tab.
 */
export type AssignInbox = 'case' | 'service' | 'adoption';
export type AssignTab = 'to-be-assigned' | 'assigned' | 'closed';

export const ASSIGN_INBOXES: readonly { key: AssignInbox; label: string }[] = [
  { key: 'case', label: 'Assign case' },
  { key: 'service', label: 'Assign service case' },
  { key: 'adoption', label: 'Assign adoption case' },
];

export const ASSIGN_TABS: readonly { key: AssignTab; label: string }[] = [
  { key: 'to-be-assigned', label: 'To be assigned' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'closed', label: 'Closed' },
];

/** The case type breaking the link opens (casework `break-link.ts`). */
export const ADOPTION_CASE_TYPE = 'adoption';

const SERVICE_TABS: Readonly<Record<string, AssignTab>> = {
  'to-be-assigned': 'to-be-assigned',
  open: 'assigned',
  'closure-requested': 'assigned',
  closed: 'closed',
};
const CPS_TABS: Readonly<Record<string, AssignTab>> = {
  assigned: 'assigned',
  open: 'assigned',
  'completion-requested': 'assigned',
  appeal: 'assigned',
  completed: 'closed',
  'appeal-decided': 'closed',
};

export interface Coded {
  readonly table: string | null;
  readonly value: string;
}

export interface AssignRow {
  readonly id: string;
  /** Which Assign dialog opens (the API's assign-options of that module). */
  readonly kind: 'service' | 'investigation';
  readonly inbox: AssignInbox;
  readonly tab: AssignTab;
  readonly caseNumber: string;
  readonly link: string;
  readonly headOfHousehold: string;
  /** TYPE: the configured case label (casework.case-config, or the CPS pathway's). */
  readonly type: string;
  readonly programArea: Coded;
  readonly subProgramArea: Coded;
  readonly status: string;
}

export function fromServiceCase(c: ServiceCaseRow): AssignRow | null {
  const tab = SERVICE_TABS[c.status];
  if (!tab) return null;
  return {
    id: c.id,
    kind: 'service',
    inbox: c.caseType === ADOPTION_CASE_TYPE ? 'adoption' : 'service',
    tab,
    caseNumber: c.caseNumber,
    link: `/app/casework/cases/${c.id}`,
    headOfHousehold: c.headOfHousehold || '—',
    type: c.caseLabel || '—',
    programArea: { table: 'program-area', value: c.programArea },
    subProgramArea: { table: 'sub-program-area', value: c.subProgramArea ?? '' },
    status: c.status,
  };
}

export function fromCpsCase(c: CaseRow): AssignRow | null {
  const listed = CPS_TABS[c.status];
  if (!listed) return null;
  // The list gives names, not ids: a case still with its supervisor names them both the same.
  const waiting = c.status === 'assigned' && Boolean(c.supervisor) && c.worker === c.supervisor;
  return {
    id: c.id,
    kind: 'investigation',
    inbox: 'case',
    tab: waiting ? 'to-be-assigned' : listed,
    caseNumber: c.caseNumber,
    link: `/app/investigation/cases/${c.id}`,
    headOfHousehold: c.headOfHousehold || '—',
    type: c.caseLabel || '—',
    programArea: { table: null, value: 'CPS' },
    subProgramArea: { table: null, value: c.pathway === 'ar' ? 'AR' : c.pathway === 'ir' ? 'IR' : '' },
    status: c.status,
  };
}

/** The rows of every tab, service cases first, each list in the order the API gave. */
export function assignRows(service: readonly ServiceCaseRow[], cps: readonly CaseRow[]): AssignRow[] {
  return [
    ...service.map(fromServiceCase).filter((r) => r !== null),
    ...cps.map(fromCpsCase).filter((r) => r !== null),
  ];
}

/**
 * The inbox tabs shown: ASSIGN CASE when the user may read CPS cases, ASSIGN SERVICE CASE always
 * (assigning service cases is what the inbox is for), ASSIGN ADOPTION CASE once an adoption case
 * exists in the user's list.
 */
export function inboxTabs(
  rows: readonly AssignRow[],
  cps: boolean,
): readonly { key: AssignInbox; label: string }[] {
  return ASSIGN_INBOXES.filter(
    (t) => t.key === 'service' || (t.key === 'case' ? cps : rows.some((r) => r.inbox === t.key)),
  );
}
