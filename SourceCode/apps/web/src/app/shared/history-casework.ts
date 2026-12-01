import type { Tone } from '@ccwis/design/angular';

export interface Describe {
  readonly title: string;
  readonly category: string;
  readonly icon: string;
  readonly tone: Tone;
}

/** Timeline titles for service case, removal and placement events (casework module). */
export const CASEWORK_HISTORY: Record<string, Describe> = {
  'casework.case-opened': {
    title: 'Service case opened',
    category: 'Case',
    icon: 'folder_open',
    tone: 'info',
  },
  'casework.case-assigned': {
    title: 'Family worker assigned',
    category: 'Case',
    icon: 'person',
    tone: 'success',
  },
  'casework.plan-version-started': {
    title: 'Service plan version started',
    category: 'Plan',
    icon: 'edit',
    tone: 'info',
  },
  // Increment 151 (CJAMS versions grid: delete a draft version).
  'casework.plan-version-deleted': {
    title: 'Service plan version deleted',
    category: 'Plan',
    icon: 'delete',
    tone: 'neutral',
  },
  'casework.plan-item-added': {
    title: 'Service plan item added',
    category: 'Plan',
    icon: 'add',
    tone: 'neutral',
  },
  'casework.plan-item-removed': {
    title: 'Service plan item removed',
    category: 'Plan',
    icon: 'delete',
    tone: 'neutral',
  },
  'casework.candidacy-saved': {
    title: 'Candidacy determination saved',
    category: 'Plan',
    icon: 'assessment',
    tone: 'info',
  },
  'casework.plan-submitted': {
    title: 'Service plan sent to the supervisor',
    category: 'Approvals',
    icon: 'send',
    tone: 'info',
  },
  'casework.plan-approved': {
    title: 'Service plan approved',
    category: 'Approvals',
    icon: 'verified',
    tone: 'success',
  },
  'casework.plan-returned': {
    title: 'Service plan returned',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
  'casework.closure-saved': { title: 'Closure record saved', category: 'Case', icon: 'edit', tone: 'info' },
  'casework.closure-requested': {
    title: 'Closure requested',
    category: 'Approvals',
    icon: 'send',
    tone: 'info',
  },
  'casework.closure-returned': {
    title: 'Closure returned',
    category: 'Approvals',
    icon: 'undo',
    tone: 'warning',
  },
  'casework.case-closed': {
    title: 'Service case closed',
    category: 'Approvals',
    icon: 'verified',
    tone: 'success',
  },
  'casework.case-reopened': {
    title: 'Service case reopened',
    category: 'Case',
    icon: 'folder_open',
    tone: 'warning',
  },
  'casework.removal-recorded': {
    title: 'Removal recorded',
    category: 'Case',
    icon: 'edit',
    tone: 'info',
  },
  'casework.shelter-hearing-recorded': {
    title: 'Shelter care hearing recorded',
    category: 'Case',
    icon: 'event',
    tone: 'info',
  },
  'casework.removal-submitted': {
    title: 'Removal sent to the supervisor',
    category: 'Case',
    icon: 'send',
    tone: 'info',
  },
  'casework.removal-approved': {
    title: 'Removal approved: child in care',
    category: 'Case',
    icon: 'check_circle',
    tone: 'warning',
  },
  'casework.removal-returned': {
    title: 'Removal returned for changes',
    category: 'Case',
    icon: 'undo',
    tone: 'warning',
  },
  'casework.placement-submitted': {
    title: 'Placement sent to the supervisor',
    category: 'Case',
    icon: 'send',
    tone: 'info',
  },
  'casework.placement-approved': {
    title: 'Placement approved',
    category: 'Case',
    icon: 'home',
    tone: 'success',
  },
  'casework.placement-returned': {
    title: 'Placement not approved',
    category: 'Case',
    icon: 'undo',
    tone: 'warning',
  },
  'casework.exit-requested': {
    title: 'Exit from care requested',
    category: 'Case',
    icon: 'send',
    tone: 'info',
  },
  'casework.exit-returned': {
    title: 'Exit from care returned',
    category: 'Case',
    icon: 'undo',
    tone: 'warning',
  },
  'casework.exited-care': {
    title: 'Child exited care',
    category: 'Case',
    icon: 'check_circle',
    tone: 'success',
  },
  'investigation.service-case-connected': {
    title: 'Service case connected',
    category: 'Case',
    icon: 'support',
    tone: 'info',
  },
  'casework.living-arrangement-started': {
    title: 'Child away from placement',
    category: 'Case',
    icon: 'warning',
    tone: 'warning',
  },
  'casework.living-arrangement-ended': {
    title: 'Child back in placement',
    category: 'Case',
    icon: 'home',
    tone: 'success',
  },
  'casework.missing-child-reported': {
    title: 'Missing child reported',
    category: 'Case',
    icon: 'check',
    tone: 'info',
  },
  'casework.case-cancelled': {
    title: 'Service case cancelled',
    category: 'Case',
    icon: 'cancel',
    tone: 'neutral',
  },
  'court.petition-filed': { title: 'Petition filed', category: 'Court', icon: 'file_present', tone: 'info' },
  'court.hearing-scheduled': { title: 'Hearing scheduled', category: 'Court', icon: 'event', tone: 'info' },
  'court.hearing-held': { title: 'Hearing held', category: 'Court', icon: 'event', tone: 'success' },
  'court.hearing-continued': {
    title: 'Hearing continued',
    category: 'Court',
    icon: 'event',
    tone: 'warning',
  },
  'court.hearing-cancelled': {
    title: 'Hearing cancelled',
    category: 'Court',
    icon: 'event',
    tone: 'neutral',
  },
  'court.order-recorded': {
    title: 'Court order recorded',
    category: 'Court',
    icon: 'file_present',
    tone: 'info',
  },
  'court.custody-recorded': {
    title: 'Legal custody recorded',
    category: 'Court',
    icon: 'person',
    tone: 'info',
  },
  // Increment 227 (OOH-D-12).
  'court.custody-updated': {
    title: 'Legal custody changed',
    category: 'Court',
    icon: 'edit',
    tone: 'info',
  },
  'court.custody-deleted': {
    title: 'Legal custody deleted',
    category: 'Court',
    icon: 'delete',
    tone: 'warning',
  },
  'court.parental-rights-recorded': {
    title: 'Parental rights recorded',
    category: 'Court',
    icon: 'person',
    tone: 'warning',
  },
  // Increment 241 (OOH-11 to OOH-13).
  'court.court-case-recorded': {
    title: 'Court case number recorded',
    category: 'Court',
    icon: 'folder',
    tone: 'info',
  },
  'court.petition-updated': {
    title: 'Petition details changed',
    category: 'Court',
    icon: 'edit',
    tone: 'info',
  },
  'court.hearing-updated': {
    title: 'Hearing details changed',
    category: 'Court',
    icon: 'event',
    tone: 'info',
  },
};
