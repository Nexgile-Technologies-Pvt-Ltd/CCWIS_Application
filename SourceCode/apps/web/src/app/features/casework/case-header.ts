import type { ServiceCaseView } from '../../core/api/casework-types';

export interface CaseHeader {
  readonly childWorker: string;
  readonly administrativeWorker: string;
  readonly reviewer: string;
  /** The "Decision" half of CJAMS "Status / Decision" ("Open / Inprogress", "Closed / Close Case"). */
  readonly decision: string;
}

/**
 * Increment 156 (CJAMS service case header, v3 35m40s and 46m24s):
 * - Child Worker and Administrative Worker: the open case assignments with those responsibilities
 *   (assignment-responsibility `child` and `administrative`, recorded by Assign Case, increment 145);
 *   blank when none, as the video shows them;
 * - Reviewer: the supervisor an item of the case waits on (the newest pending approval's assignee),
 *   else the case supervisor. In the video the reviewer differs by who is signed in; what it means
 *   is an open question;
 * - Decision: "In progress" while the case is open (closure in review included), the closure
 *   decision once closed.
 */
export function caseHeader(
  c: ServiceCaseView | null,
  label: (table: string, key: string) => string,
): CaseHeader {
  if (!c) return { childWorker: '', administrativeWorker: '', reviewer: '', decision: '' };
  const open = (c.assignments ?? []).filter((a) => !a.endedAt);
  const who = (responsibility: string) =>
    open
      .filter((a) => a.responsibility === responsibility)
      .map((a) => a.userName)
      .join(', ');
  const pending = (c.decisions ?? []).find((d) => d.status === 'pending' && d.recordId === c.id);
  return {
    childWorker: who('child'),
    administrativeWorker: who('administrative'),
    reviewer: pending?.assignedToName ?? c.supervisor.name,
    decision:
      c.status === 'closed'
        ? c.closureDecision
          ? label('closure-decision', c.closureDecision)
          : 'Closed'
        : c.status === 'cancelled'
          ? '—'
          : // Increment 190 (KIN-41, Kinship suite r35): the case type's own wording ("Accepted").
            c.openDecision || 'In progress',
  };
}
