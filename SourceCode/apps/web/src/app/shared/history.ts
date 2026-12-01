import type { TimelineEntry, Tone } from '@ccwis/design/angular';
import type { HistoryEntry } from '../core/api/ccwis-api';
import { CASEWORK_HISTORY, type Describe } from './history-casework';
import { fallbackTitle, ONGOING_HISTORY } from './history-ongoing';

const MAP: Record<string, Describe> = {
  // Service cases (request for services, increment 7)
  // Increment 85: the SDM screening tool
  'report.sdm-saved': {
    title: 'Screening tool saved',
    category: 'Intake',
    icon: 'edit',
    tone: 'info',
  },
  'report.details-saved': {
    title: 'Request details recorded',
    category: 'Intake',
    icon: 'edit',
    tone: 'info',
  },
  ...CASEWORK_HISTORY,
  ...ONGOING_HISTORY,
  'report.created': { title: 'Report received', category: 'Intake', icon: 'phone', tone: 'info' },
  'report.updated': { title: 'Report details updated', category: 'Intake', icon: 'edit', tone: 'neutral' },
  'report.participant-added': {
    title: 'Person added to the report',
    category: 'Intake',
    icon: 'person',
    tone: 'neutral',
  },
  'report.allegation-added': {
    title: 'Allegation recorded',
    category: 'Intake',
    icon: 'report',
    tone: 'warning',
  },
  'report.submitted': { title: 'Submitted for screening', category: 'Approvals', icon: 'send', tone: 'info' },
  'report.screen-in': { title: 'Screened in', category: 'Approvals', icon: 'check_circle', tone: 'success' },
  'report.screen-out': { title: 'Screened out', category: 'Approvals', icon: 'cancel', tone: 'neutral' },
  'report.return': {
    title: 'Returned to intake worker',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
  'report.override-screen-out': {
    title: 'Screening overridden: screened out',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
  'report.override-return': {
    title: 'Screening overridden: returned',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
  'investigation.summary-saved': {
    title: 'Case summary saved',
    category: 'Case',
    icon: 'edit',
    tone: 'info',
  },
  'investigation.opened': {
    title: 'Case opened',
    category: 'Case',
    icon: 'folder_open',
    tone: 'info',
  },
  'investigation.accepted': {
    title: 'Case accepted by worker',
    category: 'Case',
    icon: 'verified',
    tone: 'success',
  },
  'investigation.participant-added': {
    title: 'Person added to the case',
    category: 'Case',
    icon: 'person',
    tone: 'neutral',
  },
  'investigation.relationship-recorded': {
    title: 'Relationship recorded',
    category: 'Case',
    icon: 'people',
    tone: 'neutral',
  },
  'investigation.contact-recorded': {
    title: 'Contact recorded',
    category: 'Contacts',
    icon: 'connect_without_contact',
    tone: 'info',
  },
  'investigation.contact-edited': {
    title: 'Contact edited',
    category: 'Contacts',
    icon: 'edit',
    tone: 'neutral',
  },
  'investigation.contact-addendum': {
    title: 'Contact addendum',
    category: 'Contacts',
    icon: 'edit',
    tone: 'neutral',
  },
  'investigation.assessment-submitted': {
    title: 'Assessment submitted',
    category: 'Assessments',
    icon: 'assessment',
    tone: 'info',
  },
  'investigation.assessment-approved': {
    title: 'Assessment approved',
    category: 'Assessments',
    icon: 'check_circle',
    tone: 'success',
  },
  'investigation.assessment-returned': {
    title: 'Assessment returned',
    category: 'Assessments',
    icon: 'undo',
    tone: 'warning',
  },
  // Increment 147: drafts, changes and resending.
  'investigation.assessment-drafted': {
    title: 'Assessment saved as a draft',
    category: 'Assessments',
    icon: 'edit',
    tone: 'neutral',
  },
  'investigation.assessment-revised': {
    title: 'Assessment changed',
    category: 'Assessments',
    icon: 'edit',
    tone: 'neutral',
  },
  'investigation.assessment-resubmitted': {
    title: 'Assessment sent again',
    category: 'Assessments',
    icon: 'assessment',
    tone: 'info',
  },
  'investigation.assessment-deleted': {
    title: 'Assessment draft deleted',
    category: 'Assessments',
    icon: 'delete',
    tone: 'neutral',
  },
  'investigation.finding-recorded': {
    title: 'Finding recorded',
    category: 'Findings',
    icon: 'flag',
    tone: 'warning',
  },
  'investigation.completion-requested': {
    title: 'Completion requested',
    category: 'Approvals',
    icon: 'send',
    tone: 'info',
  },
  'investigation.completion-returned': {
    title: 'Completion returned',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
  'investigation.completed': {
    title: 'Case completed',
    category: 'Approvals',
    icon: 'verified',
    tone: 'success',
  },
  'investigation.cancelled': { title: 'Case cancelled', category: 'Case', icon: 'cancel', tone: 'neutral' },
  'investigation.appeal-assigned': {
    title: 'Appeal assigned',
    category: 'Appeal',
    icon: 'account_balance',
    tone: 'info',
  },
  'investigation.appeal-decided': {
    title: 'Appeal decided',
    category: 'Appeal',
    icon: 'account_balance',
    tone: 'success',
  },
  'investigation.expunged': { title: 'Record expunged', category: 'Appeal', icon: 'delete', tone: 'neutral' },
  'approval.approved': {
    title: 'Approved by supervisor',
    category: 'Approvals',
    icon: 'verified_user',
    tone: 'success',
  },
  'approval.returned': {
    title: 'Returned by supervisor',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
};

function requestTitle(action: string): Describe | null {
  const m =
    /^investigation\.(overdue-reason|pathway-change|service-connection)-(submitted|approved|returned)$/.exec(
      action,
    );
  if (!m) return null;
  const what = {
    'overdue-reason': 'Overdue reason',
    'pathway-change': 'Pathway change',
    'service-connection': 'Service case connection',
  }[m[1] as 'overdue-reason'];
  const tone: Tone = m[2] === 'approved' ? 'success' : m[2] === 'returned' ? 'warning' : 'info';
  return {
    title: `${what} ${m[2]}`,
    category: 'Approvals',
    icon: m[2] === 'submitted' ? 'send' : 'verified_user',
    tone,
  };
}

function detailOf(h: HistoryEntry): string {
  const d = h.detail ?? {};
  const parts = [h.actorName];
  for (const key of [
    'type',
    'kind',
    'note',
    'reason',
    'disposition',
    'decision',
    'finding',
    'caseNumber',
    'title',
  ]) {
    const v = d[key];
    if (typeof v === 'string' && v && v.length < 120) parts.push(v);
  }
  return parts.join(' · ');
}

/** Audit history → timeline entries (engineering-standard §6.10: history comes from the audit stream). */
export function toTimeline(history: readonly HistoryEntry[]): TimelineEntry[] {
  return history
    // Increment 136: record views (who opened the record) are audit, not events of the record.
    .filter((h) => h.action !== 'report.updated' && !h.action.endsWith('.viewed'))
    .map((h) => {
      const d = MAP[h.action] ??
        requestTitle(h.action) ?? {
          title: fallbackTitle(h.action),
          category: 'Other',
          icon: 'info_outline',
          tone: 'neutral' as Tone,
        };
      return {
        at: h.at,
        title: d.title,
        detail: detailOf(h),
        category: d.category,
        icon: d.icon,
        tone: d.tone,
      };
    });
}
