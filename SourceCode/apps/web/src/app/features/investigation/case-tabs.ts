// The pure time helpers: the menu tests import this file without Angular.
import { shortDateTime } from '@ccwis/design/time';
import type { CaseView } from '../../core/api/ccwis-api';
import { personIdOf } from '../../shared/person-id';

/** The CPS case record sections (split from the page, increment 127). */
export type CaseTab =
  | 'contacts'
  | 'assessments'
  | 'findings'
  | 'summary'
  | 'requests'
  | 'completion'
  | 'appeal'
  | 'allegations'
  | 'documents'
  | 'intake-summary'
  | 'household'
  | 'history'
  // Increment 152 (CJAMS SDM, ASSIGNMENTS, CHILD REMOVAL, COURT, SERVICES on the CPS-IR case).
  | 'screening'
  | 'assignments'
  | 'removal'
  | 'court'
  | 'services';

/**
 * Record sections follow the case workflow (configuration), e.g. AR has a summary, no findings.
 *
 * Increment 152: the CJAMS CPS-IR order (v1 f0081, f0144): SUMMARY, CHECKLIST (the "Ready to
 * complete?" rail), PERSONS + RELATIONSHIP (Household), CONTACTS, SDM (Screening tool), MALTREATMENT
 * ALLEGATION, INVESTIGATION FINDINGS, ASSIGNMENTS, ASSESSMENTS, CHILD REMOVAL, COURT, DOCUMENTS,
 * SERVICES, DECISION (Completion); then the product's Supervisor requests, Appeal and History.
 */
export function caseTabs(c: CaseView | null): [CaseTab, string][] {
  const s = c?.sections;
  return [
    // Increment 103 (CJAMS SUMMARY tab).
    ...(c?.intakeSummary ? [['intake-summary', 'Summary'] as [CaseTab, string]] : []),
    // Increment 127: the people and relationships moved from the page into their own tab.
    ['household', 'Household'],
    ['contacts', 'Contacts and visits'],
    ['screening', 'Screening tool'],
    ['allegations', 'Maltreatment allegation'],
    ...(s?.findings ? [['findings', 'Allegations and findings'] as [CaseTab, string]] : []),
    ...(s?.summary ? [['summary', c?.summary?.label || 'Case summary'] as [CaseTab, string]] : []),
    ['assignments', 'Assignments'],
    ['assessments', 'Assessments'],
    ['removal', 'Child removal'],
    ['court', 'Court'],
    // Increment 102 (CJAMS case Documents tab).
    ['documents', 'Documents'],
    ['services', 'Services'],
    ['completion', 'Completion'],
    ['requests', 'Supervisor requests'],
    ...(s?.appeal ? [['appeal', 'Appeal'] as [CaseTab, string]] : []),
    // Increment 127: decisions and the timeline, full width (assignments have their own tab, 152).
    ['history', 'History'],
  ];
}

/** Increment 127: the response timer closes when the face-to-face is met; say so instead of a dash. */
export function responseText(c: CaseView | null, due: (key: string) => string): string {
  if (!c || c.timers.some((t) => t.key === 'face-to-face')) return due('face-to-face');
  if (c.status === 'assigned') return 'Not started';
  // Video 1 f0144 (CJAMS Response Timer chip): the first face-to-face contact's date and time.
  return c.responseMetAt ? `Met ${shortDateTime(c.responseMetAt)}` : 'Met';
}

/** Video 1 f0081 (CJAMS banner "Responsibility : Family"): the case worker's current responsibility. */
export function workerResponsibility(c: CaseView | null): string {
  return c?.assignments?.find((a) => a.userId === c.worker.id && !a.endedAt)?.responsibility ?? '';
}

/** Video 1 f0081 (CJAMS banner PID#): the head of household's Person ID. */
export function headPersonId(c: CaseView | null): string {
  const id = c?.intakeSummary?.headOfHouseholdPersonId;
  const person = id ? c?.participants.find((p) => p.personId === id)?.person : null;
  return person ? personIdOf(person) : '—';
}

/**
 * Completion checklist (client report 2026-11-17: its links did nothing): the case section where each
 * prerequisite is met. Keys come from the investigation API (completion, persons, required and
 * optional assessments); an unknown key opens nothing. Findings fall back to the allegation section
 * when the case has no findings section.
 */
export function prerequisiteTab(key: string, available: readonly CaseTab[]): CaseTab | null {
  const want: CaseTab | null =
    key === 'face-to-face-done' || key === 'overdue-reasons-approved'
      ? 'contacts'
      : key === 'relationships-recorded' || key === 'persons-confirmed'
        ? 'household'
        : key === 'findings-recorded'
          ? 'findings'
          : key === 'delayed-closure-reason'
            ? 'completion'
            : key.startsWith('assessments-') ||
                key.startsWith('household-assessments') ||
                key.includes('assessment')
              ? 'assessments'
              : null;
  if (want === 'findings' && !available.includes('findings')) return 'allegations';
  return want && available.includes(want) ? want : null;
}
